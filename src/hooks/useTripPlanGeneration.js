import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  dismissTripPlanJob, getImmersiveTripGenerationRun, getTripGenerationRun, getTripPlanJob, getTripPlanJobs, pickLatestTripPlanJob,
  startTripPlanGeneration, subscribeTripGenerationRuns, subscribeTripPlanJobs,
} from "../services/tripPlanService";

/**
 * État de la génération automatique d'un voyage, ou d'une de ses étapes (`stageId`) :
 * `null`, ou `{ status: queued | running | done | error, … }`.
 */
export default function useTripPlanGeneration(tripId, stageId = null) {
  const job = useSyncExternalStore(subscribeTripPlanJobs, () => (tripId ? getTripPlanJob(tripId, stageId) : null));
  // `start({ force: true })` : « Régénérer les suggestions » (remplace les suggestions automatiques libres).
  const start = useCallback((options = {}) => startTripPlanGeneration(tripId, { stageId, ...options }), [tripId, stageId]);
  const dismiss = useCallback(() => dismissTripPlanJob(tripId, stageId), [tripId, stageId]);
  const running = job?.status === "running";
  const queued = job?.status === "queued";
  return { job, running, queued, busy: running || queued, start, dismiss };
}

const NO_JOBS = [];

/** Toutes les générations du voyage (toutes étapes) et celle à mettre en avant (`latest`). */
export function useTripPlanJobs(tripId) {
  const jobs = useSyncExternalStore(subscribeTripPlanJobs, () => (tripId ? getTripPlanJobs(tripId) : NO_JOBS));
  const latest = useMemo(() => pickLatestTripPlanJob(jobs), [jobs]);
  return { jobs, latest };
}

/** Génération de toutes les étapes du voyage (`startTripGenerationRun`), ou `null`. */
export function useTripGenerationRun(tripId) {
  return useSyncExternalStore(subscribeTripGenerationRuns, () => (tripId ? getTripGenerationRun(tripId) : null));
}

/** Run affiché en plein écran (création d'un voyage), ou `null`. */
export function useImmersiveTripGeneration() {
  return useSyncExternalStore(subscribeTripGenerationRuns, getImmersiveTripGenerationRun);
}
