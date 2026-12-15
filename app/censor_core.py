# 共享核心：模型加载、检测（可调阈值/推理分辨率）、多种打码渲染
# 被 webui.py 和 auto_censor.py 共用
import os

import cv2
import numpy as np
import onnxruntime

from app_paths import (download_with_fallback, get_app_root, get_bundle_root,
                       host_allowed)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = get_app_root(__file__)
BUNDLE_ROOT = get_bundle_root(__file__)
MODEL_DIR = os.path.join(APP_ROOT, "models")
# 固定常量名（写入与默认读取均落在可写根目录 models/）
MODEL_640M = os.path.join(MODEL_DIR, "640m.onnx")
# 回退模型（主模型下载失败时使用，发布版 Release 附件亦提供）
MODEL_320N = os.path.join(MODEL_DIR, "320n.onnx")
# 模型下载源（按顺序尝试）：官方 NudeNet 权重优先，其次 hf-mirror 镜像
MODEL_SOURCES = [
    "https://github.com/notAI-tech/NudeNet/releases/download/v3.4-weights/640m.onnx",
    "https://hf-mirror.com/zhangsongbo365/nudenet_onnx/resolve/main/640m.onnx",
]

LABELS = [
    "FEMALE_GENITALIA_COVERED",
    "FACE_FEMALE",
    "BUTTOCKS_EXPOSED",
    "FEMALE_BREAST_EXPOSED",
    "FEMALE_GENITALIA_EXPOSED",
    "MALE_BREAST_EXPOSED",
    "ANUS_EXPOSED",
    "FEET_EXPOSED",
    "BELLY_COVERED",
    "FEET_COVERED",
    "ARMPITS_COVERED",
    "ARMPITS_EXPOSED",
    "FACE_MALE",
    "BELLY_EXPOSED",
    "MALE_GENITALIA_EXPOSED",
    "ANUS_COVERED",
    "FEMALE_BREAST_COVERED",
    "BUTTOCKS_COVERED",
]

# 默认只打码隐私部位；脸/四肢等其他类别由用户自行勾选
DEFAULT_CLASSES = [
    "FEMALE_BREAST_EXPOSED",
    "FEMALE_GENITALIA_EXPOSED",
    "MALE_GENITALIA_EXPOSED",
    "BUTTOCKS_EXPOSED",
    "ANUS_EXPOSED",
]

CENSOR_MODES = ("mosaic", "blur", "solid", "img")
ALLOWED_RESOLUTIONS = (320, 640, 960, 1280)
# 长图自动切片：长宽比超过该值、且短边不小于该像素时启用切片检测
SLICE_RATIO = 2.5
SLICE_MIN_SIDE = 480


_host_allowed = host_allowed


def _find_existing_model(filename):
    """Search writable models/, bundled _MEIPASS/models/, app/, and APP_ROOT."""
    for folder in (MODEL_DIR, os.path.join(BUNDLE_ROOT, "models"), BASE_DIR, APP_ROOT):
        cand = os.path.join(folder, filename)
        if os.path.isfile(cand):
            return cand
    return None


def ensure_model():
    """优先使用 640m 权重；缺失时按 MODEL_SOURCES 顺序自动下载，全失败回退 320n。"""
    found = _find_existing_model("640m.onnx")
    if found:
        return found
    print("未找到 640m.onnx，开始自动下载（约 100MB）…")
    try:
        src = download_with_fallback(MODEL_SOURCES, MODEL_640M, label="640m.onnx")
        tag = "官方 Release" if "notAI-tech" in src else "hf-mirror 镜像"
        print(f"640m.onnx 下载完成（来自{tag}）")
        return MODEL_640M
    except Exception as e:
        print(f"  模型自动下载失败（{e}）")
    fallback = _find_existing_model("320n.onnx")
    if fallback:
        print(f"回退到 320n 模型：{fallback}")
        return fallback
    print("全部下载源失败，且未找到本地 320n.onnx（请手动下载 640m.onnx 放到 models/ 目录）")
    return MODEL_640M


