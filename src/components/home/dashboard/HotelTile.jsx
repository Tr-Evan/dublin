import { useEffect, useMemo, useState } from "react";
import { BedDouble, Check, Copy, Footprints, Info, Navigation, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import useTripCoordinates from "../../../hooks/useTripCoordinates";
import { findHotelPhoto, readCachedHotelPhoto } from "../../../services/hotelPhotoService";
import { distanceInMeters, formatProximity } from "../../../utils/distance";
import { toCoordinates } from "../../../utils/tripDetails";
import { daysBetween, formatTripDate } from "../../../utils/tripStatus";
import Badge from "../../ui/Badge";
import Button from "../../ui/Button";
import Card from "../../ui/Card";

// Au-delà, les coordonnées de la destination ou de l'hôtel sont probablement erronées.
const MAX_CENTER_DISTANCE_M = 100_000;

/** Photo certaine de l'établissement, sinon `null` (y compris pendant la recherche : la variante sobre s'affiche). */
function useHotelPhoto(trip, city) {
  const { id: tripId, accommodationName: name, accommodationLat: lat, accommodationLng: lng } = trip;
  const [state, setState] = useState({ key: "", photo: null });
  const key = [tripId, name, city, lat, lng].join("|");

  useEffect(() => {
    const controller = new AbortController();
    findHotelPhoto({ tripId, name, city, lat, lng }, controller.signal)
      .then((photo) => { if (!controller.signal.aborted) setState({ key, photo }); })
      .catch(() => { if (!controller.signal.aborted) setState({ key, photo: null }); });
    return () => controller.abort();
  }, [key]);

  // Le cache évite le passage par la variante sobre aux visites suivantes.
  const photo = state.key === key ? state.photo : readCachedHotelPhoto({ tripId, name, city, lat, lng }) ?? null;
  return [photo, () => setState({ key, photo: null })];
}

/** Façade dessinée : occupe l'espace de la photo quand aucune image certaine n'existe. */
function Facade() {
  const windows = [28, 44, 60].flatMap((y) => [62, 82, 122, 142].map((x) => [x, y]));
  return (
    <svg viewBox="0 0 220 110" preserveAspectRatio="xMidYMax meet" aria-hidden="true" className="absolute inset-0 h-full w-full text-primary" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 102h204" />
      <path d="M52 102V20h116v82" />
      <path d="M46 20h128M66 20l8-10h72l8 10" />
      <path d="M52 76h116" opacity="0.5" />
      {windows.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="12" height="10" rx="1.5" opacity="0.65" />)}
      <path d="M110 24v46" opacity="0.35" />
      <path d="M98 102V88a12 12 0 0 1 24 0v14M110 77v25" />
      <path d="M90 76l6-6h28l6 6" />
      <path d="M26 102V84M194 102V84" opacity="0.6" />
      <circle cx="26" cy="76" r="9" opacity="0.6" />
      <circle cx="194" cy="76" r="9" opacity="0.6" />
    </svg>
  );
}

function CopyButton({ text }) {
  const [state, setState] = useState("idle");

  useEffect(() => {
    if (state === "idle") return undefined;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("failed");
    }
  };

  return (
    <Button type="button" variant="secondary" size="sm" icon={state === "done" ? Check : Copy} iconPosition="start" onClick={copy} aria-live="polite" className="w-full">
      {state === "done" ? "Copiée" : state === "failed" ? "Échec" : "Copier l'adresse"}
    </Button>
  );
}

