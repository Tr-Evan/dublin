import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useTrip } from "../contexts/TripContext";
import { supabase } from "../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import { decorateStages, getCachedStages, getTripStages, pickActiveStage, stageFromTrip } from "../services/tripStageService";
import getErrorMessage from "../utils/getErrorMessage";
import { todayISO } from "../utils/tripStatus";

/*
 * Étapes du voyage partagées entre composants (Explorer, accueil, boutons de génération) :
 * une seule requête et un seul canal Realtime par voyage, quel que soit le nombre d'abonnés.
 */
const stores = new Map();
const IDLE = { stages: [], available: false, loading: false, error: "" };

function storeFor(tripId) {
  let store = stores.get(tripId);
  if (!store) {
    store = {
      state: { stages: getCachedStages(tripId), available: true, loading: true, error: "" },
      listeners: new Set(),
      channel: null,
      request: 0,
    };
    stores.set(tripId, store);
  }
  return store;
}

function emit(store) {
  for (const listener of store.listeners) listener();
}

/** Recharge les étapes d'un voyage (après un enregistrement ou une génération qui les a géocodées). */
export async function refreshTripStages(tripId) {
  if (!tripId || !supabase) return;
  const store = storeFor(tripId);
  const request = ++store.request;
  if (!store.state.loading) {
    store.state = { ...store.state, loading: true };
    emit(store);
  }
  try {
    const { stages, available } = await getTripStages(tripId);
    if (request !== store.request) return;
    store.state = { stages, available, loading: false, error: "" };
  } catch (loadError) {
    if (request !== store.request) return;
    store.state = { stages: getCachedStages(tripId), available: true, loading: false, error: `Impossible de charger les étapes. ${getErrorMessage(loadError)}` };
  }
  emit(store);
}

function subscribe(tripId, listener) {
  const store = storeFor(tripId);
  store.listeners.add(listener);
  if (store.listeners.size === 1) {
    void refreshTripStages(tripId);
    store.channel = subscribeToTripChanges("trip-stages", tripId, ["trip_stages"], () => void refreshTripStages(tripId));
  }
  return () => {
    store.listeners.delete(listener);
    if (!store.listeners.size) {
      removeTripChangesChannel(store.channel);
      store.channel = null;
    }
  };
}

/**
 * Étapes du voyage courant, décorées (`index`, `label`, `shortLabel`, `city`).
 * Toujours au moins une étape : sans ligne en base, l'étape implicite reprend le voyage.
 * `activeStage` : l'étape en cours aujourd'hui, sinon la première.
 */
export default function useTripStages() {
  const { trip, tripId, role } = useTrip();
  const enabled = Boolean(supabase && tripId && role);
  const subscribeToStore = useCallback((listener) => (enabled ? subscribe(tripId, listener) : () => {}), [enabled, tripId]);
  const state = useSyncExternalStore(subscribeToStore, () => (enabled ? storeFor(tripId).state : IDLE));

  const fallback = useMemo(() => stageFromTrip(trip), [trip]);
  const stages = useMemo(() => decorateStages(state.stages.length ? state.stages : [fallback]), [state.stages, fallback]);
  const activeStage = useMemo(() => pickActiveStage(stages, todayISO()), [stages]);
  const refresh = useCallback(() => refreshTripStages(tripId), [tripId]);

  return {
    stages,
    activeStage,
    isMultiStage: stages.length > 1,
    available: state.available,
    loading: state.loading,
    error: state.error,
    refresh,
  };
}
