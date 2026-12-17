# history_created_at_test.py — created_at 單位與 migration 隔離測試
#
# 只用暫存目錄與獨立 SQLite DB；不碰正式 DB／圖片／localStorage／服務。
# 執行：python devtools/history_created_at_test.py
import os
import shutil
import sqlite3
import struct
import sys
import tempfile
import unittest
import zlib
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
for _p in (ROOT, HERE):
    if _p not in sys.path:
        sys.path.insert(0, _p)
import history_db as H
import history_created_at_migrate as M

MS_A = 1_790_000_000_000
MS_B = 1_785_000_000_000
MS_C = 1_780_000_000_000
MS_D = 1_770_000_000_000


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


# 超出 SQLite INTEGER 正數上限的值不可寫進 created_at（fixture 本身會 OverflowError）。
# 用「大於 NS_MAX 但仍可存入 INTEGER」的值代表異常，保留原測試的異常意圖。
ANOMALY_MS = 9_000_000_000_000_000_000


def _mtime_ns_for(created_at):
    """依 created_at 的實際單位產生合理的 mtime_ns，不重複乘以 1e6。"""
    if isinstance(created_at, int) and H.NS_MIN <= created_at <= H.NS_MAX:
        return created_at                      # 已是奈秒，原樣保留
    if isinstance(created_at, int) and H.MS_MIN <= created_at <= H.MS_MAX:
        return created_at * H.NS_PER_MS        # 毫秒 → 奈秒
    return MS_A * H.NS_PER_MS                  # 異常值：用固定合理奈秒，避免溢位


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="history-created-at-test-")
        self.db = os.path.join(self.tmp, "data", "history.sqlite3")
        self.backups = os.path.join(self.tmp, "backups")
        self.root = os.path.join(self.tmp, "outputs")
        os.makedirs(self.root)
        H.ensure_schema(self.db, self.backups)
        self.conn = H.open_db(self.db)
        rec = H.add_root(self.conn, self.root, "user_added", "test")
        H.confirm_root(self.conn, rec["root_id"])
        self.rid = rec["root_id"]

    def tearDown(self):
        self.conn.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def png(self, name):
        path = os.path.join(self.root, name)
        _make_png(path)
        return path

    def payload(self, name, gen, at=MS_A):
        return {
            "generation_id": gen, "at": at,
            "images": [{"filename": name, "subfolder": "", "type": "output"}],
            "prompt": "p", "neg": "n", "sel": [], "loras": [],
        }

    def seed(self, iid, name, created_at, mtime_ns=None):
        """直接寫入混合單位的列，模擬舊資料；附帶 generation/user_meta 供驗證。"""
        self.png(name)
        key = H.location_key(self.rid, name)
        mt = mtime_ns if mtime_ns is not None else _mtime_ns_for(created_at)
        self.conn.execute(
            "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,file_size,"
            "mtime_ns,width,height,format,created_at,indexed_at,status,meta_level) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'ok','none')",
            (iid, self.rid, name, key, name, 1, mt, 512, 512, None, created_at, H.now_ms()))
        self.conn.execute(
            "INSERT INTO user_meta(image_id,favorite,hidden,tags_json,note,version,updated_at) "
            "VALUES (?,0,0,'[]','',0,?)", (iid, H.now_ms()))
        self.conn.execute(
            "INSERT INTO generation(image_id,generation_id,prompt,prompt_present,neg,neg_present,"
            "extra_raw,extra_present,sel_json,sel_present,loras_json,loras_present,"
            "meta_source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (iid, "g-" + iid, "p", 1, "n", 1, "e", 1, "[]", 1, "[]", 1,
             "scan_basic", H.now_ms()))
        self.conn.commit()
        return mt

    def created(self, iid):
        return self.conn.execute(
            "SELECT created_at FROM images WHERE image_id=?", (iid,)).fetchone()[0]

    def snapshot(self):
        conn = H.open_db(self.db)
        try:
            return M.snapshot(conn)
        finally:
            conn.close()