class Detector:
    """NudeNet ONNX 检测器，支持自定义置信度阈值与推理分辨率。

    预处理沿用 NudeNet 官方权重训练时的管线（cvtColor(RGBA2BGR) + swapRB=True），
    官方权重即按这条管线验证，请勿单独"修正"通道顺序。
    """

    def __init__(self, model_path=None, inference_resolution=640):
        path = model_path or ensure_model()
        if not os.path.isfile(path):
            raise FileNotFoundError(
                f"未找到打码模型权重：{path}。请联网重试，或手动下载 640m.onnx 放入 {MODEL_DIR}"
            )
        self.model_path = path
        self.session = onnxruntime.InferenceSession(
            path, providers=["CPUExecutionProvider"])
        self.input_name = self.session.get_inputs()[0].name
        self.resolution = inference_resolution

    def detect(self, image, conf=0.25, iou=0.45):
        """image: BGR ndarray。返回 [{'class','score','box':[x,y,w,h]}, ...]

        长图（长宽比 > SLICE_RATIO）自动切片检测：按固定块尺寸切成若干
        重叠小块，各自送模型，再把检测框映射回原图坐标并用 NMS 去重。
        """
        h, w = image.shape[:2]
        long_ratio = max(w / h, h / w)
        if long_ratio > SLICE_RATIO and min(w, h) >= SLICE_MIN_SIDE:
            return self._detect_sliced(image, conf, iou)
        blob, padded = self._preprocess(image)
        outputs = self.session.run(None, {self.input_name: blob})
        return self._postprocess(outputs, padded, image, conf, iou)

    def _collect_preds(self, outputs, padded, max_w, max_h, conf,
                       boxes, scores, class_ids, offset_y=0):
        """Parse YOLO raw outputs into clamped [x, y, w, h] boxes."""
        preds = np.transpose(np.squeeze(outputs[0]))
        scale = padded / self.resolution
        for row in preds:
            cs = row[4:]
            ms = float(cs.max())
            if ms < conf:
                continue
            cx, cy, bw, bh = row[:4]
            x = (cx - bw / 2) * scale
            y = (cy - bh / 2) * scale
            bw = bw * scale
            bh = bh * scale
            x = max(0.0, min(x, max_w))
            y = max(0.0, min(y, max_h))
            bw = min(bw, max_w - x)
            bh = min(bh, max_h - y)
            if bw <= 0 or bh <= 0:
                continue
            boxes.append([x, y + offset_y, bw, bh])
            scores.append(ms)
            class_ids.append(int(cs.argmax()))

    @staticmethod
    def _nms_detections(boxes, scores, class_ids, conf, iou):
        if not boxes:
            return []
        indices = np.array(cv2.dnn.NMSBoxes(boxes, scores, conf, iou)).flatten()
        detections = []
        for i in indices:
            x, y, bw, bh = boxes[i]
            detections.append({
                "class": LABELS[class_ids[i]],
                "score": float(scores[i]),
                "box": [int(x), int(y), int(bw), int(bh)],
            })
        return detections

    def _detect_sliced(self, image, conf, iou):
        """长图切片检测：小块 + 重叠 + 映射回原坐标 + NMS 去重。"""
        h, w = image.shape[:2]
        # 块尺寸取短边（长图短边通常够宽），限制在 480~960
        tile = min(max(min(h, w), 480), 960)
        overlap = int(tile * 0.2)   # 20% 重叠，避免目标被切在边界
        step = tile - overlap
        boxes, scores, class_ids = [], [], []
        y0 = 0
        while y0 < h:
            y1 = min(y0 + tile, h)
            patch = image[y0:y1, :, :]
            if patch.shape[0] < 64:   # 尾部残片太小直接跳过
                break
            blob, padded = self._preprocess(patch)
            outputs = self.session.run(None, {self.input_name: blob})
            self._collect_preds(outputs, padded, w, patch.shape[0], conf,
                                boxes, scores, class_ids, offset_y=y0)
            y0 += step
        return self._nms_detections(boxes, scores, class_ids, conf, iou)

    def _preprocess(self, mat):
        mat_c3 = cv2.cvtColor(mat, cv2.COLOR_RGBA2BGR)
        max_size = max(mat_c3.shape[:2])
        mat_pad = cv2.copyMakeBorder(
            mat_c3, 0, max_size - mat_c3.shape[0],
            0, max_size - mat_c3.shape[1], cv2.BORDER_CONSTANT)
        blob = cv2.dnn.blobFromImage(
            mat_pad, 1 / 255.0, (self.resolution, self.resolution),
            (0, 0, 0), swapRB=True, crop=False)
        return blob, max_size

    def _postprocess(self, outputs, padded, image, conf, iou):
        oh, ow = image.shape[:2]
        boxes, scores, class_ids = [], [], []
        self._collect_preds(outputs, padded, ow, oh, conf,
                            boxes, scores, class_ids, offset_y=0)
        return self._nms_detections(boxes, scores, class_ids, conf, iou)


def parse_hex_color(color):
    """'#rrggbb' / 'rrggbb' -> BGR tuple；非法输入返回黑色。"""
    if not isinstance(color, str):
        return (0, 0, 0)
    c = color.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if len(c) != 6:
        return (0, 0, 0)
    try:
        r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return (0, 0, 0)
    return (b, g, r)


