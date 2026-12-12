/**
 * Contexte détaillé d'un voyage : destination géolocalisée, hébergement, voyageurs, mobilité.
 * Ces données sont le point d'ancrage du futur moteur de recommandation locale.
 *
 * Colonnes optionnelles de `public.trips` (voir supabase/schema.sql) : une base non migrée
 * ne les renvoie pas, d'où des lectures tolérantes et des valeurs par défaut partout.
 */

export const TRIP_PREFERENCES_VERSION = 1;

export const MOBILITY_VALUES = ["walk", "public_transport", "train", "car", "bike"];
/** « À pied uniquement » exclut les autres modes. */
export const EXCLUSIVE_MOBILITY = "walk";
export const DEFAULT_MOBILITY = ["walk"];

export const TRAVEL_STYLE_VALUES = ["solo", "couple", "family", "group"];
export const INTEREST_VALUES = ["food", "culture", "nightlife", "nature", "offbeat"];

/** Rayon de déplacement souhaité autour de l'hébergement. */
export const TRAVEL_RADIUS_OPTIONS = [
  { value: "walk_15", mode: "walk", minutes: 15, label: "15 min à pied" },
  { value: "walk_30", mode: "walk", minutes: 30, label: "30 min à pied" },
  { value: "transit_30", mode: "transit", minutes: 30, label: "30 min en transport" },
  { value: "transit_60", mode: "transit", minutes: 60, label: "1 h en transport" },
  { value: "day_trip", mode: "any", minutes: 120, label: "Excursions à la journée" },
];
export const DEFAULT_TRAVEL_RADIUS = "walk_15";

export const MAX_TRAVELERS = 50;

function toNumberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Paire de coordonnées valide ou `null` : jamais de latitude sans longitude. */
export function toCoordinates(lat, lng) {
  const latitude = toNumberOrNull(lat);
  const longitude = toNumberOrNull(lng);
  if (latitude === null || longitude === null) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { lat: latitude, lng: longitude };
}

export function clampTravelers(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return 1;
  return Math.min(MAX_TRAVELERS, Math.max(1, number));
}

/** Style de voyage cohérent avec un nombre de voyageurs (garde famille/groupe au-delà de 2). */
export function travelStyleForCount(count, currentStyle) {
  if (count <= 1) return "solo";
  if (count === 2) return currentStyle === "family" || currentStyle === "group" ? currentStyle : "couple";
  return currentStyle === "family" ? "family" : "group";
}

/** Nombre de voyageurs proposé quand on choisit un style. */
export function travelersForStyle(style, currentCount) {
  if (style === "solo") return 1;
  if (style === "couple") return 2;
  return Math.max(3, currentCount);
}

export function radiusOptionsFor(mobility) {
  const walkOnly = mobility.length === 1 && mobility[0] === EXCLUSIVE_MOBILITY;
  return walkOnly ? TRAVEL_RADIUS_OPTIONS.filter((option) => option.mode === "walk") : TRAVEL_RADIUS_OPTIONS;
}

function readRadius(value) {
  if (typeof value === "string") return TRAVEL_RADIUS_OPTIONS.some((option) => option.value === value) ? value : DEFAULT_TRAVEL_RADIUS;
  const match = TRAVEL_RADIUS_OPTIONS.find((option) => option.mode === value?.mode && option.minutes === Number(value?.minutes));
  return match?.value ?? DEFAULT_TRAVEL_RADIUS;
}

function readList(value, allowed) {
  return Array.isArray(value) ? [...new Set(value.filter((item) => allowed.includes(item)))] : [];
}

function readText(value) {
  return typeof value === "string" ? value : "";
}

/** Indique si la base expose déjà les colonnes détaillées (migration appliquée). */
export function hasTripDetailsColumns(row) {
  return Boolean(row) && Object.prototype.hasOwnProperty.call(row, "has_accommodation");
}

