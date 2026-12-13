import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cubicBezier } from "framer-motion";
import { useLocation } from "react-router-dom";
import { useTrip } from "../../contexts/TripContext";
import { todayISO } from "../../utils/tripStatus";
import {
  buildTimeline,
  clamp,
  computeGeometry,
  JournalStage,
  mix,
  paintJournal,
  playTimeline,
  prefersReducedMotion,
  useJournalRefs,
  useTripJournalActive,
} from "./TripJournalTransition";

/*
 * Fermeture et rangement du carnet, d'un voyage (`/trip/:tripId/*`) vers l'accueil des voyages (`/`).
 * Inverse de `TripJournalTransition`, dont elle réutilise la scène.
 *
 * Déclenchée uniquement par une navigation `/trip/:id/…` → `/` (bouton « Mes voyages », logo,
 * retour du navigateur) : jamais entre les onglets d'un voyage, vers `/account`, ni au chargement.
 * L'accueil est déjà monté dessous ; la scène le recouvre d'abord, puis s'efface sur lui.
 *
 *  0. Apparition (180 ms) : le carnet ouvert grand format se pose (inverse de la révélation).
 *  1. Refermeture (420 ms) : la couverture pivote sur sa reliure (`rotateY` → 0) et se referme.
 *  2. Rangement (280 ms) : le carnet fermé rejoint la carte du voyage dans la grille, mesurée à cet
 *     instant (`[data-trip-card]`), tandis que le fond s'efface. La scène ne capte plus aucun clic
 *     dès le début du rangement. Carte hors écran : le carnet glisse vers elle sous le bord bas ;
 *     carte absente (filtre, chargement) : il rapetisse au centre en s'estompant.
 *
 * Mouvement réduit : simple fondu de 200 ms du fond vers l'accueil.
 */

const ENTER = { name: "enter", ms: 180, ease: cubicBezier(0.22, 1, 0.36, 1) };
const CLOSE = { name: "close", ms: 420, ease: cubicBezier(0.5, 0, 0.25, 1) }; // couverture rigide : départ doux, claquement amorti
const STOW = { name: "stow", ms: 280, ease: cubicBezier(0.32, 0.72, 0, 1) };
const SAFETY_MS = 2000;
const TRIP_PATH = /^\/trip\/([^/]+)/;

/** Dernier voyage affiché, renseigné par `TripJournalMemory` (le contexte du voyage disparaît avec ses routes). */
let lastTrip = null;

/** À monter sous `TripContextProvider` : retient le voyage affiché pour pouvoir dessiner son carnet en partant. */
export function TripJournalMemory() {
  const context = useTrip();
  const trip = context?.trip;
  const tripId = context?.tripId;
  const role = context?.role;
  useEffect(() => {
    if (tripId && trip?.title) lastTrip = { ...trip, id: tripId, role: role ?? trip.role };
  }, [trip, tripId, role]);
  return null;
}

function findCard(tripId) {
  if (typeof CSS === "undefined" || !CSS.escape) return null;
  return document.querySelector(`[data-trip-card="${CSS.escape(tripId)}"]`);
}

/** Taille probable d'une carte de la grille du hub (1, 2 ou 3 colonnes), si elle n'est pas encore montée. */
function estimateCardSize() {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const padding = vw >= 768 ? 40 : vw >= 640 ? 32 : 20;
  const inner = Math.min(Math.min(vw, 1280) - padding * 2, 1152);
  const columns = vw >= 1280 ? 3 : vw >= 640 ? 2 : 1;
  return { width: (inner - (columns - 1) * 16) / columns, height: 280 };
}

/** Destination du rangement, mesurée au début de la phase 2. */
function stowTarget(tripId, { width, height, closed }) {
  const vh = window.innerHeight;
  const card = findCard(tripId);
  const rect = card?.getBoundingClientRect();
  if (rect && rect.width > 0 && rect.height > 0) {
    // Centre du carnet sur le centre de la carte, largeur de la carte (échelle uniforme).
    const scale = rect.width / width;
    const place = { x: rect.left + rect.width / 2 - width / 2, y: rect.top + rect.height / 2 - height / 2, scale };
    if (rect.bottom > 0 && rect.top < vh) return { card, place, onScreen: true };
    // Carte plus bas dans la page : le carnet glisse vers elle et passe sous le bord de l'écran.
    const below = rect.top >= vh;
    return { card: null, place: { ...place, y: below ? vh + height * 0.1 : -height * 1.1, scale: scale * 0.9 }, onScreen: false };
  }
  return { card: null, place: { ...closed, scale: closed.scale * 0.55 }, onScreen: false };
}