function StayDetails({ trip, meters }) {
  const nights = daysBetween(trip.start_date, trip.end_date);
  const date = (value) => formatTripDate(value, { weekday: "short", day: "numeric", month: "short" });
  return (
    <div className="space-y-2">
      {nights > 0 && (
        <dl className="grid grid-cols-3 divide-x divide-line rounded-2xl border border-line bg-elevated/70 py-2.5 text-center">
          {[["Arrivée", date(trip.start_date)], ["Départ", date(trip.end_date)], [nights > 1 ? "Nuits" : "Nuit", nights]].map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col-reverse px-1">
              <dt className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</dt>
              <dd className="truncate text-xs font-semibold tabular-nums text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {meters !== null && <p className="flex items-center gap-2 text-xs text-muted"><Footprints size={14} aria-hidden="true" className="shrink-0 text-primary" />{formatProximity(meters)} du centre</p>}
    </div>
  );
}

function HotelCard({ trip, stageCaption = "" }) {
  const city = trip.destinationPlace?.city || trip.destination.split(",")[0].trim();
  const [photo, discardPhoto] = useHotelPhoto(trip, city);
  const trips = useMemo(() => [trip], [trip]);
  const center = useTripCoordinates(trips)[trip.id] ?? null;
  const hotel = toCoordinates(trip.accommodationLat, trip.accommodationLng);
  const distance = hotel && center ? distanceInMeters(center, hotel) : null;
  const meters = distance !== null && distance < MAX_CENTER_DISTANCE_M ? distance : null;
  const name = trip.accommodationName || trip.accommodationAddress;
  const address = trip.accommodationName ? trip.accommodationAddress : "";
  const place = [trip.accommodationName, trip.accommodationAddress || trip.destination].filter(Boolean).join(", ");

  const directionsUrl = new URL("https://www.google.com/maps/dir/");
  directionsUrl.search = new URLSearchParams({ api: "1", destination: place });

  const actions = (
    <div className="grid grid-cols-2 gap-2">
      <Button as="a" href={directionsUrl.href} target="_blank" rel="noreferrer" size="sm" icon={Navigation} iconPosition="start" className="w-full">Itinéraire</Button>
      <CopyButton text={trip.accommodationAddress || place} />
    </div>
  );

  return (
    <Card as="section" padding="none" aria-label="Hébergement" className="flex h-full min-w-0 flex-col overflow-hidden md:flex-row lg:flex-col">
      {photo ? (
        <>
          <div className="relative min-h-60 flex-1 md:w-1/2 md:flex-none lg:w-auto lg:flex-1">
            <img src={photo.url} alt={name} onError={discardPhoto} className="absolute inset-0 h-full w-full object-cover" />
            <a
              href={photo.page}
              target="_blank"
              rel="noreferrer"
              aria-label={`Crédit photo : ${photo.credit || "Wikimedia Commons"}`}
              className="tap-area group absolute right-3 top-3 z-10 grid h-7 w-7 place-items-center rounded-full bg-black/30 text-[#fbf8f1]/80 backdrop-blur-md transition hover:bg-black/45 hover:text-[#fbf8f1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbf8f1]/70"
            >
              <Info size={14} aria-hidden="true" />
              <span aria-hidden="true" className="pointer-events-none absolute right-0 top-9 w-max max-w-[14rem] break-words rounded-xl bg-black/75 px-3 py-2 text-[11px] leading-4 text-[#fbf8f1]/90 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                {photo.credit || "Wikimedia Commons"}
              </span>
            </a>
            {/* Le voile suit la hauteur du texte : un nom sur deux lignes reste couvert. Crème fixe, identique dans les deux thèmes. */}
            <div className="absolute inset-x-0 bottom-0 bg-[linear-gradient(to_top,rgba(15,20,18,0.88)_0%,rgba(15,20,18,0.68)_55%,rgba(15,20,18,0)_100%)] p-5 pt-16 [text-shadow:0_1px_3px_rgba(0,0,0,0.55)]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#fbf8f1]/90">{stageCaption ? `Hébergement · ${stageCaption}` : "Votre hébergement"}</p>
              <h2 className="mt-1 break-words font-display text-2xl font-semibold leading-tight text-[#fbf8f1]">{name}</h2>
            </div>
          </div>
          <div className="flex min-w-0 flex-col justify-center gap-3 p-5 md:flex-1 lg:flex-none">
            {address && <p className="break-words text-xs leading-5 text-muted">{address}</p>}
            <StayDetails trip={trip} meters={meters} />
            {actions}
          </div>
        </>
      ) : (
        <>
          <div className="relative flex min-h-36 flex-1 flex-col md:w-2/5 md:flex-none lg:w-auto lg:flex-1" style={{ background: "linear-gradient(160deg, var(--color-primary-soft), var(--color-surface))" }}>
            <div className="flex items-center justify-between gap-2 p-4">
              <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-elevated text-primary"><BedDouble size={18} /></span>
              <Badge tone="mint">Hébergement confirmé</Badge>
            </div>
            <div className="relative min-h-24 flex-1"><Facade /></div>
          </div>
          <div className="flex min-w-0 flex-col justify-center gap-3 border-t border-line p-5 md:flex-1 md:border-l md:border-t-0 lg:flex-none lg:border-l-0 lg:border-t">
            <div className="min-w-0">
              {stageCaption && <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{stageCaption}</p>}
              <h2 className="break-words font-display text-2xl font-semibold leading-tight text-fg">{name}</h2>
              {address && <p className="mt-1.5 break-words text-xs leading-5 text-muted">{address}</p>}
            </div>
            <StayDetails trip={trip} meters={meters} />
            {actions}
          </div>
        </>
      )}
    </Card>
  );
}

/**
 * Carte « hôtel » de l'accueil : fiche de l'hébergement, sinon invitation à l'ajouter (organisateur).
 * Road trip : `trip` porte l'hébergement et les dates de l'étape en cours, que `stageCaption` nomme.
 */
export default function HotelTile({ trip, hasHotel, stageCaption = "" }) {
  if (hasHotel) return <HotelCard trip={trip} stageCaption={stageCaption} />;

  return (
    <Card as="section" aria-label="Ajouter l'hébergement" className="flex h-full min-w-0 flex-col items-center justify-center gap-3 !border-dashed text-center">
      <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-2xl bg-primary-soft text-primary"><BedDouble size={26} /></span>
      {stageCaption && <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{stageCaption}</p>}
      <h2 className="text-lg font-semibold text-fg">Où dormez-vous ?</h2>
      <Button as={Link} to={`/trip/${trip.id}/admin?edit=accommodation`} icon={Plus} iconPosition="start">Ajouter mon hôtel</Button>
    </Card>
  );
}
