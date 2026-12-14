import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { Check, Landmark, MapPin, MoonStar, Route, TriangleAlert, UtensilsCrossed, Wallet } from "lucide-react";
import { ForgeBook, useForgeBook } from "./ConciergeProgress";
import cn from "../ui/cn";
import { useTrip } from "../../contexts/TripContext";
import { useImmersiveTripGeneration } from "../../hooks/useTripPlanGeneration";
import { refreshTripStages } from "../../hooks/useTripStages";
import { closeTripGenerationScene, markTripGenerationReady, revealTripGeneration } from "../../services/tripPlanService";
import { DEFAULT_PRIMARY_COLOR, getTripThemeStyle } from "../../utils/tripTheme";

/*
 * Création d'un voyage : le carnet se fabrique en plein écran pendant la génération de TOUTES ses
 * étapes, puis s'efface sur la page du voyage, rendue seulement à la fin avec des données fraîches.
 *
 *  - `TripGenerationOverlay` (portail global, monté dans `App.jsx`) : la scène, au-dessus de tout.
 *    Trois chapitres par étape (repérage, tables, visites), puis la mise en page finale ; les pages
 *    tournent au fil du temps dans l'étape en cours et rattrapent dès qu'une étape se termine.
 *  - `TripGenerationHold` (à la place des routes du voyage) : rien n'est rendu dessous tant que la
 *    génération court ; à la fin, il recharge le voyage (visuels, coordonnées) et les étapes, puis
 *    laisse la scène jouer sa finale. Au tampon « prêt », la page du voyage est rendue sous la scène,
 *    qui s'efface ensuite en fondu.
 *
 * Garde-fous : chaque étape a un délai et des essais limités (tripPlanService) ; une étape en échec
 * n'arrête pas les suivantes ; « Continuer sans attendre » rend la main à tout moment après
 * quelques secondes, la génération se poursuivant alors en arrière-plan.
 */

const PER_STAGE = 3;
/** Secondes depuis le début d'une étape où ses chapitres 2 et 3 commencent à s'écrire. */
const STAGE_BEATS = [0, 8, 20];
/** Durée indicative (secondes) de chacun de ces chapitres : remplissage fluide de la barre d'étapes. */
const BEAT_SPANS = [8, 12, 30];
const SKIP_AFTER_MS = 12_000;
const READY_FALLBACK_MS = 5000; // données rechargées par le hold ; sinon la scène n'attend pas plus
const LEAVE_MS = 480;

function buildChapters(run) {
  const multi = run.stages.length > 1;
  const chapters = run.stages.flatMap((stage, index) => {
    const city = stage.city || run.destination || "la destination";
    const kicker = multi ? `Étape ${index + 1} · ${city}` : "";
    return [
      { key: `${index}-map`, kind: "map", Icon: MapPin, title: `Repérage · ${city}`, short: city, kicker },
      { key: `${index}-food`, kind: "tables", Icon: UtensilsCrossed, title: "Bonnes tables & cafés", short: "Tables", kicker },
      { key: `${index}-visits`, kind: "visits", Icon: Landmark, title: "Visites & soirées", short: "Visites", kicker },
    ];
  });
  return [
    ...chapters,
    { key: "route", kind: "route", Icon: MoonStar, title: multi ? "Itinéraire du road trip" : "Soirées & balades", short: "Itinéraire", kicker: "Mise en page" },
    { key: "budget", kind: "budget", Icon: Wallet, title: "Budget & temps de trajet", short: "Budget", kicker: "Mise en page" },
  ];
}

/** Étape en cours (ou à venir) : la première qui n'est ni terminée ni en échec. */
function currentStageIndex(run) {
  return run.stages.findIndex((stage) => stage.status !== "done" && stage.status !== "error");
}

