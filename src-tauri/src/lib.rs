mod music;
mod winfx;

use std::sync::atomic::{AtomicBool, Ordering};

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
/* ===================== 高级设置 ===================== */
/// Tauri 默认数据目录之外仅在无法解析系统目录时使用的最后回退。
fn fallback_app_data_dir() -> std::path::PathBuf {
    if let Some(dir) = option_env!("TORA_MUSIC_DATA_DIR").filter(|dir| !dir.is_empty()) {
        return std::path::PathBuf::from(dir);
    }
    if let Some(base) = std::env::var_os("APPDATA") {
        return std::path::PathBuf::from(base).join("com.bird.senmusic");
    }
    std::env::temp_dir().join("tora-music")
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdvancedSettings {
    #[serde(default = "default_true")]
    hardware_acceleration: bool,
    #[serde(default = "default_close_action")]
    close_action: String,
}
fn default_close_action() -> String {
    "ask".to_string()
}
fn default_true() -> bool {
    true
}
impl Default for AdvancedSettings {
    fn default() -> Self {
        Self {
            hardware_acceleration: true,
            close_action: default_close_action(),
        }
    }
}

fn advanced_settings_path(app: &tauri::AppHandle) -> std::path::PathBuf {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| fallback_app_data_dir())
        .join("advanced_settings.json")
}

fn read_advanced_settings_from(path: &std::path::Path) -> AdvancedSettings {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<AdvancedSettings>(&s).ok())
        .unwrap_or_default()
}

/// 在 WebView2 创建前设置启动参数（由 main.rs 在 run() 前调用）
pub fn apply_startup_env() {
    let path = fallback_app_data_dir().join("advanced_settings.json");
    let settings = read_advanced_settings_from(&path);
    if !settings.hardware_acceleration {
        let cur = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !cur.contains("--disable-gpu") {
            let args = if cur.trim().is_empty() {
                "--disable-gpu --disable-gpu-compositing".to_string()
            } else {
                format!("{} --disable-gpu --disable-gpu-compositing", cur.trim())
            };
            // Rust 2024：set_var 需要 unsafe
            unsafe {
                std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", args);
            }
        }
    }
}

#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
fn advanced_get_settings(app: tauri::AppHandle) -> AdvancedSettings {
    read_advanced_settings_from(&advanced_settings_path(&app))
}

#[tauri::command]
fn advanced_set_hardware_acceleration(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let path = advanced_settings_path(&app);
    let mut settings = read_advanced_settings_from(&path);
    settings.hardware_acceleration = enabled;
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let body =
        serde_json::to_string_pretty(&settings).map_err(|e| format!("序列化设置失败: {e}"))?;
    std::fs::write(&path, body).map_err(|e| format!("保存设置失败: {e}"))
}

fn save_advanced_settings(
    app: &tauri::AppHandle,
    settings: &AdvancedSettings,
) -> Result<(), String> {
    let path = advanced_settings_path(app);
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let body =
        serde_json::to_string_pretty(settings).map_err(|e| format!("序列化设置失败: {e}"))?;
    std::fs::write(&path, body).map_err(|e| format!("保存设置失败: {e}"))
}

#[tauri::command]
fn advanced_set_close_action(app: tauri::AppHandle, action: String) -> Result<(), String> {
    if !matches!(action.as_str(), "ask" | "tray" | "quit") {
        return Err("无效的关闭方式".to_string());
    }
    let path = advanced_settings_path(&app);
    let mut settings = read_advanced_settings_from(&path);
    settings.close_action = action;
    save_advanced_settings(&app, &settings)
}

