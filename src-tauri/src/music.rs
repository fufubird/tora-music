//! 音乐播放引擎：rodio + symphonia（解码/输出），lofty（标签/封面/时长）。
//! TORA MUSIC 桌面播放器的本地音频后端。

use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use lofty::prelude::*;
use lofty::tag::ItemKey;
use rodio::{Decoder, DeviceSinkBuilder, Player, Source as RodioSource};

#[derive(Clone, Serialize, Default)]
pub struct MusicState {
    pub ok: bool,
    pub playing: bool,
    pub paused: bool,
    pub ended: bool,
    pub path: String,
    pub position: f64,
    pub duration: f64,
    pub volume: f32,
    pub error: String,
    #[serde(default)]
    pub engine: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct MusicTrack {
    pub path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_artist: String,
    pub track: u32,
    pub disc: u32,
    pub year: u32,
    pub genre: String,
    pub duration: f64,
    pub bitrate: u32,
    pub sample_rate: u32,
    pub channels: u32,
    pub format: String,
    pub has_cover: bool,
    #[serde(default)]
    pub replaygain: f32,
    pub size: u64,
    pub created: i64,
    pub modified: i64,
}

enum MusicCmd {
    Play {
        path: String,
        volume: f32,
        cleanup: Option<PathBuf>,
    },
    Pause,
    Resume,
    Stop,
    Seek(f64),
    SetVolume(f32),
    SetGain(f32),
    SetNext {
        path: Option<String>,
        fade_ms: u64,
    },
    SetDevice {
        name: Option<String>,
    },
    ReloadSink,
}

static MUSIC_TX: OnceLock<Mutex<Option<Sender<MusicCmd>>>> = OnceLock::new();
static WASAPI_ENGINE: AtomicBool = AtomicBool::new(false);
static MUSIC_STATE: OnceLock<Mutex<MusicState>> = OnceLock::new();

fn state_cell() -> &'static Mutex<MusicState> {
    MUSIC_STATE.get_or_init(|| {
        Mutex::new(MusicState {
            ok: true,
            volume: 0.8,
            ..Default::default()
        })
    })
}

fn set_state(patch: impl FnOnce(&mut MusicState)) {
    if let Ok(mut st) = state_cell().lock() {
        patch(&mut st);
    }
}

fn ffmpeg_exe() -> Option<PathBuf> {
    let mut cands: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            cands.push(dir.join("ffmpeg").join("ffmpeg.exe"));
            cands.push(dir.join("resources").join("ffmpeg").join("ffmpeg.exe"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        cands.push(cwd.join("ffmpeg").join("ffmpeg.exe"));
        cands.push(cwd.join("..").join("ffmpeg").join("ffmpeg.exe"));
    }
    cands.into_iter().find(|p| p.exists())
}

/// 如果没有中文字体，某些系统会缺字；这里用 ffmpeg 把不支持的格式转成 FLAC 再播。
fn transcode_with_ffmpeg(input: &str) -> Result<PathBuf, String> {
    let ffmpeg = ffmpeg_exe().ok_or_else(|| "不支持该音频格式，且未找到 ffmpeg".to_string())?;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let out =
        std::env::temp_dir().join(format!("tora_music_{}_{}.flac", std::process::id(), nanos));
    let status = std::process::Command::new(ffmpeg)
        .args([
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            input,
            "-vn",
            "-f",
            "flac",
            "-compression_level",
            "0",
        ])
        .arg(&out)
        .status()
        .map_err(|e| format!("ffmpeg 启动失败: {e}"))?;
    if !status.success() || !out.exists() {
        let _ = std::fs::remove_file(&out);
        return Err("ffmpeg 转码失败（不支持的音频格式）".to_string());
    }
    Ok(out)
}

fn open_decoder(path: &str) -> Result<(Decoder<BufReader<File>>, f64, Option<PathBuf>), String> {
    let file = File::open(path).map_err(|e| format!("打开音频失败: {e}"))?;
    match Decoder::try_from(file) {
        Ok(dec) => {
            let dur = dec.total_duration().map(|d| d.as_secs_f64()).unwrap_or(0.0);
            Ok((dec, dur, None))
        }
        Err(first_err) => {
            let out =
                transcode_with_ffmpeg(path).map_err(|e| format!("解码失败（{first_err}）；{e}"))?;
            let file = File::open(&out).map_err(|e| format!("打开转码文件失败: {e}"))?;
            let dec = Decoder::try_from(file).map_err(|e| {
                let _ = std::fs::remove_file(&out);
                format!("转码后仍无法解码: {e}")
            })?;
            let dur = dec.total_duration().map(|d| d.as_secs_f64()).unwrap_or(0.0);
            Ok((dec, dur, Some(out)))
        }
    }
}

/* ============ 5 段均衡器（RBJ peaking biquad，实时 DSP） ============ */

const EQ_FREQS: [f32; 10] = [
    32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];
const EQ_Q: [f32; 10] = [1.1, 1.15, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.15, 1.1];

#[derive(Clone, Copy)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Default for Biquad {
    fn default() -> Self {
        Biquad {
            b0: 1.0,
            b1: 0.0,
            b2: 0.0,
            a1: 0.0,
            a2: 0.0,
            z1: 0.0,
            z2: 0.0,
        }
    }
}

