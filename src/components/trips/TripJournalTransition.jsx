import { createContext, createRef, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cubicBezier } from "framer-motion";
import { useLocation, useNavigate } from "react-router-dom";
import { CalendarDays, MapPin } from "lucide-react";
import TripCardCover, { motifFor, PAGE_EDGES_STYLE, tripImage } from "../home/TripCardCover";
import { DestinationStamp, TripPolaroid } from "../home/scrapbook/Scrapbook";
import { formatTripDate } from "../../utils/tripStatus";
import { DEFAULT_PRIMARY_COLOR, getTripThemeStyle } from "../../utils/tripTheme";

/*
 * Ouverture du carnet, du hub vers `/trip/:tripId`.
 *
 * La scène vit au niveau de l'application (montée dans `App.jsx`), hors de l'arbre des routes.
 * Elle n'est lancée que par un clic volontaire sur une carte du hub (`TripHubCard`), jamais au
 * rechargement direct ni lors des changements d'onglets internes.
 *
 * Le carnet est la carte elle-même : même couverture (`TripCardCover`, Polaroïd et tampon compris),
 * mêmes dimensions, posée au pixel près sur la carte cliquée. Seule une échelle uniforme la change
 * ensuite : aucun texte n'est jamais déformé.
 *
 *  1. Décollage (320 ms) : la carte se soulève et vient au centre en grandissant ; le hub s'efface
 *     sous un fond opaque, puis la navigation a lieu, invisible, sous la scène.
 *  2. Ouverture (540 ms) : la couverture pivote sur sa reliure (`rotateY` 0 → -155°, -135° sur
 *     téléphone) et découvre la page de garde.
 *  3. Révélation (240 ms) : la page de garde s'agrandit et se fond dans l'accueil du voyage. La scène
 *     ne capte plus aucun clic dès le début de cette sortie.
 *
 * Mouvements pilotés par la Web Animations API, uniquement `transform` / `opacity`, échantillonnés à
 * 60 images/s : ils tournent sur le compositeur, même pendant le montage de la page du voyage.
 * Mouvement réduit : navigation immédiate et simple fondu de 200 ms de la page de garde.
 */

const JournalContext = createContext(null);

const PERSPECTIVE = 1800;
const FRAME_MS = 1000 / 60;
const PHASES = [
  { name: "lift", ms: 320, ease: cubicBezier(0.22, 1, 0.36, 1) },
  { name: "open", ms: 540, ease: cubicBezier(0.55, 0.05, 0.2, 1) }, // couverture rigide : départ lourd, arrivée posée
  { name: "reveal", ms: 240, ease: cubicBezier(0.4, 0, 0.2, 1) },
];
const NAVIGATE_AT = PHASES[0].ms; // fond opaque : le changement de page est invisible
const EXIT_AT = PHASES[0].ms + PHASES[1].ms;
const SAFETY_MS = 2400;
const TRACKS = ["backdrop", "scene", "book", "drop", "floor", "cast", "cover", "frontShade", "backShade", "front", "back"];

export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (from, to, t) => from + (to - from) * t;
export const mix = (from, to, t) => ({ x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t), scale: lerp(from.scale, to.scale, t) });
const px = (value) => `${value.toFixed(2)}px`;

export function prefersReducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** (x, y) = coin haut-gauche non mis à l'échelle ; l'échelle s'applique autour du centre du carnet. */
function placeTransform({ x, y, scale }, tilt = 0) {
  return `translate3d(${px(x)}, ${px(y)}, 0) scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, ${scale.toFixed(4)}) rotateX(${tilt.toFixed(2)}deg)`;
}

/**
 * Plus grande échelle (≤ 1) pour laquelle la double page ouverte tient dans l'écran, perspective
 * comprise (la couverture vient vers l'œil, donc paraît plus grande), puis centrage optique.
 */
