import type { MutableRefObject } from "react";
import { ChevronRight, Disc3, FilePlus2, FolderPlus, Pause, Play, Shuffle } from "lucide-react";
import Cover from "../components/Cover";
import { usePlaybackPosition } from "../lib/playbackClock";
import { useI18n } from "../i18n";

type TrackLike = {
  id: string;
  path: string;
  has_cover: boolean;
  title: string;
  artist: string;
  album?: string;
  playable?: boolean;
};

type StatsData = { songs: number; artists: number; albums: number; totalDur: number };

type Props = {
  homeScale: number;
  designW: number;
  designH: number;
  theme: "light" | "dark";
  stats: StatsData;
  fmtTotal: (sec: number) => string;
  tracks: TrackLike[];
  filteredTracks: TrackLike[];
  playTrack: (id: string, list?: string[]) => void;
  addMusicFolder: () => void;
  addMusicFiles: () => void;
  homeFeatured?: TrackLike | null;
  homeFeaturedIsCurrent: boolean;
  togglePlay: () => void;
  homeDailyTracks: TrackLike[];
  homeShelfTracks: TrackLike[];
  playing: boolean;
  paused: boolean;
  duration: number;
  waveRefs: MutableRefObject<(SVGPathElement | null)[]>;
  wavePaths: { d: string; cls: string }[];
  goSongs: () => void;
};

