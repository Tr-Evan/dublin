import { useState } from "react";
import { useAdminAuth } from "../auth/AdminAuth";
import { useToast } from "../components/ui/Toast";
import { useTrip } from "../contexts/TripContext";
import { setActivityDate, setActivityVisited } from "../services/familyService";
import { deletePlace, deletePlaceImages, savePlace, uploadPlaceImages } from "../services/placeService";
import getErrorMessage from "../utils/getErrorMessage";
import { getKindLabel } from "../utils/placeCategories";

/** Écritures sur les adresses et le programme (réservées aux rôles `admin` et `traveler`). */
export default function usePlaceActions({ refreshPlaces, refreshSchedule }) {
  const { tripId } = useTrip();
  const { session } = useAdminAuth();
  const { toast } = useToast();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function save(values, images, kind, editing) {
    setError("");
    let uploadedPaths = [];
    let committed = false;
    try {
      if (images.length) uploadedPaths = await uploadPlaceImages(images, tripId, session.user.id);
      const previousPaths = values.imagePaths?.length ? values.imagePaths : values.imagePath ? [values.imagePath] : [];
      const imagePaths = images.length ? uploadedPaths : previousPaths;
      const place = {
        ...values,
        id: editing?.id ?? crypto.randomUUID(),
        imagePaths,
        imagePath: imagePaths[0] ?? null,
      };
      const saved = await savePlace(tripId, session.user.id, place, kind);
      committed = true;
      if (images.length && previousPaths.length) await deletePlaceImages(previousPaths);
      await refreshPlaces(kind);
      toast(`« ${saved.name} » a bien été enregistré dans ${getKindLabel(kind)}.`, { tone: "success" });
    } catch (saveError) {
      if (uploadedPaths.length && !committed) {
        try {
          await deletePlaceImages(uploadedPaths);
        } catch (cleanupError) {
          throw new Error(`${getErrorMessage(saveError)} La photo importée n'a pas pu être nettoyée : ${getErrorMessage(cleanupError)}`);
        }
      }
      throw saveError;
    }
  }

  async function remove(place, kind) {
    if (!window.confirm(`Supprimer « ${place.name} » et son éventuelle photo ?`)) return;
    setError("");
    setBusy(place.id);
    try {
      await deletePlace(tripId, place);
      toast("L'adresse a été supprimée.", { tone: "success" });
    } catch (deleteError) {
      setError(getErrorMessage(deleteError));
    } finally {
      await Promise.all([refreshPlaces(kind), refreshSchedule()]);
      setBusy("");
    }
  }

  async function runScheduleChange(placeId, change) {
    setBusy(placeId);
    setError("");
    try {
      await change();
      await refreshSchedule();
    } catch (scheduleError) {
      setError(getErrorMessage(scheduleError));
    } finally {
      setBusy("");
    }
  }

  return {
    busy,
    error,
    save,
    remove,
    updateDate: (placeId, visitDate) => runScheduleChange(placeId, () => setActivityDate(tripId, placeId, visitDate, session.user.id)),
    toggleVisited: (activity) => runScheduleChange(activity.place_id, () => setActivityVisited(tripId, activity.id, !activity.visited)),
  };
}
