import { useCallback, useSyncExternalStore } from "react";
import { dismissTripPlanJob, getTripPlanJob, startTripPlanGeneration, subscribeTripPlanJobs } from "../services/tripPlanService";

/** État de la génération automatique d'un voyage : `null`, ou `{ status: running | done | error, … }`. */
export default function useTripPlanGeneration(tripId) {
  const job = useSyncExternalStore(subscribeTripPlanJobs, () => (tripId ? getTripPlanJob(tripId) : null));
  const start = useCallback(() => startTripPlanGeneration(tripId), [tripId]);
  const dismiss = useCallback(() => dismissTripPlanJob(tripId), [tripId]);
  return { job, running: job?.status === "running", start, dismiss };
}
