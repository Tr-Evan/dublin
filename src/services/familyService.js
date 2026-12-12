import { supabase } from "./supabaseClient";

function requireTripId(tripId) {
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
}

export async function getSchedule(tripId) {
  if (!supabase) return [];
  requireTripId(tripId);
  const { data, error } = await supabase
    .from("day_schedule")
    .select("id, trip_id, place_id, visit_date, sort_order, visited, places(id, kind, name, address)")
    .eq("trip_id", tripId)
    .order("visit_date")
    .order("sort_order");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function setActivityDate(tripId, placeId, visitDate, userId) {
  if (!supabase) throw new Error("Configurez Supabase avant de planifier une visite.");
  requireTripId(tripId);
  if (!visitDate) {
    const { error } = await supabase.from("day_schedule").delete().eq("trip_id", tripId).eq("place_id", placeId);
    if (error) throw new Error(error.message);
    return;
  }
  if (!userId) throw new Error("Connectez-vous avant de planifier une visite.");

  const { error } = await supabase.from("day_schedule").upsert(
    { trip_id: tripId, place_id: placeId, created_by: userId, visit_date: visitDate },
    { onConflict: "trip_id,place_id" },
  );
  if (error) throw new Error(error.message);
}

export async function setActivityVisited(tripId, scheduleId, visited) {
  if (!supabase) throw new Error("Configurez Supabase avant de modifier la progression.");
  requireTripId(tripId);
  const { error } = await supabase.from("day_schedule").update({ visited }).eq("trip_id", tripId).eq("id", scheduleId);
  if (error) throw new Error(error.message);
}
