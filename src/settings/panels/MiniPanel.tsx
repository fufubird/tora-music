import type { Dispatch, SetStateAction } from "react";
import { PictureInPicture2 } from "lucide-react";
import { useI18n } from "../../i18n";
type Props = {
  canEnterMini: boolean;
  onEnterMini: () => void;
  theme: "light" | "dark";
  setFontLight: Dispatch<SetStateAction<string>>;
  setHighlightLight: Dispatch<SetStateAction<string>>;
  setFontDark: Dispatch<SetStateAction<string>>;
  setHighlightDark: Dispatch<SetStateAction<string>>;
  themeFont: string;
  themeHighlight: string;
  fontSize: number;
  setFontSize: Dispatch<SetStateAction<number>>;
  defaults: {
    light: { font: string; highlight: string };
    dark: { font: string; highlight: string };
  };
  defaultFontSize: number;
};

export default function MiniPanel({
  canEnterMini, onEnterMini, theme, setFontLight, setHighlightLight, setFontDark, setHighlightDark, themeFont, themeHighlight, fontSize, setFontSize, defaults, defaultFontSize,
}: Props) {
  const { t } = useI18n();
  return (
                  <>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("迷你模式")}</h3>
                        <p>{t("进入迷你模式后，主窗口隐藏，桌面只保留迷你胶囊，托盘图标仍可恢复主界面")}</p>
                      </div>
                      <button
                        type="button"
                        className="primary-btn"
                        disabled={!canEnterMini}
                        onClick={onEnterMini}
                      >
                        <PictureInPicture2 size={14} /> {t("进入迷你模式")}
                      </button>
                      <div className="setting-hint">{t("可通过胶囊右上角按钮、托盘图标或托盘菜单恢复主界面")}</div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("歌词样式")}</h3>
                        <p>{t("当前编辑：{theme} 的迷你歌词；浅色与深色分别保存默认颜色，高亮扫动与桌面歌词一致", { theme: theme === "light" ? t("浅色主题") : t("深色主题") })}</p>
                      </div>
                      <div className="setting-hint">
                        {t("浅色默认：字体 {font} / 高亮 {highlight} · 深色默认：字体 {darkFont} / 高亮 {darkHighlight}", { font: defaults.light.font.toUpperCase(), highlight: defaults.light.highlight.toUpperCase(), darkFont: defaults.dark.font.toUpperCase(), darkHighlight: defaults.dark.highlight.toUpperCase() })}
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
                            value={themeFont}
                            onChange={(e) =>
                              theme === "light"
                                ? setFontLight(e.target.value)
                                : setFontDark(e.target.value)
                            }
                            aria-label={t("迷你歌词字体颜色")}
                          />
                          <span className="lyric-color-swatch" style={{ background: themeFont }} />
                          <code>{themeFont.toUpperCase()}</code>
                        </label>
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
                            value={themeHighlight}
                            onChange={(e) =>
                              theme === "light"
                                ? setHighlightLight(e.target.value)
                                : setHighlightDark(e.target.value)
                            }
                            aria-label={t("迷你歌词高亮颜色")}
                          />
                          <span className="lyric-color-swatch" style={{ background: themeHighlight }} />
                          <code>{themeHighlight.toUpperCase()}</code>
                        </label>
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
                            min={11}
                            max={28}
                            step={1}
                            value={fontSize}
                            onChange={(e) => setFontSize(Number(e.target.value))}
                            aria-label={t("迷你歌词字体大小")}
                          />
                          <em>{fontSize}px</em>
                        </div>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("恢复默认样式")}</h3>
                          <p>{t("恢复当前主题的迷你歌词颜色默认值与 16px 字号")}</p>
                        </div>
                        <button
                          type="button"
                          className="ghost-btn"
                          onClick={() => {
                            if (theme === "light") {
                              setFontLight(defaults.light.font);
                              setHighlightLight(defaults.light.highlight);
                            } else {
                              setFontDark(defaults.dark.font);
                              setHighlightDark(defaults.dark.highlight);
                            }
                            setFontSize(defaultFontSize);
                          }}
                        >
                          {t("恢复默认")}
                        </button>
                      </div>
                    </section>
                  </>
  );
}
