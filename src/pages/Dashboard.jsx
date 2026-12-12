import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CalendarDays, MapPin, Plus, Plane } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import Button from "../components/ui/Button";
import CreateTripModal from "../components/trips/CreateTripModal";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";
import { DEFAULT_PRIMARY_COLOR, DEFAULT_THEME_MODE, getTripThemeStyle } from "../utils/tripTheme";

function formatDate(date) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function Dashboard() {
  const { session, loading: authLoading } = useAdminAuth();
  const navigate = useNavigate();
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const loadTrips = useCallback(async () => {
    if (authLoading) return;
    if (!session?.user?.id) {
      setTrips([]);
      setLoading(false);
      return;
    }
    if (!supabase) {
      setError("Configurez Supabase pour charger vos voyages.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    const { data, error: queryError } = await supabase
      .from("trip_members")
      .select("role, trip:trips(id, title, destination, start_date, end_date, primary_color, theme_mode)")
      .eq("user_id", session.user.id);

    if (queryError) {
      setError(`Impossible de charger vos voyages : ${getErrorMessage(queryError)}`);
      setTrips([]);
    } else {
      setTrips((data ?? [])
        .filter((membership) => membership.trip)
        .map(({ trip, role }) => ({ ...trip, role }))
        .sort((first, second) => first.start_date.localeCompare(second.start_date)));
    }
    setLoading(false);
  }, [authLoading, session?.user?.id]);

  useEffect(() => { void loadTrips(); }, [loadTrips]);

  return (
    <section className="mx-auto max-w-6xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint">Tous vos voyages</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">HeyHans — Votre concierge de voyage personnel.</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">Planifiez vos itinéraires, partagez vos moments en direct avec vos proches, gérez votre budget à plusieurs et gardez tous vos billets à portée de main. Sans prise de tête.</p>
        </div>
        {session && <Button icon={Plus} onClick={() => setCreating(true)}>Créer un voyage</Button>}
      </header>

      {!session && !authLoading && (
        <div className="glass-card rounded-3xl p-6">
          <p className="font-semibold text-white">Connectez-vous et HeyHans retrouvera vos voyages.</p>
          <Link to="/admin" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-mint hover:text-white">Ouvrir la connexion <ArrowRight size={16} /></Link>
        </div>
      )}
      {error && <p role="alert" className="mb-5 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}
      {loading && session && <p role="status" className="text-sm text-slate-400">Chargement de vos voyages…</p>}
      {!loading && session && !error && !trips.length && (
        <div className="glass-card rounded-3xl p-8 text-center">
          <Plane size={28} className="mx-auto text-mint" />
          <h2 className="mt-4 text-lg font-semibold text-white">Aucun voyage pour le moment</h2>
          <p className="mt-2 text-sm text-slate-400">Créez votre prochain voyage ou demandez à un administrateur de vous inviter. HeyHans garde tout à portée de main.</p>
          <Button className="mt-5" icon={Plus} onClick={() => setCreating(true)}>Créer un voyage</Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {trips.map((trip) => (
          <Link
            key={trip.id}
            to={`/trip/${trip.id}`}
            className="theme-scope glass-card group overflow-hidden rounded-3xl transition hover:-translate-y-1 hover:border-white/20"
            data-trip-theme={trip.theme_mode || DEFAULT_THEME_MODE}
            style={{ ...getTripThemeStyle(trip.primary_color || DEFAULT_PRIMARY_COLOR, trip.theme_mode), borderTopColor: trip.primary_color || DEFAULT_PRIMARY_COLOR }}
          >
            <div className="h-1" style={{ backgroundColor: trip.primary_color }} />
            <div className="p-5">
              <span className="inline-flex rounded-full border border-primary/20 bg-primary/[0.08] px-3 py-1 text-xs font-medium capitalize text-mint">{trip.role}</span>
              <h2 className="mt-4 text-xl font-semibold text-white">{trip.title}</h2>
              <p className="mt-2 flex items-center gap-2 text-sm text-slate-400"><MapPin size={15} style={{ color: trip.primary_color }} />{trip.destination}</p>
              <p className="mt-2 flex items-center gap-2 text-sm text-slate-400"><CalendarDays size={15} />{formatDate(trip.start_date)} – {formatDate(trip.end_date)}</p>
              <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-mint">Ouvrir le voyage <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
            </div>
          </Link>
        ))}
      </div>
      {creating && (
        <CreateTripModal
          onClose={() => setCreating(false)}
          onCreated={(tripId) => { setCreating(false); void loadTrips(); navigate(`/trip/${tripId}`); }}
        />
      )}
    </section>
  );
}
