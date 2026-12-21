import { memo, type Dispatch, type SetStateAction } from "react";
import { useI18n } from "../../i18n";
type Props = {
  autoPlay: boolean;
  setAutoPlay: Dispatch<SetStateAction<boolean>>;
  rememberPosition: boolean;
  setRememberPosition: Dispatch<SetStateAction<boolean>>;
  crossfadeMs: number;
  setCrossfadeMs: Dispatch<SetStateAction<number>>;
  crossfadeOptions: { label: string; ms: number }[];
};

function PlaybackPanel({
  autoPlay, setAutoPlay, rememberPosition, setRememberPosition, crossfadeMs, setCrossfadeMs, crossfadeOptions,
}: Props) {
  const { t } = useI18n();
  return (
                  <>
                    <section className="setting-section">
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("自动播放")}</b>
                          <span>{t("启动应用时自动播放上次的音乐")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={autoPlay}
                          className={"settings-switch" + (autoPlay ? " on" : "")}
                          onClick={() => setAutoPlay((v) => !v)}
                        >
                          <i />
                        </button>
                      </div>
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("记住播放位置")}</b>
                          <span>{t("重新打开应用时恢复上次的播放位置和播放列表")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rememberPosition}
                          className={"settings-switch" + (rememberPosition ? " on" : "")}
                          onClick={() => setRememberPosition((v) => !v)}
                        >
                          <i />
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("歌曲切换")}</h3>
                        <p>{t("选择上一首结束与下一首开始之间的衔接方式")}</p>
                      </div>
                      <div className="chip-row">
                        {crossfadeOptions.map((o) => (
                          <button type="button" key={o.ms} className={"chip" + (crossfadeMs === o.ms ? " on" : "")} onClick={() => setCrossfadeMs(o.ms)}>
                            {t(o.label)}
                          </button>
                        ))}
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("播放控制")}</h3>
                        <p>{t("随机、循环、音量、进度与沉浸播放可在底部播放栏和沉浸播放页中操作")}</p>
                      </div>
                      <div className="setting-hint">{t("点击底部播放栏封面可进入沉浸播放页")}</div>
                    </section>
                  </>
  );
}

export default memo(PlaybackPanel);
