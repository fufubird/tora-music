import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import GlassSelect from "../../components/GlassSelect";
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
type Props = {
  hardwareAcceleration: boolean;
  hardwareAccelChanged: boolean;
  toggleHardwareAcceleration: () => void;
  dataDirPath: string;
  clearCoverCache: () => void | Promise<void>;
  applyWindowSize: (id: "default") => void | Promise<void>;
  setAppDialog: (dialog: AppDialog | null) => void;
  closeAction: "ask" | "tray" | "quit";
  setCloseAction: (action: "ask" | "tray" | "quit") => void;
};

export default function AdvancedPanel({
  hardwareAcceleration, hardwareAccelChanged, toggleHardwareAcceleration, dataDirPath, clearCoverCache, applyWindowSize, setAppDialog, closeAction, setCloseAction,
}: Props) {
  const { t, language } = useI18n();
  const [version, setVersion] = useState("");
  useEffect(() => {
    invoke<string>("app_version")
      .then((v) => setVersion(v || ""))
      .catch(() => {});
  }, []);
  return (
                  <>
                    <section className="setting-section">
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("硬件加速")}</b>
                          <span>{t("开启可获得更好的性能，关闭可降低资源占用和解决某些显卡兼容性问题")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={hardwareAcceleration}
                          className={"settings-switch" + (hardwareAcceleration ? " on" : "")}
                          onClick={toggleHardwareAcceleration}
                        >
                          <i />
                        </button>
                      </div>
                      {hardwareAccelChanged && (
                        <div className="setting-hint">{t("硬件加速设置将在下次启动应用时生效")}</div>
                      )}
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("关闭主窗口时")}</h3>
                          <p>{t("点击主窗口右上角关闭按钮时的行为；选择“每次询问”会弹窗让你选择并记住")}</p>
                        </div>
                        <GlassSelect
                          className="close-action-select"
                          value={closeAction}
                          onChange={(v) => setCloseAction(v as "ask" | "tray" | "quit")}
                          ariaLabel={t("关闭主窗口时")}
                          options={[
                            { value: "ask", label: t("每次询问") },
                            { value: "tray", label: t("最小化到托盘") },
                            { value: "quit", label: t("直接退出") },
                          ]}
                        />
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("打开应用数据文件夹")}</h3>
                          <p>{t("打开应用数据文件夹")}</p>
                        </div>
                        <button
                          type="button"
                          className="primary-btn"
                          onClick={() =>
                            invoke("open_app_data_folder").catch((e) =>
                              setAppDialog({
                                kind: "alert",
                                title: t("打开文件夹失败"),
                                message: String(e),
                                confirmText: t("好"),
                                onConfirm: () => setAppDialog(null),
                              }),
                            )
                          }
                        >
                          {t("打开文件夹")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("开发者工具")}</h3>
                          <p>{t("打开开发者工具")}</p>
                        </div>
                        <button
                          type="button"
                          className="primary-btn"
                          onClick={() =>
                            invoke("open_devtools").catch((e) =>
                              setAppDialog({
                                kind: "alert",
                                title: t("打开开发者工具失败"),
                                message: String(e),
                                confirmText: t("好"),
                                onConfirm: () => setAppDialog(null),
                              }),
                            )
                          }
                        >
                          {t("打开")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("数据与缓存")}</h3>
                        <p>{t("清理后下次加载会重新读取资源")}</p>
                      </div>
                      <div className="chip-row">
                        <button type="button" className="ghost-btn" onClick={clearCoverCache}>
                          {t("清除封面缓存")}
                        </button>
                        <button type="button" className="ghost-btn" onClick={() => applyWindowSize("default")}>
                          {t("重置窗口大小为默认")}
                        </button>
                      </div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("快捷键")}</h3>
                      </div>
                      <div className="setting-info-row"><span>{t("添加音乐")}</span><em>Ctrl + O</em></div>
                      <div className="setting-info-row"><span>{t("添加音乐目录")}</span><em>Ctrl + Shift + O</em></div>
                      <div className="setting-info-row"><span>{t("继续 / 暂停播放")}</span><em>Space</em></div>
                      <div className="setting-info-row"><span>{t("退出沉浸播放")}</span><em>Esc</em></div>
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("关于")}</h3>
                      </div>
                      <div className="setting-info-row"><span>{t("产品")}</span><em>{language === "en" ? "TORA MUSIC" : "TORA MUSIC · 啸影音乐"}</em></div>
                      <div className="setting-info-row"><span>{t("版本")}</span><em>{version || "1.0.0"}</em></div>
                      <div className="setting-info-row"><span>{t("数据目录")}</span><em>{dataDirPath || "—"}</em></div>
                    </section>
                  </>
  );
}
