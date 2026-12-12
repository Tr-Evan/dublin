import { LoaderCircle, MapPin, Radio, ShieldOff, Trash2 } from "lucide-react";
import { useState } from "react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useLocationSharing } from "../../auth/LocationSharing";
import { useTrip } from "../../contexts/TripContext";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import getErrorMessage from "../../utils/getErrorMessage";

export default function LocationSharingControl() {
  const { session } = useAdminAuth();
  const { tripId, role } = useTrip();
  const { sharing, sharingTripId, tracking, busy, error, startSharing, disableSharing, clearLocation } = useLocationSharing();
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState("");
  const sharingHere = sharing && sharingTripId === tripId;
  const trackingHere = tracking && sharingHere;

  async function erasePosition() {
    setClearing(true);
    setClearError("");
    try {
      await clearLocation(tripId);
    } catch (locationError) {
      setClearError(getErrorMessage(locationError));
    } finally {
      setClearing(false);
    }
  }

  if (!session?.access_token || role === "relative") return null;

  return (
    <section className="glass-card rounded-3xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-mint/[0.08] text-mint"><MapPin size={19} /></span>
          <div><h2 className="font-semibold text-white">Partage de position du voyage</h2><p className="mt-1 max-w-xl text-sm leading-6 text-slate-400">Chaque coordonnée est arrondie à trois décimales (environ 100 m). L’activation demande l’autorisation GPS. À l’arrêt, le suivi cesse mais la dernière position reste visible aux membres du voyage et passe hors ligne après cinq minutes.</p></div>
        </div>
        <Badge tone={trackingHere ? "mint" : "neutral"} icon={Radio}>{trackingHere ? "Suivi GPS en cours" : sharingHere ? "Dernière position publiée" : "Suivi arrêté"}</Badge>
      </div>
      {(error || clearError) && <p role="alert" className="mt-4 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{clearError || error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        {!trackingHere && <Button type="button" icon={busy ? LoaderCircle : MapPin} disabled={busy || clearing} onClick={() => void startSharing(tripId)}>{busy ? "Activation…" : sharingHere ? "Reprendre le partage GPS" : "Activer mon partage"}</Button>}
        {trackingHere && <Button type="button" variant="secondary" icon={ShieldOff} disabled={busy || clearing} onClick={() => void disableSharing(tripId)}>Arrêter le suivi GPS</Button>}
        <Button type="button" variant="secondary" icon={clearing ? LoaderCircle : Trash2} disabled={busy || clearing} onClick={() => void erasePosition()}>{clearing ? "Suppression…" : "Effacer ma position visible"}</Button>
      </div>
      <p className="mt-4 text-xs text-muted">Les membres authentifiés du voyage, y compris les proches invités, peuvent consulter ces coordonnées approximatives. Les proches ne peuvent pas les publier. Arrêter le suivi conserve la dernière position ; « Effacer ma position visible » la supprime immédiatement du voyage.</p>
    </section>
  );
}
