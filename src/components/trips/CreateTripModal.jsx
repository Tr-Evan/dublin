import { useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, LoaderCircle, MapPin, Plane, X } from "lucide-react";
import Button from "../ui/Button";
import { supabase } from "../../services/supabaseClient";
import { createTrip, updateTrip } from "../../services/tripService";
import { useAdminAuth } from "../../auth/AdminAuth";
import getErrorMessage from "../../utils/getErrorMessage";
import { DEFAULT_PRIMARY_COLOR, DEFAULT_THEME_MODE, getTripThemeStyle } from "../../utils/tripTheme";

const fieldClass = "mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-white outline-none transition focus:border-mint/40";

export default function CreateTripModal({ onClose, onCreated, onUpdated, trip = null }) {
  const { session } = useAdminAuth();
  const [title, setTitle] = useState(trip?.title ?? "");
  const [destination, setDestination] = useState(trip?.destination ?? "");
  const [startDate, setStartDate] = useState(trip?.startDate ?? "");
  const [endDate, setEndDate] = useState(trip?.endDate ?? "");
  const [primaryColor, setPrimaryColor] = useState(trip?.primaryColor ?? DEFAULT_PRIMARY_COLOR);
  const [themeMode, setThemeMode] = useState(trip?.themeMode ?? DEFAULT_THEME_MODE);
  const isEditing = Boolean(trip);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (!supabase) {
      setError("Configurez Supabase pour créer un voyage.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!session?.user?.id) {
        throw new Error("Connectez-vous avant de créer un voyage.");
      }

      const values = {
          title: title.trim(),
          destination: destination.trim(),
          startDate,
          endDate,
          primaryColor,
          themeMode,
      };
      let savedTrip;
      if (isEditing) {
        savedTrip = await updateTrip(trip.id, values);
      } else {
        savedTrip = await createTrip(values, session.user.id);
      }

      if (isEditing) await onUpdated(savedTrip.id, values);
      else onCreated(savedTrip.id);
    } catch (submitError) {
      const message = getErrorMessage(submitError);
      setError(`Impossible ${isEditing ? "d'enregistrer" : "de créer"} le voyage : ${message}`);
      setBusy(false);
    }
  }

  return createPortal(
    <div className="theme-scope fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/75 px-3 py-4 backdrop-blur-sm sm:items-center sm:p-5" data-trip-theme={themeMode} style={getTripThemeStyle(primaryColor, themeMode)} role="dialog" aria-modal="true" aria-labelledby="create-trip-title" onClick={() => { if (!busy) onClose(); }}>
      <section className="glass-card my-auto w-full max-w-lg rounded-3xl p-5 sm:p-7" onClick={(event) => event.stopPropagation()}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint">{isEditing ? "Paramètres du voyage" : "Nouveau voyage"}</p><h2 id="create-trip-title" className="mt-2 text-xl font-semibold text-white">{isEditing ? "Modifier le voyage" : "Créer un voyage"}</h2></div>
          <Button type="button" variant="secondary" icon={X} disabled={busy} onClick={onClose} aria-label="Fermer" className="min-h-10 px-3" />
        </div>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <label className="block text-xs font-medium text-slate-300">Titre<input required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Séjour en famille" className={fieldClass} /></label>
          <label className="block text-xs font-medium text-slate-300">Destination<span className="relative block"><MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-mint" /><input required maxLength={120} value={destination} onChange={(event) => setDestination(event.target.value)} placeholder="Ex. Lisbonne, Portugal" className={`${fieldClass} pl-9`} /></span></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-300">Date de début<span className="relative block"><CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mint" /><input type="date" required value={startDate} max={endDate || undefined} onChange={(event) => setStartDate(event.target.value)} className={`${fieldClass} pl-9`} /></span></label>
            <label className="text-xs font-medium text-slate-300">Date de fin<span className="relative block"><CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mint" /><input type="date" required value={endDate} min={startDate || undefined} onChange={(event) => setEndDate(event.target.value)} className={`${fieldClass} pl-9`} /></span></label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-300">Couleur d’accentuation<span className="mt-2 flex min-h-11 items-center gap-3 rounded-xl border border-white/10 bg-ink/80 px-3"><input type="color" aria-label="Couleur d’accentuation" value={primaryColor} onChange={(event) => setPrimaryColor(event.target.value)} className="h-8 w-10 cursor-pointer rounded border-0 bg-transparent p-0" /><span className="text-sm uppercase text-slate-300">{primaryColor}</span></span></label>
            <fieldset>
              <legend className="text-xs font-medium text-slate-300">Thème</legend>
              <div className="mt-2 flex min-h-11 items-center rounded-xl border border-white/10 bg-ink/80 p-1" role="group" aria-label="Thème du voyage">
                {["light", "dark"].map((theme) => (
                  <button key={theme} type="button" aria-pressed={themeMode === theme} onClick={() => setThemeMode(theme)} className={`min-h-9 flex-1 rounded-lg text-xs font-semibold transition ${themeMode === theme ? "bg-primary text-primary-foreground" : "text-slate-400 hover:text-white"}`}>{theme === "light" ? "Clair" : "Sombre"}</button>
                ))}
              </div>
            </fieldset>
          </div>
          {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>}
          <div className="flex justify-end gap-3 border-t border-white/[0.07] pt-4">
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Annuler</Button>
            <Button type="submit" icon={busy ? LoaderCircle : Plane} disabled={busy}>{busy ? (isEditing ? "Enregistrement…" : "Création…") : isEditing ? "Enregistrer" : "Créer le voyage"}</Button>
          </div>
        </form>
      </section>
    </div>,
    document.body,
  );
}
