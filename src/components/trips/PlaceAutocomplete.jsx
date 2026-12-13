import { useId, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { Input } from "../ui/Field";
import cn from "../ui/cn";
import useAutocomplete from "../../hooks/useAutocomplete";

/**
 * Champ texte avec suggestions à la frappe (motif combobox ARIA 1.2).
 * La saisie libre reste toujours valide : choisir une suggestion ne fait qu'enrichir la valeur.
 * `toOption(item)` → `{ primary, secondary?, icon? }`. `fetcher` doit être stable (useCallback).
 */
export default function PlaceAutocomplete({
  label,
  icon,
  value,
  onChange,
  onSelect,
  fetcher,
  toOption,
  minLength = 2,
  hint,
  error,
  emptyLabel = "Aucune suggestion : vous pouvez garder votre saisie.",
  inputRef,
  ...inputProps
}) {
  const listId = useId();
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const { items, loading, error: searchError } = useAutocomplete(value, fetcher, { minLength, enabled: dirty });
  const hasQuery = value.trim().length >= minLength;
  const expanded = open && dirty && hasQuery;
  const activeId = expanded && activeIndex >= 0 && activeIndex < items.length ? `${listId}-${activeIndex}` : undefined;

  function choose(item) {
    setDirty(false);
    setOpen(false);
    setActiveIndex(-1);
    onSelect(item);
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!items.length) return;
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => {
        if (event.key === "ArrowDown") return current >= items.length - 1 ? 0 : current + 1;
        return current <= 0 ? items.length - 1 : current - 1;
      });
    } else if (event.key === "Enter" && expanded && activeIndex >= 0 && items[activeIndex]) {
      event.preventDefault();
      choose(items[activeIndex]);
    } else if (event.key === "Escape" && expanded) {
      // Ferme la liste sans fermer le dialogue parent.
      event.stopPropagation();
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  let status = "";
  if (expanded && !loading) {
    if (searchError) status = `${searchError} Vous pouvez saisir l'adresse à la main.`;
    else if (items.length) status = `${items.length} suggestion${items.length > 1 ? "s" : ""} disponible${items.length > 1 ? "s" : ""}.`;
    else status = emptyLabel;
  }

  return (
    <div className="min-w-0">
      <Input
        ref={inputRef}
        label={label}
        icon={icon}
        value={value}
        hint={hint}
        error={error}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={activeId}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setDirty(true);
          setOpen(true);
          setActiveIndex(-1);
          onChange(event.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
        {...inputProps}
      />
      <p className="sr-only" aria-live="polite">{status}</p>
      <ul
        id={listId}
        role="listbox"
        aria-label={label ? `Suggestions — ${label}` : "Suggestions"}
        aria-busy={loading || undefined}
        hidden={!expanded}
        // Garde le focus dans le champ pendant le clic sur une suggestion.
        onMouseDown={(event) => event.preventDefault()}
        className="mt-2 max-h-72 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-elevated p-1.5 shadow-soft"
      >
        {items.map((item, index) => {
          const { primary, secondary, icon: ItemIcon } = toOption(item);
          const active = index === activeIndex;
          return (
            <li
              key={item.id ?? index}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={active}
              onClick={() => choose(item)}
              onMouseEnter={() => setActiveIndex(index)}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 transition",
                active ? "bg-primary-soft" : "hover:bg-surface",
              )}
            >
              {ItemIcon && <ItemIcon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />}
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-fg">{primary}</span>
                {secondary && <span className="mt-0.5 block truncate text-xs text-muted">{secondary}</span>}
              </span>
            </li>
          );
        })}
        {!items.length && loading && (
          <li role="presentation" className="flex items-center gap-2 px-3 py-2.5 text-xs text-muted">
            <LoaderCircle size={14} aria-hidden="true" className="animate-spin" /> Recherche…
          </li>
        )}
        {!items.length && !loading && status && <li role="presentation" className="px-3 py-2.5 text-xs text-muted">{status}</li>}
      </ul>
    </div>
  );
}
