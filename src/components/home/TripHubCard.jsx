import { forwardRef, useState } from "react";
import { Link } from "react-router-dom";
import cn from "../ui/cn";
import TripCardCover, { PAGE_EDGES_STYLE } from "./TripCardCover";
import { useTripJournal } from "../trips/TripJournalTransition";
import { DEFAULT_PRIMARY_COLOR, getTripThemeStyle } from "../../utils/tripTheme";

/**
 * Carnet fermé d'un voyage du hub. Survol / focus → le globe pivote vers sa destination.
 * Au clic, `TripJournalTransition` redessine cette carte à l'identique, à son rectangle exact, la fait
 * décoller puis ouvrir sa couverture en 3D ; la navigation vers le voyage a lieu sous la scène.
 */
const TripHubCard = forwardRef(function TripHubCard({ trip, today, active = false, onActivate, onDeactivate }, ref) {
  const color = trip.primary_color || DEFAULT_PRIMARY_COLOR;
  const [imageFailed, setImageFailed] = useState(false);
  const openJournal = useTripJournal();

  // Clic simple uniquement : ⌘/Ctrl/Maj/clic milieu ouvrent un onglet, sans cinématique.
  // Si la cinématique démarre, c'est elle qui navigue (une fois le hub masqué) : le `Link` est retenu.
  function handleClick(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const card = event.currentTarget;
    const started = openJournal?.({
      tripId: trip.id,
      to: `/trip/${trip.id}`,
      rect: card.getBoundingClientRect(),
      lifted: card.matches(":hover"),
      trip,
      today,
      color,
      imageFailed,
    });
    if (started) event.preventDefault();
  }

  return (
    <Link
      ref={ref}
      to={`/trip/${trip.id}`}
      data-trip-card={trip.id}
      onClick={handleClick}
      onMouseEnter={() => onActivate?.(trip)}
      onMouseLeave={() => onDeactivate?.(trip)}
      onFocus={() => onActivate?.(trip)}
      onBlur={() => onDeactivate?.(trip)}
      className={cn(
        "theme-scope group relative flex min-h-[17.5rem] rounded-l-md rounded-r-2xl outline-none transition-transform duration-300 ease-out hover:-translate-y-1 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
        active && "-translate-y-1",
      )}
      style={getTripThemeStyle(color, "light")}
    >
      {/* Tranche des pages, visible sur le bord droit sous la couverture. */}
      <span aria-hidden="true" className="absolute inset-y-[5px] left-3 right-0 rounded-r-2xl shadow-[0_10px_24px_-16px_rgb(30_22_10/0.5)]" style={PAGE_EDGES_STYLE} />

      <TripCardCover
        trip={trip}
        today={today}
        active={active}
        imageFailed={imageFailed}
        onImageError={() => setImageFailed(true)}
        className="mr-1.5 flex-1"
      />
    </Link>
  );
});

export default TripHubCard;
