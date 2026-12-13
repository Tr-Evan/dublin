import { ArrowRight, CalendarDays, Landmark, MapPin, Mountain, Waves } from "lucide-react";
import cn from "../ui/cn";
import { DestinationStamp, TripPolaroid } from "./scrapbook/Scrapbook";
import { ROLE_LABELS } from "../../utils/roles";
import { formatTripDate, getTripCountdown, getTripStatus, TRIP_STATUS } from "../../utils/tripStatus";

const IVORY = "#f8f4ea";
const STATUS_DOTS = { current: "#8fd6b0", upcoming: "#e8c67e", past: "#cfc7b8" };

/** Motif au trait fin selon la destination : montagne, bord de mer, sinon ville. */
const MOTIFS = [
  [/\b(alpes?|alps|mont|montagnes?|ski|chamonix|zermatt|tyrol|dolomites?|pyrenees|andes|himalaya|nepal|patagonie|rocheuses|everest|kilimandjaro|islande|iceland)\b/, Mountain],
  [/\b(iles?|island|plages?|beach|mer|cote|bali|maldives|crete|sicile|corse|sardaigne|santorin|hawai|miami|canaries|majorque|ibiza|phuket|caraibes|antilles|reunion|martinique|guadeloupe|seychelles|maurice|biarritz|nice|algarve|zanzibar)\b/, Waves],
];

export function motifFor(destination = "") {
  const plain = destination.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return MOTIFS.find(([pattern]) => pattern.test(plain))?.[1] ?? Landmark;
}

export function tripImage(trip) {
  return trip.hero_image_url || trip.banner_image_url || "";
}

// Toile douce : teinte du voyage assombrie, reflet en haut, grain diagonal très léger.
const CLOTH = [
  "radial-gradient(120% 80% at 88% 0%, rgb(255 255 255 / 0.12), transparent 55%)",
  "radial-gradient(90% 70% at 0% 100%, rgb(0 0 0 / 0.3), transparent 60%)",
  "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.025) 0 1px, transparent 1px 4px)",
  "color-mix(in srgb, var(--color-primary) 60%, #2a2018)",
].join(", ");

const LIFTED_SHADOW = "0 24px 44px -22px rgb(30 22 10 / 0.7)";

/** Tranche des pages, visible sur le bord droit sous la couverture (carte du hub et cinématique). */
export const PAGE_EDGES_STYLE = { background: "repeating-linear-gradient(to right, #f7f2e8 0 1px, #e6decd 1px 2px)" };

/**
 * Couverture toilée d'un carnet du hub : Polaroïd scotché, titre, destination, dates, état, tampon.
 * Rendue par `TripHubCard` et, à l'identique, par `TripJournalTransition` qui la fait décoller puis
 * pivoter sur sa reliure : c'est littéralement la carte cliquée qui s'ouvre.
 *
 * `lifted` impose l'état survolé (sans `.group` parent), `eager` charge les images sans attendre.
 */
export default function TripCardCover({ trip, today, active = false, lifted = false, imageFailed = false, onImageError, eager = false, className, style }) {
  const status = getTripStatus(trip, today);
  const Motif = motifFor(trip.destination);
  const image = imageFailed ? "" : tripImage(trip);

  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-l-md rounded-r-xl shadow-[0_18px_36px_-20px_rgb(30_22_10/0.6)] transition-shadow duration-300 group-hover:shadow-[0_24px_44px_-22px_rgb(30_22_10/0.7)]",
        lifted && "scrap-lifted",
        active && "ring-2 ring-primary/50",
        className,
      )}
      style={{ background: CLOTH, color: IVORY, ...(lifted && { boxShadow: LIFTED_SHADOW }), ...style }}
    >
      {/* Reliure : dos ombré, deux nervures, piqûre. */}
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-4" style={{ background: "linear-gradient(to right, rgb(0 0 0 / 0.34), rgb(0 0 0 / 0.1) 70%, rgb(255 255 255 / 0.1))" }} />
      <span aria-hidden="true" className="absolute left-0 top-7 h-px w-4 bg-white/20" />
      <span aria-hidden="true" className="absolute bottom-7 left-0 h-px w-4 bg-white/20" />
      <span aria-hidden="true" className="absolute inset-y-3 left-[1.3rem] border-l border-dashed border-white/20" />
      {/* Filet gaufré de la couverture. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-3 left-7 right-3 rounded-md border border-white/10" />

      <div className="relative flex flex-1 flex-col py-5 pl-10 pr-5">
        {/* Titre et Polaroïd côte à côte : la photo ne recouvre jamais le texte. */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em]" style={{ color: "rgb(248 244 234 / 0.62)" }}>Carnet de voyage</p>
            <h3 className="mt-3 break-words font-display text-2xl font-semibold leading-tight">{trip.title}</h3>
          </div>
          <TripPolaroid image={image} Motif={Motif} onImageError={onImageError} eager={eager} className="mr-1 mt-1.5 w-[5.25rem] shrink-0" />
        </div>

        <p className="mt-3 flex items-center gap-2 text-sm" style={{ color: "rgb(248 244 234 / 0.8)" }}>
          <MapPin size={14} aria-hidden="true" className="shrink-0" />
          <span className="truncate">{trip.destination}</span>
        </p>
        <p className="mt-1 flex items-center gap-2 text-sm" style={{ color: "rgb(248 244 234 / 0.8)" }}>
          <CalendarDays size={14} aria-hidden="true" className="shrink-0" />
          {formatTripDate(trip.start_date, { day: "numeric", month: "short" })} – {formatTripDate(trip.end_date)}
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5 pr-16 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_DOTS[status] }} />
            {TRIP_STATUS[status].label}
          </span>
          <span className="rounded-full bg-white/10 px-2.5 py-1 ring-1 ring-white/15">{getTripCountdown(trip, today)}</span>
          {trip.role && <span className="rounded-full px-2.5 py-1 ring-1 ring-white/15" style={{ color: "rgb(248 244 234 / 0.75)" }}>{ROLE_LABELS[trip.role] ?? trip.role}</span>}
        </div>

        <span className="mt-auto inline-flex items-center gap-2 pt-5 text-sm font-semibold">
          Ouvrir le carnet <ArrowRight size={16} aria-hidden="true" className={cn("transition-transform group-hover:translate-x-1", lifted && "translate-x-1")} />
        </span>
      </div>

      {/* Tampon encré de la destination, dans le coin libre en bas à droite. */}
      <DestinationStamp destination={trip.destination} Motif={Motif} className="absolute bottom-4 right-4" />
    </div>
  );
}
