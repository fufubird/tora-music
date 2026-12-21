import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/noto-sans-sc";
import App from "./App";
import MusicMiniWindow from "./MusicMiniWindow";
import DesktopLyricsWindow from "./DesktopLyricsWindow";
import TrayMenuWindow from "./TrayMenuWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { I18nProvider } from "./i18n";

let isMini = false;
let isLyrics = false;
let isTray = false;
try {
  const label = getCurrentWindow().label;
  isMini = label === "mini";
  isLyrics = label === "lyrics";
  isTray = label === "tray-menu";
} catch {
  isMini = new URLSearchParams(window.location.search).get("mini") === "1";
  isLyrics = new URLSearchParams(window.location.search).get("lyrics") === "1";
  isTray = new URLSearchParams(window.location.search).get("tray") === "1";
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <I18nProvider>
      {isMini ? <MusicMiniWindow /> : isLyrics ? <DesktopLyricsWindow /> : isTray ? <TrayMenuWindow /> : <App />}
    </I18nProvider>
  </React.StrictMode>,
);
