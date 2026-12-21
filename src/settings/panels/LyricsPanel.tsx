import { memo, type Dispatch, type SetStateAction } from "react";
import { useI18n } from "../../i18n";
type Props = {
  lyricOffset: number;
  setLyricOffset: Dispatch<SetStateAction<number>>;
};

function LyricsPanel({
  lyricOffset, setLyricOffset,
}: Props) {
  const { t } = useI18n();
  return (
                  <>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("歌词偏移")}</h3>
                        <p>{t("逐句微调歌词与播放进度的对应时间")}</p>
                      </div>
                      <div className="lyric-offset-control">
                        <button type="button" className="chip" onClick={() => setLyricOffset((v) => Math.max(-15, Number((v - 0.5).toFixed(1))))}>
                          -0.5s
                        </button>
                        <em>{lyricOffset > 0 ? `+${lyricOffset.toFixed(1)}` : lyricOffset.toFixed(1)}s</em>
                        <button type="button" className="chip" onClick={() => setLyricOffset((v) => Math.min(15, Number((v + 0.5).toFixed(1))))}>
                          +0.5s
                        </button>
                        <button type="button" className="chip" onClick={() => setLyricOffset(0)}>
                          {t("归零")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("歌词来源")}</h3>
                        <p>{t("优先读取歌曲同目录同名 .lrc / .zh.lrc，或内嵌歌词；也可在歌词面板搜索在线歌词")}</p>
                      </div>
                      <div className="setting-hint">{t("歌词显示可在底部播放栏的「歌词」面板与沉浸播放页中查看")}</div>
                    </section>
                  </>
  );
}

export default memo(LyricsPanel);
