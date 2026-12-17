# history_dimensions_test.py — 生成尺寸寫入契約隔離測試
#
# 只用暫存目錄、獨立 SQLite DB 與合成 PNG；不碰正式 DB／圖片／localStorage／服務。
# 執行：python devtools/history_dimensions_test.py
import math
import os
import shutil
import struct
import sys
import tempfile
import unittest
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
import history_db as H


def _chunk(tag, data):
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def _make_png(path):
    body = b"\x89PNG\r\n\x1a\n"
    body += _chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 1, 8, 2, 0, 0, 0))
    body += _chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00\xff\x00\x00"))
    body += _chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(body)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="history-dimensions-test-")
        self.db = os.path.join(self.tmp, "data", "history.sqlite3")
        self.backups = os.path.join(self.tmp, "backups")
        self.root = os.path.join(self.tmp, "outputs")
        os.makedirs(self.root)
        H.ensure_schema(self.db, self.backups)
        self.conn = H.open_db(self.db)
        rec = H.add_root(self.conn, self.root, "user_added", "test")
        H.confirm_root(self.conn, rec["root_id"])

    def tearDown(self):
        self.conn.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def png(self, name):
        path = os.path.join(self.root, name)
        _make_png(path)
        return path

    def payload(self, name, gen, **extra):
        p = {
            "generation_id": gen, "at": 1_790_000_000_000,
            "images": [{"filename": name, "subfolder": "", "type": "output"}],
            "prompt": "1girl", "neg": "bad", "sel": [], "loras": [],
        }
        p.update(extra)
        return p

    def gen_row(self, filename):
        return self.conn.execute(
            "SELECT g.width, g.height FROM generation g JOIN images i ON i.image_id=g.image_id "
            "WHERE i.filename=?", (filename,)).fetchone()

    def img_row(self, filename):
        return self.conn.execute(
            "SELECT width, height FROM images WHERE filename=?", (filename,)).fetchone()

    def item(self, filename):
        for it in H.list_images(self.conn)["items"]:
            if it["filename"] == filename:
                return it
        return None


