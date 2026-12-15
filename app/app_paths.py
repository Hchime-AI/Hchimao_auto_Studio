"""Shared path resolution, safe model download, and Unicode image I/O helpers."""
import ipaddress
import os
import sys
import urllib.request
from urllib.parse import urlparse

import cv2
import numpy as np


def is_frozen():
    """Return True when running from a frozen executable (e.g. PyInstaller)."""
    return bool(getattr(sys, "frozen", False))


def get_app_root(module_file=None):
    """Return writable application root (executable dir when frozen, repo root otherwise)."""
    override = os.environ.get("HCHIMAO_HOME")
    if override:
        return os.path.abspath(override)
    if is_frozen():
        return os.path.dirname(os.path.abspath(sys.executable))
    base = os.path.dirname(os.path.abspath(module_file or __file__))
    return os.path.dirname(base)


def get_bundle_root(module_file=None):
    """Return read-only bundled resource root (_MEIPASS when frozen, else app root)."""
    if is_frozen() and hasattr(sys, "_MEIPASS"):
        return os.path.abspath(sys._MEIPASS)
    return get_app_root(module_file)


def host_allowed(url):
    """Allow only http/https URLs whose host is not loopback/private/reserved."""
    try:
        p = urlparse(url)
        if p.scheme not in ("http", "https") or not p.hostname:
            return False
        host = p.hostname.strip("[]").lower()
        if host == "localhost" or host.endswith(".localhost"):
            return False
        try:
            ip = ipaddress.ip_address(host)
            if (ip.is_private or ip.is_loopback or ip.is_link_local
                    or ip.is_reserved or ip.is_multicast or ip.is_unspecified):
                return False
        except ValueError:
            pass
        return True
    except Exception:
        return False


def download_with_fallback(sources, dest, label="model", timeout=30):
    """Download from the first working URL in sources into dest atomically."""
    dest_dir = os.path.dirname(os.path.abspath(dest))
    if dest_dir:
        os.makedirs(dest_dir, exist_ok=True)
    part = dest + ".part"
    last_err = None
    for src in sources:
        if not host_allowed(src):
            continue
        try:
            req = urllib.request.Request(
                src, headers={"User-Agent": "HchimaoStudio/2.0"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                total = int(resp.headers.get("Content-Length") or 0)
                done = 0
                next_report = 10 * 1024 * 1024
                with open(part, "wb") as fh:
                    while True:
                        chunk = resp.read(256 * 1024)
                        if not chunk:
                            break
                        fh.write(chunk)
                        done += len(chunk)
                        if total > 0 and done >= next_report:
                            pct = min(99, int(done * 100 / total))
                            print(f"  下载 {label}: {pct}% ({done // (1024 * 1024)}MB)")
                            next_report += 10 * 1024 * 1024
            os.replace(part, dest)
            return src
        except Exception as exc:
            last_err = exc
            try:
                if os.path.exists(part):
                    os.remove(part)
            except OSError:
                pass
    raise RuntimeError(f"{label} download failed: {last_err}")


def imread_unicode(path, flags=cv2.IMREAD_COLOR):
    """Read an image from any Unicode path on Windows without OpenCV ASCII limits."""
    try:
        buf = np.fromfile(path, dtype=np.uint8)
        if buf.size == 0:
            return None
        return cv2.imdecode(buf, flags)
    except Exception:
        return None


def imwrite_unicode(path, img, params=None):
    """Write an image to any Unicode path on Windows."""
    ext = os.path.splitext(path)[1] or ".png"
    ok, buf = cv2.imencode(ext, img, list(params or []))
    if not ok:
        return False
    try:
        with open(path, "wb") as fh:
            fh.write(buf.tobytes())
        return True
    except OSError:
        return False
