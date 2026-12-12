import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CornerDownLeft, Home, Plane, Search } from "lucide-react";
import { useTrip } from "../../contexts/TripContext";
import useMyTrips from "../../hooks/useMyTrips";
import { ROLE_LABELS } from "../../utils/roles";
import Modal from "../ui/Modal";
import cn from "../ui/cn";
import { getTripDestinations } from "./destinations";

// Recherche insensible à la casse et aux accents.
const normalize = (value) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");

/** `mode` : "all" (sections et voyages), "trips" (sélecteur de voyage) ou null (fermée). */
export default function CommandPalette({ mode, onClose }) {
  const tripContext = useTrip();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const open = Boolean(mode);
  const { trips, loading, error } = useMyTrips(open);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    setQuery("");
    setSelected(0);
  }, [mode]);

  const results = useMemo(() => {
    const sections = mode === "all" && tripContext
      ? getTripDestinations(tripContext.tripId, tripContext.role).map((destination) => ({
        key: destination.key,
        group: "Aller à",
        title: destination.title,
        description: destination.description,
        icon: destination.icon,
        keywords: destination.keywords,
        to: destination.to,
      }))
      : [];
    const otherTrips = trips.map((trip) => ({
      key: trip.id,
      group: "Changer de voyage",
      title: trip.title,
      description: `${trip.destination} · ${ROLE_LABELS[trip.role] ?? trip.role}${trip.id === tripContext?.tripId ? " · ouvert" : ""}`,
      icon: Plane,
      keywords: `voyage ${trip.destination}`,
      to: `/trip/${trip.id}`,
    }));
    const all = [
      ...sections,
      ...otherTrips,
      { key: "all-trips", group: "Changer de voyage", title: "Tous mes voyages", description: "Liste et création de voyages", icon: Home, keywords: "accueil créer nouveau", to: "/" },
    ];
    const words = normalize(query).split(/\s+/).filter(Boolean);
    return all.filter((item) => {
      const haystack = normalize(`${item.title} ${item.description} ${item.keywords}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [mode, query, tripContext, trips]);

  const activeIndex = Math.min(selected, Math.max(results.length - 1, 0));
  const optionId = (index) => `${listId}-${index}`;

  useEffect(() => {
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, query]);

  function choose(item) {
    onClose();
    if (item.to !== pathname) navigate(item.to);
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSelected((activeIndex + step + results.length) % Math.max(results.length, 1));
    }
    if (event.key === "Enter" && results[activeIndex]) {
      event.preventDefault();
      choose(results[activeIndex]);
    }
  }

  return (
    <Modal open={open} onClose={onClose} placement="palette" size="lg" hideHeader title={mode === "trips" ? "Changer de voyage" : "Recherche rapide"} initialFocusRef={inputRef}>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search size={18} aria-hidden="true" className="shrink-0 text-muted" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results.length ? optionId(activeIndex) : undefined}
          aria-label={mode === "trips" ? "Chercher un voyage" : "Chercher une section ou un voyage"}
          placeholder={mode === "trips" ? "Chercher un voyage…" : "Où voulez-vous aller ?"}
          autoComplete="off"
          className="min-h-14 w-full min-w-0 bg-transparent text-base text-fg outline-none placeholder:text-muted focus-visible:outline-none"
        />
      </div>
      <ul id={listId} role="listbox" aria-label="Résultats" className="max-h-[55dvh] overflow-y-auto overscroll-contain p-2">
        {results.map((item, index) => {
          const Icon = item.icon;
          return (
            <li key={item.key} role="presentation">
              {item.group !== results[index - 1]?.group && <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{item.group}</p>}
              <button
                type="button"
                id={optionId(index)}
                role="option"
                aria-selected={index === activeIndex}
                tabIndex={-1}
                onMouseMove={() => setSelected(index)}
                onClick={() => choose(item)}
                className={cn("flex w-full items-center gap-3 rounded-2xl p-2.5 text-left", index === activeIndex && "bg-primary-soft")}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface text-primary"><Icon size={17} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-fg">{item.title}</span>
                  <span className="block truncate text-xs text-muted">{item.description}</span>
                </span>
                {index === activeIndex && <CornerDownLeft size={15} aria-hidden="true" className="shrink-0 text-muted" />}
              </button>
            </li>
          );
        })}
      </ul>
      {(loading || error || !results.length) && <p role="status" className="px-5 pb-4 text-sm text-muted">{error || (loading ? "Chargement de vos voyages…" : "Aucun résultat.")}</p>}
    </Modal>
  );
}
