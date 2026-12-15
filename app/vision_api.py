"""Unified local model adapters, Vision API presets, prompt normalization, and bbox parsing."""
import base64
import json
import os
import re
import shutil
import threading
import time
import urllib.error
import urllib.request

import cv2
import numpy as np

from auth import auth_load, auth_save
from censor_core import LABELS
from yolo_world import (
    DETECTOR_PATH as YW_DET_PATH,
    TEXT_MODEL_PATH as YW_TXT_PATH,
    TOKENIZER_PATH as YW_TOK_PATH,
    WORLD_PREFIX,
    WORLD_RESOLUTION,
    ensure_models as ensure_world_models,
    expand_words,
    get_world_detector,
    normalize_world_classes,
)

VISION_LOCK = threading.Lock()

CN_TERM_MAP = {
    "人脸": "face",
    "脸": "face",
    "面部": "face",
    "眼睛": "eyes",
    "嘴": "mouth",
    "嘴巴": "mouth",
    "胸": "breast",
    "胸部": "breast",
    "乳房": "breast",
    "臀": "buttocks",
    "臀部": "buttocks",
    "屁股": "buttocks",
    "私处": "genitalia",
    "生殖器": "genitalia",
    "下体": "genitalia",
    "内衣": "underwear",
    "胸罩": "bra",
    "文胸": "bra",
    "内裤": "panties",
    "比基尼": "bikini",
    "泳衣": "swimwear",
    "脚": "feet",
    "双脚": "feet",
    "腋下": "armpits",
    "腹部": "belly",
    "肚子": "belly",
    "文字": "text",
    "字幕": "subtitle",
    "水印": "watermark",
    "商标": "logo",
    "标志": "logo",
    "二维码": "qr code",
    "车牌": "license plate",
    "纹身": "tattoo",
    "香烟": "cigarette",
    "武器": "weapon",
    "刀": "knife",
}

API_PRESETS = [
    {
        "id": "openai",
        "name": "OpenAI GPT-4o Vision",
        "base_url": "https://api.openai.com/v1",
        "default_model": "gpt-4o-mini",
        "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
        "requires_key": True,
        "coord_format": "norm_1000",
        "note": "Strong general prompt grounding",
    },
    {
        "id": "qwen_vl",
        "name": "Qwen-VL (DashScope Compatible)",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "default_model": "qwen2.5-vl-72b-instruct",
        "models": ["qwen2.5-vl-72b-instruct", "qwen2.5-vl-7b-instruct", "qwen-vl-max"],
        "requires_key": True,
        "coord_format": "norm_1000",
        "note": "High-accuracy Chinese & English grounding",
    },
    {
        "id": "gemini",
        "name": "Google Gemini Vision",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "default_model": "gemini-2.5-flash",
        "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
        "requires_key": True,
        "coord_format": "norm_1000",
        "note": "Fast multimodal bounding boxes",
    },
    {
        "id": "ollama",
        "name": "Ollama Local Vision",
        "base_url": "http://127.0.0.1:11434/v1",
        "default_model": "qwen2.5vl:7b",
        "models": ["qwen2.5vl:7b", "llama3.2-vision", "minicpm-v"],
        "requires_key": False,
        "coord_format": "norm_1000",
        "note": "Offline local API, no key required",
    },
    {
        "id": "openrouter",
        "name": "OpenRouter Vision",
        "base_url": "https://openrouter.ai/api/v1",
        "default_model": "openai/gpt-4o-mini",
        "models": ["openai/gpt-4o-mini", "qwen/qwen2.5-vl-72b-instruct", "google/gemini-2.5-flash"],
        "requires_key": True,
        "coord_format": "norm_1000",
        "note": "Unified multi-provider gateway",
    },
    {
        "id": "custom",
        "name": "Custom OpenAI-Compatible",
        "base_url": "http://127.0.0.1:1234/v1",
        "default_model": "qwen2.5-vl",
        "models": [],
        "requires_key": False,
        "coord_format": "auto",
        "note": "Any /v1/chat/completions endpoint",
    },
]

