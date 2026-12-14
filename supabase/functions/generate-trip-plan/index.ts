// HeyHans · Edge Function `generate-trip-plan`
//
// Repère de vrais lieux autour de l'hébergement (ou de la destination) et pose les visuels du voyage.
// Voyage multi-étapes : `stageId` cible une étape (table `trip_stages`) ; la recherche, les trajets et
// le remplacement des anciennes suggestions ne concernent alors que cette étape. Sans `stageId`, la
// première étape est utilisée ; sans table `trip_stages` (base non migrée), les champs de `trips`.
//   0. Point d'ancrage : coordonnées enregistrées, sinon Photon → Nominatim → Open-Meteo (géocodage)
//   1. OpenStreetMap (Overpass) : restaurants, cafés, bars, musées, monuments, parcs…
//      Plusieurs instances essayées ; rayon élargi automatiquement si la zone est trop pauvre.
//   2. Wikimedia Commons / Wikidata : photos publiques avec attribution (Pexels / Unsplash en option)
//   3. Gemini (optionnel, JSON structuré) : sélection, description utile, estimation de prix.
//      Si OpenStreetMap ne renvoie rien, Gemini propose des lieux connus, conservés seulement
//      s'ils sont retrouvés par géocodage à proximité de l'ancrage.
//   4. OSRM (routing.openstreetmap.de) ou estimation Haversine : distance et temps de trajet
//   5. Chaque ligne est validée (contraintes SQL) avant insertion ; une ligne refusée n'empêche
//      plus l'enregistrement des autres.
//
// Secrets : GEMINI_API_KEY (optionnel : sans clé, sélection déterministe), GEMINI_MODEL (optionnel),
// PEXELS_API_KEY / UNSPLASH_ACCESS_KEY (optionnels). SUPABASE_URL, SUPABASE_ANON_KEY et
// SUPABASE_SERVICE_ROLE_KEY sont fournis par Supabase. Aucune clé ne quitte le serveur.
//
// Sécurité : l'appelant doit être `admin` ou `traveler` du voyage. Les lieux sont écrits avec son
// JWT (RLS `can_write_trip`) ; seuls les visuels du voyage passent par la clé de service, car les
// voyageurs n'ont pas le droit UPDATE sur `trips`.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type Mode = "walking" | "transit" | "driving" | "cycling";
type Kind = "visite" | "food" | "pub";
type Point = { lat: number; lng: number };
type Tags = Record<string, string>;

interface Candidate {
  ref: string;
  name: string;
  kind: Kind;
  subtype: string;
  category: string;
  point: Point;
  tags: Tags;
  crowMeters: number;
  score: number;
}

interface Enrichment {
  description: string;
  priceLabel: string;
  openingHours: string;
  category: string;
}

interface Travel {
  mode: Mode;
  meters: number;
  minutes: number;
}

interface CommonsImage {
  url: string;
  attribution: string;
}

/** Étape ciblée (ligne `trip_stages`), avec son rang dans le voyage. */
interface StageInfo {
  id: string;
  index: number;
  count: number;
  label: string;
  row: Record<string, any>;
}

/** Ce autour de quoi chercher : l'étape ciblée, sinon les champs historiques du voyage. */
interface AnchorSource {
  destination: string;
  city: string;
  country: string;
  destinationPoint: Point | null;
  hasAccommodation: boolean;
  accommodationName: string;
  accommodationAddress: string;
  accommodationPoint: Point | null;
  startDate: string | null;
  endDate: string | null;
}

const USER_AGENT = "HeyHans/1.0 (travel planner; Supabase Edge Function)";
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// Version du contrat de réponse (3 : étapes, alias trip_id / stage_id, géocodage borné par étape).
const PLAN_VERSION = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COOLDOWN_MS = 60_000;
const QUOTAS: Record<Kind, number> = { visite: 8, food: 8, pub: 6 };
const SHORTLIST: Record<Kind, number> = { visite: 28, food: 24, pub: 16 };
const ACCENTS: Record<Kind, string> = { visite: "mint", food: "amber", pub: "rose" };
// Instances publiques, essayées dans l'ordre : elles sont souvent saturées ou en panne (réponse 200 non JSON).
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const OVERPASS_BUDGET_MS = 55_000;
// En dessous de ce nombre de candidats, le rayon est élargi (jusqu'à MAX_RADIUS_METERS).
const MIN_CANDIDATES = 6;
const MAX_RADIUS_METERS = 8000;
// Hébergement géocodé au-delà de cette distance de la destination de l'étape : homonyme, ignoré.
const MAX_ACCOMMODATION_DISTANCE_M = 80_000;
// Même nom qu'une adresse d'une autre étape : doublon seulement si elle est à moins de cette distance.
const SAME_PLACE_DISTANCE_M = 1500;
// Les Edge Functions sont coupées vers 150 s : chaque étape optionnelle vérifie le temps restant.
const TIME_BUDGET_MS = 130_000;
const TRAVEL_MODES = new Set<Mode>(["walking", "transit", "driving", "cycling"]);
const KINDS = new Set<Kind>(["visite", "food", "pub"]);
const IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/tiff"]);

// Estimation de repli : détour urbain (facteur), vitesse moyenne, temps fixe (attente, stationnement).
const ESTIMATES: Record<Mode, { factor: number; kmh: number; overhead: number }> = {
  walking: { factor: 1.3, kmh: 4.8, overhead: 0 },
  cycling: { factor: 1.25, kmh: 14, overhead: 2 },
  driving: { factor: 1.4, kmh: 24, overhead: 5 },
  transit: { factor: 1.35, kmh: 18, overhead: 8 },
};
const OSRM_PROFILES: Partial<Record<Mode, string>> = { walking: "routed-foot", cycling: "routed-bike", driving: "routed-car" };
const GOOGLE_TRAVEL_MODES: Record<Mode, string> = { walking: "walking", transit: "transit", driving: "driving", cycling: "bicycling" };
// `transport_details.mode` suit la convention de l'interface (« marche » s'affiche « À pied »).
const MODE_LABELS: Record<Mode, string> = { walking: "marche", transit: "Transports en commun", driving: "Voiture", cycling: "Vélo" };

const CATEGORY_LABELS: Record<string, string> = {
  restaurant: "Restaurant", cafe: "Café", ice_cream: "Glacier",
  bar: "Bar", pub: "Pub", biergarten: "Biergarten",
  museum: "Musée", gallery: "Galerie d'art", attraction: "Attraction", viewpoint: "Point de vue",
  zoo: "Zoo", aquarium: "Aquarium", theme_park: "Parc d'attractions",
  monument: "Monument", castle: "Château", ruins: "Ruines", archaeological_site: "Site archéologique",
  fort: "Fort", city_gate: "Porte historique", palace: "Palais", manor: "Manoir",
  park: "Parc", garden: "Jardin", nature_reserve: "Réserve naturelle",
  theatre: "Théâtre", arts_centre: "Centre culturel",
};
const FREE_SUBTYPES = new Set(["park", "garden", "nature_reserve", "viewpoint", "monument", "ruins", "city_gate", "archaeological_site"]);

/** Erreur renvoyée telle quelle au client : `{ error, code?, details? }` avec le statut HTTP donné. */
class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: unknown) {
    super(message);
  }
}

// Colonnes ajoutées par `supabase/add_trip_auto_plan.sql` (déjà intégré à `schema.sql`).
const REQUIRED_TRIP_COLUMNS = ["hero_image_url", "banner_image_url", "hero_image_attribution", "auto_plan_generated_at"];
const REQUIRED_PLACE_COLUMNS = [
  "image_url", "image_attribution", "latitude", "longitude", "distance_meters",
  "travel_duration_minutes", "travel_mode", "google_maps_url", "is_auto_generated",
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return "Erreur inconnue";
}

async function fetchJson<T>(url: string | URL, init: RequestInit = {}, timeoutMs = 10_000): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`${new URL(String(url)).host} a répondu ${response.status}`);
  return await response.json() as T;
}

function toPoint(lat: unknown, lng: unknown): Point | null {
  const latitude = typeof lat === "number" ? lat : Number(lat);
  const longitude = typeof lng === "number" ? lng : Number(lng);
  if (lat === null || lng === null || lat === undefined || lng === undefined) return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { lat: latitude, lng: longitude };
}

function haversine(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
}

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function safeHttpsUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.startsWith("http") ? value : `https://${value}`);
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && url.href.length <= 500 ? url.href : null;
  } catch {
    return null;
  }
}

function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  }));
  return results;
}

// ---------------------------------------------------------------------------------------------
// Contexte du voyage : mobilité, rayon, point d'ancrage
// ---------------------------------------------------------------------------------------------

