import { BedDouble, CalendarDays, CheckCircle2, Clock3, LoaderCircle, Sparkles } from "lucide-react";
import { useTrip } from "../../contexts/TripContext";
import useTripPlanGeneration from "../../hooks/useTripPlanGeneration";
import { formatTripDate, todayISO } from "../../utils/tripStatus";
import cn from "../ui/cn";

function stageDates(stage) {
  if (!stage.startDate || !stage.endDate) return "Dates à préciser";
  const short = { day: "numeric", month: "short" };
  return stage.startDate === stage.endDate
    ? formatTripDate(stage.startDate, short)
    : `${formatTripDate(stage.startDate, short)} – ${formatTripDate(stage.endDate, short)}`;
}

function StagePill({ stage, active, today, stats, onSelect }) {
  const { tripId } = useTrip();
  const { job } = useTripPlanGeneration(tripId, stage.id);
  const current = Boolean(stage.startDate && stage.endDate && stage.startDate <= today && today <= stage.endDate);
  const total = stats?.total ?? 0;
  const suggestions = stats?.suggestions ?? 0;
  const status = job?.status === "running"
    ? { icon: LoaderCircle, label: "Recherche en cours…", spin: true, tone: "text-primary" }
    : job?.status === "queued"
      ? { icon: Clock3, label: "En attente", tone: "text-muted" }
      : suggestions > 0
        ? { icon: CheckCircle2, label: `${total} adresse${total > 1 ? "s" : ""}`, tone: "text-primary" }
        : { icon: Sparkles, label: total > 0 ? `${total} adresse${total > 1 ? "s" : ""} · suggestions à générer` : "Suggestions à générer", tone: "text-[color:var(--color-warning-text)]" };
  const StatusIcon = status.icon;

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect(stage.id)}
      className={cn(
        "flex w-60 shrink-0 snap-start flex-col gap-1.5 rounded-2xl border p-3 text-left transition duration-200 active:scale-[0.99] sm:w-64",
        active ? "border-primary bg-primary-soft shadow-soft-sm" : "border-line bg-elevated hover:border-line-strong",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold", active ? "bg-primary text-primary-foreground" : "bg-surface text-muted")}>{stage.index + 1}</span>
        <span className={cn("min-w-0 flex-1 truncate text-sm font-semibold", active ? "text-primary" : "text-fg")}>{stage.title || stage.city}</span>
        {current && <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-primary-foreground">En cours</span>}
      </span>
      <span className="flex items-center gap-1.5 text-xs text-muted"><CalendarDays size={13} aria-hidden="true" className="shrink-0" />{stageDates(stage)}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
        <BedDouble size={13} aria-hidden="true" className="shrink-0" />
        <span className="truncate">{stage.hasAccommodation ? stage.accommodationName || stage.accommodationAddress : "Hébergement à préciser"}</span>
      </span>
      <span className={cn("flex items-center gap-1.5 text-[11px] font-semibold", status.tone)}>
        <StatusIcon size={13} aria-hidden="true" className={cn("shrink-0", status.spin && "animate-spin")} />
        {status.label}
      </span>
    </button>
  );
}

/**
 * Sélecteur des étapes d'un road trip (ordre chronologique) : ville, dates, hébergement et état
 * des suggestions de chaque étape. `stats` : `Map<stageId, { total, suggestions }>`.
 */
export default function StageSelector({ stages, value, onChange, stats, className = "" }) {
  const today = todayISO();
  return (
    <nav aria-label="Étapes du voyage" className={cn("-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1", className)}>
      {stages.map((stage) => (
        <StagePill key={stage.id ?? stage.index} stage={stage} active={stage.id === value} today={today} stats={stats.get(stage.id)} onSelect={onChange} />
      ))}
    </nav>
  );
}