LOCAL_PRESETS = [
    {
        "id": "hybrid",
        "name": "NudeNet + YOLO-World (Hybrid)",
        "kind": "hybrid",
        "note": "Checkboxes + prompt box work together",
    },
    {
        "id": "nudenet",
        "name": "NudeNet 640m (Built-in NSFW)",
        "kind": "nudenet",
        "note": "Fast 18-class offline NSFW detector",
    },
    {
        "id": "yolo_world",
        "name": "YOLO-World v2-s (Prompt Local)",
        "kind": "yolo_world",
        "note": "Pure open-vocabulary local prompt detector",
    },
    {
        "id": "custom_onnx",
        "name": "Custom Local ONNX",
        "kind": "custom_onnx",
        "note": "Run imported .onnx model locally",
    },
]

DEFAULT_CONFIG = {
    "engine": "local",
    "local_model": "hybrid",
    "custom_model": "",
    "api_preset": "openai",
    "api_base": "https://api.openai.com/v1",
    "api_model": "gpt-4o-mini",
    "api_key": "",
    "coord_format": "auto",
    "prompt": "",
}

_CUSTOM_DETECTORS = {}


def _letterbox(image, size):
    """Resize *image* with aspect-ratio padding to ``size x size``."""
    h, w = image.shape[:2]
    ratio = min(float(size) / max(1, w), float(size) / max(1, h))
    nw, nh = max(1, int(round(w * ratio))), max(1, int(round(h * ratio)))
    resized = cv2.resize(image, (nw, nh), interpolation=cv2.INTER_LINEAR)
    pad_w, pad_h = (size - nw) // 2, (size - nh) // 2
    canvas = np.full((size, size, 3), 114, dtype=np.uint8)
    canvas[pad_h : pad_h + nh, pad_w : pad_w + nw] = resized
    return canvas, ratio, pad_w, pad_h


class _CustomOnnxDetector:
    """Generic ONNX YOLO/NudeNet detector handling arbitrary class counts safely."""

    def __init__(self, model_path, inference_resolution=640):
        import onnxruntime as ort

        self.model_path = model_path
        self.resolution = int(inference_resolution)
        self.session = ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])
        inp = self.session.get_inputs()[0]
        self.input_name = inp.name
        shape = inp.shape
        if (
            len(shape) == 4
            and isinstance(shape[2], int)
            and shape[2] > 0
            and isinstance(shape[3], int)
            and shape[3] > 0
        ):
            self.fixed_hw = (int(shape[2]), int(shape[3]))
        else:
            self.fixed_hw = None

    def detect(self, image, conf=0.25, iou=0.45):
        h, w = image.shape[:2]
        res = self.fixed_hw[0] if self.fixed_hw else self.resolution
        mat, ratio, px, py = _letterbox(image, res)
        blob = cv2.dnn.blobFromImage(mat, 1 / 255.0, (mat.shape[1], mat.shape[0]), swapRB=True, crop=False)
        outputs = self.session.run(None, {self.input_name: blob})
        out = np.asarray(outputs[0])
        if out.ndim == 3 and out.shape[0] == 1:
            out = out[0]
        # Case A: pre-NMS [N, 6] => [x1, y1, x2, y2, score, cls]
        if out.ndim == 2 and out.shape[1] == 6:
            dets = []
            for row in out:
                sc = float(row[4])
                if sc < conf:
                    continue
                x1, y1, x2, y2 = [float(v) for v in row[:4]]
                cid = int(row[5])
                lx = max(0, min(w - 1, int(round((x1 - px) / ratio))))
                ty = max(0, min(h - 1, int(round((y1 - py) / ratio))))
                bw = max(1, min(w - lx, int(round((x2 - x1) / ratio))))
                bh = max(1, min(h - ty, int(round((y2 - y1) / ratio))))
                lbl = LABELS[cid] if 0 <= cid < len(LABELS) else f"CUSTOM_{cid}"
                dets.append({"class": lbl, "score": round(sc, 4), "box": [lx, ty, bw, bh]})
            return dets

        # Case B: YOLOv8 / NudeNet [4 + C, N]
        if out.ndim == 2 and out.shape[0] < out.shape[1]:
            out = out.T
        if out.ndim != 2 or out.shape[1] < 5:
            return []
        scores_mat = out[:, 4:]
        class_ids = np.argmax(scores_mat, axis=1)
        scores = scores_mat[np.arange(len(out)), class_ids]
        keep = scores >= conf
        out = out[keep]
        class_ids = class_ids[keep]
        scores = scores[keep]
        if not len(out):
            return []
        boxes_xywh = out[:, :4]
        boxes = []
        for cx, cy, bw, bh in boxes_xywh:
            left = (float(cx) - float(bw) / 2.0 - px) / ratio
            top = (float(cy) - float(bh) / 2.0 - py) / ratio
            rw = float(bw) / ratio
            rh = float(bh) / ratio
            boxes.append([int(round(left)), int(round(top)), int(round(rw)), int(round(rh))])
        idxs = cv2.dnn.NMSBoxes(boxes, scores.tolist(), conf, iou)
        if len(idxs) == 0:
            return []
        dets = []
        for idx in np.array(idxs).flatten():
            x, y, bw, bh = boxes[int(idx)]
            x = max(0, min(w - 1, x))
            y = max(0, min(h - 1, y))
            bw = max(1, min(w - x, bw))
            bh = max(1, min(h - y, bh))
            cid = int(class_ids[int(idx)])
            lbl = LABELS[cid] if 0 <= cid < len(LABELS) else f"CUSTOM_{cid}"
            dets.append({"class": lbl, "score": round(float(scores[int(idx)]), 4), "box": [x, y, bw, bh]})
        return dets


