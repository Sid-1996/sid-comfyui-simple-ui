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

# Windows CI runner 的 stdout 預設是 cp1252，失敗訊息含中文時會 UnicodeEncodeError；
# 固定成 UTF-8（唯讀設定，不影響產品行為）。
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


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
        # 子行程的 stdout 會被導向檔案（不是 console），Windows 下 Python 會退回
        # 系統 ANSI 編碼（cp1252），server.py 啟動時印中文會 UnicodeEncodeError 而
        # 直接 exit 1。明確指定 UTF-8，讓這個測試不依賴 runner 的當地編碼。
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUTF8"] = "1"
        # server.py 的 stderr 收進暫存檔：啟動失敗時要能看到真正的錯誤原因，
        # 而不是只有一句「提早結束」。
        cls.log_path = os.path.join(cls.tmp.name, "server-stderr.log")
        cls.log_file = open(cls.log_path, "wb")
        cls.proc = subprocess.Popen(
            [sys.executable, os.path.join(ROOT, "server.py")],
            cwd=ROOT, env=env,
            stdout=subprocess.DEVNULL, stderr=cls.log_file)
        deadline = time.time() + 30
        while time.time() < deadline:
            try:
                with socket.create_connection(("127.0.0.1", cls.port), timeout=0.5):
                    return
            except OSError:
                if cls.proc.poll() is not None:
                    raise RuntimeError("server.py 提早結束（exit %s）\n%s" % (
                        cls.proc.returncode, cls._read_log()))
                time.sleep(0.1)
        raise RuntimeError("server.py 未在時限內啟動")

    @classmethod
    def _read_log(cls):
        try:
            with open(cls.log_path, "r", encoding="utf-8", errors="replace") as fh:
                return fh.read().strip() or "（server.py 沒有輸出任何 stderr）"
        except OSError:
            return "（讀不到 server.py 的 stderr 暫存檔）"

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(15)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
            cls.proc.wait(15)
        try:
            cls.log_file.close()
        except Exception:
            pass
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
