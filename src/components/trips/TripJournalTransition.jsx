import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { animate } from "framer-motion";
import { useLocation } from "react-router-dom";
import { CalendarDays, MapPin } from "lucide-react";
import { DEFAULT_PRIMARY_COLOR, getTripThemeStyle } from "../../utils/tripTheme";

/*
 * Ouverture du carnet de cuir, du hub vers `/trip/:tripId`.
 *
 * La scène vit au niveau de l'application (montée dans `App.jsx`), hors de l'arbre des routes :
 * le hub peut être démonté par la navigation sans interrompre la cinématique. Elle n'est lancée que
 * par un clic volontaire sur une carte du hub (`TripHubCard`), jamais au rechargement direct ni
 * lors des changements d'onglets internes.
 *
 * Trois temps, uniquement `transform` / `opacity` (compositeur GPU) :
 *  1. Décollage (280 ms) : le carnet part du rectangle exact de la carte et se pose au centre.
 *  2. Ouverture (500 ms) : la couverture pivote sur sa reliure (`rotateY` 0 → -155°, -135° sur
 *     téléphone) ; le carnet recule juste assez pour que la double page tienne dans l'écran.
 *  3. Révélation (220 ms) : la page de garde s'agrandit et se fond dans le tableau de bord, déjà
 *     monté dessous. La scène ne capte plus aucun clic dès le début de cette sortie.
 *
 * Mouvement réduit : simple fondu de 200 ms de la page de garde.
 */

const JournalContext = createContext(null);

const PERSPECTIVE = 1800;
const PAGE_RATIO = 1.38; // entre A5 (1,414) et B5 (1,419), un peu plus trapu pour l'écran
const LIFT = { duration: 0.28, ease: [0.22, 1, 0.36, 1] };
const OPEN = { duration: 0.5, ease: [0.55, 0.05, 0.2, 1] }; // couverture rigide : départ lourd, arrivée posée
const REVEAL = { duration: 0.22, ease: [0.4, 0, 0.2, 1] };
const BACKDROP_OPACITY = 0.92;
const SAFETY_MS = 2200;

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (from, to, t) => from + (to - from) * t;

function prefersReducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Plus grande échelle pour laquelle la double page ouverte tient dans l'écran, perspective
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

function computeGeometry(rect) {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const phone = vw < 640;
  const angle = phone ? 135 : 155;
  const margin = phone ? 12 : 32;

  let width = phone ? Math.min(vw * 0.88, 360) : vw < 1024 ? 380 : 440;
  let height = width * PAGE_RATIO;
  const maxHeight = vh * (phone ? 0.7 : 0.74);
  if (height > maxHeight) {
    height = maxHeight;
    width = height / PAGE_RATIO;
  }

  // Transformations appliquées autour du centre du carnet : (x, y) = coin haut-gauche non mis à l'échelle.
  const closed = { x: (vw - width) / 2, y: (vh - height) / 2, scale: 1 };
  const visible = rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < vh;
  const start = visible
    ? {
        x: rect.left + rect.width / 2 - width / 2,
        y: rect.top + rect.height / 2 - height / 2,
        // Échelle uniforme (texte jamais déformé) : moyenne entre largeur et hauteur de la carte.
        scale: clamp(Math.sqrt((rect.width / width) * (rect.height / height)), 0.25, 1.2),
      }
    : { x: closed.x, y: closed.y + 24, scale: 0.86 };

  const fit = fitOpenSpread({ vw, vh, width, height, angle, margin });
  const open = { x: fit.spine - width / 2 + (fit.scale * width) / 2, y: closed.y, scale: fit.scale };
  const reveal = { ...open, scale: open.scale * (phone ? 1.3 : 1.12) };

  return { width, height, angle, start, closed, open, reveal };
}

/* ------------------------------------------------------------------------------------------ */

