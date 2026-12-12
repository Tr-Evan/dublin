import { TRAVEL_RADIUS_OPTIONS } from "./tripDetails";

const MOBILITY_LABELS = { walk: "À pied", public_transport: "Transports en commun", train: "Train", car: "Voiture", bike: "Vélo" };
const INTEREST_LABELS = { food: "Gastronomie", culture: "Culture & musées", nightlife: "Vie nocturne", nature: "Nature", offbeat: "Insolite" };

/**
 * Contrat d'entrée du futur moteur de recommandation locale : point d'ancrage
 * (hébergement, sinon destination), rayon, mobilité et centres d'intérêt.
 * Rien n'est envoyé à un service externe.
 */
export function buildRecommendationContext(trip) {
  const hasHotel = trip.hasAccommodation && Boolean(trip.accommodationName || trip.accommodationAddress);
  return {
    tripId: trip.id,
    anchor: hasHotel
      ? { type: "accommodation", label: trip.accommodationName || trip.accommodationAddress, lat: trip.accommodationLat, lng: trip.accommodationLng }
      : { type: "destination", label: trip.destination, lat: trip.destinationLat, lng: trip.destinationLng },
    radiusLabel: TRAVEL_RADIUS_OPTIONS.find((option) => option.value === trip.travelRadius)?.label ?? null,
    mobility: trip.mobilityPreferences.map((value) => MOBILITY_LABELS[value]).filter(Boolean),
    interests: trip.interests.map((value) => ({ value, label: INTEREST_LABELS[value] })),
  };
}
