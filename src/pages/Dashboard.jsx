import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CalendarDays, MapPin, Plus, Plane } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import Button from "../components/ui/Button";
import CreateTripModal from "../components/trips/CreateTripModal";
import { supabase } from "../services/supabaseClient";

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
      setError(`Impossible de charger vos voyages : ${queryError.message}`);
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
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint">Carnet partagé</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Mes voyages</h1>
          <p className="mt-2 text-sm text-slate-400">Retrouvez vos séjours et leurs informations au même endroit.</p>
        </div>
        {session && <Button icon={Plus} onClick={() => setCreating(true)}>Créer un voyage</Button>}
      </header>

      {!session && !authLoading && (
        <div className="glass-card rounded-3xl p-6">
          <p className="font-semibold text-white">Connectez-vous pour voir vos voyages.</p>
          <Link to="/admin" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-mint hover:text-white">Ouvrir la connexion <ArrowRight size={16} /></Link>
        </div>
      )}
      {error && <p role="alert" className="mb-5 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}
      {loading && session && <p role="status" className="text-sm text-slate-400">Chargement de vos voyages…</p>}
      {!loading && session && !error && !trips.length && (
        <div className="glass-card rounded-3xl p-8 text-center">
          <Plane size={28} className="mx-auto text-mint" />
          <h2 className="mt-4 text-lg font-semibold text-white">Aucun voyage pour le moment</h2>
          <p className="mt-2 text-sm text-slate-400">Créez un voyage ou demandez à un administrateur de vous inviter.</p>
          <Button className="mt-5" icon={Plus} onClick={() => setCreating(true)}>Créer un voyage</Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {trips.map((trip) => (
          <Link
            key={trip.id}
            to={`/trip/${trip.id}`}
            className="glass-card group overflow-hidden rounded-3xl transition hover:-translate-y-1 hover:border-white/20"
            style={{ borderTopColor: trip.primary_color }}
          >
            <div className="h-1" style={{ backgroundColor: trip.primary_color }} />
            <div className="p-5">
              <span className="inline-flex rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium capitalize text-slate-300">{trip.role}</span>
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
