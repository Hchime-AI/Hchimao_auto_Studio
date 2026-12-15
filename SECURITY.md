# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| 2.0.x | Yes |
| < 2.0 | Please upgrade to 2.0.x |

## Security Model

- Hchimao Studio processes all images, GIFs, and videos locally on your machine.
- Outbound network requests are restricted to hardcoded HTTPS model download hosts (`github.com`, `hf-mirror.com`, `huggingface.co`) validated through `app_paths.host_allowed()` against SSRF.
- Local authentication stores salted PBKDF2-HMAC-SHA256 password hashes (`120,000` iterations) and compares digests in constant time.
- Workspace file paths and restore manifests are validated with `os.path.commonpath` to prevent directory traversal.
- By default, the server binds only to `127.0.0.1`. Enabling `--lan` binds `0.0.0.0` on your local network — only enable this on trusted networks.

## Reporting a Vulnerability

If you discover a security issue, please open a private security advisory on GitHub or contact the maintainer (`pcbro379@gmail.com`) with reproduction details before public disclosure.
