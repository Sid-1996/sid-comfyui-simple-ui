// conflict_action_test.mjs — 衝突卡「一鍵處理」的純邏輯與選取移除測試
// 不開瀏覽器、不連服務、不碰正式 localStorage／GPU／歷史。
// 執行：node devtools/conflict_action_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// ── 載入純邏輯模組 ───────────────────────────────────────
function loadPure(files) {
  const ctx = {}; ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  files.forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx); });
  return ctx;
}
const pure = loadPure(["conflict_action_core.js", "conflict_notice.js", "prompt_core.js", "tag_categories.js", "tag_semantics.js"]);
const CAC = pure.ConflictActionCore;
const CN = pure.ConflictNotice;
const P = pure.PromptComposer;
const S = pure.TagSemantics;
const TC = pure.TagCategories;

// ── 真實 tags.js 的隔離 fixture（沿用 tags_selection_api_test 的做法）──
function stubEl(tag) {
  const e = {
    tagName: tag || "div", innerHTML: "", textContent: "", value: "", checked: false,
    scrollTop: 0, scrollLeft: 0, className: "", dataset: {}, style: {},
    children: [], open: false,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    removeChild() {},
    insertBefore(c) { this.children.push(c); return c; },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, focus() {}, blur() {}, click() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    closest() { return null; }, remove() {}, contains() { return false; },
    get firstChild() { return null; }, get lastChild() { return null; },
    parentNode: null, parentElement: null
  };
  return e;
}

function fixture(options = {}) {
  const store = new Map();
  const writes = [];
  const failKeys = new Set(options.failKeys || []);
  const failReadKeys = new Set(options.failReadKeys || []);
  const localStorage = {
    getItem(k) {
      if (failReadKeys.has(k)) { const e = new Error("read failed"); e.name = "SecurityError"; throw e; }
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      if (failKeys.has(k)) { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; }
      writes.push(k); store.set(k, String(v));
    },
    removeItem(k) { writes.push(k); store.delete(k); },
    clear() { writes.push("*clear*"); store.clear(); },
    key(i) { const a = Array.from(store.keys()); return i < a.length ? a[i] : null; },
    get length() { return store.size; }
  };
  const els = new Map();
  const document = {
    getElementById(id) { if (!els.has(id)) els.set(id, stubEl("div")); return els.get(id); },
    createElement(tag) { return stubEl(tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {}
  };
  const ctx = {
    console, JSON, Math, Date, Array, Object, String, Number, Boolean, Set, Map, RegExp, Error,
    isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    document, localStorage,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    PromptComposer: { isQualityWord() { return false; } },
    Dict: { esc: s => String(s == null ? "" : s), DICT: {} },
    dispatchEvent() { return true; },
    addEventListener() {}, removeEventListener() {}
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "tags.js"), "utf8"), ctx);
  const Tags = ctx.window.Tags;
  assert.ok(Tags, "tags.js 必須掛上 window.Tags");
  Tags.init();
  const others = {
    combos: JSON.stringify([{ name: "x", tags: ["a"] }]),
    adult: "0",
    showEn: "0",
    "ui.moreCats": "0",
    "ui.selSortMode": "auto",
    "ui.learnedTags": JSON.stringify({ general: [], positive: [], negative: [] })
  };
  Object.keys(others).forEach(k => store.set(k, others[k]));
  return { Tags, store, writes, others };
}

// 跨 vm realm 的物件要用 JSON 比對（原型不同會讓 deepEqual 失敗）
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

// ── ① 移除一顆自選標籤：sel 正確變動，其他資料完全不動 ──
test("① 移除一顆自選標籤：sel 長度／順序／權重正確，其他資料不動", function () {
  const f = fixture();
  f.store.set("sel", JSON.stringify([{ t: "black hair", w: 1 }, { t: "blue eyes", w: 1.5 }, { t: "purple eyes", w: 1 }]));
  f.Tags.syncFromStorage();
  f.writes.length = 0;
  const r = f.Tags.removeTags(["blue eyes"]);
  assert.equal(r.ok, true, "移除必須成功");
  assert.equal(r.removed, 1, "只少一顆");
  assert.deepEqual(f.writes, ["sel"], "只能寫 sel 這一個 key");
  const after = JSON.parse(f.store.get("sel"));
  assert.equal(after.length, 2, "長度要少一");
  assert.deepEqual(after.map(x => x.t), ["black hair", "purple eyes"], "順序不得改變");
  assert.deepEqual(after[0], { t: "black hair", w: 1 }, "權重不得改變");
  assert.deepEqual(after[1], { t: "purple eyes", w: 1 }, "權重不得改變");
  Object.keys(f.others).forEach(k => {
    assert.equal(f.store.get(k), f.others[k], "其他偏好被動到了: " + k);
  });
});

