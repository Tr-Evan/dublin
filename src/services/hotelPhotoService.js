// Photo libre de droits de l'établissement exact, sans clé, en cascade :
//   1. article Wikipedia de l'hôtel (fr puis en, image principale) ou fiche Wikidata (P18), par nom + position ;
//   2. tags OSM `image` / `wikimedia_commons` de l'hôtel situé à moins de 250 m (Overpass) ;
//   3. recherche Wikimedia Commons sur le nom exact + ville, limitée aux vues de bâtiment ou d'hôtel.
// Jamais de photo de quartier ou de ville : sans certitude, le résultat est `null`.
// Seuls le nom de l'établissement, la ville et les coordonnées sont transmis : jamais l'adresse.
import { distanceInMeters } from "../utils/distance";

const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
const OVERPASS_API = "https://overpass-api.de/api/interpreter";
const WIKIPEDIA_LANGS = ["fr", "en"];

const HIT_TTL = 90 * 86_400_000;
const MISS_TTL = 14 * 86_400_000;
// Une source indisponible : l'absence de photo n'est retenue que brièvement.
const PARTIAL_MISS_TTL = 3_600_000;
const REQUEST_TIMEOUT_MS = 8000;
// Écart toléré entre l'hébergement et le lieu décrit par la source.
const MATCH_RADIUS_M = 250;

const LODGING_WORDS = ["hotel", "hostel", "inn", "auberge", "lodge", "residence", "resort", "guesthouse", "aparthotel", "suites", "house"];
const FILLER_WORDS = ["the", "le", "la", "les", "de", "du", "des", "et", "and", "by", "bnb", "apart", "appart"];
// Une enseigne seule ne désigne pas un établissement : la position doit le confirmer.
const CHAIN_WORDS = new Set(["accor", "adagio", "aloft", "campanile", "citadines", "clayton", "crowne", "doubletree", "express", "generator", "hilton", "holiday", "hyatt", "ibis", "budget", "styles", "jurys", "kyriad", "leonardo", "maldron", "marriott", "mercure", "moxy", "motel", "novotel", "plaza", "premier", "radisson", "blu", "ramada", "sheraton", "sofitel", "travelodge", "western", "best", "wyndham"]);
const PRIVATE_STAY = /^(chez|airbnb|appartement|appart|maison de)\b/;
const NOT_A_VIEW = /\b(map|maps|plan|carte|locator|location map|logo|sign|signage|plaque|menu|diagram|coat of arms|flag|drapeau|portrait|poster|ticket|selfie|people|person|wedding|concert|festival|protest|crowd|food|dish|meal|breakfast|cocktail|car|bus|taxi|svg)\b/;
const LODGING_TEXT = /\b(hotel|hostel|inn|auberge|resort|lodge|guest ?house|aparthotel)\b/;
// Recherche Commons : le titre doit décrire l'hôtel ou son bâtiment (façade, hall, chambre…).
const BUILDING_WORDS = ["facade", "exterior", "entrance", "lobby", "hall", "atrium", "building", "tower", "room", "suite", "chambre", "batiment", "entree", "immeuble"];