function fitOpenSpread({ vw, vh, width, height, angle, margin }) {
  const radians = (angle * Math.PI) / 180;
  const center = vw / 2;
  let spine = center;
  let scale = 1;
  for (scale = 1; scale >= 0.4; scale -= 0.02) {
    const w = width * scale;
    const depth = w * Math.sin(radians);
    const reach = w * Math.cos(radians); // négatif : la couverture déborde à gauche de la reliure
    const factor = PERSPECTIVE / (PERSPECTIVE - depth);
    spine = center - (reach + w) / 2;
    // Marges gauche (projetée) et droite égales.
    spine += (vw - spine - w - center - (spine + reach - center) * factor) / (factor + 1);
    const left = center + (spine + reach - center) * factor;
    const right = spine + w;
    if (left >= margin && right <= vw - margin && height * scale * factor <= vh - margin * 2) break;
  }
  return { scale: Math.max(scale, 0.4), spine };
}

/**
 * Positions clés du carnet. `rect` : carte de départ (décollage) ; `size` : dimensions de la carte,
 * celles de `rect` par défaut (la fermeture, `TripJournalStow`, n'a que des dimensions).
 */
export function computeGeometry(rect, size = rect) {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const phone = vw < 640;
  const angle = phone ? 135 : 155;
  const margin = phone ? 12 : 32;
  const visible = rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < vh;
  const sized = size && size.width > 0 && size.height > 0;

  // Le carnet a exactement la taille de la carte : à l'échelle 1, il la recouvre au pixel près.
  const width = sized ? size.width : Math.min(vw - 40, 360);
  const height = sized ? size.height : 290;

  // Carnet fermé au centre, agrandi jusqu'à une largeur confortable sans dépasser 68 % de la hauteur.
  const targetWidth = phone ? Math.min(vw - 24, 380) : vw < 1024 ? 420 : 480;
  const closedScale = clamp(Math.min(targetWidth / width, (vh * 0.68) / height), 0.5, 1.6);
  const closed = { x: (vw - width) / 2, y: (vh - height) / 2, scale: closedScale };
  const start = visible ? { x: rect.left, y: rect.top, scale: 1 } : { x: closed.x, y: closed.y + 24, scale: closedScale * 0.9 };

  let open;
  if (phone) {
    // Téléphone : la page de garde garde 80 % de la largeur ; la couverture pivote hors champ à gauche.
    const scale = Math.min(closedScale, (vw * 0.8) / width, (vh * 0.62) / height);
    const spine = (vw - scale * width) * 0.6;
    open = { x: spine - width / 2 + (scale * width) / 2, y: closed.y, scale };
  } else {
    const fit = fitOpenSpread({ vw, vh, width: width * closedScale, height: height * closedScale, angle, margin });
    const scale = closedScale * fit.scale;
    open = { x: fit.spine - width / 2 + (scale * width) / 2, y: closed.y, scale };
  }
  // Sortie : la page de garde revient au centre en grandissant, comme si l'on plongeait dedans.
  const reveal = { x: closed.x, y: closed.y, scale: open.scale * (phone ? 1.2 : 1.12) };

  return { width, height, angle, start, closed, open, reveal };
}

/**
 * Styles de chaque élément de la scène pour un état du carnet : position (`place`), basculement
 * (`tilt`), ouverture de la couverture (`degrees`), opacités du fond, de la scène et des faces,
 * présence de l'ombre portée (`lift`) et son étirement (`hump`).
 */
export function paintJournal({ place, tilt = 0, hump = 0, degrees, angle, backdrop, scene = 1, lift = 1, faces = 1 }) {
  const cos = Math.cos((degrees * Math.PI) / 180);
  const faceOpacity = String(faces);
  return {
    backdrop: { opacity: String(backdrop) },
    scene: { opacity: String(scene) },
    book: { transform: placeTransform(place, tilt) },
    drop: { opacity: String(lift), transform: `translate3d(0, ${px(12 + hump * 16)}, -2px) scale(${(1.02 + hump * 0.05).toFixed(4)})` },
    // Ombre de la couverture sur la page, puis sur la table une fois passée la verticale.
    floor: { opacity: String(clamp(-cos * 1.4)), transform: `translateZ(-2px) scaleX(${Math.max(0, -cos).toFixed(4)})` },
    cast: { opacity: String(0.5 * Math.sin(Math.PI * clamp(degrees / 120))) },
    cover: { transform: `translateZ(1px) rotateY(${(-degrees).toFixed(2)}deg)` },
    // Recto : s'assombrit en se détournant de la lumière. Verso (garde) : s'éclaire en se posant.
    frontShade: { opacity: String(0.5 * clamp(degrees / 90)) },
    backShade: { opacity: String(0.6 * (1 - clamp((degrees - 90) / (angle - 90)))) },
    front: { opacity: faceOpacity },
    back: { opacity: faceOpacity },
  };
}

