/**
 * Fonction Vercel : GET /api/geocode?q=...&lat=...&lon=...&limit=7&lang=fr
 * Interroge Photon côté serveur (refusé depuis le navigateur en production) : recherche générale
 * et recherche limitée aux hébergements, en parallèle. Nominatim complète les résultats quand
 * aucun nom ne correspond à la saisie ou qu'un nom n'existe pas dans un alphabet lisible,
 * et sert de repli si Photon est indisponible.
 */
import {
  buildNominatimUrl,
  buildPhotonUrl,
  isValidCoordinates,
  matchesQuery,
  mergePlaces,
  normalizeLang,
  parseNominatim,
  parsePhoton,
  rankPlaces,
} from "../src/utils/geocodeProviders.js";

const USER_AGENT = "HeyHans-TravelConcierge/1.0";
const PHOTON_TIMEOUT_MS = 3000;
const NOMINATIM_TIMEOUT_MS = 5000;
const ENRICHMENT_TIMEOUT_MS = 3500;
// Charte Nominatim : une requête par seconde au plus (espacement par instance de la fonction).
const NOMINATIM_INTERVAL_MS = 1000;
let nextNominatimAt = 0;

async function fetchJson(url, timeout, lang) {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Accept-Language": `${lang},en;q=0.8` },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function searchPhoton(search, lodging = false) {
  return parsePhoton(await fetchJson(buildPhotonUrl({ ...search, lodging }), PHOTON_TIMEOUT_MS, search.lang), search);
}

/** `queue: false` : complément facultatif, abandonné plutôt que d'attendre son tour. */
async function searchNominatim(search, { queue = true } = {}) {
  const now = Date.now();
  const wait = Math.max(0, nextNominatimAt - now);
  if (wait && !queue) return [];
  nextNominatimAt = now + wait + NOMINATIM_INTERVAL_MS;
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  const timeout = queue ? NOMINATIM_TIMEOUT_MS : ENRICHMENT_TIMEOUT_MS;
  return parseNominatim(await fetchJson(buildNominatimUrl(search), timeout, search.lang), search);
}

/** Aucun nom ne reprend la saisie, ou l'un des premiers noms a dû être tronqué : Nominatim (namedetails) peut mieux faire. */
function needsEnrichment(places, q) {
  return !places.some((place) => matchesQuery(place, q)) || places.slice(0, 3).some((place) => place.incomplete);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const query = req.query ?? {};
  const q = String(query.q ?? "").trim();
  if (q.length < 3 || q.length > 200) return res.status(400).json({ error: "Le paramètre q doit contenir entre 3 et 200 caractères." });

  const lat = Number.parseFloat(query.lat);
  const lng = Number.parseFloat(query.lon);
  const search = {
    q,
    near: isValidCoordinates(lat, lng) ? { lat, lng } : null,
    limit: Math.min(10, Math.max(1, Number.parseInt(query.limit, 10) || 7)),
    lang: normalizeLang(query.lang),
  };

  const [lodging, general] = await Promise.allSettled([searchPhoton(search, true), searchPhoton(search)]);
  const photonFailed = lodging.status === "rejected" && general.status === "rejected";
  if (photonFailed) console.warn("geocode: Photon indisponible, repli Nominatim.", general.reason?.message);
  let places = mergePlaces(lodging.value ?? [], general.value ?? []);

  if (photonFailed || needsEnrichment(places, q)) {
    try {
      places = mergePlaces(places, await searchNominatim(search, { queue: photonFailed }));
    } catch (nominatimError) {
      if (photonFailed) {
        console.error("geocode: Nominatim indisponible.", nominatimError?.message);
        return res.status(502).json({ error: "Les services de recherche d'adresses sont indisponibles." });
      }
      console.warn("geocode: complément Nominatim indisponible.", nominatimError?.message);
    }
  }

  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).json({ results: rankPlaces(places, search) });
}
