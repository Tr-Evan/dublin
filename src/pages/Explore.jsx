import { lazy, Suspense, useMemo, useState } from "react";
import { ArrowUpRight, BedDouble, CalendarDays, Compass, List, Map as MapIcon, MapPin, Plus, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useTrip } from "../contexts/TripContext";
import PlaceControls from "../components/places/PlaceControls";
import PlaceEditorDrawer from "../components/places/PlaceEditorDrawer";
import PlaceRow from "../components/places/PlaceRow";
import Programme from "../components/places/Programme";
import Alert from "../components/ui/Alert";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Drawer from "../components/ui/Drawer";
import EmptyState from "../components/ui/EmptyState";
import PageHeader from "../components/ui/PageHeader";
import PlaceCard from "../components/ui/PlaceCard";
import Skeleton, { LoadingState } from "../components/ui/Skeleton";
import Tabs from "../components/ui/Tabs";
import cn from "../components/ui/cn";
import usePlaceActions from "../hooks/usePlaceActions";
import usePlaceDistances from "../hooks/usePlaceDistances";
import usePlaces from "../hooks/usePlaces";
import useSchedule from "../hooks/useSchedule";
import { getKindLabel, normalizeText, PLACE_KINDS } from "../utils/placeCategories";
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
      className={cn("inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition", active ? "border-primary bg-primary text-primary-foreground" : "border-line bg-elevated text-muted hover:border-line-strong hover:text-fg")}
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
  const [view, setView] = useState("list");
  const [detailId, setDetailId] = useState("");
  // null : tiroir fermé · { place: null } : ajout · { place } : modification.
  const [editor, setEditor] = useState(null);

  const places = useMemo(() => [...visits.places, ...food.places, ...pubs.places], [visits.places, food.places, pubs.places]);
  const loading = visits.loading || food.loading || pubs.loading;
  const loadError = visits.error || food.error || pubs.error;
  const { coordinates, proximity, hotel, near, locating } = usePlaceDistances(places, { locate: view === "map" });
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

  const filtered = Boolean(search || activeCategory || kind !== "all" || status !== "all" || onlyNearby || onlyBookable);
  const detail = places.find((place) => place.id === detailId) ?? null;
  const unlocated = view === "map" ? results.filter((place) => !coordinates.has(place.id)) : [];
  const addButton = <Button icon={Plus} iconPosition="start" onClick={() => setEditor({ place: null })}>Ajouter une adresse</Button>;

  function resetFilters() {
    setQuery("");
    setKind("all");
    setCategory("");
    setStatus("all");
    setOnlyNearby(false);
    setOnlyBookable(false);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader
        eyebrow={trip.title}
        icon={Compass}
        title={`Explorer ${trip.destination}`}
        description="Visites, tables et sorties repérées par le groupe, avec leur place au programme."
        actions={<>
          {canWrite && addButton}
          <Button href="#programme" variant="secondary" icon={CalendarDays} iconPosition="start">Programme</Button>
        </>}
      >
        {hotel && <p className="mt-5 flex items-center gap-2 text-xs text-muted"><BedDouble size={15} aria-hidden="true" className="shrink-0 text-primary" />Distances estimées depuis {trip.accommodationName || trip.accommodationAddress || "votre hébergement"}{locating ? " · calcul en cours…" : "."}</p>}
      </PageHeader>

      <Card as="section" aria-label="Recherche et filtres" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Rechercher une adresse" placeholder="Nom, catégorie, quartier…" className="min-h-11 w-full rounded-2xl border border-line bg-ink pl-10 pr-3 text-base text-fg outline-none transition placeholder:text-muted/70 focus:border-primary focus:ring-4 focus:ring-primary/15 sm:text-sm" />
          </div>
          <Tabs label="Mode d'affichage" className="sm:w-52" value={view} onChange={setView} items={[{ value: "list", label: "Liste", icon: List }, { value: "map", label: "Carte", icon: MapIcon }]} />
        </div>

        <Tabs label="Rubrique" value={kind} onChange={(value) => { setKind(value); setCategory(""); }} items={[{ value: "all", label: "Tout" }, ...PLACE_KINDS]} />

        {categories.length > 0 && (
          <div role="group" aria-label="Catégories" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Chip active={!activeCategory} onClick={() => setCategory("")}>Toutes les catégories</Chip>
            {categories.map(({ key, label, count }) => <Chip key={key} active={activeCategory === key} onClick={() => setCategory(activeCategory === key ? "" : key)}>{label}<span className="opacity-70">{count}</span></Chip>)}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <select aria-label="Filtrer par statut" value={status} onChange={(event) => setStatus(event.target.value)} className="min-h-9 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-fg">
            {statusFilters.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="Trier" value={activeSort} onChange={(event) => setSort(event.target.value)} className="min-h-9 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-fg">
            <option value="name">Tri : nom</option>
            {proximity.size > 0 && <option value="distance">Tri : proximité</option>}
            <option value="date">Tri : date prévue</option>
          </select>
          {hasNearby && <Chip active={onlyNearby} onClick={() => setOnlyNearby((value) => !value)}><BedDouble size={14} aria-hidden="true" />À moins d'1 km</Chip>}
          {hasBookable && <Chip active={onlyBookable} onClick={() => setOnlyBookable((value) => !value)}>Réservation en ligne</Chip>}
          {filtered && <Button type="button" size="sm" variant="ghost" icon={X} iconPosition="start" className="ml-auto" onClick={resetFilters}>Effacer les filtres</Button>}
        </div>
      </Card>

      {(loadError || actions.error) && <Alert tone="error">{actions.error || loadError}</Alert>}

      <section aria-label="Adresses">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm text-muted">{loading && !places.length ? "Chargement des adresses…" : `${results.length} adresse${results.length === 1 ? "" : "s"}`}</p>
          {kind !== "all" && <Link to={`/trip/${tripId}/${PLACE_KINDS.find(({ value }) => value === kind).path}`} className="inline-flex items-center gap-1 text-sm font-semibold text-primary">Ouvrir la page {getKindLabel(kind)}<ArrowUpRight size={15} aria-hidden="true" /></Link>}
        </div>

        {loading && !places.length ? (
          <LoadingState label="Chargement des adresses…" className="mt-4 space-y-4">
            <Skeleton className="h-40 rounded-3xl" /><Skeleton className="h-40 rounded-3xl" />
          </LoadingState>
        ) : !results.length ? (
          <EmptyState
            className="mt-4"
            icon={MapPin}
            title={places.length ? "Aucune adresse ne correspond." : "Le carnet d'adresses est vide."}
            description={places.length ? "Élargissez la recherche ou effacez les filtres." : canWrite ? "Ajoutez la première adresse de ce voyage." : "Les voyageurs n'ont encore rien ajouté ici."}
            action={places.length ? <Button type="button" variant="secondary" onClick={resetFilters}>Effacer les filtres</Button> : canWrite ? addButton : null}
          />
        ) : view === "list" ? (
          <div className="divide-y divide-line">
            {results.map((place) => <PlaceRow key={place.id} place={place} activity={scheduleByPlace.get(place.id)} proximity={proximity.get(place.id)?.label} onOpen={() => setDetailId(place.id)} />)}
          </div>
        ) : near ? (
          <Card padding="none" className="mt-4 overflow-hidden">
            <Suspense fallback={<Skeleton className="h-[26rem] rounded-none sm:h-[32rem]" />}>
              <PlaceMap places={results} coordinates={coordinates} proximity={proximity} hotel={hotel} hotelName={trip.accommodationName} center={near} color={trip.primaryColor} onOpen={(place) => setDetailId(place.id)} />
            </Suspense>
            <div className="space-y-2 border-t border-line p-4 text-xs leading-5 text-muted">
              <p>Positions approximatives, déduites des adresses (OpenStreetMap). Le premier chargement nécessite une connexion.</p>
              {locating ? <p role="status">Localisation des adresses en cours…</p>
                : unlocated.length > 0 && <p>Non placées sur la carte : {unlocated.map((place, index) => <span key={place.id}>{index > 0 && ", "}<button type="button" onClick={() => setDetailId(place.id)} className="font-semibold text-primary">{place.name}</button></span>)}.</p>}
            </div>
          </Card>
        ) : (
          <EmptyState className="mt-4" icon={MapIcon} title="Carte indisponible pour l'instant." description="La destination n'a pas pu être située. Reconnectez-vous, ou précisez-la dans les paramètres du voyage." />
        )}
      </section>

      <Programme schedule={schedule} loading={scheduleLoading} error={scheduleError} busy={actions.busy} onToggle={canWrite ? actions.toggleVisited : undefined} />

      <Drawer open={Boolean(detail)} onClose={() => setDetailId("")} size="lg" title="Fiche adresse">
        {detail && (
          <div className="space-y-3">
            {actions.error && <Alert tone="error">{actions.error}</Alert>}
            <PlaceCard place={detail} proximity={proximity.get(detail.id)?.label} />
            <PlaceControls place={detail} activity={scheduleByPlace.get(detail.id)} actions={actions} canWrite={canWrite} onEdit={() => { setDetailId(""); setEditor({ place: detail }); }} />
          </div>
        )}
      </Drawer>

      {canWrite && <PlaceEditorDrawer
        open={Boolean(editor)}
        place={editor?.place ?? null}
        kind={editor?.place?.kind ?? (kind === "all" ? "visite" : kind)}
        onSave={(values, images, nextKind) => actions.save(values, images, nextKind, editor?.place)}
        onClose={() => setEditor(null)}
      />}
    </div>
  );
}
