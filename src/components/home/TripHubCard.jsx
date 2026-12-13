import { forwardRef, useState } from "react";
import { ArrowRight, CalendarDays, Landmark, MapPin, Mountain, Waves } from "lucide-react";
import { Link } from "react-router-dom";
import cn from "../ui/cn";
import { useTripJournal } from "../trips/TripJournalTransition";
import { ROLE_LABELS } from "../../utils/roles";
import { DEFAULT_PRIMARY_COLOR, getTripThemeStyle } from "../../utils/tripTheme";
import { formatTripDate, getTripCountdown, getTripStatus, TRIP_STATUS } from "../../utils/tripStatus";

const IVORY = "#f8f4ea";
const STATUS_DOTS = { current: "#8fd6b0", upcoming: "#e8c67e", past: "#cfc7b8" };

/** Motif au trait fin selon la destination : montagne, bord de mer, sinon ville. */
const MOTIFS = [
  [/\b(alpes?|alps|mont|montagnes?|ski|chamonix|zermatt|tyrol|dolomites?|pyrenees|andes|himalaya|nepal|patagonie|rocheuses|everest|kilimandjaro|islande|iceland)\b/, Mountain],
  [/\b(iles?|island|plages?|beach|mer|cote|bali|maldives|crete|sicile|corse|sardaigne|santorin|hawai|miami|canaries|majorque|ibiza|phuket|caraibes|antilles|reunion|martinique|guadeloupe|seychelles|maurice|biarritz|nice|algarve|zanzibar)\b/, Waves],
];

function motifFor(destination = "") {
  const plain = destination.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return MOTIFS.find(([pattern]) => pattern.test(plain))?.[1] ?? Landmark;
}

// Toile douce : teinte du voyage assombrie, reflet en haut, grain diagonal très léger.
const CLOTH = [
  "radial-gradient(120% 80% at 88% 0%, rgb(255 255 255 / 0.12), transparent 55%)",
  "radial-gradient(90% 70% at 0% 100%, rgb(0 0 0 / 0.3), transparent 60%)",
  "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.025) 0 1px, transparent 1px 4px)",
  "color-mix(in srgb, var(--color-primary) 60%, #2a2018)",
].join(", ");

// Voile éditorial sur photo : lisible en bas, teinté par la couleur du voyage en haut.
const PHOTO_VEIL = "linear-gradient(to top, rgb(26 19 12 / 0.92) 18%, rgb(26 19 12 / 0.55) 58%, color-mix(in srgb, var(--color-primary) 40%, rgb(26 19 12 / 0.25)))";

/**
 * Carnet fermé d'un voyage du hub. Survol / focus → le globe pivote vers sa destination.
 * Au clic, `TripJournalTransition` part du rectangle exact de cette carte pour ouvrir le carnet en 3D,
 * pendant que la navigation vers le voyage a lieu.
 */
