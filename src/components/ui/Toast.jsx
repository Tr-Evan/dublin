import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

const ToastContext = createContext(null);

const tones = {
  info: { icon: Info, className: "text-ocean" },
  success: { icon: CheckCircle2, className: "text-emerald-200" },
  error: { icon: AlertCircle, className: "text-rose-200" },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((current) => current.filter((entry) => entry.id !== id));
  }, []);

  /** `duration: 0` garde la notification jusqu'à sa fermeture. */
  const toast = useCallback((message, { tone = "info", duration = 4500 } = {}) => {
    const id = ++nextId.current;
    setToasts((current) => [...current.slice(-2), { id, message, tone }]);
    if (duration > 0) timers.current.set(id, window.setTimeout(() => dismiss(id), duration));
    return id;
  }, [dismiss]);

  useEffect(() => {
    const activeTimers = timers.current;
    return () => activeTimers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[110] flex flex-col items-center gap-2 sm:left-auto sm:items-end md:bottom-28 md:right-6">
          <AnimatePresence>
            {toasts.map(({ id, message, tone }) => {
              const { icon: Icon, className } = tones[tone] ?? tones.info;
              return (
                <motion.div
                  key={id}
                  layout
                  role={tone === "error" ? "alert" : undefined}
                  initial={{ opacity: 0, y: 12, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.97 }}
                  className="ui-card pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl p-4 text-sm text-fg shadow-soft-lg"
                >
                  <Icon size={18} aria-hidden="true" className={`mt-0.5 shrink-0 ${className}`} />
                  <p className="min-w-0 flex-1 leading-5">{message}</p>
                  <button type="button" onClick={() => dismiss(id)} aria-label="Fermer la notification" className="rounded-lg p-0.5 text-muted hover:text-fg"><X size={16} /></button>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast doit être utilisé dans ToastProvider.");
  return context;
}
