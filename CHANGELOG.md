# Changelog

All notable changes to **Hchimao Studio** are documented in this file.

## [2.0.0] - 2026-12-15

### Added
- **Windows Executable Packaging (`HchimaoStudio.exe`)**: Added `build_exe.ps1` and `tools/make_icon.py` to package the full application (including bundled `imageio-ffmpeg` and `onnxruntime` runtime) via PyInstaller with PE version metadata and custom app icon.
- **Standalone Launcher Ergonomics**: When running as `.exe` (or with `--open`), automatically probes free ports (`8090+`), binds cleanly, and opens the browser automatically (`--no-browser` and `--strict-port` supported).
- **Runtime Health Endpoint & Settings Integration**: Added `GET /api/health` and integrated live **Runtime Status** (`V2.0.0`, `EXE`/`PY`, model, FFmpeg) plus **LAN Access Toggle** directly into the Settings popup (`#setPop`), with 6-language translations.
- **Shared Path & Unicode I/O Module (`app/app_paths.py`)**: Unified `APP_ROOT` resolution across frozen `.exe` and source runs (with `HCHIMAO_HOME` override), atomic downloads with timeout & `.part` cleanup, and Unicode-safe OpenCV image I/O.
- **OSS Maintenance Infrastructure**: Added CI workflow (`.github/workflows/ci.yml`), lightweight unit tests (`tests/test_core.py`), `CONTRIBUTING.md`, `SECURITY.md`, and GitHub issue templates.

### Fixed
- **LAN Switch Restart in `.exe` Mode**: Replaced `os.execv(..., [__file__, ...])` with clean server socket shutdown + `subprocess.Popen` so LAN mode toggling works reliably on Windows and inside frozen `.exe` builds.
- **Windows Chinese/Unicode Path Support in CLI**: Fixed `app/auto_censor.py` failing on non-ASCII file paths by switching `cv2.imread`/`cv2.imwrite` to Unicode-safe helpers.
- **File Handle & Path Hardening**: Replaced unclosed `open(...)` calls in `webui.py`, capped JSON request body sizes, switched password hash checks to `hmac.compare_digest`, added `commonpath` validation in `_ws_restore`, and fixed `scale` variable shadowing in `censor_core.censor_regions`.
- **Cleaner Inference Post-Processing**: Consolidated duplicate YOLO prediction parsing and NMS code in `censor_core.py` and removed unused variables in `yolo_world.py`.
- **Process Cleanup Script**: Updated `tools/cleanup.ps1` to also detect and clean up `HchimaoStudio.exe` instances.

## [1.5.0] - 2026-11-26

### Added
- Baseline open-source release with local WebUI, workspace batching, AI censor (`NudeNet` + `YOLO-World`), manual brush editor, layered watermarks, cover generator, drag-and-drop sorting/renaming, GIF/video frame processing, local auth, and 6-language UI.