function readPreferences(trip: Record<string, unknown>): Record<string, unknown> {
  const value = trip.trip_preferences;
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** `mobility_preferences` (walk, public_transport, train, car, bike) → mode principal + marche possible. */
function resolveMobility(trip: Record<string, unknown>): { primary: Mode; walking: boolean } {
  const prefs = Array.isArray(trip.mobility_preferences) ? trip.mobility_preferences.map(String) : [];
  const primary: Mode = prefs.includes("car")
    ? "driving"
    : prefs.includes("public_transport") || prefs.includes("train")
      ? "transit"
      : prefs.includes("bike") ? "cycling" : "walking";
  return { primary, walking: !prefs.length || prefs.includes("walk") };
}

/** Rayon de recherche : préférence `travel_radius` du voyage, sinon mode principal. 800 m à 5 km. */
function resolveRadius(trip: Record<string, unknown>, primary: Mode, anchorType: "accommodation" | "destination"): number {
  const radius = readPreferences(trip).travel_radius as { mode?: string; minutes?: number } | undefined;
  let meters: number;
  if (radius && typeof radius.minutes === "number") {
    if (radius.mode === "walk") meters = radius.minutes <= 15 ? 1200 : 1800;
    else if (radius.mode === "transit") meters = radius.minutes <= 30 ? 4000 : 5000;
    else meters = 5000;
  } else {
    meters = { walking: 1500, cycling: 3000, transit: 4000, driving: 5000 }[primary];
  }
  // Sans hébergement, le centre géocodé de la ville est moins précis : on élargit un peu.
  if (anchorType === "destination") meters = Math.max(meters, 2500);
  return Math.min(5000, Math.max(800, meters));
}

function cityOf(trip: Record<string, unknown>): { city: string; country: string } {
  const place = readPreferences(trip).destination_place as Record<string, unknown> | undefined;
  const destination = clean(trip.destination, 200);
  return {
    city: clean(place?.city, 120) || destination.split(",")[0].trim(),
    country: clean(place?.country, 120) || destination.split(",").slice(1).join(",").trim(),
  };
}

function stageLabelOf(row: Record<string, unknown>, index: number): string {
  return clean(row.title, 120) || `Étape ${index + 1} · ${clean(row.destination, 120).split(",")[0].trim() || "sans nom"}`;
}

/** Point d'ancrage de la génération : l'étape ciblée si elle existe, sinon le voyage (comportement historique). */
function anchorSourceOf(trip: Record<string, any>, stage: StageInfo | null): AnchorSource {
  const tripCity = cityOf(trip);
  const tripDestination = toPoint(trip.destination_lat, trip.destination_lng);
  if (!stage) {
    const hasAccommodation = Boolean(trip.has_accommodation);
    return {
      destination: clean(trip.destination, 200),
      city: tripCity.city,
      country: tripCity.country,
      destinationPoint: tripDestination,
      hasAccommodation,
      accommodationName: hasAccommodation ? clean(trip.accommodation_name, 200) : "",
      accommodationAddress: hasAccommodation ? clean(trip.accommodation_address, 400) : "",
      accommodationPoint: hasAccommodation ? toPoint(trip.accommodation_lat, trip.accommodation_lng) : null,
      startDate: trip.start_date ?? null,
      endDate: trip.end_date ?? null,
    };
  }
  const row = stage.row;
  const destination = clean(row.destination, 120);
  // Étape dans la ville du voyage : la ville détaillée et les coordonnées du voyage servent de repli.
  const sameDestination = normalize(destination) === normalize(clean(trip.destination, 200));
  const parts = destination.split(",");
  const accommodationName = clean(row.accommodation_name, 200);
  const accommodationAddress = clean(row.accommodation_address, 400);
  const accommodationPoint = toPoint(row.accommodation_lat, row.accommodation_lng);
  return {
    destination,
    city: sameDestination ? tripCity.city : parts[0].trim() || tripCity.city,
    country: sameDestination ? tripCity.country : parts.slice(1).join(",").trim() || tripCity.country,
    destinationPoint: toPoint(row.destination_lat, row.destination_lng) ?? (sameDestination ? tripDestination : null),
    hasAccommodation: Boolean(accommodationName || accommodationAddress || accommodationPoint),
    accommodationName,
    accommodationAddress,
    accommodationPoint,
    startDate: row.start_date ?? trip.start_date ?? null,
    endDate: row.end_date ?? trip.end_date ?? null,
  };
}

async function geocodePhoton(query: string, near?: Point | null): Promise<Point | null> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", query.slice(0, 300));
  url.searchParams.set("limit", "1");
  if (near) {
    url.searchParams.set("lat", String(near.lat));
    url.searchParams.set("lon", String(near.lng));
  }
  const data = await fetchJson<{ features?: { geometry?: { coordinates?: number[] } }[] }>(url, {}, 6000);
  const coordinates = data.features?.[0]?.geometry?.coordinates;
  return coordinates ? toPoint(coordinates[1], coordinates[0]) : null;
}

async function geocodeNominatim(query: string, near?: Point | null): Promise<Point | null> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({ q: query.slice(0, 300), format: "jsonv2", limit: "1", "accept-language": "fr" }).toString();
  // Zone de préférence (non exclusive) autour du point connu.
  if (near) url.searchParams.set("viewbox", [near.lng - 0.4, near.lat + 0.3, near.lng + 0.4, near.lat - 0.3].map((value) => value.toFixed(4)).join(","));
  const data = await fetchJson<{ lat?: string; lon?: string }[]>(url, {}, 6000);
  return data[0] ? toPoint(data[0].lat, data[0].lon) : null;
}

/** Open-Meteo ne connaît que les localités : réservé au centre de la destination. */
async function geocodeOpenMeteo(city: string): Promise<Point | null> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name: city.slice(0, 120), count: "1", language: "fr", format: "json" }).toString();
  const data = await fetchJson<{ results?: { latitude?: number; longitude?: number }[] }>(url, {}, 6000);
  return data.results?.[0] ? toPoint(data.results[0].latitude, data.results[0].longitude) : null;
}

/** Géocodage tolérant : chaque service public peut être saturé ou bloquer les IP des Edge Functions. */
async function geocode(query: string, near?: Point | null, city?: string): Promise<Point | null> {
  if (!query.trim()) return null;
  const providers: [string, () => Promise<Point | null>][] = [
    ["Photon", () => geocodePhoton(query, near)],
    ["Nominatim", () => geocodeNominatim(query, near)],
    ...(city ? [["Open-Meteo", () => geocodeOpenMeteo(city)] as [string, () => Promise<Point | null>]] : []),
  ];
  for (const [label, provider] of providers) {
    try {
      const point = await provider();
      if (point) return point;
    } catch (error) {
      console.warn(`Géocodage ${label} indisponible`, errorMessage(error));
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// OpenStreetMap (Overpass)
// ---------------------------------------------------------------------------------------------

/**
 * Une sortie par rubrique (les visites ne sont jamais évincées par les restaurants d'un centre dense),
 * en commençant par les lieux qui ont un site ou une fiche Wikidata. Boîte englobante plutôt que
 * `around` (bien plus rapide) : la distance exacte est recalculée ensuite.
 */
function overpassQuery(point: Point, radius: number): string {
  const dLat = radius / 111_320;
  const dLng = radius / (111_320 * Math.max(0.05, Math.cos((point.lat * Math.PI) / 180)));
  const bbox = [point.lat - dLat, point.lng - dLng, point.lat + dLat, point.lng + dLng].map((value) => value.toFixed(6)).join(",");
  // Au-delà de 2 km, les adresses gourmandes sont trop nombreuses : seules celles avec un site ou une fiche Wikidata.
  const quality = ['["wikidata"]', '["website"]', '["contact:website"]'];
  const group = (set: string, selector: string, best: number, rest: number) => radius > 2000
    ? `(${quality.map((filter) => `nwr${selector}["name"]${filter};`).join("")})->.${set};.${set} out center tags ${best + rest};`
    : `(nwr${selector}["name"];)->.${set};(${quality.map((filter) => `nwr.${set}${filter};`).join("")})->.${set}q;.${set}q out center tags ${best};.${set} out center tags ${rest};`;
  return `[out:json][timeout:40][bbox:${bbox}];`
    + group("food", '["amenity"~"^(restaurant|cafe|ice_cream)$"]', 250, 150)
    + group("pub", '["amenity"~"^(bar|pub|biergarten)$"]', 120, 80)
    + "("
    + 'nwr["tourism"~"^(museum|gallery|attraction|viewpoint|zoo|aquarium|theme_park)$"]["name"];'
    + 'nwr["historic"~"^(monument|castle|ruins|archaeological_site|fort|city_gate|palace|manor)$"]["name"];'
    + 'nwr["leisure"~"^(park|garden|nature_reserve)$"]["name"];'
    + 'nwr["amenity"~"^(theatre|arts_centre)$"]["name"];'
    + ")->.visit;.visit out center tags 400;";
}

type OverpassElement = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Tags };

/**
 * Essaie chaque instance Overpass jusqu'à `deadline`. L'instance qui a répondu passe en tête pour
 * les requêtes suivantes (élargissement du rayon). Lève une erreur si aucune n'a répondu.
 */
async function fetchOverpass(point: Point, radius: number, deadline: number): Promise<OverpassElement[]> {
  const query = overpassQuery(point, radius);
  let lastError: unknown = null;
  for (const endpoint of [...OVERPASS_ENDPOINTS]) {
    const remaining = deadline - Date.now();
    if (remaining < 5000) {
      lastError ??= new Error("délai dépassé");
      break;
    }
    try {
      const data = await fetchJson<{ elements?: OverpassElement[]; remark?: string }>(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
      }, Math.min(40_000, remaining));
      // Erreur d'exécution renvoyée avec un statut 200 : on tente l'instance suivante.
      if (!data.elements?.length && data.remark) throw new Error(data.remark.slice(0, 160));
      if (!Array.isArray(data.elements)) throw new Error("réponse sans liste d'éléments");
      OVERPASS_ENDPOINTS.splice(OVERPASS_ENDPOINTS.indexOf(endpoint), 1);
      OVERPASS_ENDPOINTS.unshift(endpoint);
      return data.elements;
    } catch (error) {
      lastError = error;
      console.warn(`Overpass ${new URL(endpoint).host} indisponible`, errorMessage(error));
    }
  }
  throw new Error(`OpenStreetMap (Overpass) est momentanément indisponible (${errorMessage(lastError)}).`);
}

function classify(tags: Tags): { kind: Kind; subtype: string } | null {
  const amenity = tags.amenity ?? "";
  if (["restaurant", "cafe", "ice_cream"].includes(amenity)) return { kind: "food", subtype: amenity };
  if (["bar", "pub", "biergarten"].includes(amenity)) return { kind: "pub", subtype: amenity };
  if (tags.tourism && CATEGORY_LABELS[tags.tourism]) return { kind: "visite", subtype: tags.tourism };
  if (tags.historic && CATEGORY_LABELS[tags.historic]) return { kind: "visite", subtype: tags.historic };
  if (tags.leisure && CATEGORY_LABELS[tags.leisure]) return { kind: "visite", subtype: tags.leisure };
  if (["theatre", "arts_centre"].includes(amenity)) return { kind: "visite", subtype: amenity };
  return null;
}

function scoreCandidate(tags: Tags, subtype: string, crowMeters: number, radius: number, interests: string[]): number {
  let score = 0;
  if (tags.wikidata) score += 4;
  if (tags.wikipedia) score += 2;
  if (tags.website || tags["contact:website"]) score += 1.5;
  if (tags.opening_hours) score += 1;
  if (tags.wikimedia_commons || tags.image) score += 1;
  if (["museum", "attraction", "castle", "palace", "viewpoint"].includes(subtype)) score += 1.5;
  if (tags.brand) score -= 2.5; // chaînes : moins de cachet local
  if (subtype === "nature_reserve" || subtype === "park" || subtype === "garden") score += interests.includes("nature") ? 1.5 : -0.5;
  if (["museum", "gallery", "monument", "castle", "theatre", "arts_centre"].includes(subtype) && interests.includes("culture")) score += 1;
  return score - (crowMeters / radius) * 2.5;
}

function buildCandidates(elements: OverpassElement[], anchor: Point, radius: number, interests: string[]): Candidate[] {
  const byName = new Map<string, Candidate>();
  for (const element of elements) {
    const tags = element.tags ?? {};
    const name = clean(tags["name:fr"] || tags.name, 120);
    const point = toPoint(element.lat ?? element.center?.lat, element.lon ?? element.center?.lon);
    const kind = classify(tags);
    if (!name || !point || !kind) continue;
    // Lieux fermés ou privés : jamais suggérés.
    if (tags.access === "private" || tags.disused || tags["disused:amenity"] || tags.abandoned) continue;
    const crowMeters = haversine(anchor, point);
    if (crowMeters > radius * 1.1) continue;
    const candidate: Candidate = {
      ref: `osm-${element.type}-${element.id}`,
      name,
      kind: kind.kind,
      subtype: kind.subtype,
      category: CATEGORY_LABELS[kind.subtype] ?? "Lieu",
      point,
      tags,
      crowMeters,
      score: scoreCandidate(tags, kind.subtype, crowMeters, radius, interests),
    };
    // Doublons (succursales, nœud + bâtiment) : on garde le mieux noté par nom et rubrique.
    const key = `${candidate.kind}:${normalize(name)}`;
    const existing = byName.get(key);
    if (!existing || existing.score < candidate.score) byName.set(key, candidate);
  }
  return [...byName.values()];
}

function shortlist(candidates: Candidate[], quotas: Record<Kind, number>): Candidate[] {
  return (Object.keys(quotas) as Kind[]).flatMap((kind) => candidates
    .filter((candidate) => candidate.kind === kind)
    .sort((a, b) => b.score - a.score)
    .slice(0, quotas[kind]));
}

function addressOf(tags: Tags): string {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const city = [tags["addr:postcode"], tags["addr:city"]].filter(Boolean).join(" ");
  return clean([street, city].filter(Boolean).join(", ") || tags["addr:full"] || "", 300);
}

// ---------------------------------------------------------------------------------------------
// Gemini : sélection et enrichissement (sortie JSON structurée)
// ---------------------------------------------------------------------------------------------

const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    places: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          ref: { type: "STRING" },
          category: { type: "STRING" },
          description: { type: "STRING" },
          price_label: { type: "STRING" },
          opening_hours_label: { type: "STRING" },
        },
        required: ["ref", "description", "price_label"],
      },
    },
  },
  required: ["places"],
};