impl Biquad {
    fn peaking(sr: f32, freq: f32, gain_db: f32, q: f32) -> Self {
        if sr <= 0.0 || gain_db.abs() < 0.05 {
            return Biquad::default();
        }
        let f = freq.min(sr * 0.45).max(10.0);
        let a = 10.0_f32.powf(gain_db / 40.0);
        let w0 = 2.0 * std::f32::consts::PI * f / sr;
        let alpha = w0.sin() / (2.0 * q.max(0.1));
        let cos = w0.cos();
        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos;
        let b2 = 1.0 - alpha * a;
        let a0 = 1.0 + alpha / a;
        let a1 = -2.0 * cos;
        let a2 = 1.0 - alpha / a;
        Biquad {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    fn process(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

struct EqShared {
    version: AtomicU64,
    bands: Mutex<[f32; 10]>,
    preamp: Mutex<f32>,
    params: Mutex<Vec<(f32, f32, f32)>>,
}

impl EqShared {
    fn new() -> Self {
        EqShared {
            version: AtomicU64::new(0),
            bands: Mutex::new([0.0; 10]),
            preamp: Mutex::new(0.0),
            params: Mutex::new(Vec::new()),
        }
    }
}

static MUSIC_EQ: OnceLock<Arc<EqShared>> = OnceLock::new();

fn eq_shared() -> Arc<EqShared> {
    MUSIC_EQ.get_or_init(|| Arc::new(EqShared::new())).clone()
}

struct EqSource<S> {
    input: S,
    shared: Arc<EqShared>,
    channels: usize,
    ch_index: usize,
    sr: f32,
    bands: [f32; 10],
    filters: Vec<[Biquad; 10]>,
    version: u64,
    active: bool,
    bands_active: bool,
    params: Vec<(f32, f32, f32)>,
    param_filters: Vec<Vec<Biquad>>,
    params_active: bool,
    preamp_gain: f32,
}

impl<S: RodioSource<Item = f32>> EqSource<S> {
    fn new(input: S, shared: Arc<EqShared>) -> Self {
        let channels = input.channels().get() as usize;
        let sr = input.sample_rate().get() as f32;
        let mut s = EqSource {
            input,
            shared,
            channels: channels.max(1),
            ch_index: 0,
            sr,
            bands: [0.0; 10],
            filters: vec![[Biquad::default(); 10]; channels.max(1)],
            version: u64::MAX,
            active: false,
            bands_active: false,
            params: Vec::new(),
            param_filters: Vec::new(),
            params_active: false,
            preamp_gain: 1.0,
        };
        s.reload();
        s
    }

    fn reload(&mut self) {
        if let Ok(b) = self.shared.bands.lock() {
            self.bands = *b;
        }
        self.version = self.shared.version.load(Ordering::Relaxed);
        self.bands_active = self.bands.iter().any(|x| x.abs() > 0.01);
        self.params = self
            .shared
            .params
            .lock()
            .map(|v| v.clone())
            .unwrap_or_default();
        self.params.retain(|&(freq, gain, q)| {
            freq.is_finite()
                && gain.is_finite()
                && q.is_finite()
                && (20.0..=20000.0).contains(&freq)
                && gain.abs() > 0.05
                && (0.1..=20.0).contains(&q)
        });
        self.params.truncate(8);
        self.params_active = !self.params.is_empty();
        let pre = self.shared.preamp.lock().map(|v| *v).unwrap_or(0.0);
        self.preamp_gain = 10.0_f32.powf(pre.clamp(-12.0, 6.0) / 20.0);
        self.active =
            self.bands_active || self.params_active || (self.preamp_gain - 1.0).abs() > 0.005;
        for ch in 0..self.filters.len() {
            for i in 0..10 {
                self.filters[ch][i] = Biquad::peaking(self.sr, EQ_FREQS[i], self.bands[i], EQ_Q[i]);
            }
        }
        self.param_filters = self
            .params
            .iter()
            .map(|_| vec![Biquad::default(); self.channels.max(1)])
            .collect();
        for (bi, &(freq, gain, q)) in self.params.iter().enumerate() {
            for ch in 0..self.channels.max(1) {
                self.param_filters[bi][ch] = Biquad::peaking(self.sr, freq, gain, q);
            }
        }
    }
}

impl<S: RodioSource<Item = f32>> Iterator for EqSource<S> {
    type Item = f32;

    fn next(&mut self) -> Option<Self::Item> {
        let x = self.input.next()?;
        let g = self.shared.version.load(Ordering::Relaxed);
        if g != self.version {
            self.reload();
        }
        let ch = self.ch_index;
        self.ch_index = (self.ch_index + 1) % self.channels;
        if !self.active {
            return Some(x);
        }
        let mut y = x * self.preamp_gain;
        if self.bands_active {
            for i in 0..10 {
                y = self.filters[ch][i].process(y);
            }
        }
        if self.params_active {
            for band in self.param_filters.iter_mut() {
                y = band[ch].process(y);
            }
        }
        // 软限幅，避免 EQ/预增益提升后削波
        Some(y.clamp(-0.999, 0.999))
    }
}

impl<S: RodioSource<Item = f32>> RodioSource for EqSource<S> {
    fn current_span_len(&self) -> Option<usize> {
        self.input.current_span_len()
    }
    fn channels(&self) -> rodio::ChannelCount {
        self.input.channels()
    }
    fn sample_rate(&self) -> rodio::SampleRate {
        self.input.sample_rate()
    }
    fn total_duration(&self) -> Option<Duration> {
        self.input.total_duration()
    }
    fn try_seek(&mut self, pos: Duration) -> Result<(), rodio::source::SeekError> {
        self.input.try_seek(pos)?;
        for ch in self.filters.iter_mut() {
            for f in ch.iter_mut() {
                f.z1 = 0.0;
                f.z2 = 0.0;
            }
        }
        for band in self.param_filters.iter_mut() {
            for f in band.iter_mut() {
                f.z1 = 0.0;
                f.z2 = 0.0;
            }
        }
        Ok(())
    }
}

fn wrap_eq<S: RodioSource<Item = f32>>(input: S, eq: Arc<EqShared>) -> EqSource<S> {
    EqSource::new(input, eq)
}

fn gain_mul(db: f32) -> f32 {
    10.0_f32.powf(db.clamp(-15.0, 15.0) / 20.0)
}

fn cleanup_file(p: &mut Option<PathBuf>) {
    if let Some(t) = p.take() {
        let _ = std::fs::remove_file(t);
    }
}

fn device_display_name(d: &rodio::cpal::Device) -> Option<String> {
    use rodio::cpal::traits::DeviceTrait;
    d.description().ok().map(|x| x.name().to_string())
}

fn open_sink_for(device_name: &Option<String>) -> Result<rodio::MixerDeviceSink, String> {
    use rodio::cpal::traits::HostTrait;
    let low_latency = WASAPI_ENGINE.load(Ordering::Relaxed);
    let open_dev = |d: rodio::cpal::Device| -> Result<rodio::MixerDeviceSink, String> {
        let mut b =
            DeviceSinkBuilder::from_device(d).map_err(|e| format!("打开音频设备失败: {e}"))?;
        if low_latency {
            // WASAPI 低延迟引擎：固定较小缓冲（约 10ms @48k）
            b = b.with_buffer_size(rodio::cpal::BufferSize::Fixed(512));
        }
        let mut s = b
            .open_sink_or_fallback()
            .map_err(|e| format!("打开音频输出流失败: {e}"))?;
        s.log_on_drop(false);
        Ok(s)
    };
    if let Some(want) = device_name {
        if !want.trim().is_empty() {
            let host = rodio::cpal::default_host();
            if let Ok(devs) = host.output_devices() {
                for d in devs {
                    if let Some(n) = device_display_name(&d) {
                        if n == *want {
                            return open_dev(d);
                        }
                    }
                }
            }
        }
    }
    let host = rodio::cpal::default_host();
    let d = host
        .default_output_device()
        .ok_or_else(|| "音频输出设备不可用".to_string())?;
    open_dev(d)
}

fn audio_thread(rx: mpsc::Receiver<MusicCmd>) {
    let eq = eq_shared();
    let mut sink: Option<rodio::MixerDeviceSink> = None;
    let mut exclusive_handle: Option<exclusive::Handle> = None;
    let mut device_name: Option<String> = None;
    let mut player: Option<Player> = None;
    let mut volume: f32 = 0.8;
    let mut gain_db: f32 = 0.0;
    let mut temp_file: Option<PathBuf> = None;
    let mut owned_download: Option<PathBuf> = None;
    let mut ended = false;

    // 预加载的下一首（无缝衔接 / 交叉淡入）
    let mut next_decoder: Option<Decoder<BufReader<File>>> = None;
    let mut next_temp: Option<PathBuf> = None;
    let mut next_path = String::new();
    let mut next_duration = 0.0_f64;
    let mut next_fade_ms: u64 = 0;
    let mut next_player: Option<Player> = None;
    let mut next_fade_elapsed: Duration = Duration::ZERO;
    let mut next_fade_last: Option<Instant> = None;

    loop {
        let msg = rx.recv_timeout(Duration::from_millis(60));
        match msg {
            Ok(MusicCmd::Play {
                path,
                volume: vol,
                cleanup,
            }) => {
                volume = vol.clamp(0.0, 1.5);
                ended = false;
                player = None;
                next_player = None;
                next_decoder = None;
                next_fade_elapsed = Duration::ZERO;
                next_fade_last = None;
                next_path.clear();
                next_duration = 0.0;
                next_fade_ms = 0;
                cleanup_file(&mut temp_file);
                cleanup_file(&mut owned_download);
                cleanup_file(&mut next_temp);
                let mut fallback_reason: Option<String> = None;
                if WASAPI_ENGINE.load(Ordering::Relaxed) {
                    if exclusive_handle.is_none() {
                        match exclusive::spawn(device_name.clone()) {
                            Ok(h) => exclusive_handle = Some(h),
                            Err(e) => fallback_reason = Some(e),
                        }
                    }
                    if let Some(ex) = exclusive_handle.as_ref() {
                        // 释放共享输出占用的设备
                        sink = None;
                        match ex.play(path.clone(), volume, cleanup.clone(), 0.0, false) {
                            Ok(()) => {
                                owned_download = None;
                                continue;
                            }
                            Err(e) => {
                                fallback_reason = Some(e);
                                if let Some(h) = exclusive_handle.take() {
                                    h.shutdown();
                                }
                            }
                        }
                    }
                }
                owned_download = cleanup;
                match open_decoder(&path) {
                    Ok((dec, dur, tmp)) => {
                        if let Some(t) = tmp {
                            temp_file = Some(t);
                        }
                        if sink.is_none() {
                            match open_sink_for(&device_name) {
                                Ok(s) => {
                                    sink = Some(s);
                                }
                                Err(e) => {
                                    set_state(|st| {
                                        st.ok = false;
                                        st.playing = false;
                                        st.paused = false;
                                        st.ended = false;
                                        st.path = path.clone();
                                        st.position = 0.0;
                                        st.duration = dur;
                                        st.volume = volume;
                                        st.error = e;
                                    });
                                    continue;
                                }
                            }
                        }
                        let p = Player::connect_new(sink.as_ref().unwrap().mixer());
                        p.set_volume((volume * gain_mul(gain_db)).clamp(0.0, 1.5));
                        p.append(wrap_eq(dec, eq.clone()));
                        p.play();
                        player = Some(p);
                        set_state(|st| {
                            st.ok = true;
                            st.playing = true;
                            st.paused = false;
                            st.ended = false;
                            st.path = path.clone();
                            st.position = 0.0;
                            st.duration = dur;
                            st.volume = volume;
                            st.error.clear();
                            st.engine = "共享输出（WASAPI Shared）".to_string();
                        });
                    }
                    Err(e) => {
                        set_state(|st| {
                            st.ok = false;
                            st.playing = false;
                            st.paused = false;
                            st.ended = false;
                            st.path = path.clone();
                            st.position = 0.0;
                            st.duration = 0.0;
                            st.volume = volume;
                            st.error = e;
                        });
                    }
                }
                if let Some(reason) = fallback_reason {
                    set_state(|st| {
                        st.engine = format!("共享回退（{reason}）");
                    });
                }
            }
            Ok(MusicCmd::Pause) => {
                if let Some(ex) = exclusive_handle.as_ref() {
                    ex.pause();
                    continue;
                }
                if let Some(p) = player.as_ref() {
                    p.pause();
                }
                if let Some(np) = next_player.as_ref() {
                    np.pause();
                }
                // 暂停时冻结交叉淡入计时
                if next_fade_last.is_some() {
                    if let Some(t0) = next_fade_last.take() {
                        next_fade_elapsed += t0.elapsed();
                    }
                }
                if let Some(p) = player.as_ref() {
                    let pos = p.get_pos().as_secs_f64();
                    set_state(|st| {
                        st.playing = true;
                        st.paused = true;
                        st.position = pos;
                    });
                }
            }
            Ok(MusicCmd::Resume) => {
                if let Some(ex) = exclusive_handle.as_ref() {
                    ex.resume();
                    continue;
                }
                if let Some(p) = player.as_ref() {
                    p.play();
                }
                if let Some(np) = next_player.as_ref() {
                    np.play();
                }
                if next_player.is_some() && next_fade_last.is_none() {
                    next_fade_last = Some(Instant::now());
                }
                set_state(|st| {
                    st.playing = true;
                    st.paused = false;
                    st.ended = false;
                });
            }
            Ok(MusicCmd::Stop) => {
                if let Some(ex) = exclusive_handle.as_ref() {
                    ex.stop();
                    continue;
                }
                player = None;
                next_player = None;
                next_decoder = None;
                next_fade_elapsed = Duration::ZERO;
                next_fade_last = None;
                next_path.clear();
                next_duration = 0.0;
                next_fade_ms = 0;
                ended = false;
                cleanup_file(&mut temp_file);
                cleanup_file(&mut owned_download);
                cleanup_file(&mut next_temp);
                set_state(|st| {
                    st.playing = false;
                    st.paused = false;
                    st.ended = false;
                    st.position = 0.0;
                    st.error.clear();
                });
            }
            Ok(MusicCmd::Seek(pos)) => {
                if let Some(ex) = exclusive_handle.as_ref() {
                    ex.seek(pos);
                    continue;
                }
                if let Some(p) = player.as_ref() {
                    let target = Duration::from_secs_f64(pos.max(0.0));
                    match p.try_seek(target) {
                        Ok(_) => {
                            let real = p.get_pos().as_secs_f64();
                            set_state(|st| {
                                st.position = real;
                                st.ended = false;
                                st.paused = p.is_paused();
                            });
                        }
                        Err(e) => {
                            set_state(|st| {
                                st.error = format!("跳转失败: {e}");
                            });
                        }
                    }
                }
                // 如果交叉淡入已开始，取消下一个播放器并重新预加载
                if next_player.take().is_some() {
                    next_fade_elapsed = Duration::ZERO;
                    next_fade_last = None;
                    next_decoder = None;
                    cleanup_file(&mut next_temp);
                    if !next_path.is_empty() {
                        if let Ok((dec, dur, tmp)) = open_decoder(&next_path.clone()) {
                            next_decoder = Some(dec);
                            next_duration = dur;
                            next_temp = tmp;
                        } else {
                            next_path.clear();
                            next_duration = 0.0;
                            next_fade_ms = 0;
                        }
                    }
                }
            }
            Ok(MusicCmd::SetVolume(v)) => {
                if let Some(ex) = exclusive_handle.as_ref() {
                    volume = v.clamp(0.0, 1.5);
                    ex.set_volume(volume);
                    set_state(|st| st.volume = volume);
                    continue;
                }
                volume = v.clamp(0.0, 1.5);
                let eff = (volume * gain_mul(gain_db)).clamp(0.0, 1.5);
                if let Some(p) = player.as_ref() {
                    if next_player.is_none() {
                        p.set_volume(eff);
                    }
                }
                set_state(|st| st.volume = volume);
            }
            Ok(MusicCmd::SetGain(db)) => {
                if let Some(ex) = exclusive_handle.as_ref() {
                    gain_db = db.clamp(-15.0, 15.0);
                    ex.set_gain(gain_db);
                    continue;
                }
                gain_db = db.clamp(-15.0, 15.0);
                let eff = (volume * gain_mul(gain_db)).clamp(0.0, 1.5);
                if let Some(p) = player.as_ref() {
                    if next_player.is_none() {
                        p.set_volume(eff);
                    }
                }
            }
            Ok(MusicCmd::SetNext { path, fade_ms }) => {
                if let Some(ex) = exclusive_handle.as_ref() {
                    ex.set_next(path);
                    continue;
                }
                next_player = None;
                next_decoder = None;
                next_fade_elapsed = Duration::ZERO;
                next_fade_last = None;
                next_path.clear();
                next_duration = 0.0;
                next_fade_ms = 0;
                cleanup_file(&mut next_temp);
                if let Some(path) = path {
                    match open_decoder(&path) {
                        Ok((dec, dur, tmp)) => {
                            next_decoder = Some(dec);
                            next_path = path;
                            next_duration = dur;
                            next_fade_ms = fade_ms;
                            next_temp = tmp;
                        }
                        Err(_) => {
                            // 预加载失败则走普通结束流程
                        }
                    }
                }
            }
            Ok(MusicCmd::SetDevice { name }) => {
                device_name = name.clone();
                let mut device_fallback: Option<String> = None;
                if WASAPI_ENGINE.load(Ordering::Relaxed) {
                    let (e_path, e_pos, e_paused, e_playing) = state_cell()
                        .lock()
                        .map(|st| (st.path.clone(), st.position, st.paused, st.playing))
                        .unwrap_or_default();
                    if let Some(h) = exclusive_handle.take() {
                        h.shutdown();
                    }
                    player = None;
                    next_player = None;
                    next_decoder = None;
                    next_path.clear();
                    sink = None;
                    match exclusive::spawn(device_name.clone()) {
                        Ok(h) => {
                            exclusive_handle = Some(h);
                            if (e_playing || e_paused)
                                && !e_path.is_empty()
                                && Path::new(&e_path).exists()
                            {
                                match exclusive_handle.as_ref().unwrap().play(
                                    e_path.clone(),
                                    volume,
                                    None,
                                    e_pos,
                                    e_paused,
                                ) {
                                    Ok(()) => continue,
                                    Err(e) => {
                                        device_fallback = Some(e);
                                        if let Some(h) = exclusive_handle.take() {
                                            h.shutdown();
                                        }
                                    }
                                }
                            } else {
                                set_state(|st| {
                                    st.ok = true;
                                    st.playing = false;
                                    st.paused = false;
                                    st.ended = false;
                                    st.position = 0.0;
                                    st.volume = volume;
                                    st.error.clear();
                                    st.engine = "WASAPI 独占（就绪）".to_string();
                                });
                                continue;
                            }
                        }
                        Err(e) => device_fallback = Some(e),
                    }
                }
                let (cur_path, cur_pos, was_paused, was_playing) = state_cell()
                    .lock()
                    .map(|st| (st.path.clone(), st.position, st.paused, st.playing))
                    .unwrap_or_default();
                player = None;
                next_player = None;
                next_decoder = None;
                next_fade_elapsed = Duration::ZERO;
                next_fade_last = None;
                next_path.clear();
                next_duration = 0.0;
                next_fade_ms = 0;
                cleanup_file(&mut next_temp);
                sink = None;
                match open_sink_for(&device_name) {
                    Ok(s) => {
                        sink = Some(s);
                        // 只有当前确实处于播放/暂停会话时才恢复曲目；停止状态绝不能重建播放器（否则会“自动播放”）
                        if (was_playing || was_paused)
                            && !cur_path.is_empty()
                            && Path::new(&cur_path).exists()
                        {
                            match open_decoder(&cur_path) {
                                Ok((dec, dur, tmp)) => {
                                    if let Some(t) = tmp {
                                        cleanup_file(&mut temp_file);
                                        temp_file = Some(t);
                                    }
                                    let p = Player::connect_new(sink.as_ref().unwrap().mixer());
                                    p.set_volume((volume * gain_mul(gain_db)).clamp(0.0, 1.5));
                                    let mut src = wrap_eq(dec, eq.clone());
                                    if cur_pos > 0.05 {
                                        let _ = src.try_seek(Duration::from_secs_f64(cur_pos));
                                    }
                                    p.append(src);
                                    if was_paused {
                                        p.pause();
                                    } else {
                                        p.play();
                                    }
                                    player = Some(p);
                                    set_state(|st| {
                                        st.ok = true;
                                        st.playing = was_playing || was_paused;
                                        st.paused = was_paused;
                                        st.ended = false;
                                        st.path = cur_path;
                                        st.position = cur_pos;
                                        st.duration = dur;
                                        st.volume = volume;
                                        st.error.clear();
                                    });
                                }
                                Err(e) => {
                                    set_state(|st| {
                                        st.ok = false;
                                        st.playing = false;
                                        st.paused = false;
                                        st.error = e;
                                    });
                                }
                            }
                        } else {
                            set_state(|st| {
                                st.ok = true;
                                st.playing = false;
                                st.paused = false;
                                st.ended = false;
                                st.position = 0.0;
                                st.volume = volume;
                                st.error.clear();
                            });
                        }
                    }
                    Err(e) => {
                        set_state(|st| {
                            st.ok = false;
                            st.playing = false;
                            st.paused = false;
                            st.error = e;
                        });
                    }
                }
                if let Some(reason) = device_fallback {
                    set_state(|st| {
                        st.engine = format!("共享回退（{reason}）");
                    });
                }
            }
            Ok(MusicCmd::ReloadSink) => {
                let (cur_path, cur_pos, was_paused, was_playing) = state_cell()
                    .lock()
                    .map(|st| (st.path.clone(), st.position, st.paused, st.playing))
                    .unwrap_or_default();
                player = None;
                next_player = None;
                next_decoder = None;
                next_fade_elapsed = Duration::ZERO;
                next_fade_last = None;
                next_path.clear();
                next_duration = 0.0;
                next_fade_ms = 0;
                cleanup_file(&mut next_temp);
                sink = None;
                if let Some(h) = exclusive_handle.take() {
                    h.shutdown();
                }
                let mut shared_fallback: Option<String> = None;
                if WASAPI_ENGINE.load(Ordering::Relaxed) {
                    match exclusive::spawn(device_name.clone()) {
                        Ok(h) => {
                            exclusive_handle = Some(h);
                            if (was_playing || was_paused)
                                && !cur_path.is_empty()
                                && Path::new(&cur_path).exists()
                            {
                                match exclusive_handle.as_ref().unwrap().play(
                                    cur_path.clone(),
                                    volume,
                                    None,
                                    cur_pos,
                                    was_paused,
                                ) {
                                    Ok(()) => continue,
                                    Err(e) => {
                                        shared_fallback = Some(e);
                                        if let Some(h) = exclusive_handle.take() {
                                            h.shutdown();
                                        }
                                    }
                                }
                            } else {
                                set_state(|st| {
                                    st.ok = true;
                                    st.playing = false;
                                    st.paused = false;
                                    st.ended = false;
                                    st.position = 0.0;
                                    st.volume = volume;
                                    st.error.clear();
                                    st.engine = "WASAPI 独占（就绪）".to_string();
                                });
                                continue;
                            }
                        }
                        Err(e) => shared_fallback = Some(e),
                    }
                }
                match open_sink_for(&device_name) {
                    Ok(s) => {
                        sink = Some(s);
                        if (was_playing || was_paused)
                            && !cur_path.is_empty()
                            && Path::new(&cur_path).exists()
                        {
                            match open_decoder(&cur_path) {
                                Ok((dec, dur, tmp)) => {
                                    if let Some(t) = tmp {
                                        cleanup_file(&mut temp_file);
                                        temp_file = Some(t);
                                    }
                                    let p = Player::connect_new(sink.as_ref().unwrap().mixer());
                                    p.set_volume((volume * gain_mul(gain_db)).clamp(0.0, 1.5));
                                    let mut src = wrap_eq(dec, eq.clone());
                                    if cur_pos > 0.05 {
                                        let _ = src.try_seek(Duration::from_secs_f64(cur_pos));
                                    }
                                    p.append(src);
                                    if was_paused {
                                        p.pause();
                                    } else {
                                        p.play();
                                    }
                                    player = Some(p);
                                    let engine_text = match &shared_fallback {
                                        Some(r) => format!("共享回退（{r}）"),
                                        None => "共享输出（WASAPI Shared）".to_string(),
                                    };
                                    set_state(|st| {
                                        st.ok = true;
                                        st.playing = was_playing || was_paused;
                                        st.paused = was_paused;
                                        st.ended = false;
                                        st.path = cur_path;
                                        st.position = cur_pos;
                                        st.duration = dur;
                                        st.volume = volume;
                                        st.error.clear();
                                        st.engine = engine_text;
                                    });
                                }
                                Err(e) => {
                                    set_state(|st| {
                                        st.ok = false;
                                        st.playing = false;
                                        st.paused = false;
                                        st.error = e;
                                    });
                                }
                            }
                        } else {
                            set_state(|st| {
                                st.ok = true;
                                st.playing = false;
                                st.paused = false;
                                st.ended = false;
                                st.position = 0.0;
                                st.volume = volume;
                                st.error.clear();
                                st.engine = match &shared_fallback {
                                    Some(r) => format!("共享回退（{r}）"),
                                    None => "共享输出（WASAPI Shared）".to_string(),
                                };
                            });
                        }
                    }
                    Err(e) => {
                        set_state(|st| {
                            st.ok = false;
                            st.playing = false;
                            st.paused = false;
                            st.error = e;
                        });
                    }
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }

        // 当前曲目正常结束（没有预加载下一首）
        if let Some(p) = player.as_ref() {
            if p.empty()
                && !p.is_paused()
                && next_player.is_none()
                && next_decoder.is_none()
                && !ended
            {
                ended = true;
                let dur = state_cell().lock().map(|s| s.duration).unwrap_or(0.0);
                set_state(|st| {
                    st.playing = false;
                    st.paused = false;
                    st.ended = true;
                    st.position = dur;
                });
            }
        }

        // 触发预加载下一首
        let mut start_swap = false;
        let mut start_fade = false;
        {
            if let Some(p) = player.as_ref() {
                if !p.is_paused() && next_player.is_none() && next_decoder.is_some() {
                    let pos = p.get_pos().as_secs_f64();
                    let dur = state_cell().lock().map(|s| s.duration).unwrap_or(0.0);
                    let remain = (dur - pos).max(0.0);
                    let fade_s = next_fade_ms as f64 / 1000.0;
                    let empty = p.empty();
                    if fade_s <= 0.001 {
                        // 无缝：在当前结束前极短时间无缝衔接，避免轮询间隔造成空拍
                        if empty || remain <= 0.04 {
                            start_swap = true;
                        }
                    } else if remain <= fade_s || empty {
                        start_fade = true;
                    }
                }
            }
        }
        if (start_swap || start_fade) && sink.is_some() {
            if let Some(dec) = next_decoder.take() {
                let np = Player::connect_new(sink.as_ref().unwrap().mixer());
                np.set_volume(if start_swap {
                    (volume * gain_mul(gain_db)).clamp(0.0, 1.5)
                } else {
                    0.0
                });
                np.append(wrap_eq(dec, eq.clone()));
                np.play();
                next_player = Some(np);
                if start_swap {
                    player = next_player.take();
                    if let Some(p) = player.as_ref() {
                        p.set_volume((volume * gain_mul(gain_db)).clamp(0.0, 1.5));
                    }
                    cleanup_file(&mut temp_file);
                    temp_file = next_temp.take();
                    let np_path = std::mem::take(&mut next_path);
                    let np_dur = next_duration;
                    next_duration = 0.0;
                    next_fade_ms = 0;
                    next_fade_elapsed = Duration::ZERO;
                    next_fade_last = None;
                    ended = false;
                    set_state(|st| {
                        st.ok = true;
                        st.playing = true;
                        st.paused = false;
                        st.ended = false;
                        st.path = np_path;
                        st.position = 0.0;
                        st.duration = np_dur;
                        st.volume = volume;
                        st.error.clear();
                    });
                } else {
                    next_fade_elapsed = Duration::ZERO;
                    next_fade_last = Some(Instant::now());
                }
            }
        }

        // 交叉淡入进度
        if next_player.is_some() && !start_swap {
            let fade_s = next_fade_ms as f64 / 1000.0;
            let paused_now = player.as_ref().map(|p| p.is_paused()).unwrap_or(true);
            if !paused_now {
                if let Some(t0) = next_fade_last.take() {
                    next_fade_elapsed += t0.elapsed();
                }
                next_fade_last = Some(Instant::now());
            }
            let t = if fade_s <= 0.001 {
                1.0
            } else {
                (next_fade_elapsed.as_secs_f64() / fade_s).min(1.0)
            };
            let cur_empty = player.as_ref().map(|p| p.empty()).unwrap_or(true);
            let g = (volume * gain_mul(gain_db)).clamp(0.0, 1.5);
            if let Some(p) = player.as_ref() {
                p.set_volume(g * (1.0 - t as f32));
            }
            if let Some(np) = next_player.as_ref() {
                np.set_volume(g * t as f32);
            }
            if t >= 1.0 || cur_empty {
                if let Some(p) = player.as_ref() {
                    p.stop();
                }
                player = next_player.take();
                if let Some(p) = player.as_ref() {
                    p.set_volume((volume * gain_mul(gain_db)).clamp(0.0, 1.5));
                }
                cleanup_file(&mut temp_file);
                temp_file = next_temp.take();
                let np_path = std::mem::take(&mut next_path);
                let np_dur = next_duration;
                next_duration = 0.0;
                next_fade_ms = 0;
                next_fade_elapsed = Duration::ZERO;
                next_fade_last = None;
                ended = false;
                set_state(|st| {
                    st.ok = true;
                    st.playing = true;
                    st.paused = false;
                    st.ended = false;
                    st.path = np_path;
                    st.position = 0.0;
                    st.duration = np_dur;
                    st.volume = volume;
                    st.error.clear();
                });
            }
        }

        // 普通进度刷新
        if let Some(p) = player.as_ref() {
            if next_player.is_none() {
                let pos = p.get_pos().as_secs_f64();
                let is_paused = p.is_paused();
                let empty = p.empty();
                if empty && !is_paused && next_decoder.is_none() && !ended {
                    ended = true;
                    let dur = state_cell().lock().map(|s| s.duration).unwrap_or(0.0);
                    set_state(|st| {
                        st.playing = false;
                        st.paused = false;
                        st.ended = true;
                        st.position = dur;
                    });
                } else if !empty {
                    set_state(|st| {
                        st.position = pos;
                    });
                }
            }
        }
    }
}

fn ensure_thread() -> Result<Sender<MusicCmd>, String> {
    let cell = MUSIC_TX.get_or_init(|| Mutex::new(None));
    let mut guard = cell.lock().map_err(|_| "音乐引擎状态锁失败".to_string())?;
    if let Some(tx) = guard.as_ref() {
        return Ok(tx.clone());
    }
    let (tx, rx) = mpsc::channel::<MusicCmd>();
    std::thread::Builder::new()
        .name("tora-music".to_string())
        .spawn(move || audio_thread(rx))
        .map_err(|e| format!("启动音乐线程失败: {e}"))?;
    *guard = Some(tx.clone());
    Ok(tx)
}

fn send_cmd(cmd: MusicCmd) -> Result<(), String> {
    let tx = ensure_thread()?;
    tx.send(cmd).map_err(|_| "音乐引擎已停止".to_string())
}

#[tauri::command]
pub fn music_play(path: String, volume: Option<f32>) -> Result<(), String> {
    let vol = volume.unwrap_or(0.8);
    send_cmd(MusicCmd::Play {
        path,
        volume: vol,
        cleanup: None,
    })
}

fn guess_audio_ext(url: &str, ctype: &str) -> String {
    let path = url.split('?').next().unwrap_or(url);
    if let Some(ext) = Path::new(path).extension().and_then(|e| e.to_str()) {
        let e = ext.to_lowercase();
        if matches!(
            e.as_str(),
            "mp3" | "flac" | "wav" | "m4a" | "aac" | "ogg" | "opus" | "wma" | "ape" | "webm"
        ) {
            return e;
        }
    }
    let ct = ctype.to_lowercase();
    if ct.contains("flac") {
        "flac".into()
    } else if ct.contains("mpeg") || ct.contains("mp3") {
        "mp3".into()
    } else if ct.contains("mp4") || ct.contains("m4a") || ct.contains("aac") {
        "m4a".into()
    } else if ct.contains("opus") {
        "opus".into()
    } else if ct.contains("ogg") {
        "ogg".into()
    } else if ct.contains("wav") {
        "wav".into()
    } else if ct.contains("webm") {
        "webm".into()
    } else if ct.contains("ape") {
        "ape".into()
    } else if ct.contains("wma") || ct.contains("x-ms-wma") {
        "wma".into()
    } else {
        "audio".into()
    }
}

/// 远程音乐：按候选 URL 依次下载到临时缓存，再交给同一个音频线程播放。
/// 支持 WebDAV（Basic Auth 头）、Jellyfin/Emby（token 在 URL，X-Emby-Token 头）。
/// 网络请求代理注入（原先在 sources 模块；音乐功能独立后收敛到本地）
fn apply_network_proxy(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    // 应用内暂未提供代理设置，保留构建入口方便以后统一接入
    builder
}

#[tauri::command]
pub async fn music_play_remote(
    urls: Vec<String>,
    headers: Option<std::collections::HashMap<String, String>>,
    volume: Option<f32>,
) -> Result<(), String> {
    let vol = volume.unwrap_or(0.8);
    let client = apply_network_proxy(
        reqwest::Client::builder()
            .timeout(Duration::from_secs(90))
            .connect_timeout(Duration::from_secs(12))
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"),
    )
    .build()
    .map_err(|e| format!("远程音频客户端失败: {e}"))?;
    let mut last_err = String::new();
    for url in urls.into_iter().filter(|u| !u.trim().is_empty()) {
        let mut req = client.get(&url);
        if let Some(hs) = &headers {
            for (k, v) in hs {
                req = req.header(k, v);
            }
        }
        match req.send().await {
            Ok(resp) => {
                let status = resp.status();
                if !status.is_success() {
                    last_err = format!("HTTP {}", status.as_u16());
                    continue;
                }
                let ctype = resp
                    .headers()
                    .get("content-type")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("")
                    .to_string();
                match resp.bytes().await {
                    Ok(bytes) if bytes.len() > 512 => {
                        let ext = guess_audio_ext(&url, &ctype);
                        use std::hash::{Hash, Hasher};
                        let mut h = std::collections::hash_map::DefaultHasher::new();
                        url.hash(&mut h);
                        let nanos = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_nanos())
                            .unwrap_or(0);
                        let path = std::env::temp_dir().join(format!(
                            "tora_music_remote_{}_{}_{}.{}",
                            std::process::id(),
                            h.finish(),
                            nanos,
                            ext
                        ));
                        std::fs::write(&path, &bytes)
                            .map_err(|e| format!("写入远程音频缓存失败: {e}"))?;
                        send_cmd(MusicCmd::Play {
                            path: path.to_string_lossy().to_string(),
                            volume: vol,
                            cleanup: Some(path),
                        })?;
                        return Ok(());
                    }
                    Ok(_) => {
                        last_err = "响应内容过小（不是音频？）".to_string();
                    }
                    Err(e) => {
                        last_err = format!("读取响应失败: {e}");
                    }
                }
            }
            Err(e) => {
                last_err = format!("请求失败: {e}");
            }
        }
    }
    Err(format!(
        "远程音频下载失败: {}",
        if last_err.is_empty() {
            "没有可用地址".to_string()
        } else {
            last_err
        }
    ))
}

#[tauri::command]
pub fn music_pause() -> Result<(), String> {
    send_cmd(MusicCmd::Pause)
}

#[tauri::command]
pub fn music_resume() -> Result<(), String> {
    send_cmd(MusicCmd::Resume)
}

#[tauri::command]
pub fn music_stop() -> Result<(), String> {
    send_cmd(MusicCmd::Stop)
}

#[tauri::command]
pub fn music_seek(seconds: f64) -> Result<(), String> {
    send_cmd(MusicCmd::Seek(seconds))
}

#[tauri::command]
pub fn music_set_volume(volume: f32) -> Result<(), String> {
    send_cmd(MusicCmd::SetVolume(volume))
}

#[tauri::command]
pub fn music_set_gain_db(gain_db: f32) -> Result<(), String> {
    send_cmd(MusicCmd::SetGain(gain_db))
}

#[tauri::command]
pub fn music_state() -> MusicState {
    state_cell().lock().map(|s| s.clone()).unwrap_or_default()
}

fn scan_one(path: &str) -> MusicTrack {
    let p = Path::new(path);
    let ext = p
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_uppercase();
    let file_stem = p
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();
    let parent = p
        .parent()
        .and_then(|s| s.file_name())
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_string();
    let mut track = MusicTrack {
        replaygain: 0.0,
        path: path.to_string(),
        title: file_stem.clone(),
        artist: String::new(),
        album: parent,
        album_artist: String::new(),
        track: 0,
        disc: 0,
        year: 0,
        genre: String::new(),
        duration: 0.0,
        bitrate: 0,
        sample_rate: 0,
        channels: 0,
        format: ext,
        has_cover: false,
        size: 0,
        created: 0,
        modified: 0,
    };
    if let Ok(md) = std::fs::metadata(p) {
        track.size = md.len();
        track.created = md
            .created()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        track.modified = md
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
    }
    if let Ok(tagged) = lofty::read_from_path(p) {
        let props = tagged.properties();
        track.duration = props.duration().as_secs_f64();
        track.bitrate = props.audio_bitrate().unwrap_or(0);
        track.sample_rate = props.sample_rate().unwrap_or(0);
        track.channels = props.channels().unwrap_or(0) as u32;
        let tag = tagged.primary_tag().or_else(|| tagged.first_tag());
        if let Some(tag) = tag {
            if let Some(v) = tag.get_string(&ItemKey::TrackTitle) {
                if !v.trim().is_empty() {
                    track.title = v.trim().to_string();
                }
            }
            if let Some(v) = tag.get_string(&ItemKey::TrackArtist) {
                track.artist = v.trim().to_string();
            }
            if let Some(v) = tag.get_string(&ItemKey::AlbumTitle) {
                if !v.trim().is_empty() {
                    track.album = v.trim().to_string();
                }
            }
            if let Some(v) = tag.get_string(&ItemKey::AlbumArtist) {
                track.album_artist = v.trim().to_string();
            }
            if let Some(v) = tag.get_string(&ItemKey::Genre) {
                track.genre = v.trim().to_string();
            }
            track.track = tag
                .get_string(&ItemKey::TrackNumber)
                .and_then(|s| s.trim().parse::<u32>().ok())
                .unwrap_or(0);
            track.disc = tag
                .get_string(&ItemKey::DiscNumber)
                .and_then(|s| s.trim().parse::<u32>().ok())
                .unwrap_or(0);
            track.year = tag
                .year()
                .or_else(|| {
                    tag.get_string(&ItemKey::Year)
                        .and_then(|s| s.trim().get(..4))
                        .and_then(|s| s.parse::<u32>().ok())
                })
                .unwrap_or(0);
            track.has_cover = !tag.pictures().is_empty();
            if let Some(v) = tag
                .get_string(&ItemKey::ReplayGainTrackGain)
                .or_else(|| tag.get_string(&ItemKey::ReplayGainAlbumGain))
            {
                let s = v.trim().trim_end_matches("dB").trim();
                if let Ok(g) = s.parse::<f32>() {
                    track.replaygain = g.clamp(-15.0, 15.0);
                }
            }
        }
    }
    if track.duration <= 0.0 {
        // 无法读标签时至少保留文件名
        track.title = file_stem;
    }
    track
}

#[tauri::command]
pub fn music_set_next(path: Option<String>, fade_ms: Option<u64>) -> Result<(), String> {
    send_cmd(MusicCmd::SetNext {
        path,
        fade_ms: fade_ms.unwrap_or(0),
    })
}

#[tauri::command]
pub fn music_set_engine(wasapi: bool) -> Result<(), String> {
    WASAPI_ENGINE.store(wasapi, Ordering::Relaxed);
    // 重建输出流以切换缓冲配置，并恢复当前曲目与进度
    send_cmd(MusicCmd::ReloadSink)
}

#[tauri::command]
pub fn music_set_param_eq(bands: Vec<[f32; 3]>) -> Result<(), String> {
    let shared = eq_shared();
    let mut out: Vec<(f32, f32, f32)> = Vec::new();
    for b in bands.into_iter().take(8) {
        let freq = if b[0].is_finite() {
            b[0].clamp(20.0, 20000.0)
        } else {
            1000.0
        };
        let gain = if b[1].is_finite() {
            b[1].clamp(-12.0, 12.0)
        } else {
            0.0
        };
        let q = if b[2].is_finite() {
            b[2].clamp(0.1, 20.0)
        } else {
            1.0
        };
        out.push((freq, gain, q));
    }
    if let Ok(mut p) = shared.params.lock() {
        *p = out;
    }
    shared.version.fetch_add(1, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn music_set_eq(bands: Vec<f32>) -> Result<(), String> {
    if bands.len() != 10 && bands.len() != 11 {
        return Err("均衡器需要 10 段参数（可选第 11 项为预增益 dB）".into());
    }
    let shared = eq_shared();
    if let Ok(mut b) = shared.bands.lock() {
        for i in 0..10 {
            b[i] = bands[i].clamp(-12.0, 12.0);
        }
    }
    if let Some(pre) = bands.get(10) {
        if let Ok(mut p) = shared.preamp.lock() {
            *p = pre.clamp(-12.0, 6.0);
        }
    } else if let Ok(mut p) = shared.preamp.lock() {
        *p = 0.0;
    }
    shared.version.fetch_add(1, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn music_list_devices() -> Result<Vec<String>, String> {
    use rodio::cpal::traits::HostTrait;
    let host = rodio::cpal::default_host();
    let devs = host
        .output_devices()
        .map_err(|e| format!("枚举音频设备失败: {e}"))?;
    let mut names: Vec<String> = Vec::new();
    for d in devs {
        if let Some(n) = device_display_name(&d) {
            if !names.contains(&n) {
                names.push(n);
            }
        }
    }
    Ok(names)
}

#[tauri::command]
pub fn music_set_device(name: Option<String>) -> Result<(), String> {
    send_cmd(MusicCmd::SetDevice { name })
}

/* ============ 系统媒体键 / Windows SMTC（souvlaki） ============ */

static MEDIA_CONTROLS: OnceLock<Mutex<Option<souvlaki::MediaControls>>> = OnceLock::new();

#[tauri::command]
pub fn music_media_controls_init(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use tauri::{Emitter, Manager};
        let cell = MEDIA_CONTROLS.get_or_init(|| Mutex::new(None));
        let mut guard = cell.lock().map_err(|_| "媒体控制状态锁失败".to_string())?;
        if guard.is_some() {
            return Ok(());
        }
        let win = app
            .get_webview_window("main")
            .ok_or_else(|| "找不到主窗口".to_string())?;
        let hwnd = win.hwnd().map_err(|e| format!("获取窗口句柄失败: {e}"))?;
        let cfg = souvlaki::PlatformConfig {
            display_name: "啸影音乐",
            dbus_name: "com.bird.senmusic",
            hwnd: Some(hwnd.0 as *mut std::ffi::c_void),
        };
        let mut controls = souvlaki::MediaControls::new(cfg)
            .map_err(|e| format!("系统媒体控制初始化失败: {e:?}"))?;
        let app_handle = app.clone();
        controls
            .attach(move |event| {
                use souvlaki::MediaControlEvent;
                let action = match event {
                    MediaControlEvent::Play => "play",
                    MediaControlEvent::Pause => "pause",
                    MediaControlEvent::Toggle => "toggle",
                    MediaControlEvent::Next => "next",
                    MediaControlEvent::Previous => "prev",
                    MediaControlEvent::Stop => "stop",
                    _ => "",
                };
                if !action.is_empty() {
                    let _ = app_handle.emit("music-media-key", action.to_string());
                }
            })
            .map_err(|e| format!("系统媒体控制绑定失败: {e:?}"))?;
        *guard = Some(controls);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Ok(())
    }
}

#[tauri::command]
pub fn music_media_update(
    title: String,
    artist: String,
    album: String,
    duration: Option<f64>,
    playing: bool,
    paused: bool,
    position: Option<f64>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        if let Some(cell) = MEDIA_CONTROLS.get() {
            if let Ok(mut guard) = cell.lock() {
                if let Some(controls) = guard.as_mut() {
                    let dur = duration.map(|d| Duration::from_secs_f64(d.max(0.0)));
                    let _ = controls.set_metadata(souvlaki::MediaMetadata {
                        title: Some(&title),
                        artist: Some(&artist),
                        album: Some(&album),
                        cover_url: None,
                        duration: dur,
                    });
                    let pos = position
                        .map(|p| souvlaki::MediaPosition(Duration::from_secs_f64(p.max(0.0))));
                    let pb = if playing && !paused {
                        souvlaki::MediaPlayback::Playing { progress: pos }
                    } else if paused {
                        souvlaki::MediaPlayback::Paused { progress: pos }
                    } else {
                        souvlaki::MediaPlayback::Stopped
                    };
                    let _ = controls.set_playback(pb);
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (title, artist, album, duration, playing, paused, position);
    }
    Ok(())
}

#[tauri::command]
pub async fn music_scan_files(app: tauri::AppHandle, files: Vec<String>) -> Vec<MusicTrack> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let _cache_lock = tag_cache_lock().lock();
        let cache_path = app
            .path()
            .app_data_dir()
            .ok()
            .map(|d| d.join("music_tag_cache.json"));
        let mut cache: std::collections::HashMap<String, (u64, i64, MusicTrack)> = cache_path
            .as_ref()
            .and_then(|f| std::fs::read_to_string(f).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let mut changed = false;
        // 缓存只保留当前扫描到的文件，清理历史路径/重复路径
        let file_set: std::collections::HashSet<String> = files
            .iter()
            .filter(|p| !p.trim().is_empty())
            .cloned()
            .collect();
        let before_len = cache.len();
        cache.retain(|k, _| file_set.contains(k));
        if cache.len() != before_len {
            changed = true;
        }
        let out: Vec<MusicTrack> = files
            .into_iter()
            .filter(|p| !p.trim().is_empty())
            .map(|p| {
                let md = std::fs::metadata(&p).ok();
                let size = md.as_ref().map(|m| m.len()).unwrap_or(0);
                let modified = md
                    .as_ref()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(0);
                if let Some((cs, cm, t)) = cache.get(&p) {
                    if *cs == size && *cm == modified {
                        return t.clone();
                    }
                }
                let t = scan_one(&p);
                cache.insert(p.clone(), (size, modified, t.clone()));
                changed = true;
                t
            })
            .collect();
        if changed {
            if let Some(f) = cache_path {
                if let Some(dir) = f.parent() {
                    let _ = std::fs::create_dir_all(dir);
                }
                if let Ok(s) = serde_json::to_string(&cache) {
                    let _ = std::fs::write(f, s);
                }
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

#[derive(Clone, serde::Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MusicCacheStats {
    pub count: u64,
    pub total_size: u64,
    pub age_days: i64,
    pub cache_path: String,
}

#[derive(Clone, serde::Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MusicCacheValidate {
    pub checked: u64,
    pub removed: u64,
    pub remaining: u64,
}

static TAG_CACHE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn tag_cache_lock() -> &'static Mutex<()> {
    TAG_CACHE_LOCK.get_or_init(|| Mutex::new(()))
}

fn tag_cache_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("music_tag_cache.json"))
}

#[tauri::command]
pub fn music_cache_stats(app: tauri::AppHandle) -> MusicCacheStats {
    let _cache_lock = tag_cache_lock().lock();
    use std::time::UNIX_EPOCH;
    let mut out = MusicCacheStats::default();
    let Some(path) = tag_cache_path(&app) else {
        return out;
    };
    out.cache_path = path.to_string_lossy().to_string();
    if let Ok(meta) = std::fs::metadata(&path) {
        if let Ok(modified) = meta.modified() {
            if let Ok(elapsed) = modified.duration_since(UNIX_EPOCH) {
                let now = std::time::SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                let age_secs = now.saturating_sub(elapsed.as_secs());
                out.age_days = (age_secs / 86400) as i64;
            }
        }
    }
    let cache: std::collections::HashMap<String, (u64, i64, MusicTrack)> =
        std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
    out.count = cache.len() as u64;
    out.total_size = cache.values().map(|(_, _, t)| t.size).sum();
    out
}

#[tauri::command]
pub fn music_cache_validate(app: tauri::AppHandle) -> MusicCacheValidate {
    let _cache_lock = tag_cache_lock().lock();
    use std::time::UNIX_EPOCH;
    let Some(path) = tag_cache_path(&app) else {
        return MusicCacheValidate::default();
    };
    let mut cache: std::collections::HashMap<String, (u64, i64, MusicTrack)> =
        std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
    let checked = cache.len() as u64;
    let before = cache.len();
    cache.retain(|p, (cs, cm, _)| {
        let Ok(md) = std::fs::metadata(p) else {
            return false;
        };
        if md.len() != *cs {
            return false;
        }
        let mtime = md
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        mtime == *cm
    });
    let removed = (before - cache.len()) as u64;
    let remaining = cache.len() as u64;
    if removed > 0 || before == 0 {
        if let Ok(s) = serde_json::to_string(&cache) {
            let _ = std::fs::write(&path, s);
        }
    }
    MusicCacheValidate {
        checked,
        removed,
        remaining,
    }
}

#[tauri::command]
pub fn music_cache_clear(app: tauri::AppHandle) -> Result<(), String> {
    let _cache_lock = tag_cache_lock().lock();
    let Some(path) = tag_cache_path(&app) else {
        return Ok(());
    };
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| format!("清空缓存失败: {e}"))?;
    }
    Ok(())
}

static COVER_MEM: OnceLock<Mutex<std::collections::HashMap<String, (i64, String)>>> =
    OnceLock::new();

fn cover_mem() -> &'static Mutex<std::collections::HashMap<String, (i64, String)>> {
    COVER_MEM.get_or_init(|| Mutex::new(std::collections::HashMap::new()))
}

fn cover_blocking_cached(_app: &tauri::AppHandle, path: String) -> Result<String, String> {
    use base64::Engine as _;
    let modified = std::fs::metadata(&path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // 内存缓存（本次运行内避免重复读标签）
    if let Ok(map) = cover_mem().lock() {
        if let Some((m, data)) = map.get(&path) {
            if *m == modified {
                return Ok(data.clone());
            }
        }
    }
    let tagged = lofty::read_from_path(&path).map_err(|e| format!("读取标签失败: {e}"))?;
    let tag = tagged
        .primary_tag()
        .or_else(|| tagged.first_tag())
        .ok_or_else(|| "没有音频标签".to_string())?;
    let pictures = tag.pictures();
    if pictures.is_empty() {
        return Err("没有内嵌封面".to_string());
    }
    let pic = pictures
        .iter()
        .find(|p| p.pic_type() == lofty::picture::PictureType::CoverFront)
        .unwrap_or(&pictures[0]);
    let mime = pic
        .mime_type()
        .map(|m| m.to_string())
        .unwrap_or_else(|| "image/jpeg".to_string());
    let b64 = base64::engine::general_purpose::STANDARD.encode(pic.data());
    let data = format!("data:{};base64,{}", mime, b64);
    if let Ok(mut map) = cover_mem().lock() {
        map.insert(path, (modified, data.clone()));
    }
    Ok(data)
}

#[tauri::command]
pub async fn music_cover(app: tauri::AppHandle, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || cover_blocking_cached(&app, path))
        .await
        .map_err(|e| format!("封面任务失败: {e}"))?
}

fn embedded_lyrics(path: &str) -> Option<String> {
    let tagged = lofty::read_from_path(path).ok()?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
    let s = tag.get_string(&ItemKey::Lyrics)?;
    if s.trim().is_empty() {
        None
    } else {
        Some(s.to_string())
    }
}

fn decode_lrc_bytes(bytes: &[u8]) -> Option<String> {
    if let Ok(s) = String::from_utf8(bytes.to_vec()) {
        return Some(s);
    }
    let (cow, _, _) = encoding_rs::GB18030.decode(bytes);
    let s = cow.into_owned();
    if s.trim().is_empty() { None } else { Some(s) }
}

#[tauri::command]
pub async fn music_lyrics_translation(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = Path::new(&path);
        let dir = p.parent()?;
        let stem = p.file_stem()?.to_str()?;
        let cands = [
            dir.join(format!("{stem}.trans.lrc")),
            dir.join(format!("{stem}.zh.lrc")),
            dir.join(format!("{stem}.cn.lrc")),
            dir.join(format!("{stem}.translation.lrc")),
        ];
        for c in cands {
            if let Ok(bytes) = std::fs::read(&c) {
                if let Some(s) = decode_lrc_bytes(&bytes) {
                    return Some(s);
                }
            }
        }
        None
    })
    .await
    .ok()
    .flatten()
}

/// 在线歌词（LRCLIB）：返回带时间轴的 LRC；找不到返回 Ok(None)
#[tauri::command]
pub async fn music_online_lyrics(
    title: String,
    artist: String,
    album: Option<String>,
    duration: Option<f64>,
) -> Result<Option<String>, String> {
    let client = apply_network_proxy(
        reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(6))
            .user_agent("RoarshadePlayer/1.0 (https://example.local)"),
    )
    .build()
    .map_err(|e| format!("在线歌词客户端失败: {e}"))?;
    let enc = |s: &str| urlencoding::encode(s).into_owned();
    let alb = album.unwrap_or_default();
    let dur = duration.unwrap_or(0.0).round() as i64;
    let get_url = format!(
        "https://lrclib.net/api/get?track_name={}&artist_name={}&album_name={}&duration={}",
        enc(&title),
        enc(&artist),
        enc(&alb),
        dur
    );
    if let Ok(r) = client.get(&get_url).send().await {
        if r.status().is_success() {
            if let Ok(v) = r.json::<serde_json::Value>().await {
                if let Some(s) = v.get("syncedLyrics").and_then(|x| x.as_str()) {
                    if !s.trim().is_empty() {
                        return Ok(Some(s.to_string()));
                    }
                }
            }
        }
    }
    let search_url = format!(
        "https://lrclib.net/api/search?track_name={}&artist_name={}",
        enc(&title),
        enc(&artist)
    );
    let r = client
        .get(&search_url)
        .send()
        .await
        .map_err(|e| format!("在线歌词搜索失败: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("在线歌词搜索失败（{}）", r.status().as_u16()));
    }
    let v: serde_json::Value = r
        .json()
        .await
        .map_err(|e| format!("解析在线歌词失败: {e}"))?;
    if let Some(arr) = v.as_array() {
        for item in arr {
            if let Some(s) = item.get("syncedLyrics").and_then(|x| x.as_str()) {
                if !s.trim().is_empty() {
                    return Ok(Some(s.to_string()));
                }
            }
        }
    }
    Ok(None)
}

#[tauri::command]
pub async fn music_lyrics(app: tauri::AppHandle, path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let p = Path::new(&path);
        let mut cands: Vec<PathBuf> = Vec::new();
        if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
            if let Some(dir) = p.parent() {
                cands.push(dir.join(format!("{stem}.lrc")));
                cands.push(dir.join(format!("{stem}.LRC")));
            }
            // 自定义本地歌词目录
            if let Ok(data_dir) = app.path().app_data_dir() {
                let cfg = data_dir.join("music_lyrics_dir.txt");
                if let Ok(custom) = std::fs::read_to_string(&cfg) {
                    let custom = custom.trim();
                    if !custom.is_empty() {
                        let cdir = PathBuf::from(custom);
                        cands.push(cdir.join(format!("{stem}.lrc")));
                        cands.push(cdir.join(format!("{stem}.LRC")));
                        cands.push(cdir.join(format!("{stem}.zh.lrc")));
                        cands.push(cdir.join(format!("{stem}.zh.LRC")));
                    }
                }
            }
        }
        for c in cands {
            if let Ok(bytes) = std::fs::read(&c) {
                if let Some(s) = decode_lrc_bytes(&bytes) {
                    return Some(s);
                }
            }
        }
        // 没有侧车 .lrc 时读取音频标签内嵌歌词
        embedded_lyrics(&path)
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub fn music_lyrics_dir_get(app: tauri::AppHandle) -> String {
    use tauri::Manager;
    let Ok(dir) = app.path().app_data_dir() else {
        return String::new();
    };
    std::fs::read_to_string(dir.join("music_lyrics_dir.txt"))
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

#[tauri::command]
pub fn music_set_lyrics_dir(app: tauri::AppHandle, dir: Option<String>) -> Result<(), String> {
    use tauri::Manager;
    let d = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取数据目录: {e}"))?;
    let f = d.join("music_lyrics_dir.txt");
    match dir {
        Some(p) if !p.trim().is_empty() => {
            std::fs::create_dir_all(&d).map_err(|e| format!("创建数据目录失败: {e}"))?;
            std::fs::write(&f, p.trim()).map_err(|e| format!("保存歌词目录失败: {e}"))
        }
        _ => {
            let _ = std::fs::remove_file(&f);
            Ok(())
        }
    }
}

#[tauri::command]
pub fn music_embedded_lyrics(path: String) -> Option<String> {
    embedded_lyrics(&path)
}

// ===================== 音乐类型自动识别（iTunes + MusicBrainz 兜底，本地缓存） =====================

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GenreQueryItem {
    pub path: String,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub duration: Option<f64>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GenreLookupResult {
    pub path: String,
    pub genre: Option<String>,
    pub source: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default)]
struct GenreCacheEntry {
    genre: String,
    source: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default)]
struct GenreData {
    #[serde(default)]
    overrides: std::collections::HashMap<String, String>,
    #[serde(default)]
    cache: std::collections::HashMap<String, GenreCacheEntry>,
}

static GENRE_FILE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn genre_data_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("genre_data.json"))
}

fn load_genre_data(app: &tauri::AppHandle) -> GenreData {
    genre_data_path(app)
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|s| serde_json::from_str::<GenreData>(&s).ok())
        .unwrap_or_default()
}

