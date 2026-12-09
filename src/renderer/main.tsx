import "@fontsource/bricolage-grotesque/600.css";
import "@fontsource/bricolage-grotesque/700.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerCoreCards } from "../components/core-cards";
import { CardRegistry } from "../components/registry/CardRegistry";
import type { PiApi } from "../shared/schemas";
import { App } from "./App";

// The preload exposes the typed API as `window.pi` and nothing else (C19, NFR-5.2).
const api = (window as unknown as { pi?: PiApi }).pi;
const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");
if (api === undefined) throw new Error("window.pi is missing: the window must load with Pi's preload script");

const registry = new CardRegistry();
registerCoreCards(registry);

createRoot(root).render(
  <StrictMode>
    <App api={api} registry={registry} />
  </StrictMode>,
);
