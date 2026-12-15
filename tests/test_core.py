"""Lightweight unit tests for CI (runs without downloading 100MB+ ONNX weights)."""
import os
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
sys.path.insert(0, str(APP_DIR))

from app_paths import get_app_root, host_allowed, imread_unicode, imwrite_unicode  # noqa: E402
from censor_core import build_cfg, censor_regions, parse_hex_color  # noqa: E402
from media_core import _stride  # noqa: E402
from yolo_world import expand_words, normalize_world_classes  # noqa: E402


class TestCore(unittest.TestCase):
    def test_parse_hex_color(self):
        self.assertEqual(parse_hex_color("#ffffff"), (255, 255, 255))
        self.assertEqual(parse_hex_color("ff0000"), (0, 0, 255))
        self.assertEqual(parse_hex_color("#0f0"), (0, 255, 0))
        self.assertEqual(parse_hex_color("invalid"), (0, 0, 0))

    def test_build_cfg_clamping(self):
        self.assertEqual(build_cfg(mode="invalid")["mode"], "mosaic")
        self.assertEqual(build_cfg(strength=999)["strength"], 100)
        self.assertEqual(build_cfg(strength=-5)["strength"], 1)
        self.assertEqual(build_cfg(strength="bad")["strength"], 35)
        self.assertEqual(build_cfg(margin=999)["margin"], 60)
        self.assertEqual(build_cfg(margin=-1)["margin"], 0)
        self.assertGreaterEqual(build_cfg(conf=-1)["conf"], 0.04)
        self.assertLessEqual(build_cfg(conf=5)["conf"], 0.9)
        self.assertTrue(len(build_cfg(classes=["all"])["classes"]) >= 18)

    def test_censor_regions_modes(self):
        import cv2
        base = np.full((120, 160, 3), 80, dtype=np.uint8)
        cv2.rectangle(base, (55, 45), (105, 75), (20, 180, 220), -1)
        cv2.putText(base, "X", (65, 70), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (250, 250, 250), 2)
        det = [{"class": "FEMALE_GENITALIA_EXPOSED", "score": 0.95, "box": [50, 40, 60, 40]}]
        for mode in ("mosaic", "blur", "solid", "img"):
            img = base.copy()
            cfg = build_cfg(mode=mode, strength=40, margin=5, color="#112233")
            stamp = base if mode == "img" else None
            hit = censor_regions(img, det, cfg, stamp=stamp)
            self.assertEqual(hit, 1)
            self.assertGreater(float(np.abs(img[40:80, 50:110].astype(int) - base[40:80, 50:110]).mean()), 0.5)
            self.assertEqual(float(np.abs(img[:10, :10].astype(int) - base[:10, :10]).mean()), 0.0)

    def test_host_allowed_ssrf_guard(self):
        self.assertTrue(host_allowed("https://github.com/notAI-tech/NudeNet/releases/download/v3.4-weights/640m.onnx"))
        self.assertTrue(host_allowed("https://hf-mirror.com/zhangsongbo365/nudenet_onnx/resolve/main/640m.onnx"))
        self.assertFalse(host_allowed("http://127.0.0.1:8080/test"))
        self.assertFalse(host_allowed("http://localhost/test"))
        self.assertFalse(host_allowed("http://169.254.169.254/latest"))
        self.assertFalse(host_allowed("file:///etc/passwd"))

    def test_unicode_image_io(self):
        img = np.full((32, 48, 3), (40, 120, 200), dtype=np.uint8)
        with tempfile.TemporaryDirectory() as tmp:
            p = os.path.join(tmp, "测试图像_示例.png")
            self.assertTrue(imwrite_unicode(p, img))
            loaded = imread_unicode(p)
            self.assertIsNotNone(loaded)
            self.assertEqual(loaded.shape, img.shape)

    def test_yolo_world_words_and_stride(self):
        words = normalize_world_classes(" Face, foot , face, ")
        self.assertEqual(words, ["face", "foot"])
        self.assertIn("feet", expand_words(words))
        self.assertGreaterEqual(_stride("video", 30), 1)
        self.assertGreaterEqual(_stride("gif", 20), 1)

    def test_app_root_env_override(self):
        old = os.environ.get("HCHIMAO_HOME")
        try:
            os.environ["HCHIMAO_HOME"] = str(ROOT)
            self.assertEqual(Path(get_app_root()), ROOT.resolve())
        finally:
            if old is None:
                os.environ.pop("HCHIMAO_HOME", None)
            else:
                os.environ["HCHIMAO_HOME"] = old


if __name__ == "__main__":
    unittest.main()
