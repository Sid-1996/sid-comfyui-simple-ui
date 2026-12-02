# history_db_test.py — P0 完整歷史資料庫隔離測試
#
# 只用暫存目錄、獨立 SQLite DB 與合成 PNG；不碰正式 DB／圖片／localStorage／服務。
# 執行：python devtools/history_db_test.py
import json
import os
import shutil
import sqlite3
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


def chunk(tag, data, corrupt=False):
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    if corrupt:
        crc ^= 0x1
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def make_png(path, graph=None, corrupt_crc=False, truncate=False, raw_bytes=None):
    if raw_bytes is not None:
        with open(path, "wb") as f:
            f.write(raw_bytes)
        return
    body = b"\x89PNG\r\n\x1a\n"
    body += chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 1, 8, 2, 0, 0, 0))
    if graph is not None:
        txt = b"prompt\0" + json.dumps(graph).encode("utf-8")
        body += chunk(b"tEXt", txt, corrupt_crc)
    body += chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00\xff\x00\x00"))
    body += chunk(b"IEND", b"")
    if truncate:
        body = body[:len(body) // 2]
    with open(path, "wb") as f:
        f.write(body)


def graph(prompt="1girl, smile", neg="bad", seed=12345):
    """動態 node id + 兩個 LoraLoader，順序靠 model 鏈判定。"""
    return {
        "node_ckpt": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "a.safetensors"}},
        "node_pos": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["node_ckpt", 1]}},
        "node_neg": {"class_type": "CLIPTextEncode", "inputs": {"text": neg, "clip": ["node_ckpt", 1]}},
        "node_latent": {"class_type": "EmptyLatentImage",
                        "inputs": {"width": 512, "height": 768, "batch_size": 1}},
        "node_sampler": {"class_type": "KSampler", "inputs": {
            "model": ["lora_b", 0], "positive": ["node_pos", 0], "negative": ["node_neg", 0],
            "latent_image": ["node_latent", 0], "seed": seed, "steps": 20, "cfg": 7.0,
            "sampler_name": "euler", "scheduler": "normal"}},
        "node_decode": {"class_type": "VAEDecode", "inputs": {"samples": ["node_sampler", 0], "vae": ["node_ckpt", 2]}},
        "lora_a": {"class_type": "LoraLoader", "inputs": {
            "model": ["node_ckpt", 0], "clip": ["node_ckpt", 1],
            "lora_name": "first.safetensors", "strength_model": 0.8, "strength_clip": 0.7}},
        "lora_b": {"class_type": "LoraLoader", "inputs": {
            "model": ["lora_a", 0], "clip": ["lora_a", 1],
            "lora_name": "second.safetensors", "strength_model": 0.5, "strength_clip": 0.4}},
        "node_save": {"class_type": "SaveImage", "inputs": {"images": ["node_decode", 0], "filename_prefix": "ui_"}},
    }


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="history-db-test-")
        self.db = os.path.join(self.tmp, "data", "history.sqlite3")
        self.backups = os.path.join(self.tmp, "backups")
        self.root = os.path.join(self.tmp, "outputs")
        os.makedirs(self.root)
        r = H.ensure_schema(self.db, self.backups)
        self.assertEqual(r["ok"], True)
        self.conn = H.open_db(self.db)
        self.root_rec = H.add_root(self.conn, self.root, "user_added", "test")
        H.confirm_root(self.conn, self.root_rec["root_id"])

    def tearDown(self):
        self.conn.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def png(self, name, g="default"):
        path = os.path.join(self.root, name)
        make_png(path, graph() if g == "default" else g)
        return path

    def payload(self, name="a.png", gen="gen-1", **kw):
        p = {
            "generation_id": gen, "at": 1000,
            "images": [{"filename": name, "subfolder": "", "type": "output"}],
            "prompt": "1girl", "neg": "bad", "extra": "中文補充",
            "sel": [{"t": "1girl", "w": 1}], "seed": 1, "steps": 25, "cfg": 6.0,
            "ckpt": "a.safetensors", "w": 512, "h": 768, "batch_size": 1,
            "sampler": "dpmpp_2m", "scheduler": "karras",
        }
        p.update(kw)
        return p

    def ingest(self, name="a.png", gen="gen-1", **kw):
        self.png(name)
        return H.ingest(self.conn, self.payload(name, gen, **kw))


