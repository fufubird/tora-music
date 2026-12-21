import { invoke } from "@tauri-apps/api/core";

export const coverCache = new Map<string, string>();
const coverQueue: (() => void)[] = [];
let coverActive = 0;
const COVER_CONC = 12;
export function requestCover(path: string, cb: (url: string) => void): () => void {
  const cached = coverCache.get(path);
  if (cached) {
    cb(cached);
    return () => {};
  }
  let cancelled = false;
  const run = () => {
    coverActive++;
    invoke<string>("music_cover", { path })
      .then((u) => {
        if (u) coverCache.set(path, u);
      })
      .catch(() => {})
      .finally(() => {
        coverActive--;
        const nx = coverQueue.shift();
        if (nx) nx();
        if (!cancelled) cb(coverCache.get(path) || "");
      });
  };
  if (coverActive >= COVER_CONC) coverQueue.push(run);
  else run();
  return () => {
    cancelled = true;
  };
}

/* ---------- 封面持久缓存（IndexedDB 缩略图，首次慢、之后秒开） ---------- */
const COVER_DB = "senmusic-covers";
const COVER_STORE = "covers";
let coverDbPromise: Promise<IDBDatabase> | null = null;
export function openCoverDb(): Promise<IDBDatabase> {
  if (!coverDbPromise) {
    coverDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(COVER_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(COVER_STORE)) db.createObjectStore(COVER_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    coverDbPromise.catch(() => {
      coverDbPromise = null;
    });
  }
  return coverDbPromise;
}

export async function getCoverCacheStats(): Promise<{ count: number; bytes: number }> {
  try {
    const db = await openCoverDb();
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(COVER_STORE, "readonly");
        const store = tx.objectStore(COVER_STORE);
        let count = 0;
        let bytes = 0;
        const req = store.openCursor();
        req.onsuccess = () => {
          const cur = req.result;
          if (!cur) return;
          count += 1;
          if (typeof cur.value === "string") bytes += cur.value.length;
          cur.continue();
        };
        tx.oncomplete = () => resolve({ count, bytes });
        tx.onerror = () => resolve({ count, bytes });
      } catch {
        resolve({ count: 0, bytes: 0 });
      }
    });
  } catch {
    return { count: 0, bytes: 0 };
  }
}

let coverDiskMap: Map<string, string> | null = null;
let coverDiskPromise: Promise<Map<string, string>> | null = null;
export function loadCoverCache(): Promise<Map<string, string>> {
  if (coverDiskMap) return Promise.resolve(coverDiskMap);
  if (!coverDiskPromise) {
    coverDiskPromise = (async () => {
      const map = new Map<string, string>();
      try {
        const db = await openCoverDb();
        await new Promise<void>((resolve) => {
          try {
            const tx = db.transaction(COVER_STORE, "readonly");
            const store = tx.objectStore(COVER_STORE);
            const reqK = store.getAllKeys();
            const reqV = store.getAll();
            tx.oncomplete = () => {
              const keys = (reqK.result || []) as IDBValidKey[];
              const vals = (reqV.result || []) as any[];
              keys.forEach((k, i) => {
                if (typeof k === "string" && typeof vals[i] === "string") map.set(k, vals[i]);
              });
              resolve();
            };
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
          } catch {
            resolve();
          }
        });
      } catch {
        /* ignore */
      }
      coverDiskMap = map;
      return map;
    })();
  }
  return coverDiskPromise;
}
export async function saveCoverThumb(path: string, dataUrl: string) {
  if (coverDiskMap) coverDiskMap.set(path, dataUrl);
  try {
    const db = await openCoverDb();
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(COVER_STORE, "readwrite");
        tx.objectStore(COVER_STORE).put(dataUrl, path);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    /* ignore */
  }
}
export function makeCoverThumb(dataUrl: string, max = 320): Promise<string> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || 1) * scale));
          const h = Math.max(1, Math.round((img.height || 1) * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          let out = canvas.toDataURL("image/webp", 0.82);
          if (!out.startsWith("data:image/webp")) out = canvas.toDataURL("image/jpeg", 0.82);
          resolve(out.length < dataUrl.length ? out : dataUrl);
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch {
      resolve(dataUrl);
    }
  });
}
// 页面启动即开始加载磁盘封面缓存
void loadCoverCache();

/** 关闭 IndexedDB 连接并真正删除封面缓存（修复 deleteDatabase 被 blocked 的问题） */
export async function deleteCoverCacheDb() {
  try {
    if (coverDbPromise) {
      try {
        (await coverDbPromise).close();
      } catch {
        /* ignore */
      }
      coverDbPromise = null;
    }
    coverCache.clear();
    coverDiskMap = null;
    coverDiskPromise = null;
    coverQueue.length = 0;
    coverActive = 0;
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(COVER_DB);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  } catch {
    /* ignore */
  }
}
