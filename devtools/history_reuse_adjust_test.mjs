// history_reuse_adjust_test.mjs — 歷史「狀態還原」可調整版：純資料層測試
// 驗證：逐項勾選／Negative 與 LoRA 模式／補充描述模式／不調整時與舊行為一致。
// 執行：node devtools/history_reuse_adjust_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const start = app.indexOf("function buildReusePlan(it)");
const end = app.indexOf("/* ==== CATEGORY_APPLY_PLANNER_START", start);
assert.ok(start >= 0 && end > start, "history reuse functions were not found");
const source = app.slice(start, end);

function fixture(currentSel) {
  const store = new Map([["sel", "before-sel"], ["ui.extra", "before-extra"], ["ui.settings", "before-settings"], ["ui.loras", "before-loras"]]);
  const calls = { restore: null, persist: 0, writes: [], toast: [], saves: 0, saveOk: true };
  const els = { pos: { value: "before-extra" }, neg: { value: "before-neg" } };
  const $ = id => els[id];
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { calls.writes.push([k, v]); store.set(k, String(v)); }
  };
  const win = {
    Tags: {
      snapshot() { return JSON.parse(JSON.stringify(currentSel || [])); },
      restore(sel) { calls.restore = JSON.parse(JSON.stringify(sel)); }
    },
    LoraMigration: { saveState() { calls.saves++; return calls.saveOk ? { ok: true } : { ok: false, message: "save failed" }; } }
  };
  const context = {
    $, localStorage, window: win, S: { loras: [{ name: "current.safetensors", display: "Current", strength: 0.7 }], loraCiv: {} },
    esc: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
    loraItem: () => null, loraParseItems: x => x.items, loraSerialize: x => x,
    LORA: { active: null, editing: -1 }, renderLoraSelected() {}, renderLoraPick() {}, renderLoraTriggers() {}, renderLoraBackupNotice() {},
    persistSettings() { calls.persist++; }, updateWarn() {}, toast(m) { calls.toast.push(m); },
    openModal() {}, closeModal() {},
    JSON, Object, Array, String, Number, Set
  };
  vm.runInNewContext(source + "\nthis.api = { buildReusePlan, buildPositiveReusePlan, reuseStateOf, reuseResultSel, reuseApply, commitReuse, reuseSummaryText, hasPositiveSnapshot };", context);
  return { context, calls, store, els };
}

let passed = 0;
function test(name, fn) { fn(); passed++; console.log("PASS " + name); }

const HISTORY = {
  sel: [{ t: "blue eyes", w: 1.2 }, { t: "red hair", w: 1 }, { t: "school uniform", w: 1 }],
  extra: "history extra",
  neg: "worst quality",
  loras: [{ name: "history.safetensors", display: "History", strength: 0.85 }]
};

test("預設狀態＝全部勾選，且 Negative／LoRA 依欄位存在與否決定", () => {
  const f = fixture();
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);
  assert.equal(st.checked.size, 3, "三個歷史標籤全部勾選");
  assert.equal(st.negMode, "replace", "有 Negative 欄位 → 以歷史取代");
  assert.equal(st.loraMode, "replace", "有 LoRA 欄位 → 以歷史取代");
  assert.equal(st.extraMode, "replace");
});

test("缺欄位時預設維持舊語意：Negative 保留、LoRA 保留", () => {
  const f = fixture();
  const plan = f.context.api.buildReusePlan({ sel: [], extra: "" });
  const st = f.context.api.reuseStateOf(plan);
  assert.equal(st.negMode, "keep");
  assert.equal(st.loraMode, "keep");
});

test("不調整時套用結果與原本「全有或全無」完全一致", () => {
  const f = fixture([{ t: "old current tag", w: 1 }]);
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);
  assert.deepEqual(JSON.parse(JSON.stringify(f.context.api.reuseResultSel(plan, st))), HISTORY.sel,
    "全部勾選時就是整組換成歷史標籤");
  assert.ok(f.context.api.commitReuse(plan, st));
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.restore)), HISTORY.sel);
  assert.equal(f.els.neg.value, "worst quality");
  assert.equal(f.els.pos.value, "history extra");
  assert.equal(f.calls.persist, 1, "Negative 被替換才寫入設定");
});

