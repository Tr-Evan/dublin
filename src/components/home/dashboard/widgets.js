import { BookHeart, CalendarDays, CloudSun, Hourglass, ListChecks, Sparkles, Wallet } from "lucide-react";
import { canContribute } from "../../../utils/roles";

const everyone = () => true;

/**
 * Widgets personnalisables, dans l'ordre par défaut.
 * `md` : largeur sur une grille de 2 colonnes · `lg` : sur une grille de 6.
 */
export const WIDGETS = [
  { id: "countdown", label: "Compte à rebours", icon: Hourglass, md: 1, lg: 3, visible: everyone },
  { id: "weather", label: "Météo", icon: CloudSun, md: 1, lg: 3, visible: everyone },
  { id: "programme", label: "Programme & étapes", icon: CalendarDays, md: 2, lg: 4, visible: everyone },
  { id: "checklist", label: "Checklist", icon: ListChecks, md: 1, lg: 2, visible: everyone },
  { id: "budget", label: "Résumé budget", icon: Wallet, md: 1, lg: 2, visible: canContribute },
  { id: "memory", label: "Dernier souvenir", icon: BookHeart, md: 1, lg: 2, visible: everyone },
  { id: "recommendations", label: "Concierge IA", icon: Sparkles, md: 1, lg: 2, visible: everyone },
];

export const WIDGET_IDS = WIDGETS.map(({ id }) => id);

/** Élargit la dernière tuile de chaque ligne : aucun trou quel que soit l'ordre choisi. */
export function fillRows(widgets, size, columns) {
  const spans = {};
  let used = 0;
  let previous = null;
  for (const widget of widgets) {
    const span = Math.min(widget[size], columns);
    if (used + span > columns) {
      spans[previous] += columns - used;
      used = 0;
    }
    spans[widget.id] = span;
    used += span;
    previous = widget.id;
  }
  if (previous) spans[previous] += columns - used;
  return spans;
}
