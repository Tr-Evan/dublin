import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import { cacheDocumentForOffline, getDocumentSlots, getOfflineDocuments, getTravelDocuments, readTravelDocument } from "../../services/documentService";
import { supabase } from "../../services/supabaseClient";
import { removeTripChangesChannel, subscribeToTripChanges } from "../../services/realtimeService";
import getErrorMessage from "../../utils/getErrorMessage";

function isCached(id, saved) {
  return saved.some((document) => document.id === id);
}

export default function useVaultDocuments() {
  const { session } = useAdminAuth();
  const { tripId } = useTrip();
  const displayName = session?.user?.user_metadata?.display_name || "Voyageur";
  const documentSlots = useMemo(() => getDocumentSlots(session?.user?.id, displayName), [session?.user?.id, displayName]);
  const [documentRows, setDocumentRows] = useState([]);
  const [documentsTripId, setDocumentsTripId] = useState(null);
  const [savedOffline, setSavedOffline] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [offline, setOffline] = useState(false);
  const [offlineWarning, setOfflineWarning] = useState("");
  const [preview, setPreview] = useState(null);
  const requestId = useRef(0);

  const loadSavedOffline = useCallback(async () => (
    (await getOfflineDocuments()).filter((document) => document.tripId === tripId)
  ), [tripId]);

  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    try {
      const saved = await loadSavedOffline();
      if (request !== requestId.current) return;
      setSavedOffline(saved);
    } catch (storageError) {
      if (request !== requestId.current) return;
      setError(`Impossible de lire les fichiers enregistrés sur cet appareil : ${getErrorMessage(storageError)}`);
      return;
    }
    if (!supabase || navigator.onLine === false) {
      setDocumentRows([]);
      setDocumentsTripId(tripId);
      setOffline(true);
      return;
    }
    try {
      const documents = await getTravelDocuments(tripId);
      if (request !== requestId.current) return;
      setDocumentRows(documents);
      setDocumentsTripId(tripId);
      setOffline(false);
      setError("");
    } catch (loadError) {
      if (request !== requestId.current) return;
      setError(`Impossible de charger le coffre-fort. ${getErrorMessage(loadError)}`);
      setDocumentRows([]);
      setDocumentsTripId(tripId);
      setOffline(true);
    }
  }, [loadSavedOffline, tripId]);

  useEffect(() => {
    void refresh();
    const handleNetworkChange = () => void refresh();
    window.addEventListener("online", handleNetworkChange);
    window.addEventListener("offline", handleNetworkChange);
    if (!supabase || !tripId) return () => {
      window.removeEventListener("online", handleNetworkChange);
      window.removeEventListener("offline", handleNetworkChange);
    };
    let active = true;
    const channel = subscribeToTripChanges("documents", tripId, ["documents"], () => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      window.removeEventListener("online", handleNetworkChange);
      window.removeEventListener("offline", handleNetworkChange);
      removeTripChangesChannel(channel);
    };
  }, [refresh, tripId]);

  useEffect(() => () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
  }, [preview]);

  useEffect(() => {
    setPreview((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return null;
    });
  }, [tripId]);

  const documents = documentsTripId === tripId ? documentRows : [];
  const tripSavedOffline = useMemo(() => savedOffline.filter((document) => document.tripId === tripId), [savedOffline, tripId]);
  const displayedDocuments = useMemo(() => {
    const onlineIds = new Set(documents.map((document) => document.id));
    return [...documents, ...tripSavedOffline.filter((document) => !onlineIds.has(document.id))];
  }, [documents, tripSavedOffline]);

  const cachedTicketCount = useMemo(() => documentSlots.filter((slot) => {
    const document = documents.find((item) => item.slot_key === slot.key)
      ?? tripSavedOffline.find((item) => item.slotKey === slot.key);
    return document && isCached(document.id, tripSavedOffline);
  }).length, [documents, tripSavedOffline, documentSlots]);

  async function handleDownload(document) {
    setBusy(document.id);
    setError("");
    setOfflineWarning("");
    try {
      const persistent = await cacheDocumentForOffline(document);
      setSavedOffline(await loadSavedOffline());
      if (!persistent) setOfflineWarning("Le document est enregistré hors ligne, mais le navigateur ne garantit pas sa conservation après un nettoyage du stockage.");
    } catch (downloadError) {
      setError(getErrorMessage(downloadError));
    } finally {
      setBusy("");
    }
  }

  async function handlePreview(document) {
    setBusy(document.id);
    setError("");
    try {
      const blob = await readTravelDocument(document);
      const url = URL.createObjectURL(blob);
      setPreview({ tripId, title: document.title, url, type: document.mime_type ?? document.mimeType });
      setSavedOffline(await loadSavedOffline());
    } catch (previewError) {
      setError(`Impossible d'ouvrir le document. ${getErrorMessage(previewError)}`);
    } finally {
      setBusy("");
    }
  }

  function closePreview() {
    if (preview?.url) URL.revokeObjectURL(preview.url);
    setPreview(null);
  }

  return {
    documents,
    documentSlots,
    savedOffline: tripSavedOffline,
    displayedDocuments,
    cachedTicketCount,
    error,
    setError,
    busy,
    setBusy,
    offline,
    offlineWarning,
    setOfflineWarning,
    preview: preview?.tripId === tripId ? preview : null,
    closePreview,
    refresh,
    handleDownload,
    handlePreview,
  };
}
