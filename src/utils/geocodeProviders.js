/**
 * Fournisseurs de recherche d'adresses (Photon, Nominatim) : URL, lecture et classement des réponses.
 * Module pur, partagé entre la fonction serveur `api/geocode.js` et le repli navigateur.
 *
 * Noms et adresses sont rendus dans la langue de l'app : pour une langue en alphabet latin,
 * le nom traduit ou romanisé d'OSM est préféré, et les segments écrits dans un autre alphabet
 * (kanji, kana, hangul, arabe, cyrillique…) sont retirés plutôt qu'affichés bruts.
 */

// Environ 50 km autour du centre de la destination.
const NEARBY_RADIUS_DEG = 0.45;
const LODGING_TYPES = new Set(["hotel", "hostel", "guest_house", "apartment", "motel", "chalet", "camp_site", "caravan_site", "alpine_hut"]);
// Recherche dédiée aux hébergements (filtre `osm_tag` de Photon).
const SEARCHED_LODGING_TYPES = ["hotel", "hostel", "guest_house", "apartment", "motel"];
// Langues proposées par l'instance publique de Photon.
const PHOTON_LANGS = new Set(["fr", "en", "de"]);
const LATIN_LANGS = new Set([
  "af", "ca", "cs", "cy", "da", "de", "en", "es", "et", "eu", "fi", "fr", "ga", "gl", "hr", "hu", "id", "is", "it",
  "lt", "lv", "ms", "nb", "nl", "nn", "no", "pl", "pt", "ro", "sk", "sl", "sq", "sv", "sw", "tl", "tr", "vi",
]);
const LODGING_LABELS = {
  fr: { hotel: "Hôtel", hostel: "Auberge de jeunesse", guest_house: "Maison d'hôtes", apartment: "Appartement", motel: "Motel", default: "Hébergement" },
  en: { hotel: "Hotel", hostel: "Hostel", guest_house: "Guest house", apartment: "Apartment", motel: "Motel", default: "Accommodation" },
};
// Mots qui ne distinguent pas un établissement dans la saisie.
const QUERY_FILLERS = new Set(["hotel", "hostel", "auberge", "the", "le", "la", "les", "de", "du", "des", "and", "et"]);

