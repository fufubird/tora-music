# FFmpeg（可选）

仓库不提交 FFmpeg 可执行文件。常见格式由 `rodio` / Symphonia 直接解码；FFmpeg 仅用于不支持格式的兜底转码。

如需完整功能：

1. 从 [FFmpeg 官方下载页](https://ffmpeg.org/download.html) 获取可信的 Windows 构建。
2. 将 `ffmpeg.exe` 放到本目录。
3. 开发运行时：`pnpm tauri dev`。
4. 制作包含 FFmpeg 的安装包：`pnpm tauri:bundle`。

`pnpm tauri build` 会生成不携带 FFmpeg 的安装包。公开分发含 FFmpeg 的安装包前，请自行确认所选用构建的许可证与源码提供义务。
