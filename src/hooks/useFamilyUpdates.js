import { useCallback, useEffect, useRef, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { getCachedFamilyUpdates, getFamilyUpdates } from "../services/timelineService";
import { supabase } from "../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import getErrorMessage from "../utils/getErrorMessage";

export default function useFamilyUpdates() {
  const { tripId } = useTrip();
  const [result, setResult] = useState(() => ({
    tripId,
    updates: getCachedFamilyUpdates(tripId).filter((update) => update.trip_id === tripId),
    loading: Boolean(supabase),
    error: "",
  }));
  const requestId = useRef(0);
  const isCurrent = result.tripId === tripId;

  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    if (!supabase) {
      setResult({ tripId, updates: [], loading: false, error: "" });
      return;
    }
    if (!tripId) {
      setResult({ tripId, updates: [], loading: false, error: "Aucun voyage n'est sélectionné." });
      return;
    }
    setResult((current) => current.tripId === tripId
      ? { ...current, loading: true, error: "" }
      : { tripId, updates: getCachedFamilyUpdates(tripId).filter((update) => update.trip_id === tripId), loading: true, error: "" });
    try {
      const updates = await getFamilyUpdates(tripId);
      if (request !== requestId.current) return;
      setResult({ tripId, updates, loading: false, error: "" });
    } catch (loadError) {
      if (request !== requestId.current) return;
      const cached = navigator.onLine === false
        ? getCachedFamilyUpdates(tripId).filter((update) => update.trip_id === tripId)
        : [];
      setResult({
        tripId,
        updates: cached,
        loading: false,
        error: `Impossible d'actualiser le journal. ${getErrorMessage(loadError)}`,
      });
    }
  }, [tripId]);

  useEffect(() => {
    void refresh();
    if (!supabase || !tripId) return undefined;
    let active = true;
    const channel = subscribeToTripChanges("journal", tripId, ["journal_posts"], () => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [refresh, tripId]);

  const setUpdates = useCallback((updater) => {
    setResult((current) => {
      const currentUpdates = current.tripId === tripId ? current.updates : [];
      return {
        tripId,
        updates: typeof updater === "function" ? updater(currentUpdates) : updater,
        loading: false,
        error: current.tripId === tripId ? current.error : "",
      };
    });
  }, [tripId]);

  const cachedUpdates = isCurrent
    ? result.updates
    : getCachedFamilyUpdates(tripId).filter((update) => update.trip_id === tripId);
  return {
    updates: cachedUpdates,
    setUpdates,
    loading: !isCurrent || result.loading,
    error: isCurrent ? result.error : "",
    refresh,
  };
}
