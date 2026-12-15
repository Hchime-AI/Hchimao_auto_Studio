"""Modular HTTP request handler, API routing, and server bootstrap for Hchimao Studio."""
import argparse
import base64
import json
import mimetypes
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlparse

import cv2
import numpy as np

from app_paths import get_app_root, get_bundle_root, is_frozen
from auth import (
    AUTH_LOCK,
    REG_CODE,
    SESSION_TTL,
    auth_find,
    auth_pub,
    auth_save,
    auth_user_by_token,
    auth_users,
    pwd_hash,
    pwd_ok,
    sess_drop,
    sess_new,
)
from censor_core import (
    ALLOWED_RESOLUTIONS,
    DEFAULT_CLASSES,
    LABELS,
    Detector,
    build_cfg,
    censor_regions,
    ensure_model,
)
from desktop import launch_ui
from media_core import _find_ffmpeg
from media_jobs import (
    ASSET_KEEP,
    ASSET_LIMIT,
    ASSETS,
    MEDIA,
    MEDIA_LIMIT,
    MEDIA_LOCK,
    MEDIA_MIME,
    media_snapshot,
    media_worker,
    resolve_stamp,
)
from native_dialogs import list_quick_roots, pick_local_path
from vision_api import (
    detect_by_engine,
    get_catalog,
    import_custom_onnx,
    load_vision_config,
    prepare_local_world,
    public_vision_config,
    save_vision_config,
    test_vision_api,
    yolo_world_ready,
)
from workspace import (
    IMG_EXTS,
    WS_LOCK,
    img_size,
    list_dir,
    mirror_files,
    thumb,
    ws_delete_files,
    ws_dirs,
    ws_items,
    ws_name_ok,
    ws_read,
    ws_rename_files,
    ws_restore,
    ws_safe_rel,
    ws_sort_rename,
    ws_stats,
    ws_write,
)

APP_NAME = "Hchimao Studio"
APP_VERSION = "3.0.0"

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

DETECTOR_ERROR = ""
try:
    ensure_model()
    detector = Detector()
except Exception as _det_exc:
    detector = None
    DETECTOR_ERROR = str(_det_exc)

HAS_FFMPEG = _find_ffmpeg() is not None
SERVER_REF = None
LAN_HOST = "0.0.0.0"
LOOPBACK_HOST = "127.0.0.1"
CURRENT_PORT = 8080
CURRENT_LAN = False

APP_DIR = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = get_app_root(__file__)
CACHE_DIR = os.path.join(APP_ROOT, "cache")
MIRROR_DIR = os.path.join(CACHE_DIR, "mirror")
THUMB_DIR = os.path.join(CACHE_DIR, "thumbs")
OUT_DIR = os.path.join(CACHE_DIR, "out")
AUTH_DIR = os.path.join(CACHE_DIR, "auth")
TRASH_DIR = os.path.join(CACHE_DIR, "trash")
USERS_PATH = os.path.join(AUTH_DIR, "users.json")
SESS_PATH = os.path.join(AUTH_DIR, "sessions.json")
WS_META = os.path.join(MIRROR_DIR, "workspace.json")
VISION_CFG_PATH = os.path.join(CACHE_DIR, "vision_config.json")

for _d in (CACHE_DIR, THUMB_DIR, OUT_DIR, MIRROR_DIR, AUTH_DIR, TRASH_DIR):
    try:
        os.makedirs(_d, exist_ok=True)
    except Exception:
        pass

OUT_FILES = {}
OUT_LOCK = threading.Lock()


def _static_dir():
    for cand in (
        os.path.join(APP_DIR, "static"),
        os.path.join(get_bundle_root(__file__), "app", "static"),
        os.path.join(get_bundle_root(__file__), "static"),
    ):
        if os.path.isdir(cand):
            return cand
    return os.path.join(APP_DIR, "static")


def _render_index_html():
    idx = os.path.join(_static_dir(), "index.html")
    with open(idx, "r", encoding="utf-8") as fh:
        html = fh.read()
    return (
        html.replace("__ALL_CLASSES__", json.dumps(LABELS))
        .replace("__DEFAULT_CLASSES__", json.dumps(DEFAULT_CLASSES))
        .replace("__HASFFMPEG__", "true" if HAS_FFMPEG else "false")
        .replace("__APP_VERSION__", APP_VERSION)
    )


def _detect_combined(img, cfg):
    """Compatibility helper delegating to unified local/API engine routing."""
    vcfg = load_vision_config(VISION_CFG_PATH)
    return detect_by_engine(img, cfg, detector, DETECTOR_ERROR, APP_ROOT, vcfg)


def _ws_read_cur():
    return ws_read(MIRROR_DIR, WS_META)


def _ws_write_cur(d):
    ws_write(WS_META, d)


def _lan_ips():
    """Return likely LAN IPv4 addresses sorted with private subnets first."""
    ips = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127."):
                ips.append(ip)
    except Exception:
        pass
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ips.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass

    def _rank(ip):
        if ip.startswith("192.168."):
            return 0
        if ip.startswith("10."):
            return 1
        if ip.startswith("172."):
            try:
                if 16 <= int(ip.split(".")[1]) <= 31:
                    return 2
            except Exception:
                pass
        return 3

    return sorted(set(ips), key=_rank)


