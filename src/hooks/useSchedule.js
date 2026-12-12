import { useCallback, useEffect, useRef, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { getSchedule } from "../services/familyService";
import { supabase } from "../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import getErrorMessage from "../utils/getErrorMessage";

export default function useSchedule() {
  const { tripId } = useTrip();
  const [result, setResult] = useState({ tripId, schedule: [], loading: Boolean(supabase), error: "" });
  const requestId = useRef(0);
  const isCurrent = result.tripId === tripId;

  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    if (!supabase) {
      setResult({ tripId, schedule: [], loading: false, error: "" });
      return;
    }
    if (!tripId) {
      setResult({ tripId, schedule: [], loading: false, error: "Aucun voyage n'est sélectionné." });
      return;
    }
    setResult((current) => current.tripId === tripId
      ? { ...current, loading: true, error: "" }
      : { tripId, schedule: [], loading: true, error: "" });
    try {
      const schedule = await getSchedule(tripId);
      if (request !== requestId.current) return;
      setResult({ tripId, schedule, loading: false, error: "" });
    } catch (loadError) {
      if (request !== requestId.current) return;
      setResult({ tripId, schedule: [], loading: false, error: `Impossible de charger le programme. ${getErrorMessage(loadError)}` });
    }
  }, [tripId]);

  useEffect(() => {
    if (!supabase || !tripId) return undefined;
    void refresh();
    let active = true;
    const channel = subscribeToTripChanges("family-itinerary", tripId, ["day_schedule"], () => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [refresh, tripId]);

  return {
    schedule: isCurrent ? result.schedule : [],
    loading: !isCurrent || result.loading,
    error: isCurrent ? result.error : "",
    refresh,
  };
}
