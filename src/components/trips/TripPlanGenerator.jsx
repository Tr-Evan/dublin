import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, CheckCircle2, RefreshCw, Sparkles, TriangleAlert, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useTrip } from "../../contexts/TripContext";
import useTripPlanGeneration from "../../hooks/useTripPlanGeneration";
import { canContribute } from "../../utils/roles";
import Button from "../ui/Button";
import cn from "../ui/cn";

function anchorLabel(trip) {
  return trip?.hasAccommodation && (trip.accommodationName || trip.accommodationAddress) ? "l'hébergement" : "la destination";
}

/**
 * Bouton de génération : organisateur et voyageurs uniquement.
 * Sans suggestion : « Générer autour de l'hébergement » ; avec suggestions (`hasSuggestions`) :
 * « Régénérer les suggestions », qui remplace les suggestions automatiques ni programmées ni annotées.
 */
export function GeneratePlacesButton({ hasSuggestions = false, refreshLabel = false, size = "md", variant = "secondary", className = "" }) {
  const { trip, tripId, role } = useTrip();
  const { running, start } = useTripPlanGeneration(tripId);
  if (!canContribute(role)) return null;
  const regenerate = hasSuggestions || refreshLabel;
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      icon={regenerate ? RefreshCw : Sparkles}
      iconPosition="start"
      loading={running}
      className={className}
      title={regenerate ? "Remplace les suggestions que vous n'avez ni mises au programme ni annotées" : undefined}
      onClick={() => void start(regenerate ? { force: true } : {})}
    >
      {running ? "Recherche en cours…" : regenerate ? "Renouveler les suggestions" : `Trouver des idées autour de ${anchorLabel(trip)}`}
    </Button>
  );
}

// Codes dont le message d'origine est technique : il part dans la console, pas à l'écran.
const SETUP_ERRORS = ["SCHEMA_OUTDATED", "PLACES_INSERT_FAILED"];

function errorHint(job) {
  if (SETUP_ERRORS.includes(job.errorCode)) return "Les suggestions ne sont pas encore prêtes pour ce voyage. Signalez-le à la personne qui gère HeyHans.";
  if (job.errorCode === "COOLDOWN") return "Patientez une minute avant de relancer une recherche.";
  return null;
}

function summary(result) {
  const parts = [];
  if (result.inserted > 0) parts.push(`${result.inserted} lieu${result.inserted > 1 ? "x" : ""} ajouté${result.inserted > 1 ? "s" : ""} autour de ${result.anchor === "accommodation" ? "l'hébergement" : "la destination"}${result.source === "gemini" ? " (proposés par Hans, à vérifier)" : ""}`);
  else parts.push("Aucun nouveau lieu ajouté");
  if (result.removed > 0) parts.push(`${result.removed} ancienne${result.removed > 1 ? "s" : ""} suggestion${result.removed > 1 ? "s" : ""} remplacée${result.removed > 1 ? "s" : ""}`);
  if (result.visualsUpdated) parts.push("visuels du voyage mis à jour");
  return `${parts.join(" · ")}.`;
}

/**
 * Indicateur de la génération automatique (lieux, photos, trajets) du voyage courant.
 * Visible pendant la recherche, puis jusqu'à sa fermeture ; recharge les visuels du voyage à la fin.
 */
