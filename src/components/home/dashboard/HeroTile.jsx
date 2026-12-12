import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { BedDouble, CalendarDays, MapPin, Plus, UserPlus, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { daysBetween, formatTripDate, TRIP_STATUS } from "../../../utils/tripStatus";
import Badge from "../../ui/Badge";
import Button from "../../ui/Button";

/** Carte d'identité du voyage, toujours en tête de l'accueil. */
export default function HeroTile({ trip, role, status }) {
  const organiser = role === "admin";
  const duration = daysBetween(trip.start_date, trip.end_date) + 1;
  const hasHotel = trip.hasAccommodation && Boolean(trip.accommodationName || trip.accommodationAddress);
  const base = `/trip/${trip.id}`;
  // Visuel d'ambiance posé par la génération automatique ; masqué s'il ne se charge pas.
  const heroImage = trip.hero_image_url || trip.banner_image_url || "";
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [heroImage]);
  const showImage = Boolean(heroImage) && !imageFailed;

  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="hero-panel relative overflow-hidden rounded-[2rem] p-6 sm:p-10">
      {showImage && (
        <div aria-hidden="true" className="absolute inset-0">
          <img src={heroImage} alt="" onError={() => setImageFailed(true)} className="h-full w-full object-cover" />
          <div className="absolute inset-0" style={{ background: "linear-gradient(to top, var(--color-surface) 30%, color-mix(in srgb, var(--color-surface) 78%, transparent) 62%, color-mix(in srgb, var(--color-surface) 30%, transparent))" }} />
        </div>
      )}
      <div aria-hidden="true" className="absolute -right-16 -top-24 h-80 w-80 rounded-full bg-mint/[0.09] blur-3xl" />
      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <Badge tone={status === "past" ? "neutral" : "mint"}>{TRIP_STATUS[status].label}</Badge>
          <p className="mt-6 text-sm font-medium uppercase tracking-[0.24em] text-mint">Carnet partagé</p>
          <h1 className="mt-2 break-words text-4xl font-semibold leading-[1.08] tracking-tight text-fg sm:text-6xl">{trip.title}</h1>
          <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-300">
            <li className="inline-flex items-center gap-2"><MapPin size={16} aria-hidden="true" className="text-primary" />{trip.destination}</li>
            <li className="inline-flex items-center gap-2">
              <CalendarDays size={16} aria-hidden="true" className="text-primary" />
              {formatTripDate(trip.start_date, { day: "numeric", month: "short" })} — {formatTripDate(trip.end_date)} · {duration} jour{duration > 1 ? "s" : ""}
            </li>
            {trip.travelersCount > 1 && <li className="inline-flex items-center gap-2"><Users size={16} aria-hidden="true" className="text-primary" />{trip.travelersCount} voyageurs</li>}
          </ul>
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-3 lg:w-80">
          {hasHotel ? (
            <div className="flex items-start gap-3 rounded-2xl border border-line bg-elevated/70 p-4 backdrop-blur">
              <BedDouble size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Hébergement</p>
                <p className="mt-1 text-sm font-semibold text-fg">{trip.accommodationName || trip.accommodationAddress}</p>
                {trip.accommodationName && trip.accommodationAddress && <p className="mt-0.5 text-xs leading-5 text-muted">{trip.accommodationAddress}</p>}
              </div>
            </div>
          ) : organiser && (
            <Link to={`${base}/admin`} className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong p-4 text-sm text-muted transition-colors hover:border-primary-border hover:text-primary">
              <Plus size={16} aria-hidden="true" />Renseigner l'hébergement
            </Link>
          )}
          {organiser && <Button as={Link} to={`${base}/share`} icon={UserPlus} iconPosition="start">Inviter &amp; partager</Button>}
        </div>
      </div>
      {showImage && trip.hero_image_attribution && <p className="relative mt-6 text-right text-[10px] leading-4 text-muted">{trip.hero_image_attribution}</p>}
    </motion.section>
  );
}