def _restart_with_mode(mode, script_file=None):
    """Spawn replacement server in LAN or loopback mode and exit cleanly."""
    exe = sys.executable
    entry = script_file or os.path.join(APP_DIR, "webui.py")
    args = [exe] if is_frozen() else [exe, os.path.abspath(entry)]
    args.append(str(CURRENT_PORT))
    if mode == "lan":
        args.append("--lan")
    args.append("--no-browser")

    def _spawn_and_exit():
        time.sleep(0.15)
        if SERVER_REF is not None:
            try:
                SERVER_REF.shutdown()
                SERVER_REF.server_close()
            except Exception:
                pass
        popen_kw = {}
        if os.name == "nt" and is_frozen():
            popen_kw["creationflags"] = getattr(subprocess, "CREATE_NEW_CONSOLE", 0)
        subprocess.Popen(args, **popen_kw)
        os._exit(0)

    threading.Thread(target=_spawn_and_exit, daemon=True).start()


class Handler(BaseHTTPRequestHandler):
    """HTTP request handler serving static assets, workspace APIs, and censoring pipelines."""

    def _send(self, code, body, ctype, extra_headers=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        ck = getattr(self, "_extra_cookie", None)
        if ck:
            self.send_header("Set-Cookie", ck)
            self._extra_cookie = None
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json")

    def _body_json(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            if n <= 0 or n > 16 * 1024 * 1024:
                return {}
            raw = self.rfile.read(n)
            return json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            return {}

    def _token(self):
        c = self.headers.get("Cookie") or ""
        for part in c.split(";"):
            k, _, v = part.strip().partition("=")
            if k == "cb_token":
                return v
        return (self.headers.get("X-Auth-Token") or "").strip()

    def _authed_user(self):
        return auth_user_by_token(SESS_PATH, USERS_PATH, self._token())

    def _set_token(self, tok):
        self._extra_cookie = "cb_token=%s; Path=/; Max-Age=%d; SameSite=Lax" % (tok, SESSION_TTL)

    def _serve_static(self, rel_path):
        sdir = os.path.abspath(_static_dir())
        rel_clean = rel_path.lstrip("/").replace("/", os.sep)
        target = os.path.abspath(os.path.join(sdir, rel_clean))
        try:
            inside = os.path.commonpath([os.path.normcase(target), os.path.normcase(sdir)]) == os.path.normcase(sdir)
        except ValueError:
            inside = False
        if not inside or not os.path.isfile(target):
            self._send(404, b"not found", "text/plain")
            return
        ctype, _ = mimetypes.guess_type(target)
        if target.endswith(".js"):
            ctype = "application/javascript; charset=utf-8"
        elif target.endswith(".css"):
            ctype = "text/css; charset=utf-8"
        elif not ctype:
            ctype = "application/octet-stream"
        with open(target, "rb") as fh:
            self._send(200, fh.read(), ctype, extra_headers={"Cache-Control": "no-store, must-revalidate"})

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        q = parse_qs(parsed.query)

        if path.startswith("/static/"):
            self._serve_static(path[len("/static/"):])
            return
        if path in ("/", "/infer"):
            html = _render_index_html()
            self._send(200, html.encode("utf-8"), "text/html; charset=utf-8",
                       extra_headers={"Cache-Control": "no-store, must-revalidate"})
            return
        if path == "/api/auth/state":
            users = auth_users(USERS_PATH)["users"]
            u = self._authed_user()
            self._json(200, {"ok": True, "registered": bool(users), "authed": bool(u), "user": auth_pub(u) if u else None})
            return
        if not self._authed_user():
            self._json(401, {"error": "Unauthorized", "need": "auth"})
            return

        if path == "/api/fs/roots":
            self._json(200, {"roots": list_quick_roots()})
            return

        if path == "/api/vision/catalog":
            cfg = load_vision_config(VISION_CFG_PATH)
            cat = get_catalog(APP_ROOT)
            cat["config"] = public_vision_config(cfg)
            cat["classes"] = LABELS
            self._json(200, cat)
            return

        if path == "/api/wsbrowse":
            with WS_LOCK:
                ws = _ws_read_cur()
            root = os.path.abspath(ws["path"])
            target = os.path.abspath(q.get("path", [""])[0] or root)
            try:
                inside = os.path.commonpath([os.path.normcase(target), os.path.normcase(root)]) == os.path.normcase(root)
            except ValueError:
                inside = False
            if not inside:
                self._json(403, {"error": "Path outside workspace"})
                return
            try:
                if not os.path.isdir(target):
                    os.makedirs(target, exist_ok=True)
                j = list_dir(target)
            except Exception as e:
                self._json(404, {"error": str(e)})
                return
            rel = os.path.relpath(target, root).replace("\\", "/")
            j["root"] = root
            j["rel"] = "" if rel == "." else rel
            j["parent"] = "" if target == root else os.path.dirname(target)
            self._json(200, j)
            return

        if path == "/api/workspace":
            with WS_LOCK:
                ws = _ws_read_cur()
                n, size = ws_stats(ws)
                dirs = ws_dirs(ws)
            self._json(200, {
                "id": ws["id"],
                "name": ws.get("name") or "",
                "folder": os.path.basename(ws["path"]),
                "path": ws["path"],
                "count": n,
                "bytes": size,
                "dirs": dirs,
                "enabled": ws.get("enabled") or [],
                "order": ws.get("order") or [],
                "pkg": ws.get("pkg") or "",
                "sorted": bool(ws.get("sorted")),
            })
            return

        if path == "/api/wsfiles":
            raw = (q.get("dirs", [""])[0] or "").strip()
            names = [x for x in raw.split("|") if x.strip()] if raw else []
            with WS_LOCK:
                ws = _ws_read_cur()
                items = ws_items(ws, names)
            self._json(200, {"files": items, "count": len(items)})
            return

        if path.startswith("/asset/"):
            aid = path[len("/asset/"):]
            with MEDIA_LOCK:
                entry = ASSETS.get(aid)
            if entry is None:
                self._json(404, {"error": "Asset not found"})
                return
            ok, buf = cv2.imencode(".png", entry["img"])
            if not ok:
                self._json(500, {"error": "Encoding failed"})
                return
            self._send(200, buf.tobytes(), "image/png")
            return

        if path == "/video/status":
            jid = q.get("id", [""])[0] or ""
            with MEDIA_LOCK:
                job = MEDIA.get(jid)
                snap = media_snapshot(job) if job else None
            if snap is None:
                self._json(404, {"error": "Job not found"})
            else:
                snap["id"] = jid
                self._json(200, snap)
            return

        if path == "/video/result":
            jid = q.get("id", [""])[0] or ""
            with MEDIA_LOCK:
                job = MEDIA.get(jid)
                p = job.get("path") if job and job.get("st") == "done" else None
                ext = job.get("ext") if job else None
            if not p or not os.path.exists(p):
                self._json(404, {"error": "Result not found"})
                return
            mime = MEDIA_MIME.get(ext, "application/octet-stream")
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(os.path.getsize(p)))
            self.send_header("Content-Disposition", 'attachment; filename="censored.%s"' % ext)
            self.end_headers()
            with open(p, "rb") as fh:
                self.wfile.write(fh.read())
            return

        if path == "/api/fs":
            try:
                self._json(200, list_dir(q.get("path", [""])[0]))
            except FileNotFoundError as e:
                self._json(404, {"error": str(e)})
            except PermissionError as e:
                self._json(403, {"error": str(e)})
            except Exception as e:
                self._json(500, {"error": str(e)})
            return

        if path == "/api/thumb":
            try:
                w = max(80, min(1200, int(q.get("w", ["420"])[0])))
            except ValueError:
                w = 420
            try:
                data = thumb(THUMB_DIR, q.get("path", [""])[0], w)
            except Exception as e:
                self._json(404, {"error": str(e)})
                return
            self._send(200, data, "image/jpeg")
            return

        if path == "/api/file":
            fp = os.path.abspath(os.path.expanduser(q.get("path", [""])[0]))
            if not os.path.isfile(fp):
                self._json(404, {"error": "File not found"})
                return
            ext = os.path.splitext(fp)[1].lower()
            mime = {
                ".png": "image/png",
                ".webp": "image/webp",
                ".bmp": "image/bmp",
                ".gif": "image/gif",
                ".avif": "image/avif",
            }.get(ext, "image/jpeg")
            try:
                with open(fp, "rb") as fh:
                    data = fh.read()
            except OSError as e:
                self._json(500, {"error": str(e)})
                return
            self._send(200, data, mime)
            return

        if path == "/api/health":
            with WS_LOCK:
                ws = _ws_read_cur()
                n, size = ws_stats(ws)
            model_name = os.path.basename(getattr(detector, "model_path", "") or "") or "640m.onnx"
            self._json(200, {
                "ok": detector is not None,
                "app": APP_NAME,
                "version": APP_VERSION,
                "frozen": is_frozen(),
                "model_ready": detector is not None,
                "model_error": DETECTOR_ERROR,
                "model_name": model_name,
                "ffmpeg": HAS_FFMPEG,
                "yolo_world_ready": yolo_world_ready(),
                "lan": CURRENT_LAN,
                "port": CURRENT_PORT,
                "ips": _lan_ips() if CURRENT_LAN else [],
                "workspace_count": n,
                "workspace_bytes": size,
            })
            return

        if path == "/lan":
            self._json(200, {"lan": CURRENT_LAN, "port": CURRENT_PORT, "ips": _lan_ips()})
            return

        self._send(404, b"not found", "text/plain")

    def _cfg_from_query(self, q):
        cfg = build_cfg(
            mode=q.get("mode", ["mosaic"])[0],
            strength=q.get("strength", ["35"])[0],
            margin=q.get("margin", ["15"])[0],
            color=q.get("color", ["#000000"])[0],
            classes=(q.get("classes", [None])[0] or "").split(",") if "classes" in q else None,
            conf=q.get("conf", ["0.25"])[0],
            asset=q.get("asset", [None])[0],
            world_classes=q.get("world", [""])[0],
        )
        try:
            cfg["res"] = int(q.get("res", ["640"])[0])
        except ValueError:
            cfg["res"] = 640
        if cfg["res"] not in ALLOWED_RESOLUTIONS:
            cfg["res"] = 640
        cfg["fmt"] = q.get("fmt", ["jpg"])[0]
        if cfg["fmt"] not in ("jpg", "png"):
            cfg["fmt"] = "jpg"
        try:
            cfg["quality"] = max(40, min(100, int(q.get("quality", ["92"])[0])))
        except ValueError:
            cfg["quality"] = 92
        cfg["vfmt"] = q.get("vfmt", ["webm"])[0]
        if cfg["vfmt"] not in ("webm", "mp4"):
            cfg["vfmt"] = "webm"
        cfg["engine"] = (q.get("engine", ["local"])[0] or "local").strip().lower()
        cfg["local_model"] = (q.get("local_model", ["hybrid"])[0] or "hybrid").strip().lower()
        cfg["custom_model"] = (q.get("custom_model", [""])[0] or "").strip()
        cfg["prompt"] = (q.get("prompt", [q.get("world", [""])[0]])[0] or "").strip()
        return cfg

    def do_POST(self):
        parsed = urlparse(self.path)
        q = parse_qs(parsed.query)

        if not parsed.path.startswith("/api/auth/") and not self._authed_user():
            self._json(401, {"error": "Unauthorized", "need": "auth"})
            return

        if parsed.path == "/api/auth/register":
            b = self._body_json()
            name = (b.get("name") or "").strip()
            pwd = (b.get("pwd") or "").strip()
            code = (b.get("code") or "").strip()
            if len(name) < 2 or len(name) > 24:
                self._json(400, {"ok": False, "error": "Username must be 2-24 chars"})
                return
            if len(pwd) < 4:
                self._json(400, {"ok": False, "error": "Password must be at least 4 chars"})
                return
            if code != REG_CODE:
                self._json(400, {"ok": False, "error": "Invalid invite code"})
                return
            with AUTH_LOCK:
                j = auth_users(USERS_PATH)
                if any((u.get("name") or "").lower() == name.lower() for u in j["users"]):
                    self._json(400, {"ok": False, "error": "Username already taken"})
                    return
                u = {
                    "id": uuid.uuid4().hex[:12],
                    "name": name,
                    "pwd": pwd_hash(pwd),
                    "lang": b.get("lang") or "",
                    "created": time.time(),
                }
                j["users"].append(u)
                auth_save(USERS_PATH, j)
            tok = sess_new(SESS_PATH, u["id"])
            self._set_token(tok)
            self._json(200, {"ok": True, "token": tok, "user": auth_pub(u), "first": len(j["users"]) == 1})
            return

        if parsed.path == "/api/auth/login":
            b = self._body_json()
            u = auth_find(USERS_PATH, b.get("name") or "")
            if not u or not pwd_ok((b.get("pwd") or "").strip(), u.get("pwd")):
                self._json(400, {"ok": False, "error": "Invalid username or password"})
                return
            tok = sess_new(SESS_PATH, u["id"])
            self._set_token(tok)
            self._json(200, {"ok": True, "token": tok, "user": auth_pub(u)})
            return

        if parsed.path == "/api/auth/logout":
            sess_drop(SESS_PATH, self._token())
            self._extra_cookie = "cb_token=; Path=/; Max-Age=0; SameSite=Lax"
            self._json(200, {"ok": True})
            return

        if parsed.path == "/api/auth/lang":
            b = self._body_json()
            u = self._authed_user()
            if u:
                with AUTH_LOCK:
                    j = auth_users(USERS_PATH)
                    for x in j["users"]:
                        if x.get("id") == u.get("id"):
                            x["lang"] = (b.get("lang") or "")[:12]
                    auth_save(USERS_PATH, j)
            self._json(200, {"ok": True})
            return

        if parsed.path == "/api/auth/pwd":
            b = self._body_json()
            u = self._authed_user()
            if not u:
                self._json(401, {"ok": False, "error": "Unauthorized"})
                return
            if not pwd_ok((b.get("old") or "").strip(), u.get("pwd")):
                self._json(400, {"ok": False, "error": "Current password incorrect"})
                return
            new_pwd = (b.get("pwd") or "").strip()
            if len(new_pwd) < 4:
                self._json(400, {"ok": False, "error": "Password must be at least 4 chars"})
                return
            with AUTH_LOCK:
                j = auth_users(USERS_PATH)
                for x in j["users"]:
                    if x.get("id") == u.get("id"):
                        x["pwd"] = pwd_hash(new_pwd)
                auth_save(USERS_PATH, j)
            self._json(200, {"ok": True})
            return

        if parsed.path == "/api/fs/pick":
            b = self._body_json()
            kind = b.get("kind") or "dir"
            try:
                res = pick_local_path(kind=kind, initial_dir=b.get("initial_dir"))
                self._json(200, res)
            except Exception as e:
                self._json(400, {"ok": False, "error": str(e)})
            return

        if parsed.path == "/api/vision/config":
            b = self._body_json()
            try:
                saved = save_vision_config(VISION_CFG_PATH, b)
                self._json(200, {"ok": True, "config": public_vision_config(saved)})
            except Exception as e:
                self._json(400, {"ok": False, "error": str(e)})
            return

        if parsed.path == "/api/vision/prepare":
            b = self._body_json()
            kind = (b.get("kind") or "yolo_world").strip()
            try:
                if kind == "yolo_world":
                    prepare_local_world()
                    cat = get_catalog(APP_ROOT)
                    self._json(200, {"ok": True, "catalog": cat})
                    return
                if kind == "import_onnx":
                    src_path = (b.get("path") or "").strip()
                    if not src_path:
                        picked = pick_local_path(kind="onnx")
                        if picked.get("cancelled"):
                            self._json(200, {"ok": True, "cancelled": True, "catalog": get_catalog(APP_ROOT)})
                            return
                        src_path = picked.get("path") or ""
                    info = import_custom_onnx(APP_ROOT, src_path)
                    save_vision_config(VISION_CFG_PATH, {"engine": "local", "local_model": "custom_onnx", "custom_model": info["name"]})
                    cat = get_catalog(APP_ROOT)
                    cat["imported"] = info
                    self._json(200, {"ok": True, "imported": info, "catalog": cat})
                    return
                self._json(400, {"ok": False, "error": "Unsupported prepare kind"})
            except Exception as e:
                self._json(400, {"ok": False, "error": str(e)})
            return

        if parsed.path == "/api/vision/test":
            b = self._body_json()
            try:
                vcfg = save_vision_config(VISION_CFG_PATH, b) if b else load_vision_config(VISION_CFG_PATH)
                res = test_vision_api(vcfg)
                self._json(200, res)
            except Exception as e:
                self._json(400, {"ok": False, "error": str(e)})
            return

        if parsed.path == "/api/workspace/rename-file":
            b = self._body_json()
            with WS_LOCK:
                ws = _ws_read_cur()
            res = ws_rename_files(ws, b.get("items") or [])
            with WS_LOCK:
                ws2 = _ws_read_cur()
                order = list(ws2.get("order") or [])
                mp = {r["from"]: r["rel"] for r in res}
                ws2["order"] = [mp.get(x, x) for x in order]
                _ws_write_cur(ws2)
            self._json(200, {"ok": True, "renamed": res})
            return

        if parsed.path == "/api/workspace/delete-files":
            b = self._body_json()
            with WS_LOCK:
                ws = _ws_read_cur()
            token, moved = ws_delete_files(ws, TRASH_DIR, b.get("rels") or [])
            if not token:
                self._json(400, {"ok": False, "error": "No valid files selected"})
                return
            with WS_LOCK:
                ws2 = _ws_read_cur()
                gone = {m["rel"] for m in moved}
                ws2["order"] = [x for x in (ws2.get("order") or []) if x not in gone]
                if not ws2["order"]:
                    ws2["sorted"] = False
                _ws_write_cur(ws2)
            self._json(200, {"ok": True, "token": token, "items": moved})
            return

        if parsed.path == "/api/workspace/restore":
            b = self._body_json()
            back = ws_restore(MIRROR_DIR, TRASH_DIR, b.get("token") or "")
            self._json(200, {"ok": True, "restored": back})
            return

        if parsed.path == "/lan":
            mode = q.get("mode", [""])[0]
            target = "lan" if mode == "on" else "local"
            cur = "lan" if CURRENT_LAN else "local"
            if target == cur:
                self._json(200, {"ok": True, "restarting": False, "lan": CURRENT_LAN})
                return
            body = json.dumps({"ok": True, "restarting": True, "lan": target == "lan", "port": CURRENT_PORT},
                              ensure_ascii=False).encode("utf-8")
            self._send(200, body, "application/json")
            self.wfile.flush()
            try:
                _restart_with_mode("lan" if target == "lan" else "local")
            except Exception as e:
                try:
                    self._json(500, {"error": str(e)})
                except Exception:
                    pass
            return

        if parsed.path == "/api/workspace/state":
            body = self._body_json()
            with WS_LOCK:
                ws = _ws_read_cur()
                if "enabled" in body and isinstance(body["enabled"], list):
                    ws["enabled"] = [str(x) for x in body["enabled"]]
                if "order" in body and isinstance(body["order"], list):
                    ws["order"] = [str(x) for x in body["order"]]
                if "sorted" in body:
                    ws["sorted"] = bool(body["sorted"])
                if "pkg" in body:
                    ws["pkg"] = ws_name_ok(body.get("pkg")) or ""
                _ws_write_cur(ws)
                keep = {
                    "enabled": ws["enabled"],
                    "order": ws["order"],
                    "sorted": ws["sorted"],
                    "pkg": ws.get("pkg") or "",
                }
            self._json(200, dict(ok=True, **keep))
            return

        if parsed.path == "/api/workspace/put":
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > 96 * 1024 * 1024:
                self._json(400, {"error": "Payload empty or exceeds 96MB"})
                return
            data = self.rfile.read(length)
            dname = (q.get("dir", [""])[0] or "").strip("/")
            name = (q.get("name", [""])[0] or "").strip()
            with WS_LOCK:
                ws = _ws_read_cur()
                root = os.path.abspath(ws["path"])
                target_dir = root
                if dname:
                    cand = ws_safe_rel(ws, dname)
                    if not cand:
                        self._json(403, {"error": "Path outside workspace"})
                        return
                    target_dir = cand
                os.makedirs(target_dir, exist_ok=True)
                safe = ws_name_ok(name) or ("cover-" + uuid.uuid4().hex[:8] + ".png")
                if os.path.splitext(safe)[1].lower() not in IMG_EXTS:
                    safe += ".png"
                dst = os.path.join(target_dir, safe)
                k = 2
                while os.path.exists(dst):
                    st, ex = os.path.splitext(safe)
                    dst = os.path.join(target_dir, "%s(%d)%s" % (st, k, ex))
                    k += 1
                try:
                    with open(dst, "wb") as fh:
                        fh.write(data)
                except OSError as e:
                    self._json(500, {"error": str(e)})
                    return
                rel = os.path.relpath(dst, root).replace(os.sep, "/")
                w, h = img_size(dst)
                item = {
                    "name": os.path.basename(dst),
                    "rel": rel,
                    "path": dst,
                    "w": w,
                    "h": h,
                    "thumb": "/api/thumb?w=420&path=" + quote(dst),
                }
                batch = rel.split("/")[0] if "/" in rel else ""
                if batch and batch not in (ws.get("enabled") or []):
                    ws["enabled"] = list(ws.get("enabled") or []) + [batch]
                _ws_write_cur(ws)
            self._json(200, {"ok": True, "item": item, "rel": rel})
            return

        if parsed.path == "/api/workspace/sort-export":
            body = self._body_json()
            order = body.get("order") or []
            name = ws_name_ok(body.get("name") or "") or "sorted"
            if not isinstance(order, list) or not order:
                self._json(400, {"error": "Order list is empty"})
                return
            with WS_LOCK:
                ws = _ws_read_cur()
                picked = []
                for rel in order:
                    full = ws_safe_rel(ws, rel)
                    if full and os.path.isfile(full):
                        picked.append(full)
                    if len(picked) >= 20000:
                        break
            if not picked:
                self._json(400, {"error": "No valid images in mirror"})
                return
            tmp = os.path.join(OUT_DIR, uuid.uuid4().hex + ".zip")
            width = max(2, len(str(len(picked))))
            try:
                with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as zf:
                    for i, full in enumerate(picked):
                        ext = os.path.splitext(full)[1] or ".png"
                        zf.write(full, "%s_%0*d%s" % (name, width, i + 1, ext))
                with open(tmp, "rb") as fh:
                    blob = fh.read()
            except Exception as e:
                self._json(500, {"error": "Zip failed: %s" % e})
                return
            finally:
                try:
                    os.remove(tmp)
                except OSError:
                    pass
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(len(blob)))
            self.send_header("Content-Disposition",
                             "attachment; filename=\"result.zip\"; filename*=UTF-8''%s" % quote(name + ".zip"))
            self.end_headers()
            self.wfile.write(blob)
            return

        if parsed.path == "/api/workspace/sort-rename":
            body = self._body_json()
            order = body.get("order") or []
            if not isinstance(order, list) or not order:
                self._json(400, {"error": "Order list is empty"})
                return
            with WS_LOCK:
                ws = _ws_read_cur()
                try:
                    renamed = ws_sort_rename(ws, order)
                except Exception as e:
                    self._json(500, {"error": "Rename failed: %s" % e})
                    return
                ws["order"] = [r["rel"] for r in renamed]
                ws["sorted"] = bool(renamed)
                _ws_write_cur(ws)
            self._json(200, {"ok": True, "renamed": renamed})
            return

        if parsed.path == "/api/workspace/rename":
            body = self._body_json()
            name = ws_name_ok(body.get("name"))
            if not name:
                self._json(400, {"error": "Invalid workspace name"})
                return
            with WS_LOCK:
                ws = _ws_read_cur()
                ws["name"] = name
                _ws_write_cur(ws)
            self._json(200, {"ok": True, "name": name})
            return

        if parsed.path == "/api/workspace/delete":
            with WS_LOCK:
                ws = _ws_read_cur()
                old = ws["path"]
                name = ws.get("name") or ""
                try:
                    for fn in os.listdir(old):
                        fp = os.path.join(old, fn)
                        if os.path.isdir(fp):
                            shutil.rmtree(fp, ignore_errors=True)
                        else:
                            os.remove(fp)
                except Exception as e:
                    self._json(500, {"error": "Delete failed: %s" % e})
                    return
                _ws_write_cur({"id": ws["id"], "name": name, "created": time.time(),
                               "enabled": [], "order": [], "sorted": False})
            self._json(200, {"ok": True})
            return

        if parsed.path in ("/api/mirror", "/api/workspace/import-paths"):
            body = self._body_json()
            paths = body.get("paths") or []
            if not isinstance(paths, list) or not paths:
                self._json(400, {"error": "No files selected"})
                return
            if len(paths) > 2000:
                self._json(400, {"error": "Max 2000 files per import"})
                return
            try:
                res = mirror_files(MIRROR_DIR, WS_META, paths, body.get("root") or "", WS_LOCK)
            except Exception as e:
                self._json(500, {"error": "Mirror failed: %s" % e})
                return
            res["count"] = len(res["items"])
            self._json(200, res)
            return

        if parsed.path == "/api/put":
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > 64 * 1024 * 1024:
                self._json(400, {"error": "Payload empty or exceeds 64MB"})
                return
            data = self.rfile.read(length)
            fid = uuid.uuid4().hex
            fp = os.path.join(OUT_DIR, fid + ".png")
            try:
                with open(fp, "wb") as fh:
                    fh.write(data)
            except OSError as e:
                self._json(500, {"error": str(e)})
                return
            name = q.get("name", [fid + ".png"])[0]
            with OUT_LOCK:
                OUT_FILES[fid] = {"path": fp, "name": name, "ts": time.time()}
                if len(OUT_FILES) > 400:
                    for k in sorted(OUT_FILES, key=lambda k: OUT_FILES[k]["ts"])[:100]:
                        try:
                            os.remove(OUT_FILES[k]["path"])
                        except OSError:
                            pass
                        OUT_FILES.pop(k, None)
            self._json(200, {"id": fid, "name": name, "size": len(data)})
            return

        if parsed.path == "/api/export":
            body = self._body_json()
            files = body.get("files") or []
            name = (body.get("name") or "censored_results.zip").strip() or "censored_results.zip"
            if not name.lower().endswith(".zip"):
                name += ".zip"
            if not files:
                self._json(400, {"error": "No files to export"})
                return
            tmp = os.path.join(OUT_DIR, uuid.uuid4().hex + ".zip")
            used = set()
            try:
                with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as zf:
                    for item in files:
                        fid = item.get("id")
                        with OUT_LOCK:
                            meta = OUT_FILES.get(fid)
                        if not meta or not os.path.exists(meta["path"]):
                            continue
                        arc = (item.get("name") or meta["name"] or (fid + ".png")).replace("\\", "/").lstrip("/") or (fid + ".png")
                        if not os.path.splitext(arc)[1]:
                            arc += ".png"
                        base, ext = os.path.splitext(arc)
                        n = 1
                        while arc in used:
                            arc = "%s(%d)%s" % (base, n, ext)
                            n += 1
                        used.add(arc)
                        zf.write(meta["path"], arc)
                with open(tmp, "rb") as fh:
                    blob = fh.read()
            except Exception as e:
                self._json(500, {"error": "Zip failed: %s" % e})
                return
            finally:
                for item in files:
                    with OUT_LOCK:
                        meta = OUT_FILES.pop(item.get("id"), None)
                    if meta:
                        try:
                            os.remove(meta["path"])
                        except OSError:
                            pass
                try:
                    os.remove(tmp)
                except OSError:
                    pass
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(len(blob)))
            self.send_header("Content-Disposition",
                             "attachment; filename=\"result.zip\"; filename*=UTF-8''%s" % quote(name))
            self.end_headers()
            self.wfile.write(blob)
            return

        if parsed.path == "/asset":
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > ASSET_LIMIT:
                self._json(400, {"error": "Stamp image empty or exceeds 8MB"})
                return
            data = self.rfile.read(length)
            img = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
            if img is None:
                self._json(400, {"error": "Invalid stamp image"})
                return
            h, w = img.shape[:2]
            if max(h, w) > 1024:
                scale = 1024 / max(h, w)
                img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
            aid = uuid.uuid4().hex
            with MEDIA_LOCK:
                ASSETS[aid] = {"img": img, "ts": time.time()}
                if len(ASSETS) > ASSET_KEEP:
                    for k in sorted(ASSETS, key=lambda k: ASSETS[k]["ts"])[:-ASSET_KEEP]:
                        ASSETS.pop(k, None)
            self._json(200, {"id": aid, "w": img.shape[1], "h": img.shape[0]})
            return

        cfg = self._cfg_from_query(q)

        if parsed.path == "/infer":
            length = int(self.headers.get("Content-Length", 0))
            data = self.rfile.read(length)
            img = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
            if img is None:
                self._json(400, {"error": "Invalid image data"})
                return
            stamp, err = resolve_stamp(cfg)
            if err:
                self._json(400, {"error": err})
                return
            t0 = time.time()
            try:
                detections, enabled_extra = _detect_combined(img, cfg)
            except RuntimeError as e:
                self._json(400, {"error": str(e)})
                return
            if enabled_extra:
                if cfg["classes"] is None:
                    cfg["classes"] = list(enabled_extra)
                else:
                    cfg["classes"] = list(cfg["classes"]) + list(enabled_extra)
            censored_count = censor_regions(img, detections, cfg, stamp=stamp)
            if cfg["fmt"] == "png":
                ok, buf = cv2.imencode(".png", img)
                mime = "image/png"
            else:
                ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, cfg["quality"]])
                mime = "image/jpeg"
            if not ok:
                self._json(500, {"error": "Result encoding failed"})
                return
            elapsed = int((time.time() - t0) * 1000)
            self._json(200, {
                "detections": detections,
                "censored_count": censored_count,
                "elapsed_ms": elapsed,
                "fmt": cfg["fmt"],
                "censored": "data:" + mime + ";base64," + base64.b64encode(buf).decode(),
            })
            return

        if parsed.path == "/video":
            kind = q.get("kind", ["video"])[0]
            if kind not in ("gif", "video"):
                self._json(400, {"error": "Unsupported media kind"})
                return
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0 or length > MEDIA_LIMIT:
                self._json(400, {"error": "Media empty or exceeds 500MB"})
                return
            stamp, err = resolve_stamp(cfg)
            if err:
                self._json(400, {"error": err})
                return
            data = self.rfile.read(length)
            jid = uuid.uuid4().hex
            with MEDIA_LOCK:
                MEDIA[jid] = {"id": jid, "ts": time.time(), "st": "processing", "pct": 0, "kind": kind}
            threading.Thread(
                target=media_worker,
                args=(jid, data, kind, cfg, stamp, detector, DETECTOR_ERROR),
                daemon=True,
            ).start()
            self._json(200, {"id": jid, "kind": kind})
            return

        self._send(404, b"not found", "text/plain")

    def log_message(self, fmt, *args):
        pass


