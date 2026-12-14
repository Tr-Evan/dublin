import { MapPin, Pause, Play, Radio, Trash2 } from "lucide-react";
import { useState } from "react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useLocationSharing } from "../../auth/LocationSharing";
import { useTrip } from "../../contexts/TripContext";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import InfoTip from "../ui/InfoTip";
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
    <Card as="section" padding="lg">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><MapPin size={19} aria-hidden="true" /></span>
          <div className="flex items-center gap-1">
            <h2 className="font-semibold text-fg">Ma position</h2>
            <InfoTip label="Pause ou effacement">Pause : votre dernière position reste visible. Effacer : elle est retirée immédiatement du voyage.</InfoTip>
          </div>
        </div>
        <Badge tone={trackingHere ? "success" : "neutral"} icon={trackingHere ? Radio : Pause}>{trackingHere ? "Position partagée" : sharingHere ? "En pause" : "Partage inactif"}</Badge>
      </div>
      {(error || clearError) && <Alert tone="error" className="mt-4">{clearError || error}</Alert>}
      <div className="mt-5 flex flex-wrap gap-3">
        {!trackingHere && <Button type="button" icon={Play} iconPosition="start" loading={busy} disabled={clearing} onClick={() => void startSharing(tripId)}>{busy ? "Activation…" : sharingHere ? "Reprendre le partage" : "Activer mon partage"}</Button>}
        {trackingHere && <Button type="button" variant="secondary" icon={Pause} iconPosition="start" disabled={busy || clearing} onClick={() => void disableSharing(tripId)}>Mettre en pause</Button>}
        <Button type="button" variant="ghost" icon={Trash2} iconPosition="start" loading={clearing} disabled={busy} onClick={() => void erasePosition()}>{clearing ? "Suppression…" : "Effacer ma position"}</Button>
      </div>
    </Card>
  );
}