/** Ouverture : état de la scène à un instant d'une phase (`t` : progression lissée, `u` : linéaire). */
function openingFrame(phase, t, u, { start, closed, open, reveal, angle }) {
  const lifting = phase === "lift";
  const exit = phase === "reveal" ? t : 0;
  const hump = lifting ? Math.sin(Math.PI * t) : 0;
  return paintJournal({
    place: lifting ? mix(start, closed, t) : phase === "open" ? mix(closed, open, t) : mix(open, reveal, t),
    tilt: hump * 6, // léger basculement vers l'œil pendant le décollage
    hump,
    degrees: lifting ? 0 : phase === "open" ? angle * t : angle,
    angle,
    backdrop: lifting ? u : 1 - exit, // le hub s'efface au rythme du temps : opaque à la fin du décollage
    scene: 1 - exit,
    lift: lifting ? t : 1, // l'ombre portée naît avec le décollage
    faces: 1 - clamp(exit * 2),
  });
}

/**
 * Images clés de chaque élément pour une suite de phases `{ name, ms, ease }`, une par image à
 * 60 i/s ; `frameFn(name, t, u)` renvoie un état `paintJournal`.
 */
export function buildTimeline(phases, frameFn) {
  const duration = phases.reduce((total, phase) => total + phase.ms, 0);
  const tracks = Object.fromEntries(TRACKS.map((key) => [key, []]));
  let elapsed = 0;
  phases.forEach((phase, index) => {
    const steps = Math.max(2, Math.round(phase.ms / FRAME_MS));
    for (let step = index ? 1 : 0; step <= steps; step += 1) {
      const u = step / steps;
      const last = index === phases.length - 1 && step === steps;
      const offset = last ? 1 : Math.min(1, (elapsed + u * phase.ms) / duration);
      const frame = frameFn(phase.name, phase.ease(u), u);
      TRACKS.forEach((key) => tracks[key].push({ offset, ...frame[key] }));
    }
    elapsed += phase.ms;
  });
  return { duration, tracks };
}

/** Lance une timeline sur les éléments de la scène (Web Animations API, compositeur). */
export function playTimeline(refs, { duration, tracks }) {
  return TRACKS.map((key) => refs[key].current?.animate(tracks[key], { duration, easing: "linear", fill: "both" })).filter(Boolean);
}

/** Références des éléments animés d'une scène, stables pour toute sa durée. */
export function useJournalRefs() {
  const [refs] = useState(() => Object.fromEntries(TRACKS.map((key) => [key, createRef()])));
  return refs;
}

/* ------------------------------------------------------------------------------------------ */

