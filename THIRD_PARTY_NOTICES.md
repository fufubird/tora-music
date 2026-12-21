# 第三方组件说明

TORA MUSIC 使用以下类别的第三方组件，其版权与许可证归各自作者所有。

- **应用框架**：Tauri、Wry、TAO 及 Tauri 插件（主要为 MIT / Apache-2.0）。
- **前端**：React、React DOM、Lucide、dnd-kit、Vite、TypeScript（MIT / Apache-2.0 / ISC 等宽松许可证）。
- **字体**：Noto Sans SC，通过 `@fontsource-variable/noto-sans-sc` 使用（SIL Open Font License 1.1）。
- **Rust 音频与媒体组件**：Rodio、Symphonia、Lofty、Souvlaki、Reqwest、Serde 等（MIT / Apache-2.0 等）。
- **Windows 绑定**：`windows` crate（MIT / Apache-2.0）。

确切的传递依赖版本记录在 `pnpm-lock.yaml` 与 `src-tauri/Cargo.lock`。完整许可证文本随对应依赖包或其源码分发。

## FFmpeg

FFmpeg 不包含在本源码仓库内。它仅在用户自行提供或维护者制作含 FFmpeg 的安装包时作为独立可执行程序调用。FFmpeg 的许可取决于具体构建选项；公开分发前须核对 LGPL/GPL 义务、源代码获取方式和可再分发性。

## 音乐、歌词与网络服务

本项目不包含音乐音频、商业歌词、专辑封面或在线歌词数据库。用户播放的本地文件及通过 LRCLIB 检索的歌词受其各自权利与条款约束。

## 品牌素材

仓库中的 TORA MUSIC 图标、界面装饰与应用图形由项目维护者提供，随项目以 MIT License 发布，但不得暗示维护者为你修改后的版本背书。
