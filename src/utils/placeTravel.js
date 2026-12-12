import { Bike, Bus, CarFront, Footprints, TramFront } from "lucide-react";

// Même estimation que `formatProximity` : détour de ~30 % à ~4,8 km/h.
const DETOUR_FACTOR = 1.3;
const WALK_METERS_PER_MINUTE = 80;

const MODES = {
  walking: { phrase: "à pied", google: "walking", icon: Footprints },
  cycling: { phrase: "à vélo", google: "bicycling", icon: Bike },
  transit: { phrase: "en transports", google: "transit", icon: Bus },
  driving: { phrase: "en voiture", google: "driving", icon: CarFront },
};

// Mêmes hypothèses que l'Edge Function `generate-trip-plan` : détour, vitesse moyenne, temps fixe.
const ESTIMATES = {
  walking: { factor: 1.3, kmh: 4.8, overhead: 0 },
  cycling: { factor: 1.25, kmh: 14, overhead: 2 },
  driving: { factor: 1.4, kmh: 24, overhead: 5 },
  transit: { factor: 1.35, kmh: 18, overhead: 8 },
};

/** Choix du mode de trajet dans Explorer : `auto` garde le trajet enregistré pour chaque lieu. */
export const TRAVEL_MODE_OPTIONS = [
  { value: "auto", label: "Mode du voyage" },
  { value: "walking", label: "À pied" },
  { value: "cycling", label: "À vélo" },
  { value: "transit", label: "Transports" },
  { value: "driving", label: "Voiture" },
];

function estimateFor(mode, { routeMeters, crowMeters }) {
  const { factor, kmh, overhead } = ESTIMATES[mode];
  // Distance d'itinéraire enregistrée (autre mode) ou vol d'oiseau corrigé du détour urbain.
  const meters = routeMeters ?? (Number.isFinite(crowMeters) ? crowMeters * factor : null);
  if (!Number.isFinite(meters)) return null;
  const minutes = Math.max(1, Math.round(overhead + (meters / 1000 / kmh) * 60));
  return {
    minutes,
    meters,
    mode,
    icon: MODES[mode].icon,
    label: `≈ ${minutes} min ${MODES[mode].phrase} · ${formatDistance(meters)}`,
    estimated: true,
  };
}

/** Normalise un mode saisi (« marche », « Bus », « Luas »…) ou généré (`walking`…). */
function resolveMode(value) {
  const mode = String(value ?? "").trim().toLocaleLowerCase("fr");
  if (!mode) return null;
  if (MODES[mode]) return mode;
  if (/(marche|pied|walk)/.test(mode)) return "walking";
  if (/(v[ée]lo|bike|cycl)/.test(mode)) return "cycling";
  if (/(voiture|taxi|uber|car|driv)/.test(mode)) return "driving";
  return "transit";
}

function modeIcon(mode, rawMode) {
  const raw = String(rawMode ?? "").toLocaleLowerCase("fr");
  if (mode === "transit" && /(tram|luas|m[ée]tro|train|rer|dart)/.test(raw)) return TramFront;
  return MODES[mode]?.icon ?? Footprints;
}

export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return "";
  return meters < 950
    ? `${Math.max(50, Math.round(meters / 50) * 50)} m`
    : `${(meters / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`;
}

/**
 * Trajet depuis l'hébergement, du plus fiable au moins fiable :
 * itinéraire calculé à la génération, trajet saisi par les voyageurs, puis estimation à pied à vol d'oiseau.
 * Retourne `{ label: "11 min à pied · 850 m", minutes, meters, icon, estimated }` ou `null`.
 * `preferredMode` (walking | cycling | transit | driving) : trajet recalculé pour ce mode s'il diffère
 * de celui enregistré ; `auto` ou absent : trajet enregistré.
 */
