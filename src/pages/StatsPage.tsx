import { memo } from "react";
import Cover from "../components/Cover";
import { useI18n } from "../i18n";

type StatsData = {
  songs: number;
  artists: number;
  albums: number;
  totalDur: number;
  mostPlayed: { id: string; path: string; has_cover: boolean; title: string; artist?: string }[];
};

type Props = {
  stats: StatsData;
  playCounts: Record<string, number>;
  onPlay: (id: string, ids: string[]) => void;
  fmtTotal: (sec: number) => string;
};

function StatsPage({ stats, playCounts, onPlay, fmtTotal }: Props) {
  const { t } = useI18n();
  return (
    <div className="stats-page">
      <div className="stat-cards">
        <div><b>{stats.songs}</b><span>{t("歌曲总数")}</span></div>
        <div><b>{stats.artists}</b><span>{t("歌手数")}</span></div>
        <div><b>{stats.albums}</b><span>{t("专辑数")}</span></div>
        <div><b>{fmtTotal(stats.totalDur)}</b><span>{t("总时长")}</span></div>
      </div>
      <div className="stats-grid">
        <section className="panel-card">
          <h3>{t("播放次数排行")}</h3>
          {stats.mostPlayed.length ? (
            stats.mostPlayed.map((track, index) => (
              <div className="rank-row" key={track.id} onClick={() => onPlay(track.id, stats.mostPlayed.map((item) => item.id))}>
                <span>{index + 1}</span>
                <Cover path={track.path} hasCover={track.has_cover} className="rank-cover" />
                <div><b>{track.title}</b><em>{track.artist || t("未知歌手")}</em></div>
                <strong>{t("{count} 次", { count: playCounts[track.path] || 0 })}</strong>
              </div>
            ))
          ) : (
            <div className="mini-empty">{t("还没有播放记录")}</div>
          )}
        </section>
      </div>
    </div>
  );
}

export default memo(StatsPage);
