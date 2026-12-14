# GamiMediaHarvester

Download videos and GIFs straight from **Twitter/X**, **Reddit**, and **Instagram** using a Go + Connect RPC backend powered by `yt-dlp` and `ffmpeg`, paired with a Chrome Manifest V3 extension.

## Features (v1)

- **One-click in-page buttons** injected directly onto Twitter/X, Reddit (new & old), and Instagram video/GIF posts.
- **True GIF downloads**: When media is marked as a GIF on the site (e.g., Twitter/X `tweet_video` GIF badge, Reddit GIFs), it is converted into a palette-optimized `.gif` via `ffmpeg` instead of saving an `.mp4`. Hold **Shift** while clicking any Save button to force GIF conversion on any video.
- **Server-side caching + instant local download**: Media is cached on the server (`DATA_DIR/cache` indexed in SQLite WAL `DATA_DIR/state/database.db`) and streamed straight to your browser's Downloads folder. Repeat downloads return immediately from cache.
- **Cookie support for auth-gated posts**: Configure `COOKIES_FROM_BROWSER` (e.g. `chrome`, `edge`, `firefox`) or `COOKIES_FILE` (`cookies.txt`) for Instagram and login-gated posts.
- **Ready for future Android Share Sheet app**: Clean Protobuf / Connect RPC API (`proto/harvester/v1/harvester.proto`) + `GET /files/{id}` streaming endpoint with optional Bearer `API_KEY` protection.

## Tech Stack

- **Backend**: Go, [Connect RPC](https://connectrpc.com/), Protobuf (`buf`), `log/slog` + `tint`, `caarlos0/env/v11`, `rs/cors`, SQLite (`modernc.org/sqlite`, WAL mode)
- **Media Engine**: `yt-dlp` + `ffmpeg`
- **Extension**: Chrome / Chromium Manifest V3 (TypeScript + `esbuild` + `pnpm`)
- **Deployment**: Multi-stage `Dockerfile`

## Project Layout

```text
├── proto/harvester/v1/harvester.proto   # Protobuf API definitions
├── buf.yaml / buf.gen.yaml              # Buf lint & Connect Go codegen
├── backend/                             # Go server (Connect RPC, SQLite cache, yt-dlp/ffmpeg)
├── extension/                           # Chrome Manifest V3 extension
├── Dockerfile                           # Multi-stage Docker image with yt-dlp & ffmpeg
└── run.ps1                              # Local Windows runner script
```

## Quick Start

### 1. Run the Go backend

Prerequisites: `go`, `yt-dlp`, and `ffmpeg` on your `PATH`.

```powershell
# PowerShell
.\run.ps1
```

Or run directly:

```sh
cd backend
go run .
```

#### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `SERVER_ADDR` | `127.0.0.1:8080` | HTTP listen address (use `0.0.0.0:8080` for LAN/Docker) |
| `DATA_DIR` | `./data` | Root directory for `state/` (SQLite), `logs/`, and `cache/` |
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARN`, or `ERROR` |
| `API_KEY` | *(empty)* | Optional Bearer token required on RPC & `/files/{id}` endpoints |
| `COOKIES_FROM_BROWSER` | *(empty)* | Browser name for `yt-dlp --cookies-from-browser` (e.g. `chrome`, `edge`, `firefox`) |
| `COOKIES_FILE` | *(empty)* | Path to Netscape `cookies.txt` for `yt-dlp --cookies` |
| `GIF_FPS` | `15` | Target frame rate for GIF conversion |
| `GIF_MAX_WIDTH` | `720` | Max pixel width for GIF conversion (aspect ratio preserved) |
| `CACHE_MAX_MB` | `1024` | Max server disk cache size in MB (`0` disables LRU size eviction) |
| `CACHE_TTL_HOURS` | `168` | Cache entry TTL in hours (`0` disables TTL eviction) |
| `ALLOWED_ORIGINS` | `*` | Comma-separated CORS origins |

### 2. Build & Load the Chrome Extension

```sh
cd extension
pnpm install
pnpm build
```

1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension/` folder.
4. Click the **GamiMediaHarvester** toolbar icon to verify the server is **Online** (green badge) and customize your server URL, API key, or Downloads subfolder.

### 3. Docker Compose (optional)

```sh
docker compose up --build
```

## Development

```sh
# Regenerate Connect RPC Go stubs from proto/
buf generate --template buf.gen.yaml

# Run backend tests
cd backend
go test ./...
```
