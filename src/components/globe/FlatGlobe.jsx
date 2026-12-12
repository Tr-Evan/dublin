import { useEffect, useMemo, useRef, useState } from "react";
import { geoDistance, geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import { GLOBE_PALETTE, loadWorldLand } from "./worldLand";

const SIZE = 500;
const RADIUS = 228;
const graticule = geoGraticule10();

function shortestLongitude(from, to) {
  return from + ((((to - from) % 360) + 540) % 360) - 180;
}

/** Repli 2D (SVG orthographique) quand WebGL est indisponible : mêmes interactions, sans GPU. */
export default function FlatGlobe({ pins, activeId, focusTarget, onHover, onSelect, reducedMotion }) {
  const [land, setLand] = useState(null);
  const [rotation, setRotation] = useState(() => [-(focusTarget?.lng ?? 8), -(focusTarget?.lat ?? 28)]);
  const rotationRef = useRef(rotation);
  const dragRef = useRef(null);

  useEffect(() => {
    let active = true;
    loadWorldLand().then((feature) => { if (active) setLand(feature); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => { rotationRef.current = rotation; }, [rotation]);

  // Rotation animée vers le voyage mis en avant.
  useEffect(() => {
    if (!focusTarget) return undefined;
    const [startLng, startLat] = rotationRef.current;
    const endLng = shortestLongitude(startLng, -focusTarget.lng);
    const endLat = Math.max(-70, Math.min(70, -focusTarget.lat));
    if (reducedMotion) {
      setRotation([endLng, endLat]);
      return undefined;
    }
    let frame = 0;
    const startedAt = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - startedAt) / 750);
      const eased = 1 - (1 - progress) ** 3;
      setRotation([startLng + (endLng - startLng) * eased, startLat + (endLat - startLat) * eased]);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [focusTarget, reducedMotion]);

  const projection = useMemo(() => geoOrthographic().scale(RADIUS).translate([SIZE / 2, SIZE / 2]).rotate(rotation).clipAngle(90), [rotation]);
  const path = useMemo(() => geoPath(projection), [projection]);
  const center = [-rotation[0], -rotation[1]];

  function handlePointerDown(event) {
    dragRef.current = { x: event.clientX, y: event.clientY, rotation: rotationRef.current };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const factor = 180 / Math.max(event.currentTarget.clientWidth, 320);
    setRotation([drag.rotation[0] + (event.clientX - drag.x) * factor, Math.max(-70, Math.min(70, drag.rotation[1] - (event.clientY - drag.y) * factor))]);
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full cursor-grab touch-pan-y select-none active:cursor-grabbing"
      role="img"
      aria-label="Carte de vos voyages"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <defs>
        <radialGradient id="flat-globe-ocean" cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor={GLOBE_PALETTE.oceanLight} />
          <stop offset="100%" stopColor={GLOBE_PALETTE.oceanDeep} />
        </radialGradient>
      </defs>
      <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="url(#flat-globe-ocean)" />
      <path d={path(graticule) ?? undefined} fill="none" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="0.6" />
      {land && <path d={path(land) ?? undefined} fill={GLOBE_PALETTE.sand} stroke={GLOBE_PALETTE.stroke} strokeWidth="0.8" strokeLinejoin="round" />}
      {pins.map((pin) => {
        if (geoDistance([pin.lng, pin.lat], center) > Math.PI / 2 - 0.08) return null;
        const [x, y] = projection([pin.lng, pin.lat]);
        const highlighted = pin.id === activeId;
        return (
          <g
            key={pin.id}
            transform={`translate(${x} ${y})`}
            className="cursor-pointer"
            onPointerDown={(event) => event.stopPropagation()}
            onMouseEnter={() => onHover?.(pin.id)}
            onMouseLeave={() => onHover?.(null)}
            onClick={() => onSelect?.(pin.id)}
          >
            <circle r={highlighted ? 16 : 11} fill={pin.color} fillOpacity="0.18" />
            <circle r={highlighted ? 7 : 5} fill={pin.color} stroke="#fffaf2" strokeWidth="2" />
            {highlighted && (
              <text y={-16} textAnchor="middle" className="fill-[#1e2430] text-[13px] font-semibold" paintOrder="stroke" stroke="#fffaf2" strokeWidth="4" strokeLinejoin="round">
                {pin.title}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
