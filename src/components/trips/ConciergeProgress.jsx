import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Check, Clock3, Footprints, Landmark, MapPin, MoonStar, UtensilsCrossed, Wallet } from "lucide-react";
import cn from "../ui/cn";

/*
 * Le carnet qui se fabrique pendant la génération des suggestions.
 *
 *  1. Assemblage : le carnet apparaît fermé, couverture toilée aux couleurs du voyage, puis elle
 *     s'ouvre sur sa reliure et découvre les premières feuilles (papier « Warm Off-White »).
 *  2. Remplissage : chaque chapitre s'écrit sur la page de droite puis se tourne (feuille en deux
 *     segments pour la courbure, ombre de pliure). La fonction ne signale pas son avancement : les
 *     chapitres suivent le temps écoulé et le dernier reste en cours jusqu'à la réponse.
 *  3. Finale (`finished`) : feuilletage rapide des chapitres restants, tampon « Votre carnet est
 *     prêt », fondu, puis `onFinaleEnd` (le résumé de la génération prend le relais).
 *
 * Uniquement `transform` / `opacity` (animations CSS de carnet.css). Mouvement réduit : carnet
 * ouvert immobile, les pages changent sans animation.
 */

/**
 * Chapitres d'une génération : `{ key, kind (map | tables | visits | route | budget), Icon, title,
 * short, kicker? }`. Le carnet plein écran (`TripGenerationOverlay`) en enchaîne un jeu par étape.
 */
export const CHAPTERS = [
  { key: "around", kind: "map", Icon: MapPin, title: "Repérage des alentours", short: "Repérage" },
  { key: "food", kind: "tables", Icon: UtensilsCrossed, title: "Bonnes tables & cafés", short: "Tables" },
  { key: "visits", kind: "visits", Icon: Landmark, title: "Visites & pépites culturelles", short: "Visites" },
  { key: "evenings", kind: "route", Icon: MoonStar, title: "Soirées & balades", short: "Soirées" },
  { key: "budget", kind: "budget", Icon: Wallet, title: "Estimation budget & temps de trajet", short: "Budget" },
];
const COUNT = CHAPTERS.length;
/** Instant (secondes depuis le lancement) où chaque chapitre commence à s'écrire. */
const CHAPTER_STARTS = [0, 6, 14, 24, 36];

const ASSEMBLE_MS = 1450; // apparition + ouverture de la couverture
const FLIP_MS = 1000;
const FAST_FLIP_MS = 460; // rattrapage et feuilletage final
const MAX_ANIMATED_CATCH_UP = 3; // au-delà, les feuilles en retard sont posées d'un coup
const READY_MS = 1500; // tampon « prêt » visible
const LEAVE_MS = 320; // fondu avant le résumé
const FINALE_SAFETY_MS = 7000;

function chapterAt(startedAt) {
  const elapsed = (Date.now() - (startedAt ?? Date.now())) / 1000;
  return Math.max(0, CHAPTER_STARTS.filter((start) => elapsed >= start).length - 1);
}

function chapterLabel(index, anchor) {
  return index === 0 ? `Repérage autour de ${anchor}` : CHAPTERS[index].title;
}

/* ── Contenu des pages ───────────────────────────────────────────────────── */

/** Élément qui « s'encre » à son tour (`order`) sur une page en cours d'écriture. */
const ink = (order, extra = {}) => ({ "--i": order, ...extra });

