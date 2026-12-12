import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { CircleMarker, MapContainer, Marker, Pane, Polyline, Popup, TileLayer, Tooltip, useMapEvents } from "react-leaflet";
import { ImageOff, LocateFixed, Navigation, X } from "lucide-react";
import { distanceInMeters } from "../../utils/distance";
import { getKindLabel, PLACE_KINDS } from "../../utils/placeCategories";
import { getGoogleMapsUrl, getPriceInfo, getTravelInfo } from "../../utils/placeTravel";
import Button from "../ui/Button";
import { PriceTag, TravelTag } from "../ui/PlaceCard";

// Couleurs de rubrique, lisibles sur les fonds clair et sombre.
export const KIND_COLORS = { visite: "#0f8b7d", food: "#dd7a2c", pub: "#b83f79" };
const FALLBACK_COLOR = "#5b7c99";
// Au-delà, seuls les traits des lieux les plus proches restent affichés au repos.
const MAX_REST_LINES = 40;
const TILES = {
  light: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
  dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
};
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" rel="noreferrer">CARTO</a>';
// Icône « lit » (Lucide BedDouble) du marqueur d'hébergement.
const BED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M12 4v6"/><path d="M2 18h20"/></svg>';

const hotelIcon = L.divIcon({
  className: "place-map-hotel",
  html: `<span class="place-map-hotel-pin">${BED_SVG}</span>`,
  iconSize: [44, 44],
  iconAnchor: [22, 22],
  tooltipAnchor: [0, -24],
  popupAnchor: [0, -24],
});

const colorFor = (place) => KIND_COLORS[place.kind] ?? FALLBACK_COLOR;

/**
 * Cadre centré sur l'hébergement : carré englobant ~85 % des lieux affichés,
 * pour que les adresses isolées ne réduisent pas tout le reste à un point.
 */
function frame(map, hotel, points, animate) {
  if (!map) return;
  const options = { padding: [28, 28], maxZoom: 16, animate };
  if (hotel) {
    const distances = points.map((point) => distanceInMeters(hotel, point)).sort((first, second) => first - second);
    const radius = Math.max(450, distances.length ? distances[Math.floor((distances.length - 1) * 0.85)] : 0);
    map.fitBounds(L.latLng(hotel.lat, hotel.lng).toBounds(radius * 2.1), options);
  } else if (points.length) {
    map.fitBounds(points.map(({ lat, lng }) => [lat, lng]), { ...options, maxZoom: 15 });
  }
}

function MapClicks({ onBackground }) {
  useMapEvents({ click: onBackground });
  return null;
}

function TooltipBody({ place, travel, price }) {
  return (
    <div className="max-w-[15rem] space-y-1">
      <p className="text-sm font-semibold leading-5">{place.name}</p>
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] opacity-75">{[getKindLabel(place.kind), place.category].filter(Boolean).join(" · ")}</p>
      {(travel || price) && <p className="text-xs">{[travel?.label, price?.label].filter(Boolean).join(" · ")}</p>}
    </div>
  );
}

function useLinkHandlers(placeId, onHover, onSelect) {
  return useMemo(() => ({
    mouseover: () => onHover(placeId),
    mouseout: () => onHover(null),
    click: (event) => { L.DomEvent.stopPropagation(event); onSelect(placeId); },
  }), [placeId, onHover, onSelect]);
}

/** Trait hébergement → lieu : discret au repos, épais et coloré quand `highlighted`. */
function PlaceLine({ place, point, hotel, highlighted, restColor, onHover, onSelect }) {
  const lineRef = useRef(null);
  const handlers = useLinkHandlers(place.id, onHover, onSelect);
  useEffect(() => { if (highlighted) lineRef.current?.bringToFront(); }, [highlighted]);
  return (
    <Polyline
      ref={lineRef}
      positions={[[hotel.lat, hotel.lng], [point.lat, point.lng]]}
      eventHandlers={handlers}
      pathOptions={highlighted
        ? { color: colorFor(place), weight: 4, opacity: 0.95, dashArray: null, lineCap: "round" }
        : { color: restColor, weight: 1.5, opacity: 0.32, dashArray: "3 6", lineCap: "round" }}
    />
  );
}

