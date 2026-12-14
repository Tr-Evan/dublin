import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Plane, Save } from "lucide-react";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import { useToast } from "../ui/Toast";
import cn from "../ui/cn";
import { AccommodationStep, AppearanceStep, DestinationStep, TravelersStep } from "./TripWizardSteps";
import { stageGenerationOptions } from "./TripPlanGenerator";
import { supabase } from "../../services/supabaseClient";
import { createTrip, updateTrip } from "../../services/tripService";
import { startTripGenerationRun } from "../../services/tripPlanService";
import { decorateStages, getTripStages, MAX_STAGES, saveTripStages, stageAnchorSignature } from "../../services/tripStageService";
import { refreshTripStages } from "../../hooks/useTripStages";
import { useAdminAuth } from "../../auth/AdminAuth";
import getErrorMessage from "../../utils/getErrorMessage";
import { clampTravelers, hasTripDetailsColumns, readTripDetails, travelersForStyle, travelStyleForCount } from "../../utils/tripDetails";
import { daysBetween, formatTripDate } from "../../utils/tripStatus";
import { DEFAULT_PRIMARY_COLOR, DEFAULT_THEME_MODE, getTripThemeStyle } from "../../utils/tripTheme";

const STEPS = [
  { key: "destination", label: "Destination", title: "Destination & dates", description: "Où et quand partez-vous ?" },
  { key: "accommodation", label: "Hébergement", title: "Hébergement", description: "Le point d'ancrage de vos journées sur place." },
  { key: "travelers", label: "Voyageurs", title: "Voyageurs & mobilité", description: "Pour des suggestions adaptées à votre façon de voyager." },
  { key: "appearance", label: "Apparence", title: "Personnalisation du carnet", description: "Couleur et ambiance de votre voyage." },
];
// Road trip : l'étape « Hébergement » devient la liste des étapes.
const MULTI_STAGE_STEP = { label: "Étapes", title: "Étapes & hébergements", description: "Chaque étape a sa ville, ses dates et son logement." };
const LAST_STEP = STEPS.length - 1;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function addDaysISO(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Étape en cours d'édition (brouillon) ; `key` reste stable pour React, `id` est celui de la base. */
function newStageDraft(values = {}) {
  return {
    key: values.id ?? crypto.randomUUID(),
    id: null,
    title: "",
    destination: "",
    destinationLat: null,
    destinationLng: null,
    startDate: "",
    endDate: "",
    accommodationName: "",
    accommodationAddress: "",
    accommodationLat: null,
    accommodationLng: null,
    ...values,
  };
}

function draftFromStage(stage) {
  return newStageDraft({
    id: stage.id,
    key: stage.id,
    title: stage.title ?? "",
    destination: stage.destination ?? "",
    destinationLat: stage.destinationLat ?? null,
    destinationLng: stage.destinationLng ?? null,
    startDate: stage.startDate ?? "",
    endDate: stage.endDate ?? "",
    accommodationName: stage.accommodationName ?? "",
    accommodationAddress: stage.accommodationAddress ?? "",
    accommodationLat: stage.accommodationLat ?? null,
    accommodationLng: stage.accommodationLng ?? null,
  });
}

/** Hébergement saisi en mode « un seul logement ». */
function singleAccommodation(form) {
  return form.hasAccommodation
    ? { accommodationName: form.accommodationName, accommodationAddress: form.accommodationAddress, accommodationLat: form.accommodationLat, accommodationLng: form.accommodationLng }
    : { accommodationName: "", accommodationAddress: "", accommodationLat: null, accommodationLng: null };
}

/** L'étape unique d'un voyage à un seul logement : destination, dates et hébergement du voyage. */
function singleStageFromForm(form) {
  return {
    id: form.primaryStageId,
    title: form.primaryStageTitle,
    destination: form.destination.trim(),
    destinationLat: form.destinationLat,
    destinationLng: form.destinationLng,
    startDate: form.startDate,
    endDate: form.endDate,
    hasAccommodation: form.hasAccommodation,
    ...singleAccommodation(form),
  };
}

/** Date de bascule proposée entre la première et la deuxième étape (milieu du séjour). */
function middleDate(startDate, endDate) {
  if (!startDate || !endDate || endDate <= startDate) return startDate || "";
  return addDaysISO(startDate, Math.max(1, Math.ceil(daysBetween(startDate, endDate) / 2)));
}

function cityOf(form) {
  return form.destinationPlace?.city || form.destination.split(",")[0].trim();
}

function suggestTitle(form) {
  const city = cityOf(form);
  if (!city) return "";
  const month = /^\d{4}-\d{2}-\d{2}$/.test(form.startDate)
    ? new Date(`${form.startDate}T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })
    : "";
  return `Escapade à ${city}${month ? ` · ${month}` : ""}`.slice(0, 120);
}

function initialForm(trip) {
  const details = readTripDetails(trip ?? {});
  return {
    title: trip?.title ?? "",
    // En édition, le titre existant n'est jamais remplacé par une suggestion.
    titleTouched: Boolean(trip?.title),
    destination: trip?.destination ?? "",
    startDate: trip?.startDate ?? trip?.start_date ?? "",
    endDate: trip?.endDate ?? trip?.end_date ?? "",
    primaryColor: HEX_COLOR.test(trip?.primaryColor ?? trip?.primary_color ?? "") ? (trip.primaryColor ?? trip.primary_color) : DEFAULT_PRIMARY_COLOR,
    themeMode: (trip?.themeMode ?? trip?.theme_mode) === "dark" ? "dark" : DEFAULT_THEME_MODE,
    ...details,
    // Nouveau voyage : les modes de déplacement sont un choix explicite, pas une valeur par défaut.
    mobilityPreferences: trip ? details.mobilityPreferences : [],
    // Génération automatique des lieux et visuels (non enregistré : action ponctuelle).
    autoPlan: true,
    // Road trip : plusieurs étapes, chacune avec sa ville, ses dates et son hébergement.
    // Sinon, une étape unique est déduite des champs ci-dessus (`primaryStageId` en édition).
    multiStage: false,
    stages: [],
    primaryStageId: null,
    primaryStageTitle: "",
  };
}

/** Empreinte du point d'ancrage des suggestions : un changement relance la génération en édition. */
function anchorSignature(source) {
  return JSON.stringify([
    (source.destination ?? "").trim(),
    source.destinationLat ?? null,
    source.destinationLng ?? null,
    Boolean(source.hasAccommodation),
    source.hasAccommodation ? (source.accommodationName ?? "").trim() : "",
    source.hasAccommodation ? (source.accommodationAddress ?? "").trim() : "",
    source.hasAccommodation ? source.accommodationLat ?? null : null,
    source.hasAccommodation ? source.accommodationLng ?? null : null,
  ]);
}

function validateStep(step, form) {
  const errors = {};
  if (step === 0) {
    if (!form.destination.trim()) errors.destination = "Indiquez une destination.";
    if (!form.startDate) errors.startDate = "Choisissez la date d'arrivée.";
    if (!form.endDate) errors.endDate = "Choisissez la date de départ.";
    else if (form.startDate && form.endDate < form.startDate) errors.endDate = "Le départ doit suivre l'arrivée.";
    if (!form.title.trim()) errors.title = "Donnez un titre au voyage.";
  } else if (step === 1) {
    if (form.multiStage) {
      if (form.stages.length < 2) errors.stagesGlobal = "Ajoutez au moins une deuxième étape, ou revenez à un seul logement.";
      const stageErrors = {};
      form.stages.forEach((stage, index) => {
        const stageError = {};
        const previous = form.stages[index - 1];
        if (!stage.destination.trim()) stageError.destination = "Indiquez la ville ou la région de l'étape.";
        if (!stage.startDate || !stage.endDate) stageError.dates = "Indiquez les dates de l'étape.";
        else if (stage.endDate < stage.startDate) stageError.dates = "Le départ doit suivre l'arrivée.";
        else if ((form.startDate && stage.startDate < form.startDate) || (form.endDate && stage.endDate > form.endDate)) {
          stageError.dates = form.startDate && form.endDate
            ? `Restez dans les dates du séjour (du ${formatTripDate(form.startDate, { day: "numeric", month: "short" })} au ${formatTripDate(form.endDate, { day: "numeric", month: "short" })}).`
            : "Restez dans les dates du séjour.";
        } else if (previous?.startDate && stage.startDate < previous.startDate) {
          stageError.dates = "Cette étape commence avant la précédente : réordonnez les étapes ou corrigez les dates.";
        }
        if (Object.keys(stageError).length) stageErrors[index] = stageError;
      });
      if (Object.keys(stageErrors).length) errors.stages = stageErrors;
    } else if (form.hasAccommodation && !form.accommodationName.trim() && !form.accommodationAddress.trim()) {
      errors.accommodation = "Indiquez au moins le nom ou l'adresse de l'hébergement, ou désactivez l'option.";
    }
  } else if (step === 2) {
    if (form.travelersCount < 1) errors.travelers = "Au moins un voyageur.";
    if (!form.mobilityPreferences.length) errors.mobility = "Choisissez au moins un mode de déplacement.";
  } else if (step === 3) {
    if (!HEX_COLOR.test(form.primaryColor)) errors.primaryColor = "Choisissez une couleur valide.";
  }
  return errors;
}

const hasErrors = (errors) => Object.keys(errors).length > 0;

function ProgressHeader({ step, maxReachable, onSelect, headingRef, multiStage }) {
  const steps = multiStage ? STEPS.map((item) => (item.key === "accommodation" ? { ...item, ...MULTI_STAGE_STEP } : item)) : STEPS;
  const current = steps[step];
  return (
    <div className="mb-6 space-y-4">
      <nav aria-label="Étapes de création">
        <ol className="grid grid-cols-4 gap-2">
          {steps.map((item, index) => {
            const done = index < step;
            const active = index === step;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => onSelect(index)}
                  disabled={index > maxReachable}
                  aria-current={active ? "step" : undefined}
                  className="group flex w-full flex-col gap-2 text-left disabled:cursor-not-allowed"
                >
                  <span className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                    <motion.span
                      className="block h-full rounded-full bg-primary"
                      initial={false}
                      animate={{ width: done || active ? "100%" : "0%", opacity: active ? 1 : done ? 0.55 : 1 }}
                      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </span>
                  <span className={cn("flex items-center gap-1 text-[11px] font-semibold transition sm:text-xs", active ? "text-primary" : done ? "text-fg group-hover:text-primary" : "text-muted")}>
                    {done && <Check size={12} aria-hidden="true" />}
                    <span className="truncate">{item.label}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div>
        <p className="text-xs font-medium text-muted">Étape {step + 1} sur {STEPS.length}</p>
        <h3 ref={headingRef} tabIndex={-1} className="mt-1 text-lg font-semibold text-fg outline-none">{current.title}</h3>
        <p className="mt-0.5 text-sm text-muted">{current.description}</p>
      </div>
    </div>
  );
}

/**
 * Création et édition d'un voyage en 4 étapes : destination, hébergement, voyageurs, apparence.
 * `initialStep` (0 à 3) ouvre directement une étape, ex. 1 pour l'hébergement depuis les paramètres.
 */
export default function CreateTripModal({ onClose, onCreated, onUpdated, trip = null, initialStep = 0 }) {
  const { session } = useAdminAuth();
  const { toast } = useToast();
  const reduceMotion = useReducedMotion();
  const isEditing = Boolean(trip);
  const [form, setForm] = useState(() => initialForm(trip));
  const [initialAnchor] = useState(() => anchorSignature(initialForm(trip)));
  const [step, setStep] = useState(() => Math.min(Math.max(0, initialStep), LAST_STEP));
  const [direction, setDirection] = useState(1);
  // En édition, toutes les étapes sont accessibles d'emblée.
  const [maxReachable, setMaxReachable] = useState(isEditing ? LAST_STEP : 0);
  const [attempted, setAttempted] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const headingRef = useRef(null);
  const firstRender = useRef(true);
  const detailsUnavailable = isEditing && !hasTripDetailsColumns(trip);
  // Étapes enregistrées du voyage (édition) : `loading` bloque l'enregistrement pour ne jamais
  // écraser des étapes pas encore lues ; `error` désactive leur enregistrement.
  const [stagesStatus, setStagesStatus] = useState(isEditing ? "loading" : "ready");
  const initialStageSignatures = useRef(new Map());

  const suggestedTitle = useMemo(() => suggestTitle(form), [form]);
  const errors = useMemo(() => (attempted.has(step) ? validateStep(step, form) : {}), [attempted, step, form]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus({ preventScroll: false });
  }, [step]);

  useEffect(() => {
    if (!isEditing) return undefined;
    let active = true;
    getTripStages(trip.id)
      .then(({ stages }) => {
        if (!active) return;
        initialStageSignatures.current = new Map(stages.map((stage) => [stage.id, stageAnchorSignature(stage)]));
        setForm((current) => ({
          ...current,
          primaryStageId: stages[0]?.id ?? null,
          primaryStageTitle: stages[0]?.title ?? "",
          multiStage: stages.length > 1,
          stages: stages.length > 1 ? stages.map(draftFromStage) : current.stages,
        }));
        setStagesStatus("ready");
      })
      .catch((loadError) => {
        if (!active) return;
        console.warn("Étapes du voyage illisibles : elles ne seront pas modifiées.", loadError);
        setStagesStatus("error");
      });
    return () => {
      active = false;
    };
    // Lecture unique à l'ouverture de l'édition.
  }, []);

  /* ── Étapes du road trip ─────────────────────────────────────────────── */

  /** Bascule « un seul logement » ↔ « plusieurs étapes », sans perdre la saisie de l'autre mode. */
  function setMultiStage(enabled) {
    setForm((current) => {
      if (enabled) {
        // La première étape reprend la destination et l'hébergement déjà saisis.
        const first = current.stages[0];
        const split = middleDate(current.startDate, current.endDate);
        const seeded = newStageDraft({
          ...(first ?? {}),
          id: first?.id ?? current.primaryStageId,
          key: first?.key ?? current.primaryStageId ?? crypto.randomUUID(),
          title: first?.title ?? current.primaryStageTitle,
          destination: current.destination.trim(),
          destinationLat: current.destinationLat,
          destinationLng: current.destinationLng,
          startDate: first?.startDate || current.startDate,
          endDate: first?.endDate || split,
          ...singleAccommodation(current),
        });
        const rest = current.stages.length > 1
          ? current.stages.slice(1)
          : [newStageDraft({ startDate: split, endDate: current.endDate })];
        return { ...current, multiStage: true, stages: [seeded, ...rest] };
      }
      // Retour à un seul logement : celui de la première étape devient l'hébergement du voyage.
      const first = current.stages[0];
      if (!first) return { ...current, multiStage: false };
      const hasAccommodation = Boolean(first.accommodationName.trim() || first.accommodationAddress.trim());
      return {
        ...current,
        multiStage: false,
        primaryStageId: first.id ?? current.primaryStageId,
        primaryStageTitle: first.title ?? current.primaryStageTitle,
        hasAccommodation,
        accommodationName: first.accommodationName,
        accommodationAddress: first.accommodationAddress,
        accommodationLat: hasAccommodation ? first.accommodationLat : null,
        accommodationLng: hasAccommodation ? first.accommodationLng : null,
      };
    });
  }

  function updateStage(index, patch) {
    setForm((current) => ({ ...current, stages: current.stages.map((stage, position) => (position === index ? { ...stage, ...patch } : stage)) }));
  }

  function addStage() {
    setForm((current) => {
      if (current.stages.length >= MAX_STAGES) return current;
      const previous = current.stages.at(-1);
      const startDate = previous?.endDate || current.startDate || "";
      const endDate = current.endDate && startDate && current.endDate >= startDate ? current.endDate : startDate;
      return { ...current, stages: [...current.stages, newStageDraft({ startDate, endDate })] };
    });
  }

  function removeStage(index) {
    setForm((current) => ({ ...current, stages: current.stages.filter((_, position) => position !== index) }));
  }

  function moveStage(index, offset) {
    setForm((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.stages.length) return current;
      const stages = [...current.stages];
      [stages[index], stages[target]] = [stages[target], stages[index]];
      return { ...current, stages };
    });
  }

  const stageActions = { setMultiStage, updateStage, addStage, removeStage, moveStage, max: MAX_STAGES, loading: stagesStatus === "loading", unavailable: stagesStatus === "error" };

  function update(patch) {
    setForm((current) => {
      const next = { ...current, ...patch };
      if (!next.titleTouched && ("destination" in patch || "destinationPlace" in patch || "startDate" in patch || patch.titleTouched === false)) {
        next.title = suggestTitle(next);
      }
      return next;
    });
  }

  function setTravelers(count) {
    const travelersCount = clampTravelers(count);
    setForm((current) => ({ ...current, travelersCount, travelStyle: travelStyleForCount(travelersCount, current.travelStyle) }));
  }

  function setTravelStyle(travelStyle) {
    setForm((current) => ({ ...current, travelStyle, travelersCount: travelersForStyle(travelStyle, current.travelersCount) }));
  }

  function markAttempted(index) {
    setAttempted((current) => (current.has(index) ? current : new Set(current).add(index)));
  }

  /** Avance jusqu'à `target` en validant chaque étape franchie ; s'arrête sur la première invalide. */
  function goTo(target) {
    if (target === step) return;
    if (target < step) {
      setDirection(-1);
      setStep(target);
      return;
    }
    for (let index = step; index < target; index += 1) {
      if (hasErrors(validateStep(index, form))) {
        markAttempted(index);
        if (index !== step) {
          setDirection(index > step ? 1 : -1);
          setStep(index);
        }
        return;
      }
    }
    setDirection(1);
    setStep(target);
    setMaxReachable((current) => Math.max(current, target));
  }

  async function save() {
    const invalidStep = STEPS.findIndex((_, index) => hasErrors(validateStep(index, form)));
    if (invalidStep !== -1) {
      markAttempted(invalidStep);
      if (invalidStep !== step) {
        setDirection(invalidStep > step ? 1 : -1);
        setStep(invalidStep);
      }
      return;
    }
    if (!supabase) {
      setError("La création de voyage est momentanément indisponible. Réessayez un peu plus tard.");
      return;
    }
    if (stagesStatus === "loading") return;
    setBusy(true);
    setError("");
    try {
      if (!session?.user?.id) throw new Error("Connectez-vous avant de créer un voyage.");

      // Étapes à enregistrer : la liste du road trip, sinon l'étape unique déduite du formulaire.
      // L'hébergement de la première étape reste recopié sur le voyage (compatibilité).
      const stageDrafts = form.multiStage
        ? form.stages.map(({ key, ...stage }) => ({ ...stage, destination: stage.destination.trim(), hasAccommodation: Boolean(stage.accommodationName.trim() || stage.accommodationAddress.trim()) }))
        : [singleStageFromForm(form)];
      const principal = stageDrafts[0];
      const accommodation = form.multiStage
        ? {
          hasAccommodation: principal.hasAccommodation,
          accommodationName: principal.accommodationName,
          accommodationAddress: principal.accommodationAddress,
          accommodationLat: principal.accommodationLat,
          accommodationLng: principal.accommodationLng,
        }
        : {
          hasAccommodation: form.hasAccommodation,
          accommodationName: form.accommodationName,
          accommodationAddress: form.accommodationAddress,
          accommodationLat: form.accommodationLat,
          accommodationLng: form.accommodationLng,
        };

      const values = {
        title: form.title.trim(),
        destination: form.destination.trim(),
        startDate: form.startDate,
        endDate: form.endDate,
        primaryColor: form.primaryColor.toLowerCase(),
        themeMode: form.themeMode,
        details: {
          destinationLat: form.destinationLat,
          destinationLng: form.destinationLng,
          destinationPlace: form.destinationPlace,
          ...accommodation,
          travelersCount: form.travelersCount,
          travelStyle: form.travelStyle,
          mobilityPreferences: form.mobilityPreferences,
          travelRadius: form.travelRadius,
          interests: form.interests,
          rawPreferences: form.rawPreferences,
        },
      };
      const savedTrip = isEditing ? await updateTrip(trip.id, values) : await createTrip(values, session.user.id);
      if (!savedTrip.extendedSaved) {
        toast("Voyage enregistré, mais pas l'hébergement ni les préférences : la base de données doit d'abord être mise à jour.", { tone: "info", duration: 7000 });
      }

      // Étapes : enregistrées après le voyage. Un échec n'annule pas le voyage, il est signalé.
      let savedStages = null;
      if (stagesStatus === "ready") {
        try {
          savedStages = decorateStages(await saveTripStages(savedTrip.id, stageDrafts));
          void refreshTripStages(savedTrip.id);
        } catch (stageError) {
          if (stageError?.code === "STAGES_UNAVAILABLE") {
            // Base non migrée : un voyage à un seul logement fonctionne sans table d'étapes.
            if (form.multiStage) toast("Voyage enregistré, mais pas ses étapes : la base de données doit d'abord être mise à jour.", { tone: "info", duration: 7000 });
          } else {
            toast(`Voyage enregistré, mais pas ses étapes : ${getErrorMessage(stageError)}`, { tone: "error", duration: 8000 });
          }
        }
      }

      // Suggestions automatiques : à la création, ou quand la destination / l'hébergement change.
      // Road trip : une génération par étape nouvelle ou modifiée, l'une après l'autre, chacune
      // avec son `stageId`. Création : le carnet se fabrique en plein écran jusqu'à la dernière
      // étape (TripGenerationOverlay) ; édition : en arrière-plan, avec les indicateurs habituels.
      const anchorChanged = anchorSignature(form) !== initialAnchor;
      if (form.autoPlan && savedTrip.extendedSaved) {
        const destinationChanged = isEditing && form.destination.trim() !== (trip.destination ?? "").trim();
        const runOptions = {
          refreshVisuals: destinationChanged,
          immersive: !isEditing,
          display: { title: values.title, destination: values.destination, color: values.primaryColor, themeMode: values.themeMode },
        };
        if (savedStages?.length) {
          const multi = savedStages.length > 1;
          const targets = savedStages.filter((stage) => {
            if (!isEditing) return true;
            if (!multi) return anchorChanged;
            const before = initialStageSignatures.current.get(stage.id);
            return !before || before !== stageAnchorSignature(stage);
          });
          if (targets.length) {
            const queue = targets.map((stage) => {
              const { stageId, ...display } = stageGenerationOptions(stage, multi);
              return { id: stageId, city: stage.city, label: stage.shortLabel, ...display };
            });
            void startTripGenerationRun(savedTrip.id, queue, runOptions);
          }
        } else if (!isEditing || anchorChanged) {
          // Base sans table d'étapes : une seule génération, au niveau du voyage.
          const anchor = form.hasAccommodation ? "l'hébergement" : "la destination";
          void startTripGenerationRun(savedTrip.id, [{ id: null, city: cityOf(form), anchor }], runOptions);
        }
      }

      if (isEditing) await onUpdated(savedTrip.id, values);
      else onCreated(savedTrip.id);
    } catch (submitError) {
      setError(`Impossible ${isEditing ? "d'enregistrer" : "de créer"} le voyage : ${getErrorMessage(submitError)}`);
      setBusy(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    if (step < LAST_STEP) goTo(step + 1);
    else void save();
  }

  const slide = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
      initial: (dir) => ({ opacity: 0, x: dir * 28 }),
      animate: { opacity: 1, x: 0 },
      exit: (dir) => ({ opacity: 0, x: dir * -28 }),
    };

  const stepProps = { form, update, errors };

  return (
    <Modal
      onClose={onClose}
      dismissible={!busy}
      closeOnBackdrop={false}
      size="xl"
      eyebrow={isEditing ? "Paramètres du voyage" : "Nouveau voyage"}
      title={isEditing ? "Modifier le voyage" : "Créer un voyage"}
      themeProps={{ "data-trip-theme": form.themeMode, style: getTripThemeStyle(form.primaryColor, form.themeMode) }}
    >
      <form onSubmit={handleSubmit} noValidate>
        <ProgressHeader step={step} maxReachable={maxReachable} onSelect={goTo} headingRef={headingRef} multiStage={form.multiStage} />

        {detailsUnavailable && step > 0 && step < LAST_STEP && (
          <p className="mb-5 rounded-2xl border border-line bg-surface p-3 text-xs leading-5 text-muted">
            Ces informations ne pourront être enregistrées qu'après la mise à jour de la base de données (colonnes de détails du voyage).
          </p>
        )}

        <div className="overflow-x-hidden">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={STEPS[step].key}
              custom={direction}
              variants={slide}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={{ duration: reduceMotion ? 0.12 : 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              {step === 0 && <DestinationStep {...stepProps} suggestedTitle={suggestedTitle} />}
              {step === 1 && <AccommodationStep {...stepProps} isEditing={isEditing} stageActions={stageActions} />}
              {step === 2 && <TravelersStep {...stepProps} setTravelers={setTravelers} setTravelStyle={setTravelStyle} />}
              {step === 3 && <AppearanceStep {...stepProps} />}
            </motion.div>
          </AnimatePresence>
        </div>

        {error && <p role="alert" className="mt-5 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{error}</p>}

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          {step === 0 ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Annuler</Button>
          ) : (
            <Button type="button" variant="secondary" icon={ChevronLeft} iconPosition="start" disabled={busy} onClick={() => goTo(step - 1)}>Précédent</Button>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {isEditing && step < LAST_STEP && (
              <Button type="button" variant="ghost" icon={Save} iconPosition="start" loading={busy} disabled={stagesStatus === "loading"} onClick={() => void save()}>
                {busy ? "Enregistrement…" : "Enregistrer"}
              </Button>
            )}
            {step < LAST_STEP ? (
              <Button type="submit" icon={ChevronRight} disabled={busy}>Suivant</Button>
            ) : (
              <Button type="submit" icon={isEditing ? Save : Plane} loading={busy} disabled={stagesStatus === "loading"}>
                {busy ? (isEditing ? "Enregistrement…" : "Création…") : isEditing ? "Enregistrer" : "Créer le voyage"}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