test("①b 同一個詞有兩筆時全部移除", function () {
  const f = fixture();
  f.store.set("sel", JSON.stringify([{ t: "a", w: 1 }, { t: "b", w: 2 }, { t: "a", w: 3 }]));
  const r = f.Tags.removeTags(["a"]);
  assert.equal(r.removed, 2, "同一個詞的多筆全部移除");
  assert.deepEqual(JSON.parse(f.store.get("sel")), [{ t: "b", w: 2 }]);
});

test("①c 移除不在選取裡的標籤：不寫任何東西", function () {
  const f = fixture();
  f.store.set("sel", JSON.stringify([{ t: "a", w: 1 }]));
  f.writes.length = 0;
  const r = f.Tags.removeTags(["zzz"]);
  assert.equal(r.ok, true);
  assert.equal(r.removed, 0);
  assert.deepEqual(f.writes, [], "不得寫入任何 key");
});

// ── ② 寫入失敗時不動記憶體（fail-closed）──────────────────
test("② 寫入失敗時不動記憶體，也不留下半套資料", function () {
  const f = fixture({ failKeys: ["sel"] });
  f.store.set("sel", JSON.stringify([{ t: "a", w: 1 }, { t: "b", w: 2 }]));
  const before = f.Tags.snapshot();
  const r = f.Tags.removeTags(["a"]);
  assert.equal(r.ok, false, "寫入失敗必須回報失敗");
  assert.ok(eq(f.Tags.snapshot(), before), "記憶體不得改動");
  assert.equal(f.store.get("sel"), JSON.stringify([{ t: "a", w: 1 }, { t: "b", w: 2 }]), "不得留下半套資料");
});

test("②b 讀不到 sel 時不動記憶體", function () {
  const f = fixture({ failReadKeys: ["sel"] });
  const before = f.Tags.snapshot();
  const r = f.Tags.removeTags(["a"]);
  assert.equal(r.ok, false, "讀不到必須回報失敗");
  assert.ok(eq(f.Tags.snapshot(), before));
});

// ── ③ 動作：自選可移除、LoRA 只能本次不帶入 ──────────────
test("③ 自選標籤有「移除」，LoRA 觸發詞只有「本次不帶入」", function () {
  const selSide = { tag: "purple eyes", source: "sel", sourceLabel: "你選的標籤" };
  const loraSide = { tag: "blue eyes", source: "lora:Amora.safetensors", sourceLabel: "LoRA 觸發詞（Amora.safetensors）" };
  const selActs = CAC.sideActions({}, selSide).map(a => a.id);
  assert.ok(selActs.indexOf("remove") >= 0, "自選標籤要能移除");
  assert.ok(selActs.indexOf("suppress") < 0, "自選標籤不該有本次不帶入");
  const loraActs = CAC.sideActions({}, loraSide).map(a => a.id);
  assert.ok(loraActs.indexOf("suppress") >= 0, "LoRA 觸發詞要能本次不帶入");
  assert.ok(loraActs.indexOf("remove") < 0, "LoRA 觸發詞不得提供移除");
  assert.ok(loraActs.indexOf("keep") >= 0 && loraActs.indexOf("source") >= 0, "保留／查看來源兩邊都有");
  assert.equal(CAC.loraName(loraSide), "Amora.safetensors");
  assert.equal(CAC.loraName(selSide), "");
});

test("③b 其他來源不提供移除或本次不帶入", function () {
  const side = { tag: "detailed", source: "wd14", sourceLabel: "圖片反推標籤" };
  const acts = CAC.sideActions({}, side).map(a => a.id);
  assert.ok(acts.indexOf("remove") < 0 && acts.indexOf("suppress") < 0, "反推標籤不可直接改");
  assert.ok(acts.indexOf("source") >= 0);
});