fn save_genre_data(app: &tauri::AppHandle, data: &GenreData) {
    let Some(f) = genre_data_path(app) else {
        return;
    };
    if let Some(dir) = f.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(txt) = serde_json::to_string(data) {
        let tmp = f.with_extension("tmp");
        if std::fs::write(&tmp, txt).is_ok() {
            let _ = std::fs::rename(&tmp, &f);
        }
    }
}

fn genre_norm(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>()
}

fn genre_cache_key(title: &str, artist: &str) -> String {
    format!("{}|{}", genre_norm(artist), genre_norm(title))
}

fn normalize_genre_name(raw: &str) -> String {
    let s = raw.trim();
    let mapped = match s {
        "マンドポップ" => "Mandopop",
        "カントポップ" => "Cantopop",
        "ポップ" | "ポップス" => "Pop",
        "ロック" => "Rock",
        "アニメ" => "Anime",
        "サウンドトラック" => "Soundtrack",
        "クラシック" => "Classical",
        "ジャズ" => "Jazz",
        "ヒップホップ/ラップ" | "ヒップホップ" => "Hip-Hop/Rap",
        "R&B/ソウル" => "R&B/Soul",
        "エレクトロニック" => "Electronic",
        "ダンス" => "Dance",
        "オルタナティブ" => "Alternative",
        "カントリー" => "Country",
        "ワールド" => "World",
        "ヴォーカル" => "Vocal",
        "ブルース" => "Blues",
        "フォーク" => "Folk",
        "レゲエ" => "Reggae",
        "ラテン" => "Latin",
        "ニューエイジ" => "New Age",
        "イージーリスニング" => "Easy Listening",
        "ゴスペル" => "Gospel",
        "インディーロック" => "Indie Rock",
        "メタル" => "Metal",
        "ソウル" => "Soul",
        "ファンク" => "Funk",
        "パンク" => "Punk",
        _ => s,
    };
    mapped.to_string()
}