/** Page de garde : papier crème, pli de reliure, titre, dates et tampon de destination. */
function Flyleaf({ journey }) {
  const { Motif } = journey;
  return (
    <div className="journal-paper absolute inset-0 overflow-hidden rounded-r-[10px] rounded-l-[3px]">
      <div className="journal-fold absolute inset-y-0 left-0 w-10" />
      <div className="journal-edge absolute inset-y-2 right-0 w-1.5" />
      <div className="relative flex h-full flex-col px-[9%] pb-[8%] pt-[11%] text-[#2c2419]">
        <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-[color:var(--color-primary-text,var(--color-primary))]">Carnet de voyage</p>
        <span aria-hidden="true" className="mt-3 block h-px w-12 bg-[#2c2419]/25" />
        <h2 className="mt-5 break-words font-display text-[clamp(1.5rem,5.4vw,2.1rem)] font-semibold leading-[1.08] tracking-tight">{journey.title}</h2>
        <p className="mt-4 flex items-center gap-2 text-sm text-[#2c2419]/75">
          <MapPin size={14} aria-hidden="true" className="shrink-0" />
          <span className="truncate">{journey.destination}</span>
        </p>
        {journey.dates && (
          <p className="mt-1.5 flex items-center gap-2 text-sm text-[#2c2419]/75">
            <CalendarDays size={14} aria-hidden="true" className="shrink-0" />
            {journey.dates}
          </p>
        )}

        <div className="mt-auto flex items-end justify-between gap-4">
          {journey.image ? (
            <span className="journal-photo block w-[44%] -rotate-3">
              <img src={journey.image} alt="" className="aspect-[4/3] w-full object-cover" onError={(event) => { event.currentTarget.parentElement.style.display = "none"; }} />
            </span>
          ) : <span />}
          <span className="journal-stamp grid aspect-square w-[34%] max-w-[7.5rem] shrink-0 rotate-[-9deg] place-items-center rounded-full">
            <span className="flex flex-col items-center gap-1 text-center">
              {Motif && <Motif size={26} strokeWidth={1.4} aria-hidden="true" />}
              <span className="max-w-[5.5rem] truncate text-[8px] font-bold uppercase tracking-[0.18em]">{journey.destination}</span>
            </span>
          </span>
        </div>
        <p className="mt-5 text-[9px] font-semibold uppercase tracking-[0.26em] text-[#2c2419]/40">HeyHans · Concierge de voyage</p>
      </div>
    </div>
  );
}

/** Couverture rigide en cuir : recto (cuir grainé, reliure, piqûre, cachet) et verso (garde). */
function Cover({ journey, coverRef, frontRef, backRef, frontShadeRef, backShadeRef }) {
  const { Motif } = journey;
  return (
    <div ref={coverRef} className="journal-3d absolute inset-0" style={{ transformOrigin: "left center", willChange: "transform" }}>
      <div ref={frontRef} className="journal-face journal-leather absolute inset-0 overflow-hidden rounded-r-[12px] rounded-l-[4px]">
        <span className="journal-spine absolute inset-y-0 left-0 w-[9%]" />
        {[16, 30, 70, 84].map((top) => <span key={top} className="journal-rib absolute left-0 w-[9%]" style={{ top: `${top}%` }} />)}
        <span className="journal-stitch absolute inset-y-[3.5%] left-[12%] right-[4.5%] rounded-[8px]" />
        <div className="relative flex h-full flex-col items-center px-[16%] pb-[14%] pt-[18%] text-center">
          <p className="journal-emboss text-[10px] font-semibold uppercase tracking-[0.34em]">Carnet de voyage</p>
          {Motif && <Motif size={34} strokeWidth={1.1} aria-hidden="true" className="journal-emboss-icon mt-6" />}
          <h2 className="journal-emboss mt-6 break-words font-display text-[clamp(1.45rem,5.2vw,2rem)] font-semibold leading-[1.1]">{journey.title}</h2>
          <p className="journal-emboss mt-3 text-[11px] font-semibold uppercase tracking-[0.22em]">{journey.destination}</p>
          <span className="journal-seal mt-auto grid h-[3.4rem] w-[3.4rem] place-items-center font-display text-xl font-semibold">{journey.seal}</span>
        </div>
        <span ref={frontShadeRef} className="absolute inset-0 bg-black opacity-0" />
      </div>
      <div ref={backRef} className="journal-face journal-endpaper absolute inset-0 overflow-hidden rounded-l-[12px] rounded-r-[4px]" style={{ transform: "rotateY(180deg)" }}>
        <span className="journal-fold journal-fold--right absolute inset-y-0 right-0 w-10" />
        <span className="absolute inset-x-[14%] top-[12%] text-center font-display text-sm italic text-[#2c2419]/55">Ex-libris</span>
        <span ref={backShadeRef} className="absolute inset-0 bg-black opacity-60" />
      </div>
    </div>
  );
}

