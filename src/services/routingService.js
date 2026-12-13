/**
 * Itinéraires réels (API OSRM, sans clé), mis en cache en mémoire.
 * Le serveur de démonstration router.project-osrm.org ne calcule que la voiture, quel que soit le profil demandé :
 * la marche et le vélo passent par les serveurs OSRM de FOSSGIS (routing.openstreetmap.de).
 */
const SERVERS = {
  foot: "https://routing.openstreetmap.de/routed-foot/route/v1/driving",
  bike: "https://routing.openstreetmap.de/routed-bike/route/v1/driving",
  car: "https://router.project-osrm.org/route/v1/driving",
};
const PROFILE_LABELS = { foot: "à pied", bike: "à vélo", car: "en voiture" };
// Charte des serveurs publics : une requête par seconde au plus.
const MIN_INTERVAL_MS = 1000;
const TIMEOUT_MS = 6000;
// Au-delà, le mode automatique passe de la marche à la voiture.
const MAX_WALK_METERS = 2500;

const cache = new Map();
let nextSlot = 0;

/**
 * Profil de trajet : le mode choisi à l'écran prime, puis la préférence du voyage, sinon la distance à vol d'oiseau.
 * `transit` : aucun calcul public disponible, le tracé voiture sert d'approximation et sa durée ne doit pas être affichée.
 */
export function getRouteProfile(mode, preference, meters) {
  const value = String((mode && mode !== "auto" ? mode : preference) ?? "").toLowerCase();
  if (/transit|transport|public|bus|metro|tram/.test(value)) return { profile: "car", transit: true };
  if (/bik|cycl|v[eé]lo/.test(value)) return { profile: "bike", transit: false };
  if (/walk|foot|pied|march/.test(value)) return { profile: "foot", transit: false };
  if (/car|driv|voiture|taxi/.test(value)) return { profile: "car", transit: false };
  return { profile: meters <= MAX_WALK_METERS ? "foot" : "car", transit: false };
}

export function formatRoute({ seconds, meters }, profile) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const duration = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
  const distance = meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
  return `${duration} ${PROFILE_LABELS[profile]} · ${distance}`;
}

export function getRouteKey(from, to, profile) {
  return `${profile}:${from.lng.toFixed(5)},${from.lat.toFixed(5)};${to.lng.toFixed(5)},${to.lat.toFixed(5)}`;
}

export const getCachedRoute = (key) => cache.get(key) ?? null;

/** Attend son tour ; une demande abandonnée entre-temps ne consomme pas de créneau. */
async function waitTurn(signal) {
  while (Date.now() < nextSlot) {
    await new Promise((resolve) => setTimeout(resolve, nextSlot - Date.now()));
    signal?.throwIfAborted();
  }
  signal?.throwIfAborted();
  nextSlot = Date.now() + MIN_INTERVAL_MS;
}

/** @returns {Promise<{path:Array<[number,number]>,meters:number,seconds:number}>} `path` au format Leaflet [lat, lng]. */
export async function fetchRoute(from, to, profile, signal) {
  const key = getRouteKey(from, to, profile);
  if (cache.has(key)) return cache.get(key);
  await waitTurn(signal);
  if (cache.has(key)) return cache.get(key);

  const coordinates = key.slice(profile.length + 1);
  const response = await fetch(`${SERVERS[profile]}/${coordinates}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Le service d'itinéraires répond ${response.status}.`);
  const { routes } = await response.json();
  const best = routes?.[0];
  if (!best?.geometry?.coordinates?.length) throw new Error("Aucun itinéraire trouvé.");

  const route = { path: best.geometry.coordinates.map(([lng, lat]) => [lat, lng]), meters: best.distance, seconds: best.duration };
  cache.set(key, route);
  return route;
}