/** Marqueur d'un lieu, avec résumé (nom, catégorie, trajet, prix) au survol. */
function PlaceMarker({ place, point, travel, price, hovered, selected, onHover, onSelect }) {
  const markerRef = useRef(null);
  const highlighted = hovered || selected;
  const handlers = useLinkHandlers(place.id, onHover, onSelect);

  useEffect(() => {
    if (highlighted) markerRef.current?.bringToFront();
    // Survol depuis la liste : le résumé s'affiche aussi sur la carte.
    if (hovered) markerRef.current?.openTooltip();
    else markerRef.current?.closeTooltip();
  }, [highlighted, hovered]);

  return (
    <CircleMarker
      ref={markerRef}
      center={[point.lat, point.lng]}
      radius={highlighted ? 11 : 8}
      eventHandlers={handlers}
      pathOptions={{ color: "#ffffff", fillColor: colorFor(place), fillOpacity: 1, weight: highlighted ? 4 : 2.5 }}
    >
      <Tooltip direction="top" offset={[0, -10]} className="place-map-tooltip">
        <TooltipBody place={place} travel={travel} price={price} />
      </Tooltip>
    </CircleMarker>
  );
}

function SelectedPreview({ place, travel, price, mapsUrl, onOpen, onClose }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [place.imageUrl]);
  return (
    <div className="pointer-events-auto flex gap-3 rounded-3xl border border-line bg-elevated p-3 shadow-soft-lg">
      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-surface">
        {place.imageUrl && !imageFailed
          ? <img src={place.imageUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} className="h-full w-full object-cover" />
          : <span className="grid h-full w-full place-items-center text-muted"><ImageOff size={18} aria-hidden="true" /></span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: colorFor(place) }}>{[getKindLabel(place.kind), place.category].filter(Boolean).join(" · ")}</p>
            <p className="truncate font-display text-base font-semibold text-fg">{place.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer l'aperçu" className="-mr-1 -mt-1 rounded-full p-1.5 text-muted hover:bg-surface hover:text-fg"><X size={16} aria-hidden="true" /></button>
        </div>
        {(travel || price) && <div className="mt-1.5 flex flex-wrap gap-1.5"><TravelTag travel={travel} className="px-2.5 py-1" /><PriceTag price={price} className="px-2.5 py-1" /></div>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={onOpen}>Voir la fiche</Button>
          <Button href={mapsUrl} size="sm" variant="soft" icon={Navigation} iconPosition="start" target="_blank" rel="noopener noreferrer">Google Maps</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Carte des adresses centrée sur l'hébergement, reliée à la liste :
 * `hoveredId` / `selectedId` mettent un trait en valeur, `onHover` / `onSelect` remontent les interactions.
 */
export default function PlaceMap({ places, coordinates, proximity, hotel, hotelName, hotelAddress, center, themeMode = "light", travelMode = "auto", emptyMessage = "", hoveredId = null, selectedId = null, onHover, onSelect, onOpen, className = "" }) {
  const [map, setMap] = useState(null);
  const dark = themeMode === "dark";

  const located = useMemo(() => places
    .filter((place) => coordinates.has(place.id))
    .map((place) => {
      const point = coordinates.get(place.id);
      return { place, point, travel: getTravelInfo(place, proximity.get(place.id), travelMode), price: getPriceInfo(place) };
    }), [places, coordinates, proximity, travelMode]);

  const restLineIds = useMemo(() => {
    if (!hotel) return new Set();
    return new Set(located
      .map(({ place, point }) => ({ id: place.id, meters: distanceInMeters(hotel, point) }))
      .sort((first, second) => first.meters - second.meters)
      .slice(0, MAX_REST_LINES)
      .map(({ id }) => id));
  }, [located, hotel]);

  const points = useMemo(() => located.map(({ point }) => point), [located]);
  const framingKey = `${hotel ? `${hotel.lat},${hotel.lng}` : ""}|${points.map(({ lat, lng }) => `${lat},${lng}`).join("|")}`;
  const recenter = useCallback(() => frame(map, hotel, points, true), [map, hotel, points]);

  // Recadre quand l'ensemble des points change (filtres), pas au survol ni à la sélection.
  useEffect(() => { frame(map, hotel, points, false); }, [map, framingKey]);

  const selected = located.find(({ place }) => place.id === selectedId) ?? null;
  useEffect(() => {
    if (!map || !selected) return;
    // Laisse la place à l'aperçu affiché en bas de la carte.
    map.panInside([selected.point.lat, selected.point.lng], { paddingTopLeft: [40, 70], paddingBottomRight: [40, 190] });
  }, [map, selectedId]);

  const kindsShown = PLACE_KINDS.filter(({ value }) => located.some(({ place }) => place.kind === value));

  return (
    <div className={`relative ${className}`}>
      <MapContainer ref={setMap} center={[center.lat, center.lng]} zoom={14} scrollWheelZoom={false} className="family-map place-map !h-full">
        <TileLayer key={dark ? "dark" : "light"} attribution={ATTRIBUTION} url={dark ? TILES.dark : TILES.light} subdomains="abcd" maxZoom={19} />
        <MapClicks onBackground={() => onSelect(null)} />
        {/* Traits sous les marqueurs (overlayPane : 400). */}
        {hotel && (
          <Pane name="place-links" style={{ zIndex: 390 }}>
            {located.map(({ place, point }) => {
              const highlighted = hoveredId === place.id || selectedId === place.id;
              if (!highlighted && !restLineIds.has(place.id)) return null;
              return <PlaceLine key={place.id} place={place} point={point} hotel={hotel} highlighted={highlighted} restColor={dark ? "#f3f1ed" : "#1e2430"} onHover={onHover} onSelect={onSelect} />;
            })}
          </Pane>
        )}
        {located.map(({ place, point, travel, price }) => (
          <PlaceMarker
            key={place.id}
            place={place}
            point={point}
            travel={travel}
            price={price}
            hovered={hoveredId === place.id}
            selected={selectedId === place.id}
            onHover={onHover}
            onSelect={onSelect}
          />
        ))}
        {hotel && (
          <Marker position={[hotel.lat, hotel.lng]} icon={hotelIcon} zIndexOffset={1000} keyboard title={hotelName || "Hébergement"}>
            <Tooltip permanent direction="top" className="place-map-tooltip place-map-hotel-label">
              <span className="block max-w-[13rem] truncate text-xs font-semibold">{hotelName || "Votre hébergement"}</span>
            </Tooltip>
            <Popup>
              <p className="!m-0 text-sm font-semibold">{hotelName || "Votre hébergement"}</p>
              {hotelAddress && <p className="!m-0 !mt-1 text-xs">{hotelAddress}</p>}
            </Popup>
          </Marker>
        )}
      </MapContainer>

      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2">
        {kindsShown.length > 0 ? (
          <ul aria-label="Légende" className="pointer-events-auto flex flex-wrap gap-x-3 gap-y-1 rounded-2xl border border-line bg-elevated/95 px-3 py-2 text-[11px] font-semibold text-fg shadow-soft-sm">
            {hotel && <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-primary/30" />Hébergement</li>}
            {kindsShown.map(({ value, label }) => <li key={value} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: KIND_COLORS[value] }} />{label}</li>)}
          </ul>
        ) : <span />}
        <Button type="button" size="sm" variant="secondary" icon={LocateFixed} iconPosition="start" onClick={recenter} className="pointer-events-auto shrink-0 shadow-soft-sm" aria-label={hotel ? "Recentrer la carte sur l'hébergement" : "Recentrer la carte sur les adresses"}>
          {hotel ? "Hôtel" : "Recentrer"}
        </Button>
      </div>

      {!located.length && emptyMessage && (
        <div role="status" className="pointer-events-none absolute inset-x-3 bottom-3 z-10 mx-auto max-w-md rounded-2xl border border-line bg-elevated/95 px-4 py-3 text-center text-xs leading-5 text-muted shadow-soft-sm">
          {emptyMessage}
        </div>
      )}

      {selected && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 mx-auto max-w-md">
          <SelectedPreview
            place={selected.place}
            travel={selected.travel}
            price={selected.price}
            mapsUrl={getGoogleMapsUrl(selected.place, { hotel, point: selected.point, mode: travelMode })}
            onOpen={() => onOpen(selected.place)}
            onClose={() => onSelect(null)}
          />
        </div>
      )}
    </div>
  );
}