/** Appel Gemini en sortie JSON structurée ; lève une erreur lisible si la réponse est vide ou tronquée. */
async function callGemini(apiKey: string, model: string, prompt: string, schema: unknown, temperature: number): Promise<{ places?: Record<string, unknown>[] }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const data = await fetchJson<{ candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] }>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: schema,
        temperature,
        maxOutputTokens: 16_384,
      },
    }),
  }, 35_000);
  const candidate = data.candidates?.[0];
  const text = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("") ?? "";
  if (!text.trim()) throw new Error(`réponse Gemini vide${candidate?.finishReason ? ` (${candidate.finishReason})` : ""}`);
  try {
    return JSON.parse(text) as { places?: Record<string, unknown>[] };
  } catch {
    throw new Error(`réponse Gemini illisible${candidate?.finishReason ? ` (${candidate.finishReason})` : ""}`);
  }
}

async function enrichWithGemini(
  apiKey: string,
  model: string,
  context: Record<string, unknown>,
  candidates: Candidate[],
  quotas: Record<Kind, number>,
): Promise<Map<string, Enrichment>> {
  const compact = candidates.map((candidate) => ({
    ref: candidate.ref,
    kind: candidate.kind,
    type: candidate.category,
    name: candidate.name,
    distance_m: Math.round(candidate.crowMeters),
    cuisine: candidate.tags.cuisine,
    fee: candidate.tags.fee,
    opening_hours: candidate.tags.opening_hours,
    description: clean(candidate.tags.description, 160) || undefined,
    known: Boolean(candidate.tags.wikidata || candidate.tags.wikipedia) || undefined,
    chain: candidate.tags.brand ? true : undefined,
  }));

  const prompt = [
    "Tu es Hans, concierge de voyage francophone. Sélectionne les meilleurs lieux RÉELS parmi la liste fournie (issue d'OpenStreetMap).",
    `Contexte du voyage : ${JSON.stringify(context)}`,
    `Quotas maximum : ${quotas.visite} « visite », ${quotas.food} « food », ${quotas.pub} « pub ». Varie les types, privilégie les lieux emblématiques, locaux et proches, adaptés aux centres d'intérêt et au style de voyage (ex. famille : évite les bars de nuit).`,
    "Règles :",
    "- N'utilise que des `ref` présents dans la liste. N'invente aucun lieu.",
    "- description : 1 à 2 phrases en français (max 220 caractères), utiles sur place (ce qu'on y trouve, conseil pratique). Pas de faits historiques incertains, pas d'horaires ni de prix inventés.",
    "- price_label : « Gratuit » si fee=no ou si l'accès est libre (parc, jardin, point de vue, monument extérieur) ; sinon une fourchette indicative par personne dans la devise locale (ex. « ~15–25 € ») pour restaurants, cafés et bars ; « Tarif selon activité » si inconnu.",
    "- opening_hours_label : traduction lisible en français des horaires OSM fournis (ex. « Lun–ven 9 h–17 h »), chaîne vide s'ils sont absents.",
    "- category : libellé court en français (ex. « Musée », « Pub traditionnel », « Café »).",
    `Lieux candidats : ${JSON.stringify(compact)}`,
  ].join("\n");

  const parsed = await callGemini(apiKey, model, prompt, GEMINI_SCHEMA, 0.4);
  const known = new Set(candidates.map((candidate) => candidate.ref));
  const result = new Map<string, Enrichment>();
  for (const item of parsed.places ?? []) {
    const ref = clean(item.ref, 80);
    if (!known.has(ref) || result.has(ref)) continue;
    result.set(ref, {
      description: clean(item.description, 400),
      priceLabel: clean(item.price_label, 60),
      openingHours: clean(item.opening_hours_label, 200),
      category: clean(item.category, 60),
    });
  }
  if (!result.size) throw new Error("réponse Gemini vide");
  return result;
}

const GEMINI_SUGGEST_SCHEMA = {
  type: "OBJECT",
  properties: {
    places: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          kind: { type: "STRING", enum: ["visite", "food", "pub"] },
          category: { type: "STRING" },
          address: { type: "STRING" },
          description: { type: "STRING" },
          price_label: { type: "STRING" },
        },
        required: ["name", "kind", "description", "price_label"],
      },
    },
  },
  required: ["places"],
};

/**
 * Repli quand OpenStreetMap ne renvoie rien : Gemini propose des lieux connus, puis chacun est
 * géocodé ; seuls ceux retrouvés à distance raisonnable de l'ancrage sont conservés (pas d'invention).
 */
async function suggestWithGemini(
  apiKey: string,
  model: string,
  context: Record<string, unknown>,
  anchor: Point,
  radius: number,
  quotas: Record<Kind, number>,
  city: string,
): Promise<{ candidates: Candidate[]; enrichment: Map<string, Enrichment> }> {
  const prompt = [
    "Tu es Hans, concierge de voyage francophone. Propose des lieux RÉELS, existants et ouverts, à proximité du point indiqué.",
    `Contexte du voyage : ${JSON.stringify(context)}`,
    `Point de départ : ${anchor.lat.toFixed(5)}, ${anchor.lng.toFixed(5)} · rayon souhaité : ${Math.round(radius / 100) / 10} km.`,
    `Nombre : jusqu'à ${quotas.visite} « visite » (musées, monuments, parcs, points de vue), ${quotas.food} « food » (restaurants, cafés), ${quotas.pub} « pub » (bars, pubs).`,
    "Règles :",
    "- Uniquement des lieux dont tu es certain de l'existence, avec leur nom exact et leur adresse postale (rue, ville). En cas de doute, omets le lieu.",
    "- description : 1 à 2 phrases en français (max 220 caractères), utiles sur place.",
    "- price_label : « Gratuit » si l'accès est libre ; sinon fourchette indicative par personne en devise locale (ex. « ~15–25 € ») ; « Tarif selon activité » si inconnu.",
    "- category : libellé court en français (ex. « Musée », « Pub traditionnel », « Café »).",
  ].join("\n");
  const parsed = await callGemini(apiKey, model, prompt, GEMINI_SUGGEST_SCHEMA, 0.3);

  const maxDistance = Math.min(12_000, Math.max(3000, radius * 2));
  const items = (parsed.places ?? []).slice(0, quotas.visite + quotas.food + quotas.pub + 6);
  const located = await mapLimit(items, 4, async (item) => {
    const name = clean(item.name, 120);
    const kind = clean(item.kind, 10) as Kind;
    if (!name || !KINDS.has(kind)) return null;
    const address = clean(item.address, 300);
    const point = await geocodePhoton([name, address || city].filter(Boolean).join(", "), anchor).catch(() => null);
    if (!point) return null;
    const crowMeters = haversine(anchor, point);
    if (crowMeters > maxDistance) return null;
    const category = clean(item.category, 60) || (kind === "visite" ? "Visite" : kind === "food" ? "Restaurant" : "Bar");
    const candidate: Candidate = {
      ref: `ai-${normalize(name).replaceAll(" ", "-").slice(0, 60)}`,
      name,
      kind,
      subtype: "ai",
      category,
      point,
      tags: address ? { "addr:full": address } : {},
      crowMeters,
      score: -crowMeters / maxDistance,
    };
    const enrichment: Enrichment = {
      description: clean(item.description, 400),
      priceLabel: clean(item.price_label, 60),
      openingHours: "",
      category,
    };
    return { candidate, enrichment };
  });

  const candidates: Candidate[] = [];
  const enrichment = new Map<string, Enrichment>();
  for (const entry of located) {
    if (!entry || enrichment.has(entry.candidate.ref)) continue;
    candidates.push(entry.candidate);
    enrichment.set(entry.candidate.ref, entry.enrichment);
  }
  return { candidates, enrichment };
}

function fallbackPrice(candidate: Candidate): string {
  const fee = (candidate.tags.fee ?? "").toLowerCase();
  if (fee === "no" || fee === "free") return "Gratuit";
  if (FREE_SUBTYPES.has(candidate.subtype) && fee !== "yes") return "Gratuit";
  if (candidate.kind === "visite") return "Tarif selon activité";
  return "Tarif selon carte";
}

