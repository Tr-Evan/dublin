import { CalendarDays, Check, Clock3 } from "lucide-react";
import { Link } from "react-router-dom";
import cn from "../../ui/cn";
import BentoTile from "./BentoTile";

const MAX_ITEMS = 5;

const getPlace = (activity) => (Array.isArray(activity.places) ? activity.places[0] : activity.places);

/** Programme du jour, sinon les prochaines étapes datées, sinon le bilan. */
export default function ProgrammeTile({ tripId, today, status, schedule, loading, error }) {
  const planned = schedule.filter((activity) => activity.visit_date && getPlace(activity));
  const todays = planned.filter((activity) => activity.visit_date === today);
  const nextDate = planned.find((activity) => activity.visit_date > today)?.visit_date;
  const activities = todays.length ? todays : planned.filter((activity) => activity.visit_date === nextDate);
  const past = status === "past";
  const title = past ? "Le programme réalisé" : todays.length ? "Programme du jour" : "Prochaines étapes";
  const to = `/trip/${tripId}/explorer`;

  return (
    <BentoTile icon={CalendarDays} eyebrow="Programme" title={title} to={to} linkLabel="Voir tout le programme" loading={loading && !schedule.length} error={error}>
      {past ? (
        <p className="text-sm leading-6 text-muted">
          {planned.length
            ? `${planned.filter((activity) => activity.visited).length} étape(s) réalisée(s) sur ${planned.length} au programme.`
            : "Aucune étape n'avait été planifiée."}
        </p>
      ) : activities.length ? (
        <>
          {!todays.length && (
            <p className="mb-2 text-xs font-semibold capitalize text-primary">
              {new Date(`${nextDate}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
            </p>
          )}
          <ul className="space-y-2">
            {activities.slice(0, MAX_ITEMS).map((activity) => {
              const place = getPlace(activity);
              return (
                <li key={activity.id} className="flex items-start gap-3 rounded-2xl bg-surface p-3">
                  <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg border", activity.visited ? "border-primary-border bg-primary-soft text-primary" : "border-line text-muted")}>
                    {activity.visited ? <Check size={15} aria-label="Fait" /> : <Clock3 size={14} aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm font-semibold", activity.visited ? "text-muted line-through" : "text-fg")}>{place.name}</span>
                    {place.address && <span className="block truncate text-xs text-muted">{place.address}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {activities.length > MAX_ITEMS && <p className="mt-2 text-xs text-muted">+ {activities.length - MAX_ITEMS} autre(s) étape(s)</p>}
        </>
      ) : !error && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong p-6 text-center">
          <p className="text-sm leading-6 text-muted">Rien de planifié pour la suite.</p>
          <Link to={to} className="text-sm font-semibold text-primary">Explorer les adresses</Link>
        </div>
      )}
    </BentoTile>
  );
}
