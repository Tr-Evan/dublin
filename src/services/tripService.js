import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";
import { toTripDetailsColumns } from "../utils/tripDetails";

const storageBuckets = ["place-covers", "journal-media", "travel-documents"];

function requireTripId(tripId) {
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
}

function coreColumns(values) {
  return {
    title: values.title.trim(),
    destination: values.destination.trim(),
    start_date: values.startDate,
    end_date: values.endDate,
    primary_color: values.primaryColor,
    theme_mode: values.themeMode,
  };
}

/**
 * Colonne absente (PGRST204 : cache de schéma PostgREST, 42703 : Postgres) ou droit UPDATE
 * par colonne pas encore accordé (42501) : signes que la migration des détails n'est pas appliquée.
 */
function isMissingDetailsColumnError(error) {
  if (!error) return false;
  if (error.code === "PGRST204" || error.code === "42703") return true;
  return error.code === "42501" && /permission denied/i.test(error.message ?? "");
}

/**
 * Écrit le voyage avec ses détails ; si la base n'est pas migrée, réessaie avec les seules
 * colonnes historiques. `extendedSaved` indique si les détails ont bien été enregistrés.
 */
async function writeTrip(run, core, details) {
  if (details) {
    const { data, error } = await run({ ...core, ...toTripDetailsColumns(details) });
    if (!error) return { ...data, extendedSaved: true };
    if (!isMissingDetailsColumnError(error)) throw new Error(getErrorMessage(error));
  }
  const { data, error } = await run(core);
  if (error) throw new Error(getErrorMessage(error));
  return { ...data, extendedSaved: !details };
}

export async function createTrip(values, expectedUserId) {
  if (!supabase) throw new Error("Configurez Supabase avant de créer un voyage.");
  if (!expectedUserId) throw new Error("Connectez-vous avant de créer un voyage.");

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Impossible de vérifier la session : ${getErrorMessage(sessionError)}`);
  if (!session?.user?.id || session.user.id !== expectedUserId) {
    throw new Error("Votre session a changé ou a expiré. Reconnectez-vous avant de créer un voyage.");
  }

  return writeTrip(
    (row) => supabase.from("trips").insert(row).select("id").single(),
    { ...coreColumns(values), created_by: session.user.id },
    values.details,
  );
}

export async function updateTrip(tripId, values) {
  if (!supabase) throw new Error("Configurez Supabase avant de modifier un voyage.");
  requireTripId(tripId);
  return writeTrip(
    (row) => supabase.from("trips").update(row).eq("id", tripId).select("id").single(),
    coreColumns(values),
    values.details,
  );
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
