// conflict_collapse_ui_test.mjs — 衝突卡「摺疊狀態不得因重畫而失憶」與「最後一個衝突解除後仍可復原」
// 的實機（無頭 Chrome）測試。
//
// 隔離：不碰作者的真實 profile、不碰真實 localStorage（用獨立的 --user-data-dir）。
// 需要本機有 simple_ui 服務：預設連 7860；驗證隔離執行個體時用 SIMPLE_UI_URL 指向它的位址，例如
//   SIMPLE_UI_URL=http://127.0.0.1:7861 node devtools/conflict_collapse_ui_test.mjs
// 沒有 Chrome 或沒有服務時會 SKIP（不當失敗）。
// 執行：node devtools/conflict_collapse_ui_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9334;
const BASE = (process.env.SIMPLE_UI_URL || "http://127.0.0.1:7860").replace(/\/+$/, "");
const PAGE = BASE + "/?v=37";
// 只有一個衝突的選取：把它解除後就沒有衝突了（用來驗證復原列）
const SEL_ONE = [{ t: "purple eyes", w: 1 }, { t: "blue eyes", w: 1 }];
const PROFILE = path.join(os.tmpdir(), "cn-collapse-ui-test-profile");
const SEL = [
  { t: "purple eyes", w: 1 }, { t: "blue eyes", w: 1 },
  { t: "black dress", w: 1 }, { t: "purple dress", w: 1 }
];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.waiting = new Map(); }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const c = new CDP(ws);
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && c.waiting.has(msg.id)) {
        const { res, rej } = c.waiting.get(msg.id); c.waiting.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      }
    };
    return c;
  }
  send(method, params) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.waiting.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
      setTimeout(() => { if (this.waiting.has(id)) { this.waiting.delete(id); rej(new Error("timeout " + method)); } }, 20000);
    });
  }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error("page error: " + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result.value;
  }
}

async function waitForDevtools() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch("http://127.0.0.1:" + PORT + "/json/version"); if (r.ok) return; } catch (e) {}
    await sleep(250);
  }
  throw new Error("devtools 沒起來");
}