/** Page de garde : papier crème, pli de reliure, titre, dates, Polaroïd scotché et tampon. */
function Flyleaf({ journey }) {
  const { trip } = journey;
  const Motif = motifFor(trip.destination);
  const dates = `${formatTripDate(trip.start_date, { day: "numeric", month: "long" })} – ${formatTripDate(trip.end_date, { day: "numeric", month: "long", year: "numeric" })}`;
  return (
    <div className="journal-paper absolute inset-y-0 left-0 right-1.5 overflow-hidden rounded-l-[3px] rounded-r-[10px]">
      <div className="journal-fold absolute inset-y-0 left-0 w-8" />
      <div className="relative flex h-full flex-col py-5 pl-8 pr-5 text-[#2c2419]">
        <p className="text-[9px] font-semibold uppercase tracking-[0.3em] text-[color:var(--color-primary-text,var(--color-primary))]">Carnet de voyage</p>
        <span aria-hidden="true" className="mt-2 block h-px w-10 bg-[#2c2419]/25" />
        <div className="mt-3 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="break-words font-display text-[1.45rem] font-semibold leading-[1.1] tracking-tight">{trip.title}</h2>
            <p className="mt-2.5 flex items-center gap-1.5 text-[13px] text-[#2c2419]/75">
              <MapPin size={13} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{trip.destination}</span>
            </p>
            <p className="mt-1 flex items-start gap-1.5 text-[13px] text-[#2c2419]/75">
              <CalendarDays size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
              {dates}
            </p>
          </div>
          <TripPolaroid image={journey.imageFailed ? "" : tripImage(trip)} Motif={Motif} tilt={-4} sticker={false} eager className="mt-1 w-[4.75rem] shrink-0" />
        </div>
        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          <p className="text-[8px] font-semibold uppercase tracking-[0.24em] text-[#2c2419]/40">HeyHans · Concierge de voyage</p>
          <DestinationStamp destination={trip.destination} Motif={Motif} tone="ink" className="shrink-0" />
        </div>
      </div>
    </div>
  );
}

/** Couverture : au recto la carte du hub à l'identique, au verso la garde. Pivote sur sa reliure. */
function Cover({ journey, refs }) {
  return (
    <div ref={refs.cover} className="journal-3d absolute inset-y-0 left-0 right-1.5" style={{ transformOrigin: "left center", willChange: "transform" }}>
      <div ref={refs.front} className="journal-face absolute inset-0">
        <TripCardCover trip={journey.trip} today={journey.today} lifted={journey.lifted} imageFailed={journey.imageFailed} eager className="h-full" />
        <span ref={refs.frontShade} className="absolute inset-0 rounded-l-md rounded-r-xl bg-black opacity-0" />
      </div>
      <div ref={refs.back} className="journal-face journal-endpaper absolute inset-0 overflow-hidden rounded-l-xl rounded-r-md" style={{ transform: "rotateY(180deg)" }}>
        <span className="journal-fold journal-fold--right absolute inset-y-0 right-0 w-8" />
        <span className="absolute inset-x-[14%] top-[14%] text-center font-display text-sm italic text-[#2c2419]/55">Ex-libris</span>
        <span ref={refs.backShade} className="absolute inset-0 bg-black opacity-60" />
      </div>
    </div>
  );
}

/**
 * Scène plein écran (portail) : fond, carnet de la taille de la carte, bloc de pages et page de garde,
 * ombres et couverture. `place` : position initiale du carnet ; `reduced` : page de garde seule.
 * `journey` : `{ trip, today, color, lifted, imageFailed }`.
 */