const normalize = (value) => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const plainText = (html) => String(html ?? "").replace(/<[^>]*>|[[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);

const isPoint = (point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng);

/** Mots propres au nom de l'hôtel, ou `null` si rien ne permet de le reconnaître avec certitude. */
function nameTokens(name, city) {
  if (PRIVATE_STAY.test(normalize(name))) return null;
  const ignored = new Set([...LODGING_WORDS, ...FILLER_WORDS, ...normalize(city).split(" ")]);
  const tokens = normalize(name).split(" ").filter((word) => word.length > 2 && !ignored.has(word));
  return tokens.length ? tokens : null;
}

const hasWords = (text, tokens) => {
  const words = new Set(normalize(text).split(" "));
  return tokens.every((token) => words.has(token));
};

/** Nom d'une fiche Wikidata ou OSM : mêmes mots distinctifs, dans un sens ou dans l'autre. */
function sameName(candidate, { tokens, city }) {
  const other = nameTokens(candidate, city);
  if (!other) return false;
  return tokens.every((token) => other.includes(token)) || (other.some((token) => !CHAIN_WORDS.has(token)) && other.every((token) => tokens.includes(token)));
}

async function getJson(url, signal, init = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  signal?.addEventListener("abort", abort);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) throw new Error(`${new URL(url).hostname} ${response.status}`);
    const data = await response.json();
    if (data.error) throw new Error(data.error.info ?? "Wikimedia");
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function wikiJson(api, params, signal) {
  const url = new URL(api);
  url.search = new URLSearchParams({ format: "json", origin: "*", ...params });
  return getJson(url.href, signal);
}

async function commonsImages(params, signal) {
  const data = await wikiJson(COMMONS_API, {
    action: "query",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: "1280",
    iiextmetadatafilter: "Artist|LicenseShortName|ImageDescription|Categories|GPSLatitude|GPSLongitude",
    ...params,
  }, signal);
  return Object.values(data.query?.pages ?? {})
    .sort((first, second) => (first.index ?? 0) - (second.index ?? 0))
    .map((page) => ({ title: page.title.replace(/^[^:]+:|\.\w+$/g, ""), info: page.imageinfo?.[0] }))
    .filter(({ title, info }) => info?.thumburl && /^image\/(jpeg|png)$/.test(info.mime) && info.width >= 640 && !NOT_A_VIEW.test(normalize(title)));
}

const toPhoto = ({ info }) => ({
  kind: "hotel",
  url: info.thumburl,
  page: info.descriptionurl,
  credit: [plainText(info.extmetadata?.Artist?.value), plainText(info.extmetadata?.LicenseShortName?.value)].filter(Boolean).join(" · "),
});

/** Fichier Commons désigné par une fiche ; un fichier absent de Commons est ignoré. */
async function commonsFile(fileName, signal) {
  if (!fileName) return null;
  const [image] = await commonsImages({ titles: `File:${fileName}` }, signal);
  return image ? toPhoto(image) : null;
}

async function wikidataEntities(ids, signal) {
  if (!ids.length) return [];
  const data = await wikiJson(WIKIDATA_API, { action: "wbgetentities", ids: ids.slice(0, 50).join("|"), props: "labels|aliases|descriptions|claims", languages: "mul|en|fr" }, signal);
  return Object.values(data.entities ?? {});
}

const claim = (entity, property) => entity.claims?.[property]?.[0]?.mainsnak?.datavalue?.value;

/** La fiche Wikidata doit porter le nom, être un hébergement et se trouver au bon endroit. */
function matchesEntity(entity, context) {
  const names = [...Object.values(entity.labels ?? {}), ...Object.values(entity.aliases ?? {}).flat()].map(({ value }) => value);
  if (!names.some((name) => sameName(name, context))) return false;
  const descriptions = Object.values(entity.descriptions ?? {}).map(({ value }) => value).join(" ");
  const isHotelType = (entity.claims?.P31 ?? []).some((item) => item.mainsnak?.datavalue?.value?.id === "Q27686");
  if (!isHotelType && !LODGING_TEXT.test(normalize([...names, descriptions].join(" ")))) return false;
  const coordinates = claim(entity, "P625");
  if (context.point && coordinates) return distanceInMeters(context.point, { lat: coordinates.latitude, lng: coordinates.longitude }) <= MATCH_RADIUS_M;
  return !context.chainOnly && Boolean(context.city) && hasWords(descriptions, normalize(context.city).split(" "));
}

/** L'article doit porter le nom, décrire un hébergement et se trouver au bon endroit (ou dans la bonne ville). */
function matchesArticle(page, context) {
  if (!sameName(page.title, context)) return false;
  const text = `${page.title} ${page.description ?? ""}`;
  if (!LODGING_TEXT.test(normalize(text))) return false;
  const coordinates = page.coordinates?.[0];
  if (context.point && Number.isFinite(coordinates?.lat) && Number.isFinite(coordinates?.lon)) {
    return distanceInMeters(context.point, { lat: coordinates.lat, lng: coordinates.lon }) <= MATCH_RADIUS_M;
  }
  return !context.chainOnly && Boolean(context.city) && hasWords(text, normalize(context.city).split(" "));
}

/** Article Wikipedia de l'hôtel (fr puis en), trouvé par nom + ville et par position : son image principale libre. */
async function findOnWikipedia(context, signal) {
  const { name, city, point } = context;
  const props = {
    action: "query",
    formatversion: "2",
    redirects: "1",
    prop: "pageimages|coordinates|description",
    piprop: "name|thumbnail",
    pithumbsize: "1200",
    // Images libres uniquement : les logos et visuels sous droit d'auteur des articles sont exclus.
    pilicense: "free",
    colimit: "max",
  };
  const requests = WIKIPEDIA_LANGS.flatMap((lang) => {
    const api = `https://${lang}.wikipedia.org/w/api.php`;
    const lookups = [wikiJson(api, { ...props, generator: "search", gsrnamespace: "0", gsrlimit: "5", gsrsearch: `${name} ${city ?? ""}`.trim() }, signal)];
    if (point) lookups.push(wikiJson(api, { ...props, generator: "geosearch", ggscoord: `${point.lat.toFixed(5)}|${point.lng.toFixed(5)}`, ggsradius: String(MATCH_RADIUS_M), ggslimit: "20" }, signal));
    return lookups;
  });
  const settled = await Promise.allSettled(requests);
  if (settled.every(({ status }) => status === "rejected")) throw settled[0].reason;

  const pages = settled.flatMap((result) => (result.status === "fulfilled"
    ? [...(result.value.query?.pages ?? [])].sort((first, second) => (first.index ?? 0) - (second.index ?? 0))
    : []));
  const tried = new Set();
  for (const page of pages) {
    const fileName = page.pageimage;
    if (!fileName || tried.has(fileName) || /\.svg$/i.test(fileName) || NOT_A_VIEW.test(normalize(fileName)) || !matchesArticle(page, context)) continue;
    tried.add(fileName);
    // Commons confirme la licence et fournit l'attribution ; un fichier local à Wikipedia est ignoré.
    const photo = await commonsFile(fileName, signal);
    if (photo) return /^https:\/\/upload\.wikimedia\.org\//.test(page.thumbnail?.source ?? "") ? { ...photo, url: page.thumbnail.source } : photo;
  }
  return null;
}

async function findOnWikidata(context, signal) {
  const { name, point } = context;
  const searches = ["en", "fr"].map((language) => wikiJson(WIKIDATA_API, { action: "wbsearchentities", type: "item", limit: "7", language, search: name }, signal)
    .then((data) => (data.search ?? []).map(({ id }) => id)));
  if (point) {
    searches.unshift(wikiJson(WIKIDATA_API, { action: "query", list: "geosearch", gscoord: `${point.lat.toFixed(3)}|${point.lng.toFixed(3)}`, gsradius: String(MATCH_RADIUS_M), gslimit: "30" }, signal)
      .then((data) => (data.query?.geosearch ?? []).map(({ title }) => title)));
  }
  const ids = [...new Set((await Promise.all(searches)).flat())];
  const match = (await wikidataEntities(ids, signal)).find((entity) => claim(entity, "P18") && matchesEntity(entity, context));
  return match ? commonsFile(claim(match, "P18"), signal) : null;
}

/** Nom de fichier d'un lien Commons ; toute autre adresse d'image est ignorée (droits inconnus). */
function commonsFileName(value) {
  const match = /^(?:File:|https?:\/\/commons\.wikimedia\.org\/wiki\/File:|https?:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?\w\/\w\w\/)([^/?#]+)/i.exec(value ?? "");
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

async function wikipediaImage(tag, signal) {
  // Le code de langue entre dans le nom de domaine : format strictement contrôlé.
  const match = /^([a-z]{2,3}(?:-[a-z]+)?):(.+)$/.exec(tag ?? "");
  if (!match) return null;
  const data = await wikiJson(`https://${match[1]}.wikipedia.org/w/api.php`, { action: "query", prop: "pageimages", piprop: "name", redirects: "1", titles: match[2] }, signal);
  return Object.values(data.query?.pages ?? {})[0]?.pageimage ?? null;
}

async function findOnOpenStreetMap(context, signal) {
  const { point } = context;
  if (!point) return null;
  const query = `[out:json][timeout:7];nwr(around:${MATCH_RADIUS_M},${point.lat.toFixed(3)},${point.lng.toFixed(3)})[tourism~"^(hotel|hostel|guest_house|motel|apartment)$"];out tags 60;`;
  const data = await getJson(OVERPASS_API, signal, { method: "POST", body: new URLSearchParams({ data: query }) });
  const matches = (data.elements ?? [])
    .map(({ tags }) => tags ?? {})
    .filter((tags) => [tags.name, tags["name:en"], tags["name:fr"], tags.alt_name, tags.official_name].some((name) => name && sameName(name, context)));

  // `brand:wikidata` est volontairement ignoré : il décrit l'enseigne, pas l'établissement.
  for (const tags of matches) {
    const [entity] = /^Q\d+$/.test(tags.wikidata ?? "") ? await wikidataEntities([tags.wikidata], signal) : [];
    const fileName = (entity && claim(entity, "P18"))
      || commonsFileName(tags.wikimedia_commons)
      || commonsFileName(tags.image)
      || await wikipediaImage(tags.wikipedia, signal);
    const photo = await commonsFile(fileName, signal);
    if (photo) return photo;
  }
  return null;
}

/** Recherche plein texte : le titre nomme l'établissement et la position (ou la ville) le confirme. */
async function findOnCommons(context, signal) {
  const { name, city, tokens, point, chainOnly } = context;
  const images = await commonsImages({ generator: "search", gsrnamespace: "6", gsrlimit: "15", gsrsearch: `${name} ${city}`.trim() }, signal);
  const match = images.find(({ title, info }) => {
    const words = new Set(normalize(title).split(" "));
    // Format paysage, nom exact, et un titre qui décrit l'hôtel ou son bâtiment : jamais un homonyme de rue ou de personne.
    if (info.width < info.height || !hasWords(title, tokens)) return false;
    if (![...LODGING_WORDS, ...BUILDING_WORDS].some((word) => words.has(word))) return false;
    const meta = info.extmetadata ?? {};
    const gps = { lat: Number.parseFloat(meta.GPSLatitude?.value), lng: Number.parseFloat(meta.GPSLongitude?.value) };
    if (point && isPoint(gps)) return distanceInMeters(point, gps) <= MATCH_RADIUS_M;
    return !chainOnly && Boolean(city) && hasWords(`${title} ${meta.ImageDescription?.value ?? ""} ${meta.Categories?.value ?? ""}`, normalize(city).split(" "));
  });
  return match ? toPhoto(match) : null;
}

// v3 : cascade Wikipedia → Wikidata → OSM → Commons ; les absences mémorisées par la v2 sont recherchées à nouveau.
const cacheKey = ({ tripId, name, city, lat, lng }) => `heyhans:hotel-photo:v3:${tripId}:${normalize(name)}|${normalize(city)}|${lat?.toFixed(3) ?? ""},${lng?.toFixed(3) ?? ""}`;

/** Lecture synchrone du cache : photo, `null` (aucune photo certaine) ou `undefined` (à rechercher). */
export function readCachedHotelPhoto(query) {
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey(query)));
    if (cached && Date.now() < cached.expires) return cached.photo;
  } catch {
    // Cache illisible ou stockage désactivé : on interroge à nouveau.
  }
  return undefined;
}

function writeCache(query, photo, ttl) {
  try {
    localStorage.setItem(cacheKey(query), JSON.stringify({ photo, expires: Date.now() + ttl }));
  } catch {
    // Stockage plein : la photo vaut pour cette visite.
  }
}

/**
 * Photo de l'établissement exact `{ kind: "hotel", url, page, credit }`, ou `null`.
 * Le résultat est mémorisé sur l'appareil ; une panne de toutes les sources ne l'est pas.
 */
export async function findHotelPhoto(query, signal) {
  const cached = readCachedHotelPhoto(query);
  if (cached !== undefined) return cached;

  const { name, city, lat, lng } = query;
  const tokens = name ? nameTokens(name, city) : null;
  if (!tokens) return null;
  const context = { name, city, tokens, chainOnly: tokens.every((token) => CHAIN_WORDS.has(token)), point: isPoint({ lat, lng }) ? { lat, lng } : null };

  const sources = [findOnWikipedia, findOnWikidata, findOnOpenStreetMap, findOnCommons];
  let failures = 0;
  let lastError = null;
  for (const source of sources) {
    try {
      const photo = await source(context, signal);
      if (photo) {
        writeCache(query, photo, HIT_TTL);
        return photo;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      failures += 1;
      lastError = error;
    }
  }
  if (failures === sources.length) throw lastError;
  writeCache(query, null, failures ? PARTIAL_MISS_TTL : MISS_TTL);
  return null;
}
