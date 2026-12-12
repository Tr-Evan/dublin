import { useEffect, useState } from "react";
import { ArrowUpRight, CalendarDays, Check, Clock3, ImageOff, LocateFixed, Navigation, Tag } from "lucide-react";
import { getGoogleMapsUrl, getPriceInfo, getTravelInfo, safeExternalUrl } from "../../utils/placeTravel";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import cn from "../ui/cn";
import { PriceTag, TravelTag } from "../ui/PlaceCard";
import { getKindLabel } from "../../utils/placeCategories";
import { formatVisitDate } from "./PlaceControls";

/** Identifiant DOM d'une ligne, pour la faire défiler depuis la carte. */
export const placeRowId = (id) => `place-row-${id}`;

/**
 * Une adresse en vue éditoriale ; la fiche complète s'ouvre avec `onOpen`.
 * En vue carte (`compact`), le survol (`onHover`) et le clic (`onSelect`) pilotent la carte.
 */
export default function PlaceRow({ place, activity, proximity, hotel = null, point = null, onOpen, compact = false, active = false, onHover, onSelect }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [place.imageUrl]);
  const travel = getTravelInfo(place, proximity);
  const price = getPriceInfo(place);
  const mapsUrl = getGoogleMapsUrl(place, { hotel, point });
  const officialWebsite = safeExternalUrl(place.officialWebsite);
  const linked = Boolean(onHover || onSelect);

  return (
    <article
      id={placeRowId(place.id)}
      onMouseEnter={onHover && (() => onHover(place.id))}
      onMouseLeave={onHover && (() => onHover(null))}
      onFocus={onHover && (() => onHover(place.id))}
      onBlur={onHover && ((event) => { if (!event.currentTarget.contains(event.relatedTarget)) onHover(null); })}
      className={cn(
        "grid scroll-mt-28 transition-colors",
        compact ? "grid-cols-[6.5rem_minmax(0,1fr)] gap-4 rounded-3xl px-3 py-4 sm:grid-cols-[8rem_minmax(0,1fr)]" : "gap-4 py-6 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-6",
        linked && "border border-transparent",
        active && "border-primary-border bg-primary-soft",
      )}
    >
      <button type="button" onClick={onOpen} aria-label={`Voir la fiche : ${place.name}`} className={cn("group relative overflow-hidden border border-line bg-surface", compact ? "aspect-square self-start rounded-2xl" : "aspect-[4/3] rounded-3xl")}>
        {place.imageUrl && !imageFailed
          ? <img src={place.imageUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
          : <span className="grid h-full w-full place-items-center bg-gradient-to-br from-primary/15 via-surface to-terracotta/15 text-muted"><ImageOff size={22} aria-hidden="true" /></span>}
        {!compact && place.imageUrls?.length > 1 && <span className="absolute bottom-2 right-2 rounded-full border border-line bg-elevated px-2 py-0.5 text-[11px] font-semibold text-fg">{place.imageUrls.length} photos</span>}
      </button>

      <div className="flex min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">{getKindLabel(place.kind)}</p>
          {place.category && <Badge icon={compact ? undefined : Tag} className="px-2.5 py-1">{place.category}</Badge>}
          {activity?.visit_date && <Badge tone={activity.visited ? "success" : "amber"} icon={activity.visited ? Check : CalendarDays} className="px-2.5 py-1 capitalize">{activity.visited ? "Visité" : formatVisitDate(activity.visit_date)}</Badge>}
        </div>
        <h3 className={cn("mt-2 font-display font-semibold tracking-tight text-fg", compact ? "text-lg leading-6" : "text-2xl")}>
          <button type="button" onClick={onSelect && point ? () => onSelect(place.id) : onOpen} className="text-left hover:text-primary">{place.name}</button>
        </h3>
        {place.description && <p className={cn("mt-1.5 text-sm leading-6 text-muted", compact ? "line-clamp-1" : "line-clamp-2")}>{place.description}</p>}

        {(travel || price) && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            <TravelTag travel={travel} className="px-2.5 py-1" />
            <PriceTag price={price} className="px-2.5 py-1" />
          </div>
        )}
        {!compact && place.openingHours && <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-300"><Clock3 size={14} aria-hidden="true" className="shrink-0 text-primary" /><span className="truncate">{place.openingHours}</span></p>}

        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          <Button type="button" size="sm" variant="secondary" onClick={onOpen}>Voir la fiche</Button>
          {onSelect && point && <Button type="button" size="sm" variant="ghost" icon={LocateFixed} iconPosition="start" aria-pressed={active} onClick={() => onSelect(place.id)}>Sur la carte</Button>}
          <Button href={mapsUrl} size="sm" variant="soft" icon={Navigation} iconPosition="start" target="_blank" rel="noopener noreferrer">Google Maps</Button>
          {officialWebsite && <Button href={officialWebsite} size="sm" variant="ghost" icon={ArrowUpRight} target="_blank" rel="noopener noreferrer">Site officiel</Button>}
        </div>
      </div>
    </article>
  );
}