def build_cfg(mode="mosaic", strength=35, margin=15, color="#000000",
              classes=None, conf=0.25, asset=None, world_classes=None):
    """校验并归一化打码配置，webui 与 CLI 共用。

    classes: None 用默认隐私部位集合；["all"] 表示全部类别。
    asset: 图片遮挡模式的遮挡图资源 id（服务端 /asset 返回的 hex）。
    world_classes: YOLO-World 自定义类别词列表（已由
        yolo_world.normalize_world_classes 归一化），None 表示不启用。
    """
    if mode not in CENSOR_MODES:
        mode = "mosaic"
    try:
        strength = int(strength)
    except (TypeError, ValueError):
        strength = 35
    strength = max(1, min(100, strength))
    try:
        margin = int(margin)
    except (TypeError, ValueError):
        margin = 15
    margin = max(0, min(60, margin))
    if classes is None:
        classes = list(DEFAULT_CLASSES)
    elif classes == ["all"]:
        classes = list(LABELS)
    classes = [c for c in classes if c in LABELS]
    try:
        conf = float(conf)
    except (TypeError, ValueError):
        conf = 0.25
    conf = max(0.04, min(0.9, conf))
    asset = str(asset) if asset is not None else None
    if asset is not None and not (asset.isalnum() and len(asset) <= 64):
        asset = None
    if world_classes in (None, "", []):
        world_classes = []
    else:
        # 支持字符串（逗号分隔）或列表；归一化交给 yolo_world（延迟导入避免循环依赖）
        from yolo_world import normalize_world_classes
        world_classes = normalize_world_classes(world_classes)
    # 世界模型置信度与滑块解耦：其分数天然偏低（且受 bg 背景类压制），
    # 上限钳到 0.15，保证低阈值词（face/feet 等）默认就能出框
    world_conf = min(conf, 0.15)
    return {
        "mode": mode,
        "strength": strength,
        "margin": margin,
        "color_bgr": parse_hex_color(color),
        "classes": classes,
        "conf": conf,
        "asset": asset,
        "world_classes": world_classes,
        "world_conf": world_conf,
    }


def censor_regions(img, detections, cfg, stamp=None):
    """按 cfg 在 img 上就地打码，返回实际处理的区域数。

    stamp: mode="img" 时使用的遮挡图（BGR ndarray），按检测框等比例放大、
    居中裁剪至完全覆盖；缺失时该模式退化为纯色填充。
    """
    scale = max(img.shape[:2]) / 640.0
    margin = cfg["margin"] / 100.0
    mode, color = cfg["mode"], cfg["color_bgr"]
    classes = cfg["classes"]
    h_img, w_img = img.shape[:2]
    count = 0
    for d in detections:
        if d["class"] not in classes:
            continue
        x, y, w, h = d["box"]
        mx, my = int(w * margin), int(h * margin)
        x0, y0 = max(0, x - mx), max(0, y - my)
        x1, y1 = min(w_img, x + w + mx), min(h_img, y + h + my)
        if x1 <= x0 or y1 <= y0:
            continue
        bw, bh = x1 - x0, y1 - y0
        if mode == "solid":
            img[y0:y1, x0:x1] = color
        elif mode == "img":
            if stamp is not None and stamp.size:
                ih, iw = stamp.shape[:2]
                fit_scale = max(bw / iw, bh / ih)  # 等比例放大至完全覆盖
                nw = max(bw, int(round(iw * fit_scale)))
                nh = max(bh, int(round(ih * fit_scale)))
                interp = cv2.INTER_AREA if fit_scale < 1 else cv2.INTER_LINEAR
                big = cv2.resize(stamp, (nw, nh), interpolation=interp)
                cx = (nw - bw) // 2
                cy = (nh - bh) // 2
                img[y0:y1, x0:x1] = big[cy:cy + bh, cx:cx + bw]
            else:
                img[y0:y1, x0:x1] = color  # 未提供遮挡图片时退化为纯色
        elif mode == "mosaic":
            # 强度 1 -> 约 2px 细块，35 -> 约 24px，100 -> 64px（按 640 图折算，随图片尺寸缩放）
            block = max(2, round((2 + 0.62 * cfg["strength"]) * scale))
            small = cv2.resize(img[y0:y1, x0:x1],
                               (max(1, bw // block), max(1, bh // block)),
                               interpolation=cv2.INTER_LINEAR)
            img[y0:y1, x0:x1] = cv2.resize(small, (bw, bh),
                                           interpolation=cv2.INTER_NEAREST)
        elif mode == "blur":
            k = int(round((3 + 0.6 * cfg["strength"]) * scale))
            k = min(k, bw, bh)
            if k >= 3:
                if k % 2 == 0:
                    k -= 1
                img[y0:y1, x0:x1] = cv2.GaussianBlur(
                    img[y0:y1, x0:x1], (k, k), 0)
            else:
                img[y0:y1, x0:x1] = color  # 区域太小无法模糊，退化为纯色
        count += 1
    return count
