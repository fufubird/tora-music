import { useEffect, useRef, useState } from "react";

export type ScanFrequency = "hourly" | "daily" | "weekly" | "monthly";
export const SCAN_FREQ_OPTIONS: { id: ScanFrequency; label: string }[] = [
  { id: "hourly", label: "每小时一次" },
  { id: "daily", label: "每天一次" },
  { id: "weekly", label: "每周一次" },
  { id: "monthly", label: "每月一次" },
];
export const SCAN_FREQ_MS: Record<ScanFrequency, number> = {
  hourly: 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

/** 自动扫描：开关/频率持久化 + 启动与定时检查；到期触发 rescan */
export function useAutoScan(entriesCount: number, loading: boolean, rescan: () => void) {
  const [autoScan, setAutoScan] = useState(() => {
    try {
      return localStorage.getItem("senmusic.autoScan") !== "0";
    } catch {
      return true;
    }
  });
  const [scanFrequency, setScanFrequency] = useState<ScanFrequency>(() => {
    try {
      const v = localStorage.getItem("senmusic.scanFrequency");
      return v === "hourly" || v === "daily" || v === "weekly" || v === "monthly" ? v : "weekly";
    } catch {
      return "weekly";
    }
  });
  const rescanRef = useRef(rescan);
  rescanRef.current = rescan;

  useEffect(() => {
    try {
      localStorage.setItem("senmusic.autoScan", autoScan ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [autoScan]);

  useEffect(() => {
    try {
      localStorage.setItem("senmusic.scanFrequency", scanFrequency);
    } catch {
      /* ignore */
    }
  }, [scanFrequency]);

  useEffect(() => {
    if (!autoScan || !entriesCount || loading) return;
    const interval = SCAN_FREQ_MS[scanFrequency] || SCAN_FREQ_MS.weekly;
    const check = () => {
      try {
        const last = Number(localStorage.getItem("senmusic.lastAutoScan") || 0);
        if (!last || Date.now() - last >= interval) {
          localStorage.setItem("senmusic.lastAutoScan", String(Date.now()));
          rescanRef.current();
        }
      } catch {
        /* ignore */
      }
    };
    check();
    const timer = window.setInterval(check, 60000);
    return () => window.clearInterval(timer);
  }, [autoScan, scanFrequency, entriesCount, loading]);

  return { autoScan, setAutoScan, scanFrequency, setScanFrequency };
}
