"""Workspace mirror storage, directory browsing, sorting, renaming, and thumbnails."""
import hashlib
import json
import os
import re
import shutil
import threading
import time
import uuid
from urllib.parse import quote

import cv2
import numpy as np

from auth import auth_load, auth_save

IMG_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".avif")
MIRROR_KEEP = 4
THUMB_RAM_MAX = 300

WS_LOCK = threading.Lock()
THUMB_LOCK = threading.Lock()
THUMB_RAM = {}


def clean_name(name, ext_hint=""):
    """Sanitize *name* into a single-segment filename preserving extension."""
    name = (name or "").strip().replace("\\", "/").split("/")[-1]
    for ch in '<>:"|?*':
        name = name.replace(ch, "_")
    name = name.strip(" .")
    if not name:
        name = "img"
    if not os.path.splitext(name)[1] and ext_hint:
        name += ext_hint
    return name[:180]


def ws_name_ok(name):
    """Sanitize a workspace or batch folder display name."""
    cleaned = re.sub(r'[\\/:*?"<>|\r\n\t]', "_", (name or "").strip())[:64].strip(" .")
    return cleaned


def ws_safe_rel(ws, rel):
    """Resolve *rel* safely inside ``ws['path']``, returning ``None`` on traversal."""
    rel = str(rel or "").replace("\\", "/").strip("/")
    if not rel:
        return None
    root = os.path.abspath(ws["path"])
    full = os.path.abspath(os.path.join(root, rel.replace("/", os.sep)))
    try:
        if os.path.commonpath([os.path.normcase(full), os.path.normcase(root)]) != os.path.normcase(root):
            return None
    except ValueError:
        return None
    return full


def img_size(path):
    """Return ``(width, height)`` using PIL header inspection with OpenCV fallback."""
    try:
        from PIL import Image
        with Image.open(path) as im:
            return int(im.width), int(im.height)
    except Exception:
        pass
    try:
        img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
        if img is not None:
            h, w = img.shape[:2]
            return int(w), int(h)
    except Exception:
        pass
    return 0, 0


def list_dir(path):
    """List subdirectories and image files under *path*, sorted by name."""
    path = os.path.abspath(os.path.expanduser(path or ""))
    if not os.path.isdir(path):
        raise FileNotFoundError("Directory not found: %s" % path)
    dirs, files, imgs = [], [], 0
    try:
        names = sorted(os.listdir(path), key=lambda n: n.lower())
    except PermissionError:
        raise PermissionError("Permission denied: %s" % path)
    for n in names:
        if n.startswith("."):
            continue
        full = os.path.join(path, n)
        try:
            if os.path.isdir(full):
                dirs.append({"name": n, "path": full})
                continue
            if os.path.splitext(n)[1].lower() not in IMG_EXTS:
                continue
            st = os.stat(full)
            files.append({
                "name": n,
                "path": full,
                "rel": n,
                "size": st.st_size,
                "isImage": True,
            })
            imgs += 1
        except OSError:
            continue
    parent = os.path.dirname(path)
    if parent == path:
        parent = ""
    return {
        "path": path,
        "parent": parent,
        "dirs": dirs,
        "files": files,
        "images": imgs,
    }


def ws_write(ws_meta_path, d):
    """Atomically write workspace metadata JSON to *ws_meta_path*."""
    os.makedirs(os.path.dirname(ws_meta_path), exist_ok=True)
    tmp = ws_meta_path + ".tmp"
    payload = {
        "id": d.get("id"),
        "name": d.get("name") or "",
        "created": d.get("created") or time.time(),
        "enabled": [str(x) for x in (d.get("enabled") or [])],
        "order": [str(x) for x in (d.get("order") or [])],
        "sorted": bool(d.get("sorted")),
        "pkg": str(d.get("pkg") or ""),
    }
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)
    os.replace(tmp, ws_meta_path)


def ws_read(mirror_dir, ws_meta_path):
    """Load the active workspace metadata, initializing a new session dir if needed."""
    d = {}
    try:
        with open(ws_meta_path, encoding="utf-8") as f:
            d = json.load(f) or {}
    except Exception:
        d = {}
    sid = d.get("id") or ""
    path = os.path.join(mirror_dir, sid) if sid else ""
    if not sid or not os.path.isdir(path):
        sid = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
        path = os.path.join(mirror_dir, sid)
        os.makedirs(path, exist_ok=True)
        d = {"id": sid, "name": d.get("name") or "", "created": time.time()}
        ws_write(ws_meta_path, d)
    d["path"] = path
    d.setdefault("enabled", [])
    d.setdefault("order", [])
    d.setdefault("sorted", False)
    try:
        names = set(os.listdir(path))
    except OSError:
        names = set()
    d["enabled"] = [
        n for n in d["enabled"]
        if n in names and os.path.isdir(os.path.join(path, n))
    ]
    return d


