// category_apply_compat_test.mjs — 推定分類資料（reconstructed）的隔離測試
// 不開瀏覽器、不連服務：直接載入 category_apply_core.js（純資料層）與 app.js 的分類套用 UI 區塊，搭配 tag_categories.js。
// 執行：node devtools/category_apply_compat_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
const tc = fs.readFileSync(path.join(ROOT, "tag_categories.js"), "utf8");
// 純資料層已自 app.js 外移成獨立檔案：先載入 category_apply_core.js，app.js 的 UI 區段再以解構取用。
const caCore = fs.readFileSync(path.join(ROOT, "category_apply_core.js"), "utf8");
// app.js 以「CATEGORY_APPLY_PLANNER_START」開頭的註解，是分類套用 UI 區段的起點
const a = app.indexOf("/* ==== CATEGORY_APPLY_PLANNER_START");
const end = app.indexOf("/* ── 刪圖", a);
assert.ok(a >= 0 && end > a, "找不到分類套用程式區塊");

const win = { TagCategories: null, Tags: null };
new Function("window", tc)(win);
new Function("window", caCore)(win);
assert.ok(win.CategoryApplyCore && typeof win.CategoryApplyCore.caPlanApply === "function", "category_apply_core.js 載入失敗");

let currentSel = [];
let restored = null;
const calls = { restore: 0, toast: [], openModal: 0, closeModal: 0, closeLightbox: 0 };
const store = {};
const finalExtra = { textContent: "" };
const els = {
  modalBody: { innerHTML: "", scrollTop: 0, querySelector: s => s === "#caFinalExtra" ? finalExtra : null },
  pos: { value: "" }, neg: { value: "worst quality" }
};
const $ = id => els[id] || null;
const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const localStorage = {
  getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); }
};
win.Tags = {
  snapshot: () => currentSel, tagZh: () => "", isAdult: () => false,
  restore: sel => { calls.restore++; restored = sel; }
};
const stubNames = ["$", "esc", "window", "toast", "openModal", "closeModal",
  "closeLightbox", "reusePrompt", "updateWarn", "localStorage", "S"];
const stubValues = [$, esc, win, (m, k) => calls.toast.push([m, k]),
  () => { calls.openModal++; els.modalBody.innerHTML = ""; },
  () => { calls.closeModal++; }, () => { calls.closeLightbox++; },
  () => {}, () => {}, localStorage, { settings: {} }];
const P = win.CategoryApplyCore;
const api = new Function(...stubNames, app.slice(a, end) +
  "\nreturn { CA, caOpen, caOnClick, caRender, caCommit, caCurrentPlan };")(...stubValues);

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
}
const click = data => api.caOnClick({ target: { closest: () => ({ dataset: data }) } });
const html = () => els.modalBody.innerHTML;
const cam = (sel, extra = "") => ({
  filename: "legacy.png", category_apply_source: "reconstructed",
  category_apply_sel: sel, sel: null, extra
});
const keys = arr => arr.map(e => P.caInfo(e).key);

test("1 caHistoryData：original / reconstructed / unavailable / 舊 API fallback", () => {
  assert.deepEqual(P.caHistoryData({ sel: [{ t: "a", w: 1 }], category_apply_source: "original" }),
    { source: "original", sel: [{ t: "a", w: 1 }] });
  const item = cam([{ t: "b", w: 1 }]);
  assert.deepEqual(P.caHistoryData(item), { source: "reconstructed", sel: [{ t: "b", w: 1 }] });
  assert.equal(item.sel, null, "推定資料不得寫回 item.sel");
  assert.deepEqual(P.caHistoryData({ sel: null, category_apply_source: "unavailable" }),
    { source: "unavailable", sel: [] });
  assert.equal(P.caHistoryData({ sel: [{ t: "c", w: 1 }] }).source, "original");
});

test("2 原始快照函式完全不讀 category_apply_sel", () => {
  for (const from of ["function hasPositiveSnapshot", "function buildPositiveReusePlan",
                      "function buildReusePlan", "function reusePrompt", "function reuseTextPrompt"]) {
    const i = app.indexOf(from);
    assert.ok(i >= 0, from + " not found");
    const next = app.indexOf("\n  function ", i + 20);
    const seg = app.slice(i, next > 0 ? next : i + 4000);
    assert.ok(!seg.includes("category_apply_sel"), from + " 不得讀推定資料");
  }
});

test("3 Lightbox：推定可分類套用，但完整 Prompt 按鈕仍由 hasPositiveSnapshot 控制", () => {
  const lb = app.slice(app.indexOf("function paintLightbox"), app.indexOf("function lbStep"));
  assert.ok(lb.includes('caData.source === "unavailable"'), "lbApply 應使用 source marker");
  assert.ok(lb.includes("分類替換（推定）"), "推定入口应有可見標記");
  assert.ok(lb.includes('$("lbPrompt").disabled = !positiveReady'), "lbPrompt 必須維持原始快照條件");
  assert.ok(lb.includes('$("lbRestore").disabled = !positiveReady'), "lbRestore 必須維持原始快照條件");
});