function ChapterBody({ kind }) {
  if (kind === "map") {
    return (
      <>
        <div className="forge-map forge-pop" style={ink(2)}>
          <span className="forge-map__street" style={{ top: "34%", left: "-10%", width: "120%", transform: "rotate(-8deg)" }} />
          <span className="forge-map__street" style={{ top: "68%", left: "-10%", width: "120%", transform: "rotate(5deg)" }} />
          <span className="forge-map__street" style={{ top: "-10%", left: "30%", height: "120%", width: "0.28em", transform: "rotate(12deg)" }} />
          <span className="forge-map__street forge-map__street--minor" style={{ top: "-10%", left: "72%", height: "120%", width: "0.18em", transform: "rotate(-6deg)" }} />
          <span className="forge-map__radius" />
          <span className="forge-map__pin forge-pop" style={ink(3)}>
            <span className="forge-ripple" />
            <MapPin aria-hidden="true" />
          </span>
        </div>
        <span className="forge-line forge-ink" style={ink(4, { width: "82%" })} />
        <span className="forge-line forge-line--soft forge-ink" style={ink(5, { width: "58%" })} />
      </>
    );
  }
  if (kind === "tables") {
    return (
      <div className="forge-rows">
        {[78, 64, 86, 52].map((width, row) => (
          <span key={width} className="forge-row">
            <span className="forge-dot forge-pop" style={ink(2 + row * 1.4)} />
            <span className="forge-line forge-ink" style={ink(2.4 + row * 1.4, { width: `${width}%` })} />
            <span className="forge-tag forge-pop" style={ink(3 + row * 1.4)}>{"€".repeat((row % 3) + 1)}</span>
          </span>
        ))}
      </div>
    );
  }
  if (kind === "visits") {
    return (
      <>
        <div className="forge-frames">
          <span className="forge-frame forge-pop" style={ink(2, { "--tilt": "-4deg" })}><span /></span>
          <span className="forge-frame forge-pop" style={ink(3, { "--tilt": "3deg" })}><span /></span>
        </div>
        <span className="forge-line forge-ink" style={ink(4, { width: "86%" })} />
        <span className="forge-line forge-ink" style={ink(5, { width: "70%" })} />
        <span className="forge-line forge-line--soft forge-ink" style={ink(6, { width: "44%" })} />
      </>
    );
  }
  if (kind === "route") {
    return (
      <>
        <div className="forge-route">
          {[0, 1, 2, 3].map((stop) => (
            <span key={stop} className="forge-route__leg" style={{ top: `${stop * 26}%`, left: stop % 2 ? "52%" : "8%" }}>
              <span className="forge-route__stop forge-pop" style={ink(2 + stop * 1.3)} />
              {/* Orientation statique sur le parent, encrage sur l'enfant : les deux `transform` ne se gênent pas. */}
              {stop < 3 && <span className={cn("forge-route__path", stop % 2 && "is-back")}><span className="forge-ink" style={ink(2.6 + stop * 1.3)} /></span>}
            </span>
          ))}
        </div>
        <span className="forge-line forge-line--soft forge-ink" style={ink(7.2, { width: "62%" })} />
      </>
    );
  }
  // Budget & temps de trajet.
  return (
    <div className="forge-bars">
      {[
        { Icon: Wallet, width: 72 },
        { Icon: Clock3, width: 46 },
        { Icon: Footprints, width: 88 },
      ].map(({ Icon, width }, row) => (
        <span key={width} className="forge-bar">
          <Icon aria-hidden="true" className="forge-pop" style={ink(2 + row * 1.5)} />
          <span className="forge-bar__track">
            <span className="forge-bar__fill forge-ink" style={ink(2.5 + row * 1.5, { width: `${width}%` })} />
          </span>
        </span>
      ))}
      <span className="forge-line forge-line--soft forge-ink" style={ink(7, { width: "66%" })} />
    </div>
  );
}

/**
 * Page d'un chapitre. `side` : « right » (en cours d'écriture ou prête à tourner) ou « left »
 * (chapitre terminé, tamponné). `writing` : les éléments s'encrent à leur tour, après `delay` ms.
 */
function ChapterPage({ chapter, index, side = "right", writing = false, delay = 0 }) {
  // Le délai d'encrage est figé au montage : le changer relancerait les animations en cours.
  const [inkBase] = useState(delay);
  const { Icon } = chapter;
  const left = side === "left";
  return (
    <div className={cn("forge-page journal-paper", left ? "forge-page--left" : "forge-page--right", writing && "is-writing")} style={{ "--ink-base": `${inkBase}ms` }}>
      <span className={cn("forge-page__fold journal-fold", left && "journal-fold--right")} />
      <div className="forge-page__body">
        <div className="forge-page__head">
          <span className="forge-badge forge-pop" style={ink(0)}><Icon aria-hidden="true" /></span>
          <span className="forge-kicker forge-fade" style={ink(0.5)}>{chapter.kicker || `Chapitre ${index + 1}`}</span>
        </div>
        <p className="forge-title forge-fade font-display" style={ink(1)}>{chapter.title}</p>
        <div className="forge-page__content">
          <ChapterBody kind={chapter.kind} />
        </div>
        <div className="forge-page__foot">
          <span>HeyHans</span>
          {writing ? <span className="forge-dots" aria-hidden="true"><i /><i /><i /></span> : <span>{index * 2 + (left ? 2 : 3)}</span>}
        </div>
      </div>
      {left && <span className="forge-done"><Check aria-hidden="true" /></span>}
      {writing && <span className="forge-corner" />}
    </div>
  );
}