class WriteUnitTests(Base):
    def test_rescan_writes_ms_and_keeps_mtime_ns(self):
        path = self.png("a.png")
        ns = int(os.stat(path).st_mtime_ns)
        r = H.rescan(self.conn)
        self.assertEqual(r["added"], 1)
        row = self.conn.execute(
            "SELECT created_at, mtime_ns, indexed_at FROM images").fetchone()
        self.assertEqual(row["mtime_ns"], ns)
        self.assertEqual(row["created_at"], ns // H.NS_PER_MS)
        self.assertTrue(H.MS_MIN <= row["created_at"] <= H.MS_MAX)
        self.assertTrue(H.MS_MIN <= row["indexed_at"] <= H.MS_MAX)

    def test_ingest_normal_ms_and_ns_input(self):
        self.png("p.png")
        H.ingest(self.conn, self.payload("p.png", "g-ms", MS_A))
        self.assertEqual(self.created(H.list_images(self.conn)["items"][0]["image_id"]), MS_A)
        self.png("q.png")
        H.ingest(self.conn, self.payload("q.png", "g-ns", MS_B * H.NS_PER_MS))
        rows = self.conn.execute("SELECT created_at FROM images ORDER BY filename").fetchall()
        self.assertEqual([r[0] for r in rows], [MS_A, MS_B])

    def test_ingest_invalid_at_falls_back_to_now_ms(self):
        for value in (None, "123", True, 0, -1, 10 ** 30):
            name = "bad-%s.png" % str(value).replace(" ", "")
            self.png(name)
            H.ingest(self.conn, self.payload(name, "g-" + name, value))
        for row in self.conn.execute("SELECT created_at FROM images"):
            self.assertTrue(H.MS_MIN <= row[0] <= H.MS_MAX)


class SortCursorTests(Base):
    def test_mixed_unit_sorting(self):
        self.seed("ms-new", "a.png", MS_A)
        self.seed("ns-mid", "b.png", MS_B * H.NS_PER_MS)
        self.seed("ms-old", "c.png", MS_C)
        self.seed("ns-old", "d.png", MS_D * H.NS_PER_MS)
        got = [x["image_id"] for x in H.list_images(self.conn)["items"]]
        self.assertEqual(got, ["ms-new", "ns-mid", "ms-old", "ns-old"])

    def test_mixed_unit_cursor_pagination_no_dup_no_missing(self):
        expected = []
        for i in range(12):
            ms = MS_A - i * 1000
            if i % 2:
                iid, created = "ns-%02d" % i, ms * H.NS_PER_MS
            else:
                iid, created = "ms-%02d" % i, ms
            self.seed(iid, "f%02d.png" % i, created)
            expected.append(iid)
        seen = []
        cursor = None
        for _ in range(10):
            out = H.list_images(self.conn, limit=3, cursor=cursor)
            seen.extend(x["image_id"] for x in out["items"])
            cursor = out["nextCursor"]
            if not cursor:
                break
        self.assertEqual(seen, expected)
        self.assertEqual(len(set(seen)), 12)

    def test_tie_break_image_id_across_units(self):
        self.seed("a", "a.png", MS_A * H.NS_PER_MS)
        self.seed("b", "b.png", MS_A)
        page1 = H.list_images(self.conn, limit=1)
        self.assertEqual(page1["items"][0]["image_id"], "b")
        self.assertEqual(page1["items"][0]["at"], MS_A)
        c_at, c_id = page1["nextCursor"].split("|", 1)
        self.assertEqual(int(c_at), MS_A)
        page2 = H.list_images(self.conn, limit=1, cursor=page1["nextCursor"])
        self.assertEqual(page2["items"][0]["image_id"], "a")
        self.assertEqual(page2["items"][0]["at"], MS_A)

    def test_api_at_is_ms_for_ns_row(self):
        self.seed("ns", "n.png", MS_B * H.NS_PER_MS)
        item = H.list_images(self.conn)["items"][0]
        self.assertEqual(item["at"], MS_B)
        detail = H.get_image_detail(self.conn, "ns")
        self.assertEqual(detail["at"], MS_B)


class MigrationTests(Base):
    def seed_mixed_for_migration(self):
        self.seed("ms-keep", "m.png", MS_A)
        self.seed("ns-1", "n1.png", MS_B * H.NS_PER_MS)
        self.seed("ns-2", "n2.png", MS_C * H.NS_PER_MS)

    def test_dry_run_does_not_modify_db(self):
        self.seed_mixed_for_migration()
        before = self.snapshot()
        out = M.migrate(self.db, apply=False)
        self.assertFalse(out["applied"])
        self.assertEqual(out["converted"], 0)
        self.assertEqual((out["ms"], out["ns"], out["anomaly"]), (1, 2, 0))
        self.assertIsNone(out["backup"])
        after = self.snapshot()
        self.assertEqual(after, before)
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "history_backups")))

    def test_apply_converts_only_ns_rows(self):
        self.seed_mixed_for_migration()
        out = M.migrate(self.db, apply=True)
        self.assertFalse(out["errors"])
        self.assertTrue(out["applied"])
        self.assertEqual(out["converted"], 2)
        self.assertEqual(self.created("ms-keep"), MS_A)
        self.assertEqual(self.created("ns-1"), MS_B)
        self.assertEqual(self.created("ns-2"), MS_C)
        for row in self.conn.execute("SELECT created_at FROM images"):
            self.assertTrue(H.MS_MIN <= row[0] <= H.MS_MAX)

    def test_apply_is_idempotent(self):
        self.seed_mixed_for_migration()
        first = M.migrate(self.db, apply=True)
        self.assertEqual(first["converted"], 2)
        snapshot1 = self.snapshot()
        second = M.migrate(self.db, apply=True)
        self.assertFalse(second["errors"])
        self.assertEqual(second["ns"], 0)
        self.assertEqual(second["converted"], 0)
        self.assertEqual(self.snapshot(), snapshot1)

    def test_anomaly_stops_without_writing(self):
        self.seed_mixed_for_migration()
        self.seed("bad", "bad.png", ANOMALY_MS)
        before = self.snapshot()
        out = M.migrate(self.db, apply=True)
        self.assertFalse(out["applied"])
        self.assertEqual(out["anomaly"], 1)
        self.assertTrue(out["errors"])
        self.assertIsNone(out["backup"])
        self.assertEqual(self.snapshot(), before)

    def test_rollback_on_verification_failure(self):
        self.seed_mixed_for_migration()
        before = self.snapshot()
        real = M.verify_after
        with mock.patch.object(M, "verify_after", return_value=["forced failure"]):
            out = M.migrate(self.db, apply=True)
        M.verify_after = real
        self.assertFalse(out["applied"])
        self.assertTrue(any("rollback" in e for e in out["errors"]))
        self.assertIsNotNone(out["backup"])
        self.assertTrue(os.path.isfile(out["backup"]))
        self.assertEqual(self.snapshot(), before)

    def test_post_commit_verification_failure_restores_backup(self):
        """commit 後才失敗時，rollback 已無效；必須從已驗證備份還原。"""
        self.seed_mixed_for_migration()
        before = self.snapshot()
        # 關閉 setUp 的連線，避免 Windows 上還原備份時檔案被鎖住。
        self.conn.close()
        calls = {"n": 0}
        real = M.verify_after

        def flaky(conn, before_snap, ns_ids):
            calls["n"] += 1
            if calls["n"] == 2:      # 第 1 次是 transaction 內驗證，第 2 次是 commit 後
                return ["forced post-commit failure"]
            return real(conn, before_snap, ns_ids)

        with mock.patch.object(M, "verify_after", side_effect=flaky):
            out = M.migrate(self.db, apply=True)

        self.assertEqual(calls["n"], 2)
        self.assertFalse(out["applied"])
        self.assertEqual(out["converted"], 0)
        self.assertTrue(any("commit 後驗證失敗" in e for e in out["errors"]))
        self.assertIsNotNone(out["backup"])
        self.assertTrue(os.path.isfile(out["backup"]))
        # 還原後回到 migration 前快照（created_at 仍是奈秒）。
        self.assertEqual(self.snapshot(), before)
        check = H.open_db(self.db)
        try:
            self.assertEqual(H.integrity_check(check), "ok")
            self.assertEqual(M.snapshot(check)["counts"], before["counts"])
        finally:
            check.close()

    def test_backup_open_integrity_and_counts(self):
        self.seed_mixed_for_migration()
        before = self.snapshot()
        out = M.migrate(self.db, apply=True)
        self.assertFalse(out["errors"])
        backup = out["backup"]
        conn = M._open_ro(backup)
        try:
            self.assertEqual(H.integrity_check(conn), "ok")
            snap = M.snapshot(conn)
        finally:
            conn.close()
        self.assertEqual(snap["counts"], before["counts"])
        self.assertEqual(snap["generation"], before["generation"])
        self.assertEqual(snap["user_meta"], before["user_meta"])

    def test_unchanged_identity_and_related_tables(self):
        self.seed_mixed_for_migration()
        before = self.snapshot()
        out = M.migrate(self.db, apply=True)
        self.assertFalse(out["errors"])
        after = self.snapshot()
        self.assertEqual(set(after["images"]), set(before["images"]))
        for iid in before["images"]:
            self.assertEqual(after["images"][iid]["mtime_ns"],
                             before["images"][iid]["mtime_ns"])
            for col in M.IMG_FIELDS:
                if col == "created_at":
                    continue
                self.assertEqual(after["images"][iid][col], before["images"][iid][col])
        self.assertEqual(after["generation"], before["generation"])
        self.assertEqual(after["user_meta"], before["user_meta"])

    def test_formal_db_path_is_refused(self):
        formal_dir = os.path.join(self.tmp, "SidSimpleUI")
        os.makedirs(formal_dir)
        formal = os.path.join(formal_dir, "history.sqlite3")
        H.ensure_schema(formal)
        with mock.patch.dict(os.environ, {"LOCALAPPDATA": self.tmp}):
            with self.assertRaises(M.MigrateError):
                M.assert_is_isolated_db(formal)


if __name__ == "__main__":
    unittest.main(verbosity=2)
