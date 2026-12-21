# 参与贡献

感谢你愿意改进 TORA MUSIC。

## 开始之前

1. 先搜索已有 Issues，避免重复报告。
2. 缺陷请说明版本、Windows 版本、复现步骤、预期结果和实际结果。
3. 不要上传真实音乐文件、个人曲库数据库、完整日志或含本机用户名的路径。
4. 较大的界面或音频引擎改动请先开 Issue 对齐范围。

## 开发流程

```powershell
git switch -c fix/short-description
pnpm install --frozen-lockfile
pnpm build
cargo check --locked --manifest-path src-tauri/Cargo.toml
```

- Rust 代码遵循 `cargo fmt`；修改后进行 `cargo check`。
- 前端修改后运行 `pnpm build`。
- 涉及播放、扫描、窗口行为或歌词的修改，请在实际 Windows 环境运行并写明验证方式。
- 不要在提交中放入安装包、`node_modules`、`target`、FFmpeg 二进制、用户数据、截图中的个人曲库或调试日志。
- 新依赖应使用宽松且与 MIT 兼容的许可证；请在 Pull Request 中说明用途。

## 提交与 Pull Request

提交信息使用简洁的祈使语气，例如 `fix: preserve playback position after seek`。Pull Request 请包含问题、实现理由、验证步骤，以及可能影响旧数据或音频设备的风险。界面改动建议附不含个人信息的截图。

提交贡献即表示你同意以项目的 MIT License 发布所提交内容，并确认有权提交相关代码与素材。