function targetFor(run, now) {
  const index = currentStageIndex(run);
  if (index < 0) return run.stages.length * PER_STAGE; // toutes les étapes terminées : mise en page
  const stage = run.stages[index];
  const elapsed = stage.startedAt ? (now - stage.startedAt) / 1000 : 0;
  return index * PER_STAGE + Math.max(0, STAGE_BEATS.filter((beat) => elapsed >= beat).length - 1);
}

/**
 * Étapes de préparation affichées sous le carnet. Les trois premières se rejouent pour chaque étape
 * du road trip (chapitres repérage, tables, visites) ; la dernière couvre la mise en page finale.
 */
const STEPS = [
  { key: "map", Icon: MapPin, short: "Repérage", label: "Repérage des alentours" },
  { key: "food", Icon: UtensilsCrossed, short: "Tables", label: "Bonnes tables" },
  { key: "visits", Icon: Landmark, short: "Visites", label: "Visites & pépites" },
  { key: "route", Icon: Route, short: "Itinéraires", label: "Itinéraires" },
];
const FINAL_STEP = STEPS.length - 1;

/**
 * Barre de progression à étapes : piste qui se remplit d'icône en icône (`fill`, 0 → 1) ; `phase` :
 * étape en cours (`STEPS.length` : toutes terminées). Les icônes s'illuminent puis se cochent.
 */