def main(argv=None, script_file=None):
    """CLI entrypoint starting HTTP server and desktop window (or browser)."""
    global CURRENT_PORT, CURRENT_LAN, SERVER_REF

    ap = argparse.ArgumentParser(description="%s V%s" % (APP_NAME, APP_VERSION))
    ap.add_argument("port", nargs="?", type=int, default=8090 if is_frozen() else 8080,
                    help="Port (8080 from source, 8090 when frozen)")
    ap.add_argument("--lan", action="store_true", help="Bind 0.0.0.0 for LAN access")
    ap.add_argument("--open", action="store_true", help="Open UI in browser automatically")
    ap.add_argument("--web", action="store_true", help="Use system web browser instead of desktop window")
    ap.add_argument("--desktop", action="store_true", help="Open native desktop window via pywebview")
    ap.add_argument("--no-browser", action="store_true", help="Run headless server without opening UI")
    ap.add_argument("--strict-port", action="store_true", help="Do not increment port if occupied")
    args = ap.parse_args(argv)

    if detector is None:
        msg = f"Detection model not ready: {DETECTOR_ERROR}\nPlace 640m.onnx under {os.path.join(APP_ROOT, 'models')}"
        print(f"[Error] {msg}")
        if is_frozen() and not args.no_browser and os.name == "nt":
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, msg, f"{APP_NAME} V{APP_VERSION}", 0x10)
            except Exception:
                pass
        sys.exit(1)

    bind_host = LAN_HOST if args.lan else LOOPBACK_HOST
    port = args.port
    server = None
    max_tries = 1 if args.strict_port else 20
    for offset in range(max_tries):
        cand = port + offset
        try:
            server = ThreadingHTTPServer((bind_host, cand), Handler)
            port = cand
            break
        except OSError:
            if offset == max_tries - 1:
                raise
            print(f"[Info] Port {cand} in use, trying {cand + 1}")

    CURRENT_PORT = port
    CURRENT_LAN = args.lan
    SERVER_REF = server

    mode = "LAN" if args.lan else "Localhost"
    url = f"http://127.0.0.1:{port}"
    print("=" * 48)
    print(f"  {APP_NAME} V{APP_VERSION} ({mode})")
    print(f"  Local URL: {url}")
    if args.lan:
        for ip in _lan_ips():
            print(f"  LAN URL:   http://{ip}:{port}")
    print("  Press Ctrl+C or close window to stop")
    print("=" * 48)

    use_desktop = (args.desktop or is_frozen()) and not args.web and not args.no_browser
    should_open_browser = (args.open or args.web) and not args.no_browser and not use_desktop

    if use_desktop:
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        used_window = launch_ui(url, title=f"{APP_NAME} V{APP_VERSION}", desktop=True)
        if used_window:
            try:
                server.shutdown()
                server.server_close()
            except Exception:
                pass
            return
        try:
            t.join()
        except KeyboardInterrupt:
            pass
        finally:
            server.shutdown()
            server.server_close()
        return

    if should_open_browser:
        launch_ui(url, title=f"{APP_NAME} V{APP_VERSION}", desktop=False)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
    finally:
        server.server_close()
