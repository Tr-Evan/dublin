import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Camera, ImagePlus, Images, Send } from "lucide-react";
import { publishFamilyUpdate } from "../../services/timelineService";
import { clearJournalDraft, getJournalDraft, saveJournalDraft } from "../../services/journalDraftService";
import getErrorMessage from "../../utils/getErrorMessage";
import getSupportedImageMimeType from "../../utils/imageMimeType";
import Button from "../ui/Button";
import { Input, Select, Textarea } from "../ui/Field";
import Modal from "../ui/Modal";

const maxPhotoSize = 25 * 1024 * 1024;
const draftStorageKey = (key) => `triptogether:journal-draft:${key}`;
const legacyDraftStorageKey = (key) => `journal-draft:${key}`;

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
  const [time, setTime] = useState(() => (/^\d{2}:\d{2}$/.test(storedDraft.time) ? storedDraft.time : new Date().toTimeString().slice(0, 5)));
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
        setDraftWarning(`Souvenir envoyé, mais le brouillon n'a pas pu être supprimé : ${getErrorMessage(storageError)}`);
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
      setError("Ce format de photo n'est pas pris en charge. Choisissez des photos JPG ou PNG.");
      return;
    }
    if (selected.some((file) => file.size > maxPhotoSize)) {
      setError("Chaque photo doit faire 25 Mo maximum.");
      return;
    }
    photoTouched.current = true;
    setPhotos(selected);
  }

  return (
    <Modal
      onClose={onClose}
      dismissible={!busy}
      size="lg"
      eyebrow={`Journal de bord · ${destination}`}
      title="Publier un souvenir"
      description="Visible par tous les membres du voyage, proches compris."
      closeLabel="Fermer le formulaire"
    >
      <form onSubmit={(event) => void submit(event)} className="space-y-4 pb-24 sm:pb-2">
        <div className="grid grid-cols-2 gap-3">
          <Select label="Jour" required value={date} onChange={(event) => setDate(event.target.value)}>{tripDates.map((day) => <option key={day} value={day}>{new Date(`${day}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" })}</option>)}</Select>
          <Input label="Heure locale du voyage" type="time" required value={time} onChange={(event) => setTime(event.target.value)} />
        </div>
        <Input label="Titre" required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Première journée de visite" />
        <Textarea label={<>Message <span className="text-muted">(facultatif)</span></>} maxLength={1200} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Quelques mots pour les proches…" />
        <div
          className={`flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-5 text-center transition ${dragging ? "border-mint bg-mint/[0.08]" : "border-line-strong bg-surface"} ${photos.length ? "text-mint" : "text-slate-300"}`}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); setPhotoFiles(event.dataTransfer.files); }}
        >
          <ImagePlus size={22} className="text-mint" />
          <span className="text-sm font-medium">{photos.length ? `${photos.length} photo${photos.length === 1 ? "" : "s"} sélectionnée${photos.length === 1 ? "" : "s"}` : "Déposer des photos ici"}</span>
          <span className="text-xs text-muted">{photos.length ? photos.map((photo) => photo.name).join(" · ") : "Jusqu'à 8 photos · 25 Mo maximum par photo · Allégées automatiquement"}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label htmlFor="gallery-upload" className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-elevated px-3 text-sm font-medium text-slate-200 transition hover:border-primary hover:text-fg">
            <Images size={18} className="text-mint" />
            Galerie
          </label>
          <label htmlFor="camera-upload" className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-elevated px-3 text-sm font-medium text-slate-200 transition hover:border-primary hover:text-fg">
            <Camera size={18} className="text-mint" />
            Prendre une photo
          </label>
          <input className="hidden" type="file" accept="image/jpeg,image/png,image/webp" multiple id="gallery-upload" onChange={(event) => { setPhotoFiles(event.target.files); event.currentTarget.value = ""; }} />
          <input className="hidden" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" id="camera-upload" onChange={(event) => { setPhotoFiles(event.target.files); event.currentTarget.value = ""; }} />
        </div>
        {!photos.length && <p className="flex items-center gap-2 text-xs text-muted"><CalendarDays size={14} className="text-mint" />Les photos sont facultatives : le souvenir peut aussi être publié sans image.</p>}
        {draftWarning && <p role="status" className="rounded-xl border border-amber-200/15 bg-amber-200/[0.05] p-3 text-xs text-amber-100">{draftWarning}</p>}
        <p className="text-xs text-muted">Si vous fermez ce formulaire, votre brouillon vous attend tant que l'application reste ouverte.</p>
        {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3 border-t border-line pt-4">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Annuler</Button>
          <Button type="submit" icon={Send} loading={busy}>{busy ? "Publication…" : "Publier dans le journal"}</Button>
        </div>
      </form>
    </Modal>
  );
}
