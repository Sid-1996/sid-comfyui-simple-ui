# history_production_migration_test.py — 正式 DB opt-in 安全閘的隔離測試
#
# 絕對不連接或修改真正的正式 DB：測試把 M.EXPECTED_PRODUCTION_DB patch 到
# temp 目錄內的模擬路徑，所有讀寫都只發生在暫存 SQLite 檔案。
# 執行：python devtools/history_production_migration_test.py
import json
import os
import shutil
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
import history_created_at_test as CT   # 重用 PNG / 常數 helper，不載入正式 DB

MS_A = CT.MS_A
MS_B = CT.MS_B
MS_C = CT.MS_C


class ProductionBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="history-prod-migrate-test-")
        self.prod_dir = os.path.join(self.tmp, "SidSimpleUI")
        os.makedirs(self.prod_dir)
        self.db = os.path.join(self.prod_dir, "history.sqlite3")
        self.backup_root = os.path.join(self.tmp, "backups-outside")
        self.outputs = os.path.join(self.tmp, "outputs")
        os.makedirs(self.outputs)
        H.ensure_schema(self.db)
        self.conn = H.open_db(self.db)
        rec = H.add_root(self.conn, self.outputs, "user_added", "test")
        H.confirm_root(self.conn, rec["root_id"])
        self.rid = rec["root_id"]
        H.set_app_state(self.conn, "snapshot-marker", {"v": 1})
        self._saved_expected = M.EXPECTED_PRODUCTION_DB
        M.EXPECTED_PRODUCTION_DB = self.db

    def tearDown(self):
        M.EXPECTED_PRODUCTION_DB = self._saved_expected
        self.conn.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def seed(self, iid, name, created_at):
        CT._make_png(os.path.join(self.outputs, name))
        key = H.location_key(self.rid, name)
        mt = CT._mtime_ns_for(created_at)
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

    def seed_mixed(self):
        self.seed("ms-keep", "m.png", MS_A)
        self.seed("ns-1", "n1.png", MS_B * H.NS_PER_MS)
        self.seed("ns-2", "n2.png", MS_C * H.NS_PER_MS)

    def snapshot(self):
        conn = H.open_db(self.db)
        try:
            return M.snapshot(conn)
        finally:
            conn.close()

    def created(self, iid):
        return self.conn.execute(
            "SELECT created_at FROM images WHERE image_id=?", (iid,)).fetchone()[0]


class ProductionGateTests(ProductionBase):
    def test_production_path_without_opt_in_is_refused(self):
        with self.assertRaises(M.MigrateError):
            M.migrate(self.db, apply=False)
        with self.assertRaises(M.MigrateError):
            M.migrate(self.db, apply=True, backup_dir=self.backup_root)

    def test_allow_production_without_db_is_rejected(self):
        with self.assertRaises(SystemExit) as ctx:
            M.main(["--allow-production"])
        self.assertEqual(ctx.exception.code, 2)

    def test_allow_production_rejects_non_exact_paths(self):
        other = os.path.join(self.tmp, "other.sqlite3")
        H.ensure_schema(other)
        with self.assertRaises(M.MigrateError):
            M.migrate(other, apply=False, allow_production=True)
        other_in_prod_dir = os.path.join(self.prod_dir, "other.sqlite3")
        H.ensure_schema(other_in_prod_dir)
        with self.assertRaises(M.MigrateError):
            M.migrate(other_in_prod_dir, apply=False, allow_production=True)

    def test_dry_run_does_not_modify_bytes_or_snapshot(self):
        self.seed_mixed()
        with open(self.db, "rb") as f:
            before_bytes = f.read()
        before = self.snapshot()
        out = M.migrate(self.db, apply=False, allow_production=True)
        self.assertFalse(out["applied"])
        self.assertTrue(out["production"])
        self.assertIsNone(out["backup"])
        with open(self.db, "rb") as f:
            self.assertEqual(f.read(), before_bytes)
        self.assertEqual(self.snapshot(), before)

    def test_apply_without_opt_in_is_refused(self):
        self.seed_mixed()
        with self.assertRaises(M.MigrateError):
            M.migrate(self.db, apply=True, backup_dir=self.backup_root)

    def test_backup_dir_must_be_outside_production_dir(self):
        self.seed_mixed()
        with self.assertRaises(M.MigrateError):
            M.migrate(self.db, apply=True, allow_production=True)
        with self.assertRaises(M.MigrateError):
            M.migrate(self.db, apply=True, backup_dir=self.prod_dir,
                      allow_production=True)

    def test_locked_db_refuses_before_backup(self):
        self.seed_mixed()
        with mock.patch.object(M, "_assert_writable",
                               side_effect=M.MigrateError("locked")):
            with self.assertRaises(M.MigrateError):
                M.migrate(self.db, apply=True, backup_dir=self.backup_root,
                          allow_production=True)
        self.assertFalse(os.path.exists(self.backup_root))


