"""靜態檔服務回歸測試：gzip 壓縮、ETag／304、Cache-Control 契約。

自起隔離的 server.py（隨機 Port + 暫存 LOCALAPPDATA），不碰正式 7860、
不讀寫使用者資料。只用 Python 標準庫。
"""

import gzip
import http.client
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class StaticServingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        env = dict(os.environ)
        # DATA_DIR 的優先來源；指到暫存目錄，避免碰到使用者真正的設定與歷史 DB
        env["LOCALAPPDATA"] = cls.tmp.name
        env["APPDATA"] = cls.tmp.name
        cls.port = _free_port()
        env["SIMPLE_UI_PORT"] = str(cls.port)
        cls.proc = subprocess.Popen(
            [sys.executable, os.path.join(ROOT, "server.py")],
            cwd=ROOT, env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.time() + 30
        while time.time() < deadline:
            try:
                with socket.create_connection(("127.0.0.1", cls.port), timeout=0.5):
                    return
            except OSError:
                if cls.proc.poll() is not None:
                    raise RuntimeError("server.py 提早結束（exit %s）" % cls.proc.returncode)
                time.sleep(0.1)
        raise RuntimeError("server.py 未在時限內啟動")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(15)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
            cls.proc.wait(15)
        cls.tmp.cleanup()

    def _get(self, path, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        try:
            conn.request("GET", path, headers=headers or {})
            resp = conn.getresponse()
            return resp.status, {k.lower(): v for k, v in resp.getheaders()}, resp.read()
        finally:
            conn.close()

    def _read_repo(self, rel):
        with open(os.path.join(ROOT, rel), "rb") as f:
            return f.read()

    def test_gzip_when_accepted(self):
        status, headers, body = self._get("/app.js", {"Accept-Encoding": "gzip"})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("content-encoding"), "gzip")
        self.assertIn("accept-encoding", headers.get("vary", "").lower())
        self.assertEqual(gzip.decompress(body), self._read_repo("app.js"))

    def test_no_gzip_without_accept_encoding(self):
        status, headers, body = self._get("/app.js")
        self.assertEqual(status, 200)
        self.assertNotIn("content-encoding", headers)
        self.assertEqual(body, self._read_repo("app.js"))

    def test_gzip_q_zero_is_refused(self):
        status, headers, body = self._get("/app.js", {"Accept-Encoding": "gzip;q=0, *"})
        self.assertEqual(status, 200)
        self.assertNotIn("content-encoding", headers)
        self.assertEqual(body, self._read_repo("app.js"))

    def test_etag_304(self):
        status, headers, _ = self._get("/app.js", {"Accept-Encoding": "gzip"})
        self.assertEqual(status, 200)
        etag = headers.get("etag")
        self.assertTrue(etag)
        status, headers2, body = self._get("/app.js", {"If-None-Match": etag})
        self.assertEqual(status, 304)
        self.assertEqual(body, b"")
        self.assertEqual(headers2.get("etag"), etag)

    def test_html_stays_no_store(self):
        status, headers, _ = self._get("/")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("cache-control"), "no-store")

    def test_image_cacheable_with_validator(self):
        asset_dir = os.path.join(ROOT, "assets")
        name = None
        for entry in sorted(os.listdir(asset_dir)) if os.path.isdir(asset_dir) else []:
            if os.path.splitext(entry)[1].lower() in (".png", ".webp", ".jpg", ".jpeg", ".svg", ".ico", ".woff2"):
                name = entry
                break
        if not name:
            self.skipTest("assets/ 沒有可測的靜態資產")
        path = "/assets/" + name
        status, headers, _ = self._get(path)
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("cache-control"), "public, max-age=3600")
        etag = headers.get("etag")
        self.assertTrue(etag)
        status, _, body = self._get(path, {"If-None-Match": etag})
        self.assertEqual(status, 304)
        self.assertEqual(body, b"")


if __name__ == "__main__":
    unittest.main(verbosity=2)
