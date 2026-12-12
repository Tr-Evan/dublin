import { supabase } from "./supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

/**
 * Suggestions automatiques autour de l'hébergement (Edge Function `generate-trip-plan`).
 * Les clés Gemini / Pexels / Unsplash restent côté serveur : seul `tripId` part du navigateur,
 * avec la session de l'utilisateur, dont le rôle (`admin` ou `traveler`) est vérifié par la fonction.
 */
export async function generateTripPlan(tripId, { refreshVisuals = false } = {}) {
  if (!supabase) throw new Error("Configurez Supabase avant de générer des suggestions.");
  if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
  if (navigator.onLine === false) throw new Error("Connexion requise pour générer des suggestions.");

  const { data, error } = await supabase.functions.invoke("generate-trip-plan", { body: { tripId, refreshVisuals: Boolean(refreshVisuals) } });
  if (error) {
    // Les erreurs HTTP de la fonction portent un message lisible dans `{ error }`.
    let message = getErrorMessage(error);
    try {
      const payload = await error.context?.json?.();
      if (typeof payload?.error === "string" && payload.error.trim()) message = payload.error;
    } catch {
      // Corps absent ou non JSON : le message générique suffit.
    }
    throw new Error(message);
  }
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

/**
 * Lance (ou rejoint) la génération du voyage ; la promesse ne rejette jamais.
 * `refreshVisuals` remplace les visuels existants (ex. destination modifiée).
 */
export function startTripPlanGeneration(tripId, options = {}) {
  const current = jobs.get(tripId);
  if (current?.status === "running") return current.promise;

  const promise = generateTripPlan(tripId, options).then(
    (result) => {
      const job = { status: "done", result, finishedAt: Date.now() };
      setJob(tripId, job);
      return job;
    },
    (generationError) => {
      const job = { status: "error", error: getErrorMessage(generationError), finishedAt: Date.now() };
      setJob(tripId, job);
      return job;
    },
  );
  setJob(tripId, { status: "running", startedAt: Date.now(), promise });
  return promise;
}

export function dismissTripPlanJob(tripId) {
  if (jobs.get(tripId)?.status !== "running") setJob(tripId, null);
}