export function JournalStage({ journey, geometry, place, refs, rootRef, reduced = false }) {
  const theme = useMemo(() => getTripThemeStyle(journey.color || DEFAULT_PRIMARY_COLOR, "light"), [journey.color]);
  const { width, height } = geometry;
  return createPortal(
    <div ref={rootRef} aria-hidden="true" className="journal-root fixed inset-0 z-[70] overflow-hidden" style={theme}>
      <div ref={refs.backdrop} className="journal-backdrop absolute inset-0 opacity-0" />
      <div ref={refs.scene} className="absolute inset-0" style={{ perspective: `${PERSPECTIVE}px`, perspectiveOrigin: "50% 50%" }}>
        <div
          ref={refs.book}
          className="journal-3d absolute left-0 top-0"
          style={{ width, height, transformOrigin: "50% 50%", transform: placeTransform(place), willChange: "transform" }}
        >
          {!reduced && (
            <>
              <span ref={refs.drop} className="journal-drop absolute inset-0 rounded-[14px] opacity-0" />
              <span ref={refs.floor} className="journal-floor absolute inset-y-0 right-full w-full opacity-0" style={{ transformOrigin: "right center" }} />
            </>
          )}
          {/* Bloc de pages : sa tranche dépasse à droite de la couverture, comme sur la carte. */}
          <div className="absolute inset-y-[5px] left-0 right-0 rounded-r-2xl shadow-[0_10px_24px_-16px_rgb(30_22_10/0.5)]" style={PAGE_EDGES_STYLE}>
            <Flyleaf journey={journey} />
          </div>
          {!reduced && (
            <>
              <span ref={refs.cast} className="journal-cast pointer-events-none absolute inset-y-[5px] left-0 right-1.5 rounded-r-[10px] opacity-0" />
              <Cover journey={journey} refs={refs} />
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function JournalScene({ journey, onDone }) {
  const rootRef = useRef(null);
  const refs = useJournalRefs();
  const [geometry] = useState(() => computeGeometry(journey.rect));
  // `navigate` change d'identité avec l'URL : une référence évite de relancer la cinématique.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const navigatedRef = useRef(false);

  useLayoutEffect(() => {
    const timers = [];
    const later = (callback, ms) => timers.push(window.setTimeout(callback, ms));
    const release = () => { if (rootRef.current) rootRef.current.style.pointerEvents = "none"; };
    const go = () => {
      if (navigatedRef.current) return;
      navigatedRef.current = true;
      navigateRef.current(journey.to);
    };
    const finish = () => {
      go();
      onDone();
    };

    let animations = [];
    const canAnimate = typeof rootRef.current?.animate === "function";
    if (journey.reduced || !canAnimate) {
      go();
      release();
      if (canAnimate) animations = [refs.scene.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" })];
    } else {
      animations = playTimeline(refs, buildTimeline(PHASES, (phase, t, u) => openingFrame(phase, t, u, geometry)));
      later(go, NAVIGATE_AT);
      later(release, EXIT_AT);
    }

    if (animations[0]) animations[0].finished.then(finish, () => {});
    else finish();
    later(finish, SAFETY_MS);
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      animations.forEach((animation) => animation.cancel());
    };
  }, [geometry, journey, onDone, refs]);

  return <JournalStage journey={journey} geometry={geometry} place={journey.reduced ? geometry.closed : geometry.start} refs={refs} rootRef={rootRef} reduced={journey.reduced} />;
}

/* ------------------------------------------------------------------------------------------ */

/** Fournit `openJournal(journey)` aux cartes du hub ; la scène elle-même est `TripJournalTransition`. */
export function TripJournalProvider({ children }) {
  const [journey, setJourney] = useState(null);
  const activeRef = useRef(false);

  /** Renvoie `true` si la cinématique démarre : c'est alors elle qui navigue vers `details.to`. */
  const openJournal = useCallback((details) => {
    if (typeof window === "undefined" || !details?.tripId || !details.to || !details.trip || activeRef.current) return false;
    activeRef.current = true;
    setJourney({ ...details, key: `${details.tripId}:${Date.now()}`, originPath: window.location.pathname, reduced: prefersReducedMotion() });
    return true;
  }, []);
  const close = useCallback(() => {
    activeRef.current = false;
    setJourney(null);
  }, []);
  const value = useMemo(() => ({ journey, openJournal, close }), [journey, openJournal, close]);

  return <JournalContext.Provider value={value}>{children}</JournalContext.Provider>;
}

/** Côté carte : à appeler au clic ; si elle renvoie `true`, empêcher la navigation du lien. */
export function useTripJournal() {
  return useContext(JournalContext)?.openJournal;
}

/** Vrai pendant qu'une ouverture est jouée (la fermeture, `TripJournalStow`, s'efface alors). */
export function useTripJournalActive() {
  return Boolean(useContext(JournalContext)?.journey);
}

/** Portail global de la cinématique, monté une seule fois dans `App.jsx`. */
export default function TripJournalTransition() {
  const context = useContext(JournalContext);
  const { pathname } = useLocation();
  const journey = context?.journey;
  const close = context?.close;

  // Navigation ailleurs pendant l'ouverture (retour, redirection) : la scène s'efface aussitôt.
  useEffect(() => {
    if (journey && pathname !== journey.originPath && !pathname.startsWith(`/trip/${journey.tripId}`)) close();
  }, [pathname, journey, close]);

  if (!journey) return null;
  return <JournalScene key={journey.key} journey={journey} onDone={close} />;
}
