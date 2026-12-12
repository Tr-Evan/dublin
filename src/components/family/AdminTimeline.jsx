import { useState } from "react";
import { ImagePlus, LoaderCircle, Send, Trash2 } from "lucide-react";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import { removeFamilyUpdate } from "../../services/timelineService";
import useFamilyUpdates from "../../hooks/useFamilyUpdates";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import FamilyUpdateComposer from "./FamilyUpdateComposer";
import SectionHeading from "../ui/SectionHeading";
import ImageGallery from "../ui/ImageGallery";
import { useOfflineSyncState } from "../../hooks/useOfflineSync";
import getErrorMessage from "../../utils/getErrorMessage";

export default function AdminTimeline() {
  const { session } = useAdminAuth();
  const { trip, tripId } = useTrip();
  const { updates, setUpdates, loading, error, refresh } = useFamilyUpdates();
  const { pendingCount, syncing, error: syncError, refreshPendingCount } = useOfflineSyncState();
  const [composing, setComposing] = useState(false);
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");

  async function deleteUpdate(update) {
    if (!window.confirm(`Supprimer le souvenir « ${update.title} » ?`)) return;
    setBusy(update.id);
    setActionError("");
    setMessage("");
    try {
      await removeFamilyUpdate(tripId, update);
      setUpdates((current) => current.filter((item) => item.id !== update.id));
      await refresh();
      setMessage("Le souvenir a été supprimé du journal.");
    } catch (deleteError) {
      setActionError(`Impossible de supprimer le souvenir. ${getErrorMessage(deleteError)}`);
    } finally {
      setBusy("");
    }
  }

  return (
    <section>
      <SectionHeading
        eyebrow="En direct avec les membres"
        title="Le journal de bord"
        description="Publiez les souvenirs du voyage. Chaque message et chaque photo apparaît en direct pour ses membres."
        action={<Button icon={Send} onClick={() => setComposing(true)}>Partager un souvenir</Button>}
      />
      {(actionError || error) && <p role="alert" className="mb-4 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{actionError || error}</p>}
      {syncError && <p role="alert" className="mb-4 rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{syncError}</p>}
      {(pendingCount > 0 || syncing) && <p role="status" className="mb-4 rounded-2xl border border-amber-200/15 bg-amber-200/[0.05] p-4 text-sm text-amber-100">{syncing ? "Envoi des souvenirs enregistrés hors ligne…" : `${pendingCount} souvenir${pendingCount === 1 ? "" : "s"} en attente d'envoi.`}</p>}
      {message && <p role="status" className="mb-4 rounded-2xl border border-mint/20 bg-mint/[0.06] p-4 text-sm text-mint">{message}</p>}
      {loading && !updates.length && <p className="text-sm text-muted">Chargement du journal…</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {updates.map((update) => (
          <article key={update.id} className="glass-card overflow-hidden rounded-2xl">
            <div className="p-3 pb-0"><ImageGallery images={update.photoUrls ?? (update.photoUrl ? [update.photoUrl] : [])} label={`Souvenir : ${update.title}`} className="h-40" /></div>
            <div className="flex items-start justify-between gap-3 p-4">
              <div><Badge tone="mint">{new Date(`${update.travel_date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} · {update.travel_time.slice(0, 5)}</Badge><h3 className="mt-2 font-semibold text-white">{update.title}</h3></div>
              <button type="button" disabled={busy === update.id} onClick={() => void deleteUpdate(update)} aria-label={`Supprimer le souvenir ${update.title}`} className="rounded-xl border border-white/10 p-2 text-slate-400 transition hover:text-rose-200 disabled:opacity-40">{busy === update.id ? <LoaderCircle size={15} className="animate-spin" /> : <Trash2 size={15} />}</button>
            </div>
            {update.description && <p className="px-4 pb-4 text-sm leading-5 text-slate-400">{update.description}</p>}
          </article>
        ))}
        {!loading && !updates.length && <div className="glass-card rounded-2xl p-6 text-sm text-muted md:col-span-2 xl:col-span-3"><ImagePlus size={19} className="mb-3 text-mint" />Pas encore de souvenir. Ajoutez une première photo ou un mot pendant le voyage.</div>}
      </div>
      {composing && <FamilyUpdateComposer tripId={tripId} destination={trip.destination} startDate={trip.startDate} endDate={trip.endDate} userId={session.user.id} onClose={() => setComposing(false)} onQueued={() => { setMessage("Réseau indisponible. Sauvegardé hors-ligne, envoi automatique dès le retour de la connexion."); void refreshPendingCount(); }} onPublished={(update) => { setUpdates((current) => [...current, update].sort((first, second) => first.travel_date.localeCompare(second.travel_date) || first.travel_time.localeCompare(second.travel_time))); setMessage("Le souvenir est partagé avec la famille."); void refresh(); }} />}
    </section>
  );
}