fn genre_match_score(
    q_title: &str,
    q_artist: &str,
    q_album: &str,
    q_dur: Option<f64>,
    title: &str,
    artist: &str,
    album: &str,
    duration_sec: Option<f64>,
) -> f64 {
    let qt = genre_norm(q_title);
    let qa = genre_norm(q_artist);
    let ct = genre_norm(title);
    let ca = genre_norm(artist);
    if qt.is_empty() || ct.is_empty() {
        return 0.0;
    }
    let mut score = 0.0;
    if qt == ct {
        score += 60.0;
    } else if ct.contains(&qt) || qt.contains(&ct) {
        score += 32.0;
    } else {
        return 0.0;
    }
    if !qa.is_empty() {
        if qa == ca {
            score += 42.0;
        } else if ca.contains(&qa) || qa.contains(&ca) {
            score += 24.0;
        } else {
            score -= 12.0;
        }
    }
    if !q_album.is_empty() {
        let qal = genre_norm(q_album);
        let cal = genre_norm(album);
        if !cal.is_empty() {
            if qal == cal {
                score += 10.0;
            } else if cal.contains(&qal) || qal.contains(&cal) {
                score += 5.0;
            }
        }
    }
    if let (Some(qd), Some(cd)) = (q_dur, duration_sec) {
        if qd > 5.0 && cd > 5.0 {
            let diff = (qd - cd).abs();
            if diff <= 4.0 {
                score += 10.0;
            } else if diff <= 15.0 {
                score += 4.0;
            }
        }
    }
    score
}

