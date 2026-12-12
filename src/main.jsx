import React from "react";
import ReactDOM from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import "leaflet/dist/leaflet.css";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/fraunces";
import App from "./App";
import { applyInterfacePreferences, initAccountTheme } from "./styles/themeEngine";
import "./styles.css";

registerSW({ immediate: true });
applyInterfacePreferences();
initAccountTheme();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
