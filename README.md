# Hchimao Studio V2.0.0

[![CI](https://github.com/Hchime-AI/Hchimao_auto_Studio/actions/workflows/ci.yml/badge.svg)](https://github.com/Hchime-AI/Hchimao_auto_Studio/actions/workflows/ci.yml)
[![License: AGPL v3+](https://img.shields.io/badge/License-AGPL%20v3%2B-blue.svg)](LICENSE)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-3776ab.svg)](https://www.python.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078d4.svg)](#quick-start)

A local workbench for automatic image and video censoring, manual touch-up, batch watermarking, cover creation, and file sorting. It runs as a standalone Windows `.exe` or a Python local web service (`http://127.0.0.1:port`). All detection and rendering happen on your machine; network access is only used to download model weights on first run if they are not already on disk.

**Author**: Hchime-AI · **Version**: V2.0.0 · **License**: AGPL-3.0-or-later ([LICENSE](LICENSE))

---

> ### Initial Registration Code: `Hchime-ai`
>
> Local account registration uses a fixed registration code (`Hchime-ai`). Enter `Hchime-ai` in the Registration Code field when creating a local account on first launch.

---

## Features

### 1. File Browser
Browse any local folder path with folder and image thumbnails:
- Click folders to navigate or `Up` to go to the parent directory.
- Select individual images (supports Shift-range selection and Select All) or import the whole folder.
- Importing copies selected files into `cache/mirror/` and leaves your original files untouched.

### 2. Workspace
Imported files are organized into timestamped batch folders under `cache/mirror/`:
- Check folders to include them in the AI Edit, Manual Edit, Watermark, Cover, and Sort views.
- Rename or clear workspace copies without affecting source files.
- Export as ZIP (`Export censored`, `Export all edits`, or `Export sorted package`), defaulting to the workspace name.
- If the workspace has been sorted, exported files are flattened into a single numbered sequence; otherwise batch subfolders are preserved.

### 3. AI Censor (Batch)
Runs `NudeNet` (`640m.onnx`, CPU inference via ONNX Runtime) with 18 selectable classes, plus optional `YOLO-World` open-vocabulary detection for custom English keywords:
- **Modes**: Mosaic, Gaussian blur, solid color fill, or image stamp (scaled to cover each box).
- **Controls**: Strength, box margin expansion, confidence threshold, and inference resolution (`320 / 640 / 960 / 1280`).
- **GIF & Video**: Frame-by-frame censoring with periodic detection reuse and `ffmpeg` encoding (via bundled `imageio-ffmpeg` when available).

### 4. Manual Editor
Canvas brush editor for patching missed areas or censoring manually:
- **Brushes**: Solid color, grid-aligned mosaic, feathered Gaussian blur, local image sticker, and eraser (erases manual strokes only without touching the AI layer).
- Per-image stroke history with undo/redo.

### 5. Batch Watermark
Shares the active workspace selection with the censoring tools:
- **Templates**: Corner preset, draggable single corner, diagonal tile, scrolling, and bouncing preview.
- Font family, color, and opacity carry across templates.
- Watermarks are committed as layers: applying adds a layer without overwriting previously committed layers, and individual layers can be edited or deleted from the sidebar list.

### 6. Cover Tool
Create a copy (`<name>_cover` / `<name>_封面.png`) with cover overlays while keeping the edited workspace image intact:
- Title and subtitle with quick preset labels, alignment, size, and background dimming gradient.
- Color filters (none, warm, cool, mono, vivid, film, soft blur) and optional platform badges.

### 7. Sort & Rename
Available in the `All` grid view:
- Drag-and-drop single or multi-selected cards, or use Top / Up / Down / Bottom controls.
- Confirming sort renames files on disk in sequence (`name_01.png`, `name_02.png`, ...).
- Double-click a card filename to rename inline, batch-rename with prefix/start/padding, or soft-delete to `cache/trash/` with undo/redo.

---

## Accounts & Languages

- **Local accounts**: Stored locally in `cache/auth/users.json` using salted `PBKDF2-HMAC-SHA256` hashes (120,000 iterations).
- **UI languages**: Supports Simplified Chinese, Traditional Chinese, Japanese, English, Korean, and Russian via `Settings` in the bottom-left corner.
- **Settings popup**: Shows runtime status (`V2.0.0`, `EXE`/`PY`, loaded model, FFmpeg availability) and includes a one-click LAN access toggle.

---

## Project Structure

```text
.
├── app/
│   ├── webui.py          HTTP server and single-file WebUI
│   ├── censor_core.py    ONNX detection and four censoring renderers
│   ├── yolo_world.py     Optional YOLO-World open-vocabulary detector
│   ├── media_core.py     GIF and video frame processing
│   ├── auto_censor.py    CLI entry point
│   ├── app_paths.py      Path resolution (source vs. EXE), downloads, Unicode I/O
│   ├── check_deps.py     Environment and dependency checker
│   └── selftest.py       End-to-end self-test suite
├── tests/                Lightweight unit tests for CI (no weights required)
├── models/               ONNX weights (not committed; downloaded on first run)
├── cache/                Runtime data (workspace copies, thumbnails, exports, auth)
├── tools/                start.ps1, cleanup.ps1, make_icon.py
├── docs/                 Developer notes and licensing docs
├── build_exe.ps1         PyInstaller build script for Windows .exe
├── 启动打码工作台.bat     Windows source launcher
├── 清理所有实例(管理员).bat
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
├── THIRD_PARTY.md
└── README.md
```

---

## Requirements

- **OS**: Windows 10 / 11 (CPU inference; no GPU required)
- **Python (source mode)**: Python 3.9+ (tested with 3.11)
- **Packages**: `numpy`, `opencv-python`, `onnxruntime`, `Pillow`, `imageio-ffmpeg`, `tokenizers` (optional, for YOLO-World)

### Model Weights

`640m.onnx` (~99 MB) is not stored in git. On first run, the app downloads it automatically to `models/640m.onnx` from:
- Official NudeNet Release: `https://github.com/notAI-tech/NudeNet/releases/download/v3.4-weights/640m.onnx`
- Mirror: `https://hf-mirror.com/zhangsongbo365/nudenet_onnx/resolve/main/640m.onnx`

You can also download `640m.onnx` manually and place it in `models/`.

---

## Quick Start

### Option A: Windows Executable (`.exe`)

Download `HchimaoStudio-V2.0.0-win64.zip` from [Releases](https://github.com/Hchime-AI/Hchimao_auto_Studio/releases), extract it, and run `HchimaoStudio.exe`:
- Automatically picks an open port starting at `8090` and opens your browser.
- Stores `models/` and `cache/` next to `HchimaoStudio.exe` (or at `HCHIMAO_HOME` if set).

To build the executable locally:

```powershell
powershell -ExecutionPolicy Bypass -File build_exe.ps1
# Optional: bundle models\640m.onnx and create a release zip
powershell -ExecutionPolicy Bypass -File build_exe.ps1 -BundleModel -ZipRelease
```

### Option B: Run from Source

Double-click `启动打码工作台.bat`, or run manually:

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1
.venv\Scripts\python.exe app\webui.py 8090 --open
# Allow LAN access:
.venv\Scripts\python.exe app\webui.py 8090 --lan
```

### CLI Usage

```powershell
python app\auto_censor.py image.jpg --mode mosaic --strength 35 --margin 15
python app\auto_censor.py a.jpg b.png --mode solid --color ff0000
python app\auto_censor.py a.jpg --mode img --stamp stamp.png
python app\auto_censor.py a.jpg --world "gun,face"
python app\auto_censor.py --list-classes
```

---

## Testing

```powershell
# Unit tests (no model weights required)
python -m unittest discover -s tests -v

# Full end-to-end self-test (60 checks; requires models/640m.onnx)
python app\selftest.py
```

---

## Troubleshooting

| Symptom | What to Check |
|---|---|
| Page does not open | Port may be occupied; run `清理所有实例(管理员).bat` or pass a port number |
| Changes not visible after update | Hard-refresh in browser (`Ctrl+F5`) |
| Detection has no effect | Verify `models\640m.onnx` exists and dependencies are installed |
| Manual strokes missing in export | Use `Export all edits` rather than downloading only the raw view |
| `DLL load failed` | Reinstall `onnxruntime` / `opencv-python` matching your Python version |

---

## License & Attribution

- **Main application**: Hchimao Studio V2.0.0 by **Hchime-AI**, licensed under **AGPL-3.0-or-later** ([LICENSE](LICENSE)).
- **Third-party libraries**: ONNX Runtime (MIT), OpenCV (Apache-2.0), Pillow (HPND), NumPy (BSD-3-Clause), tokenizers (Apache-2.0), imageio-ffmpeg (BSD-2-Clause). See [THIRD_PARTY.md](THIRD_PARTY.md).
- **Detection model**: Uses [NudeNet](https://github.com/notAI-tech/NudeNet) ONNX weights (AGPL-3.0) for local inference without modifying the model architecture.
