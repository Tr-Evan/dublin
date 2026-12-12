import { useEffect, useMemo, useState } from "react";
import { geocodeDestination, getKnownCoordinates } from "../services/geocodeService";

/**
 * Coordonnées `{ [tripId]: { lat, lng } }` des voyages.
 * Le cache est lu immédiatement ; les destinations inconnues sont géocodées une par une, en ligne seulement.
 */
export default function useTripCoordinates(trips) {
  const [fetched, setFetched] = useState({});

  const known = useMemo(() => {
    const result = {};
    for (const trip of trips) {
      const coordinates = fetched[trip.destination] ?? getKnownCoordinates(trip);
      if (coordinates) result[trip.id] = coordinates;
    }
    return result;
  }, [trips, fetched]);

  // Clé stable : ne dépend que des voyages, pas des résultats déjà obtenus (la boucle n'est pas relancée à chaque réponse).
  const pendingKey = useMemo(() => [...new Set(trips
    .filter((trip) => getKnownCoordinates(trip) === undefined)
    .map((trip) => trip.destination))].join("\n"), [trips]);

  useEffect(() => {
    if (!pendingKey || (typeof navigator !== "undefined" && navigator.onLine === false)) return undefined;
    const controller = new AbortController();
    void (async () => {
      for (const destination of pendingKey.split("\n")) {
        try {
          const coordinates = await geocodeDestination(destination, controller.signal);
          if (controller.signal.aborted) return;
          setFetched((current) => ({ ...current, [destination]: coordinates }));
        } catch {
          if (controller.signal.aborted) return;
          // Échec réseau : on ne bloque pas les autres destinations, nouvelle tentative au prochain chargement.
          setFetched((current) => ({ ...current, [destination]: null }));
        }
      }
    })();
    return () => controller.abort();
  }, [pendingKey]);

  return known;
}
