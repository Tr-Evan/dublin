import { useMemo } from "react";
import { CalendarDays, Check, Clock3, MapPin } from "lucide-react";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import SectionHeading from "../ui/SectionHeading";
import cn from "../ui/cn";

/** Activités planifiées, groupées par jour. `onToggle` n'est fourni qu'aux contributeurs. */
export default function Programme({ schedule, loading, error, busy, onToggle }) {
  const days = useMemo(() => {
    const byDate = new Map();
    schedule.filter((activity) => activity.visit_date).forEach((activity) => {
      byDate.set(activity.visit_date, [...(byDate.get(activity.visit_date) ?? []), activity]);
    });
    return [...byDate].sort(([first], [second]) => first.localeCompare(second));
  }, [schedule]);

  return (
    <section id="programme" aria-label="Programme" className="scroll-mt-24">
      <SectionHeading eyebrow="Jour par jour" title="Le programme" description={onToggle ? "Planifiez une adresse depuis sa fiche, puis cochez-la une fois faite." : "Les activités prévues par les voyageurs."} />
      {error && <p role="alert" className="mb-4 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}
      {!days.length && !error && <EmptyState icon={CalendarDays} title={loading ? "Chargement du programme…" : "Rien de planifié pour le moment."} description={loading ? undefined : "Les activités datées apparaîtront ici."} />}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {days.map(([date, activities]) => (
          <Card key={date}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold capitalize text-fg"><CalendarDays size={16} aria-hidden="true" className="text-mint" />{new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</h3>
            <ul className="space-y-2">
              {activities.map((activity) => {
                const place = Array.isArray(activity.places) ? activity.places[0] : activity.places;
                if (!place) return null;
                const marker = <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg border", activity.visited ? "border-primary-border bg-primary-soft text-primary" : "border-line text-muted")}>{activity.visited ? <Check size={15} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />}</span>;
                return (
                  <li key={activity.id} className="flex items-start gap-3 rounded-2xl bg-surface p-3">
                    {onToggle
                      ? <button type="button" disabled={busy === activity.place_id} aria-pressed={activity.visited} aria-label={`${activity.visited ? "Marquer comme non visité" : "Marquer comme visité"} : ${place.name}`} onClick={() => onToggle(activity)} className="rounded-lg disabled:opacity-50">{marker}</button>
                      : marker}
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-sm font-semibold", activity.visited ? "text-muted line-through" : "text-fg")}>{place.name}</span>
                      {place.address && <span className="mt-0.5 flex items-start gap-1 text-xs text-muted"><MapPin size={12} aria-hidden="true" className="mt-0.5 shrink-0" />{place.address}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
    </section>
  );
}