async fn itunes_lookup(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    album: &str,
    duration: Option<f64>,
) -> Option<String> {
    let term = if artist.trim().is_empty() {
        title.to_string()
    } else {
        format!("{} {}", artist.trim(), title.trim())
    };
    let enc = urlencoding::encode(&term);
    for country in ["US", "JP"] {
        let url = format!(
            "https://itunes.apple.com/search?term={}&entity=song&limit=8&country={}",
            enc, country
        );
        let mut resp = match client.get(&url).send().await {
            Ok(r) => r,
            Err(_) => continue,
        };
        if resp.status().as_u16() == 403 || resp.status().as_u16() == 429 {
            tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(std::time::Duration::from_millis(1200));
            })
            .await
            .ok();
            resp = match client.get(&url).send().await {
                Ok(r) => r,
                Err(_) => continue,
            };
        }
        if !resp.status().is_success() {
            continue;
        }
        let Ok(v) = resp.json::<serde_json::Value>().await else {
            continue;
        };
        let Some(arr) = v.get("results").and_then(|x| x.as_array()) else {
            continue;
        };
        let mut best: Option<(f64, String)> = None;
        for r in arr {
            let Some(tn) = r.get("trackName").and_then(|x| x.as_str()) else {
                continue;
            };
            let an = r.get("artistName").and_then(|x| x.as_str()).unwrap_or("");
            let cn = r
                .get("collectionName")
                .and_then(|x| x.as_str())
                .unwrap_or("");
            let Some(g) = r.get("primaryGenreName").and_then(|x| x.as_str()) else {
                continue;
            };
            let g = g.trim();
            if g.is_empty() {
                continue;
            }
            let dur = r
                .get("trackTimeMillis")
                .and_then(|x| x.as_i64())
                .map(|ms| ms as f64 / 1000.0);
            let sc = genre_match_score(title, artist, album, duration, tn, an, cn, dur);
            if sc >= 45.0 {
                let better = match &best {
                    Some((bs, _)) => sc > *bs,
                    None => true,
                };
                if better {
                    best = Some((sc, g.to_string()));
                }
            }
        }
        if let Some((_, g)) = best {
            return Some(normalize_genre_name(&g));
        }
    }
    None
}

