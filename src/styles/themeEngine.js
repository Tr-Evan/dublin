import { DEFAULT_THEME_MODE, getTripThemeStyle } from "../utils/tripTheme";

// Couleur de la barre système : doit suivre `--color-background-rgb` (tokens.css).
export const THEME_CHROME_COLORS = { light: "#faf8f5", dark: "#121316" };

const PREFERENCES_KEY = "heyhans:interface";
const DENSITIES = ["comfortable", "compact"];
const RADII = ["sharp", "default", "round"];
const DEFAULT_PREFERENCES = { density: "comfortable", radius: "default" };

/** Applique le thème d'un voyage à tout le document (portails inclus) et retourne la remise à zéro. */
export function applyDocumentTheme(primaryColor, themeMode = DEFAULT_THEME_MODE) {
  const root = document.documentElement;
  const style = getTripThemeStyle(primaryColor, themeMode);
  const meta = document.querySelector('meta[name="theme-color"]');
  const previousChromeColor = meta?.content;

  root.dataset.tripTheme = themeMode;
  Object.entries(style).forEach(([name, value]) => root.style.setProperty(name, value));
  if (meta) meta.content = THEME_CHROME_COLORS[themeMode] ?? THEME_CHROME_COLORS.light;

  return () => {
    delete root.dataset.tripTheme;
    Object.keys(style).forEach((name) => root.style.removeProperty(name));
    if (meta) meta.content = previousChromeColor;
  };
}

function sanitizePreferences(value) {
  return {
    density: DENSITIES.includes(value?.density) ? value.density : DEFAULT_PREFERENCES.density,
    radius: RADII.includes(value?.radius) ? value.radius : DEFAULT_PREFERENCES.radius,
  };
}

export function getInterfacePreferences() {
  try {
    return sanitizePreferences(JSON.parse(window.localStorage.getItem(PREFERENCES_KEY)));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function applyInterfacePreferences(preferences = getInterfacePreferences()) {
  const { density, radius } = sanitizePreferences(preferences);
  document.documentElement.dataset.density = density;
  document.documentElement.dataset.radius = radius;
}

/** `density`: comfortable | compact — `radius`: sharp | default | round. */
export function setInterfacePreferences(changes) {
  const next = sanitizePreferences({ ...getInterfacePreferences(), ...changes });
  applyInterfacePreferences(next);
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
  } catch (storageError) {
    console.warn("Préférences d'interface non enregistrées.", storageError);
  }
  return next;
}
