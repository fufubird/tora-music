/** 音乐收藏：存储到 IndexedDB（避免占用已很紧张的 LocalStorage）。路径作为唯一键。 */

const DB_NAME = "senmusic";
const STORE = "kv";
const KEY = "favorites";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadMusicFavorites(): Promise<string[]> {
  try {
    const db = await openDb();
    return await new Promise<string[]>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(KEY);
        req.onsuccess = () => {
          const v = req.result;
          resolve(Array.isArray(v) ? v.filter((x: any) => typeof x === "string") : []);
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  } catch {
    return [];
  }
}

export async function saveMusicFavorites(paths: string[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(paths, KEY);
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


const PLAY_KEY = "playcounts";

export async function loadMusicPlayCounts(): Promise<Record<string, number>> {
  try {
    const db = await openDb();
    return await new Promise<Record<string, number>>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(PLAY_KEY);
        req.onsuccess = () => {
          const v = req.result;
          const out: Record<string, number> = {};
          if (v && typeof v === "object" && !Array.isArray(v)) {
            for (const [k, n] of Object.entries(v as Record<string, any>)) {
              if (typeof n === "number" && Number.isFinite(n) && n > 0) out[k] = n;
            }
          }
          resolve(out);
        };
        req.onerror = () => resolve({});
      } catch {
        resolve({});
      }
    });
  } catch {
    return {};
  }
}

export async function saveMusicPlayCounts(
  counts: Record<string, number>,
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(counts, PLAY_KEY);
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


const PREFS_KEY = "prefs";

export async function loadMusicPrefs(): Promise<Record<string, any>> {
  try {
    const db = await openDb();
    return await new Promise<Record<string, any>>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(PREFS_KEY);
        req.onsuccess = () => {
          const v = req.result;
          const out: Record<string, any> = {};
          if (v && typeof v === "object" && !Array.isArray(v)) {
            for (const [k, val] of Object.entries(v as Record<string, any>)) {
              out[k] = val;
            }
          }
          resolve(out);
        };
        req.onerror = () => resolve({});
      } catch {
        resolve({});
      }
    });
  } catch {
    return {};
  }
}

export async function saveMusicPrefs(prefs: Record<string, any>): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(prefs, PREFS_KEY);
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

/** 只更新播放位置：在同一个事务里读改写，避免周期性进度保存覆盖其他偏好。 */
export async function saveMusicPosition(position: number): Promise<void> {
  if (!Number.isFinite(position) || position < 0) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const req = store.get(PREFS_KEY);
        req.onsuccess = () => {
          const current =
            req.result && typeof req.result === "object" && !Array.isArray(req.result)
              ? req.result
              : {};
          store.put({ ...current, position }, PREFS_KEY);
        };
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


export type MusicPlaylist = {
  id: string;
  name: string;
  paths: string[];
  createdAt: number;
  updatedAt: number;
};

const RECENT_KEY = "recent";
const PLAYLISTS_KEY = "playlists";

async function getKey<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openDb();
    return await new Promise<T>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve((req.result as T) ?? fallback);
        req.onerror = () => resolve(fallback);
      } catch {
        resolve(fallback);
      }
    });
  } catch {
    return fallback;
  }
}

async function putKey(key: string, value: any): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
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

export async function loadMusicRecent(): Promise<string[]> {
  const v = await getKey<any>(RECENT_KEY, []);
  if (!Array.isArray(v)) return [];
  return v.filter((x: any) => typeof x === "string").slice(0, 200);
}

export async function saveMusicRecent(paths: string[]): Promise<void> {
  await putKey(RECENT_KEY, paths.slice(0, 200));
}

export async function loadMusicPlaylists(): Promise<MusicPlaylist[]> {
  const v = await getKey<any>(PLAYLISTS_KEY, []);
  if (!Array.isArray(v)) return [];
  const out: MusicPlaylist[] = [];
  for (const p of v) {
    if (!p || typeof p !== "object") continue;
    if (typeof p.id !== "string" || typeof p.name !== "string") continue;
    const paths = Array.isArray(p.paths)
      ? p.paths.filter((x: any) => typeof x === "string")
      : [];
    out.push({
      id: p.id,
      name: p.name,
      paths,
      createdAt: Number(p.createdAt) || Date.now(),
      updatedAt: Number(p.updatedAt) || Date.now(),
    });
  }
  return out;
}

export async function saveMusicPlaylists(list: MusicPlaylist[]): Promise<void> {
  await putKey(PLAYLISTS_KEY, list);
}
