import type { Dispatch, SetStateAction } from "react";
import GlassSelect from "../../components/GlassSelect";
import { useI18n } from "../../i18n";
type Props = {
  wasapiEngine: boolean;
  setWasapiEngine: Dispatch<SetStateAction<boolean>>;
  audioEngine: string;
  gapless: boolean;
  setGapless: Dispatch<SetStateAction<boolean>>;
  eqEnabled: boolean;
  setEqEnabled: Dispatch<SetStateAction<boolean>>;
  eqPanelOpen: boolean;
  setEqPanelOpen: Dispatch<SetStateAction<boolean>>;
  eqPresets: { name: string; bands: number[] }[];
  eqLabels: string[];
  eqBands: number[];
  setEqBands: Dispatch<SetStateAction<number[]>>;
  eqPreamp: number;
  setEqPreamp: Dispatch<SetStateAction<number>>;
  paramEqOpen: boolean;
  setParamEqOpen: Dispatch<SetStateAction<boolean>>;
  paramEqBands: [number, number, number][];
  setParamEqBands: Dispatch<SetStateAction<[number, number, number][]>>;
  updateParamEq: (idx: number, part: 0 | 1 | 2, raw: number) => void;
  deviceName: string;
  setDeviceName: Dispatch<SetStateAction<string>>;
  devices: string[];
  replayGainOn: boolean;
  setReplayGainOn: Dispatch<SetStateAction<boolean>>;
};

function translateEngine(text: string): string {
  if (!text) return "";
  if (text === "共享输出（WASAPI Shared）") return "Shared output (WASAPI Shared)";
  if (text === "WASAPI 独占（就绪）") return "WASAPI Exclusive (ready)";
  if (text.startsWith("WASAPI 独占 ·")) return text.replace("WASAPI 独占 ·", "WASAPI Exclusive ·");
  if (text.startsWith("共享回退（")) return `Shared fallback (${text.slice(5, -1)})`;
  return text;
}

