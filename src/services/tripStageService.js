import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";
import { toCoordinates } from "../utils/tripDetails";

/**
 * Étapes d'un voyage (table `trip_stages`) : destination, dates et hébergement de chaque étape.
 * La première étape (position 0) est l'étape principale : son hébergement est recopié dans
 * `trips.accommodation_*`. Un voyage est multi-étapes dès qu'il compte plus d'une étape.
 * Base non migrée ou voyage sans ligne : une étape implicite est déduite des champs du voyage.
 */

export const MAX_STAGES = 12;

const cacheKey = (tripId) => `trip-v1:${tripId}:stages`;

/** Erreur levée quand la table `trip_stages` n'existe pas encore (migration non appliquée). */
export class TripStagesUnavailableError extends Error {
  constructor() {
    super("Les étapes ne sont pas encore disponibles : la base de données doit être mise à jour (supabase/add_multi_stage_roadtrip.sql).");
    this.name = "TripStagesUnavailableError";
    this.code = "STAGES_UNAVAILABLE";
  }
}

/** Table absente : PostgREST PGRST205 (cache de schéma), Postgres 42P01. */
function isMissingStagesTable(error) {
  if (!error) return false;
  if (error.code === "PGRST205" || error.code === "42P01") return true;
  const message = error.message ?? "";
  return /trip_stages/i.test(message) && /(does not exist|schema cache|could not find)/i.test(message);
}

function readText(value) {
  return typeof value === "string" ? value : "";
}

export function cityOfStage(stage) {
  return readText(stage?.destination).split(",")[0].trim();
}

function hasStageAccommodation(stage) {
  return Boolean(readText(stage.accommodationName).trim() || readText(stage.accommodationAddress).trim());
}

/** Ligne `trip_stages` → étape camelCase. */
export function stageFromRow(row) {
  const destination = toCoordinates(row.destination_lat, row.destination_lng);
  const accommodation = toCoordinates(row.accommodation_lat, row.accommodation_lng);
  const stage = {
    id: row.id,
    position: Number(row.position) || 0,
    title: readText(row.title),
    destination: readText(row.destination),
    destinationLat: destination?.lat ?? null,
    destinationLng: destination?.lng ?? null,
    startDate: row.start_date ?? "",
    endDate: row.end_date ?? "",
    accommodationName: readText(row.accommodation_name),
    accommodationAddress: readText(row.accommodation_address),
    accommodationLat: accommodation?.lat ?? null,
    accommodationLng: accommodation?.lng ?? null,
    virtual: false,
  };
  return { ...stage, hasAccommodation: hasStageAccommodation(stage) || Boolean(accommodation) };
}

/** Étape implicite d'un voyage sans ligne `trip_stages` (base non migrée ou voyage antérieur). */
export function stageFromTrip(trip) {
  const hasAccommodation = Boolean(trip?.hasAccommodation && (trip.accommodationName || trip.accommodationAddress));
  return {
    id: null,
    position: 0,
    title: "",
    destination: trip?.destination ?? "",
    destinationLat: trip?.destinationLat ?? null,
    destinationLng: trip?.destinationLng ?? null,
    startDate: trip?.startDate ?? trip?.start_date ?? "",
    endDate: trip?.endDate ?? trip?.end_date ?? "",
    hasAccommodation,
    accommodationName: hasAccommodation ? trip.accommodationName ?? "" : "",
    accommodationAddress: hasAccommodation ? trip.accommodationAddress ?? "" : "",
    accommodationLat: hasAccommodation ? trip.accommodationLat ?? null : null,
    accommodationLng: hasAccommodation ? trip.accommodationLng ?? null : null,
    virtual: true,
  };
}

/**
 * Rang et libellés d'affichage : `label` (titre libre, sinon « Étape 2 · Dublin »),
 * `shortLabel` (« Étape 2 : Dublin »), `city`.
 */
export function decorateStages(stages) {
  return stages.map((stage, index) => {
    const city = cityOfStage(stage) || readText(stage.title).trim() || "Destination";
    return {
      ...stage,
      index,
      city,
      label: readText(stage.title).trim() || `Étape ${index + 1} · ${city}`,
      shortLabel: `Étape ${index + 1} : ${city}`,
    };
  });
}

/**
 * Étape « en cours » : celle dont les dates contiennent `today` (le jour de transition revient à
 * l'étape qui commence, puisque c'est là qu'on dort), sinon la première.
 */
export function pickActiveStage(stages, today) {
  for (let index = stages.length - 1; index >= 0; index -= 1) {
    const { startDate, endDate } = stages[index];
    if (startDate && endDate && startDate <= today && today <= endDate) return stages[index];
  }
  return stages[0] ?? null;
}

