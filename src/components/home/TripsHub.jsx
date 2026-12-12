import { useCallback, useMemo, useState } from "react";
import { ArrowRight, CalendarClock, Compass, Globe2, Hand, MapPin, Plane, Plus, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import Button from "../ui/Button";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import Skeleton, { LoadingState } from "../ui/Skeleton";
import Tabs from "../ui/Tabs";
import cn from "../ui/cn";
import TripGlobe from "../globe/TripGlobe";
import TripHubCard from "./TripHubCard";
import useTripCoordinates from "../../hooks/useTripCoordinates";
import { DEFAULT_PRIMARY_COLOR, getTripThemeStyle } from "../../utils/tripTheme";
import { formatTripDate, getTripCountdown, getTripStatus, sortTrips, todayISO, TRIP_STATUS } from "../../utils/tripStatus";

const FILTERS = [
  { value: "all", label: "Tous" },
  { value: "current", label: "En cours" },
  { value: "upcoming", label: "À venir" },
  { value: "past", label: "Passés" },
];

/** Plusieurs voyages vers la même ville : les repères sont légèrement écartés pour rester cliquables. */
function spreadPins(pins) {
  const seen = new Map();
  return pins.map((pin) => {
    const key = `${pin.lat.toFixed(1)}:${pin.lng.toFixed(1)}`;
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    if (!index) return pin;
    const angle = index * 2.4;
    const distance = 0.9 + index * 0.35;
    return { ...pin, lat: pin.lat + Math.sin(angle) * distance, lng: pin.lng + Math.cos(angle) * distance };
  });
}

function FeaturedTrip({ trip, today }) {
  const status = getTripStatus(trip, today);
  const color = trip.primary_color || DEFAULT_PRIMARY_COLOR;
  const eyebrow = status === "current" ? "Vous y êtes" : status === "upcoming" ? "Prochain départ" : "Dernier souvenir";
  return (
    <Card as={Link} to={`/trip/${trip.id}`} variant="hero" padding="lg" interactive className="theme-scope group flex flex-col" style={getTripThemeStyle(color, "light")}>
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
        <CalendarClock size={14} aria-hidden="true" />{eyebrow}
      </p>
      <p className="mt-4 font-display text-4xl font-semibold tracking-tight text-fg sm:text-5xl">{getTripCountdown(trip, today)}</p>
      <h2 className="mt-3 text-xl font-semibold text-fg">{trip.title}</h2>
      <p className="mt-1 flex items-center gap-2 text-sm text-muted"><MapPin size={15} aria-hidden="true" className="text-primary" />{trip.destination}</p>
      <p className="mt-1 text-sm text-muted">{formatTripDate(trip.start_date, { day: "numeric", month: "long" })} – {formatTripDate(trip.end_date, { day: "numeric", month: "long", year: "numeric" })}</p>
      <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-primary">
        Ouvrir le carnet <ArrowRight size={16} aria-hidden="true" className="transition group-hover:translate-x-1" />
      </span>
    </Card>
  );
}

function NewTripTile({ onCreate, className = "" }) {
  return (
    <button
      type="button"
      onClick={onCreate}
      className={cn(
        "group flex min-h-[9rem] flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-line-strong bg-surface/60 p-6 text-center transition duration-300 hover:border-primary-border hover:bg-primary-soft",
        className,
      )}
    >
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-glow transition group-hover:scale-105"><Plus size={22} aria-hidden="true" /></span>
      <span className="font-display text-lg font-semibold text-fg">Nouveau voyage</span>
      <span className="text-xs text-muted">Destination, dates, couleur : c'est parti.</span>
    </button>
  );
}

export default function TripsHub({ trips, loading, error, onRetry, onCreate, displayName }) {
  const today = todayISO();
  const sortedTrips = useMemo(() => sortTrips(trips, today), [trips, today]);
  const coordinates = useTripCoordinates(sortedTrips);
  const [filter, setFilter] = useState("all");
  const [hoverId, setHoverId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const activeId = hoverId ?? selectedId;

  const counts = useMemo(() => {
    const result = { all: sortedTrips.length, current: 0, upcoming: 0, past: 0 };
    sortedTrips.forEach((trip) => { result[getTripStatus(trip, today)] += 1; });
    return result;
  }, [sortedTrips, today]);

  const pins = useMemo(() => spreadPins(sortedTrips
    .filter((trip) => coordinates[trip.id])
    .map((trip) => ({
      id: trip.id,
      lat: coordinates[trip.id].lat,
      lng: coordinates[trip.id].lng,
      color: trip.primary_color || DEFAULT_PRIMARY_COLOR,
      title: trip.title,
      destination: trip.destination,
    }))), [sortedTrips, coordinates]);
  const pinById = useMemo(() => new Map(pins.map((pin) => [pin.id, pin])), [pins]);

  const featured = sortedTrips[0] ?? null;
  const featuredPin = featured ? pinById.get(featured.id) : null;
  // Vue initiale : le voyage mis en avant si sa position est déjà en cache, sinon l'Europe.
  const [initialView] = useState(() => (featuredPin ? { lat: featuredPin.lat, lng: featuredPin.lng } : { lat: 34, lng: 6 }));
  const visibleTrips = filter === "all" ? sortedTrips : sortedTrips.filter((trip) => getTripStatus(trip, today) === filter);
  const activeTrip = activeId ? sortedTrips.find((trip) => trip.id === activeId) : null;
  const unlocatedCount = sortedTrips.length - pins.length;
  const destinationsCount = new Set(sortedTrips.map((trip) => trip.destination.trim().toLocaleLowerCase("fr"))).size;

  const focusTrip = useCallback((tripId) => {
    const pin = pinById.get(tripId);
    if (pin) setFocusRequest({ lat: pin.lat, lng: pin.lng, key: `${tripId}:${Date.now()}` });
  }, [pinById]);

  const handleCardActivate = useCallback((trip) => {
    setHoverId(trip.id);
    focusTrip(trip.id);
  }, [focusTrip]);
  const handleCardDeactivate = useCallback((trip) => setHoverId((current) => (current === trip.id ? null : current)), []);
  const handlePinHover = useCallback((id) => setHoverId(id), []);
  const handlePinSelect = useCallback((id) => {
    setSelectedId(id);
    if (id) focusTrip(id);
  }, [focusTrip]);

  const filterItems = FILTERS.map((item) => ({
    ...item,
    label: (
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        {item.label}
        {counts[item.value] > 0 && <span className="rounded-full bg-surface px-1.5 text-[10px] font-bold text-muted">{counts[item.value]}</span>}
      </span>
    ),
  }));

  return (
    <section className="mx-auto max-w-6xl">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary"><Hand size={14} aria-hidden="true" />{displayName ? `Bonjour ${displayName}` : "Bonjour"}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Vos voyages, d'un seul regard.</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Survolez un voyage pour faire pivoter le globe vers sa destination, ou touchez un repère pour le retrouver.</p>
        </div>
        <Button icon={Plus} iconPosition="start" onClick={onCreate} className="shadow-glow">Nouveau voyage</Button>
      </header>

      {error && (
        <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-transparent bg-[var(--color-danger-soft)] p-4 text-sm text-rose-200">
          <span>{error}</span>
          <Button size="sm" variant="secondary" icon={RefreshCw} onClick={onRetry}>Réessayer</Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card variant="hero" padding="none" className="relative overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[min(92%,34rem)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgb(255_250_240/0.95)_0%,rgb(242_232_214/0.55)_48%,transparent_70%)] blur-2xl" />
          <div className="absolute left-5 top-5 z-10 max-w-[70%]">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary"><Globe2 size={14} aria-hidden="true" />Carte de vos voyages</p>
            <p className="mt-1 text-sm text-muted">
              {loading && !trips.length ? "Chargement…" : `${pins.length} repère${pins.length > 1 ? "s" : ""} sur ${destinationsCount} destination${destinationsCount > 1 ? "s" : ""}`}
              {unlocatedCount > 0 && !loading && <span className="block text-xs text-muted/80">{unlocatedCount} en cours de localisation ou introuvable{unlocatedCount > 1 ? "s" : ""}</span>}
            </p>
          </div>
          <TripGlobe
            className="mt-14 h-[21rem] sm:mt-0 sm:h-[28rem] lg:h-[32rem]"
            pins={pins}
            activeId={activeId}
            focusRequest={focusRequest}
            initialView={initialView}
            onHover={handlePinHover}
            onSelect={handlePinSelect}
          />
          {activeTrip ? (
            <div className="theme-scope absolute inset-x-4 bottom-4 z-10 flex items-center gap-3 rounded-2xl border border-line bg-elevated/95 p-3 shadow-soft backdrop-blur sm:inset-x-auto sm:left-5 sm:max-w-sm" style={getTripThemeStyle(activeTrip.primary_color || DEFAULT_PRIMARY_COLOR, "light")}>
              <span aria-hidden="true" className="h-10 w-1.5 shrink-0 rounded-full bg-primary" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-fg">{activeTrip.title}</p>
                <p className="truncate text-xs text-muted">{activeTrip.destination} · {TRIP_STATUS[getTripStatus(activeTrip, today)].label} · {getTripCountdown(activeTrip, today)}</p>
              </div>
              <Button as={Link} to={`/trip/${activeTrip.id}`} size="sm" icon={ArrowRight}>Ouvrir</Button>
            </div>
          ) : (
            <p className="pointer-events-none absolute bottom-4 right-5 z-10 hidden items-center gap-1.5 rounded-full bg-elevated/80 px-3 py-1.5 text-[11px] font-medium text-muted backdrop-blur sm:flex">
              <Compass size={13} aria-hidden="true" />Glissez pour faire tourner le globe
            </p>
          )}
        </Card>

        <div className="grid content-start gap-4">
          {loading && !trips.length ? (
            <LoadingState label="Chargement de vos voyages…" className="grid gap-4">
              <Skeleton className="h-60 rounded-3xl" />
              <Skeleton className="h-32 rounded-3xl" />
            </LoadingState>
          ) : featured ? (
            <FeaturedTrip trip={featured} today={today} />
          ) : (
            <Card variant="hero" padding="lg">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary-soft text-primary"><Plane size={22} aria-hidden="true" /></span>
              <h2 className="mt-4 text-2xl font-semibold text-fg">Votre premier voyage vous attend.</h2>
              <p className="mt-2 text-sm leading-6 text-muted">Créez-le en quelques secondes, ou demandez à l'organisateur de vous envoyer son lien d'invitation.</p>
            </Card>
          )}
          <div className="grid grid-cols-3 gap-3">
            {[["current", counts.current], ["upcoming", counts.upcoming], ["past", counts.past]].map(([status, count]) => (
              <button
                key={status}
                type="button"
                onClick={() => setFilter(status)}
                aria-pressed={filter === status}
                className={cn("ui-card rounded-2xl p-3 text-left transition hover:border-primary-border", filter === status && "border-primary-border bg-primary-soft")}
              >
                <span className="block font-display text-2xl font-semibold text-fg">{count}</span>
                <span className="text-xs text-muted">{TRIP_STATUS[status].label}</span>
              </button>
            ))}
          </div>
          <NewTripTile onCreate={onCreate} />
        </div>
      </div>

      <div className="mb-4 mt-10 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold text-fg">Tous vos voyages</h2>
        <Tabs items={filterItems} value={filter} onChange={setFilter} label="Filtrer les voyages" className="w-full overflow-x-auto sm:w-auto" />
      </div>

      {loading && !trips.length ? (
        <LoadingState label="Chargement de vos voyages…" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((index) => <Skeleton key={index} className="h-72 rounded-3xl" />)}
        </LoadingState>
      ) : !sortedTrips.length && !error ? (
        <EmptyState
          icon={Plane}
          title="Aucun voyage pour le moment"
          description="Créez votre prochain voyage ou demandez à un organisateur de vous inviter. HeyHans garde tout à portée de main."
          action={<Button icon={Plus} iconPosition="start" onClick={onCreate}>Créer un voyage</Button>}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleTrips.map((trip) => (
            <TripHubCard
              key={trip.id}
              trip={trip}
              today={today}
              active={trip.id === activeId}
              onActivate={handleCardActivate}
              onDeactivate={handleCardDeactivate}
            />
          ))}
          {!visibleTrips.length && (
            <p className="rounded-3xl border border-dashed border-line-strong p-6 text-sm text-muted sm:col-span-2 xl:col-span-3">
              Aucun voyage « {TRIP_STATUS[filter]?.label.toLocaleLowerCase("fr")} » pour l'instant.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
