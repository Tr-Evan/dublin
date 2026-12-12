const EARTH_RADIUS_M = 6_371_000;
// Un trajet à pied est en moyenne ~30 % plus long que la ligne droite, à ~4,8 km/h.
const DETOUR_FACTOR = 1.3;
const WALK_METERS_PER_MINUTE = 80;
const MAX_WALK_MINUTES = 45;

export function distanceInMeters(first, second) {
  const radians = (degrees) => degrees * (Math.PI / 180);
  const latitudeDelta = radians(second.lat - first.lat);
  const longitudeDelta = radians(second.lng - first.lng);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(first.lat)) * Math.cos(radians(second.lat)) * Math.sin(longitudeDelta / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

/** « ≈ 850 m · 14 min à pied » — estimation à vol d'oiseau, jamais un itinéraire. */
export function formatProximity(meters) {
  const distance = meters < 950
    ? `${Math.max(50, Math.round(meters / 50) * 50)} m`
    : `${(meters / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`;
  const minutes = Math.max(1, Math.round((meters * DETOUR_FACTOR) / WALK_METERS_PER_MINUTE));
  return minutes <= MAX_WALK_MINUTES ? `≈ ${distance} · ${minutes} min à pied` : `≈ ${distance}`;
}