export default function TripPlanStatus({ hasSuggestions = false, className = "" }) {
  const { trip, tripId, role, refresh } = useTrip();
  const { job, running, start, dismiss } = useTripPlanGeneration(tripId);
  const reduceMotion = useReducedMotion();
  const { pathname } = useLocation();
  const handledJob = useRef(null);

  useEffect(() => {
    if (job?.status !== "done" || handledJob.current === job.finishedAt) return;
    handledJob.current = job.finishedAt;
    // Visuels ou coordonnées (hébergement géocodé) : le voyage est rechargé pour centrer la carte.
    if (job.result?.visualsUpdated || job.result?.coordinatesUpdated) void refresh({ silent: true });
  }, [job, refresh]);

  useEffect(() => {
    if (SETUP_ERRORS.includes(job?.errorCode)) console.warn("Suggestions indisponibles : appliquer supabase/add_trip_auto_plan.sql.", job.errorCode, job.error);
  }, [job?.errorCode, job?.error]);

  if (!job) return null;
  const explorePath = `/trip/${tripId}/explorer`;
  const onExplore = pathname.startsWith(explorePath);

  if (running) {
    return (
      <div role="status" aria-live="polite" className={cn("overflow-hidden rounded-2xl border border-primary-border bg-primary-soft p-4", className)}>
        <p className="flex items-center gap-2 text-sm font-semibold text-fg"><Sparkles size={16} aria-hidden="true" className="shrink-0 text-primary" />{job.options?.force ? "Hans renouvelle les suggestions" : "Hans repère de belles adresses"} autour de {anchorLabel(trip)}…</p>
        <p className="mt-1 text-xs leading-5 text-muted">Adresses, photos, prix indicatifs et temps de trajet · en général 20 à 60 secondes. Vous pouvez continuer à naviguer.</p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
          {reduceMotion
            ? <span className="block h-full w-1/3 animate-pulse rounded-full bg-primary" />
            : <motion.span className="block h-full w-1/3 rounded-full bg-primary" initial={{ x: "-100%" }} animate={{ x: "300%" }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }} />}
        </div>
      </div>
    );
  }

  const failed = job.status === "error";
  // Réponse « ok » sans aucun lieu : signalé comme avertissement, avec la cause (warnings).
  const empty = !failed && !(job.result?.inserted > 0) && !(job.result?.removed > 0);
  const warnings = job.result?.warnings ?? [];
  const hint = failed ? errorHint(job) : null;
  const canRegenerate = canContribute(role) && (hasSuggestions || job.result?.inserted > 0);
  return (
    <div role={failed || empty ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-2xl border p-4 text-sm leading-6", failed ? "border-transparent bg-[var(--color-danger-soft)] text-rose-200" : empty ? "border-transparent bg-[var(--color-warning-soft)] text-[color:var(--color-warning-text)]" : "border-line bg-surface text-slate-300", className)}>
      {failed || empty ? <TriangleAlert size={18} aria-hidden="true" className="mt-0.5 shrink-0" /> : <CheckCircle2 size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />}
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-fg">{failed ? "La recherche de suggestions n'a pas abouti." : summary(job.result)}</p>
        {empty && !warnings.length && <p className="mt-0.5 text-xs">Rien trouvé cette fois : vérifiez la destination et l'adresse de l'hébergement, puis réessayez.</p>}
        {failed && !SETUP_ERRORS.includes(job.errorCode) && <p className="mt-0.5 break-words">{job.error}</p>}
        {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
        {!failed && !job.result?.usedAi && job.result?.inserted > 0 && <p className="mt-0.5 text-xs text-muted">Sélection simplifiée cette fois : les descriptions et les prix restent sommaires.</p>}
        {warnings.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        <div className="mt-2 flex flex-wrap gap-2">
          {!failed && !onExplore && job.result?.inserted > 0 && <Button as={Link} to={explorePath} size="sm" variant="soft" icon={ArrowUpRight}>Voir les lieux</Button>}
          {(failed || empty) && canContribute(role) && <Button type="button" size="sm" variant="secondary" icon={RefreshCw} iconPosition="start" onClick={() => void start(job.options)}>Réessayer</Button>}
          {!failed && canRegenerate && <Button type="button" size="sm" variant="secondary" icon={RefreshCw} iconPosition="start" onClick={() => void start({ force: true })}>Renouveler les suggestions</Button>}
        </div>
      </div>
      <button type="button" onClick={dismiss} aria-label="Fermer" className="rounded-lg p-1 text-muted transition hover:bg-elevated hover:text-fg"><X size={16} aria-hidden="true" /></button>
    </div>
  );
}
