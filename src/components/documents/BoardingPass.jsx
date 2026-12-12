import { CircleDashed, CheckCircle2, CloudOff, PlaneLanding, PlaneTakeoff } from "lucide-react";
import Badge from "../ui/Badge";
import Card from "../ui/Card";
import { useTrip } from "../../contexts/TripContext";

/**
 * Billet aller ou retour façon carte d'embarquement. `document` est le billet enregistré (ou `null`),
 * `offline` indique qu'une copie est présente sur cet appareil.
 */
export default function BoardingPass({ slot, document, offline, children }) {
  const { trip } = useTrip();
  const outbound = slot.key.startsWith("outbound-");
  const Icon = outbound ? PlaneTakeoff : PlaneLanding;
  const date = outbound ? trip?.startDate : trip?.endDate;
  const passenger = slot.title.split(" · ")[1];
  const status = !document
    ? { tone: "neutral", icon: CircleDashed, label: "Billet à ajouter" }
    : offline
      ? { tone: "success", icon: CheckCircle2, label: "Disponible hors ligne" }
      : { tone: "amber", icon: CloudOff, label: "En ligne seulement" };

  return (
    <Card as="article" padding="none" className="flex flex-col overflow-hidden" aria-label={slot.title}>
      <div className="flex items-center justify-between gap-3 bg-primary-soft px-5 py-3">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary"><Icon size={16} aria-hidden="true" />{outbound ? "Aller" : "Retour"}</p>
        <Badge tone={status.tone} icon={status.icon} className="px-2.5 py-1">{status.label}</Badge>
      </div>
      <div className="px-5 py-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">{outbound ? "Vers" : "Depuis"}</p>
        <p className="truncate font-display text-2xl font-semibold text-fg">{trip?.destination}</p>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Passager</dt><dd className="truncate font-semibold text-fg">{passenger}</dd></div>
          <div><dt className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Date</dt><dd className="font-semibold text-fg">{date ? new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—"}</dd></div>
        </dl>
      </div>
      {/* Ligne de découpe du billet. */}
      <div aria-hidden="true" className="relative border-t-2 border-dashed border-line-strong">
        <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full border border-line bg-canvas" />
        <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full border border-line bg-canvas" />
      </div>
      <div className="mt-auto space-y-3 px-5 py-4">{children}</div>
    </Card>
  );
}
