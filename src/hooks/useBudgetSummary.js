import { useEffect, useState } from "react";
import { getExpenses } from "../services/budgetService";
import { removeTripChangesChannel, subscribeToTripChanges } from "../services/realtimeService";
import { supabase } from "../services/supabaseClient";
import { getTripMembers } from "../services/tripMembersService";
import getErrorMessage from "../utils/getErrorMessage";

const empty = { expenses: [], members: [] };

/** Dépenses et membres d'un voyage. À n'appeler que pour les rôles `admin` et `traveler`. */
export default function useBudgetSummary(tripId) {
  const [result, setResult] = useState({ tripId, ...empty, loading: true, error: "" });

  useEffect(() => {
    let active = true;
    let latestRequest = 0;

    async function refresh() {
      const request = ++latestRequest;
      try {
        const [expenses, members] = await Promise.all([getExpenses(tripId), getTripMembers(tripId)]);
        if (active && request === latestRequest) setResult({ tripId, expenses, members, loading: false, error: "" });
      } catch (loadError) {
        if (!active || request !== latestRequest) return;
        setResult({ tripId, ...empty, loading: false, error: `Impossible de charger le budget. ${getErrorMessage(loadError)}` });
      }
    }

    void refresh();
    const channel = supabase
      ? subscribeToTripChanges("home-budget", tripId, ["expenses", "trip_members"], () => void refresh())
      : null;
    return () => {
      active = false;
      removeTripChangesChannel(channel);
    };
  }, [tripId]);

  return result.tripId === tripId ? result : { tripId, ...empty, loading: true, error: "" };
}