function StowScene({ stow, onDone }) {
  const rootRef = useRef(null);
  const refs = useJournalRefs();
  const [geometry] = useState(() => computeGeometry(null, findCard(stow.trip.id)?.getBoundingClientRect() ?? estimateCardSize()));
  const journey = useMemo(() => ({ trip: stow.trip, today: todayISO(), color: stow.trip.primary_color, lifted: false, imageFailed: false }), [stow.trip]);

  useLayoutEffect(() => {
    const { open, closed, reveal, angle } = geometry;
    let animations = [];
    let hiddenCard = null;
    let cancelled = false;
    const release = () => { if (rootRef.current) rootRef.current.style.pointerEvents = "none"; };
    const showCard = () => {
      hiddenCard?.removeAttribute("data-journal-hidden");
      hiddenCard = null;
    };
    const finish = () => {
      if (cancelled) return;
      showCard();
      onDone();
    };
    const replace = (next) => {
      const previous = animations;
      animations = next;
      previous.forEach((animation) => animation.cancel()); // après le départ des suivantes : aucune image vide
    };

    const canAnimate = typeof rootRef.current?.animate === "function";
    if (stow.reduced || !canAnimate) {
      release();
      if (canAnimate) {
        refs.scene.current.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 200, fill: "forwards" }); // aucun carnet : fond seul
        animations = [refs.backdrop.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" })];
      }
      if (animations[0]) animations[0].finished.then(finish, () => {});
      else finish();
    } else {
      // Phases 0 et 1 : le carnet ouvert apparaît sur un fond opaque, puis se referme au centre.
      const closing = buildTimeline([ENTER, CLOSE], (phase, t) => {
        const entering = phase === "enter";
        return paintJournal({
          place: entering ? mix(reveal, open, t) : mix(open, closed, t),
          degrees: entering ? angle : angle * (1 - t),
          angle,
          backdrop: 1,
          scene: entering ? t : 1,
          faces: entering ? clamp(t * 2 - 1) : 1,
        });
      });
      animations = playTimeline(refs, closing);

      animations[0]?.finished.then(() => {
        if (cancelled) return;
        // Phase 2 : la carte est mesurée maintenant, l'accueil ayant eu le temps de se monter.
        const target = stowTarget(stow.trip.id, geometry);
        if (target.card) {
          hiddenCard = target.card;
          hiddenCard.setAttribute("data-journal-hidden", ""); // la vraie carte n'apparaît qu'à l'arrivée
        }
        release();
        replace(playTimeline(refs, buildTimeline([STOW], (phase, t, u) => {
          const hump = Math.sin(Math.PI * t);
          return paintJournal({
            place: mix(closed, target.place, t),
            tilt: hump * 5,
            hump,
            degrees: 0,
            angle,
            backdrop: 1 - u,
            // Posé sur sa carte, identique au pixel près : aucune raison de s'estomper.
            scene: target.onScreen ? 1 : 1 - clamp((t - 0.35) / 0.65),
            lift: 1 - t,
          });
        })));
        animations[0]?.finished.then(finish, () => {});
      }, () => {});
    }

    const safety = window.setTimeout(finish, SAFETY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(safety);
      animations.forEach((animation) => animation.cancel());
      showCard();
    };
  }, [geometry, onDone, refs, stow]);

  return <JournalStage journey={journey} geometry={geometry} place={geometry.reveal} refs={refs} rootRef={rootRef} reduced={stow.reduced} />;
}

/** Portail global de la fermeture, monté une seule fois dans `App.jsx` à côté de `TripJournalTransition`. */
export default function TripJournalStow() {
  const { pathname } = useLocation();
  const previousRef = useRef(pathname); // chargement initial : pas de chemin précédent, pas de fermeture
  const opening = useTripJournalActive();
  const [stow, setStow] = useState(null);
  const close = useMemo(() => () => setStow(null), []);

  // Effet de mise en page : la scène couvre l'accueil avant sa première peinture.
  useLayoutEffect(() => {
    const from = previousRef.current;
    previousRef.current = pathname;
    if (from === pathname) return;
    if (pathname !== "/") {
      setStow(null); // navigation ailleurs pendant le rangement : la scène s'efface
      return;
    }
    const tripId = from.match(TRIP_PATH)?.[1];
    // Une ouverture en cours (retour pendant la cinématique) se fond déjà dans l'accueil.
    if (!tripId || opening || lastTrip?.id !== tripId) return;
    setStow({ key: `${tripId}:${Date.now()}`, trip: lastTrip, reduced: prefersReducedMotion() });
  }, [pathname, opening]);

  if (!stow) return null;
  return <StowScene key={stow.key} stow={stow} onDone={close} />;
}
