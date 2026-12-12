import { deleteDB, openDB } from "idb";
import { supabase } from "./supabaseClient";
import compressImage from "../utils/compressImage";
import getSupportedImageMimeType from "../utils/imageMimeType";

const photoBucket = "journal-media";
const maxUploadSize = 25 * 1024 * 1024;
const cacheKey = (tripId) => `triptogether-v1:${tripId}:journal`;
const legacyCacheKey = (tripId) => `dublin-v4:${tripId}:journal`;
const offlineQueueDatabase = openDB("triptogether-offline-journal", 1, {
  upgrade(database) {
    if (!database.objectStoreNames.contains("posts")) database.createObjectStore("posts", { keyPath: "id" });
    if (!database.objectStoreNames.contains("migration-meta")) database.createObjectStore("migration-meta");
  },
});
let readyOfflineQueue;

async function getOfflineQueueDatabase() {
  if (!readyOfflineQueue) {
    readyOfflineQueue = offlineQueueDatabase.then(async (database) => {
      if (await database.get("migration-meta", "legacy-queue-migrated")) return database;
      const legacyDatabase = await openDB("dublin-offline-family-updates", 2, {
        upgrade(legacy) {
          if (!legacy.objectStoreNames.contains("posts")) legacy.createObjectStore("posts", { keyPath: "id" });
        },
      });
      const queuedPosts = await legacyDatabase.getAll("posts");
      for (const post of queuedPosts) {
        if (!(await database.get("posts", post.id))) await database.put("posts", post);
      }
      await database.put("migration-meta", true, "legacy-queue-migrated");
      legacyDatabase.close();
      void deleteDB("dublin-offline-family-updates").catch((error) => {
        console.warn("Impossible de supprimer l’ancienne file hors ligne après sa migration.", error);
      });
      return database;
    });
  }
  return readyOfflineQueue;
}
const postFields = "id, trip_id, user_id, travel_date, travel_time, title, description, image_paths, created_at";

function withoutSignedPhotoUrls(update) {
  const { photoUrls, photoUrl, ...cachedUpdate } = update;
  return cachedUpdate;
}

function getCachedUpdatesForDisplay(updates) {
  return updates.map((update) => ({
    ...withoutSignedPhotoUrls(update),
    photoUrls: [],
    photoUrl: null,
  }));
}

export function getCachedFamilyUpdates(tripId) {
  if (!tripId) return [];
  try {
    let cached = localStorage.getItem(cacheKey(tripId));
    if (!cached) {
      cached = localStorage.getItem(legacyCacheKey(tripId));
      if (cached) {
        try {
          const migratedUpdates = getCachedUpdatesForDisplay(JSON.parse(cached));
          localStorage.setItem(cacheKey(tripId), JSON.stringify(migratedUpdates.map(withoutSignedPhotoUrls)));
          localStorage.removeItem(legacyCacheKey(tripId));
        } catch (migrationError) {
          console.warn("Impossible de migrer le cache du journal vers HeyHans.", migrationError);
        }
      }
    }
    return cached ? getCachedUpdatesForDisplay(JSON.parse(cached)) : [];
  } catch (error) {
    console.warn("Impossible de restaurer le journal de ce voyage.", error);
    return [];
  }
}

async function normalizeUpdate(row) {
  const imagePaths = row.image_paths ?? [];
  const photoUrls = await Promise.all(imagePaths.map(async (path) => {
    const { data, error } = await supabase.storage.from(photoBucket).createSignedUrl(path, 3600);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  }));
  return { ...row, imagePaths, photoUrls, photoUrl: photoUrls[0] ?? null };
}

