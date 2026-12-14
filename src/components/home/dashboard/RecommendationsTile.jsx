import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { BedDouble, CalendarPlus, Check, Gem, Landmark, Map as MapIcon, MapPin, Martini, SlidersHorizontal, Sparkles, Trees, Utensils } from "lucide-react";
import { Link } from "react-router-dom";
import { useAdminAuth } from "../../../auth/AdminAuth";
import { useTrip } from "../../../contexts/TripContext";
import usePlaceDistances from "../../../hooks/usePlaceDistances";
import usePlaces from "../../../hooks/usePlaces";
import useTripPlanGeneration, { useTripPlanJobs } from "../../../hooks/useTripPlanGeneration";
import { setActivityDate } from "../../../services/familyService";
import getErrorMessage from "../../../utils/getErrorMessage";
import { getPriceInfo, getTravelInfo } from "../../../utils/placeTravel";
import { buildRecommendationContext } from "../../../utils/recommendationContext";
import { canContribute } from "../../../utils/roles";
import { GeneratePlacesButton } from "../../trips/TripPlanGenerator";
import Badge from "../../ui/Badge";
import Button from "../../ui/Button";
import cn from "../../ui/cn";
import { useToast } from "../../ui/Toast";
import BentoTile from "./BentoTile";

const MAX_PICKS = 4;
const OFFBEAT = /insolite|secret|cach[ée]|atypique|original|street.?art|curiosit|brocante|vintage|march[ée]/i;
const NATURE = /parc|jardin|plage|balade|randonn|\blac\b|for[eê]t|nature|point de vue|colline|falaise/i;
const placeText = (place) => `${place.category ?? ""} ${place.name ?? ""} ${place.description ?? ""}`;

// Rubriques éditoriales de la sélection, chacune liée à une envie du voyage.
const SLOTS = {
  table: { interest: "food", label: "Bonne table", icon: Utensils, tone: "terracotta", match: (place) => place.kind === "food", preview: "Une bonne table", hint: "Cuisine locale, à quelques minutes" },
  visite: { interest: "culture", label: "Incontournable", icon: Landmark, tone: "ocean", match: (place) => place.kind === "visite" && !OFFBEAT.test(placeText(place)), preview: "Les visites incontournables", hint: "Horaires, tarifs et réservation" },
  soir: { interest: "nightlife", label: "Sortie le soir", icon: Martini, tone: "primary", match: (place) => place.kind === "pub", preview: "Une sortie le soir", hint: "Pubs, bars et musique live" },
  nature: { interest: "nature", label: "Bol d'air", icon: Trees, tone: "sage", match: (place) => NATURE.test(placeText(place)), preview: "Un grand bol d'air", hint: "Parcs, balades et points de vue" },
  insolite: { interest: "offbeat", label: "Pépite insolite", icon: Gem, tone: "sage", match: (place) => OFFBEAT.test(placeText(place)), preview: "Une pépite insolite", hint: "Hors des sentiers battus" },
};
const DEFAULT_ORDER = ["table", "visite", "soir", "insolite"];
const KIND_ICONS = { food: Utensils, visite: Landmark, pub: Martini };
const ICON_TONES = {
  terracotta: "bg-terracotta/10 text-terracotta",
  ocean: "bg-ocean/10 text-ocean",
  sage: "bg-sage/10 text-sage",
  primary: "bg-primary-soft text-primary",
};

/** Rubriques des envies choisies d'abord, puis les rubriques par défaut (« Bol d'air » seulement si demandé). */
function slotOrder(interests) {
  const chosen = interests.map(({ value }) => Object.keys(SLOTS).find((id) => SLOTS[id].interest === value)).filter(Boolean);
  return [...new Set([...chosen, ...DEFAULT_ORDER])];
}

const formatDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });

