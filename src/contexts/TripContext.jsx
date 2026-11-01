import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import { supabase } from "../services/supabaseClient";

const TripContext = createContext(null);

export function TripContextProvider({ children }) {
  const { tripId } = useParams();
  const { session, loading: authLoading } = useAdminAuth();
  const [trip, setTrip] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadTrip() {
      if (authLoading) return;
      if (!session?.user?.id) {
        setTrip(null);
        setRole(null);
        setError("Connectez-vous pour accéder à ce voyage.");
        setLoading(false);
        return;
      }
      if (!supabase) {
        setTrip(null);
        setRole(null);
        setError("Configurez Supabase pour accéder aux voyages.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");
      const { data, error: tripError } = await supabase
        .from("trip_members")
        .select("role, trip:trips(id, title, destination, start_date, end_date, primary_color, theme_mode)")
        .eq("trip_id", tripId)
        .eq("user_id", session.user.id)
        .maybeSingle();

      if (!active) return;
      if (tripError) {
        setTrip(null);
        setRole(null);
        setError(`Impossible de charger ce voyage : ${tripError.message}`);
      } else if (!data?.trip) {
        setTrip(null);
        setRole(null);
        setError("Ce voyage n’existe pas ou vous n’y êtes pas membre.");
      } else {
        setTrip(data.trip);
        setRole(data.role);
      }
      setLoading(false);
    }

    void loadTrip();
    return () => { active = false; };
  }, [authLoading, session?.user?.id, tripId]);

  const value = useMemo(() => ({
    trip: trip ? {
      ...trip,
      primaryColor: trip.primary_color,
      themeMode: trip.theme_mode,
      startDate: trip.start_date,
      endDate: trip.end_date,
    } : null,
    tripId,
    role,
    isReadOnly: role === "relative",
    loading: authLoading || loading,
    error,
  }), [trip, tripId, role, authLoading, loading, error]);

  if (value.loading) {
    return <p className="py-24 text-center text-sm text-slate-300" role="status">Chargement du voyage…</p>;
  }
  if (value.error) {
    return <div className="mx-auto max-w-xl py-16"><p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{value.error}</p></div>;
  }

  return (
    <TripContext.Provider value={value}>
      <div
        className={trip.theme_mode === "dark" ? "dark" : ""}
        data-trip-theme={trip.theme_mode}
        style={{ "--color-primary": trip.primary_color }}
      >
        {children}
      </div>
    </TripContext.Provider>
  );
}

export function useTrip() {
  return useContext(TripContext);
}
