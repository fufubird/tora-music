import type { Dispatch, SetStateAction } from "react";
import { FilePlus2, FolderPlus, RefreshCw, X } from "lucide-react";
import GlassSelect from "../../components/GlassSelect";
import { SCAN_FREQ_OPTIONS, type ScanFrequency } from "../../hooks/useAutoScan";
import { useI18n } from "../../i18n";

type AppDialog = {
  kind: "confirm" | "alert";
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  onConfirm?: () => void;
};
type MusicCacheStats = { count: number; totalSize: number; ageDays: number; cachePath: string };
type Props = {
  entries: string[];
  addMusicFiles: () => void;
  addMusicFolder: () => void;
  setScanVer: Dispatch<SetStateAction<number>>;
  saveEntries: (next: string[]) => void;
  autoScan: boolean;
  setAutoScan: Dispatch<SetStateAction<boolean>>;
  scanFrequency: ScanFrequency;
  setScanFrequency: Dispatch<SetStateAction<ScanFrequency>>;
  lyricsDir: string;
  setLyricsDir: Dispatch<SetStateAction<string>>;
  openFsPicker: (mode: "folder" | "files", purpose?: "library" | "lyrics") => void;
  coverStats: { count: number; bytes: number };
  cacheStats: MusicCacheStats;
  setAppDialog: (dialog: AppDialog | null) => void;
  validateMusicCache: () => void | Promise<void>;
  clearMusicCache: () => void;
  hiddenCount: number;
  clearHiddenList: () => void;
  testEmbeddedLyrics: () => void;
  clearCoverCache: () => void | Promise<void>;
};

