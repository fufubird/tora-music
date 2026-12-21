import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import MusicMiniMode from "./MusicMiniMode";
import { useI18n } from "./i18n";

type LyricLine = { t: number; text: string };

type MiniInfo = {
  title: string;
  artist: string;
  album: string;
  coverSrc: string;
  lyrics: LyricLine[];
  isFav: boolean;
  lyricOffset?: number;
  theme?: "light" | "dark";
  lyricFontColor?: string;
  lyricHighlightColor?: string;
  lyricFontSize?: number;
};

type AudioState = {
  playing?: boolean;
  paused?: boolean;
  ended?: boolean;
  position?: number;
  duration?: number;
};

/** 独立迷你胶囊窗口（?mini=1）：由主窗口音乐组件推送元数据，自己轮询音频状态 */
export default function MusicMiniWindow() {
  const { t } = useI18n();
  const [info, setInfo] = useState<MiniInfo | null>(null);
  const [st, setSt] = useState<AudioState>({});

  useEffect(() => {
    let stop = false;
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        const fn = await listen<MiniInfo>("music-mini-state", (ev) => {
          if (ev.payload) setInfo(ev.payload);
        });
        if (stop) fn();
        else unlisten = fn;
      } catch {
        /* ignore */
      }
      invoke("music_mini_command", { command: "ready" }).catch(() => {});
    })();
    const tick = async () => {
      try {
        const r = await invoke<AudioState>("music_state");
        if (!stop && r) setSt(r);
      } catch {
        /* ignore */
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    const onUnload = () => {
      invoke("music_mini_command", { command: "closed" }).catch(() => {});
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      stop = true;
      window.clearInterval(timer);
      if (unlisten) unlisten();
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  const lyrics = info?.lyrics || [];
  const position = st.position || 0;
  const activeLyricIdx = useMemo(() => {
    if (!lyrics.length) return -1;
    let idx = 0;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].t <= position + 0.15 + (info?.lyricOffset || 0)) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, position, info?.lyricOffset]);

  const lineInfo = useMemo(() => {
    if (activeLyricIdx < 0) return { progress: 0, duration: 0, key: "" };
    const curT = lyrics[activeLyricIdx]?.t ?? 0;
    const nextT = lyrics[activeLyricIdx + 1]?.t ?? curT + 4;
    const now = position + (info?.lyricOffset || 0);
    const span = Math.max(0.4, nextT - curT);
    return {
      progress: Math.max(0, Math.min(1, (now - curT) / span)),
      duration: span,
      key: `${activeLyricIdx}:${Math.round(curT * 1000)}`,
    };
  }, [activeLyricIdx, lyrics, position, info?.lyricOffset]);

  if (!info) {
    return null;
  }

  const cmd = (command: string) => {
    invoke("music_mini_command", { command }).catch(() => {});
  };

  return (
    <MusicMiniMode
      standalone
      theme={info.theme || "light"}
      track={{
        path: "",
        title: info.title || t("未选择歌曲"),
        artist: info.artist || t("未知艺术家"),
        album: info.album || "",
      }}
      coverSrc={info.coverSrc || ""}
      playing={!!st.playing && !st.ended}
      paused={!!st.paused}
      position={position}
      duration={st.duration || 0}
      lyrics={lyrics}
      activeLyricIdx={activeLyricIdx}
      lyricProgress={lineInfo.progress}
      lyricDuration={lineInfo.duration}
      lyricKey={lineInfo.key}
      lyricFontColor={info.lyricFontColor}
      lyricHighlightColor={info.lyricHighlightColor}
      lyricFontSize={info.lyricFontSize}
      onTogglePlay={() => cmd("toggle")}
      onPrev={() => cmd("prev")}
      onNext={() => cmd("next")}
      onRestore={() => cmd("restore")}
    />
  );
}
