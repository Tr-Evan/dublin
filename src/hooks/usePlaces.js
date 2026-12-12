import { useCallback, useEffect, useRef, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { getCachedPlaces, getPlaces } from "../services/placeService";
import { supabase } from "../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import getErrorMessage from "../utils/getErrorMessage";

export default function usePlaces(kind) {
  const { tripId, role } = useTrip();
  const [result, setResult] = useState(() => ({
    tripId,
    kind,
    places: supabase ? getCachedPlaces(tripId, kind) : [],
    loading: Boolean(supabase),
    error: "",
  }));
  const requestId = useRef(0);
  const isCurrent = result.tripId === tripId && result.kind === kind;

  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    if (!supabase) {
      setResult({ tripId, kind, places: [], loading: false, error: "" });
      return;
    }
    if (!tripId || !role) {
      setResult({ tripId, kind, places: [], loading: false, error: "Aucun voyage accessible n'est sélectionné." });
      return;
    }
    setResult((current) => current.tripId === tripId && current.kind === kind
      ? { ...current, loading: true, error: "" }
      : { tripId, kind, places: getCachedPlaces(tripId, kind), loading: true, error: "" });
    try {
      const places = await getPlaces(tripId, kind);
      if (request !== requestId.current) return;
      setResult({ tripId, kind, places, loading: false, error: "" });
    } catch (loadError) {
      if (request !== requestId.current) return;
      const cachedPlaces = getCachedPlaces(tripId, kind);
      setResult({
        tripId,
        kind,
        places: cachedPlaces,
        loading: false,
        error: `Impossible de charger les adresses. ${getErrorMessage(loadError)}`,
      });
    }
  }, [tripId, role, kind]);

  useEffect(() => {
    void refresh();
    if (!supabase || !tripId || !role) return undefined;

    let active = true;
    const channel = subscribeToTripChanges(`places-${kind}`, tripId, ["places"], () => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [tripId, role, kind, refresh]);

  return {
    places: isCurrent ? result.places : [],
    loading: !isCurrent || result.loading,
    error: isCurrent ? result.error : "",
    refresh,
  };
}