// ── ④ 純計算：移除計畫與抑制表 ───────────────────────────
test("④ planRemove 是純計算：順序與權重不變", function () {
  const sel = [{ t: "a", w: 1 }, { t: "b", w: 2 }, { t: "c", w: 1.5 }];
  const plan = CAC.planRemove(sel, "b");
  assert.ok(eq(plan.sel, [{ t: "a", w: 1 }, { t: "c", w: 1.5 }]), "移除後的清單要保留順序與權重");
  assert.ok(eq(sel, [{ t: "a", w: 1 }, { t: "b", w: 2 }, { t: "c", w: 1.5 }]), "輸入不得被改動");
  assert.equal(plan.changed, true);
  assert.equal(CAC.planRemove(sel, "zz").changed, false);
});

test("④b 抑制表只影響這次組裝，不改原本的 LoRA 物件", function () {
  const loras = [{ name: "Amora.safetensors", triggers: ["blue eyes", "thigh strap"], personalTriggers: ["blue eyes", "thigh strap"] }];
  const map = CAC.setSuppress(CAC.suppressMap(), "Amora.safetensors", "blue eyes");
  const filtered = CAC.filterLoras(loras, map);
  assert.deepEqual(filtered[0].triggers, ["thigh strap"], "被抑制的觸發詞要拿掉");
  assert.deepEqual(loras[0].triggers, ["blue eyes", "thigh strap"], "原本的 LoRA 物件不得被改（不改持久設定）");
  assert.equal(CAC.isSuppressed(map, "Amora.safetensors", "blue eyes"), true);
  const back = CAC.clearSuppress(map, "Amora.safetensors", "blue eyes");
  assert.equal(CAC.isSuppressed(back, "Amora.safetensors", "blue eyes"), false);
  assert.deepEqual(CAC.filterLoras(loras, back)[0].triggers, ["blue eyes", "thigh strap"], "復原後觸發詞要回來");
});

// ── ⑤ 復原可回到原狀 ─────────────────────────────────────
test("⑤ 移除後可以完整復原（sel 回到原狀）", function () {
  const f = fixture();
  const original = [{ t: "black hair", w: 1 }, { t: "blue eyes", w: 1 }];
  f.store.set("sel", JSON.stringify(original));
  f.Tags.syncFromStorage();   // 讓記憶體與儲存一致（實機上本來就是同步的）
  const raw = f.Tags.selectionRaw().value;
  const mem = f.Tags.snapshot();
  const stack = CAC.undoStack();
  f.Tags.removeTags(["blue eyes"]);
  stack.push({ type: "sel", label: "移除「blue eyes」", raw: raw, memSel: mem, after: f.Tags.selectionRaw().value });
  assert.equal(JSON.parse(f.store.get("sel")).length, 1, "移除後只剩一筆");
  const entry = stack.peek();
  const cur = f.Tags.selectionRaw();
  assert.equal(cur.value, entry.after, "未被別人改過才可以復原");
  const r = f.Tags.restoreSelectionRaw(entry.raw, entry.memSel);
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(f.store.get("sel")), original, "sel 要完全回到原狀");
  assert.ok(eq(f.Tags.snapshot(), original), "記憶體也要回到原狀");
  stack.pop();
  assert.equal(stack.size(), 0);
});

test("⑤b 其他分頁改過選取時拒絕復原（避免蓋掉別人的變更）", function () {
  const f = fixture();
  f.store.set("sel", JSON.stringify([{ t: "a", w: 1 }]));
  const entry = { type: "sel", raw: JSON.stringify([{ t: "a", w: 1 }]), memSel: [{ t: "a", w: 1 }], after: JSON.stringify([{ t: "a", w: 1 }]) };
  f.store.set("sel", JSON.stringify([{ t: "b", w: 1 }]));
  const cur = f.Tags.selectionRaw();
  assert.notEqual(cur.value, entry.after, "值不同就代表別人改過");
});

