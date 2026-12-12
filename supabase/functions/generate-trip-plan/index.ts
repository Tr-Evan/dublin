// HeyHans · Edge Function `generate-trip-plan`
//
// Repère de vrais lieux autour de l'hébergement (ou de la destination) et pose les visuels du voyage :
//   1. OpenStreetMap (Overpass) : restaurants, cafés, bars, musées, monuments, parcs…
//   2. Wikimedia Commons / Wikidata : photos publiques avec attribution (Pexels / Unsplash en option)
//   3. Gemini (optionnel, JSON structuré) : sélection, description utile, estimation de prix
//   4. OSRM (routing.openstreetmap.de) ou estimation Haversine : distance et temps de trajet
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

const USER_AGENT = "HeyHans/1.0 (travel planner; Supabase Edge Function)";
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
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
const OVERPASS_BUDGET_MS = 60_000;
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

async function geocode(query: string, near?: Point | null): Promise<Point | null> {
  if (!query.trim()) return null;
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", query.slice(0, 300));
  url.searchParams.set("limit", "1");
  if (near) {
    url.searchParams.set("lat", String(near.lat));
    url.searchParams.set("lon", String(near.lng));
  }
  const data = await fetchJson<{ features?: { geometry?: { coordinates?: number[] } }[] }>(url, {}, 7000);
  const coordinates = data.features?.[0]?.geometry?.coordinates;
  return coordinates ? toPoint(coordinates[1], coordinates[0]) : null;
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

async function fetchOverpass(point: Point, radius: number): Promise<OverpassElement[]> {
  const query = overpassQuery(point, radius);
  const deadline = Date.now() + OVERPASS_BUDGET_MS;
  let lastError: unknown = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const remaining = deadline - Date.now();
    if (remaining < 5000) break;
    try {
      const data = await fetchJson<{ elements?: OverpassElement[]; remark?: string }>(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
      }, Math.min(45_000, remaining));
      // Erreur d'exécution renvoyée avec un statut 200 : on tente l'instance suivante.
      if (!data.elements?.length && data.remark) throw new Error(data.remark.slice(0, 160));
      return data.elements ?? [];
    } catch (error) {
      lastError = error;
      console.warn(`Overpass ${new URL(endpoint).host} indisponible`, errorMessage(error));
    }
  }
  throw new Error(`OpenStreetMap est momentanément indisponible, réessayez dans quelques minutes (${errorMessage(lastError)}).`);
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

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const data = await fetchJson<{ candidates?: { content?: { parts?: { text?: string }[] } }[] }>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: GEMINI_SCHEMA,
        temperature: 0.4,
        maxOutputTokens: 16_384,
      },
    }),
  }, 35_000);

  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  const parsed = JSON.parse(text) as { places?: Record<string, unknown>[] };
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
  if (enrichment) return candidates.filter((candidate) => enrichment.has(candidate.ref)).filter(take);

  // Sans IA : les mieux notés, avec au plus la moitié du quota par catégorie (pas 8 musées d'affilée),
  // puis complément avec les suivants si la zone manque de variété.
  const ordered = [...candidates].sort((a, b) => b.score - a.score);
  const perCategory = new Map<string, number>();
  const chosen = new Set<string>();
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
// Visuels du voyage : Pexels / Unsplash (si clé), sinon Wikidata (P18 et bannière Wikivoyage P948)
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
      return { entity, distance: near && point ? haversine(near, point) : null, hero: claimString(entity, "P18"), banner: claimString(entity, "P948") };
    })
    .filter((item) => item.hero || item.banner)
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
  const providers: [string, () => Promise<Visuals | null>][] = [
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

/** Suggestion personnalisée par le groupe (note, photo, réservation) : jamais remplacée, même en mode `force`. */
function isPersonalized(row: { note?: string | null; booking_link?: string | null; image_path?: string | null; image_paths?: string[] | null }): boolean {
  return Boolean(row.note?.trim() || row.booking_link || row.image_path || row.image_paths?.length);
}

async function handle(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") throw new HttpError(405, "Méthode non autorisée.");

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) throw new HttpError(500, "Configuration Supabase incomplète côté serveur.");

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) throw new HttpError(401, "Connectez-vous pour générer des suggestions.");

  let body: { tripId?: unknown; refreshVisuals?: unknown; force?: unknown };
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "Requête invalide.");
  }
  const tripId = typeof body.tripId === "string" ? body.tripId : "";
  if (!UUID.test(tripId)) throw new HttpError(400, "Identifiant de voyage invalide.");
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

  // Limite d'appels (aussi en mode `force`) : protège les quotas des services gratuits et de Gemini.
  // L'horodatage sert de verrou court ; il expire seul au bout de COOLDOWN_MS.
  const previousRun: string | null = trip.auto_plan_generated_at ?? null;
  const elapsed = Date.now() - (previousRun ? Date.parse(previousRun) : 0);
  if (elapsed >= 0 && elapsed < COOLDOWN_MS) {
    const seconds = Math.max(1, Math.ceil((COOLDOWN_MS - elapsed) / 1000));
    throw new HttpError(429, `Une génération vient d'être lancée pour ce voyage. Réessayez dans ${seconds} s.`, "COOLDOWN", { retryAfterSeconds: seconds });
  }
  const { error: lockError } = await serviceClient.from("trips").update({ auto_plan_generated_at: new Date().toISOString() }).eq("id", tripId);
  if (lockError) console.warn("Horodatage de génération non enregistré", lockError.message);

  try {
    return await generate({ trip, tripId, userId, userClient, serviceClient, refreshVisuals, force });
  } catch (error) {
    // Échec : on libère le verrou pour qu'un nouvel essai soit possible immédiatement.
    try {
      await serviceClient.from("trips").update({ auto_plan_generated_at: previousRun }).eq("id", tripId);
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
}

async function generate({ trip, tripId, userId, userClient, serviceClient, refreshVisuals, force }: GenerationContext): Promise<Response> {
  const warnings: string[] = [];
  const { city, country } = cityOf(trip);
  const coordinatePatch: Record<string, number> = {};

  // Point d'ancrage : hébergement (géocodé si besoin), sinon destination.
  let destination = toPoint(trip.destination_lat, trip.destination_lng);
  if (!destination) {
    destination = await geocode(String(trip.destination ?? "")).catch(() => null);
    if (destination) Object.assign(coordinatePatch, { destination_lat: destination.lat, destination_lng: destination.lng });
  }
  let anchor: Point | null = null;
  let anchorType: "accommodation" | "destination" = "destination";
  if (trip.has_accommodation) {
    anchor = toPoint(trip.accommodation_lat, trip.accommodation_lng);
    if (!anchor && (trip.accommodation_address || trip.accommodation_name)) {
      const query = [trip.accommodation_address || trip.accommodation_name, city].filter(Boolean).join(", ");
      anchor = await geocode(query, destination).catch(() => null);
      if (anchor) Object.assign(coordinatePatch, { accommodation_lat: anchor.lat, accommodation_lng: anchor.lng });
      else warnings.push("L'adresse de l'hébergement n'a pas pu être située : recherche autour de la destination.");
    }
    if (anchor) anchorType = "accommodation";
  }
  anchor ??= destination;

  const visualsPromise = !refreshVisuals && trip.hero_image_url && trip.banner_image_url
    ? Promise.resolve(null)
    : findVisuals(trip, destination ?? anchor, warnings);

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
  let radius: number | null = null;

  if (!anchor) {
    warnings.push("La destination n'a pas pu être située : aucun lieu n'a été recherché.");
  } else {
    radius = resolveRadius(trip, mobility.primary, anchorType);
    let candidates: Candidate[] = [];
    try {
      candidates = buildCandidates(await fetchOverpass(anchor, radius), anchor, radius, interests);
    } catch (error) {
      warnings.push(errorMessage(error));
    }

    // Adresses déjà présentes : seules les suggestions automatiques non programmées sont remplaçables.
    // Par défaut, uniquement celles jamais modifiées ; en mode `force`, toutes celles sans note, photo
    // ni réservation ajoutée par le groupe. Les adresses saisies à la main ne sont jamais touchées.
    const [{ data: existing, error: existingError }, { data: scheduled, error: scheduledError }] = await Promise.all([
      userClient.from("places").select("id, name, is_auto_generated, created_at, updated_at, note, booking_link, image_path, image_paths").eq("trip_id", tripId),
      userClient.from("day_schedule").select("place_id").eq("trip_id", tripId),
    ]);
    if (existingError || scheduledError) throw new HttpError(500, `Impossible de lire les adresses du voyage : ${(existingError ?? scheduledError)!.message}`);
    const scheduledIds = new Set((scheduled ?? []).map((row) => row.place_id));
    const replaceable = (existing ?? []).filter((row) => row.is_auto_generated
      && !scheduledIds.has(row.id)
      && (force ? !isPersonalized(row) : row.created_at === row.updated_at));
    const replaceableIds = new Set(replaceable.map((row) => row.id));
    const kept = (existing ?? []).filter((row) => !replaceableIds.has(row.id));
    const keptIds = new Set(kept.map((row) => row.id));
    const keptNames = new Set(kept.map((row) => normalize(row.name)));
    candidates = candidates.filter((candidate) => !keptIds.has(candidate.ref) && !keptNames.has(normalize(candidate.name)));

    const short = shortlist(candidates, SHORTLIST);
    let enrichment: Map<string, Enrichment> | null = null;
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (short.length && geminiKey) {
      try {
        enrichment = await enrichWithGemini(geminiKey, Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash", {
          destination: [city, country].filter(Boolean).join(", "),
          anchor: anchorType === "accommodation" ? "hébergement" : "centre de la destination",
          dates: `${trip.start_date} → ${trip.end_date}`,
          travelers: trip.travelers_count,
          travel_style: travelStyle,
          interests,
          mobility: mobility.primary,
        }, short, quotas);
        usedAi = true;
      } catch (error) {
        warnings.push(`Gemini indisponible, sélection automatique utilisée (${errorMessage(error)}).`);
      }
    }

    const selected = selectPlaces(short, enrichment, quotas);
    if (selected.length) {
      const [travel, images] = await Promise.all([computeTravel(anchor, selected, mobility), placeImages(selected)]);
      const anchorLabel = anchorType === "accommodation" ? "l'hébergement" : "le centre";
      const rows = selected.map((candidate) => {
        const extra = enrichment?.get(candidate.ref);
        const route = travel.get(candidate.ref) ?? estimateTravel(mobility.primary, candidate.crowMeters);
        const image = images.get(candidate.ref);
        const fee = (candidate.tags.fee ?? "").toLowerCase();
        const address = addressOf(candidate.tags);
        return {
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
          google_maps_url: googleMapsUrl(anchor!, candidate.point, route.mode),
          is_auto_generated: true,
        };
      });

      if (replaceable.length) {
        const { error } = await userClient.from("places").delete().eq("trip_id", tripId).eq("is_auto_generated", true).in("id", [...replaceableIds]);
        if (error) warnings.push(`Anciennes suggestions conservées (${error.message}).`);
        else removed = replaceable.length;
      }
      const { data: written, error: insertError } = await userClient
        .from("places")
        .upsert(rows, { onConflict: "trip_id,id", ignoreDuplicates: true })
        .select("id");
      if (insertError) throw new HttpError(500, `Impossible d'enregistrer les lieux : ${insertError.message}`);
      inserted = written?.length ?? 0;
    } else if (!warnings.length) {
      warnings.push("Aucun nouveau lieu trouvé dans ce rayon.");
    }
  }

  // Visuels et coordonnées manquantes : uniquement les colonnes vides, via la clé de service.
  let visualsUpdated = false;
  const visuals = await visualsPromise;
  const tripPatch: Record<string, unknown> = { ...coordinatePatch };
  if (visuals) {
    if ((refreshVisuals || !trip.hero_image_url) && visuals.hero) Object.assign(tripPatch, { hero_image_url: visuals.hero, hero_image_attribution: visuals.attribution });
    if ((refreshVisuals || !trip.banner_image_url) && visuals.banner) tripPatch.banner_image_url = visuals.banner;
  }
  if (Object.keys(tripPatch).length) {
    const { error } = await serviceClient.from("trips").update(tripPatch).eq("id", tripId);
    if (error) warnings.push(`Visuels non enregistrés (${error.message}).`);
    else visualsUpdated = Boolean(visuals);
  }

  return json({
    ok: true,
    anchor: anchorType,
    radiusMeters: radius,
    inserted,
    removed,
    forced: force,
    usedAi,
    visualsUpdated,
    visualsSource: visuals?.source ?? null,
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
