import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import cn from "./cn";

const MARGIN = 12;
const GAP = 8;

/**
 * Infobulle « i » : s'ouvre au survol (souris) ou au clic (tactile, clavier), se ferme avec Échap,
 * un clic à côté ou la perte du focus. Rendue dans un portail pour ne jamais être rognée par une carte.
 */
export default function InfoTip({ label = "En savoir plus", children, className = "" }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  // Ouverte au clic, elle reste affichée quand la souris s'éloigne.
  const pinned = useRef(false);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const closeTimer = useRef(0);
  const panelId = useId();

  function show() {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  }

  function hide() {
    window.clearTimeout(closeTimer.current);
    pinned.current = false;
    setOpen(false);
  }

  const hover = {
    onPointerEnter: (event) => { if (event.pointerType === "mouse") show(); },
    onPointerLeave: (event) => {
      if (event.pointerType !== "mouse" || pinned.current) return;
      closeTimer.current = window.setTimeout(hide, 150);
    },
  };

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return undefined;
    }
    function place() {
      const anchor = buttonRef.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const { offsetWidth: width, offsetHeight: height } = panel;
      const left = Math.max(MARGIN, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - MARGIN));
      const below = anchor.bottom + GAP;
      const above = anchor.top - height - GAP;
      setPosition({ left, top: below + height > window.innerHeight - MARGIN && above > MARGIN ? above : below });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key !== "Escape") return;
      // Échap ferme l'infobulle seule, pas le dialogue qui la contient.
      event.stopPropagation();
      hide();
    }
    function handlePointerDown(event) {
      if (!buttonRef.current?.contains(event.target) && !panelRef.current?.contains(event.target)) hide();
    }
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? panelId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (pinned.current) hide();
          else {
            pinned.current = true;
            show();
          }
        }}
        onBlur={(event) => { if (!panelRef.current?.contains(event.relatedTarget)) hide(); }}
        className={cn("tap-area inline-grid h-8 w-8 shrink-0 place-items-center rounded-full align-middle transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25", open ? "bg-primary-soft text-primary" : "text-muted hover:bg-primary-soft hover:text-primary", className)}
        {...hover}
      >
        <Info size={16} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="tooltip"
          // Toucher le texte ne doit pas retirer le focus du bouton (qui refermerait la bulle).
          onPointerDown={(event) => event.preventDefault()}
          style={position ?? { left: 0, top: 0, visibility: "hidden" }}
          className="theme-scope ui-card fixed z-[90] w-max max-w-[min(18rem,calc(100vw-1.5rem))] rounded-2xl p-3 text-left text-xs font-normal normal-case leading-5 tracking-normal text-fg shadow-soft-lg"
          {...hover}
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
