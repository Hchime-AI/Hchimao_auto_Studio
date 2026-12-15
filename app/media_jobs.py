"""Background GIF/video censoring jobs and uploaded stamp image cache."""
import os
import tempfile
import threading
import time
from pathlib import Path

from media_core import process_gif, process_video
from yolo_world import WORLD_PREFIX, WORLD_RESOLUTION, expand_words, get_world_detector

MEDIA_ROOT = Path(tempfile.mkdtemp(prefix="censor_media_"))
MEDIA_LIMIT = 500 * 1024 * 1024
MEDIA_KEEP = 6
MEDIA_LOCK = threading.Lock()
MEDIA = {}
MEDIA_MIME = {"gif": "image/gif", "webm": "video/webm", "mp4": "video/mp4"}

ASSET_LIMIT = 8 * 1024 * 1024
ASSET_KEEP = 8
ASSETS = {}


def resolve_stamp(cfg):
    """Return the uploaded stamp image array for ``img`` mode, or an error string."""
    if cfg["mode"] != "img":
        return None, None
    with MEDIA_LOCK:
        entry = ASSETS.get(cfg["asset"] or "")
    if entry is None:
        return None, "Please upload a stamp image first"
    return entry["img"], None


def media_snapshot(job):
    """Return a JSON-serializable progress snapshot (caller must hold ``MEDIA_LOCK``)."""
    return {
        "st": job["st"],
        "pct": job.get("pct", 0),
        "frame": job.get("frame"),
        "frames": job.get("frames"),
        "err": job.get("err"),
        "ext": job.get("ext"),
        "info": job.get("info"),
    }


def media_worker(job_id, data, kind, cfg, stamp, detector, detector_error):
    """Run GIF or video censoring in a background thread and track progress."""
    job = MEDIA[job_id]

    def cb(done, total):
        with MEDIA_LOCK:
            job["frame"], job["frames"] = done, total
            job["pct"] = min(99, int(done * 100 / max(1, total)))

    try:
        world_words = expand_words(cfg.get("world_classes") or [])
        world_detector = get_world_detector() if world_words else None
        if world_detector:
            world_detector.resolution = max(WORLD_RESOLUTION, cfg["res"])
        world_embeds = world_detector.get_embeds(world_words) if world_detector else None
        enabled_world = [WORLD_PREFIX + w for w in world_words]
        if enabled_world and cfg["classes"] is not None:
            cfg["classes"] = list(cfg["classes"]) + enabled_world
        cfg["world_classes"] = world_words
        if detector is None:
            raise RuntimeError(detector_error or "Base detection model is not ready")
        detector.resolution = cfg["res"]
        if kind == "gif":
            out, ext, info = process_gif(
                data, cfg, detector, stamp=stamp, progress=cb,
                world=world_detector, world_embeds=world_embeds,
            )
        else:
            out, ext, info = process_video(
                data, cfg, detector, stamp=stamp, progress=cb, prefer=cfg["vfmt"],
                world=world_detector, world_embeds=world_embeds,
            )
        path = MEDIA_ROOT / (job_id + "." + ext)
        path.write_bytes(out)
        with MEDIA_LOCK:
            job.update(st="done", pct=100, path=str(path), ext=ext, info=info)
    except Exception as e:
        with MEDIA_LOCK:
            job.update(st="fail", err=str(e))
    finally:
        with MEDIA_LOCK:
            finished = sorted((j for j in MEDIA.values() if j.get("path")), key=lambda j: j["ts"])
            for old in finished[:-MEDIA_KEEP]:
                try:
                    os.remove(old["path"])
                except OSError:
                    pass
                MEDIA.pop(old["id"], None)