def custom_models_dir(app_root):
    """Return directory storing user-imported local ONNX models."""
    d = os.path.join(app_root, "models", "custom")
    os.makedirs(d, exist_ok=True)
    return d


def list_custom_onnx(app_root):
    """List imported custom ``.onnx`` model metadata entries."""
    d = custom_models_dir(app_root)
    out = []
    try:
        for fn in sorted(os.listdir(d), key=lambda x: x.lower()):
            if fn.lower().endswith(".onnx"):
                fp = os.path.join(d, fn)
                out.append({
                    "name": fn,
                    "path": fp,
                    "size_mb": round(os.path.getsize(fp) / (1024 * 1024), 2),
                })
    except OSError:
        pass
    return out


def import_custom_onnx(app_root, src_path):
    """Copy a local ``.onnx`` model file into ``models/custom/`` and verify load."""
    src = os.path.abspath(os.path.expanduser(src_path or ""))
    if not os.path.isfile(src) or not src.lower().endswith(".onnx"):
        raise ValueError("Please pick a valid .onnx file")
    name = os.path.basename(src)
    dst = os.path.join(custom_models_dir(app_root), name)
    if os.path.normcase(src) != os.path.normcase(dst):
        shutil.copy2(src, dst)
    _CUSTOM_DETECTORS.pop(name, None)
    det = _CustomOnnxDetector(dst)
    _CUSTOM_DETECTORS[name] = det
    return {"name": name, "path": dst, "size_mb": round(os.path.getsize(dst) / (1024 * 1024), 2)}


def get_custom_detector(app_root, name):
    """Load and cache a custom ONNX detector by filename under ``models/custom``."""
    safe = os.path.basename(name or "")
    fp = os.path.join(custom_models_dir(app_root), safe)
    if not safe or not os.path.isfile(fp):
        raise RuntimeError("Custom ONNX model not found: %s" % safe)
    with VISION_LOCK:
        det = _CUSTOM_DETECTORS.get(safe)
        if det is None:
            det = _CustomOnnxDetector(fp)
            _CUSTOM_DETECTORS[safe] = det
        return det


