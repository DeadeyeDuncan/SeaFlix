<p align="center">
  <img src="client/public/pirate-flag.webp" alt="SeaFlix pirate flag" width="380"/>
</p>

# SeaFlix

A Netflix-style media browser for your local movie and TV collection. Runs entirely on your own machine — no accounts, no cloud, no telemetry. Point it at a folder of video files and get a polished streaming UI with posters, metadata, watch progress, and subtitles.

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)

<p align="center">
  <img src="screenshots/home.jpg" alt="SeaFlix home page — hero banner, Continue Watching, Recently Added rows" width="800"/>
  <img src="screenshots/show-detail.jpg" alt="SeaFlix show detail page" width="800"/>
  <img src="screenshots/movies-grid.jpg" alt="SeaFlix movies library grid" width="800"/>
</p>

## Features

- **Library scanning** — organizes a folder tree of `Movies/` and `TV Shows/` into a browsable library; detects seasons and episodes from filenames
- **Rich metadata** — posters, backdrops, ratings, overviews, and trailers via [TMDB](https://www.themoviedb.org/) (optional; free API key)
- **Streaming playback** — HTML5 player with seek, resume, range-request streaming, and on-the-fly MKV remuxing via FFmpeg
- **Watch progress** — Continue Watching and Next Up rows, per-episode progress tracking
- **Subtitles** — local `.srt`/`.ass` files picked up automatically; optional search and download via [OpenSubtitles](https://www.opensubtitles.com/)
- **Setup wizard** — first-run wizard configures your media folder and optional API keys; no config files to hand-edit
- **Engine Room** — admin dashboard with live streaming metrics, system resource monitoring, compression queue, bandwidth limiter, and scheduled scans
- **Desktop app** — standalone Electron build; also works as a plain web app served to any browser on your network
- **Graceful degradation** — works without any API keys (filename titles + placeholder posters)

## Requirements

- **Windows x64** (primary target; server and web client also run on other platforms)
- **Node.js 20+**
- **FFmpeg** on your `PATH` (e.g. `winget install Gyan.FFmpeg`) — used for remuxing, transcoding, and media inspection

## Quick start (dev)

```bash
npm install
npm run dev
```

- Client: http://localhost:3000
- Server: http://localhost:3001

On first launch the setup wizard asks for your media folder — a root containing `Movies/` and/or `TV Shows/` subfolders:

```
MediaRoot/
├── Movies/
│   └── Some Movie (2020)/Some Movie (2020).mkv
└── TV Shows/
    └── Some Show/Season 01/Some Show S01E01.mkv
```

For development you can instead copy `.env.example` to `.env` and fill in values there.

## Desktop app (Electron)

```bash
build-electron.bat
```

Produces `dist-electron/win-unpacked/SeaFlix.exe` — a self-contained desktop app that spawns its own server.

Before sharing a build, use a clean checkout without private settings or credentials: `build-electron.bat` copies any local `server/data/` and `.env` into the packaged output.

### Launcher (optional)

A small WinForms launcher (`launcher/`) provides a themed menu for starting the desktop app or the dev server + Engine Room dashboard:

```bash
dotnet build launcher/TheHighSeas.csproj -c Release
```

## API keys (optional)

| Service | What it adds | Where to get it |
|---------|-------------|-----------------|
| TMDB | Posters, ratings, metadata, trailers | [themoviedb.org API](https://www.themoviedb.org/settings/api) (free) |
| OpenSubtitles | Subtitle search + download | [opensubtitles.com consumers](https://www.opensubtitles.com/consumers) |

Both are entered in the setup wizard or the in-app Settings page and stored locally in `settings.json`. The desktop app uses Electron's user-data directory (normally `%APPDATA%/SeaFlix` on Windows), passed to the server through `SEAFLIX_USER_DATA`. Development/server mode defaults to `server/data/settings.json` unless `SEAFLIX_USER_DATA` is set. Without API keys the app still works with local data.

## Engine Room

The admin dashboard runs embedded at `/dashboard` or as its own window via `engine-room.bat`. It shows live stream counts and throughput, CPU/memory/GPU usage, and manages the compression queue, bandwidth limits, and scheduled library scans.

## Tech stack

React 18 + Vite + TypeScript · Express + TypeScript · Electron · FFmpeg · Vitest

## License

[MIT](LICENSE)
