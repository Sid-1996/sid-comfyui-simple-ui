# history_prompt_sel_compat_test.py — 歷史 Prompt 分類套用來源隔離測試
#
# 只用暫存目錄與合成 DB；不碰正式 SQLite、圖片、localStorage 或服務。
# 執行：python devtools/history_prompt_sel_compat_test.py
import json
import os
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
import history_db as H


class CategoryApplyCompatTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="history-sel-compat-")
        self.db = os.path.join(self.tmp, "data", "history.sqlite3")
        H.ensure_schema(self.db, os.path.join(self.tmp, "backups"))
        self.conn = H.open_db(self.db)
        root = H.add_root(self.conn, self.tmp, "user_added", "test-root")
        H.confirm_root(self.conn, root["root_id"])
        self.rid = root["root_id"]
        self.seq = 0

    def tearDown(self):
        self.conn.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def add(self, prompt=None, prompt_present=0, meta_source="ui_ingest",
            sel_json=None, sel_present=0, prompt_model_json=None):
        self.seq += 1
        iid = "img%03d" % self.seq
        rel = iid + ".png"
        now = H.now_ms()
        self.conn.execute(
            "INSERT INTO images(image_id,root_id,rel_path,location_key,filename,created_at,indexed_at,status,meta_level) "
            "VALUES (?,?,?,?,?,?,?,'ok','none')",
            (iid, self.rid, rel, H.location_key(self.rid, rel), rel, now, now))
        self.conn.execute(
            "INSERT INTO generation(image_id,generation_id,prompt,prompt_present,neg,neg_present,"
            "extra_raw,extra_present,sel_json,sel_present,prompt_model_json,seed,steps,cfg,"
            "sampler,scheduler,ckpt,width,height,batch_size,loras_json,loras_present,"
            "meta_source,raw_graph_json,created_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (iid, "gen-" + iid, prompt, prompt_present, "", 0, "", 0,
             sel_json, sel_present, prompt_model_json, 1, 20, 6, "euler", "normal",
             "a.safetensors", 512, 512, 1, None, 0, meta_source, None, now))
        self.conn.commit()
        return iid

    def listed(self, iid):
        for item in H.list_images(self.conn, limit=100)["items"]:
            if item["image_id"] == iid:
                return item
        self.fail("image not listed: " + iid)

    def detail(self, iid):
        return H.get_image_detail(self.conn, iid)

    def test_original_valid_sel_is_untouched(self):
        sel = [{"t": "1girl", "w": 1}, {"t": "long hair", "w": 0.8}]
        iid = self.add(sel_json=json.dumps(sel), sel_present=1)
        for item in (self.listed(iid), self.detail(iid)):
            self.assertEqual(item["category_apply_source"], "original")
            self.assertEqual(item["sel"], sel)
            self.assertEqual(item["sel_present"], 1)
            self.assertIsNone(item["category_apply_sel"])

    def test_original_valid_empty_array_is_not_reconstructed(self):
        iid = self.add(prompt="a, b", prompt_present=1,
                       meta_source="png_prompt_graph", sel_json="[]", sel_present=1)
        item = self.listed(iid)
        self.assertEqual(item["category_apply_source"], "original")
        self.assertEqual(item["sel"], [])
        self.assertIsNone(item["category_apply_sel"])

    def test_invalid_sel_json_never_falls_back(self):
        iid = self.add(prompt="a, b", prompt_present=1,
                       meta_source="png_prompt_graph", sel_json="{broken", sel_present=1)
        item = self.listed(iid)
        self.assertEqual(item["category_apply_source"], "unavailable")
        self.assertIsNone(item["category_apply_sel"])

    def test_sel_payload_with_absent_presence_flag_is_inconsistent(self):
        stale_sel = json.dumps([{"t": "hatsune miku", "w": 1}])
        iid = self.add(prompt="1girl, smile", prompt_present=1,
                       meta_source="png_prompt_graph", sel_json=stale_sel, sel_present=0)
        for item in (self.listed(iid), self.detail(iid)):
            self.assertEqual(item["category_apply_source"], "unavailable")
            self.assertIsNone(item["category_apply_sel"])
            # 不一致的殘留 JSON 不得冒充原始完整快照，避免啟用完整還原。
            self.assertIsNone(item["sel"])
            self.assertEqual(item["sel_present"], 0)

    def test_png_graph_reconstructs_from_prompt_only(self):
        iid = self.add(prompt="1girl, long hair, (hatsune miku:1.2)", prompt_present=1,
                       meta_source="png_prompt_graph")
        item = self.listed(iid)
        self.assertEqual(item["category_apply_source"], "reconstructed")
        self.assertEqual([x["t"] for x in item["category_apply_sel"]],
                         ["1girl", "long hair", "(hatsune miku:1.2)"])
        self.assertTrue(all(x["w"] == 1 for x in item["category_apply_sel"]))
        # 推定資料不得寫回原始欄位
        self.assertIsNone(item["sel"])
        self.assertEqual(item["sel_present"], 0)

    def test_non_png_source_is_unavailable(self):
        iid = self.add(prompt="a, b", prompt_present=1, meta_source="ui_ingest")
        self.assertEqual(self.listed(iid)["category_apply_source"], "unavailable")

    def test_prompt_present_and_empty_prompt(self):
        a = self.add(prompt="a, b", prompt_present=0, meta_source="png_prompt_graph")
        b = self.add(prompt="", prompt_present=1, meta_source="png_prompt_graph")
        c = self.add(prompt=None, prompt_present=1, meta_source="png_prompt_graph")
        for iid in (a, b, c):
            self.assertEqual(self.listed(iid)["category_apply_source"], "unavailable")

    def test_tokenize_preserves_original_text_order_and_duplicates(self):
        tokens = H._tokenize_prompt_for_category_apply(
            "a, b\r\nc, , a\nBREAK, (x:1.3), unknown phrase")
        self.assertEqual([x["t"] for x in tokens],
                         ["a", "b", "c", "a", "BREAK", "(x:1.3)", "unknown phrase"])
        self.assertTrue(all(x["w"] == 1 for x in tokens))

    def test_tokenize_separators_and_empty(self):
        self.assertEqual([x["t"] for x in H._tokenize_prompt_for_category_apply(" a\r\nb\nc ")],
                         ["a", "b", "c"])
        self.assertIsNone(H._tokenize_prompt_for_category_apply(" , \r\n "))

    def test_tokenize_failure_does_not_break_api(self):
        real = H._tokenize_prompt_for_category_apply
        def boom(prompt):
            raise RuntimeError("simulated tokenizer failure")
        H._tokenize_prompt_for_category_apply = boom
        try:
            iid = self.add(prompt="a, b", prompt_present=1,
                           meta_source="png_prompt_graph")
            item = self.listed(iid)
            self.assertEqual(item["category_apply_source"], "unavailable")
            self.assertIsNone(item["category_apply_sel"])
            self.assertEqual(self.detail(iid)["category_apply_source"], "unavailable")
        finally:
            H._tokenize_prompt_for_category_apply = real

    def test_list_and_detail_markers_match(self):
        iid = self.add(prompt="1girl, smile", prompt_present=1,
                       meta_source="png_prompt_graph")
        listed, detail = self.listed(iid), self.detail(iid)
        for key in ("category_apply_source", "category_apply_sel", "sel", "sel_present"):
            self.assertEqual(listed[key], detail[key], key)

    def test_no_raw_graph_in_response(self):
        iid = self.add(prompt="1girl", prompt_present=1, meta_source="png_prompt_graph")
        self.assertNotIn("raw_graph_json", self.listed(iid))


if __name__ == "__main__":
    unittest.main(verbosity=2)
