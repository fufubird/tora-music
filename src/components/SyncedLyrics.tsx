import { useEffect, useMemo, useRef } from "react";
import { usePlaybackPosition } from "../lib/playbackClock";

type LyricLineLike = { t: number; text: string };

type Props = {
  lines: LyricLineLike[];
  offset: number;
  onSeek: (seconds: number) => void;
  className: "lyrics-body" | "imm-lyrics";
  itemClassName: "lyric-line" | "imm-lyric-line";
};

/** 歌词面板/沉浸页的当前行由这个小部件维护，不让整个 App 随每帧进度重渲染。 */
export default function SyncedLyrics({ lines, offset, onSeek, className, itemClassName }: Props) {
  const position = usePlaybackPosition();
  const activeIdx = useMemo(() => {
    if (!lines.length) return -1;
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].t <= position + 0.15 + offset) idx = i;
      else break;
    }
    return idx;
  }, [lines, position, offset]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const lastActiveRef = useRef("");
  const activeKey = activeIdx >= 0 ? `${lines.length}:${activeIdx}:${lines[activeIdx]?.t}` : "";

  useEffect(() => {
    if (!activeKey || lastActiveRef.current === activeKey) return;
    lastActiveRef.current = activeKey;
    const box = boxRef.current;
    const el = box?.querySelector<HTMLElement>(`.${itemClassName}.on`);
    if (!box || !el) return;
    box.scrollTo({
      top: Math.max(0, el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2),
      behavior: "smooth",
    });
  }, [activeKey, itemClassName]);

  return (
    <div className={className} ref={boxRef}>
      {lines.map((line, index) => (
        <div
          key={`${line.t}-${index}`}
          data-lyric={index}
          className={`${itemClassName}${index === activeIdx ? " on" : ""}`}
          onClick={() => onSeek(Math.max(0, line.t - offset))}
        >
          {line.text}
        </div>
      ))}
    </div>
  );
}
