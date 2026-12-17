# history_search_test.py — 歷史庫關鍵字搜尋的隔離測試（臨時 server + 臨時 DB）
#
# 不連接正式 7860/8188，不碰正式 DB／圖片／localStorage。
# 涵蓋：檔名命中、Positive Prompt 命中、補充描述命中、無結果、
#       cursor 分頁與搜尋條件一致、特殊字元保持字面意義、空白關鍵字、長度上限。
# 執行：python devtools/history_search_test.py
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

TMP = tempfile.mkdtemp(prefix="history-search-test-")
DB = os.path.join(TMP, "data", "history.sqlite3")
BACKUPS = os.path.join(TMP, "backups")
OUT = os.path.join(TMP, "outputs")
os.makedirs(OUT)
os.environ["SIMPLE_UI_HISTORY_DB"] = DB
os.environ["SIMPLE_UI_HISTORY_BACKUP_DIR"] = BACKUPS
os.environ["COMFY_URL"] = "http://127.0.0.1:1"   # 一定連不上，comfy:false
import history_db as H
import server as S


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)


def make_png(path):
    body = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 1, 8, 2, 0, 0, 0))
    body += chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00\xff\x00\x00")) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(body)


# 固定測試資料：檔名 / Positive Prompt / 補充描述各放不同關鍵字，
# 這樣可以分辨命中的是哪一個欄位。
ROWS = [
    ("sunset.png", "1girl, sunset, beach", "yellow dress"),
    ("red.png", "1girl, red hair", "cat ears"),
    ("mountain.png", "landscape, mountain", "fog"),
    ("50%_off.png", "discount art", "sale sticker"),
    ("a_b.png", "underscore art", "plain"),
    ("axb.png", "wildcard trap", "plain"),
]


class SearchTestBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.port = free_port()

        class QuietServer(socketserver.TCPServer):
            allow_reuse_address = True

            def handle_error(self, request, client_address):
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
        self.tmp = tempfile.mkdtemp(prefix="history-search-case-")
        self.db = os.path.join(self.tmp, "data", "history.sqlite3")
        self.out = os.path.join(self.tmp, "outputs")
        os.makedirs(self.out)
        H.ensure_schema(self.db, os.path.join(self.tmp, "backups"))
        S.HISTORY_DB_PATH = self.db
        S.HISTORY_BACKUP_DIR = os.path.join(self.tmp, "backups")
        S.OUTPUT_DIR = self.out
        conn = H.open_db(self.db)
        root = H.add_root(conn, self.out, "ui_output", "test")
        H.confirm_root(conn, root["root_id"])
        conn.close()
        self.ingest_all()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def payload(self, name, prompt, extra, gen):
        return {
            "generation_id": gen, "at": 1000,
            "images": [{"filename": name, "subfolder": "", "type": "output"}],
            "prompt": prompt, "neg": "bad", "extra": extra,
            "sel": [{"t": "1girl", "w": 1}], "loras": [], "seed": 1,
            "steps": 25, "cfg": 6, "ckpt": "a", "w": 512, "h": 512,
        }

    def ingest_all(self):
        for i, (name, prompt, extra) in enumerate(ROWS):
            make_png(os.path.join(self.out, name))
            st, j = self.js("POST", "/api/history/ingest", self.payload(name, prompt, extra, "g%02d" % i))
            self.assertEqual(j["status"], "indexed", name)

    def req(self, method, path, obj=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"X-SimpleUI": "1"}
        body = None
        if obj is not None:
            body = json.dumps(obj, ensure_ascii=False).encode()
            headers["Content-Type"] = "application/json"
        c.request(method, path, body=body, headers=headers)
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, data

    def js(self, method, path, obj=None):
        status, data = self.req(method, path, obj)
        try:
            return status, json.loads(data.decode("utf-8"))
        except Exception:
            return status, {}

    def search(self, q, limit=30, cursor=None):
        qs = {"limit": str(limit)}
        if q is not None:
            qs["q"] = q
        if cursor:
            qs["cursor"] = cursor
        st, j = self.js("GET", "/api/history?" + urllib.parse.urlencode(qs))
        self.assertEqual(st, 200)
        return j["history"]

    def names(self, history):
        return sorted(x["filename"] for x in history["items"])