test("4 reconstructed：顯示固定警告、不顯示完整還原入口", () => {
  currentSel = [{ t: "hatsune miku", w: 1 }];
  api.caOpen(cam([{ t: "2b (nier:automata)", w: 1 }, { t: "best quality", w: 1 }], ""));
  assert.equal(api.CA.source, "reconstructed");
  assert.ok(html().includes("推定資料"), "缺少推定標記");
  assert.ok(html().includes(P.CA_RECON_WARNING), "缺少完整警告文案");
  assert.ok(html().includes("推定資料不能完整還原歷史提示詞"));
  assert.ok(!html().includes('data-ca="full"'), "不得顯示完整還原入口");
});

test("5 reconstructed：歷史與目前候選全部預設未勾選（含角色快捷與 quality）", () => {
  currentSel = [{ t: "hatsune miku", w: 1 }, { t: "best quality", w: 1 }];
  api.caOpen(cam([{ t: "2b (nier:automata)", w: 1 }, { t: "best quality", w: 1 },
                  { t: "long hair", w: 1 }], ""));
  const checkedCandidates = () => (html().match(/data-ca="item"[^>]*aria-pressed="true"/g) || []).length;
  click({ ca: "cat", cat: "character" });
  assert.equal(checkedCandidates(), 0);
  click({ ca: "preset", preset: "role" });
  assert.equal(checkedCandidates(), 0, "角色快捷不得覆蓋全部未勾選的安全預設");
  click({ ca: "cat", cat: "style" });
  assert.equal(checkedCandidates(), 0, "quality/style 不得自動勾選");
});

test("6 unknown 不進候選，但在最終 Positive 中原樣保留", () => {
  currentSel = [{ t: "2b (nier:automata)", w: 1 }];
  const item = cam([{ t: "unknown free phrase", w: 1 }, { t: "classroom", w: 1 }], "");
  api.caOpen(item);
  const candidatePart = html().split('<section class="ca-unknown"')[0];
  assert.ok(!candidatePart.includes("unknown free phrase"), "unknown 不得成為候選");
  assert.ok(html().includes("未判定、將原樣保留（1）"));
  assert.ok(html().includes("unknown free phrase"), "unknown 應在獨立區與最終結果中顯示");
  const plan = api.caCurrentPlan();
  assert.ok(keys(plan.nextSel).includes("unknown free phrase"));
});

test("7 目前 Prompt 沒有同分類來源時，不允許隱含刪除", () => {
  currentSel = [];
  api.caOpen(cam([{ t: "hatsune miku", w: 1 }, { t: "classroom", w: 1 }], ""));
  click({ ca: "cat", cat: "character" });
  click({ ca: "item", id: "history:hatsune miku" });
  const plan = api.caCurrentPlan();
  assert.ok(plan.stats.blockedCurrentMissing.includes("character"));
  assert.ok(keys(plan.nextSel).includes("hatsune miku"), "不得默默移除歷史角色");
  assert.ok(html().includes("目前提示詞沒有可帶入的該分類內容"));
  const before = calls.restore;
  api.caCommit();
  assert.equal(calls.restore, before, "隱含刪除不得提交");
});

test("8 有目前來源時精確移除／加入，未選分類與 unknown 保持順序", () => {
  currentSel = [{ t: "2b (nier:automata)", w: 1 }];
  api.caOpen(cam([{ t: "hatsune miku", w: 1 }, { t: "unknown free phrase", w: 1 },
                  { t: "sitting", w: 1 }, { t: "classroom", w: 1 }], ""));
  click({ ca: "cat", cat: "character" });
  click({ ca: "item", id: "history:hatsune miku" });
  click({ ca: "item", id: "current:2b (nier:automata)" });
  const plan = api.caCurrentPlan();
  assert.deepEqual(keys(plan.nextSel),
    ["2b (nier:automata)", "unknown free phrase", "sitting", "classroom"]);
  assert.equal(plan.stats.removeCount, 1);
  assert.equal(plan.stats.addCount, 1);
  assert.deepEqual(plan.stats.blockedCurrentMissing, []);
});

test("9 commit 前再次確認來源一致", () => {
  currentSel = [{ t: "2b (nier:automata)", w: 1 }];
  const item = cam([{ t: "hatsune miku", w: 1 }], "");
  api.caOpen(item);
  click({ ca: "cat", cat: "character" });
  click({ ca: "item", id: "history:hatsune miku" });
  click({ ca: "item", id: "current:2b (nier:automata)" });
  item.category_apply_source = "unavailable";
  const before = calls.restore;
  api.caCommit();
  assert.equal(calls.restore, before, "來源變更後不得提交舊預覽");
  assert.ok(calls.toast.some(x => String(x[0]).includes("來源資料已變更")));
});

test("10 unavailable 維持停用且無法進入", () => {
  els.modalBody.innerHTML = "";
  const n = calls.toast.length;
  api.caOpen({ sel: null, category_apply_source: "unavailable", extra: "" });
  assert.equal(calls.toast.length, n + 1);
  assert.ok(!html().includes(P.CA_RECON_WARNING));
});

console.log("\n" + passed + " compatibility tests passed");
