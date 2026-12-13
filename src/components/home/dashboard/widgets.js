import { BookHeart, CalendarDays, CloudSun, Hourglass, ListChecks, Sparkles, Wallet } from "lucide-react";
import { canContribute } from "../../../utils/roles";

const everyone = () => true;

/**
 * Widgets personnalisables, dans l'ordre par défaut.
 * `md` : largeur sur une grille de 2 colonnes · `lg` : sur une grille de 6.
 * `tall` : occupe deux rangées quand deux tuiles `stackable` la suivent.
 */
export const WIDGETS = [
  { id: "countdown", label: "Compte à rebours", icon: Hourglass, md: 1, lg: 3, visible: everyone },
  { id: "weather", label: "Météo", icon: CloudSun, md: 1, lg: 3, visible: everyone },
  { id: "programme", label: "Programme & étapes", icon: CalendarDays, md: 2, lg: 4, tall: true, visible: everyone },
  { id: "checklist", label: "Checklist", icon: ListChecks, md: 1, lg: 2, stackable: true, visible: everyone },
  { id: "budget", label: "Résumé budget", icon: Wallet, md: 1, lg: 2, stackable: true, visible: canContribute },
  { id: "memory", label: "Dernier souvenir", icon: BookHeart, md: 1, lg: 3, visible: everyone },
  { id: "recommendations", label: "Idées de Hans", icon: Sparkles, md: 1, lg: 3, visible: everyone },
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

/**
 * Grille large : une grande tuile suivie de deux petites les empile à sa droite (bloc d'une rangée pleine),
 * les autres se partagent les rangées avec `fillRows`. `tall` liste les tuiles sur deux rangées.
 */
export function layoutLargeGrid(widgets) {
  const units = [];
  const stacks = [];
  for (let index = 0; index < widgets.length; index += 1) {
    const [widget, first, second] = widgets.slice(index, index + 3);
    if (widget.tall && first?.stackable && second?.stackable) {
      units.push({ id: widget.id, lg: 6 });
      stacks.push([widget, first, second]);
      index += 2;
    } else {
      units.push(widget);
    }
  }
  const spans = fillRows(units, "lg", 6);
  for (const stack of stacks) stack.forEach((widget) => { spans[widget.id] = widget.lg; });
  return { spans, tall: new Set(stacks.map(([widget]) => widget.id)) };
}
