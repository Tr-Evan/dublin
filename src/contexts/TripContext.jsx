import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import Skeleton, { LoadingState } from "../components/ui/Skeleton";
import { applyDocumentTheme } from "../styles/themeEngine";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";
import { readTripDetails } from "../utils/tripDetails";
import { DEFAULT_PRIMARY_COLOR, DEFAULT_THEME_MODE, getTripThemeStyle } from "../utils/tripTheme";

const TripContext = createContext(null);
const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const UNKNOWN_TRIP_MESSAGE = "Ce voyage n’existe pas ou vous n’y êtes pas membre.";

export function TripContextProvider({ children }) {
  const { tripId } = useParams();
  const { session, loading: authLoading } = useAdminAuth();
  const [trip, setTrip] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  // `silent` : recharge le voyage sans repasser par l'écran de chargement (ex. visuels générés).
  const refresh = useCallback(async (options) => {
    const silent = options?.silent === true;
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

    // Lien tronqué ou mal copié : message clair plutôt qu'une erreur Postgres.
    if (!UUID_PATTERN.test(tripId)) {
      setTrip(null);
      setRole(null);
      setError(UNKNOWN_TRIP_MESSAGE);
      setLoading(false);
      return;
    }

    if (!silent) {
      setLoading(true);
      setError("");
      setTrip(null);
      setRole(null);
    }
    const { data, error: tripError } = await supabase
      .from("trip_members")
      // `*` : les colonnes de détails (hébergement, mobilité…) sont lues si la base est migrée, sans erreur sinon.
      .select("role, trip:trips(*)")
      .eq("trip_id", tripId)
      .eq("user_id", session.user.id)
      .maybeSingle();

    if (currentRequest !== requestId.current) return;
    if (silent && (tripError || !data?.trip)) {
      // Un échec silencieux garde le voyage affiché plutôt que de le remplacer par une erreur.
      if (tripError) console.warn("Actualisation du voyage impossible.", tripError);
      return;
    }
    if (tripError) {
      setError(`Impossible de charger ce voyage : ${getErrorMessage(tripError)}`);
    } else if (!data?.trip) {
      setError(UNKNOWN_TRIP_MESSAGE);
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
      ...readTripDetails(trip),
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

  // Le thème est posé sur <html> pour couvrir le fond de page et les portails.
  useLayoutEffect(() => {
    if (!tripIsCurrent) return undefined;
    return applyDocumentTheme(trip.primary_color, trip.theme_mode);
  }, [trip?.primary_color, trip?.theme_mode, tripIsCurrent]);

  if (value.loading) {
    return (
      <LoadingState label="Chargement du voyage…" className="mx-auto max-w-6xl space-y-4 px-5 py-10">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 rounded-3xl" />
        <div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-32 rounded-3xl" /><Skeleton className="h-32 rounded-3xl" /></div>
      </LoadingState>
    );
  }
  if (value.error) {
    return <div className="mx-auto max-w-xl px-5 py-16"><p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{value.error}</p><Link to="/" className="mt-4 inline-block text-sm font-semibold text-fg underline underline-offset-4">Retour à l'accueil</Link></div>;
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
