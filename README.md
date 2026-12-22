# Story Bible App

A cross-platform, 100% portable desktop worldbuilding, timeline, continuity, and multi-format export application built with **Rust + Tauri v2 + React + TypeScript + Tailwind CSS v4**.

## Key Features
- **Strictly Portable:** Keeps all app data, WebView profiles, templates, and projects beside the executable (`data/`, `projects/`) on both Linux (AppImage) and Windows (standalone `.exe` with optional `bundle-webview2` support). Zero writes to `~/.local`, `~/.cache`, `%AppData%`, or the Windows Registry.
- **Markdown + JSON Storage:** One folder per project with LF (`\n`) line endings and forward-slash (`/`) relative paths (`project.json`, `calendars.json`, `links.json`, `export_presets.json`, `templates/`, `entries/<category>/<id>.md`, `assets/`).
- **Rich Entry Editor:** Built-in (`Characters`, `Events`, `Places`, `Factions`, `Items`, `Lore`, `Plot Arcs`) and custom categories, Character Tiers (`Main`, `Secondary`, `Peripheral`), flexible key-value custom fields, media gallery with on-the-fly `.tiff` preview decoding and audio/video playback, plus typed bidirectional links and automatic backlinks.
- **Timeline, Calendars & Opt-In Continuity:** Real-world Gregorian (BCE/CE) and custom fictional calendars with eras, months, and custom time units; structured + fuzzy dates; manual time-elapsed intervals; and opt-in character age calculation with soft continuity warnings.
- **Pure-Rust Multi-Format Export Engine:** Export via customizable Tera templates and reusable presets to **Markdown (`.md`)**, **Word (`.docx` with embedded images)**, **Excel (`.xlsx` multi-tab workbook & flat filterable table)**, and **PDF (`.pdf`)** / print-ready HTML.

## Development
```bash
npm install
npm run build
cd src-tauri && cargo test
npm run tauri dev
```

## Portable Linux AppImage Build
```bash
APPIMAGE_EXTRACT_AND_RUN=1 npm run tauri build -- --bundles appimage
```
