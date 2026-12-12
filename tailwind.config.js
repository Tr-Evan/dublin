/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: "rgb(var(--color-background-rgb, 247 248 252) / <alpha-value>)",
        panel: "rgb(var(--color-surface-rgb, 255 255 255) / <alpha-value>)",
        mint: "rgb(var(--color-primary-rgb, 99 102 241) / <alpha-value>)",
        muted: "rgb(var(--color-muted-rgb, 100 116 139) / <alpha-value>)",
        white: "rgb(var(--color-text-primary-rgb, 23 32 51) / <alpha-value>)",
        slate: {
          200: "rgb(var(--color-text-secondary-rgb, 51 65 85) / <alpha-value>)",
          300: "rgb(var(--color-text-secondary-rgb, 51 65 85) / <alpha-value>)",
          400: "rgb(var(--color-muted-rgb, 100 116 139) / <alpha-value>)",
          500: "rgb(var(--color-muted-strong-rgb, 71 85 105) / <alpha-value>)",
        },
        primary: {
          DEFAULT: "rgb(var(--color-primary-rgb, 99 102 241) / <alpha-value>)",
          soft: "var(--color-primary-soft)",
          border: "var(--color-primary-border)",
          foreground: "rgb(var(--color-primary-foreground-rgb, 255 255 255) / <alpha-value>)",
        },
      },
      textColor: {
        mint: "rgb(var(--color-primary-text-rgb, 79 70 229) / <alpha-value>)",
        primary: "rgb(var(--color-primary-text-rgb, 79 70 229) / <alpha-value>)",
        "primary-foreground": "rgb(var(--color-primary-foreground-rgb, 255 255 255) / <alpha-value>)",
        slate: {
          200: "rgb(var(--color-text-secondary-rgb, 51 65 85) / <alpha-value>)",
          300: "rgb(var(--color-text-secondary-rgb, 51 65 85) / <alpha-value>)",
          400: "rgb(var(--color-muted-rgb, 100 116 139) / <alpha-value>)",
          500: "rgb(var(--color-muted-strong-rgb, 71 85 105) / <alpha-value>)",
        },
        rose: { 200: "var(--color-danger-text)" },
        emerald: { 200: "var(--color-success-text)", 300: "var(--color-success-text)" },
        amber: { 200: "var(--color-warning-text)" },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        glow: "0 0 48px color-mix(in srgb, var(--color-primary) 18%, transparent)",
      },
    },
  },
  plugins: [],
};