static FORCE_QUIT: AtomicBool = AtomicBool::new(false);
fn exit_app(app: &tauri::AppHandle) {
    FORCE_QUIT.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
fn main_close_choice(app: tauri::AppHandle, action: String, remember: bool) -> Result<(), String> {
    if action != "tray" && action != "quit" {
        return Err("无效的关闭方式".to_string());
    }
    if remember {
        let path = advanced_settings_path(&app);
        let mut settings = read_advanced_settings_from(&path);
        settings.close_action = action.clone();
        save_advanced_settings(&app, &settings)?;
    }
    match action.as_str() {
        "tray" => {
            use tauri::Manager;
            if let Some(w) = app.get_webview_window("main") {
                save_main_bounds_wv(&w, true);
                let _ = w.hide();
            }
        }
        "quit" => exit_app(&app),
        _ => {}
    }
    Ok(())
}

/* ===================== 托盘玻璃菜单 ===================== */
fn ensure_tray_menu_window(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("tray-menu") {
        return Some(w);
    }
    let w = tauri::WebviewWindowBuilder::new(
        app,
        "tray-menu",
        tauri::WebviewUrl::App("index.html?tray=1".into()),
    )
    .title("TORA MUSIC 菜单")
    .inner_size(220.0, 146.0)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .resizable(false)
    .skip_taskbar(true)
    .visible(false)
    .focused(false)
    .build()
    .ok()?;
    let _ = w.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
    Some(w)
}

fn show_tray_menu(app: &tauri::AppHandle, px: i32, py: i32) {
    use tauri::Emitter;
    let Some(w) = ensure_tray_menu_window(app) else {
        restore_main_from_tray(app);
        return;
    };
    let monitors = app.available_monitors().unwrap_or_default();
    let mut best: Option<&tauri::Monitor> = None;
    let mut best_dist = i64::MAX;
    for m in &monitors {
        let mp = m.position();
        let ms = m.size();
        let inside = px >= mp.x
            && px <= mp.x + ms.width as i32
            && py >= mp.y
            && py <= mp.y + ms.height as i32;
        if inside {
            best = Some(m);
            break;
        }
        let cx = mp.x + ms.width as i32 / 2;
        let cy = mp.y + ms.height as i32 / 2;
        let d = (cx as i64 - px as i64).pow(2) + (cy as i64 - py as i64).pow(2);
        if d < best_dist {
            best_dist = d;
            best = Some(m);
        }
    }
    let (scale, mx, my, mw, mh) = if let Some(m) = best {
        (
            m.scale_factor(),
            m.position().x,
            m.position().y,
            m.size().width as i32,
            m.size().height as i32,
        )
    } else {
        (1.0, 0, 0, 1920, 1080)
    };
    let ww = (220.0 * scale) as i32;
    let wh = (146.0 * scale) as i32;
    let tx = (px - ww + (12.0 * scale) as i32).clamp(mx, (mx + mw - ww).max(mx));
    let ty = (py - wh - (8.0 * scale) as i32).clamp(my, (my + mh - wh).max(my));
    let _ = w.set_position(tauri::PhysicalPosition::new(tx, ty));
    let _ = w.show();
    let _ = w.set_focus();
    let _ = app.emit_to("tray-menu", "tray-menu-refresh", ());
}

#[tauri::command]
fn tray_menu_action(app: tauri::AppHandle, action: String) -> Result<(), String> {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("tray-menu") {
        let _ = w.hide();
    }
    match action.as_str() {
        "show" => restore_main_from_tray(&app),
        "quit" => exit_app(&app),
        "hide" => {}
        _ => {}
    }
    Ok(())
}

/* ===================== 单实例检测 ===================== */
static SINGLE_MUTEX: std::sync::OnceLock<isize> = std::sync::OnceLock::new();
static INSTANCE_EVENT: std::sync::OnceLock<isize> = std::sync::OnceLock::new();
const SINGLE_MUTEX_NAME: &str = "Local\\ToraMusicSenMusicSingleInstanceMutex";
const INSTANCE_EVENT_NAME: &str = "Local\\ToraMusicSenMusicShowEvent";

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

/// 首次启动返回 true；已有实例时通知其显示窗口并返回 false
pub fn ensure_single_instance() -> bool {
    use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError};
    use windows::Win32::System::Threading::{CreateEventW, CreateMutexW, OpenEventW, SetEvent};
    use windows::core::PCWSTR;
    let mutex_name = wide(SINGLE_MUTEX_NAME);
    let event_name = wide(INSTANCE_EVENT_NAME);
    let handle = unsafe { CreateMutexW(None, false, PCWSTR(mutex_name.as_ptr())) };
    let Ok(handle) = handle else {
        return true; // 无法创建互斥体时允许启动，避免阻塞使用
    };
    let already = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
    if already {
        if let Ok(ev) = unsafe {
            OpenEventW(
                windows::Win32::System::Threading::EVENT_MODIFY_STATE,
                false,
                PCWSTR(event_name.as_ptr()),
            )
        } {
            unsafe {
                let _ = SetEvent(ev);
            }
        }
        return false;
    }
    let _ = SINGLE_MUTEX.set(handle.0 as isize);
    if let Ok(ev) = unsafe { CreateEventW(None, false, false, PCWSTR(event_name.as_ptr())) } {
        let _ = INSTANCE_EVENT.set(ev.0 as isize);
    }
    true
}

fn start_instance_watcher(app: tauri::AppHandle) {
    use tauri::Emitter;
    let Some(ev) = INSTANCE_EVENT.get().copied() else {
        return;
    };
    std::thread::spawn(move || {
        use windows::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
        use windows::Win32::System::Threading::{INFINITE, WaitForSingleObject};
        let handle = HANDLE(ev as *mut core::ffi::c_void);
        loop {
            let r = unsafe { WaitForSingleObject(handle, INFINITE) };
            if r != WAIT_OBJECT_0 {
                break;
            }
            restore_main_from_tray(&app);
            let _ = app.emit_to("main", "single-instance-reminder", ());
        }
    });
}

