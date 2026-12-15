import { forwardRef } from "react";
import { LoaderCircle } from "lucide-react";
import cn from "./cn";

const variants = {
  primary: "bg-primary text-primary-foreground shadow-soft-sm hover:brightness-95",
  secondary: "border border-line bg-elevated text-fg hover:border-line-strong hover:bg-surface",
  soft: "bg-primary-soft text-primary hover:bg-primary/20",
  ghost: "text-muted hover:bg-surface hover:text-fg",
  danger: "border border-transparent bg-[var(--color-danger-soft)] text-[color:var(--color-danger-text)] hover:border-[color:var(--color-danger-text)]",
};

const sizes = {
  sm: "min-h-9 [@media(pointer:coarse)]:min-h-10 gap-1.5 rounded-xl px-3 text-xs",
  md: "min-h-[var(--control-height)] gap-2 rounded-2xl px-[var(--control-padding-x)] text-sm",
  icon: "h-[var(--control-height)] w-[var(--control-height)] shrink-0 rounded-xl",
};

/** Rend un `<a>` si `href` est fourni, un `<button>` sinon, ou le composant passé à `as` (ex. `Link`). */
const Button = forwardRef(function Button(
  { as, children, href, icon: Icon, iconPosition = "end", loading = false, variant = "primary", size = "md", className = "", disabled, ...props },
  ref,
) {
  const Tag = as ?? (href ? "a" : "button");
  const ShownIcon = loading ? LoaderCircle : Icon;
  const icon = ShownIcon && (
    <ShownIcon size={size === "icon" ? 18 : 16} aria-hidden="true" className={cn("shrink-0", ShownIcon === LoaderCircle && "animate-spin")} />
  );

  return (
    <Tag
      ref={ref}
      href={href}
      disabled={Tag === "button" ? disabled || loading : undefined}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center font-semibold transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100",
        variants[variant] ?? variants.secondary,
        sizes[size] ?? sizes.md,
        className,
      )}
      {...props}
    >
      {iconPosition === "start" && icon}
      {children}
      {iconPosition !== "start" && icon}
    </Tag>
  );
});

export default Button;
