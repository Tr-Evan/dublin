import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import cn from "../ui/cn";

/*
 * La fonction de génération ne signale pas son avancement : les étapes suivent le temps écoulé
 * (instant en secondes où chacune démarre) et la dernière reste en cours jusqu'à la réponse.
 */
const STEP_STARTS = [0, 8, 24];

function stepAt(startedAt) {
  const elapsed = (Date.now() - startedAt) / 1000;
  return STEP_STARTS.filter((start) => elapsed >= start).length - 1;
}

function Compass() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="h-14 w-14 shrink-0 text-primary">
      <circle cx="32" cy="32" r="29" fill="var(--color-elevated)" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="3" strokeDasharray="1 11" />
      <g className="concierge-needle">
        <path d="M32 11 L37 32 L27 32 Z" fill="currentColor" />
        <path d="M32 53 L27 32 L37 32 Z" fill="currentColor" fillOpacity="0.28" />
      </g>
      <circle cx="32" cy="32" r="2.5" fill="var(--color-elevated)" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** Attente vivante pendant la génération : boussole et itinéraire en trois étapes. */
export default function ConciergeProgress({ startedAt, anchor, renewing = false, className = "" }) {
  const [step, setStep] = useState(() => stepAt(startedAt));

  useEffect(() => {
    setStep(stepAt(startedAt));
    const timer = window.setInterval(() => setStep(stepAt(startedAt)), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const steps = [`Repérage autour de ${anchor}`, "Sélection des adresses", "Calcul des trajets"];

  return (
    <div role="status" aria-live="polite" className={cn("overflow-hidden rounded-3xl border border-primary-border bg-primary-soft p-4 sm:p-5", className)}>
      <div className="flex items-center gap-4">
        <Compass />
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold leading-snug text-fg">{renewing ? "Hans renouvelle vos adresses" : "Hans prépare vos adresses"}</p>
          <p className="mt-1 text-xs leading-5 text-muted">En général 20 à 60 secondes. Vous pouvez continuer à naviguer.</p>
        </div>
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {steps.map((label, index) => {
          const done = index < step;
          const active = index === step;
          return (
            <li key={label} aria-current={active ? "step" : undefined} className="flex min-w-0 items-center gap-3 sm:flex-col sm:items-stretch sm:gap-2">
              <span className="flex items-center gap-2">
                <span className="relative grid h-6 w-6 shrink-0 place-items-center">
                  {active && <span aria-hidden="true" className="concierge-pulse absolute inset-0 rounded-full bg-primary" />}
                  <span className={cn("relative grid h-6 w-6 place-items-center rounded-full border text-[11px] font-bold transition-colors duration-500", done || active ? "border-primary bg-primary text-primary-foreground" : "border-line-strong bg-elevated text-muted")}>
                    {done ? <Check size={13} aria-hidden="true" /> : index + 1}
                  </span>
                </span>
                {/* Tronçon d'itinéraire vers l'étape suivante. */}
                <span aria-hidden="true" className="hidden h-px flex-1 overflow-hidden bg-line-strong sm:block">
                  <span className={cn("block h-full origin-left bg-primary transition-transform duration-700", done ? "scale-x-100" : "scale-x-0")} />
                </span>
              </span>
              <span className={cn("text-xs font-semibold leading-5 transition-opacity duration-500", active ? "text-fg" : done ? "text-fg opacity-70" : "text-muted opacity-60")}>{label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
