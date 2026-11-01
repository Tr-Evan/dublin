/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0b1210",
        panel: "#111b17",
        mint: "#79f2b2",
        muted: "#8b9c92",
        primary: {
          DEFAULT: "var(--color-primary, #79f2b2)",
          soft: "color-mix(in srgb, var(--color-primary, #79f2b2) 10%, transparent)",
          border: "color-mix(in srgb, var(--color-primary, #79f2b2) 30%, transparent)",
        },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        glow: "0 0 48px rgba(121, 242, 178, 0.12)",
      },
    },
  },
  plugins: [],
};
