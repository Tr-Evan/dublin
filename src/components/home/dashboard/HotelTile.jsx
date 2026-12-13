import { useEffect, useMemo, useState } from "react";
import { BedDouble, Footprints, MapPinned, Moon, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import useTripCoordinates from "../../../hooks/useTripCoordinates";
import { findHotelPhoto } from "../../../services/hotelPhotoService";
import { distanceInMeters, formatProximity } from "../../../utils/distance";
import { toCoordinates } from "../../../utils/tripDetails";
import { daysBetween } from "../../../utils/tripStatus";
import Button from "../../ui/Button";
import Card from "../../ui/Card";
import Skeleton from "../../ui/Skeleton";

// Au-delà, les coordonnées de la destination ou de l'hôtel sont probablement erronées.
const MAX_CENTER_DISTANCE_M = 100_000;

/** `undefined` : recherche en cours · `null` : aucune photo, ou chargement impossible. */
function useHotelPhoto(trip, city) {
  const [photo, setPhoto] = useState(undefined);
  const { id: tripId, accommodationName: name, accommodationLat: lat, accommodationLng: lng } = trip;

  useEffect(() => {
    const controller = new AbortController();
    setPhoto(undefined);
    findHotelPhoto({ tripId, name, city, lat, lng }, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setPhoto(result); })
      .catch(() => { if (!controller.signal.aborted) setPhoto(null); });
    return () => controller.abort();
  }, [tripId, name, city, lat, lng]);

  return [photo, () => setPhoto(null)];
}

function HotelCard({ trip }) {
  const city = trip.destinationPlace?.city || trip.destination.split(",")[0].trim();
  const [photo, discardPhoto] = useHotelPhoto(trip, city);
  const trips = useMemo(() => [trip], [trip]);
  const center = useTripCoordinates(trips)[trip.id] ?? null;
  const hotel = toCoordinates(trip.accommodationLat, trip.accommodationLng);
  const meters = hotel && center ? distanceInMeters(center, hotel) : null;
  const nights = daysBetween(trip.start_date, trip.end_date);
  const name = trip.accommodationName || trip.accommodationAddress;
  const mapsUrl = new URL("https://www.google.com/maps/search/");
  mapsUrl.searchParams.set("api", "1");
  mapsUrl.searchParams.set("query", [trip.accommodationName, trip.accommodationAddress || trip.destination].filter(Boolean).join(", "));

  return (
    <Card as="section" padding="none" aria-label="Hébergement" className="flex h-full min-w-0 flex-col overflow-hidden md:flex-row lg:flex-col">
      <div className="relative min-h-44 flex-1 md:w-2/5 md:flex-none lg:w-auto lg:flex-1">
        {photo === undefined ? (
          <Skeleton className="absolute inset-0 rounded-none" />
        ) : photo ? (
          <>
            <img src={photo.url} alt={photo.kind === "hotel" ? name : `Près de ${name}`} onError={discardPhoto} className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
              {photo.kind === "hotel" ? "L'établissement" : "Aux alentours"}
            </span>
            <a href={photo.page} target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 max-w-full truncate rounded-tl-xl bg-black/60 px-2 py-1 text-[10px] text-white/90">
              {photo.credit || "Wikimedia Commons"}
            </a>
          </>
        ) : (
          <div aria-hidden="true" className="absolute inset-0 grid place-items-center overflow-hidden" style={{ background: "linear-gradient(135deg, var(--color-primary-soft), var(--color-surface))" }}>
            <span className="absolute -right-8 -top-10 h-40 w-40 rounded-full bg-amber-400/25 blur-2xl" />
            <span className="absolute -bottom-12 -left-8 h-40 w-40 rounded-full bg-rose-400/20 blur-2xl" />
            <BedDouble size={46} strokeWidth={1.3} className="relative text-primary" />
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-4 p-5 md:flex-1 md:justify-center lg:flex-none">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Hébergement</p>
          <h2 className="mt-1 break-words text-lg font-semibold leading-snug text-fg">{name}</h2>
          {trip.accommodationName && trip.accommodationAddress && <p className="mt-1 break-words text-xs leading-5 text-muted">{trip.accommodationAddress}</p>}
        </div>
        <ul className="space-y-1.5 text-xs text-slate-300">
          {nights > 0 && <li className="flex items-center gap-2"><Moon size={14} aria-hidden="true" className="shrink-0 text-primary" />{nights} nuit{nights > 1 ? "s" : ""} sur place</li>}
          {meters !== null && meters < MAX_CENTER_DISTANCE_M && <li className="flex items-center gap-2"><Footprints size={14} aria-hidden="true" className="shrink-0 text-primary" />{formatProximity(meters)} du centre</li>}
        </ul>
        <Button as="a" href={mapsUrl.href} target="_blank" rel="noreferrer" variant="secondary" icon={MapPinned} iconPosition="start" className="w-full">Ouvrir dans Google Maps</Button>
      </div>
    </Card>
  );
}

/** Carte « hôtel » de l'accueil : fiche de l'hébergement, sinon invitation à l'ajouter (organisateur). */
export default function HotelTile({ trip, hasHotel }) {
  if (hasHotel) return <HotelCard trip={trip} />;

  return (
    <Card as="section" aria-label="Ajouter l'hébergement" className="flex h-full min-w-0 flex-col items-center justify-center gap-3 !border-dashed text-center">
      <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-2xl bg-primary-soft text-primary"><BedDouble size={26} /></span>
      <h2 className="text-lg font-semibold text-fg">Où dormez-vous ?</h2>
      <p className="max-w-xs text-sm leading-6 text-muted">Ajoutez votre hôtel : photo, itinéraire et distances depuis votre porte.</p>
      <Button as={Link} to={`/trip/${trip.id}/admin?edit=accommodation`} icon={Plus} iconPosition="start">Ajouter mon hôtel</Button>
    </Card>
  );
}