def normalize_prompt_terms(prompt_text):
    """Split a prompt string into cleaned English/CLIP-ready YOLO-World terms."""
    if not prompt_text:
        return []
    parts = [p.strip() for p in re.split(r"[,，、;\n；]+", str(prompt_text)) if p.strip()]
    mapped = []
    seen = set()
    for p in parts:
        key = p.lower()
        term = CN_TERM_MAP.get(p) or CN_TERM_MAP.get(key) or p
        for token in term.split(","):
            clean = token.strip()
            if clean and clean.lower() not in seen:
                seen.add(clean.lower())
                mapped.append(clean)
    return normalize_world_classes(",".join(mapped))


def load_vision_config(cfg_path):
    """Load persisted Vision engine settings merged with defaults."""
    with VISION_LOCK:
        raw = auth_load(cfg_path, {})
    merged = dict(DEFAULT_CONFIG)
    if isinstance(raw, dict):
        for k in DEFAULT_CONFIG:
            if k in raw and raw[k] is not None:
                merged[k] = raw[k]
    return merged


def save_vision_config(cfg_path, patch):
    """Persist partial updates to Vision settings, keeping existing API key if masked."""
    cur = load_vision_config(cfg_path)
    for k in DEFAULT_CONFIG:
        if k not in patch:
            continue
        if k == "api_key":
            val = str(patch.get("api_key") or "").strip()
            if val == "__KEEP__":
                continue
            cur["api_key"] = val
        else:
            cur[k] = str(patch.get(k) or "").strip() if isinstance(patch[k], str) else patch[k]
    with VISION_LOCK:
        auth_save(cfg_path, cur)
    return cur


def _mask_key(key):
    key = (key or "").strip()
    if not key:
        return ""
    if len(key) <= 8:
        return "*" * len(key)
    return key[:4] + "..." + key[-4:]


def public_vision_config(cfg):
    """Return a sanitized config dict safe to expose to the browser UI."""
    out = dict(cfg)
    raw_key = out.pop("api_key", "")
    out["api_key_set"] = bool(raw_key)
    out["api_key_hint"] = _mask_key(raw_key)
    return out


def yolo_world_ready():
    """Return True when all YOLO-World ONNX + tokenizer files are cached locally."""
    return all(os.path.exists(p) for p in (YW_DET_PATH, YW_TXT_PATH, YW_TOK_PATH))


def get_catalog(app_root):
    """Return local/API recommended presets alongside installation statuses."""
    return {
        "local_presets": LOCAL_PRESETS,
        "api_presets": API_PRESETS,
        "yolo_world_ready": yolo_world_ready(),
        "custom_models": list_custom_onnx(app_root),
    }


def _extract_json_block(text):
    """Extract JSON payload from markdown code fences or raw LLM response text."""
    text = (text or "").strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", text, re.IGNORECASE)
    if fence:
        text = fence.group(1).strip()
    try:
        return json.loads(text)
    except Exception:
        pass
    candidates = []
    for open_ch, close_ch in (("{", "}"), ("[", "]")):
        idx = text.find(open_ch)
        ridx = text.rfind(close_ch)
        if idx != -1 and ridx > idx:
            candidates.append((idx, text[idx : ridx + 1]))
    candidates.sort(key=lambda pair: pair[0])
    for _idx, candidate in candidates:
        try:
            return json.loads(candidate)
        except Exception:
            pass
    return json.loads(text)


