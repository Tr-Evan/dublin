import { BookHeart, Clock3, Hourglass, PartyPopper } from "lucide-react";
import { Link } from "react-router-dom";
import useNow from "../../../hooks/useNow";
import { daysBetween, formatTripDate, getTripCountdown, getTripStatus, todayISO } from "../../../utils/tripStatus";
import Card from "../../ui/Card";

/** Chaque chiffre occupe une case fixe : aucun saut à la seconde, quelle que soit la police. */
function Digits({ value }) {
  return String(value).padStart(2, "0").split("").map((digit, index) => (
    <span key={index} className="inline-block w-[0.64em] text-center">{digit}</span>
  ));
}

function Countdown({ trip, now }) {
  const remaining = Math.max(0, new Date(`${trip.start_date}T00:00:00`).getTime() - now);
  const parts = [
    ["Jours", Math.floor(remaining / 86_400_000)],
    ["Heures", Math.floor(remaining / 3_600_000) % 24],
    ["Minutes", Math.floor(remaining / 60_000) % 60],
    ["Secondes", Math.floor(remaining / 1000) % 60],
  ];
  return (
    <div role="timer" aria-label={`Départ dans ${parts[0][1]} jours, ${parts[1][1]} heures et ${parts[2][1]} minutes`} className="flex flex-1 flex-col">
      <div aria-hidden="true" className="grid flex-1 auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-2">
        {parts.map(([label, value]) => (
          <div key={label} className="flex min-h-24 min-w-0 flex-col items-center justify-center rounded-2xl border border-line bg-elevated/70 px-2 py-4">
            <span className="block text-4xl font-semibold leading-none tabular-nums text-fg lg:text-5xl"><Digits value={value} /></span>
            <span className="mt-3 block text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</span>
          </div>
        ))}
      </div>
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
    <div className="space-y-5">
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

/** Seul composant de l'accueil qui se redessine chaque seconde. */
export default function CountdownTile({ trip, timeZone, memoryCount, visitedCount }) {
  const now = useNow(1000);
  const today = todayISO(new Date(now));
  const status = getTripStatus(trip, today);
  const { icon: Icon, eyebrow, title } = headings[status];

  return (
    <Card variant="hero" as="section" aria-label={title} className="flex h-full min-w-0 flex-col gap-6">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Icon size={19} /></span>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{eyebrow}</p>
          <h2 className="text-lg font-semibold text-fg">{title}</h2>
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-center">
        {status === "upcoming" && <Countdown trip={trip} now={now} />}
        {status === "current" && <Ongoing trip={trip} today={today} now={now} timeZone={timeZone} />}
        {status === "past" && <Finished trip={trip} today={today} memoryCount={memoryCount} visitedCount={visitedCount} />}
      </div>
      {status === "upcoming" && <p className="text-center text-sm text-muted">Départ le <span className="font-semibold text-fg">{formatTripDate(trip.start_date, { weekday: "long", day: "numeric", month: "long" })}</span></p>}
    </Card>
  );
}