const PAGE_SCRIPT = `(async () => {
  const p = document.getElementById("conflictPanel");
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const vis = (el) => !!(el && el.getBoundingClientRect().height > 0);
  const snap = () => {
    const body = p.querySelector(".cn-body");
    const det = p.querySelector("details.cn-details");
    const tog = p.querySelector("[data-cn-toggle]");
    const undo = p.querySelector("[data-cn-undo]");
    return {
      cls: p.className, hidden: p.hidden,
      panelH: Math.round(p.getBoundingClientRect().height),
      bodyH: body ? Math.round(body.getBoundingClientRect().height) : null,
      toggleText: tog ? tog.textContent : null,
      toggleVisible: vis(tog),
      undoVisible: vis(undo),
      undoDisabled: undo ? !!undo.disabled : null,
      closeVisible: vis(p.querySelector("[data-cn-close]")),
      rows: p.querySelectorAll(".cn-row").length,
      softOpen: det ? det.open : null,
      acts: p.querySelectorAll(".cn-acts").length,
      actRowTitle: (function () {
        const a = p.querySelector(".cn-acts");
        return a ? a.closest(".cn-row").querySelector(".cn-row-title").textContent : null;
      })(),
      sel: JSON.parse(localStorage.getItem("sel") || "[]").map(x => x.t)
    };
  };
  const recompute = async () => {
    window.dispatchEvent(new CustomEvent("tags:change", { detail: { reason: "test" } }));
    await sleep(500);
  };
  const toggle = () => p.querySelector("[data-cn-toggle]").click();
  const chipOf = (text) => Array.from(p.querySelectorAll(".cn-chip-act")).find(c => c.textContent.indexOf(text) === 0);
  const out = {};
  out.init = snap();

  // ① 使用者按「收合」
  toggle(); await sleep(250);
  out.afterCollapse = snap();

  // ② 收合狀態下按復原鈕（沒有可復原動作 → disabled，按了不動）
  const undoBtn = p.querySelector("[data-cn-undo]");
  if (undoBtn) undoBtn.click();
  await sleep(250);
  out.afterUndoClick = snap();

  // ③ 收合狀態下重算兩次（等同選取變動後的 150ms 去抖重算）
  await recompute();
  out.afterRecompute = snap();
  await recompute();
  out.afterRecompute2 = snap();

  // ④ 展開 → 點晶片開動作列 → 再收合 → 動作觸發的重畫也不得翻掉收合
  toggle(); await sleep(250);
  const chip = chipOf("purple eyes");
  if (chip) { chip.click(); await sleep(250); }
  out.afterChip = snap();
  toggle(); await sleep(250);
  out.afterCollapseAgain = snap();
  const keepBtn = p.querySelector('[data-act="keep"]');
  if (keepBtn) keepBtn.click();          // 程式化點擊（收合時按鈕被隱藏，但重畫路徑一樣）
  await sleep(350);
  out.afterKeepAction = snap();
  const srcBtn = p.querySelector('[data-act="source"]');
  if (srcBtn) srcBtn.click();
  await sleep(350);
  out.afterSourceAction = snap();
  await recompute();
  out.afterRecompute3 = snap();

  // ⑤ 展開回來：動作列仍對應同一列
  toggle(); await sleep(250);
  out.afterExpand = snap();

  // ⑥ soft 摺疊區塊展開 → 重算 → 不得自己縮回去
  const sum = p.querySelector("details.cn-details summary");
  if (sum) { sum.click(); await sleep(300); }
  out.afterSoftOpen = snap();
  await recompute();
  out.afterRecompute4 = snap();

  // ⑦ 內容沒變的重算不該再換掉 DOM（避免閃爍／捲動跳動）
  let mutations = 0;
  const mo = new MutationObserver(recs => { recs.forEach(r => { if (r.type === "childList") mutations++; }); });
  mo.observe(p, { childList: true, subtree: true });
  await recompute();
  mo.disconnect();
  out.mutationsOnNoopRecompute = mutations;

  // ⑧ 一鍵處理仍可用：移除自選標籤 → 復原
  const rm = p.querySelector('[data-act="remove"]');
  if (rm) { rm.click(); await sleep(450); }
  out.afterRemove = snap();
  const undo2 = p.querySelector("[data-cn-undo]");
  if (undo2) { undo2.click(); await sleep(450); }
  out.afterUndo = snap();

  // ⑨ 最後再收合一次並重算，收合必須穩定
  toggle(); await sleep(250);
  await recompute();
  out.finalCollapsed = snap();
  return out;
})()`;

