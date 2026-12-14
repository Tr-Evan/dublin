/**
 * Coordonnées des destinations de voyage (carte 3D du hub).
 * Ordre de résolution : coordonnées stockées sur le voyage → cache localStorage → géocodage Open-Meteo.
 * Seul le nom de la destination quitte le navigateur (même service que la météo).
 * L'autocomplétion du formulaire de voyage n'envoie que le texte saisi (Open-Meteo, /api/geocode).
 */
import { buildNominatimUrl, isValidCoordinates, normalizeLang, parseNominatim, rankPlaces, readableText } from "../utils/geocodeProviders";

const geocodingUrl = "https://geocoding-api.open-meteo.com/v1/search";

/** Langue de l'appareil (`navigator.language`, ex. `fr`, `en`), `fr` par défaut : noms et adresses sont rendus dans cette langue. */
export function appLanguage() {
  if (typeof navigator === "undefined") return "fr";
  return normalizeLang(navigator.languages?.[0] || navigator.language);
}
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
  const lang = appLanguage();
  const url = new URL(geocodingUrl);
  url.search = new URLSearchParams({ name: place, count: "6", language: lang, format: "json" }).toString();
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Le service de recherche de villes répond ${response.status}.`);
  const { results } = await response.json();
  return (results ?? [])
    .filter((result) => isValidCoordinates(result.latitude, result.longitude))
    .map((result) => {
      const city = readableText(result.name, lang);
      const country = readableText(result.country, lang);
      const region = readableText(result.admin1, lang);
      return {
        id: String(result.id ?? `${result.latitude},${result.longitude}`),
        city,
        // Pas de « Singapour, Singapour » : une région identique à la ville ou au pays est omise.
        region: [city, country].some((value) => value.toLowerCase() === region.toLowerCase()) ? "" : region,
        country,
        countryCode: (result.country_code ?? "").toUpperCase(),
        lat: result.latitude,
        lng: result.longitude,
      };
    })
    .filter((result) => result.city);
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

/** Situe une adresse près de `near` (Photon ou Nominatim). Seuls l'adresse et le nom du lieu quittent le navigateur. */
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

// v2 : résultats traduits ou nettoyés selon la langue de l'app, hébergements en tête.
const SEARCH_CACHE_PREFIX = "heyhans-search-v2:";
const SEARCH_LIMIT = 7;

function readSearchCache(key) {
  try {
    const results = JSON.parse(sessionStorage.getItem(SEARCH_CACHE_PREFIX + key));
    return Array.isArray(results) ? results : null;
  } catch {
    return null;
  }
}

function writeSearchCache(key, results) {
  try {
    sessionStorage.setItem(SEARCH_CACHE_PREFIX + key, JSON.stringify(results));
  } catch {
    // Stockage plein ou désactivé : la recherche sera simplement refaite.
  }
}

function searchError(status) {
  return new Error(`Le service de recherche d'adresses répond ${status}.`);
}

/** Proxy `/api/geocode` en priorité ; Nominatim en direct quand le proxy n'existe pas (serveur Vite local). */
async function requestPlaces({ q, near, lang }, signal) {
  const params = new URLSearchParams({ q, limit: String(SEARCH_LIMIT), lang });
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lng));
  }
  const options = { signal, headers: { Accept: "application/json" } };
  const response = await fetch(`/api/geocode?${params}`, options);
  const isJson = response.headers.get("content-type")?.includes("application/json");
  // Sans fonctions Vercel, Vite répond 404, ou 200 avec un contenu qui n'est pas du JSON.
  const proxyMissing = response.status === 404 || (response.ok && !isJson);
  if (!proxyMissing) {
    if (!response.ok) throw searchError(response.status);
    return (await response.json()).results ?? [];
  }
  const fallback = await fetch(buildNominatimUrl({ q, near, lang, limit: SEARCH_LIMIT }), options);
  if (!fallback.ok) throw searchError(fallback.status);
  return rankPlaces(parseNominatim(await fallback.json(), { lang }), { q, limit: SEARCH_LIMIT });
}

/**
 * Autocomplétion d'hôtels et d'adresses (OpenStreetMap, sans clé), centrée sur la destination.
 * @param {{ near?: {lat:number,lng:number}|null, signal?: AbortSignal }} options
 * @returns {Promise<Array<{id:string,name:string,address:string,lat:number,lng:number,isLodging:boolean}>>}
 */
export async function searchAccommodations(query, { near = null, signal } = {}) {
  const q = query.trim();
  if (q.length < 3) return [];
  const center = near && isValidCoordinates(near.lat, near.lng) ? { lat: near.lat, lng: near.lng } : null;
  const lang = appLanguage();
  const key = `${lang}:${center ? `${center.lat.toFixed(3)},${center.lng.toFixed(3)}` : ""}:${normalize(q)}`;
  const cached = readSearchCache(key);
  if (cached) return cached;
  const results = await requestPlaces({ q, near: center, lang }, signal);
  if (results.length) writeSearchCache(key, results);
  return results;
}
