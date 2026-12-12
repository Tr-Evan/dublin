/** @type {import('tailwindcss').Config} */
const channel = (name) => `rgb(var(--color-${name}-rgb) / <alpha-value>)`;
const radius = (rem) => `calc(${rem}rem * var(--radius-scale, 1))`;

const textScale = {
  200: channel("text-secondary"),
  300: channel("text-secondary"),
  400: channel("muted"),
  500: channel("muted-strong"),
};

export default {
  darkMode: ["selector", '[data-trip-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        // Tokens sémantiques
        canvas: channel("background"),
        surface: channel("surface"),
        elevated: channel("elevated"),
        fg: channel("text-primary"),
        line: { DEFAULT: "var(--color-border)", strong: "var(--color-border-strong)" },
        sage: channel("sage"),
        ocean: channel("ocean"),
        terracotta: channel("terracotta"),
        primary: {
          DEFAULT: channel("primary"),
          soft: "var(--color-primary-soft)",
          border: "var(--color-primary-border)",
          foreground: channel("primary-foreground"),
        },
        // Alias historiques : les écrans existants suivent le thème sans être réécrits.
        ink: channel("background"),
        panel: channel("surface"),
        mint: channel("primary"),
        muted: channel("muted"),
        white: channel("text-primary"),
        slate: textScale,
      },
      textColor: {
        mint: channel("primary-text"),
        primary: channel("primary-text"),
        "primary-foreground": channel("primary-foreground"),
        sage: channel("sage-text"),
        ocean: channel("ocean-text"),
        terracotta: channel("terracotta-text"),
        slate: textScale,
        rose: { 200: "var(--color-danger-text)" },
        emerald: { 100: "var(--color-success-text)", 200: "var(--color-success-text)", 300: "var(--color-success-text)" },
        amber: { 100: "var(--color-warning-text)", 200: "var(--color-warning-text)" },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans Variable"', "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ['"Fraunces Variable"', "Georgia", '"Times New Roman"', "serif"],
      },
      borderRadius: {
        md: radius(0.375),
        lg: radius(0.5),
        xl: radius(0.75),
        "2xl": radius(1.125),
        "3xl": radius(1.625),
      },
      boxShadow: {
        "soft-sm": "var(--shadow-sm)",
        soft: "var(--shadow-md)",
        "soft-lg": "var(--shadow-lg)",
        glow: "0 18px 48px -16px color-mix(in srgb, var(--color-primary) 28%, transparent)",
      },
    },
  },
  plugins: [],
};
