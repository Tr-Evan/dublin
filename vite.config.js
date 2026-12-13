import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

/**
 * Remplit `%SITE_URL%` dans index.html (URL canonique, Open Graph, JSON-LD) : `VITE_SITE_URL` en priorité,
 * sinon le domaine de production fourni par Vercel. Sans adresse connue, les lignes concernées sont retirées :
 * une URL canonique erronée nuirait au référencement.
 */
function siteUrlPlugin(mode) {
  const env = loadEnv(mode, process.cwd(), "");
  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL;
  const siteUrl = (env.VITE_SITE_URL || (vercelHost ? `https://${vercelHost}` : "")).trim().replace(/\/+$/, "");
  return {
    name: "heyhans-site-url",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => siteUrl
        ? html.replaceAll("%SITE_URL%", siteUrl)
        : html.replace(/^.*%SITE_URL%.*\r?\n/gm, ""),
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    siteUrlPlugin(mode),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: false,
      includeAssets: ["icons/heyhans-mark.svg", "icons/heyhans-apple-touch-icon.png", "manifest.json"],
      workbox: {
        cacheId: "heyhans",
        navigateFallback: "/index.html",
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ["**/*.{js,css,html,svg,ico,png,jpg,jpeg,webp,json,woff,woff2}"],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/[a-c]\.tile\.openstreetmap\.org\//,
            handler: "CacheFirst",
            options: {
              cacheName: "heyhans-openstreetmap-tiles",
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Fond de carte clair/sombre de la page Explorer (CARTO, sans clé).
            urlPattern: /^https:\/\/[a-d]\.basemaps\.cartocdn\.com\/(light|dark)_all\//,
            handler: "CacheFirst",
            options: {
              cacheName: "heyhans-carto-tiles",
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/\d+\/\d+\/\d+/i,
            handler: "CacheFirst",
            options: {
              cacheName: "heyhans-satellite-map-tiles",
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/services\.arcgisonline\.com\/ArcGIS\/rest\/services\/Reference\/World_Boundaries_and_Places\/MapServer\/tile\/\d+\/\d+\/\d+/i,
            handler: "CacheFirst",
            options: {
              cacheName: "heyhans-satellite-map-labels",
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Photographies de la landing (CDN Unsplash, formats adaptés).
            urlPattern: /^https:\/\/images\.unsplash\.com\/photo-/,
            handler: "CacheFirst",
            options: {
              cacheName: "heyhans-landing-photos",
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Photos publiques des lieux suggérés et visuels du voyage (Wikimedia, Pexels, Unsplash).
            urlPattern: /^https:\/\/((upload|thumb)\.wikimedia\.org|images\.pexels\.com|images\.unsplash\.com)\//,
            handler: "CacheFirst",
            options: {
              cacheName: "heyhans-place-photos",
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/api\.open-meteo\.com\/v1\/forecast/,
            handler: "NetworkFirst",
            options: {
              cacheName: "heyhans-api-cache",
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/leaflet") || id.includes("node_modules/react-leaflet")) return "maps";
          // Globe 3D du hub : chargé uniquement à l'ouverture de `/` connecté.
          if (id.includes("node_modules/three/")) return "globe-3d";
          if (id.includes("node_modules/framer-motion/") || id.includes("node_modules/motion-dom/") || id.includes("node_modules/motion-utils/")) return "animations";
          if (id.includes("node_modules/lucide-react/")) return "icons";
          if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/") || id.includes("node_modules/react-router/") || id.includes("node_modules/react-router-dom/") || id.includes("node_modules/scheduler/")) return "react-vendor";
        },
      },
    },
  },
}));
