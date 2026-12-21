<p align="center">
  <img src="src/assets/icons/tora_E.png" alt="TORA MUSIC" width="128" height="128">
</p>

<h1 align="center">TORA MUSIC</h1>

<p align="center">A local music player for Windows, built with Tauri 2, React 19, Rust and WASAPI.</p>

<p align="center"><a href="README.md">简体中文</a> · <a href="README.en.md">English</a></p>

<p align="center"><a href="https://github.com/fufubird/tora-music/releases/latest"><b>⬇ Download for Windows</b></a></p>

TORA MUSIC keeps your library, tags, covers, lyrics, playlists and playback state on your own computer. It pairs white-blue glass in light mode with black-red glass in dark mode, with dedicated interfaces for the player bar, Now Playing, desktop lyrics and a compact mini player.

## Features

- **Local library**: Add folders or individual audio files and read title, artist, album, genre, duration, bitrate and embedded cover art. Browse a virtualized track list, albums and artists, favorites, recently played tracks, playlists and listening statistics.
- **Windows audio output**: WASAPI shared mode by default, with optional WASAPI exclusive mode. Exclusive playback negotiates PCM 16/24/32 or Float32 at the source format and falls back to shared mode with an explanation when the device cannot comply.
- **Playback**: Gapless preloading, crossfade, shuffle and repeat, remembered track and position, autoplay of the previous session, media keys and SMTC.
- **Sound controls**: Parametric EQ, 10-band graphic EQ, ReplayGain and output device selection.
- **Lyrics**: Same-folder LRC, a custom lyrics folder, embedded lyrics, manual online search through LRCLIB, translations, timing offset and smooth karaoke sweep.
- **Desktop lyrics**: A transparent always-on-top lyrics window with layout, font, color, opacity and position controls.
- **Mini player**: A compact always-on-top capsule with its own theme and karaoke styling.
- **Desktop integration**: Custom tray menu, single-instance handling, close-to-tray or quit behavior, remembered window bounds, four TORA icons and light/dark themes.
- **Bilingual interface**: Switch between 中文 and English in Settings → Appearance. Chinese is the default, and the choice is restored on later launches.
- **Keyboard shortcuts**: Space toggles playback; Ctrl+O adds music; Ctrl+Shift+O adds a folder. Inputs, buttons and other interactive controls keep their native Space behavior.

## Screenshots

<p align="center">
  <img src="docs/screenshots/home-english.png" alt="TORA MUSIC home in English" width="49%">
  <img src="docs/screenshots/home-light.png" alt="TORA MUSIC home in light mode" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/songs-dark.png" alt="Library track list" width="49%">
  <img src="docs/screenshots/albums-light.png" alt="Album browser" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/player-dark.png" alt="Now Playing with lyrics" width="78%">
</p>
<p align="center">
  <img src="docs/screenshots/settings-english.png" alt="Bilingual appearance settings" width="72%">
</p>

## Requirements

- Windows 10 or 11, x64
- Microsoft Visual C++ Build Tools and the WebView2 Runtime
- Rust stable with Rust 2024 edition support
- Node.js 22 or later and pnpm 10 or later
- Tauri 2 Windows prerequisites
- Optional FFmpeg for formats Symphonia cannot decode directly, such as some WMA and APE files

## Development

```powershell
pnpm install --frozen-lockfile
pnpm tauri dev
```

Run the source checks:

```powershell
pnpm build
cargo check --locked --manifest-path src-tauri/Cargo.toml
```

By default, app data is stored in Tauri's platform data directory—on Windows this is usually `%APPDATA%\com.bird.senmusic`. Library indexes, favorites, play counts, recently played tracks, playlists, caches and settings stay on this computer.

## Building an installer

Standard build without FFmpeg:

```powershell
pnpm tauri build
```

For FFmpeg fallback transcoding, place `ffmpeg.exe` in `ffmpeg/` as described in [ffmpeg/README.md](ffmpeg/README.md), then run:

```powershell
pnpm tauri:bundle
```

FFmpeg is not committed to this repository. Check the license and redistribution obligations of the FFmpeg build you choose before publishing an installer that contains it.

## Architecture

| Path | Responsibility |
| --- | --- |
| `src/App.tsx` | Application shell, navigation, library, queue, playback state and main interactions |
| `src/pages/` | Home, albums, track list and statistics |
| `src/components/` | Covers, glass select, lyrics and playback-clock subscribers |
| `src/settings/panels/` | Appearance, lyrics, audio, playback, library, desktop lyrics, mini mode and advanced settings |
| `src/i18n.tsx`, `src/i18n/` | Chinese/English interface catalogue and persisted language state |
| `src/musicFav.ts` | Favorites, play counts, recent tracks, playlists, preferences and IndexedDB persistence |
| `src/lib/` | Cover cache and external store for high-frequency playback position |
| `src-tauri/src/lib.rs` | Tauri commands, windows, tray, single-instance handling, file pickers and settings |
| `src-tauri/src/music.rs` | Scanning, tags, decoding, WASAPI, equalizers, lyrics and caches |
| `src-tauri/src/winfx.rs` | Windows window materials and DWM effects |
| `src-tauri/capabilities/` | Tauri permission boundaries |

The desktop backend currently targets Windows.

## Network and privacy

- Scanning, tag reading, cover caching and normal playback happen locally.
- The app contains no telemetry, advertising, account system or library upload.
- Choosing **Online lyrics** sends the track title, artist, album and duration to LRCLIB for matching. Searches are user initiated.
- See [PRIVACY.md](PRIVACY.md) for details.

## Contributing

Bug fixes, accessibility improvements, documentation and platform compatibility suggestions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) first. Report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

Source code is available under the [MIT License](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for dependencies, fonts and icons.
