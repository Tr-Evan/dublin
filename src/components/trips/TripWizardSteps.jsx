import { useCallback } from "react";
import {
  Baby, BedDouble, Bike, CalendarDays, Car, Check, CircleAlert, Footprints, Heart, Landmark, MapPin, Martini, Minus,
  Moon, Pipette, Plus, Sparkles, Sun, TrainFront, TramFront, Trees, User, Users, UtensilsCrossed,
} from "lucide-react";
import { Input } from "../ui/Field";
import Tabs from "../ui/Tabs";
import cn from "../ui/cn";
import PlaceAutocomplete from "./PlaceAutocomplete";
import { searchAccommodations, searchDestinations } from "../../services/geocodeService";
import { getTripThemeStyle } from "../../utils/tripTheme";
import { daysBetween, formatTripDate } from "../../utils/tripStatus";
import { MAX_TRAVELERS, radiusOptionsFor } from "../../utils/tripDetails";

/* ── Options affichées ─────────────────────────────────────────────────────── */

const TRAVEL_STYLES = [
  { value: "solo", label: "Solo", icon: User },
  { value: "couple", label: "Couple", icon: Heart },
  { value: "family", label: "Famille", icon: Baby },
  { value: "group", label: "Groupe", icon: Users },
];

const MOBILITY_OPTIONS = [
  { value: "walk", label: "À pied uniquement", description: "Tout se fait à pied", icon: Footprints },
  { value: "public_transport", label: "Transports en commun", description: "Métro, bus, tram", icon: TramFront },
  { value: "train", label: "Train", description: "Escapades régionales", icon: TrainFront },
  { value: "car", label: "Voiture / location", description: "Liberté d'horaires", icon: Car },
  { value: "bike", label: "Vélo / trottinette", description: "En libre-service ou loué", icon: Bike },
];

const INTEREST_OPTIONS = [
  { value: "food", label: "Gastronomie", icon: UtensilsCrossed },
  { value: "culture", label: "Culture & Musées", icon: Landmark },
  { value: "nightlife", label: "Bars & Vie nocturne", icon: Martini },
  { value: "nature", label: "Nature & Balades", icon: Trees },
  { value: "offbeat", label: "Insolite", icon: Sparkles },
];

/** Palette « Warm Minimalist » : teintes terreuses, désaturées, lisibles en clair comme en sombre. */
const ACCENT_PALETTE = [
  { value: "#4f7360", label: "Sauge" },
  { value: "#b5654a", label: "Terracotta" },
  { value: "#a8823c", label: "Ocre" },
  { value: "#6b7445", label: "Olive" },
  { value: "#3f7a7a", label: "Lagune" },
  { value: "#4a6582", label: "Ardoise" },
  { value: "#7a4f6a", label: "Prune" },
  { value: "#2f3a4a", label: "Encre" },
];

const DURATION_PRESETS = [
  { nights: 2, label: "Week-end" },
  { nights: 4, label: "5 jours" },
  { nights: 7, label: "1 semaine" },
  { nights: 14, label: "2 semaines" },
];

/* ── Utilitaires ───────────────────────────────────────────────────────────── */

