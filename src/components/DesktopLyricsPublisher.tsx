import { useEffect, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usePlaybackPosition } from "../lib/playbackClock";

type LyricLineLike = { t: number; text: string };
type DesktopLyricLayout = "default" | "single" | "locked";

export type DesktopLyricState = {
  text: string;
  title: string;
  artist: string;
  playing: boolean;
  layout: DesktopLyricLayout;
  highlightColor: string;
  fontColor: string;
  opacity: number;
  fontSize: number;
  progress: number;
  lineDuration: number;
  lineKey: string;
};

type Props = {
  lyrics: LyricLineLike[];
  lyricOffset: number;
  title: string;
  artist: string;
  playing: boolean;
  paused: boolean;
  layout: DesktopLyricLayout;
  highlightColor: string;
  fontColor: string;
  opacity: number;
  fontSize: number;
  stateRef: { current: DesktopLyricState | null };
};

/** 仅在桌面歌词开启时挂载，和沉浸歌词一样只订阅播放位置。 */
export default function DesktopLyricsPublisher({
  lyrics,
  lyricOffset,
  title,
  artist,
  playing,
  paused,
  layout,
  highlightColor,
  fontColor,
  opacity,
  fontSize,
  stateRef,
}: Props) {
  const position = usePlaybackPosition();
  const activeIdx = useMemo(() => {
    if (!lyrics.length) return -1;
    let idx = 0;
    for (let i = 0; i < lyrics.length; i++) {
      if (lyrics[i].t <= position + 0.15 + lyricOffset) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, position, lyricOffset]);
  const activeText = activeIdx >= 0 ? lyrics[activeIdx]?.text || "" : "";
  const lineInfo = useMemo(() => {
    if (activeIdx < 0) return { progress: 0, duration: 0, key: "" };
    const curT = lyrics[activeIdx]?.t ?? 0;
    const nextT = lyrics[activeIdx + 1]?.t ?? curT + 4;
    const now = position + lyricOffset;
    const span = Math.max(0.4, nextT - curT);
    return {
      progress: Math.max(0, Math.min(1, (now - curT) / span)),
      duration: span,
      key: `${activeIdx}:${Math.round(curT * 1000)}`,
    };
  }, [activeIdx, lyrics, position, lyricOffset]);
  const state = useMemo<DesktopLyricState>(
    () => ({
      text: activeText || title,
      title,
      artist,
      playing: playing && !paused,
      layout,
      highlightColor,
      fontColor,
      opacity,
      fontSize,
      progress: Math.round(lineInfo.progress * 1000) / 1000,
      lineDuration: lineInfo.duration,
      lineKey: lineInfo.key,
    }),
    [
      activeText,
      title,
      artist,
      playing,
      paused,
      layout,
      highlightColor,
      fontColor,
      opacity,
      fontSize,
      lineInfo,
    ],
  );
  stateRef.current = state;

  useEffect(() => {
    invoke("desktop_lyrics_push", { state }).catch(() => {});
  }, [state]);

  return null;
}
