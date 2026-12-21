import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FilePlus2, FolderPlus, Music2, RefreshCw } from "lucide-react";
import { useI18n } from "../i18n";

type ListData = { rows: any[]; empty: string };

type Props = {
  loading: boolean;
  tracks: any[];
  scanError: string;
  currentList: ListData;
  q: string;
  isSongsPage: boolean;
  openPlaylistId?: string;
  addMusicFiles: () => void;
  addMusicFolder: () => void;
  filterList: (t: any) => boolean;
  renderRow: (t: any, idx: number, listIds: string[], playlistId?: string) => ReactNode;
};

const ROW_H = 68;
const OVERSCAN = 8;

/** 歌曲/收藏/最近/歌单共用列表：固定行高 68px，按滚动窗口虚拟化，避免 474 行一次性渲染 */
function TrackListPage({
  loading,
  tracks,
  scanError,
  currentList,
  q,
  isSongsPage,
  openPlaylistId,
  addMusicFiles,
  addMusicFolder,
  filterList,
  renderRow,
}: Props) {
  const { t } = useI18n();
  const rows = useMemo(() => currentList.rows.filter(filterList), [currentList, filterList]);
  const ids = useMemo(() => currentList.rows.map((x) => x.id), [currentList]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [range, setRange] = useState({ start: 0, end: 60 });
  const showList = !(loading && !tracks.length) && !scanError && rows.length > 0;

  useEffect(() => {
    const sc = listRef.current?.closest(".content-scroll") as HTMLElement | null;
    if (!sc) return;
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const list = listRef.current;
        if (!list) return;
        const lr = list.getBoundingClientRect();
        const sr = sc.getBoundingClientRect();
        const listTopInContent = lr.top - sr.top + sc.scrollTop;
        const viewTop = sc.scrollTop - listTopInContent;
        const first = Math.max(0, Math.floor(viewTop / ROW_H) - OVERSCAN);
        const visible = Math.ceil(sc.clientHeight / ROW_H) + OVERSCAN * 2;
        const next = {
          start: first,
          end: Math.min(rows.length, first + Math.max(visible, 12)),
        };
        setRange((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
      });
    };
    schedule();
    sc.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      sc.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [rows.length, q, currentList, showList]);

  // 首次挂载/切页时立即计算一次，避免先渲染顶部 60 行再跳
  useLayoutEffect(() => {
    if (!showList) return;
    const sc = listRef.current?.closest(".content-scroll") as HTMLElement | null;
    if (!sc) return;
    const list = listRef.current;
    if (!list) return;
    const lr = list.getBoundingClientRect();
    const sr = sc.getBoundingClientRect();
    const listTopInContent = lr.top - sr.top + sc.scrollTop;
    const viewTop = sc.scrollTop - listTopInContent;
    const first = Math.max(0, Math.floor(viewTop / ROW_H) - OVERSCAN);
    const visible = Math.ceil(sc.clientHeight / ROW_H) + OVERSCAN * 2;
    const end = Math.min(rows.length, first + Math.max(visible, 12));
    setRange((prev) => (prev.start === first && prev.end === end ? prev : { start: first, end }));
  }, [showList, rows.length, q, currentList]);

  const start = Math.min(range.start, Math.max(0, rows.length - 1));
  const end = Math.min(rows.length, Math.max(start + 1, range.end));
  const topPad = start * ROW_H;
  const bottomPad = Math.max(0, rows.length - end) * ROW_H;

  return (
    <div className="song-list" ref={listRef} data-total={rows.length}>
      {loading && !tracks.length ? (
        <div className="empty-state"><RefreshCw size={28} className="spin" /><p>{t("正在扫描音乐库…")}</p></div>
      ) : scanError ? (
        <div className="empty-state"><p>{t("扫描失败：")}{scanError}</p></div>
      ) : rows.length === 0 ? (
        <div className="empty-state">
          <Music2 size={38} />
          <p>{q ? t("没有匹配的歌曲") : t(currentList.empty)}</p>
          {isSongsPage && !q && (
            <div>
              <button type="button" className="primary-btn" onClick={addMusicFiles}>
                <FilePlus2 size={15} /> {t("添加音乐")}
              </button>
              <button type="button" className="ghost-btn" onClick={addMusicFolder}>
                <FolderPlus size={15} /> {t("添加目录")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {topPad > 0 && <div className="vlist-spacer" style={{ height: topPad }} aria-hidden="true" />}
          {rows.slice(start, end).map((t, i) =>
            renderRow(t, start + i, ids, openPlaylistId),
          )}
          {bottomPad > 0 && <div className="vlist-spacer" style={{ height: bottomPad }} aria-hidden="true" />}
        </>
      )}
    </div>
  );
}

export default memo(TrackListPage);