/** Dernière page : sommaire coché et tampon « Votre carnet est prêt ». */
function ReadyPage({ stamped, summary }) {
  return (
    <div className="forge-page forge-page--right journal-paper">
      <span className="forge-page__fold journal-fold" />
      <div className="forge-page__body">
        <span className="forge-kicker">Sommaire</span>
        <div className="forge-summary">
          {summary.map((label, row) => (
            <span key={`${row}-${label}`} className="forge-summary__row">
              <Check aria-hidden="true" />
              <span>{label}</span>
              <span className="forge-summary__dots" />
            </span>
          ))}
        </div>
      </div>
      <span className={cn("forge-ready-stamp", stamped && "is-stamped")}>
        <Check aria-hidden="true" />
        <span>Votre carnet<br />est prêt</span>
      </span>
      {stamped && <span className="forge-sheen" />}
    </div>
  );
}

/**
 * Feuille qui tourne sur la reliure : deux segments (charnière au milieu) pour la courbure.
 * Recto : le chapitre tel qu'écrit à droite ; verso : sa version « terminée » de la page de gauche.
 * Chaque face ne montre que sa moitié de la page (contenu décalé et rogné).
 */
function Leaf({ chapter, index, ms }) {
  const half = (side, offset) => (
    <div className="forge-leaf__clip" style={{ left: offset }}>
      <ChapterPage chapter={chapter} index={index} side={side} />
    </div>
  );
  return (
    <div className="forge-leaf" style={{ "--flip-ms": `${ms}ms` }}>
      <div className="forge-leaf__face">{half("right", "0%")}<span className="forge-leaf__shade" /></div>
      <div className="forge-leaf__face forge-leaf__face--back">{half("left", "-100%")}<span className="forge-leaf__shade" /></div>
      <div className="forge-leaf__hinge">
        <div className="forge-leaf__face forge-leaf__face--outer">{half("right", "-100%")}<span className="forge-leaf__shade" /></div>
        <div className="forge-leaf__face forge-leaf__face--back forge-leaf__face--outer">{half("left", "0%")}<span className="forge-leaf__shade" /></div>
      </div>
    </div>
  );
}

function Emblem() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="forge-emblem">
      <circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="21" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="2.5" strokeDasharray="1 8" />
      <path d="M32 12 L36.5 32 L27.5 32 Z" fill="currentColor" fillOpacity="0.85" />
      <path d="M32 52 L27.5 32 L36.5 32 Z" fill="currentColor" fillOpacity="0.35" />
    </svg>
  );
}

/** Couverture toilée : recto aux couleurs du voyage, verso en papier de garde. */
function Cover({ stageLabel }) {
  return (
    <div className="forge-cover">
      <div className="forge-cover__face forge-leather">
        <span className="forge-leather__spine" />
        <span className="forge-leather__stitch" />
        <div className="forge-leather__title">
          <span className="forge-leather__kicker">Carnet de voyage</span>
          <Emblem />
          <span className="forge-leather__name font-display">{stageLabel || "HeyHans"}</span>
        </div>
      </div>
      <div className="forge-cover__face forge-cover__face--back journal-endpaper">
        <span className="forge-page__fold journal-fold journal-fold--right" />
        <span className="forge-exlibris font-display">Ex-libris</span>
      </div>
    </div>
  );
}

/* ── Scène ───────────────────────────────────────────────────────────────── */

/**
 * Mécanique du carnet : assemblage, une feuille tournée à la fois jusqu'au chapitre `target`,
 * puis, quand `finished`, feuilletage final, tampon « prêt », fondu et `onFinaleEnd`.
 * `chapters` : liste de chapitres (stable entre deux rendus) ; `leaveMs` : durée du fondu final.
 */