def ws_stats(ws):
    """Return ``(file_count, total_bytes)`` across the workspace mirror directory."""
    n = 0
    size = 0
    for root, _dirs, files in os.walk(ws["path"]):
        for fn in files:
            try:
                size += os.path.getsize(os.path.join(root, fn))
                n += 1
            except OSError:
                pass
    return n, size


def ws_dirs(ws):
    """List top-level batch folders under ``ws['path']``."""
    root = ws["path"]
    out = []
    try:
        for n in sorted(os.listdir(root), key=lambda x: x.lower()):
            if n.startswith("."):
                continue
            if os.path.isdir(os.path.join(root, n)):
                out.append(n)
    except OSError:
        pass
    return out


def ws_items(ws, names=None):
    """List images inside selected batch folders (or all batch folders)."""
    root = ws["path"]
    todo = list(names) if names else ws_dirs(ws)
    out = []
    for batch in todo:
        bdir = os.path.join(root, batch)
        if not os.path.isdir(bdir):
            continue
        for dirpath, dirnames, files in os.walk(bdir):
            dirnames.sort(key=lambda x: x.lower())
            for fn in sorted(files, key=lambda x: x.lower()):
                if os.path.splitext(fn)[1].lower() not in IMG_EXTS:
                    continue
                full = os.path.join(dirpath, fn)
                try:
                    rel_in = os.path.relpath(full, bdir).replace(os.sep, "/")
                except Exception:
                    rel_in = fn
                rel = batch + "/" + rel_in
                w, h = img_size(full)
                out.append({
                    "name": fn,
                    "rel": rel,
                    "path": full,
                    "batch": batch,
                    "w": w,
                    "h": h,
                    "thumb": "/api/thumb?w=420&path=" + quote(full),
                })
    return out


def mirror_files(mirror_dir, ws_meta_path, paths, root_hint="", ws_lock=WS_LOCK):
    """Copy source *paths* into a new workspace batch folder and enable it."""
    with ws_lock:
        ws = ws_read(mirror_dir, ws_meta_path)
        if not (ws.get("name") or "").strip():
            root_name = os.path.basename(os.path.abspath(root_hint)) if root_hint else ""
            ws["name"] = ws_name_ok(root_name) or ("Workspace-" + ws["id"][-6:])
            ws_write(ws_meta_path, ws)
    dst_root = ws["path"]
    os.makedirs(dst_root, exist_ok=True)
    batch = ws_name_ok(os.path.basename(os.path.abspath(root_hint))) if root_hint else ""
    if not batch:
        batch = "Import-" + time.strftime("%Y%m%d-%H%M%S")
    bdst = os.path.join(dst_root, batch)
    if os.path.isdir(bdst) and os.listdir(bdst):
        k = 2
        while os.path.isdir(os.path.join(dst_root, "%s (%d)" % (batch, k))):
            k += 1
        bdst = os.path.join(dst_root, "%s (%d)" % (batch, k))
    dst_root = bdst
    batch_final = os.path.basename(bdst)
    os.makedirs(dst_root, exist_ok=True)
    base = os.path.abspath(root_hint) if root_hint else ""
    out = []
    for src in paths:
        try:
            src = os.path.abspath(src)
            if not os.path.isfile(src):
                continue
            if base and os.path.normcase(src).startswith(os.path.normcase(base)):
                rel = os.path.relpath(src, base)
            else:
                rel = os.path.basename(src)
            rel = rel.replace("..", "_")
            dst = os.path.join(dst_root, rel)
            d = os.path.dirname(dst)
            if d:
                os.makedirs(d, exist_ok=True)
            shutil.copy2(src, dst)
            w, h = img_size(dst)
            out.append({
                "name": os.path.basename(src),
                "rel": batch_final + "/" + rel.replace("\\", "/"),
                "path": dst,
                "src": src,
                "w": w,
                "h": h,
                "batch": batch_final,
                "thumb": "/api/thumb?w=420&path=" + quote(dst),
            })
        except Exception:
            continue
    try:
        cur = os.path.basename(ws["path"])
        sessions = sorted([
            d for d in os.listdir(mirror_dir)
            if os.path.isdir(os.path.join(mirror_dir, d)) and d != cur
        ])
        for old in sessions[:max(0, len(sessions) - (MIRROR_KEEP - 1))]:
            shutil.rmtree(os.path.join(mirror_dir, old), ignore_errors=True)
    except Exception:
        pass
    with ws_lock:
        cur = ws_read(mirror_dir, ws_meta_path)
        en = [n for n in (cur.get("enabled") or []) if n != batch_final]
        en.append(batch_final)
        cur["enabled"] = en
        cur["sorted"] = False
        cur["order"] = []
        ws_write(ws_meta_path, cur)
    return {
        "dir": dst_root,
        "items": out,
        "batch": batch_final,
        "workspace": ws.get("name") or "",
    }


