/**
 * Coordonnées des destinations de voyage (carte 3D du hub).
 * Ordre de résolution : coordonnées stockées sur le voyage → cache localStorage → géocodage Open-Meteo.
 * Seul le nom de la destination quitte le navigateur (même service que la météo).
 * L'autocomplétion du formulaire de voyage n'envoie que le texte saisi (Open-Meteo, Photon).
 */
const geocodingUrl = "https://geocoding-api.open-meteo.com/v1/search";
const CACHE_PREFIX = "heyhans-geocode-v1:";
// Une destination introuvable est retentée au bout d'une semaine, pas à chaque visite.
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function normalize(value) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLocaleLowerCase("fr");
}

const cacheKey = (destination) => `${CACHE_PREFIX}${normalize(destination)}`;

function isValidCoordinates(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** Coordonnées déjà portées par le voyage (colonnes optionnelles `destination_lat`/`destination_lng`, ou `latitude`/`longitude`). */
function storedCoordinates(trip) {
  for (const [latKey, lngKey] of [["destination_lat", "destination_lng"], ["latitude", "longitude"]]) {
    if (trip?.[latKey] == null || trip?.[lngKey] == null) continue;
    const lat = Number(trip[latKey]);
    const lng = Number(trip[lngKey]);
    if (isValidCoordinates(lat, lng)) return { lat, lng };
  }
  return null;
}

function readCache(destination) {
  try {
    const raw = localStorage.getItem(cacheKey(destination));
    if (!raw) return undefined;
    const entry = JSON.parse(raw);
    if (entry?.miss) return Date.now() - entry.at < MISS_TTL_MS ? null : undefined;
    return isValidCoordinates(entry?.lat, entry?.lng) ? { lat: entry.lat, lng: entry.lng } : undefined;
  } catch {
    return undefined;
  }
}

function writeCache(destination, coordinates) {
  try {
    const entry = coordinates ? { lat: coordinates.lat, lng: coordinates.lng, at: Date.now() } : { miss: true, at: Date.now() };
    localStorage.setItem(cacheKey(destination), JSON.stringify(entry));
  } catch {
    // Stockage plein ou désactivé : le géocodage sera simplement refait.
  }
}

/**
 * Résolution synchrone (sans réseau).
 * @returns {{lat:number,lng:number}|null|undefined} `undefined` = inconnu, à géocoder ; `null` = introuvable récemment.
 */
export function getKnownCoordinates(trip) {
  const stored = storedCoordinates(trip);
  if (stored) return stored;
  if (!trip?.destination?.trim()) return null;
  return readCache(trip.destination);
}

/** Géocode une destination libre (« Dublin, Irlande »), en préférant le pays indiqué après la virgule. */
export async function geocodeDestination(destination, signal) {
  const [place, ...rest] = destination.split(",").map((part) => part.trim()).filter(Boolean);
  if (!place) return null;
  const countryHint = normalize(rest.join(" "));

  const url = new URL(geocodingUrl);
  url.search = new URLSearchParams({ name: place, count: "5", language: "fr", format: "json" }).toString();
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Le service de géolocalisation répond ${response.status}.`);
  const { results } = await response.json();
  const candidates = (results ?? []).filter((result) => isValidCoordinates(result.latitude, result.longitude));
  const match = (countryHint && candidates.find((result) => {
    const country = normalize(result.country);
    return country && (countryHint.includes(country) || country.includes(countryHint) || normalize(result.country_code) === countryHint);
  })) || candidates[0];

  const coordinates = match ? { lat: match.latitude, lng: match.longitude } : null;
  writeCache(destination, coordinates);
  return coordinates;
}

/**
 * Autocomplétion de villes (Open-Meteo Geocoding, sans clé).
 * @returns {Promise<Array<{id:string,city:string,region:string,country:string,countryCode:string,lat:number,lng:number}>>}
 */
export async function searchDestinations(query, signal) {
  const place = query.split(",")[0].trim();
  if (place.length < 2) return [];
  const url = new URL(geocodingUrl);
  url.search = new URLSearchParams({ name: place, count: "6", language: "fr", format: "json" }).toString();
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Le service de recherche de villes répond ${response.status}.`);
  const { results } = await response.json();
  return (results ?? [])
    .filter((result) => isValidCoordinates(result.latitude, result.longitude))
    .map((result) => ({
      id: String(result.id ?? `${result.latitude},${result.longitude}`),
      city: result.name ?? "",
      region: result.admin1 ?? "",
      country: result.country ?? "",
      countryCode: (result.country_code ?? "").toUpperCase(),
      lat: result.latitude,
      lng: result.longitude,
    }));
}

const PLACE_CACHE_PREFIX = "heyhans-place-geocode-v1:";

