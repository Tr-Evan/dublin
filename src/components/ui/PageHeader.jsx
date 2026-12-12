import cn from "./cn";

/** En-tête éditorial d'un écran : surtitre, titre serif, chapeau et actions principales. */
export default function PageHeader({ eyebrow, icon: Icon, title, description, actions, children, className = "" }) {
  return (
    <header className={cn("hero-panel rounded-[2rem] p-6 sm:p-9", className)}>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0 max-w-2xl">
          {eyebrow && (
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              {Icon && <Icon size={14} aria-hidden="true" />}
              {eyebrow}
            </p>
          )}
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-5xl">{title}</h1>
          {description && <p className="mt-3 text-sm leading-6 text-muted sm:text-base">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