function HomeListeningProgress({ duration }: { duration: number }) {
  const position = usePlaybackPosition();
  if (!(duration > 0 || position > 0)) return null;
  return (
    <span className="home-now-progress">
      <i
        style={{
          width: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%`,
        }}
      />
    </span>
  );
}

export default function HomePage({
  homeScale,
  designW,
  designH,
  theme,
  stats,
  fmtTotal,
  tracks,
  filteredTracks,
  playTrack,
  addMusicFolder,
  addMusicFiles,
  homeFeatured,
  homeFeaturedIsCurrent,
  togglePlay,
  homeDailyTracks,
  homeShelfTracks,
  playing,
  paused,
  duration,
  waveRefs,
  wavePaths,
  goSongs,
}: Props) {
  const { t } = useI18n();
  return (
              <div
                className="home-stage"
                style={{ height: Math.round(designH * homeScale) }}
              >
              <div
                className="home-page"
                style={{
                  width: designW,
                  height: designH,
                  transform: `translateX(-50%) scale(${homeScale})`,
                }}
              >
                <div className="home-hero">
                  <div className="home-hero-copy">
                    <div className="home-kicker">WELCOME BACK · {theme === "dark" ? "NIGHT EDITION" : "DAY EDITION"}</div>
                    <h2>{t("欢迎回到 TORA MUSIC")}</h2>
                    <p>
                      {tracks.length
                        ? t("{songs} 首歌 · {artists} 位歌手 · {albums} 张专辑 · {duration}", { songs: stats.songs, artists: stats.artists, albums: stats.albums, duration: fmtTotal(stats.totalDur) })
                        : t("把喜欢的音乐放进来，开始属于你的聆听。")}
                    </p>
                    <div className="home-btns">
                      <button
                        type="button"
                        className="primary-btn"
                        onClick={() => {
                          const ids = filteredTracks.filter((t) => t.playable).map((t) => t.id);
                          if (ids.length) playTrack(ids[0], ids);
                        }}
                        disabled={!tracks.length}
                      >
                        <Play size={15} fill="currentColor" /> {t("播放全部")}
                      </button>
                      <button
                        type="button"
                        className="ghost-btn"
                        onClick={() => {
                          const ids = filteredTracks.filter((t) => t.playable).map((t) => t.id);
                          if (!ids.length) return;
                          const pick = ids[Math.floor(Math.random() * ids.length)];
                          playTrack(pick, ids);
                        }}
                        disabled={!tracks.length}
                      >
                        <Shuffle size={15} /> {t("随机播放")}
                      </button>
                      <button type="button" className="ghost-btn" onClick={addMusicFolder}>
                        <FolderPlus size={15} /> {t("添加音乐目录")}
                      </button>
                    </div>
                  </div>
                </div>
                {tracks.length === 0 ? (
                  <div className="empty-state">
                    <Disc3 size={42} />
                    <p>{t("音乐库还是空的")}</p>
                    <span>{t("按 Ctrl+O 添加音乐文件，或 Ctrl+Shift+O 添加音乐目录")}</span>
                    <div>
                      <button type="button" className="primary-btn" onClick={addMusicFiles}>
                        <FilePlus2 size={15} /> {t("添加音乐")}
                      </button>
                      <button type="button" className="ghost-btn" onClick={addMusicFolder}>
                        <FolderPlus size={15} /> {t("添加目录")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {homeFeatured && (
                      <section className="home-now-section">
                        <button
                          type="button"
                          className="home-now-card"
                          onClick={() => {
                            if (homeFeaturedIsCurrent) {
                              togglePlay();
                            } else {
                              playTrack(
                                homeFeatured.id,
                                homeDailyTracks.length
                                  ? homeDailyTracks.map((x) => x.id)
                                  : filteredTracks.map((x) => x.id),
                              );
                            }
                          }}
                        >
                          <span className="home-now-cover-wrap">
                            <Cover
                              path={homeFeatured.path}
                              hasCover={homeFeatured.has_cover}
                              className="home-now-cover"
                            />
                            {homeFeaturedIsCurrent && playing && !paused && (
                              <span className="home-now-eq" aria-hidden="true">
                                <i />
                                <i />
                                <i />
                              </span>
                            )}
                          </span>
                          <span className="home-now-meta">
                            <em>
                              {homeFeaturedIsCurrent ? t("继续聆听") : t("今日推荐")}
                            </em>
                            <b>{homeFeatured.title || t("未知歌曲")}</b>
                            <span>
                              {homeFeatured.artist || t("未知歌手")}
                              {homeFeatured.album ? ` · ${homeFeatured.album}` : ""}
                            </span>
                            {homeFeaturedIsCurrent && <HomeListeningProgress duration={duration} />}
                          </span>
                          <span
                            className={
                              "home-now-waves" +
                              (homeFeaturedIsCurrent && playing && !paused
                                ? " is-playing"
                                : "")
                            }
                            aria-hidden="true"
                          >
                            <svg viewBox="0 0 1000 160" preserveAspectRatio="none">
                              {wavePaths.map((w, i) => (
                                <path key={`b${i}`} className="wave-base" d={w.d} />
                              ))}
                              {wavePaths.map((w, i) => (
                                <path
                                  key={`r-${w.cls}`}
                                  className={`wave-run ${w.cls}`}
                                  d={w.d}
                                  ref={(el) => {
                                    waveRefs.current[i] = el;
                                  }}
                                />
                              ))}
                            </svg>
                          </span>
                          <span className="home-now-play">
                            {homeFeaturedIsCurrent && playing && !paused ? (
                              <Pause size={18} fill="currentColor" />
                            ) : (
                              <Play size={18} fill="currentColor" />
                            )}
                          </span>
                        </button>
                      </section>
                    )}
                    <section className="home-shelf-section">
                      <div className="home-sec-head">
                        <div>
                          <h3>
                            {t("开始聆听")} <em className="daily-badge">{t("每日轮换")}</em>
                          </h3>
                          <span>{t("每天从音乐库里随机挑选的 7 首歌")}</span>
                        </div>
                        <button
                          type="button"
                          className="text-link"
                          onClick={goSongs}
                        >
                          {t("查看全部")} <ChevronRight size={14} />
                        </button>
                      </div>
                      <div className="home-shelf">
                        {homeShelfTracks.map((track) => (
                          <button
                            type="button"
                            key={track.id}
                            className="shelf-card"
                            onClick={() => playTrack(track.id, homeShelfTracks.map((x) => x.id))}
                            title={`${track.title} · ${track.artist || t("未知歌手")}`}
                          >
                            <span className="shelf-cover-wrap">
                              <Cover path={track.path} hasCover={track.has_cover} className="shelf-cover" />
                              <span className="shelf-play">
                                <Play size={14} fill="currentColor" />
                              </span>
                            </span>
                            <b>{track.title || t("未知歌曲")}</b>
                            <span>{track.artist || t("未知歌手")}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  </>
                )}
              </div>
              </div>
  );
}