#[tauri::command]
fn app_data_dir_path(app: tauri::AppHandle) -> String {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| fallback_app_data_dir())
        .to_string_lossy()
        .to_string()
}

#[tauri::command]
fn open_app_data_folder(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| fallback_app_data_dir());
    let _ = std::fs::create_dir_all(&dir);
    std::process::Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("打开数据文件夹失败: {e}"))?;
    Ok(())
}

#[tauri::command]
fn open_devtools(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let Some(w) = app.get_webview_window("main") else {
        return Err("主窗口不存在".to_string());
    };
    w.open_devtools();
    Ok(())
}

static MAIN_BOUNDS_SAVE_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static MAIN_BOUNDS_CACHE: std::sync::OnceLock<std::sync::Mutex<(i32, i32, u32, u32)>> =
    std::sync::OnceLock::new();

fn bounds_cache() -> &'static std::sync::Mutex<(i32, i32, u32, u32)> {
    MAIN_BOUNDS_CACHE.get_or_init(|| std::sync::Mutex::new((0, 0, 0, 0)))
}

fn cache_main_bounds(window: &tauri::WebviewWindow) {
    if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
        if let Ok(mut c) = bounds_cache().lock() {
            *c = (pos.x, pos.y, size.width, size.height);
        }
    }
}

fn main_state_path(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("main_window_state.json"))
}

fn write_main_bounds(
    app: &tauri::AppHandle,
    x: i32,
    y: i32,
    ww: u32,
    wh: u32,
    maximized: bool,
    force: bool,
) {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    if !force {
        let last = MAIN_BOUNDS_SAVE_MS.load(std::sync::atomic::Ordering::Relaxed);
        if now.saturating_sub(last) < 350 {
            return;
        }
    }
    MAIN_BOUNDS_SAVE_MS.store(now, std::sync::atomic::Ordering::Relaxed);
    let Some(f) = main_state_path(app) else {
        return;
    };
    if let Some(dir) = f.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let data = serde_json::json!({
        "x": x, "y": y, "w": ww, "h": wh, "max": maximized
    });
    let _ = std::fs::write(f, data.to_string());
}

