import getErrorMessage from "../utils/getErrorMessage";
import { supabase } from "./supabaseClient";

const cacheKey = (tripId) => `triptogether-v1:${tripId}:locations`;
const legacyCacheKey = (tripId) => `dublin-v3:${tripId}:locations`;

export function getCachedFamilyLocations(tripId) {
  if (!tripId) return [];
  try {
    let cached = localStorage.getItem(cacheKey(tripId));
    if (!cached) {
      cached = localStorage.getItem(legacyCacheKey(tripId));
      if (cached) {
        try {
          localStorage.setItem(cacheKey(tripId), cached);
          localStorage.removeItem(legacyCacheKey(tripId));
        } catch (migrationError) {
          console.warn("Impossible de migrer le cache des positions vers HeyHans.", migrationError);
        }
      }
    }
    const parsed = cached ? JSON.parse(cached) : [];
    return Array.isArray(parsed) ? parsed.filter((location) => (
      typeof location.user_id === "string"
      && typeof location.trip_id === "string"
      && location.trip_id === tripId
      && Number.isFinite(Number(location.latitude))
      && Number.isFinite(Number(location.longitude))
    )) : [];
  } catch (error) {
    console.warn("Impossible de restaurer les dernières positions mises en cache.", error);
    return [];
  }
}

function cacheFamilyLocations(tripId, locations) {
  try {
    localStorage.setItem(cacheKey(tripId), JSON.stringify(locations));
    localStorage.removeItem(legacyCacheKey(tripId));
  } catch (error) {
    console.warn("Impossible de conserver les dernières positions hors ligne.", error);
  }
}

export async function getFamilyLocations(tripId) {
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  if (!supabase || navigator.onLine === false) return getCachedFamilyLocations(tripId);
  const { data, error } = await supabase
    .from("locations")
    .select("trip_id, user_id, display_name, latitude, longitude, updated_at")
    .eq("trip_id", tripId)
    .order("display_name");
  if (error) throw new Error(getErrorMessage(error));
  const locations = data ?? [];
  cacheFamilyLocations(tripId, locations);
  return locations;
}

export async function publishApproximateLocation(tripId, latitude, longitude) {
  if (!supabase) throw new Error("Configurez Supabase pour activer le partage familial.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error(`Impossible de vérifier la session : ${getErrorMessage(authError)}`);
  if (!user) throw new Error("Connectez-vous pour activer votre partage.");

  const metadata = user.user_metadata ?? {};
  const displayName = [metadata.display_name, metadata.name, metadata.first_name]
    .find((name) => typeof name === "string" && name.trim())
    ?.trim() || "Voyageur";

  const { error } = await supabase.from("locations").upsert(
    {
      trip_id: tripId,
      user_id: user.id,
      display_name: displayName.slice(0, 80),
      latitude: Number(latitude.toFixed(3)),
      longitude: Number(longitude.toFixed(3)),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "trip_id,user_id" },
  );
  if (error) throw new Error(getErrorMessage(error));
}

export async function clearOwnFamilyLocation(tripId) {
  if (!supabase) throw new Error("Configurez Supabase pour supprimer votre position.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error(`Impossible de vérifier la session : ${getErrorMessage(authError)}`);
  if (!user) throw new Error("Connectez-vous pour supprimer votre position.");

  const { error } = await supabase.from("locations")
    .delete()
    .eq("trip_id", tripId)
    .eq("user_id", user.id);
  if (error) throw new Error(getErrorMessage(error));

  cacheFamilyLocations(tripId, getCachedFamilyLocations(tripId).filter((location) => location.user_id !== user.id));
}
