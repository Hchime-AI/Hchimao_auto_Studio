# Contributing to Hchimao Studio

Thank you for helping improve **Hchimao Studio**!

## Development Setup

1. Clone the repository and create a Python 3.11 virtual environment:
   ```powershell
   powershell -ExecutionPolicy Bypass -File setup.ps1
   ```
2. Read [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for architecture, HTTP routes, and frontend conventions.

## Verification Checklist

Before opening a pull request, please run:

```powershell
# 1. Python & JS syntax + lightweight unit tests (no model weights required)
python -m unittest discover -s tests -v

# 2. Full end-to-end self-test (requires models/640m.onnx)
python app\selftest.py
```

If you change `app/webui.py`, also extract `<script>...</script>` and run `node --check`.

## License Agreement

By contributing to this repository, you agree that your contributions will be licensed under **AGPL-3.0-or-later** (see [LICENSE](LICENSE) and [THIRD_PARTY.md](THIRD_PARTY.md)).
