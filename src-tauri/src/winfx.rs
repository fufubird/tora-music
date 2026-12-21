/// 无边框窗口圆角：改用 Windows 11 原生 DWM 圆角 + 阴影（DWMWA_WINDOW_CORNER_PREFERENCE），
/// 不再用 SetWindowRgn 做二进制区域裁剪（会产生锯齿/粗糙边缘与黑边）。
/// 边框颜色设为 DWMWA_COLOR_NONE，去掉系统默认 1px 白边；最大化/全屏使用 DONOTROUND。
#[cfg(windows)]
fn apply(hwnd: isize, _w: i32, _hgt: i32, _scale: f64, square: bool) {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn SetWindowRgn(hwnd: isize, rgn: isize, redraw: i32) -> i32;
    }
    #[link(name = "dwmapi")]
    unsafe extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: isize,
            attr: u32,
            pv: *const core::ffi::c_void,
            cb: u32,
        ) -> i32;
    }
    unsafe {
        // 清除旧版本 SetWindowRgn 留下的裁剪区域
        SetWindowRgn(hwnd, 0, 1);
        // DWMWA_WINDOW_CORNER_PREFERENCE = 33; 1 = DONOTROUND, 2 = ROUND
        let pref: i32 = if square { 1 } else { 2 };
        let _ = DwmSetWindowAttribute(
            hwnd,
            33,
            &pref as *const i32 as *const core::ffi::c_void,
            std::mem::size_of::<i32>() as u32,
        );
        // DWMWA_BORDER_COLOR = 34; DWMWA_COLOR_NONE = 0xFFFFFFFE
        let none_color: u32 = 0xFFFFFFFE;
        let _ = DwmSetWindowAttribute(
            hwnd,
            34,
            &none_color as *const u32 as *const core::ffi::c_void,
            std::mem::size_of::<u32>() as u32,
        );
    }
}

#[cfg(windows)]
pub fn apply_round_region(window: &tauri::Window) {
    let Ok(hwnd) = window.hwnd() else { return };
    let scale = window.scale_factor().unwrap_or(1.0);
    let Ok(size) = window.inner_size() else {
        return;
    };
    let square = window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false);
    apply(
        hwnd.0 as isize,
        size.width as i32,
        size.height as i32,
        scale,
        square,
    );
}

#[cfg(windows)]
pub fn apply_round_region_webview(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else { return };
    let scale = window.scale_factor().unwrap_or(1.0);
    let Ok(size) = window.inner_size() else {
        return;
    };
    let square = window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false);
    apply(
        hwnd.0 as isize,
        size.width as i32,
        size.height as i32,
        scale,
        square,
    );
}

#[cfg(not(windows))]
pub fn apply_round_region(_window: &tauri::Window) {}

#[cfg(not(windows))]
pub fn apply_round_region_webview(_window: &tauri::WebviewWindow) {}
