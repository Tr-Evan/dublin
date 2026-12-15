import { useEffect, useId, useState } from "react";
import { CalendarDays, Info, MapPin, UserPlus, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { daysBetween, formatTripDate, TRIP_STATUS } from "../../../utils/tripStatus";
import Badge from "../../ui/Badge";
import Button from "../../ui/Button";
import cn from "../../ui/cn";

// Voile dégradé sous le texte crème : même assise en bas dans les deux thèmes, haut plus aéré en clair.
// Sur photo, ne pas utiliser `white` : l'alias Tailwind suit la couleur du texte (foncée en thème clair).
const PHOTO_SCRIM = cn(
  "bg-[linear-gradient(to_top,rgba(15,20,18,0.84)_0%,rgba(15,20,18,0.66)_32%,rgba(15,20,18,0.36)_62%,rgba(15,20,18,0.02)_100%)]",
  "dark:bg-[linear-gradient(to_top,rgba(15,20,18,0.86)_0%,rgba(15,20,18,0.68)_32%,rgba(15,20,18,0.42)_62%,rgba(15,20,18,0.12)_100%)]",
);

/** « Japon, Japon » → « Japon » : chaque partie de la destination n'apparaît qu'une fois. */
function formatDestination(destination = "") {
  const seen = new Set();
  return destination
    .split(",")
    .map((part) => part.trim())
    .filter((part) => {
      const key = part.toLocaleLowerCase("fr");
      if (!part || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(", ");
}

/** Crédit de la photo, replié dans une infobulle discrète pour garder l'image pure. */
function PhotoCredit({ text }) {
  const id = useId();
  return (
    <div className="group absolute right-4 top-4 z-10 sm:right-5 sm:top-5">
      <button
        type="button"
        aria-label="Crédit photo"
        aria-describedby={id}
        className="tap-area grid h-7 w-7 place-items-center rounded-full bg-black/30 text-[#fbf8f1]/80 backdrop-blur-md transition hover:bg-black/45 hover:text-[#fbf8f1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#fbf8f1]/70"
      >
        <Info size={14} aria-hidden="true" />
      </button>
      <p
        id={id}
        role="tooltip"
        className="pointer-events-none absolute right-0 top-9 w-64 max-w-[70vw] rounded-xl bg-black/75 px-3 py-2 text-[11px] leading-4 text-[#fbf8f1]/90 opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {text}
      </p>
    </div>
  );
}

/**
 * Carte d'identité du voyage, toujours en tête de l'accueil. Ouverte depuis le hub, elle est déjà
 * montée sous l'ouverture du carnet (`TripJournalTransition`), qui se fond dessus en sortant.
 */
export default function HeroTile({ trip, role, status }) {
  const organiser = role === "admin";
  const duration = daysBetween(trip.start_date, trip.end_date) + 1;
  const base = `/trip/${trip.id}`;
  const destination = formatDestination(trip.destination);
  // Visuel d'ambiance posé par la génération automatique ; masqué s'il ne se charge pas.
  const heroImage = trip.hero_image_url || trip.banner_image_url || "";
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [heroImage]);
  const onPhoto = Boolean(heroImage) && !imageFailed;

  return (
    <section
      className={cn(
        "relative flex h-full min-h-[24rem] flex-col justify-end overflow-hidden rounded-[2rem] sm:min-h-[28rem] lg:min-h-[30rem]",
        onPhoto ? "bg-[#0f1412] shadow-[var(--shadow-sm)]" : "hero-panel",
      )}
    >
      {onPhoto ? (
        <div aria-hidden="true" className="absolute inset-0">
          <img src={heroImage} alt="" onError={() => setImageFailed(true)} className="h-full w-full object-cover object-center" />
          <div className={cn("absolute inset-0", PHOTO_SCRIM)} />
        </div>
      ) : (
        <div aria-hidden="true" className="absolute -right-16 -top-24 h-80 w-80 rounded-full bg-mint/[0.09] blur-3xl" />
      )}
      {onPhoto && trip.hero_image_attribution && <PhotoCredit text={trip.hero_image_attribution} />}

      <div className="relative flex flex-col gap-7 p-6 sm:p-10 lg:p-12 xl:flex-row xl:items-end xl:justify-between xl:gap-10">
        <div className={cn("min-w-0 max-w-3xl", onPhoto && "[text-shadow:0_1px_3px_rgba(0,0,0,0.55)]")}>
          {onPhoto ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-[#fbf8f1]/25 bg-black/30 px-3 py-1.5 text-xs font-medium text-[#fbf8f1] backdrop-blur-md">
              <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", status === "past" ? "bg-[#fbf8f1]/60" : "bg-[#9fe0c4]")} />
              {TRIP_STATUS[status].label}
            </span>
          ) : (
            <Badge tone={status === "past" ? "neutral" : "mint"}>{TRIP_STATUS[status].label}</Badge>
          )}

          <p className={cn("mt-7 text-xs font-semibold uppercase tracking-[0.28em]", onPhoto ? "text-[#fbf8f1]/90" : "text-primary")}>Carnet partagé</p>
          <h1
            className={cn(
              "mt-3 break-words font-display text-4xl font-semibold leading-[1.04] tracking-tight sm:text-5xl xl:text-6xl",
              onPhoto ? "text-[#fbf8f1] [text-shadow:0_2px_24px_rgba(0,0,0,0.25)]" : "text-fg",
            )}
          >
            {trip.title}
          </h1>

          <ul
            className={cn(
              "mt-6 flex flex-wrap gap-x-6 gap-y-2.5 border-t pt-5 text-sm",
              onPhoto ? "border-[#fbf8f1]/25 text-[#fbf8f1]" : "border-line text-muted",
            )}
          >
            {destination && (
              <li className="inline-flex items-center gap-2">
                <MapPin size={16} aria-hidden="true" className={onPhoto ? "text-[#fbf8f1]/80" : "text-primary"} />
                {destination}
              </li>
            )}
            <li className="inline-flex items-center gap-2">
              <CalendarDays size={16} aria-hidden="true" className={onPhoto ? "text-[#fbf8f1]/80" : "text-primary"} />
              <span>
                {formatTripDate(trip.start_date, { day: "numeric", month: "short" })} — {formatTripDate(trip.end_date)}
                <span className={onPhoto ? "text-[#fbf8f1]/80" : "text-muted/80"}> · {duration} jour{duration > 1 ? "s" : ""}</span>
              </span>
            </li>
            {trip.travelersCount > 1 && (
              <li className="inline-flex items-center gap-2">
                <Users size={16} aria-hidden="true" className={onPhoto ? "text-[#fbf8f1]/80" : "text-primary"} />
                {trip.travelersCount} voyageurs
              </li>
            )}
          </ul>
        </div>

        {organiser && (
          <Button as={Link} to={`${base}/share`} icon={UserPlus} iconPosition="start" className="w-full shrink-0 sm:w-auto sm:self-start xl:self-end">
            Inviter &amp; partager
          </Button>
        )}
      </div>
    </section>
  );
}
