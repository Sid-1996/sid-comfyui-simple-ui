# history_api_test.py — P0 歷史 API 隔離測試（臨時 server + 臨時 DB + 合成 PNG）
#
# 不連接正式 7860/8188，不碰正式 DB／圖片／localStorage。
# 執行：python devtools/history_api_test.py
import http.client
import json
import os
import shutil
import socket
import socketserver
import struct
import sys
import tempfile
import threading
import unittest
import urllib.parse
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

TMP = tempfile.mkdtemp(prefix="history-api-test-")
DB = os.path.join(TMP, "data", "history.sqlite3")
BACKUPS = os.path.join(TMP, "backups")
OUT = os.path.join(TMP, "outputs")
os.makedirs(OUT)
# 正式 DB／設定完全不碰：所有路徑都在暫存目錄
os.environ["SIMPLE_UI_HISTORY_DB"] = DB
os.environ["SIMPLE_UI_HISTORY_BACKUP_DIR"] = BACKUPS
os.environ["COMFY_URL"] = "http://127.0.0.1:1"   # 一定連不上，comfy:false
import history_db as H
import server as S

# 資料目錄同樣指到暫存：金鑰檔、lora_settings.json、civitai_suggestions.json、logs 都跟著 DATA_DIR 走，
# 不覆寫就會指向使用者真實的 %LOCALAPPDATA%\SidSimpleUI（比照 lora_api_test.py）。
S.DATA_DIR = os.path.join(TMP, "data")
S._KEY_PATH = os.path.join(S.DATA_DIR, S.KEY_FILE_NAME)
S.LOG_DIR = os.path.join(TMP, "logs")


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)