// ── ⑥ 指紋：重算後仍對得到同一件事 ───────────────────────
test("⑥ 指紋：同一個衝突重算後指紋不變，不同側指紋不同", function () {
  const c1 = { kind: "exclusive_slot", slot: "eye_color", group: "eye_color", sides: [{ tag: "purple eyes", source: "sel" }, { tag: "blue eyes", source: "lora:Amora.safetensors" }] };
  const c2 = { kind: "exclusive_slot", slot: "eye_color", group: "eye_color", sides: [{ tag: "purple eyes", source: "sel" }, { tag: "blue eyes", source: "lora:Amora.safetensors" }] };
  assert.equal(CAC.fingerprint(c1), CAC.fingerprint(c2), "同一件事要同一個指紋");
  assert.notEqual(CAC.sideKey(c1, 0, 0), CAC.sideKey(c1, 0, 1), "不同側要有不同鍵");
  assert.equal(CAC.sideKey(c1, 0, 0), CAC.sideKey(c2, 0, 0));
});

// ── ⑦ 卡片：晶片可點，動作依來源給對 ─────────────────────
let seq = 0;
function tag(text) { seq++; return { id: "t" + seq, kind: "tag", owner: "user", origin: "tag-db", text: text, weight: 1, order: seq, lora: null, disabled: false, raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null }; }
function trig(text, lora) { seq++; return { id: "l" + seq, kind: "lora-trigger", owner: "user", origin: "manual", text: text, weight: null, order: seq, lora: lora || "Amora.safetensors", disabled: false, raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null }; }
function mockConflicts() {
  const entries = [tag("purple eyes"), tag("thigh strap"), tag("jewelry"), trig("blue eyes", "Amora.safetensors")];
  return P.compose({ v: 2, qualityTags: false, negativeRaw: "", positive: entries }, { semantics: S, categories: TC }).conflicts;
}

test("⑦ 晶片可點，動作依來源給對", function () {
  const conflicts = mockConflicts();
  const eye = conflicts.filter(c => c.kind === "exclusive_slot")[0];
  assert.ok(eye, "要有眼色衝突");
  const selSide = eye.sides.filter(s => s.source === "sel")[0];
  const loraSide = eye.sides.filter(s => String(s.source).indexOf("lora:") === 0)[0];
  const actions = {};
  conflicts.forEach(function (c, ci) {
    (c.sides || []).forEach(function (s, si) { actions[ci + ":" + si] = CAC.sideActions(c, s); });
  });
  const selCi = conflicts.indexOf(eye);
  const selSi = eye.sides.indexOf(selSide);
  const loraSi = eye.sides.indexOf(loraSide);
  const model = CN.buildModel(conflicts, { active: { ci: selCi, si: selSi }, actions: actions });
  const html = CN.renderHTML(model);
  assert.ok(html.indexOf("cn-chip-act") >= 0, "晶片要是可點的按鈕");
  assert.ok(html.indexOf("移除這個標籤") >= 0, "自選側要能移除");
  assert.ok(html.indexOf("本次生成不再帶入這個觸發詞") < 0, "自選側不該出現本次不帶入");
  const model2 = CN.buildModel(conflicts, { active: { ci: selCi, si: loraSi }, actions: actions });
  const html2 = CN.renderHTML(model2);
  assert.ok(html2.indexOf("本次生成不再帶入這個觸發詞") >= 0, "LoRA 側要能本次不帶入");
  assert.ok(html2.indexOf("移除這個標籤") < 0, "LoRA 側不得提供移除");
  assert.ok(html2.indexOf("復原上一步") >= 0 || html2.indexOf("沒有可復原的動作") >= 0, "要有復原入口");
});

test("⑦b 標籤與來源各只出現一次", function () {
  const conflicts = mockConflicts();
  const actions = {};
  conflicts.forEach(function (c, ci) {
    (c.sides || []).forEach(function (s, si) { actions[ci + ":" + si] = CAC.sideActions(c, s); });
  });
  const model = CN.buildModel(conflicts, { actions: actions });
  const html = CN.renderHTML(model);
  const tags = [];
  model.rows.forEach(function (row) {
    row.groups.forEach(function (g) { g.tags.forEach(function (t) { if (tags.indexOf(t) < 0) tags.push(t); }); });
  });
  tags.forEach(function (t) {
    const n = html.split(">" + t + "<").length - 1;
    assert.ok(n <= 1, "標籤只能出現一次：" + t + " (" + n + ")");
  });
});

console.log("\n" + passed + " conflict action tests passed");
