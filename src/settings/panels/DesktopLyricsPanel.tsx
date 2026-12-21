import { memo, type Dispatch, type SetStateAction } from "react";
import { MonitorSpeaker } from "lucide-react";
import GlassSelect from "../../components/GlassSelect";
import { useI18n } from "../../i18n";

type DesktopLyricLayout = "default" | "single" | "locked";
type Props = {
  desktopLyricsEnabled: boolean;
  setDesktopLyricsEnabled: Dispatch<SetStateAction<boolean>>;
  desktopLyricsOpen: boolean;
  setDesktopLyricsOpen: Dispatch<SetStateAction<boolean>>;
  setBooleanPref: (key: string, value: boolean, setter: (v: boolean) => void) => void;
  layout: DesktopLyricLayout;
  setLayout: Dispatch<SetStateAction<DesktopLyricLayout>>;
  layouts: { value: DesktopLyricLayout; label: string }[];
  highlight: string;
  setHighlight: Dispatch<SetStateAction<string>>;
  fontColor: string;
  setFontColor: Dispatch<SetStateAction<string>>;
  opacity: number;
  setOpacity: Dispatch<SetStateAction<number>>;
  fontSize: number;
  setFontSize: Dispatch<SetStateAction<number>>;
};

function DesktopLyricsPanel({
  desktopLyricsEnabled, setDesktopLyricsEnabled, desktopLyricsOpen, setDesktopLyricsOpen, setBooleanPref, layout, setLayout, layouts, highlight, setHighlight, fontColor, setFontColor, opacity, setOpacity, fontSize, setFontSize,
}: Props) {
  const { t } = useI18n();
  return (
                  <>
                    <section className="setting-section">
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("启用桌面歌词")}</b>
                          <span>{t("控制主界面桌面歌词按钮的显示")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={desktopLyricsEnabled}
                          className={"settings-switch" + (desktopLyricsEnabled ? " on" : "")}
                          onClick={() => {
                            const v = !desktopLyricsEnabled;
                            setBooleanPref("senmusic.desktopLyricsEnabled", v, setDesktopLyricsEnabled);
                            if (!v && desktopLyricsOpen) setDesktopLyricsOpen(false);
                          }}
                        >
                          <i />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="ghost-btn"
                        disabled={!desktopLyricsEnabled}
                        onClick={() => setDesktopLyricsOpen((v) => !v)}
                      >
                        <MonitorSpeaker size={14} /> {desktopLyricsOpen ? t("关闭桌面歌词") : t("打开桌面歌词")}
                      </button>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("布局模式")}</h3>
                          <p>{t("选择桌面歌词的显示样式")}</p>
                        </div>
                        <GlassSelect
                          className="dly-layout-select"
                          value={layout}
                          onChange={(v) => setLayout(v as DesktopLyricLayout)}
                          ariaLabel={t("布局模式")}
                          options={layouts.map((o) => ({ value: o.value, label: t(o.label) }))}
                        />
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("高亮颜色")}</h3>
                          <p>{t("调节高亮扫过后歌词的颜色")}</p>
                        </div>
                        <label className="lyric-color-picker" title={t("点击选择颜色")}>
                          <input
                            type="color"
                            value={highlight}
                            onChange={(e) => setHighlight(e.target.value)}
                            aria-label={t("高亮颜色")}
                          />
                          <span className="lyric-color-swatch" style={{ background: highlight }} />
                          <code>{highlight.toUpperCase()}</code>
                        </label>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("字体颜色")}</h3>
                          <p>{t("调节未高亮的字体颜色")}</p>
                        </div>
                        <label className="lyric-color-picker" title={t("点击选择颜色")}>
                          <input
                            type="color"
                            value={fontColor}
                            onChange={(e) => setFontColor(e.target.value)}
                            aria-label={t("字体颜色")}
                          />
                          <span className="lyric-color-swatch" style={{ background: fontColor }} />
                          <code>{fontColor.toUpperCase()}</code>
                        </label>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("窗口透明度")}</h3>
                          <p>{t("调节桌面歌词窗口的透明度")}</p>
                        </div>
                        <div className="setting-slider-control">
                          <input
                            type="range"
                            min={20}
                            max={100}
                            step={1}
                            value={opacity}
                            onChange={(e) => setOpacity(Number(e.target.value))}
                            aria-label={t("窗口透明度")}
                          />
                          <em>{opacity}%</em>
                        </div>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("字体大小")}</h3>
                          <p>{t("调节当前歌词的字体大小")}</p>
                        </div>
                        <div className="setting-slider-control">
                          <input
                            type="range"
                            min={18}
                            max={96}
                            step={1}
                            value={fontSize}
                            onChange={(e) => setFontSize(Number(e.target.value))}
                            aria-label={t("字体大小")}
                          />
                          <em>{fontSize}px</em>
                        </div>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("恢复默认样式")}</h3>
                          <p>{t("布局、颜色、透明度与字体大小恢复默认")}</p>
                        </div>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => {
                            setLayout("default");
                            setHighlight("#64b5f6");
                            setFontColor("#ffffff");
                            setOpacity(90);
                            setFontSize(32);
                          }}
                        >
                          {t("恢复默认")}
                        </button>
                      </div>
                    </section>
                  </>
  );
}

export default memo(DesktopLyricsPanel);