/** Ligne `trips` (snake_case, colonnes possiblement absentes) → détails camelCase normalisés. */
export function readTripDetails(row) {
  const preferences = row?.trip_preferences && typeof row.trip_preferences === "object" && !Array.isArray(row.trip_preferences)
    ? row.trip_preferences
    : {};
  const destinationCoordinates = toCoordinates(row?.destination_lat, row?.destination_lng);
  const accommodationCoordinates = toCoordinates(row?.accommodation_lat, row?.accommodation_lng);
  const travelersCount = clampTravelers(row?.travelers_count ?? 1);
  const storedStyle = TRAVEL_STYLE_VALUES.includes(preferences.travel_style) ? preferences.travel_style : null;
  const mobility = readList(row?.mobility_preferences, MOBILITY_VALUES);
  const place = preferences.destination_place && typeof preferences.destination_place === "object" ? preferences.destination_place : null;

  return {
    destinationLat: destinationCoordinates?.lat ?? null,
    destinationLng: destinationCoordinates?.lng ?? null,
    destinationPlace: place ? {
      city: readText(place.city),
      region: readText(place.region),
      country: readText(place.country),
      countryCode: readText(place.country_code),
    } : null,
    hasAccommodation: Boolean(row?.has_accommodation),
    accommodationName: readText(row?.accommodation_name),
    accommodationAddress: readText(row?.accommodation_address),
    accommodationLat: accommodationCoordinates?.lat ?? null,
    accommodationLng: accommodationCoordinates?.lng ?? null,
    travelersCount,
    travelStyle: storedStyle ?? travelStyleForCount(travelersCount, null),
    mobilityPreferences: mobility.length ? mobility : [...DEFAULT_MOBILITY],
    travelRadius: readRadius(preferences.travel_radius),
    interests: readList(preferences.interests, INTEREST_VALUES),
    // Clés inconnues conservées telles quelles : une version future ne perd rien à l'édition.
    rawPreferences: preferences,
  };
}

/** Détails du formulaire → colonnes optionnelles de `public.trips`. */
export function toTripDetailsColumns(details) {
  const destination = toCoordinates(details.destinationLat, details.destinationLng);
  const accommodation = details.hasAccommodation ? toCoordinates(details.accommodationLat, details.accommodationLng) : null;
  const radius = TRAVEL_RADIUS_OPTIONS.find((option) => option.value === details.travelRadius)
    ?? TRAVEL_RADIUS_OPTIONS.find((option) => option.value === DEFAULT_TRAVEL_RADIUS);
  const mobility = readList(details.mobilityPreferences, MOBILITY_VALUES);
  const place = details.destinationPlace;

  return {
    destination_lat: destination?.lat ?? null,
    destination_lng: destination?.lng ?? null,
    has_accommodation: Boolean(details.hasAccommodation),
    accommodation_name: details.hasAccommodation ? details.accommodationName.trim().slice(0, 200) || null : null,
    accommodation_address: details.hasAccommodation ? details.accommodationAddress.trim().slice(0, 400) || null : null,
    accommodation_lat: accommodation?.lat ?? null,
    accommodation_lng: accommodation?.lng ?? null,
    travelers_count: clampTravelers(details.travelersCount),
    mobility_preferences: mobility.length ? mobility : [...DEFAULT_MOBILITY],
    trip_preferences: {
      ...(details.rawPreferences ?? {}),
      version: TRIP_PREFERENCES_VERSION,
      travel_style: TRAVEL_STYLE_VALUES.includes(details.travelStyle) ? details.travelStyle : travelStyleForCount(clampTravelers(details.travelersCount), null),
      travel_radius: { mode: radius.mode, minutes: radius.minutes },
      interests: readList(details.interests, INTEREST_VALUES),
      destination_place: place ? {
        city: place.city || null,
        region: place.region || null,
        country: place.country || null,
        country_code: place.countryCode || null,
      } : null,
    },
  };
}
