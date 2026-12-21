import { memo, useEffect, useState } from "react";
import { Disc3 } from "lucide-react";
import Cover from "../components/Cover";
import { useI18n } from "../i18n";

type Album = {
  name: string;
  artist: string;
  year?: number;
  tracks: { path: string; has_cover: boolean }[];
};

type Props = {
  albums: Album[];
  albumSize: string;
  albumQuery: string;
  loading: boolean;
  goAlbum: (album: string) => void;
};

function AlbumsPage({ albums, albumSize, albumQuery, loading, goAlbum }: Props) {
  const { t } = useI18n();
  // 专辑较多时分批渲染：首屏先出前 48 张，其余空闲分批追加，避免切页卡顿
  const [visible, setVisible] = useState(48);
  useEffect(() => {
    setVisible(48);
  }, [albums, albumQuery, albumSize]);
  useEffect(() => {
    if (visible >= albums.length) return;
    const timer = window.setTimeout(() => {
      setVisible((v) => Math.min(albums.length, v + 72));
    }, 16);
    return () => window.clearTimeout(timer);
  }, [visible, albums.length]);
  return (
              <div className={"album-grid album-size-" + albumSize}>
                {albums.slice(0, visible).map((a) => (
                  <button
                    type="button"
                    className="album-card"
                    key={`${a.name}|${a.artist}`}
                    onClick={() => goAlbum(`${a.name}|${a.artist}`)}
                  >
                    <Cover path={a.tracks[0]?.path || ""} hasCover={!!a.tracks[0]?.has_cover} className="album-cover" />
                    <div className="album-name">{a.name}</div>
                    <div className="album-artist">
                      {a.artist} · {t("{count} 首", { count: a.tracks.length })}{a.year ? ` · ${a.year}` : ""}
                    </div>
                  </button>
                ))}
                {!albums.length && (
                  <div className="empty-state">
                    <Disc3 size={40} />
                    <p>{loading ? t("正在扫描音乐…") : albumQuery.trim() ? t("没有匹配的专辑") : t("还没有专辑")}</p>
                  </div>
                )}
              </div>
  );
}

export default memo(AlbumsPage);
