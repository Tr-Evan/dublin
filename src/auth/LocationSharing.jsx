import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAdminAuth } from "./AdminAuth";
import { clearOwnFamilyLocation, publishApproximateLocation } from "../services/locationService";
import getErrorMessage from "../utils/getErrorMessage";

const LocationSharingContext = createContext(null);

function distanceInMeters(first, second) {
  const radians = (degrees) => degrees * (Math.PI / 180);
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function LocationSharingProvider({ children }) {
  const { session, loading: authLoading } = useAdminAuth();
  const [sharing, setSharing] = useState(false);
  const [sharingTripId, setSharingTripId] = useState(null);
  const [tracking, setTracking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const watchId = useRef(null);
  const lastSent = useRef(null);
  const activeTripId = useRef(null);
  const pendingWrite = useRef(Promise.resolve());
  const canShare = Boolean(session?.access_token);

  const sendPosition = useCallback(async (tripId, position) => {
    if (!session?.access_token) throw new Error("Connectez-vous pour activer votre partage.");
    if (!tripId || activeTripId.current !== tripId) return;
    const next = { latitude: position.coords.latitude, longitude: position.coords.longitude };
    const operation = pendingWrite.current.catch(() => {}).then(async () => {
      if (activeTripId.current !== tripId) return;
      const now = Date.now();
      if (lastSent.current && now - lastSent.current.time < 60_000 && distanceInMeters(lastSent.current.position, next) < 100) return;
      await publishApproximateLocation(tripId, next.latitude, next.longitude);
      if (activeTripId.current !== tripId) return;
      lastSent.current = { position: next, time: now };
      setSharing(true);
      setSharingTripId(tripId);
      setError("");
    });
    pendingWrite.current = operation;
    await operation;
  }, [session?.access_token]);

  useEffect(() => {
    if (authLoading || canShare) return;
    const wasTracking = watchId.current !== null;
    if (wasTracking && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    activeTripId.current = null;
    lastSent.current = null;
    setTracking(false);
    setSharing(false);
    setSharingTripId(null);
    if (wasTracking) setError("Le suivi GPS est arrêté. Connectez-vous pour le reprendre.");
  }, [authLoading, canShare]);

  useEffect(() => () => {
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
  }, []);

  const startSharing = useCallback(async (tripId) => {
    setError("");
    if (!tripId) {
      setError("Aucun voyage n'est sélectionné.");
      return;
    }
    if (!session?.access_token) {
      setError("Connectez-vous pour activer votre partage.");
      return;
    }
    if (!navigator.geolocation) {
      setError("La géolocalisation n'est pas disponible dans ce navigateur.");
      return;
    }
    setBusy(true);
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    activeTripId.current = tripId;
    lastSent.current = null;
    setSharing(false);
    setTracking(false);

    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          maximumAge: 30_000,
          timeout: 20_000,
        });
      });
      await sendPosition(tripId, position);
      watchId.current = navigator.geolocation.watchPosition(
        (nextPosition) => void sendPosition(tripId, nextPosition).catch((locationError) => setError(`Échec de la mise à jour GPS : ${getErrorMessage(locationError)}`)),
        (geoError) => {
          if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
          watchId.current = null;
          setTracking(false);
          setError(`La géolocalisation a été interrompue : ${getErrorMessage(geoError)}`);
        },
        { enableHighAccuracy: false, maximumAge: 30_000, timeout: 20_000 },
      );
      setTracking(true);
    } catch (startError) {
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      activeTripId.current = null;
      setTracking(false);
      setSharing(false);
      setSharingTripId(null);
      setError(startError.code ? `Autorisez la géolocalisation pour activer le partage : ${getErrorMessage(startError)}` : `Impossible de partager la position : ${getErrorMessage(startError)}`);
    } finally {
      setBusy(false);
    }
  }, [sendPosition, session?.access_token]);

  const disableSharing = useCallback((tripId) => {
    setBusy(true);
    setError("");
    if (!session?.access_token) {
      setError("Connectez-vous pour gérer votre partage.");
      setBusy(false);
      return;
    }
    if (tripId && activeTripId.current !== tripId) {
      setBusy(false);
      return;
    }
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    activeTripId.current = null;
    lastSent.current = null;
    setTracking(false);
    setSharing(false);
    setSharingTripId(null);
    setBusy(false);
  }, [session?.access_token]);

  const clearLocation = useCallback(async (tripId) => {
    if (!session?.access_token) throw new Error("Connectez-vous pour supprimer votre position.");
    if (!tripId) throw new Error("Aucun voyage n'est sélectionné.");
    if (activeTripId.current === tripId) {
      if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      activeTripId.current = null;
      lastSent.current = null;
      setTracking(false);
    }

    await pendingWrite.current.catch(() => {});
    await clearOwnFamilyLocation(tripId);
    if (sharingTripId === tripId) {
      setSharing(false);
      setSharingTripId(null);
    }
    setError("");
  }, [session?.access_token, sharingTripId]);

  const value = useMemo(() => ({
    sharing, sharingTripId, tracking, busy, error, startSharing, disableSharing, clearLocation,
  }), [sharing, sharingTripId, tracking, busy, error, startSharing, disableSharing, clearLocation]);

  return <LocationSharingContext.Provider value={value}>{children}</LocationSharingContext.Provider>;
}

export function useLocationSharing() {
  const context = useContext(LocationSharingContext);
  if (!context) throw new Error("useLocationSharing doit être utilisé dans LocationSharingProvider.");
  return context;
}
