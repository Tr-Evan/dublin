import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, X } from "lucide-react";
import Button from "./Button";
import cn from "./cn";

const focusableSelector = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const sizes = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-xl", xl: "sm:max-w-3xl" };

const pop = { initial: { opacity: 0, y: 16, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: 10, scale: 0.98 } };

const placements = {
  center: {
    overlay: "items-start justify-center overflow-y-auto overscroll-y-contain px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[calc(7rem+env(safe-area-inset-bottom))] sm:items-center sm:p-5",
    panel: "my-0 w-full shrink-0 rounded-3xl p-5 sm:my-auto sm:max-h-[90dvh] sm:overflow-y-auto sm:p-7",
    motion: pop,
  },
  side: {
    overlay: "items-end justify-end sm:items-stretch",
    panel: "max-h-[90dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:max-h-none sm:rounded-l-3xl sm:rounded-tr-none sm:p-7",
    motion: { initial: { opacity: 0, y: 32 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 32 } },
  },
  // Feuille posée juste au-dessus du dock flottant.
  dock: {
    overlay: "items-end justify-center px-3 pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:pb-28",
    panel: "max-h-[70dvh] w-full overflow-y-auto overscroll-contain rounded-[28px] p-5",
    motion: pop,
  },
  palette: {
    overlay: "items-start justify-center px-3 pt-[max(3.5rem,10dvh)]",
    panel: "w-full overflow-hidden rounded-3xl",
    motion: pop,
  },
};

/** Retient le focus dans le dialogue, gère Échap et bloque le défilement de la page. */
function useDialogBehaviour(open, panelRef, onClose, dismissible, initialFocusRef) {
  // Via une ref : `onClose` change à chaque rendu et ne doit pas relancer l'effet (perte du focus).
  const latest = useRef({ onClose, dismissible });
  latest.current = { onClose, dismissible };

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (initialFocusRef?.current ?? panelRef.current)?.focus({ preventScroll: true });

    function handleKeyDown(event) {
      if (event.key === "Escape" && latest.current.dismissible) latest.current.onClose();
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = [...panelRef.current.querySelectorAll(focusableSelector)].filter((element) => element.getClientRects().length);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, [open, panelRef, initialFocusRef]);
}

/**
 * Dialogue rendu dans un portail. `dismissible={false}` bloque Échap, le fond et la croix (envoi en cours).
 * `themeProps` ({ "data-trip-theme", style }) permet de prévisualiser un autre thème que celui du document.
 */
export default function Modal({ open = true, onClose, title, eyebrow, description, children, size = "md", placement = "center", dismissible = true, closeOnBackdrop = true, hideHeader = false, initialFocusRef, closeLabel = "Fermer", themeProps }) {
  const panelRef = useRef(null);
  const titleId = useId();
  const pressedBackdrop = useRef(false);
  const layout = placements[placement] ?? placements.center;
  useDialogBehaviour(open, panelRef, onClose, dismissible, initialFocusRef);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          {...themeProps}
          className={cn("theme-scope fixed inset-0 z-[70] flex bg-[var(--color-overlay)] backdrop-blur-sm", layout.overlay)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          // Un glisser commencé dans le dialogue et relâché sur le fond ne doit pas fermer.
          onMouseDown={(event) => { pressedBackdrop.current = event.target === event.currentTarget; }}
          onClick={(event) => { if (pressedBackdrop.current && event.target === event.currentTarget && dismissible && closeOnBackdrop) onClose(); }}
        >
          <motion.section
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={cn("ui-card shadow-soft-lg outline-none", layout.panel, sizes[size] ?? sizes.md)}
            {...layout.motion}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          >
            {hideHeader ? <h2 id={titleId} className="sr-only">{title}</h2> : (
              <div className="mb-5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint">{eyebrow}</p>}
                  <h2 id={titleId} className="mt-2 text-xl font-semibold text-fg">{title}</h2>
                  {description && <p className="mt-1 text-sm text-muted">{description}</p>}
                </div>
                {/* Panneau latéral = sous-vue d'un écran : bouton « Retour » explicite plutôt qu'une croix seule. */}
                {placement === "side"
                  ? <Button type="button" variant="secondary" size="sm" icon={ArrowLeft} iconPosition="start" disabled={!dismissible} onClick={onClose} title={closeLabel} className="shrink-0">Retour</Button>
                  : <Button type="button" variant="secondary" size="icon" icon={X} disabled={!dismissible} onClick={onClose} aria-label={closeLabel} />}
              </div>
            )}
            {children}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