const TripHubCard = forwardRef(function TripHubCard({ trip, today, active = false, onActivate, onDeactivate }, ref) {
  const status = getTripStatus(trip, today);
  const color = trip.primary_color || DEFAULT_PRIMARY_COLOR;
  const image = trip.hero_image_url || trip.banner_image_url || "";
  const [imageFailed, setImageFailed] = useState(false);
  const openJournal = useTripJournal();
  const Motif = motifFor(trip.destination);
  const seal = (trip.destination || trip.title || "H").trim().charAt(0).toLocaleUpperCase("fr");

  // Clic simple uniquement : ⌘/Ctrl/Maj/clic milieu ouvrent un onglet, sans cinématique.
  // Le `Link` navigue ensuite de lui-même : l'ouverture et la navigation démarrent ensemble.
  function handleClick(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    openJournal?.({
      tripId: trip.id,
      rect: event.currentTarget.getBoundingClientRect(),
      title: trip.title,
      destination: trip.destination,
      dates: `${formatTripDate(trip.start_date, { day: "numeric", month: "long" })} – ${formatTripDate(trip.end_date, { day: "numeric", month: "long", year: "numeric" })}`,
      color,
      image: imageFailed ? "" : image,
      Motif,
      seal,
    });
  }

  return (
    <Link
      ref={ref}
      to={`/trip/${trip.id}`}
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
      <span
        aria-hidden="true"
        className="absolute inset-y-[5px] left-3 right-0 rounded-r-2xl shadow-[0_10px_24px_-16px_rgb(30_22_10/0.5)]"
        style={{ background: "repeating-linear-gradient(to right, #f7f2e8 0 1px, #e6decd 1px 2px)" }}
      />

      <div
        className={cn(
          "relative mr-1.5 flex flex-1 flex-col overflow-hidden rounded-l-md rounded-r-xl shadow-[0_18px_36px_-20px_rgb(30_22_10/0.6)] transition-shadow duration-300 group-hover:shadow-[0_24px_44px_-22px_rgb(30_22_10/0.7)]",
          active && "ring-2 ring-primary/50",
        )}
        style={{ background: CLOTH, color: IVORY }}
      >
        {image && !imageFailed && (
          <>
            <img src={image} alt="" loading="lazy" decoding="async" onError={() => setImageFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
            <span aria-hidden="true" className="absolute inset-0" style={{ background: PHOTO_VEIL }} />
          </>
        )}

        {/* Reliure : dos ombré, deux nervures, piqûre. */}
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-4" style={{ background: "linear-gradient(to right, rgb(0 0 0 / 0.34), rgb(0 0 0 / 0.1) 70%, rgb(255 255 255 / 0.1))" }} />
        <span aria-hidden="true" className="absolute left-0 top-7 h-px w-4 bg-white/20" />
        <span aria-hidden="true" className="absolute bottom-7 left-0 h-px w-4 bg-white/20" />
        <span aria-hidden="true" className="absolute inset-y-3 left-[1.3rem] border-l border-dashed border-white/20" />
        {/* Filet gaufré de la couverture. */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-3 left-7 right-3 rounded-md border border-white/10" />

        <div className="relative flex flex-1 flex-col py-5 pl-10 pr-6">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em]" style={{ color: "rgb(248 244 234 / 0.62)" }}>Carnet de voyage</p>
            <Motif size={26} strokeWidth={1.25} aria-hidden="true" className="shrink-0 opacity-60 transition-opacity duration-300 group-hover:opacity-85" />
          </div>

          <h3 className="mt-4 break-words font-display text-2xl font-semibold leading-tight">{trip.title}</h3>
          <p className="mt-2 flex items-center gap-2 text-sm" style={{ color: "rgb(248 244 234 / 0.8)" }}>
            <MapPin size={14} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{trip.destination}</span>
          </p>
          <p className="mt-1 flex items-center gap-2 text-sm" style={{ color: "rgb(248 244 234 / 0.8)" }}>
            <CalendarDays size={14} aria-hidden="true" className="shrink-0" />
            {formatTripDate(trip.start_date, { day: "numeric", month: "short" })} – {formatTripDate(trip.end_date)}
          </p>

          <div className="mt-4 flex flex-wrap gap-1.5 pr-12 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_DOTS[status] }} />
              {TRIP_STATUS[status].label}
            </span>
            <span className="rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">{getTripCountdown(trip, today)}</span>
            {trip.role && <span className="rounded-full px-2.5 py-1 ring-1 ring-white/15" style={{ color: "rgb(248 244 234 / 0.75)" }}>{ROLE_LABELS[trip.role] ?? trip.role}</span>}
          </div>

          <span className="mt-auto inline-flex items-center gap-2 pt-5 text-sm font-semibold">
            Ouvrir le carnet <ArrowRight size={16} aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
          </span>
        </div>

        {/* Cachet de cire : terracotta, bord légèrement irrégulier, initiale de la destination. */}
        <span
          aria-hidden="true"
          className="absolute bottom-4 right-4 grid h-11 w-11 place-items-center font-display text-base font-semibold transition-transform duration-300 group-hover:-rotate-6"
          style={{
            color: "rgb(255 236 222 / 0.88)",
            borderRadius: "48% 52% 50% 50% / 52% 47% 53% 48%",
            background: "radial-gradient(circle at 34% 28%, color-mix(in srgb, rgb(var(--color-terracotta-rgb)) 62%, #fff) 0%, rgb(var(--color-terracotta-rgb)) 46%, color-mix(in srgb, rgb(var(--color-terracotta-rgb)) 65%, #000) 100%)",
            boxShadow: "0 4px 10px -3px rgb(0 0 0 / 0.5), inset 0 0 0 3px rgb(0 0 0 / 0.12), inset 0 0 0 5px rgb(255 255 255 / 0.1)",
          }}
        >
          {seal}
        </span>

      </div>
    </Link>
  );
});

export default TripHubCard;
