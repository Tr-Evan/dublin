import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, RefreshCw, Sparkles, TriangleAlert, X } from "lucide-react";
import { useTrip } from "../../contexts/TripContext";
import useTripPlanGeneration, { useTripGenerationRun, useTripPlanJobs } from "../../hooks/useTripPlanGeneration";
import useTripStages, { refreshTripStages } from "../../hooks/useTripStages";
import { dismissTripPlanJob, startTripGenerationRun, startTripPlanGeneration } from "../../services/tripPlanService";
import { canContribute } from "../../utils/roles";
import Button from "../ui/Button";
import cn from "../ui/cn";
import ConciergeProgress from "./ConciergeProgress";

function anchorLabel(stage) {
  return stage?.hasAccommodation && (stage.accommodationName || stage.accommodationAddress) ? "l'hébergement" : "la destination";
}

/**
 * Options d'une génération ciblant une étape : `stageId` pour la fonction, libellés pour
 * l'indicateur. Les libellés d'étape ne sont posés que sur un voyage multi-étapes : l'affichage
 * d'un voyage à un seul logement reste inchangé.
 */
export function stageGenerationOptions(stage, isMultiStage) {
  const anchor = anchorLabel(stage);
  if (!isMultiStage || !stage) return { stageId: stage?.id ?? null, anchor };
  return { stageId: stage.id, stageLabel: stage.shortLabel, anchor: `${anchor} de l'étape ${stage.index + 1} (${stage.city})` };
}

/**
 * Bouton de génération : organisateur et voyageurs uniquement.
 * Sans suggestion : « Générer autour de l'hébergement » ; avec suggestions (`hasSuggestions`) :
 * « Régénérer les suggestions », qui remplace les suggestions automatiques ni programmées ni annotées.
 * Voyage multi-étapes : cible `stage` (par défaut l'étape en cours) et ne touche qu'à ses suggestions.
 */
export function GeneratePlacesButton({ stage: stageProp = null, hasSuggestions = false, refreshLabel = false, label: idleLabel = "", size = "md", variant = "secondary", className = "" }) {
  const { tripId, role } = useTrip();
  const { activeStage, isMultiStage } = useTripStages();
  const stage = stageProp ?? activeStage;
  const { busy, queued, start } = useTripPlanGeneration(tripId, stage?.id ?? null);
  if (!canContribute(role)) return null;
  const regenerate = hasSuggestions || refreshLabel;
  const step = isMultiStage && stage ? `l'étape ${stage.index + 1}` : "";
  const label = queued
    ? "En attente…"
    : busy
      ? "Recherche en cours…"
      : idleLabel
        || (regenerate
          ? step ? `Renouveler ${step}` : "Renouveler les suggestions"
          : step ? `Suggestions pour ${step} : ${stage.city}` : `Trouver des idées autour de ${anchorLabel(stage)}`);
  const title = regenerate
    ? `Remplace les suggestions${step ? ` de ${step} (${stage.city})` : ""} que vous n'avez ni mises au programme ni annotées`
    : step ? `Générer les suggestions pour ${stage.shortLabel}` : undefined;
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      icon={regenerate ? RefreshCw : Sparkles}
      iconPosition="start"
      loading={busy}
      className={className}
      title={title}
      onClick={() => void start({ ...(regenerate ? { force: true } : {}), ...stageGenerationOptions(stage, isMultiStage) })}
    >
      {label}
    </Button>
  );
}

/**
 * Road trip : génère toutes les étapes l'une après l'autre (chacune avec ses propres suggestions).
 * Sans suggestion sur certaines étapes : uniquement celles-là ; sinon « Renouveler toutes les
 * étapes » (mode `force`, les adresses programmées ou annotées restent). `stats` : suggestions par
 * étape (`Map(stageId → { suggestions })`).
 */
export function GenerateAllStagesButton({ stages, stats, size = "sm", variant = "secondary", className = "" }) {
  const { tripId, role } = useTrip();
  const run = useTripGenerationRun(tripId);
  const { jobs } = useTripPlanJobs(tripId);
  if (!canContribute(role) || stages.length < 2 || stages.some((stage) => !stage.id)) return null;
  const busy = run?.status === "running" || jobs.some((job) => job.status === "running" || job.status === "queued");
  const missing = stages.filter((stage) => !(stats?.get(stage.id)?.suggestions > 0));
  const targets = missing.length ? missing : stages;
  const force = !missing.length;
  const current = run?.status === "running" ? run.stages.findIndex((stage) => stage.status !== "done" && stage.status !== "error") : -1;
  const label = busy
    ? current >= 0 ? `Étape ${current + 1}/${run.stages.length} en cours…` : "Génération en cours…"
    : force ? "Renouveler toutes les étapes" : missing.length === stages.length ? "Générer toutes les étapes" : `Compléter ${missing.length} étape${missing.length > 1 ? "s" : ""}`;
  const start = () => {
    const queue = targets.map((stage) => {
      const { stageId, ...display } = stageGenerationOptions(stage, true);
      return { id: stageId, city: stage.city, label: stage.shortLabel, ...display };
    });
    void startTripGenerationRun(tripId, queue, force ? { force: true } : {});
  };
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      icon={force ? RefreshCw : Sparkles}
      iconPosition="start"
      loading={busy}
      className={className}
      title={force ? "Remplace, étape par étape, les suggestions ni programmées ni annotées" : `Suggestions pour : ${missing.map((stage) => stage.city).join(", ")}`}
      onClick={start}
    >
      {label}
    </Button>
  );
}

