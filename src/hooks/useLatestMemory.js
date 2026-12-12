import { useEffect, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import { supabase } from "../services/supabaseClient";
import { getCachedFamilyUpdates, getLatestFamilyUpdate } from "../services/timelineService";
import getErrorMessage from "../utils/getErrorMessage";

function readCachedMemory(tripId) {
  const updates = getCachedFamilyUpdates(tripId).filter((update) => update.trip_id === tripId);
  return { update: updates[updates.length - 1] ?? null, count: updates.length };
}

export default function useLatestMemory() {
  const { tripId } = useTrip();
  const [result, setResult] = useState(() => ({ tripId, ...readCachedMemory(tripId), loading: Boolean(supabase), error: "" }));
  const isCurrent = result.tripId === tripId;

  useEffect(() => {
    if (!supabase || !tripId) return undefined;
    let active = true;
    let latestRequest = 0;

    async function refresh() {
      const request = ++latestRequest;
      try {
        const memory = await getLatestFamilyUpdate(tripId);
        if (active && request === latestRequest) setResult({ tripId, ...memory, loading: false, error: "" });
      } catch (loadError) {
        if (!active || request !== latestRequest) return;
        setResult({
          tripId,
          ...readCachedMemory(tripId),
          loading: false,
          error: `Impossible d'actualiser le journal. ${getErrorMessage(loadError)}`,
        });
      }
    }

    void refresh();
    const channel = subscribeToTripChanges("home-journal", tripId, ["journal_posts"], () => void refresh());
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [tripId]);

  return isCurrent ? result : { tripId, ...readCachedMemory(tripId), loading: true, error: "" };
}