async fn mb_rate_wait() {
    static LAST: OnceLock<Mutex<Option<std::time::Instant>>> = OnceLock::new();
    let m = LAST.get_or_init(|| Mutex::new(None));
    loop {
        let wait = {
            let mut g = m.lock().unwrap();
            match *g {
                Some(t) => {
                    let el = t.elapsed();
                    let need = std::time::Duration::from_millis(1100);
                    if el >= need {
                        *g = Some(std::time::Instant::now());
                        return;
                    }
                    need - el
                }
                None => {
                    *g = Some(std::time::Instant::now());
                    return;
                }
            }
        };
        let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(wait)).await;
    }
}

async fn mb_json(client: &reqwest::Client, url: &str) -> Option<serde_json::Value> {
    mb_rate_wait().await;
    let resp = client
        .get(url)
        .header("User-Agent", "TORA-MUSIC/1.0 (desktop music player)")
        .header("Accept", "application/json")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<serde_json::Value>().await.ok()
}

async fn musicbrainz_lookup(
    client: &reqwest::Client,
    title: &str,
    artist: &str,
    album: &str,
    duration: Option<f64>,
) -> Option<String> {
    let qt = title.replace('"', " ");
    let qa = artist.replace('"', " ");
    let q = if qa.trim().is_empty() {
        format!("recording:\"{}\"", qt.trim())
    } else {
        format!("recording:\"{}\" AND artist:\"{}\"", qt.trim(), qa.trim())
    };
    let search_url = format!(
        "https://musicbrainz.org/ws/2/recording/?query={}&fmt=json&limit=3",
        urlencoding::encode(&q)
    );
    let v = mb_json(client, &search_url).await?;
    let arr = v.get("recordings").and_then(|x| x.as_array())?;
    let mut best: Option<(f64, String)> = None;
    for r in arr {
        let Some(id) = r.get("id").and_then(|x| x.as_str()) else {
            continue;
        };
        let tn = r.get("title").and_then(|x| x.as_str()).unwrap_or("");
        let an = r
            .get("artist-credit")
            .and_then(|x| x.as_array())
            .and_then(|a| a.first())
            .and_then(|x| x.get("name"))
            .and_then(|x| x.as_str())
            .unwrap_or("");
        let dur = r
            .get("length")
            .and_then(|x| x.as_i64())
            .map(|ms| ms as f64 / 1000.0);
        let sc = genre_match_score(title, artist, album, duration, tn, an, "", dur);
        if sc >= 45.0 {
            let better = match &best {
                Some((bs, _)) => sc > *bs,
                None => true,
            };
            if better {
                best = Some((sc, id.to_string()));
            }
        }
    }
    let (_, id) = best?;
    let url = format!(
        "https://musicbrainz.org/ws/2/recording/{}?inc=genres+releases+release-groups&fmt=json",
        id
    );
    let v = mb_json(client, &url).await?;
    let mut counts: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    let mut add_genres = |g: &serde_json::Value| {
        if let Some(arr) = g.as_array() {
            for x in arr {
                if let Some(name) = x.get("name").and_then(|n| n.as_str()) {
                    let name = name.trim();
                    if !name.is_empty() {
                        let c = x.get("count").and_then(|n| n.as_i64()).unwrap_or(1);
                        *counts.entry(name.to_string()).or_insert(0) += c.max(1);
                    }
                }
            }
        }
    };
    if let Some(g) = v.get("genres") {
        add_genres(g);
    }
    if let Some(rels) = v.get("releases").and_then(|x| x.as_array()) {
        for rel in rels {
            if let Some(rg) = rel.get("release-group") {
                if let Some(g) = rg.get("genres") {
                    add_genres(g);
                }
            }
        }
    }
    counts
        .into_iter()
        .max_by_key(|(_, c)| *c)
        .map(|(name, _)| normalize_genre_name(&name))
}

#[tauri::command]
pub fn music_genres_get(app: tauri::AppHandle) -> std::collections::HashMap<String, String> {
    let _lock = GENRE_FILE_LOCK.get_or_init(|| Mutex::new(())).lock();
    load_genre_data(&app).overrides
}

#[tauri::command]
pub async fn music_genre_lookup(
    app: tauri::AppHandle,
    item: GenreQueryItem,
) -> Result<GenreLookupResult, String> {
    let key = genre_cache_key(&item.title, &item.artist);
    // 1) 本地缓存/已有覆盖
    {
        let _lock = GENRE_FILE_LOCK.get_or_init(|| Mutex::new(())).lock();
        let data = load_genre_data(&app);
        if let Some(entry) = data.cache.get(&key) {
            let genre = entry.genre.trim().to_string();
            if !genre.is_empty() {
                let mut d = data.clone();
                d.overrides.insert(item.path.clone(), genre.clone());
                save_genre_data(&app, &d);
                return Ok(GenreLookupResult {
                    path: item.path.clone(),
                    genre: Some(genre),
                    source: "cache".to_string(),
                    error: None,
                });
            }
            return Ok(GenreLookupResult {
                path: item.path.clone(),
                genre: None,
                source: "cache-miss".to_string(),
                error: None,
            });
        }
        if let Some(g) = data.overrides.get(&item.path) {
            let g = g.trim();
            if !g.is_empty() {
                return Ok(GenreLookupResult {
                    path: item.path.clone(),
                    genre: Some(g.to_string()),
                    source: "saved".to_string(),
                    error: None,
                });
            }
        }
    }
    if item.title.trim().is_empty() {
        return Ok(GenreLookupResult {
            path: item.path.clone(),
            genre: None,
            source: "none".to_string(),
            error: None,
        });
    }
    let client = apply_network_proxy(
        reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(6)),
    )
    .build()
    .map_err(|e| format!("类型识别客户端失败: {e}"))?;
    let mut genre: Option<String> = None;
    let mut source = "none".to_string();
    let mut err: Option<String> = None;
    match itunes_lookup(
        &client,
        &item.title,
        &item.artist,
        &item.album,
        item.duration,
    )
    .await
    {
        Some(g) => {
            genre = Some(g);
            source = "itunes".to_string();
        }
        None => {}
    }
    if genre.is_none() {
        match musicbrainz_lookup(
            &client,
            &item.title,
            &item.artist,
            &item.album,
            item.duration,
        )
        .await
        {
            Some(g) => {
                genre = Some(g);
                source = "musicbrainz".to_string();
            }
            None => {}
        }
    }
    if genre.is_none() {
        err = Some("未匹配到可靠类型".to_string());
    }
    {
        let _lock = GENRE_FILE_LOCK.get_or_init(|| Mutex::new(())).lock();
        let mut data = load_genre_data(&app);
        data.cache.insert(
            key,
            GenreCacheEntry {
                genre: genre.clone().unwrap_or_default(),
                source: source.clone(),
            },
        );
        if let Some(g) = &genre {
            data.overrides.insert(item.path.clone(), g.clone());
        }
        save_genre_data(&app, &data);
    }
    Ok(GenreLookupResult {
        path: item.path,
        genre,
        source,
        error: err,
    })
}

