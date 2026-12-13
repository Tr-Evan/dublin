import { Fragment } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BookHeart, Clock3, Hourglass, PartyPopper } from "lucide-react";
import { Link } from "react-router-dom";
import useNow from "../../../hooks/useNow";
import { daysBetween, formatTripDate, getTripCountdown, getTripStatus, todayISO } from "../../../utils/tripStatus";
import Card from "../../ui/Card";
import cn from "../../ui/cn";

// Repère de la progression quand la date de création du voyage est inconnue.
const DEFAULT_WAIT_MS = 90 * 86_400_000;

/** Case de largeur fixe : le chiffre sortant glisse vers le haut, sans aucun saut latéral. */
function Digit({ value, animate }) {
  return (
    <span className="relative inline-block h-[1.1em] w-[0.64em] overflow-hidden text-center">
      <AnimatePresence initial={false}>
        <motion.span
          key={value}
          className="absolute inset-0"
          initial={animate ? { y: "100%", opacity: 0 } : false}
          animate={{ y: "0%", opacity: 1 }}
          exit={animate ? { y: "-100%", opacity: 0 } : { opacity: 0, transition: { duration: 0 } }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Countdown({ trip, now }) {
  const animate = !useReducedMotion();
  const departure = new Date(`${trip.start_date}T00:00:00`).getTime();
  const remaining = Math.max(0, departure - now);
  const parts = [
    ["Jours", Math.floor(remaining / 86_400_000)],
    ["Heures", Math.floor(remaining / 3_600_000) % 24],
    ["Minutes", Math.floor(remaining / 60_000) % 60],
    ["Secondes", Math.floor(remaining / 1000) % 60],
  ];
  const created = Date.parse(trip.created_at);
  const origin = created < departure ? created : departure - DEFAULT_WAIT_MS;
  const progress = Math.round(Math.min(1, Math.max(0, (now - origin) / (departure - origin))) * 100);

  return (
    <div className="[container-type:inline-size]">
      <div role="timer" aria-label={`Départ dans ${parts[0][1]} jours, ${parts[1][1]} heures et ${parts[2][1]} minutes`}>
        <div aria-hidden="true" className="flex items-start rounded-3xl border border-line bg-elevated/70 px-2 py-4 sm:px-4">
          {parts.map(([label, value], index) => (
            <Fragment key={label}>
              {index > 0 && <span className="shrink-0 font-light leading-[1.1] text-muted/50 [font-size:clamp(1.5rem,8cqw,3.25rem)]">:</span>}
              <div className="flex min-w-0 flex-1 flex-col items-center">
                <span className={cn("flex font-display font-semibold leading-[1.1] tabular-nums [font-size:clamp(1.75rem,10cqw,4rem)]", index === 3 ? "text-primary" : "text-fg")}>
                  {/* Clé depuis la droite : l'unité reste la même case quand les jours perdent un chiffre. */}
                  {String(value).padStart(2, "0").split("").map((digit, position, digits) => <Digit key={digits.length - position} value={digit} animate={animate} />)}
                </span>
                <span className="mt-1.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-muted sm:text-[10px] sm:tracking-[0.14em]">{label}</span>
              </div>
            </Fragment>
          ))}
        </div>
      </div>
      <div role="progressbar" aria-label="Attente écoulée avant le départ" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="mt-4 h-1.5 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-primary transition-[width] duration-1000" style={{ width: `${progress}%` }} />
      </div>
      <p className="mt-2 flex justify-between gap-2 text-[11px] text-muted">
        <span>{progress} % de l'attente écoulée</span>
        <span>Décollage</span>
      </p>
    </div>
  );
}

function formatLocalTime(now, timeZone) {
  if (!timeZone) return null;
  try {
    return {
      time: new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(now),
      date: new Intl.DateTimeFormat("fr-FR", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(now),
    };
  } catch {
    return null;
  }
}

function Ongoing({ trip, today, now, timeZone }) {
  const total = daysBetween(trip.start_date, trip.end_date) + 1;
  const day = daysBetween(trip.start_date, today) + 1;
  const local = formatLocalTime(now, timeZone);
  return (
    <div className="grid gap-5 md:grid-cols-2 md:items-center">
      <div>
        <p className="font-display text-4xl font-semibold tracking-tight text-fg sm:text-5xl">Jour {day} <span className="text-muted">sur {total}</span></p>
        <p className="mt-2 text-sm font-semibold text-primary">Bon voyage !</p>
        <div role="progressbar" aria-label="Avancement du séjour" aria-valuemin={0} aria-valuemax={total} aria-valuenow={day} className="mt-4 h-2 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-primary" style={{ width: `${(day / total) * 100}%` }} />
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-elevated/70 p-4">
        <Clock3 size={20} aria-hidden="true" className="shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="text-xs text-muted">Heure locale · {trip.destination}</p>
          {local ? (
            <p className="text-xl font-semibold tabular-nums text-fg">{local.time} <span className="ml-1 text-xs font-medium capitalize text-muted">{local.date}</span></p>
          ) : <p className="text-sm text-muted">Disponible avec la météo de la destination.</p>}
        </div>
      </div>
    </div>
  );
}

function Finished({ trip, today, memoryCount, visitedCount }) {
  const total = daysBetween(trip.start_date, trip.end_date) + 1;
  const stats = [
    ["Jours", total],
    [memoryCount > 1 ? "Souvenirs" : "Souvenir", memoryCount],
    [visitedCount > 1 ? "Étapes faites" : "Étape faite", visitedCount],
  ];
  return (
    <div>
      <p className="font-display text-3xl font-semibold tracking-tight text-fg">{trip.destination}, c'était chouette.</p>
      <p className="mt-2 text-sm text-muted">
        Du {formatTripDate(trip.start_date, { day: "numeric", month: "long" })} au {formatTripDate(trip.end_date, { day: "numeric", month: "long", year: "numeric" })} · {getTripCountdown(trip, today).toLocaleLowerCase("fr")}
      </p>
      <dl className="mt-5 grid grid-cols-3 gap-2">
        {stats.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse rounded-2xl border border-line bg-elevated/70 px-2 py-3 text-center">
            <dt className="mt-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      <Link to={`/trip/${trip.id}/family`} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary"><BookHeart size={16} aria-hidden="true" />Revivre le journal de bord</Link>
    </div>
  );
}

const headings = {
  upcoming: { icon: Hourglass, eyebrow: "Avant le départ", title: "Le compte à rebours" },
  current: { icon: PartyPopper, eyebrow: "Voyage en cours", title: "Vous y êtes" },
  past: { icon: BookHeart, eyebrow: "Voyage terminé", title: "Souvenir du séjour" },
};

/** Seul composant de l'accueil qui se redessine chaque seconde. Bandeau pleine largeur sur grand écran. */
export default function CountdownTile({ trip, timeZone, memoryCount, visitedCount }) {
  const now = useNow(1000);
  const today = todayISO(new Date(now));
  const status = getTripStatus(trip, today);
  const { icon: Icon, eyebrow, title } = headings[status];

  return (
    <Card variant="hero" as="section" aria-label={title} className="flex h-full min-w-0 flex-col justify-center gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-center lg:gap-8">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Icon size={19} /></span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{eyebrow}</p>
          <h2 className="text-lg font-semibold text-fg">{title}</h2>
          {status === "upcoming" && <p className="text-sm text-muted">Départ le <span className="font-semibold text-fg">{formatTripDate(trip.start_date, { weekday: "long", day: "numeric", month: "long" })}</span></p>}
        </div>
      </div>
      <div className="min-w-0">
        {status === "upcoming" && <Countdown trip={trip} now={now} />}
        {status === "current" && <Ongoing trip={trip} today={today} now={now} timeZone={timeZone} />}
        {status === "past" && <Finished trip={trip} today={today} memoryCount={memoryCount} visitedCount={visitedCount} />}
      </div>
    </Card>
  );
}
