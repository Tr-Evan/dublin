import { useId, useState } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { getKindLabel, normalizeText } from "../../utils/placeCategories";
import cn from "../ui/cn";

/**
 * Catégorie d'adresse : suggestions du voyage et création à la volée.
 * La saisie est la valeur ; `onPickKind` reçoit la rubrique d'une catégorie existante.
 */
export default function CategoryCombobox({ value, options, onChange, onPickKind }) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  // Tant que rien n'est tapé, toute la liste reste visible malgré la valeur en place.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(0);

  const query = normalizeText(value);
  const exact = options.find((option) => normalizeText(option.label) === query);
  const matches = typed && query ? options.filter((option) => normalizeText(option.label).includes(query)) : options;
  const items = query && !exact ? [...matches, { label: value.trim(), isNew: true }] : matches;
  const activeIndex = Math.min(active, Math.max(items.length - 1, 0));

  function close() {
    setOpen(false);
    setTyped(false);
    setActive(0);
  }

  function pick(item) {
    onChange(item.label);
    if (!item.isNew) onPickKind(item.kind);
    close();
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((activeIndex + step + items.length) % Math.max(items.length, 1));
    }
    if (event.key === "Enter" && open && items[activeIndex]) {
      event.preventDefault();
      pick(items[activeIndex]);
    }
    if (event.key === "Escape" && open) {
      // Échap ferme la liste, pas le tiroir.
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  return (
    <div
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        // Évite les doublons « bar & sortie » / « Bar & Sortie ».
        if (typed && exact && exact.label !== value) pick(exact);
        else close();
      }}
    >
      <label htmlFor={id} className="text-xs font-medium text-slate-300">Catégorie</label>
      <div className="relative mt-2">
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && items.length ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off"
          required
          maxLength={60}
          value={value}
          onFocus={(event) => { setOpen(true); event.target.select(); }}
          onClick={() => setOpen(true)}
          onChange={(event) => { onChange(event.target.value); setTyped(true); setOpen(true); setActive(0); }}
          onKeyDown={handleKeyDown}
          placeholder="Choisir ou créer une catégorie"
          className="min-h-11 w-full rounded-xl border border-line bg-ink px-3 pr-10 text-base text-fg outline-none transition placeholder:text-muted/70 focus:border-primary focus:ring-4 focus:ring-primary/15 sm:text-sm"
        />
        <ChevronDown size={16} aria-hidden="true" className={cn("pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted transition-transform", open && "rotate-180")} />
      </div>
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Catégories" className="mt-2 max-h-56 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-elevated p-1.5 shadow-soft">
          {items.map((item, index) => (
            <li key={item.isNew ? "new" : item.label} role="presentation">
              <button
                type="button"
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                tabIndex={-1}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(item)}
                className={cn("flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm", index === activeIndex && "bg-primary-soft")}
              >
                {item.isNew ? (
                  <>
                    <Plus size={15} aria-hidden="true" className="shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 font-semibold text-primary">Créer la catégorie « {item.label} »</span>
                  </>
                ) : (
                  <>
                    <Check size={15} aria-hidden="true" className={cn("shrink-0 text-primary", item !== exact && "invisible")} />
                    <span className="min-w-0 flex-1 truncate text-fg">{item.label}</span>
                    <span className="shrink-0 text-xs text-muted">{getKindLabel(item.kind)}</span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
