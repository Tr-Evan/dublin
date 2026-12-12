import { useCallback, useState } from "react";

const storageKey = (userId, tripId) => `heyhans:home-layout:v1:${userId}:${tripId}`;

/** Ignore les identifiants inconnus et replace les widgets ajoutés depuis la dernière sauvegarde. */
function normalizeLayout(stored, widgetIds) {
  const order = [...new Set(Array.isArray(stored?.order) ? stored.order : [])].filter((id) => widgetIds.includes(id));
  widgetIds.forEach((id, index) => {
    if (!order.includes(id)) order.splice(index, 0, id);
  });
  const hidden = [...new Set(Array.isArray(stored?.hidden) ? stored.hidden : [])].filter((id) => widgetIds.includes(id));
  return { order, hidden };
}

function readLayout(key, widgetIds) {
  try {
    return normalizeLayout(JSON.parse(localStorage.getItem(key)), widgetIds);
  } catch {
    return normalizeLayout(null, widgetIds);
  }
}

/**
 * Ordre et visibilité des widgets de l'accueil, mémorisés sur cet appareil par utilisateur et par voyage.
 * `widgetIds` est la liste complète, dans l'ordre par défaut (indépendante du rôle).
 */
export default function useHomeLayout(userId, tripId, widgetIds) {
  const key = storageKey(userId, tripId);
  const [state, setState] = useState(() => ({ key, layout: readLayout(key, widgetIds) }));
  const layout = state.key === key ? state.layout : readLayout(key, widgetIds);

  const update = useCallback((change) => {
    setState((current) => {
      const next = change(current.key === key ? current.layout : readLayout(key, widgetIds));
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Stockage plein ou désactivé : la personnalisation vaut pour cette visite.
      }
      return { key, layout: next };
    });
  }, [key, widgetIds]);

  /** Échange le widget avec son voisin parmi ceux que le rôle peut voir. */
  const move = useCallback((id, offset, availableIds) => {
    update(({ order, hidden }) => {
      const available = order.filter((item) => availableIds.includes(item));
      const neighbor = available[available.indexOf(id) + offset];
      if (!neighbor) return { order, hidden };
      return { order: order.map((item) => (item === id ? neighbor : item === neighbor ? id : item)), hidden };
    });
  }, [update]);

  const toggle = useCallback((id) => {
    update(({ order, hidden }) => ({ order, hidden: hidden.includes(id) ? hidden.filter((item) => item !== id) : [...hidden, id] }));
  }, [update]);

  const reset = useCallback(() => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Sans stockage, il n'y a rien à effacer.
    }
    setState({ key, layout: normalizeLayout(null, widgetIds) });
  }, [key, widgetIds]);

  return { ...layout, move, toggle, reset };
}
