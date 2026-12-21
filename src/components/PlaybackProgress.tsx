import { usePlaybackPosition } from "../lib/playbackClock";

function fmtTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

type PlaybackValueProps = {
  /** 预留的拖动预览值；为 null 时跟随播放时钟。 */
  override?: number | null;
};

export function PlaybackElapsed({ override = null }: PlaybackValueProps) {
  const position = usePlaybackPosition();
  return <span>{fmtTime(override ?? position)}</span>;
}

export function PlaybackFill({ duration, override = null }: PlaybackValueProps & { duration: number }) {
  const position = usePlaybackPosition();
  const current = override ?? position;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (current / duration) * 100)) : 0;
  return <span style={{ width: `${pct}%` }} />;
}
