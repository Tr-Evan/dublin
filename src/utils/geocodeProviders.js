/**
 * Fournisseurs de recherche d'adresses (Photon, Nominatim) : URL et lecture des réponses.
 * Module pur, partagé entre la fonction serveur `api/geocode.js` et le repli navigateur.
 */

// Environ 50 km autour du centre de la destination.
const NEARBY_RADIUS_DEG = 0.45;
const LODGING_TYPES = new Set(["hotel", "hostel", "guest_house", "apartment", "motel", "chalet", "camp_site", "caravan_site", "alpine_hut"]);

export function isValidCoordinates(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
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

export function buildPhotonUrl({ q, near = null, limit = 7, lang = "fr" }) {
  const params = new URLSearchParams({ q, limit: String(limit), lang });
  const bbox = boundingBox(near);
  if (bbox) {
    params.set("lat", String(near.lat));
    params.set("lon", String(near.lng));
    params.set("bbox", bbox);
  }
  return `https://photon.komoot.io/api/?${params}`;
}

export function buildNominatimUrl({ q, near = null, limit = 7, lang = "fr" }) {
  const params = new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: String(limit), "accept-language": lang });
  const viewbox = boundingBox(near);
  if (viewbox) {
    params.set("viewbox", viewbox);
    // Comme la `bbox` de Photon : pas d'homonyme à l'autre bout du monde.
    params.set("bounded", "1");
  }
  return `https://nominatim.openstreetmap.org/search?${params}`;
}

function formatAddress({ housenumber, street, postcode, city, country }) {
  return [[housenumber, street].filter(Boolean).join(" "), [postcode, city].filter(Boolean).join(" "), country]
    .filter(Boolean)
    .join(", ");
}

function uniquePlaces(places) {
  const seen = new Set();
  return places.filter((place) => {
    if (!place) return false;
    const key = `${place.name}|${place.address}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function toPlace({ lat, lng, name, parts, osmType, osmId, osmKey, osmValue }) {
  if (!isValidCoordinates(lat, lng)) return null;
  const address = formatAddress(parts);
  const label = name || [parts.housenumber, parts.street].filter(Boolean).join(" ") || address;
  if (!label) return null;
  return {
    id: `${osmType ?? ""}${osmId ?? `${label}|${address}`}`,
    name: label,
    address,
    lat,
    lng,
    isLodging: osmKey === "tourism" && LODGING_TYPES.has(osmValue),
  };
}

export function parsePhoton(data) {
  return uniquePlaces((data?.features ?? []).map((feature) => {
    const [lng, lat] = feature?.geometry?.coordinates ?? [];
    const p = feature?.properties ?? {};
    return toPlace({
      lat,
      lng,
      name: p.name,
      parts: { housenumber: p.housenumber, street: p.street, postcode: p.postcode, city: p.city || p.town || p.village || p.locality || p.district, country: p.country },
      osmType: p.osm_type,
      osmId: p.osm_id,
      osmKey: p.osm_key,
      osmValue: p.osm_value,
    });
  }));
}

export function parseNominatim(data) {
  return uniquePlaces((Array.isArray(data) ? data : []).map((result) => {
    const a = result?.address ?? {};
    return toPlace({
      lat: Number.parseFloat(result?.lat),
      lng: Number.parseFloat(result?.lon),
      name: result?.name,
      parts: { housenumber: a.house_number, street: a.road || a.pedestrian, postcode: a.postcode, city: a.city || a.town || a.village || a.municipality || a.suburb, country: a.country },
      // Même préfixe d'une lettre que Photon (N, W, R).
      osmType: result?.osm_type?.[0]?.toUpperCase(),
      osmId: result?.osm_id,
      osmKey: result?.category,
      osmValue: result?.type,
    });
  }));
}