// Codes dont le message d'origine est technique : il part dans la console, pas à l'écran.
const SETUP_ERRORS = ["SCHEMA_OUTDATED", "PLACES_INSERT_FAILED"];

function errorHint(job) {
  if (SETUP_ERRORS.includes(job.errorCode)) return "Les suggestions ne sont pas encore prêtes pour ce voyage. Signalez-le à la personne qui gère HeyHans.";
  if (job.errorCode === "COOLDOWN") return "Patientez une minute avant de relancer une recherche.";
  if (job.errorCode === "STAGE_NOT_FOUND") return "Les étapes du voyage ont changé : rechargez la page.";
  return null;
}

function summary(result, stageLabel) {
  const parts = [];
  if (result.inserted > 0) parts.push(`${result.inserted} lieu${result.inserted > 1 ? "x" : ""} ajouté${result.inserted > 1 ? "s" : ""} autour de ${result.anchor === "accommodation" ? "l'hébergement" : "la destination"}${result.source === "gemini" ? " (proposés par Hans, à vérifier)" : ""}`);
  else parts.push("Aucun nouveau lieu ajouté");
  if (result.removed > 0) parts.push(`${result.removed} ancienne${result.removed > 1 ? "s" : ""} suggestion${result.removed > 1 ? "s" : ""} remplacée${result.removed > 1 ? "s" : ""}`);
  if (result.visualsUpdated) parts.push("visuels du voyage mis à jour");
  return `${stageLabel ? `${stageLabel} · ` : ""}${parts.join(" · ")}.`;
}

const jobKey = (job) => `${job.stageId ?? ""}:${job.finishedAt}`;
// Même valeur pendant et après la génération : la scène du carnet garde son état jusqu'à la finale.
const runKey = (job) => `${job.stageId ?? ""}:${job.startedAt ?? ""}`;
// Au-delà, la finale « carnet prêt » n'est plus jouée (garde-fou si elle ne se termine pas).
const FINALE_MAX_MS = 8000;

/**
 * Indicateur de la génération automatique (lieux, photos, trajets) du voyage courant.
 * `stage` : uniquement la génération de cette étape ; sinon la plus pertinente du voyage
 * (en cours, puis en attente, puis la dernière terminée). Visible pendant la recherche, puis
 * jusqu'à sa fermeture ; recharge les visuels du voyage et les coordonnées des étapes à la fin.
 */
