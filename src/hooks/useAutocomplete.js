import { useEffect, useState } from "react";
import getErrorMessage from "../utils/getErrorMessage";

const idle = { items: [], loading: false, error: "" };

/**
 * Suggestions à la frappe : attend `delay` ms sans saisie, annule la requête précédente
 * et ignore les réponses arrivées dans le désordre. `fetcher(query, signal)` doit être stable (useCallback).
 */
export default function useAutocomplete(query, fetcher, { delay = 300, minLength = 2, enabled = true } = {}) {
  const [state, setState] = useState(idle);
  const trimmed = query.trim();
  const active = enabled && trimmed.length >= minLength;

  useEffect(() => {
    if (!active) {
      setState(idle);
      return undefined;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setState({ items: [], loading: false, error: "Hors ligne : suggestions indisponibles, la saisie libre reste possible." });
      return undefined;
    }
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: "" }));
    const timer = setTimeout(async () => {
      try {
        const items = await fetcher(trimmed, controller.signal);
        if (!controller.signal.aborted) setState({ items, loading: false, error: "" });
      } catch (error) {
        if (!controller.signal.aborted) setState({ items: [], loading: false, error: getErrorMessage(error) });
      }
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, trimmed, fetcher, delay]);

  return active ? state : idle;
}
