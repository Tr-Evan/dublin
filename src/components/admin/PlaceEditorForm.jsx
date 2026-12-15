import { useEffect, useState } from "react";
import { ImagePlus, Save } from "lucide-react";
import CategoryCombobox from "../places/CategoryCombobox";
import Button from "../ui/Button";
import Tabs from "../ui/Tabs";
import getErrorMessage from "../../utils/getErrorMessage";
import { PLACE_KINDS } from "../../utils/placeCategories";

const blankPlace = {
  name: "",
  category: "",
  description: "",
  address: "",
  openingHours: "",
  price: "",
  priceRange: "",
  distance: "",
  mapQuery: "",
  officialWebsite: "",
  bookingLink: "",
  transportDetails: { mode: "", duration: "", route: "" },
  note: "",
  accent: "mint",
  details: [],
};

const inputClass = "mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-ink/80 px-3 text-sm text-white outline-none transition placeholder:text-muted/70 focus:border-mint/40";

export default function PlaceEditorForm({ place, defaultKind = "visite", categories = [], onSave }) {
  const [values, setValues] = useState({ ...blankPlace, kind: defaultKind });
  const [images, setImages] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValues(place ? {
      ...blankPlace,
      ...place,
      kind: place.kind ?? defaultKind,
      transportDetails: {
        ...blankPlace.transportDetails,
        ...(place.transportDetails ?? {}),
      },
    } : { ...blankPlace, kind: defaultKind });
    setImages([]);
    setError("");
  }, [place]);

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  // « www.site.fr » est refusé par les champs `url` : on complète l'adresse comme le ferait un navigateur.
  function completeUrl(field) {
    const value = values[field].trim();
    if (value && !/^[a-z][a-z\d+.-]*:/i.test(value)) update(field, `https://${value}`);
  }

  function updateTransport(field, value) {
    setValues((current) => ({
      ...current,
      transportDetails: { ...current.transportDetails, [field]: value },
    }));
  }

  function selectImages(fileList) {
    const selected = Array.from(fileList ?? []);
    if (selected.length > 8) {
      setError("Import limité à 8 photos.");
      return;
    }
    if (selected.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) {
      setError("Choisissez uniquement des photos JPEG, PNG ou WebP.");
      return;
    }
    setError("");
    setImages(selected);
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await onSave({ ...values, category: values.category.trim() }, images);
      if (!place) setValues({ ...blankPlace, kind: defaultKind });
      setImages([]);
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset className="rounded-2xl border border-white/[0.07] p-4 sm:p-5">
        <legend className="px-2 text-sm font-semibold text-white">Informations générales</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-300">Nom du lieu<input className={inputClass} maxLength={120} required value={values.name} onChange={(event) => update("name", event.target.value)} placeholder="Ex. Musée de la ville" /></label>
          <CategoryCombobox value={values.category} options={categories} onChange={(category) => update("category", category)} onPickKind={(kind) => update("kind", kind)} />
          <div className="sm:col-span-2">
            <p className="mb-2 text-xs font-medium text-slate-300">Rubrique où apparaît l'adresse</p>
            <Tabs label="Rubrique de l'adresse" value={values.kind} onChange={(kind) => update("kind", kind)} items={PLACE_KINDS} />
          </div>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">Description<textarea className={`${inputClass} min-h-24 py-3`} maxLength={1200} value={values.description} onChange={(event) => update("description", event.target.value)} placeholder="Qu'est-ce qui rend cette adresse spéciale ?" /></label>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">Adresse<input className={inputClass} value={values.address} onChange={(event) => update("address", event.target.value)} placeholder="Adresse complète" /></label>
          <label className="text-xs font-medium text-slate-300">Horaires d'ouverture<input className={inputClass} value={values.openingHours} onChange={(event) => update("openingHours", event.target.value)} placeholder="Ex. 9 h — 17 h" /></label>
          <label className="text-xs font-medium text-slate-300">Prix indicatif<input className={inputClass} value={values.price} onChange={(event) => update("price", event.target.value)} placeholder="Ex. ≈ 19 € / personne" /></label>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">Fourchette de prix<input className={inputClass} value={values.priceRange} onChange={(event) => update("priceRange", event.target.value)} placeholder="Ex. Entrée 8 € · menu 19 — 26 €" /></label>
          <label className="text-xs font-medium text-slate-300">Temps / distance totale<input className={inputClass} value={values.distance} onChange={(event) => update("distance", event.target.value)} placeholder="Ex. 12 min · 850 m" /></label>
          <label className="text-xs font-medium text-slate-300">Recherche Google Maps<input className={inputClass} value={values.mapQuery} onChange={(event) => update("mapQuery", event.target.value)} placeholder={values.name || "Nom du lieu"} /></label>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">À savoir<textarea className={`${inputClass} min-h-20 py-3`} maxLength={500} value={values.note} onChange={(event) => update("note", event.target.value)} placeholder="Conseil ou information utile" /></label>
        </div>
      </fieldset>
      <fieldset className="rounded-2xl border border-white/[0.07] p-4 sm:p-5">
        <legend className="px-2 text-sm font-semibold text-white">Transport</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-300">Mode
            <select className={inputClass} value={values.transportDetails.mode} onChange={(event) => updateTransport("mode", event.target.value)}>
              <option value="">Non précisé</option>
              <option value="marche">À pied</option>
              <option value="bus">Bus</option>
              <option value="tram">Tramway</option>
              <option value="taxi">Taxi</option>
              <option value="autre">Autre</option>
            </select>
          </label>
          <label className="text-xs font-medium text-slate-300">Durée (minutes)<input className={inputClass} type="number" min="0" max="1440" value={values.transportDetails.duration} onChange={(event) => updateTransport("duration", event.target.value === "" ? "" : Number(event.target.value))} placeholder="Ex. 13" /></label>
          <label className="text-xs font-medium text-slate-300 sm:col-span-2">Itinéraire<textarea className={`${inputClass} min-h-20 py-3`} maxLength={1000} value={values.transportDetails.route} onChange={(event) => updateTransport("route", event.target.value)} placeholder="Décrivez le trajet" /></label>
        </div>
      </fieldset>
      <fieldset className="rounded-2xl border border-white/[0.07] p-4 sm:p-5">
        <legend className="px-2 text-sm font-semibold text-white">Liens utiles</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-300">Site officiel<input className={inputClass} type="url" maxLength={500} value={values.officialWebsite} onChange={(event) => update("officialWebsite", event.target.value)} onBlur={() => completeUrl("officialWebsite")} placeholder="www.exemple.fr" /></label>
          <label className="text-xs font-medium text-slate-300">Lien de réservation<input className={inputClass} type="url" maxLength={500} value={values.bookingLink} onChange={(event) => update("bookingLink", event.target.value)} onBlur={() => completeUrl("bookingLink")} placeholder="www.exemple.fr/reserver" /></label>
        </div>
      </fieldset>
      <label
        className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-4 text-center text-sm transition ${dragging ? "border-mint bg-mint/[0.08] text-mint" : "border-white/15 bg-white/[0.02] text-slate-300 hover:border-mint/40"}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); selectImages(event.dataTransfer.files); }}
      >
        <ImagePlus size={22} className="text-mint" />
        <span>{images.length ? `${images.length} nouvelle${images.length === 1 ? "" : "s"} photo${images.length === 1 ? "" : "s"} sélectionnée${images.length === 1 ? "" : "s"}` : "Déposer des photos ou appuyer pour choisir"}</span>
        <span className="text-xs text-muted">{values.imageUrls?.length ? "Choisir de nouvelles photos remplace la galerie actuelle" : "Jusqu'à 8 photos · JPEG, PNG ou WebP · 8 Mo max chacune"}</span>
        <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => selectImages(event.target.files)} />
      </label>
      {values.imageUrls?.length > 0 && !images.length && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{values.imageUrls.map((url) => <img key={url} src={url} alt={`Photo de ${values.name}`} loading="lazy" className="h-24 w-full rounded-xl object-cover" />)}</div>}
      {error && <p role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>}
      <Button type="submit" icon={Save} loading={saving} className="w-full">{saving ? "Enregistrement…" : place ? "Enregistrer les modifications" : "Ajouter l'adresse"}</Button>
    </form>
  );
}
