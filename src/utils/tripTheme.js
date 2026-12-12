export const DEFAULT_PRIMARY_COLOR = "#4f7360";
export const DEFAULT_THEME_MODE = "light";

// Fonds les moins contrastés de chaque mode (tokens.css) : sable en clair, carte élevée en sombre.
const ACCENT_REFERENCE = {
  light: { surface: [242, 239, 233], target: [0, 0, 0], softAlpha: 0.12 },
  dark: { surface: [34, 37, 43], target: [255, 255, 255], softAlpha: 0.12 },
};

function parseHexColor(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(value ?? "");
  const hex = match?.[1] ?? DEFAULT_PRIMARY_COLOR.slice(1);
  return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function toHexColor([red, green, blue]) {
  return `#${[red, green, blue].map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}

function toRgbChannels(color) {
  return color.join(" ");
}

function luminance(color) {
  const channels = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(first, second) {
  const values = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function mixColors(first, second, amount) {
  return first.map((channel, index) => channel * (1 - amount) + second[index] * amount);
}

function getReadableAccentText(color, themeMode) {
  const { surface, target, softAlpha } = ACCENT_REFERENCE[themeMode] ?? ACCENT_REFERENCE.light;
  // Le texte d'accent doit rester lisible jusque sur un fond `primary-soft`.
  const background = mixColors(surface, color, softAlpha);
  let adjusted = color;

  for (let amount = 0; amount <= 1; amount += 0.005) {
    adjusted = mixColors(color, target, amount);
    if (contrastRatio(adjusted, background) >= 4.6) return adjusted;
  }
  return target;
}

export function getTripThemeStyle(primaryColor = DEFAULT_PRIMARY_COLOR, themeMode = DEFAULT_THEME_MODE) {
  const color = parseHexColor(primaryColor);
  const foreground = luminance(color) > 0.179 ? [0, 0, 0] : [255, 255, 255];
  const accentText = getReadableAccentText(color, themeMode);

  return {
    "--color-primary": toHexColor(color),
    "--color-primary-rgb": toRgbChannels(color),
    "--color-primary-foreground": toHexColor(foreground),
    "--color-primary-foreground-rgb": toRgbChannels(foreground),
    "--color-primary-text": toHexColor(accentText),
    "--color-primary-text-rgb": toRgbChannels(accentText),
  };
}
