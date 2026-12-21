import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./TrayMenu.css";
import { useI18n } from "./i18n";

function readTheme(): "light" | "dark" {
  try {
    return localStorage.getItem("senmusic.theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/** 独立托盘右键菜单窗口（?tray=1）：透明无边框置顶，玻璃风格，点击外部/失焦自动隐藏 */
export default function TrayMenuWindow() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<"light" | "dark">(readTheme);
  const [version, setVersion] = useState("1.0.0");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    let stop = false;
    let un: (() => void) | undefined;
    const sync = () => setTheme(readTheme());
    listen("tray-menu-refresh", sync)
      .then((fn) => {
        if (stop) fn();
        else un = fn;
      })
      .catch(() => {});
    listen<"light" | "dark">("tray-theme-changed", (e) => {
      setTheme(e.payload === "dark" ? "dark" : "light");
    }).catch(() => {});
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    invoke<string>("app_version")
      .then((v) => {
        if (!stop && v) setVersion(v);
      })
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        invoke("tray_menu_action", { action: "hide" }).catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      stop = true;
      if (un) un();
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const act = (action: string) => {
    invoke("tray_menu_action", { action }).catch(() => {});
  };

  return (
    <div className="tray-menu-root">
      <div className="tray-menu-title">TORA MUSIC</div>
      <button type="button" className="tray-menu-item" onClick={() => act("show")}>
        {t("显示主界面")}
      </button>
      <button type="button" className="tray-menu-item danger" onClick={() => act("quit")}>
        {t("退出 TORA MUSIC")}
      </button>
      <div className="tray-menu-foot">
        <span>{t("啸影音乐")}</span>
        <em>v{version}</em>
      </div>
    </div>
  );
}
