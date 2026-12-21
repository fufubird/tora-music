import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useKaraokeSweep } from "./hooks/useKaraokeSweep";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import "./DesktopLyrics.css";
import { useI18n } from "./i18n";

type LyricState = {
  text?: string;
  title?: string;
  artist?: string;
  playing?: boolean;
  layout?: "default" | "single" | "locked";
  highlightColor?: string;
  fontColor?: string;
  opacity?: number;
  fontSize?: number;
  progress?: number;
  lineDuration?: number;
  lineKey?: string;
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** 独立桌面歌词窗口（?lyrics=1）：透明无边框置顶，可拖动 */
export default function DesktopLyricsWindow() {
  const { t } = useI18n();
  const [data, setData] = useState<LyricState>({ text: "", title: "", artist: "" });
  const lineRef = useRef<HTMLDivElement | null>(null);


  useEffect(() => {
    let stop = false;
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        const fn = await listen<LyricState>("music-lyrics-state", (ev) => {
          if (ev.payload) setData(ev.payload);
        });
        if (stop) fn();
        else unlisten = fn;
      } catch {
        /* ignore */
      }
      invoke("desktop_lyrics_command", { command: "ready" }).catch(() => {});
    })();
    const onUnload = () => {
      invoke("desktop_lyrics_command", { command: "closed" }).catch(() => {});
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      stop = true;
      if (unlisten) unlisten();
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  const layout = data.layout === "single" || data.layout === "locked" ? data.layout : "default";
  const fontSize = Math.max(18, Math.min(96, Math.round(data.fontSize || 32)));
  const opacity = Math.max(20, Math.min(100, Math.round(data.opacity ?? 90)));
  const highlightColor = HEX_RE.test(data.highlightColor || "") ? (data.highlightColor as string) : "#64b5f6";
  const fontColor = HEX_RE.test(data.fontColor || "") ? (data.fontColor as string) : "#ffffff";

  useEffect(() => {
    const h = Math.max(72, Math.round(fontSize * 1.55 + (layout === "single" ? 14 : 36)));
    getCurrentWindow().setSize(new LogicalSize(720, h)).catch(() => {});
  }, [fontSize, layout]);

  useKaraokeSweep({
    targetRef: lineRef,
    propName: "--dly-progress",
    lineKey: data.lineKey || "",
    progress: data.progress || 0,
    duration: data.lineDuration || 0,
    active: !!data.playing && !!data.lineKey && (data.lineDuration || 0) > 0,
    resetToken: data.text || "",
  });

  const startDrag = (e: any) => {
    if (e.button !== 0) return;
    if (layout === "locked") return;
    const t = e.target as HTMLElement | null;
    if (t?.closest("button")) return;
    e.preventDefault();
    getCurrentWindow().startDragging().catch(() => {});
  };

  const closeWindow = () => {
    invoke("desktop_lyrics_command", { command: "closed" }).catch(() => {});
    getCurrentWindow().close().catch(() => {});
  };

  const rootStyle = {
    opacity: opacity / 100,
    "--dly-font": fontColor,
    "--dly-highlight": highlightColor,
    "--dly-size": `${fontSize}px`,
  } as CSSProperties;

  return (
    <div className={"dly-root " + layout} style={rootStyle} onMouseDown={startDrag}>
      <div ref={lineRef} className="dly-line" title={t("双击返回音乐页")} onDoubleClick={() => invoke("desktop_lyrics_command", { command: "restore" }).catch(() => {})}>
        {data.text || t("桌面歌词")}
      </div>
      {(data.title || data.artist) && (
        <div className="dly-meta">
          {data.title}
          {data.artist ? ` · ${data.artist}` : ""}
        </div>
      )}
      <button type="button" className="dly-close" title={t("关闭桌面歌词")} onClick={closeWindow}>
        ×
      </button>
    </div>
  );
}
