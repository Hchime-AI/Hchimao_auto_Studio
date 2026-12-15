# Hchimao Studio V3.0.0

[![CI](https://github.com/Hchime-AI/Hchimao_auto_Studio/actions/workflows/ci.yml/badge.svg)](https://github.com/Hchime-AI/Hchimao_auto_Studio/actions/workflows/ci.yml)
[![License: AGPL v3+](https://img.shields.io/badge/License-AGPL%20v3%2B-blue.svg)](LICENSE)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-3776ab.svg)](https://www.python.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078d4.svg)](#quick-start)

A local workbench for automatic image and video censoring, prompt-guided Vision detection (local ONNX or external Vision APIs), manual canvas editing, batch watermarking, cover composition, and file ordering. Runs as a standalone Windows desktop app (`HchimaoStudio.exe` via `pywebview`) or a Python local server (`http://127.0.0.1:port`).

**Author**: Hchime-AI · **Version**: V3.0.0 · **License**: AGPL-3.0-or-later ([LICENSE](LICENSE))

---

> ### Initial Registration Code: `Hchime-ai`
>
> Local account registration uses a fixed registration code (`Hchime-ai`). Enter `Hchime-ai` in the Invite Code field when creating a local account on first launch.

---

## Screenshots

| File Manager (Native Picker & Quick Roots) | AI Edit (Local ONNX + Prompt Censoring) |
|---|---|
| ![Files Panel](docs/screenshots/01-files.png) | ![AI Edit Local & Prompt](docs/screenshots/02-ai-edit.png) |

| AI Edit (Vision API Presets & Coord Mapping) | Manual Editor (Brush & Touch-up) |
|---|---|
| ![Vision API Adapters](docs/screenshots/03-vision-api.png) | ![Manual Brush Editor](docs/screenshots/04-manual-editor.png) |

| Batch Watermark (Multi-Layer Workbench) | Order Tool (Reorder, _01 Rename & Batch) |
|---|---|
| ![Batch Watermark](docs/screenshots/05-watermark.png) | ![Order & Rename](docs/screenshots/06-order.png) |

---

## Features

### 1. File Manager
Browse local storage without typing paths manually:
- **Native OS Pickers**: One-click **Pick folder** and **Pick & import images** buttons directly via native Windows dialogs.
- **Quick Locations**: Instant shortcuts for Desktop, Pictures, Downloads, and local drive letters (`C:`, `D:`, `E:`, ...), alongside manual path input, `Up`, and `Refresh`.
- Importing copies selected images into `cache/mirror/` while leaving your originals untouched.

### 2. Workspace
Imported files live inside timestamped batch folders under `cache/mirror/`:
- Toggle folders on/off to feed AI Edit, Manual Edit, Watermark, Cover, and Order views.
- Rename or clear workspace copies without affecting source files.
- Export results as ZIP (`Export censored` or `Export all edits`), preserving order when sorted.

### 3. AI Edit (Local ONNX + Prompt + Vision APIs)
Flexible detection engine switcher inside AI Edit:
- **Recommended Local Models**:
  - `NudeNet + YOLO-World (Hybrid)`: combines checked NSFW body categories with arbitrary targets from the Prompt box.
  - `NudeNet 640m`: 18-class offline CPU ONNX detector.
  - `YOLO-World v2-s`: open-vocabulary prompt detector with 1-click download (`Download YOLO-World`).
  - `Custom Local ONNX`: import your own `.onnx` detector (`Import .onnx`) and run immediately.
- **Vision API Presets**: Built-in adapters for **OpenAI (`gpt-4o-mini` / `gpt-4o`)**, **Qwen-VL (DashScope)**, **Google Gemini Vision**, **Ollama Local Vision**, **OpenRouter**, and any **Custom OpenAI-Compatible** `/v1/chat/completions` endpoint, with coordinate normalization (`0..1000`, `0..1`, `pixels`) and live **Test API** verification.
- **Prompt Region Censoring**: Type natural tags/prompts (bilingual CN/EN supported, e.g. `face, watermark, tattoo, license plate, 二维码`) or click quick-tag chips to decide which regions get censored.
- **Styles & Media**: Mosaic, Gaussian blur, solid fill, or image stamp; strength, margin, confidence threshold, resolution (`320/640/960/1280`), plus CLI/API support for GIF & video via `ffmpeg`.

### 4. Manual Editor
Clean canvas brush editor:
- Solid color, grid-aligned mosaic, feathered Gaussian blur, image stamp, and eraser (erases manual strokes only).
- Per-image undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z`) and instant thumbnail preview updates.

### 5. Batch Watermark
- Corner Snap, Free Drag, Diagonal Tile, Scrolling Marquee, and Bouncing templates.
- Commit multiple independent watermark layers per image, edit or delete individual layers, and export marked images cleanly.

### 6. Cover Tool
- Overlay styled titles, subtitles, color filters, and custom platform badges, saving a copy (`<name>_cover.png`) while keeping the edited workspace image intact.

### 7. Order & Batch Rename
- Drag-and-drop cards (or multi-selected groups) and use Top / Up / Down / Bottom controls.
- Double-click any card filename to rename inline, batch-rename sequentially (`Prefix + Index`), or apply `_01, _02...` order naming cleanly on disk.
- Soft-delete to `cache/trash/` with undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z`).

---

## Project Structure

```text
.
├── Hchimao Studio.exe       Native desktop launcher (pywebview)
├── Hchimao Studio web.exe   Web browser launcher
├── app/
│   ├── webui.py             CLI entry point & compatibility façade
│   ├── web_launcher.py      Web browser launcher entry point
│   ├── server.py            HTTP router and API handlers
│   ├── auth.py              Local PBKDF2-HMAC-SHA256 auth & session store
│   ├── workspace.py         Mirror workspace, sorting, renaming, trash, thumbnails
│   ├── vision_api.py        Local/API model catalog, prompt normalization & bbox parser
│   ├── native_dialogs.py    Native OS file/folder pickers & quick roots
│   ├── media_jobs.py        Background GIF/video censoring jobs & stamp assets
│   ├── desktop.py           Native pywebview window launcher with browser fallback
│   ├── censor_core.py       ONNX detection and four censoring renderers
│   ├── yolo_world.py        YOLO-World open-vocabulary ONNX detector
│   ├── media_core.py        GIF and video frame processing
│   ├── auto_censor.py       CLI entry point
│   ├── app_paths.py         Path resolution (source vs. EXE), downloads, Unicode I/O
│   └── static/              Frontend UI (index.html, css/style.css, js/*.js)
├── tests/                   Unit tests (syntax, core, auth, workspace, vision API)
├── models/                  ONNX weights (downloaded locally or imported via UI)
├── cache/                   Runtime data (workspace copies, thumbnails, auth, vision config)
├── tools/                   cleanup.ps1, make_icon.py
├── docs/                    Developer notes
├── build_exe.ps1            Builds both Windows EXEs sharing _internal/
├── CHANGELOG.md
└── README.md
```

---

## Quick Start

### Option A: Windows Executables

Run either executable directly from the project folder (or extract the release ZIP):
- **`Hchimao Studio.exe`**: Opens the integrated desktop window (`pywebview`).
- **`Hchimao Studio web.exe`**: Starts the local HTTP server and opens the UI in your default web browser.
- Stores `models/` and `cache/` right alongside the executables (or at `HCHIMAO_HOME` if set).

To rebuild both executables locally:

```powershell
powershell -ExecutionPolicy Bypass -File build_exe.ps1
```

### Option B: Run from Source

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
.venv\Scripts\python.exe app\webui.py 8090 --open
# Desktop window mode:
.venv\Scripts\python.exe app\webui.py 8090 --desktop
# Allow LAN access:
.venv\Scripts\python.exe app\webui.py 8090 --lan
```

### CLI Usage

```powershell
python app\auto_censor.py image.jpg --mode mosaic --strength 35 --margin 15
python app\auto_censor.py a.jpg --world "face,tattoo,watermark"
python app\auto_censor.py --list-classes
```

---

## Testing

```powershell
# Unit tests (no weights required)
python -m unittest discover -s tests -v

# Full end-to-end self-test (requires models/640m.onnx)
python app\selftest.py
```

---

## License & Attribution

- **Main application**: Hchimao Studio V3.0.0 by **Hchime-AI**, licensed under **AGPL-3.0-or-later** ([LICENSE](LICENSE)).
- **Third-party libraries**: ONNX Runtime, OpenCV, Pillow, NumPy, tokenizers, imageio-ffmpeg, pywebview. See [THIRD_PARTY.md](THIRD_PARTY.md).
- **Detection models**: Uses [NudeNet](https://github.com/notAI-tech/NudeNet) and optional [YOLO-World](https://github.com/AILab-CVC/YOLO-World) ONNX weights locally.