/* ============================================================================
 * WASAPI 独占输出引擎（Windows COM / WASAPI Exclusive）
 * 独立的解码/输出线程：按源采样率协商设备独占格式，绕过共享混音器。
 * 失败时由调用方回退到共享输出。
 * ========================================================================== */
mod exclusive {
    use super::*;
    use std::slice;
    use std::thread::JoinHandle;
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Foundation::S_OK;
    use windows::Win32::Media::Audio::{
        AUDCLNT_SHAREMODE_EXCLUSIVE, DEVICE_STATE_ACTIVE, IAudioClient, IAudioRenderClient,
        IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, WAVEFORMATEXTENSIBLE,
        WAVEFORMATEXTENSIBLE_0, eConsole, eRender,
    };
    use windows::Win32::Media::KernelStreaming::KSDATAFORMAT_SUBTYPE_PCM;
    use windows::Win32::Media::Multimedia::KSDATAFORMAT_SUBTYPE_IEEE_FLOAT;
    use windows::Win32::System::Com::StructuredStorage::{
        PropVariantClear, PropVariantToStringAlloc,
    };
    use windows::Win32::System::Com::{
        CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
        CoUninitialize, STGM_READ,
    };

    pub enum Cmd {
        Play {
            path: String,
            volume: f32,
            cleanup: Option<PathBuf>,
            start_pos: f64,
            paused: bool,
            ack: Sender<Result<(), String>>,
        },
        Pause,
        Resume,
        Stop,
        Seek(f64),
        SetVolume(f32),
        SetGain(f32),
        SetNext(Option<String>),
        Shutdown,
    }

    pub struct Handle {
        tx: Sender<Cmd>,
        join: Option<JoinHandle<()>>,
    }

    impl Handle {
        pub fn play(
            &self,
            path: String,
            volume: f32,
            cleanup: Option<PathBuf>,
            start_pos: f64,
            paused: bool,
        ) -> Result<(), String> {
            let (ack_tx, ack_rx) = mpsc::channel::<Result<(), String>>();
            self.tx
                .send(Cmd::Play {
                    path,
                    volume,
                    cleanup,
                    start_pos,
                    paused,
                    ack: ack_tx,
                })
                .map_err(|_| "WASAPI 独占线程已停止".to_string())?;
            match ack_rx.recv_timeout(Duration::from_secs(3)) {
                Ok(r) => r,
                Err(_) => Err("WASAPI 独占播放启动超时".to_string()),
            }
        }
        fn send(&self, cmd: Cmd) {
            let _ = self.tx.send(cmd);
        }
        pub fn pause(&self) {
            self.send(Cmd::Pause);
        }
        pub fn resume(&self) {
            self.send(Cmd::Resume);
        }
        pub fn stop(&self) {
            self.send(Cmd::Stop);
        }
        pub fn seek(&self, pos: f64) {
            self.send(Cmd::Seek(pos));
        }
        pub fn set_volume(&self, v: f32) {
            self.send(Cmd::SetVolume(v));
        }
        pub fn set_gain(&self, db: f32) {
            self.send(Cmd::SetGain(db));
        }
        pub fn set_next(&self, path: Option<String>) {
            self.send(Cmd::SetNext(path));
        }
        pub fn shutdown(mut self) {
            let _ = self.tx.send(Cmd::Shutdown);
            if let Some(j) = self.join.take() {
                let _ = j.join();
            }
        }
    }

    impl Drop for Handle {
        fn drop(&mut self) {
            let _ = self.tx.send(Cmd::Shutdown);
        }
    }

    pub fn spawn(device_name: Option<String>) -> Result<Handle, String> {
        let (tx, rx) = mpsc::channel::<Cmd>();
        let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
        let join = std::thread::Builder::new()
            .name("senmusic-wasapi-exclusive".to_string())
            .spawn(move || worker(device_name, rx, ready_tx))
            .map_err(|e| format!("启动 WASAPI 独占线程失败: {e}"))?;
        match ready_rx.recv_timeout(Duration::from_secs(4)) {
            Ok(Ok(())) => Ok(Handle {
                tx,
                join: Some(join),
            }),
            Ok(Err(e)) => {
                let _ = join.join();
                Err(e)
            }
            Err(_) => {
                let _ = tx.send(Cmd::Shutdown);
                Err("启动 WASAPI 独占引擎超时".to_string())
            }
        }
    }

    fn worker(
        device_name: Option<String>,
        rx: mpsc::Receiver<Cmd>,
        ready: Sender<Result<(), String>>,
    ) {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        let device = match init_device(device_name) {
            Ok(d) => d,
            Err(e) => {
                let _ = ready.send(Err(e));
                unsafe { CoUninitialize() };
                return;
            }
        };
        let mut w = Worker {
            device,
            client: None,
            src: None,
            src_ch: 2,
            volume: 0.8,
            gain_db: 0.0,
            paused: false,
            playing: false,
            path: String::new(),
            duration: 0.0,
            base_pos: 0.0,
            frames_queued: 0,
            source_done: false,
            next_path: None,
            temp_file: None,
            owned_download: None,
            last_pos_publish: Instant::now(),
        };
        if ready.send(Ok(())).is_err() {
            unsafe {
                CoUninitialize();
            }
            return;
        }
        w.run(rx);
        w.stop_client();
        cleanup_file(&mut w.temp_file);
        cleanup_file(&mut w.owned_download);
        unsafe {
            CoUninitialize();
        }
    }

