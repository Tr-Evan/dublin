import { Circle, ListChecks } from "lucide-react";
import BentoTile from "./BentoTile";

export default function ChecklistTile({ tripId, items, loading, error }) {
  const done = items.filter((item) => item.is_done).length;
  const percent = items.length ? Math.round((done / items.length) * 100) : 0;
  const todo = items.filter((item) => !item.is_done);

  return (
    <BentoTile icon={ListChecks} eyebrow="Préparatifs" title="Checklist" to={`/trip/${tripId}/checklist`} linkLabel="Ouvrir la checklist" loading={loading && !items.length} error={error}>
      {items.length ? (
        <>
          <p className="flex items-baseline justify-between gap-2">
            <span className="text-3xl font-semibold tabular-nums text-fg">{percent} %</span>
            <span className="text-xs text-muted">{done} sur {items.length}</span>
          </p>
          <div role="progressbar" aria-label="Avancement de la checklist" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-2 h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${percent}%` }} />
          </div>
          {todo.length ? (
            <ul className="mt-4 space-y-2">
              {todo.slice(0, 3).map((item) => (
                <li key={item.id} className="flex items-center gap-2 text-sm text-slate-300"><Circle size={13} aria-hidden="true" className="shrink-0 text-muted" /><span className="truncate">{item.title}</span></li>
              ))}
            </ul>
          ) : <p className="mt-4 text-sm font-semibold text-primary">Tout est prêt !</p>}
        </>
      ) : !error && <p className="text-sm leading-6 text-muted">La liste des essentiels est encore vide.</p>}
    </BentoTile>
  );
}
