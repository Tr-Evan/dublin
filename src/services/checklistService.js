import { supabase } from "./supabaseClient";

export async function getChecklistItems(tripId) {
  if (!supabase) return [];
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { data, error } = await supabase
    .from("departure_checklist")
    .select("id, title, description, is_done, sort_order, created_at")
    .eq("trip_id", tripId)
    .order("sort_order")
    .order("created_at");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function createChecklistItem({ tripId, userId, title, description }) {
  if (!supabase) throw new Error("Configurez Supabase avant d'enregistrer la checklist.");
  if (!tripId || !userId) throw new Error("Connectez-vous au voyage avant de modifier la checklist.");
  const { data, error } = await supabase
    .from("departure_checklist")
    .insert({ trip_id: tripId, created_by: userId, title: title.trim(), description: description.trim() })
    .select("id, title, description, is_done, sort_order, created_at")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function setChecklistItemDone(tripId, id, isDone) {
  if (!supabase) throw new Error("Configurez Supabase avant de modifier la checklist.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { data, error } = await supabase
    .from("departure_checklist")
    .update({ is_done: isDone })
    .eq("trip_id", tripId)
    .eq("id", id)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function removeChecklistItem(tripId, id) {
  if (!supabase) throw new Error("Configurez Supabase avant de modifier la checklist.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  const { error } = await supabase.from("departure_checklist").delete().eq("trip_id", tripId).eq("id", id);
  if (error) throw new Error(error.message);
}
