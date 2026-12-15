import { useEffect, useState } from "react";
import { useMap } from "react-leaflet";

const COARSE_POINTER = "(pointer: coarse)";
const HINT_MS = 1400;

/**
 * Carte insérée dans une page qui défile, sur écran tactile : un doigt fait défiler la page
 * (sinon la carte « avale » le défilement), deux doigts déplacent et zooment la carte.
 * Leaflet le permet nativement : sans `dragging`, le conteneur passe en `touch-action: pan-x pan-y`
 * et le pincement (TouchZoom) déplace aussi la carte. `fullGestures` (plein écran) rend le glisser à un doigt.
 */
export default function MapTouchGestures({ fullGestures = false }) {
  const map = useMap();
  const [hint, setHint] = useState(false);

  useEffect(() => {
    if (fullGestures || !window.matchMedia?.(COARSE_POINTER).matches) return undefined;
    map.dragging.disable();
    const container = map.getContainer();
    let timer;
    const onTouchMove = (event) => {
      if (event.touches.length !== 1) {
        setHint(false);
        return;
      }
      setHint(true);
      clearTimeout(timer);
      timer = setTimeout(() => setHint(false), HINT_MS);
    };
    container.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      clearTimeout(timer);
      container.removeEventListener("touchmove", onTouchMove);
      setHint(false);
      map.dragging.enable();
    };
  }, [map, fullGestures]);

  if (!hint) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[900] grid place-items-center bg-black/35 p-6 text-center text-sm font-semibold text-white">
      Utilisez deux doigts pour déplacer la carte
    </div>
  );
}
