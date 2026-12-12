import { forwardRef, useId } from "react";
import cn from "./cn";

// 16px sur mobile : évite le zoom automatique d'iOS à la saisie.
const controlClass = "min-h-[var(--control-height)] w-full min-w-0 rounded-xl border border-line bg-ink px-3 text-base text-fg outline-none transition placeholder:text-muted/70 hover:border-line-strong focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-[color:var(--color-danger-text)] sm:text-sm";

function Field({ id, label, hint, error, icon: Icon, className, children }) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const messageId = error || hint ? `${controlId}-message` : undefined;

  return (
    <div className={cn("min-w-0", className)}>
      {label && <label htmlFor={controlId} className="mb-2 block text-xs font-medium text-slate-300">{label}</label>}
      <div className="relative">
        {Icon && <Icon size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mint" />}
        {children({ id: controlId, "aria-describedby": messageId, "aria-invalid": error ? true : undefined, className: cn(controlClass, Icon && "pl-9") })}
      </div>
      {(error || hint) && <p id={messageId} className={cn("mt-1.5 text-xs", error ? "text-rose-200" : "text-muted")}>{error || hint}</p>}
    </div>
  );
}

/** `className` s'applique au conteneur, `inputClassName` au contrôle. */
export const Input = forwardRef(function Input({ id, label, hint, error, icon, className, inputClassName, ...props }, ref) {
  return (
    <Field id={id} label={label} hint={hint} error={error} icon={icon} className={className}>
      {(control) => <input ref={ref} {...props} {...control} className={cn(control.className, inputClassName)} />}
    </Field>
  );
});

export const Select = forwardRef(function Select({ id, label, hint, error, icon, className, inputClassName, children, ...props }, ref) {
  return (
    <Field id={id} label={label} hint={hint} error={error} icon={icon} className={className}>
      {(control) => <select ref={ref} {...props} {...control} className={cn(control.className, inputClassName)}>{children}</select>}
    </Field>
  );
});

export const Textarea = forwardRef(function Textarea({ id, label, hint, error, className, inputClassName, ...props }, ref) {
  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      {(control) => <textarea ref={ref} {...props} {...control} className={cn(control.className, "resize-y py-3", inputClassName)} />}
    </Field>
  );
});