def ws_rename_files(ws, items):
    """Two-phase conflict-free rename of workspace files within their directories."""
    root = os.path.abspath(ws["path"])
    staged = []
    for it in items or []:
        rel = (it.get("rel") or "").replace("\\", "/")
        full = ws_safe_rel(ws, rel)
        if not full or not os.path.isfile(full):
            continue
        d = os.path.dirname(full)
        ext = os.path.splitext(full)[1]
        name = clean_name(it.get("name"), ext)
        if not os.path.splitext(name)[1]:
            name += ext
        staged.append({"rel": rel, "dir": d, "name": name, "tmp": None})
    if not staged:
        return []
    for i, s in enumerate(staged):
        tmp = os.path.join(s["dir"], ".rn_tmp_%04d%s" % (i, os.path.splitext(s["name"])[1]))
        try:
            os.replace(os.path.join(s["dir"], os.path.basename(s["rel"])), tmp)
            s["tmp"] = tmp
        except OSError:
            s["tmp"] = None
    out = []
    used = set()
    for s in staged:
        if not s["tmp"]:
            continue
        dst = os.path.join(s["dir"], s["name"])
        stem, ext = os.path.splitext(s["name"])
        k = 2
        while os.path.normcase(dst) in used or (
            os.path.exists(dst) and os.path.normcase(dst) != os.path.normcase(s["tmp"])
        ):
            dst = os.path.join(s["dir"], "%s(%d)%s" % (stem, k, ext))
            k += 1
        used.add(os.path.normcase(dst))
        try:
            os.replace(s["tmp"], dst)
        except OSError:
            continue
        rel_new = os.path.relpath(dst, root).replace(os.sep, "/")
        out.append({
            "from": s["rel"],
            "rel": rel_new,
            "name": os.path.basename(dst),
            "path": dst,
            "batch": rel_new.split("/")[0] if "/" in rel_new else "",
        })
    return out


def ws_sort_rename(ws, order):
    """Rename workspace files in two phases to ``<stem>_NN<ext>`` matching *order*."""
    seq = re.compile(r"_\d{2,4}$")
    pairs = []
    for rel in order:
        full = ws_safe_rel(ws, rel)
        if full and os.path.isfile(full):
            pairs.append((rel, full))
    if not pairs:
        return []
    width = max(2, len(str(len(pairs))))
    staged = []
    for i, (rel, full) in enumerate(pairs):
        d = os.path.dirname(full)
        try:
            tmp = os.path.join(d, ".sort_tmp_%04d" % i)
            os.replace(full, tmp)
            staged.append((rel, tmp))
        except OSError:
            staged.append((rel, full))
    renamed = []
    used = set()
    for i, (rel, tmp) in enumerate(staged):
        d = os.path.dirname(tmp)
        ext = os.path.splitext(rel)[1] or ".png"
        stem = os.path.splitext(os.path.basename(rel))[0]
        stem = seq.sub("", stem) or "img"
        name = "%s_%0*d%s" % (stem, width, i + 1, ext)
        dst = os.path.join(d, name)
        k = 2
        while os.path.normcase(dst) in used or (
            os.path.exists(dst) and os.path.normcase(dst) != os.path.normcase(tmp)
        ):
            name = "%s_%0*d_%d%s" % (stem, width, i + 1, k, ext)
            dst = os.path.join(d, name)
            k += 1
        used.add(os.path.normcase(dst))
        try:
            os.replace(tmp, dst)
        except OSError:
            continue
        batch = (
            os.path.basename(os.path.dirname(dst))
            if os.path.dirname(dst) != os.path.abspath(ws["path"])
            else ""
        )
        rel_new = os.path.relpath(dst, ws["path"]).replace(os.sep, "/")
        renamed.append({
            "from": rel,
            "rel": rel_new,
            "name": name,
            "path": dst,
            "batch": batch,
        })
    return renamed


