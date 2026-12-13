/**
 * Fonction Vercel : GET /api/geocode?q=...&lat=...&lon=...&limit=7&lang=fr
 * Interroge Photon côté serveur (refusé depuis le navigateur en production), puis Nominatim en repli.
 */
import { buildNominatimUrl, buildPhotonUrl, isValidCoordinates, parseNominatim, parsePhoton } from "../src/utils/geocodeProviders.js";

const USER_AGENT = "HeyHans-TravelConcierge/1.0";
const PHOTON_TIMEOUT_MS = 3000;
const NOMINATIM_TIMEOUT_MS = 5000;
// Charte Nominatim : une requête par seconde au plus (espacement par instance de la fonction).
const NOMINATIM_INTERVAL_MS = 1000;
let nextNominatimAt = 0;

async function fetchJson(url, timeout) {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function searchNominatim(search) {
  const now = Date.now();
  const wait = Math.max(0, nextNominatimAt - now);
  nextNominatimAt = now + wait + NOMINATIM_INTERVAL_MS;
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  return parseNominatim(await fetchJson(buildNominatimUrl(search), NOMINATIM_TIMEOUT_MS));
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
    lang: ["fr", "en", "de"].includes(query.lang) ? query.lang : "fr",
  };

  let results;
  try {
    results = parsePhoton(await fetchJson(buildPhotonUrl(search), PHOTON_TIMEOUT_MS));
  } catch (photonError) {
    console.warn("geocode: Photon indisponible, repli Nominatim.", photonError?.message);
    try {
      results = await searchNominatim(search);
    } catch (nominatimError) {
      console.error("geocode: Nominatim indisponible.", nominatimError?.message);
      return res.status(502).json({ error: "Les services de recherche d'adresses sont indisponibles." });
    }
  }

  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).json({ results });
}
