import cn from "./cn";
import InfoTip from "./InfoTip";

/** En-tête éditorial d'un écran : surtitre, titre serif, chapeau et actions principales. */
export default function PageHeader({ eyebrow, icon: Icon, title, description, info, actions, children, className = "" }) {
  return (
    <header className={cn("hero-panel rounded-[2rem] p-5 sm:p-9", className)}>
      <div className="flex flex-wrap items-end justify-between gap-4 sm:gap-5">
        <div className="min-w-0 max-w-2xl">
          {eyebrow && (
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
              {Icon && <Icon size={14} aria-hidden="true" className="shrink-0" />}
              <span className="min-w-0 truncate">{eyebrow}</span>
            </p>
          )}
          <div className="mt-2 flex items-center gap-2 sm:mt-3">
            <h1 className="min-w-0 break-words text-3xl font-semibold tracking-tight text-fg sm:text-5xl">{title}</h1>
            {info && <InfoTip>{info}</InfoTip>}
          </div>
          {description && <p className="mt-3 text-sm leading-6 text-muted sm:text-base">{description}</p>}
        </div>
        {/* Sur téléphone, actions plus compactes pour laisser voir le contenu dès le premier écran. */}
        {actions && <div className="flex flex-wrap gap-2 max-sm:[&>*]:min-h-10 max-sm:[&>*]:px-3 max-sm:[&>*]:text-xs">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
