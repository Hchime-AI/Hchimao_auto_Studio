"""Unit tests for V3.0.0 modular backend (auth, workspace, native_dialogs, vision_api, server)."""
import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer

APP_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "app"))
if APP_DIR not in sys.path:
    sys.path.insert(0, APP_DIR)

import auth
import native_dialogs
import vision_api
import workspace


class TestAuthModule(unittest.TestCase):
    def test_password_hash_and_session(self):
        with tempfile.TemporaryDirectory() as tmp:
            users_path = os.path.join(tmp, "users.json")
            sess_path = os.path.join(tmp, "sessions.json")
            h = auth.pwd_hash("secret123")
            self.assertTrue(auth.pwd_ok("secret123", h))
            self.assertFalse(auth.pwd_ok("wrong", h))
            auth.auth_save(users_path, {"users": [{"id": "u1", "name": "alice", "pwd": h, "lang": "en"}]})
            tok = auth.sess_new(sess_path, "u1")
            user = auth.auth_user_by_token(sess_path, users_path, tok)
            self.assertIsNotNone(user)
            self.assertEqual(user["name"], "alice")
            auth.sess_drop(sess_path, tok)
            self.assertIsNone(auth.auth_user_by_token(sess_path, users_path, tok))


class TestVisionApiModule(unittest.TestCase):
    def test_prompt_normalization_cn_en(self):
        terms = vision_api.normalize_prompt_terms("人脸, 水印，tattoo; license plate、二维码")
        self.assertIn("face", terms)
        self.assertIn("watermark", terms)
        self.assertIn("tattoo", terms)
        self.assertIn("license plate", terms)
        self.assertIn("qr code", terms)

    def test_parse_vision_boxes_norm1000(self):
        raw = '```json\n{"regions":[{"label":"face","bbox":[100,200,500,600]}]}\n```'
        dets = vision_api.parse_vision_boxes(raw, 2000, 1000, coord_format="auto")
        self.assertEqual(len(dets), 1)
        self.assertEqual(dets[0]["class"], "API:face")
        self.assertEqual(dets[0]["box"], [200, 200, 800, 400])

    def test_parse_vision_boxes_norm01(self):
        raw = '[{"label":"logo","bbox":[0.1,0.2,0.4,0.6]}]'
        dets = vision_api.parse_vision_boxes(raw, 1000, 500, coord_format="auto")
        self.assertEqual(len(dets), 1)
        self.assertEqual(dets[0]["box"], [100, 100, 300, 200])

    def test_parse_vision_boxes_pixel_clamped(self):
        raw = '{"regions":[{"label":"text","bbox":[-10,20,9999,300]}]}'
        dets = vision_api.parse_vision_boxes(raw, 800, 600, coord_format="pixel")
        self.assertEqual(len(dets), 1)
        self.assertEqual(dets[0]["box"], [0, 20, 800, 280])

    def test_config_roundtrip_masks_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            cfg_path = os.path.join(tmp, "vision.json")
            saved = vision_api.save_vision_config(cfg_path, {"engine": "api", "api_key": "sk-secret-9876", "prompt": "face"})
            self.assertEqual(saved["api_key"], "sk-secret-9876")
            pub = vision_api.public_vision_config(saved)
            self.assertNotIn("api_key", pub)
            self.assertTrue(pub["api_key_set"])
            self.assertIn("9876", pub["api_key_hint"])
            kept = vision_api.save_vision_config(cfg_path, {"api_key": "__KEEP__", "prompt": "watermark"})
            self.assertEqual(kept["api_key"], "sk-secret-9876")
            self.assertEqual(kept["prompt"], "watermark")


class TestNativeDialogsAndWorkspace(unittest.TestCase):
    def test_list_quick_roots(self):
        roots = native_dialogs.list_quick_roots()
        self.assertTrue(isinstance(roots, list))
        self.assertGreater(len(roots), 0)
        self.assertTrue(all("label" in r and "path" in r for r in roots))

    def test_workspace_safe_rel_blocks_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            ws = {"path": tmp}
            self.assertIsNone(workspace.ws_safe_rel(ws, "../etc/passwd"))
            self.assertEqual(
                os.path.normcase(workspace.ws_safe_rel(ws, "batch/a.png")),
                os.path.normcase(os.path.join(tmp, "batch", "a.png")),
            )


class TestStaticAndApiRoutes(unittest.TestCase):
    def test_http_routes_with_auth_and_static_files(self):
        import webui

        srv = ThreadingHTTPServer(("127.0.0.1", 0), webui.Handler)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            conn.request("GET", "/")
            r = conn.getresponse()
            html = r.read().decode("utf-8")
            self.assertEqual(r.status, 200)
            self.assertIn("Hchimao Studio V" + webui.APP_VERSION, html)

            conn.request("GET", "/static/js/i18n.js")
            rj = conn.getresponse()
            js = rj.read().decode("utf-8")
            self.assertEqual(rj.status, 200)
            self.assertIn("window.__TR__", js)

            # Unauthenticated API requests must be rejected
            conn.request("GET", "/api/fs/roots")
            ra = conn.getresponse()
            ra.read()
            self.assertEqual(ra.status, 401)

            # Register / login temporary session and test V3.0.0 routes
            with tempfile.TemporaryDirectory() as tmp:
                orig_users = webui._server.USERS_PATH
                orig_sess = webui._server.SESS_PATH
                orig_vcfg = webui._server.VISION_CFG_PATH
                webui._server.USERS_PATH = os.path.join(tmp, "users.json")
                webui._server.SESS_PATH = os.path.join(tmp, "sessions.json")
                webui._server.VISION_CFG_PATH = os.path.join(tmp, "vision.json")
                try:
                    reg_body = json.dumps({"name": "tester", "pwd": "pass1234", "code": webui.REG_CODE})
                    conn.request("POST", "/api/auth/register", body=reg_body, headers={"Content-Type": "application/json"})
                    rr = json.loads(conn.getresponse().read().decode("utf-8"))
                    self.assertTrue(rr["ok"])
                    tok = rr["token"]
                    hdrs = {"X-Auth-Token": tok, "Content-Type": "application/json"}

                    conn.request("GET", "/api/fs/roots", headers=hdrs)
                    r_roots = json.loads(conn.getresponse().read().decode("utf-8"))
                    self.assertTrue(len(r_roots["roots"]) > 0)

                    conn.request("GET", "/api/vision/catalog", headers=hdrs)
                    r_cat = json.loads(conn.getresponse().read().decode("utf-8"))
                    self.assertIn("local_presets", r_cat)
                    self.assertIn("api_presets", r_cat)

                    conn.request(
                        "POST",
                        "/api/vision/config",
                        body=json.dumps({"engine": "api", "api_preset": "qwen_vl", "prompt": "face, watermark"}),
                        headers=hdrs,
                    )
                    r_cfg = json.loads(conn.getresponse().read().decode("utf-8"))
                    self.assertTrue(r_cfg["ok"])
                    self.assertEqual(r_cfg["config"]["engine"], "api")
                    self.assertEqual(r_cfg["config"]["prompt"], "face, watermark")
                finally:
                    webui._server.USERS_PATH = orig_users
                    webui._server.SESS_PATH = orig_sess
                    webui._server.VISION_CFG_PATH = orig_vcfg
            conn.close()
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
