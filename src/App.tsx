import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { currentMonitor, getCurrentWindow, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import {
  AlertTriangle,
  ArrowUp,
  BarChart3,
  ChevronUp,
  Download,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Monitor,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Disc3,
  FilePlus2,
  FolderPlus,
  Globe,
  Heart,
  History,
  Home,
  ListMusic,
  ListPlus,
  Maximize2,
  Mic2,
  Minimize2,
  Minus,
  MonitorSpeaker,
  Moon,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  Sun,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  loadMusicFavorites,
  loadMusicPlayCounts,
  loadMusicPlaylists,
  loadMusicPrefs,
  loadMusicRecent,
  saveMusicFavorites,
  saveMusicPlayCounts,
  saveMusicPosition,
  saveMusicPlaylists,
  saveMusicPrefs,
  saveMusicRecent,
} from "./musicFav";
import AppearancePanel from "./settings/panels/AppearancePanel";
import AudioPanel from "./settings/panels/AudioPanel";
import LibraryPanel from "./settings/panels/LibraryPanel";
import LyricsPanel from "./settings/panels/LyricsPanel";
import PlaybackPanel from "./settings/panels/PlaybackPanel";
import DesktopLyricsPanel from "./settings/panels/DesktopLyricsPanel";
import MiniPanel from "./settings/panels/MiniPanel";
import AdvancedPanel from "./settings/panels/AdvancedPanel";
import StatsPage from "./pages/StatsPage";
import HomePage from "./pages/HomePage";
import AlbumsPage from "./pages/AlbumsPage";
import TrackListPage from "./pages/TrackListPage";

import Cover from "./components/Cover";
import { PlaybackElapsed, PlaybackFill } from "./components/PlaybackProgress";
import SyncedLyrics from "./components/SyncedLyrics";
import DesktopLyricsPublisher, { type DesktopLyricState } from "./components/DesktopLyricsPublisher";
import {
  getPlaybackPosition,
  setPlaybackPosition,
  subscribePlaybackPosition,
} from "./lib/playbackClock";
import { useAutoScan } from "./hooks/useAutoScan";
import { coverCache, deleteCoverCacheDb, getCoverCacheStats } from "./lib/coverCache";
import { useI18n, type Language } from "./i18n";
import iconA from "./assets/icons/tora_A.png";
import iconB from "./assets/icons/tora_B.png";
import iconE from "./assets/icons/tora_E.png";
import iconF from "./assets/icons/tora_F.png";
import "./App.css";

const ICON_VARIANTS = [
  { id: "E", name: "月光瓷白", desc: "默认", src: iconE },
  { id: "A", name: "黑曜石", desc: "深色", src: iconA },
  { id: "B", name: "绯红玻璃", desc: "红色", src: iconB },
  { id: "F", name: "唱片 O", desc: "音乐", src: iconF },
] as const;
type IconVariantId = (typeof ICON_VARIANTS)[number]["id"];

const WINDOW_SIZE_PRESETS = [
  { id: "small", label: "小", w: 1180, h: 760 },
  { id: "default", label: "默认", w: 1500, h: 940 },
  { id: "large", label: "大", w: 1760, h: 1040 },
  { id: "huge", label: "巨大", w: 2200, h: 1280 },
] as const;
type WindowSizeId = (typeof WINDOW_SIZE_PRESETS)[number]["id"];

type MusicTrack = {
  path: string;
  title: string;
  artist: string;
  album: string;
  album_artist: string;
  track: number;
  disc: number;
  year: number;
  genre: string;
  duration: number;
  bitrate: number;
  sample_rate: number;
  channels: number;
  format: string;
  has_cover: boolean;
  replaygain?: number;
  size: number;
  created: number;
  modified: number;
};
type Track = MusicTrack & { id: string; playable: boolean };
type MusicPlaylist = {
  id: string;
  name: string;
  paths: string[];
  createdAt: number;
  updatedAt: number;
};
type LyricLine = { t: number; text: string };
type MusicState = {
  ok: boolean;
  playing: boolean;
  paused: boolean;
  ended: boolean;
  position: number;
  duration: number;
  volume: number;
  path: string;
  error: string;
  engine?: string;
};
type Page = "home" | "songs" | "albums" | "stats" | "favorites" | "recent" | "playlist";
type Nav = { page: Page; album?: string; playlistId?: string };
type ParamEqBand = [number, number, number];
type MusicCacheStats = { count: number; totalSize: number; ageDays: number; cachePath: string };
type MusicCacheValidate = { checked: number; removed: number; remaining: number };
type DesktopLyricLayout = "default" | "single" | "locked";
const DESKTOP_LYRIC_LAYOUTS: { value: DesktopLyricLayout; label: string }[] = [
  { value: "default", label: "默认（自由拖拽）" },
  { value: "single", label: "单行（仅歌词）" },
  { value: "locked", label: "锁定（固定位置）" },
];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
type SettingsTab =
  | "appearance"
  | "lyrics"
  | "audio"
  | "playback"
  | "library"
  | "desktopLyrics"
  | "mini"
  | "advanced";

const SETTINGS_TABS: { id: SettingsTab; label: string; desc: string }[] = [
  { id: "appearance", label: "外观与显示", desc: "主题、窗口大小、应用图标与界面模块" },
  { id: "lyrics", label: "歌词", desc: "歌词偏移与显示相关选项" },
  { id: "audio", label: "音频", desc: "输出设备、ReplayGain 与均衡器" },
  { id: "playback", label: "播放", desc: "歌曲切换衔接方式" },
  { id: "library", label: "音乐库", desc: "管理音乐文件与扫描目录" },
  { id: "desktopLyrics", label: "桌面歌词", desc: "独立桌面歌词窗口" },
  { id: "mini", label: "迷你模式", desc: "独立迷你胶囊窗口" },
  { id: "advanced", label: "高级", desc: "缓存清理、窗口重置与关于" },
];

type AppDialog = {
  kind: "confirm" | "alert";
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  onConfirm?: () => void;
};

type MiniInfo = {
  title: string;
  artist: string;
  album: string;
  coverSrc: string;
  lyrics: LyricLine[];
  isFav: boolean;
  lyricOffset: number;
  theme: "light" | "dark";
  lyricFontColor?: string;
  lyricHighlightColor?: string;
  lyricFontSize?: number;
};

const MINI_DEFAULTS = {
  light: { font: "#131830", highlight: "#4d6bf5" },
  dark: { font: "#f1f1f3", highlight: "#ff5a5c" },
};
const MINI_DEFAULT_FONT_SIZE = 16;

const EQ_LABELS = ["32", "64", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
const EQ_PRESETS: { name: string; bands: number[] }[] = [
  { name: "关闭", bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: "流行", bands: [1, 2, 2, 1, -1, 0, 1, 2, 2, 1] },
  { name: "摇滚", bands: [3, 2, 1, -1, -1, 1, 2, 3, 3, 2] },
  { name: "爵士", bands: [2, 2, 1, 0, 1, 1, 1, 2, 2, 2] },
  { name: "古典", bands: [1, 1, 0, 0, 0, 0, 0, 1, 2, 2] },
  { name: "人声", bands: [-2, -2, -1, 0, 2, 3, 3, 2, 1, 0] },
  { name: "低音", bands: [5, 4, 3, 1, 0, 0, 0, 0, 0, 0] },
];
const HOME_DESIGN_W = 1128;
const HOME_DESIGN_H = 676;
const CROSSFADE_OPTIONS = [
  { label: "无缝", ms: 0 },
  { label: "2s", ms: 2000 },
  { label: "4s", ms: 4000 },
  { label: "6s", ms: 6000 },
  { label: "8s", ms: 8000 },
];
const ALBUM_SORT_OPTIONS = [
  { value: "album", label: "按专辑名" },
  { value: "artist", label: "按艺术家" },
  { value: "tracks", label: "按歌曲数" },
  { value: "year", label: "按年份" },
] as const;
type AlbumSortId = (typeof ALBUM_SORT_OPTIONS)[number]["value"];
type AlbumSizeId = "small" | "medium" | "large";

const SORT_OPTIONS = [
  { value: "default", label: "默认排序" },
  { value: "title", label: "按歌名" },
  { value: "artist", label: "按歌手" },
  { value: "album", label: "按专辑" },
  { value: "duration", label: "按时长" },
  { value: "year", label: "按年份" },
];
type SortMode = (typeof SORT_OPTIONS)[number]["value"];

function loadStoredSortMode(): SortMode {
  try {
    const saved = localStorage.getItem("senmusic.sortMode");
    if (SORT_OPTIONS.some((option) => option.value === saved)) return saved as SortMode;
  } catch {
    /* localStorage may be unavailable */
  }
  return "default";
}

function fmtTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
function formatTotal(sec: number, language: Language) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return language === "en" ? (h > 0 ? `${h} hr ${m} min` : `${m} min`) : h > 0 ? `${h} 小时 ${m} 分` : `${m} 分钟`;
}
function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}
function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = arr.slice();
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** 生成顺滑的波浪路径：正弦 + 少量二次谐波，采样 180 段 */
function makeWavePath(baseY: number, amp: number, phase: number, cycles: number): string {
  const steps = 180;
  const width = 1000;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = t * width;
    const y =
      baseY +
      amp * Math.sin(t * Math.PI * 2 * cycles + phase) +
      amp * 0.16 * Math.sin(t * Math.PI * 2 * cycles * 2 + phase * 1.6);
    d += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)} `;
  }
  return d.trim();
}
const WAVE_PATHS = [
  { d: makeWavePath(78, 30, 0.2, 1.65), cls: "w1", dur: 12000, delay: 0 },
  { d: makeWavePath(86, 24, 1.55, 1.95), cls: "w2", dur: 15000, delay: 0.3 },
  { d: makeWavePath(70, 36, 2.9, 1.45), cls: "w3", dur: 18000, delay: 0.5 },
  { d: makeWavePath(92, 20, 4.1, 2.15), cls: "w4", dur: 10500, delay: 0.21 },
];
function lrcSeconds(mm: string, ss: string, frac?: string) {
  return Number(mm) * 60 + Number(ss) + (frac ? Number(frac) / 10 ** frac.length : 0);
}
function parseLrc(raw: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const line of String(raw || "").replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const times: number[] = [];
    const re = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) times.push(lrcSeconds(m[1], m[2], m[3]));
    if (!times.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, "").trim();
    if (!text) continue;
    for (const t of times) out.push({ t, text });
  }
  out.sort((a, b) => a.t - b.t);
  const merged: LyricLine[] = [];
  for (const l of out) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.t - l.t) < 0.02 && last.text !== l.text) {
      last.text = `${last.text} / ${l.text}`;
    } else merged.push({ ...l });
  }
  return merged;
}
function mergeTranslation(base: LyricLine[], trans: LyricLine[]): LyricLine[] {
  if (!base.length || !trans.length) return base;
  return base.map((l) => {
    let best: LyricLine | null = null;
    let diff = 0.35;
    for (const t of trans) {
      const d = Math.abs(t.t - l.t);
      if (d < diff) {
        diff = d;
        best = t;
      }
    }
    return best && best.text !== l.text
      ? { t: l.t, text: `${l.text} / ${best.text}` }
      : l;
  });
}
export default function App() {
  const { t: tr, language } = useI18n();
  const fmtTotal = (sec: number) => formatTotal(sec, language);
  const [entries, setEntries] = useState<string[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanVer, setScanVer] = useState(0);
  const [scanError, setScanError] = useState("");
  const { autoScan, setAutoScan, scanFrequency, setScanFrequency } = useAutoScan(
    entries.length,
    loading,
    () => setScanVer((v) => v + 1),
  );

  const [favorites, setFavorites] = useState<string[]>([]);
  const [playCounts, setPlayCounts] = useState<Record<string, number>>({});
  const [recentPaths, setRecentPaths] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);

  const [navs, setNavs] = useState<Nav[]>([{ page: "home" }]);
  const [navI, setNavI] = useState(0);
  const nav = navs[navI] || { page: "home" };

  const [query, setQuery] = useState("");
  const [dayKey, setDayKey] = useState(() => todayKey());
  const [sortMode, setSortMode] = useState<SortMode>(loadStoredSortMode);
  const [sortOpen, setSortOpen] = useState(false);
  const [albumSort, setAlbumSort] = useState<AlbumSortId>(() => {
    try {
      const v = localStorage.getItem("senmusic.albumSort");
      return v === "artist" || v === "tracks" || v === "year" ? v : "album";
    } catch {
      return "album";
    }
  });
  const [albumSortOpen, setAlbumSortOpen] = useState(false);
  const [albumQuery, setAlbumQuery] = useState("");
  const [albumSize, setAlbumSize] = useState<AlbumSizeId>(() => {
    try {
      const v = localStorage.getItem("senmusic.albumSize");
      return v === "small" || v === "large" ? v : "medium";
    } catch {
      return "medium";
    }
  });
  useEffect(() => {
    const timer = window.setInterval(() => {
      const k = todayKey();
      setDayKey((prev) => (prev === k ? prev : k));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("senmusic.sortMode", sortMode);
    } catch {
      /* ignore */
    }
  }, [sortMode]);

  // 首页整体等比例缩放：始终以 1128×676 设计稿铺满可用区域，小窗口不再裁切/隐藏波浪/减卡片
  useEffect(() => {
    if (nav.page !== "home") return;
    const el = contentScrollRef.current;
    if (!el) return;
    const compute = () => {
      const availW = Math.max(320, el.clientWidth - 60);
      const availH = Math.max(240, el.clientHeight - 22);
      const s = Math.min(availW / HOME_DESIGN_W, availH / HOME_DESIGN_H, 1.5);
      setHomeScale(Number(Math.max(0.35, s).toFixed(4)));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    window.addEventListener("resize", compute);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", compute);
    };
  }, [nav.page]);

  // 专辑排序下拉：点击外部或按 Esc 关闭
  useEffect(() => {
    if (!albumSortOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!albumSortWrapRef.current?.contains(e.target as Node)) setAlbumSortOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAlbumSortOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [albumSortOpen]);

  // 排序下拉：点击外部或按 Esc 关闭
  useEffect(() => {
    if (!sortOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!sortWrapRef.current?.contains(e.target as Node)) setSortOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [sortOpen]);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      return localStorage.getItem("senmusic.theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });
  const [iconVariant, setIconVariant] = useState<IconVariantId>(() => {
    try {
      const v = localStorage.getItem("senmusic.iconVariant");
      if (v === "A" || v === "B" || v === "E" || v === "F") return v;
    } catch {
      /* ignore */
    }
    return "E";
  });
  const currentIcon =
    ICON_VARIANTS.find((v) => v.id === iconVariant) || ICON_VARIANTS[0];

  const [queue, setQueue] = useState<string[]>([]);
  const [currentId, setCurrentId] = useState("");
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [duration, setDuration] = useState(0);
  const [seekVal, setSeekVal] = useState<number | null>(null);
  const [volume, setVolume] = useState(0.8);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<"off" | "all" | "one">("off");
  const [crossfadeMs, setCrossfadeMs] = useState(0);
  const [audioErr, setAudioErr] = useState("");
  const [audioEngine, setAudioEngine] = useState("");

  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [lyricOffset, setLyricOffset] = useState(0);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineMsg, setOnlineMsg] = useState("");

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  const [autoPlay, setAutoPlay] = useState(false);
  const [rememberPosition, setRememberPosition] = useState(true);
  const [wasapiEngine, setWasapiEngine] = useState(false);
  const [gapless, setGapless] = useState(true);
  const [eqEnabled, setEqEnabled] = useState(true);
  const [eqPanelOpen, setEqPanelOpen] = useState(false);
  const [paramEqOpen, setParamEqOpen] = useState(false);
  const [paramEqBands, setParamEqBands] = useState<ParamEqBand[]>([
    [80, 0, 0.8],
    [1000, 0, 1],
    [12000, 0, 0.8],
  ]);
  const [lyricsDir, setLyricsDir] = useState(() => {
    try {
      return localStorage.getItem("senmusic.lyricsDir") || "";
    } catch {
      return "";
    }
  });
  const [cacheStats, setCacheStats] = useState<MusicCacheStats>({
    count: 0,
    totalSize: 0,
    ageDays: 0,
    cachePath: "",
  });
  const [coverStats, setCoverStats] = useState<{ count: number; bytes: number }>({ count: 0, bytes: 0 });
  const [fsPickerPurpose, setFsPickerPurpose] = useState<"library" | "lyrics">("library");
  const [hardwareAcceleration, setHardwareAcceleration] = useState(true);
  const [hardwareAccelLoaded, setHardwareAccelLoaded] = useState(false);
  const [hardwareAccelChanged, setHardwareAccelChanged] = useState(false);
  const [dataDirPath, setDataDirPath] = useState("");
  const [closeAction, setCloseAction] = useState<"ask" | "tray" | "quit">("ask");
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [closeRemember, setCloseRemember] = useState(false);
  const [desktopLyricLayout, setDesktopLyricLayout] = useState<DesktopLyricLayout>(() => {
    try {
      const v = localStorage.getItem("senmusic.desktopLyricLayout");
      return v === "single" || v === "locked" ? v : "default";
    } catch {
      return "default";
    }
  });
  const [desktopLyricHighlight, setDesktopLyricHighlight] = useState(() => {
    try {
      const v = localStorage.getItem("senmusic.desktopLyricHighlight") || "";
      return HEX_COLOR_RE.test(v) ? v : "#64b5f6";
    } catch {
      return "#64b5f6";
    }
  });
  const [desktopLyricFontColor, setDesktopLyricFontColor] = useState(() => {
    try {
      const v = localStorage.getItem("senmusic.desktopLyricFontColor") || "";
      return HEX_COLOR_RE.test(v) ? v : "#ffffff";
    } catch {
      return "#ffffff";
    }
  });
  const [desktopLyricOpacity, setDesktopLyricOpacity] = useState(() => {
    try {
      const n = Number(localStorage.getItem("senmusic.desktopLyricOpacity"));
      return Number.isFinite(n) && n >= 20 && n <= 100 ? n : 90;
    } catch {
      return 90;
    }
  });
  const [desktopLyricFontSize, setDesktopLyricFontSize] = useState(() => {
    try {
      const n = Number(localStorage.getItem("senmusic.desktopLyricFontSize"));
      return Number.isFinite(n) && n >= 18 && n <= 96 ? n : 32;
    } catch {
      return 32;
    }
  });
  const [statsEnabled, setStatsEnabled] = useState(() => {
    try {
      return localStorage.getItem("senmusic.statsEnabled") !== "0";
    } catch {
      return true;
    }
  });
  const [recentEnabled, setRecentEnabled] = useState(() => {
    try {
      return localStorage.getItem("senmusic.recentEnabled") !== "0";
    } catch {
      return true;
    }
  });
  const [desktopLyricsEnabled, setDesktopLyricsEnabled] = useState(() => {
    try {
      return localStorage.getItem("senmusic.desktopLyricsEnabled") !== "0";
    } catch {
      return true;
    }
  });
  const [appDialog, setAppDialog] = useState<AppDialog | null>(null);
  const [immersiveOpen, setImmersiveOpen] = useState(false);
  const [immFullscreen, setImmFullscreen] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [folderRoots, setFolderRoots] = useState<{ name: string; path: string; kind: string }[]>([]);
  const [folderPath, setFolderPath] = useState("");
  const [folderDraft, setFolderDraft] = useState("");
  const [folderParent, setFolderParent] = useState<string | null>(null);
  const [folderDirs, setFolderDirs] = useState<{ name: string; path: string }[]>([]);
  const [folderLoading, setFolderLoading] = useState(false);
  const [folderError, setFolderError] = useState("");
  const [folderNewName, setFolderNewName] = useState("");
  const [folderCreating, setFolderCreating] = useState(false);
  const [fsPickerMode, setFsPickerMode] = useState<"folder" | "files">("folder");
  const [pickerFileItems, setPickerFileItems] = useState<
    { name: string; path: string; size: number }[]
  >([]);
  const [selectedFilePaths, setSelectedFilePaths] = useState<Set<string>>(new Set());
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePaths, setDeletePaths] = useState<string[]>([]);
  const [deleteSource, setDeleteSource] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [windowSize, setWindowSize] = useState<WindowSizeId>(() => {
    try {
      const v = localStorage.getItem("senmusic.windowSize");
      return v === "small" || v === "large" || v === "huge" ? v : "default";
    } catch {
      return "default";
    }
  });
  const [queueOpen, setQueueOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [miniModeOpen, setMiniModeOpen] = useState(false);
  const [miniFontColorLight, setMiniFontColorLight] = useState(() => {
    try {
      const v = localStorage.getItem("senmusic.miniFontColorLight") || "";
      return HEX_COLOR_RE.test(v) ? v : MINI_DEFAULTS.light.font;
    } catch {
      return MINI_DEFAULTS.light.font;
    }
  });
  const [miniHighlightColorLight, setMiniHighlightColorLight] = useState(() => {
    try {
      const v = localStorage.getItem("senmusic.miniHighlightColorLight") || "";
      return HEX_COLOR_RE.test(v) ? v : MINI_DEFAULTS.light.highlight;
    } catch {
      return MINI_DEFAULTS.light.highlight;
    }
  });
  const [miniFontColorDark, setMiniFontColorDark] = useState(() => {
    try {
      const v = localStorage.getItem("senmusic.miniFontColorDark") || "";
      return HEX_COLOR_RE.test(v) ? v : MINI_DEFAULTS.dark.font;
    } catch {
      return MINI_DEFAULTS.dark.font;
    }
  });
  const [miniHighlightColorDark, setMiniHighlightColorDark] = useState(() => {
    try {
      const v = localStorage.getItem("senmusic.miniHighlightColorDark") || "";
      return HEX_COLOR_RE.test(v) ? v : MINI_DEFAULTS.dark.highlight;
    } catch {
      return MINI_DEFAULTS.dark.highlight;
    }
  });
  const [miniFontSize, setMiniFontSize] = useState(() => {
    try {
      const n = Number(localStorage.getItem("senmusic.miniFontSize"));
      return Number.isFinite(n) && n >= 11 && n <= 28 ? n : MINI_DEFAULT_FONT_SIZE;
    } catch {
      return MINI_DEFAULT_FONT_SIZE;
    }
  });
  const [desktopLyricsOpen, setDesktopLyricsOpen] = useState(false);
  const [eqBands, setEqBands] = useState<number[]>(Array(10).fill(0));
  const [eqPreamp, setEqPreamp] = useState(0);
  const [replayGainOn, setReplayGainOn] = useState(true);
  const [deviceName, setDeviceName] = useState("");
  const [devices, setDevices] = useState<string[]>([]);

  const [selectMode, setSelectMode] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [pickerPaths, setPickerPaths] = useState<string[] | null>(null);
  const [plNewName, setPlNewName] = useState("");
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [renamingPlaylist, setRenamingPlaylist] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [queueDragId, setQueueDragId] = useState("");

  const prefsReadyRef = useRef(false);
  const autoPlayCheckedRef = useRef(false);
  const lastSessionRef = useRef<{ currentId: string; queue: string[]; position: number }>({
    currentId: "",
    queue: [],
    position: 0,
  });
  const resumeIdRef = useRef("");
  const resumePosRef = useRef(0);
  const sortWrapRef = useRef<HTMLDivElement | null>(null);
  const albumSortWrapRef = useRef<HTMLDivElement | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const [homeScale, setHomeScale] = useState(1);
  const [prefsReady, setPrefsReady] = useState(false);
  const tracksRef = useRef<Track[]>([]);
  const queueRef = useRef<string[]>([]);
  const currentIdRef = useRef("");
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeatMode);
  const positionRef = useRef(0);
  const lastVolumeRef = useRef(0.8);
  const lastPosRef = useRef(0);
  const lastDurRef = useRef(0);
  const endedRef = useRef(false);
  const shuffleHistoryRef = useRef<string[]>([]);
  const expectedPathRef = useRef<{ path: string; at: number }>({ path: "", at: 0 });
  const plannedNextRef = useRef<{ key: string; nextId: string | null; path: string | null; fade: number }>({
    key: "",
    nextId: null,
    path: null,
    fade: -1,
  });
  const mediaKeyRef = useRef<(a: string) => void>(() => {});
  const togglePlayRef = useRef<() => void>(() => {});
  const miniCommandRef = useRef<(a: string) => void>(() => {});
  const lyricCmdRef = useRef<(a: string) => void>(() => {});
  const endedHandlerRef = useRef<() => void>(() => {});
  const bumpPlayRef = useRef<(path: string) => void>(() => {});
  const recordRecentRef = useRef<(path: string) => void>(() => {});
  const playTrackRef = useRef<(id: string, list?: string[], pushHistory?: boolean) => void>(() => {});
  const waveRefs = useRef<(SVGPathElement | null)[]>([]);
  const wavePlayingRef = useRef(false);
  const activeLyricReqRef = useRef(0);
  const addFilesRef = useRef<() => void>(() => {});
  const addFolderRef = useRef<() => void>(() => {});
  const desktopLyricsStateRef = useRef<DesktopLyricState | null>(null);
  const homePlayedSessionRef = useRef(false);
  const hiddenPathsRef = useRef<Set<string>>(
    (() => {
      try {
        const arr = JSON.parse(localStorage.getItem("senmusic.hiddenPaths") || "[]");
        return new Set<string>(Array.isArray(arr) ? arr.filter((x: any) => typeof x === "string") : []);
      } catch {
        return new Set<string>();
      }
    })(),
  );
  const [hiddenCount, setHiddenCount] = useState(hiddenPathsRef.current.size);

  // 高频率的播放位置写入独立时钟，同时维持供命令/媒体键读取的最新 ref。
  const publishPosition = useCallback((value: number) => {
    const next = Number.isFinite(value) ? Math.max(0, value) : 0;
    positionRef.current = next;
    setPlaybackPosition(next);
  }, []);

  tracksRef.current = tracks;
  queueRef.current = queue;
  currentIdRef.current = currentId;
  shuffleRef.current = shuffle;
  repeatRef.current = repeatMode;
  wavePlayingRef.current = playing && !paused;

  // 波浪流光：requestAnimationFrame 逐帧驱动（相位累加，高刷新率下平滑）
  useEffect(() => {
    const speeds = WAVE_PATHS.map((w) => w.dur);
    const phases = WAVE_PATHS.map((w) => w.delay);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const mul = wavePlayingRef.current ? 0.58 : 1;
      for (let i = 0; i < WAVE_PATHS.length; i++) {
        const el = waveRefs.current[i];
        if (!el) continue;
        phases[i] = (phases[i] + (dt / speeds[i]) * mul) % 1;
        el.style.setProperty(
          "stroke-dashoffset",
          (-(phases[i] * 840)).toFixed(2),
          "important",
        );
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---------- library entries & scan ----------
  useEffect(() => {
    invoke<string[]>("music_library_get")
      .then((list) => setEntries(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  const saveEntries = (next: string[]) => {
    setEntries(next);
    invoke("music_library_set", { entries: next }).catch(() => {});
  };

  const addEntries = (paths: string[]) => {
    if (!paths.length) return;
    setEntries((prev) => {
      const next = Array.from(new Set([...prev, ...paths.filter(Boolean)]));
      invoke("music_library_set", { entries: next }).catch(() => {});
      return next;
    });
  };
  const addMusicFiles = () => {
    openFsPicker("files");
  };
  const loadFolder = async (target: string) => {
    setFolderLoading(true);
    setFolderError("");
    try {
      const res = await invoke<{
        path: string;
        parent: string | null;
        dirs: { name: string; path: string }[];
        files?: { name: string; path: string; size: number }[];
      }>("music_fs_list", { path: target || "" });
      setFolderPath(res.path);
      setFolderDraft(res.path);
      setFolderParent(res.parent);
      setFolderDirs(Array.isArray(res.dirs) ? res.dirs : []);
      setPickerFileItems(Array.isArray(res.files) ? res.files : []);
      setSelectedFilePaths(new Set());
      try {
        localStorage.setItem("senmusic.folderPickerLast", res.path);
      } catch {
        /* ignore */
      }
    } catch (e) {
      setFolderError(String(e || tr("无法打开文件夹")));
    } finally {
      setFolderLoading(false);
    }
  };

  const openFsPicker = (mode: "folder" | "files", purpose: "library" | "lyrics" = "library") => {
    setFsPickerMode(mode);
    setFsPickerPurpose(purpose);
    setFolderPickerOpen(true);
    setFolderError("");
    setFolderNewName("");
    setSelectedFilePaths(new Set());
    setPickerFileItems([]);
    (async () => {
      let roots = folderRoots;
      if (!roots.length) {
        try {
          const r = await invoke<{ name: string; path: string; kind: string }[]>("music_fs_roots");
          roots = Array.isArray(r) ? r : [];
          setFolderRoots(roots);
        } catch {
          roots = [];
        }
      }
      let start = "";
      try {
        start = localStorage.getItem("senmusic.folderPickerLast") || "";
      } catch {
        /* ignore */
      }
      if (!start) {
        start =
          roots.find((r) => r.kind === "music")?.path ||
          roots.find((r) => r.kind === "home")?.path ||
          roots.find((r) => r.kind === "drive")?.path ||
          "";
      }
      await loadFolder(start);
    })();
  };

  const createFolderHere = async () => {
    const name = folderNewName.trim();
    if (!name || folderCreating || !folderPath) return;
    setFolderCreating(true);
    setFolderError("");
    try {
      await invoke<string>("music_fs_mkdir", { parent: folderPath, name });
      setFolderNewName("");
      await loadFolder(folderPath);
    } catch (e) {
      setFolderError(String(e || tr("新建文件夹失败")));
    } finally {
      setFolderCreating(false);
    }
  };

  const confirmFolderPicker = () => {
    if (fsPickerMode === "folder" && fsPickerPurpose === "lyrics") {
      if (!folderPath) return;
      setLyricsDir(folderPath);
      setFolderPickerOpen(false);
      return;
    }
    if (fsPickerMode === "folder") {
      if (!folderPath) return;
      addEntries([folderPath]);
    } else {
      const paths = Array.from(selectedFilePaths);
      if (!paths.length) return;
      addEntries(paths);
    }
    setFolderPickerOpen(false);
  };

  const toggleSelectedFile = (path: string) => {
    setSelectedFilePaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const fmtFileSize = (n: number) => {
    if (!n) return "";
    if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(n / 1024))} KB`;
  };

  const renderFolderRootIcon = (kind: string) => {
    if (kind === "home") return <Home size={15} />;
    if (kind === "desktop") return <Monitor size={15} />;
    if (kind === "downloads") return <Download size={15} />;
    if (kind === "documents") return <FileText size={15} />;
    if (kind === "music") return <Music2 size={16} />;
    return <HardDrive size={15} />;
  };

  const addMusicFolder = () => {
    openFsPicker("folder");
  };
  addFilesRef.current = addMusicFiles;
  addFolderRef.current = addMusicFolder;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        if (e.shiftKey) addFolderRef.current();
        else addFilesRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let stop = false;
    if (!entries.length) {
      setTracks([]);
      setLoading(false);
      setScanError("");
      return;
    }
    setLoading(true);
    setScanError("");
    (async () => {
      try {
        const files = await invoke<string[]>("music_collect_files", { entries });
        const scanned = await invoke<MusicTrack[]>("music_scan_files", { files });
        if (stop) return;
        try {
          localStorage.setItem("senmusic.lastAutoScan", String(Date.now()));
        } catch {
          /* ignore */
        }
        const hidden = hiddenPathsRef.current;
        setTracks(
          (scanned || [])
            .filter((t) => !hidden.has(t.path))
            .map((t) => ({
              ...t,
              id: t.path,
              playable: true,
              genre: (t.genre || "").trim(),
            })),
        );
      } catch (e) {
        if (!stop) {
          setScanError(String(e || tr("扫描音乐失败")));
          setTracks([]);
        }
      } finally {
        if (!stop) setLoading(false);
      }
    })();
    return () => {
      stop = true;
    };
  }, [entries, scanVer]);

  // ---------- persisted store loads ----------
  useEffect(() => {
    let stop = false;
    loadMusicFavorites().then((v) => !stop && setFavorites(v)).catch(() => {});
    loadMusicPlayCounts().then((v) => !stop && setPlayCounts(v)).catch(() => {});
    loadMusicRecent().then((v) => !stop && setRecentPaths(v)).catch(() => {});
    loadMusicPlaylists().then((v) => !stop && setPlaylists(v)).catch(() => {});
    loadMusicPrefs()
      .then((p) => {
        if (stop) return;
        const remember = typeof p.rememberPosition === "boolean" ? p.rememberPosition : true;
        const savedQueue = Array.isArray(p.queue)
          ? p.queue.filter((x: any) => typeof x === "string")
          : [];
        const savedCurrent = typeof p.currentId === "string" ? p.currentId : "";
        const savedPos =
          typeof p.position === "number" && Number.isFinite(p.position)
            ? Math.max(0, p.position)
            : 0;
        setAutoPlay(p.autoPlay === true);
        setRememberPosition(remember);
        if (typeof p.wasapiEngine === "boolean") setWasapiEngine(p.wasapiEngine);
        if (typeof p.gapless === "boolean") setGapless(p.gapless);
        if (typeof p.eqEnabled === "boolean") setEqEnabled(p.eqEnabled);
        if (Array.isArray(p.paramEqBands)) {
          const safe = p.paramEqBands.filter(
            (b: any) =>
              Array.isArray(b) &&
              b.length === 3 &&
              b.every((n: any) => typeof n === "number" && Number.isFinite(n)),
          );
          if (safe.length) {
            setParamEqBands(
              safe.slice(0, 3).map((b: any) => [
                Math.max(20, Math.min(20000, b[0])),
                Math.max(-12, Math.min(12, b[1])),
                Math.max(0.1, Math.min(20, b[2])),
              ]) as ParamEqBand[],
            );
          }
        }
        lastSessionRef.current = {
          currentId: savedCurrent,
          queue: savedQueue,
          position: savedPos,
        };
        if (remember) {
          if (savedQueue.length) setQueue(savedQueue);
          if (savedCurrent) {
            setCurrentId(savedCurrent);
            resumeIdRef.current = savedCurrent;
            resumePosRef.current = savedPos;
            if (savedPos > 0) publishPosition(savedPos);
          }
        }
        if (typeof p.shuffle === "boolean") setShuffle(p.shuffle);
        if (p.repeatMode === "all" || p.repeatMode === "one" || p.repeatMode === "off") {
          setRepeatMode(p.repeatMode);
        }
        if (typeof p.crossfadeMs === "number") setCrossfadeMs(p.crossfadeMs);
        if (typeof p.volume === "number") {
          const v = Math.max(0, Math.min(1.5, p.volume));
          setVolume(v);
          invoke("music_set_volume", { volume: v }).catch(() => {});
        }
        if (Array.isArray(p.eqBands)) {
          const arr = p.eqBands
            .filter((n: any) => typeof n === "number" && Number.isFinite(n))
            .map((n: number) => Math.max(-12, Math.min(12, n)));
          if (arr.length === 10) setEqBands(arr);
          else if (arr.length === 5) {
            const ten = Array(10).fill(0);
            [1, 3, 5, 7, 9].forEach((idx, i) => (ten[idx] = arr[i]));
            setEqBands(ten);
          }
        }
        if (typeof p.eqPreamp === "number") setEqPreamp(Math.max(-12, Math.min(6, p.eqPreamp)));
        if (typeof p.replayGain === "boolean") setReplayGainOn(p.replayGain);
        if (typeof p.deviceName === "string") setDeviceName(p.deviceName);
        if (typeof p.lyricOffset === "number") setLyricOffset(Math.max(-15, Math.min(15, p.lyricOffset)));
        if (p.desktopLyrics === true) setDesktopLyricsOpen(true);
      })
      .catch(() => {})
      .finally(() => {
        prefsReadyRef.current = true;
        if (!stop) setPrefsReady(true);
      });
    return () => {
      stop = true;
    };
  }, []);

  useEffect(() => {
    if (!prefsReady || !prefsReadyRef.current) return;
    saveMusicPrefs({
      queue,
      currentId,
      shuffle,
      repeatMode,
      crossfadeMs,
      volume,
      eqBands,
      eqPreamp,
      replayGain: replayGainOn,
      deviceName,
      lyricOffset,
      desktopLyrics: desktopLyricsOpen,
      autoPlay,
      rememberPosition,
      position: rememberPosition && currentId ? positionRef.current : 0,
      wasapiEngine,
      gapless,
      eqEnabled,
      paramEqBands,
    });
  }, [
    prefsReady,
    queue,
    currentId,
    shuffle,
    repeatMode,
    crossfadeMs,
    volume,
    eqBands,
    eqPreamp,
    replayGainOn,
    deviceName,
    lyricOffset,
    desktopLyricsOpen,
    autoPlay,
    rememberPosition,
    wasapiEngine,
    gapless,
    eqEnabled,
    paramEqBands,
  ]);

  // 播放中每跨过一个两秒区间就保存位置；只改写 position 字段，避免覆盖其他偏好。
  useEffect(() => {
    if (!prefsReady || !rememberPosition) return;
    let lastBucket = -1;
    const persist = () => {
      if (!currentIdRef.current) return;
      const bucket = Math.floor(positionRef.current / 2);
      if (bucket === lastBucket) return;
      lastBucket = bucket;
      saveMusicPosition(positionRef.current);
    };
    const unsubscribe = subscribePlaybackPosition(persist);
    const onPageHide = () => {
      if (currentIdRef.current) saveMusicPosition(positionRef.current);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", onPageHide);
      if (currentIdRef.current) saveMusicPosition(positionRef.current);
    };
  }, [prefsReady, rememberPosition]);

  useEffect(() => {
    const bands = eqEnabled ? [...eqBands, eqPreamp] : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    invoke("music_set_eq", { bands }).catch(() => {});
  }, [eqBands, eqPreamp, eqEnabled]);

  // 切换 WASAPI 低延迟引擎（重建音频输出流并保持当前播放）
  useEffect(() => {
    if (!prefsReady) return;
    invoke("music_set_engine", { wasapi: wasapiEngine }).catch((e) => setAudioErr(String(e)));
  }, [prefsReady, wasapiEngine]);

  // 参量均衡器仅 WASAPI 引擎启用时生效
  useEffect(() => {
    if (!prefsReady) return;
    const bands = wasapiEngine
      ? paramEqBands.map((b) => [b[0], b[1], b[2]])
      : [];
    invoke("music_set_param_eq", { bands }).catch(() => {});
  }, [prefsReady, wasapiEngine, paramEqBands]);

  useEffect(() => {
    if (!prefsReady || !prefsReadyRef.current) return;
    invoke("music_set_device", { name: deviceName || null }).catch(() => {});
  }, [deviceName, prefsReady]);

  useEffect(() => {
    if (!settingsOpen || settingsTab !== "advanced") return;
    let stop = false;
    invoke<{ hardwareAcceleration?: boolean; closeAction?: string }>("advanced_get_settings")
      .then((s) => {
        if (stop) return;
        setHardwareAcceleration(s.hardwareAcceleration !== false);
        if (s.closeAction === "ask" || s.closeAction === "tray" || s.closeAction === "quit") {
          setCloseAction(s.closeAction);
        }
        setHardwareAccelChanged(false);
        setHardwareAccelLoaded(true);
      })
      .catch(() => {
        if (!stop) setHardwareAccelLoaded(true);
      });
    invoke<string>("app_data_dir_path")
      .then((p) => {
        if (!stop) setDataDirPath(p || "");
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [settingsOpen, settingsTab]);

  useEffect(() => {
    if (!settingsOpen || settingsTab !== "library") return;
    let stop = false;
    (async () => {
      try {
        const s = await invoke<MusicCacheStats>("music_cache_stats");
        if (!stop) setCacheStats(s);
      } catch {
        /* ignore */
      }
      try {
        const cs = await getCoverCacheStats();
        if (!stop) setCoverStats(cs);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      stop = true;
    };
  }, [settingsOpen, settingsTab, scanVer]);


  useEffect(() => {
    try {
      if (lyricsDir) localStorage.setItem("senmusic.lyricsDir", lyricsDir);
      else localStorage.removeItem("senmusic.lyricsDir");
    } catch {
      /* ignore */
    }
    if (!prefsReady) return;
    invoke("music_set_lyrics_dir", { dir: lyricsDir || null }).catch(() => {});
  }, [lyricsDir, prefsReady]);

  useEffect(() => {
    invoke<string[]>("music_list_devices")
      .then((list) => setDevices(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!deviceName) return;
    const timer = window.setInterval(async () => {
      try {
        const list = await invoke<string[]>("music_list_devices");
        setDevices(list);
        if (!list.includes(deviceName)) {
          setDeviceName("");
          invoke("music_set_device", { name: null }).catch(() => {});
        }
      } catch {
        /* ignore */
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [deviceName]);

  // current track computed
  const trackById = useMemo(() => {
    const m = new Map<string, Track>();
    for (const t of tracks) m.set(t.id, t);
    return m;
  }, [tracks]);
  const currentTrack = currentId ? trackById.get(currentId) : undefined;
  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const isCurrentFav = !!(currentTrack && favSet.has(currentTrack.path));

  useEffect(() => {
    const g = replayGainOn ? Number(currentTrack?.replaygain || 0) : 0;
    invoke("music_set_gain_db", { gainDb: g }).catch(() => {});
  }, [replayGainOn, currentTrack?.id, currentTrack?.replaygain]);

  const toggleFavPath = (path: string) => {
    if (!path) return;
    setFavorites((prev) => {
      const next = prev.includes(path) ? prev.filter((p) => p !== path) : [path, ...prev];
      saveMusicFavorites(next);
      return next;
    });
  };
  const bumpPlay = (path: string) => {
    if (!path) return;
    setPlayCounts((prev) => {
      const next = { ...prev, [path]: (prev[path] || 0) + 1 };
      saveMusicPlayCounts(next);
      return next;
    });
  };
  const recordRecent = (path: string) => {
    if (!path) return;
    setRecentPaths((prev) => {
      const next = [path, ...prev.filter((p) => p !== path)].slice(0, 200);
      saveMusicRecent(next);
      return next;
    });
  };
  bumpPlayRef.current = bumpPlay;
  recordRecentRef.current = recordRecent;

  const clearRecentHistory = () => {
    if (!recentPaths.length) return;
    setAppDialog({
      kind: "confirm",
      title: tr("清空最近播放"),
      message: tr("确定清空最近播放历史吗？此操作不可恢复。"),
      confirmText: tr("清空历史"),
      cancelText: tr("取消"),
      danger: true,
      onConfirm: () => {
        setRecentPaths([]);
        saveMusicRecent([]);
        setSelectedPaths(new Set());
        setAppDialog(null);
      },
    });
  };

  const setBooleanPref = useCallback(
    (key: string, value: boolean, setter: (v: boolean) => void) => {
      setter(value);
      try {
        localStorage.setItem(key, value ? "1" : "0");
      } catch {
        /* ignore */
      }
    },
    [],
  );

  useEffect(() => {
    if (!desktopLyricsEnabled && desktopLyricsOpen) setDesktopLyricsOpen(false);
  }, [desktopLyricsEnabled, desktopLyricsOpen]);

  const persistHiddenPaths = () => {
    try {
      localStorage.setItem("senmusic.hiddenPaths", JSON.stringify(Array.from(hiddenPathsRef.current)));
    } catch {
      /* ignore */
    }
    setHiddenCount(hiddenPathsRef.current.size);
  };

  const removePathsFromLibrary = (paths: string[]) => {
    if (!paths.length) return;
    const set = new Set(paths);
    for (const p of paths) hiddenPathsRef.current.add(p);
    persistHiddenPaths();
    setTracks((prev) => prev.filter((t) => !set.has(t.path)));
    setFavorites((prev) => {
      const next = prev.filter((p) => !set.has(p));
      saveMusicFavorites(next);
      return next;
    });
    setRecentPaths((prev) => {
      const next = prev.filter((p) => !set.has(p));
      saveMusicRecent(next);
      return next;
    });
    setPlayCounts((prev) => {
      const next = { ...prev };
      for (const p of paths) delete next[p];
      saveMusicPlayCounts(next);
      return next;
    });
    setPlaylists((prev) => {
      const next = prev.map((pl) =>
        pl.paths.some((p) => set.has(p))
          ? { ...pl, paths: pl.paths.filter((p) => !set.has(p)), updatedAt: Date.now() }
          : pl,
      );
      saveMusicPlaylists(next);
      return next;
    });
    setQueue((prev) => prev.filter((id) => !set.has(id)));
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      for (const p of paths) next.delete(p);
      return next;
    });
  };

  const confirmDeleteTracks = async () => {
    if (!deleteDialogOpen || !deletePaths.length || deleting) return;
    setDeleting(true);
    const targets = deletePaths.slice();
    const set = new Set(targets);
    // 如果要删除的是当前播放曲目，先停止播放释放文件占用
    if (currentIdRef.current && set.has(currentIdRef.current)) {
      try {
        await invoke("music_stop");
      } catch {
        /* ignore */
      }
      setPlaying(false);
      setPaused(false);
      setCurrentId("");
      publishPosition(0);
      endedRef.current = false;
      await new Promise((r) => setTimeout(r, 260));
    }
    let finalTargets = targets;
    let failed: { path: string; error: string }[] = [];
    if (deleteSource) {
      try {
        const res = await invoke<{ deleted: string[]; failed: { path: string; error: string }[] }>(
          "music_delete_files",
          { paths: targets },
        );
        const ok = new Set(res.deleted || []);
        finalTargets = targets.filter((p) => ok.has(p));
        failed = res.failed || [];
      } catch (e) {
        finalTargets = [];
        failed = targets.map((p) => ({ path: p, error: String(e) }));
      }
    }
    if (finalTargets.length) removePathsFromLibrary(finalTargets);
    setDeleteDialogOpen(false);
    setDeleteSource(false);
    setDeleting(false);
    if (failed.length) {
      setAppDialog({
        kind: "alert",
        title: tr("文件删除失败"),
        message:
          tr("以下文件删除失败：") + "\n" +
          failed.map((f) => `${f.path}\n${f.error}`).join("\n\n"),
        confirmText: tr("知道了"),
      });
    }
  };

  const persistPlaylists = (next: MusicPlaylist[]) => {
    setPlaylists(next);
    saveMusicPlaylists(next);
  };
  const createPlaylist = (name: string, addPath?: string | string[]) => {
    const paths = Array.isArray(addPath)
      ? Array.from(new Set(addPath.filter(Boolean)))
      : addPath
        ? [addPath]
        : [];
    const pl: MusicPlaylist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: name.trim() || tr("未命名歌单"),
      paths,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    persistPlaylists([pl, ...playlists]);
    return pl.id;
  };
  const addPathsToPlaylist = (plId: string, paths: string[]) => {
    const add = paths.filter(Boolean);
    if (!add.length) return;
    persistPlaylists(
      playlists.map((p) => {
        if (p.id !== plId) return p;
        const missing = add.filter((x) => !p.paths.includes(x));
        if (!missing.length) return p;
        return { ...p, paths: [...p.paths, ...missing], updatedAt: Date.now() };
      }),
    );
  };
  const removeFromPlaylist = (plId: string, path: string) => {
    persistPlaylists(
      playlists.map((p) =>
        p.id === plId
          ? { ...p, paths: p.paths.filter((x) => x !== path), updatedAt: Date.now() }
          : p,
      ),
    );
  };
  const deletePlaylist = (plId: string) => {
    persistPlaylists(playlists.filter((p) => p.id !== plId));
    if (nav.page === "playlist" && nav.playlistId === plId) go({ page: "songs" });
  };
  const renamePlaylist = (plId: string, name: string) => {
    const nm = name.trim();
    if (!nm) return;
    persistPlaylists(
      playlists.map((p) =>
        p.id === plId ? { ...p, name: nm, updatedAt: Date.now() } : p,
      ),
    );
    setRenamingPlaylist(null);
  };

  // navigation
  const go = (n: Nav) => {
    const next = navs.slice(0, navI + 1);
    next.push(n);
    setNavs(next);
    setNavI(next.length - 1);
    setQuery("");
    setSelectMode(false);
    setSelectedPaths(new Set());
  };
  const goBack = () => setNavI((i) => Math.max(0, i - 1));
  const goForward = () => setNavI((i) => Math.min(navs.length - 1, i + 1));

  // ---------- derived lists ----------
  const q = query.trim().toLowerCase();
  const matchesQuery = (t: Track) =>
    !q || [t.title, t.artist, t.album, t.album_artist, t.genre].join(" ").toLowerCase().includes(q);

  const sortTracks = (list: Track[]) => {
    const arr = list.slice();
    const cmp = (a: Track, b: Track) => (a.title || "").localeCompare(b.title || "", "zh");
    switch (sortMode) {
      case "title":
        return arr.sort(cmp);
      case "artist":
        return arr.sort(
          (a, b) =>
            (a.artist || "").localeCompare(b.artist || "", "zh") || cmp(a, b),
        );
      case "album":
        return arr.sort(
          (a, b) => (a.album || "").localeCompare(b.album || "", "zh") || cmp(a, b),
        );
      case "duration":
        return arr.sort((a, b) => b.duration - a.duration);
      case "year":
        return arr.sort((a, b) => b.year - a.year || cmp(a, b));
      default:
        return arr;
    }
  };
  const sortedTracks = useMemo(() => sortTracks(tracks), [tracks, sortMode]);
  const filteredTracks = useMemo(() => sortedTracks.filter(matchesQuery), [sortedTracks, q]);
  const favTracks = useMemo(
    () => sortTracks(favorites.map((p) => trackById.get(p)).filter((t): t is Track => !!t)).filter(matchesQuery),
    [favorites, trackById, sortMode, q],
  );
  const recentTracks = useMemo(
    () => recentPaths.map((p) => trackById.get(p)).filter((t): t is Track => !!t).filter(matchesQuery),
    [recentPaths, trackById, q],
  );
  const albums = useMemo(() => {
    const map = new Map<string, { name: string; artist: string; tracks: Track[]; year: number }>();
    for (const t of filteredTracks) {
      const name = t.album || tr("未知专辑");
      const key = `${name}|${t.album_artist || t.artist || ""}`;
      let a = map.get(key);
      if (!a) {
        a = { name, artist: t.album_artist || t.artist || tr("未知歌手"), tracks: [], year: 0 };
        map.set(key, a);
      }
      a.tracks.push(t);
      if (t.year && t.year > 0 && (!a.year || t.year > a.year)) a.year = t.year;
    }
    let list = Array.from(map.values());
    const ql = albumQuery.trim().toLowerCase();
    if (ql) {
      list = list.filter((a) => (a.name + " " + a.artist).toLowerCase().includes(ql));
    }
    const byName = (a: { name: string; artist: string }, b: { name: string; artist: string }) =>
      a.name.localeCompare(b.name, "zh") || a.artist.localeCompare(b.artist, "zh");
    if (albumSort === "artist") {
      list.sort(
        (a, b) => a.artist.localeCompare(b.artist, "zh") || byName(a, b),
      );
    } else if (albumSort === "tracks") {
      list.sort((a, b) => b.tracks.length - a.tracks.length || byName(a, b));
    } else if (albumSort === "year") {
      list.sort((a, b) => (b.year || 0) - (a.year || 0) || byName(a, b));
    } else {
      list.sort(byName);
    }
    return list;
  }, [filteredTracks, albumQuery, albumSort]);
  const openAlbum = useMemo(() => {
    if (nav.page !== "albums" || !nav.album) return null;
    const [name, artist] = nav.album.split("|");
    const list = tracks
      .filter(
        (t) =>
          (t.album || tr("未知专辑")) === name &&
          (t.album_artist || t.artist || tr("未知歌手")) === artist,
      )
      .sort((a, b) => (a.disc || 0) - (b.disc || 0) || (a.track || 0) - (b.track || 0));
    return { name, artist, tracks: list };
  }, [nav, tracks]);
  const openPlaylist = useMemo(
    () => playlists.find((p) => p.id === nav.playlistId) || null,
    [playlists, nav.playlistId],
  );
  const openPlaylistTracks = useMemo(() => {
    if (!openPlaylist) return [];
    return openPlaylist.paths
      .map((p) => trackById.get(p))
      .filter((t): t is Track => !!t)
      .filter(matchesQuery);
  }, [openPlaylist, trackById, q]);
  const playableTracks = useMemo(() => tracks.filter((t) => t.playable), [tracks]);

  // ---------- lyrics ----------
  useEffect(() => {
    if (!currentTrack) {
      setLyrics([]);
      return;
    }
    let stop = false;
    activeLyricReqRef.current += 1;
    setOnlineMsg("");
    setOnlineLoading(false);
    Promise.all([
      invoke<string | null>("music_lyrics", { path: currentTrack.path }).catch(() => null),
      invoke<string | null>("music_lyrics_translation", { path: currentTrack.path }).catch(() => null),
    ])
      .then(([raw, trans]) => {
        if (stop) return;
        let lines = raw ? parseLrc(raw) : [];
        if (lines.length && trans) lines = mergeTranslation(lines, parseLrc(trans));
        setLyrics(lines);
      })
      .catch(() => {
        if (!stop) setLyrics([]);
      });
    return () => {
      stop = true;
    };
  }, [currentTrack?.id, currentTrack?.path]);

  const fetchOnlineLyrics = () => {
    if (!currentTrack) return;
    const req = ++activeLyricReqRef.current;
    setOnlineLoading(true);
    setOnlineMsg("");
    invoke<string | null>("music_online_lyrics", {
      title: currentTrack.title || "",
      artist: currentTrack.artist || "",
      album: currentTrack.album || null,
      duration: currentTrack.duration || 0,
    })
      .then((raw) => {
        if (req !== activeLyricReqRef.current) return;
        if (raw && raw.trim()) {
          const parsed = parseLrc(raw);
          if (parsed.length) {
            setLyrics(parsed);
            setOnlineMsg(tr("已加载在线歌词"));
          } else setOnlineMsg(tr("在线歌词没有时间轴"));
        } else setOnlineMsg(tr("未找到在线歌词"));
      })
      .catch((e) => req === activeLyricReqRef.current && setOnlineMsg(String(e || tr("在线歌词获取失败"))))
      .finally(() => req === activeLyricReqRef.current && setOnlineLoading(false));
  };

  useEffect(() => {
    try {
      localStorage.setItem("senmusic.desktopLyricLayout", desktopLyricLayout);
      localStorage.setItem("senmusic.desktopLyricHighlight", desktopLyricHighlight);
      localStorage.setItem("senmusic.desktopLyricFontColor", desktopLyricFontColor);
      localStorage.setItem("senmusic.desktopLyricOpacity", String(desktopLyricOpacity));
      localStorage.setItem("senmusic.desktopLyricFontSize", String(desktopLyricFontSize));
    } catch {
      /* ignore */
    }
  }, [
    desktopLyricLayout,
    desktopLyricHighlight,
    desktopLyricFontColor,
    desktopLyricOpacity,
    desktopLyricFontSize,
  ]);

  useEffect(() => {
    if (!immersiveOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setImmersiveOpen(false);
        if (immFullscreen) {
          win?.setFullscreen(false).catch(() => {});
          setImmFullscreen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [immersiveOpen, immFullscreen]);

  useEffect(() => {
    if (!currentTrack && immersiveOpen) setImmersiveOpen(false);
  }, [currentTrack, immersiveOpen]);

  // ---------- playback ----------
  const nextTrackId = (dir: 1 | -1): string | null => {
    const ql = queueRef.current.length
      ? queueRef.current
      : tracksRef.current.filter((t) => t.playable).map((t) => t.id);
    const playable = ql.filter((id) => tracksRef.current.find((t) => t.id === id)?.playable);
    if (!playable.length) return null;
    if (shuffleRef.current && dir === 1 && playable.length > 1) {
      const others = playable.filter((x) => x !== currentIdRef.current);
      return others[Math.floor(Math.random() * others.length)] || playable[0];
    }
    const idx = playable.indexOf(currentIdRef.current);
    if (idx < 0) return playable[0];
    if (dir === 1) {
      if (idx + 1 < playable.length) return playable[idx + 1];
      return repeatRef.current === "all" ? playable[0] : null;
    }
    if (idx - 1 >= 0) return playable[idx - 1];
    return repeatRef.current === "all" ? playable[playable.length - 1] : playable[0];
  };

  const playTrack = (id: string, list?: string[], pushHistory = true) => {
    const t = tracksRef.current.find((x) => x.id === id);
    if (!t) return;
    homePlayedSessionRef.current = true;
    let ql = list && list.length ? list : queueRef.current;
    if (!ql.length) ql = playableTracks.map((x) => x.id);
    if (!ql.includes(id)) ql = [...ql, id];
    setQueue(ql);
    const prev = currentIdRef.current;
    if (pushHistory && prev && prev !== id) {
      shuffleHistoryRef.current = [...shuffleHistoryRef.current.slice(-49), prev];
    }
    setCurrentId(id);
    setAudioErr("");
    const resumePos =
      resumeIdRef.current === id && resumePosRef.current > 0
        ? Math.max(1, Math.min(resumePosRef.current, Math.max(1, (t.duration || 0) - 1)))
        : 0;
    resumeIdRef.current = "";
    resumePosRef.current = 0;
    publishPosition(resumePos);
    setDuration(t.duration || 0);
    endedRef.current = false;
    setPlaying(true);
    setPaused(false);
    expectedPathRef.current = { path: t.path, at: Date.now() };
    plannedNextRef.current = { key: "", nextId: null, path: null, fade: -1 };
    bumpPlayRef.current(t.path);
    recordRecentRef.current(t.path);
    invoke("music_play", { path: t.path, volume })
      .then(() => {
        if (resumePos > 0) {
          window.setTimeout(() => {
            invoke("music_seek", { seconds: resumePos }).catch(() => {});
          }, 300);
        }
      })
      .catch((e) => {
        setPlaying(false);
        setAudioErr(String(e));
      });
  };
  playTrackRef.current = playTrack;

  // 启动自动播放上次音乐（仅在启动时检查一次）
  useEffect(() => {
    if (!prefsReady || autoPlayCheckedRef.current) return;
    if (!tracks.length) return;
    autoPlayCheckedRef.current = true;
    if (!autoPlay) return;
    const last = lastSessionRef.current;
    const t = last.currentId ? trackById.get(last.currentId) : undefined;
    if (!t || !t.playable) return;
    if (rememberPosition) {
      resumeIdRef.current = t.id;
      resumePosRef.current = last.position;
      if (last.position > 0) publishPosition(last.position);
    } else {
      resumeIdRef.current = "";
      resumePosRef.current = 0;
    }
    playTrackRef.current(t.id, last.queue.length ? last.queue : undefined, false);
  }, [prefsReady, autoPlay, rememberPosition, tracks, trackById]);

  // 恢复当前曲目时补全时长显示
  useEffect(() => {
    if (currentTrack && duration <= 0) {
      setDuration(currentTrack.duration || 0);
    }
  }, [currentTrack?.id, currentTrack?.duration, duration]);

  const handleEnded = () => {
    const next = repeatRef.current === "one" ? currentIdRef.current : nextTrackId(1);
    if (next) {
      playTrackRef.current(next, undefined, false);
    } else {
      setPlaying(false);
      setPaused(false);
      publishPosition(0);
    }
  };
  endedHandlerRef.current = handleEnded;

  const togglePlay = () => {
    if (!currentTrack) {
      const first = playableTracks[0];
      if (first) playTrack(first.id);
      return;
    }
    if (paused) {
      invoke("music_resume").then(() => setPaused(false)).catch((e) => setAudioErr(String(e)));
    } else if (playing) {
      invoke("music_pause").then(() => setPaused(true)).catch((e) => setAudioErr(String(e)));
    } else {
      playTrack(currentTrackerId(), undefined, false);
    }
  };
  togglePlayRef.current = togglePlay;
  useEffect(() => {
    let busy = false;
    const onSpace = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select, button, a, [contenteditable='true'], [role='textbox'], [role='slider']")) return;
      if (busy) return;
      e.preventDefault();
      busy = true;
      // 以后端当前状态为准，避免连续按键时读到尚未提交的 React 状态。
      void (async () => {
        try {
          const state = await invoke<MusicState>("music_state");
          if (state.paused) {
            await invoke("music_resume");
            setPaused(false);
            setPlaying(true);
          } else if (state.playing) {
            await invoke("music_pause");
            setPaused(true);
          } else {
            togglePlayRef.current();
          }
        } catch (cause) {
          setAudioErr(String(cause));
        } finally {
          busy = false;
        }
      })();
    };
    window.addEventListener("keydown", onSpace);
    return () => window.removeEventListener("keydown", onSpace);
  }, []);
  const currentTrackerId = () =>
    tracksRef.current.find((t) => t.id === currentIdRef.current)?.id ||
    playableTracks[0]?.id ||
    "";

  const handlePrev = () => {
    if (shuffle && shuffleHistoryRef.current.length) {
      const prev = shuffleHistoryRef.current.pop();
      if (prev) {
        playTrackRef.current(prev, queueRef.current, false);
        return;
      }
    }
    if (positionRef.current > 3) {
      invoke("music_seek", { seconds: 0 }).catch(() => {});
      publishPosition(0);
      return;
    }
    const prev = nextTrackId(-1);
    if (prev) playTrackRef.current(prev, undefined, false);
  };
  const handleNext = () => {
    const next = nextTrackId(1);
    if (next) playTrackRef.current(next);
  };
  const commitSeek = (value: number) => {
    setSeekVal(null);
    publishPosition(value);
    invoke("music_seek", { seconds: value }).catch((e) => setAudioErr(String(e)));
  };
  const changeVolume = (v: number) => {
    const nv = Math.max(0, Math.min(1.5, v));
    if (nv > 0.001) lastVolumeRef.current = nv;
    setVolume(nv);
    invoke("music_set_volume", { volume: nv }).catch(() => {});
  };
  const toggleMute = () => {
    if (volume > 0.001) {
      lastVolumeRef.current = volume;
      changeVolume(0);
    } else {
      changeVolume(lastVolumeRef.current || 0.8);
    }
  };
  const toggleShuffle = () => {
    setShuffle((v) => {
      if (!v) shuffleHistoryRef.current = [];
      return !v;
    });
  };
  const toggleRepeatAll = () => setRepeatMode((m) => (m === "all" ? "off" : "all"));
  const toggleRepeatOne = () => setRepeatMode((m) => (m === "one" ? "off" : "one"));

  mediaKeyRef.current = (action: string) => {
    if (action === "toggle") togglePlay();
    else if (action === "next") handleNext();
    else if (action === "prev") handlePrev();
    else if (action === "play") {
      if (paused) invoke("music_resume").then(() => setPaused(false)).catch(() => {});
      else if (!playing) togglePlay();
    } else if (action === "pause") {
      if (playing && !paused) invoke("music_pause").then(() => setPaused(true)).catch(() => {});
    } else if (action === "stop") {
      invoke("music_stop").catch(() => {});
      setPlaying(false);
      setPaused(false);
      publishPosition(0);
    }
  };

  useEffect(() => {
    invoke("music_media_controls_init").catch(() => {});
    let stop = false;
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        const fn = await listen<string>("music-media-key", (ev) => mediaKeyRef.current(String(ev.payload || "")));
        if (stop) fn();
        else unlisten = fn;
      } catch {
        /* ignore */
      }
    })();
    return () => {
      stop = true;
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    if (!currentTrack) {
      invoke("music_media_update", {
        title: "",
        artist: "",
        album: "",
        duration: null,
        playing: false,
        paused: false,
        position: 0,
      }).catch(() => {});
      return;
    }
    const send = () => {
      invoke("music_media_update", {
        title: currentTrack.title || tr("未知歌曲"),
        artist: currentTrack.artist || tr("未知歌手"),
        album: currentTrack.album || "",
        duration: duration || currentTrack.duration || null,
        playing,
        paused,
        position: positionRef.current,
      }).catch(() => {});
    };
    send();
    if (playing && !paused) {
      const timer = window.setInterval(send, 1000);
      return () => window.clearInterval(timer);
    }
    return undefined;
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.album, currentTrack?.duration, playing, paused, duration]);

  // preload next
  useEffect(() => {
    const evaluate = (clockPos: number) => {
      if (!gapless) {
        // 关闭无间隙播放时，清掉已预加载的下一首，避免仍然无缝切歌
        if (plannedNextRef.current.path !== null || plannedNextRef.current.fade !== -1) {
          plannedNextRef.current = { key: "", nextId: null, path: null, fade: -1 };
          invoke("music_set_next", { path: null, fadeMs: 0 }).catch(() => {});
        }
        return;
      }
      if (!playing || paused || !currentTrack) return;
      const dur = duration || currentTrack.duration || 0;
      if (dur <= 0) return;
      const curPos = seekVal ?? clockPos;
      const remaining = dur - curPos;
      const fade = crossfadeMs;
      const trigger = fade > 0 ? Math.max(fade / 1000 + 1.2, 2.5) : 3.0;
      if (remaining > trigger) return;
      const ql = queueRef.current;
      const planKey = `${currentId}|${shuffle}|${repeatMode}|${ql.length}|${ql[0] || ""}|${ql[ql.length - 1] || ""}|${ql.indexOf(currentId)}`;
      let planned = plannedNextRef.current;
      if (planned.key !== planKey) {
        const nextId = repeatMode === "one" ? currentId : nextTrackId(1);
        planned = { key: planKey, nextId, path: null, fade: -1 };
        plannedNextRef.current = planned;
      }
      const nt = planned.nextId ? tracksRef.current.find((t) => t.id === planned.nextId) : null;
      const bad = /\.(wma|ape|dsf|dff)$/i;
      const nextPath = nt && !bad.test(nt.path) ? nt.path : null;
      if (planned.path === nextPath && planned.fade === fade) return;
      planned.path = nextPath;
      planned.fade = fade;
      invoke("music_set_next", { path: nextPath, fadeMs: fade }).catch(() => {});
    };
    evaluate(getPlaybackPosition());
    return subscribePlaybackPosition(() => evaluate(getPlaybackPosition()));
  }, [gapless, playing, paused, duration, seekVal, currentId, currentTrack, shuffle, repeatMode, queue, tracks, crossfadeMs]);

  // poll backend state
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const st = await invoke<MusicState>("music_state");
        if (stop) return;
        setPlaying(!!st.playing && !st.paused && !st.ended);
        setPaused(!!st.paused);
        if (typeof st.position === "number") {
          const pendingResume =
            !!resumeIdRef.current &&
            resumeIdRef.current === currentIdRef.current &&
            resumePosRef.current > 0;
          if (!(pendingResume && !st.playing)) publishPosition(st.position);
        }
        if (st.duration > 0) setDuration(st.duration);
        if (typeof st.volume === "number") setVolume(st.volume);
        if (typeof st.engine === "string") setAudioEngine(st.engine);
        if (st.error) setAudioErr(st.error);
        else if (st.ok) setAudioErr((prev) => (prev ? "" : prev));

        if (st.playing && !st.ended && st.path) {
          const matched = tracksRef.current.find((t) => t.path === st.path);
          const cur = tracksRef.current.find((t) => t.id === currentIdRef.current);
          if (matched && matched.id !== currentIdRef.current) {
            const waiting =
              expectedPathRef.current.path &&
              expectedPathRef.current.path !== st.path &&
              Date.now() - expectedPathRef.current.at < 1800;
            if (!waiting) {
              expectedPathRef.current = { path: st.path, at: Date.now() };
              if (currentIdRef.current) {
                shuffleHistoryRef.current = [...shuffleHistoryRef.current.slice(-49), currentIdRef.current];
              }
              setCurrentId(matched.id);
              publishPosition(st.position || 0);
              if (st.duration > 0) setDuration(st.duration);
              plannedNextRef.current = { key: "", nextId: null, path: null, fade: -1 };
              bumpPlayRef.current(matched.path);
              recordRecentRef.current(matched.path);
            }
          } else if (cur && st.path === cur.path) {
            if (expectedPathRef.current.path === st.path) {
              expectedPathRef.current = { path: "", at: 0 };
            }
            const lastPos = lastPosRef.current;
            const lastDur = lastDurRef.current || st.duration || 0;
            if (!st.paused && (st.position || 0) < 1.2 && lastPos > lastDur - 2.5 && lastDur > 5) {
              bumpPlayRef.current(cur.path);
              plannedNextRef.current = { key: "", nextId: null, path: null, fade: -1 };
            }
          }
        }
        if (st.playing && !st.ended) {
          lastPosRef.current = st.position || 0;
          lastDurRef.current = st.duration || 0;
        }
        if (st.ended && !endedRef.current) {
          endedRef.current = true;
          endedHandlerRef.current();
        } else if (!st.ended) endedRef.current = false;
      } catch {
        /* ignore */
      }
    };
    tick();
    const timer = window.setInterval(tick, 300);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let stop = false;
    let u1: (() => void) | undefined;
    let u2: (() => void) | undefined;
    (async () => {
      try {
        const a = await listen("main-close-request", () => {
          setClosePromptOpen(true);
          setCloseRemember(false);
        });
        if (stop) a();
        else u1 = a;
      } catch {
        /* ignore */
      }
      try {
        const b = await listen("single-instance-reminder", () => {
          setAppDialog({
            kind: "alert",
            title: tr("TORA MUSIC 已在运行"),
            message: tr("已经打开了一个 TORA MUSIC，请勿重复启动。\n已为你切换到正在运行的窗口。"),
            confirmText: tr("知道了"),
            onConfirm: () => setAppDialog(null),
          });
        });
        if (stop) b();
        else u2 = b;
      } catch {
        /* ignore */
      }
    })();
    return () => {
      stop = true;
      if (u1) u1();
      if (u2) u2();
    };
  }, []);

  // ---------- mini window & desktop lyrics ----------
  useEffect(() => {
    if (miniModeOpen) invoke("open_music_mini_window").catch(() => {});
    else invoke("close_music_mini_window").catch(() => {});
  }, [miniModeOpen]);

  const miniThemeFont = theme === "light" ? miniFontColorLight : miniFontColorDark;
  const miniThemeHighlight =
    theme === "light" ? miniHighlightColorLight : miniHighlightColorDark;

  useEffect(() => {
    try {
      localStorage.setItem("senmusic.miniFontColorLight", miniFontColorLight);
      localStorage.setItem("senmusic.miniHighlightColorLight", miniHighlightColorLight);
      localStorage.setItem("senmusic.miniFontColorDark", miniFontColorDark);
      localStorage.setItem("senmusic.miniHighlightColorDark", miniHighlightColorDark);
      localStorage.setItem("senmusic.miniFontSize", String(miniFontSize));
    } catch {
      /* ignore */
    }
  }, [
    miniFontColorLight,
    miniHighlightColorLight,
    miniFontColorDark,
    miniHighlightColorDark,
    miniFontSize,
  ]);

  const miniPayload = (): MiniInfo => ({
    title: currentTrack?.title || "",
    artist: currentTrack?.artist || "",
    album: currentTrack?.album || "",
    coverSrc: currentTrack ? coverCache.get(currentTrack.path) || "" : "",
    lyrics,
    isFav: isCurrentFav,
    lyricOffset,
    theme,
    lyricFontColor: miniThemeFont,
    lyricHighlightColor: miniThemeHighlight,
    lyricFontSize: miniFontSize,
  });

  useEffect(() => {
    if (!miniModeOpen) return;
    invoke("music_mini_push", { state: miniPayload() }).catch(() => {});
  }, [miniModeOpen, currentId, currentTrack?.title, currentTrack?.artist, currentTrack?.album, lyrics, isCurrentFav, lyricOffset, theme, miniThemeFont, miniThemeHighlight, miniFontSize]);

  useEffect(() => {
    if (!miniModeOpen || !currentTrack?.path || !currentTrack.has_cover) return;
    if (coverCache.get(currentTrack.path)) return;
    let stop = false;
    invoke<string>("music_cover", { path: currentTrack.path })
      .then((u) => {
        if (stop || !u) return;
        coverCache.set(currentTrack.path, u);
        invoke("music_mini_push", { state: miniPayload() }).catch(() => {});
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [miniModeOpen, currentTrack?.id]);

  useEffect(() => {
    if (desktopLyricsOpen) invoke("open_desktop_lyrics").catch(() => {});
    else invoke("close_desktop_lyrics").catch(() => {});
  }, [desktopLyricsOpen]);

  miniCommandRef.current = (action: string) => {
    if (action === "toggle") togglePlay();
    else if (action === "next") handleNext();
    else if (action === "prev") handlePrev();
    else if (action === "favorite") {
      if (currentTrack?.path) toggleFavPath(currentTrack.path);
    } else if (action === "ready") {
      invoke("music_mini_push", { state: miniPayload() }).catch(() => {});
    } else if (action === "restore") {
      invoke("close_music_mini_window").catch(() => {});
      setMiniModeOpen(false);
      invoke("focus_main_window").catch(() => {});
    } else if (action === "closed") {
      setMiniModeOpen(false);
    }
  };
  lyricCmdRef.current = (cmd: string) => {
    if (cmd === "closed") setDesktopLyricsOpen(false);
    else if (cmd === "restore") {
      invoke("close_desktop_lyrics").catch(() => {});
      setDesktopLyricsOpen(false);
      invoke("focus_main_window").catch(() => {});
    } else if (cmd === "ready") {
      const state = desktopLyricsStateRef.current;
      if (state) invoke("desktop_lyrics_push", { state }).catch(() => {});
    }
  };

  useEffect(() => {
    let stop = false;
    let u1: (() => void) | undefined;
    let u2: (() => void) | undefined;
    (async () => {
      try {
        const f1 = await listen<string>("music-mini-command", (ev) => miniCommandRef.current(String(ev.payload || "")));
        if (stop) f1();
        else u1 = f1;
        const f2 = await listen<string>("music-lyrics-command", (ev) => lyricCmdRef.current(String(ev.payload || "")));
        if (stop) f2();
        else u2 = f2;
      } catch {
        /* ignore */
      }
    })();
    return () => {
      stop = true;
      if (u1) u1();
      if (u2) u2();
    };
  }, []);

  // ---------- view data ----------
  const stats = useMemo(() => {
    const artists = new Set<string>();
    const albumsSet = new Set<string>();
    let totalDur = 0;
    for (const t of tracks) {
      if (t.artist) artists.add(t.artist);
      albumsSet.add(`${t.album || tr("未知专辑")}|${t.album_artist || t.artist || ""}`);
      totalDur += t.duration || 0;
    }
    const mostPlayed = tracks
      .filter((t) => (playCounts[t.path] || 0) > 0)
      .sort((a, b) => (playCounts[b.path] || 0) - (playCounts[a.path] || 0))
      .slice(0, 12);
    return {
      songs: tracks.length,
      artists: artists.size,
      albums: albumsSet.size,
      totalDur,
      mostPlayed,
    };
  }, [tracks, playCounts]);

  const toggleSelectPath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const moveQueueItem = (dragId: string, targetId: string) => {
    if (!dragId || dragId === targetId) return;
    setQueue((prev) => {
      const arr = prev.slice();
      const from = arr.indexOf(dragId);
      if (from < 0) return prev;
      arr.splice(from, 1);
      const to = arr.indexOf(targetId);
      if (to < 0) return prev;
      arr.splice(to, 0, dragId);
      return arr;
    });
  };
  const playNextInQueue = (id: string) => {
    if (!id || id === currentIdRef.current) return;
    setQueue((prev) => {
      const rest = prev.filter((x) => x !== id && x !== currentIdRef.current);
      return currentIdRef.current ? [currentIdRef.current, id, ...rest] : [id, ...rest];
    });
  };

  const renderRow = (t: Track, idx: number, listIds: string[], playlistId?: string) => {
    const active = t.id === currentId;
    const fav = favSet.has(t.path);
    const selected = selectedPaths.has(t.path);
    return (
      <div
        key={t.id + (playlistId || "")}
        className={
          "song-row" +
          (active ? " active" : "") +
          (selected ? " selected" : "") +
          (selectMode ? " selecting" : "")
        }
        onDoubleClick={() => playTrackRef.current(t.id, listIds)}
        onClick={() => {
          if (selectMode) toggleSelectPath(t.path);
          else playTrackRef.current(t.id, listIds);
        }}
      >
        <span className="row-idx">
          {selectMode ? (
            <span className={"row-check" + (selected ? " on" : "")}>{selected ? <Check size={12} /> : null}</span>
          ) : active && playing && !paused ? (
            <span className="eq-bars">
              <i />
              <i />
              <i />
            </span>
          ) : (
            idx + 1
          )}
        </span>
        <Cover path={t.path} hasCover={t.has_cover} className="row-cover" />
        <div className="row-main">
          <div className="row-title">{t.title || tr("未知歌曲")}</div>
          <div className="row-artist">{t.artist || tr("未知歌手")}</div>
        </div>
        <div className="row-album" title={t.album || tr("未知专辑")}>
          {t.album || tr("未知专辑")}
        </div>
        <div className="row-dur">{fmtTime(t.duration)}</div>
        <div className="row-actions">
          <button
            type="button"
            className={"row-icon" + (fav ? " on" : "")}
            title={fav ? tr("取消收藏") : tr("收藏")}
            onClick={(e) => {
              e.stopPropagation();
              toggleFavPath(t.path);
            }}
          >
            <Heart size={15} fill={fav ? "currentColor" : "none"} />
          </button>
          {playlistId ? (
            <button
              type="button"
              className="row-icon"
              title={tr("从歌单移除")}
              onClick={(e) => {
                e.stopPropagation();
                removeFromPlaylist(playlistId, t.path);
              }}
            >
              <X size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="row-icon"
              title={tr("添加到歌单")}
              onClick={(e) => {
                e.stopPropagation();
                setPickerPaths([t.path]);
                setPlNewName("");
              }}
            >
              <ListPlus size={15} />
            </button>
          )}
        </div>
      </div>
    );
  };

  const currentList = useMemo(() => {
    if (nav.page === "favorites") return { empty: "还没有收藏歌曲", rows: favTracks };
    if (nav.page === "recent") return { empty: "暂无最近播放", rows: recentTracks };
    if (nav.page === "albums" && openAlbum) {
      const rows = openAlbum.tracks.filter(matchesQuery);
      return { empty: "专辑暂无歌曲", rows };
    }
    if (nav.page === "playlist" && openPlaylist) {
      return { empty: "歌单还没有歌曲", rows: openPlaylistTracks };
    }
    return { empty: "还没有歌曲", rows: filteredTracks };
  }, [nav.page, q, favTracks, recentTracks, openAlbum, openPlaylist, openPlaylistTracks, filteredTracks]);

  const titleForNav = () => {
    if (nav.page === "home") return tr("首页");
    if (nav.page === "songs") return tr("我的音乐");
    if (nav.page === "albums") return openAlbum ? openAlbum.name : tr("专辑");
    if (nav.page === "stats") return tr("统计");
    if (nav.page === "favorites") return tr("收藏");
    if (nav.page === "recent") return tr("最近播放");
    if (nav.page === "playlist") return openPlaylist?.name || tr("歌单");
    return tr("我的音乐");
  };

  const subTitleForNav = () => {
    if (nav.page === "albums" && openAlbum) return openAlbum.artist;
    if (nav.page === "playlist" && openPlaylist)
      return tr("{count} 首歌曲 · {duration}", { count: openPlaylistTracks.length, duration: fmtTotal(openPlaylistTracks.reduce((s, t) => s + (t.duration || 0), 0)) });
    if (nav.page === "stats") return tr("音乐库概览");
    return tr("{count} 首歌曲 · {duration}", { count: currentList.rows.length, duration: fmtTotal(currentList.rows.reduce((s, t) => s + (t.duration || 0), 0)) });
  };

  const win = (() => {
    try {
      return getCurrentWindow();
    } catch {
      return null;
    }
  })();
  const startDrag = (e: any) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest("button, input, select, .search-box")) return;
    e.preventDefault();
    win?.startDragging().catch(() => {});
  };

  const closeImmersive = () => {
    setImmersiveOpen(false);
    if (immFullscreen) {
      win?.setFullscreen(false).catch(() => {});
      setImmFullscreen(false);
    }
  };

  const toggleImmFullscreen = async () => {
    try {
      const fs = await win?.isFullscreen();
      const next = !fs;
      await win?.setFullscreen(next);
      setImmFullscreen(next);
    } catch {
      /* ignore */
    }
  };

  const applyWindowSize = async (id: WindowSizeId) => {
    setWindowSize(id);
    try {
      localStorage.setItem("senmusic.windowSize", id);
    } catch {
      /* ignore */
    }
    const preset = WINDOW_SIZE_PRESETS.find((p) => p.id === id) || WINDOW_SIZE_PRESETS[0];
    if (!win) return;
    try {
      if (await win.isMaximized()) await win.unmaximize();
      let maxW = window.screen?.availWidth || preset.w;
      let maxH = window.screen?.availHeight || preset.h;
      let originX = (window.screen as any)?.availLeft || 0;
      let originY = (window.screen as any)?.availTop || 0;
      try {
        const mon = await currentMonitor();
        if (mon) {
          const sf = mon.scaleFactor || (await win.scaleFactor()) || 1;
          const mw = mon.size.width / sf;
          const mh = mon.size.height / sf;
          maxW = Math.max(800, mw - 24);
          maxH = Math.max(560, mh - 80);
          originX = mon.position.x / sf;
          originY = mon.position.y / sf;
        }
      } catch {
        /* fallback to screen API */
      }
      const nw = Math.round(Math.max(900, Math.min(preset.w, maxW)));
      const nh = Math.round(Math.max(620, Math.min(preset.h, maxH)));
      await win.setSize(new LogicalSize(nw, nh));
      const left = Math.round(originX + (maxW - nw) / 2);
      const top = Math.round(originY + (maxH - nh) / 2 + 24);
      await win.setPosition(new LogicalPosition(left, top));
      // 等窗口事件与尺寸真正落盘后主动保存一次，避免下一次启动恢复旧尺寸
      await new Promise((r) => setTimeout(r, 220));
      await invoke("remember_main_window_bounds").catch(() => {});
    } catch {
      /* ignore */
    }
  };

  const toggleTheme = () => {
    setTheme((t) => {
      const nt = t === "light" ? "dark" : "light";
      try {
        localStorage.setItem("senmusic.theme", nt);
      } catch {
        /* ignore */
      }
      return nt;
    });
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("senmusic.theme", theme);
    } catch {
      /* ignore */
    }
    emit("tray-theme-changed", theme).catch(() => {});
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem("senmusic.iconVariant", iconVariant);
    } catch {
      /* ignore */
    }
    invoke("set_app_icon", { variant: iconVariant }).catch(() => {});
    const link = document.querySelector('link[rel="icon"]');
    if (link) link.setAttribute("href", currentIcon.src);
  }, [iconVariant, currentIcon.src]);

  const subtitle = subTitleForNav();

  const filterList = (t: Track) => matchesQuery(t);

  // 稳定回调引用：播放进度 300ms 刷新时，memo 列表/专辑/设置面板不重渲染
  const addMusicFilesRef = useRef(addMusicFiles);
  addMusicFilesRef.current = addMusicFiles;
  const addMusicFolderRef = useRef(addMusicFolder);
  addMusicFolderRef.current = addMusicFolder;
  const filterListRef = useRef(filterList);
  filterListRef.current = filterList;
  const renderRowRef = useRef(renderRow);
  renderRowRef.current = renderRow;
  const goRef = useRef(go);
  goRef.current = go;
  const stableAddMusicFiles = useCallback(() => addMusicFilesRef.current(), []);
  const stableAddMusicFolder = useCallback(() => addMusicFolderRef.current(), []);
  const stableFilterList = useCallback((t: Track) => filterListRef.current(t), []);
  const stableRenderRow = useCallback(
    (t: Track, idx: number, listIds: string[], playlistId?: string) =>
      renderRowRef.current(t, idx, listIds, playlistId),
    [],
  );
  const stableGoAlbum = useCallback((album: string) => {
    goRef.current({ page: "albums", album });
  }, []);
  const homeDailyTracks = useMemo(
    () =>
      seededShuffle(filteredTracks, hashSeed(`${dayKey}|songs|tora`)).slice(0, 8),
    [filteredTracks, dayKey],
  );
  // 开始聆听是每日固定的 7 首（当日随机池剩余 7 首），不随当前播放切歌而替换
  const homeShelfTracks = useMemo(
    () => homeDailyTracks.slice(1, 8),
    [homeDailyTracks],
  );
  // 每次打开软件默认展示开始聆听的第一首；本会话内播放过之后才显示继续聆听
  const homeFeatured =
    (homePlayedSessionRef.current && currentId ? trackById.get(currentId) : undefined) ||
    homeShelfTracks[0] ||
    homeDailyTracks[0] ||
    undefined;
  const homeFeaturedIsCurrent = !!(
    homePlayedSessionRef.current &&
    currentId &&
    homeFeatured &&
    homeFeatured.id === currentId
  );

  const updateParamEq = (idx: number, part: 0 | 1 | 2, raw: number) => {
    const value =
      part === 0
        ? Math.max(20, Math.min(20000, Number.isFinite(raw) ? raw : 1000))
        : part === 1
          ? Math.max(-12, Math.min(12, Number.isFinite(raw) ? raw : 0))
          : Math.max(0.1, Math.min(20, Number.isFinite(raw) ? raw : 1));
    setParamEqBands((prev) =>
      prev.map((b, i) => {
        if (i !== idx) return b;
        if (part === 0) return [value, b[1], b[2]] as ParamEqBand;
        if (part === 1) return [b[0], value, b[2]] as ParamEqBand;
        return [b[0], b[1], value] as ParamEqBand;
      }),
    );
  };

  const settingsTabIcon = (id: SettingsTab) => {
    if (id === "appearance") return <Sun size={16} />;
    if (id === "lyrics") return <Mic2 size={16} />;
    if (id === "audio") return <MonitorSpeaker size={16} />;
    if (id === "playback") return <Play size={16} />;
    if (id === "library") return <FolderPlus size={16} />;
    if (id === "desktopLyrics") return <MonitorSpeaker size={16} />;
    if (id === "mini") return <PictureInPicture2 size={16} />;
    return <Settings size={16} />;
  };

  const changeCloseAction = (action: "ask" | "tray" | "quit") => {
    setCloseAction(action);
    invoke("advanced_set_close_action", { action }).catch((e) => {
      setAppDialog({
        kind: "alert",
        title: tr("保存关闭方式失败"),
        message: String(e),
        confirmText: tr("好"),
        onConfirm: () => setAppDialog(null),
      });
    });
  };

  const handleCloseDecision = (action: "tray" | "quit") => {
    const remember = closeRemember;
    setClosePromptOpen(false);
    setCloseRemember(false);
    if (remember) setCloseAction(action);
    invoke("main_close_choice", { action, remember }).catch((e) => {
      setAppDialog({
        kind: "alert",
        title: tr("关闭操作失败"),
        message: String(e),
        confirmText: tr("好"),
        onConfirm: () => setAppDialog(null),
      });
    });
  };

  const toggleHardwareAcceleration = () => {
    if (!hardwareAccelLoaded) return;
    const next = !hardwareAcceleration;
    setHardwareAcceleration(next);
    setHardwareAccelChanged(true);
    invoke("advanced_set_hardware_acceleration", { enabled: next }).catch((e) => {
      setHardwareAcceleration(!next);
      setAppDialog({
        kind: "alert",
        title: tr("保存硬件加速设置失败"),
        message: String(e),
        confirmText: tr("好"),
        onConfirm: () => setAppDialog(null),
      });
    });
  };

  const clearHiddenList = () => {
    hiddenPathsRef.current.clear();
    persistHiddenPaths();
    setScanVer((v) => v + 1);
  };

  const validateMusicCache = async () => {
    try {
      const r = await invoke<MusicCacheValidate>("music_cache_validate");
      try {
        const s = await invoke<MusicCacheStats>("music_cache_stats");
        setCacheStats(s);
      } catch {
        /* ignore */
      }
      if (r.removed > 0) setScanVer((v) => v + 1);
      setAppDialog({
        kind: "alert",
        title: tr("缓存验证完成"),
        message: tr("检查 {checked} 条缓存，清理 {removed} 条无效条目，剩余 {remaining} 条有效缓存。", { checked: r.checked, removed: r.removed, remaining: r.remaining }),
        confirmText: tr("好"),
        onConfirm: () => setAppDialog(null),
      });
    } catch (e) {
      setAppDialog({
        kind: "alert",
        title: tr("验证缓存失败"),
        message: String(e),
        confirmText: tr("好"),
        onConfirm: () => setAppDialog(null),
      });
    }
  };

  const clearMusicCache = () => {
    setAppDialog({
      kind: "confirm",
      danger: true,
      title: tr("清空缓存"),
      message: tr("将删除音乐标签缓存与封面缓存，下次启动将重新扫描歌曲。"),
      confirmText: tr("清空缓存"),
      cancelText: tr("取消"),
      onConfirm: () => {
        setAppDialog(null);
        (async () => {
          try {
            await invoke("music_cache_clear");
            await deleteCoverCacheDb();
            setCoverStats({ count: 0, bytes: 0 });
            try {
              const s = await invoke<MusicCacheStats>("music_cache_stats");
              setCacheStats(s);
            } catch {
              /* ignore */
            }
            setAppDialog({
              kind: "alert",
              title: tr("缓存已清空"),
              message: tr("下次启动将重新扫描歌曲；封面将在需要时重新生成。"),
              confirmText: tr("好"),
              onConfirm: () => setAppDialog(null),
            });
          } catch (e) {
            setAppDialog({
              kind: "alert",
              title: tr("清空缓存失败"),
              message: String(e),
              confirmText: tr("好"),
              onConfirm: () => setAppDialog(null),
            });
          }
        })();
      },
    });
  };

  const testEmbeddedLyrics = () => {
    if (!currentTrack) {
      setAppDialog({
        kind: "alert",
        title: tr("内嵌歌词测试"),
        message: tr("请先播放一首歌曲，再测试其音频标签内嵌歌词。"),
        confirmText: tr("好"),
        onConfirm: () => setAppDialog(null),
      });
      return;
    }
    invoke<string | null>("music_embedded_lyrics", { path: currentTrack.path })
      .then((txt) => {
        const lines = (txt || "").split(/\r?\n/).filter((x) => x.trim());
        setAppDialog({
          kind: "alert",
          title: tr("内嵌歌词测试"),
          message: txt
            ? tr("《{title}》\n✓ 找到内嵌歌词（{count} 行）\n\n{preview}", { title: currentTrack.title, count: lines.length, preview: lines.slice(0, 8).join("\n") })
            : tr("《{title}》\n未找到内嵌歌词", { title: currentTrack.title }),
          confirmText: tr("好"),
          onConfirm: () => setAppDialog(null),
        });
      })
      .catch((e) => {
        setAppDialog({
          kind: "alert",
          title: tr("内嵌歌词测试"),
          message: `${tr("读取失败：")}${String(e)}`,
          confirmText: tr("好"),
          onConfirm: () => setAppDialog(null),
        });
      });
  };

  const clearCoverCache = async () => {
    await deleteCoverCacheDb();
    setAppDialog({
      kind: "alert",
      title: tr("封面缓存已清除"),
      message: tr("重新加载后将重新读取封面。"),
      confirmText: tr("重新加载"),
      onConfirm: () => {
        setAppDialog(null);
        location.reload();
      },
    });
  };

  const renderSelectBar = (extraClass = "") => (
            <div className={"select-bar" + (extraClass ? " " + extraClass : "")}>
              <span>{tr("已选 {count} 首", { count: selectedPaths.size })}</span>
              <div>
                <button
                  type="button"
                  disabled={!selectedPaths.size}
                  onClick={() => {
                    const add = Array.from(selectedPaths);
                    setFavorites((prev) => {
                      const next = Array.from(new Set([...add, ...prev]));
                      saveMusicFavorites(next);
                      return next;
                    });
                  }}
                >
                  {tr("全部收藏")}
                </button>
                <button
                  type="button"
                  disabled={!selectedPaths.size}
                  onClick={() => {
                    setFavorites((prev) => {
                      const next = prev.filter((p) => !selectedPaths.has(p));
                      saveMusicFavorites(next);
                      return next;
                    });
                  }}
                >
                  {tr("取消收藏")}
                </button>
                <button
                  type="button"
                  disabled={!selectedPaths.size}
                  onClick={() => {
                    setPickerPaths(Array.from(selectedPaths));
                    setPlNewName("");
                  }}
                >
                  {tr("加入歌单")}
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={!selectedPaths.size}
                  onClick={() => {
                    setDeletePaths(Array.from(selectedPaths));
                    setDeleteSource(false);
                    setDeleteDialogOpen(true);
                  }}
                >
                  <Trash2 size={13} /> {tr("删除")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectMode(false);
                    setSelectedPaths(new Set());
                  }}
                >
                  {tr("退出多选")}
                </button>
              </div>
            </div>
  );

  const ornamentTag = () => {
    if (nav.page === "songs") return "LIBRARY";
    if (nav.page === "favorites") return "FAVORITES";
    if (nav.page === "recent") return "RECENT";
    if (nav.page === "playlist") return "PLAYLIST";
    if (nav.page === "albums") return openAlbum ? "ALBUM" : "ALBUMS";
    if (nav.page === "stats") return "STATS";
    return "LIBRARY";
  };

  const renderListOrnament = (tag = "LIBRARY") => (
    <div className="list-ornament" aria-hidden="true">
      <span className="orn-glow" />
      <svg className="orn-wave" viewBox="0 0 600 26" preserveAspectRatio="none">
        <path className="ow ow1" d="M0 13 C 80 2, 150 24, 240 12 S 400 2, 480 12 S 560 20, 600 13" />
        <path className="ow ow2" d="M0 16 C 90 6, 160 26, 250 15 S 410 6, 490 15 S 570 22, 600 16" />
      </svg>
      <span className="orn-line" />
      <span className="orn-spark s1">✦</span>
      <span className="orn-spark s2">✦</span>
      <span className="orn-spark s3">✦</span>
      <span className="orn-label">TORA MUSIC · {tag}</span>
    </div>
  );

  return (
    <div className="app-root">
      {desktopLyricsOpen && (
        <DesktopLyricsPublisher
          lyrics={lyrics}
          lyricOffset={lyricOffset}
          title={currentTrack?.title || ""}
          artist={currentTrack?.artist || ""}
          playing={playing}
          paused={paused}
          layout={desktopLyricLayout}
          highlightColor={desktopLyricHighlight}
          fontColor={desktopLyricFontColor}
          opacity={desktopLyricOpacity}
          fontSize={desktopLyricFontSize}
          stateRef={desktopLyricsStateRef}
        />
      )}
      {/* top bar */}
      <header className="topbar" onMouseDown={startDrag}>
        <div className="topbar-nav">
          <button type="button" className="tb-icon" onClick={goBack} disabled={navI <= 0} title={tr("后退")}>
            <ChevronLeft size={19} />
          </button>
          <button type="button" className="tb-icon" onClick={goForward} disabled={navI >= navs.length - 1} title={tr("前进")}>
            <ChevronRight size={19} />
          </button>
        </div>
        <div className="search-box">
          <Search size={17} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("搜索...（Ctrl+O 添加音乐，Ctrl+Shift+O 添加音乐目录）")}
            aria-label={tr("搜索")}
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => setQuery("")} title={tr("清空")}>
              <X size={14} />
            </button>
          )}
        </div>
        <div className="topbar-right">
          <button type="button" className="tb-icon" title={tr("设置")} onClick={() => setSettingsOpen(true)}>
            <Settings size={18} />
          </button>
          <button type="button" className="tb-icon" title={theme === "light" ? tr("切换深色") : tr("切换浅色")} onClick={toggleTheme}>
            {theme === "light" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button type="button" className="tb-win" onClick={() => win?.minimize()} title={tr("最小化")}>
            <Minus size={16} />
          </button>
          <button type="button" className="tb-win" onClick={() => win?.toggleMaximize()} title={tr("最大化")}>
            <span className="win-max-box" />
          </button>
          <button type="button" className="tb-win tb-close" onClick={() => win?.close()} title={tr("关闭")}>
            <X size={16} />
          </button>
        </div>
      </header>

      <div className="body-wrap">
        {/* sidebar */}
        <aside className="sidebar">
          <div className="side-brand">
            <img className="side-brand-mark side-brand-icon" src={currentIcon.src} alt="" draggable={false} />
            <div className="side-brand-text">
              <b>TORA</b>
              <em>MUSIC</em>
            </div>
          </div>
          <div className="side-group">
            <div className="side-label">{tr("音乐库")}</div>
            <button type="button" className={"side-item" + (nav.page === "home" ? " active" : "")} onClick={() => go({ page: "home" })}>
              <Home size={17} /> {tr("首页")}
            </button>
            <button
              type="button"
              className={"side-item" + (nav.page === "songs" ? " active" : "")}
              onClick={() => go({ page: "songs" })}
            >
              <Music2 size={17} /> {tr("我的音乐")}
            </button>
            <button
              type="button"
              className={"side-item" + (nav.page === "albums" ? " active" : "")}
              onClick={() => go({ page: "albums" })}
            >
              <Disc3 size={17} /> {tr("专辑")}
            </button>
            {statsEnabled && (
              <button
                type="button"
                className={"side-item" + (nav.page === "stats" ? " active" : "")}
                onClick={() => go({ page: "stats" })}
              >
                <BarChart3 size={17} /> {tr("统计")}
              </button>
            )}
          </div>
          <div className="side-group">
            <div className="side-label">{tr("播放列表")}</div>
            <button
              type="button"
              className={"side-item" + (nav.page === "favorites" ? " active" : "")}
              onClick={() => go({ page: "favorites" })}
            >
              <Heart size={17} /> {tr("收藏")}
            </button>
            {recentEnabled && (
              <button
                type="button"
                className={"side-item" + (nav.page === "recent" ? " active" : "")}
                onClick={() => go({ page: "recent" })}
              >
                <History size={17} /> {tr("最近播放")}
              </button>
            )}
            <button
              type="button"
              className="side-item side-add"
              onClick={() => {
                setNewPlaylistName("");
                setNewPlaylistOpen(true);
              }}
            >
              <Plus size={17} /> {tr("创建新歌单")}
            </button>
            {playlists.map((p) => (
              <button
                type="button"
                key={p.id}
                className={
                  "side-item side-playlist" +
                  (nav.page === "playlist" && nav.playlistId === p.id ? " active" : "")
                }
                onClick={() => go({ page: "playlist", playlistId: p.id })}
                title={p.name}
              >
                <ListMusic size={15} /> <span>{p.name}</span>
              </button>
            ))}
          </div>
          <div className="side-foot">
            <button type="button" className="side-foot-btn" onClick={addMusicFiles} title={tr("添加音乐（Ctrl+O）")}>
              <FilePlus2 size={15} /> {tr("添加音乐")}
            </button>
            <button type="button" className="side-foot-btn" onClick={addMusicFolder} title={tr("添加音乐目录（Ctrl+Shift+O）")}>
              <FolderPlus size={15} /> {tr("添加目录")}
            </button>
          </div>
        </aside>

        {/* main */}
        <main className="main">
          <div
            className={
              "main-head" +
              (nav.page === "albums" && !openAlbum ? " albums-head" : "") +
              (nav.page === "recent" ? " recent-head" : "")
            }
          >
            {nav.page === "albums" && !openAlbum ? (
              <div className="albums-head-left">
                <div className="albums-title-row">
                  <Disc3 size={22} className="albums-head-icon" />
                  <h1>{tr("专辑")}</h1>
                  <span className="albums-count">{tr("{count} 张", { count: albums.length })}</span>
                  <div className="album-size-toggle" role="group" aria-label={tr("专辑封面大小")}>
                    {([
                      { id: "small", label: "小" },
                      { id: "medium", label: "中" },
                      { id: "large", label: "大" },
                    ] as const).map((s) => (
                      <button
                        type="button"
                        key={s.id}
                        className={albumSize === s.id ? "on" : ""}
                        onClick={() => {
                          setAlbumSize(s.id);
                          try {
                            localStorage.setItem("senmusic.albumSize", s.id);
                          } catch {
                            /* ignore */
                          }
                        }}
                      >
                        {tr(s.label)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <h1>{titleForNav()}</h1>
                <div className="main-sub">{subtitle}</div>
              </div>
            )}
            <div className="main-head-actions">
              {nav.page === "albums" && !openAlbum ? (
                <>
                  <div className="sort-wrap album-sort-wrap" ref={albumSortWrapRef}>
                    <button type="button" className="ghost-btn" onClick={() => setAlbumSortOpen((v) => !v)}>
                      {tr(ALBUM_SORT_OPTIONS.find((o) => o.value === albumSort)?.label || "按专辑名")}
                      <ChevronDown size={14} />
                    </button>
                    {albumSortOpen && (
                      <div className="sort-menu album-sort-menu">
                        {ALBUM_SORT_OPTIONS.map((o) => (
                          <button
                            type="button"
                            key={o.value}
                            className={albumSort === o.value ? "on" : ""}
                            onClick={() => {
                              setAlbumSort(o.value);
                              try {
                                localStorage.setItem("senmusic.albumSort", o.value);
                              } catch {
                                /* ignore */
                              }
                              setAlbumSortOpen(false);
                            }}
                          >
                            {tr(o.label)}
                            {albumSort === o.value && <Check size={14} />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="album-search-box">
                    <Search size={15} />
                    <input
                      value={albumQuery}
                      onChange={(e) => setAlbumQuery(e.target.value)}
                      placeholder={tr("搜索专辑或艺术家...")}
                      aria-label={tr("搜索专辑或艺术家")}
                    />
                    {albumQuery && (
                      <button type="button" className="album-search-clear" onClick={() => setAlbumQuery("")} title={tr("清空")}>
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </>
              ) : nav.page === "songs" || nav.page === "favorites" || nav.page === "recent" || nav.page === "playlist" || (nav.page === "albums" && openAlbum) ? (
                <>
                  <div className="sort-wrap" ref={sortWrapRef}>
                    <button type="button" className="ghost-btn" onClick={() => setSortOpen((v) => !v)}>
                      {tr(SORT_OPTIONS.find((o) => o.value === sortMode)?.label || "默认排序")}
                      <ChevronDown size={14} />
                    </button>
                    {sortOpen && (
                      <div className="sort-menu">
                        {SORT_OPTIONS.map((o) => (
                          <button
                            type="button"
                            key={o.value}
                            className={sortMode === o.value ? "on" : ""}
                            onClick={() => {
                              setSortMode(o.value);
                              setSortOpen(false);
                            }}
                          >
                            {tr(o.label)}
                            {sortMode === o.value && <Check size={14} />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={"ghost-btn multi-toggle" + (selectMode ? " on" : "")}
                    onClick={() => {
                      setSelectMode((v) => !v);
                      setSelectedPaths(new Set());
                    }}
                  >
                    <Check size={14} /> {selectMode ? tr("退出多选") : tr("多选")}
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      const ids = currentList.rows.filter((t) => t.playable).map((t) => t.id);
                      if (!ids.length) return;
                      const start = shuffle ? ids[Math.floor(Math.random() * ids.length)] : ids[0];
                      playTrack(start, ids);
                    }}
                  >
                    <Play size={15} fill="currentColor" /> {tr("播放全部")}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {nav.page === "playlist" && openPlaylist && (
            <div className="playlist-tools">
              {renamingPlaylist === openPlaylist.id ? (
                <>
                  <input
                    className="text-input"
                    value={renameValue}
                    autoFocus
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") renamePlaylist(openPlaylist.id, renameValue);
                      else if (e.key === "Escape") setRenamingPlaylist(null);
                    }}
                  />
                  <button type="button" className="ghost-btn" onClick={() => renamePlaylist(openPlaylist.id, renameValue)}>
                    {tr("保存")}
                  </button>
                  <button type="button" className="ghost-btn" onClick={() => setRenamingPlaylist(null)}>
                    {tr("取消")}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      setRenamingPlaylist(openPlaylist.id);
                      setRenameValue(openPlaylist.name);
                    }}
                  >
                    {tr("重命名")}
                  </button>
                  <button
                    type="button"
                    className="ghost-btn danger"
                    onClick={() => {
                      setAppDialog({
                        kind: "confirm",
                        title: tr("删除歌单"),
                        message: tr("确定删除歌单「{name}」吗？", { name: openPlaylist.name }),
                        confirmText: tr("删除歌单"),
                        cancelText: tr("取消"),
                        danger: true,
                        onConfirm: () => {
                          deletePlaylist(openPlaylist.id);
                          setAppDialog(null);
                        },
                      });
                    }}
                  >
                    <Trash2 size={14} /> {tr("删除歌单")}
                  </button>
                </>
              )}
            </div>
          )}

          <div className="content-scroll" ref={contentScrollRef}>
            {nav.page !== "recent" &&
              (nav.page === "songs" ||
                nav.page === "favorites" ||
                nav.page === "playlist" ||
                (nav.page === "albums" && !!openAlbum)) && (
                <>
                  <div className="select-pop-wrap">
                    {selectMode && <div className="select-pop">{renderSelectBar("content-select-bar")}</div>}
                  </div>
                  {renderListOrnament(ornamentTag())}
                </>
              )}
            {nav.page === "recent" && (
              <div className="recent-page">
                <section className="recent-hero">
                  <div className="recent-hero-orbs" aria-hidden="true" />
                  <div className="recent-hero-icon" aria-hidden="true">
                    <History size={30} />
                  </div>
                  <div className="recent-hero-text">
                    <span className="recent-hero-eyebrow">LISTENING TRAIL · TORA MUSIC</span>
                    <h2>{tr("最近播放")}</h2>
                    <p>{tr("共 {count} 首歌曲 · 记录您的音乐足迹", { count: recentTracks.length })}</p>
                  </div>
                  <div className="recent-hero-eq" aria-hidden="true">
                    <i /><i /><i /><i /><i /><i /><i />
                  </div>
                  <svg className="recent-hero-waves" viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">
                    <path className="rw rw1" d="M-20 92 C 80 34, 150 132, 240 86 S 390 40, 470 84 S 580 118, 640 76" />
                    <path className="rw rw2" d="M-30 112 C 70 62, 160 146, 250 104 S 400 60, 490 100 S 590 128, 650 92" />
                    <path className="rw rw3" d="M-10 68 C 100 20, 170 110, 270 66 S 420 24, 500 64 S 600 104, 660 58" />
                    <path className="rw rw4" d="M-40 128 C 90 88, 180 156, 290 120 S 450 80, 540 116 S 620 136, 670 108" />
                  </svg>
                </section>
                <div className="recent-toolbar">
                  <div className="recent-toolbar-left">
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={!recentTracks.length}
                      onClick={() => {
                        const ids = recentTracks.filter((t) => t.playable).map((t) => t.id);
                        if (!ids.length) return;
                        const start = shuffle ? ids[Math.floor(Math.random() * ids.length)] : ids[0];
                        playTrack(start, ids);
                      }}
                    >
                      <Play size={15} fill="currentColor" /> {tr("播放全部")}
                    </button>
                    <button
                      type="button"
                      className="ghost-btn danger"
                      disabled={!recentPaths.length}
                      onClick={clearRecentHistory}
                    >
                      <Trash2 size={14} /> {tr("清空历史")}
                    </button>
                  </div>
                  <div className="recent-toolbar-right">
                    <div className="sort-wrap" ref={sortWrapRef}>
                      <button type="button" className="ghost-btn" onClick={() => setSortOpen((v) => !v)}>
                        {tr(SORT_OPTIONS.find((o) => o.value === sortMode)?.label || "默认排序")}
                        <ChevronDown size={14} />
                      </button>
                      {sortOpen && (
                        <div className="sort-menu">
                          {SORT_OPTIONS.map((o) => (
                            <button
                              type="button"
                              key={o.value}
                              className={sortMode === o.value ? "on" : ""}
                              onClick={() => {
                                setSortMode(o.value);
                                setSortOpen(false);
                              }}
                            >
                              {tr(o.label)}
                              {sortMode === o.value && <Check size={14} />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className={"ghost-btn recent-multi-toggle" + (selectMode ? " on" : "")}
                      onClick={() => {
                        setSelectMode((v) => !v);
                        setSelectedPaths(new Set());
                      }}
                    >
                      <Check size={14} /> {selectMode ? tr("退出多选") : tr("多选")}
                    </button>
                  </div>
                </div>
                <div className="select-pop-wrap">
                  {selectMode && <div className="select-pop">{renderSelectBar("recent-select-bar")}</div>}
                </div>
                {renderListOrnament(ornamentTag())}
                {loading && !tracks.length ? (
                  <div className="empty-state"><RefreshCw size={28} className="spin" /><p>{tr("正在扫描音乐库…")}</p></div>
                ) : recentTracks.length === 0 ? (
                  <div className="empty-state">
                    <History size={38} />
                    <p>{q ? tr("没有匹配的歌曲") : tr("暂无最近播放")}</p>
                  </div>
                ) : (
                  <div className="song-list recent-list">
                    {recentTracks.map((t, i) =>
                      renderRow(t, i, recentTracks.map((x) => x.id)),
                    )}
                  </div>
                )}
              </div>
            )}
            {nav.page === "home" && (
              <HomePage
                homeScale={homeScale}
                designW={HOME_DESIGN_W}
                designH={HOME_DESIGN_H}
                theme={theme}
                stats={stats}
                fmtTotal={fmtTotal}
                tracks={tracks}
                filteredTracks={filteredTracks}
                playTrack={playTrack}
                addMusicFolder={addMusicFolder}
                addMusicFiles={addMusicFiles}
                homeFeatured={homeFeatured}
                homeFeaturedIsCurrent={homeFeaturedIsCurrent}
                togglePlay={togglePlay}
                homeDailyTracks={homeDailyTracks}
                homeShelfTracks={homeShelfTracks}
                playing={playing}
                paused={paused}
                duration={duration}
                waveRefs={waveRefs}
                wavePaths={WAVE_PATHS}
                goSongs={() => go({ page: "songs" })}
              />
            )}

            {nav.page === "stats" && (
              <StatsPage
                stats={stats}
                playCounts={playCounts}
                onPlay={playTrack}
                fmtTotal={fmtTotal}
              />
            )}

            {nav.page === "albums" && !openAlbum && (
              <AlbumsPage
                albums={albums}
                albumSize={albumSize}
                albumQuery={albumQuery}
                loading={loading}
                goAlbum={stableGoAlbum}
              />
            )}

            {nav.page !== "home" && nav.page !== "stats" && nav.page !== "recent" && !(nav.page === "albums" && !openAlbum) && (
              <TrackListPage
                loading={loading}
                tracks={tracks}
                scanError={scanError}
                currentList={currentList}
                q={q}
                isSongsPage={nav.page === "songs"}
                openPlaylistId={nav.page === "playlist" ? openPlaylist?.id : undefined}
                addMusicFiles={stableAddMusicFiles}
                addMusicFolder={stableAddMusicFolder}
                filterList={stableFilterList}
                renderRow={stableRenderRow}
              />
            )}
          </div>
        </main>
      </div>

      {/* bottom player */}
      <footer className="playerbar">
        <div className="player-progress" onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          if (duration > 0) commitSeek(Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration)));
        }}>
          <PlaybackFill duration={duration} override={seekVal} />
        </div>
        <div className="pb-left">
          {currentTrack ? (
            <>
              <button
                type="button"
                className="pb-cover-btn"
                title={tr("进入沉浸播放")}
                onClick={() => {
                  setImmersiveOpen(true);
                }}
              >
                <Cover path={currentTrack.path} hasCover={currentTrack.has_cover} className="pb-cover" />
                <span className="pb-cover-expand" aria-hidden="true"><ChevronUp size={16} /></span>
              </button>
              <div className="pb-meta">
                <div className="pb-title" title={currentTrack.title}>{currentTrack.title || tr("未知歌曲")}</div>
                <div className="pb-artist" title={currentTrack.artist}>{currentTrack.artist || tr("未知歌手")}</div>
              </div>
              <button type="button" className={"pb-heart" + (isCurrentFav ? " on" : "")} title={tr("收藏")} onClick={() => toggleFavPath(currentTrack.path)}>
                <Heart size={17} fill={isCurrentFav ? "currentColor" : "none"} />
              </button>
            </>
          ) : (
            <div className="pb-meta"><div className="pb-title muted">{tr("未播放")}</div></div>
          )}
        </div>
        <div className="pb-center">
          <div className="pb-controls">
            <button type="button" className={"pb-icon" + (shuffle ? " on" : "")} title={tr("随机播放")} onClick={toggleShuffle}>
              <Shuffle size={17} />
            </button>
            <button type="button" className="pb-icon" title={tr("上一首")} onClick={handlePrev}>
              <SkipBack size={21} fill="currentColor" />
            </button>
            <button type="button" className="pb-play" title={playing && !paused ? tr("暂停") : tr("播放")} onClick={togglePlay}>
              {playing && !paused ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>
            <button type="button" className="pb-icon" title={tr("下一首")} onClick={handleNext}>
              <SkipForward size={21} fill="currentColor" />
            </button>
            <button type="button" className={"pb-icon" + (repeatMode === "all" ? " on" : "")} title={tr("列表循环")} onClick={toggleRepeatAll}>
              <Repeat size={17} />
            </button>
            <button type="button" className={"pb-icon" + (repeatMode === "one" ? " on" : "")} title={tr("单曲循环")} onClick={toggleRepeatOne}>
              <Repeat1 size={17} />
            </button>
          </div>
          <div className="pb-times">
            <PlaybackElapsed override={seekVal} />
            <div className="pb-timebar" onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              if (duration > 0) commitSeek(Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration)));
            }}>
              <PlaybackFill duration={duration} override={seekVal} />
            </div>
            <span>{fmtTime(duration || currentTrack?.duration || 0)}</span>
          </div>
        </div>
        <div className="pb-right">
          <button type="button" className={"pb-icon" + (miniModeOpen ? " on" : "")} title={tr("迷你模式")} disabled={!currentTrack} onClick={() => { if (!currentTrack) return; setMiniModeOpen((v) => !v); }}>
            <PictureInPicture2 size={17} />
          </button>
          <button type="button" className={"pb-icon" + (queueOpen ? " on" : "")} title={tr("播放队列")} onClick={() => { setQueueOpen((v) => !v); setLyricsOpen(false); }}>
            <ListMusic size={18} />
          </button>
          <button type="button" className={"pb-icon" + (lyricsOpen ? " on" : "")} title={tr("歌词")} onClick={() => { setLyricsOpen((v) => !v); setQueueOpen(false); }}>
            <Mic2 size={18} />
          </button>
          {desktopLyricsEnabled && (
            <button type="button" className={"pb-icon" + (desktopLyricsOpen ? " on" : "")} title={tr("桌面歌词")} onClick={() => setDesktopLyricsOpen((v) => !v)}>
              <MonitorSpeaker size={17} />
            </button>
          )}
          <button type="button" className="pb-icon" title={volume > 0 ? tr("静音") : tr("恢复音量")} onClick={toggleMute}>
            <Volume2 size={17} />
          </button>
          <div className="pb-vol-wrap" data-val={Math.round(Math.min(1, volume) * 100) + "%"}>
            <input
              className="pb-volume"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={Math.min(1, volume)}
              style={{ ['--vol' as any]: Math.round(Math.min(1, volume) * 100) + "%" }}
              onChange={(e) => changeVolume(Number(e.target.value))}
              aria-label={tr("音量")}
            />
          </div>
        </div>
      </footer>

      {/* immersive now playing */}
      {immersiveOpen && currentTrack && (
        <div className="imm-overlay">
          <div className="imm-backdrop" aria-hidden="true">
            <Cover path={currentTrack.path} hasCover={currentTrack.has_cover} className="imm-bg-cover" />
          </div>
          <div className="imm-aurora" aria-hidden="true" />
          <header className="imm-top">
            <button
              type="button"
              className="imm-top-btn"
              title={immFullscreen ? tr("退出全屏") : tr("全屏")}
              onClick={toggleImmFullscreen}
            >
              {immFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
            <div className="imm-brand-strip">
              <svg className="imm-brand-waves" viewBox="0 0 600 26" preserveAspectRatio="none" aria-hidden="true">
                <path className="ow1" d="M0 13 C 80 2, 150 24, 240 12 S 400 2, 480 12 S 560 20, 600 13" />
                <path className="ow2" d="M0 16 C 90 6, 160 26, 250 15 S 410 6, 490 15 S 570 22, 600 16" />
              </svg>
              <span className="imm-brand-line" />
              <span className="imm-brand-spark s1">✦</span>
              <span className="imm-brand-spark s2">✦</span>
              <span className="imm-brand-spark s3">✦</span>
              <span className="imm-brand">TORA MUSIC · NOW PLAYING</span>
            </div>
            <button type="button" className="imm-top-btn" title={tr("收起沉浸播放")} onClick={closeImmersive}>
              <ChevronDown size={20} />
            </button>
          </header>
          <div className="imm-body">
            <section className="imm-left">
              <div className="imm-cover-wrap">
                <Cover path={currentTrack.path} hasCover={currentTrack.has_cover} className="imm-cover" />
              </div>
              <div className="imm-meta">
                <h1 title={currentTrack.title}>{currentTrack.title || tr("未知歌曲")}</h1>
                <p title={currentTrack.artist}>
                  {currentTrack.artist || tr("未知歌手")}
                  {currentTrack.album ? ` · ${currentTrack.album}` : ""}
                </p>
              </div>
              <div className="imm-volume-row">
                <button type="button" className="imm-icon-btn" title={volume > 0 ? tr("静音") : tr("恢复音量")} onClick={toggleMute}>
                  <Volume2 size={17} />
                </button>
                <div className="imm-volume">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={Math.min(1, volume)}
                    style={{ ["--vol" as any]: Math.round(Math.min(1, volume) * 100) + "%" }}
                    onChange={(e) => changeVolume(Number(e.target.value))}
                    aria-label={tr("音量")}
                  />
                </div>
                <button
                  type="button"
                  className={"imm-icon-btn" + (repeatMode !== "off" ? " on" : "")}
                  title={
                    repeatMode === "one" ? tr("单曲循环") : repeatMode === "all" ? tr("列表循环") : tr("循环关闭")
                  }
                  onClick={() =>
                    setRepeatMode((m) => (m === "off" ? "all" : m === "all" ? "one" : "off"))
                  }
                >
                  {repeatMode === "one" ? <Repeat1 size={17} /> : <Repeat size={17} />}
                </button>
              </div>
              <div className="imm-progress-block">
                <div className="imm-times">
                  <PlaybackElapsed override={seekVal} />
                  <span>{fmtTime(duration || currentTrack.duration || 0)}</span>
                </div>
                <div
                  className="imm-progress"
                  onClick={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    if (duration > 0) {
                      commitSeek(
                        Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration)),
                      );
                    }
                  }}
                >
                  <PlaybackFill duration={duration || currentTrack.duration || 0} override={seekVal} />
                </div>
              </div>
              <div className="imm-transport">
                <button
                  type="button"
                  className={"imm-icon-btn" + (shuffle ? " on" : "")}
                  title={tr("随机播放")}
                  onClick={toggleShuffle}
                >
                  <Shuffle size={17} />
                </button>
                <button type="button" className="imm-trans-btn" title={tr("上一首")} onClick={handlePrev}>
                  <SkipBack size={23} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="imm-play-btn"
                  title={playing && !paused ? tr("暂停") : tr("播放")}
                  onClick={togglePlay}
                >
                  {playing && !paused ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
                </button>
                <button type="button" className="imm-trans-btn" title={tr("下一首")} onClick={handleNext}>
                  <SkipForward size={23} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className={"imm-icon-btn" + (isCurrentFav ? " on" : "")}
                  title={isCurrentFav ? tr("取消收藏") : tr("收藏")}
                  onClick={() => toggleFavPath(currentTrack.path)}
                >
                  <Heart size={17} fill={isCurrentFav ? "currentColor" : "none"} />
                </button>
              </div>
            </section>
            <section className="imm-right">
              <div className="imm-lyrics-head">
                <span><Mic2 size={15} /> {tr("歌词")}</span>
                <div>
                  <button type="button" className="imm-lyric-tool" onClick={() => setLyricOffset((v) => Math.max(-15, Number((v - 0.5).toFixed(1))))}>-0.5s</button>
                  <em>{lyricOffset > 0 ? `+${lyricOffset.toFixed(1)}` : lyricOffset.toFixed(1)}s</em>
                  <button type="button" className="imm-lyric-tool" onClick={() => setLyricOffset((v) => Math.min(15, Number((v + 0.5).toFixed(1))))}>+0.5s</button>
                  <button type="button" className="imm-lyric-tool" onClick={() => setLyricOffset(0)}>{tr("归零")}</button>
                  <button type="button" className="imm-lyric-tool" disabled={onlineLoading || !currentTrack} onClick={fetchOnlineLyrics}>
                    <Globe size={13} /> {onlineLoading ? tr("搜索中…") : tr("在线歌词")}
                  </button>
                </div>
              </div>
              {onlineMsg && <div className="imm-lyric-msg">{onlineMsg}</div>}
              {lyrics.length ? (
                <SyncedLyrics
                  lines={lyrics}
                  offset={lyricOffset}
                  onSeek={commitSeek}
                  className="imm-lyrics"
                  itemClassName="imm-lyric-line"
                />
              ) : (
                <div className="imm-lyrics">
                  <div className="imm-lyric-empty">
                    <Mic2 size={30} />
                    <p>{tr("暂无歌词")}</p>
                    <span>{tr("同目录放置同名 .lrc / .zh.lrc，或搜索在线歌词")}</span>
                    <button type="button" className="ghost-btn" disabled={onlineLoading || !currentTrack} onClick={fetchOnlineLyrics}>
                      {onlineLoading ? tr("搜索中…") : tr("搜索在线歌词")}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* queue panel */}
      {queueOpen && (
        <div className="float-panel queue-panel">
          <div className="float-head">
            <span><ListMusic size={15} /> {tr("播放队列")} <em>{tr("{count} 首", { count: queue.length })}</em></span>
            <div>
              <button type="button" className="text-btn" onClick={() => setQueue(currentId ? [currentId] : [])}>{tr("清空")}</button>
              <button type="button" className="panel-close" onClick={() => setQueueOpen(false)}>×</button>
            </div>
          </div>
          <div className="queue-list">
            {queue.map((id, i) => {
              const t = trackById.get(id);
              if (!t) return null;
              const act = id === currentId;
              return (
                <div
                  key={`${id}-${i}`}
                  className={"queue-row" + (act ? " active" : "")}
                  draggable
                  onDragStart={(e) => {
                    setQueueDragId(id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", id);
                  }}
                  onDragOver={(e) => {
                    if (queueDragId && queueDragId !== id) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    moveQueueItem(e.dataTransfer.getData("text/plain") || queueDragId, id);
                    setQueueDragId("");
                  }}
                  onDragEnd={() => setQueueDragId("")}
                  onClick={() => playTrackRef.current(id, queueRef.current)}
                >
                  <span className="q-idx">{act && playing && !paused ? "♪" : i + 1}</span>
                  <div className="q-main"><b>{t.title}</b><em>{t.artist || tr("未知歌手")}</em></div>
                  <span className="q-dur">{fmtTime(t.duration)}</span>
                  <button
                    type="button"
                    className="q-btn"
                    title={tr("下一首播放")}
                    onClick={(e) => {
                      e.stopPropagation();
                      playNextInQueue(id);
                    }}
                  >
                    <Play size={12} fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    className="q-btn"
                    title={tr("从队列移除")}
                    onClick={(e) => {
                      e.stopPropagation();
                      setQueue((prev) => prev.filter((x) => x !== id));
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}
            {!queue.length && <div className="mini-empty">{tr("队列为空")}</div>}
          </div>
        </div>
      )}

      {/* lyrics panel */}
      {lyricsOpen && (
        <div className="float-panel lyrics-panel">
          <div className="float-head">
            <span><Mic2 size={15} /> {tr("歌词")}</span>
            <div className="lyric-tools">
              <button type="button" className="text-btn" onClick={() => setLyricOffset((v) => Math.max(-15, Number((v - 0.5).toFixed(1))))}>-0.5s</button>
              <em>{lyricOffset > 0 ? `+${lyricOffset.toFixed(1)}` : lyricOffset.toFixed(1)}s</em>
              <button type="button" className="text-btn" onClick={() => setLyricOffset((v) => Math.min(15, Number((v + 0.5).toFixed(1))))}>+0.5s</button>
              <button type="button" className="text-btn" onClick={() => setLyricOffset(0)}>{tr("归零")}</button>
              <button type="button" className="text-btn" disabled={onlineLoading || !currentTrack} onClick={fetchOnlineLyrics}>
                <Globe size={13} /> {onlineLoading ? tr("搜索中…") : tr("在线歌词")}
              </button>
              <button type="button" className="panel-close" onClick={() => setLyricsOpen(false)}>×</button>
            </div>
          </div>
          {onlineMsg && <div className="lyric-msg">{onlineMsg}</div>}
          {lyrics.length ? (
            <SyncedLyrics
              lines={lyrics}
              offset={lyricOffset}
              onSeek={commitSeek}
              className="lyrics-body"
              itemClassName="lyric-line"
            />
          ) : (
            <div className="lyrics-body">
              <div className="lyric-empty">
                <p>{tr("暂无歌词")}</p>
                <span>{tr("同目录放置同名 .lrc / .zh.lrc，或搜索在线歌词")}</span>
                <button type="button" className="ghost-btn" disabled={onlineLoading || !currentTrack} onClick={fetchOnlineLyrics}>
                  {onlineLoading ? tr("搜索中…") : tr("搜索在线歌词")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* settings modal */}
      {settingsOpen && (
        <div className="modal-mask" onClick={() => setSettingsOpen(false)}>
          <div className="settings-modal settings-shell" onClick={(e) => e.stopPropagation()}>
            <aside className="settings-side">
              <div className="settings-side-head">
                <span>{tr("设置")}</span>
                <p>{tr("个性化您的音乐体验")}</p>
              </div>
              <nav className="settings-nav">
                {SETTINGS_TABS.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    className={"settings-nav-item" + (settingsTab === t.id ? " on" : "")}
                    onClick={() => setSettingsTab(t.id)}
                  >
                    {settingsTabIcon(t.id)}
                    <span>{t.id === "playback" ? tr("播放设置") : tr(t.label)}</span>
                  </button>
                ))}
              </nav>
              <div className="settings-side-foot">{language === "en" ? "TORA MUSIC" : "TORA MUSIC · 啸影音乐"}</div>
            </aside>
            <section className="settings-content">
              <div className="settings-content-head">
                <div>
                  <h2>{settingsTab === "playback" ? tr("播放设置") : tr(SETTINGS_TABS.find((t) => t.id === settingsTab)?.label || "设置")}</h2>
                  <p>{tr(SETTINGS_TABS.find((t) => t.id === settingsTab)?.desc || "")}</p>
                </div>
                <button type="button" className="panel-close" onClick={() => setSettingsOpen(false)}>
                  ×
                </button>
              </div>
              <div className="settings-scroll">
                {settingsTab === "appearance" && (
                <AppearancePanel
                  theme={theme}
                  setTheme={setTheme}
                  windowSize={windowSize}
                  applyWindowSize={applyWindowSize}
                  windowPresets={WINDOW_SIZE_PRESETS}
                  iconVariant={iconVariant}
                  setIconVariant={setIconVariant}
                  iconVariants={ICON_VARIANTS}
                  setBooleanPref={setBooleanPref}
                  desktopLyricsEnabled={desktopLyricsEnabled}
                  setDesktopLyricsEnabled={setDesktopLyricsEnabled}
                  desktopLyricsOpen={desktopLyricsOpen}
                  setDesktopLyricsOpen={setDesktopLyricsOpen}
                  statsEnabled={statsEnabled}
                  setStatsEnabled={setStatsEnabled}
                  recentEnabled={recentEnabled}
                  setRecentEnabled={setRecentEnabled}
                  currentPage={nav.page}
                  goHome={() => go({ page: "home" })}
                />
                )}
                {settingsTab === "lyrics" && (
                  <LyricsPanel lyricOffset={lyricOffset} setLyricOffset={setLyricOffset} />
                )}
                {settingsTab === "audio" && (
                <AudioPanel
                  wasapiEngine={wasapiEngine}
                  setWasapiEngine={setWasapiEngine}
                  audioEngine={audioEngine}
                  gapless={gapless}
                  setGapless={setGapless}
                  eqEnabled={eqEnabled}
                  setEqEnabled={setEqEnabled}
                  eqPanelOpen={eqPanelOpen}
                  setEqPanelOpen={setEqPanelOpen}
                  eqPresets={EQ_PRESETS}
                  eqLabels={EQ_LABELS}
                  eqBands={eqBands}
                  setEqBands={setEqBands}
                  eqPreamp={eqPreamp}
                  setEqPreamp={setEqPreamp}
                  paramEqOpen={paramEqOpen}
                  setParamEqOpen={setParamEqOpen}
                  paramEqBands={paramEqBands}
                  setParamEqBands={setParamEqBands}
                  updateParamEq={updateParamEq}
                  deviceName={deviceName}
                  setDeviceName={setDeviceName}
                  devices={devices}
                  replayGainOn={replayGainOn}
                  setReplayGainOn={setReplayGainOn}
                />
                )}
                {settingsTab === "playback" && (
                  <PlaybackPanel
                  autoPlay={autoPlay}
                  setAutoPlay={setAutoPlay}
                  rememberPosition={rememberPosition}
                  setRememberPosition={setRememberPosition}
                  crossfadeMs={crossfadeMs}
                  setCrossfadeMs={setCrossfadeMs}
                  crossfadeOptions={CROSSFADE_OPTIONS}
                  />
                )}
                {settingsTab === "library" && (
                <LibraryPanel
                  entries={entries}
                  addMusicFiles={addMusicFiles}
                  addMusicFolder={addMusicFolder}
                  setScanVer={setScanVer}
                  saveEntries={saveEntries}
                  autoScan={autoScan}
                  setAutoScan={setAutoScan}
                  scanFrequency={scanFrequency}
                  setScanFrequency={setScanFrequency}
                  lyricsDir={lyricsDir}
                  setLyricsDir={setLyricsDir}
                  openFsPicker={openFsPicker}
                  coverStats={coverStats}
                  cacheStats={cacheStats}
                  setAppDialog={setAppDialog}
                  validateMusicCache={validateMusicCache}
                  clearMusicCache={clearMusicCache}
                  hiddenCount={hiddenCount}
                  clearHiddenList={clearHiddenList}
                  testEmbeddedLyrics={testEmbeddedLyrics}
                  clearCoverCache={clearCoverCache}
                />
                )}
                {settingsTab === "desktopLyrics" && (
                  <DesktopLyricsPanel
                  desktopLyricsEnabled={desktopLyricsEnabled}
                  setDesktopLyricsEnabled={setDesktopLyricsEnabled}
                  desktopLyricsOpen={desktopLyricsOpen}
                  setDesktopLyricsOpen={setDesktopLyricsOpen}
                  setBooleanPref={setBooleanPref}
                  layout={desktopLyricLayout}
                  setLayout={setDesktopLyricLayout}
                  layouts={DESKTOP_LYRIC_LAYOUTS}
                  highlight={desktopLyricHighlight}
                  setHighlight={setDesktopLyricHighlight}
                  fontColor={desktopLyricFontColor}
                  setFontColor={setDesktopLyricFontColor}
                  opacity={desktopLyricOpacity}
                  setOpacity={setDesktopLyricOpacity}
                  fontSize={desktopLyricFontSize}
                  setFontSize={setDesktopLyricFontSize}
                  />
                )}
                {settingsTab === "mini" && (
                  <MiniPanel
                  canEnterMini={!!currentTrack}
                  onEnterMini={() => {
                  setSettingsOpen(false);
                  setMiniModeOpen(true);
                  }}
                  theme={theme}
                  setFontLight={setMiniFontColorLight}
                  setHighlightLight={setMiniHighlightColorLight}
                  setFontDark={setMiniFontColorDark}
                  setHighlightDark={setMiniHighlightColorDark}
                  themeFont={miniThemeFont}
                  themeHighlight={miniThemeHighlight}
                  fontSize={miniFontSize}
                  setFontSize={setMiniFontSize}
                  defaults={MINI_DEFAULTS}
                  defaultFontSize={MINI_DEFAULT_FONT_SIZE}
                  />
                )}
                {settingsTab === "advanced" && (
                  <AdvancedPanel
                  hardwareAcceleration={hardwareAcceleration}
                  hardwareAccelChanged={hardwareAccelChanged}
                  toggleHardwareAcceleration={toggleHardwareAcceleration}
                  dataDirPath={dataDirPath}
                  clearCoverCache={clearCoverCache}
                  applyWindowSize={applyWindowSize}
                  setAppDialog={setAppDialog}
                  closeAction={closeAction}
                  setCloseAction={changeCloseAction}
                  />
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 关闭主窗口选择弹窗 */}
      {closePromptOpen && (
        <div className="modal-mask" onClick={() => setClosePromptOpen(false)}>
          <div className="small-modal app-dialog close-choice-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="app-dialog-head">
              <span className="app-dialog-icon">
                <AlertTriangle size={19} />
              </span>
              <h2>{tr("关闭 TORA MUSIC？")}</h2>
              <button type="button" className="panel-close" onClick={() => setClosePromptOpen(false)}>
                ×
              </button>
            </div>
            <div className="app-dialog-body">
              {tr("请选择关闭方式：最小化到托盘可保留播放与托盘图标，随时恢复；直接退出将关闭软件。")}
            </div>
            <label className="close-remember">
              <input
                type="checkbox"
                checked={closeRemember}
                onChange={(e) => setCloseRemember(e.target.checked)}
              />
              <span>{tr("记住我的选择")}</span>
              <em>{tr("可在 设置 → 高级 → 关闭主窗口时 修改")}</em>
            </label>
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={() => setClosePromptOpen(false)}>
                {tr("取消")}
              </button>
              <button type="button" className="primary-btn" onClick={() => handleCloseDecision("tray")}>
                {tr("最小化到托盘")}
              </button>
              <button type="button" className="ghost-btn close-quit-btn" onClick={() => handleCloseDecision("quit")}>
                {tr("退出软件")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* delete songs modal */}
      {deleteDialogOpen && (
        <div
          className="modal-mask"
          onClick={() => {
            if (!deleting) setDeleteDialogOpen(false);
          }}
        >
          <div className="small-modal delete-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>{tr("删除歌曲")}</h2>
              <button
                type="button"
                className="panel-close"
                disabled={deleting}
                onClick={() => setDeleteDialogOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="delete-confirm-text">
              {tr("确定删除选中的")} <b>{deletePaths.length}</b> {tr("首歌曲吗？")}
            </div>
            <label className="delete-check">
              <input
                type="checkbox"
                checked={deleteSource}
                disabled={deleting}
                onChange={(e) => setDeleteSource(e.target.checked)}
              />
              <span>
                <strong>{tr("同时删除数据源（源文件）")}</strong>
                <em>{tr("勾选后将从磁盘永久删除，不可恢复；不勾选只从播放器移除")}</em>
              </span>
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="ghost-btn"
                disabled={deleting}
                onClick={() => setDeleteDialogOpen(false)}
              >
                {tr("取消")}
              </button>
              <button
                type="button"
                className={"primary-btn" + (deleteSource ? " danger" : "")}
                disabled={deleting}
                onClick={confirmDeleteTracks}
              >
                {deleting ? tr("处理中…") : deleteSource ? tr("删除源文件并移除") : tr("仅从播放器移除")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* folder / file picker modal */}
      {folderPickerOpen && (
        <div className="modal-mask folder-picker-mask" onClick={() => setFolderPickerOpen(false)}>
          <div className="folder-picker-modal" onClick={(e) => e.stopPropagation()}>
            <div className="folder-picker-head">
              <div className="folder-picker-title">
                <span className="folder-picker-icon">
                  {fsPickerPurpose === "lyrics" ? <FileText size={18} /> : fsPickerMode === "folder" ? <FolderOpen size={18} /> : <Music2 size={18} />}
                </span>
                <div>
                  <h2>{fsPickerPurpose === "lyrics" ? tr("选择本地歌词目录") : fsPickerMode === "folder" ? tr("添加音乐目录") : tr("添加音乐")}</h2>
                  <p>
                    {fsPickerPurpose === "lyrics"
                      ? tr("选择包含 .lrc 歌词文件的文件夹；同目录同名 .lrc 仍优先")
                      : fsPickerMode === "folder"
                        ? tr("选择一个包含音乐的文件夹，或在这里新建文件夹")
                        : tr("选择一个或多个音频文件，可随时切换文件夹")}
                  </p>
                </div>
              </div>
              <button type="button" className="panel-close" onClick={() => setFolderPickerOpen(false)}>×</button>
            </div>
            <div className="folder-picker-body">
              <aside className="folder-picker-side">
                <div className="folder-side-label">{tr("快速位置")}</div>
                {folderRoots.map((r) => (
                  <button
                    type="button"
                    key={r.kind + "|" + r.path}
                    className={
                      "folder-root" +
                      (folderPath && folderPath.toLowerCase().startsWith(r.path.toLowerCase()) ? " active" : "")
                    }
                    onClick={() => loadFolder(r.path)}
                    title={r.path}
                  >
                    {renderFolderRootIcon(r.kind)}
                    <span>{r.name}</span>
                  </button>
                ))}
              </aside>
              <div className="folder-picker-main">
                <div className="folder-pathbar">
                  <button
                    type="button"
                    className="folder-nav-btn"
                    disabled={!folderParent || folderLoading}
                    onClick={() => folderParent && loadFolder(folderParent)}
                    title={tr("上一级")}
                  >
                    <ArrowUp size={15} />
                  </button>
                  <input
                    className="text-input folder-path-input"
                    value={folderDraft}
                    onChange={(e) => setFolderDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") loadFolder(folderDraft);
                    }}
                    placeholder={tr("输入文件夹路径后回车")}
                    aria-label={tr("当前路径")}
                  />
                  <button
                    type="button"
                    className="ghost-btn folder-go-btn"
                    disabled={folderLoading}
                    onClick={() => loadFolder(folderDraft)}
                  >
                    <RefreshCw size={13} /> {tr("前往")}
                  </button>
                </div>
                <div className="folder-list">
                  {folderLoading ? (
                    <div className="folder-empty"><RefreshCw size={26} className="spin" /><p>{tr("正在读取文件夹…")}</p></div>
                  ) : folderError ? (
                    <div className="folder-empty folder-error"><AlertTriangle size={26} /><p>{folderError}</p></div>
                  ) : folderDirs.length || (fsPickerMode === "files" && pickerFileItems.length) ? (
                    <>
                      {folderDirs.map((d) => (
                        <button
                          type="button"
                          key={d.path}
                          className="folder-item"
                          onClick={() => loadFolder(d.path)}
                          title={d.path}
                        >
                          <Folder size={17} />
                          <span>{d.name}</span>
                          <ChevronRight size={14} className="folder-item-arrow" />
                        </button>
                      ))}
                      {fsPickerMode === "files" && pickerFileItems.length > 0 && (
                        <>
                          <div className="folder-section-label">{tr("音频文件 ·")} {pickerFileItems.length}</div>
                          {pickerFileItems.map((f) => {
                            const sel = selectedFilePaths.has(f.path);
                            return (
                              <button
                                type="button"
                                key={f.path}
                                className={"folder-item file-item" + (sel ? " selected" : "")}
                                onClick={() => toggleSelectedFile(f.path)}
                                title={f.path}
                              >
                                <span className={"file-check" + (sel ? " on" : "")}>
                                  {sel && <Check size={12} />}
                                </span>
                                <Music2 size={16} />
                                <span className="file-name">{f.name}</span>
                                <em className="file-size">{fmtFileSize(f.size)}</em>
                              </button>
                            );
                          })}
                        </>
                      )}
                      {fsPickerMode === "files" && pickerFileItems.length === 0 && (
                        <div className="folder-empty folder-empty-inline">
                          <p>{tr("此文件夹下没有音频文件")}</p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="folder-empty">
                      {fsPickerMode === "folder" ? <FolderOpen size={30} /> : <Music2 size={30} />}
                      <p>{fsPickerMode === "folder" ? tr("此文件夹下没有子文件夹") : tr("此文件夹下没有音频文件")}</p>
                    </div>
                  )}
                </div>
                <div className="folder-current" title={folderPath}>
                  {fsPickerMode === "folder" ? tr("当前选择：") : tr("当前目录：")}
                  <b>{folderPath || "—"}</b>
                </div>
              </div>
            </div>
            <div className="folder-picker-foot">
              {fsPickerMode === "folder" ? (
                <div className="folder-new-row">
                  <input
                    className="text-input folder-new-input"
                    value={folderNewName}
                    onChange={(e) => setFolderNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") createFolderHere();
                    }}
                    placeholder={tr("新建文件夹名称")}
                  />
                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={!folderNewName.trim() || folderCreating || !folderPath}
                    onClick={createFolderHere}
                  >
                    <FolderPlus size={14} /> {folderCreating ? tr("创建中…") : tr("新建文件夹")}
                  </button>
                </div>
              ) : (
                <div className="file-select-actions">
                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={!pickerFileItems.length}
                    onClick={() => {
                      setSelectedFilePaths(new Set(pickerFileItems.map((f) => f.path)));
                    }}
                  >
                    {tr("全选")}
                  </button>
                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={!selectedFilePaths.size}
                    onClick={() => setSelectedFilePaths(new Set())}
                  >
                    {tr("取消全选")}
                  </button>
                  <span>{tr("已选 {count} 首", { count: selectedFilePaths.size })}</span>
                </div>
              )}
              <div className="folder-picker-actions">
                <button type="button" className="ghost-btn" onClick={() => setFolderPickerOpen(false)}>
                  {tr("取消")}
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={
                    fsPickerMode === "folder"
                      ? !folderPath || folderLoading
                      : !selectedFilePaths.size || folderLoading
                  }
                  onClick={confirmFolderPicker}
                >
                  <Check size={14} />{" "}
                  {fsPickerMode === "folder"
                    ? tr("选择此文件夹")
                    : `${tr("添加所选")}${selectedFilePaths.size ? ` (${selectedFilePaths.size})` : ""}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* app confirm / alert modal */}
      {appDialog && (
        <div className="modal-mask" onClick={() => setAppDialog(null)}>
          <div className="small-modal app-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head app-dialog-head">
              <span className={"app-dialog-icon" + (appDialog.danger ? " danger" : "")}>
                <AlertTriangle size={19} />
              </span>
              <h2>{appDialog.title}</h2>
              <button type="button" className="panel-close" onClick={() => setAppDialog(null)}>
                ×
              </button>
            </div>
            <div className="app-dialog-body">{appDialog.message}</div>
            <div className="modal-actions">
              {appDialog.kind === "confirm" && (
                <button type="button" className="ghost-btn" onClick={() => setAppDialog(null)}>
                  {appDialog.cancelText || tr("取消")}
                </button>
              )}
              <button
                type="button"
                className={"primary-btn" + (appDialog.danger ? " danger" : "")}
                onClick={() => {
                  if (appDialog.onConfirm) appDialog.onConfirm();
                  else setAppDialog(null);
                }}
              >
                {appDialog.confirmText || tr("确定")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* create playlist modal */}
      {newPlaylistOpen && (
        <div className="modal-mask" onClick={() => setNewPlaylistOpen(false)}>
          <div className="small-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><h2>{tr("创建新歌单")}</h2><button type="button" className="panel-close" onClick={() => setNewPlaylistOpen(false)}>×</button></div>
            <input
              className="text-input"
              autoFocus
              placeholder={tr("歌单名称")}
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const id = createPlaylist(newPlaylistName);
                  setNewPlaylistOpen(false);
                  setNewPlaylistName("");
                  go({ page: "playlist", playlistId: id });
                }
              }}
            />
            <div className="modal-actions">
              <button type="button" className="ghost-btn" onClick={() => setNewPlaylistOpen(false)}>{tr("取消")}</button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  const id = createPlaylist(newPlaylistName);
                  setNewPlaylistOpen(false);
                  setNewPlaylistName("");
                  go({ page: "playlist", playlistId: id });
                }}
              >
                {tr("创建")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* add-to-playlist picker */}
      {pickerPaths && (
        <div className="modal-mask" onClick={() => setPickerPaths(null)}>
          <div className="small-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>{tr("添加到歌单")}</h2>
              <button type="button" className="panel-close" onClick={() => setPickerPaths(null)}>×</button>
            </div>
            <div className="picker-sub">{tr("已选 {count} 首歌曲", { count: pickerPaths.length })}</div>
            <div className="picker-list">
              {playlists.map((p) => {
                const has = pickerPaths.length > 0 && pickerPaths.every((x) => p.paths.includes(x));
                return (
                  <button
                    type="button"
                    key={p.id}
                    className={"picker-item" + (has ? " has" : "")}
                    onClick={() => {
                      addPathsToPlaylist(p.id, pickerPaths);
                      setPickerPaths(null);
                      if (selectMode) {
                        setSelectMode(false);
                        setSelectedPaths(new Set());
                      }
                    }}
                  >
                    <ListMusic size={15} /> <span>{p.name}</span><em>{tr("{count} 首", { count: p.paths.length })}</em>
                    {has && <Check size={14} />}
                  </button>
                );
              })}
              {!playlists.length && <div className="mini-empty">{tr("还没有歌单")}</div>}
            </div>
            <div className="picker-new">
              <input
                className="text-input"
                placeholder={tr("新歌单名称")}
                value={plNewName}
                onChange={(e) => setPlNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    createPlaylist(plNewName, pickerPaths);
                    setPickerPaths(null);
                    setPlNewName("");
                  }
                }}
              />
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  createPlaylist(plNewName, pickerPaths);
                  setPickerPaths(null);
                  setPlNewName("");
                }}
              >
                {tr("新建并添加")}
              </button>
            </div>
          </div>
        </div>
      )}

      {audioErr && (
        <div className="toast" onClick={() => setAudioErr("")}>
          {audioErr}
        </div>
      )}
    </div>
  );
}