class SchemaTests(Base):
    def test_fresh_schema_and_repeat_init(self):
        names = {r[0] for r in self.conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue({"images", "generation", "user_meta", "history_roots",
                         "pending_ingest", "app_state", "schema_meta"}.issubset(names))
        self.assertEqual(H.ensure_schema(self.db, self.backups)["action"], "current")
        self.assertEqual(H.integrity_check(self.conn), "ok")

    def test_wal_and_backup(self):
        mode = self.conn.execute("PRAGMA journal_mode").fetchone()[0].lower()
        self.assertEqual(mode, "wal")
        self.ingest()
        b = H.backup_db(self.db, self.backups, "manual")
        bc = H.open_db(b)
        self.assertEqual(bc.execute("SELECT COUNT(*) FROM images").fetchone()[0], 1)
        bc.close()

    def test_migration_backup_and_failure_recovery(self):
        self.ingest()
        self.conn.execute("DELETE FROM schema_meta")
        self.conn.commit()
        original = H.open_db(H.backup_db(self.db, self.backups, "original"))
        self.assertEqual(original.execute("SELECT COUNT(*) FROM images").fetchone()[0], 1)
        original.close()
        real_create = H._create_schema
        calls = {"n": 0}
        def boom(conn):
            calls["n"] += 1
            if calls["n"] == 1:
                # 先建立部分表格再失敗，確認 rollback + 備份還原
                conn.execute("CREATE TABLE IF NOT EXISTS half_schema (x INTEGER)")
                raise RuntimeError("simulated migration failure")
            return real_create(conn)
        H._create_schema = boom
        try:
            with self.assertRaises(H.HistoryDBError):
                H.ensure_schema(self.db, self.backups)
        finally:
            H._create_schema = real_create
        check = H.open_db(self.db)
        self.assertEqual(check.execute("SELECT COUNT(*) FROM images").fetchone()[0], 1)
        self.assertEqual(check.execute(
            "SELECT COUNT(*) FROM sqlite_master WHERE name='half_schema'").fetchone()[0], 0)
        self.assertEqual(H.integrity_check(check), "ok")
        check.close()

    def test_user_meta_fk_restrict(self):
        out = self.ingest()
        iid = out["image_ids"][0]
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("DELETE FROM images WHERE image_id=?", (iid,))
            self.conn.commit()
        self.conn.rollback()
        self.assertIsNotNone(H.get_user_meta(self.conn, iid))

    def test_unique_location_key_and_dedupe(self):
        out = self.ingest(gen="dedupe")
        self.assertEqual(len(out["image_ids"]), 1)
        second = self.ingest(gen="dedupe")
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM images").fetchone()[0], 1)
        self.assertEqual(second["image_ids"][0], out["image_ids"][0])


class IngestTests(Base):
    def test_full_snapshot_and_presence(self):
        out = self.ingest(loras=[{"name": "x", "strength": 0.5}])
        d = H.get_image_detail(self.conn, out["image_ids"][0])
        self.assertEqual(d["prompt"], "1girl")
        self.assertEqual(d["neg"], "bad")
        self.assertEqual(d["extra"], "中文補充")
        self.assertEqual(d["sel"][0]["t"], "1girl")
        self.assertEqual(d["seed"], 1)
        self.assertEqual(d["steps"], 25)
        self.assertEqual(d["cfg"], 6.0)
        self.assertEqual(d["ckpt"], "a.safetensors")
        self.assertEqual(d["meta_source"], "ui_ingest")
        self.assertEqual(d["loras_present"], 1)
        self.assertEqual(len(d["loras"]), 1)

    def test_loras_missing_vs_empty(self):
        out = self.ingest(gen="g-empty", loras=[])
        d = H.get_image_detail(self.conn, out["image_ids"][0])
        self.assertEqual(d["loras_present"], 1)
        self.assertEqual(d["loras"], [])
        out2 = self.ingest(name="b.png", gen="g-missing", loras=None)
        d2 = H.get_image_detail(self.conn, out2["image_ids"][0])
        self.assertEqual(d2["loras_present"], 0)
        self.assertIsNone(d2["loras"])

    def test_pending_when_root_not_confirmed(self):
        conn = H.open_db(self.db)
        newroot = os.path.join(self.tmp, "other")
        os.makedirs(newroot)
        r = H.add_root(conn, newroot, "user_added", "other")
        self.assertFalse(r["authorized"])
        make_png(os.path.join(newroot, "x.png"))
        conn.close()
        # 保留一條未確認 root 的 DB：重開連線，直接對未確認 root 的情境測試
        c2 = H.open_db(self.db)
        H.confirm_root(c2, self.root_rec["root_id"])
        p = self.payload("x.png", "pending-1")
        p["images"] = [{"filename": "x.png", "subfolder": "", "type": "output"}]
        out = H.ingest(c2, p)   # x.png 不在已確認 root → pending
        self.assertEqual(out["status"], "pending_root")
        self.assertEqual(c2.execute("SELECT COUNT(*) FROM images").fetchone()[0], 0)
        self.assertEqual(H.pending_stats(c2).get("pending"), 1)
        c2.close()

    def test_retry_same_generation_id_and_rollback(self):
        other = os.path.join(self.tmp, "retry-root")
        os.makedirs(other)
        r2 = H.add_root(self.conn, other, "user_added", "retry-root")
        make_png(os.path.join(other, "r.png"))
        p = self.payload("r.png", "retry-1")
        first = H.ingest(self.conn, p)   # root 未確認 → pending
        self.assertEqual(first["status"], "pending_root")
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM images").fetchone()[0], 0)
        H.confirm_root(self.conn, r2["root_id"])
        r = H.retry_pending(self.conn, "retry-1")
        self.assertEqual(r["indexed"], 1)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM images").fetchone()[0], 1)
        iid = H.list_images(self.conn)["items"][0]["image_id"]
        H.set_user_meta(self.conn, iid, {"favorite": 1, "note": "keep"})
        # 相同 generation_id + location_key 再重播：不新增列、不動 user_meta
        H.retry_pending(self.conn, "retry-1")
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM images").fetchone()[0], 1)
        self.assertEqual(H.get_user_meta(self.conn, iid)["note"], "keep")

    def test_consecutive_generations_and_pagination(self):
        for i in range(30):
            self.ingest(name="p%d.png" % i, gen="gen-%03d" % i)
        ids = [r[0] for r in self.conn.execute("SELECT DISTINCT generation_id FROM generation")]
        self.assertEqual(len(ids), 30)
        first = H.list_images(self.conn, limit=24)
        self.assertEqual(len(first["items"]), 24)
        self.assertIsNotNone(first["nextCursor"])
        second = H.list_images(self.conn, limit=24, cursor=first["nextCursor"])
        self.assertEqual(len(second["items"]), 6)
        self.assertEqual(len({x["image_id"] for x in first["items"] + second["items"]}), 30)


class SecurityTests(Base):
    def test_path_normalization_rejects_traversal(self):
        for bad in ("../x.png", "/abs/x.png", "C:/x.png", "a/../b.png", "a:b.png", "a\0b"):
            with self.assertRaises(H.HistoryDBError):
                H.normalize_rel_path(bad)

    def test_missing_marks_status_and_keeps_user_meta(self):
        out = self.ingest()
        iid = out["image_ids"][0]
        H.set_user_meta(self.conn, iid, {"favorite": 1, "tags": ["x"], "note": "keep"})
        os.remove(os.path.join(self.root, "a.png"))
        with self.assertRaises(H.HistoryDBError) as ctx:
            H.read_image_bytes(self.conn, iid)
        self.assertEqual(ctx.exception.code, "IMAGE_MISSING")
        row = self.conn.execute("SELECT status FROM images WHERE image_id=?", (iid,)).fetchone()
        self.assertEqual(row[0], "missing")
        self.assertEqual(H.get_user_meta(self.conn, iid)["note"], "keep")

    def test_symlink_escape_rejected(self):
        # Windows junction 不需要管理員權限；用目錄 reparse point 指向 root 外
        import subprocess
        outside_dir = os.path.join(self.tmp, "outside-dir")
        os.makedirs(outside_dir)
        make_png(os.path.join(outside_dir, "a.png"))
        link = os.path.join(self.root, "escape-dir")
        proc = subprocess.run(["cmd", "/c", "mklink", "/J", link, outside_dir],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if proc.returncode != 0:
            try:
                os.symlink(outside_dir, link, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("此環境不允許建立符號連結或 junction")
        rel = "escape-dir/a.png"
        key = H.location_key(self.root_rec["root_id"], rel)
        iid = "escape-test-image"
        self.conn.execute(
            "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,indexed_at,status) "
            "VALUES (?,?,?,?,?,?,'ok')",
            (iid, self.root_rec["root_id"], rel, key, "a.png", H.now_ms()))
        self.conn.commit()
        with self.assertRaises(H.HistoryDBError) as ctx:
            H.read_image_bytes(self.conn, iid)
        self.assertIn(ctx.exception.code, ("PATH_ESCAPE", "IMAGE_MISSING"))

    def test_multiple_confirmed_roots_are_ambiguous(self):
        other = os.path.join(self.tmp, "other2")
        os.makedirs(other)
        r2 = H.add_root(self.conn, other, "user_added", "other2")
        H.confirm_root(self.conn, r2["root_id"])
        make_png(os.path.join(other, "dup.png"))
        make_png(os.path.join(self.root, "dup.png"))
        out = H.ingest(self.conn, self.payload("dup.png", "ambig"))
        self.assertEqual(out["status"], "pending_root")
        self.assertIn("ambiguous", out["warnings"])


class MetadataTests(Base):
    def test_valid_graph_dynamic_ids_multi_lora(self):
        p = os.path.join(self.root, "m.png")
        make_png(p, graph())
        r = H.parse_png_metadata(p)
        self.assertTrue(r["ok"])
        self.assertEqual(r["meta_source"], "png_prompt_graph")
        f = r["fields"]
        self.assertEqual(f["prompt"], "1girl, smile")
        self.assertEqual(f["neg"], "bad")
        self.assertEqual(f["ckpt"], "a.safetensors")
        self.assertEqual(f["seed"], 12345)
        self.assertEqual(f["steps"], 20)
        self.assertEqual(f["cfg"], 7.0)
        self.assertEqual((f["width"], f["height"]), (512, 768))
        # model 鏈：ckpt → lora_a(first) → lora_b(second) → sampler
        self.assertEqual([x["name"] for x in f["loras"]],
                         ["first.safetensors", "second.safetensors"])

    def test_missing_metadata_and_missing_prompt_key(self):
        a = os.path.join(self.root, "none.png")
        make_png(a, None)
        r = H.parse_png_metadata(a)
        self.assertFalse(r["ok"])
        self.assertEqual(r["meta_source"], "unparsed")
        b = os.path.join(self.root, "other.png")
        make_png(b, {"workflow": {"x": {"class_type": "SaveImage"}}})
        self.assertFalse(H.parse_png_metadata(b)["ok"])

    def test_crc_truncated_badjson_badformat(self):
        p = os.path.join(self.root, "crc.png")
        make_png(p, graph(), corrupt_crc=True)
        self.assertFalse(H.parse_png_metadata(p)["ok"])
        p2 = os.path.join(self.root, "trunc.png")
        make_png(p2, graph(), truncate=True)
        self.assertFalse(H.parse_png_metadata(p2)["ok"])
        p3 = os.path.join(self.root, "badjson.png")
        make_png(p3, raw_bytes=b"\x89PNG\r\n\x1a\n" + chunk(b"tEXt", b"prompt\0{not json") +
                 chunk(b"IEND", b""))
        self.assertFalse(H.parse_png_metadata(p3)["ok"])
        p4 = os.path.join(self.root, "jpeg.png")
        make_png(p4, raw_bytes=b"\xff\xd8\xff\xe0 JFIF")
        self.assertFalse(H.parse_png_metadata(p4)["ok"])

    def test_rescan_never_overwrites_trusted_or_user_meta(self):
        out = self.ingest("a.png", "trusted")
        iid = out["image_ids"][0]
        H.set_user_meta(self.conn, iid, {"favorite": 1, "note": "mine"})
        make_png(os.path.join(self.root, "a.png"), graph(prompt="from png", seed=999))
        H.rescan(self.conn)
        d = H.get_image_detail(self.conn, iid)
        self.assertEqual(d["prompt"], "1girl")   # ui_ingest 不被 png 覆蓋
        self.assertEqual(H.get_user_meta(self.conn, iid)["note"], "mine")
        self.assertEqual(d["image_id"], iid)

    def test_rescan_parses_unindexed_and_reuses_location(self):
        make_png(os.path.join(self.root, "old.png"), graph())
        r = H.rescan(self.conn)
        self.assertEqual(r["added"], 1)
        self.assertEqual(r["parsed"], 1)
        row = self.conn.execute("SELECT image_id, meta_level FROM images WHERE filename='old.png'").fetchone()
        self.assertEqual(row[1], "partial")
        before = row[0]
        H.rescan(self.conn)
        after = self.conn.execute("SELECT image_id FROM images WHERE filename='old.png'").fetchone()[0]
        self.assertEqual(before, after)


class LifecycleTests(Base):
    def test_remove_delete_missing_keep_user_meta(self):
        out = self.ingest()
        iid = out["image_ids"][0]
        H.set_user_meta(self.conn, iid, {"favorite": 1, "tags": ["a"], "note": "n"})
        H.remove_image(self.conn, iid)
        self.assertEqual(H.list_images(self.conn)["count"], 0)
        self.assertEqual(H.get_user_meta(self.conn, iid)["favorite"], 1)
        H.mark_deleted(self.conn, iid)
        self.assertEqual(H.get_user_meta(self.conn, iid)["tags"], ["a"])
        H.reset_user_meta(self.conn, iid)   # 明確独立操作才清除
        self.assertEqual(H.get_user_meta(self.conn, iid)["favorite"], 0)

    def test_legacy_migration_present_flags_and_retry(self):
        item = {
            "url": "/comfy/view?filename=legacy.png&subfolder=&type=output",
            "filename": "legacy.png", "seed": 7, "w": 512, "h": 512,
            "sel": [{"t": "1girl", "w": 1}], "extra": "", "prompt": "old prompt",
            "at": 12345,   # 缺 neg、缺 loras
        }
        make_png(os.path.join(self.root, "legacy.png"))
        out = H.migrate_legacy(self.conn, [item])
        self.assertEqual(out["migrated"], 1)
        d = H.get_image_detail(self.conn, self.conn.execute(
            "SELECT image_id FROM images WHERE filename='legacy.png'").fetchone()[0])
        self.assertEqual(d["meta_source"], "legacy_localstorage")
        self.assertEqual(d["neg_present"], 0)
        self.assertEqual(d["loras_present"], 0)
        self.assertEqual(d["extra_present"], 1)
        self.assertEqual(H.migrate_legacy(self.conn, [item])["skipped"], 1)


class SchemaAtomicityTests(unittest.TestCase):
    """修正 D：DDL 必須參與呼叫端 transaction，executescript 的隱式 COMMIT 已移除。"""

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="history-schema-atomic-")
        self.db = os.path.join(self.tmp, "history.sqlite3")
        self.original_ddl = H._SCHEMA_DDL

    def tearDown(self):
        H._SCHEMA_DDL = self.original_ddl
        shutil.rmtree(self.tmp, ignore_errors=True)

    def user_tables(self, conn):
        return {r[0] for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}

    def test_create_schema_joins_caller_transaction(self):
        conn = H.open_db(self.db)
        conn.execute("BEGIN IMMEDIATE")
        H._create_schema(conn)
        self.assertTrue(conn.in_transaction, "DDL 後仍應在呼叫端 transaction 內")
        conn.rollback()
        self.assertEqual(self.user_tables(conn), set(), "rollback 後不得留下任何表格")
        conn.close()

    def test_partial_ddl_failure_rolls_back_everything(self):
        conn = H.open_db(self.db)
        H._SCHEMA_DDL = self.original_ddl[:4] + ("CREATE TABLE broken (",) + self.original_ddl[4:]
        conn.execute("BEGIN IMMEDIATE")
        with self.assertRaises(sqlite3.OperationalError):
            H._create_schema(conn)
        conn.rollback()
        self.assertEqual(self.user_tables(conn), set(), "部分 DDL 失敗 rollback 後不得有半套 schema")
        conn.close()

    def test_fresh_init_failure_leaves_no_unrecognizable_schema(self):
        H._SCHEMA_DDL = self.original_ddl[:2] + ("CREATE TABLE broken (",) + self.original_ddl[2:]
        with self.assertRaises(H.HistoryDBError):
            H.ensure_schema(self.db, os.path.join(self.tmp, "backups"))
        conn = H.open_db(self.db)
        self.assertNotIn("images", self.user_tables(conn))
        self.assertNotIn("schema_meta", self.user_tables(conn))
        conn.close()

    def test_existing_migration_failure_keeps_data_version_and_integrity(self):
        H.ensure_schema(self.db, os.path.join(self.tmp, "backups"))
        conn = H.open_db(self.db)
        H.set_app_state(conn, "marker", {"keep": "me"})
        conn.execute("DELETE FROM schema_meta")
        conn.commit()
        conn.close()
        real = H._create_schema
        def boom(c):
            c.execute("CREATE TABLE half (x INTEGER)")
            raise RuntimeError("boom")
        H._create_schema = boom
        try:
            with self.assertRaises(H.HistoryDBError):
                H.ensure_schema(self.db, os.path.join(self.tmp, "backups"))
        finally:
            H._create_schema = real
        conn = H.open_db(self.db)
        self.assertEqual(H.get_app_state(conn, "marker"), {"keep": "me"})
        self.assertNotIn("half", self.user_tables(conn))
        self.assertEqual(H.integrity_check(conn), "ok")
        conn.close()


class FullRescanTests(Base):
    """修正 C：完整遞迴掃描、子資料夾、逃逸拒絕、不誤標 missing。"""

    def test_full_scan_over_200_files_and_subfolders(self):
        for i in range(230):
            make_png(os.path.join(self.root, "f%03d.png" % i))
        deep = os.path.join(self.root, "sub", "deep")
        os.makedirs(deep)
        make_png(os.path.join(deep, "nested.png"))
        r = H.rescan(self.conn, batch=5)   # batch 不能再截斷掃描
        self.assertEqual(r["added"], 231)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM images").fetchone()[0], 231)
        row = self.conn.execute(
            "SELECT rel_path FROM images WHERE filename='nested.png'").fetchone()
        self.assertEqual(row[0], "sub/deep/nested.png")
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE status='missing'").fetchone()[0], 0)
        r2 = H.rescan(self.conn, batch=5)
        self.assertEqual(r2["added"], 0)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM images").fetchone()[0], 231)

    def test_junction_escape_is_not_indexed(self):
        import subprocess
        outside = os.path.join(self.tmp, "outside")
        os.makedirs(outside)
        make_png(os.path.join(outside, "secret.png"))
        link = os.path.join(self.root, "escape")
        proc = subprocess.run(["cmd", "/c", "mklink", "/J", link, outside],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if proc.returncode != 0:
            try:
                os.symlink(outside, link, target_is_directory=True)
            except (OSError, NotImplementedError):
                self.skipTest("此環境不允許建立 junction/symlink")
        H.rescan(self.conn)
        self.assertEqual(self.conn.execute("SELECT COUNT(*) FROM images").fetchone()[0], 0)
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE filename='secret.png'").fetchone()[0], 0)

    def test_trusted_metadata_and_user_meta_survive_full_rescan(self):
        out = self.ingest("trusted.png", "trusted")
        iid = out["image_ids"][0]
        H.set_user_meta(self.conn, iid, {"favorite": 1, "note": "keep", "tags": ["x"]})
        make_png(os.path.join(self.root, "trusted.png"), graph(prompt="from png", seed=999))
        H.rescan(self.conn)
        self.assertEqual(H.get_image_detail(self.conn, iid)["prompt"], "1girl")
        self.assertEqual(H.get_user_meta(self.conn, iid)["note"], "keep")


    def test_walk_error_aborts_root_without_missing_or_partial_index(self):
        """os.walk 的列舉錯誤必須往外傳：該 root 不索引、不 missing，其他 root 照常。"""
        blocked = os.path.join(self.root, "blocked")
        os.makedirs(blocked)
        img = os.path.join(blocked, "x.png")
        make_png(img)
        # 既有紀錄：status ok，遍歷失敗時不得被改成 missing
        conn = H.open_db(self.db)
        iid = "walk-error-image"
        conn.execute(
            "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,indexed_at,status) "
            "VALUES (?,?,?,?,?,?,'ok')",
            (iid, self.root_rec["root_id"], "blocked/x.png",
             H.location_key(self.root_rec["root_id"], "blocked/x.png"), "x.png", H.now_ms()))
        conn.commit()
        conn.close()

        good = os.path.join(self.tmp, "good-root")
        os.makedirs(good)
        make_png(os.path.join(good, "good.png"))
        temp_conn = H.open_db(self.db)
        good_root = H.add_root(temp_conn, good, "user_added", "good")
        H.confirm_root(temp_conn, good_root["root_id"])
        temp_conn.close()

        real_scandir = os.scandir
        def fake_scandir(path):
            if os.path.normcase(str(path)) == os.path.normcase(blocked):
                raise PermissionError("simulated scandir failure")
            return real_scandir(path)
        os.scandir = fake_scandir
        try:
            r = H.rescan(self.conn)
        finally:
            os.scandir = real_scandir

        self.assertGreaterEqual(r["skipped"], 1, "遍歷錯誤必須反映在 skipped")
        self.assertTrue(os.path.isfile(img), "圖片本體不得被動到")
        check = H.open_db(self.db)
        self.assertEqual(check.execute(
            "SELECT status FROM images WHERE image_id=?", (iid,)).fetchone()[0], "ok")
        self.assertEqual(check.execute(
            "SELECT COUNT(*) FROM images WHERE root_id=?",
            (self.root_rec["root_id"],)).fetchone()[0], 1, "不得新增不完整索引")
        self.assertEqual(check.execute(
            "SELECT COUNT(*) FROM images WHERE root_id=?",
            (good_root["root_id"],)).fetchone()[0], 1, "其他正常 root 仍可掃描")
        check.close()


class LastScanAtTests(Base):
    """last_scan_at 只在 root 完整掃描完成後更新；失敗 root 保留舊值。"""

    OLD = 1_700_000_000_000

    def last_scan(self, rid):
        row = self.conn.execute(
            "SELECT last_scan_at FROM history_roots WHERE root_id=?", (rid,)).fetchone()
        return row[0] if row else None

    def seed_old_timestamp(self, rid):
        self.conn.execute(
            "UPDATE history_roots SET last_scan_at=? WHERE root_id=?", (self.OLD, rid))
        self.conn.commit()

    def confirm_root_named(self, name):
        path = os.path.join(self.tmp, name)
        os.makedirs(path, exist_ok=True)
        r = H.add_root(self.conn, path, "user_added", name)
        H.confirm_root(self.conn, r["root_id"])
        return r["root_id"], path

    def break_iter_for(self, root_path):
        """mock 指定 root 的列舉為 OSError，其餘 root 用原本實作。"""
        real_iter = H._iter_root_files
        target = os.path.normcase(os.path.realpath(root_path))

        def patched(root_real):
            if os.path.normcase(os.path.realpath(root_real)) == target:
                raise PermissionError("simulated root traversal failure")
            return real_iter(root_real)

        H._iter_root_files = patched
        return real_iter

    def test_successful_scan_sets_positive_last_scan_at(self):
        rid = self.root_rec["root_id"]
        self.assertIsNone(self.last_scan(rid))
        make_png(os.path.join(self.root, "ok.png"))
        r = H.rescan(self.conn)
        self.assertEqual(r["added"], 1)
        ts = self.last_scan(rid)
        self.assertIsInstance(ts, int)
        self.assertGreater(ts, 0)

    def test_last_scan_at_is_completion_time_from_now_ms(self):
        calls = []
        real_now = H.now_ms

        def fake_now():
            calls.append(1)
            return 2_000_000_000_000 + len(calls)

        H.now_ms = fake_now
        try:
            started_at = fake_now()
            make_png(os.path.join(self.root, "timed.png"))
            r = H.rescan(self.conn)
        finally:
            H.now_ms = real_now
        self.assertEqual(r["added"], 1)
        ts = self.last_scan(self.root_rec["root_id"])
        self.assertGreater(ts, started_at, "時間戳必須是完成當下，不是掃描開始")
        self.assertLessEqual(ts, 2_000_000_000_000 + len(calls))

    def test_traversal_failure_keeps_old_ts_and_no_missing_or_partial_index(self):
        rid = self.root_rec["root_id"]
        self.seed_old_timestamp(rid)
        out = self.ingest("existing.png", "walk-fail-existing")
        iid = out["image_ids"][0]
        real_iter = self.break_iter_for(self.root)
        try:
            r = H.rescan(self.conn)
        finally:
            H._iter_root_files = real_iter
        self.assertGreaterEqual(r["skipped"], 1)
        self.assertEqual(self.last_scan(rid), self.OLD, "列舉失敗必須保留舊時間戳")
        self.assertEqual(self.conn.execute(
            "SELECT status FROM images WHERE image_id=?", (iid,)).fetchone()[0], "ok",
            "列舉失敗不得誤標既有檔案為 missing")
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE root_id=?", (rid,)).fetchone()[0], 1,
            "列舉失敗不得進行部分索引")

    def test_multi_root_success_and_failure_are_independent(self):
        good_rid, good_path = self.confirm_root_named("good-root")
        bad_rid, bad_path = self.confirm_root_named("bad-root")
        for rid in (self.root_rec["root_id"], good_rid, bad_rid):
            self.seed_old_timestamp(rid)
        make_png(os.path.join(good_path, "good.png"))
        make_png(os.path.join(bad_path, "bad.png"))
        real_iter = self.break_iter_for(bad_path)
        try:
            r = H.rescan(self.conn)
        finally:
            H._iter_root_files = real_iter
        self.assertGreaterEqual(r["skipped"], 1)
        self.assertGreater(self.last_scan(good_rid), self.OLD, "成功 root 仍須更新時間戳")
        self.assertEqual(self.last_scan(bad_rid), self.OLD, "失敗 root 保留舊值")
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE filename='good.png'").fetchone()[0], 1)
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE filename='bad.png'").fetchone()[0], 0)

    def test_explicit_root_id_updates_only_that_root(self):
        other_rid, other_path = self.confirm_root_named("other-root")
        rid = self.root_rec["root_id"]
        self.seed_old_timestamp(rid)
        self.seed_old_timestamp(other_rid)
        make_png(os.path.join(self.root, "a.png"))
        make_png(os.path.join(other_path, "b.png"))
        r = H.rescan(self.conn, root_id=other_rid)
        self.assertEqual(r["roots"], 1)
        self.assertGreater(self.last_scan(other_rid), self.OLD)
        self.assertEqual(self.last_scan(rid), self.OLD, "未指定的 root 不得更新")
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE root_id=?", (rid,)).fetchone()[0], 0)
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE root_id=?", (other_rid,)).fetchone()[0], 1)

    def test_unconfirmed_root_is_not_updated(self):
        path = os.path.join(self.tmp, "candidate-root")
        os.makedirs(path)
        cand = H.add_root(self.conn, path, "user_added", "candidate")
        rid = cand["root_id"]
        self.seed_old_timestamp(rid)
        make_png(os.path.join(path, "candidate.png"))
        r = H.rescan(self.conn)
        self.assertEqual(r["roots"], 1, "只有已確認 root 納入掃描")
        self.assertEqual(self.last_scan(rid), self.OLD)
        self.assertEqual(self.conn.execute(
            "SELECT COUNT(*) FROM images WHERE root_id=?", (rid,)).fetchone()[0], 0)

    def test_no_open_transaction_after_rescan(self):
        make_png(os.path.join(self.root, "commit.png"))
        H.rescan(self.conn)
        self.assertFalse(self.conn.in_transaction, "rescan 不得留下未提交交易")


if __name__ == "__main__":
    unittest.main(verbosity=2)
