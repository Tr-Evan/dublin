import { useEffect, useMemo, useState } from "react";
import { useTrip } from "../contexts/TripContext";
import { geocodePlace, getKnownPlaceCoordinates, getPlaceGeocodeKey } from "../services/geocodeService";
import { distanceInMeters, formatProximity } from "../utils/distance";
import { toCoordinates } from "../utils/tripDetails";
import useTripCoordinates from "./useTripCoordinates";

// Espacement des requêtes : Photon est un service public partagé.
const REQUEST_GAP_MS = 250;

/**
 * Position des adresses et distance depuis l'hébergement.
 * `stage` (voyage multi-étapes) : distances depuis l'hébergement de cette étape, géocodage centré
 * sur sa ville ; sinon l'hébergement et la destination du voyage.
 * Le géocodage ne démarre que si l'hébergement est géolocalisé, ou si `locate` (vue carte) le demande.
 */
export default function usePlaceDistances(places, { locate = false, stage = null } = {}) {
  const { trip } = useTrip();
  const stageId = stage?.id ?? null;
  const stageDestination = stage?.destination ?? "";
  const stageLat = stage?.destinationLat ?? null;
  const stageLng = stage?.destinationLng ?? null;
  // Pseudo-voyage centré sur la ville de l'étape, pour le géocodage de destination partagé.
  const area = useMemo(() => (stage
    ? { id: stageId ?? trip?.id, destination: stageDestination, destination_lat: stageLat, destination_lng: stageLng }
    : trip), [Boolean(stage), stageId, stageDestination, stageLat, stageLng, trip]);
  const trips = useMemo(() => (area ? [area] : []), [area]);
  const destination = useTripCoordinates(trips)[area?.id] ?? null;
  const hotelPoint = stage
    ? stage.hasAccommodation ? toCoordinates(stage.accommodationLat, stage.accommodationLng) : null
    : trip?.hasAccommodation ? toCoordinates(trip.accommodationLat, trip.accommodationLng) : null;
  const hotelKey = hotelPoint ? `${hotelPoint.lat},${hotelPoint.lng}` : "";
  const nearPoint = hotelPoint ?? destination;
  const nearKey = nearPoint ? `${nearPoint.lat},${nearPoint.lng}` : "";
  const hotel = useMemo(() => hotelPoint, [hotelKey]);
  const near = useMemo(() => nearPoint, [nearKey]);
  const enabled = Boolean(near) && (locate || Boolean(hotel));
  const [resolved, setResolved] = useState({});

  const entries = useMemo(() => (near
    // Lieux suggérés : coordonnées OpenStreetMap enregistrées, aucun géocodage nécessaire.
    ? places.map((place) => ({ place, key: getPlaceGeocodeKey(place, near), known: toCoordinates(place.latitude, place.longitude) ?? getKnownPlaceCoordinates(place, near) }))
    // Zone inconnue : seules les coordonnées déjà enregistrées sont utilisables.
    : places.flatMap((place) => {
      const known = toCoordinates(place.latitude, place.longitude);
      return known ? [{ place, key: `stored:${place.id}`, known }] : [];
    })), [places, near]);

  // Clé stable : un rafraîchissement des adresses ne relance pas la file si rien n'est nouveau.
  const pendingKey = enabled
    ? entries.filter(({ known, key }) => known === undefined && !(key in resolved)).map(({ key }) => key).join("\n")
    : "";

  useEffect(() => {
    if (!pendingKey || navigator.onLine === false) return undefined;
    const controller = new AbortController();
    const queue = entries.filter(({ known, key }) => known === undefined && !(key in resolved));
    void (async () => {
      for (const { place, key } of queue) {
        let coordinates = null;
        try {
          coordinates = await geocodePlace(place, near, controller.signal);
        } catch (geocodeError) {
          if (controller.signal.aborted) return;
          console.warn(`Impossible de localiser « ${place.name} ».`, geocodeError);
        }
        if (controller.signal.aborted) return;
        setResolved((current) => ({ ...current, [key]: coordinates }));
        await new Promise((resolve) => window.setTimeout(resolve, REQUEST_GAP_MS));
        if (controller.signal.aborted) return;
      }
    })();
    return () => controller.abort();
    // La file est figée au lancement : seules les nouvelles adresses (ou la zone) la relancent.
  }, [entries.map(({ key }) => key).join("\n"), enabled]);

  return useMemo(() => {
    const coordinates = new Map();
    const proximity = new Map();
    for (const { place, key, known } of entries) {
      const point = known ?? resolved[key];
      if (!point) continue;
      coordinates.set(place.id, point);
      if (hotel) {
        const meters = distanceInMeters(hotel, point);
        proximity.set(place.id, { meters, label: formatProximity(meters) });
      }
    }
    const locating = enabled && navigator.onLine !== false && entries.some(({ key, known }) => known === undefined && !(key in resolved));
    return { coordinates, proximity, hotel, near, locating };
  }, [entries, resolved, hotel, near, enabled]);
}