function addDaysISO(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function formatDuration(startDate, endDate) {
  if (!startDate || !endDate || endDate < startDate) return "";
  const nights = daysBetween(startDate, endDate);
  if (nights === 0) return "1 journée";
  return `${nights + 1} jours · ${nights} nuit${nights > 1 ? "s" : ""}`;
}

/* ── Briques d'interface ───────────────────────────────────────────────────── */

function StepSection({ title, description, children, className }) {
  return (
    <section className={cn("space-y-3", className)}>
      {(title || description) && (
        <div>
          {title && <h4 className="text-sm font-semibold text-fg">{title}</h4>}
          {description && <p className="mt-0.5 text-xs leading-5 text-muted">{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

function FieldError({ children }) {
  if (!children) return null;
  return <p className="flex items-center gap-1.5 text-xs text-rose-200" role="alert"><CircleAlert size={13} aria-hidden="true" />{children}</p>;
}

/** Bouton-pastille sélectionnable (sélection simple ou multiple selon l'usage). */
function Pill({ selected, onClick, icon: Icon, children, disabled }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50",
        selected ? "border-primary bg-primary-soft text-primary" : "border-line bg-elevated text-muted hover:border-line-strong hover:text-fg",
      )}
    >
      {Icon && <Icon size={15} aria-hidden="true" />}
      {children}
      {selected && <Check size={14} aria-hidden="true" />}
    </button>
  );
}

function ChoiceCard({ selected, onClick, icon: Icon, label, description }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "relative flex min-h-[4.5rem] items-center gap-3 rounded-2xl border p-3 text-left transition duration-200 active:scale-[0.99]",
        selected ? "border-primary bg-primary-soft shadow-soft-sm" : "border-line bg-elevated hover:border-line-strong",
      )}
    >
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl transition", selected ? "bg-primary text-primary-foreground" : "bg-surface text-muted")}>
        <Icon size={18} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className={cn("block text-sm font-semibold", selected ? "text-primary" : "text-fg")}>{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
      </span>
      {selected && <Check size={15} aria-hidden="true" className="absolute right-3 top-3 text-primary" />}
    </button>
  );
}

function toggleValue(list, value) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/* ── Étape 1 — Destination & dates ─────────────────────────────────────────── */

export function DestinationStep({ form, update, errors, suggestedTitle }) {
  const fetchDestinations = useCallback((query, signal) => searchDestinations(query, signal), []);
  const duration = formatDuration(form.startDate, form.endDate);
  const located = form.destinationLat != null && form.destinationLng != null;
  const nights = form.startDate && form.endDate && form.endDate >= form.startDate ? daysBetween(form.startDate, form.endDate) : null;

  return (
    <div className="space-y-6">
      <StepSection>
        <PlaceAutocomplete
          label="Où partez-vous ?"
          icon={MapPin}
          required
          maxLength={120}
          placeholder="Ex. Lisbonne, Dublin, Kyoto…"
          value={form.destination}
          error={errors.destination}
          hint={located
            ? `Destination localisée${form.destinationPlace?.region ? ` · ${form.destinationPlace.region}` : ""}`
            : "Choisissez une suggestion pour localiser la ville (météo, carte et recommandations)."}
          fetcher={fetchDestinations}
          toOption={(place) => ({ primary: place.city, secondary: [place.region, place.country].filter(Boolean).join(", "), icon: MapPin })}
          onChange={(text) => update({ destination: text, destinationPlace: null, destinationLat: null, destinationLng: null })}
          onSelect={(place) => update({
            destination: [place.city, place.country].filter(Boolean).join(", "),
            destinationPlace: { city: place.city, region: place.region, country: place.country, countryCode: place.countryCode },
            destinationLat: place.lat,
            destinationLng: place.lng,
          })}
        />
      </StepSection>

      <StepSection title="Dates du séjour">
        <div className="grid grid-cols-2 gap-3">
          <Input label="Arrivée" icon={CalendarDays} type="date" required value={form.startDate} max={form.endDate || undefined} error={errors.startDate} onChange={(event) => update({ startDate: event.target.value })} />
          <Input label="Départ" icon={CalendarDays} type="date" required value={form.endDate} min={form.startDate || undefined} error={errors.endDate} onChange={(event) => update({ endDate: event.target.value })} />
        </div>
        {form.startDate && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Durées rapides">
            {DURATION_PRESETS.map((preset) => (
              <Pill key={preset.nights} selected={nights === preset.nights} onClick={() => update({ endDate: addDaysISO(form.startDate, preset.nights) })}>
                {preset.label}
              </Pill>
            ))}
          </div>
        )}
        <p aria-live="polite" className={cn("text-sm font-medium", duration ? "text-primary" : "text-muted")}>
          {duration ? `Durée : ${duration}` : "La durée s'affichera une fois les dates choisies."}
        </p>
      </StepSection>

      <StepSection>
        <Input
          label="Titre du voyage"
          required
          maxLength={120}
          value={form.title}
          error={errors.title}
          placeholder={suggestedTitle || "Ex. Séjour en famille"}
          hint={!form.titleTouched && suggestedTitle ? "Suggéré d'après la destination : modifiez-le librement." : undefined}
          onChange={(event) => update({ title: event.target.value, titleTouched: true })}
        />
        {form.titleTouched && suggestedTitle && suggestedTitle !== form.title && (
          <button type="button" onClick={() => update({ title: suggestedTitle, titleTouched: false })} className="text-xs font-semibold text-primary underline-offset-4 hover:underline">
            Utiliser la suggestion « {suggestedTitle} »
          </button>
        )}
      </StepSection>
    </div>
  );
}

/* ── Étape 2 — Hébergement ─────────────────────────────────────────────────── */

/** Interrupteur de la génération automatique (lieux réels, photos, trajets) à l'enregistrement. */
function AutoPlanSwitch({ form, update, isEditing }) {
  const anchor = form.hasAccommodation ? "l'hébergement" : "la destination";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={form.autoPlan}
      onClick={() => update({ autoPlan: !form.autoPlan })}
      className={cn(
        "flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition duration-200",
        form.autoPlan ? "border-primary bg-primary-soft" : "border-line bg-elevated hover:border-line-strong",
      )}
    >
      <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", form.autoPlan ? "bg-primary text-primary-foreground" : "bg-surface text-muted")}>
        <Sparkles size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-fg">
          {isEditing ? `Actualiser les suggestions si ${anchor} change` : `Suggérer des lieux autour de ${anchor}`}
        </span>
        <span className="mt-0.5 block text-xs leading-5 text-muted">
          Restaurants, visites et sorties réels (OpenStreetMap), photos publiques, prix indicatifs et temps de trajet. Lancé à l'enregistrement, en arrière-plan.
        </span>
      </span>
      <span aria-hidden="true" className={cn("relative h-6 w-11 shrink-0 rounded-full transition", form.autoPlan ? "bg-primary" : "bg-line-strong")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-[#fff] shadow-soft-sm transition-all duration-200", form.autoPlan ? "left-[1.375rem]" : "left-0.5")} />
      </span>
    </button>
  );
}

export function AccommodationStep({ form, update, errors, isEditing = false }) {
  const near = form.destinationLat != null && form.destinationLng != null ? { lat: form.destinationLat, lng: form.destinationLng } : null;
  const nearLat = near?.lat;
  const nearLng = near?.lng;
  const fetchAccommodations = useCallback(
    (query, signal) => searchAccommodations(query, { near: nearLat != null ? { lat: nearLat, lng: nearLng } : null, signal }),
    [nearLat, nearLng],
  );
  const located = form.accommodationLat != null && form.accommodationLng != null;
  const city = form.destinationPlace?.city || form.destination.split(",")[0].trim();

  return (
    <div className="space-y-6">
      <button
        type="button"
        role="switch"
        aria-checked={form.hasAccommodation}
        onClick={() => update({ hasAccommodation: !form.hasAccommodation })}
        className={cn(
          "flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition duration-200",
          form.hasAccommodation ? "border-primary bg-primary-soft" : "border-line bg-elevated hover:border-line-strong",
        )}
      >
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", form.hasAccommodation ? "bg-primary text-primary-foreground" : "bg-surface text-muted")}>
          <BedDouble size={20} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-fg">J'ai déjà réservé un hébergement</span>
          <span className="mt-0.5 block text-xs text-muted">Hôtel, Airbnb, logement chez l'habitant…</span>
        </span>
        <span aria-hidden="true" className={cn("relative h-6 w-11 shrink-0 rounded-full transition", form.hasAccommodation ? "bg-primary" : "bg-line-strong")}>
          <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-[#fff] shadow-soft-sm transition-all duration-200", form.hasAccommodation ? "left-[1.375rem]" : "left-0.5")} />
        </span>
      </button>

      {form.hasAccommodation ? (
        <div className="space-y-4">
          <PlaceAutocomplete
            label="Nom de l'établissement ou adresse"
            icon={BedDouble}
            minLength={3}
            maxLength={200}
            placeholder={city ? `Ex. un hôtel, une rue à ${city}…` : "Ex. Hôtel des Arts, 12 rue…"}
            value={form.accommodationName}
            hint={near ? `Suggestions centrées sur ${city}.` : "Destination non localisée : les suggestions ne sont pas filtrées autour de la ville."}
            emptyLabel="Aucune suggestion : gardez votre saisie et complétez l'adresse ci-dessous."
            fetcher={fetchAccommodations}
            toOption={(place) => ({ primary: place.name, secondary: place.address, icon: place.isLodging ? BedDouble : MapPin })}
            onChange={(text) => update({ accommodationName: text, accommodationLat: null, accommodationLng: null })}
            onSelect={(place) => update({ accommodationName: place.name, accommodationAddress: place.address, accommodationLat: place.lat, accommodationLng: place.lng })}
          />
          <Input
            label="Adresse complète"
            icon={MapPin}
            maxLength={400}
            placeholder="Numéro, rue, code postal, ville"
            value={form.accommodationAddress}
            onChange={(event) => update({ accommodationAddress: event.target.value, accommodationLat: null, accommodationLng: null })}
          />
          <FieldError>{errors.accommodation}</FieldError>
          <p className={cn("flex items-start gap-2 rounded-2xl border p-3 text-xs leading-5", located ? "border-primary/30 bg-primary-soft text-fg" : "border-line bg-surface text-muted")}>
            {located ? <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" /> : <MapPin size={15} aria-hidden="true" className="mt-0.5 shrink-0" />}
            {located
              ? "Hébergement localisé : vos recommandations seront calculées autour de ce point."
              : "Non localisé : choisissez une suggestion pour placer l'hébergement sur la carte. La saisie libre est conservée telle quelle."}
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-line p-5 text-sm leading-6 text-muted">
          <p className="font-semibold text-fg">Pas encore réservé ? Aucun souci.</p>
          <p className="mt-1">
            Vous pourrez renseigner votre hébergement plus tard dans <span className="font-medium text-fg">Paramètres du voyage</span>.
            {city ? ` En attendant, les suggestions se baseront sur le centre de ${city}.` : ""}
          </p>
        </div>
      )}

      <AutoPlanSwitch form={form} update={update} isEditing={isEditing} />
    </div>
  );
}

/* ── Étape 3 — Voyageurs & mobilité ────────────────────────────────────────── */

export function TravelersStep({ form, update, setTravelers, setTravelStyle, errors }) {
  const radiusOptions = radiusOptionsFor(form.mobilityPreferences);

  function toggleMobility(value) {
    let next;
    if (value === "walk") next = form.mobilityPreferences.includes("walk") ? [] : ["walk"];
    else next = toggleValue(form.mobilityPreferences.filter((item) => item !== "walk"), value);
    const allowed = radiusOptionsFor(next);
    update({
      mobilityPreferences: next,
      travelRadius: allowed.some((option) => option.value === form.travelRadius) ? form.travelRadius : allowed[0].value,
    });
  }

  return (
    <div className="space-y-7">
      <StepSection title="Qui part ?">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Type de voyage">
          {TRAVEL_STYLES.map((style) => (
            <Pill key={style.value} icon={style.icon} selected={form.travelStyle === style.value} onClick={() => setTravelStyle(style.value)}>{style.label}</Pill>
          ))}
        </div>
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-elevated p-3 pl-4">
          <span className="text-sm font-medium text-fg" id="travelers-label">Nombre de voyageurs</span>
          <div className="flex items-center gap-3" role="group" aria-labelledby="travelers-label">
            <button type="button" aria-label="Retirer un voyageur" disabled={form.travelersCount <= 1} onClick={() => setTravelers(form.travelersCount - 1)} className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface text-fg transition hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-40">
              <Minus size={16} aria-hidden="true" />
            </button>
            <output aria-live="polite" className="w-8 text-center text-lg font-semibold tabular-nums text-fg">{form.travelersCount}</output>
            <button type="button" aria-label="Ajouter un voyageur" disabled={form.travelersCount >= MAX_TRAVELERS} onClick={() => setTravelers(form.travelersCount + 1)} className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface text-fg transition hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-40">
              <Plus size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        <FieldError>{errors.travelers}</FieldError>
      </StepSection>

      <StepSection title="Comment vous déplacez-vous sur place ?" description="Plusieurs choix possibles. « À pied uniquement » exclut les autres modes.">
        <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Modes de déplacement">
          {MOBILITY_OPTIONS.map((option) => (
            <ChoiceCard key={option.value} {...option} selected={form.mobilityPreferences.includes(option.value)} onClick={() => toggleMobility(option.value)} />
          ))}
        </div>
        <FieldError>{errors.mobility}</FieldError>
      </StepSection>

      <StepSection title="Jusqu'où êtes-vous prêts à aller ?" description="Temps de trajet maximal depuis l'hébergement pour les recommandations.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Rayon de déplacement">
          {radiusOptions.map((option) => (
            <Pill key={option.value} selected={form.travelRadius === option.value} onClick={() => update({ travelRadius: option.value })}>{option.label}</Pill>
          ))}
        </div>
      </StepSection>

      <StepSection title="Centres d'intérêt" description="Facultatif : orientera les suggestions d'adresses.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Centres d'intérêt">
          {INTEREST_OPTIONS.map((option) => (
            <Pill key={option.value} icon={option.icon} selected={form.interests.includes(option.value)} onClick={() => update({ interests: toggleValue(form.interests, option.value) })}>{option.label}</Pill>
          ))}
        </div>
      </StepSection>
    </div>
  );
}

/* ── Étape 4 — Apparence ───────────────────────────────────────────────────── */

function TripPreviewCard({ form }) {
  const hasDates = form.startDate && form.endDate && form.endDate >= form.startDate;
  const travelStyle = TRAVEL_STYLES.find((item) => item.value === form.travelStyle);
  const TravelIcon = travelStyle?.icon;
  return (
    <div
      className="ui-card theme-scope overflow-hidden rounded-3xl"
      data-trip-theme={form.themeMode}
      style={getTripThemeStyle(form.primaryColor, form.themeMode)}
      role="img"
      aria-label={`Aperçu de la carte du voyage « ${form.title.trim() || "Votre voyage"} »`}
    >
      <div
        className="relative h-20 overflow-hidden"
        style={{ background: "linear-gradient(135deg, color-mix(in srgb, var(--color-primary) 72%, #f2efe9) 0%, color-mix(in srgb, var(--color-primary) 34%, #faf8f5) 100%)" }}
      >
        <svg aria-hidden="true" viewBox="0 0 200 80" preserveAspectRatio="none" className="absolute inset-0 h-full w-full opacity-30">
          <path d="M-10 60 Q 40 30 90 52 T 210 40" fill="none" stroke="#fff" strokeWidth="1.2" />
          <path d="M-10 72 Q 50 44 100 64 T 210 54" fill="none" stroke="#fff" strokeWidth="1" />
        </svg>
        {hasDates && <span className="absolute right-4 top-4 rounded-full bg-elevated/90 px-3 py-1.5 text-xs font-semibold text-fg shadow-soft-sm">{formatDuration(form.startDate, form.endDate)}</span>}
      </div>
      <div className="space-y-2 p-5">
        <h4 className="font-display text-xl font-semibold leading-tight text-fg">{form.title.trim() || "Votre voyage"}</h4>
        <p className="flex items-center gap-2 text-sm text-muted"><MapPin size={15} aria-hidden="true" className="shrink-0 text-primary" /><span className="truncate">{form.destination.trim() || "Destination"}</span></p>
        {hasDates && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <CalendarDays size={15} aria-hidden="true" className="shrink-0" />
            {formatTripDate(form.startDate, { day: "numeric", month: "short" })} – {formatTripDate(form.endDate)}
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-2">
          {travelStyle && <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary"><TravelIcon size={13} aria-hidden="true" />{travelStyle.label} · {form.travelersCount}</span>}
          {form.hasAccommodation && form.accommodationName.trim() && (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-muted"><BedDouble size={13} aria-hidden="true" /><span className="truncate">{form.accommodationName.trim()}</span></span>
          )}
        </div>
        <span className="inline-flex min-h-9 items-center rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground">Ouvrir le voyage</span>
      </div>
    </div>
  );
}

export function AppearanceStep({ form, update, errors }) {
  const isCustom = !ACCENT_PALETTE.some((swatch) => swatch.value.toLowerCase() === form.primaryColor.toLowerCase());

  return (
    <div className="grid gap-6 sm:grid-cols-[1fr_1fr]">
      <div className="space-y-6">
        <StepSection title="Couleur d'accentuation">
          <div className="grid grid-cols-4 gap-2.5" role="group" aria-label="Palette de couleurs">
            {ACCENT_PALETTE.map((swatch) => {
              const selected = swatch.value.toLowerCase() === form.primaryColor.toLowerCase();
              return (
                <button
                  key={swatch.value}
                  type="button"
                  aria-pressed={selected}
                  aria-label={swatch.label}
                  title={swatch.label}
                  onClick={() => update({ primaryColor: swatch.value })}
                  className={cn(
                    "grid aspect-square place-items-center rounded-2xl ring-offset-2 ring-offset-elevated transition duration-200 hover:scale-105",
                    selected && "ring-2 ring-fg",
                  )}
                  style={{ backgroundColor: swatch.value }}
                >
                  {selected && <Check size={18} aria-hidden="true" className="text-[#fff] drop-shadow" />}
                </button>
              );
            })}
          </div>
          <label className={cn("flex min-h-[var(--control-height)] cursor-pointer items-center gap-3 rounded-xl border bg-ink px-3 transition", isCustom ? "border-primary" : "border-line hover:border-line-strong")}>
            <Pipette size={16} aria-hidden="true" className="text-muted" />
            <span className="flex-1 text-sm text-fg">Couleur libre</span>
            <span className="text-xs uppercase tabular-nums text-muted">{form.primaryColor}</span>
            <input type="color" aria-label="Couleur d'accentuation libre" value={form.primaryColor} onChange={(event) => update({ primaryColor: event.target.value })} className="h-8 w-10 cursor-pointer rounded border-0 bg-transparent p-0" />
          </label>
          <FieldError>{errors.primaryColor}</FieldError>
        </StepSection>

        <StepSection title="Thème">
          <Tabs
            label="Thème du voyage"
            value={form.themeMode}
            onChange={(themeMode) => update({ themeMode })}
            items={[{ value: "light", label: "Clair", icon: Sun }, { value: "dark", label: "Sombre", icon: Moon }]}
          />
        </StepSection>
      </div>

      <StepSection title="Aperçu en direct">
        <TripPreviewCard form={form} />
      </StepSection>
    </div>
  );
}
