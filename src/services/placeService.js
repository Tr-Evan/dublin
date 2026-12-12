import { supabase } from "./supabaseClient";

const cacheKey = (tripId, kind) => `trip-v1:${tripId}:places:${kind}`;

function parseTransportDetails(value) {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return null;

  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function fromRow(row) {
  const imagePaths = row.image_paths?.length ? row.image_paths : row.image_path ? [row.image_path] : [];
  const signedImages = await Promise.all(imagePaths.map(async (path) => {
    const { data, error } = await supabase.storage.from("place-covers").createSignedUrl(path, 3600);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  }));
  const imageUrls = signedImages;
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    category: row.category,
    description: row.description,
    address: row.address,
    openingHours: row.opening_hours,
    price: row.price,
    officialWebsite: row.official_website ?? "",
    bookingLink: row.booking_link ?? "",
    priceRange: row.price_range ?? "",
    transportDetails: parseTransportDetails(row.transport_details),
    distance: row.travel_time,
    travel: row.travel_time,
    mapQuery: row.map_query || row.name,
    imagePath: imagePaths[0] ?? null,
    imagePaths,
    imageUrls,
    imageUrl: imageUrls[0] ?? "",
    details: row.details ?? [],
    note: row.note,
    accent: row.accent,
  };
}

function toRow(place, kind) {
  const transportDetails = place.transportDetails;
  const hasTransportDetails = transportDetails && (
    transportDetails.mode
    || (transportDetails.duration != null && transportDetails.duration !== "")
    || transportDetails.route
  );

  return {
    id: place.id,
    kind,
    name: place.name,
    category: place.category ?? "",
    description: place.description ?? "",
    address: place.address ?? "",
    opening_hours: place.openingHours ?? "",
    price: place.price ?? "",
    official_website: place.officialWebsite || null,
    booking_link: place.bookingLink || null,
    price_range: place.priceRange || null,
    transport_details: hasTransportDetails ? transportDetails : null,
    travel_time: place.distance ?? place.travel ?? "",
    map_query: place.mapQuery ?? place.name,
    image_path: place.imagePaths?.[0] ?? place.imagePath ?? null,
    image_paths: place.imagePaths ?? (place.imagePath ? [place.imagePath] : []),
    details: place.details ?? [],
    note: place.note ?? "",
    accent: place.accent ?? "mint",
  };
}

export async function getPlaces(tripId, kind) {
  if (!supabase) return [];
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");

  const { data, error } = await supabase.from("places").select("*").eq("trip_id", tripId).eq("kind", kind).order("name");
  if (error) throw new Error(error.message);

  const places = await Promise.all((data ?? []).map(fromRow));
  try {
    localStorage.setItem(cacheKey(tripId, kind), JSON.stringify(places));
  } catch {
    // The in-memory result remains usable when browser storage is unavailable.
  }
  return places;
}

export function getCachedPlaces(tripId, kind) {
  if (!tripId) return [];
  try {
    const cached = localStorage.getItem(cacheKey(tripId, kind));
    return cached ? JSON.parse(cached) : [];
  } catch {
    return [];
  }
}

/** Couples rubrique / catégorie du voyage (suggestions du formulaire), avec repli sur le cache local. */
export async function getPlaceCategories(tripId) {
  if (!tripId) return [];
  const fromCache = () => ["visite", "food", "pub"].flatMap((kind) => getCachedPlaces(tripId, kind));
  if (!supabase || navigator.onLine === false) return fromCache();
  const { data, error } = await supabase.from("places").select("kind, category").eq("trip_id", tripId);
  if (error) {
    console.warn("Impossible d'actualiser les catégories du voyage.", error);
    return fromCache();
  }
  return data ?? [];
}

export async function savePlace(tripId, userId, place, kind) {
  if (!supabase) throw new Error("Configurez Supabase avant d'enregistrer une adresse.");
  if (!tripId || !userId) throw new Error("Connectez-vous au voyage avant d'enregistrer une adresse.");
  const row = { ...toRow(place, kind), trip_id: tripId, user_id: userId };
  const { data, error } = await supabase.from("places").upsert(row, { onConflict: "trip_id,id" }).select("*").single();
  if (error) throw new Error(error.message);
  return fromRow(data);
}

export async function deletePlace(tripId, place) {
  if (!supabase) throw new Error("Configurez Supabase avant de supprimer une adresse.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");

  const { error } = await supabase.from("places").delete().eq("trip_id", tripId).eq("id", place.id);
  if (error) throw new Error(error.message);

  const paths = place.imagePaths?.length ? place.imagePaths : place.imagePath ? [place.imagePath] : [];
  if (paths.length) {
    const { error: storageError } = await supabase.storage.from("place-covers").remove(paths);
    if (storageError) throw new Error(`Adresse supprimée, mais la photo n'a pas pu être supprimée : ${storageError.message}`);
  }
}

async function prepareCoverImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1_600 / bitmap.width, 1_200 / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Impossible de préparer la photo sur cet appareil.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) throw new Error("Impossible de convertir la photo de couverture.");
    return new File([blob], `couverture-${crypto.randomUUID()}.jpg`, { type: "image/jpeg" });
  } catch (imageError) {
    throw new Error(`Impossible de préparer la photo : ${imageError.message}`);
  } finally {
    bitmap?.close();
  }
}

export async function uploadPlaceImages(files, tripId, userId) {
  if (!supabase) throw new Error("Configurez Supabase avant d'importer une photo.");
  if (!tripId || !userId) throw new Error("Connectez-vous au voyage avant d'importer une photo.");
  if (!files.length) return [];
  if (files.length > 8) throw new Error("Import limité à 8 photos par lieu.");
  const uploadedPaths = [];
  try {
    for (const file of files) {
      if (file.size > 8 * 1024 * 1024) throw new Error(`« ${file.name} » dépasse la limite de 8 Mo.`);
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error(`« ${file.name} » n'est pas au format JPEG, PNG ou WebP.`);
      const image = await prepareCoverImage(file);
      const path = `${tripId}/${userId}/places/${crypto.randomUUID()}.jpg`;
      const { error } = await supabase.storage.from("place-covers").upload(path, image, {
        contentType: image.type,
        upsert: false,
      });
      if (error) throw new Error(error.message);
      uploadedPaths.push(path);
    }
    return uploadedPaths;
  } catch (uploadError) {
    if (uploadedPaths.length) {
      const { error: cleanupError } = await supabase.storage.from("place-covers").remove(uploadedPaths);
      if (cleanupError) throw new Error(`${uploadError.message} Les fichiers déjà importés n'ont pas pu être nettoyés : ${cleanupError.message}`);
    }
    throw uploadError;
  }
}

export async function deletePlaceImages(paths) {
  if (!supabase) throw new Error("Configurez Supabase avant de supprimer une photo.");
  if (!paths.length) return;
  const { error } = await supabase.storage.from("place-covers").remove(paths);
  if (error) throw new Error(error.message);
}
