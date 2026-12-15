import cn from "./cn";

/** Sélecteur segmenté. `items` : [{ value, label, icon? }]. */
export default function Tabs({ items, value, onChange, label, className = "" }) {
  return (
    <div role="group" aria-label={label} className={cn("flex gap-1 rounded-2xl border border-line bg-surface p-1", className)}>
      {items.map(({ value: itemValue, label: itemLabel, icon: Icon }) => {
        const active = itemValue === value;
        return (
          <button
            key={itemValue}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(itemValue)}
            className={cn(
              "inline-flex min-h-9 [@media(pointer:coarse)]:min-h-10 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition sm:text-sm",
              active ? "bg-elevated text-primary shadow-soft-sm" : "text-muted hover:text-fg",
            )}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            {itemLabel}
          </button>
        );
      })}
    </div>
  );
}
