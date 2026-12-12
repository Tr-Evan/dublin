import { CalendarDays, Compass, MapPin, Settings, Share2 } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useTrip } from "../../contexts/TripContext";

export default function Header() {
  const { tripId } = useParams();
  const tripContext = useTrip();
  const trip = tripContext?.trip;
  const datesLabel = trip
    ? `${new Date(`${trip.start_date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })} – ${new Date(`${trip.end_date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`
    : "Vos séjours";
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ink/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-3.5 sm:px-8 lg:px-10">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-2xl border border-mint/20 bg-mint/10 text-mint"><Compass size={19} /></span>
          <span>
            <span className="block text-sm font-semibold text-white">{trip?.title ?? "Mes voyages"}</span>
            <span className="hidden text-xs text-muted sm:block">HeyHans · Votre concierge de voyage</span>
          </span>
        </div>
        <div className="flex items-center gap-3 sm:gap-5">
          <div className="hidden items-center gap-5 text-xs font-medium text-slate-300 sm:flex">
            <span className="flex items-center gap-2"><CalendarDays size={15} className="text-mint" />{datesLabel}</span>
            <span className="flex items-center gap-2"><MapPin size={15} className="text-mint" />{trip?.destination ?? "Choisir un voyage"}</span>
          </div>
          <span className="flex items-center gap-1.5 rounded-full border border-mint/15 bg-mint/[0.06] px-3 py-1.5 text-xs font-medium text-mint sm:hidden">
            <MapPin size={13} /> {trip?.destination ?? "Voyages"}
          </span>
          {(!tripId || ["admin", "traveler"].includes(tripContext?.role)) && (
            <Link
              to={tripId ? `/trip/${tripId}/admin` : "/admin"}
              aria-label={tripContext?.role === "traveler" ? "Gérer les lieux" : "Ouvrir l’administration"}
              title={tripContext?.role === "traveler" ? "Gérer les lieux" : "Administration"}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] text-slate-400 transition hover:border-mint/20 hover:bg-mint/[0.06] hover:text-mint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
            >
              <Settings size={18} aria-hidden="true" />
            </Link>
          )}
          {tripId && tripContext?.role === "admin" && (
            <Link
              to={`/trip/${tripId}/share`}
              aria-label="Partager le voyage"
              title="Partager le voyage"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] text-slate-400 transition hover:border-primary-border hover:bg-primary-soft hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Share2 size={18} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
