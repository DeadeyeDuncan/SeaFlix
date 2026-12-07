<p align="center">
  <img src="client/public/pirate-flag.webp" alt="SeaFlix pirate flag" width="380"/>
</p>

# SeaFlix

A Netflix-style media browser for your own movie and TV collection — self-hosted, no accounts, no cloud, no telemetry.

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)

<p align="center">
  <img src="screenshots/home.jpg" alt="SeaFlix home page — hero banner, Continue Watching, Recently Added rows" width="800"/>
</p>

<details>
<summary>More screenshots</summary>

<p align="center">
  <img src="screenshots/show-detail.jpg" alt="SeaFlix show detail page" width="800"/>
  <img src="screenshots/movies-grid.jpg" alt="SeaFlix movies library grid" width="800"/>
</p>

</details>

## Features

- **Library scanning** — turns a `Movies/` and `TV Shows/` folder tree into a browsable library and rescans when `.mp4`/`.mkv` files are added or removed
- **Rich metadata** — posters, backdrops, ratings, overviews and trailers from [TMDB](https://www.themoviedb.org/); without a key you get filename titles and placeholder posters
- **Streaming playback** — range-request streaming, with FFmpeg remuxing or transcoding (NVENC/AMF when available) for files the browser can't play
- **Watch progress** — Continue Watching and Next Up rows, watch history, and a 15-second countdown to the next episode
- **Skip intro** — skip button on TV episodes, with a per-show intro length (90 s default)
- **Subtitles** — `.srt` files from `Subs/` folders plus embedded text tracks; optional search and download via [OpenSubtitles](https://www.opensubtitles.com/); adjustable size, colour and background
- **Browse your way** — search, genre pages and a random pick
- **Setup wizard** — first run asks for your media folder and optional API keys; media folder and key changes made later in Settings apply without a restart
- **Engine Room** — admin dashboard with live stream metrics, CPU/memory/GPU usage, compression queue, bandwidth limits and scheduled scans
- **Desktop or browser** — standalone Electron app, or a web app any browser on your network can open

## Quick start

**Requirements**

- **Windows x64** (primary target; the server and web client also run on other platforms)
- **Node.js 20+**
- **FFmpeg** on your `PATH` (e.g. `winget install Gyan.FFmpeg`) — used for remuxing, transcoding and media inspection

**Steps**

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the server and client:
   ```bash
   npm run dev
   ```
3. Open http://localhost:3000 (the API runs on http://localhost:3001).
4. In the setup wizard, pick your media root — a folder containing `Movies/` and/or `TV Shows/`:
   ```
   MediaRoot/
   ├── Movies/
   │   └── Some Movie (2020)/Some Movie (2020).mkv
   └── TV Shows/
       └── Some Show/Season 01/Some Show S01E01.mkv
   ```

For development you can instead copy `.env.example` to `.env` and fill in values there.

## API keys (optional)

| Service | What it adds | Where to get it |
|---------|-------------|-----------------|
| TMDB | Posters, ratings, metadata, trailers | [themoviedb.org API](https://www.themoviedb.org/settings/api) (free) |
| OpenSubtitles | Subtitle search + download | [opensubtitles.com consumers](https://www.opensubtitles.com/consumers) |

Enter keys in the setup wizard or the Settings page. They are stored locally in `settings.json`:

| Mode | Where `settings.json` lives |
|------|------------------------------|
| Desktop app | Electron's user-data directory (normally `%APPDATA%/SeaFlix` on Windows), passed to the server as `SEAFLIX_USER_DATA` |
| Development / server | `server/data/settings.json`, unless `SEAFLIX_USER_DATA` is set |

Without API keys the app still works with local data.

## Desktop app (Electron)

```bash
build-electron.bat
```

Produces `dist-electron/win-unpacked/SeaFlix.exe` — a self-contained desktop app that spawns its own server.

> **Before sharing a build**, use a clean checkout without private settings or credentials: `build-electron.bat` copies any local `server/data/` and `.env` into the packaged output.

## Engine Room

The admin dashboard runs embedded at `/dashboard` or as its own window via `engine-room.bat`. It shows live stream counts and throughput, CPU/memory/GPU usage, and manages the compression queue, bandwidth limits and scheduled library scans.

<details>
<summary><strong>Environment variables (advanced)</strong></summary>

Settings saved through the wizard take priority over `.env` for the media root and API keys.

| Variable | Default | What it does |
|----------|---------|--------------|
| `MEDIA_ROOT` | auto-detected | Folder containing `Movies/` and/or `TV Shows/` |
| `PORT` | `3001` | Server port |
| `FFMPEG_PATH` | `ffmpeg` | FFmpeg binary; `ffmpeg` means look it up on `PATH` |
| `TMDB_API_KEY` | — | TMDB metadata |
| `OPENSUBTITLES_API_KEY` | — | Subtitle search |
| `OPENSUBTITLES_USERNAME` / `OPENSUBTITLES_PASSWORD` | — | Subtitle downloads |
| `TRANSCODE_CRF` | `23` | Quality for on-the-fly transcodes |
| `TRANSCODE_PRESET` | `ultrafast` | x264 preset for software transcodes |
| `MAX_RESOLUTION` | `1080` | Height cap for transcoded streams |
| `YOUTUBE_CHANNEL_URL` / `YOUTUBE_CHANNEL_NAME` | — | Optional YouTube channel row |
| `OLLAMA_ENABLED` | `true` | Use a local Ollama model to resolve ambiguous anime season folders (falls back to a heuristic if Ollama isn't running) |
| `OLLAMA_URL` | `http://localhost:11434` | Ollama endpoint |
| `OLLAMA_MODEL` | `qwen2.5:7b` | Ollama model |

Other tuning values (stream chunk size and timeouts, encode timeouts, scan concurrency) are read in `server/src/config.ts`.

</details>

<details>
<summary><strong>Launcher (optional)</strong></summary>

A small WinForms launcher (`launcher/`, "The High Seas") provides a themed menu for starting the desktop app or the dev server + Engine Room dashboard:

```bash
dotnet build launcher/TheHighSeas.csproj -c Release
```

</details>

<details>
<summary><strong>Development notes</strong></summary>

- `npm test` runs the server unit tests (Vitest).
- `npm run type-check` type-checks the server.
- `start.bat` starts the server and client in separate windows and opens the browser.
- If Caddy is installed via winget and a `Caddyfile` exists in the project root, the server starts it as a reverse proxy.

</details>

## Tech stack

React 18 + Vite + TypeScript · Express + TypeScript · Electron · FFmpeg · Vitest

## License

[MIT](LICENSE)