export async function getFamilyUpdates(tripId) {
  if (!supabase) return [];
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { data, error } = await supabase
    .from("journal_posts")
    .select(postFields)
    .eq("trip_id", tripId)
    .order("travel_date", { ascending: true })
    .order("travel_time", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);

  const updates = await Promise.all((data ?? []).map(normalizeUpdate));
  try {
    localStorage.setItem(cacheKey(tripId), JSON.stringify(updates.map(withoutSignedPhotoUrls)));
    localStorage.removeItem(legacyCacheKey(tripId));
  } catch (storageError) {
    console.warn("Impossible de mettre le journal en cache sur cet appareil.", storageError);
  }
  return updates;
}

/** Dernier souvenir et nombre total, sans signer toutes les photos du journal (tuile d'accueil). */
export async function getLatestFamilyUpdate(tripId) {
  if (!supabase) return { update: null, count: 0 };
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { data, error, count } = await supabase
    .from("journal_posts")
    .select(postFields, { count: "exact" })
    .eq("trip_id", tripId)
    .order("travel_date", { ascending: false })
    .order("travel_time", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const row = data?.[0];
  if (!row) return { update: null, count: 0 };

  let photoUrl = null;
  if (row.image_paths?.[0]) {
    // Une photo illisible ne doit pas masquer le texte du souvenir.
    const signed = await supabase.storage.from(photoBucket).createSignedUrl(row.image_paths[0], 3600);
    photoUrl = signed.data?.signedUrl ?? null;
  }
  return { update: { ...row, photoUrl }, count: count ?? 1 };
}

export async function publishFamilyUpdate({ tripId, travelDate, travelTime, title, description, photos = [], userId }) {
  if (!supabase) throw new Error("Configurez Supabase pour publier dans le journal de bord.");
  const draft = validateFamilyUpdate({ tripId, travelDate, travelTime, title, description, photos, userId });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error(`Impossible de vérifier la session : ${authError.message}`);
  if (!user || user.id !== userId) throw new Error("Reconnectez-vous avant de publier un souvenir.");

  const compressedPhotos = await Promise.all(photos.map((photo) => compressImage(photo)));
  const preparedDraft = { ...draft, photos: compressedPhotos };
  if (navigator.onLine === false) {
    const database = await getOfflineQueueDatabase();
    await database.put("posts", { ...preparedDraft, queuedAt: Date.now() });
    return { queued: true, update: null };
  }
  const update = await uploadPreparedFamilyUpdate(preparedDraft);
  return { queued: false, update };
}

function validateFamilyUpdate({ tripId, travelDate, travelTime, title, description, photos, userId }) {
  const cleanedTitle = title.trim();
  if (!tripId || !userId) throw new Error("Aucun voyage ou utilisateur n'est sélectionné.");
  if (!cleanedTitle || cleanedTitle.length > 120) throw new Error("Le titre doit contenir entre 1 et 120 caractères.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(travelDate) || !/^\d{2}:\d{2}$/.test(travelTime)) {
    throw new Error("Choisissez une date et une heure valides.");
  }
  if (photos.length > 8) throw new Error("Publication limitée à 8 photos par souvenir.");
  if (photos.some((photo) => !getSupportedImageMimeType(photo))) {
    throw new Error("Les photos doivent être au format JPEG, PNG ou WebP.");
  }
  if (photos.some((photo) => photo.size > maxUploadSize)) {
    throw new Error("Une photo d'origine dépasse la limite de 25 Mo.");
  }
  return {
    id: crypto.randomUUID(),
    tripId,
    travelDate,
    travelTime,
    title: cleanedTitle,
    description: description.trim(),
    userId,
    photos,
  };
}

async function uploadPreparedFamilyUpdate(draft) {
  if (!draft.tripId || !draft.userId) throw new Error("Ce souvenir hors ligne n'est pas associé à un voyage et ne peut pas être synchronisé.");
  const imagePaths = [];
  try {
    for (const [index, preparedPhoto] of draft.photos.entries()) {
      const imagePath = `${draft.tripId}/${draft.userId}/${draft.id}/${index}.jpg`;
      const { error } = await supabase.storage.from(photoBucket).upload(imagePath, preparedPhoto, {
        contentType: preparedPhoto.type,
        upsert: true,
      });
      if (error) throw new Error(`Une photo n'a pas pu être importée : ${error.message}`);
      imagePaths.push(imagePath);
    }
  } catch (uploadError) {
    if (imagePaths.length) {
      const { error: cleanupError } = await supabase.storage.from(photoBucket).remove(imagePaths);
      if (cleanupError) throw new Error(`${uploadError.message} Les photos déjà importées n'ont pas pu être nettoyées : ${cleanupError.message}`);
    }
    throw uploadError;
  }

  const { data, error } = await supabase
    .from("journal_posts")
    .insert({
      id: draft.id,
      trip_id: draft.tripId,
      user_id: draft.userId,
      travel_date: draft.travelDate,
      travel_time: draft.travelTime,
      title: draft.title,
      description: draft.description,
      image_paths: imagePaths,
    })
    .select(postFields)
    .single();
  if (error) {
    const existing = await supabase
      .from("journal_posts")
      .select(postFields)
      .eq("trip_id", draft.tripId)
      .eq("id", draft.id)
      .maybeSingle();
    if (!existing.error && existing.data) return normalizeUpdate(existing.data);
    if (imagePaths.length) {
      const { error: cleanupError } = await supabase.storage.from(photoBucket).remove(imagePaths);
      if (cleanupError) throw new Error(`${error.message} Les photos importées n'ont pas pu être nettoyées : ${cleanupError.message}`);
    }
    throw new Error(error.message);
  }
  return normalizeUpdate(data);
}

export async function getPendingFamilyUpdateCount() {
  const database = await getOfflineQueueDatabase();
  return database.count("posts");
}

export async function syncQueuedFamilyUpdates() {
  if (!supabase) throw new Error("Configurez Supabase pour envoyer les souvenirs en attente.");
  if (navigator.onLine === false) return { synced: 0, remaining: await getPendingFamilyUpdateCount() };

  const database = await getOfflineQueueDatabase();
  const queuedPosts = await database.getAll("posts");
  if (!queuedPosts.length) return { synced: 0, remaining: 0 };
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Impossible de vérifier la session pour la synchronisation : ${sessionError.message}`);
  if (!session?.access_token) throw new Error("Connectez-vous pour synchroniser les souvenirs enregistrés sur cet appareil.");
  let synced = 0;
  const failures = [];

  for (const post of queuedPosts.sort((first, second) => first.queuedAt - second.queuedAt)) {
    if (post.userId !== session.user.id) {
      failures.push(`${post.title} : reconnectez-vous avec le compte qui a créé ce souvenir`);
      continue;
    }
    if (!post.tripId) {
      failures.push(`${post.title} : le brouillon précède la sélection d'un voyage et doit être recréé`);
      continue;
    }
    try {
      await uploadPreparedFamilyUpdate(post);
      await database.delete("posts", post.id);
      synced += 1;
    } catch (syncError) {
      failures.push(`${post.title} : ${syncError.message}`);
    }
  }

  if (failures.length) {
    throw new Error(`${failures.join(" · ")}. ${synced} publication(s) synchronisée(s), ${failures.length} en attente.`);
  }
  return { synced, remaining: await database.count("posts") };
}

export async function removeFamilyUpdate(tripId, update) {
  if (!supabase) throw new Error("Configurez Supabase pour modifier le journal de bord.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { error } = await supabase.from("journal_posts").delete().eq("trip_id", tripId).eq("id", update.id);
  if (error) throw new Error(error.message);

  const imagePaths = update.image_paths ?? update.imagePaths ?? [];
  if (imagePaths.length) {
    const { error: photoError } = await supabase.storage.from(photoBucket).remove(imagePaths);
    if (photoError) throw new Error(`Publication supprimée, mais les photos n'ont pas pu être supprimées : ${photoError.message}`);
  }
}
