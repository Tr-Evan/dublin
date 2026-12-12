import { BookHeart, Camera } from "lucide-react";
import BentoTile from "./BentoTile";

export default function MemoryTile({ tripId, update, loading, error }) {
  return (
    <BentoTile icon={BookHeart} eyebrow="Carnet & Proches" title="Dernier souvenir" to={`/trip/${tripId}/family`} linkLabel="Ouvrir le journal de bord" loading={loading && !update} error={error}>
      {update ? (
        <article>
          {update.photoUrl
            ? <img src={update.photoUrl} alt={`Souvenir : ${update.title}`} loading="lazy" className="mb-3 h-36 w-full rounded-2xl object-cover" />
            : <span aria-hidden="true" className="mb-3 grid h-20 w-full place-items-center rounded-2xl bg-surface text-muted"><Camera size={22} /></span>}
          <h3 className="truncate text-sm font-semibold text-fg">{update.title}</h3>
          <p className="mt-0.5 text-xs text-muted">
            {new Date(`${update.travel_date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} · {update.travel_time.slice(0, 5)}
          </p>
          {update.description && <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-300">{update.description}</p>}
        </article>
      ) : !error && <p className="text-sm leading-6 text-muted">Les premières nouvelles du voyage apparaîtront ici.</p>}
    </BentoTile>
  );
}
