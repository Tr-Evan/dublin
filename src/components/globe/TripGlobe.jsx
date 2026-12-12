import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import cn from "../ui/cn";
import { loadWorldLand, supportsWebGL } from "./worldLand";

const FlatGlobe = lazy(() => import("./FlatGlobe"));

export function GlobeSkeleton({ className = "" }) {
  return (
    <div role="status" className={cn("grid place-items-center", className)}>
      <span className="sr-only">Chargement de la carte…</span>
      <div aria-hidden="true" className="relative aspect-square h-[78%] max-h-full">
        <div className="ui-skeleton absolute inset-0 rounded-full" />
        <div className="absolute inset-[9%] rounded-full border border-dashed border-line-strong opacity-60" />
        <div className="absolute inset-[24%] rounded-full border border-dashed border-line opacity-60" />
      </div>
    </div>
  );
}

/**
 * Globe des voyages : Three.js chargé à la demande, repli SVG si WebGL manque ou se perd.
 * `pins` : [{ id, lat, lng, color, title, destination }] ; `focusRequest` : { lat, lng, key } pour pivoter.
 */
export default function TripGlobe({ pins, activeId, focusRequest, initialView, onHover, onSelect, className = "" }) {
  const containerRef = useRef(null);
  const engineRef = useRef(null);
  const labelsRef = useRef(new Map());
  const callbacksRef = useRef({ onHover, onSelect });
  const initialViewRef = useRef(initialView);
  const reducedMotion = useReducedMotion();
  const reducedMotionRef = useRef(reducedMotion);
  const [webgl, setWebgl] = useState(supportsWebGL);
  const [ready, setReady] = useState(false);

  useEffect(() => { callbacksRef.current = { onHover, onSelect }; }, [onHover, onSelect]);

  useEffect(() => {
    if (!webgl) return undefined;
    let disposed = false;
    let engine = null;
    Promise.all([import("./globeEngine"), loadWorldLand()])
      .then(([{ createGlobeEngine }, land]) => {
        if (disposed || !containerRef.current) return;
        engine = createGlobeEngine(containerRef.current, {
          land,
          initialView: initialViewRef.current,
          reducedMotion: Boolean(reducedMotionRef.current),
          onHover: (id) => callbacksRef.current.onHover?.(id),
          onSelect: (id) => callbacksRef.current.onSelect?.(id),
          onContextLost: () => setWebgl(false),
        });
        engineRef.current = engine;
        labelsRef.current.forEach((element, id) => engine.setLabelElement(id, element));
        setReady(true);
      })
      .catch(() => { if (!disposed) setWebgl(false); });
    return () => {
      disposed = true;
      engine?.dispose();
      engineRef.current = null;
      setReady(false);
    };
  }, [webgl]);

  useEffect(() => { if (ready) engineRef.current?.setPins(pins); }, [ready, pins]);
  useEffect(() => { if (ready) engineRef.current?.setActive(activeId); }, [ready, activeId]);
  useEffect(() => {
    if (ready && focusRequest) engineRef.current?.focus(focusRequest.lat, focusRequest.lng);
  }, [ready, focusRequest]);

  const registerLabel = useCallback((id) => (element) => {
    if (element) labelsRef.current.set(id, element);
    else labelsRef.current.delete(id);
    engineRef.current?.setLabelElement(id, element);
  }, []);

  if (!webgl) {
    return (
      <div className={cn("relative", className)}>
        <Suspense fallback={<GlobeSkeleton className="absolute inset-0" />}>
          <FlatGlobe pins={pins} activeId={activeId} focusTarget={focusRequest} onHover={onHover} onSelect={onSelect} reducedMotion={reducedMotion} />
        </Suspense>
      </div>
    );
  }

  return (
    <div className={cn("relative", className)}>
      <div ref={containerRef} className="absolute inset-0" />
      {!ready && <GlobeSkeleton className="absolute inset-0" />}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {pins.map((pin) => {
          const highlighted = pin.id === activeId;
          return (
            <div key={pin.id} ref={registerLabel(pin.id)} className="absolute left-0 top-0 opacity-0 transition-opacity duration-200 will-change-transform" style={{ pointerEvents: "none" }}>
              <button
                type="button"
                tabIndex={-1}
                onMouseEnter={() => onHover?.(pin.id)}
                onMouseLeave={() => onHover?.(null)}
                onFocus={() => onHover?.(pin.id)}
                onBlur={() => onHover?.(null)}
                onClick={() => onSelect?.(pin.id)}
                className={cn(
                  "absolute bottom-3 left-0 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border bg-elevated/95 font-semibold text-fg shadow-soft-sm backdrop-blur transition-all duration-200",
                  highlighted ? "scale-105 border-primary-border px-3 py-1.5 text-xs shadow-soft" : "border-line px-2.5 py-1 text-[11px]",
                )}
                style={highlighted ? { borderColor: pin.color } : undefined}
              >
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: pin.color }} />
                <span className="max-w-[9rem] truncate">{pin.title}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
