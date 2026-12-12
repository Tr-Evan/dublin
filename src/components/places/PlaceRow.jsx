import { useEffect, useState } from "react";
import { BedDouble, CalendarDays, Check, Clock3, Footprints, ImageOff, Navigation, Tag } from "lucide-react";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import { getKindLabel } from "../../utils/placeCategories";
import { formatVisitDate } from "./PlaceControls";

/** Durée ou distance saisie par les voyageurs. */
function travelLabel(place) {
  const { mode, duration } = place.transportDetails ?? {};
  const modeLabel = mode === "marche" ? "À pied" : mode ? mode.charAt(0).toUpperCase() + mode.slice(1) : "";
  const durationLabel = duration != null && duration !== "" ? `${duration} min` : "";
  return [modeLabel, durationLabel].filter(Boolean).join(" · ") || place.distance || "";
}

function Meta({ icon: Icon, children, title }) {
  return <span title={title} className="inline-flex min-w-0 items-center gap-1.5"><Icon size={14} aria-hidden="true" className="shrink-0 text-primary" /><span className="truncate">{children}</span></span>;
}

/** Une adresse en vue éditoriale ; la fiche complète s'ouvre avec `onOpen`. */
export default function PlaceRow({ place, activity, proximity, onOpen }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [place.imageUrl]);
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place.mapQuery ?? place.name)}`;
  const travel = travelLabel(place);
  const price = place.priceRange || place.price;

  return (
    <article className="grid gap-4 py-6 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-6">
      <button type="button" onClick={onOpen} aria-label={`Voir la fiche : ${place.name}`} className="group relative aspect-[4/3] overflow-hidden rounded-3xl border border-line bg-surface">
        {place.imageUrl && !imageFailed
          ? <img src={place.imageUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
          : <span className="grid h-full w-full place-items-center bg-gradient-to-br from-primary/15 via-surface to-terracotta/15 text-muted"><ImageOff size={22} aria-hidden="true" /></span>}
        {place.imageUrls?.length > 1 && <span className="absolute bottom-2 right-2 rounded-full border border-line bg-elevated px-2 py-0.5 text-[11px] font-semibold text-fg">{place.imageUrls.length} photos</span>}
      </button>

      <div className="flex min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">{getKindLabel(place.kind)}</p>
          {place.category && <Badge icon={Tag} className="px-2.5 py-1">{place.category}</Badge>}
          {activity?.visit_date && <Badge tone={activity.visited ? "success" : "amber"} icon={activity.visited ? Check : CalendarDays} className="px-2.5 py-1 capitalize">{activity.visited ? "Visité" : formatVisitDate(activity.visit_date)}</Badge>}
        </div>
        <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight text-fg">
          <button type="button" onClick={onOpen} className="text-left hover:text-primary">{place.name}</button>
        </h3>
        {place.description && <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-muted">{place.description}</p>}
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-300">
          {proximity && <Meta icon={BedDouble} title="Depuis l'hébergement, estimation à vol d'oiseau">{proximity}</Meta>}
          {travel && <Meta icon={Footprints} title="Trajet renseigné">{travel}</Meta>}
          {price && <Meta icon={Tag}>{price}</Meta>}
          {place.openingHours && <Meta icon={Clock3}>{place.openingHours}</Meta>}
        </p>
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          <Button type="button" size="sm" variant="secondary" onClick={onOpen}>Voir la fiche</Button>
          <Button href={mapsUrl} size="sm" variant="soft" icon={Navigation} target="_blank" rel="noopener noreferrer">Y aller</Button>
        </div>
      </div>
    </article>
  );
}