const LATIN_LETTER = /\p{Script=Latin}/u;
const OTHER_LETTER = /(?!\p{Script=Latin})\p{L}/u;
// Tout ce qui n'est ni lettre latine, ni chiffre, ni ponctuation usuelle d'une adresse.
const NOT_LATIN_TEXT = /[^\p{Script=Latin}0-9\s.,;:'’&()\-/#°+@!?"«»]/gu;
// Ponctuation CJK (dont 〒) dans un texte par ailleurs lisible.
const CJK_PUNCTUATION = /[　-〿・]/g;
const ROMANIZED_NAME_KEY = /^name:[a-z]{2,3}(?:-Latn(?:-.+)?|_rm|_pinyin)$/i;

export function isValidCoordinates(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** Code de langue à deux ou trois lettres (`fr-FR` → `fr`), `fr` par défaut. */
export function normalizeLang(value) {
  const code = String(value ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return /^[a-z]{2,3}$/.test(code) ? code : "fr";
}

const usesLatinScript = (lang) => LATIN_LANGS.has(normalizeLang(lang));

function photonLang(lang) {
  if (PHOTON_LANGS.has(lang)) return lang;
  return usesLatinScript(lang) ? "en" : "default";
}

const acceptLanguage = (lang) => [...new Set([lang, "en"])].join(",");

const fold = (value) => String(value ?? "")
  .normalize("NFD")
  .replace(/\p{M}/gu, "")
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .trim();

function stripNonLatin(text) {
  let cleaned = text
    .normalize("NFKC")
    .replace(NOT_LATIN_TEXT, " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:\-/'’"«»]+|[\s.,;:\-/'’"«»(]+$/g, "");
  if (/^\(.*\)$/.test(cleaned)) cleaned = cleaned.slice(1, -1).trim();
  return cleaned;
}

/**
 * Texte affichable dans la langue de l'app, ou `""` s'il n'en reste rien de lisible.
 * Langue latine : les passages dans un autre alphabet sont retirés (« Hotel 東京 » → « Hotel »).
 */
export function readableText(value, lang = "fr") {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text || !usesLatinScript(lang)) return text;
  if (!OTHER_LETTER.test(text)) return text.normalize("NFKC").replace(CJK_PUNCTUATION, " ").replace(/\s+/g, " ").trim();
  const cleaned = stripNonLatin(text);
  return LATIN_LETTER.test(cleaned) ? cleaned : "";
}

const isFullyReadable = (value, lang) => Boolean(value?.trim()) && (!usesLatinScript(lang) || !OTHER_LETTER.test(value));

/**
 * Meilleur nom d'après les variantes OSM : `name:<langue>` → `name:en` → `int_name` → `name:latin`
 * → romanisations → `name`. `incomplete` signale un nom tronqué ou introuvable dans un alphabet lisible.
 */
function pickName(details, localized, lang) {
  const raw = details.name || localized || "";
  const candidates = usesLatinScript(lang)
    ? [details[`name:${lang}`], details["name:en"], details.int_name, details["name:latin"],
      ...Object.keys(details).filter((key) => ROMANIZED_NAME_KEY.test(key)).map((key) => details[key]),
      details["official_name:en"], localized, details.name]
    : [details[`name:${lang}`], localized, details.name, details["name:en"]];
  const exact = candidates.find((value) => isFullyReadable(value, lang));
  if (exact) return { name: exact.trim(), incomplete: false };
  for (const value of candidates) {
    const cleaned = readableText(value, lang);
    if (cleaned) return { name: cleaned, incomplete: true };
  }
  return { name: "", incomplete: Boolean(raw) };
}

function firstReadable(values, lang) {
  let lost = false;
  for (const value of values) {
    if (!value) continue;
    const text = readableText(value, lang);
    if (text) return { text, lost };
    lost = true;
  }
  return { text: "", lost };
}

/**
 * Adresse lisible et sans doublon : « rue, quartier, code postal ville, [région], pays ».
 * La région n'est ajoutée que si une partie illisible a été retirée (l'adresse serait sinon trop vague).
 */
function buildAddress(parts, lang) {
  const street = firstReadable(parts.street ?? [], lang);
  const district = firstReadable(parts.district ?? [], lang);
  const city = firstReadable(parts.city ?? [], lang);
  const lost = street.lost || district.lost || city.lost;
  // Ville illisible (arrondissement en kanji…) : la région (« Tokyo ») en tient lieu.
  const region = lost || !city.text ? firstReadable(parts.region ?? [], lang).text : "";
  const country = readableText(parts.country, lang);
  const postcode = readableText(parts.postcode, lang);
  const number = street.text ? readableText(parts.housenumber, lang) : "";

  const seen = new Set();
  const unique = (text) => {
    const key = fold(text);
    if (!key || seen.has(key)) return "";
    seen.add(key);
    return text;
  };
  const streetLine = unique([number, street.text].filter(Boolean).join(" "));
  const cityText = unique(city.text || region);
  const districtText = unique(district.text);
  const regionText = city.text ? unique(region) : "";
  const countryText = unique(country);
  const address = [streetLine, districtText, [postcode, cityText].filter(Boolean).join(" "), regionText, countryText]
    .filter(Boolean)
    .join(", ");
  return { address, streetLine, locality: districtText || cityText || regionText };
}

function lodgingLabel(type, lang) {
  const labels = LODGING_LABELS[lang] ?? (usesLatinScript(lang) ? LODGING_LABELS.en : LODGING_LABELS.fr);
  return labels[type] ?? labels.default;
}

function toPlace({ lat, lng, name, incomplete, parts, osmType, osmId, osmKey, osmValue, lang }) {
  if (!isValidCoordinates(lat, lng)) return null;
  const { address, streetLine, locality } = buildAddress(parts, lang);
  const isLodging = osmKey === "tourism" && LODGING_TYPES.has(osmValue);
  // Hébergement au nom illisible : son type et son quartier plutôt qu'une suite de caractères inconnus.
  const fallback = isLodging && incomplete ? [lodgingLabel(osmValue, lang), locality].filter(Boolean).join(" · ") : "";
  const label = name || fallback || streetLine || address;
  if (!label) return null;
  return {
    id: `${osmType ?? ""}${osmId ?? `${label}|${address}`}`,
    name: label,
    address,
    lat,
    lng,
    isLodging,
    incomplete: Boolean(incomplete),
  };
}

function uniquePlaces(places) {
  const seen = new Set();
  return places.filter((place) => {
    if (!place) return false;
    const key = `${fold(place.name)}|${fold(place.address)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** `lngMin,latMin,lngMax,latMax` autour de `near`, ou `null` sans position exploitable. */
function boundingBox(near) {
  if (!near || !isValidCoordinates(near.lat, near.lng)) return null;
  const lngSpan = Math.min(5, NEARBY_RADIUS_DEG / Math.max(0.2, Math.cos((near.lat * Math.PI) / 180)));
  return [
    Math.max(-180, near.lng - lngSpan),
    Math.max(-90, near.lat - NEARBY_RADIUS_DEG),
    Math.min(180, near.lng + lngSpan),
    Math.min(90, near.lat + NEARBY_RADIUS_DEG),
  ].map((value) => value.toFixed(5)).join(",");
}

/** `lodging: true` limite la recherche aux hébergements (`tourism=hotel|hostel|guest_house|apartment|motel`). */
export function buildPhotonUrl({ q, near = null, limit = 7, lang = "fr", lodging = false }) {
  const params = new URLSearchParams({ q, limit: String(limit), lang: photonLang(normalizeLang(lang)) });
  const bbox = boundingBox(near);
  if (bbox) {
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lng));
    params.set("bbox", bbox);
  }
  if (lodging) for (const type of SEARCHED_LODGING_TYPES) params.append("osm_tag", `tourism:${type}`);
  return `https://photon.komoot.io/api/?${params}`;
}

export function buildNominatimUrl({ q, near = null, limit = 7, lang = "fr" }) {
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    addressdetails: "1",
    namedetails: "1",
    limit: String(limit),
    "accept-language": acceptLanguage(normalizeLang(lang)),
  });
  const viewbox = boundingBox(near);
  if (viewbox) {
    params.set("viewbox", viewbox);
    // Comme la `bbox` de Photon : pas d'homonyme à l'autre bout du monde.
    params.set("bounded", "1");
  }
  return `https://nominatim.openstreetmap.org/search?${params}`;
}

export function parsePhoton(data, { lang = "fr" } = {}) {
  const language = normalizeLang(lang);
  return uniquePlaces((data?.features ?? []).map((feature) => {
    const [lng, lat] = feature?.geometry?.coordinates ?? [];
    const p = feature?.properties ?? {};
    // Photon ne renvoie que le nom déjà traduit (`lang`) : il ne peut qu'être nettoyé.
    const { name, incomplete } = pickName({}, p.name, language);
    return toPlace({
      lat,
      lng,
      name,
      incomplete,
      parts: {
        housenumber: p.housenumber,
        street: [p.street],
        district: [p.district],
        postcode: p.postcode,
        city: [p.city, p.town, p.village, p.locality],
        region: [p.state, p.county],
        country: p.country,
      },
      osmType: p.osm_type,
      osmId: p.osm_id,
      osmKey: p.osm_key,
      osmValue: p.osm_value,
      lang: language,
    });
  }));
}

export function parseNominatim(data, { lang = "fr" } = {}) {
  const language = normalizeLang(lang);
  return uniquePlaces((Array.isArray(data) ? data : []).map((result) => {
    const a = result?.address ?? {};
    const { name, incomplete } = pickName(result?.namedetails ?? {}, result?.name, language);
    return toPlace({
      lat: Number.parseFloat(result?.lat),
      lng: Number.parseFloat(result?.lon),
      name,
      incomplete,
      parts: {
        housenumber: a.house_number,
        street: [a.road, a.pedestrian, a.footway, a.square],
        district: [a.suburb, a.quarter, a.city_district, a.neighbourhood],
        postcode: a.postcode,
        city: [a.city, a.town, a.village, a.municipality, a.hamlet],
        region: [a.province, a.state, a.county],
        country: a.country,
      },
      // Même préfixe d'une lettre que Photon (N, W, R).
      osmType: result?.osm_type?.[0]?.toUpperCase(),
      osmId: result?.osm_id,
      osmKey: result?.category,
      osmValue: result?.type,
      lang: language,
    });
  }));
}

const queryTokens = (q) => fold(q).split(" ").filter((token) => token.length >= 2 && !/^\d+$/.test(token) && !QUERY_FILLERS.has(token));

/** Le nom reprend les mots saisis (préfixes acceptés, un mot manquant toléré à partir de trois). */
export function matchesQuery(place, q) {
  const tokens = queryTokens(q);
  if (!tokens.length || !place?.name) return false;
  const words = fold(place.name).split(" ");
  const hits = tokens.filter((token) => words.some((word) => word.startsWith(token))).length;
  return hits >= Math.max(1, tokens.length - (tokens.length >= 3 ? 1 : 0));
}

/** Fusionne des listes de résultats, dans l'ordre : un doublon OSM au nom complet remplace celui au nom tronqué. */
export function mergePlaces(...lists) {
  const byId = new Map();
  for (const place of lists.flat()) {
    if (!place) continue;
    const existing = byId.get(place.id);
    if (!existing || (existing.incomplete && !place.incomplete)) byId.set(place.id, place);
  }
  return uniquePlaces([...byId.values()]);
}

/** Hébergements dont le nom correspond à la saisie en tête, puis ordre des fournisseurs. Format public. */
export function rankPlaces(places, { q = "", limit = 7 } = {}) {
  return places
    .map((place, index) => ({ place, index, tier: place.isLodging && matchesQuery(place, q) ? 0 : 1 }))
    .sort((first, second) => first.tier - second.tier || first.index - second.index)
    .slice(0, limit)
    .map(({ place: { incomplete, ...place } }) => place);
}