def make_png(path, prompt=None):
    body = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 1, 8, 2, 0, 0, 0))
    if prompt is not None:
        body += chunk(b"tEXt", b"prompt\0" + prompt.encode())
    body += chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00\xff\x00\x00")) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(body)


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        class QuietServer(socketserver.TCPServer):
            allow_reuse_address = True
            def handle_error(self, request, client_address):
                # 測試用戶端刻意提前關閉連線；不視為產品錯誤
                pass
        cls.httpd = QuietServer(("127.0.0.1", cls.port), S.H)
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        # 每個測試用自己的 DB 與輸出資料夾，絕對不跨測試殘留
        self.tmp = tempfile.mkdtemp(prefix="history-api-case-")
        self.db = os.path.join(self.tmp, "data", "history.sqlite3")
        self.out = os.path.join(self.tmp, "outputs")
        os.makedirs(self.out)
        H.ensure_schema(self.db, os.path.join(self.tmp, "backups"))
        S.HISTORY_DB_PATH = self.db
        S.HISTORY_BACKUP_DIR = os.path.join(self.tmp, "backups")
        S.OUTPUT_DIR = self.out
        conn = H.open_db(self.db)
        self.root = H.add_root(conn, self.out, "ui_output", "test")
        H.confirm_root(conn, self.root["root_id"])
        conn.close()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def req(self, method, path, obj=None, guard=True, origin=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {}
        body = None
        if obj is not None:
            body = json.dumps(obj, ensure_ascii=False).encode()
            headers["Content-Type"] = "application/json"
        if guard:
            headers["X-SimpleUI"] = "1"
        if origin is not None:
            headers["Origin"] = origin
        c.request(method, path, body=body, headers=headers)
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, dict(r.getheaders()), data

    def js(self, method, path, obj=None, guard=True, origin=None):
        status, _, data = self.req(method, path, obj, guard, origin)
        try:
            return status, json.loads(data.decode("utf-8"))
        except Exception:
            return status, {}

    def payload(self, name="a.png", gen="gen-1"):
        return {
            "generation_id": gen, "at": 1000,
            "images": [{"filename": name, "subfolder": "", "type": "output"}],
            "prompt": "1girl", "neg": "bad", "sel": [{"t": "1girl", "w": 1}],
            "loras": [], "seed": 1, "steps": 25, "cfg": 6, "ckpt": "a",
            "w": 512, "h": 512,
        }

    def test_status_and_candidate_root_not_authorized(self):
        status, j = self.js("GET", "/api/history/status")
        self.assertEqual(status, 200)
        self.assertEqual(j["schemaVersion"], 1)
        status, j = self.js("GET", "/api/history/roots")
        self.assertEqual(status, 200)
        candidates = [r for r in j["roots"] if r["path"] == self.out]
        self.assertTrue(candidates)
        self.assertTrue(any(r["authorized"] and r["confirmed_at"] for r in j["roots"]))

    def test_candidate_from_output_dir_is_not_auto_authorized(self):
        # 新建第二個 root 當候選，確認 GET 不會自動授權
        other = os.path.join(self.tmp, "candidate")
        os.makedirs(other, exist_ok=True)
        status, j = self.js("POST", "/api/history/roots", {"path": other})
        self.assertEqual(status, 200)
        self.assertFalse(j["root"]["authorized"])
        self.assertIsNone(j["root"]["confirmed_at"])

    def test_ingest_pending_then_indexed_after_confirm(self):
        other = os.path.join(self.tmp, "pending-root")
        os.makedirs(other, exist_ok=True)
        status, j = self.js("POST", "/api/history/roots", {"path": other})
        rid = j["root"]["root_id"]
        make_png(os.path.join(other, "p.png"))
        payload = self.payload("p.png", "pending-api")
        status, j = self.js("POST", "/api/history/ingest", payload)
        self.assertEqual((status, j["status"]), (200, "pending_root"))
        status, j = self.js("POST", "/api/history/roots/confirm", {"root_id": rid})
        self.assertEqual(status, 200)
        status, j = self.js("POST", "/api/history/retry", {})
        self.assertEqual(j["retry"]["indexed"], 1)
        status, j = self.js("GET", "/api/history")
        self.assertEqual(j["history"]["count"], 1)

    def test_pagination_over_24_and_unique_generation_ids(self):
        for i in range(30):
            make_png(os.path.join(self.out, "p%02d.png" % i))
            st, j = self.js("POST", "/api/history/ingest", self.payload("p%02d.png" % i, "g%02d" % i))
            self.assertEqual(j["status"], "indexed")
        st, j = self.js("GET", "/api/history?limit=24")
        self.assertEqual(len(j["history"]["items"]), 24)
        self.assertIsNotNone(j["history"]["nextCursor"])
        cur = urllib.parse.quote(j["history"]["nextCursor"])
        st, j2 = self.js("GET", "/api/history?limit=24&cursor=" + cur)
        self.assertEqual(len(j2["history"]["items"]), 6)
        ids = [x["image_id"] for x in j["history"]["items"] + j2["history"]["items"]]
        self.assertEqual(len(set(ids)), 30)

    def test_image_read_by_id_only(self):
        make_png(os.path.join(self.out, "a.png"))
        st, j = self.js("POST", "/api/history/ingest", self.payload())
        iid = j["image_ids"][0]
        st, headers, data = self.req("GET", "/api/history/image/" + iid)
        self.assertEqual(st, 200)
        self.assertTrue(data.startswith(b"\x89PNG"))
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")
        # 前端任意絕對路徑一律 404，不退化成任意讀檔 API
        st, j = self.js("GET", "/api/history/image/" +
                        urllib.parse.quote(os.path.join(self.tmp, "outside.png"), safe=""))
        self.assertEqual(st, 404)
        st, j = self.js("GET", "/api/history/image/..%2F..%2Foutside.png")
        self.assertEqual(st, 404)

    def test_remove_and_user_meta(self):
        make_png(os.path.join(self.out, "a.png"))
        st, j = self.js("POST", "/api/history/ingest", self.payload())
        iid = j["image_ids"][0]
        st, j = self.js("POST", "/api/history/user-meta",
                        {"image_id": iid, "fields": {"favorite": 1, "note": "mine"}})
        self.assertEqual(j["user_meta"]["favorite"], 1)
        st, j = self.js("POST", "/api/history/" + iid + "/remove", {})
        self.assertEqual(j["status"], "removed")
        st, j = self.js("GET", "/api/history")
        self.assertEqual(j["history"]["count"], 0)
        st, j = self.js("GET", "/api/history/" + iid)
        self.assertEqual(j["item"]["user_meta"]["note"], "mine")
        st, j = self.js("POST", "/api/history/user-meta/reset", {"image_id": iid})
        self.assertEqual(j["user_meta"]["favorite"], 0)

    def test_rescan_and_legacy_migration(self):
        g = {
            "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "a"}},
            "2": {"class_type": "CLIPTextEncode", "inputs": {"text": "1girl, old", "clip": ["1", 1]}},
            "3": {"class_type": "CLIPTextEncode", "inputs": {"text": "bad", "clip": ["1", 1]}},
            "4": {"class_type": "EmptyLatentImage", "inputs": {"width": 512, "height": 512, "batch_size": 1}},
            "5": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "positive": ["2", 0],
                  "negative": ["3", 0], "latent_image": ["4", 0], "seed": 1, "steps": 20,
                  "cfg": 6, "sampler_name": "euler", "scheduler": "normal"}},
            "7": {"class_type": "SaveImage", "inputs": {"images": ["5", 0]}},
        }
        make_png(os.path.join(self.out, "old.png"), json.dumps(g))
        st, j = self.js("POST", "/api/history/rescan", {"batch": 100})
        self.assertEqual(j["rescan"]["added"], 1)
        self.assertEqual(j["rescan"]["parsed"], 1)
        item = {"url": "/comfy/view?filename=legacy.png&subfolder=&type=output",
                "filename": "legacy.png", "seed": 7, "sel": [{"t": "1girl", "w": 1}],
                "extra": "", "prompt": "legacy", "at": 99}
        make_png(os.path.join(self.out, "legacy.png"))
        st, j = self.js("POST", "/api/history/migrate", {"items": [item]})
        self.assertEqual(j["migration"]["migrated"], 1)
        st, stj = self.js("GET", "/api/history/status")
        self.assertEqual(stj["migration"]["status"], "done")
        st, j = self.js("GET", "/api/history")
        self.assertEqual(j["history"]["count"], 2)
        names = {x["filename"] for x in j["history"]["items"]}
        self.assertEqual(names, {"old.png", "legacy.png"})

    def test_write_guard(self):
        st, j = self.js("POST", "/api/history/ingest", None, guard=False)
        self.assertEqual((st, j["code"]), (403, "FORBIDDEN"))
        st, j = self.js("POST", "/api/history/ingest", None,
                        origin="http://evil.example")
        self.assertEqual((st, j["code"]), (403, "FORBIDDEN"))
        st, j = self.js("POST", "/api/history/ingest", self.payload(),
                        origin="http://127.0.0.1:%d" % self.port)
        self.assertEqual(st, 200)

    def test_delete_requires_comfy_confirmation_and_keeps_db(self):
        make_png(os.path.join(self.out, "a.png"))
        st, j = self.js("POST", "/api/history/ingest", self.payload())
        iid = j["image_ids"][0]
        st, j = self.js("POST", "/api/history/" + iid + "/delete", {})
        self.assertIn(st, (502, 409))
        self.assertFalse(j.get("ok"))
        self.assertTrue(os.path.isfile(os.path.join(self.out, "a.png")))
        conn = H.open_db(self.db)
        self.assertEqual(conn.execute(
            "SELECT status FROM images WHERE image_id=?", (iid,)).fetchone()[0], "ok")
        conn.close()


    def _spy_delete_core(self, calls, result=(200, {"ok": True, "status": "deleted"})):
        original = S.H._delete_file_core
        def spy(handler, data, **kw):
            calls.append(dict(data, expected_root=kw.get("expected_root")))
            return result
        S.H._delete_file_core = spy
        return original

    def test_history_delete_rejects_foreign_root_before_delete_core(self):
        external = os.path.join(self.tmp, "external")
        os.makedirs(external)
        make_png(os.path.join(external, "same.png"))
        st, j = self.js("POST", "/api/history/roots", {"path": external})
        rid = j["root"]["root_id"]
        self.js("POST", "/api/history/roots/confirm", {"root_id": rid})
        st, j = self.js("POST", "/api/history/ingest", self.payload("same.png", "foreign"))
        self.assertEqual(j["status"], "indexed")
        iid = j["image_ids"][0]
        make_png(os.path.join(self.out, "same.png"))   # 兩邊同相對路徑、同內容

        calls = []
        original = self._spy_delete_core(calls)
        try:
            st, j = self.js("POST", "/api/history/" + iid + "/delete", {})
        finally:
            S.H._delete_file_core = original
        self.assertEqual((st, j["code"]), (409, "ROOT_MISMATCH"))
        self.assertEqual(calls, [], "_delete_file_core 不可被呼叫")
        self.assertTrue(os.path.isfile(os.path.join(external, "same.png")))
        self.assertTrue(os.path.isfile(os.path.join(self.out, "same.png")))
        conn = H.open_db(self.db)
        self.assertEqual(conn.execute(
            "SELECT status FROM images WHERE image_id=?", (iid,)).fetchone()[0], "ok")
        conn.close()

    def test_history_delete_same_root_enters_existing_flow_with_mock(self):
        make_png(os.path.join(self.out, "same.png"))
        st, j = self.js("POST", "/api/history/ingest", self.payload("same.png", "same-root"))
        iid = j["image_ids"][0]
        calls = []
        original = self._spy_delete_core(calls)
        try:
            st, j = self.js("POST", "/api/history/" + iid + "/delete", {})
        finally:
            S.H._delete_file_core = original
        self.assertEqual(st, 200)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["filename"], "same.png")
        self.assertEqual(calls[0]["subfolder"], "")
        self.assertEqual(calls[0]["type"], "output")
        self.assertIsNotNone(calls[0]["expected_root"], "必須傳入 DB root 供 core 再比對")
        self.assertTrue(os.path.isfile(os.path.join(self.out, "same.png")))  # mock 沒有真的刪
        conn = H.open_db(self.db)
        self.assertEqual(conn.execute(
            "SELECT status FROM images WHERE image_id=?", (iid,)).fetchone()[0], "deleted")
        conn.close()

    def test_history_delete_rejects_unset_output_dir(self):
        make_png(os.path.join(self.out, "u.png"))
        st, j = self.js("POST", "/api/history/ingest", self.payload("u.png", "unset"))
        iid = j["image_ids"][0]
        calls = []
        original = self._spy_delete_core(calls)
        saved = S.OUTPUT_DIR
        try:
            S.OUTPUT_DIR = None
            st, j = self.js("POST", "/api/history/" + iid + "/delete", {})
        finally:
            S.OUTPUT_DIR = saved
            S.H._delete_file_core = original
        self.assertEqual((st, j["code"]), (409, "OUTPUT_DIR_UNSET"))
        self.assertEqual(calls, [])

    def test_history_delete_rejects_unauthorized_root(self):
        other = os.path.join(self.tmp, "unconfirmed")
        os.makedirs(other)
        make_png(os.path.join(other, "x.png"))
        st, j = self.js("POST", "/api/history/roots", {"path": other})
        rid = j["root"]["root_id"]
        conn = H.open_db(self.db)
        iid = "unauthorized-image"
        conn.execute(
            "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,indexed_at,status) "
            "VALUES (?,?,?,?,?,?,'ok')",
            (iid, rid, "x.png", H.location_key(rid, "x.png"), "x.png", H.now_ms()))
        conn.commit()
        conn.close()
        calls = []
        original = self._spy_delete_core(calls)
        try:
            st, j = self.js("POST", "/api/history/" + iid + "/delete", {})
        finally:
            S.H._delete_file_core = original
        self.assertEqual((st, j["code"]), (403, "ROOT_UNAUTHORIZED"))
        self.assertEqual(calls, [])
        self.assertTrue(os.path.isfile(os.path.join(other, "x.png")))


    def test_history_delete_race_changes_output_dir_before_core_snapshot(self):
        """競態：通過初始 root 比對後，另一請求把 OUTPUT_DIR 改到 root B。

        core 必須在 snapshot OUTPUT_DIR 後再次比對 expected_root 並拒絕，
        且不得呼叫 _view_status / /view / hash / recycle。
        """
        root_b = os.path.join(self.tmp, "race-root-b")
        os.makedirs(root_b)
        make_png(os.path.join(self.out, "same.png"))       # root A（OUTPUT_DIR）
        st, j = self.js("POST", "/api/history/ingest", self.payload("same.png", "race"))
        self.assertEqual(j["status"], "indexed")
        iid = j["image_ids"][0]
        make_png(os.path.join(root_b, "same.png"))         # root B 同名檔案

        view_calls = []
        def view_spy(handler, q):
            view_calls.append(q)
            return "present", None, ""
        original_core = S.H._delete_file_core
        original_view = S.H._view_status
        saved_out_dir = S.OUTPUT_DIR
        entered = []
        def race_spy(handler, data, **kw):
            entered.append(kw.get("expected_root"))
            S.OUTPUT_DIR = root_b                          # 另一請求改變 OUTPUT_DIR
            return original_core(handler, data, **kw)
        S.H._delete_file_core = race_spy
        S.H._view_status = view_spy
        try:
            st, j = self.js("POST", "/api/history/" + iid + "/delete", {})
        finally:
            S.H._delete_file_core = original_core
            S.H._view_status = original_view
            S.OUTPUT_DIR = saved_out_dir

        self.assertEqual((st, j["code"]), (409, "ROOT_MISMATCH"))
        self.assertEqual(len(entered), 1, "core 確實被進入（初始比對已通過）")
        self.assertIsNotNone(entered[0])
        self.assertEqual(view_calls, [], "_view_status 不可被呼叫")
        self.assertTrue(os.path.isfile(os.path.join(self.out, "same.png")))
        self.assertTrue(os.path.isfile(os.path.join(root_b, "same.png")))
        conn = H.open_db(self.db)
        self.assertEqual(conn.execute(
            "SELECT status FROM images WHERE image_id=?", (iid,)).fetchone()[0], "ok")
        conn.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
