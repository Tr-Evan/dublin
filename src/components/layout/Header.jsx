import { ArrowLeft, Compass, LogIn } from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import useMyProfile, { displayNameOf } from "../../hooks/useMyProfile";
import { isGuestUser } from "../../utils/roles";
import Avatar from "../ui/Avatar";
import Button from "../ui/Button";

export default function Header() {
  const { tripId } = useParams();
  const { pathname } = useLocation();
  const tripContext = useTrip();
  const { session } = useAdminAuth();
  const { profile, avatarUrl } = useMyProfile();
  const trip = tripContext?.trip;
  // Inutile sur la page de connexion, et nuisible sur une invitation : /admin renvoie ensuite
  // vers l'accueil et le lien d'invitation serait perdu (la page d'invitation propose sa connexion).
  const showSignIn = !session && !tripId && pathname !== "/admin" && !pathname.startsWith("/join/");

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-8 lg:px-10">
        {trip ? (
          <>
            <Link to="/" aria-label="Retour à Mes voyages" title="Mes voyages" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line bg-elevated text-muted transition hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25">
              <ArrowLeft size={19} aria-hidden="true" />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-base font-semibold text-fg sm:text-lg">{trip.title}</p>
              <p className="truncate text-xs text-muted">{trip.destination}</p>
            </div>
          </>
        ) : (
          <div className="min-w-0 flex-1">
            <Link to="/" className="inline-flex max-w-full items-center gap-3 rounded-2xl">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Compass size={20} aria-hidden="true" /></span>
              <span className="min-w-0">
                <span className="block truncate font-display text-base font-semibold text-fg sm:text-lg">{session ? "Mes voyages" : "HeyHans"}</span>
                <span className="block truncate text-xs text-muted">{session ? "HeyHans · Votre concierge de voyage" : "Votre concierge de voyage personnel"}</span>
              </span>
            </Link>
          </div>
        )}
        {session && isGuestUser(session.user) ? (
          // Proche sans compte : pas de page « Mon compte » (ni e-mail ni mot de passe).
          <span title={displayNameOf(profile, session.user)} className="shrink-0"><Avatar src={avatarUrl} name={displayNameOf(profile, session.user)} size="md" /></span>
        ) : session ? (
          <Link to="/account" aria-label="Mon compte" title="Mon compte" className="shrink-0 rounded-full transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25">
            <Avatar src={avatarUrl} name={displayNameOf(profile, session.user)} size="md" />
          </Link>
        ) : showSignIn && (
          <Button as={Link} to="/admin" variant="secondary" icon={LogIn} iconPosition="start">Se connecter</Button>
        )}
      </div>
    </header>
  );
}
