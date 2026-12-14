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
  if (navigator.onLine === false) throw new TripPlanError("Connexion requise pour générer des suggestions.", { code: "OFFLINE" });

  const invocation = supabase.functions.invoke("generate-trip-plan", {
    body: { tripId, refreshVisuals: Boolean(refreshVisuals), force: Boolean(force), ...(stageId ? { stageId } : {}) },
  });
  const { data, error } = await withTimeout(invocation, STAGE_TIMEOUT_MS);
  if (error) throw await readFunctionError(error);
  // Déploiement antérieur aux étapes : `stageId` ignoré, les lieux partent sur la première étape
  // et le verrou commun au voyage refuse l'étape suivante (« Une génération vient d'être lancée »).
  if (stageId && data && typeof data === "object" && (data.stageId ?? null) !== stageId) {
    console.warn("generate-trip-plan ne gère pas les étapes : redéployez la fonction (supabase functions deploy generate-trip-plan).", data);
    return {
      ...data,
      outdated: true,
      warnings: [...(Array.isArray(data.warnings) ? data.warnings : []), "La fonction de génération déployée ne connaît pas les étapes : ces suggestions ont pu être rattachées à la première étape."],
    };
  }
  return data;
}

// Les Edge Functions sont coupées vers 150 s : au-delà, la réponse ne viendra plus.
const STAGE_TIMEOUT_MS = 170_000;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => reject(new TripPlanError("La génération ne répond plus (délai dépassé).", { code: "TIMEOUT" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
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
        errorDetails: generationError?.details ?? null,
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

/* ------------------------------------------------------------------------------------------ */
/*
 * Génération de toutes les étapes d'un voyage (« run ») : une étape après l'autre, chacune avec
 * son propre `stageId` (jamais les lieux d'une étape sur une autre), de nouveaux essais sur les
 * erreurs passagères, et un suivi lisible (« Étape 2/3 : Galway ») pour la scène plein écran.
 * Un run par voyage. `phase` (scène plein écran, runs `immersive` seulement) :
 *   generating → ready (données rechargées) → revealed (page du voyage rendue sous la scène) → closed.
 */

const MAX_ATTEMPTS = 3;
// Erreurs définitives : un nouvel essai donnerait la même réponse.
const FINAL_ERROR_CODES = new Set(["SCHEMA_OUTDATED", "PLACES_INSERT_FAILED", "STAGE_NOT_FOUND", "OFFLINE"]);

const runs = new Map();
const runListeners = new Set();

function emitRuns() {
  for (const listener of runListeners) listener();
}

function patchRun(tripId, patch) {
  const run = runs.get(tripId);
  if (!run) return null;
  const next = typeof patch === "function" ? patch(run) : { ...run, ...patch };
  runs.set(tripId, next);
  emitRuns();
  return next;
}

function patchRunStage(tripId, index, patch) {
  return patchRun(tripId, (run) => ({ ...run, stages: run.stages.map((stage, position) => (position === index ? { ...stage, ...patch } : stage)) }));
}

const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Délai avant un nouvel essai, ou `null` si l'erreur est définitive. */
function retryDelay(job, attempt) {
  if (FINAL_ERROR_CODES.has(job.errorCode)) return null;
  if (job.errorCode === "COOLDOWN") return Math.min(65, Math.max(5, Number(job.errorDetails?.retryAfterSeconds) || 30)) * 1000 + 1500;
  // Requête ou droits refusés : inutile d'insister.
  if ([400, 401, 403, 404, 405, 409].includes(job.errorStatus)) return null;
  // Réseau, délai dépassé, 5xx, relais Supabase : courte pause croissante.
  return 4000 * attempt;
}

/** Génère une étape, avec jusqu'à `MAX_ATTEMPTS` essais ; ne rejette jamais. */
async function generateStageWithRetry(tripId, options, onRetry) {
  let job = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    job = await startTripPlanGeneration(tripId, options);
    if (job?.status !== "error" || attempt === MAX_ATTEMPTS) break;
    const delay = retryDelay(job, attempt);
    if (delay === null) break;
    onRetry?.(attempt + 1);
    setJob(tripId, options.stageId ?? null, { status: "queued", retrying: true, startedAt: Date.now(), options });
    await wait(delay);
  }
  return job;
}

export function subscribeTripGenerationRuns(listener) {
  runListeners.add(listener);
  return () => runListeners.delete(listener);
}

export function getTripGenerationRun(tripId) {
  return runs.get(tripId) ?? null;
}

/** Le run affiché en plein écran (au plus un à la fois), ou `null`. */
export function getImmersiveTripGenerationRun() {
  for (const run of runs.values()) if (run.immersive && run.phase !== "closed") return run;
  return null;
}

/**
 * Lance la génération de `stages` (`[{ id, city?, label?, ...options d'affichage }]`, `id: null`
 * pour un voyage sans étape enregistrée), l'une après l'autre. `options.immersive` : la scène du
 * carnet reste en plein écran jusqu'à la fin ; `options.display` : `{ title, destination, color,
 * themeMode }` pour l'habiller. Les autres options (`force`, `refreshVisuals`) vont à la fonction.
 * Renvoie une promesse (jamais rejetée) des générations terminées, une par étape.
 */
export function startTripGenerationRun(tripId, stages, options = {}) {
  const { immersive = false, display = {}, ...generation } = options;
  if (!tripId || !stages?.length) return Promise.resolve([]);
  const current = runs.get(tripId);
  // Un run déjà en cours : le suivant attend la fin du premier (jamais deux appels simultanés).
  if (current?.status === "running") return current.promise.then(() => startTripGenerationRun(tripId, stages, options));

  const startedAt = Date.now();
  runs.set(tripId, {
    id: `${tripId}:${startedAt}`,
    tripId,
    immersive: Boolean(immersive),
    phase: "generating",
    status: "running",
    startedAt,
    finishedAt: null,
    title: display.title ?? "",
    destination: display.destination ?? "",
    color: display.color ?? null,
    themeMode: display.themeMode ?? "light",
    stages: stages.map(({ id = null, city = "", label = "" }, index) => ({
      id, index, city, label, status: "pending", attempt: 1, startedAt: null, finishedAt: null, inserted: 0, error: "", warnings: [],
    })),
  });
  emitRuns();

  // Les étapes suivantes apparaissent « en attente » dans leurs indicateurs (Explorer).
  stages.slice(1).forEach(({ id, city, label, ...stageDisplay }) => {
    if (id && getTripPlanJob(tripId, id)?.status !== "running") {
      setJob(tripId, id, { status: "queued", startedAt, options: { ...generation, ...stageDisplay, stageId: id } });
    }
  });

  const promise = (async () => {
    const results = [];
    for (const [index, { id = null, city, label, ...stageDisplay }] of stages.entries()) {
      patchRunStage(tripId, index, { status: "running", startedAt: Date.now() });
      const existing = getTripPlanJob(tripId, id);
      let job;
      if (existing?.status === "running") job = await existing.promise;
      // Étape lancée à la main pendant ce run et déjà terminée : pas relancée.
      else if (existing?.status === "done" && existing.startedAt >= startedAt) job = existing;
      else {
        // Les visuels du voyage ne sont actualisés qu'une fois.
        const stageOptions = { ...generation, ...stageDisplay, stageId: id, refreshVisuals: index === 0 && Boolean(generation.refreshVisuals) };
        job = await generateStageWithRetry(tripId, stageOptions, (attempt) => patchRunStage(tripId, index, { status: "retrying", attempt }));
      }
      const done = job?.status === "done";
      patchRunStage(tripId, index, {
        status: done ? "done" : "error",
        finishedAt: Date.now(),
        inserted: done ? job.result?.inserted ?? 0 : 0,
        error: done ? "" : job?.error ?? "Génération interrompue.",
        warnings: done && Array.isArray(job.result?.warnings) ? job.result.warnings : [],
      });
      results.push(job);
    }
    patchRun(tripId, { status: "done", finishedAt: Date.now() });
    return results;
  })();
  patchRun(tripId, { promise });
  return promise;
}

/** Compatibilité : génération séquentielle des étapes, sans scène plein écran. */
export function startTripStagesGeneration(tripId, stages, options = {}) {
  return startTripGenerationRun(tripId, stages, { ...options, immersive: false });
}

/** Données du voyage rechargées après le run : la scène peut jouer sa finale. */
export function markTripGenerationReady(tripId) {
  const run = runs.get(tripId);
  if (run?.status === "done" && run.phase === "generating") patchRun(tripId, { phase: "ready" });
}

/** La page du voyage peut être rendue (sous la scène, qui s'efface ensuite). */
export function revealTripGeneration(tripId) {
  const run = runs.get(tripId);
  if (run && (run.phase === "generating" || run.phase === "ready")) patchRun(tripId, { phase: "revealed" });
}

/**
 * Fin de la scène plein écran : à la fin de la finale, ou « Continuer sans attendre » (la
 * génération se poursuit alors en arrière-plan, suivie par les indicateurs habituels).
 */
export function closeTripGenerationScene(tripId) {
  const run = runs.get(tripId);
  if (run && run.phase !== "closed") patchRun(tripId, { phase: "closed", immersive: false });
}

export function dismissTripPlanJob(tripId, stageId = null) {
  const status = getTripPlanJob(tripId, stageId)?.status;
  if (status !== "running" && status !== "queued") setJob(tripId, stageId, null);
}
