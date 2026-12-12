import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

const storageBuckets = ["place-covers", "journal-media", "travel-documents"];

function requireTripId(tripId) {
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
}

export async function createTrip(values, expectedUserId) {
  if (!supabase) throw new Error("Configurez Supabase avant de créer un voyage.");
  if (!expectedUserId) throw new Error("Connectez-vous avant de créer un voyage.");

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Impossible de vérifier la session : ${getErrorMessage(sessionError)}`);
  if (!session?.user?.id || session.user.id !== expectedUserId) {
    throw new Error("Votre session a changé ou a expiré. Reconnectez-vous avant de créer un voyage.");
  }

  const { data, error } = await supabase
    .from("trips")
    .insert({
      title: values.title.trim(),
      destination: values.destination.trim(),
      start_date: values.startDate,
      end_date: values.endDate,
      primary_color: values.primaryColor,
      theme_mode: values.themeMode,
      created_by: session.user.id,
    })
    .select("id")
    .single();
  if (error) throw new Error(getErrorMessage(error));
  return data;
}

export async function updateTrip(tripId, values) {
  if (!supabase) throw new Error("Configurez Supabase avant de modifier un voyage.");
  requireTripId(tripId);
  const { data, error } = await supabase
    .from("trips")
    .update({
      title: values.title.trim(),
      destination: values.destination.trim(),
      start_date: values.startDate,
      end_date: values.endDate,
      primary_color: values.primaryColor,
      theme_mode: values.themeMode,
    })
    .eq("id", tripId)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

async function listTripObjects(bucket, path) {
  const entries = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from(bucket).list(path, { limit: 100, offset });
    if (error) throw new Error(`Impossible de lister les fichiers du voyage (${bucket}) : ${error.message}`);
    entries.push(...(data ?? []));
    if (!data || data.length < 100) break;
  }

  const objects = [];
  for (const entry of entries) {
    const entryPath = `${path}/${entry.name}`;
    if (entry.id) objects.push(entryPath);
    else objects.push(...await listTripObjects(bucket, entryPath));
  }
  return objects;
}

export async function deleteTrip(tripId) {
  if (!supabase) throw new Error("Configurez Supabase avant de supprimer un voyage.");
  requireTripId(tripId);

  for (const bucket of storageBuckets) {
    const paths = await listTripObjects(bucket, tripId);
    for (let index = 0; index < paths.length; index += 100) {
      const { error } = await supabase.storage.from(bucket).remove(paths.slice(index, index + 100));
      if (error) throw new Error(`Impossible de supprimer les fichiers du voyage (${bucket}) : ${error.message}`);
    }
  }

  const { data, error } = await supabase
    .from("trips")
    .delete()
    .eq("id", tripId)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data;
}