def ws_delete_files(ws, trash_dir, rels):
    """Soft-delete *rels* into ``trash_dir/<token>/files/`` and return ``(token, moved)``."""
    token = uuid.uuid4().hex[:16]
    base = os.path.join(trash_dir, token)
    moved = []
    for rel in rels or []:
        rel = (rel or "").replace("\\", "/")
        full = ws_safe_rel(ws, rel)
        if not full or not os.path.isfile(full):
            continue
        dst = os.path.join(base, "files", rel.replace("/", os.sep))
        try:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.move(full, dst)
        except Exception:
            continue
        moved.append({"rel": rel, "name": os.path.basename(rel)})
    if not moved:
        return None, []
    os.makedirs(base, exist_ok=True)
    auth_save(
        os.path.join(base, "manifest.json"),
        {"token": token, "ws": ws.get("id", ""), "created": time.time(), "items": moved},
    )
    return token, moved


def ws_restore(mirror_dir, trash_dir, token):
    """Restore files from trash manifest *token* back into their mirror workspace."""
    token = "".join(ch for ch in (token or "") if ch.isalnum())
    base = os.path.join(trash_dir, token)
    man = auth_load(os.path.join(base, "manifest.json"), None)
    if not isinstance(man, dict):
        return []
    root = os.path.abspath(os.path.join(mirror_dir, man.get("ws", "")))
    mirror_abs = os.path.abspath(mirror_dir)
    try:
        if os.path.commonpath([os.path.normcase(root), os.path.normcase(mirror_abs)]) != os.path.normcase(mirror_abs):
            return []
    except ValueError:
        return []
    out = []
    for it in man.get("items", []):
        rel = it.get("rel", "").replace("\\", "/")
        srcf = os.path.abspath(os.path.join(base, "files", rel.replace("/", os.sep)))
        dst = os.path.abspath(os.path.join(root, rel.replace("/", os.sep)))
        try:
            if os.path.commonpath([os.path.normcase(dst), os.path.normcase(root)]) != os.path.normcase(root):
                continue
        except ValueError:
            continue
        if not os.path.isfile(srcf):
            continue
        try:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.move(srcf, dst)
        except Exception:
            continue
        out.append({"rel": rel, "name": os.path.basename(rel), "path": dst})
    try:
        shutil.rmtree(base, ignore_errors=True)
    except Exception:
        pass
    return out


def thumb(thumb_dir, path, width=420):
    """Generate or fetch a cached JPEG thumbnail for *path* at *width*."""
    path = os.path.abspath(path)
    try:
        mtime = int(os.path.getmtime(path))
    except OSError:
        raise FileNotFoundError("File not found")
    key = (path, mtime, width)
    with THUMB_LOCK:
        hit = THUMB_RAM.get(key)
    if hit:
        return hit
    disk = os.path.join(
        thumb_dir,
        hashlib.md5(("%s|%s|%s" % (path, mtime, width)).encode("utf-8", "ignore")).hexdigest()
        + ".jpg",
    )
    if os.path.exists(disk):
        try:
            with open(disk, "rb") as fh:
                data = fh.read()
            with THUMB_LOCK:
                if len(THUMB_RAM) < THUMB_RAM_MAX:
                    THUMB_RAM[key] = data
            return data
        except OSError:
            pass
    img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Failed to decode image: %s" % os.path.basename(path))
    h, w = img.shape[:2]
    if w > width:
        img = cv2.resize(img, (width, max(1, int(h * width / w))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 82])
    if not ok:
        raise ValueError("Thumbnail encoding failed")
    data = buf.tobytes()
    with THUMB_LOCK:
        if len(THUMB_RAM) < THUMB_RAM_MAX:
            THUMB_RAM[key] = data
        else:
            for k in list(THUMB_RAM)[:40]:
                THUMB_RAM.pop(k, None)
    try:
        with open(disk, "wb") as fh:
            fh.write(data)
    except OSError:
        pass
    return data