fn save_main_bounds(window: &tauri::Window, force: bool) {
    use tauri::Manager;
    if window.label() != "main" {
        return;
    }
    let Ok((x, y, ww, wh)) = bounds_cache().lock().map(|c| *c) else {
        return;
    };
    if ww == 0 || wh == 0 {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    write_main_bounds(window.app_handle(), x, y, ww, wh, maximized, force);
}

fn save_main_bounds_wv(window: &tauri::WebviewWindow, force: bool) {
    use tauri::Manager;
    if window.label() != "main" {
        return;
    }
    cache_main_bounds(window);
    let Ok((x, y, ww, wh)) = bounds_cache().lock().map(|c| *c) else {
        return;
    };
    if ww == 0 || wh == 0 {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    write_main_bounds(window.app_handle(), x, y, ww, wh, maximized, force);
}

fn restore_main_bounds(app: &tauri::AppHandle, w: &tauri::WebviewWindow) {
    let Some(f) = main_state_path(app) else {
        return;
    };
    let Ok(txt) = std::fs::read_to_string(&f) else {
        return;
    };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&txt) else {
        return;
    };
    let x = v.get("x").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
    let y = v.get("y").and_then(|n| n.as_i64()).unwrap_or(0) as i32;
    let mut ww = v.get("w").and_then(|n| n.as_u64()).unwrap_or(0) as u32;
    let mut wh = v.get("h").and_then(|n| n.as_u64()).unwrap_or(0) as u32;
    let maximized = v.get("max").and_then(|b| b.as_bool()).unwrap_or(false);
    if ww < 600 || wh < 400 {
        return;
    }
    let monitors = app.available_monitors().unwrap_or_default();
    if !monitors.is_empty() {
        let mut best = &monitors[0];
        let mut best_dist = i64::MAX;
        for m in &monitors {
            let mp = m.position();
            let ms = m.size();
            let cx = mp.x + ms.width as i32 / 2;
            let cy = mp.y + ms.height as i32 / 2;
            let d = (cx as i64 - x as i64).pow(2) + (cy as i64 - y as i64).pow(2);
            if d < best_dist {
                best_dist = d;
                best = m;
            }
        }
        let mp = best.position();
        let ms = best.size();
        ww = ww.min(ms.width);
        wh = wh.min(ms.height);
        let min_x = mp.x;
        let max_x = (mp.x + ms.width as i32 - ww as i32).max(min_x);
        let min_y = mp.y;
        let max_y = (mp.y + ms.height as i32 - wh as i32).max(min_y);
        let cx = x.clamp(min_x, max_x);
        let cy = y.clamp(min_y, max_y);
        let _ = w.set_size(tauri::PhysicalSize::new(ww, wh));
        let _ = w.set_position(tauri::PhysicalPosition::new(cx, cy));
    } else {
        let _ = w.set_size(tauri::PhysicalSize::new(ww, wh));
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    if maximized {
        let _ = w.maximize();
    }
}

fn hide_main_for_mini(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(main) = app.get_webview_window("main") {
        save_main_bounds_wv(&main, true);
        let _ = main.hide();
    }
}

fn restore_main_from_tray(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(mini) = app.get_webview_window("mini") {
        let _ = mini.close();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

/// 打开独立音乐迷你胶囊窗口（无边框、透明、置顶、可拖到主窗口外任何位置）
#[tauri::command]
async fn open_music_mini_window(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    if let Some(w) = app.get_webview_window("mini") {
        let _ = w.show();
        hide_main_for_mini(&app);
        return Ok(());
    }
    let w = tauri::WebviewWindowBuilder::new(
        &app,
        "mini",
        tauri::WebviewUrl::App("index.html?mini=1".into()),
    )
    .title("音乐迷你胶囊")
    .inner_size(560.0, 114.0)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .resizable(false)
    .skip_taskbar(true)
    .visible(false)
    .build()
    .map_err(|e| format!("创建迷你窗口失败：{}", e))?;
    let _ = w.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
    // 迷你窗口位置记忆：app_data_dir/mini_window_pos.txt（物理像素 x,y）
    let pos_file = app
        .path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("mini_window_pos.txt"));
    let saved: Option<(i32, i32)> = pos_file
        .as_ref()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|s| {
            let mut it = s.trim().split(',');
            let x = it.next()?.trim().parse::<i32>().ok()?;
            let y = it.next()?.trim().parse::<i32>().ok()?;
            Some((x, y))
        });
    // 把坐标夹到可见显示器范围内（支持多显示器/主屏变化）
    let clamp_to_monitor = |x: i32, y: i32| -> (i32, i32) {
        let monitors = app.available_monitors().unwrap_or_default();
        if monitors.is_empty() {
            return (x, y);
        }
        let mut best = &monitors[0];
        let mut best_dist = i64::MAX;
        for m in &monitors {
            let mp = m.position();
            let ms = m.size();
            let cx = mp.x + ms.width as i32 / 2;
            let cy = mp.y + ms.height as i32 / 2;
            let d = (cx as i64 - x as i64).pow(2) + (cy as i64 - y as i64).pow(2);
            if d < best_dist {
                best_dist = d;
                best = m;
            }
        }
        let scale = best.scale_factor();
        let mp = best.position();
        let ms = best.size();
        let ww = (560.0 * scale) as i32;
        let wh = (114.0 * scale) as i32;
        let min_x = mp.x;
        let max_x = mp.x + ms.width as i32 - ww;
        let min_y = mp.y;
        let max_y = mp.y + ms.height as i32 - wh;
        (
            x.clamp(min_x, max_x.max(min_x)),
            y.clamp(min_y, max_y.max(min_y)),
        )
    };
    let mut init_pos: Option<(i32, i32)> = None;
    if let Some((sx, sy)) = saved {
        init_pos = Some(clamp_to_monitor(sx, sy));
    } else if let Some(main) = app.get_webview_window("main") {
        if let Ok(Some(mon)) = main.current_monitor() {
            let scale = mon.scale_factor();
            let size = mon.size();
            let pos = mon.position();
            let ww = (560.0 * scale) as i32;
            let wh = (114.0 * scale) as i32;
            let margin_x = (32.0 * scale) as i32;
            let margin_y = (56.0 * scale) as i32;
            let x = (pos.x + size.width as i32 - ww - margin_x).max(pos.x);
            let y = (pos.y + size.height as i32 - wh - margin_y).max(pos.y);
            init_pos = Some((x, y));
        }
    }
    if let Some((x, y)) = init_pos {
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    let app_close = app.clone();
    let pos_file_cb = pos_file.clone();
    w.on_window_event(move |event| match event {
        tauri::WindowEvent::Moved(p) => {
            if let Some(f) = &pos_file_cb {
                if let Some(dir) = f.parent() {
                    let _ = std::fs::create_dir_all(dir);
                }
                let _ = std::fs::write(f, format!("{},{}", p.x, p.y));
            }
        }
        tauri::WindowEvent::Destroyed => {
            let _ = app_close.emit_to("main", "music-mini-command", "closed".to_string());
        }
        _ => {}
    });
    let _ = w.show();
    // 进入迷你模式：隐藏主窗口（任务栏按钮消失），桌面只留迷你胶囊，托盘图标保留
    hide_main_for_mini(&app);
    Ok(())
}

#[tauri::command]
fn remember_main_window_bounds(app: tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        save_main_bounds_wv(&w, true);
    }
}

#[tauri::command]
fn close_music_mini_window(app: tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("mini") {
        let _ = w.close();
    }
}

#[tauri::command]
fn focus_main_window(app: tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[tauri::command]
fn music_mini_push(app: tauri::AppHandle, state: serde_json::Value) -> Result<(), String> {
    use tauri::Emitter;
    app.emit_to("mini", "music-mini-state", state)
        .map_err(|e| format!("推送迷你窗口状态失败：{e}"))
}

#[tauri::command]
fn music_mini_command(app: tauri::AppHandle, command: String) -> Result<(), String> {
    use tauri::Emitter;
    app.emit_to("main", "music-mini-command", command)
        .map_err(|e| format!("迷你窗口命令转发失败：{e}"))
}

/// 桌面歌词窗口（无边框透明置顶，可拖动）
#[tauri::command]
async fn open_desktop_lyrics(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    if let Some(w) = app.get_webview_window("lyrics") {
        let _ = w.show();
        return Ok(());
    }
    let w = tauri::WebviewWindowBuilder::new(
        &app,
        "lyrics",
        tauri::WebviewUrl::App("index.html?lyrics=1".into()),
    )
    .title("桌面歌词")
    .inner_size(720.0, 96.0)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .resizable(false)
    .skip_taskbar(true)
    .visible(false)
    .build()
    .map_err(|e| format!("创建桌面歌词窗口失败：{}", e))?;
    let _ = w.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
    // 桌面歌词窗口位置记忆：app_data_dir/desktop_lyrics_pos.txt（物理像素 x,y）
    let pos_file = app
        .path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("desktop_lyrics_pos.txt"));
    let saved: Option<(i32, i32)> = pos_file
        .as_ref()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|s| {
            let mut it = s.trim().split(',');
            let x = it.next()?.trim().parse::<i32>().ok()?;
            let y = it.next()?.trim().parse::<i32>().ok()?;
            Some((x, y))
        });
    let clamp_lyrics_pos = |x: i32, y: i32| -> (i32, i32) {
        let monitors = app.available_monitors().unwrap_or_default();
        if monitors.is_empty() {
            return (x, y);
        }
        let mut best = &monitors[0];
        let mut best_dist = i64::MAX;
        for m in &monitors {
            let mp = m.position();
            let ms = m.size();
            let cx = mp.x + ms.width as i32 / 2;
            let cy = mp.y + ms.height as i32 / 2;
            let d = (cx as i64 - x as i64).pow(2) + (cy as i64 - y as i64).pow(2);
            if d < best_dist {
                best_dist = d;
                best = m;
            }
        }
        let scale = best.scale_factor();
        let mp = best.position();
        let ms = best.size();
        let ww = (720.0 * scale) as i32;
        let wh = (96.0 * scale) as i32;
        let min_x = mp.x;
        let max_x = mp.x + ms.width as i32 - ww;
        let min_y = mp.y;
        let max_y = mp.y + ms.height as i32 - wh;
        (
            x.clamp(min_x, max_x.max(min_x)),
            y.clamp(min_y, max_y.max(min_y)),
        )
    };
    let init_pos: Option<(i32, i32)> = if let Some((sx, sy)) = saved {
        Some(clamp_lyrics_pos(sx, sy))
    } else if let Some(main) = app.get_webview_window("main") {
        if let Ok(Some(mon)) = main.current_monitor() {
            let scale = mon.scale_factor();
            let size = mon.size();
            let pos = mon.position();
            let ww = (720.0 * scale) as i32;
            let x = pos.x + ((size.width as i32 - ww) / 2).max(0);
            let y = pos.y + (90.0 * scale) as i32;
            Some(clamp_lyrics_pos(x, y))
        } else {
            None
        }
    } else {
        None
    };
    if let Some((x, y)) = init_pos {
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    let app_close = app.clone();
    let pos_file_cb = pos_file.clone();
    w.on_window_event(move |event| match event {
        tauri::WindowEvent::Moved(p) => {
            if let Some(f) = &pos_file_cb {
                if let Some(dir) = f.parent() {
                    let _ = std::fs::create_dir_all(dir);
                }
                let _ = std::fs::write(f, format!("{},{}", p.x, p.y));
            }
        }
        tauri::WindowEvent::Destroyed => {
            let _ = app_close.emit_to("main", "music-lyrics-command", "closed".to_string());
        }
        _ => {}
    });
    let _ = w.show();
    Ok(())
}

#[tauri::command]
fn close_desktop_lyrics(app: tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("lyrics") {
        let _ = w.close();
    }
}

#[tauri::command]
fn desktop_lyrics_push(app: tauri::AppHandle, state: serde_json::Value) -> Result<(), String> {
    use tauri::Emitter;
    app.emit_to("lyrics", "music-lyrics-state", state)
        .map_err(|e| format!("推送桌面歌词失败：{e}"))
}

#[tauri::command]
fn desktop_lyrics_command(app: tauri::AppHandle, command: String) -> Result<(), String> {
    use tauri::Emitter;
    app.emit_to("main", "music-lyrics-command", command)
        .map_err(|e| format!("桌面歌词命令失败：{e}"))
}

const MUSIC_LIB_EXTS: [&str; 11] = [
    "mp3", "flac", "wav", "m4a", "aac", "ogg", "wma", "ape", "opus", "dsf", "dff",
];

/// 递归收集音频文件（输入可以是文件或目录）
#[tauri::command]
fn music_collect_files(entries: Vec<String>) -> Vec<String> {
    fn walk(dir: &std::path::Path, out: &mut Vec<String>) {
        let Ok(rd) = std::fs::read_dir(dir) else {
            return;
        };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                walk(&p, out);
            } else if let Some(ext) = p.extension().and_then(|s| s.to_str()) {
                let e_low = ext.to_lowercase();
                if MUSIC_LIB_EXTS.contains(&e_low.as_str()) {
                    if let Some(s) = p.to_str() {
                        out.push(s.to_string());
                    }
                }
            }
        }
    }
    let mut out: Vec<String> = Vec::new();
    for entry in entries {
        let s = entry.trim();
        if s.is_empty() {
            continue;
        }
        let path = std::path::Path::new(s);
        if path.is_dir() {
            walk(path, &mut out);
        } else if path.is_file() {
            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                if MUSIC_LIB_EXTS.contains(&ext.to_lowercase().as_str()) {
                    out.push(s.to_string());
                }
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

#[tauri::command]
fn music_delete_files(paths: Vec<String>) -> serde_json::Value {
    let mut deleted: Vec<String> = Vec::new();
    let mut failed: Vec<serde_json::Value> = Vec::new();
    for p in paths {
        let path = std::path::Path::new(&p);
        if !path.exists() {
            deleted.push(p);
            continue;
        }
        let mut last_err: Option<std::io::Error> = None;
        let mut ok = false;
        // 播放引擎刚停止时可能短暂占用文件，重试几次
        for attempt in 0..5 {
            match std::fs::remove_file(path) {
                Ok(_) => {
                    ok = true;
                    break;
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                    ok = true;
                    break;
                }
                Err(e) => {
                    last_err = Some(e);
                    if attempt < 4 {
                        std::thread::sleep(std::time::Duration::from_millis(120));
                    }
                }
            }
        }
        if ok {
            deleted.push(p);
        } else {
            failed.push(serde_json::json!({
                "path": p,
                "error": last_err.map(|e| e.to_string()).unwrap_or_else(|| "删除失败".to_string())
            }));
        }
    }
    serde_json::json!({ "deleted": deleted, "failed": failed })
}

#[tauri::command]
fn music_library_get(app: tauri::AppHandle) -> Vec<String> {
    use tauri::Manager;
    let Ok(dir) = app.path().app_data_dir() else {
        return Vec::new();
    };
    let f = dir.join("music_library.json");
    std::fs::read_to_string(f)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default()
}

#[tauri::command]
fn music_library_set(app: tauri::AppHandle, entries: Vec<String>) -> Result<(), String> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("应用数据目录不可用: {e}"))?;
    let _ = std::fs::create_dir_all(&dir);
    let f = dir.join("music_library.json");
    let data = serde_json::to_string(&entries).map_err(|e| e.to_string())?;
    std::fs::write(f, data).map_err(|e| format!("保存音乐库失败: {e}"))
}

#[derive(serde::Serialize)]
struct FsRoot {
    name: String,
    path: String,
    kind: String,
}

#[derive(serde::Serialize)]
struct FsEntry {
    name: String,
    path: String,
}

#[derive(serde::Serialize)]
struct FsFile {
    name: String,
    path: String,
    size: u64,
}

#[derive(serde::Serialize)]
struct FsListing {
    path: String,
    parent: Option<String>,
    dirs: Vec<FsEntry>,
    files: Vec<FsFile>,
}

/// 文件夹选择器：快捷位置 + 磁盘根目录
#[tauri::command]
fn music_fs_roots() -> Vec<FsRoot> {
    let mut roots: Vec<FsRoot> = Vec::new();
    if let Ok(home) = std::env::var("USERPROFILE") {
        let h = std::path::Path::new(&home);
        if h.is_dir() {
            roots.push(FsRoot {
                name: "用户目录".into(),
                path: home.clone(),
                kind: "home".into(),
            });
            for (name, sub, kind) in [
                ("桌面", "Desktop", "desktop"),
                ("下载", "Downloads", "downloads"),
                ("文档", "Documents", "documents"),
                ("音乐", "Music", "music"),
            ] {
                let p = h.join(sub);
                if p.is_dir() {
                    roots.push(FsRoot {
                        name: name.into(),
                        path: p.to_string_lossy().to_string(),
                        kind: kind.into(),
                    });
                }
            }
        }
    }
    for letter in b'C'..=b'Z' {
        let root = format!("{}:\\", letter as char);
        if std::path::Path::new(&root).exists() {
            roots.push(FsRoot {
                name: format!("{} 盘", letter as char),
                path: root,
                kind: "drive".into(),
            });
        }
    }
    roots
}

/// 文件夹选择器：列出某目录下的子目录
fn normalize_fs_path(raw: &str) -> std::path::PathBuf {
    let raw = raw.trim();
    let base = if raw.is_empty() {
        std::env::var("USERPROFILE").unwrap_or_else(|_| "C:\\".to_string())
    } else if raw.len() == 2 && raw.ends_with(':') {
        format!("{raw}\\")
    } else {
        raw.to_string()
    };
    let mut out = std::path::PathBuf::new();
    for comp in std::path::Path::new(&base).components() {
        out.push(comp.as_os_str());
    }
    if out.as_os_str().is_empty() {
        std::path::PathBuf::from(base)
    } else {
        out
    }
}

#[tauri::command]
fn music_fs_list(path: String) -> Result<FsListing, String> {
    let mut p = normalize_fs_path(&path);
    if p.is_file() {
        if let Some(par) = p.parent() {
            p = par.to_path_buf();
        }
    }
    if !p.is_dir() {
        return Err(format!("无法打开文件夹：{}", p.display()));
    }
    let mut dirs: Vec<FsEntry> = Vec::new();
    let mut files: Vec<FsFile> = Vec::new();
    let rd = std::fs::read_dir(&p).map_err(|e| format!("无法读取文件夹：{e}"))?;
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name.starts_with('$') || name == "System Volume Information" {
            continue;
        }
        let full = e.path().to_string_lossy().to_string();
        if ft.is_dir() {
            dirs.push(FsEntry { name, path: full });
        } else if ft.is_file() {
            if let Some(ext) = e.path().extension().and_then(|x| x.to_str()) {
                if MUSIC_LIB_EXTS.contains(&ext.to_lowercase().as_str()) {
                    let size = e.metadata().map(|m| m.len()).unwrap_or(0);
                    files.push(FsFile {
                        name,
                        path: full,
                        size,
                    });
                }
            }
        }
    }
    dirs.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
    });
    files.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
    });
    let parent = p.parent().map(|x| x.to_string_lossy().to_string());
    Ok(FsListing {
        path: p.to_string_lossy().to_string(),
        parent,
        dirs,
        files,
    })
}