export default function TripPlanStatus({ stage = null, retryable = true, className = "" }) {
  const { tripId, role, refresh } = useTrip();
  const { jobs, latest } = useTripPlanJobs(tripId);
  const { job: stageJob } = useTripPlanGeneration(tripId, stage?.id ?? null);
  const job = stage ? stageJob : latest;
  const handledJobs = useRef(new Set());
  // Génération vue en cours ici : seule celle-ci a droit à la finale du carnet (pas au retour sur l'onglet).
  const [watched, setWatched] = useState(null);
  const [finaleOver, setFinaleOver] = useState(null);
  const currentRun = job ? runKey(job) : null;
  const doneKey = job?.status === "done" ? jobKey(job) : null;
  const finale = Boolean(doneKey)
    && job.result?.inserted > 0
    && watched === currentRun
    && finaleOver !== doneKey
    && Date.now() - job.finishedAt < FINALE_MAX_MS;

  useEffect(() => {
    if (job?.status === "running") setWatched(currentRun);
  }, [job?.status, currentRun]);

  useEffect(() => {
    if (!finale) return undefined;
    const timer = window.setTimeout(() => setFinaleOver(doneKey), Math.max(0, FINALE_MAX_MS - (Date.now() - job.finishedAt)));
    return () => window.clearTimeout(timer);
    // `job.finishedAt` est inclus dans `doneKey`.
  }, [finale, doneKey]);

  // Toutes les étapes terminées sont traitées, même si une autre génération est mise en avant.
  useEffect(() => {
    let refreshTrip = false;
    let refreshStages = false;
    for (const item of jobs) {
      if (item.status !== "done" || handledJobs.current.has(jobKey(item))) continue;
      handledJobs.current.add(jobKey(item));
      // Visuels ou coordonnées (hébergement géocodé) : le voyage est rechargé pour centrer la carte.
      if (item.result?.visualsUpdated || item.result?.coordinatesUpdated) refreshTrip = true;
      if (item.result?.coordinatesUpdated && item.stageId) refreshStages = true;
    }
    if (refreshTrip) void refresh({ silent: true });
    if (refreshStages) void refreshTripStages(tripId);
  }, [jobs, refresh, tripId]);

  useEffect(() => {
    if (SETUP_ERRORS.includes(job?.errorCode)) console.warn("Suggestions indisponibles : appliquer supabase/add_trip_auto_plan.sql et supabase/add_multi_stage_roadtrip.sql.", job.errorCode, job.error);
  }, [job?.errorCode, job?.error]);

  if (!job) return null;
  const stageLabel = job.options?.stageLabel ?? "";

  if (job.status === "queued") {
    return (
      <div role="status" className={cn("flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 text-sm leading-6 text-muted", className)}>
        <Clock3 size={18} aria-hidden="true" className="shrink-0 text-primary" />
        <p>
          <span className="font-semibold text-fg">{stageLabel || (job.retrying ? "Suggestions" : "Étape suivante")}</span>
          {job.retrying ? " · la recherche n'a pas abouti, nouvel essai dans quelques secondes." : " · recherche prévue dès la fin de l'étape en cours."}
        </p>
      </div>
    );
  }

  if (job.status === "running" || finale) {
    // Clé de la génération : même instance de la scène de « en cours » à « carnet prêt ».
    return (
      <ConciergeProgress
        key={currentRun}
        startedAt={job.startedAt}
        anchor={job.options?.anchor ?? "la destination"}
        renewing={Boolean(job.options?.force)}
        stageLabel={stageLabel}
        finished={finale}
        onFinaleEnd={() => setFinaleOver(doneKey)}
        className={className}
      />
    );
  }

  const failed = job.status === "error";
  // Réponse « ok » sans aucun lieu : signalé comme avertissement, avec la cause (warnings).
  const empty = !failed && !(job.result?.inserted > 0) && !(job.result?.removed > 0);
  const warnings = job.result?.warnings ?? [];
  const hint = failed ? errorHint(job) : null;
  const ready = !failed && job.result?.inserted > 0;
  // La révélation ne se rejoue pas quand on revient sur l'onglet plus tard.
  const justFinished = ready && (finaleOver === jobKey(job) || Date.now() - job.finishedAt < 4000);
  return (
    <div role={failed || empty ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-2xl border p-4 text-sm leading-6", justFinished && "concierge-ready", failed ? "border-transparent bg-[var(--color-danger-soft)] text-rose-200" : empty ? "border-transparent bg-[var(--color-warning-soft)] text-[color:var(--color-warning-text)]" : "border-line bg-surface text-slate-300", className)}>
      {failed || empty ? <TriangleAlert size={18} aria-hidden="true" className="mt-0.5 shrink-0" /> : <CheckCircle2 size={18} aria-hidden="true" className={cn("mt-0.5 shrink-0 text-primary", justFinished && "concierge-stamp")} />}
      <div className="min-w-0 flex-1">
        {ready && <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Concierge prêt</p>}
        <p className="font-semibold text-fg">{failed ? `La recherche de suggestions${stageLabel ? ` (${stageLabel})` : ""} n'a pas abouti.` : summary(job.result, stageLabel)}</p>
        {empty && !warnings.length && <p className="mt-0.5 text-xs">Rien trouvé cette fois : vérifiez la destination et l'adresse de l'hébergement, puis réessayez.</p>}
        {failed && !SETUP_ERRORS.includes(job.errorCode) && <p className="mt-0.5 break-words">{job.error}</p>}
        {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
        {!failed && !job.result?.usedAi && job.result?.inserted > 0 && <p className="mt-0.5 text-xs text-muted">Sélection simplifiée cette fois : les descriptions et les prix restent sommaires.</p>}
        {warnings.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        {retryable && (failed || empty) && canContribute(role) && <Button type="button" size="sm" variant="secondary" icon={RefreshCw} iconPosition="start" className="mt-2" onClick={() => void startTripPlanGeneration(tripId, job.options)}>Réessayer</Button>}
      </div>
      <button type="button" onClick={() => dismissTripPlanJob(tripId, job.stageId)} aria-label="Fermer" className="rounded-lg p-1 text-muted transition hover:bg-elevated hover:text-fg"><X size={16} aria-hidden="true" /></button>
    </div>
  );
}
