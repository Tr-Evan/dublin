/** Statut d'un voyage par rapport à aujourd'hui (dates locales `YYYY-MM-DD`). */
export const TRIP_STATUS = {
  current: { label: "En cours", tone: "success" },
  upcoming: { label: "À venir", tone: "ocean" },
  past: { label: "Passé", tone: "neutral" },
};

export function todayISO(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const toUTC = (iso) => {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
};

export function daysBetween(fromISO, toISO) {
  return Math.round((toUTC(toISO) - toUTC(fromISO)) / 86_400_000);
}

export function getTripStatus(trip, today = todayISO()) {
  if (trip.start_date <= today && today <= trip.end_date) return "current";
  return trip.start_date > today ? "upcoming" : "past";
}

/** Libellé court : « Jour 3 sur 7 », « J-12 », « Demain », « Il y a 2 mois »… */
export function getTripCountdown(trip, today = todayISO()) {
  const status = getTripStatus(trip, today);
  if (status === "current") {
    return `Jour ${daysBetween(trip.start_date, today) + 1} sur ${daysBetween(trip.start_date, trip.end_date) + 1}`;
  }
  if (status === "upcoming") {
    const days = daysBetween(today, trip.start_date);
    if (days === 1) return "Départ demain";
    if (days < 60) return `J-${days}`;
    return `Dans ${Math.round(days / 30)} mois`;
  }
  const days = daysBetween(trip.end_date, today);
  if (days < 2) return "Rentré hier";
  if (days < 45) return `Il y a ${days} jours`;
  if (days < 365) return `Il y a ${Math.round(days / 30)} mois`;
  const years = Math.round(days / 365);
  return `Il y a ${years} an${years > 1 ? "s" : ""}`;
}

const ORDER = { current: 0, upcoming: 1, past: 2 };

/** En cours d'abord, puis prochains départs, puis souvenirs du plus récent au plus ancien. */
export function sortTrips(trips, today = todayISO()) {
  return [...trips].sort((first, second) => {
    const statusFirst = getTripStatus(first, today);
    const statusSecond = getTripStatus(second, today);
    if (statusFirst !== statusSecond) return ORDER[statusFirst] - ORDER[statusSecond];
    return statusFirst === "past" ? second.end_date.localeCompare(first.end_date) : first.start_date.localeCompare(second.start_date);
  });
}

export function formatTripDate(date, options = { day: "numeric", month: "short", year: "numeric" }) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", options);
}
