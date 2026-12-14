import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { SlidersHorizontal } from "lucide-react";
import { useAdminAuth } from "../auth/AdminAuth";
import BudgetTile from "../components/home/dashboard/BudgetTile";
import ChecklistTile from "../components/home/dashboard/ChecklistTile";
import CountdownTile from "../components/home/dashboard/CountdownTile";
import CustomizeDrawer from "../components/home/dashboard/CustomizeDrawer";
import HeroTile from "../components/home/dashboard/HeroTile";
import HotelTile from "../components/home/dashboard/HotelTile";
import InstallCard from "../components/home/dashboard/InstallCard";
import MemoryTile from "../components/home/dashboard/MemoryTile";
import ProgrammeTile from "../components/home/dashboard/ProgrammeTile";
import RecommendationsTile from "../components/home/dashboard/RecommendationsTile";
import TripPlanStatus from "../components/trips/TripPlanGenerator";
import { fillRows, layoutLargeGrid, WIDGET_IDS, WIDGETS } from "../components/home/dashboard/widgets";
import Button from "../components/ui/Button";
import cn from "../components/ui/cn";
import EmptyState from "../components/ui/EmptyState";
import WeatherWidget from "../components/weather/WeatherWidget";
import { useTrip } from "../contexts/TripContext";
import useChecklist from "../hooks/useChecklist";
import useHomeLayout from "../hooks/useHomeLayout";
import useLatestMemory from "../hooks/useLatestMemory";
import useNow from "../hooks/useNow";
import useSchedule from "../hooks/useSchedule";
import useTripStages from "../hooks/useTripStages";
import useTripWeather from "../hooks/useTripWeather";
import { getTripStatus, todayISO } from "../utils/tripStatus";