export default function LibraryPanel({
  entries, addMusicFiles, addMusicFolder, setScanVer, saveEntries, autoScan, setAutoScan, scanFrequency, setScanFrequency, lyricsDir, setLyricsDir, openFsPicker, coverStats, cacheStats, setAppDialog, validateMusicCache, clearMusicCache, hiddenCount, clearHiddenList, testEmbeddedLyrics, clearCoverCache,
}: Props) {
  const { t } = useI18n();
  return (
                  <>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("音乐文件夹")}</h3>
                          <p>{t("添加包含音乐文件的文件夹，支持多个文件夹；也可以单独添加音频文件")}</p>
                        </div>
                        <div className="lib-head-actions">
                          <button type="button" className="primary-btn" onClick={addMusicFolder}>
                            <FolderPlus size={14} /> {t("添加文件夹")}
                          </button>
                          <button type="button" className="ghost-btn" onClick={addMusicFiles}>
                            <FilePlus2 size={14} /> {t("添加音乐文件")}
                          </button>
                        </div>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("已添加的文件夹")}</h3>
                          <p>{t("已添加 {count} 项（文件夹或音频文件）", { count: entries.length })}</p>
                        </div>
                        <button
                          type="button"
                          className="ghost-btn"
                          disabled={!entries.length}
                          onClick={() => setScanVer((v) => v + 1)}
                        >
                          <RefreshCw size={14} /> {t("重新扫描")}
                        </button>
                      </div>
                      <div className="lib-entries">
                        {entries.map((e, i) => (
                          <div className="lib-entry" key={`${e}-${i}`}>
                            <span title={e}>{e}</span>
                            <button type="button" title={t("移除")} onClick={() => saveEntries(entries.filter((_, j) => j !== i))}>
                              <X size={14} />
                            </button>
                          </div>
                        ))}
                        {!entries.length && <div className="mini-empty">{t("还没有添加音乐目录")}</div>}
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("自动扫描")}</b>
                          <span>{t("定期自动扫描音乐文件夹中的新文件")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={autoScan}
                          className={"settings-switch" + (autoScan ? " on" : "")}
                          onClick={() => setAutoScan((v) => !v)}
                        >
                          <i />
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("扫描频率")}</h3>
                          <p>{t("设置自动扫描的时间间隔")}</p>
                        </div>
                        <GlassSelect
                          className="lib-select"
                          value={scanFrequency}
                          disabled={!autoScan}
                          onChange={(v) => setScanFrequency(v as ScanFrequency)}
                          ariaLabel={t("扫描频率")}
                          options={SCAN_FREQ_OPTIONS.map((o) => ({ value: o.id, label: t(o.label) }))}
                        />
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("本地歌词目录")}</h3>
                          <p>{t("选择包含歌词文件（.lrc）的文件夹；同目录同名 .lrc 仍优先")}</p>
                        </div>
                        <div className="lib-head-actions">
                          <span className="lib-path-mini" title={lyricsDir}>{lyricsDir || t("未选择")}</span>
                          <button
                            type="button"
                            className="primary-btn"
                            onClick={() => openFsPicker("folder", "lyrics")}
                          >
                            {t("选择文件夹")}
                          </button>
                          {lyricsDir && (
                            <button type="button" className="ghost-btn" onClick={() => setLyricsDir("")}>
                              {t("清除")}
                            </button>
                          )}
                        </div>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("封面缓存")}</h3>
                          <p>{t("应用内 IndexedDB（senmusic-covers，320px WebP）· 已缓存 {count} 张，约 {size} MB", { count: coverStats.count, size: (coverStats.bytes / 1048576).toFixed(2) })}</p>
                        </div>
                        <button type="button" className="ghost-btn" onClick={clearCoverCache}>
                          {t("清除封面缓存")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("缓存统计")}</h3>
                          <p>{t("缓存了 {count} 个音乐文件，总大小 {size} MB，已扫描 {dirs} 个目录，缓存时间 {days} 天", { count: cacheStats.count, size: (cacheStats.totalSize / 1048576).toFixed(2), dirs: entries.length, days: cacheStats.ageDays })}</p>
                        </div>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() =>
                            setAppDialog({
                              kind: "alert",
                              title: t("缓存统计"),
                              message: [
                                t("标签缓存：{count} 个文件", { count: cacheStats.count }),
                                t("总大小：{size} MB", { size: (cacheStats.totalSize / 1048576).toFixed(2) }),
                                t("已扫描目录/文件：{count} 项", { count: entries.length }),
                                t("缓存时间：{days} 天", { days: cacheStats.ageDays }),
                                t("缓存文件：{path}", { path: cacheStats.cachePath || "—" }),
                                t("封面缓存：{count} 张，约 {size} MB", { count: coverStats.count, size: (coverStats.bytes / 1048576).toFixed(2) }),
                              ].join("\n"),
                              confirmText: t("好"),
                              onConfirm: () => setAppDialog(null),
                            })
                          }
                        >
                          {t("查看统计")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("验证缓存")}</h3>
                          <p>{t("检查缓存文件的有效性并清理无效条目（歌曲被移动或修改）")}</p>
                        </div>
                        <button type="button" className="ghost-btn" onClick={validateMusicCache}>
                          {t("验证缓存")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("清空缓存")}</h3>
                          <p>{t("删除音乐标签缓存与封面缓存，下次启动将重新扫描")}</p>
                        </div>
                        <button type="button" className="ghost-btn lib-danger" onClick={clearMusicCache}>
                          {t("清空缓存")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("忽略列表")}</h3>
                          <p>{t("已手动删除的歌曲不会被自动扫描重新添加（当前 {count} 首），可清空忽略列表以重新添加", { count: hiddenCount })}</p>
                        </div>
                        <button type="button" className="ghost-btn" disabled={!hiddenCount} onClick={clearHiddenList}>
                          {t("清空忽略列表")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("内嵌歌词测试")}</h3>
                          <p>{t("读取当前播放歌曲的音频标签内嵌歌词")}</p>
                        </div>
                        <button type="button" className="ghost-btn" onClick={testEmbeddedLyrics}>
                          {t("测试内嵌歌词")}
                        </button>
                      </div>
                    </section>
                  </>
  );
}
