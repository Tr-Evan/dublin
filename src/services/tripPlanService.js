import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

/**
 * Suggestions automatiques autour de l'hébergement (Edge Function `generate-trip-plan`).
 * Les clés Gemini / Pexels / Unsplash restent côté serveur : seul `tripId` part du navigateur,
 * avec la session de l'utilisateur, dont le rôle (`admin` ou `traveler`) est vérifié par la fonction.
 */
export class TripPlanError extends Error {
  constructor(message, { status = null, code = null, details = null } = {}) {
    super(message);
    this.name = "TripPlanError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Transforme l'erreur de `functions.invoke` en message lisible : le corps JSON `{ error, code }`
 * renvoyé par la fonction plutôt que « Edge Function returned a non-2xx status code ».
 */
async function readFunctionError(error) {
  const response = error?.context;
  const status = typeof response?.status === "number" ? response.status : null;
  let payload = null;
  let text = "";
  if (response && typeof response.text === "function") {
    try {
      // `clone()` : le corps reste lisible même s'il a déjà été consommé ailleurs.
      text = await (typeof response.clone === "function" ? response.clone() : response).text();
      payload = JSON.parse(text);
    } catch {
      // Corps absent ou non JSON : on garde le texte brut éventuel.
    }
  }
  const fromPayload = [payload?.error, payload?.message, payload?.msg].find((value) => typeof value === "string" && value.trim());
  const raw = text.trim() && text.length <= 300 && !text.trim().startsWith("<") ? text.trim() : "";
  let message = fromPayload || raw;
  if (!message) {
    if (error?.name === "FunctionsFetchError") message = "La fonction de génération est injoignable. Vérifiez la connexion ou son déploiement.";
    else if (error?.name === "FunctionsRelayError") message = "Le relais Supabase n'a pas pu joindre la fonction de génération.";
    else if (status === 404) message = "La fonction « generate-trip-plan » n'est pas déployée sur ce projet Supabase.";
    else message = getErrorMessage(error);
  }
  if (status && !fromPayload) message = `${message} (HTTP ${status})`;
  return new TripPlanError(message, { status, code: typeof payload?.code === "string" ? payload.code : null, details: payload?.details ?? null });
}

/**
 * `force` (« Régénérer les suggestions ») remplace toutes les suggestions automatiques encore
 * libres (ni programmées, ni annotées) ; sinon seules les suggestions jamais modifiées le sont.
 */
export async function generateTripPlan(tripId, { refreshVisuals = false, force = false } = {}) {
  if (!supabase) throw new Error("Configurez Supabase avant de générer des suggestions.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  if (navigator.onLine === false) throw new Error("Connexion requise pour générer des suggestions.");

  const { data, error } = await supabase.functions.invoke("generate-trip-plan", {
    body: { tripId, refreshVisuals: Boolean(refreshVisuals), force: Boolean(force) },
  });
  if (error) throw await readFunctionError(error);
  return data;
}

/*
 * Suivi des générations en cours, indépendant des composants : la création d'un voyage navigue
 * vers sa page pendant que la génération continue, et l'indicateur reste visible.
 */
const jobs = new Map();
const listeners = new Set();

function setJob(tripId, job) {
  if (job) jobs.set(tripId, job);
  else jobs.delete(tripId);
  for (const listener of listeners) listener();
}

export function getTripPlanJob(tripId) {
  return jobs.get(tripId) ?? null;
}

export function subscribeTripPlanJobs(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Adresses présentes avant la génération, pour reconnaître ensuite les nouvelles ; `null` si illisible. */
async function readPlaceIds(tripId) {
  try {
    const { data, error } = await supabase.from("places").select("id").eq("trip_id", tripId);
    return error ? null : new Set(data.map((row) => row.id));
  } catch {
    return null;
  }
}

/**
 * Lance (ou rejoint) la génération du voyage ; la promesse ne rejette jamais.
 * `refreshVisuals` remplace les visuels existants (ex. destination modifiée) ;
 * `force` régénère les suggestions automatiques existantes.
 */
export function startTripPlanGeneration(tripId, options = {}) {
  const current = jobs.get(tripId);
  if (current?.status === "running") return current.promise;

  const promise = readPlaceIds(tripId).then((previousIds) => generateTripPlan(tripId, options).then(
    (result) => {
      const job = { status: "done", result, options, previousIds, finishedAt: Date.now() };
      setJob(tripId, job);
      return job;
    },
    (generationError) => {
      const job = {
        status: "error",
        error: getErrorMessage(generationError),
        errorCode: generationError?.code ?? null,
        errorStatus: generationError?.status ?? null,
        options,
        finishedAt: Date.now(),
      };
      setJob(tripId, job);
      return job;
    },
  ));
  setJob(tripId, { status: "running", startedAt: Date.now(), options, promise });
  return promise;
}

export function dismissTripPlanJob(tripId) {
  if (jobs.get(tripId)?.status !== "running") setJob(tripId, null);
}