/** Textes essayés pour situer une adresse du voyage : adresse postale, puis recherche Maps ou nom. */
function placeQueries(place) {
  return [...new Set([place.address, place.mapQuery || place.name].map((value) => value?.trim()).filter(Boolean))];
}

/** Clé liée à la zone de recherche : le même nom dans une autre ville est un autre lieu. */
export function getPlaceGeocodeKey(place, near) {
  return `${PLACE_CACHE_PREFIX}${near.lat.toFixed(1)},${near.lng.toFixed(1)}:${normalize(placeQueries(place).join("|"))}`;
}

/** @returns {{lat:number,lng:number}|null|undefined} mêmes conventions que `getKnownCoordinates`. */
export function getKnownPlaceCoordinates(place, near) {
  try {
    const entry = JSON.parse(localStorage.getItem(getPlaceGeocodeKey(place, near)));
    if (!entry) return undefined;
    if (entry.miss) return Date.now() - entry.at < MISS_TTL_MS ? null : undefined;
    return isValidCoordinates(entry.lat, entry.lng) ? { lat: entry.lat, lng: entry.lng } : undefined;
  } catch {
    return undefined;
  }
}

/** Situe une adresse près de `near` (Photon). Seuls l'adresse et le nom du lieu quittent le navigateur. */
export async function geocodePlace(place, near, signal) {
  let coordinates = null;
  for (const query of placeQueries(place)) {
    const [match] = await searchAccommodations(query, { near, signal });
    if (match) {
      coordinates = { lat: match.lat, lng: match.lng };
      break;
    }
  }
  try {
    const entry = coordinates ? { ...coordinates, at: Date.now() } : { miss: true, at: Date.now() };
    localStorage.setItem(getPlaceGeocodeKey(place, near), JSON.stringify(entry));
  } catch {
    // Stockage plein ou désactivé : le géocodage sera simplement refait.
  }
  return coordinates;
}

const photonUrl = "https://photon.komoot.io/api/";
// Environ 50 km autour du centre de la destination.
const NEARBY_RADIUS_DEG = 0.45;
const LODGING_TYPES = new Set(["hotel", "hostel", "guest_house", "apartment", "motel", "chalet", "camp_site", "caravan_site", "alpine_hut"]);

function formatPhotonAddress(properties) {
  const street = [properties.housenumber, properties.street].filter(Boolean).join(" ");
  const locality = [properties.postcode, properties.city || properties.town || properties.village || properties.locality || properties.district]
    .filter(Boolean)
    .join(" ");
  return [street, locality, properties.country].filter(Boolean).join(", ");
}

/**
 * Autocomplétion d'hôtels et d'adresses (Photon / OpenStreetMap, sans clé), centrée sur la destination.
 * Photon est conçu pour la recherche à la frappe, contrairement à Nominatim dont la charte l'interdit.
 * @param {{ near?: {lat:number,lng:number}|null, signal?: AbortSignal }} options
 * @returns {Promise<Array<{id:string,name:string,address:string,lat:number,lng:number,isLodging:boolean}>>}
 */
export async function searchAccommodations(query, { near = null, signal } = {}) {
  const text = query.trim();
  if (text.length < 3) return [];
  const params = new URLSearchParams({ q: text, limit: "7", lang: "fr" });
  if (near && isValidCoordinates(near.lat, near.lng)) {
    const lngSpan = Math.min(5, NEARBY_RADIUS_DEG / Math.max(0.2, Math.cos((near.lat * Math.PI) / 180)));
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lng));
    params.set("bbox", [
      Math.max(-180, near.lng - lngSpan),
      Math.max(-90, near.lat - NEARBY_RADIUS_DEG),
      Math.min(180, near.lng + lngSpan),
      Math.min(90, near.lat + NEARBY_RADIUS_DEG),
    ].map((value) => value.toFixed(5)).join(","));
  }
  const response = await fetch(`${photonUrl}?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Le service de recherche d'adresses répond ${response.status}.`);
  const { features } = await response.json();

  const seen = new Set();
  return (features ?? []).flatMap((feature) => {
    const [lng, lat] = feature?.geometry?.coordinates ?? [];
    const properties = feature?.properties ?? {};
    if (!isValidCoordinates(lat, lng)) return [];
    const address = formatPhotonAddress(properties);
    const name = properties.name || [properties.housenumber, properties.street].filter(Boolean).join(" ") || address;
    if (!name) return [];
    const key = `${name}|${address}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      id: `${properties.osm_type ?? ""}${properties.osm_id ?? key}`,
      name,
      address,
      lat,
      lng,
      isLodging: properties.osm_key === "tourism" && LODGING_TYPES.has(properties.osm_value),
    }];
  });
}
