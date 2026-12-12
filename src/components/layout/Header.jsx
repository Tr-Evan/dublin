import { ChevronsUpDown, Compass, LogIn, Search } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import useMyProfile, { displayNameOf } from "../../hooks/useMyProfile";
import { ROLE_LABELS, ROLE_TONES } from "../../utils/roles";
import Avatar from "../ui/Avatar";
import Badge from "../ui/Badge";
import Button from "../ui/Button";

const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);

function formatDay(date) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export default function Header({ onOpenPalette }) {
  const { tripId } = useParams();
  const tripContext = useTrip();
  const { session } = useAdminAuth();
  const { profile, avatarUrl } = useMyProfile();
  const trip = tripContext?.trip;
  const role = tripContext?.role;
  const subtitle = trip
    ? `${trip.destination} · ${formatDay(trip.start_date)} – ${formatDay(trip.end_date)}`
    : session ? "HeyHans · Votre concierge de voyage" : "Votre concierge de voyage personnel";

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-3 sm:gap-3 sm:px-8 lg:px-10">
        <Link to={tripId ? `/trip/${tripId}` : "/"} aria-label={tripId ? "Aperçu du voyage" : "Mes voyages"} className="hidden h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary sm:grid">
          <Compass size={20} aria-hidden="true" />
        </Link>
        <div className="min-w-0 flex-1">
          {trip ? (
            <button type="button" aria-haspopup="dialog" onClick={() => onOpenPalette("trips")} title="Changer de voyage" className="group flex max-w-full flex-col items-start rounded-xl px-1 text-left">
              <span className="flex max-w-full items-center gap-1.5">
                <span className="truncate font-display text-base font-semibold text-fg sm:text-lg">{trip.title}</span>
                <ChevronsUpDown size={15} aria-hidden="true" className="shrink-0 text-muted group-hover:text-primary" />
              </span>
              <span className="flex max-w-full items-center gap-1.5">
                {/* Sur mobile, le rôle passe sous le titre pour ne pas le tronquer. */}
                {role && <Badge tone={ROLE_TONES[role]} className="shrink-0 whitespace-nowrap !px-2 !py-0.5 !text-[10px] sm:hidden">{ROLE_LABELS[role] ?? role}</Badge>}
                <span className="truncate text-xs text-muted">{subtitle}</span>
              </span>
            </button>
          ) : (
            <Link to="/" className="flex max-w-full flex-col items-start rounded-xl px-1">
              <span className="truncate font-display text-base font-semibold text-fg sm:text-lg">{session ? "Mes voyages" : "HeyHans"}</span>
              <span className="max-w-full truncate text-xs text-muted">{subtitle}</span>
            </Link>
          )}
        </div>
        {role && <Badge tone={ROLE_TONES[role]} className="hidden shrink-0 whitespace-nowrap px-2.5 sm:inline-flex">{ROLE_LABELS[role] ?? role}</Badge>}
        {session && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label="Recherche rapide"
            title={`Recherche rapide (${isMac ? "⌘" : "Ctrl"} K)`}
            onClick={() => onOpenPalette("all")}
            className="flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-line bg-elevated text-muted transition hover:border-line-strong hover:text-fg md:w-auto md:justify-start md:px-3"
          >
            <Search size={18} aria-hidden="true" />
            <span className="hidden text-sm md:inline">Rechercher</span>
            <kbd className="hidden rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-[10px] font-semibold md:inline">{isMac ? "⌘K" : "Ctrl K"}</kbd>
          </button>
        )}
        {session ? (
          <Link to="/account" aria-label="Mon compte" title="Mon compte" className="shrink-0 rounded-full transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25">
            <Avatar src={avatarUrl} name={displayNameOf(profile, session.user)} size="md" />
          </Link>
        ) : !tripId && (
          <Button as={Link} to="/admin" variant="secondary" icon={LogIn} iconPosition="start">Se connecter</Button>
        )}
      </div>
    </header>
  );
}
