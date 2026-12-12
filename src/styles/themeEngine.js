import { DEFAULT_THEME_MODE, getTripThemeStyle } from "../utils/tripTheme";

// Couleur de la barre système : doit suivre `--color-background-rgb` (tokens.css).
export const THEME_CHROME_COLORS = { light: "#faf8f5", dark: "#121316" };

const PREFERENCES_KEY = "heyhans:interface";
const DENSITIES = ["comfortable", "compact"];
const RADII = ["sharp", "default", "round"];
const DEFAULT_PREFERENCES = { density: "comfortable", radius: "default" };

// Thème des écrans hors voyage (« Mon compte ») ; dans un voyage, le thème du voyage prévaut.
const ACCOUNT_THEME_KEY = "heyhans:account-theme";
export const ACCOUNT_THEMES = ["light", "dark", "system"];
let activeTripThemes = 0;
let systemQuery = null;

export function getAccountTheme() {
  try {
    const value = window.localStorage.getItem(ACCOUNT_THEME_KEY);
    return ACCOUNT_THEMES.includes(value) ? value : "light";
  } catch {
    return "light";
  }
}

function resolveAccountTheme(value) {
  if (value !== "system") return value;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function paintAccountTheme() {
  if (activeTripThemes > 0) return;
  const mode = resolveAccountTheme(getAccountTheme());
  const root = document.documentElement;
  if (mode === "dark") root.dataset.tripTheme = "dark";
  else delete root.dataset.tripTheme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = THEME_CHROME_COLORS[mode] ?? THEME_CHROME_COLORS.light;
}

/** Applique le thème du compte au démarrage et suit le réglage système (mode « system »). */
export function initAccountTheme() {
  paintAccountTheme();
  if (!systemQuery && window.matchMedia) {
    systemQuery = window.matchMedia("(prefers-color-scheme: dark)");
    systemQuery.addEventListener?.("change", () => { if (getAccountTheme() === "system") paintAccountTheme(); });
  }
}

export function setAccountTheme(value) {
  const next = ACCOUNT_THEMES.includes(value) ? value : "light";
  try {
    window.localStorage.setItem(ACCOUNT_THEME_KEY, next);
  } catch (storageError) {
    console.warn("Thème du compte non enregistré.", storageError);
  }
  paintAccountTheme();
  return next;
}

/** Applique le thème d'un voyage à tout le document (portails inclus) et retourne la remise à zéro. */
export function applyDocumentTheme(primaryColor, themeMode = DEFAULT_THEME_MODE) {
  const root = document.documentElement;
  const style = getTripThemeStyle(primaryColor, themeMode);
  const meta = document.querySelector('meta[name="theme-color"]');

  activeTripThemes += 1;
  root.dataset.tripTheme = themeMode;
  Object.entries(style).forEach(([name, value]) => root.style.setProperty(name, value));
  if (meta) meta.content = THEME_CHROME_COLORS[themeMode] ?? THEME_CHROME_COLORS.light;

  return () => {
    activeTripThemes = Math.max(0, activeTripThemes - 1);
    Object.keys(style).forEach((name) => root.style.removeProperty(name));
    // Retour hors voyage : le thème du compte reprend la main.
    paintAccountTheme();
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
