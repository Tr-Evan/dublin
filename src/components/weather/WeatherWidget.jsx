import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Cloud, CloudFog, CloudRain, CloudSnow, CloudSun, LoaderCircle, Sun, Sunrise, Sunset, Thermometer, ThermometerSun, Wind, Zap } from "lucide-react";
import { weatherConditions } from "../../services/weatherService";
import cn from "../ui/cn";
import WeatherScene, { getWeatherScene } from "./WeatherScene";
import "./weather.css";

const weatherIcons = {
  sun: Sun,
  "cloud-sun": CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  rain: CloudRain,
  snow: CloudSnow,
  storm: Zap,
};

function describe(code) {
  const condition = weatherConditions[code] ?? { label: "Conditions variables", icon: "cloud" };
  return { label: condition.label, Icon: weatherIcons[condition.icon] ?? Cloud };
}

function formatDay(date, options) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", options);
}

/** Date du jour à destination : la première prévision d'un cache ancien n'est pas « aujourd'hui ». */
function todayAt(timeZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone ?? undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return "";
  }
}

const show = (value, unit) => (value === null || value === undefined ? "—" : `${value}${unit}`);

function Detail({ icon: Icon, label, value }) {
  return (
    <div className="wx-chip min-w-0 rounded-2xl px-3 py-2.5">
      <dt className="wx-muted flex items-center gap-1.5 text-[11px] font-medium"><Icon size={13} aria-hidden="true" className="shrink-0" />{label}</dt>
      <dd className="mt-1 text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export default function WeatherWidget({ destination, weather, loading, error, stale }) {
  const [selectedDate, setSelectedDate] = useState(null);
  const forecast = weather?.forecast ?? [];
  const day = forecast.find((item) => item.date === selectedDate) ?? forecast[0];
  const isFirstDay = day && day === forecast[0];
  const today = todayAt(weather?.timezone);

  const code = !weather ? null : isFirstDay ? weather.current.code : day?.code;
  const scene = getWeatherScene(code);
  const { label, Icon } = describe(code);
  const updatedAt = weather?.updatedAt
    ? new Date(weather.updatedAt).toLocaleString("fr-FR", stale ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" })
    : "";

  return (
    <section aria-label={`Météo à ${destination}`} className={cn("wx-card relative isolate flex h-full min-w-0 flex-col gap-4 overflow-hidden rounded-3xl p-5 sm:p-6", `wx-${scene}`)}>
      <WeatherScene scene={scene} />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">Météo · {destination}</h2>
          <p className="wx-muted mt-0.5 text-xs">{stale ? "Dernière prévision enregistrée" : "Prévisions à 7 jours"}</p>
        </div>
        <Icon size={24} aria-hidden="true" className="shrink-0" />
      </div>

      {loading && !weather ? (
        <p role="status" className="flex min-h-40 items-center gap-3 text-sm"><LoaderCircle size={19} className="animate-spin" />Récupération de la météo…</p>
      ) : day ? (
        <>
          <div aria-live="polite" className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
            <div className="flex items-center gap-3">
              <Icon size={44} strokeWidth={1.4} aria-hidden="true" className="shrink-0" />
              <div>
                <p className="text-5xl font-semibold leading-none tracking-tight tabular-nums">{isFirstDay ? weather.current.temperature : day.maximum}°</p>
                <p className="mt-1.5 text-sm font-semibold">{label}</p>
              </div>
            </div>
            <p className="wx-muted text-right text-xs leading-5">
              <span className="block capitalize">{day.date === today ? "Aujourd'hui" : formatDay(day.date, { weekday: "long", day: "numeric", month: "long" })}</span>
              {day.minimum}° — {day.maximum}°
            </p>
          </div>

          <div role="group" aria-label="Choisir un jour" className="grid grid-cols-7 gap-1">
            {forecast.map((item) => {
              const itemCondition = describe(item.code);
              const selected = item === day;
              return (
                <button
                  key={item.date}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${formatDay(item.date, { weekday: "long", day: "numeric", month: "long" })} : ${itemCondition.label}, de ${item.minimum} à ${item.maximum} degrés`}
                  onClick={() => setSelectedDate(item.date)}
                  className="wx-chip flex min-w-0 flex-col items-center gap-1 rounded-2xl py-2.5 transition-colors"
                >
                  <span className="text-[11px] font-semibold capitalize">{item.date === today ? "Auj." : formatDay(item.date, { weekday: "short" }).replace(".", "")}</span>
                  <itemCondition.Icon size={17} aria-hidden="true" />
                  <span className="text-xs font-semibold tabular-nums">{item.maximum}°</span>
                  <span className="wx-muted text-[11px] tabular-nums">{item.minimum}°</span>
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.dl
              key={day.date}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="grid grid-cols-2 gap-1.5 sm:grid-cols-3"
            >
              <Detail icon={Thermometer} label="Min / max" value={`${day.minimum}° / ${day.maximum}°`} />
              <Detail
                icon={ThermometerSun}
                label="Ressenti"
                value={isFirstDay ? `${weather.current.feelsLike}°` : day.feelsLikeMin === null || day.feelsLikeMin === undefined ? "—" : `${day.feelsLikeMin}° / ${day.feelsLikeMax}°`}
              />
              <Detail icon={CloudRain} label="Risque de pluie" value={show(day.precipitationChance ?? (isFirstDay ? weather.today.precipitationChance : null), " %")} />
              <Detail icon={Wind} label={isFirstDay ? "Vent" : "Vent max."} value={show(isFirstDay ? weather.current.windSpeed : day.windSpeed, " km/h")} />
              <Detail icon={Sunrise} label="Lever" value={day.sunrise ?? "—"} />
              <Detail icon={Sunset} label="Coucher" value={day.sunset ?? "—"} />
            </motion.dl>
          </AnimatePresence>

          <p className="wx-muted mt-auto text-[11px]">Open-Meteo · actualisée {stale ? "le" : "à"} {updatedAt}</p>
        </>
      ) : (
        <div className="min-h-40">
          <p className="text-sm font-semibold">Prévisions indisponibles pour le moment.</p>
          <p className="wx-muted mt-2 text-xs leading-5">La météo sera affichée dès que la destination sera reconnue.</p>
        </div>
      )}
      {error && <p role="status" className="wx-chip rounded-xl px-3 py-2 text-xs leading-5">{error}</p>}
    </section>
  );
}