test("只勾選部分標籤：只還原勾選者，其餘保留目前提示詞的內容", () => {
  const f = fixture([{ t: "keep me", w: 1 }, { t: "blue eyes", w: 1 }]);
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);
  st.checked = new Set([1]);   // 只勾 red hair
  const sel = f.context.api.reuseResultSel(plan, st);
  assert.deepEqual(Array.from(sel.map(e => e.t)), ["keep me", "blue eyes", "red hair"],
    "目前已有的標籤保留，勾選的 red hair 用歷史值帶入");
  assert.equal(sel.find(e => e.t === "blue eyes").w, 1, "未勾選者保留目前權重");
  assert.equal(sel.find(e => e.t === "red hair").w, 1, "勾選者用歷史權重");
});

test("Negative 三種模式：保留目前／以歷史取代／清空", () => {
  const f = fixture();
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);

  st.negMode = "keep";
  assert.equal(f.context.api.reuseApply(plan, st).negText, null, "keep 不動目前值");

  st.negMode = "replace";
  assert.equal(f.context.api.reuseApply(plan, st).negText, "worst quality");

  st.negMode = "clear";
  assert.equal(f.context.api.reuseApply(plan, st).negText, "");

  st.negMode = "keep";
  f.context.api.commitReuse(plan, st);
  assert.equal(f.els.neg.value, "before-neg", "keep 時不寫入 Negative");
  assert.equal(f.calls.persist, 0);
});

test("LoRA 三種模式：保留目前／以歷史取代／清空", () => {
  const f = fixture();
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);

  st.loraMode = "keep";
  assert.equal(f.context.api.reuseApply(plan, st).loraList, null);

  st.loraMode = "replace";
  // 2026-12-18 行為變更：以歷史為底，但保留目前沒被歷史提到的 LoRA 條目
  //（fixture 的目前清單有 current.safetensors，歷史只有 history.safetensors）
  const replaced = f.context.api.reuseApply(plan, st);
  assert.equal(replaced.loraList.length, 2, "歷史 1 筆 + 目前未提到的 1 筆");
  assert.deepEqual(replaced.loraList.map(x => x.name),
    ["history.safetensors", "current.safetensors"]);

  st.loraMode = "clear";
  assert.equal(f.context.api.reuseApply(plan, st).loraList.length, 0, "清空 → 空的 LoRA 清單");

  st.loraMode = "keep";
  f.context.api.commitReuse(plan, st);
  assert.equal(f.calls.saves, 0, "keep 時不寫 LoRA 狀態");
});

test("補充描述模式：保留目前／以歷史取代／清空", () => {
  const f = fixture();
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);
  st.extraMode = "keep";
  assert.equal(f.context.api.reuseApply(plan, st).extra, null);
  st.extraMode = "replace";
  assert.equal(f.context.api.reuseApply(plan, st).extra, "history extra");
  st.extraMode = "clear";
  assert.equal(f.context.api.reuseApply(plan, st).extra, "");
});

test("摘要文字要說明將還原幾個標籤、Negative／LoRA 是否更換", () => {
  const f = fixture();
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);
  let s = f.context.api.reuseSummaryText(plan, st);
  assert.ok(s.indexOf("3 / 3") >= 0, "要顯示幾個標籤");
  assert.ok(s.indexOf("會以歷史 Negative 取代") >= 0);
  assert.ok(s.indexOf("會替換目前 LoRA") >= 0);
  st.negMode = "clear";
  st.loraMode = "keep";
  s = f.context.api.reuseSummaryText(plan, st);
  assert.ok(s.indexOf("會清空目前 Negative") >= 0);
  assert.ok(s.indexOf("目前 LoRA 保留") >= 0);
});

test("缺少完整正向資料時仍然擋下，不猜測", () => {
  const f = fixture();
  const plan = f.context.api.buildReusePlan({ sel: [], neg: "x" });
  assert.equal(plan.positiveReady, false);
  assert.equal(f.context.api.commitReuse(plan), false);
  assert.equal(f.calls.restore, null);
  assert.equal(f.els.pos.value, "before-extra");
  assert.equal(f.els.neg.value, "before-neg");
});

test("LoRA 儲存失敗時不得套用任何其他變更", () => {
  const f = fixture();
  f.calls.saveOk = false;
  const plan = f.context.api.buildReusePlan(HISTORY);
  const st = f.context.api.reuseStateOf(plan);
  assert.equal(f.context.api.commitReuse(plan, st), false);
  assert.equal(f.calls.restore, null);
  assert.equal(f.els.pos.value, "before-extra");
});

console.log("\n" + passed + " history reuse adjust tests passed");
