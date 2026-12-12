import { forwardRef } from "react";
import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import { Link } from "react-router-dom";
import Badge from "../ui/Badge";
import cn from "../ui/cn";
import { ROLE_LABELS, ROLE_TONES } from "../../utils/roles";
import { DEFAULT_PRIMARY_COLOR, getTripThemeStyle } from "../../utils/tripTheme";
import { formatTripDate, getTripCountdown, getTripStatus, TRIP_STATUS } from "../../utils/tripStatus";

/** Carte Bento d'un voyage du hub. Survol / focus → le globe pivote vers sa destination. */
const TripHubCard = forwardRef(function TripHubCard({ trip, today, active = false, onActivate, onDeactivate }, ref) {
  const status = getTripStatus(trip, today);
  const color = trip.primary_color || DEFAULT_PRIMARY_COLOR;

  return (
    <Link
      ref={ref}
      to={`/trip/${trip.id}`}
      onMouseEnter={() => onActivate?.(trip)}
      onMouseLeave={() => onDeactivate?.(trip)}
      onFocus={() => onActivate?.(trip)}
      onBlur={() => onDeactivate?.(trip)}
      className={cn(
        "ui-card ui-card-interactive theme-scope group relative flex flex-col overflow-hidden rounded-3xl",
        active && "-translate-y-[3px] border-primary-border shadow-soft ring-2 ring-primary/40",
      )}
      style={getTripThemeStyle(color, "light")}
    >
      <div
        className="relative h-24 overflow-hidden"
        style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--color-primary) 72%, #f2efe9) 0%, color-mix(in srgb, var(--color-primary) 34%, #faf8f5) 100%)" }}
      >
        <svg aria-hidden="true" viewBox="0 0 200 80" preserveAspectRatio="none" className="absolute inset-0 h-full w-full opacity-30 transition-transform duration-700 group-hover:scale-110">
          <path d="M-10 60 Q 40 30 90 52 T 210 40" fill="none" stroke="#fff" strokeWidth="1.2" />
          <path d="M-10 72 Q 50 44 100 64 T 210 54" fill="none" stroke="#fff" strokeWidth="1" />
          <path d="M-10 46 Q 30 18 80 38 T 210 24" fill="none" stroke="#fff" strokeWidth="0.8" />
        </svg>
        <div className="relative flex items-start justify-between gap-2 p-4">
          <Badge tone={TRIP_STATUS[status].tone} className="!bg-elevated/90 shadow-soft-sm backdrop-blur">{TRIP_STATUS[status].label}</Badge>
          <span className="rounded-full bg-elevated/90 px-3 py-1.5 text-xs font-semibold text-fg shadow-soft-sm backdrop-blur">{getTripCountdown(trip, today)}</span>
        </div>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <Badge tone={ROLE_TONES[trip.role] ?? "neutral"} className="self-start !px-2.5 !py-1 !text-[11px]">{ROLE_LABELS[trip.role] ?? trip.role}</Badge>
        <h3 className="mt-3 font-display text-xl font-semibold leading-tight text-fg">{trip.title}</h3>
        <p className="mt-2 flex items-center gap-2 text-sm text-muted">
          <MapPin size={15} aria-hidden="true" className="shrink-0 text-primary" />
          <span className="truncate">{trip.destination}</span>
        </p>
        <p className="mt-1.5 flex items-center gap-2 text-sm text-muted">
          <CalendarDays size={15} aria-hidden="true" className="shrink-0" />
          {formatTripDate(trip.start_date, { day: "numeric", month: "short" })} – {formatTripDate(trip.end_date)}
        </p>
        <span className="mt-auto inline-flex items-center gap-2 pt-5 text-sm font-semibold text-primary">
          Ouvrir le voyage <ArrowRight size={16} aria-hidden="true" className="transition group-hover:translate-x-1" />
        </span>
      </div>
    </Link>
  );
});

export default TripHubCard;
