import { CalendarDays, Check, Pencil, Trash2 } from "lucide-react";
import { useTrip } from "../../contexts/TripContext";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";

export function formatVisitDate(date) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
}

/** Planification et gestion d'une adresse (`canWrite`), ou simple date prévue en lecture seule. */
export default function PlaceControls({ place, activity, actions, canWrite, onEdit }) {
  const { trip } = useTrip();
  const busy = actions.busy === place.id;

  if (!canWrite) {
    if (!activity?.visit_date) return null;
    return <Badge tone={activity.visited ? "success" : "neutral"} icon={activity.visited ? Check : CalendarDays} className="self-start capitalize">{formatVisitDate(activity.visit_date)}{activity.visited ? " · visité" : ""}</Badge>;
  }

  return (
    <Card variant="sand" padding="none" className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-9 [@media(pointer:coarse)]:min-h-10 min-w-0 flex-[1_1_14rem] items-center gap-2 rounded-xl border border-line bg-elevated px-3 text-xs text-slate-300">
          <CalendarDays size={15} aria-hidden="true" className="shrink-0 text-mint" />
          <span className="whitespace-nowrap">Planifier</span>
          <input type="date" min={trip.startDate} max={trip.endDate} value={activity?.visit_date ?? ""} disabled={busy} onChange={(event) => void actions.updateDate(place.id, event.target.value)} className="min-w-0 flex-1 bg-transparent text-xs text-fg outline-none" aria-label={`Planifier ${place.name}`} />
        </label>
        {activity && <Button type="button" size="sm" variant={activity.visited ? "soft" : "secondary"} icon={Check} iconPosition="start" disabled={busy} aria-pressed={activity.visited} onClick={() => void actions.toggleVisited(activity)}>{activity.visited ? "Visité" : "Marquer visité"}</Button>}
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="secondary" icon={Pencil} iconPosition="start" className="flex-1" disabled={busy} onClick={onEdit}>Modifier</Button>
        <Button type="button" size="sm" variant="ghost" icon={Trash2} iconPosition="start" disabled={busy} onClick={() => void actions.remove(place, place.kind)}>Supprimer</Button>
      </div>
    </Card>
  );
}