/**
 * « Idées de Hans » : sélection éditoriale des meilleures adresses autour de l'hébergement
 * (de l'étape en cours pour un road trip), ou aperçu de ce que Hans va composer.
 * `trip` : voyage, ou pseudo-voyage centré sur l'étape en cours (`stage`).
 */
export default function RecommendationsTile({ trip, stage = null, today, schedule = [], refreshSchedule }) {
  const { tripId, role } = useTrip();
  const { session } = useAdminAuth();
  const { toast } = useToast();
  const reduceMotion = useReducedMotion();
  const canWrite = canContribute(role);
  const context = useMemo(() => buildRecommendationContext(trip), [trip]);
  const fromHotel = context.anchor.type === "accommodation";
  const AnchorIcon = fromHotel ? BedDouble : MapPin;
  const around = fromHotel ? "autour de votre hôtel" : `à ${trip.destination}`;

  const visits = usePlaces("visite");
  const food = usePlaces("food");
  const pubs = usePlaces("pub");
  const generation = useTripPlanGeneration(tripId, stage?.id ?? null);
  const [adding, setAdding] = useState("");

  // Fin de génération : rechargement explicite, sans attendre Realtime (parfois inactif).
  const { jobs } = useTripPlanJobs(tripId);
  const lastChange = jobs.reduce((latest, job) => (job.status === "done" && (job.result?.inserted > 0 || job.result?.removed > 0) ? Math.max(latest, job.finishedAt) : latest), 0);
  const handledChange = useRef(lastChange);
  useEffect(() => {
    if (!lastChange || handledChange.current >= lastChange) return;
    handledChange.current = lastChange;
    void Promise.all([visits.refresh(), food.refresh(), pubs.refresh()]);
  }, [lastChange, visits.refresh, food.refresh, pubs.refresh]);

  // Adresses de l'étape en cours, plus celles communes à tout le voyage (sans étape).
  const places = useMemo(() => {
    const all = [...visits.places, ...food.places, ...pubs.places];
    return stage ? all.filter((place) => !place.stageId || place.stageId === stage.id) : all;
  }, [visits.places, food.places, pubs.places, stage?.id]);
  const { proximity } = usePlaceDistances(places, { stage });
  const scheduleByPlace = useMemo(() => new Map(schedule.map((activity) => [activity.place_id, activity])), [schedule]);
  const loading = (visits.loading || food.loading || pubs.loading) && !places.length;
  const error = places.length ? "" : visits.error || food.error || pubs.error;
  const hasSuggestions = places.some((place) => place.isAutoGenerated && (!stage || place.stageId === stage.id));
  const plannedCount = places.filter((place) => scheduleByPlace.has(place.id)).length;

  const picks = useMemo(() => {
    const ranked = places
      .map((place) => ({ place, travel: getTravelInfo(place, proximity.get(place.id)) }))
      .sort((first, second) => (
        Number(scheduleByPlace.has(first.place.id)) - Number(scheduleByPlace.has(second.place.id))
        || (first.travel?.minutes ?? Infinity) - (second.travel?.minutes ?? Infinity)
        || Number(Boolean(second.place.imageUrl)) - Number(Boolean(first.place.imageUrl))
        || first.place.name.localeCompare(second.place.name, "fr")
      ));
    const used = new Set();
    const selection = [];
    for (const id of slotOrder(context.interests)) {
      if (selection.length >= MAX_PICKS) break;
      const slot = SLOTS[id];
      if (id === "nature" && !context.interests.some(({ value }) => value === "nature")) continue;
      const found = ranked.find(({ place }) => !used.has(place.id) && slot.match(place));
      if (!found) continue;
      used.add(found.place.id);
      selection.push({ ...found, slot });
    }
    // Moins de trois rubriques trouvées : complétées par les adresses les plus proches.
    for (const entry of ranked) {
      if (selection.length >= Math.min(3, MAX_PICKS)) break;
      if (used.has(entry.place.id)) continue;
      used.add(entry.place.id);
      selection.push({ ...entry, slot: { label: "Coup de cœur", icon: KIND_ICONS[entry.place.kind] ?? Sparkles, tone: "primary" } });
    }
    return selection;
  }, [places, proximity, scheduleByPlace, context.interests]);

  // Date proposée pour « Ajouter au programme » : aujourd'hui pendant le séjour, sinon son premier jour.
  const start = trip.start_date ?? trip.startDate;
  const end = trip.end_date ?? trip.endDate ?? start;
  const planDate = !start || !today || today > end ? null : today >= start ? today : start;

  async function addToProgramme(place) {
    setAdding(place.id);
    try {
      await setActivityDate(tripId, place.id, planDate, session?.user?.id);
      await refreshSchedule?.();
      toast(`« ${place.name} » est au programme du ${formatDay(planDate)}.`, { tone: "success" });
    } catch (addError) {
      toast(`Impossible d'ajouter « ${place.name} » au programme. ${getErrorMessage(addError)}`, { tone: "error" });
    } finally {
      setAdding("");
    }
  }

  const explorerPath = `/trip/${tripId}/explorer`;
  const previewSteps = slotOrder(context.interests).filter((id) => id !== "nature" || context.interests.some(({ value }) => value === "nature")).slice(0, 3);

  return (
    <BentoTile icon={Sparkles} eyebrow="Idées de Hans" title={fromHotel ? "Autour de l'hôtel" : "À destination"} loading={loading} error={error}>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {/* Point de départ des trajets, rayon, mobilité et envies. */}
        <div className="rounded-2xl border border-line bg-[linear-gradient(135deg,var(--color-primary-soft),transparent_75%)] p-3">
          <p className="flex min-w-0 items-center gap-2">
            <AnchorIcon size={16} aria-hidden="true" className="shrink-0 text-primary" />
            <span className="sr-only">{fromHotel ? "Depuis l'hébergement :" : "Destination :"}</span>
            <span className="truncate font-display text-base font-medium text-fg">{context.anchor.label}</span>
          </p>
          {(context.radiusLabel || context.mobility.length > 0) && (
            <p className="mt-0.5 pl-6 text-xs text-muted">{[context.radiusLabel, ...context.mobility].filter(Boolean).join(" · ")}</p>
          )}
          {(context.interests.length > 0 || role === "admin") && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pl-6">
              {context.interests.length > 0 && (
                <ul aria-label="Envies du voyage" className="flex flex-wrap gap-1.5">
                  {context.interests.map(({ value, label }) => <li key={value}><Badge className="px-2 py-0.5 text-[11px]">{label}</Badge></li>)}
                </ul>
              )}
              {role === "admin" && (
                <Link to={`/trip/${tripId}/admin`} className="inline-flex min-h-6 items-center gap-1 rounded-full px-1.5 text-[11px] font-semibold text-primary underline-offset-4 hover:underline">
                  <SlidersHorizontal size={12} aria-hidden="true" />{context.interests.length ? "Ajuster" : "Choisir mes envies"}
                </Link>
              )}
            </div>
          )}
        </div>

        {picks.length ? (
          <>
            <p className="text-sm text-slate-300">
              <span className="font-display text-2xl font-semibold text-fg">{places.length}</span>{" "}
              adresse{places.length > 1 ? "s" : ""} repérée{places.length > 1 ? "s" : ""} {around}
              {plannedCount > 0 && <span className="text-muted"> · {plannedCount} au programme</span>}
            </p>

            <ul aria-label="Sélection de Hans" className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
              {picks.map(({ place, travel, slot }, index) => {
                const activity = scheduleByPlace.get(place.id);
                const price = getPriceInfo(place);
                const TravelIcon = travel?.icon;
                const SlotIcon = slot.icon;
                return (
                  <motion.li
                    key={place.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: index * 0.06 }}
                    className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-surface p-3 transition-colors hover:border-primary-border"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span aria-hidden="true" className={cn("relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl", ICON_TONES[slot.tone])}>
                        <SlotIcon size={20} />
                        {place.imageUrl && <img src={place.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(event) => { event.currentTarget.hidden = true; }} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Badge tone={slot.tone} className="px-2 py-0.5 text-[11px] font-semibold">{slot.label}</Badge>
                        <p className="mt-1 truncate font-semibold text-fg" title={place.name}>{place.name}</p>
                        {place.category && <p className="truncate text-xs text-muted">{place.category}</p>}
                      </div>
                    </div>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                      {travel && <span className="inline-flex min-w-0 items-center gap-1">{TravelIcon && <TravelIcon size={13} aria-hidden="true" className="shrink-0 text-primary" />}<span className="truncate">{travel.label}</span></span>}
                      {!price.unknown && <span className={cn("font-semibold", price.free ? "text-emerald-200" : "text-fg")}>{price.label}</span>}
                    </p>
                    <div className="mt-auto flex flex-wrap items-center gap-1.5">
                      {activity ? (
                        <Badge tone="success" icon={Check} className="px-2.5 py-1">Au programme{activity.visit_date ? ` · ${formatDay(activity.visit_date)}` : ""}</Badge>
                      ) : canWrite && planDate && (
                        <Button type="button" size="sm" variant="soft" icon={CalendarPlus} iconPosition="start" loading={adding === place.id} disabled={Boolean(adding)} aria-label={`Ajouter ${place.name} au programme du ${formatDay(planDate)}`} onClick={() => void addToProgramme(place)}>
                          Programme
                        </Button>
                      )}
                      <Button as={Link} to={`${explorerPath}?lieu=${encodeURIComponent(place.id)}`} size="sm" variant="ghost" icon={MapPin} iconPosition="start" aria-label={`Voir ${place.name} sur la carte`}>
                        Carte
                      </Button>
                    </div>
                  </motion.li>
                );
              })}
            </ul>

            <div className="mt-auto flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:flex-wrap sm:items-center">
              <Button as={Link} to={`${explorerPath}?vue=carte`} icon={MapIcon} iconPosition="start">Explorer toutes les idées sur la carte</Button>
              <GeneratePlacesButton size="sm" variant="ghost" hasSuggestions={hasSuggestions} className="sm:ml-auto" />
            </div>
          </>
        ) : !error && (
          <>
            {/* Aperçu de la sélection à venir, selon les envies du voyage. */}
            <div role={generation.busy ? "status" : undefined} className="rounded-2xl border border-line bg-surface p-4">
              <p className="text-sm leading-6 text-slate-300">
                {generation.busy ? "Hans compose votre sélection…" : `Hans va repérer pour vous, ${around} :`}
              </p>
              <ol className="mt-3 space-y-2.5">
                {previewSteps.map((id, index) => {
                  const { icon: Icon, tone, preview, hint } = SLOTS[id];
                  return (
                    <li key={id} className={cn("flex items-center gap-3", generation.busy && "animate-pulse")} style={generation.busy ? { animationDelay: `${index * 180}ms` } : undefined}>
                      <span aria-hidden="true" className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", ICON_TONES[tone])}><Icon size={18} /></span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-fg">{preview}</span>
                        <span className="block text-xs text-muted">{hint}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-muted">
                Pour chaque adresse : le trajet {fromHotel ? "depuis l'hôtel" : "sur place"}, le prix et la carte.
              </p>
            </div>
            {canWrite ? (
              <GeneratePlacesButton variant="primary" label={fromHotel ? "Composer mes idées autour de l'hôtel" : "Composer mes idées à destination"} className="w-full sm:w-auto sm:self-start" />
            ) : (
              <p className="text-xs leading-5 text-muted">Les idées apparaîtront ici dès qu'un voyageur les aura composées.</p>
            )}
          </>
        )}
      </div>
    </BentoTile>
  );
}
