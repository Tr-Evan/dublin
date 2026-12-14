import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

/**
 * Suggestions automatiques autour de l'hébergement (Edge Function `generate-trip-plan`).
 * Les clés Gemini / Pexels / Unsplash restent côté serveur : seuls `tripId` (et l'étape visée)
 * partent du navigateur, avec la session de l'utilisateur, dont le rôle (`admin` ou `traveler`)
 * est vérifié par la fonction.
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
 * `stageId` cible une étape d'un voyage multi-étapes : recherche autour de son hébergement, et
 * seules ses suggestions sont remplacées. Sans `stageId`, la fonction utilise la première étape.
 */
export async function generateTripPlan(tripId, { refreshVisuals = false, force = false, stageId = null } = {}) {
  if (!supabase) throw new Error("Configurez Supabase avant de générer des suggestions.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  if (navigator.onLine === false) throw new Error("Connexion requise pour générer des suggestions.");

  const { data, error } = await supabase.functions.invoke("generate-trip-plan", {
    body: { tripId, refreshVisuals: Boolean(refreshVisuals), force: Boolean(force), ...(stageId ? { stageId } : {}) },
  });
  if (error) throw await readFunctionError(error);
  return data;
}

/*
 * Suivi des générations, indépendant des composants : la création d'un voyage navigue vers sa
 * page pendant que la génération continue, et l'indicateur reste visible. Une génération par
 * étape : clé `tripId` (voyage sans étape enregistrée) ou `tripId:stageId`.
 * Statuts : `queued` (étape en attente de la précédente), `running`, `done`, `error`.
 */
const jobs = new Map();
const listeners = new Set();
let version = 0;
const tripLists = new Map();

const jobKey = (tripId, stageId) => (stageId ? `${tripId}:${stageId}` : tripId);

function setJob(tripId, stageId, job) {
  const key = jobKey(tripId, stageId);
  if (job) jobs.set(key, { ...job, tripId, stageId: stageId ?? null });
  else jobs.delete(key);
  version += 1;
  for (const listener of listeners) listener();
}

export function getTripPlanJob(tripId, stageId = null) {
  return jobs.get(jobKey(tripId, stageId)) ?? null;
}

/** Toutes les générations du voyage (toutes étapes) ; même tableau tant que rien ne change. */
export function getTripPlanJobs(tripId) {
  const cached = tripLists.get(tripId);
  if (cached?.version === version) return cached.list;
  const list = [...jobs.values()].filter((job) => job.tripId === tripId);
  tripLists.set(tripId, { version, list });
  return list;
}

const RANK = { running: 3, queued: 2, done: 1, error: 1 };

/** Génération à mettre en avant : en cours, sinon en attente, sinon la plus récemment terminée. */
export function pickLatestTripPlanJob(list) {
  let latest = null;
  for (const job of list) {
    if (!latest) {
      latest = job;
      continue;
    }
    const rank = RANK[job.status] ?? 0;
    const latestRank = RANK[latest.status] ?? 0;
    const time = job.finishedAt ?? job.startedAt ?? 0;
    const latestTime = latest.finishedAt ?? latest.startedAt ?? 0;
    if (rank > latestRank || (rank === latestRank && time > latestTime)) latest = job;
  }
  return latest;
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
 * Lance (ou rejoint) la génération du voyage, ou de l'étape `options.stageId` ; la promesse ne
 * rejette jamais. `refreshVisuals` remplace les visuels existants (ex. destination modifiée) ;
 * `force` régénère les suggestions automatiques existantes. `stageLabel` / `anchor` ne servent
 * qu'à l'affichage de l'indicateur.
 */
export function startTripPlanGeneration(tripId, options = {}) {
  const stageId = options.stageId ?? null;
  const current = getTripPlanJob(tripId, stageId);
  if (current?.status === "running") return current.promise;

  const startedAt = Date.now();
  const promise = readPlaceIds(tripId).then((previousIds) => generateTripPlan(tripId, options).then(
    (result) => {
      const job = { status: "done", result, options, previousIds, startedAt, finishedAt: Date.now() };
      setJob(tripId, stageId, job);
      return getTripPlanJob(tripId, stageId);
    },
    (generationError) => {
      const job = {
        status: "error",
        error: getErrorMessage(generationError),
        errorCode: generationError?.code ?? null,
        errorStatus: generationError?.status ?? null,
        options,
        startedAt,
        finishedAt: Date.now(),
      };
      setJob(tripId, stageId, job);
      return getTripPlanJob(tripId, stageId);
    },
  ));
  setJob(tripId, stageId, { status: "running", startedAt, options, promise });
  return promise;
}

/**
 * Génère plusieurs étapes l'une après l'autre (création d'un road trip, étapes modifiées) :
 * les suivantes restent « en attente » jusqu'à leur tour. Une étape lancée entre-temps à la main
 * n'est pas relancée. `stages` : `[{ id, ...options d'affichage }]`.
 */
export async function startTripStagesGeneration(tripId, stages, options = {}) {
  const queuedAt = Date.now();
  stages.slice(1).forEach(({ id, ...display }) => {
    const current = getTripPlanJob(tripId, id);
    if (current?.status !== "running") setJob(tripId, id, { status: "queued", startedAt: queuedAt, options: { ...options, ...display, stageId: id } });
  });
  const results = [];
  for (const [index, { id, ...display }] of stages.entries()) {
    const current = getTripPlanJob(tripId, id);
    if (index > 0 && current?.status !== "queued") {
      if (current?.status === "running") results.push(await current.promise);
      continue;
    }
    // Les visuels du voyage ne sont actualisés qu'une fois.
    results.push(await startTripPlanGeneration(tripId, { ...options, ...display, stageId: id, refreshVisuals: index === 0 && Boolean(options.refreshVisuals) }));
  }
  return results;
}

export function dismissTripPlanJob(tripId, stageId = null) {
  const status = getTripPlanJob(tripId, stageId)?.status;
  if (status !== "running" && status !== "queued") setJob(tripId, stageId, null);
}
