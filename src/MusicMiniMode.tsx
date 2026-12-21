import { useRef, type CSSProperties } from "react";
import { useKaraokeSweep } from "./hooks/useKaraokeSweep";
import { createPortal } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Maximize2,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import "./MusicMiniMode.css";
import { useI18n } from "./i18n";

type MiniTrack = {
  path: string;
  title: string;
  artist: string;
  album: string;
};

type LyricLine = { t: number; text: string };

type Props = {
  track: MiniTrack;
  coverSrc: string;
  playing: boolean;
  paused: boolean;
  position: number;
  duration: number;
  lyrics: LyricLine[];
  activeLyricIdx: number;
  lyricProgress?: number;
  lyricDuration?: number;
  lyricKey?: string;
  lyricFontColor?: string;
  lyricHighlightColor?: string;
  lyricFontSize?: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onRestore: () => void;
  standalone?: boolean;
  theme?: "light" | "dark";
};

export default function MusicMiniMode({
  track,
  coverSrc,
  playing,
  paused,
  position,
  duration,
  lyrics,
  activeLyricIdx,
  lyricProgress = 0,
  lyricDuration = 0,
  lyricKey = "",
  lyricFontColor,
  lyricHighlightColor,
  lyricFontSize,
  onTogglePlay,
  onPrev,
  onNext,
  onRestore,
  standalone = false,
  theme = "dark",
}: Props) {
  const { t } = useI18n();
  const lyricText =
    (activeLyricIdx >= 0 && lyrics[activeLyricIdx]?.text) ||
    (lyrics.length ? lyrics[0].text : track.title || t("正在播放"));
  const max = Math.max(0.1, duration || 0);
  const pct = Math.max(0, Math.min(100, (position / max) * 100));
  const rootRef = useRef<HTMLDivElement | null>(null);
  const active = playing && !paused && !!lyricKey && lyricDuration > 0;

  useKaraokeSweep({
    targetRef: rootRef,
    propName: "--mmini-progress",
    lineKey: lyricKey || "",
    progress: lyricProgress || 0,
    duration: lyricDuration || 0,
    active,
    resetToken: lyricText || "",
  });

  const fontColor = lyricFontColor || (theme === "light" ? "#131830" : "#f1f1f3");
  const highlightColor = lyricHighlightColor || (theme === "light" ? "#4d6bf5" : "#ff5a5c");
  const fontSize = Math.max(11, Math.min(28, lyricFontSize || 16));
  const rootStyle = {
    "--mmini-font": fontColor,
    "--mmini-highlight": highlightColor,
    "--mmini-size": `${fontSize}px`,
  } as CSSProperties;

  const startDrag = (e: any) => {
    if (!standalone) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button")) return;
    e.preventDefault();
    getCurrentWindow().startDragging().catch(() => {});
  };

  return createPortal(
    <div
      className={
        "mmini-root" +
        (standalone ? " mmini-standalone" : "") +
        (theme === "light" ? " mmini-light" : "")
      }
      role="region"
      aria-label={t("音乐迷你胶囊")}
      ref={rootRef}
      style={rootStyle}
      onMouseDown={startDrag}
    >
      <div className="mmini-inner">
        <div
          className="mmini-cover-btn"
          title={t("拖动移动（双击返回音乐页）")}
          onDoubleClick={onRestore}
        >
          {coverSrc ? (
            <img className="mmini-cover" src={coverSrc} alt="" draggable={false} />
          ) : (
            <span className="mmini-cover mmini-cover-none">
              <Music2 size={26} strokeWidth={1.5} />
            </span>
          )}
        </div>

        {/* 无悬停：当前歌词 + 播放律动 */}
        <div className="mmini-idle">
          <div className="mmini-idle-lyric">{lyricText}</div>
          <div className={"mmini-eq" + (playing && !paused ? " on" : "")} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>

        {/* 悬停：标题/歌手 + 控制 + 歌词 */}
        <div className="mmini-hover">
          <div className="mmini-meta">
            <div className="mmini-title">{track.title || t("未知歌曲")}</div>
            <div className="mmini-artist">
              {track.artist || t("未知歌手")}
              {track.album ? ` · ${track.album}` : ""}
            </div>
          </div>
          <div className="mmini-controls">
            <button type="button" title={t("上一首")} onClick={onPrev}>
              <SkipBack size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              className="mmini-play"
              title={playing && !paused ? t("暂停") : t("播放")}
              onClick={onTogglePlay}
            >
              {playing && !paused ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" />
              )}
            </button>
            <button type="button" title={t("下一首")} onClick={onNext}>
              <SkipForward size={19} fill="currentColor" />
            </button>
          </div>
          <div className="mmini-hover-lyric" title={lyricText}>
            {lyricText}
          </div>
        </div>

        <button
          type="button"
          className="mmini-restore"
          title={t("退出迷你模式")}
          onClick={onRestore}
        >
          <Maximize2 size={14} />
        </button>

        <div className="mmini-progress" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
