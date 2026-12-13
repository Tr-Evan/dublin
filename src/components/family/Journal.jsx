import { useMemo, useState } from "react";
import { BookHeart, Check, Clock3, CloudUpload, ImageOff, MapPin, Send, Trash2 } from "lucide-react";
import FamilyUpdateComposer from "./FamilyUpdateComposer";
import Alert from "../ui/Alert";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Card from "../ui/Card";
import EmptyState from "../ui/EmptyState";
import ImageGallery from "../ui/ImageGallery";
import Skeleton, { LoadingState } from "../ui/Skeleton";
import { useToast } from "../ui/Toast";
import cn from "../ui/cn";
import { useAdminAuth } from "../../auth/AdminAuth";
import { useTrip } from "../../contexts/TripContext";
import useFamilyUpdates from "../../hooks/useFamilyUpdates";
import useSchedule from "../../hooks/useSchedule";
import { useOfflineSyncState } from "../../hooks/useOfflineSync";
import { removeFamilyUpdate } from "../../services/timelineService";
import getErrorMessage from "../../utils/getErrorMessage";
import { canContribute } from "../../utils/roles";

const formatDate = (date, options) => date.toLocaleDateString("fr-FR", options);

function listTripDays(startDate, endDate) {
  if (!startDate || !endDate) return [];
  const last = new Date(`${endDate}T12:00:00`);
  const days = [];
  for (const date = new Date(`${startDate}T12:00:00`); date <= last; date.setDate(date.getDate() + 1)) {
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    days.push({ key, date: new Date(date), number: days.length + 1 });
  }
  return days;
}

function BlockTitle({ children }) {
  return <p className="mb-3 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">{children}<span aria-hidden="true" className="h-px flex-1 bg-[var(--color-border)]" /></p>;
}

function JournalEntry({ update, deleting, onDelete, showDate = false }) {
  const photos = update.photoUrls ?? (update.photoUrl ? [update.photoUrl] : []);
  // Hors ligne, le cache conserve le texte mais pas les liens signés des photos.
  const missingPhotos = photos.length ? 0 : (update.image_paths ?? update.imagePaths ?? []).length;
  return (
    <article className="space-y-3">
      <ImageGallery images={photos} label={`Souvenir de voyage : ${update.title}`} variant="mosaic" />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            {showDate && <Badge className="px-2.5 py-1">{formatDate(new Date(`${update.travel_date}T12:00:00`), { day: "numeric", month: "long", year: "numeric" })}</Badge>}
            <Badge tone="primary" icon={Clock3} className="px-2.5 py-1">{update.travel_time.slice(0, 5)}</Badge>
            {missingPhotos > 0 && <Badge icon={ImageOff} className="px-2.5 py-1">{missingPhotos} photo{missingPhotos === 1 ? "" : "s"} visible{missingPhotos === 1 ? "" : "s"} en ligne</Badge>}
          </div>
          <h4 className="mt-2 font-display text-xl font-semibold tracking-tight text-fg sm:text-2xl">{update.title}</h4>
        </div>
        {onDelete && <Button type="button" size="sm" variant="ghost" icon={Trash2} loading={deleting} aria-label={`Supprimer le souvenir ${update.title}`} title="Supprimer ce souvenir" onClick={() => void onDelete(update)} />}
      </div>
      {update.description && <p className="max-w-prose whitespace-pre-wrap text-[15px] leading-7 text-slate-300">{update.description}</p>}
    </article>
  );
}