def parse_vision_boxes(raw_text, img_w, img_h, coord_format="auto", default_label="prompt"):
    """Parse Vision API box output (0..1000, 0..1, or px) into censor_core detections."""
    img_w = max(1, int(img_w))
    img_h = max(1, int(img_h))
    data = _extract_json_block(raw_text)
    if isinstance(data, dict):
        items = (
            data.get("regions")
            or data.get("boxes")
            or data.get("detections")
            or data.get("objects")
            or []
        )
    elif isinstance(data, list):
        items = data
    else:
        items = []

    raw_coords = []
    parsed_items = []
    for item in items:
        if not isinstance(item, dict):
            continue
        box = (
            item.get("bbox_1000")
            or item.get("bbox_2d")
            or item.get("bbox")
            or item.get("box")
            or item.get("box_2d")
        )
        if not isinstance(box, (list, tuple)) or len(box) != 4:
            continue
        try:
            vals = [float(v) for v in box]
        except (TypeError, ValueError):
            continue
        # Handle Gemini-style box_2d [ymin, xmin, ymax, xmax] ONLY when explicitly named box_2d
        if "box_2d" in item and not any(k in item for k in ("bbox", "bbox_1000", "bbox_2d", "box")):
            vals = [vals[1], vals[0], vals[3], vals[2]]
        raw_coords.extend(vals)
        label = str(item.get("label") or default_label).strip() or default_label
        score = float(item.get("score") or 0.95)
        parsed_items.append((label, score, vals))

    if not parsed_items:
        return []

    max_v = max(raw_coords)
    fmt = coord_format or "auto"
    if fmt == "auto":
        if max_v <= 1.05:
            fmt = "norm_1"
        elif max_v <= 1000.0:
            fmt = "norm_1000"
        else:
            fmt = "pixel"

    detections = []
    for label, score, (x1, y1, x2, y2) in parsed_items:
        if fmt == "norm_1":
            x1, x2 = x1 * img_w, x2 * img_w
            y1, y2 = y1 * img_h, y2 * img_h
        elif fmt == "norm_1000":
            x1, x2 = x1 * img_w / 1000.0, x2 * img_w / 1000.0
            y1, y2 = y1 * img_h / 1000.0, y2 * img_h / 1000.0

        left = max(0, min(img_w - 1, int(round(min(x1, x2)))))
        top = max(0, min(img_h - 1, int(round(min(y1, y2)))))
        right = max(left + 1, min(img_w, int(round(max(x1, x2)))))
        bottom = max(top + 1, min(img_h, int(round(max(y1, y2)))))
        w = right - left
        h = bottom - top
        if w < 2 or h < 2:
            continue
        detections.append({
            "class": "API:" + label,
            "score": round(max(0.05, min(1.0, score)), 4),
            "box": [left, top, w, h],
        })
    return detections


def _chat_completions_url(base_url):
    base = (base_url or "").strip().rstrip("/")
    if not base:
        raise RuntimeError("Vision API Base URL is empty")
    if base.endswith("/chat/completions"):
        return base
    return base + "/chat/completions"


def _post_vision_request(url, api_key, payload, timeout=45):
    headers = {"Content-Type": "application/json", "User-Agent": "HchimaoStudio/3.0"}
    if api_key:
        headers["Authorization"] = "Bearer " + api_key
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")[:320]
        raise RuntimeError("Vision API HTTP %d: %s" % (exc.code, body)) from exc
    except Exception as exc:
        raise RuntimeError("Vision API request failed: %s" % exc) from exc


def test_vision_api(vision_cfg):
    """Send a lightweight text ping to verify endpoint, credentials, and model."""
    url = _chat_completions_url(vision_cfg.get("api_base"))
    model = (vision_cfg.get("api_model") or "").strip()
    if not model:
        raise RuntimeError("Model ID is required")
    t0 = time.time()
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": "Reply with OK."}],
        "max_tokens": 8,
        "temperature": 0,
    }
    res = _post_vision_request(url, vision_cfg.get("api_key"), payload, timeout=20)
    content = (res.get("choices") or [{}])[0].get("message", {}).get("content", "")
    return {"ok": True, "reply": str(content)[:80], "elapsed_ms": int((time.time() - t0) * 1000)}