class DimensionContract(Base):
    def test_canonical_width_height_saved(self):
        self.png("a.png")
        out = H.ingest(self.conn, self.payload("a.png", "g1", width=1024, height=1216))
        self.assertEqual(out["status"], "indexed")
        row = self.gen_row("a.png")
        self.assertEqual(row["width"], 1024)
        self.assertEqual(row["height"], 1216)
        img = self.img_row("a.png")
        self.assertEqual(img["width"], 1024)
        self.assertEqual(img["height"], 1216)

    def test_legacy_w_h_alias_is_accepted(self):
        self.png("b.png")
        H.ingest(self.conn, self.payload("b.png", "g2", w=832, h=1216))
        row = self.gen_row("b.png")
        self.assertEqual(row["width"], 832)
        self.assertEqual(row["height"], 1216)

    def test_canonical_wins_over_alias(self):
        self.png("c.png")
        H.ingest(self.conn, self.payload("c.png", "g3", width=1024, height=1024, w=999, h=999))
        row = self.gen_row("c.png")
        self.assertEqual(row["width"], 1024)
        self.assertEqual(row["height"], 1024)

    def test_invalid_dimensions_are_not_written(self):
        bads = [0, -1, "1024", None, True, 12.5, 10 ** 9]
        for i, bad in enumerate(bads):
            name = "bad%d.png" % i
            self.png(name)
            H.ingest(self.conn, self.payload(name, "gb%d" % i, width=bad, height=bad))
            row = self.gen_row(name)
            self.assertIsNone(row["width"], "width 不可寫入 %r" % (bad,))
            self.assertIsNone(row["height"], "height 不可寫入 %r" % (bad,))
            img = self.img_row(name)
            self.assertIsNone(img["width"])
            self.assertIsNone(img["height"])

    def test_missing_dimensions_are_not_written(self):
        self.png("d.png")
        H.ingest(self.conn, self.payload("d.png", "g4"))
        row = self.gen_row("d.png")
        self.assertIsNone(row["width"])
        self.assertIsNone(row["height"])

    def test_list_item_exposes_size(self):
        self.png("e.png")
        H.ingest(self.conn, self.payload("e.png", "g5", width=1024, height=832))
        items = H.list_images(self.conn)["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["w"], 1024)
        self.assertEqual(items[0]["h"], 832)

    def test_payload_values_contract(self):
        vals = H._payload_values({"generation_id": "g", "width": 1024, "height": 832})
        self.assertEqual(vals["width"], 1024)
        self.assertEqual(vals["height"], 832)
        legacy = H._payload_values({"generation_id": "g", "w": 512, "h": 768})
        self.assertEqual(legacy["width"], 512)
        self.assertEqual(legacy["height"], 768)
        empty = H._payload_values({"generation_id": "g"})
        self.assertIsNone(empty["width"])
        self.assertIsNone(empty["height"])


class DimensionDisplay(Base):
    """歷史卡與燈箱顯示的尺寸來源：images 缺尺寸時要能退回 generation。"""

    def test_existing_scan_row_gets_dimensions_filled_in(self):
        # 模擬「圖片先前已被掃描索引、但沒有尺寸」的情況
        self.png("f.png")
        root_id = self.conn.execute(
            "SELECT root_id FROM history_roots LIMIT 1").fetchone()[0]
        key = H.location_key(root_id, "f.png", "output")
        self.conn.execute(
            "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,"
            "created_at,indexed_at,status,meta_level) "
            "VALUES('imgf',?,'f.png',?,'f.png',1,1,'ok','none')",
            (root_id, key))
        self.conn.commit()
        self.assertIsNone(self.img_row("f.png")["width"])

        H.ingest(self.conn, self.payload("f.png", "g6", width=1024, height=1024))
        img = self.img_row("f.png")
        self.assertEqual(img["width"], 1024)
        self.assertEqual(img["height"], 1024)
        item = self.item("f.png")
        self.assertEqual(item["w"], 1024)
        self.assertEqual(item["h"], 1024)

    def test_list_item_falls_back_to_generation_dimensions(self):
        # images 沒有尺寸、generation 有尺寸時，列表仍要顯示正確寬高
        self.png("g.png")
        H.ingest(self.conn, self.payload("g.png", "g7", width=768, height=1024))
        self.conn.execute("UPDATE images SET width=NULL, height=NULL WHERE filename='g.png'")
        self.conn.commit()
        item = self.item("g.png")
        self.assertEqual(item["w"], 768)
        self.assertEqual(item["h"], 1024)

    def test_existing_dimensions_are_not_overwritten(self):
        self.png("h.png")
        H.ingest(self.conn, self.payload("h.png", "g8", width=1024, height=1024))
        H.ingest(self.conn, self.payload("h.png", "g9", width=512, height=512))
        img = self.img_row("h.png")
        self.assertEqual(img["width"], 1024)
        self.assertEqual(img["height"], 1024)


class NonFiniteDimension(Base):
    """NaN／±Infinity 是合法 JSON 數字，但不該讓尺寸檢查拋例外。"""

    def test_non_finite_values_return_none_without_raising(self):
        for bad in (float("nan"), float("inf"), float("-inf")):
            self.assertIsNone(H._dimension(bad), "_dimension(%r) 應回傳 None" % (bad,))

    def test_non_finite_values_are_not_written(self):
        self.png("nan.png")
        self.png("inf.png")
        self.png("ninf.png")
        H.ingest(self.conn, self.payload("nan.png", "gnan", width=float("nan"), height=float("nan")))
        H.ingest(self.conn, self.payload("inf.png", "ginf", width=float("inf"), height=float("inf")))
        H.ingest(self.conn, self.payload("ninf.png", "gninf", width=float("-inf"), height=float("-inf")))
        for name in ("nan.png", "inf.png", "ninf.png"):
            row = self.gen_row(name)
            self.assertIsNone(row["width"], "%s 不可寫入 NaN/Infinity" % name)
            self.assertIsNone(row["height"], "%s 不可寫入 NaN/Infinity" % name)
            img = self.img_row(name)
            self.assertIsNone(img["width"])
            self.assertIsNone(img["height"])

    def test_non_finite_alias_is_also_ignored(self):
        # 舊別名 w/h 也要走同一套檢查
        self.png("alias.png")
        H.ingest(self.conn, self.payload("alias.png", "galias", w=float("nan"), h=float("inf")))
        row = self.gen_row("alias.png")
        self.assertIsNone(row["width"])
        self.assertIsNone(row["height"])

    def test_payload_values_accepts_non_finite_without_raising(self):
        vals = H._payload_values({"generation_id": "g", "width": float("nan"), "height": float("inf")})
        self.assertIsNone(vals["width"])
        self.assertIsNone(vals["height"])

    def test_normal_numbers_still_work(self):
        # 補強不可影響既有正常行為
        self.assertEqual(H._dimension(1024), 1024)
        self.assertEqual(H._dimension(1024.0), 1024)
        self.assertEqual(H._dimension(1), 1)
        self.assertEqual(H._dimension(H.MAX_DIMENSION), H.MAX_DIMENSION)
        self.assertIsNone(H._dimension(H.MAX_DIMENSION + 1))
        self.assertIsNone(H._dimension(0))
        self.assertIsNone(H._dimension(-1))
        self.assertIsNone(H._dimension(True))
        self.assertIsNone(H._dimension("1024"))
        self.assertIsNone(H._dimension(None))
        self.assertIsNone(H._dimension(12.5))


if __name__ == "__main__":
    unittest.main(verbosity=2)
