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

// ── ⑤ 沒有衝突、但還有可復原的動作：要留復原入口 ───────────
// 把 app.js 的 paintConflictPanel()＋renderConflictPanel() 原文放進 vm，用假面板驗證實際行為
function renderPanel(conflicts, undoSize, dismissed, collapsed) {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const paint = app.slice(app.indexOf("function paintConflictPanel("), app.indexOf("function renderConflictPanel("));
  const render = app.slice(app.indexOf("function renderConflictPanel("), app.indexOf("function showConflictNotice("));
  assert.ok(paint.indexOf("function paintConflictPanel(") === 0, "app.js 要有 paintConflictPanel()");
  assert.ok(render.indexOf("function renderConflictPanel(") === 0, "app.js 要有 renderConflictPanel()");
  const panel = { hidden: true, classes: {}, html: "", paints: 0 };
  Object.defineProperty(panel, "innerHTML", {
    get: function () { return panel.html; },
    set: function (v) { panel.html = v; panel.paints++; }
  });
  panel.classList = { toggle: function (k, on) { panel.classes[k] = !!on; } };
  panel.querySelector = function () { return null; };
  const state = { size: undoSize };
  const ctx = {
    PANEL: panel, CONFLICTS: conflicts,
    CNF: {
      undo: {
        size: function () { return state.size; },
        peek: function () { return { label: "移除「purple eyes」" }; },
        clear: function () { state.size = 0; }
      },
      suppress: {}, kept: {}, active: { key: "stale" }, note: null, log: ["已移除「purple eyes」"],
      collapsed: !!collapsed, softOpen: false, dismissed: !!dismissed
    }
  };
  ctx.window = { ConflictNotice: CN, ConflictActionCore: CAC };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(
    "let cnLastHtml = \"\", cnLastList = [];\n" +
    "function $(id) { return id === \"conflictPanel\" ? PANEL : null; }\n" +
    "function conflictCore() { return window.ConflictActionCore; }\n" +
    "function conflictListNow() { return CONFLICTS; }\n" +
    paint + render + "\nrenderConflictPanel(null);", ctx);
  return { panel: panel, render: ctx.renderConflictPanel, state: state };
}

test("⑤ 沒有衝突、也沒有可復原的動作：卡片藏起來（既有行為）", function () {
  const r = renderPanel([], 0, false, false);
  assert.equal(r.panel.hidden, true, "要藏起來");
  assert.equal(r.panel.html, "", "內容要清空");
});

test("⑤b 沒有衝突、但有可復原的動作：卡片收成一列復原列，不得消失", function () {
  const r = renderPanel([], 1, false, false);
  assert.equal(r.panel.hidden, false, "卡片不得消失（原本的缺口：按錯了沒有入口復原）");
  assert.ok(r.panel.html.indexOf("cn-head-undo") >= 0, "要畫復原列");
  assert.ok(r.panel.html.indexOf("上一個動作：移除「purple eyes」") >= 0, "要寫清楚剛才做了什麼");
  assert.ok(r.panel.html.indexOf("data-cn-undo disabled") < 0, "復原鈕要可以按");
  assert.ok(r.panel.html.indexOf("data-cn-close") >= 0, "要能關閉");
  assert.ok(r.panel.html.indexOf("data-cn-toggle") < 0, "復原列沒有收合鈕");
  assert.equal(r.panel.classes["cn-collapsed"], false, "未收合就維持未收合");
});

test("⑤c 使用者按 ✕ 之後，同一輪不再自動跳出復原列", function () {
  const r = renderPanel([], 1, true, false);
  assert.equal(r.panel.hidden, true, "關閉後要維持隱藏");
  assert.equal(r.panel.html, "", "內容要清空");
});

test("⑤d 收合狀態下解除最後一個衝突：復原列不強制展開，復原後卡片維持收合", function () {
  const r = renderPanel(mockConflicts(), 1, false, true);
  assert.equal(r.panel.hidden, false);
  assert.ok(r.panel.html.indexOf("cn-row") >= 0, "有衝突時要畫完整卡片");
  assert.equal(r.panel.classes["cn-collapsed"], true, "有衝突時依 CNF.collapsed 收合");
  const back = mockConflicts();
  r.render([]);                                    // 清單清空＝最後一個衝突被解除
  assert.ok(r.panel.html.indexOf("cn-head-undo") >= 0, "要換成復原列");
  assert.equal(r.panel.hidden, false, "卡片不得消失");
  assert.equal(r.panel.classes["cn-collapsed"], true, "重畫不得翻掉使用者的收合狀態");
  r.render(back);                                  // 復原後衝突回來
  assert.ok(r.panel.html.indexOf("cn-row") >= 0, "要回到完整卡片");
  assert.equal(r.panel.classes["cn-collapsed"], true, "復原後仍維持收合");
});

test("⑤e 同樣狀態重畫不換 DOM；復原堆疊清掉之後復原列跟著收起", function () {
  const r = renderPanel([], 1, false, false);
  const paints = r.panel.paints;
  r.render([]);
  assert.equal(r.panel.paints, paints, "內容沒變就不重畫");
  r.state.size = 0;                                // 例如按了 ✕（堆疊清掉）
  r.render([]);
  assert.equal(r.panel.hidden, true, "堆疊清掉之後不得留下復原列");
});

test("⑤f app.js：關閉復原列時要清掉復原堆疊（下次生成不再跳出）", function () {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const bind = app.slice(app.indexOf("function bindConflictPanel("), app.indexOf("async function generate()"));
  const close = bind.slice(bind.indexOf('t.closest("[data-cn-close]")'));
  assert.ok(close.indexOf("CNF.undo.clear()") >= 0, "關閉時要清掉堆疊");
  assert.ok(close.indexOf("!cnLastList.length") >= 0, "只在復原列（沒有衝突）時才清；一般卡片的 ✕ 不清堆疊");
});

console.log("\n" + passed + " conflict collapse tests passed");
