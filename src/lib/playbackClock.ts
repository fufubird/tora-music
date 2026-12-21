import { useSyncExternalStore } from "react";

/** 播放位置独立于 React 页面树：只有真正显示进度的组件订阅它。 */
let position = 0;
const listeners = new Set<() => void>();

export function getPlaybackPosition() {
  return position;
}

export function setPlaybackPosition(value: number) {
  const next = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (Object.is(position, next)) return;
  position = next;
  for (const listener of Array.from(listeners)) listener();
}

export function subscribePlaybackPosition(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlaybackPosition() {
  return useSyncExternalStore(subscribePlaybackPosition, getPlaybackPosition, getPlaybackPosition);
}