def detect_with_vision_api(img, prompt_text, vision_cfg):
    """Detect prompt-described bounding boxes on *img* via OpenAI-compatible Vision API."""
    prompt_clean = (prompt_text or "").strip()
    if not prompt_clean:
        raise RuntimeError("Please enter a prompt describing the regions to censor")
    model = (vision_cfg.get("api_model") or "").strip()
    if not model:
        raise RuntimeError("Vision API model name is empty")
    url = _chat_completions_url(vision_cfg.get("api_base"))

    h, w = img.shape[:2]
    max_edge = max(h, w)
    upload = img
    if max_edge > 1536:
        scale = 1536.0 / max_edge
        upload = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", upload, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not ok:
        raise RuntimeError("Failed to encode image for Vision API")
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")

    sys_prompt = (
        "You are a precise visual region detector for image privacy redaction. "
        "Locate every region matching the user's target prompt. "
        "Respond ONLY with valid JSON: "
        "{\"regions\":[{\"label\":\"<target>\",\"bbox\":[x1,y1,x2,y2]}]}. "
        "Coordinates MUST use normalized 0 to 1000 integers where (0,0) is top-left "
        "and (1000,1000) is bottom-right. If nothing matches, return {\"regions\":[]}."
    )
    user_msg = f"Target regions to detect and censor: {prompt_clean}"
    payload = {
        "model": model,
        "temperature": 0,
        "max_tokens": 900,
        "messages": [
            {"role": "system", "content": sys_prompt},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": user_msg},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                ],
            },
        ],
    }
    res = _post_vision_request(url, vision_cfg.get("api_key"), payload, timeout=45)
    raw = (res.get("choices") or [{}])[0].get("message", {}).get("content", "")
    if isinstance(raw, list):
        raw = " ".join(part.get("text", "") for part in raw if isinstance(part, dict))
    dets = parse_vision_boxes(
        raw,
        w,
        h,
        coord_format=vision_cfg.get("coord_format") or "auto",
        default_label=prompt_clean.split(",")[0][:24] or "prompt",
    )
    labels = sorted({d["class"] for d in dets})
    return dets, labels


def prepare_local_world():
    """Download/verify YOLO-World models synchronously for 1-click UI setup."""
    ensure_world_models()
    return {"ok": yolo_world_ready()}


def detect_by_engine(img, cfg, default_detector, detector_error, app_root, vision_cfg):
    """Run detection using the selected engine: hybrid, nudenet, yolo_world, custom_onnx, or api."""
    engine = (cfg.get("engine") or "local").lower()
    local_model = (cfg.get("local_model") or "hybrid").lower()
    prompt_raw = (cfg.get("prompt") or "").strip()

    if engine == "api":
        return detect_with_vision_api(img, prompt_raw, vision_cfg)

    world_terms = normalize_prompt_terms(prompt_raw) if prompt_raw else []
    extra_world = cfg.get("world_classes") or []
    merged_world = list(dict.fromkeys(list(extra_world) + world_terms))

    detections = []
    enabled_extra = []
    if local_model == "custom_onnx":
        model_name = cfg.get("custom_model") or vision_cfg.get("custom_model") or ""
        det = get_custom_detector(app_root, model_name)
        det.resolution = cfg["res"]
        custom_dets = det.detect(img, conf=cfg["conf"])
        detections.extend(custom_dets)
        enabled_extra.extend(d["class"] for d in custom_dets)
        if not merged_world:
            return detections, list(dict.fromkeys(enabled_extra))
    elif local_model in ("hybrid", "nudenet"):
        if default_detector is None:
            raise RuntimeError(detector_error or "Base NudeNet model not ready")
        default_detector.resolution = cfg["res"]
        detections.extend(default_detector.detect(img, conf=cfg["conf"]))

    if local_model == "yolo_world" and not merged_world:
        raise RuntimeError("Please enter a prompt describing the regions to censor")

    if local_model in ("hybrid", "yolo_world", "custom_onnx") and merged_world:
        all_words = expand_words(merged_world)
        wd = get_world_detector()
        wd.resolution = max(WORLD_RESOLUTION, cfg["res"])
        embeds = wd.get_embeds(all_words)
        world_dets = wd.detect(img, all_words, embeds=embeds, conf=cfg.get("world_conf", 0.15))
        detections.extend(world_dets)
        enabled_extra.extend(WORLD_PREFIX + w for w in all_words)

    return detections, list(dict.fromkeys(enabled_extra))
