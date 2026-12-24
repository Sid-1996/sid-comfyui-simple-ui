// conflict_collapse_test.mjs — 衝突卡的「摺疊狀態不得因重畫而失憶」純邏輯測試
// 不開瀏覽器、不連服務、不碰 localStorage／GPU／歷史。
// 執行：node devtools/conflict_collapse_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

let seq = 0;
function tag(text) { seq++; return { id: "t" + seq, kind: "tag", owner: "user", origin: "tag-db", text: text, weight: 1, order: seq, lora: null, disabled: false, raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null }; }
function trig(text, lora) { seq++; return { id: "l" + seq, kind: "lora-trigger", owner: "user", origin: "manual", text: text, weight: null, order: seq, lora: lora || "Amora.safetensors", disabled: false, raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null }; }
function mockConflicts() {
  const entries = [
    tag("purple eyes"), tag("black dress"),
    trig("blue eyes", "Amora.safetensors"), trig("purple dress", "Amora.safetensors")
  ];
  return P.compose({ v: 2, qualityTags: false, negativeRaw: "", positive: entries }, { semantics: S, categories: TC }).conflicts;
}
function actionsOf(conflicts) {
  const actions = {};
  conflicts.forEach(function (c, ci) {
    (c.sides || []).forEach(function (s, si) { actions[ci + ":" + si] = CAC.sideActions(c, s); });
  });
  return actions;
}

// ── ① 收合狀態要進到模型裡（重畫時才畫得對）────────────────
test("① 收合狀態進到模型：collapsed=true 時按鈕是「展開」", function () {
  const conflicts = mockConflicts();
  assert.ok(conflicts.length > 0, "要有衝突");
  const actions = actionsOf(conflicts);
  const m = CN.buildModel(conflicts, { actions: actions, collapsed: true });
  assert.equal(m.collapsed, true, "模型要帶著收合狀態");
  const html = CN.renderHTML(m);
  assert.ok(html.indexOf(">展開</button>") >= 0, "收合時按鈕要寫「展開」");
  assert.ok(html.indexOf(">收合</button>") < 0, "收合時不得再寫「收合」");
  assert.ok(html.indexOf('aria-expanded="false"') >= 0, "要標 aria-expanded=false");
});

test("①b 展開狀態：按鈕是「收合」、aria-expanded=true", function () {
  const conflicts = mockConflicts();
  const m = CN.buildModel(conflicts, { actions: actionsOf(conflicts) });
  assert.equal(m.collapsed, false);
  const html = CN.renderHTML(m);
  assert.ok(html.indexOf(">收合</button>") >= 0, "展開時按鈕要寫「收合」");
  assert.ok(html.indexOf('aria-expanded="true"') >= 0, "要標 aria-expanded=true");
});

// ── ② 重畫不得翻掉摺疊狀態 ────────────────────────────────
test("② 同一狀態重畫多次：HTML 完全相同（收合狀態不會翻轉）", function () {
  const conflicts = mockConflicts();
  const actions = actionsOf(conflicts);
  const a = CN.renderHTML(CN.buildModel(conflicts, { actions: actions, collapsed: true }));
  const b = CN.renderHTML(CN.buildModel(conflicts, { actions: actions, collapsed: true }));
  assert.equal(a, b, "同樣狀態重畫出來的 HTML 必須一模一樣");
  assert.ok(a.indexOf(">展開</button>") >= 0, "重畫後仍是收合");
  const c = CN.renderHTML(CN.buildModel(conflicts, { actions: actions, collapsed: false }));
  assert.notEqual(a, c, "收合與展開的 HTML 必須不同");
  assert.ok(c.indexOf(">收合</button>") >= 0);
});

test("②b soft 摺疊區塊的展開狀態也要跟著重畫保留", function () {
  const conflicts = mockConflicts();
  const actions = actionsOf(conflicts);
  const opened = CN.renderHTML(CN.buildModel(conflicts, { actions: actions, softOpen: true }));
  assert.ok(opened.indexOf('data-cn-soft="1" open') >= 0, "softOpen=true 時 details 要帶 open");
  const closed = CN.renderHTML(CN.buildModel(conflicts, { actions: actions, softOpen: false }));
  assert.ok(closed.indexOf('data-cn-soft="1" open') < 0, "softOpen=false 時 details 不得帶 open");
  assert.ok(closed.indexOf("data-cn-soft=\"1\"") >= 0, "details 要有 data-cn-soft 標記");
});

// ── ③ 動作對應鍵要穩定：重算後仍指向同一件事 ──────────────
test("③ sideKey 不含索引：衝突順序改變後仍指得到同一側", function () {
  const c = { kind: "exclusive_slot", slot: "eye_color", group: "eye_color", sides: [{ tag: "purple eyes", source: "sel" }, { tag: "blue eyes", source: "lora:Amora.safetensors" }] };
  const keyA = CAC.sideKey(c, 0, 1);
  const keyB = CAC.sideKey(c, 3, 1);   // 重算後索引換了
  assert.equal(keyA, keyB, "同一件事換索引後鍵不得改變");
  assert.notEqual(CAC.sideKey(c, 0, 0), CAC.sideKey(c, 0, 1), "不同側仍要不同鍵");
});

// ── ④ app.js 靜態契約 ────────────────────────────────────
test("④ app.js：重畫不得強制展開收合的卡片", function () {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const start = app.indexOf("function renderConflictPanel(");
  assert.ok(start > 0, "要有 renderConflictPanel");
  const fn = app.slice(start, app.indexOf("function showConflictNotice("));
  assert.ok(fn.indexOf('classList.remove("cn-collapsed")') < 0, "重畫時不得移除 cn-collapsed");
  assert.ok(fn.indexOf('classList.toggle("cn-collapsed"') >= 0, "重畫時要依狀態套用 cn-collapsed");
  assert.ok(fn.indexOf("CNF.collapsed") >= 0, "收合狀態要存在 CNF 裡");
  assert.ok(fn.indexOf("collapsed: CNF.collapsed") >= 0, "要把收合狀態傳給呈現層");
  assert.ok(fn.indexOf("softOpen: CNF.softOpen") >= 0, "要把 soft 展開狀態傳給呈現層");
});

test("④b app.js：切換鈕與 soft 區塊的狀態都要存起來", function () {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const bind = app.slice(app.indexOf("function bindConflictPanel("));
  assert.ok(bind.indexOf("CNF.collapsed = !CNF.collapsed") >= 0, "按鈕要更新 CNF.collapsed");
  assert.ok(/CNF\.softOpen\s*=/.test(bind), "soft 區塊要記住展開狀態");
  assert.ok(bind.indexOf("CNF.softOpen === open") >= 0, "狀態沒變時不得反覆重畫");
  assert.ok(bind.indexOf('addEventListener("toggle"') >= 0, "要監聽 details 的 toggle 事件");
  assert.ok(app.indexOf("let cnLastHtml = ") >= 0, "要記住最後一次畫的內容（內容沒變就不重畫）");
});

console.log("\n" + passed + " conflict collapse tests passed");
