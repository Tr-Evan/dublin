import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { CircleMarker, MapContainer, Marker, Pane, Polyline, Popup, TileLayer, Tooltip, useMapEvents, ZoomControl } from "react-leaflet";
import { ImageOff, LocateFixed, Maximize2, Minimize2, Navigation, X } from "lucide-react";
import { fetchRoute, formatRoute, getCachedRoute, getRouteKey, getRouteProfile } from "../../services/routingService";
import { distanceInMeters } from "../../utils/distance";
import { getKindLabel, PLACE_KINDS } from "../../utils/placeCategories";
import { getGoogleMapsUrl, getPriceInfo, getTravelInfo } from "../../utils/placeTravel";
import Button from "../ui/Button";
import { PriceTag, TravelTag } from "../ui/PlaceCard";
import MapTouchGestures from "./MapTouchGestures";

// Couleurs de rubrique, lisibles sur les fonds clair et sombre.
export const KIND_COLORS = { visite: "#0f8b7d", food: "#dd7a2c", pub: "#b83f79" };
const FALLBACK_COLOR = "#5b7c99";
// Tuiles OpenStreetMap, sans clé (CARTO en exige désormais une). Le thème sombre est un filtre CSS sur les seules tuiles.
const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const DARK_TILES_CLASS = "[&_.leaflet-tile-pane]:[filter:invert(1)_hue-rotate(180deg)_brightness(0.9)_contrast(0.9)]";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap</a> · Itinéraires <a href="https://routing.openstreetmap.de/about.html" rel="noreferrer">OSRM / FOSSGIS</a>';
// Délais avant de réagir : la souris qui traverse la liste ne déclenche ni calcul ni déplacement.
const ROUTE_DELAY_MS = 200;
const FOCUS_DELAY_MS = 220;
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

/** Itinéraire depuis l'hébergement ; `route` reste `null` pendant le calcul ou si le service est indisponible. */
function useRoute(hotel, item, travelMode, mobilityMode) {
  const target = hotel && item ? item.point : null;
  const { profile, transit } = target ? getRouteProfile(travelMode, mobilityMode, distanceInMeters(hotel, target)) : {};
  const key = target ? getRouteKey(hotel, target, profile) : "";
  const [, setLoadedKey] = useState("");

  useEffect(() => {
    if (!key || getCachedRoute(key)) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchRoute(hotel, target, profile, controller.signal)
        .then(() => { if (!controller.signal.aborted) setLoadedKey(key); })
        // Service indisponible : la ligne pointillée reste affichée.
        .catch(() => {});
    }, ROUTE_DELAY_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key]);

  const route = key ? getCachedRoute(key) : null;
  return { route, label: route && !transit ? formatRoute(route, profile) : "" };
}