export function useForgeBook({ chapters, target, finished = false, onFinaleEnd, leaveMs = LEAVE_MS, finaleSafetyMs = FINALE_SAFETY_MS }) {
  const reduce = useReducedMotion();
  const count = chapters.length;
  const [phase, setPhase] = useState(() => (reduce ? "filling" : "assemble")); // assemble → filling → ready → leaving
  // Chapitres terminés (posés à gauche) ; le chapitre `written` s'écrit à droite.
  const [written, setWritten] = useState(() => (finished ? 0 : Math.min(Math.max(0, target), count - 1)));
  const [flip, setFlip] = useState(null); // { index, ms } : feuille en train de tourner
  const finaleEndRef = useRef(onFinaleEnd);
  finaleEndRef.current = onFinaleEnd;
  const endedRef = useRef(false);
  const goal = finished ? count : Math.min(Math.max(0, target), count - 1);

  const endFinale = () => {
    if (endedRef.current) return;
    endedRef.current = true;
    finaleEndRef.current?.();
  };

  // Fin de l'assemblage : les pages peuvent commencer à tourner.
  useEffect(() => {
    if (phase !== "assemble") return undefined;
    const timer = window.setTimeout(() => setPhase("filling"), ASSEMBLE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Une feuille à la fois, jusqu'au chapitre visé ; en retard ou en finale, feuilletage rapide.
  // Gros retard (étape terminée d'un coup) : les feuilles en trop sont posées sans animation.
  useEffect(() => {
    if (phase !== "filling" || flip || written >= goal) return;
    if (reduce) {
      setWritten(goal);
      return;
    }
    if (goal - written > MAX_ANIMATED_CATCH_UP) {
      setWritten(goal - MAX_ANIMATED_CATCH_UP);
      return;
    }
    setFlip({ index: written, ms: finished || goal - written > 1 ? FAST_FLIP_MS : FLIP_MS });
  }, [phase, flip, written, goal, reduce, finished]);

  useEffect(() => {
    if (!flip) return undefined;
    const timer = window.setTimeout(() => {
      setWritten(flip.index + 1);
      setFlip(null);
    }, flip.ms + 30);
    return () => window.clearTimeout(timer);
  }, [flip]);

  // Finale : tous les chapitres tournés → tampon, fondu, puis relais.
  useEffect(() => {
    if (finished && phase === "filling" && !flip && written >= count) setPhase("ready");
  }, [finished, phase, flip, written, count]);

  useEffect(() => {
    if (phase === "ready") {
      const timer = window.setTimeout(() => setPhase("leaving"), READY_MS);
      return () => window.clearTimeout(timer);
    }
    if (phase === "leaving") {
      const timer = window.setTimeout(endFinale, reduce ? 0 : leaveMs);
      return () => window.clearTimeout(timer);
    }
    return undefined;
    // `endFinale` ne dépend que de références stables.
  }, [phase, reduce, leaveMs]);

  useEffect(() => {
    if (!finished) return undefined;
    const timer = window.setTimeout(endFinale, finaleSafetyMs);
    return () => window.clearTimeout(timer);
  }, [finished, finaleSafetyMs]);

  const ready = phase === "ready" || phase === "leaving";
  const doneCount = Math.min(count, written + (flip ? 1 : 0));
  return {
    reduce,
    phase,
    flip,
    written,
    count,
    ready,
    leaving: phase === "leaving",
    rightIndex: flip ? flip.index + 1 : written, // page visible à droite
    leftIndex: written - 1, // dernier chapitre posé à gauche (-1 : page de garde)
    doneCount,
    activeIndex: Math.min(doneCount, count - 1),
    allDone: doneCount >= count,
    // Encrage différé : après l'ouverture de la couverture, ou pendant que la feuille se soulève.
    inkDelay: phase === "assemble" ? ASSEMBLE_MS - 250 : flip ? Math.round(flip.ms * 0.45) : 0,
  };
}

/** Le carnet 3D lui-même (décoratif) : bloc de pages, page de gauche, feuille qui tourne, couverture. */
export function ForgeBook({ book, chapters, coverLabel = "", summary, finished = false }) {
  const { rightIndex, leftIndex, flip, ready, reduce, count, inkDelay } = book;
  return (
    <div className="forge-stage-wrap" aria-hidden="true">
      <div className="forge-stage">
        <div className="forge-book">
          <span className="forge-shadow" />
          <div className="forge-block">
            {rightIndex < count
              ? <ChapterPage key={rightIndex} chapter={chapters[rightIndex]} index={rightIndex} writing={!finished && !reduce} delay={inkDelay} />
              : <ReadyPage stamped={ready} summary={summary ?? chapters.map((chapter) => chapter.short)} />}
            <span className="forge-cast" />
            {flip && <span key={flip.index} className="forge-leaf-cast" style={{ "--flip-ms": `${flip.ms}ms` }} />}
          </div>
          <div className={cn("forge-left", leftIndex < 0 && "is-empty")}>
            {leftIndex >= 0 && <ChapterPage chapter={chapters[leftIndex]} index={leftIndex} side="left" />}
          </div>
          {flip && <Leaf key={flip.index} chapter={chapters[flip.index]} index={flip.index} ms={flip.ms} />}
          <Cover stageLabel={coverLabel} />
        </div>
      </div>
    </div>
  );
}

/**
 * Attente vivante pendant la génération : le carnet se fabrique, se remplit et se feuillette.
 * `finished` : la génération a abouti, jouer la finale puis appeler `onFinaleEnd`.
 */
export default function ConciergeProgress({ startedAt, anchor, renewing = false, stageLabel = "", finished = false, onFinaleEnd, className = "" }) {
  const [target, setTarget] = useState(() => chapterAt(startedAt));
  const book = useForgeBook({ chapters: CHAPTERS, target, finished, onFinaleEnd });
  const { reduce, ready, doneCount, activeIndex, allDone } = book;

  // Avancement au fil du temps écoulé : la fonction ne signale pas son avancement.
  useEffect(() => {
    if (finished) return undefined;
    setTarget(chapterAt(startedAt));
    const timer = window.setInterval(() => setTarget(chapterAt(startedAt)), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt, finished]);

  const progress = allDone ? 1 : (doneCount + 0.45) / COUNT;
  const title = ready ? "Votre carnet est prêt !" : renewing ? "Hans renouvelle votre carnet" : "Hans prépare votre carnet";
  const subtitle = ready
    ? "Vos nouvelles adresses rejoignent le carnet du voyage."
    : "En général 20 à 60 secondes. Vous pouvez continuer à naviguer.";
  const current = allDone ? "Mise en page finale" : `Chapitre ${activeIndex + 1}/${COUNT} · ${chapterLabel(activeIndex, anchor)}`;

  return (
    <div className={cn("forge overflow-hidden rounded-3xl border border-primary-border bg-primary-soft p-4 sm:p-5", ready && "is-ready", book.leaving && "is-leaving", className)}>
      <p role="status" aria-live="polite" className="sr-only">
        {ready ? "Votre carnet est prêt." : `${title} : chapitre ${activeIndex + 1} sur ${COUNT}, ${chapterLabel(activeIndex, anchor)}.`}
      </p>
      <div className="forge__layout">
        <ForgeBook book={book} chapters={CHAPTERS} coverLabel={stageLabel} finished={finished} />

        <div className="forge__copy min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">{ready ? "Carnet prêt" : stageLabel || "Carnet en préparation"}</p>
          <p className="mt-1 font-display text-lg font-semibold leading-snug text-fg">{title}</p>
          <p className="mt-1 text-xs leading-5 text-muted">{subtitle}</p>
          <ol className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Chapitres du carnet">
            {CHAPTERS.map(({ key, Icon }, index) => {
              const done = index < doneCount;
              const active = !done && index === activeIndex;
              const label = chapterLabel(index, anchor);
              return (
                <li key={key} title={label} aria-current={active ? "step" : undefined} className="relative grid h-7 w-7 shrink-0 place-items-center">
                  {active && !reduce && <span aria-hidden="true" className="concierge-pulse absolute inset-0 rounded-full bg-primary" />}
                  <span className={cn("relative grid h-7 w-7 place-items-center rounded-full border transition-colors duration-500", done ? "border-primary bg-primary text-primary-foreground" : active ? "border-primary bg-elevated text-primary" : "border-line-strong bg-elevated text-muted")}>
                    {done ? <Check size={13} aria-hidden="true" /> : <Icon size={13} aria-hidden="true" />}
                  </span>
                  <span className="sr-only">{label} : {done ? "terminé" : active ? "en cours" : "à venir"}</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-2 truncate text-xs font-semibold text-fg">{ready ? "5 chapitres prêts à explorer" : current}</p>
          <span aria-hidden="true" className="mt-2 block h-1 overflow-hidden rounded-full bg-line">
            <span className="block h-full origin-left rounded-full bg-primary transition-transform duration-700 ease-out" style={{ transform: `scaleX(${ready ? 1 : progress})` }} />
          </span>
        </div>
      </div>
    </div>
  );
}
