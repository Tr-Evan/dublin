import { AnimatePresence, motion } from "framer-motion";

/** Code WMO (Open-Meteo) → ambiance visuelle. */
export function getWeatherScene(code) {
  if (code === 0 || code === 1) return "sun";
  if (code === 2 || code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "neutral";
}

/** Pseudo-hasard stable : les particules ne sautent pas d'un rendu à l'autre. */
const spread = (index, salt) => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const particles = (count) => Array.from({ length: count }, (_, index) => index);

function Rain({ count }) {
  return particles(count).map((index) => {
    const duration = 0.85 + spread(index, 1) * 0.6;
    return (
      <span
        key={index}
        className="wx-drop"
        style={{
          left: `${spread(index, 2) * 100}%`,
          opacity: 0.2 + spread(index, 3) * 0.35,
          animationDuration: `${duration}s`,
          animationDelay: `-${spread(index, 4) * duration}s`,
        }}
      />
    );
  });
}

function Snow() {
  return particles(30).map((index) => {
    const duration = 6 + spread(index, 1) * 6;
    return (
      <span
        key={index}
        className="wx-flake"
        style={{
          left: `${spread(index, 2) * 100}%`,
          opacity: 0.45 + spread(index, 3) * 0.45,
          "--wx-size": `${2.5 + spread(index, 5) * 3.5}px`,
          animationDuration: `${duration}s`,
          animationDelay: `-${spread(index, 4) * duration}s`,
        }}
      />
    );
  });
}

function Clouds({ fog }) {
  return particles(fog ? 4 : 3).map((index) => {
    const duration = (fog ? 46 : 34) + spread(index, 1) * 24;
    return (
      <span
        key={index}
        className="wx-cloudlet"
        style={{
          top: `${fog ? 8 + index * 24 : -6 + index * 22}%`,
          animationDuration: `${duration}s`,
          animationDelay: `-${spread(index, 4) * duration}s`,
        }}
      />
    );
  });
}

const layers = {
  sun: <span className="wx-halo" />,
  cloud: <Clouds />,
  fog: <Clouds fog />,
  rain: <Rain count={36} />,
  snow: <Snow />,
  storm: <><Rain count={44} /><span className="wx-lightning" /></>,
  neutral: null,
};

/** Fond décoratif du widget, en fondu enchaîné d'une ambiance à l'autre. */
export default function WeatherScene({ scene }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <AnimatePresence initial={false}>
        <motion.div
          key={scene}
          className={`wx-${scene} wx-backdrop absolute inset-0 overflow-hidden`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.55 }}
        >
          {layers[scene]}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