export function getTravelInfo(place, proximity, preferredMode = "auto") {
  const crowMeters = typeof proximity === "object" && proximity ? proximity.meters : null;
  const routeMeters = Number.isFinite(place.distanceMeters) ? place.distanceMeters : null;

  if (ESTIMATES[preferredMode]) {
    const storedMode = resolveMode(place.travelMode || place.transportDetails?.mode);
    const storedMatches = storedMode === preferredMode
      && ((Number.isFinite(place.travelDurationMinutes) && place.travelDurationMinutes > 0) || Number.parseInt(place.transportDetails?.duration, 10) > 0);
    if (!storedMatches) {
      const estimate = estimateFor(preferredMode, { routeMeters, crowMeters });
      if (estimate) return estimate;
    }
  }

  if (Number.isFinite(place.travelDurationMinutes) && place.travelDurationMinutes > 0) {
    const mode = resolveMode(place.travelMode) ?? "walking";
    const meters = routeMeters ?? crowMeters;
    return {
      minutes: place.travelDurationMinutes,
      meters,
      mode,
      icon: modeIcon(mode, place.travelMode),
      label: [`${place.travelDurationMinutes} min ${MODES[mode].phrase}`, formatDistance(meters)].filter(Boolean).join(" · "),
      estimated: false,
    };
  }

  const { mode: rawMode, duration } = place.transportDetails ?? {};
  const manualMinutes = Number.parseInt(duration, 10);
  if (Number.isFinite(manualMinutes) && manualMinutes > 0) {
    const mode = resolveMode(rawMode) ?? "walking";
    // Un mode précis (« Bus 46A », « Luas ») est conservé tel quel.
    const phrase = mode === "transit" && rawMode && !MODES[String(rawMode).toLowerCase()] ? `· ${rawMode}` : MODES[mode].phrase;
    const meters = routeMeters ?? crowMeters;
    return {
      minutes: manualMinutes,
      meters,
      mode,
      icon: modeIcon(mode, rawMode),
      label: [`${manualMinutes} min ${phrase}`, formatDistance(meters)].filter(Boolean).join(" · "),
      estimated: false,
    };
  }

  // Texte libre saisi par les voyageurs (« 10 min en Luas »).
  const manualText = String(place.travel ?? "").trim();
  if (manualText) return { minutes: null, meters: routeMeters ?? crowMeters, mode: null, icon: Footprints, label: manualText, estimated: false };

  const meters = routeMeters ?? crowMeters;
  if (!Number.isFinite(meters)) return null;
  const minutes = Math.max(1, Math.round((meters * (routeMeters != null ? 1 : DETOUR_FACTOR)) / WALK_METERS_PER_MINUTE));
  return {
    minutes,
    meters,
    mode: "walking",
    icon: Footprints,
    label: minutes <= 45 ? `≈ ${minutes} min à pied · ${formatDistance(meters)}` : `≈ ${formatDistance(meters)}`,
    estimated: true,
  };
}

const FREE_PATTERN = /^(gratuit|gratuite|free|entr[ée]e libre|acc[eè]s libre|0\s?(€|eur|euros?)?)$/i;

/**
 * Prix affiché, toujours présent : « Gratuit » explicite, sinon la fourchette, sinon le tarif
 * renseigné, sinon « Prix non communiqué » (`unknown`).
 */
export function getPriceInfo(place) {
  const candidates = [place.priceRange, place.price].map((value) => String(value ?? "").trim()).filter(Boolean);
  if (candidates.some((value) => FREE_PATTERN.test(value) || /^gratuit/i.test(value) || /^(entr[ée]e|acc[eè]s) libre/i.test(value))) return { label: "Gratuit", free: true };
  return candidates.length ? { label: candidates[0], free: false } : { label: "Prix non communiqué", free: false, unknown: true };
}

export function safeExternalUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

const coordinateText = (point) => `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;

/**
 * Itinéraire Google Maps : lien enregistré, sinon généré depuis les coordonnées (ou l'adresse),
 * en partant de l'hébergement quand il est connu. `mode` (hors `auto`) impose le mode d'itinéraire.
 */
export function getGoogleMapsUrl(place, { hotel, point, mode: preferredMode } = {}) {
  const forcedMode = MODES[preferredMode] ? preferredMode : null;
  const saved = place.googleMapsUrl?.startsWith("https://www.google.com/maps/") && safeExternalUrl(place.googleMapsUrl);
  if (saved) {
    if (!forcedMode) return saved;
    const url = new URL(saved);
    url.searchParams.set("travelmode", MODES[forcedMode].google);
    return url.href;
  }
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  if (hotel) url.searchParams.set("origin", coordinateText(hotel));
  const destination = point ?? (Number.isFinite(place.latitude) && Number.isFinite(place.longitude) ? { lat: place.latitude, lng: place.longitude } : null);
  url.searchParams.set("destination", destination ? coordinateText(destination) : [place.name, place.address].filter(Boolean).join(", ") || place.mapQuery || place.name);
  const mode = forcedMode ?? resolveMode(place.travelMode || place.transportDetails?.mode);
  if (mode) url.searchParams.set("travelmode", MODES[mode].google);
  return url.href;
}
