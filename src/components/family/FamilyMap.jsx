import { Fragment, useEffect, useState } from "react";
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip, useMap, ZoomControl } from "react-leaflet";
import { MapPin, Radio } from "lucide-react";
import { useTrip } from "../../contexts/TripContext";
import { getCachedFamilyLocations, getFamilyLocations } from "../../services/locationService";
import { supabase } from "../../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../../services/realtimeService";
import getErrorMessage from "../../utils/getErrorMessage";
import Badge from "../ui/Badge";
import InfoTip from "../ui/InfoTip";
import MapTouchGestures from "../places/MapTouchGestures";

const liveThresholdMs = 5 * 60_000;

function getLocationStatus(location, now = Date.now()) {
  const timestamp = location.updated_at ?? location.created_at;
  const updatedAt = timestamp ? new Date(timestamp) : null;
  const age = updatedAt ? now - updatedAt.getTime() : Number.NaN;
  const isLive = Number.isFinite(age) && age >= 0 && age < liveThresholdMs;
  if (!updatedAt || Number.isNaN(updatedAt.getTime())) return { isLive, label: "Dernière position, heure inconnue" };
  const time = updatedAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  // Une position d'un autre jour doit le dire : l'heure seule laisserait croire à aujourd'hui.
  const day = updatedAt.toDateString() === new Date(now).toDateString() ? "" : `le ${updatedAt.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} `;
  return { isLive, label: isLive ? "En direct" : `Dernière position connue ${day}à ${time}` };
}

function RecenterMap({ location }) {
  const map = useMap();
  useEffect(() => {
    map.setView([Number(location.latitude), Number(location.longitude)], map.getZoom(), { animate: true });
  }, [location.latitude, location.longitude, map]);
  return null;
}

export default function FamilyMap() {
  const { tripId } = useTrip();
  const [result, setResult] = useState(() => ({
    tripId,
    locations: getCachedFamilyLocations(tripId),
    loading: Boolean(supabase) && navigator.onLine !== false,
    error: "",
  }));
  const isCurrentTrip = result.tripId === tripId;
  const [now, setNow] = useState(Date.now);
  const [focusedId, setFocusedId] = useState("");
  const locations = isCurrentTrip ? result.locations : getCachedFamilyLocations(tripId);
  const error = isCurrentTrip ? result.error : "";
  const loading = !isCurrentTrip || result.loading;

  useEffect(() => {
    if (!tripId) return undefined;
    let active = true;
    setResult({
      tripId,
      locations: getCachedFamilyLocations(tripId),
      loading: Boolean(supabase) && navigator.onLine !== false,
      error: "",
    });
    const refresh = async () => {
      if (active) {
        setResult((current) => current.tripId === tripId
          ? { ...current, loading: true }
          : { tripId, locations: getCachedFamilyLocations(tripId), loading: true, error: "" });
      }
      try {
        const nextLocations = await getFamilyLocations(tripId);
        if (active) {
          setResult({
            tripId,
            locations: nextLocations,
            loading: false,
            error: "",
          });
        }
      } catch (loadError) {
        if (active) {
          setResult({
            tripId,
            locations: getCachedFamilyLocations(tripId),
            loading: false,
            error: `Impossible d'actualiser les positions ; les dernières positions enregistrées sont conservées. ${getErrorMessage(loadError)}`,
          });
        }
      }
    };
    void refresh();
    const handleOnline = () => void refresh();
    window.addEventListener("online", handleOnline);
    const channel = subscribeToTripChanges("locations", tripId, ["locations"], () => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      removeTripChangesChannel(channel);
    };
  }, [tripId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const latestLocation = locations.reduce((latest, location) => (
    !latest || new Date(location.updated_at ?? location.created_at).getTime() > new Date(latest.updated_at ?? latest.created_at).getTime()
      ? location
      : latest
  ), null);
  const hasLiveLocation = locations.some((location) => getLocationStatus(location, now).isLive);
  const focusedLocation = locations.find((location) => location.user_id === focusedId) ?? latestLocation;

  return (
    <section aria-label="Carte des voyageurs" className="glass-card overflow-hidden rounded-3xl">
      <div className="flex items-start justify-between gap-4 p-5 sm:p-6">
        <div>
          <div className="flex items-center gap-1">
            <h2 className="text-xl font-semibold text-fg">Où sont les voyageurs ?</h2>
            <InfoTip label="Confidentialité des positions">Positions arrondies à environ 100 m, visibles des seuls membres du voyage, proches compris. Le partage est désactivé par défaut ; un proche ne partage jamais la sienne.</InfoTip>
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#22c55e]" />En direct (&lt; 5 min)</span>
            <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[#94a3b8]" />Dernière connue</span>
          </p>
        </div>
        <Badge tone={hasLiveLocation ? "mint" : "neutral"} icon={hasLiveLocation ? Radio : MapPin}>
          {loading ? "Connexion…" : hasLiveLocation ? "En direct" : locations.length ? "Dernières positions" : "Aucune position"}
        </Badge>
      </div>
      {error && <p role="alert" className="mx-5 mb-4 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200 sm:mx-6">{error}</p>}
      {locations.length ? (
        <>
          <MapContainer center={[Number(latestLocation.latitude), Number(latestLocation.longitude)]} zoom={14} scrollWheelZoom={false} zoomControl={false} className="family-map">
            <TileLayer
              attribution='Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            />
            <TileLayer
              attribution='Labels &copy; <a href="https://www.esri.com/" rel="noreferrer">Esri</a>'
              url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            />
            <ZoomControl position="bottomright" zoomInTitle="Zoomer" zoomOutTitle="Dézoomer" />
            <MapTouchGestures />
            <RecenterMap location={focusedLocation} />
            {locations.map((location) => {
              const status = getLocationStatus(location, now);
              const color = status.isLive ? "#22c55e" : "#94a3b8";
              const coordinates = [Number(location.latitude), Number(location.longitude)];
              return (
                <Fragment key={location.user_id}>
                  <Circle center={coordinates} radius={110} pathOptions={{ color, fillColor: color, fillOpacity: 0.12, weight: 1 }} />
                  <CircleMarker center={coordinates} radius={9} pathOptions={{ color: "#0b1210", fillColor: color, fillOpacity: 1, weight: 4 }}>
                    <Tooltip direction="top" offset={[0, -10]} permanent>
                      <span className={`family-map-status inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-lg ${status.isLive ? "border-emerald-200/60 bg-emerald-950/90 text-emerald-100" : "border-slate-300/50 bg-slate-900/90 text-slate-200"}`}>
                        {status.isLive && <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />}
                        {location.display_name || "Voyageur"} · {status.label}
                      </span>
                    </Tooltip>
                  </CircleMarker>
                </Fragment>
              );
            })}
          </MapContainer>
          <ul className="divide-y divide-line border-t border-line">
            {locations.map((location) => {
              const status = getLocationStatus(location, now);
              return (
                <li key={location.user_id}>
                  <button type="button" aria-pressed={focusedLocation.user_id === location.user_id} onClick={() => setFocusedId(location.user_id)} className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-surface sm:px-6">
                    <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${status.isLive ? "bg-[#22c55e]" : "bg-[#94a3b8]"}`} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{location.display_name || "Voyageur"}</span>
                    <span className="shrink-0 text-xs text-muted">{status.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="mx-5 mb-5 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center sm:mx-6">
          <MapPin size={23} className="mx-auto text-mint" />
          <p className="mt-3 text-sm font-medium text-white">{loading ? "Chargement des positions…" : "Aucune position enregistrée"}</p>
        </div>
      )}
    </section>
  );
}
