import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { MapPin, Plus } from "lucide-react";
import { useTrip } from "../../contexts/TripContext";
import usePlaceActions from "../../hooks/usePlaceActions";
import usePlaceDistances from "../../hooks/usePlaceDistances";
import usePlaces from "../../hooks/usePlaces";
import useSchedule from "../../hooks/useSchedule";
import { canContribute } from "../../utils/roles";
import Alert from "../ui/Alert";
import BackToExplore from "../ui/BackToExplore";
import Button from "../ui/Button";
import EmptyState from "../ui/EmptyState";
import PlaceCard from "../ui/PlaceCard";
import Skeleton, { LoadingState } from "../ui/Skeleton";
import PlaceControls from "./PlaceControls";
import PlaceEditorDrawer from "./PlaceEditorDrawer";

/** Liste d'adresses d'une rubrique, avec ajout, édition et planification pour les contributeurs. */
export default function PlaceCollection({ kind, heading, loadingLabel, emptyLabel, footnote, gridClass = "md:grid-cols-2 xl:grid-cols-3" }) {
  const { role } = useTrip();
  const canWrite = canContribute(role);
  const { places, loading, error, refresh } = usePlaces(kind);
  const { schedule, refresh: refreshSchedule } = useSchedule();
  const actions = usePlaceActions({ refreshPlaces: refresh, refreshSchedule });
  const { proximity, coordinates, hotel } = usePlaceDistances(places);
  const scheduleByPlace = useMemo(() => new Map(schedule.map((item) => [item.place_id, item])), [schedule]);
  // null : tiroir fermé · { place: null } : ajout · { place } : modification.
  const [editor, setEditor] = useState(null);
  const addButton = <Button icon={Plus} onClick={() => setEditor({ place: null })}>Ajouter une adresse</Button>;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackToExplore />
        {canWrite && addButton}
      </div>
      {heading}
      {(error || actions.error) && <Alert tone="error">{actions.error || error}</Alert>}
      {loading && !places.length && (
        <LoadingState label={loadingLabel} className={`grid gap-4 ${gridClass}`}>
          <Skeleton className="h-72 rounded-3xl" /><Skeleton className="h-72 rounded-3xl" />
        </LoadingState>
      )}
      {!loading && !places.length && !error && <EmptyState icon={MapPin} title={emptyLabel} description={canWrite ? "Ajoutez la première adresse de ce voyage." : "Les voyageurs n'ont encore rien ajouté ici."} action={canWrite ? addButton : null} />}
      <div className={`grid gap-4 ${gridClass}`}>
        {places.map((place, index) => (
          <motion.div key={place.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.05, 0.3) }} className="flex flex-col gap-2">
            <div className="flex-1"><PlaceCard place={place} proximity={proximity.get(place.id)} hotel={hotel} point={coordinates.get(place.id)} /></div>
            <PlaceControls place={place} activity={scheduleByPlace.get(place.id)} actions={actions} canWrite={canWrite} onEdit={() => setEditor({ place })} />
          </motion.div>
        ))}
      </div>
      {footnote && places.length > 0 && <p className="text-xs leading-5 text-muted">{footnote}</p>}
      {canWrite && <PlaceEditorDrawer
        open={Boolean(editor)}
        place={editor?.place ?? null}
        kind={kind}
        onSave={(values, images, nextKind) => actions.save(values, images, nextKind, editor?.place)}
        onClose={() => setEditor(null)}
      />}
    </div>
  );
}
