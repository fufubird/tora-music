<p align="center">
  <img src="src/assets/icons/tora_E.png" alt="TORA MUSIC" width="128" height="128">
</p>

<h1 align="center">TORA MUSIC · 啸影音乐</h1>

<p align="center">为 Windows 打造的本地音乐播放器：Tauri 2、React 19、Rust 与 WASAPI。</p>

<p align="center"><a href="README.md">简体中文</a> · <a href="README.en.md">English</a></p>

<p align="center"><a href="https://github.com/fufubird/tora-music/releases/latest"><b>⬇ 下载 Windows 安装包</b></a></p>

TORA MUSIC 把本地曲库、标签与封面、歌词、歌单和播放状态留在你的电脑上。界面提供白蓝与黑红两套玻璃视觉，并为小窗口、沉浸播放、桌面歌词和迷你模式分别设计了独立界面。

## 功能

- **本地曲库**：添加文件夹或音乐文件，读取标题、艺人、专辑、流派、时长、码率和内嵌封面；支持虚拟滚动歌曲列表、专辑与艺人视图、收藏、最近播放、歌单和统计。
- **Windows 音频输出**：默认 WASAPI 共享模式，可切换 WASAPI 独占模式；独占模式按源文件格式协商 PCM 16/24/32 或 Float32，失败时自动回退共享并显示原因。
- **播放能力**：无间隙预加载、交叉淡入、随机与循环、记住曲目和播放位置、自动播放上次曲目、系统媒体键与 SMTC。
- **声音调整**：参量均衡器、十段图形均衡器、ReplayGain 与输出设备选择。
- **歌词**：同目录 LRC、自定义歌词目录、内嵌歌词、手动在线搜索（LRCLIB）、翻译、时间偏移和平滑扫词。
- **独立歌词窗口**：透明置顶桌面歌词，可调整布局、字体、颜色、透明度和位置；迷你播放器拥有独立主题与歌词扫动。
- **桌面体验**：自定义托盘菜单、单实例提醒、关闭到托盘或退出、窗口尺寸记忆、四套应用图标与深浅主题。
- **双语界面**：设置 → 外观与显示中可切换中文与 English；默认中文，语言选择会被记住。
- **键盘操作**：空格切换播放/暂停；`Ctrl+O` 添加音乐；`Ctrl+Shift+O` 添加音乐文件夹。焦点位于输入框、下拉框或按钮时，空格保留该控件的原生行为。

## 截图

<p align="center">
  <img src="docs/screenshots/home-dark.png" alt="TORA MUSIC 深色首页" width="49%">
  <img src="docs/screenshots/home-light.png" alt="TORA MUSIC 浅色首页" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/songs-dark.png" alt="我的音乐" width="49%">
  <img src="docs/screenshots/albums-light.png" alt="专辑" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/player-dark.png" alt="沉浸播放与歌词" width="78%">
</p>

English 界面 / English interface：

<p align="center">
  <img src="docs/screenshots/home-english.png" alt="TORA MUSIC English home" width="49%">
  <img src="docs/screenshots/settings-english.png" alt="TORA MUSIC language setting" width="49%">
</p>

## 环境要求

- Windows 10/11 x64
- [Microsoft Visual C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) 与 WebView2 Runtime
- Rust stable（支持 Rust 2024 edition）
- Node.js 22 或更新版本、pnpm 10 或更新版本
- [Tauri 2 的 Windows 前置依赖](https://v2.tauri.app/start/prerequisites/)
- FFmpeg 为可选组件，用于 Symphonia 无法直接解码的格式，例如部分 WMA、APE 文件

## 本地开发

```powershell
pnpm install --frozen-lockfile
pnpm tauri dev
```

只检查前端和 Rust：

```powershell
pnpm build
cargo check --locked --manifest-path src-tauri/Cargo.toml
```

应用默认把数据存入 Tauri 的平台数据目录；Windows 通常为 `%APPDATA%\com.bird.senmusic`。曲库索引、收藏、播放次数、最近播放、歌单、缓存与设置均在本机，不会同步到云端。

## 构建安装包

不携带 FFmpeg 的标准构建：

```powershell
pnpm tauri build
```

需要 FFmpeg 兜底转码时，先按 [ffmpeg/README.md](ffmpeg/README.md) 把 `ffmpeg.exe` 放到 `ffmpeg/`，再执行：

```powershell
pnpm tauri:bundle
```

FFmpeg 不进入源码仓库。发布含 FFmpeg 的安装包前，请确认所选用 FFmpeg 构建的许可证及对应义务。

## 架构

| 路径 | 职责 |
| --- | --- |
| `src/App.tsx` | 应用外壳、导航、曲库、队列、播放状态和主要交互 |
| `src/pages/` | 首页、专辑、歌曲与统计页面 |
| `src/components/` | 封面、玻璃下拉、歌词、进度与播放时钟订阅组件 |
| `src/settings/panels/` | 外观、歌词、音频、播放、曲库、桌面歌词、迷你模式与高级设置 |
| `src/musicFav.ts` | 收藏、次数、最近、歌单、偏好与 IndexedDB 持久化 |
| `src/lib/` | 封面缓存与高频播放位置外部时钟 |
| `src-tauri/src/lib.rs` | Tauri 命令、窗口、托盘、单实例、文件选择器与设置 |
| `src-tauri/src/music.rs` | 扫描与标签、解码播放、WASAPI、均衡器、歌词与缓存 |
| `src-tauri/src/winfx.rs` | Windows 窗口材质与 DWM 效果 |
| `src-tauri/capabilities/` | Tauri 权限边界 |

后端目前只面向 Windows。

## 网络与隐私

- 曲库扫描、标签读取、封面缓存和常规播放都在本机完成。
- 应用不包含遥测、广告、账号系统或上传曲库的功能。
- 点击“在线歌词”时会向 LRCLIB 发送用于匹配的曲名、艺人、专辑和时长；是否搜索由你主动触发。
- 详细说明见 [PRIVACY.md](PRIVACY.md)。

## 参与贡献

欢迎提交缺陷修复、可访问性改进、文档和平台兼容性建议。开始前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 许可证

项目代码以 [MIT License](LICENSE) 开源。第三方依赖、字体和图标说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
