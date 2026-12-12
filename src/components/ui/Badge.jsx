import cn from "./cn";

const tones = {
  neutral: "border-line bg-surface text-slate-300",
  mint: "border-primary-border bg-primary-soft text-primary",
  primary: "border-primary-border bg-primary-soft text-primary",
  sage: "border-sage/30 bg-sage/10 text-sage",
  ocean: "border-ocean/30 bg-ocean/10 text-ocean",
  terracotta: "border-terracotta/30 bg-terracotta/10 text-terracotta",
  success: "border-transparent bg-[var(--color-success-soft)] text-emerald-200",
  amber: "border-transparent bg-[var(--color-warning-soft)] text-amber-200",
  rose: "border-transparent bg-[var(--color-danger-soft)] text-rose-200",
};

export default function Badge({ children, tone = "neutral", icon: Icon, className = "" }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium", tones[tone] ?? tones.neutral, className)}>
      {Icon && <Icon size={13} aria-hidden="true" />}
      {children}
    </span>
  );
}
