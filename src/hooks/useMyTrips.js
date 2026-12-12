import { useEffect, useState } from "react";
import { useAdminAuth } from "../auth/AdminAuth";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";

/** Voyages de l'utilisateur, chargés seulement quand `enabled` (ouverture de la recherche). */
export default function useMyTrips(enabled) {
  const { session } = useAdminAuth();
  const userId = session?.user?.id;
  const [result, setResult] = useState({ userId: null, trips: [], error: "" });

  useEffect(() => {
    if (!enabled || !supabase || !userId) return undefined;
    let active = true;
    void supabase
      .from("trip_members")
      .select("role, trip:trips(id, title, destination, start_date)")
      .eq("user_id", userId)
      .then(({ data, error }) => {
        if (!active) return;
        const trips = (data ?? [])
          .filter((membership) => membership.trip)
          .map(({ trip, role }) => ({ ...trip, role }))
          .sort((first, second) => first.start_date.localeCompare(second.start_date));
        setResult({ userId, trips, error: error ? `Impossible de charger vos voyages : ${getErrorMessage(error)}` : "" });
      });
    return () => { active = false; };
  }, [enabled, userId]);

  return result.userId === userId ? { ...result, loading: false } : { trips: [], error: "", loading: Boolean(enabled && userId) };
}