function TooltipBody({ place, travel, routeLabel, price }) {
  return (
    <div className="w-max max-w-[15rem] space-y-1">
      <p className="text-sm font-semibold leading-5">{place.name}</p>
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] opacity-75">{[getKindLabel(place.kind), place.category].filter(Boolean).join(" · ")}</p>
      {(routeLabel || travel || price) && <p className="text-xs">{[routeLabel || travel?.label, price?.label].filter(Boolean).join(" · ")}</p>}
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

/** Vrai tracé suivant les rues ; à défaut, ligne pointillée à vol d'oiseau. */
function RouteLine({ place, point, hotel, route }) {
  if (!route) {
    return <Polyline key="straight" positions={[[hotel.lat, hotel.lng], [point.lat, point.lng]]} interactive={false} pathOptions={{ color: colorFor(place), weight: 3, opacity: 0.7, dashArray: "4 8", lineCap: "round" }} />;
  }
  return (
    <>
      <Polyline key="casing" positions={route.path} interactive={false} pathOptions={{ color: "#ffffff", weight: 7, opacity: 0.9, lineCap: "round" }} />
      <Polyline key="route" positions={route.path} interactive={false} pathOptions={{ color: colorFor(place), weight: 4, opacity: 1, lineCap: "round" }} />
    </>
  );
}

/** Marqueur d'un lieu ; sa bulle (nom, trajet, prix) reste ouverte tant qu'il est survolé ou sélectionné. */
function PlaceMarker({ place, point, travel, routeLabel, price, highlighted, onHover, onSelect }) {
  const markerRef = useRef(null);
  const handlers = useLinkHandlers(place.id, onHover, onSelect);

  useEffect(() => {
    if (highlighted) markerRef.current?.bringToFront();
  }, [highlighted]);

  return (
    <CircleMarker
      ref={markerRef}
      center={[point.lat, point.lng]}
      radius={highlighted ? 11 : 8}
      eventHandlers={handlers}
      pathOptions={{ color: "#ffffff", fillColor: colorFor(place), fillOpacity: 1, weight: highlighted ? 4 : 2.5 }}
    >
      {/* `permanent` n'est lu qu'à la création de la bulle : la clé la recrée. */}
      <Tooltip key={highlighted ? "open" : "hover"} permanent={highlighted} direction="top" offset={[0, -10]} className="place-map-tooltip">
        <TooltipBody place={place} travel={travel} routeLabel={routeLabel} price={price} />
      </Tooltip>
    </CircleMarker>
  );
}

function SelectedPreview({ place, travel, routeLabel, price, mapsUrl, onOpen, onClose }) {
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
          <button type="button" onClick={onClose} aria-label="Fermer l'aperçu" className="tap-area -mr-1 -mt-1 rounded-full p-1.5 text-muted hover:bg-surface hover:text-fg"><X size={16} aria-hidden="true" /></button>
        </div>
        {routeLabel && <p className="mt-1.5 text-xs font-semibold text-fg">Depuis l'hébergement : {routeLabel}</p>}
        {(travel || price) && <div className="mt-1.5 flex flex-wrap gap-1.5">{!routeLabel && <TravelTag travel={travel} className="px-2.5 py-1" />}<PriceTag price={price} className="px-2.5 py-1" /></div>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="secondary" className="max-sm:px-2.5" onClick={onOpen}>Voir la fiche</Button>
          <Button href={mapsUrl} size="sm" variant="soft" className="max-sm:px-2.5" icon={Navigation} iconPosition="start" target="_blank" rel="noopener noreferrer">Google Maps</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Carte des adresses centrée sur l'hébergement, reliée à la liste :
 * `hoveredId` / `selectedId` tracent l'itinéraire et ouvrent la bulle, `focusId` (choix fait dans la liste) déplace la carte,
 * `onHover` / `onSelect` remontent les interactions.
 * Road trip : `hotel` est l'hébergement de l'étape affichée (`hotelCaption` la nomme) ; tracés et trajets partent de lui.
 */
export default function PlaceMap({ places, coordinates, proximity, hotel, hotelName, hotelAddress, hotelCaption = "", center, themeMode = "light", travelMode = "auto", mobilityMode, emptyMessage = "", hoveredId = null, selectedId = null, focusId = null, onHover, onSelect, onOpen, expanded = false, onToggleExpand, className = "" }) {
  const [map, setMap] = useState(null);
  const dark = themeMode === "dark";

  // Plein écran, rotation ou changement de colonne : Leaflet doit remesurer son conteneur.
  useEffect(() => {
    if (!map) return undefined;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  const located = useMemo(() => places
    .filter((place) => coordinates.has(place.id))
    .map((place) => {
      const point = coordinates.get(place.id);
      return { place, point, travel: getTravelInfo(place, proximity.get(place.id), travelMode), price: getPriceInfo(place) };
    }), [places, coordinates, proximity, travelMode]);

  const points = useMemo(() => located.map(({ point }) => point), [located]);
  const framingKey = `${hotel ? `${hotel.lat},${hotel.lng}` : ""}|${points.map(({ lat, lng }) => `${lat},${lng}`).join("|")}`;
  const recenter = useCallback(() => frame(map, hotel, points, true), [map, hotel, points]);

  // Recadre quand l'ensemble des points change (filtres), pas au survol ni à la sélection.
  useEffect(() => { frame(map, hotel, points, false); }, [map, framingKey]);
  // Centre déplacé (autre étape d'un road trip) sans hébergement ni adresse placée : la carte rejoint la zone.
  const centerKey = `${center.lat},${center.lng}`;
  const shownCenter = useRef(centerKey);
  useEffect(() => {
    if (!map || shownCenter.current === centerKey) return;
    shownCenter.current = centerKey;
    if (!hotel && !points.length) map.setView([center.lat, center.lng], 14, { animate: false });
  }, [map, centerKey]);

  const selected = located.find(({ place }) => place.id === selectedId) ?? null;
  const hovered = located.find(({ place }) => place.id === hoveredId) ?? null;
  const selectedRoute = useRoute(hotel, selected, travelMode, mobilityMode);
  const hoveredRoute = useRoute(hotel, hovered, travelMode, mobilityMode);
  // Tracé du lieu survolé dessiné en dernier, donc au-dessus de celui de la sélection.
  const links = [
    selected && selected !== hovered && { ...selected, route: selectedRoute.route },
    hovered && { ...hovered, route: hoveredRoute.route },
  ].filter(Boolean);

  // Clic sur un marqueur : simple ajustement pour laisser la place à l'aperçu en bas de la carte.
  useEffect(() => {
    if (!map || !selected || focusId === selectedId) return;
    map.panInside([selected.point.lat, selected.point.lng], { paddingTopLeft: [40, 130], paddingBottomRight: [40, 190] });
  }, [map, selectedId]);

  // Survol ou clic dans la liste : la carte glisse vers le lieu, hébergement compris pour voir tout le trajet.
  const focusSelected = Boolean(focusId) && focusId === selectedId;
  // Le vrai tracé peut déborder du cadre hôtel–lieu : recadrage dès qu'il est calculé.
  const focusPath = (focusId && (focusId === hoveredId ? hoveredRoute.route?.path : focusId === selectedId ? selectedRoute.route?.path : null)) || null;
  useEffect(() => {
    const focused = located.find(({ place }) => place.id === focusId);
    if (!map || !focused) return undefined;
    const timer = setTimeout(() => {
      const target = [focused.point.lat, focused.point.lng];
      const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const bounds = L.latLngBounds(hotel ? [[hotel.lat, hotel.lng], target] : [target]);
      focusPath?.forEach((step) => bounds.extend(step));
      const options = { paddingTopLeft: [50, 130], paddingBottomRight: [50, focusSelected ? 180 : 50], maxZoom: 16 };
      if (animate) map.flyToBounds(bounds, { ...options, duration: 0.8 });
      else map.fitBounds(bounds, { ...options, animate: false });
    }, FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [map, focusId, focusSelected, Boolean(focusPath)]);

  const kindsShown = PLACE_KINDS.filter(({ value }) => located.some(({ place }) => place.kind === value));

  return (
    <div className={`relative ${dark ? DARK_TILES_CLASS : ""} ${className}`}>
      <MapContainer ref={setMap} center={[center.lat, center.lng]} zoom={14} scrollWheelZoom={false} zoomControl={false} className="family-map place-map !h-full">
        {/* En haut à gauche (position par défaut), les boutons passaient sous la légende. */}
        <ZoomControl position="bottomright" zoomInTitle="Zoomer" zoomOutTitle="Dézoomer" />
        {/* La charte des tuiles OpenStreetMap exige un en-tête Referer. */}
        <TileLayer attribution={ATTRIBUTION} url={TILE_URL} maxZoom={19} referrerPolicy="strict-origin-when-cross-origin" />
        <MapClicks onBackground={() => onSelect(null)} />
        {/* Plein écran : la page ne défile plus, un doigt peut de nouveau déplacer la carte. */}
        <MapTouchGestures fullGestures={expanded} />
        {/* Tracés sous les marqueurs (overlayPane : 400). */}
        {hotel && (
          <Pane name="place-links" style={{ zIndex: 390 }}>
            {links.map(({ place, point, route }) => <RouteLine key={place.id} place={place} point={point} hotel={hotel} route={route} />)}
          </Pane>
        )}
        {located.map(({ place, point, travel, price }) => (
          <PlaceMarker
            key={place.id}
            place={place}
            point={point}
            travel={travel}
            routeLabel={place.id === hoveredId ? hoveredRoute.label : place.id === selectedId ? selectedRoute.label : ""}
            price={price}
            highlighted={hoveredId === place.id || selectedId === place.id}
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
              {hotelCaption && <p className="!m-0 !mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] opacity-75">{hotelCaption}</p>}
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
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Button type="button" size="sm" variant="secondary" icon={LocateFixed} iconPosition="start" onClick={recenter} className="pointer-events-auto shadow-soft-sm" aria-label={hotel ? "Recentrer la carte sur l'hébergement" : "Recentrer la carte sur les adresses"}>
            {hotel ? "Hôtel" : "Recentrer"}
          </Button>
          {onToggleExpand && (
            <Button type="button" size="sm" variant="secondary" icon={expanded ? Minimize2 : Maximize2} iconPosition="start" onClick={onToggleExpand} aria-pressed={expanded} className={`pointer-events-auto shadow-soft-sm ${expanded ? "" : "lg:hidden"}`}>
              {expanded ? "Réduire" : "Plein écran"}
            </Button>
          )}
        </div>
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
            routeLabel={selectedRoute.label}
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
