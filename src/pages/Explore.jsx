import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, BedDouble, CalendarDays, Compass, List, Map as MapIcon, MapPin, Plus, Search, Settings2, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useTrip } from "../contexts/TripContext";
import PlaceControls from "../components/places/PlaceControls";
import PlaceEditorDrawer from "../components/places/PlaceEditorDrawer";
import StageSelector from "../components/trips/StageSelector";
import TripPlanStatus, { GenerateAllStagesButton, GeneratePlacesButton } from "../components/trips/TripPlanGenerator";
import PlaceRow, { placeRowId } from "../components/places/PlaceRow";
import Programme from "../components/places/Programme";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Drawer from "../components/ui/Drawer";
import EmptyState from "../components/ui/EmptyState";
import InfoTip from "../components/ui/InfoTip";
import PageHeader from "../components/ui/PageHeader";
import PlaceCard from "../components/ui/PlaceCard";
import Skeleton, { LoadingState } from "../components/ui/Skeleton";
import Tabs from "../components/ui/Tabs";
import cn from "../components/ui/cn";
import usePlaceActions from "../hooks/usePlaceActions";
import usePlaceDistances from "../hooks/usePlaceDistances";
import usePlaces from "../hooks/usePlaces";
import useSchedule from "../hooks/useSchedule";
import useTripPlanGeneration, { useTripPlanJobs } from "../hooks/useTripPlanGeneration";
import useTripStages from "../hooks/useTripStages";
import useFreshPlaces from "../hooks/useFreshPlaces";
import { getKindLabel, normalizeText, PLACE_KINDS } from "../utils/placeCategories";
import { TRAVEL_MODE_OPTIONS } from "../utils/placeTravel";
import { canContribute } from "../utils/roles";

const PlaceMap = lazy(() => import("../components/places/PlaceMap"));

const NEARBY_METERS = 1000;
const statusFilters = [
  { value: "all", label: "Tous les statuts" },
  { value: "todo", label: "À planifier" },
  { value: "planned", label: "Au programme" },
  { value: "visited", label: "Déjà visités" },
];

function Chip({ active, children, ...props }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn("inline-flex min-h-9 [@media(pointer:coarse)]:min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition", active ? "border-primary bg-primary text-primary-foreground" : "border-line bg-elevated text-muted hover:border-line-strong hover:text-fg")}
      {...props}
    >
      {children}
    </button>
  );
}

