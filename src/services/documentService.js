import { deleteDB, openDB } from "idb";
import { supabase } from "./supabaseClient";
import compressImage from "../utils/compressImage";
import getErrorMessage from "../utils/getErrorMessage";

const bucket = "travel-documents";
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const allowedExtensions = new Set(["jpg", "jpeg", "png", "webp"]);
const maxFileSize = 15 * 1024 * 1024;
const database = openDB("triptogether-travel-documents", 1, {
  upgrade(db) {
    db.createObjectStore("offline-documents", { keyPath: "id" });
    db.createObjectStore("migration-meta");
  },
});
let readyDocumentDatabase;

async function getDocumentDatabase() {
  if (!readyDocumentDatabase) {
    readyDocumentDatabase = database.then(async (db) => {
      if (await db.get("migration-meta", "legacy-database-migrated")) return db;
      const legacyDb = await openDB("dublin-travel-documents", 1, {
        upgrade(oldDb) {
          if (!oldDb.objectStoreNames.contains("offline-documents")) {
            oldDb.createObjectStore("offline-documents", { keyPath: "id" });
          }
        },
      });
      const offlineDocuments = await legacyDb.getAll("offline-documents");
      for (const document of offlineDocuments) {
        if (!(await db.get("offline-documents", document.id))) await db.put("offline-documents", document);
      }
      await db.put("migration-meta", true, "legacy-database-migrated");
      legacyDb.close();
      void deleteDB("dublin-travel-documents").catch((error) => {
        console.warn("Impossible de supprimer l’ancienne base du coffre après sa migration.", error);
      });
      return db;
    });
  }
  return readyDocumentDatabase;
}

export function getDocumentSlots(userId, displayName = "Voyageur") {
  if (!userId) return [];
  return [
    { key: `outbound-${userId}`, title: `Billet aller · ${displayName}` },
    { key: `return-${userId}`, title: `Billet retour · ${displayName}` },
  ];
}

export function validateTravelDocument(file) {
  const extension = file.name?.split(".").pop()?.toLowerCase();
  const supportedExtension = allowedExtensions.has(extension);
  const supportedType = allowedTypes.has(file.type);
  const genericMobileType = !file.type || file.type === "application/octet-stream";
  if (!supportedExtension || (!supportedType && !genericMobileType) || (!genericMobileType && !file.type.startsWith("image/"))) {
    throw new Error("Formats acceptés : images JPEG, PNG ou WebP uniquement.");
  }
  if (file.size > maxFileSize) throw new Error("La taille maximale autorisée est de 15 Mo par image.");
}

function getTravelDocumentMimeType(file) {
  if (allowedTypes.has(file.type)) return file.type;
  const extension = file.name?.split(".").pop()?.toLowerCase();
  const mimeByExtension = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
  };
  return mimeByExtension[extension];
}

export async function getTravelDocuments(tripId) {
  if (!supabase) return [];
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { data, error } = await supabase.from("documents")
    .select("id, trip_id, user_id, title, file_path, slot_key, mime_type, file_size, created_at")
    .eq("trip_id", tripId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(getErrorMessage(error));
  return data ?? [];
}

export async function getOfflineDocuments() {
  return (await getDocumentDatabase()).getAll("offline-documents");
}

export async function getTravelDocumentImageUrl(document) {
  const saved = await (await getDocumentDatabase()).get("offline-documents", document.id);
  if (saved?.blob) return { url: URL.createObjectURL(saved.blob), revoke: true };
  if (!supabase || navigator.onLine === false) throw new Error("Cette image n'est pas enregistrée hors ligne sur cet appareil.");
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(document.file_path, 3600);
  if (error) throw new Error(getErrorMessage(error));
  return { url: data.signedUrl, revoke: false };
}

async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}

export async function readTravelDocument(document) {
  const db = await getDocumentDatabase();
  let saved = await db.get("offline-documents", document.id);

  if (!saved) {
    if (!supabase) throw new Error("Le document n'est pas enregistré sur cet appareil.");
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(document.file_path, 120);
    if (error) throw new Error(getErrorMessage(error));
    const response = await fetch(data.signedUrl);
    if (!response.ok) throw new Error("Impossible de télécharger le document pour le mode hors ligne.");
    saved = {
      id: document.id,
      tripId: document.trip_id ?? document.tripId,
      title: document.title,
      slotKey: document.slot_key ?? document.slotKey ?? null,
      mimeType: document.mime_type,
      fileSize: document.file_size,
      createdAt: document.created_at,
      blob: await response.blob(),
    };
    await db.put("offline-documents", saved);
    await requestPersistentStorage();
  }

  return saved.blob;
}