function fallbackDescription(candidate: Candidate): string {
  const own = clean(candidate.tags["description:fr"] || candidate.tags.description, 300);
  if (own) return own;
  const cuisine = candidate.tags.cuisine ? ` · cuisine ${candidate.tags.cuisine.split(";").slice(0, 3).join(", ").replaceAll("_", " ")}` : "";
  return `${candidate.category}${cuisine}, à ${formatDistance(candidate.crowMeters)} à vol d'oiseau.`;
}

/** Sélection finale : choix de Gemini s'il a répondu, sinon les mieux notés ; quotas toujours appliqués. */
function selectPlaces(candidates: Candidate[], enrichment: Map<string, Enrichment> | null, quotas: Record<Kind, number>): Candidate[] {
  const counts: Record<Kind, number> = { visite: 0, food: 0, pub: 0 };
  const take = (candidate: Candidate) => {
    if (counts[candidate.kind] >= quotas[candidate.kind]) return false;
    counts[candidate.kind] += 1;
    return true;
  };
  const ordered = [...candidates].sort((a, b) => b.score - a.score);
  const chosen = new Set<string>();
  if (enrichment) {
    for (const candidate of candidates) {
      if (enrichment.has(candidate.ref) && take(candidate)) chosen.add(candidate.ref);
    }
    // Gemini trop sélectif (ou réponse partielle) : complément avec les mieux notés.
    if (chosen.size < MIN_CANDIDATES) {
      for (const candidate of ordered) {
        if (chosen.size >= MIN_CANDIDATES) break;
        if (!chosen.has(candidate.ref) && take(candidate)) chosen.add(candidate.ref);
      }
    }
    return candidates.filter((candidate) => chosen.has(candidate.ref));
  }

  // Sans IA : les mieux notés, avec au plus la moitié du quota par catégorie (pas 8 musées d'affilée),
  // puis complément avec les suivants si la zone manque de variété.
  const perCategory = new Map<string, number>();
  for (const candidate of ordered) {
    const key = `${candidate.kind}:${candidate.category}`;
    const used = perCategory.get(key) ?? 0;
    if (used >= Math.ceil(quotas[candidate.kind] / 2) || !take(candidate)) continue;
    perCategory.set(key, used + 1);
    chosen.add(candidate.ref);
  }
  for (const candidate of ordered) {
    if (!chosen.has(candidate.ref) && take(candidate)) chosen.add(candidate.ref);
  }
  return ordered.filter((candidate) => chosen.has(candidate.ref));
}

// ---------------------------------------------------------------------------------------------
// Trajets : OSRM si disponible, sinon Haversine × facteur urbain
// ---------------------------------------------------------------------------------------------

function estimateTravel(mode: Mode, crowMeters: number): Travel {
  const { factor, kmh, overhead } = ESTIMATES[mode];
  const meters = crowMeters * factor;
  return { mode, meters: Math.round(meters), minutes: Math.max(1, Math.round(overhead + (meters / 1000 / kmh) * 60)) };
}

async function computeTravel(anchor: Point, places: Candidate[], mobility: { primary: Mode; walking: boolean }): Promise<Map<string, Travel>> {
  // Marche pour les lieux proches (≈ 20 min) si elle fait partie des modes choisis, sinon le mode principal.
  const modeFor = (candidate: Candidate): Mode =>
    mobility.walking && (mobility.primary === "walking" || candidate.crowMeters * ESTIMATES.walking.factor <= 1600) ? "walking" : mobility.primary;

  const result = new Map<string, Travel>();
  const groups = new Map<Mode, Candidate[]>();
  for (const place of places) {
    const mode = modeFor(place);
    result.set(place.ref, estimateTravel(mode, place.crowMeters));
    groups.set(mode, [...(groups.get(mode) ?? []), place]);
  }

  await Promise.all([...groups.entries()].map(async ([mode, group]) => {
    const profile = OSRM_PROFILES[mode];
    if (!profile) return; // pas de calcul d'itinéraire en transports en commun gratuit : estimation
    const coordinates = [anchor, ...group.map((place) => place.point)].map((point) => `${point.lng.toFixed(6)},${point.lat.toFixed(6)}`).join(";");
    try {
      const data = await fetchJson<{ code?: string; durations?: (number | null)[][]; distances?: (number | null)[][] }>(
        `https://routing.openstreetmap.de/${profile}/table/v1/driving/${coordinates}?sources=0&annotations=duration,distance`,
        {},
        8000,
      );
      if (data.code !== "Ok") return;
      group.forEach((place, index) => {
        const seconds = data.durations?.[0]?.[index + 1];
        const meters = data.distances?.[0]?.[index + 1];
        if (typeof seconds !== "number" || typeof meters !== "number") return;
        const overhead = mode === "driving" ? ESTIMATES.driving.overhead : 0;
        result.set(place.ref, { mode, meters: Math.round(meters), minutes: Math.max(1, Math.round(seconds / 60 + overhead)) });
      });
    } catch (error) {
      console.warn(`OSRM ${profile} indisponible, estimation utilisée`, errorMessage(error));
    }
  }));
  return result;
}

function googleMapsUrl(origin: Point, destination: Point, mode: Mode): string {
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set("origin", `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}`);
  url.searchParams.set("destination", `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`);
  url.searchParams.set("travelmode", GOOGLE_TRAVEL_MODES[mode]);
  return url.href;
}

// ---------------------------------------------------------------------------------------------
// Images publiques : Wikimedia Commons (+ Wikidata P18 / P948)
// ---------------------------------------------------------------------------------------------

function commonsTitle(value: string | undefined): string | null {
  if (!value) return null;
  let title = value.trim();
  const match = title.match(/commons\.wikimedia\.org\/wiki\/(File:[^?#]+)/i);
  if (match) title = decodeURIComponent(match[1]);
  if (!/^File:/i.test(title)) return null;
  return title.replaceAll("_", " ").slice(0, 250);
}

function stripHtml(value: unknown): string {
  return typeof value === "string" ? value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
}

/** Titres `File:…` → URL de vignette https et attribution. Les fichiers non-image sont ignorés. */
async function commonsImages(titles: string[], width: number): Promise<Map<string, CommonsImage>> {
  const unique = [...new Set(titles)];
  const result = new Map<string, CommonsImage>();
  for (let index = 0; index < unique.length; index += 40) {
    const batch = unique.slice(index, index + 40);
    const url = new URL("https://commons.wikimedia.org/w/api.php");
    url.search = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", redirects: "1",
      prop: "imageinfo", iiprop: "url|mime|extmetadata", iiurlwidth: String(width),
      iiextmetadatafilter: "Artist|LicenseShortName", titles: batch.join("|"),
    }).toString();
    try {
      const data = await fetchJson<{
        query?: {
          normalized?: { from: string; to: string }[];
          redirects?: { from: string; to: string }[];
          pages?: { title: string; missing?: boolean; imageinfo?: { thumburl?: string; mime?: string; extmetadata?: Record<string, { value?: string }> }[] }[];
        };
      }>(url, {}, 10_000);
      const aliases = new Map<string, string>();
      for (const { from, to } of [...(data.query?.normalized ?? []), ...(data.query?.redirects ?? [])]) aliases.set(to, from);
      for (const page of data.query?.pages ?? []) {
        const info = page.imageinfo?.[0];
        if (page.missing || !info?.thumburl || !IMAGE_MIME.has(info.mime ?? "")) continue;
        if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(info.thumburl)) continue;
        const artist = stripHtml(info.extmetadata?.Artist?.value).slice(0, 120);
        const license = stripHtml(info.extmetadata?.LicenseShortName?.value).slice(0, 40);
        const image = { url: info.thumburl, attribution: [artist, license, "Wikimedia Commons"].filter(Boolean).join(" · ").slice(0, 300) };
        result.set(page.title, image);
        // Retrouve aussi le titre d'origine (avant normalisation / redirection).
        let alias = aliases.get(page.title);
        while (alias && !result.has(alias)) {
          result.set(alias, image);
          alias = aliases.get(alias);
        }
      }
    } catch (error) {
      console.warn("Wikimedia Commons indisponible", errorMessage(error));
    }
  }
  return result;
}

type WikidataEntity = { claims?: Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]> };

async function wikidataEntities(ids: string[]): Promise<Record<string, WikidataEntity>> {
  const valid = [...new Set(ids.filter((id) => /^Q\d+$/.test(id)))];
  const entities: Record<string, WikidataEntity> = {};
  for (let index = 0; index < valid.length; index += 50) {
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.search = new URLSearchParams({ action: "wbgetentities", format: "json", props: "claims", ids: valid.slice(index, index + 50).join("|") }).toString();
    try {
      const data = await fetchJson<{ entities?: Record<string, WikidataEntity> }>(url, {}, 10_000);
      Object.assign(entities, data.entities ?? {});
    } catch (error) {
      console.warn("Wikidata indisponible", errorMessage(error));
    }
  }
  return entities;
}

function claimString(entity: WikidataEntity | undefined, property: string): string | null {
  const value = entity?.claims?.[property]?.[0]?.mainsnak?.datavalue?.value;
  return typeof value === "string" ? value : null;
}