// 第二個情境：只剩最後一個衝突時把它解除 → 卡片要收成復原列（不得連復原入口一起消失）
const UNDO_SCRIPT = `(async () => {
  const p = document.getElementById("conflictPanel");
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const vis = (el) => !!(el && el.getBoundingClientRect().height > 0);
  const sel = () => JSON.parse(localStorage.getItem("sel") || "[]").map(x => x.t);
  const snap = () => {
    const undo = p.querySelector("[data-cn-undo]");
    const rect = p.getBoundingClientRect();
    const de = document.documentElement;
    return {
      hidden: p.hidden, panelH: Math.round(rect.height), panelW: Math.round(rect.width),
      hasBody: !!p.querySelector(".cn-body"), rows: p.querySelectorAll(".cn-row").length,
      isUndoBar: !!p.querySelector(".cn-head-undo"),
      undoVisible: vis(undo), undoDisabled: undo ? !!undo.disabled : null,
      closeVisible: vis(p.querySelector("[data-cn-close]")),
      hasToggle: !!p.querySelector("[data-cn-toggle]"),
      sub: (p.querySelector(".cn-sub") || {}).textContent || null,
      sel: sel(),
      scroll: [de.scrollWidth > de.clientWidth, de.scrollHeight > de.clientHeight]
    };
  };
  const recompute = async () => {
    window.dispatchEvent(new CustomEvent("tags:change", { detail: { reason: "test" } }));
    await sleep(500);
  };
  const removePurpleEyes = async () => {
    const chip = Array.from(p.querySelectorAll(".cn-chip-act")).find(c => c.textContent.indexOf("purple eyes") === 0);
    if (chip) { chip.click(); await sleep(250); }
    const rm = p.querySelector('[data-act="remove"]');
    if (rm) { rm.click(); await sleep(500); }
  };
  const out = {};
  out.start = snap();

  // ① 移除最後一個衝突裡的自選標籤
  await removePurpleEyes();
  out.afterRemove = snap();

  // ② 同樣狀態再重算：復原列不得消失，也不得換掉 DOM（不閃爍）
  let mutations = 0;
  const mo = new MutationObserver(recs => { recs.forEach(r => { if (r.type === "childList") mutations++; }); });
  mo.observe(p, { childList: true });
  await recompute();
  mo.disconnect();
  out.afterRecompute = snap();
  out.mutationsOnNoopRecompute = mutations;

  // ③ 按復原：標籤與衝突回來，卡片回到完整內容
  const undo = p.querySelector("[data-cn-undo]");
  if (undo) { undo.click(); await sleep(500); }
  out.afterUndo = snap();

  // ④ 再移除一次 → 按 ✕ 關閉復原列：同一輪不再自動跳出
  await removePurpleEyes();
  out.afterRemoveAgain = snap();
  const close = p.querySelector("[data-cn-close]");
  if (close) { close.click(); await sleep(300); }
  out.afterClose = snap();
  await recompute();
  out.afterCloseRecompute = snap();
  return out;
})()`;

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("SKIP：找不到 Chrome（" + CHROME + "），略過實機測試"); return; }
  let alive = false;
  try { const r = await fetch(BASE + "/api/status", { signal: AbortSignal.timeout(3000) }); alive = r.ok; } catch (e) {}
  if (!alive) { console.log("SKIP：" + BASE + " 沒有服務，略過實機測試"); return; }

  fs.rmSync(PROFILE, { recursive: true, force: true });
  const proc = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--window-size=1600,1000", "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE, "about:blank"], { stdio: "ignore" });
  try {
    await waitForDevtools();
    const created = await (await fetch("http://127.0.0.1:" + PORT + "/json/new?url=about:blank", { method: "PUT" })).json();
    const cdp = await CDP.connect(created.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Page.navigate", { url: PAGE });
    await sleep(2500);
    await cdp.eval(`localStorage.setItem("sel", ${JSON.stringify(JSON.stringify(SEL))}); location.reload(); true;`);
    await sleep(3000);
    const r = await cdp.eval(PAGE_SCRIPT);

    test("① 卡片有衝突、有收合鈕", function () {
      assert.ok(r.init.rows > 0, "面板要有衝突列");
      assert.equal(r.init.toggleText, "收合", "初始按鈕文字是收合");
      assert.equal(r.init.softOpen, false, "soft 區塊預設收合");
    });
    test("② 按收合後：body 隱藏、按鈕變「展開」、標題列按鈕仍可見", function () {
      assert.ok(r.afterCollapse.cls.indexOf("cn-collapsed") >= 0, "要有 cn-collapsed");
      assert.equal(r.afterCollapse.bodyH, 0, "body 要隱藏");
      assert.equal(r.afterCollapse.toggleText, "展開");
      assert.equal(r.afterCollapse.toggleVisible, true, "收合鈕仍要可見");
      assert.equal(r.afterCollapse.closeVisible, true, "關閉鈕仍要可見");
      assert.equal(r.afterCollapse.undoVisible, true, "復原鈕仍要可見");
    });
    test("③ 收合狀態下按復原鈕（沒有可復原動作）：不動、也不展開卡片", function () {
      assert.equal(r.afterUndoClick.undoDisabled, true, "沒有可復原動作時按鈕應是 disabled");
      assert.ok(r.afterUndoClick.cls.indexOf("cn-collapsed") >= 0, "仍要收合");
      assert.equal(r.afterUndoClick.panelH, r.afterCollapse.panelH, "高度不得變化");
    });
    test("④ 收合狀態下重算（150ms 去抖那條路徑）：卡片不得自己展開", function () {
      assert.ok(r.afterRecompute.cls.indexOf("cn-collapsed") >= 0, "重算後仍要收合");
      assert.equal(r.afterRecompute.bodyH, 0, "body 仍要隱藏");
      assert.equal(r.afterRecompute.toggleText, "展開", "按鈕文字不得翻回「收合」");
      assert.equal(r.afterRecompute.panelH, r.afterCollapse.panelH, "面板高度不得變化");
      assert.ok(r.afterRecompute2.cls.indexOf("cn-collapsed") >= 0, "再重算仍要收合");
      assert.equal(r.afterRecompute2.panelH, r.afterCollapse.panelH, "高度不得跳動");
    });
    test("⑤ 點晶片開動作列 → 再收合 → 執行「保留／查看來源」的重畫：仍維持收合", function () {
      assert.ok(r.afterChip.acts >= 1, "點晶片要有動作列");
      assert.equal(r.afterChip.actRowTitle, "眼睛顏色", "動作列要在眼色那一列");
      assert.ok(r.afterCollapseAgain.cls.indexOf("cn-collapsed") >= 0, "再收合要生效");
      assert.ok(r.afterKeepAction.cls.indexOf("cn-collapsed") >= 0, "執行「保留這個」後仍要收合");
      assert.equal(r.afterKeepAction.panelH, r.afterCollapse.panelH, "高度不得變化");
      assert.ok(r.afterSourceAction.cls.indexOf("cn-collapsed") >= 0, "執行「查看來源」後仍要收合");
      assert.equal(r.afterSourceAction.panelH, r.afterCollapse.panelH, "高度不得變化");
      assert.ok(r.afterRecompute3.cls.indexOf("cn-collapsed") >= 0, "動作後再重算仍要收合");
    });
    test("⑥ 展開回來：動作列仍對應同一列（不得跳列）", function () {
      assert.equal(r.afterExpand.cls.indexOf("cn-collapsed") < 0, true, "不得還在收合");
      assert.ok(r.afterExpand.bodyH > 0, "body 要顯示");
      assert.equal(r.afterExpand.toggleText, "收合");
      assert.equal(r.afterExpand.actRowTitle, "眼睛顏色", "動作列不得跳到別列");
      assert.equal(r.afterExpand.acts, r.afterChip.acts, "動作列數量不得變");
    });
    test("⑦ soft 摺疊區塊展開後，重算不得自己縮回去", function () {
      assert.equal(r.afterSoftOpen.softOpen, true, "使用者展開後要是展開的");
      assert.equal(r.afterRecompute4.softOpen, true, "重算後仍要展開（原本的 bug）");
      assert.equal(r.afterRecompute4.panelH, r.afterSoftOpen.panelH, "面板高度不得跳動");
    });
    test("⑧ 內容沒變的重算不再換掉 DOM（不閃爍）", function () {
      assert.equal(r.mutationsOnNoopRecompute, 0, "不該有 childList 變動，實際：" + r.mutationsOnNoopRecompute);
    });
    test("⑨ 一鍵處理仍可用：移除自選標籤 → 復原", function () {
      assert.ok(r.afterRemove.sel.indexOf("purple eyes") < 0, "移除後 sel 不得還有 purple eyes");
      assert.equal(r.afterRemove.sel.length, 3, "移除後剩 3 筆");
      assert.equal(r.afterRemove.undoDisabled, false, "有可復原動作時按鈕不得是 disabled");
      assert.ok(r.afterUndo.sel.indexOf("purple eyes") >= 0, "復原後要回來");
      assert.equal(r.afterUndo.sel.length, 4, "復原後回到 4 筆");
    });
    test("⑩ 收合後再重算：收合狀態穩定", function () {
      assert.ok(r.finalCollapsed.cls.indexOf("cn-collapsed") >= 0, "最後仍要收合");
      assert.equal(r.finalCollapsed.bodyH, 0, "body 仍要隱藏");
      assert.equal(r.finalCollapsed.toggleText, "展開");
    });

    // ⑪–⑭ 只剩最後一個衝突時把它解除：卡片要收成復原列，不得連復原入口一起消失
    await cdp.eval(`localStorage.setItem("sel", ${JSON.stringify(JSON.stringify(SEL_ONE))}); location.reload(); true;`);
    await sleep(3000);
    const u = await cdp.eval(UNDO_SCRIPT);
    test("⑪ 解除最後一個衝突後：卡片收成一列復原列（原本的缺口：整張卡連同復原鈕一起消失）", function () {
      assert.ok(u.start.rows >= 1, "一開始要有衝突列");
      assert.deepEqual(u.afterRemove.sel, ["blue eyes"], "移除後只剩 blue eyes");
      assert.equal(u.afterRemove.rows, 0, "已經沒有衝突列");
      assert.equal(u.afterRemove.hidden, false, "卡片不得消失");
      assert.equal(u.afterRemove.isUndoBar, true, "要畫成復原列");
      assert.equal(u.afterRemove.hasBody, false, "復原列沒有內文");
      assert.equal(u.afterRemove.hasToggle, false, "復原列沒有收合鈕");
      assert.equal(u.afterRemove.undoDisabled, false, "復原鈕要可以按");
      assert.equal(u.afterRemove.undoVisible, true, "復原鈕要看得到");
      assert.equal(u.afterRemove.closeVisible, true, "關閉鈕要看得到");
      assert.ok(u.afterRemove.sub.indexOf("上一個動作：移除「purple eyes」") >= 0, "要寫清楚剛才做了什麼：" + u.afterRemove.sub);
      assert.ok(u.afterRemove.panelH < u.start.panelH, "復原列要比原本的卡片矮：" + u.start.panelH + " → " + u.afterRemove.panelH);
      assert.equal(u.afterRemove.panelW, u.start.panelW, "寬度不變（卡片是變矮，不是換位置）");
      assert.deepEqual(u.afterRemove.scroll, [false, false], "頁面不得出現捲軸");
    });
    test("⑫ 同樣狀態再重算：復原列還在，而且不換 DOM（不閃爍）", function () {
      assert.equal(u.afterRecompute.hidden, false, "重算後復原列不得消失");
      assert.equal(u.afterRecompute.isUndoBar, true, "重算後仍是復原列");
      assert.equal(u.mutationsOnNoopRecompute, 0, "不該有 childList 變動，實際：" + u.mutationsOnNoopRecompute);
    });
    test("⑬ 按復原：標籤回來、衝突回來、卡片回到完整內容", function () {
      assert.deepEqual(u.afterUndo.sel.slice().sort(), ["blue eyes", "purple eyes"], "復原後選取要回到原樣");
      assert.equal(u.afterUndo.rows, 1, "衝突列要回來");
      assert.equal(u.afterUndo.isUndoBar, false, "不再是復原列");
      assert.equal(u.afterUndo.hasBody, true, "要有內文");
      assert.equal(u.afterUndo.hidden, false, "卡片要顯示");
    });
    test("⑭ 關閉復原列：卡片藏起來，同一輪不再自動跳出", function () {
      assert.equal(u.afterRemoveAgain.isUndoBar, true, "再移除一次後又是復原列");
      assert.equal(u.afterClose.hidden, true, "按 ✕ 後要藏起來");
      assert.equal(u.afterCloseRecompute.hidden, true, "重算後不得自己跳出");
    });
  } finally {
    try { proc.kill(); } catch (e) {}
    await sleep(400);
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
}
main().catch(e => { console.error("FAILED: " + e.message); process.exit(1); });