/// 文件夹选择器：在指定目录下新建文件夹
#[tauri::command]
fn music_fs_mkdir(parent: String, name: String) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("文件夹名称不能为空".into());
    }
    if name == "." || name == ".." || name.contains(['<', '>', ':', '"', '/', '\\', '|', '?', '*'])
    {
        return Err("文件夹名称包含非法字符".into());
    }
    let base_buf = normalize_fs_path(&parent);
    let base = base_buf.as_path();
    if !base.is_dir() {
        return Err("当前目录不存在".into());
    }
    let dest = base.join(name);
    if dest.exists() {
        return Err("已存在同名文件夹".into());
    }
    std::fs::create_dir(&dest).map_err(|e| format!("新建文件夹失败：{e}"))?;
    Ok(dest.to_string_lossy().to_string())
}

/// 切换应用窗口图标（E=默认月光瓷白 / A=黑曜石 / B=绯红玻璃 / F=唱片 O）
#[tauri::command]
fn set_app_icon(app: tauri::AppHandle, variant: String) -> Result<(), String> {
    use tauri::Manager;
    let bytes: &[u8] = match variant.as_str() {
        "A" => include_bytes!("../icons/variants/tora_A.rgba"),
        "B" => include_bytes!("../icons/variants/tora_B.rgba"),
        "F" => include_bytes!("../icons/variants/tora_F.rgba"),
        _ => include_bytes!("../icons/variants/tora_E.rgba"),
    };
    let img = tauri::image::Image::new_owned(bytes.to_vec(), 256, 256);
    if let Some(w) = app.get_webview_window("main") {
        w.set_icon(img).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 隐藏主窗口到托盘（不退出进程；通过托盘图标/菜单恢复）
#[tauri::command]
fn hide_main_window(app: tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

/// 彻底退出程序
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    exit_app(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Some(w) = tauri::Manager::get_webview_window(app, "main") {
                restore_main_bounds(app.handle(), &w);
                winfx::apply_round_region_webview(&w);
                let _ = w.show();
                cache_main_bounds(&w);
                let _ = w.set_focus();
            }
            // 托盘图标：左键恢复主界面；右键显示自定义玻璃菜单（不使用原生菜单）
            let _ = ensure_tray_menu_window(app.handle());
            {
                use tauri::Manager;
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
                let mut builder = TrayIconBuilder::with_id("tora-tray")
                    .tooltip("TORA MUSIC")
                    .on_tray_icon_event(|tray, event| match event {
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } => {
                            let app = tray.app_handle();
                            if let Some(w) = app.get_webview_window("tray-menu") {
                                let _ = w.hide();
                            }
                            restore_main_from_tray(app);
                        }
                        TrayIconEvent::Click {
                            button: MouseButton::Right,
                            button_state: MouseButtonState::Up,
                            position,
                            ..
                        } => {
                            let app = tray.app_handle();
                            show_tray_menu(app, position.x as i32, position.y as i32);
                        }
                        _ => {}
                    });
                if let Some(icon) = app.default_window_icon().cloned() {
                    builder = builder.icon(icon);
                }
                let _ = builder.build(app);
            }
            start_instance_watcher(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            use tauri::{Emitter, Manager};
            if window.label() == "tray-menu" {
                if matches!(event, tauri::WindowEvent::Focused(false)) {
                    let _ = window.hide();
                }
                return;
            }
            match event {
                tauri::WindowEvent::Resized(size) => {
                    winfx::apply_round_region(window);
                    if window.label() == "main" {
                        if let Ok(mut c) = bounds_cache().lock() {
                            c.2 = size.width;
                            c.3 = size.height;
                        }
                        save_main_bounds(window, false);
                    }
                }
                tauri::WindowEvent::Moved(pos) => {
                    if window.label() == "main" {
                        if let Ok(mut c) = bounds_cache().lock() {
                            c.0 = pos.x;
                            c.1 = pos.y;
                        }
                        save_main_bounds(window, false);
                    }
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    if window.label() == "main" {
                        save_main_bounds(window, true);
                        if FORCE_QUIT.load(Ordering::SeqCst) {
                            return;
                        }
                        let app = window.app_handle();
                        let action =
                            read_advanced_settings_from(&advanced_settings_path(app)).close_action;
                        match action.as_str() {
                            "tray" => {
                                api.prevent_close();
                                let _ = window.hide();
                            }
                            "quit" => {
                                api.prevent_close();
                                exit_app(app);
                            }
                            _ => {
                                api.prevent_close();
                                let _ = app.emit_to("main", "main-close-request", ());
                            }
                        }
                    }
                }
                tauri::WindowEvent::Destroyed => {
                    if window.label() == "main" {
                        save_main_bounds(window, true);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_version,
            advanced_get_settings,
            advanced_set_hardware_acceleration,
            advanced_set_close_action,
            main_close_choice,
            tray_menu_action,
            open_app_data_folder,
            app_data_dir_path,
            open_devtools,
            music_collect_files,
            set_app_icon,
            music_library_get,
            music_library_set,
            music_delete_files,
            music_fs_roots,
            music_fs_list,
            music_fs_mkdir,
            music::music_play,
            music::music_play_remote,
            music::music_set_next,
            music::music_set_eq,
            music::music_set_engine,
            music::music_set_param_eq,
            music::music_list_devices,
            music::music_set_device,
            music::music_media_controls_init,
            music::music_media_update,
            music::music_pause,
            music::music_resume,
            music::music_stop,
            music::music_seek,
            music::music_set_volume,
            music::music_set_gain_db,
            music::music_state,
            music::music_scan_files,
            music::music_cover,
            music::music_genres_get,
            music::music_genre_lookup,
            music::music_lyrics,
            music::music_lyrics_dir_get,
            music::music_set_lyrics_dir,
            music::music_embedded_lyrics,
            music::music_cache_stats,
            music::music_cache_validate,
            music::music_cache_clear,
            music::music_lyrics_translation,
            music::music_online_lyrics,
            hide_main_window,
            quit_app,
            open_music_mini_window,
            close_music_mini_window,
            focus_main_window,
            remember_main_window_bounds,
            music_mini_push,
            music_mini_command,
            open_desktop_lyrics,
            close_desktop_lyrics,
            desktop_lyrics_push,
            desktop_lyrics_command,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            // 退出时兜底清理 mpv 与 ffmpeg 录制进程，避免孤儿进程
            if let tauri::RunEvent::Exit = event {
                use tauri::Manager;
                if let Some(w) = app_handle.get_webview_window("main") {
                    save_main_bounds_wv(&w, true);
                }
            }
        });
}