/** Photo par lieu : tag Commons, sinon image Wikidata (P18), sinon photo géolocalisée au nom proche (visites). */
async function placeImages(places: Candidate[]): Promise<Map<string, CommonsImage>> {
  const titleByRef = new Map<string, string>();
  for (const place of places) {
    const title = commonsTitle(place.tags.wikimedia_commons) ?? commonsTitle(place.tags.image);
    if (title) titleByRef.set(place.ref, title);
  }

  const needWikidata = places.filter((place) => !titleByRef.has(place.ref) && place.tags.wikidata);
  const entities = await wikidataEntities(needWikidata.map((place) => place.tags.wikidata));
  for (const place of needWikidata) {
    const file = claimString(entities[place.tags.wikidata], "P18");
    if (file) titleByRef.set(place.ref, `File:${file}`);
  }

  // Recherche géolocalisée limitée aux visites, et seulement si le nom du fichier évoque le lieu.
  const needGeo = places.filter((place) => !titleByRef.has(place.ref) && place.kind === "visite").slice(0, 10);
  await mapLimit(needGeo, 3, async (place) => {
    const words = normalize(place.name).split(" ").filter((word) => word.length > 3);
    if (!words.length) return;
    const url = new URL("https://commons.wikimedia.org/w/api.php");
    url.search = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", list: "geosearch",
      gscoord: `${place.point.lat}|${place.point.lng}`, gsradius: "80", gslimit: "10", gsnamespace: "6",
    }).toString();
    try {
      const data = await fetchJson<{ query?: { geosearch?: { title: string }[] } }>(url, {}, 7000);
      const match = data.query?.geosearch?.find(({ title }) => words.some((word) => normalize(title).includes(word)));
      if (match) titleByRef.set(place.ref, match.title);
    } catch (error) {
      console.warn("Recherche Commons géolocalisée indisponible", errorMessage(error));
    }
  });

  const images = await commonsImages([...titleByRef.values()], 960);
  const result = new Map<string, CommonsImage>();
  for (const [ref, title] of titleByRef) {
    const image = images.get(title) ?? images.get(title.replaceAll("_", " "));
    if (image) result.set(ref, image);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Visuels du voyage : article Wikipedia de la destination (fr puis en), puis Pexels / Unsplash (si clé),
// sinon Wikidata (P18 et bannière Wikivoyage P948, lieux géolocalisés uniquement)
// ---------------------------------------------------------------------------------------------

interface Visuals {
  hero: string | null;
  banner: string | null;
  attribution: string | null;
  source: string;
}

async function pexelsVisuals(apiKey: string, query: string): Promise<Visuals | null> {
  const url = new URL("https://api.pexels.com/v1/search");
  url.search = new URLSearchParams({ query, orientation: "landscape", per_page: "5" }).toString();
  const data = await fetchJson<{ photos?: { photographer?: string; src?: { large2x?: string; landscape?: string } }[] }>(url, { headers: { Authorization: apiKey } }, 8000);
  const photo = data.photos?.find((item) => item.src?.large2x?.startsWith("https://"));
  if (!photo?.src?.large2x) return null;
  return {
    hero: photo.src.large2x,
    banner: photo.src.landscape?.startsWith("https://") ? photo.src.landscape : photo.src.large2x,
    attribution: `Photo : ${clean(photo.photographer, 100) || "Pexels"} · Pexels`,
    source: "pexels",
  };
}

async function unsplashVisuals(accessKey: string, query: string): Promise<Visuals | null> {
  const url = new URL("https://api.unsplash.com/search/photos");
  url.search = new URLSearchParams({ query, orientation: "landscape", per_page: "5", content_filter: "high" }).toString();
  const data = await fetchJson<{ results?: { user?: { name?: string }; urls?: { regular?: string; raw?: string }; links?: { download_location?: string } }[] }>(
    url,
    { headers: { Authorization: `Client-ID ${accessKey}`, "Accept-Version": "v1" } },
    8000,
  );
  const photo = data.results?.find((item) => item.urls?.regular?.startsWith("https://"));
  if (!photo?.urls?.regular) return null;
  // Exigence de l'API Unsplash : signaler l'utilisation de la photo.
  if (photo.links?.download_location) {
    fetch(photo.links.download_location, { headers: { Authorization: `Client-ID ${accessKey}` }, signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
  const banner = photo.urls.raw?.startsWith("https://") ? `${photo.urls.raw}&w=1800&h=560&fit=crop&q=80` : photo.urls.regular;
  return { hero: photo.urls.regular, banner, attribution: `Photo : ${clean(photo.user?.name, 100) || "Unsplash"} · Unsplash`, source: "unsplash" };
}

// Cartes, drapeaux, blasons, logos, montages : jamais en couverture.
const NOT_A_COVER = /\.svg$|\b(map|maps|carte|karte|locator|location|flag|drapeau|flagge|coat of arms|blason|armoiries|wappen|emblem|seal|logo|montage|collage|diagram|plan)\b/i;
// Au-delà, l'article décrit un homonyme (Paris, Texas ; Dublin, Ohio) ; marge large pour les pays.
const COVER_MAX_DISTANCE_M = 1_500_000;

type WikipediaPage = {
  title: string;
  missing?: boolean;
  pageimage?: string;
  original?: { source?: string; width?: number; height?: number };
  coordinates?: { lat?: number; lon?: number }[];
  pageprops?: { disambiguation?: string; wikibase_item?: string };
};

/**
 * Photo éditoriale de l'article Wikipedia officiel de la destination (fr puis en) : skyline, monument
 * ou paysage choisi par les rédacteurs, libre de droits, en paysage. Bannière Wikivoyage (P948) si elle existe.
 */
async function wikipediaVisuals(city: string, country: string, near: Point | null): Promise<Visuals | null> {
  const props = {
    action: "query", format: "json", formatversion: "2", redirects: "1",
    prop: "pageimages|coordinates|pageprops", piprop: "original|thumbnail|name", pithumbsize: "1600",
    pilicense: "free", ppprop: "disambiguation|wikibase_item",
  };
  const acceptable = (page: WikipediaPage | undefined): page is WikipediaPage & { pageimage: string } => {
    if (!page || page.missing || page.pageprops?.disambiguation !== undefined || !page.pageimage) return false;
    if (NOT_A_COVER.test(page.pageimage.replaceAll("_", " "))) return false;
    const { width = 0, height = 0 } = page.original ?? {};
    if (width < 1000 || width < height * 1.1) return false;
    const coordinate = page.coordinates?.[0];
    const point = toPoint(coordinate?.lat, coordinate?.lon);
    return !near || !point || haversine(near, point) <= COVER_MAX_DISTANCE_M;
  };

  let errors = 0;
  let found: (WikipediaPage & { pageimage: string }) | undefined;
  for (const lang of ["fr", "en"]) {
    const api = `https://${lang}.wikipedia.org/w/api.php`;
    try {
      // Article exact (« Tokyo », « Japon »), puis recherche plein texte avec le pays.
      const exact = new URL(api);
      exact.search = new URLSearchParams({ ...props, titles: city }).toString();
      const direct = await fetchJson<{ query?: { pages?: WikipediaPage[] } }>(exact, {}, 8000);
      found = direct.query?.pages?.find(acceptable);
      if (!found && country) {
        const search = new URL(api);
        search.search = new URLSearchParams({ ...props, generator: "search", gsrnamespace: "0", gsrlimit: "3", gsrsearch: `${city} ${country}` }).toString();
        const results = await fetchJson<{ query?: { pages?: (WikipediaPage & { index?: number })[] } }>(search, {}, 8000);
        // Sans coordonnées, un résultat de recherche n'est pas forcément un lieu.
        found = [...(results.query?.pages ?? [])]
          .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
          .filter((page) => Boolean(page.coordinates?.length))
          .find(acceptable);
      }
    } catch (error) {
      errors += 1;
      console.warn(`Wikipedia (${lang}) indisponible`, errorMessage(error));
    }
    if (found) break;
  }
  if (!found) {
    if (errors === 2) throw new Error("Wikipedia indisponible");
    return null;
  }

  const heroTitle = `File:${found.pageimage.replaceAll("_", " ")}`;
  const bannerFile = /^Q\d+$/.test(found.pageprops?.wikibase_item ?? "")
    ? claimString((await wikidataEntities([found.pageprops!.wikibase_item!]))[found.pageprops!.wikibase_item!], "P948")
    : null;
  const bannerTitle = bannerFile ? `File:${bannerFile.replaceAll("_", " ")}` : null;
  // Commons confirme la licence et fournit l'attribution ; un fichier propre à Wikipedia est ignoré.
  const [heroImages, bannerImages] = await Promise.all([
    commonsImages([heroTitle], 1600),
    bannerTitle ? commonsImages([bannerTitle], 2000) : Promise.resolve(new Map<string, CommonsImage>()),
  ]);
  const hero = heroImages.get(heroTitle);
  if (!hero) return null;
  const banner = bannerTitle ? bannerImages.get(bannerTitle) : undefined;
  return { hero: hero.url, banner: (banner ?? hero).url, attribution: hero.attribution, source: "wikipedia" };
}

async function wikimediaVisuals(city: string, near: Point | null): Promise<Visuals | null> {
  const search = new URL("https://www.wikidata.org/w/api.php");
  search.search = new URLSearchParams({ action: "wbsearchentities", format: "json", language: "fr", uselang: "fr", type: "item", limit: "7", search: city }).toString();
  const found = await fetchJson<{ search?: { id: string }[] }>(search, {}, 8000);
  const ids = (found.search ?? []).map((item) => item.id);
  if (!ids.length) return null;
  const entities = await wikidataEntities(ids);

  // Homonymes (Paris, Texas…) : on garde l'entité la plus proche de la destination si elle est connue.
  const ranked = ids
    .map((id) => {
      const entity = entities[id];
      const coordinate = entity?.claims?.P625?.[0]?.mainsnak?.datavalue?.value as { latitude?: number; longitude?: number } | undefined;
      const point = toPoint(coordinate?.latitude, coordinate?.longitude);
      const image = claimString(entity, "P18");
      return { point, distance: near && point ? haversine(near, point) : null, hero: image && !NOT_A_COVER.test(image) ? image : null, banner: claimString(entity, "P948") };
    })
    // Sans coordonnées, l'entité n'est pas un lieu (personne, groupe, œuvre…) : son image serait un portrait sans rapport.
    .filter((item) => item.point && (item.hero || item.banner))
    .filter((item) => !near || item.distance === null || item.distance < 60_000)
    .sort((a, b) => (a.distance ?? Number.MAX_VALUE) - (b.distance ?? Number.MAX_VALUE));
  const best = near ? ranked.find((item) => item.distance !== null) ?? ranked[0] : ranked[0];
  if (!best) return null;

  const heroTitle = best.hero ? `File:${best.hero}` : null;
  const bannerTitle = best.banner ? `File:${best.banner}` : null;
  const [heroImages, bannerImages] = await Promise.all([
    heroTitle ? commonsImages([heroTitle], 1600) : Promise.resolve(new Map<string, CommonsImage>()),
    bannerTitle ? commonsImages([bannerTitle], 2000) : Promise.resolve(new Map<string, CommonsImage>()),
  ]);
  const hero = heroTitle ? heroImages.get(heroTitle) ?? heroImages.get(heroTitle.replaceAll("_", " ")) : undefined;
  const banner = bannerTitle ? bannerImages.get(bannerTitle) ?? bannerImages.get(bannerTitle.replaceAll("_", " ")) : undefined;
  if (!hero && !banner) return null;
  return {
    hero: (hero ?? banner)!.url,
    banner: (banner ?? hero)!.url,
    attribution: (hero ?? banner)!.attribution,
    source: "wikimedia",
  };
}

async function findVisuals(trip: Record<string, unknown>, near: Point | null, warnings: string[]): Promise<Visuals | null> {
  const { city, country } = cityOf(trip);
  if (!city) return null;
  const query = [city, country].filter(Boolean).join(" ");
  const pexelsKey = Deno.env.get("PEXELS_API_KEY");
  const unsplashKey = Deno.env.get("UNSPLASH_ACCESS_KEY") ?? Deno.env.get("UNSPLASH_API_KEY");
  // Wikipedia d'abord : photo éditoriale de l'article officiel, plus fiable qu'une recherche de banque d'images.
  const providers: [string, () => Promise<Visuals | null>][] = [
    ["Wikipedia", () => wikipediaVisuals(city, country, near)],
    ...(pexelsKey ? [["Pexels", () => pexelsVisuals(pexelsKey, query)] as [string, () => Promise<Visuals | null>]] : []),
    ...(unsplashKey ? [["Unsplash", () => unsplashVisuals(unsplashKey, query)] as [string, () => Promise<Visuals | null>]] : []),
    ["Wikimedia", () => wikimediaVisuals(city, near)],
  ];
  for (const [label, provider] of providers) {
    try {
      const visuals = await provider();
      if (visuals) return visuals;
    } catch (error) {
      warnings.push(`Visuels ${label} indisponibles (${errorMessage(error)}).`);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------------------------

async function requireWriter(userClient: SupabaseClient, jwt: string, tripId: string): Promise<{ userId: string; role: string }> {
  const { data: { user }, error } = await userClient.auth.getUser(jwt);
  if (error || !user) throw new HttpError(401, "Session invalide ou expirée. Reconnectez-vous.");
  const { data: membership, error: membershipError } = await userClient
    .from("trip_members")
    .select("role")
    .eq("trip_id", tripId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError) throw new HttpError(500, `Impossible de vérifier vos droits : ${membershipError.message}`);
  if (!membership) throw new HttpError(403, "Vous n'êtes pas membre de ce voyage.");
  if (membership.role !== "admin" && membership.role !== "traveler") {
    throw new HttpError(403, "Seuls l'organisateur et les voyageurs peuvent générer des suggestions.");
  }
  return { userId: user.id, role: membership.role };
}

/**
 * Seule cause de 409 : la base n'a pas encore les colonnes de la génération automatique
 * (migration non appliquée, ou cache de schéma PostgREST pas rechargé). Rien à voir avec les lieux
 * existants ni avec un verrou : le message liste précisément ce qui manque.
 */
async function assertSchema(userClient: SupabaseClient, trip: Record<string, unknown>, tripId: string): Promise<void> {
  const missing = REQUIRED_TRIP_COLUMNS.filter((column) => !(column in trip)).map((column) => `trips.${column}`);
  const { error } = await userClient.from("places").select(REQUIRED_PLACE_COLUMNS.join(", ")).eq("trip_id", tripId).limit(1);
  if (error) {
    const undefinedColumn = error.code === "42703" || /column .* does not exist/i.test(error.message);
    if (!undefinedColumn) throw new HttpError(500, `Impossible de lire les adresses du voyage : ${error.message}`);
    const column = error.message.match(/column\s+"?([\w.]+)"?/i)?.[1];
    missing.push(column ? (column.includes(".") ? column : `places.${column}`) : "places (colonnes des suggestions)");
  }
  if (!missing.length) return;
  throw new HttpError(
    409,
    `La base de données n'est pas à jour pour les suggestions automatiques (colonnes manquantes : ${missing.join(", ")}). `
      + "Exécutez supabase/add_trip_auto_plan.sql dans le SQL Editor Supabase, puis réessayez.",
    "SCHEMA_OUTDATED",
    { missing },
  );
}

/** Table absente (migration non appliquée) : Postgres 42P01, cache de schéma PostgREST PGRST205. */
function isMissingRelation(error: { code?: string; message?: string } | null, relation: string): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const message = error.message ?? "";
  return message.toLowerCase().includes(relation) && /(does not exist|schema cache|could not find)/i.test(message);
}

/**
 * Étape ciblée : `stageId` si fourni, sinon la première étape du voyage. `null` quand la base n'a pas
 * encore la table `trip_stages` ou que le voyage n'a aucune étape (génération au niveau du voyage).
 */
async function resolveStage(userClient: SupabaseClient, tripId: string, stageId: string | null): Promise<StageInfo | null> {
  const { data, error } = await userClient
    .from("trip_stages")
    .select("*")
    .eq("trip_id", tripId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) {
    if (!isMissingRelation(error, "trip_stages")) throw new HttpError(500, `Impossible de lire les étapes du voyage : ${error.message}`);
    if (stageId) {
      throw new HttpError(
        409,
        "La base de données n'est pas à jour pour les voyages multi-étapes (table trip_stages absente). "
          + "Exécutez supabase/add_multi_stage_roadtrip.sql dans le SQL Editor Supabase, puis réessayez.",
        "SCHEMA_OUTDATED",
        { missing: ["trip_stages", "places.stage_id"] },
      );
    }
    return null;
  }
  const stages = (data ?? []) as Record<string, any>[];
  if (!stages.length) {
    if (stageId) throw new HttpError(404, "Cette étape n'existe plus. Rechargez le voyage puis réessayez.", "STAGE_NOT_FOUND");
    return null;
  }
  const index = stageId ? stages.findIndex((row) => String(row.id).toLowerCase() === stageId) : 0;
  if (index < 0) throw new HttpError(404, "Cette étape n'existe plus. Rechargez le voyage puis réessayez.", "STAGE_NOT_FOUND");
  const row = stages[index];
  return { id: String(row.id), index, count: stages.length, label: stageLabelOf(row, index), row };
}

/** Suggestion personnalisée par le groupe (note, photo, réservation) : jamais remplacée, même en mode `force`. */
function isPersonalized(row: { note?: string | null; booking_link?: string | null; image_path?: string | null; image_paths?: string[] | null }): boolean {
  return Boolean(row.note?.trim() || row.booking_link || row.image_path || row.image_paths?.length);
}

async function handle(request: Request): Promise<Response> {
  const startedAt = Date.now();
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") throw new HttpError(405, "Méthode non autorisée.");

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) throw new HttpError(500, "Configuration Supabase incomplète côté serveur.");

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) throw new HttpError(401, "Connectez-vous pour générer des suggestions.");

  let body: { tripId?: unknown; trip_id?: unknown; refreshVisuals?: unknown; force?: unknown; stageId?: unknown; stage_id?: unknown };
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "Requête invalide.");
  }
  // `tripId` / `stageId` (client actuel) ou `trip_id` / `stage_id` (appels manuels, scripts).
  const rawTripId = body.tripId ?? body.trip_id;
  const tripId = typeof rawTripId === "string" ? rawTripId.trim().toLowerCase() : "";
  if (!UUID.test(tripId)) throw new HttpError(400, "Identifiant de voyage invalide.");
  // Étape ciblée (voyage multi-étapes) : facultative, mais toujours un UUID si elle est fournie.
  const rawStageId = body.stageId ?? body.stage_id;
  const requestedStageId = rawStageId === undefined || rawStageId === null || rawStageId === ""
    ? null
    : typeof rawStageId === "string" ? rawStageId.trim().toLowerCase() : rawStageId;
  if (requestedStageId !== null && (typeof requestedStageId !== "string" || !UUID.test(requestedStageId))) {
    throw new HttpError(400, "Identifiant d'étape invalide.");
  }
  // Remplacer des visuels existants (destination modifiée) est réservé à l'organisateur, comme l'édition du voyage.
  const wantsVisualRefresh = body.refreshVisuals === true;
  // « Régénérer les suggestions » : remplace toutes les suggestions automatiques non programmées et non personnalisées.
  const force = body.force === true;

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const serviceClient = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { userId, role } = await requireWriter(userClient, authorization.slice("Bearer ".length).trim(), tripId);
  const refreshVisuals = wantsVisualRefresh && role === "admin";

  const { data: trip, error: tripError } = await userClient.from("trips").select("*").eq("id", tripId).maybeSingle();
  if (tripError) throw new HttpError(500, `Impossible de lire le voyage : ${tripError.message}`);
  if (!trip) throw new HttpError(404, "Voyage introuvable.");
  await assertSchema(userClient, trip, tripId);
  const stage = await resolveStage(userClient, tripId, requestedStageId);

  // Limite d'appels (aussi en mode `force`) : protège les quotas des services gratuits et de Gemini.
  // L'horodatage sert de verrou court ; il expire seul au bout de COOLDOWN_MS. Il est posé sur l'étape
  // ciblée : deux étapes d'un même voyage peuvent être générées l'une après l'autre sans attendre.
  const lockTable = stage ? "trip_stages" : "trips";
  const lockId = stage ? stage.id : tripId;
  const previousRun: string | null = (stage ? stage.row.auto_plan_generated_at : trip.auto_plan_generated_at) ?? null;
  const elapsed = Date.now() - (previousRun ? Date.parse(previousRun) : 0);
  if (elapsed >= 0 && elapsed < COOLDOWN_MS) {
    const seconds = Math.max(1, Math.ceil((COOLDOWN_MS - elapsed) / 1000));
    const target = stage && stage.count > 1 ? `l'étape « ${stage.label} »` : "ce voyage";
    throw new HttpError(429, `Une génération vient d'être lancée pour ${target}. Réessayez dans ${seconds} s.`, "COOLDOWN", { retryAfterSeconds: seconds });
  }
  const { error: lockError } = await serviceClient.from(lockTable).update({ auto_plan_generated_at: new Date().toISOString() }).eq("id", lockId);
  if (lockError) console.warn("Horodatage de génération non enregistré", lockError.message);

  try {
    return await generate({ trip, tripId, userId, userClient, serviceClient, refreshVisuals, force, startedAt, stage });
  } catch (error) {
    // Échec : on libère le verrou pour qu'un nouvel essai soit possible immédiatement.
    try {
      await serviceClient.from(lockTable).update({ auto_plan_generated_at: previousRun }).eq("id", lockId);
    } catch (releaseError) {
      console.warn("Verrou de génération non libéré", errorMessage(releaseError));
    }
    throw error;
  }
}

interface GenerationContext {
  trip: Record<string, any>;
  tripId: string;
  userId: string;
  userClient: SupabaseClient;
  serviceClient: SupabaseClient;
  refreshVisuals: boolean;
  force: boolean;
  startedAt: number;
  stage: StageInfo | null;
}

type PlaceRow = Record<string, unknown> & { id: string; name: string };

/**
 * Validation avant insertion, calquée sur les contraintes de `places` (schema.sql) : une valeur
 * invalide est corrigée ou retirée plutôt que de faire échouer tout le lot.
 */
function sanitizeRow(row: PlaceRow): PlaceRow | null {
  const name = clean(row.name, 120);
  if (!name || typeof row.id !== "string" || !row.id || !KINDS.has(row.kind as Kind)) return null;
  const point = toPoint(row.latitude, row.longitude);
  const httpsOrNull = (value: unknown, pattern = /^https:\/\//) =>
    typeof value === "string" && pattern.test(value) && value.length <= 2000 ? value : null;
  const nonNegativeInt = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null);
  return {
    ...row,
    name,
    category: clean(row.category, 80),
    description: clean(row.description, 600),
    address: clean(row.address, 300),
    opening_hours: clean(row.opening_hours, 200),
    price: clean(row.price, 60) || "Tarif non communiqué",
    official_website: httpsOrNull(row.official_website),
    latitude: point?.lat ?? null,
    longitude: point?.lng ?? null,
    distance_meters: nonNegativeInt(row.distance_meters),
    travel_duration_minutes: nonNegativeInt(row.travel_duration_minutes),
    travel_mode: TRAVEL_MODES.has(row.travel_mode as Mode) ? row.travel_mode : null,
    image_url: httpsOrNull(row.image_url),
    image_attribution: row.image_url ? clean(row.image_attribution, 300) || null : null,
    google_maps_url: httpsOrNull(row.google_maps_url, /^https:\/\/www\.google\.com\/maps\//),
  };
}

/**
 * Insertion groupée ; si le lot est refusé (contrainte, RLS…), nouvel essai ligne par ligne pour
 * enregistrer tout ce qui peut l'être et remonter la cause exacte des refus.
 */
async function insertPlaces(userClient: SupabaseClient, rows: PlaceRow[], warnings: string[]): Promise<number> {
  if (!rows.length) return 0;
  const { data, error } = await userClient.from("places").upsert(rows, { onConflict: "trip_id,id", ignoreDuplicates: true }).select("id");
  if (!error) return data?.length ?? 0;
  console.error("Insertion groupée des lieux refusée", error);

  let inserted = 0;
  const failures: string[] = [];
  for (const row of rows) {
    const { data: one, error: rowError } = await userClient.from("places").upsert(row, { onConflict: "trip_id,id", ignoreDuplicates: true }).select("id");
    if (rowError) failures.push(`${row.name} : ${rowError.message}`);
    else inserted += one?.length ?? 0;
  }
  if (!inserted) {
    throw new HttpError(500, `Impossible d'enregistrer les lieux : ${error.message}`, "PLACES_INSERT_FAILED", { failures: failures.slice(0, 5) });
  }
  if (failures.length) warnings.push(`${failures.length} lieu${failures.length > 1 ? "x" : ""} non enregistré${failures.length > 1 ? "s" : ""} (${failures.slice(0, 2).join(" ; ")}).`);
  return inserted;
}

async function generate({ trip, tripId, userId, userClient, serviceClient, refreshVisuals, force, startedAt, stage }: GenerationContext): Promise<Response> {
  const warnings: string[] = [];
  const timeLeft = () => TIME_BUDGET_MS - (Date.now() - startedAt);
  // Étape ciblée (hébergement, ville, dates de l'étape), sinon champs historiques du voyage.
  const anchorSource = anchorSourceOf(trip, stage);
  const { city, country } = anchorSource;
  const multiStage = Boolean(stage && stage.count > 1);
  // Coordonnées géocodées : mêmes noms de colonnes sur `trips` et `trip_stages`.
  const coordinatePatch: Record<string, number> = {};

  // Point d'ancrage : hébergement (géocodé si besoin), sinon destination. La destination est
  // située d'abord : l'hébergement est ensuite cherché autour d'elle. Sans ce biais, l'adresse
  // d'une étape 2+ (souvent sans coordonnées) pouvait tomber sur un homonyme dans un autre pays.
  const storedDestination = anchorSource.destinationPoint;
  const storedAccommodation = anchorSource.hasAccommodation ? anchorSource.accommodationPoint : null;
  const accommodationQuery = anchorSource.hasAccommodation && !storedAccommodation
    ? [anchorSource.accommodationAddress || anchorSource.accommodationName, city].filter(Boolean).join(", ")
    : "";
  const geocodedDestination = storedDestination ? null : await geocode(anchorSource.destination || city, null, city);
  const destination = storedDestination ?? geocodedDestination;
  let geocodedAccommodation = accommodationQuery ? await geocode(accommodationQuery, destination) : null;
  // Nom d'hébergement seul, introuvable : nouvel essai « nom, ville » quand l'adresse a échoué.
  if (accommodationQuery && !geocodedAccommodation && anchorSource.accommodationAddress && anchorSource.accommodationName) {
    geocodedAccommodation = await geocode([anchorSource.accommodationName, city].filter(Boolean).join(", "), destination);
  }
  if (geocodedAccommodation && destination && haversine(geocodedAccommodation, destination) > MAX_ACCOMMODATION_DISTANCE_M) {
    console.warn("Hébergement géocodé trop loin de la destination, ignoré", accommodationQuery);
    geocodedAccommodation = null;
  }
  if (!storedDestination && destination) Object.assign(coordinatePatch, { destination_lat: destination.lat, destination_lng: destination.lng });
  if (geocodedAccommodation) Object.assign(coordinatePatch, { accommodation_lat: geocodedAccommodation.lat, accommodation_lng: geocodedAccommodation.lng });
  if (accommodationQuery && !geocodedAccommodation) {
    warnings.push(`L'adresse de l'hébergement${multiStage ? ` (${stage!.label})` : ""} n'a pas pu être située : recherche autour du centre de la destination.`);
  }

  const anchor: Point | null = storedAccommodation ?? geocodedAccommodation ?? destination;
  const anchorType: "accommodation" | "destination" = storedAccommodation || geocodedAccommodation ? "accommodation" : "destination";

  // Visuels : toujours ceux du voyage entier (destination du voyage), jamais d'une étape.
  const visualsPromise = !refreshVisuals && trip.hero_image_url && trip.banner_image_url
    ? Promise.resolve(null)
    : findVisuals(trip, toPoint(trip.destination_lat, trip.destination_lng) ?? destination ?? anchor, warnings);

  const mobility = resolveMobility(trip);
  const preferences = readPreferences(trip);
  const interests = Array.isArray(preferences.interests) ? preferences.interests.map(String) : [];
  const travelStyle = typeof preferences.travel_style === "string" ? preferences.travel_style : null;
  const quotas = { ...QUOTAS };
  if (interests.includes("nightlife")) quotas.pub = 8;
  if (travelStyle === "family") quotas.pub = 3;
  if (interests.includes("food")) quotas.food = 10;

  let inserted = 0;
  let removed = 0;
  let usedAi = false;
  let source: "openstreetmap" | "gemini" | null = null;
  let radius: number | null = null;
  let found = 0;

  if (!anchor) {
    warnings.push(`« ${clean(anchorSource.destination, 120) || "La destination"} » n'a pu être située par aucun service de géocodage : aucun lieu recherché. Vérifiez l'orthographe de la destination ou ajoutez l'adresse de l'hébergement.`);
  } else {
    // Adresses déjà présentes : seules les suggestions automatiques non programmées sont remplaçables.
    // Par défaut, uniquement celles jamais modifiées ; en mode `force`, toutes celles sans note, photo
    // ni réservation ajoutée par le groupe. Les adresses saisies à la main ne sont jamais touchées.
    // Voyage multi-étapes : seules les suggestions de l'étape ciblée sont remplaçables (les adresses
    // sans étape, antérieures aux étapes, appartiennent à la première). Toutes les adresses du voyage
    // restent prises en compte pour éviter les doublons.
    const existingColumns = `id, name, latitude, longitude, is_auto_generated, created_at, updated_at, note, booking_link, image_path, image_paths${stage ? ", stage_id" : ""}`;
    const [{ data: existing, error: existingError }, { data: scheduled, error: scheduledError }] = await Promise.all([
      userClient.from("places").select(existingColumns).eq("trip_id", tripId),
      userClient.from("day_schedule").select("place_id").eq("trip_id", tripId),
    ]);
    if (existingError || scheduledError) throw new HttpError(500, `Impossible de lire les adresses du voyage : ${(existingError ?? scheduledError)!.message}`);
    const scheduledIds = new Set((scheduled ?? []).map((row: { place_id: string }) => row.place_id));
    const inStage = (row: Record<string, any>) => !stage || row.stage_id === stage.id || (stage.index === 0 && row.stage_id == null);
    const existingRows = (existing ?? []) as Record<string, any>[];
    const replaceable = existingRows.filter((row) => row.is_auto_generated
      && inStage(row)
      && !scheduledIds.has(row.id)
      && (force ? !isPersonalized(row) : row.created_at === row.updated_at));
    const replaceableIds = new Set(replaceable.map((row) => row.id));
    const kept = existingRows.filter((row) => !replaceableIds.has(row.id));
    // Identifiants : uniques dans tout le voyage (clé primaire `trip_id, id`). Noms : un homonyme
    // d'une autre étape (chaîne, « Café Central » de deux villes) n'est un doublon que s'il est
    // tout proche ; avant, tout nom déjà présent dans le voyage écartait le lieu des étapes 2+.
    const keptIds = new Set(kept.map((row) => row.id));
    const keptByName = new Map<string, { sameStage: boolean; point: Point | null }[]>();
    for (const row of kept) {
      const key = normalize(String(row.name ?? ""));
      if (!key) continue;
      keptByName.set(key, [...(keptByName.get(key) ?? []), { sameStage: inStage(row), point: toPoint(row.latitude, row.longitude) }]);
    }
    const isNew = (candidate: Candidate) => !keptIds.has(candidate.ref) && !(keptByName.get(normalize(candidate.name)) ?? []).some((row) => (
      row.sameStage || (row.point !== null && haversine(row.point, candidate.point) < SAME_PLACE_DISTANCE_M)
    ));

    // 1. OpenStreetMap, rayon élargi tant que la zone est trop pauvre.
    const baseRadius = resolveRadius(trip, mobility.primary, anchorType);
    const radii = [...new Set([baseRadius, Math.min(MAX_RADIUS_METERS, baseRadius * 2), MAX_RADIUS_METERS])].filter((value) => value >= baseRadius);
    const overpassDeadline = Date.now() + Math.min(OVERPASS_BUDGET_MS + 20_000, timeLeft() - 45_000);
    let candidates: Candidate[] = [];
    let overpassError: string | null = null;
    for (const attempt of radii) {
      if (overpassDeadline - Date.now() < 8000) break;
      try {
        const elements = await fetchOverpass(anchor, attempt, Math.min(overpassDeadline, Date.now() + OVERPASS_BUDGET_MS));
        candidates = buildCandidates(elements, anchor, attempt, interests).filter(isNew);
        radius = attempt;
        overpassError = null;
      } catch (error) {
        overpassError = errorMessage(error);
        // Instances hors service : inutile d'élargir. Les candidats d'un essai précédent restent valables.
        break;
      }
      if (candidates.length >= MIN_CANDIDATES) break;
    }
    if (overpassError && !candidates.length) warnings.push(overpassError);
    if (radius && radius > baseRadius && candidates.length) warnings.push(`Peu d'adresses à proximité immédiate : recherche élargie à ${formatDistance(radius)}.`);
    const searchRadius = radius ?? baseRadius;
    radius = searchRadius;
    if (candidates.length) source = "openstreetmap";

    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    const geminiModel = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";
    const aiContext = {
      destination: [city, country].filter(Boolean).join(", "),
      ...(multiStage ? { etape: `${stage!.label} (${stage!.index + 1}/${stage!.count} du road trip)` } : {}),
      anchor: anchorType === "accommodation" ? "hébergement" : "centre de la destination",
      dates: `${anchorSource.startDate} → ${anchorSource.endDate}`,
      travelers: trip.travelers_count,
      travel_style: travelStyle,
      interests,
      mobility: mobility.primary,
    };

    let enrichment: Map<string, Enrichment> | null = null;
    let short: Candidate[] = [];
    if (candidates.length) {
      // 2a. Sélection et enrichissement Gemini des candidats OpenStreetMap.
      short = shortlist(candidates, SHORTLIST);
      if (geminiKey && timeLeft() > 60_000) {
        try {
          enrichment = await enrichWithGemini(geminiKey, geminiModel, aiContext, short, quotas);
          usedAi = true;
        } catch (error) {
          warnings.push(`Gemini indisponible, sélection automatique utilisée (${errorMessage(error)}).`);
        }
      }
    } else if (geminiKey && timeLeft() > 50_000) {
      // 2b. Repli : OpenStreetMap n'a rien donné, Gemini propose des lieux vérifiés par géocodage.
      try {
        const suggestion = await suggestWithGemini(geminiKey, geminiModel, aiContext, anchor, searchRadius, quotas, city);
        short = suggestion.candidates.filter(isNew);
        enrichment = suggestion.enrichment;
        if (short.length) {
          usedAi = true;
          source = "gemini";
          warnings.push("OpenStreetMap n'a rien renvoyé : lieux proposés par Gemini puis vérifiés par géocodage. Vérifiez horaires et prix sur place.");
        } else {
          warnings.push("Gemini n'a proposé aucun lieu localisable autour de l'ancrage.");
        }
      } catch (error) {
        warnings.push(`Repli Gemini indisponible (${errorMessage(error)}).`);
      }
    } else if (!geminiKey && !candidates.length) {
      warnings.push("Aucun repli possible : ajoutez le secret GEMINI_API_KEY pour proposer des lieux quand OpenStreetMap ne répond pas.");
    }

    const selected = selectPlaces(short, enrichment, quotas);
    found = selected.length;
    if (selected.length) {
      const [travel, images] = await Promise.all([
        computeTravel(anchor, selected, mobility),
        timeLeft() > 25_000 ? placeImages(selected) : Promise.resolve(new Map<string, CommonsImage>()),
      ]);
      const anchorLabel = anchorType === "accommodation" ? "l'hébergement" : "le centre";
      const rows = selected.map((candidate) => {
        const extra = enrichment?.get(candidate.ref);
        const route = travel.get(candidate.ref) ?? estimateTravel(mobility.primary, candidate.crowMeters);
        const image = images.get(candidate.ref);
        const fee = (candidate.tags.fee ?? "").toLowerCase();
        const address = addressOf(candidate.tags);
        return sanitizeRow({
          trip_id: tripId,
          id: candidate.ref,
          user_id: userId,
          kind: candidate.kind,
          name: candidate.name,
          category: extra?.category || candidate.category,
          description: extra?.description || fallbackDescription(candidate),
          address,
          opening_hours: extra?.openingHours || clean(candidate.tags.opening_hours, 200),
          // Gratuité OSM explicite toujours prioritaire sur l'estimation.
          price: fee === "no" || fee === "free" ? "Gratuit" : extra?.priceLabel || fallbackPrice(candidate),
          official_website: safeHttpsUrl(candidate.tags.website || candidate.tags["contact:website"]),
          transport_details: { mode: MODE_LABELS[route.mode], duration: route.minutes, route: `${formatDistance(route.meters)} depuis ${anchorLabel}` },
          travel_time: "",
          map_query: [candidate.name, address || city].filter(Boolean).join(", "),
          details: [],
          note: "",
          accent: ACCENTS[candidate.kind],
          image_url: image?.url ?? null,
          image_attribution: image?.attribution ?? null,
          latitude: candidate.point.lat,
          longitude: candidate.point.lng,
          distance_meters: route.meters,
          travel_duration_minutes: route.minutes,
          travel_mode: route.mode,
          google_maps_url: googleMapsUrl(anchor, candidate.point, route.mode),
          is_auto_generated: true,
          // Rattachement à l'étape ciblée (colonne absente des bases non migrées : jamais envoyée sans étape).
          ...(stage ? { stage_id: stage.id } : {}),
        });
      }).filter((row): row is PlaceRow => row !== null);

      if (replaceable.length) {
        const { error } = await userClient.from("places").delete().eq("trip_id", tripId).eq("is_auto_generated", true).in("id", [...replaceableIds]);
        if (error) warnings.push(`Anciennes suggestions conservées (${error.message}).`);
        else removed = replaceable.length;
      }
      inserted = await insertPlaces(userClient, rows, warnings);
      if (!inserted && rows.length) warnings.push("Tous les lieux trouvés étaient déjà dans le carnet d'adresses.");
    } else if (!warnings.length) {
      warnings.push(`Aucun nouveau lieu trouvé dans un rayon de ${formatDistance(searchRadius)}.`);
    }
  }

  // Visuels et coordonnées manquantes : uniquement les colonnes vides, via la clé de service.
  // Coordonnées géocodées : sur l'étape ciblée ; l'étape principale (position 0) les recopie aussi
  // sur `trips` quand ses champs correspondent, pour garder les deux synchronisés.
  let visualsUpdated = false;
  let coordinatesUpdated = false;
  const visuals = await visualsPromise;
  const tripCoordinates: Record<string, number> = {};
  if (!stage) Object.assign(tripCoordinates, coordinatePatch);
  else if (stage.index === 0) {
    const sameDestination = normalize(anchorSource.destination) === normalize(clean(trip.destination, 200));
    if ("destination_lat" in coordinatePatch && sameDestination && !toPoint(trip.destination_lat, trip.destination_lng)) {
      Object.assign(tripCoordinates, { destination_lat: coordinatePatch.destination_lat, destination_lng: coordinatePatch.destination_lng });
    }
    const sameAccommodation = Boolean(trip.has_accommodation)
      && normalize(clean(trip.accommodation_name, 200)) === normalize(anchorSource.accommodationName)
      && normalize(clean(trip.accommodation_address, 400)) === normalize(anchorSource.accommodationAddress);
    if ("accommodation_lat" in coordinatePatch && sameAccommodation && !toPoint(trip.accommodation_lat, trip.accommodation_lng)) {
      Object.assign(tripCoordinates, { accommodation_lat: coordinatePatch.accommodation_lat, accommodation_lng: coordinatePatch.accommodation_lng });
    }
  }
  if (stage && Object.keys(coordinatePatch).length) {
    const { error } = await serviceClient.from("trip_stages").update(coordinatePatch).eq("id", stage.id);
    if (error) warnings.push(`Coordonnées de l'étape non enregistrées (${error.message}).`);
    else coordinatesUpdated = true;
  }
  const tripPatch: Record<string, unknown> = { ...tripCoordinates };
  if (visuals) {
    if ((refreshVisuals || !trip.hero_image_url) && visuals.hero) Object.assign(tripPatch, { hero_image_url: visuals.hero, hero_image_attribution: visuals.attribution });
    if ((refreshVisuals || !trip.banner_image_url) && visuals.banner) tripPatch.banner_image_url = visuals.banner;
  }
  if (Object.keys(tripPatch).length) {
    const { error } = await serviceClient.from("trips").update(tripPatch).eq("id", tripId);
    if (error) warnings.push(`Visuels ou coordonnées non enregistrés (${error.message}).`);
    else {
      visualsUpdated = Boolean(visuals) && ("hero_image_url" in tripPatch || "banner_image_url" in tripPatch);
      coordinatesUpdated ||= Object.keys(tripCoordinates).length > 0;
    }
  }

  return json({
    ok: true,
    anchor: anchorType,
    anchorFound: Boolean(anchor),
    radiusMeters: radius,
    source,
    found,
    inserted,
    removed,
    forced: force,
    usedAi,
    visualsUpdated,
    coordinatesUpdated,
    visualsSource: visuals?.source ?? null,
    stageId: stage?.id ?? null,
    stageIndex: stage?.index ?? null,
    stageCount: stage?.count ?? null,
    stageLabel: stage?.label ?? null,
    // Permet au client de repérer un déploiement antérieur (qui ignorait `stageId`).
    planVersion: PLAN_VERSION,
    warnings,
  });
}

Deno.serve(async (request) => {
  try {
    return await handle(request);
  } catch (error) {
    if (error instanceof HttpError) {
      return json({ error: error.message, ...(error.code ? { code: error.code } : {}), ...(error.details ? { details: error.details } : {}) }, error.status);
    }
    console.error("generate-trip-plan", error);
    return json({ error: "La génération a échoué. Réessayez plus tard." }, 500);
  }
});