/** Empreinte du point d'ancrage d'une étape : un changement relance la génération de cette étape. */
export function stageAnchorSignature(stage) {
  const hasAccommodation = stage.hasAccommodation ?? hasStageAccommodation(stage);
  return JSON.stringify([
    readText(stage.destination).trim(),
    stage.destinationLat ?? null,
    stage.destinationLng ?? null,
    Boolean(hasAccommodation),
    hasAccommodation ? readText(stage.accommodationName).trim() : "",
    hasAccommodation ? readText(stage.accommodationAddress).trim() : "",
    hasAccommodation ? stage.accommodationLat ?? null : null,
    hasAccommodation ? stage.accommodationLng ?? null : null,
  ]);
}

function toRow(stage, tripId, position) {
  const hasAccommodation = stage.hasAccommodation ?? hasStageAccommodation(stage);
  const destination = toCoordinates(stage.destinationLat, stage.destinationLng);
  const accommodation = hasAccommodation ? toCoordinates(stage.accommodationLat, stage.accommodationLng) : null;
  return {
    id: stage.id,
    trip_id: tripId,
    position,
    title: readText(stage.title).trim().slice(0, 120) || null,
    destination: readText(stage.destination).trim().slice(0, 120),
    destination_lat: destination?.lat ?? null,
    destination_lng: destination?.lng ?? null,
    start_date: stage.startDate || null,
    end_date: stage.endDate || null,
    accommodation_name: hasAccommodation ? readText(stage.accommodationName).trim().slice(0, 200) || null : null,
    accommodation_address: hasAccommodation ? readText(stage.accommodationAddress).trim().slice(0, 400) || null : null,
    accommodation_lat: accommodation?.lat ?? null,
    accommodation_lng: accommodation?.lng ?? null,
  };
}

function writeCache(tripId, stages) {
  try {
    localStorage.setItem(cacheKey(tripId), JSON.stringify(stages));
  } catch {
    // Le résultat en mémoire reste utilisable sans stockage local.
  }
}

export function getCachedStages(tripId) {
  if (!tripId) return [];
  try {
    const cached = localStorage.getItem(cacheKey(tripId));
    const stages = cached ? JSON.parse(cached) : [];
    return Array.isArray(stages) ? stages : [];
  } catch {
    return [];
  }
}

/**
 * Étapes enregistrées du voyage, dans l'ordre. `available: false` quand la table n'existe pas
 * encore : l'application retombe alors sur l'étape implicite déduite du voyage.
 */
export async function getTripStages(tripId) {
  if (!supabase || !tripId) return { stages: [], available: false };
  const { data, error } = await supabase
    .from("trip_stages")
    .select("*")
    .eq("trip_id", tripId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) {
    if (isMissingStagesTable(error)) return { stages: [], available: false };
    throw new Error(getErrorMessage(error));
  }
  const stages = (data ?? []).map(stageFromRow);
  writeCache(tripId, stages);
  return { stages, available: true };
}

/**
 * Enregistre la liste ordonnée des étapes (position = rang) : créations, modifications et
 * suppressions des étapes retirées (leurs suggestions automatiques libres partent avec elles,
 * les autres adresses deviennent communes au voyage). Au premier enregistrement d'un voyage
 * sans étape, ses adresses existantes sont rattachées à la première étape : elles ont été
 * trouvées autour de son hébergement. Renvoie les étapes enregistrées.
 */
export async function saveTripStages(tripId, stages) {
  if (!supabase) throw new Error("Configurez Supabase avant d'enregistrer les étapes.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  if (!stages.length) throw new Error("Un voyage compte au moins une étape.");
  if (stages.length > MAX_STAGES) throw new Error(`Un voyage compte au plus ${MAX_STAGES} étapes.`);

  const { data: existing, error: readError } = await supabase.from("trip_stages").select("id").eq("trip_id", tripId);
  if (readError) {
    if (isMissingStagesTable(readError)) throw new TripStagesUnavailableError();
    throw new Error(getErrorMessage(readError));
  }

  const rows = stages.map((stage, index) => toRow({ ...stage, id: stage.id || crypto.randomUUID() }, tripId, index));
  const { data, error } = await supabase.from("trip_stages").upsert(rows, { onConflict: "id" }).select("*");
  if (error) throw new Error(getErrorMessage(error));

  const kept = new Set(rows.map((row) => row.id));
  const removed = (existing ?? []).map((row) => row.id).filter((id) => !kept.has(id));
  if (removed.length) {
    const { error: deleteError } = await supabase.from("trip_stages").delete().eq("trip_id", tripId).in("id", removed);
    if (deleteError) throw new Error(`Étapes enregistrées, mais pas la suppression des étapes retirées : ${getErrorMessage(deleteError)}`);
  }

  if (!(existing ?? []).length) {
    const { error: adoptError } = await supabase.from("places").update({ stage_id: rows[0].id }).eq("trip_id", tripId).is("stage_id", null);
    if (adoptError) console.warn("Adresses existantes non rattachées à la première étape.", adoptError);
  }

  const saved = (data ?? []).map(stageFromRow).sort((first, second) => first.position - second.position);
  writeCache(tripId, saved);
  return saved;
}