    fn init_device(device_name: Option<String>) -> Result<IMMDevice, String> {
        let enumerator: IMMDeviceEnumerator = unsafe {
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("创建 WASAPI 设备枚举器失败: {e}"))?
        };
        if let Some(want) = device_name {
            if !want.trim().is_empty() {
                if let Some(d) = find_by_name(&enumerator, &want) {
                    return Ok(d);
                }
            }
        }
        unsafe {
            enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|e| format!("获取默认音频输出设备失败: {e}"))
        }
    }

    fn find_by_name(en: &IMMDeviceEnumerator, want: &str) -> Option<IMMDevice> {
        unsafe {
            let coll = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE).ok()?;
            let count = coll.GetCount().ok()?;
            for i in 0..count {
                let Ok(dev) = coll.Item(i) else { continue };
                let Ok(store) = dev.OpenPropertyStore(STGM_READ) else {
                    continue;
                };
                let Ok(mut pv) = store.GetValue(&PKEY_Device_FriendlyName) else {
                    continue;
                };
                let mut matched = false;
                if let Ok(pw) = PropVariantToStringAlloc(&pv) {
                    if let Ok(s) = pw.to_string() {
                        if s == want || s.starts_with(want) || s.contains(want) {
                            matched = true;
                        }
                    }
                    CoTaskMemFree(Some(pw.0 as *const core::ffi::c_void));
                }
                let _ = PropVariantClear(&mut pv);
                if matched {
                    return Some(dev);
                }
            }
            None
        }
    }

    #[derive(Clone, Copy)]
    struct OutFormat {
        rate: u32,
        channels: u16,
        bits: u16,
        valid_bits: u16,
        is_float: bool,
    }

    impl OutFormat {
        fn label(&self) -> String {
            format!(
                "WASAPI 独占 · {} Hz / {} ch / {}-bit {}",
                self.rate,
                self.channels,
                self.valid_bits,
                if self.is_float { "float" } else { "PCM" }
            )
        }
        fn bytes_per_sample(&self) -> usize {
            if self.bits == 16 { 2 } else { 4 }
        }
    }

    struct ExClient {
        client: IAudioClient,
        render: IAudioRenderClient,
        buffer_frames: u32,
        out: OutFormat,
        started: bool,
    }

    struct Worker {
        device: IMMDevice,
        client: Option<ExClient>,
        src: Option<EqSource<Decoder<BufReader<File>>>>,
        src_ch: usize,
        volume: f32,
        gain_db: f32,
        paused: bool,
        playing: bool,
        path: String,
        duration: f64,
        base_pos: f64,
        frames_queued: u64,
        source_done: bool,
        next_path: Option<String>,
        temp_file: Option<PathBuf>,
        owned_download: Option<PathBuf>,
        last_pos_publish: Instant,
    }

    impl Worker {
        fn stop_client(&mut self) {
            if let Some(cli) = self.client.take() {
                unsafe {
                    let _ = cli.client.Stop();
                    let _ = cli.client.Reset();
                }
            }
        }

        fn current_pos(&self) -> f64 {
            let Some(cli) = self.client.as_ref() else {
                return self.base_pos;
            };
            let padding = unsafe { cli.client.GetCurrentPadding() }.unwrap_or(0) as u64;
            let played = self.frames_queued.saturating_sub(padding);
            let pos = self.base_pos + played as f64 / cli.out.rate.max(1) as f64;
            if self.duration > 0.0 {
                pos.min(self.duration)
            } else {
                pos
            }
        }

        fn open_client(&self, rate: u32, channels: u16) -> Result<ExClient, String> {
            // 优先无损 PCM 32/24，其次 PCM 16；float 通常用于共享混音器，这里放最后尝试
            // 正确顺序：float32, PCM32, PCM24(32 container), PCM16
            let candidates: [(u16, u16, bool); 4] = [
                (32, 32, true),
                (32, 32, false),
                (32, 24, false),
                (16, 16, false),
            ];
            let ch = channels.max(1);
            let mut last_err = String::new();
            let mut last_hr: i32 = 0;
            for (bits, valid_bits, is_float) in candidates {
                let client: IAudioClient = unsafe {
                    self.device
                        .Activate(CLSCTX_ALL, None)
                        .map_err(|e| format!("激活 IAudioClient 失败: {e}"))?
                };
                let block_align = ch * (bits / 8);
                let ext = WAVEFORMATEXTENSIBLE {
                    Format: windows::Win32::Media::Audio::WAVEFORMATEX {
                        wFormatTag: 0xFFFE,
                        nChannels: ch,
                        nSamplesPerSec: rate,
                        nAvgBytesPerSec: rate.saturating_mul(block_align as u32),
                        nBlockAlign: block_align,
                        wBitsPerSample: bits,
                        cbSize: 22,
                    },
                    Samples: WAVEFORMATEXTENSIBLE_0 {
                        wValidBitsPerSample: valid_bits,
                    },
                    dwChannelMask: if ch == 1 { 0x4 } else { 0x3 },
                    SubFormat: if is_float {
                        KSDATAFORMAT_SUBTYPE_IEEE_FLOAT
                    } else {
                        KSDATAFORMAT_SUBTYPE_PCM
                    },
                };
                let fmt_ptr = core::ptr::addr_of!(ext.Format);
                let hr =
                    unsafe { client.IsFormatSupported(AUDCLNT_SHAREMODE_EXCLUSIVE, fmt_ptr, None) };
                if hr != S_OK {
                    last_hr = hr.0;
                    last_err = format!("{} Hz / {}-bit 格式不被独占模式支持", rate, valid_bits);
                    continue;
                }
                let mut def_period: i64 = 0;
                let mut min_period: i64 = 0;
                unsafe {
                    let _ = client.GetDevicePeriod(Some(&mut def_period), Some(&mut min_period));
                }
                let period = if def_period > 0 {
                    def_period
                } else if min_period > 0 {
                    min_period
                } else {
                    10_000_000
                };
                let period = period.clamp(10_000, 100_000_000);
                let buffer_hns = period.saturating_mul(4);
                // 非事件驱动独占模式（轮询填充缓冲）：部分驱动不支持 EXCLUSIVE+EVENTCALLBACK
                let init = unsafe {
                    client.Initialize(AUDCLNT_SHAREMODE_EXCLUSIVE, 0, buffer_hns, 0, fmt_ptr, None)
                };
                if let Err(e) = init {
                    last_hr = 0;
                    last_err = format!("初始化独占音频流失败: {e}");
                    continue;
                }
                let render: IAudioRenderClient = match unsafe { client.GetService() } {
                    Ok(r) => r,
                    Err(e) => {
                        last_hr = 0;
                        last_err = format!("获取 IAudioRenderClient 失败: {e}");
                        continue;
                    }
                };
                let buffer_frames = match unsafe { client.GetBufferSize() } {
                    Ok(n) if n > 0 => n,
                    Ok(_) => {
                        last_err = "独占音频缓冲为 0".to_string();
                        continue;
                    }
                    Err(e) => {
                        last_err = format!("获取独占缓冲大小失败: {e}");
                        continue;
                    }
                };
                return Ok(ExClient {
                    client,
                    render,
                    buffer_frames,
                    out: OutFormat {
                        rate,
                        channels: ch,
                        bits,
                        valid_bits,
                        is_float,
                    },
                    started: false,
                });
            }
            if last_hr as u32 == 0x8889000E {
                Err("设备未允许独占模式：请在 Windows 声音设置 → 播放设备 → 属性 → 高级 中勾选“允许应用程序独占控制该设备”".to_string())
            } else if last_hr as u32 == 0x88890008 {
                Err(format!("设备不支持 {rate} Hz 的独占 PCM 输出格式"))
            } else if last_err.is_empty() {
                Err("当前设备不支持独占模式输出".to_string())
            } else {
                Err(format!("设备不支持当前曲目的独占格式（{last_err}）"))
            }
        }

        fn start_client(&mut self) -> Result<(), String> {
            let Some(cli) = self.client.as_mut() else {
                return Ok(());
            };
            if cli.started {
                return Ok(());
            }
            unsafe { cli.client.Start() }.map_err(|e| format!("启动独占音频流失败: {e}"))?;
            cli.started = true;
            Ok(())
        }

        fn fill_buffer(&mut self) -> Result<(), String> {
            if !self.playing || self.source_done {
                return Ok(());
            }
            let Some(cli) = self.client.as_ref() else {
                return Ok(());
            };
            let client = cli.client.clone();
            let render = cli.render.clone();
            let buffer_frames = cli.buffer_frames;
            let out = cli.out;
            let src_ch = self.src_ch.max(1);
            let gain = (self.volume * gain_mul(self.gain_db)).clamp(0.0, 1.5);
            let bps = out.bytes_per_sample();
            let out_ch = out.channels as usize;
            let mut ended_now = false;
            loop {
                let padding = unsafe { client.GetCurrentPadding() }
                    .map_err(|e| format!("读取独占缓冲填充量失败: {e}"))?;
                let avail = buffer_frames.saturating_sub(padding);
                if avail == 0 {
                    break;
                }
                let ptr = unsafe { render.GetBuffer(avail) }
                    .map_err(|e| format!("获取独占渲染缓冲失败: {e}"))?;
                if ptr.is_null() {
                    break;
                }
                let total_bytes = avail as usize * out_ch * bps;
                let data = unsafe { slice::from_raw_parts_mut(ptr, total_bytes) };
                let mut frames_written = 0usize;
                let mut hit_end = false;
                if let Some(src) = self.src.as_mut() {
                    for f in 0..avail as usize {
                        let l: f32;
                        let r: f32;
                        if src_ch == 1 {
                            match src.next() {
                                Some(x) => {
                                    l = x;
                                    r = x;
                                }
                                None => {
                                    hit_end = true;
                                    break;
                                }
                            }
                        } else {
                            let a = src.next();
                            let b = if a.is_some() { src.next() } else { None };
                            match (a, b) {
                                (Some(x), Some(y)) => {
                                    l = x;
                                    r = y;
                                }
                                _ => {
                                    hit_end = true;
                                    break;
                                }
                            }
                            for _ in 2..src_ch {
                                if src.next().is_none() {
                                    hit_end = true;
                                    break;
                                }
                            }
                            if hit_end {
                                break;
                            }
                        }
                        let base = f * out_ch * bps;
                        for c in 0..out_ch {
                            let x = if c == 0 { l * gain } else { r * gain };
                            write_sample(&mut data[base + c * bps..base + c * bps + bps], x, out);
                        }
                        frames_written += 1;
                    }
                }
                if hit_end || self.src.is_none() {
                    // 剩余缓冲写静音，等待排空后切歌
                    for f in frames_written..avail as usize {
                        let base = f * out_ch * bps;
                        for c in 0..out_ch {
                            for b in &mut data[base + c * bps..base + c * bps + bps] {
                                *b = 0;
                            }
                        }
                    }
                    ended_now = true;
                    frames_written = avail as usize;
                }
                unsafe { render.ReleaseBuffer(frames_written as u32, 0) }
                    .map_err(|e| format!("提交独占音频缓冲失败: {e}"))?;
                self.frames_queued += frames_written as u64;
                if ended_now {
                    self.source_done = true;
                    break;
                }
            }
            Ok(())
        }

        fn start_track(
            &mut self,
            path: String,
            volume: f32,
            cleanup: Option<PathBuf>,
            start_pos: f64,
            paused: bool,
            ack: Option<Sender<Result<(), String>>>,
        ) {
            self.stop_client();
            self.src = None;
            self.source_done = false;
            cleanup_file(&mut self.temp_file);
            cleanup_file(&mut self.owned_download);
            self.next_path = None;
            self.path = path.clone();
            self.owned_download = cleanup;
            self.paused = paused;
            self.volume = volume.clamp(0.0, 1.5);
            self.base_pos = start_pos.max(0.0);
            self.frames_queued = 0;
            self.playing = true;
            let result: Result<(), String> = (|| {
                let (dec, dur, tmp) = open_decoder(&path)?;
                self.temp_file = tmp;
                self.duration = dur;
                let src_ch = RodioSource::channels(&dec).get() as usize;
                let src_rate = RodioSource::sample_rate(&dec).get();
                let mut src = wrap_eq(dec, eq_shared());
                if start_pos > 0.05 {
                    let _ = src.try_seek(Duration::from_secs_f64(start_pos.max(0.0)));
                }
                self.src_ch = src_ch.max(1);
                let cli = self.open_client(src_rate, 2)?;
                let engine_label = cli.out.label();
                self.client = Some(cli);
                self.src = Some(src);
                self.fill_buffer()?;
                if !paused {
                    self.start_client()?;
                }
                let pos = self.current_pos();
                let vol_now = self.volume;
                set_state(|st| {
                    st.ok = true;
                    st.playing = true;
                    st.paused = paused;
                    st.ended = false;
                    st.path = path.clone();
                    st.position = pos;
                    st.duration = dur;
                    st.volume = vol_now;
                    st.error.clear();
                    st.engine = engine_label;
                });
                Ok(())
            })();
            if let Err(e) = result {
                self.stop_client();
                self.src = None;
                self.playing = false;
                self.paused = false;
                // 不删除可能用于回退的文件
                self.owned_download = None;
                self.temp_file = None;
                set_state(|st| {
                    st.ok = false;
                    st.playing = false;
                    st.paused = false;
                    st.ended = false;
                    st.path = path.clone();
                    st.position = 0.0;
                    st.duration = 0.0;
                    st.error = e.clone();
                    st.engine = "shared".to_string();
                });
                if let Some(ack) = ack {
                    let _ = ack.send(Err(e));
                }
                return;
            }
            if let Some(ack) = ack {
                let _ = ack.send(Ok(()));
            }
        }

        fn finish_track(&mut self) {
            if let Some(next) = self.next_path.take() {
                let vol = self.volume;
                self.start_track(next, vol, None, 0.0, false, None);
                return;
            }
            self.stop_client();
            self.src = None;
            self.playing = false;
            self.paused = false;
            self.source_done = false;
            let dur = self.duration;
            set_state(|st| {
                st.playing = false;
                st.paused = false;
                st.ended = true;
                st.position = dur;
            });
        }

        fn handle(&mut self, cmd: Cmd) {
            match cmd {
                Cmd::Play {
                    path,
                    volume,
                    cleanup,
                    start_pos,
                    paused,
                    ack,
                } => self.start_track(path, volume, cleanup, start_pos, paused, Some(ack)),
                Cmd::Pause => {
                    if self.playing && !self.paused {
                        if let Some(cli) = self.client.as_mut() {
                            if cli.started {
                                unsafe {
                                    let _ = cli.client.Stop();
                                }
                                cli.started = false;
                            }
                        }
                        self.paused = true;
                        let pos = self.current_pos();
                        set_state(|st| {
                            st.playing = true;
                            st.paused = true;
                            st.position = pos;
                        });
                    }
                }
                Cmd::Resume => {
                    if self.playing && self.paused {
                        self.paused = false;
                        let _ = self.fill_buffer();
                        let _ = self.start_client();
                        set_state(|st| {
                            st.playing = true;
                            st.paused = false;
                            st.ended = false;
                        });
                    }
                }
                Cmd::Stop => {
                    self.stop_client();
                    self.src = None;
                    self.playing = false;
                    self.paused = false;
                    self.source_done = false;
                    cleanup_file(&mut self.temp_file);
                    cleanup_file(&mut self.owned_download);
                    self.next_path = None;
                    set_state(|st| {
                        st.playing = false;
                        st.paused = false;
                        st.ended = false;
                        st.position = 0.0;
                        st.error.clear();
                    });
                }
                Cmd::Seek(pos) => {
                    if self.src.is_some() {
                        let target = pos.max(0.0);
                        // 先让解码器 seek，失败时保持当前播放不中断
                        let seek_res = if let Some(src) = self.src.as_mut() {
                            let max_pos = (self.duration - 0.1).max(0.0);
                            src.try_seek(Duration::from_secs_f64(target.min(max_pos)))
                        } else {
                            Ok(())
                        };
                        match seek_res {
                            Ok(_) => {
                                if let Some(cli) = self.client.as_ref() {
                                    unsafe {
                                        let _ = cli.client.Stop();
                                        let _ = cli.client.Reset();
                                    }
                                }
                                if let Some(cli) = self.client.as_mut() {
                                    cli.started = false;
                                }
                                self.base_pos = target.min((self.duration - 0.05).max(0.0));
                                self.frames_queued = 0;
                                self.source_done = false;
                                if !self.paused {
                                    let _ = self.fill_buffer();
                                    let _ = self.start_client();
                                }
                                let paused_now = self.paused;
                                let p = self.base_pos;
                                set_state(|st| {
                                    st.position = p;
                                    st.ended = false;
                                    st.paused = paused_now;
                                    st.error.clear();
                                });
                            }
                            Err(e) => {
                                set_state(|st| {
                                    st.error = format!("跳转失败: {e}");
                                });
                            }
                        }
                    }
                }
                Cmd::SetVolume(v) => {
                    self.volume = v.clamp(0.0, 1.5);
                    set_state(|st| st.volume = self.volume);
                }
                Cmd::SetGain(db) => {
                    self.gain_db = db.clamp(-15.0, 15.0);
                }
                Cmd::SetNext(path) => {
                    self.next_path = path;
                }
                Cmd::Shutdown => {}
            }
        }

        fn run(&mut self, rx: mpsc::Receiver<Cmd>) {
            loop {
                let mut shutdown = false;
                match rx.recv_timeout(Duration::from_millis(4)) {
                    Ok(Cmd::Shutdown) => {
                        self.stop_client();
                        shutdown = true;
                    }
                    Ok(cmd) => self.handle(cmd),
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => {
                        self.stop_client();
                        shutdown = true;
                    }
                }
                if shutdown {
                    break;
                }
                if self.playing && !self.paused {
                    if let Err(e) = self.fill_buffer() {
                        set_state(|st| {
                            st.error = e;
                        });
                    }
                    if self.source_done {
                        let padding = self
                            .client
                            .as_ref()
                            .and_then(|cli| unsafe { cli.client.GetCurrentPadding() }.ok())
                            .unwrap_or(0);
                        if padding == 0 {
                            self.finish_track();
                            continue;
                        }
                    }
                    if self.last_pos_publish.elapsed() >= Duration::from_millis(80) {
                        self.last_pos_publish = Instant::now();
                        let pos = self.current_pos();
                        set_state(|st| {
                            if st.playing && !st.paused && !st.ended {
                                st.position = pos;
                                st.ok = true;
                            }
                        });
                    }
                }
            }
        }
    }

    fn write_sample(dst: &mut [u8], x: f32, out: OutFormat) {
        let x = x.clamp(-1.0, 1.0);
        if out.is_float {
            dst[..4].copy_from_slice(&x.to_le_bytes());
        } else if out.bits == 16 {
            let v = (x * 32767.0) as i16;
            dst[..2].copy_from_slice(&v.to_le_bytes());
        } else {
            let mut v = (x * 2147483647.0) as i32;
            // 24-bit in 32-bit container：有效位在最高 24 位，低 8 位补零
            if out.bits == 32 && out.valid_bits == 24 {
                v &= !0xFF;
            }
            dst[..4].copy_from_slice(&v.to_le_bytes());
        }
    }
}
