// Photo libre de droits de l'hébergement, à défaut de son quartier (Wikimedia Commons, sans clé).
// Seuls le nom de l'établissement, la ville et les coordonnées sont transmis : jamais l'adresse.
const API = "https://commons.wikimedia.org/w/api.php";
const HIT_TTL = 90 * 86_400_000;
const MISS_TTL = 14 * 86_400_000;

const LODGING_WORDS = ["hotel", "hostel", "inn", "auberge", "lodge", "residence", "resort", "guesthouse", "aparthotel", "suites", "house"];
const FILLER_WORDS = ["the", "le", "la", "les", "de", "du", "des", "et", "and", "by", "bnb", "apart", "appart"];
const PRIVATE_STAY = /^(chez|airbnb|appartement|appart|maison de)\b/;
const NOT_A_VIEW = /\b(map|plan|carte|logo|sign|plaque|menu|diagram|coat of arms|flag|portrait|poster|ticket)\b/;

const normalize = (value) => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const plainText = (html) => String(html ?? "").replace(/<[^>]*>|[[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);

/** Mots propres au nom de l'hôtel, ou `null` si rien ne permet de le reconnaître avec certitude. */
function nameTokens(name, city) {
  if (PRIVATE_STAY.test(normalize(name))) return null;
  const ignored = new Set([...LODGING_WORDS, ...FILLER_WORDS, ...normalize(city).split(" ")]);
  const tokens = normalize(name).split(" ").filter((word) => word.length > 2 && !ignored.has(word));
  return tokens.length ? tokens : null;
}

/** Le titre du fichier doit nommer l'établissement, pas seulement un homonyme de rue ou de personne. */
function namesHotel(title, tokens) {
  const words = new Set(normalize(title).split(" "));
  return tokens.every((token) => words.has(token)) && (tokens.length > 1 || LODGING_WORDS.some((word) => words.has(word)));
}

async function searchPhotos(params, signal) {
  const url = new URL(API);
  url.search = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    prop: "imageinfo",
    iiprop: "url|mime|size|extmetadata",
    iiurlwidth: "960",
    iiextmetadatafilter: "Artist|LicenseShortName",
    ...params,
  });
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Wikimedia ${response.status}`);
  const data = await response.json();
  if (data.error) throw new Error(data.error.info ?? "Wikimedia");
  return Object.values(data.query?.pages ?? {})
    .sort((first, second) => (first.index ?? 0) - (second.index ?? 0))
    .map((page) => ({ title: page.title.replace(/^File:|\.\w+$/g, ""), info: page.imageinfo?.[0] }))
    // Photographies au format paysage uniquement : ni plan, ni logo, ni scan.
    .filter(({ title, info }) => info?.thumburl && info.mime === "image/jpeg" && info.width >= 640 && info.width >= info.height && !NOT_A_VIEW.test(normalize(title)));
}

const toPhoto = ({ info }, kind) => ({
  kind,
  url: info.thumburl,
  page: info.descriptionurl,
  credit: [plainText(info.extmetadata?.Artist?.value), plainText(info.extmetadata?.LicenseShortName?.value)].filter(Boolean).join(" · "),
});

async function findByName({ name, city }, signal) {
  const tokens = name ? nameTokens(name, city) : null;
  if (!tokens) return null;
  const results = await searchPhotos({ generator: "search", gsrnamespace: "6", gsrlimit: "10", gsrsearch: `${name} ${city}`.trim() }, signal);
  const match = results.find(({ title }) => namesHotel(title, tokens));
  return match ? toPhoto(match, "hotel") : null;
}

async function findNearby({ lat, lng }, signal) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // Arrondi à ~100 m : suffisant pour le quartier.
  const results = await searchPhotos({ generator: "geosearch", ggsnamespace: "6", ggslimit: "30", ggsradius: "500", ggscoord: `${lat.toFixed(3)}|${lng.toFixed(3)}` }, signal);
  return results.length ? toPhoto(results[0], "area") : null;
}

/**
 * `{ kind: "hotel" | "area", url, page, credit }` ou `null`.
 * Le résultat, même vide, est mémorisé sur l'appareil ; un échec réseau ne l'est pas.
 */
export async function findHotelPhoto({ tripId, name, city, lat, lng }, signal) {
  const key = `heyhans:hotel-photo:v1:${tripId}:${normalize(name)}|${normalize(city)}|${lat?.toFixed(3) ?? ""},${lng?.toFixed(3) ?? ""}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key));
    if (cached && Date.now() - cached.at < (cached.photo ? HIT_TTL : MISS_TTL)) return cached.photo;
  } catch {
    // Cache illisible ou stockage désactivé : on interroge à nouveau.
  }
  // La recherche par nom est parfois saturée : le quartier reste proposé, sans mémoriser ce résultat partiel.
  let nameFailure = null;
  let photo = await findByName({ name, city }, signal).catch((error) => { nameFailure = error; return null; });
  photo ??= await findNearby({ lat, lng }, signal);
  if (nameFailure) {
    if (photo) return photo;
    throw nameFailure;
  }
  try {
    localStorage.setItem(key, JSON.stringify({ photo, at: Date.now() }));
  } catch {
    // Stockage plein : la photo vaut pour cette visite.
  }
  return photo;
}