function GenerationSteps({ phase, fill, reduce, label }) {
  return (
    <div className="relative mx-auto mt-4 w-full max-w-lg">
      <span aria-hidden="true" className="absolute left-[12.5%] right-[12.5%] top-[15px] block h-0.5 overflow-hidden rounded-full bg-line">
        <span className="block h-full origin-left rounded-full bg-primary transition-transform duration-1000 ease-out" style={{ transform: `scaleX(${fill})` }} />
      </span>
      <ol aria-label={label} className="relative grid grid-cols-4">
        {STEPS.map(({ key, Icon, short, label: stepLabel }, step) => {
          const done = step < phase;
          const active = step === phase;
          return (
            <li key={key} aria-current={active ? "step" : undefined} className="flex min-w-0 flex-col items-center gap-1.5 px-1">
              <span className="relative grid h-8 w-8 shrink-0 place-items-center">
                {active && !reduce && <span aria-hidden="true" className="concierge-pulse absolute inset-0 rounded-full bg-primary" />}
                <span className={cn("relative grid h-8 w-8 place-items-center rounded-full border transition-colors duration-500", done ? "border-primary bg-primary text-primary-foreground" : active ? "border-primary bg-elevated text-primary" : "border-line-strong bg-elevated text-muted")}>
                  {done ? <Check size={14} aria-hidden="true" className={reduce ? undefined : "concierge-stamp"} /> : <Icon size={14} aria-hidden="true" />}
                </span>
              </span>
              <span className={cn("max-w-full text-[10px] font-semibold leading-tight transition-colors duration-500 sm:text-[11px]", done || active ? "text-fg" : "text-muted")}>
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{stepLabel}</span>
              </span>
              <span className="sr-only"> : {done ? "terminé" : active ? "en cours" : "à venir"}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StageChip({ stage, active, reduce }) {
  const failed = stage.status === "error";
  const done = stage.status === "done";
  const status = done ? "terminée" : failed ? "à relancer" : active ? "en cours" : "à venir";
  return (
    <li className={cn("flex min-w-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold", done ? "border-primary-border bg-primary-soft text-fg" : failed ? "border-transparent bg-[var(--color-warning-soft)] text-[color:var(--color-warning-text)]" : active ? "border-primary bg-elevated text-fg" : "border-line bg-elevated text-muted")}>
      <span className="relative grid h-6 w-6 shrink-0 place-items-center">
        {active && !reduce && <span aria-hidden="true" className="concierge-pulse absolute inset-0 rounded-full bg-primary" />}
        <span className={cn("relative grid h-6 w-6 place-items-center rounded-full text-[11px]", done ? "bg-primary text-primary-foreground" : failed ? "bg-transparent" : active ? "bg-primary-soft text-primary" : "bg-surface")}>
          {done ? <Check size={12} aria-hidden="true" /> : failed ? <TriangleAlert size={13} aria-hidden="true" /> : stage.index + 1}
        </span>
      </span>
      <span className="truncate">{stage.city || `Étape ${stage.index + 1}`}</span>
      <span className="sr-only"> : {status}</span>
    </li>
  );
}

function Scene({ run }) {
  const chapters = useMemo(() => buildChapters(run), [run.id, run.stages.length]);
  const [now, setNow] = useState(() => Date.now());
  const [canSkip, setCanSkip] = useState(false);
  const headingRef = useRef(null);
  const generating = run.status === "running";
  const finished = run.phase === "ready" || run.phase === "revealed";
  const book = useForgeBook({
    chapters,
    target: targetFor(run, now),
    finished,
    leaveMs: LEAVE_MS,
    finaleSafetyMs: 12_000,
    onFinaleEnd: () => closeTripGenerationScene(run.tripId),
  });

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!generating) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  useEffect(() => {
    const timer = window.setTimeout(() => setCanSkip(true), SKIP_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // Repli : génération finie mais données jamais déclarées rechargées (page du voyage en erreur…).
  useEffect(() => {
    if (run.status !== "done" || run.phase !== "generating") return undefined;
    const timer = window.setTimeout(() => markTripGenerationReady(run.tripId), READY_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [run.status, run.phase, run.tripId]);

  // Tampon « prêt » : la page du voyage est rendue sous la scène, qui s'efface ensuite.
  useEffect(() => {
    if (book.ready && run.phase === "ready") revealTripGeneration(run.tripId);
  }, [book.ready, run.phase, run.tripId]);

  const count = run.stages.length;
  const multi = count > 1;
  const index = currentStageIndex(run);
  const stage = index >= 0 ? run.stages[index] : null;
  const failed = run.stages.filter((item) => item.status === "error");
  const inserted = run.stages.reduce((total, item) => total + (item.inserted || 0), 0);
  const chapter = chapters[book.activeIndex];

  // Barre d'étapes : suit la page visible du carnet (étape du road trip et chapitre dans l'étape).
  const bookStage = book.activeIndex < count * PER_STAGE ? Math.floor(book.activeIndex / PER_STAGE) : -1;
  const phase = book.ready || book.allDone ? STEPS.length : bookStage < 0 ? FINAL_STEP : book.activeIndex % PER_STAGE;
  let share = 0.85; // carnet en retard sur la génération : le chapitre se termine
  if (phase < FINAL_STEP && bookStage === index && stage?.startedAt) {
    share = Math.min(0.85, Math.max(0, ((now - stage.startedAt) / 1000 - STAGE_BEATS[phase]) / BEAT_SPANS[phase]));
  }
  const fill = phase >= FINAL_STEP ? 1 : (phase + share) / FINAL_STEP;
  const stepsLabel = multi && bookStage >= 0
    ? `Préparation de l'étape ${bookStage + 1}/${count}${run.stages[bookStage]?.city ? ` : ${run.stages[bookStage].city}` : ""}`
    : "Préparation du carnet";

  const title = book.ready
    ? "Votre carnet est prêt !"
    : multi ? `Hans prépare votre road trip` : "Hans prépare votre carnet";
  const current = book.ready
    ? `${inserted} adresse${inserted > 1 ? "s" : ""} ajoutée${inserted > 1 ? "s" : ""}${multi ? ` sur ${count} étapes` : ""}.`
    : stage
      ? `${stage.status === "retrying" ? "Nouvel essai · " : ""}${multi ? `Préparation de l'étape ${index + 1}/${count} : ${stage.city || "étape"}` : `Préparation de ${stage.city || run.destination || "votre destination"}`}`
      : "Mise en page finale du carnet…";
  const detail = book.ready
    ? failed.length ? `${failed.map((item) => item.city || `Étape ${item.index + 1}`).join(", ")} : suggestions à relancer depuis Explorer.` : "Ouverture du carnet…"
    : stage && chapter ? chapter.title : "Rechargement des étapes et des suggestions";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-generation-title"
      className={cn("trip-generation-overlay theme-scope trip-theme fixed inset-0 z-[75] overflow-y-auto overflow-x-hidden", book.leaving && "is-leaving")}
      data-trip-theme={run.themeMode === "dark" ? "dark" : "light"}
      style={getTripThemeStyle(run.color || DEFAULT_PRIMARY_COLOR, run.themeMode === "dark" ? "dark" : "light")}
    >
      <div aria-hidden="true" className="journal-backdrop fixed inset-0" />
      {/* Centrage vertical ; si l'écran est vraiment trop bas, la scène défile au lieu d'être coupée. */}
      <div className="relative mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-5 px-5 py-6 sm:gap-6 sm:px-8 sm:py-8 lg:max-w-4xl lg:py-6">
        <div className={cn("forge forge--immersive w-full", book.ready && "is-ready")}>
          <ForgeBook
            book={book}
            chapters={chapters}
            coverLabel={run.title || run.destination}
            summary={multi ? run.stages.slice(0, 6).map((item) => item.city || `Étape ${item.index + 1}`) : undefined}
            finished={finished}
          />
        </div>

        <div className="w-full max-w-lg text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">{run.title || "Carnet de voyage"}</p>
          <h2 id="trip-generation-title" ref={headingRef} tabIndex={-1} className="mt-1.5 font-display text-2xl font-semibold leading-tight text-fg outline-none sm:text-3xl">{title}</h2>
          <p role="status" aria-live="polite" className="mt-2 text-sm font-semibold text-fg">{current}</p>
          <p className="mt-0.5 min-h-5 text-xs leading-5 text-muted">{detail}</p>

          <GenerationSteps phase={phase} fill={fill} reduce={book.reduce} label={stepsLabel} />

          {multi && (
            <ol aria-label="Étapes du voyage" className="mt-4 flex flex-wrap justify-center gap-2">
              {run.stages.map((item) => <StageChip key={item.index} stage={item} active={generating && item.index === index} reduce={book.reduce} />)}
            </ol>
          )}

          {!book.ready && (
            <div className="mt-4 min-h-9">
              {canSkip ? (
                <button
                  type="button"
                  onClick={() => closeTripGenerationScene(run.tripId)}
                  className="rounded-full px-4 py-2 text-xs font-semibold text-muted underline-offset-4 transition hover:text-fg hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  Ouvrir le carnet sans attendre
                </button>
              ) : (
                <p className="text-xs text-muted">En général 30 à 60 secondes par étape.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Portail global : la scène du run « plein écran », tant qu'on est sur la page de son voyage. */
export default function TripGenerationOverlay() {
  const run = useImmersiveTripGeneration();
  const { pathname } = useLocation();
  if (!run || typeof document === "undefined" || !pathname.startsWith(`/trip/${run.tripId}`)) return null;
  return createPortal(<Scene key={run.id} run={run} />, document.body);
}

/**
 * À la place des routes du voyage pendant la génération plein écran : rien dessous. À la fin,
 * recharge le voyage (visuels, coordonnées géocodées) et ses étapes avant la finale.
 */
export function TripGenerationHold({ run }) {
  const { refresh } = useTrip();
  const refreshedRef = useRef(null);

  useEffect(() => {
    if (run.status !== "done" || run.phase !== "generating" || refreshedRef.current === run.id) return;
    refreshedRef.current = run.id;
    const withStages = run.stages.some((stage) => stage.id);
    void Promise.allSettled([refresh({ silent: true }), withStages ? refreshTripStages(run.tripId) : null])
      .then(() => markTripGenerationReady(run.tripId));
  }, [run.status, run.phase, run.id, run.tripId, run.stages, refresh]);

  return <div aria-hidden="true" className="min-h-screen" />;
}
