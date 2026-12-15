import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getUiLanguage } from "../lib/i18n";
import { App } from "./App";
import "./styles.css";

document.documentElement.lang = getUiLanguage();

const params = new URLSearchParams(window.location.search);
const surface = params.get("surface") === "sidepanel" ? "sidepanel" : "popup";
document.documentElement.dataset.surface = surface;

const prefersDark =
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-color-scheme: dark)").matches;
document.documentElement.dataset.theme = prefersDark ? "dark" : "light";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App surface={surface} />
  </StrictMode>,
);
