import { useEffect, useRef, type RefObject } from "react";

type Options = {
  targetRef: RefObject<HTMLElement | null>;
  propName: string;
  lineKey: string;
  progress: number;
  duration: number;
  active: boolean;
  /** 行文本等额外重置条件 */
  resetToken?: string;
};

/**
 * 卡拉OK高亮扫动：本地 rAF 每帧平滑外推，避免 200~300ms 的进度推送造成顿挫。
 * 在换行、暂停/继续、大幅 seek（偏差 > 0.16）、无有效歌词行时重置锚点。
 */
export function useKaraokeSweep({
  targetRef,
  propName,
  lineKey,
  progress,
  duration,
  active,
  resetToken = "",
}: Options) {
  const sweepRef = useRef({ key: "", token: "", playing: false, base: 0, anchor: 0, duration: 0 });

  useEffect(() => {
    const s = sweepRef.current;
    const now = performance.now();
    const key = lineKey || "";
    const token = resetToken || "";
    const p = Math.max(0, Math.min(1, progress || 0));
    const dur = Math.max(0.4, duration || 0);
    const isActive = !!active && !!key && dur > 0;
    const lineChanged = s.key !== key || s.token !== token;
    const playingChanged = s.playing !== isActive;
    let predicted = -1;
    if (!lineChanged && s.playing && s.duration > 0) {
      predicted = s.base + (now - s.anchor) / 1000 / s.duration;
    }
    const drift = predicted < 0 ? 1 : Math.abs(p - predicted);
    if (lineChanged || playingChanged || !isActive || drift > 0.16) {
      s.key = key;
      s.token = token;
      s.playing = isActive;
      s.base = p;
      s.anchor = now;
      s.duration = dur;
    } else {
      s.duration = dur;
    }
  }, [lineKey, resetToken, progress, duration, active]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const s = sweepRef.current;
      let p = s.base;
      if (s.playing && s.duration > 0 && s.key) {
        p = s.base + (performance.now() - s.anchor) / 1000 / s.duration;
      }
      p = Math.max(0, Math.min(1, p));
      targetRef.current?.style.setProperty(propName, `${(p * 100).toFixed(2)}%`);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [targetRef, propName]);
}