class ProductionMigrationTests(ProductionBase):
    def apply(self, **kw):
        return M.migrate(self.db, apply=True, backup_dir=self.backup_root,
                         allow_production=True, **kw)

    def test_backup_verification_failure_blocks_migration(self):
        self.seed_mixed()
        before = self.snapshot()
        with mock.patch.object(M, "verify_backup",
                               return_value=["forced backup verification failure"]):
            out = self.apply()
        self.assertFalse(out["applied"])
        self.assertEqual(out["converted"], 0)
        self.assertIsNotNone(out["backup"])
        self.assertEqual(self.snapshot(), before)

    def test_migration_only_changes_created_at(self):
        self.seed_mixed()
        before = self.snapshot()
        out = self.apply()
        self.assertFalse(out["errors"])
        self.assertEqual(out["converted"], 2)
        self.assertEqual(self.created("ms-keep"), MS_A)
        self.assertEqual(self.created("ns-1"), MS_B)
        self.assertEqual(self.created("ns-2"), MS_C)
        after = self.snapshot()
        self.assertEqual(set(after["images"]), set(before["images"]))
        for iid in before["images"]:
            for col in M.IMG_FIELDS:
                if col == "created_at":
                    continue
                self.assertEqual(after["images"][iid][col], before["images"][iid][col])
        self.assertEqual(after["generation"], before["generation"])
        self.assertEqual(after["user_meta"], before["user_meta"])

    def test_full_snapshot_detects_changes_in_other_tables(self):
        """非 images 表的欄位值變動（列數不變）也必須被完整快照抓到。"""
        self.seed_mixed()
        before = self.snapshot()
        self.assertEqual(set(before["tables"]), set(M.TABLES))
        conn = H.open_db(self.db)
        try:
            conn.execute("UPDATE history_roots SET display_name='changed' WHERE root_id=?",
                         (self.rid,))
            conn.execute("UPDATE app_state SET value=? WHERE key='snapshot-marker'",
                         (json.dumps({"v": 2}),))
            conn.commit()
        finally:
            conn.close()
        after = self.snapshot()
        self.assertEqual(after["counts"], before["counts"], "列數不變，證明是逐列內容被偵測")
        self.assertNotEqual(after["tables"]["history_roots"],
                            before["tables"]["history_roots"])
        self.assertNotEqual(after["tables"]["app_state"],
                            before["tables"]["app_state"])
        backup = H.backup_db(self.db, self.backup_root, "rowchange")
        backup_errors = M.verify_backup(backup, before)
        self.assertTrue(any("七張表完整資料快照" in e for e in backup_errors))
        ns_ids = {iid for iid, row in before["tables"]["images"].items()
                  if M.classify(row["created_at"]) == "ns"}
        check = H.open_db(self.db)
        try:
            after_errors = M.verify_after(check, before, ns_ids)
        finally:
            check.close()
        self.assertTrue(any("history_roots" in e for e in after_errors))
        self.assertTrue(any("app_state" in e for e in after_errors))

    def test_full_snapshot_allows_only_created_at_change(self):
        """正常 migration 後，六張非 images 表逐列不變；images 僅 created_at 改變。"""
        self.seed_mixed()
        before = self.snapshot()
        out = self.apply()
        self.assertFalse(out["errors"])
        after = self.snapshot()
        for table in M.TABLES:
            if table == "images":
                continue
            self.assertEqual(after["tables"][table], before["tables"][table], table)
        self.assertEqual(set(after["tables"]["images"]),
                         set(before["tables"]["images"]))
        for iid, row in after["tables"]["images"].items():
            old = before["tables"]["images"][iid]
            for col in set(row) | set(old):
                if col == "created_at":
                    continue
                self.assertEqual(row.get(col), old.get(col), (iid, col))

    def test_post_commit_failure_restores_from_backup(self):
        self.seed_mixed()
        before = self.snapshot()
        self.conn.close()   # Windows 檔案鎖定：還原前先關掉測試連線
        calls = {"n": 0}
        real = M.verify_after

        def flaky(conn, before_snap, ns_ids):
            calls["n"] += 1
            if calls["n"] == 2:
                return ["forced post-commit failure"]
            return real(conn, before_snap, ns_ids)

        with mock.patch.object(M, "verify_after", side_effect=flaky):
            out = self.apply()
        self.assertEqual(calls["n"], 2)
        self.assertFalse(out["applied"])
        self.assertTrue(any("commit 後驗證失敗" in e for e in out["errors"]))
        self.assertEqual(self.snapshot(), before)
        check = H.open_db(self.db)
        try:
            self.assertEqual(H.integrity_check(check), "ok")
        finally:
            check.close()

    def test_wal_backup_and_snapshot_verification(self):
        mode = self.conn.execute("PRAGMA journal_mode").fetchone()[0].lower()
        self.assertEqual(mode, "wal")
        self.seed_mixed()
        before = self.snapshot()
        out = self.apply()
        self.assertFalse(out["errors"])
        self.assertEqual(M.verify_backup(out["backup"], before), [])
        backup_conn = H.open_db(out["backup"])
        try:
            self.assertEqual(H.integrity_check(backup_conn), "ok")
        finally:
            backup_conn.close()

    def test_anomaly_refuses_production_migration(self):
        self.seed_mixed()
        self.seed("bad", "bad.png", CT.ANOMALY_MS)
        before = self.snapshot()
        out = self.apply()
        self.assertFalse(out["applied"])
        self.assertEqual(out["anomaly"], 1)
        self.assertTrue(out["errors"])
        self.assertIsNone(out["backup"])
        self.assertEqual(self.snapshot(), before)

    def test_repeat_apply_is_safe(self):
        self.seed_mixed()
        first = self.apply()
        self.assertEqual(first["converted"], 2)
        snap = self.snapshot()
        second = self.apply()
        self.assertFalse(second["errors"])
        self.assertEqual(second["ns"], 0)
        self.assertEqual(second["converted"], 0)
        self.assertEqual(self.snapshot(), snap)


if __name__ == "__main__":
    unittest.main(verbosity=2)