export default function Explore() {
  const { trip, tripId, role } = useTrip();
  const canWrite = canContribute(role);
  const visits = usePlaces("visite");
  const food = usePlaces("food");
  const pubs = usePlaces("pub");
  const { schedule, loading: scheduleLoading, error: scheduleError, refresh: refreshSchedule } = useSchedule();
  // Une adresse peut changer de rubrique à l'édition : les trois listes sont actualisées.
  const actions = usePlaceActions({ refreshPlaces: () => Promise.all([visits.refresh(), food.refresh(), pubs.refresh()]), refreshSchedule });

  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("all");
  const [onlyNearby, setOnlyNearby] = useState(false);
  const [onlyBookable, setOnlyBookable] = useState(false);
  const [sort, setSort] = useState("name");
  // Avec un hébergement, la carte (hôtel au centre, lieux autour) s'ouvre d'emblée.
  const [view, setView] = useState(() => (trip.hasAccommodation ? "map" : "list"));
  const [travelMode, setTravelMode] = useState("auto");
  const [detailId, setDetailId] = useState("");
  // Liaison carte ↔ fiches : survol transitoire et sélection persistante.
  const [hoveredId, setHoveredId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  // Lieu désigné depuis la liste : la carte s'y déplace (pas au survol d'un marqueur, qui fuirait sous la souris).
  const [focusId, setFocusId] = useState(null);
  // Carte en plein écran (mobile et tablette) et filtres avancés de la vue Carte.
  const [mapExpanded, setMapExpanded] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const listRef = useRef(null);
  // null : tiroir fermé · { place: null } : ajout · { place } : modification.
  const [editor, setEditor] = useState(null);

  // Road trip : une étape affichée à la fois (l'étape en cours par défaut, sinon la première).
  // Un voyage à un seul logement garde exactement l'interface habituelle.
  const { stages, activeStage, isMultiStage } = useTripStages();
  const [stageChoice, setStageChoice] = useState(null);
  const stage = (isMultiStage && stages.find((item) => item.id === stageChoice)) || activeStage;
  const stageGeneration = useTripPlanGeneration(tripId, stage?.id ?? null);

  // Fin de génération (n'importe quelle étape) : rechargement explicite des adresses, sans attendre
  // Realtime, parfois inactif.
  const { jobs: planJobs } = useTripPlanJobs(tripId);
  const lastChange = planJobs.reduce((latest, item) => (item.status === "done" && (item.result?.inserted > 0 || item.result?.removed > 0) ? Math.max(latest, item.finishedAt) : latest), 0);
  const handledChange = useRef(lastChange);
  useEffect(() => {
    if (!lastChange || handledChange.current >= lastChange) return;
    handledChange.current = lastChange;
    void Promise.all([visits.refresh(), food.refresh(), pubs.refresh()]);
  }, [lastChange, visits.refresh, food.refresh, pubs.refresh]);
  const freshJob = useMemo(() => planJobs.reduce((latest, item) => (item.status === "done" && (!latest || item.finishedAt > latest.finishedAt) ? item : latest), null), [planJobs]);

  const allPlaces = useMemo(() => [...visits.places, ...food.places, ...pubs.places], [visits.places, food.places, pubs.places]);
  // Adresses de l'étape affichée, plus celles communes à tout le voyage (sans étape).
  const places = useMemo(() => (isMultiStage ? allPlaces.filter((place) => !place.stageId || place.stageId === stage.id) : allPlaces), [allPlaces, isMultiStage, stage?.id]);
  const stageStats = useMemo(() => allPlaces.reduce((stats, place) => {
    if (!place.stageId) return stats;
    const entry = stats.get(place.stageId) ?? { total: 0, suggestions: 0 };
    entry.total += 1;
    if (place.isAutoGenerated) entry.suggestions += 1;
    return stats.set(place.stageId, entry);
  }, new Map()), [allPlaces]);
  const freshIds = useFreshPlaces(freshJob, places);
  const loading = visits.loading || food.loading || pubs.loading;
  const loadError = visits.error || food.error || pubs.error;
  // Trajets et carte depuis l'hébergement de l'étape affichée (voyage multi-étapes).
  const { coordinates, proximity, hotel, near, locating } = usePlaceDistances(places, { locate: view === "map", stage: isMultiStage ? stage : null });
  const stay = isMultiStage ? stage : trip;
  const scheduleByPlace = useMemo(() => new Map(schedule.map((item) => [item.place_id, item])), [schedule]);

  const inKind = kind === "all" ? places : places.filter((place) => place.kind === kind);
  // Pastilles de catégories : uniquement celles réellement utilisées dans la rubrique affichée.
  const categories = [...inKind.reduce((map, place) => {
    const key = normalizeText(place.category);
    if (!key) return map;
    const entry = map.get(key) ?? { key, label: place.category, count: 0 };
    entry.count += 1;
    return map.set(key, entry);
  }, new Map()).values()].sort((first, second) => first.label.localeCompare(second.label, "fr"));
  const activeCategory = categories.some(({ key }) => key === category) ? category : "";
  const hasNearby = [...proximity.values()].some(({ meters }) => meters <= NEARBY_METERS);
  const hasBookable = places.some((place) => place.bookingLink);
  const activeSort = sort === "distance" && !proximity.size ? "name" : sort;

  const search = normalizeText(query);
  const results = inKind.filter((place) => {
    const activity = scheduleByPlace.get(place.id);
    if (activeCategory && normalizeText(place.category) !== activeCategory) return false;
    if (status === "todo" && activity) return false;
    if (status === "planned" && (!activity || activity.visited)) return false;
    if (status === "visited" && !activity?.visited) return false;
    if (onlyNearby && hasNearby && !(proximity.get(place.id)?.meters <= NEARBY_METERS)) return false;
    if (onlyBookable && !place.bookingLink) return false;
    return !search || normalizeText(`${place.name} ${place.category} ${place.description} ${place.address} ${place.note}`).includes(search);
  }).sort((first, second) => {
    const byName = first.name.localeCompare(second.name, "fr");
    if (activeSort === "distance") return (proximity.get(first.id)?.meters ?? Infinity) - (proximity.get(second.id)?.meters ?? Infinity) || byName;
    if (activeSort === "date") return (scheduleByPlace.get(first.id)?.visit_date ?? "9999").localeCompare(scheduleByPlace.get(second.id)?.visit_date ?? "9999") || byName;
    return byName;
  });

  // Cascade dans l'ordre affiché ; au-delà de la huitième fiche, elles entrent ensemble.
  const freshOrder = new Map(results.filter((place) => freshIds.has(place.id)).map((place, index) => [place.id, index]));
  function freshProps(id, className) {
    if (!freshOrder.has(id)) return { className };
    return { className: cn(className, "fresh-place"), style: { "--fresh-delay": `${Math.min(freshOrder.get(id), 8) * 70}ms` } };
  }

  const filtered = Boolean(search || activeCategory || kind !== "all" || status !== "all" || onlyNearby || onlyBookable);
  const detail = places.find((place) => place.id === detailId) ?? null;
  const unlocated = view === "map" ? results.filter((place) => !coordinates.has(place.id)) : [];
  // Toutes les adresses, et non les seuls résultats : une recherche vide ne doit pas faire disparaître la carte.
  const mapCenter = hotel ?? near ?? places.map((place) => coordinates.get(place.id)).find(Boolean) ?? null;
  const split = view === "map" && Boolean(mapCenter);
  const expanded = split && mapExpanded;
  const advancedCount = [status !== "all", onlyNearby, onlyBookable].filter(Boolean).length;
  const isOrganizer = role === "admin";

  // Fait défiler la seule liste (verticale sur grand écran, carrousel sinon), jamais la page.
  const revealCard = useCallback((id) => {
    const list = listRef.current;
    const card = document.getElementById(placeRowId(id));
    if (!list || !card) return;
    const box = list.getBoundingClientRect();
    const target = card.getBoundingClientRect();
    list.scrollBy({ left: target.left - box.left - (box.width - target.width) / 2, top: target.top - box.top - 8, behavior: "smooth" });
  }, []);
  // Clic sur un marqueur : la fiche correspondante défile et se met en surbrillance.
  const selectFromMap = useCallback((id) => {
    setFocusId(null);
    setSelectedId(id);
    if (id) revealCard(id);
  }, [revealCard]);
  // Au retour du plein écran, la fiche choisie sur la carte est ramenée dans le carrousel.
  useEffect(() => {
    if (!mapExpanded && selectedId) revealCard(selectedId);
  }, [mapExpanded]);
  useEffect(() => {
    if (!expanded) return undefined;
    const onKey = (event) => { if (event.key === "Escape") setMapExpanded(false); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);
  // Choix dans la liste : sur mobile, la carte (au-dessus de la liste) revient à l'écran.
  const selectFromList = useCallback((id) => {
    setFocusId(id);
    setSelectedId((current) => (current === id ? null : id));
    if (!window.matchMedia("(min-width: 1024px)").matches) document.getElementById("explore-map")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const hoverFromList = useCallback((id) => {
    setHoveredId(id);
    setFocusId(id);
  }, []);
  // Une nouvelle adresse d'un road trip est rattachée à l'étape affichée (voir `onSave` de l'éditeur).
  const addButton = <Button icon={Plus} iconPosition="start" onClick={() => setEditor({ place: null })}>Ajouter une adresse</Button>;
  // Suggestions propres à l'étape affichée (les adresses communes au voyage ne comptent pas).
  const hasSuggestions = places.some((place) => place.isAutoGenerated && (!isMultiStage || place.stageId === stage.id));
  const stayName = stay.accommodationName || stay.accommodationAddress || "votre hébergement";

  // Changer d'étape : la carte se recadre sur son hébergement, sans sélection héritée.
  const selectStage = useCallback((id) => {
    setStageChoice(id);
    setSelectedId(null);
    setHoveredId(null);
    setFocusId(null);
  }, []);

  // Liens de l'accueil (« Idées de Hans ») : `?vue=carte` ouvre la carte, `?lieu=<id>` y désigne une adresse.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get("vue");
  const requestedPlace = searchParams.get("lieu");
  const [revealId, setRevealId] = useState(null);
  useEffect(() => {
    if (!requestedView && !requestedPlace) return;
    const target = requestedPlace ? allPlaces.find((place) => place.id === requestedPlace) : null;
    if (requestedPlace && !target && loading) return;
    // Road trip : l'étape de l'adresse est d'abord affichée, l'effet reprend au rendu suivant.
    if (target?.stageId && isMultiStage && target.stageId !== stage?.id && stages.some((item) => item.id === target.stageId)) {
      selectStage(target.stageId);
      return;
    }
    if (requestedView === "carte" || target) setView("map");
    setSearchParams({}, { replace: true });
    if (!target) return;
    setFocusId(target.id);
    setSelectedId(target.id);
    setRevealId(target.id);
  }, [requestedView, requestedPlace, allPlaces, loading, isMultiStage, stages, stage?.id, selectStage, setSearchParams]);
  // La fiche n'existe qu'une fois la vue Carte rendue : défilement différé.
  useEffect(() => {
    if (!revealId) return undefined;
    const timer = window.setTimeout(() => {
      revealCard(revealId);
      if (!window.matchMedia("(min-width: 1024px)").matches) document.getElementById("explore-map")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setRevealId(null);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [revealId, revealCard]);

  const emptyResults = (
    <EmptyState
      className="mt-4"
      icon={MapPin}
      title={places.length ? "Aucune adresse ne correspond." : "Aucune adresse pour le moment."}
    />
  );

  function resetFilters() {
    setQuery("");
    setKind("all");
    setCategory("");
    setStatus("all");
    setOnlyNearby(false);
    setOnlyBookable(false);
  }

  function filterPanel(compact) {
    const iconButton = "grid h-11 w-11 shrink-0 place-items-center rounded-2xl border transition";
    return (
      <Card as="section" aria-label="Recherche et filtres" className={compact ? "order-2 shrink-0 space-y-3 lg:order-1 !p-3" : "space-y-4"}>
        <div className={cn("flex gap-2", !compact && "flex-col gap-3 sm:flex-row")}>
          <div className="relative min-w-0 flex-1">
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Rechercher une adresse" placeholder="Nom, catégorie, quartier…" className="min-h-11 w-full rounded-2xl border border-line bg-ink pl-10 pr-3 text-base text-fg outline-none transition placeholder:text-muted/70 focus:border-primary focus:ring-4 focus:ring-primary/15 sm:text-sm" />
          </div>
          {compact ? (
            <>
              <button type="button" onClick={() => setShowFilters((value) => !value)} aria-expanded={showFilters} aria-label={`Filtres avancés${advancedCount ? ` (${advancedCount} actif${advancedCount > 1 ? "s" : ""})` : ""}`} title="Filtres avancés" className={cn(iconButton, showFilters || advancedCount ? "border-primary bg-primary-soft text-primary" : "border-line bg-elevated text-muted hover:text-fg")}>
                <SlidersHorizontal size={17} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setView("list")} aria-label="Afficher en liste" title="Afficher en liste" className={cn(iconButton, "border-line bg-elevated text-muted hover:text-fg")}>
                <List size={17} aria-hidden="true" />
              </button>
            </>
          ) : <Tabs label="Mode d'affichage" className="sm:w-52" value={view} onChange={setView} items={[{ value: "list", label: "Liste", icon: List }, { value: "map", label: "Carte", icon: MapIcon }]} />}
        </div>

        <Tabs label="Rubrique" value={kind} onChange={(value) => { setKind(value); setCategory(""); }} items={[{ value: "all", label: "Tout" }, ...PLACE_KINDS]} />

        {categories.length > 0 && (
          <div role="group" aria-label="Catégories" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Chip active={!activeCategory} onClick={() => setCategory("")}>Toutes les catégories</Chip>
            {categories.map(({ key, label, count }) => <Chip key={key} active={activeCategory === key} onClick={() => setCategory(activeCategory === key ? "" : key)}>{label}<span className="opacity-70">{count}</span></Chip>)}
          </div>
        )}

        {(!compact || showFilters) ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <select aria-label="Filtrer par statut" value={status} onChange={(event) => setStatus(event.target.value)} className="min-h-9 max-w-full [@media(pointer:coarse)]:min-h-10 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-fg">
              {statusFilters.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select aria-label="Trier" value={activeSort} onChange={(event) => setSort(event.target.value)} className="min-h-9 max-w-full [@media(pointer:coarse)]:min-h-10 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-fg">
              <option value="name">Tri : nom</option>
              {proximity.size > 0 && <option value="distance">Tri : proximité</option>}
              <option value="date">Tri : date prévue</option>
            </select>
            <select aria-label="Mode de trajet depuis l'hébergement" value={travelMode} onChange={(event) => setTravelMode(event.target.value)} className="min-h-9 max-w-full [@media(pointer:coarse)]:min-h-10 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-fg">
              {TRAVEL_MODE_OPTIONS.map(({ value, label }) => <option key={value} value={value}>Trajets : {label}</option>)}
            </select>
            {hasNearby && <Chip active={onlyNearby} onClick={() => setOnlyNearby((value) => !value)}><BedDouble size={14} aria-hidden="true" />À moins d'1 km</Chip>}
            {hasBookable && <Chip active={onlyBookable} onClick={() => setOnlyBookable((value) => !value)}>Réservation en ligne</Chip>}
            {filtered && <Button type="button" size="sm" variant="ghost" icon={X} iconPosition="start" className="ml-auto" onClick={resetFilters}>Effacer les filtres</Button>}
          </div>
        ) : filtered && <Button type="button" size="sm" variant="ghost" icon={X} iconPosition="start" onClick={resetFilters}>Effacer les filtres</Button>}
      </Card>
    );
  }

  return (
    <div className={cn("mx-auto", split ? "space-y-5" : "max-w-5xl space-y-8")}>
      <PageHeader
        eyebrow={trip.title}
        icon={Compass}
        title={`Explorer ${trip.destinationPlace?.city || trip.destination.split(",")[0].trim()}`}
        actions={<>
          {canWrite && addButton}
          <Button href="#programme" variant="secondary" icon={CalendarDays} iconPosition="start">Programme</Button>
          {canWrite && <GeneratePlacesButton stage={stage} hasSuggestions={hasSuggestions} />}
        </>}
      >
        {hotel && <p className="mt-4 flex items-center gap-2 text-xs text-muted sm:mt-5"><BedDouble size={15} aria-hidden="true" className="shrink-0 text-primary" />Depuis {stayName}{isMultiStage ? ` · ${stage.label}` : ""}{locating ? " · calcul en cours…" : ""}</p>}
      </PageHeader>

      {isMultiStage && (
        <section aria-label="Étapes du road trip" className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-fg">Road trip · {stages.length} étapes</h2>
            <div className="flex flex-wrap items-center gap-3">
              {canWrite && <GenerateAllStagesButton stages={stages} stats={stageStats} />}
              {isOrganizer && <Link to={`/trip/${tripId}/admin?edit=accommodation`} className="inline-flex min-h-10 items-center text-xs font-semibold text-primary underline-offset-4 hover:underline">Gérer les étapes</Link>}
            </div>
          </div>
          <StageSelector stages={stages} value={stage.id} onChange={selectStage} stats={stageStats} />
        </section>
      )}

      <TripPlanStatus stage={isMultiStage ? stage : null} retryable={false} />

      {isMultiStage && canWrite && !hasSuggestions && !stageGeneration.busy && !loading && (
        <Card as="section" aria-label={`Suggestions pour ${stage.shortLabel}`} className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Sparkles size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-fg">Pas encore de suggestions pour l'{stage.shortLabel.charAt(0).toLowerCase()}{stage.shortLabel.slice(1)}</p>
            <p className="mt-0.5 text-sm leading-6 text-muted">
              Hans cherche restos, visites et sorties autour de {stage.hasAccommodation ? `« ${stage.accommodationName || stage.accommodationAddress} »` : stage.city}, avec les trajets depuis ce logement. Les autres étapes ne sont pas touchées.
            </p>
          </div>
          <GeneratePlacesButton stage={stage} variant="primary" className="shrink-0" />
        </Card>
      )}

      {!split && filterPanel(false)}

      {(loadError || actions.error) && <Alert tone="error">{actions.error || loadError}</Alert>}

      <section aria-label="Adresses">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <p role="status" className="text-sm text-muted">{loading && !places.length ? "Chargement des adresses…" : `${results.length} adresse${results.length === 1 ? "" : "s"}`}</p>
            {split && <InfoTip label="À propos de la carte">Emplacements estimés à partir des adresses. Touchez une adresse pour voir le trajet depuis l'hébergement (en pointillés s'il est approximatif). La carte nécessite une connexion au premier affichage.</InfoTip>}
          </div>
          {kind !== "all" && <Link to={`/trip/${tripId}/${PLACE_KINDS.find(({ value }) => value === kind).path}`} className="inline-flex items-center gap-1 text-sm font-semibold text-primary">Ouvrir la page {getKindLabel(kind)}<ArrowUpRight size={15} aria-hidden="true" /></Link>}
        </div>

        {loading && !places.length && !(view === "map" && mapCenter) ? (
          <LoadingState label="Chargement des adresses…" className="mt-4 space-y-4">
            <Skeleton className="h-40 rounded-3xl" /><Skeleton className="h-40 rounded-3xl" />
          </LoadingState>
        ) : view === "list" ? (
          !results.length ? emptyResults : (
            <div className="divide-y divide-line">
              {results.map((place) => <div key={place.id} {...freshProps(place.id)}><PlaceRow place={place} activity={scheduleByPlace.get(place.id)} proximity={proximity.get(place.id)} hotel={hotel} point={coordinates.get(place.id)} travelMode={travelMode} onOpen={() => setDetailId(place.id)} /></div>)}
            </div>
          )
        ) : mapCenter ? (
          <div className="mt-4 space-y-4">
            {!hotel && (
              <Alert tone="warning" icon={BedDouble}>
                <p className="font-semibold">{isMultiStage ? `Où dormez-vous à ${stage.city} ?` : "Où dormez-vous ?"}</p>
                <p>{isMultiStage ? "Ajoutez l'hébergement de cette étape pour centrer la carte et voir les trajets." : "Ajoutez l'hébergement pour centrer la carte et voir les trajets."}</p>
                {isOrganizer
                  ? <Link to={`/trip/${tripId}/admin`} className="mt-2 inline-flex items-center gap-1.5 font-semibold underline underline-offset-4"><Settings2 size={15} aria-hidden="true" />Ouvrir les paramètres du voyage</Link>
                  : <p className="mt-1 text-xs opacity-80">Réservé à l'organisateur.</p>}
              </Alert>
            )}
            {/* Sur grand écran, la vue déborde du conteneur pour occuper presque toute la fenêtre. */}
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:mx-[calc(50%-min(48vw,55rem))] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.75fr)] lg:items-start">
              <Card id="explore-map" padding="none" className={cn("overflow-hidden", expanded ? "!fixed inset-0 z-[70] !rounded-none pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]" : "isolate z-0 scroll-mt-20 lg:sticky lg:top-24 lg:order-2")}>
                <Suspense fallback={<Skeleton className="h-[62dvh] rounded-none lg:h-[calc(100dvh-12rem)]" />}>
                  <PlaceMap
                    className={expanded ? "h-full" : "h-[62dvh] min-h-[22rem] sm:h-[66dvh] lg:h-[calc(100dvh-12rem)] lg:min-h-[30rem]"}
                    expanded={expanded}
                    onToggleExpand={() => setMapExpanded((value) => !value)}
                    places={results}
                    coordinates={coordinates}
                    proximity={proximity}
                    hotel={hotel}
                    hotelName={stay.accommodationName}
                    hotelAddress={stay.accommodationAddress}
                    hotelCaption={isMultiStage ? stage.label : ""}
                    center={mapCenter}
                    themeMode={trip.themeMode}
                    travelMode={travelMode}
                    mobilityMode={trip.mobilityMode ?? trip.mobility_mode}
                    emptyMessage={loading ? "Chargement des adresses…" : locating ? "Placement des adresses sur la carte…" : results.length ? "Aucune de ces adresses n'a pu être placée sur la carte." : places.length ? "Aucune adresse ne correspond aux filtres." : "Aucun lieu pour l'instant : demandez des suggestions ou ajoutez une adresse."}
                    hoveredId={hoveredId}
                    selectedId={selectedId}
                    focusId={focusId}
                    onHover={setHoveredId}
                    onSelect={selectFromMap}
                    onOpen={(place) => { setMapExpanded(false); setDetailId(place.id); }}
                  />
                </Suspense>
              </Card>
              <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-24 lg:order-1 lg:h-[calc(100dvh-12rem)] lg:min-h-[30rem]">
                {filterPanel(true)}
                {!results.length && !loading ? <div className="order-1 min-h-0 overflow-y-auto lg:order-2">{emptyResults}</div> : (
                  <div ref={listRef} className="order-1 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 lg:order-2 lg:min-h-0 lg:flex-1 lg:snap-none lg:flex-col lg:gap-1 lg:overflow-y-auto lg:overflow-x-hidden lg:pr-1">
                    {results.map((place) => (
                      <div key={place.id} {...freshProps(place.id, "w-[85%] shrink-0 snap-center rounded-2xl border border-line sm:w-80 lg:w-auto lg:border-0")}>
                        <PlaceRow
                          compact
                          place={place}
                          activity={scheduleByPlace.get(place.id)}
                          proximity={proximity.get(place.id)}
                          hotel={hotel}
                          point={coordinates.get(place.id)}
                          travelMode={travelMode}
                          active={hoveredId === place.id || selectedId === place.id}
                          onHover={hoverFromList}
                          onSelect={selectFromList}
                          onOpen={() => setDetailId(place.id)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-2 text-xs leading-5 text-muted">
              {locating ? <p role="status">Placement des adresses sur la carte…</p>
                : unlocated.length > 0 && <p>Non placées sur la carte : {unlocated.map((place, index) => <span key={place.id}>{index > 0 && ", "}<button type="button" onClick={() => setDetailId(place.id)} className="font-semibold text-primary">{place.name}</button></span>)}.</p>}
            </div>
          </div>
        ) : (
          <EmptyState
            className="mt-4"
            icon={MapIcon}
            title="Carte indisponible pour l'instant."
            description="Lieu introuvable ou hors connexion. La vue Liste reste disponible."
            action={isOrganizer ? <Button as={Link} to={`/trip/${tripId}/admin`} icon={Settings2} iconPosition="start">Paramètres du voyage</Button> : null}
          />
        )}
      </section>

      <Programme schedule={schedule} loading={scheduleLoading} error={scheduleError} busy={actions.busy} onToggle={canWrite ? actions.toggleVisited : undefined} />

      <Drawer open={Boolean(detail)} onClose={() => setDetailId("")} size="lg" title="Fiche adresse">
        {detail && (
          <div className="space-y-3">
            {actions.error && <Alert tone="error">{actions.error}</Alert>}
            <PlaceCard place={detail} proximity={proximity.get(detail.id)} hotel={hotel} point={coordinates.get(detail.id)} travelMode={travelMode} />
            <PlaceControls place={detail} activity={scheduleByPlace.get(detail.id)} actions={actions} canWrite={canWrite} onEdit={() => { setDetailId(""); setEditor({ place: detail }); }} />
          </div>
        )}
      </Drawer>

      {canWrite && <PlaceEditorDrawer
        open={Boolean(editor)}
        place={editor?.place ?? null}
        kind={editor?.place?.kind ?? (kind === "all" ? "visite" : kind)}
        onSave={(values, images, nextKind) => actions.save(!editor?.place && isMultiStage && stage.id ? { ...values, stageId: stage.id } : values, images, nextKind, editor?.place)}
        onClose={() => setEditor(null)}
      />}
    </div>
  );
}