function ProgrammeSteps({ activities }) {
  return (
    <Card variant="sand" padding="none" className="divide-y divide-line px-4">
      {activities.map((activity) => {
        const place = Array.isArray(activity.places) ? activity.places[0] : activity.places;
        if (!place) return null;
        return (
          <div key={activity.id} className="flex items-start gap-3 py-3">
            <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg border", activity.visited ? "border-primary-border bg-primary-soft text-primary" : "border-line-strong text-muted")}>
              {activity.visited ? <Check size={15} aria-label="Fait" /> : <Clock3 size={14} aria-label="Prévu" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm font-semibold", activity.visited ? "text-muted line-through" : "text-fg")}>{place.name}</p>
              {place.address && <p className="mt-1 flex items-start gap-1.5 text-xs text-muted"><MapPin size={12} aria-hidden="true" className="mt-0.5 shrink-0" />{place.address}</p>}
            </div>
          </div>
        );
      })}
    </Card>
  );
}

/** Journal de bord : récit chronologique du voyage, programme et souvenirs séparés jour par jour. */
export default function Journal() {
  const { trip, tripId, role } = useTrip();
  const { session } = useAdminAuth();
  const { toast } = useToast();
  const canWrite = canContribute(role);
  const tripDays = useMemo(() => listTripDays(trip?.startDate, trip?.endDate), [trip?.startDate, trip?.endDate]);
  const { schedule, error: scheduleError } = useSchedule();
  const { updates, setUpdates, loading, error, refresh } = useFamilyUpdates();
  const { pendingCount, syncing, error: syncError, refreshPendingCount } = useOfflineSyncState();
  const [composing, setComposing] = useState(false);
  const [deletingId, setDeletingId] = useState("");

  // Seuls les jours qui ont un souvenir ou une étape apparaissent.
  const days = tripDays
    .map((day) => ({
      ...day,
      updates: updates.filter((update) => update.travel_date === day.key),
      activities: schedule.filter((activity) => activity.visit_date === day.key),
    }))
    .filter((day) => day.updates.length || day.activities.length);
  // Après un changement de dates, ces souvenirs restent consultables et supprimables.
  const outsideUpdates = updates.filter((update) => !tripDays.some(({ key }) => key === update.travel_date));
  const photoCount = updates.reduce((total, update) => total + (update.image_paths ?? update.imagePaths ?? []).length, 0);

  // Même périmètre que les policies Storage : l'organisateur, ou l'auteur du souvenir.
  const canDelete = (update) => role === "admin" || (canWrite && update.user_id === session?.user?.id);

  async function deleteUpdate(update) {
    if (!window.confirm(`Supprimer le souvenir « ${update.title} » ?`)) return;
    setDeletingId(update.id);
    try {
      await removeFamilyUpdate(tripId, update);
      setUpdates((current) => current.filter((item) => item.id !== update.id));
      await refresh();
      toast("Le souvenir a été supprimé du journal.", { tone: "success" });
    } catch (deleteError) {
      toast(`Impossible de supprimer le souvenir. ${getErrorMessage(deleteError)}`, { tone: "error", duration: 0 });
    } finally {
      setDeletingId("");
    }
  }

  function addPublished(update) {
    setUpdates((current) => [...current, update].sort((first, second) => first.travel_date.localeCompare(second.travel_date) || first.travel_time.localeCompare(second.travel_time)));
    toast("Le souvenir est publié dans le journal de bord.", { tone: "success" });
    void refresh();
  }

  const renderUpdate = (update, props) => <JournalEntry key={update.id} update={update} deleting={deletingId === update.id} onDelete={canDelete(update) ? deleteUpdate : undefined} {...props} />;
  const publishButton = <Button type="button" icon={Send} iconPosition="start" onClick={() => setComposing(true)}>Publier un souvenir</Button>;

  return (
    <section aria-label="Journal de bord" className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight text-fg">Journal de bord</h2>
          <p className="mt-2 text-sm text-muted">
            {loading && !updates.length ? "Chargement des nouvelles…" : `${updates.length} souvenir${updates.length === 1 ? "" : "s"} · ${photoCount} photo${photoCount === 1 ? "" : "s"}`}
          </p>
        </div>
        {canWrite && publishButton}
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {canWrite && syncError && <Alert tone="error">{syncError}</Alert>}
      {canWrite && (pendingCount > 0 || syncing) && <Alert tone="warning" icon={CloudUpload}>{syncing ? "Envoi de vos souvenirs écrits sans réseau…" : `${pendingCount} souvenir${pendingCount === 1 ? "" : "s"} en attente d'envoi : départ automatique au retour du réseau.`}</Alert>}

      {days.length > 1 && (
        <nav aria-label="Aller à une journée" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {days.map((day) => <a key={day.key} href={`#jour-${day.key}`} className="shrink-0 rounded-full border border-line bg-elevated px-3.5 py-2 text-xs font-semibold text-muted hover:border-primary-border hover:text-fg">J{day.number} · {formatDate(day.date, { day: "numeric", month: "short" })}</a>)}
        </nav>
      )}

      {loading && !days.length && !outsideUpdates.length ? (
        <LoadingState label="Chargement du journal…" className="space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="aspect-[16/9] rounded-3xl" />
        </LoadingState>
      ) : !days.length && !outsideUpdates.length ? (
        <EmptyState
          icon={BookHeart}
          title="Le journal attend sa première page."
          description={canWrite ? "Publiez une photo ou quelques mots : ils se rangeront dans la journée correspondante." : "Les récits et photos des voyageurs apparaîtront ici, jour après jour."}
          action={canWrite ? publishButton : null}
        />
      ) : null}

      {days.map((day) => (
        <section key={day.key} id={`jour-${day.key}`} aria-label={formatDate(day.date, { weekday: "long", day: "numeric", month: "long" })} className="scroll-mt-24 border-t border-line pt-8 md:grid md:grid-cols-[10rem_minmax(0,1fr)] md:gap-8">
          <header className="mb-5 md:sticky md:top-24 md:mb-0 md:self-start">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Jour {day.number}</p>
            <h3 className="mt-1 font-display text-3xl font-semibold capitalize tracking-tight text-fg">{formatDate(day.date, { weekday: "long" })}</h3>
            <p className="text-sm text-muted">{formatDate(day.date, { day: "numeric", month: "long" })}</p>
          </header>
          <div className="min-w-0 space-y-8">
            {day.activities.length > 0 && (
              <div>
                <BlockTitle>Au programme · horaire non précisé</BlockTitle>
                <ProgrammeSteps activities={day.activities} />
              </div>
            )}
            <div>
              <BlockTitle>Souvenirs</BlockTitle>
              {day.updates.length
                ? <div className="space-y-10">{day.updates.map((update) => renderUpdate(update))}</div>
                : <p className="text-sm text-muted">Pas encore de petit mot pour cette journée.</p>}
            </div>
          </div>
        </section>
      ))}

      {outsideUpdates.length > 0 && (
        <section aria-label="Souvenirs hors des dates du voyage" className="border-t border-line pt-8 md:grid md:grid-cols-[10rem_minmax(0,1fr)] md:gap-8">
          <h3 className="mb-5 font-display text-xl font-semibold text-fg md:mb-0">Hors des dates du voyage</h3>
          <div className="min-w-0 space-y-10">{outsideUpdates.map((update) => renderUpdate(update, { showDate: true }))}</div>
        </section>
      )}

      {scheduleError && <p role="status" className="text-sm text-muted">Le programme est momentanément indisponible. Les souvenirs restent consultables ici.</p>}
      {canWrite && days.length > 0 && <div className="flex justify-center border-t border-line pt-6">{publishButton}</div>}

      {canWrite && composing && <FamilyUpdateComposer tripId={tripId} destination={trip.destination} startDate={trip.startDate} endDate={trip.endDate} userId={session.user.id} onClose={() => setComposing(false)} onPublished={addPublished} onQueued={() => { toast("Pas de réseau : votre souvenir est gardé sur cet appareil et partira dès le retour de la connexion.", { duration: 8000 }); void refreshPendingCount(); }} />}
    </section>
  );
}
