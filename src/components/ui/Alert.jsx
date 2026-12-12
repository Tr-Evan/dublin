import cn from "./cn";

const tones = {
  error: "border-transparent bg-[var(--color-danger-soft)] text-rose-200",
  warning: "border-transparent bg-[var(--color-warning-soft)] text-amber-100",
  success: "border-transparent bg-[var(--color-success-soft)] text-emerald-200",
  info: "border-line bg-surface text-slate-300",
};

/** Message en ligne : les erreurs sont annoncées immédiatement, le reste poliment. */
export default function Alert({ tone = "info", icon: Icon, className = "", children }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-2xl border p-4 text-sm leading-6", tones[tone] ?? tones.info, className)}>
      {Icon && <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
