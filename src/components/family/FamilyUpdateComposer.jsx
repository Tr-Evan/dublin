import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Camera, ImagePlus, Images, LoaderCircle, Send, X } from "lucide-react";
import { publishFamilyUpdate } from "../../services/timelineService";
import { clearJournalDraft, getJournalDraft, saveJournalDraft } from "../../services/journalDraftService";
import getErrorMessage from "../../utils/getErrorMessage";
import getSupportedImageMimeType from "../../utils/imageMimeType";
import Button from "../ui/Button";

const maxPhotoSize = 25 * 1024 * 1024;
const draftStorageKey = (key) => `triptogether:journal-draft:${key}`;
const legacyDraftStorageKey = (key) => `journal-draft:${key}`;
const inputClass = "mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-white outline-none transition placeholder:text-muted/70 focus:border-mint/40";

export default function FamilyUpdateComposer({ tripId, destination, startDate, endDate, userId, onClose, onPublished, onQueued }) {
  const draftKey = `${tripId}:${userId}`;
  const tripDates = useMemo(() => {
    if (!startDate || !endDate) return [];
    const first = new Date(`${startDate}T12:00:00`);
    const last = new Date(`${endDate}T12:00:00`);
    const dates = [];
    for (const current = new Date(first); current <= last; current.setDate(current.getDate() + 1)) {
      dates.push(`${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, "0")}-${String(current.getDate()).padStart(2, "0")}`);
    }
    return dates;
  }, [startDate, endDate]);
  const [storedDraft] = useState(() => {
    try {
      const currentKey = draftStorageKey(draftKey);
      const legacyKey = legacyDraftStorageKey(draftKey);
      const currentDraft = sessionStorage.getItem(currentKey);
      const legacyDraft = currentDraft ? null : sessionStorage.getItem(legacyKey);
      if (legacyDraft) {
        try {
          sessionStorage.setItem(currentKey, legacyDraft);
          sessionStorage.removeItem(legacyKey);
        } catch (migrationError) {
          console.warn("Impossible de migrer le brouillon de journal vers HeyHans.", migrationError);
        }
      }
      const parsed = JSON.parse(currentDraft || legacyDraft || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (storageError) {
      console.warn("Impossible de restaurer le texte du brouillon.", storageError);
      return {};
    }
  });
  const [date, setDate] = useState(() => tripDates.includes(storedDraft.date) ? storedDraft.date : tripDates[0] ?? "");
  const [time, setTime] = useState(() => storedDraft.time || new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()));
  const [title, setTitle] = useState(() => typeof storedDraft.title === "string" ? storedDraft.title : "");
  const [description, setDescription] = useState(() => typeof storedDraft.description === "string" ? storedDraft.description : "");
  const [photos, setPhotos] = useState([]);
  const [photosLoaded, setPhotosLoaded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draftWarning, setDraftWarning] = useState("");
  const photoTouched = useRef(false);

  useEffect(() => {
    let active = true;
    getJournalDraft(draftKey)
      .then((savedPhotos) => {
        if (active && !photoTouched.current) setPhotos(savedPhotos);
      })
      .catch((storageError) => {
        if (active) setDraftWarning(`Les photos du brouillon n'ont pas pu être restaurées : ${getErrorMessage(storageError)}`);
      })
      .finally(() => {
        if (active) setPhotosLoaded(true);
      });
    return () => { active = false; };
  }, [draftKey]);

  useEffect(() => {
    try {
      sessionStorage.setItem(draftStorageKey(draftKey), JSON.stringify({ date, time, title, description }));
      sessionStorage.removeItem(legacyDraftStorageKey(draftKey));
    } catch (storageError) {
      setDraftWarning(`Le texte du brouillon n'a pas pu être sauvegardé : ${getErrorMessage(storageError)}`);
    }
  }, [date, time, title, description, draftKey]);

  useEffect(() => {
    if (!photosLoaded) return;
    saveJournalDraft(draftKey, photos).catch((storageError) => {
      setDraftWarning(`Les photos du brouillon n'ont pas pu être sauvegardées : ${getErrorMessage(storageError)}`);
    });
  }, [photos, photosLoaded, draftKey]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await publishFamilyUpdate({ tripId, travelDate: date, travelTime: time, title, description, photos, userId });
      try {
        await clearJournalDraft(draftKey);
        sessionStorage.removeItem(draftStorageKey(draftKey));
        sessionStorage.removeItem(legacyDraftStorageKey(draftKey));
      } catch (storageError) {
        setDraftWarning(`Souvenir envoyé, mais le brouillon local n'a pas pu être supprimé : ${getErrorMessage(storageError)}`);
      }
      if (result.queued) onQueued?.();
      else onPublished(result.update);
      onClose();
    } catch (publishError) {
      setError(getErrorMessage(publishError));
    } finally {
      setBusy(false);
    }
  }

  function setPhotoFiles(files) {
    setError("");
    const selected = Array.from(files ?? []);
    if (selected.length > 8) {
      setError("Vous ne pouvez sélectionner que 8 photos maximum par souvenir.");
      return;
    }
    if (selected.some((file) => !getSupportedImageMimeType(file))) {
      setError("Choisissez uniquement des photos JPEG, PNG ou WebP.");
      return;
    }
    if (selected.some((file) => file.size > maxPhotoSize)) {
      setError("Chaque photo doit faire 25 Mo maximum.");
      return;
    }
    photoTouched.current = true;
    setPhotos(selected);
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto overscroll-y-contain bg-black/75 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[calc(7rem+env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="family-update-title"
      onClick={() => { if (!busy) onClose(); }}
    >
      <section
        className="glass-card my-0 h-auto w-full max-w-xl shrink-0 rounded-3xl p-5 sm:my-auto sm:max-h-[90dvh] sm:overflow-y-auto sm:p-7"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint">Un petit mot de {destination}</p><h2 id="family-update-title" className="mt-2 text-xl font-semibold text-white">Partager un souvenir</h2><p className="mt-1 text-sm text-muted">En direct sur le journal du voyage.</p></div>
          <Button type="button" variant="secondary" icon={X} disabled={busy} onClick={onClose} aria-label="Fermer le formulaire" className="min-h-10 px-3" />
        </div>
        <form onSubmit={(event) => void submit(event)} className="space-y-4 pb-24 sm:pb-2">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-300">Jour<select required value={date} onChange={(event) => setDate(event.target.value)} className={inputClass}>{tripDates.map((day) => <option key={day} value={day}>{new Date(`${day}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" })}</option>)}</select></label>
            <label className="text-xs font-medium text-slate-300">Heure locale du voyage<input type="time" required value={time} onChange={(event) => setTime(event.target.value)} className={inputClass} /></label>
          </div>
          <label className="block text-xs font-medium text-slate-300">Titre<input required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Première journée de visite" className={inputClass} /></label>
          <label className="block text-xs font-medium text-slate-300">Message <span className="text-muted">(facultatif)</span><textarea maxLength={1200} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Quelques mots pour la famille…" className={`${inputClass} resize-y py-3`} /></label>
          <div
            className={`flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-5 text-center transition ${dragging ? "border-mint bg-mint/[0.08]" : "border-white/20 bg-white/[0.025]"} ${photos.length ? "text-mint" : "text-slate-300"}`}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); setPhotoFiles(event.dataTransfer.files); }}
          >
            <ImagePlus size={22} className="text-mint" />
            <span className="text-sm font-medium">{photos.length ? `${photos.length} photo${photos.length === 1 ? "" : "s"} sélectionnée${photos.length === 1 ? "" : "s"}` : "Déposer des photos ici"}</span>
            <span className="text-xs text-muted">{photos.length ? photos.map((photo) => photo.name).join(" · ") : "Jusqu'à 8 photos · 25 Mo maximum par photo · Optimisées avant partage"}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="gallery-upload" className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm font-medium text-slate-200 transition hover:border-mint/40 hover:text-white">
              <Images size={18} className="text-mint" />
              Galerie
            </label>
            <label htmlFor="camera-upload" className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm font-medium text-slate-200 transition hover:border-mint/40 hover:text-white">
              <Camera size={18} className="text-mint" />
              Prendre une photo
            </label>
            <input className="hidden" type="file" accept="image/jpeg,image/png,image/webp" multiple id="gallery-upload" onChange={(event) => { setPhotoFiles(event.target.files); event.currentTarget.value = ""; }} />
            <input className="hidden" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" id="camera-upload" onChange={(event) => { setPhotoFiles(event.target.files); event.currentTarget.value = ""; }} />
          </div>
          {!photos.length && <p className="flex items-center gap-2 text-xs text-muted"><CalendarDays size={14} className="text-mint" />Les photos sont facultatives : le souvenir peut aussi être publié sans image.</p>}
          {draftWarning && <p role="status" className="rounded-xl border border-amber-200/15 bg-amber-200/[0.05] p-3 text-xs text-amber-100">{draftWarning}</p>}
          <p className="text-xs text-muted">Le texte est sauvegardé dans cette session et les photos dans le stockage local de cet appareil.</p>
          {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>}
          <div className="flex flex-wrap justify-end gap-3 border-t border-white/[0.07] pt-4">
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Annuler</Button>
            <Button type="submit" icon={busy ? LoaderCircle : Send} disabled={busy}>{busy ? "Publication…" : "Publier pour la famille"}</Button>
          </div>
        </form>
      </section>
    </div>,
    document.body,
  );
}
