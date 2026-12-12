import { useEffect, useMemo, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { getPlaceCategories } from "../services/placeService";
import { buildCategoryOptions } from "../utils/placeCategories";

/** Catégories proposées par le formulaire d'adresse, rechargées à chaque ouverture. */
export default function useTripCategories(enabled) {
  const { tripId } = useTrip();
  const [result, setResult] = useState({ tripId, rows: [] });

  useEffect(() => {
    if (!enabled || !tripId) return undefined;
    let active = true;
    void getPlaceCategories(tripId).then((rows) => {
      if (active) setResult({ tripId, rows });
    });
    return () => { active = false; };
  }, [enabled, tripId]);

  return useMemo(() => buildCategoryOptions(result.tripId === tripId ? result.rows : []), [result, tripId]);
}
