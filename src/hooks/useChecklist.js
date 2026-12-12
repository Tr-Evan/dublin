import { useCallback, useEffect, useRef, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { getChecklistItems } from "../services/checklistService";
import { supabase } from "../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import getErrorMessage from "../utils/getErrorMessage";

export default function useChecklist(enabled = true) {
  const { tripId } = useTrip();
  const [result, setResult] = useState({
    tripId,
    items: [],
    loading: Boolean(supabase),
    error: "",
  });
  const requestId = useRef(0);
  const isCurrent = result.tripId === tripId;

  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    if (!enabled) {
      setResult({ tripId, items: [], loading: false, error: "" });
      return;
    }
    if (!supabase) {
      setResult({ tripId, items: [], loading: false, error: "Configurez Supabase pour enregistrer et synchroniser la checklist." });
      return;
    }
    setResult((current) => current.tripId === tripId
      ? { ...current, loading: true, error: "" }
      : { tripId, items: [], loading: true, error: "" });
    try {
      const items = await getChecklistItems(tripId);
      if (request !== requestId.current) return;
      setResult({ tripId, items, loading: false, error: "" });
    } catch (loadError) {
      if (request !== requestId.current) return;
      setResult((current) => ({
        tripId,
        items: current.tripId === tripId ? current.items : [],
        loading: false,
        error: `Impossible d'actualiser la checklist. ${getErrorMessage(loadError)}`,
      }));
    }
  }, [enabled, tripId]);

  useEffect(() => {
    void refresh();
    if (!enabled || !supabase || !tripId) return undefined;
    let active = true;
    const channel = subscribeToTripChanges("departure-checklist", tripId, ["departure_checklist"], () => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [enabled, refresh, tripId]);

  const setItems = useCallback((updater) => {
    setResult((current) => {
      const currentItems = current.tripId === tripId ? current.items : [];
      return {
        tripId,
        items: typeof updater === "function" ? updater(currentItems) : updater,
        loading: false,
        error: current.tripId === tripId ? current.error : "",
      };
    });
  }, [tripId]);

  return {
    items: isCurrent ? result.items : [],
    setItems,
    loading: !isCurrent || result.loading,
    error: isCurrent ? result.error : "",
    refresh,
  };
}
