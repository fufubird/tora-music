import type { Dispatch, SetStateAction } from "react";
import { Moon, Sun } from "lucide-react";
import { useI18n } from "../../i18n";

type WindowSizeId = "small" | "default" | "large" | "huge";
type WindowPreset = { readonly id: WindowSizeId; readonly label: string; readonly w: number; readonly h: number };
type IconId = "E" | "A" | "B" | "F";
type IconVariant = { readonly id: IconId; readonly name: string; readonly desc: string; readonly src: string };
type Props = {
  theme: "light" | "dark";
  setTheme: Dispatch<SetStateAction<"light" | "dark">>;
  windowSize: WindowSizeId;
  applyWindowSize: (id: WindowSizeId) => void | Promise<void>;
  windowPresets: readonly WindowPreset[];
  iconVariant: IconId;
  setIconVariant: Dispatch<SetStateAction<IconId>>;
  iconVariants: readonly IconVariant[];
  setBooleanPref: (key: string, value: boolean, setter: (v: boolean) => void) => void;
  desktopLyricsEnabled: boolean;
  setDesktopLyricsEnabled: Dispatch<SetStateAction<boolean>>;
  desktopLyricsOpen: boolean;
  setDesktopLyricsOpen: Dispatch<SetStateAction<boolean>>;
  statsEnabled: boolean;
  setStatsEnabled: Dispatch<SetStateAction<boolean>>;
  recentEnabled: boolean;
  setRecentEnabled: Dispatch<SetStateAction<boolean>>;
  currentPage: string;
  goHome: () => void;
};

export default function AppearancePanel({
  theme, setTheme, windowSize, applyWindowSize, windowPresets, iconVariant, setIconVariant, iconVariants, setBooleanPref, desktopLyricsEnabled, setDesktopLyricsEnabled, desktopLyricsOpen, setDesktopLyricsOpen, statsEnabled, setStatsEnabled, recentEnabled, setRecentEnabled, currentPage, goHome,
}: Props) {
  const { t, language, setLanguage } = useI18n();
  return (
                  <>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("主题")}</h3>
                        <p>{t("切换浅色 / 深色界面")}</p>
                      </div>
                      <div className="chip-row">
                        <button type="button" className={"chip" + (theme === "light" ? " on" : "")} onClick={() => setTheme("light")}>
                          <Sun size={13} /> {t("浅色")}
                        </button>
                        <button type="button" className={"chip" + (theme === "dark" ? " on" : "")} onClick={() => setTheme("dark")}>
                          <Moon size={13} /> {t("深色")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("界面语言")}</h3>
                        <p>{t("切换中文 / English，默认中文")}</p>
                      </div>
                      <div className="chip-row" role="group" aria-label={t("界面语言")}>
                        <button type="button" className={"chip" + (language === "zh" ? " on" : "")} onClick={() => setLanguage("zh")}>
                          中文
                        </button>
                        <button type="button" className={"chip" + (language === "en" ? " on" : "")} onClick={() => setLanguage("en")}>
                          English
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("窗口大小")}</h3>
                        <p>{t("自动限制在当前屏幕范围内并居中")}</p>
                      </div>
                      <div className="chip-row">
                        {windowPresets.map((p) => (
                          <button
                            type="button"
                            key={p.id}
                            className={"chip" + (windowSize === p.id ? " on" : "")}
                            onClick={() => applyWindowSize(p.id)}
                            title={`${t(p.label)} · ${p.w}×${p.h}`}
                          >
                            {t(p.label)}
                          </button>
                        ))}
                      </div>
                      <div className="setting-hint">{t("小 1180×760 · 默认 1500×940 · 大 1760×1040 · 巨大 2200×1280")}</div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("应用图标")}</h3>
                        <p>{t("切换后立即生效，下次启动保持当前图标")}</p>
                      </div>
                      <div className="icon-grid">
                        {iconVariants.map((v) => (
                          <button
                            type="button"
                            key={v.id}
                            className={"icon-option" + (iconVariant === v.id ? " on" : "")}
                            onClick={() => setIconVariant(v.id)}
                            title={t(v.name)}
                          >
                            <img src={v.src} alt="" draggable={false} />
                            <span>{t(v.name)}</span>
                            <em>{t(v.desc)}</em>
                          </button>
                        ))}
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("界面模块")}</h3>
                        <p>{t("控制主界面相关入口按钮与侧栏模块的显示")}</p>
                      </div>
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
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("启用统计信息")}</b>
                          <span>{t("控制侧边栏统计按钮的显示")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={statsEnabled}
                          className={"settings-switch" + (statsEnabled ? " on" : "")}
                          onClick={() => {
                            const v = !statsEnabled;
                            setBooleanPref("senmusic.statsEnabled", v, setStatsEnabled);
                            if (!v && currentPage === "stats") goHome();
                          }}
                        >
                          <i />
                        </button>
                      </div>
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("启用最近播放")}</b>
                          <span>{t("控制侧边栏最近播放按钮的显示")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={recentEnabled}
                          className={"settings-switch" + (recentEnabled ? " on" : "")}
                          onClick={() => {
                            const v = !recentEnabled;
                            setBooleanPref("senmusic.recentEnabled", v, setRecentEnabled);
                            if (!v && currentPage === "recent") goHome();
                          }}
                        >
                          <i />
                        </button>
                      </div>
                    </section>
                  </>
  );
}