export async function saveTravelDocumentOffline(document, file) {
  validateTravelDocument(file);
  const mimeType = getTravelDocumentMimeType(file);
  const savedDocument = {
    id: document.id,
    tripId: document.trip_id ?? document.tripId,
    title: document.title,
    slotKey: document.slot_key ?? document.slotKey ?? null,
    mimeType: document.mime_type ?? document.mimeType ?? mimeType,
    fileSize: file.size,
    createdAt: document.created_at ?? document.createdAt ?? new Date().toISOString(),
    blob: file,
  };

  await (await getDocumentDatabase()).put("offline-documents", savedDocument);
  return { document: savedDocument, persistent: await requestPersistentStorage() };
}

export async function cacheDocumentForOffline(document) {
  const blob = await readTravelDocument(document);
  const persistent = await requestPersistentStorage();
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = `${document.title}.${document.mime_type?.split("/")[1] ?? "jpg"}`;
  link.rel = "noopener";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return persistent;
}

export async function deleteOfflineDocument(documentId) {
  await (await getDocumentDatabase()).delete("offline-documents", documentId);
}

export async function uploadTravelDocument({ tripId, file, title, slotKey = null, userId }) {
  if (!supabase) throw new Error("Configurez Supabase avant d'importer des documents.");
  if (!tripId || !userId) throw new Error("Connectez-vous au voyage avant d'importer un document.");
  validateTravelDocument(file);
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error(`Impossible de vérifier la session : ${getErrorMessage(authError)}`);
  if (!user || user.id !== userId) throw new Error("Reconnectez-vous avant d'importer un document.");
  const compressedFile = await compressImage(file);
  const mimeType = compressedFile.type;

  const { data: existing, error: lookupError } = slotKey
    ? await supabase.from("documents").select("*")
      .eq("trip_id", tripId)
      .eq("user_id", userId)
      .eq("slot_key", slotKey)
      .maybeSingle()
    : { data: null, error: null };
  if (lookupError) throw new Error(getErrorMessage(lookupError));

  const extension = "jpg";
  const filePath = `${tripId}/${userId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from(bucket).upload(filePath, compressedFile, {
    contentType: mimeType,
    upsert: false,
  });
  if (uploadError) throw new Error(getErrorMessage(uploadError));

  const row = {
    trip_id: tripId,
    user_id: userId,
    title: title.trim(),
    slot_key: slotKey,
    file_path: filePath,
    mime_type: mimeType,
    file_size: compressedFile.size,
  };
  const result = slotKey
    ? await supabase.from("documents").upsert(row, { onConflict: "trip_id,user_id,slot_key" }).select("*").single()
    : await supabase.from("documents").insert(row).select("*").single();

  if (result.error) {
    const { error: cleanupError } = await supabase.storage.from(bucket).remove([filePath]);
    if (cleanupError) throw new Error(`${getErrorMessage(result.error)} Le fichier téléversé n'a pas pu être nettoyé : ${getErrorMessage(cleanupError)}`);
    throw new Error(getErrorMessage(result.error));
  }

  if (existing?.file_path) {
    const { error: cleanupError } = await supabase.storage.from(bucket).remove([existing.file_path]);
    if (cleanupError) {
      const { error: rollbackError } = await supabase.from("documents")
        .update({
          user_id: existing.user_id,
          title: existing.title,
          file_path: existing.file_path,
          mime_type: existing.mime_type,
          file_size: existing.file_size,
        })
        .eq("trip_id", tripId)
        .eq("user_id", userId)
        .eq("slot_key", slotKey);
      if (rollbackError) {
        throw new Error(`Le nouveau document est actif, mais le remplacement de l'ancien fichier a échoué et sa restauration a échoué : ${getErrorMessage(cleanupError)} ${getErrorMessage(rollbackError)}`);
      }

      const { error: newFileCleanupError } = await supabase.storage.from(bucket).remove([filePath]);
      if (newFileCleanupError) {
        throw new Error(`Le document d'origine a été restauré, mais le nouveau fichier temporaire n'a pas pu être nettoyé : ${getErrorMessage(newFileCleanupError)}`);
      }
      throw new Error(`Remplacement annulé : le document d'origine a été restauré. L'ancien fichier n'a pas pu être supprimé : ${getErrorMessage(cleanupError)}`);
    }
  }
  return { ...result.data, compressedFile };
}

export async function deleteTravelDocument(tripId, document) {
  if (!supabase) throw new Error("Configurez Supabase avant de supprimer des documents.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { error: storageError } = await supabase.storage.from(bucket).remove([document.file_path]);
  if (storageError) throw new Error(getErrorMessage(storageError));

  const { error } = await supabase.from("documents").delete().eq("trip_id", tripId).eq("id", document.id);
  if (error) throw new Error(getErrorMessage(error));
  await deleteOfflineDocument(document.id);
}