export default function Home() {
  const { trip, tripId, role } = useTrip();
  const { session } = useAdminAuth();
  const userId = session?.user?.id;
  const today = todayISO(new Date(useNow(60_000)));
  const status = getTripStatus(trip, today);

  const weather = useTripWeather();
  const programme = useSchedule();
  const checklist = useChecklist();
  const memory = useLatestMemory();
  const layout = useHomeLayout(userId, tripId, WIDGET_IDS);
  const [customizing, setCustomizing] = useState(false);

  const available = layout.order
    .map((id) => WIDGETS.find((widget) => widget.id === id))
    .filter((widget) => widget.visible(role));
  const shown = available.filter((widget) => !layout.hidden.includes(widget.id));
  // Le compte à rebours est un bandeau pleine largeur : les blocs avant et après lui sont
  // répartis séparément pour qu'aucune case ne reste vide, quel que soit l'ordre choisi.
  const countdownIndex = shown.findIndex((widget) => widget.id === "countdown");
  const segments = countdownIndex < 0 ? [shown] : [shown.slice(0, countdownIndex), shown.slice(countdownIndex + 1)];
  const mediumSpans = { countdown: 2 };
  const large = { spans: { countdown: 6 }, tall: new Set() };
  for (const segment of segments.filter((list) => list.length)) {
    Object.assign(mediumSpans, fillRows(segment, "md", 2));
    const layoutSegment = layoutLargeGrid(segment);
    Object.assign(large.spans, layoutSegment.spans);
    layoutSegment.tall.forEach((id) => large.tall.add(id));
  }
  // Road trip : l'hébergement affiché est celui de l'étape en cours (sinon la première), avec ses dates.
  const { stages, activeStage, isMultiStage } = useTripStages();
  const stay = useMemo(() => (isMultiStage && activeStage ? {
    ...trip,
    destination: activeStage.destination || trip.destination,
    destinationPlace: activeStage.index === 0 ? trip.destinationPlace : null,
    destination_lat: activeStage.destinationLat ?? (activeStage.index === 0 ? trip.destination_lat : null),
    destination_lng: activeStage.destinationLng ?? (activeStage.index === 0 ? trip.destination_lng : null),
    hasAccommodation: activeStage.hasAccommodation,
    accommodationName: activeStage.accommodationName,
    accommodationAddress: activeStage.accommodationAddress,
    accommodationLat: activeStage.accommodationLat,
    accommodationLng: activeStage.accommodationLng,
    start_date: activeStage.startDate || trip.start_date,
    end_date: activeStage.endDate || trip.end_date,
  } : trip), [trip, isMultiStage, activeStage]);
  const stageCaption = isMultiStage && activeStage ? `Étape ${activeStage.index + 1} sur ${stages.length} · ${activeStage.city}` : "";
  const hasHotel = stay.hasAccommodation && Boolean(stay.accommodationName || stay.accommodationAddress);
  // Sans hébergement, seul l'organisateur peut en ajouter un : les autres ont le Hero en pleine largeur.
  const showHotel = hasHotel || role === "admin";

  const renderWidget = {
    countdown: () => <CountdownTile trip={trip} timeZone={weather.weather?.timezone} memoryCount={memory.count} visitedCount={programme.schedule.filter((activity) => activity.visited).length} />,
    weather: () => <WeatherWidget destination={trip.destination} {...weather} />,
    programme: () => <ProgrammeTile tripId={tripId} today={today} status={status} schedule={programme.schedule} loading={programme.loading} error={programme.error} />,
    checklist: () => <ChecklistTile tripId={tripId} items={checklist.items} loading={checklist.loading} error={checklist.error} />,
    budget: () => <BudgetTile tripId={tripId} userId={userId} />,
    memory: () => <MemoryTile tripId={tripId} update={memory.update} loading={memory.loading} error={memory.error} />,
    recommendations: () => (
      <RecommendationsTile
        trip={stay}
        stage={isMultiStage ? activeStage : null}
        today={today}
        schedule={programme.schedule}
        refreshSchedule={programme.refresh}
      />
    ),
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 pb-10">
      {/* Duo d'ouverture : Hero et hébergement couvrent toute la largeur (7/5 puis 8/4 sur grand écran). */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6">
        <div className={cn("min-w-0", showHotel ? "lg:col-span-7 xl:col-span-8" : "lg:col-span-12")}>
          <HeroTile trip={trip} role={role} status={status} />
        </div>
        {showHotel && (
          <div className="min-w-0 lg:col-span-5 xl:col-span-4">
            <HotelTile trip={stay} hasHotel={hasHotel} stageCaption={stageCaption} />
          </div>
        )}
      </div>
      <TripPlanStatus retryable={!shown.some((widget) => widget.id === "recommendations")} />

      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" icon={SlidersHorizontal} iconPosition="start" aria-haspopup="dialog" onClick={() => setCustomizing(true)}>
          Personnaliser l'accueil
        </Button>
      </div>

      {shown.length ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6 lg:gap-6">
          {shown.map((widget) => (
            <motion.div
              key={widget.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className={cn("min-w-0 md:[grid-column:span_var(--span-md)] lg:[grid-column:span_var(--span-lg)]", large.tall.has(widget.id) && "lg:row-span-2")}
              style={{ "--span-md": mediumSpans[widget.id], "--span-lg": large.spans[widget.id] }}
            >
              {renderWidget[widget.id]()}
            </motion.div>
          ))}
        </div>
      ) : (
        <EmptyState icon={SlidersHorizontal} title="Tous les blocs sont masqués." description="Utilisez « Personnaliser l'accueil » pour les réafficher." />
      )}

      <InstallCard />

      <CustomizeDrawer
        open={customizing}
        onClose={() => setCustomizing(false)}
        widgets={available}
        hidden={layout.hidden}
        onMove={(id, offset) => layout.move(id, offset, available.map((widget) => widget.id))}
        onToggle={layout.toggle}
        onReset={layout.reset}
      />
    </div>
  );
}
