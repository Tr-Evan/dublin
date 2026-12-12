import Card from "./Card";
import cn from "./cn";

export default function EmptyState({ icon: Icon, title, description, action, className = "" }) {
  return (
    <Card padding="none" className={cn("flex flex-col items-center px-6 py-10 text-center", className)}>
      {Icon && <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary-soft text-primary"><Icon size={26} aria-hidden="true" /></span>}
      <p className="mt-4 font-display text-lg font-semibold text-fg">{title}</p>
      {description && <p className="mt-2 max-w-md text-sm leading-6 text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}