export default function AudioPanel({
  wasapiEngine, setWasapiEngine, audioEngine, gapless, setGapless, eqEnabled, setEqEnabled, eqPanelOpen, setEqPanelOpen, eqPresets, eqLabels, eqBands, setEqBands, eqPreamp, setEqPreamp, paramEqOpen, setParamEqOpen, paramEqBands, setParamEqBands, updateParamEq, deviceName, setDeviceName, devices, replayGainOn, setReplayGainOn,
}: Props) {
  const { t, language } = useI18n();
  return (
                  <>
                  <section className="setting-section">
                  <div className="setting-switch-row">
                  <div>
                  <b>{t("启用 WASAPI 引擎")}</b>
                  <span>{t("启用 Windows WASAPI 独占模式（绕过系统混音器；设备不允许时自动回退共享）并解锁参量均衡器")}</span>
                  </div>
                  <button
                  type="button"
                  role="switch"
                  aria-checked={wasapiEngine}
                  className={"settings-switch" + (wasapiEngine ? " on" : "")}
                  onClick={() => setWasapiEngine((v) => !v)}
                  >
                  <i />
                  </button>
                  </div>
                  <div className={"setting-hint engine-status" + (audioEngine.includes("回退") ? " warn" : "")}>
                  {t("当前输出：")}{language === "en" ? translateEngine(audioEngine) || "—" : audioEngine || "—"}
                  </div>
                  <div className="setting-switch-row">
                  <div>
                  <b>{t("无间隙播放")}</b>
                  <span>{t("提前预载下一首，消除歌曲之间的静音间隔，提供连续的播放体验")}</span>
                  </div>
                  <button
                  type="button"
                  role="switch"
                  aria-checked={gapless}
                  className={"settings-switch" + (gapless ? " on" : "")}
                  onClick={() => setGapless((v) => !v)}
                  >
                  <i />
                  </button>
                  </div>
                  <div className="setting-switch-row">
                  <div>
                  <b>{t("图形均衡器")}</b>
                  <span>{t("启用音频均衡器以调节音频频率响应")}</span>
                  </div>
                  <button
                  type="button"
                  role="switch"
                  aria-checked={eqEnabled}
                  className={"settings-switch" + (eqEnabled ? " on" : "")}
                  onClick={() => setEqEnabled((v) => !v)}
                  >
                  <i />
                  </button>
                  </div>
                  </section>
                  <section className="setting-section">
                  <div className="setting-action-row">
                  <div className="setting-row-head">
                  <h3>{t("十段图形均衡器设置")}</h3>
                  <p>{t("调节各频段的音频增益")}</p>
                  </div>
                  <button
                  type="button"
                  className="ghost-btn"
                  disabled={!eqEnabled}
                  onClick={() => setEqPanelOpen((v) => !v)}
                  >
                  {eqPanelOpen ? t("收起均衡器") : t("打开均衡器")}
                  </button>
                  </div>
                  {eqPanelOpen && eqEnabled && (
                  <div className="eq-panel">
                  <div className="chip-row">
                  {eqPresets.map((p) => (
                  <button
                  type="button"
                  key={p.name}
                  className={"chip" + (eqBands.every((v, i) => v === p.bands[i]) ? " on" : "")}
                  onClick={() => setEqBands([...p.bands])}
                  >
                  {p.name === "关闭" ? (language === "en" ? "Off" : "关闭") : t(p.name)}
                  </button>
                  ))}
                  <button
                  type="button"
                  className="chip"
                  onClick={() => {
                  setEqBands(Array(10).fill(0));
                  setEqPreamp(0);
                  }}
                  >
                  {t("重置")}
                  </button>
                  </div>
                  <div className="eq-row">
                  <span>{t("预增益")}</span>
                  <input
                  type="range"
                  min={-12}
                  max={6}
                  step={1}
                  value={eqPreamp}
                  onChange={(e) => setEqPreamp(Number(e.target.value))}
                                  />
                            <em>{eqPreamp > 0 ? `+${eqPreamp}` : eqPreamp} dB</em>
                          </div>
                          {eqLabels.map((label, i) => (
                            <div className="eq-row" key={label}>
                              <span>{label}</span>
                              <input
                                type="range"
                                min={-12}
                                max={12}
                                step={1}
                                value={eqBands[i]}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  setEqBands((prev) => prev.map((x, j) => (j === i ? v : x)));
                                }}
                              />
                              <em>{eqBands[i] > 0 ? `+${eqBands[i]}` : eqBands[i]} dB</em>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                    <section className="setting-section">
                      <div className="setting-action-row">
                        <div className="setting-row-head">
                          <h3>{t("参量均衡器设置")}</h3>
                          <p>{t("自定义频率、Q 值和增益（仅 WASAPI 引擎启用时可用）")}</p>
                        </div>
                        <button
                          type="button"
                          className="ghost-btn"
                          disabled={!wasapiEngine}
                          onClick={() => setParamEqOpen((v) => !v)}
                        >
                          {paramEqOpen ? t("收起均衡器") : t("打开均衡器")}
                        </button>
                      </div>
                      {paramEqOpen && wasapiEngine && (
                        <div className="param-eq-panel">
                          {paramEqBands.map((b, idx) => (
                            <div className="param-band" key={idx}>
                              <div className="param-band-title">{t("频段 {index}", { index: idx + 1 })}</div>
                              <label>
                                <span>{t("频率 Hz")}</span>
                                <input
                                  type="number"
                                  min={20}
                                  max={20000}
                                  step={10}
                                  value={b[0]}
                                  onChange={(e) => updateParamEq(idx, 0, Number(e.target.value))}
                                />
                              </label>
                              <label>
                                <span>{t("增益 dB")}</span>
                                <input
                                  type="number"
                                  min={-12}
                                  max={12}
                                  step={0.5}
                                  value={b[1]}
                                  onChange={(e) => updateParamEq(idx, 1, Number(e.target.value))}
                                />
                              </label>
                              <label>
                                <span>{t("Q 值")}</span>
                                <input
                                  type="number"
                                  min={0.1}
                                  max={20}
                                  step={0.1}
                                  value={b[2]}
                                  onChange={(e) => updateParamEq(idx, 2, Number(e.target.value))}
                                />
                              </label>
                            </div>
                          ))}
                          <div className="chip-row">
                            <button
                              type="button"
                              className="chip"
                              onClick={() =>
                                setParamEqBands([
                                  [80, 0, 0.8],
                                  [1000, 0, 1],
                                  [12000, 0, 0.8],
                                ])
                              }
                            >
                              {t("重置参量均衡器")}
                            </button>
                          </div>
                          <div className="setting-hint">
                            {t("参量均衡在 WASAPI 引擎输出时生效；关闭 WASAPI 引擎时自动旁路")}
                          </div>
                        </div>
                      )}
                    </section>
                    <section className="setting-section">
                      <div className="setting-row-head">
                        <h3>{t("输出设备")}</h3>
                        <p>{t("选择音频输出设备")}</p>
                      </div>
                      <GlassSelect
                        className="audio-device-select"
                        value={deviceName}
                        onChange={setDeviceName}
                        ariaLabel={t("输出设备")}
                        options={[
                          { value: "", label: t("系统默认") },
                          ...devices.map((d) => ({ value: d, label: d })),
                        ]}
                      />
                    </section>
                    <section className="setting-section">
                      <div className="setting-switch-row">
                        <div>
                          <b>{t("ReplayGain 音量均衡")}</b>
                          <span>{t("根据不同歌曲响度自动调整音量")}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={replayGainOn}
                          className={"settings-switch" + (replayGainOn ? " on" : "")}
                          onClick={() => setReplayGainOn((v) => !v)}
                        >
                          <i />
                        </button>
                      </div>
                    </section>
                  </>
  );
}
