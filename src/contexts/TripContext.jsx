import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";
import { DEFAULT_PRIMARY_COLOR, DEFAULT_THEME_MODE, getTripThemeStyle } from "../utils/tripTheme";

const TripContext = createContext(null);

export function TripContextProvider({ children }) {
  const { tripId } = useParams();
  const { session, loading: authLoading } = useAdminAuth();
  const [trip, setTrip] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const currentRequest = ++requestId.current;
    if (authLoading) {
      setLoading(true);
      return;
    }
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
    if (!tripId) {
      setTrip(null);
      setRole(null);
      setError("Aucun voyage n'est sélectionné.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    setTrip(null);
    setRole(null);
    const { data, error: tripError } = await supabase
      .from("trip_members")
      .select("role, trip:trips(id, title, destination, start_date, end_date, primary_color, theme_mode)")
      .eq("trip_id", tripId)
      .eq("user_id", session.user.id)
      .maybeSingle();

    if (currentRequest !== requestId.current) return;
    if (tripError) {
      setError(`Impossible de charger ce voyage : ${getErrorMessage(tripError)}`);
    } else if (!data?.trip) {
      setError("Ce voyage n’existe pas ou vous n’y êtes pas membre.");
    } else {
      setTrip({
        ...data.trip,
        primary_color: data.trip.primary_color || DEFAULT_PRIMARY_COLOR,
        theme_mode: ["light", "dark"].includes(data.trip.theme_mode) ? data.trip.theme_mode : DEFAULT_THEME_MODE,
      });
      setRole(data.role);
    }
    setLoading(false);
  }, [authLoading, session?.user?.id, tripId]);

  useEffect(() => {
    void refresh();
    return () => { requestId.current += 1; };
  }, [refresh]);

  const tripIsCurrent = trip?.id === tripId;
  const value = useMemo(() => ({
    trip: tripIsCurrent ? {
      ...trip,
      primaryColor: trip.primary_color,
      themeMode: trip.theme_mode,
      startDate: trip.start_date,
      endDate: trip.end_date,
    } : null,
    tripId,
    role,
    isReadOnly: role === "relative",
    loading: authLoading || loading || (!error && !tripIsCurrent),
    error,
    refresh,
  }), [trip, tripId, tripIsCurrent, role, authLoading, loading, error, refresh]);

  useEffect(() => {
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (!themeColor || !tripIsCurrent) return undefined;
    const previousColor = themeColor.content;
    themeColor.content = trip.theme_mode === "dark" ? "#0b1210" : "#f7f8fc";
    return () => { themeColor.content = previousColor; };
  }, [trip?.theme_mode, tripIsCurrent]);

  if (value.loading) {
    return <p className="py-24 text-center text-sm text-slate-300" role="status">Chargement du voyage…</p>;
  }
  if (value.error) {
    return <div className="mx-auto max-w-xl py-16"><p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{value.error}</p></div>;
  }

  return (
    <TripContext.Provider value={value}>
      <div
        className="theme-scope trip-theme"
        data-trip-theme={trip.theme_mode}
        style={getTripThemeStyle(trip.primary_color, trip.theme_mode)}
      >
        {children}
      </div>
    </TripContext.Provider>
  );
}

export function useTrip() {
  return useContext(TripContext);
}
