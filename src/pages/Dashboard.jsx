import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuth";
import Skeleton, { LoadingState } from "../components/ui/Skeleton";
import CreateTripModal from "../components/trips/CreateTripModal";
import Landing from "../components/home/Landing";
import TripsHub from "../components/home/TripsHub";
import { supabase } from "../services/supabaseClient";
import getErrorMessage from "../utils/getErrorMessage";
import { isGuestUser } from "../utils/roles";

function displayNameOf(user) {
  const metadata = user?.user_metadata ?? {};
  const name = metadata.display_name || metadata.full_name || metadata.name || "";
  return name.trim().split(/\s+/)[0] || "";
}

/** Route `/` : landing éditoriale pour les visiteurs, hub des voyages (globe 3D + Bento) une fois connecté. */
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
      // `*` : inclut `destination_lat`/`destination_lng` quand la base est migrée (globe sans géocodage).
      .select("role, trip:trips(*)")
      .eq("user_id", session.user.id);

    if (queryError) {
      setError(`Impossible de charger vos voyages : ${getErrorMessage(queryError)}`);
      setTrips([]);
    } else {
      setTrips((data ?? [])
        .filter((membership) => membership.trip)
        .map(({ trip, role }) => ({ ...trip, role })));
    }
    setLoading(false);
  }, [authLoading, session?.user?.id]);

  useEffect(() => { void loadTrips(); }, [loadTrips]);

  if (authLoading) {
    return (
      <LoadingState label="Chargement…" className="mx-auto max-w-6xl space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]"><Skeleton className="h-[28rem] rounded-3xl" /><Skeleton className="h-[28rem] rounded-3xl" /></div>
      </LoadingState>
    );
  }

  if (!session) return <Landing />;

  return (
    <>
      <TripsHub
        trips={trips}
        loading={loading}
        error={error}
        onRetry={() => void loadTrips()}
        // Un proche sans compte suit des voyages mais n'en crée pas (refusé aussi par la RLS).
        onCreate={isGuestUser(session.user) ? undefined : () => setCreating(true)}
        displayName={displayNameOf(session.user)}
      />
      {creating && (
        <CreateTripModal
          onClose={() => setCreating(false)}
          onCreated={(tripId) => { setCreating(false); void loadTrips(); navigate(`/trip/${tripId}`); }}
        />
      )}
    </>
  );
}