function JournalScene({ journey, onDone }) {
  const rootRef = useRef(null);
  const backdropRef = useRef(null);
  const sceneRef = useRef(null);
  const bookRef = useRef(null);
  const liftShadowRef = useRef(null);
  const floorShadowRef = useRef(null);
  const castRef = useRef(null);
  const coverRef = useRef(null);
  const frontRef = useRef(null);
  const backRef = useRef(null);
  const frontShadeRef = useRef(null);
  const backShadeRef = useRef(null);
  const [geometry] = useState(() => computeGeometry(journey.rect));
  const theme = useMemo(() => getTripThemeStyle(journey.color || DEFAULT_PRIMARY_COLOR, "light"), [journey.color]);

  useLayoutEffect(() => {
    const { start, closed, open, reveal, angle } = geometry;
    let controls = null;
    let cancelled = false;
    const style = (ref, value) => { if (ref.current) Object.assign(ref.current.style, value); };
    const place = ({ x, y, scale }, extra = "") => style(bookRef, { transform: `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, ${scale})${extra}` });
    const mix = (from, to, t) => ({ x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t), scale: lerp(from.scale, to.scale, t) });
    const run = (options, paint) => new Promise((resolve) => {
      controls = animate(0, 1, { ...options, onUpdate: paint, onComplete: resolve });
    });

    function paintLift(t) {
      // Léger basculement vers l'œil pendant le décollage, l'ombre s'allonge puis se resserre.
      place(mix(start, closed, t), ` rotateX(${Math.sin(t * Math.PI) * 7}deg)`);
      style(backdropRef, { opacity: String(BACKDROP_OPACITY * clamp(t * 1.6)) });
      style(liftShadowRef, { opacity: String(0.45 + 0.55 * t), transform: `translate3d(0, ${18 + Math.sin(t * Math.PI) * 18}px, -2px) scale(${1 + Math.sin(t * Math.PI) * 0.06})` });
    }

    function paintOpen(t) {
      const degrees = angle * t;
      const cos = Math.cos((degrees * Math.PI) / 180);
      place(mix(closed, open, t));
      style(coverRef, { transform: `translateZ(1px) rotateY(${-degrees}deg)` });
      // Recto : s'assombrit en se détournant de la lumière. Verso (garde) : s'éclaire en se posant.
      style(frontShadeRef, { opacity: String(0.5 * clamp(degrees / 90)) });
      style(backShadeRef, { opacity: String(0.6 * (1 - clamp((degrees - 90) / (angle - 90)))) });
      // Ombre de la couverture sur la page, puis sur la table une fois passée la verticale.
      style(castRef, { opacity: String(0.55 * Math.sin(Math.PI * clamp(degrees / 120))) });
      style(floorShadowRef, { opacity: String(clamp(-cos * 1.4)), transform: `translateZ(-2px) scaleX(${Math.max(0, -cos)})` });
    }

    function paintReveal(t) {
      place(mix(open, reveal, t));
      style(sceneRef, { opacity: String(1 - t) });
      style(backdropRef, { opacity: String(BACKDROP_OPACITY * (1 - t)) });
      const coverFade = String(1 - clamp(t * 2));
      style(frontRef, { opacity: coverFade });
      style(backRef, { opacity: coverFade });
    }

    async function play() {
      if (journey.reduced) {
        place(closed);
        style(backdropRef, { opacity: "0" });
        style(rootRef, { pointerEvents: "none" });
        await run({ duration: 0.2, ease: "easeOut" }, (t) => style(sceneRef, { opacity: String(1 - t) }));
        return;
      }
      paintLift(0);
      paintOpen(0);
      place(start);
      await run(LIFT, paintLift);
      if (cancelled) return;
      await run(OPEN, paintOpen);
      if (cancelled) return;
      // Sortie : plus aucun clic n'est capté par la scène.
      style(rootRef, { pointerEvents: "none" });
      await run(REVEAL, paintReveal);
    }

    play().then(() => { if (!cancelled) onDone(); });
    const safety = window.setTimeout(onDone, SAFETY_MS);
    return () => {
      cancelled = true;
      controls?.stop();
      window.clearTimeout(safety);
    };
  }, [geometry, journey.reduced, onDone]);

  const { width, height } = geometry;
  return createPortal(
    <div ref={rootRef} aria-hidden="true" className="journal-root fixed inset-0 z-[70] overflow-hidden" style={theme}>
      <div ref={backdropRef} className="journal-backdrop absolute inset-0 opacity-0" />
      <div ref={sceneRef} className="absolute inset-0" style={{ perspective: `${PERSPECTIVE}px`, perspectiveOrigin: "50% 50%", willChange: "opacity" }}>
        <div ref={bookRef} className="journal-3d absolute left-0 top-0" style={{ width, height, transformOrigin: "50% 50%", willChange: "transform" }}>
          {journey.reduced ? (
            <Flyleaf journey={journey} />
          ) : (
            <>
              <span ref={liftShadowRef} className="journal-drop absolute inset-0 rounded-[14px]" />
              <span ref={floorShadowRef} className="journal-floor absolute inset-y-0 right-full w-full opacity-0" style={{ transformOrigin: "right center" }} />
              <Flyleaf journey={journey} />
              <span ref={castRef} className="journal-cast pointer-events-none absolute inset-0 rounded-r-[10px] opacity-0" />
              <Cover journey={journey} coverRef={coverRef} frontRef={frontRef} backRef={backRef} frontShadeRef={frontShadeRef} backShadeRef={backShadeRef} />
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------------------------------ */

/** Fournit `openJournal(journey)` aux cartes du hub ; la scène elle-même est `TripJournalTransition`. */
export function TripJournalProvider({ children }) {
  const [journey, setJourney] = useState(null);

  const openJournal = useCallback((details) => {
    if (typeof window === "undefined" || !details?.tripId) return;
    setJourney({ ...details, key: `${details.tripId}:${Date.now()}`, originPath: window.location.pathname, reduced: prefersReducedMotion() });
  }, []);
  const close = useCallback(() => setJourney(null), []);
  const value = useMemo(() => ({ journey, openJournal, close }), [journey, openJournal, close]);

  return <JournalContext.Provider value={value}>{children}</JournalContext.Provider>;
}

/** Côté carte : à appeler au clic, en même temps que la navigation vers `/trip/:tripId`. */
export function useTripJournal() {
  return useContext(JournalContext)?.openJournal;
}

/** Portail global de la cinématique, monté une seule fois dans `App.jsx`. */
export default function TripJournalTransition() {
  const context = useContext(JournalContext);
  const { pathname } = useLocation();
  const journey = context?.journey;
  const close = context?.close;

  // Navigation ailleurs pendant l'ouverture (retour, redirection) : la scène s'efface aussitôt.
  // Le chemin d'origine reste toléré : la navigation du routeur est une transition, appliquée
  // parfois un rendu après le démarrage de la scène.
  useEffect(() => {
    if (journey && pathname !== journey.originPath && !pathname.startsWith(`/trip/${journey.tripId}`)) close();
  }, [pathname, journey, close]);

  if (!journey) return null;
  return <JournalScene key={journey.key} journey={journey} onDone={close} />;
}