class ApiSearchTests(SearchTestBase):
    def test_search_by_filename(self):
        h = self.search("sunset")
        self.assertEqual(self.names(h), ["sunset.png"])

    def test_search_by_positive_prompt(self):
        h = self.search("beach")
        self.assertEqual(self.names(h), ["sunset.png"])
        h = self.search("red hair")
        self.assertEqual(self.names(h), ["red.png"])

    def test_search_by_extra_description(self):
        h = self.search("yellow dress")
        self.assertEqual(self.names(h), ["sunset.png"])
        h = self.search("cat ears")
        self.assertEqual(self.names(h), ["red.png"])

    def test_search_no_result(self):
        h = self.search("nothing-matches-this")
        self.assertEqual(h["items"], [])
        self.assertEqual(h["count"], 0)
        self.assertIsNone(h["nextCursor"])

    def test_search_matches_multiple_columns(self):
        # "1girl" 同時在兩筆的 Positive Prompt 裡
        h = self.search("1girl")
        self.assertEqual(self.names(h), ["red.png", "sunset.png"])

    def test_search_cursor_pagination_keeps_condition(self):
        page1 = self.search("1girl", limit=1)
        self.assertEqual(len(page1["items"]), 1)
        self.assertIsNotNone(page1["nextCursor"])
        page2 = self.search("1girl", limit=1, cursor=page1["nextCursor"])
        self.assertEqual(len(page2["items"]), 1)
        ids = [x["image_id"] for x in page1["items"] + page2["items"]]
        self.assertEqual(len(set(ids)), 2, "兩頁不可重疊")
        names = sorted(x["filename"] for x in page1["items"] + page2["items"])
        self.assertEqual(names, ["red.png", "sunset.png"])
        # 最後一頁沒有下一頁（nextCursor 為 None）
        self.assertIsNone(page2["nextCursor"])

    def test_search_cursor_does_not_leak_other_rows(self):
        # cursor 來自一般列表時，帶上 q 後結果仍必須符合 q
        every = self.search("", limit=2)
        self.assertIsNotNone(every["nextCursor"])
        h = self.search("1girl", limit=30, cursor=every["nextCursor"])
        for it in h["items"]:
            self.assertIn(it["filename"], ("red.png", "sunset.png"))

    def test_percent_is_literal_not_wildcard(self):
        # "50%_off.png" 一定要命中；"axb.png" 等沒有 % 的檔案不可被 % 萬用字元帶出來
        h = self.search("50%")
        self.assertEqual(self.names(h), ["50%_off.png"])

    def test_underscore_is_literal_not_wildcard(self):
        h = self.search("a_b")
        self.assertEqual(self.names(h), ["a_b.png"])

    def test_backslash_is_literal(self):
        h = self.search("\\")
        self.assertEqual(h["items"], [], "沒有含反斜線的檔案時不可誤中")

    def test_blank_query_is_same_as_no_query(self):
        every = self.search("")
        blank = self.search("   ")
        self.assertEqual(self.names(blank), self.names(every))
        self.assertEqual(len(blank["items"]), len(ROWS))

    def test_query_length_is_capped(self):
        long_prompt = "y" * 300
        make_png(os.path.join(self.out, "long.png"))
        st, j = self.js("POST", "/api/history/ingest",
                        self.payload("long.png", long_prompt, "", "long"))
        self.assertEqual(j["status"], "indexed")
        h = self.search("y" * 300)
        self.assertEqual(self.names(h), ["long.png"])
        # 超過 200 字的查詢不可讓後端出錯
        h2 = self.search("q" * 500)
        self.assertEqual(h2["items"], [])

    def test_search_uses_database_not_loaded_page(self):
        # 前端只載入 30 筆；搜尋必須能命中第 31 筆以後的資料
        conn = H.open_db(self.db)
        try:
            for i in range(40):
                name = "bulk%02d.png" % i
                make_png(os.path.join(self.out, name))
                H.ingest(conn, self.payload(name, "bulkprompt %02d" % i, "", "bulk%02d" % i))
            conn.commit()
        finally:
            conn.close()
        page = self.search("", limit=30)
        self.assertEqual(len(page["items"]), 30)
        h = self.search("bulkprompt 39")
        self.assertEqual(self.names(h), ["bulk39.png"])


class DbSearchTests(SearchTestBase):
    def conn(self):
        return H.open_db(self.db)

    def test_list_images_filters_by_columns(self):
        conn = self.conn()
        try:
            self.assertEqual([x["filename"] for x in H.list_images(conn, q="sunset")["items"]],
                             ["sunset.png"])
            self.assertEqual([x["filename"] for x in H.list_images(conn, q="beach")["items"]],
                             ["sunset.png"])
            self.assertEqual([x["filename"] for x in H.list_images(conn, q="yellow dress")["items"]],
                             ["sunset.png"])
            self.assertEqual(H.list_images(conn, q="zzz-nope")["items"], [])
        finally:
            conn.close()

    def test_list_images_blank_query_returns_all(self):
        conn = self.conn()
        try:
            self.assertEqual(len(H.list_images(conn, q="")["items"]), len(ROWS))
            self.assertEqual(len(H.list_images(conn, q="  ")["items"]), len(ROWS))
        finally:
            conn.close()

    def test_list_images_escapes_wildcards(self):
        conn = self.conn()
        try:
            self.assertEqual([x["filename"] for x in H.list_images(conn, q="50%")["items"]],
                             ["50%_off.png"])
            self.assertEqual([x["filename"] for x in H.list_images(conn, q="a_b")["items"]],
                             ["a_b.png"])
        finally:
            conn.close()

    def test_list_images_cursor_keeps_condition(self):
        conn = self.conn()
        try:
            p1 = H.list_images(conn, limit=1, q="1girl")
            self.assertEqual(len(p1["items"]), 1)
            p2 = H.list_images(conn, limit=1, q="1girl", cursor=p1["nextCursor"])
            self.assertEqual(len(p2["items"]), 1)
            names = sorted([p1["items"][0]["filename"], p2["items"][0]["filename"]])
            self.assertEqual(names, ["red.png", "sunset.png"])
        finally:
            conn.close()

    def test_search_term_helper(self):
        self.assertEqual(H._history_search_term("  abc  "), "abc")
        self.assertEqual(H._history_search_term(""), "")
        self.assertEqual(H._history_search_term(None), "")
        self.assertEqual(len(H._history_search_term("x" * 500)), 200)

    def test_escape_like_helper(self):
        self.assertEqual(H._escape_like("50%"), "50\\%")
        self.assertEqual(H._escape_like("a_b"), "a\\_b")
        self.assertEqual(H._escape_like("a\\b"), "a\\\\b")
        self.assertEqual(H._escape_like("plain"), "plain")


if __name__ == "__main__":
    unittest.main(verbosity=2)
