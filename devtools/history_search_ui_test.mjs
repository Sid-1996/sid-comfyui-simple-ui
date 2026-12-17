// history_search_ui_test.mjs — 歷史庫搜尋 UI 的隔離測試
//
// 純資料 + stub：從 app.js 抽出 HISTORY_SEARCH 與 HISTORY_LIVE_REFRESH 區段於 vm 內執行。
// 不開瀏覽器、不連服務、不碰正式 SQLite／localStorage／GPU。
// 執行：node devtools/history_search_ui_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");

function sliceSection(startMark, endMark) {
  const a = app.indexOf(startMark);
  const b = app.indexOf(endMark);
  assert.ok(a >= 0 && b > a, startMark + " 區段不存在");
  return app.slice(a, b);
}
const section =
  sliceSection("/* ==== HISTORY_LIVE_REFRESH_START", "/* ==== HISTORY_LIVE_REFRESH_END") + "\n" +
  sliceSection("/* ==== HISTORY_SEARCH_START", "/* ==== HISTORY_SEARCH_END");

function plain(v) { return JSON.parse(JSON.stringify(v)); }
function ids(list) { return plain(list).map(x => x.image_id); }

// ── 極小 DOM stub：只支援歷史庫視窗用到的元素 ─────────────────────
function makeCardsBox() {
  const box = { _html: "", _cards: [] };
  Object.defineProperty(box, "innerHTML", {
    get() { return box._html; },
    set(v) {
      box._html = String(v);
      box._cards = [];
      const re = /data-i="(\d+)"/g;
      let m;
      while ((m = re.exec(box._html)) !== null) {
        const card = { dataset: { i: m[1] }, _onclick: null };
        Object.defineProperty(card, "onclick", {
          get() { return card._onclick; },
          set(fn) { card._onclick = fn; }
        });
        box._cards.push(card);
      }
    }
  });
  box.querySelectorAll = (sel) => (sel === ".hist-card" ? box._cards : []);
  return box;
}

function fixture(options = {}) {
  const calls = { api: [], loadHistory: [], lightbox: [], closed: 0, render: 0 };
  const box = makeCardsBox();
  const status = { textContent: "", classes: new Set(),
                   classList: { add(c) { status.classes.add(c); }, remove(c) { status.classes.delete(c); } } };
  const more = { hidden: false, onclick: null };
  const input = { value: "", listeners: {}, addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); } };
  const body = {
    querySelector(sel) {
      if (sel === ".hist-cards") return box;
      if (sel === ".hist-search-status") return status;
      return null;
    },
    querySelectorAll() { return []; }
  };
  const els = { modalBody: body, histModalMore: more, histSearchInput: input };

  const general = options.general || [{ image_id: "g1", filename: "general.png", url: "/g1", w: 512, h: 512 }];
  const search = options.search || [{ image_id: "s1", filename: "cat.png", url: "/s1", w: 512, h: 512 },
                                   { image_id: "s2", filename: "cat2.png", url: "/s2", w: 512, h: 512 }];
  const nextCursor = options.nextCursor || null;
  let hold = null;

  function route(p) {
    const hasQ = /[?&]q=/.test(p);
    if (options.failSearch && hasQ) throw new Error("搜尋後端掛了");
    if (hasQ) {
      return { ok: true, history: { items: search.slice(), nextCursor: nextCursor, count: search.length } };
    }
    return { ok: true, history: { items: general.slice(), nextCursor: null, count: general.length } };
  }

  const context = {
    S: {
      hist: general.slice(),
      histCursor: null, histError: "", histModalOpen: true,
      histModalItems: [], histModalCursor: null, histModalQuery: "",
      histModalLoading: false, histModalError: "", histModalSeq: 0,
      histRefreshing: false, histNeedReload: false
    },
    historyApi: async (p) => {
      calls.api.push(p);
      if (options.hold) {
        return await new Promise((resolve, reject) => {
          hold = () => { try { resolve(route(p)); } catch (e) { reject(e); } };
        });
      }
      return route(p);
    },
    loadHistory: async (reset) => { calls.loadHistory.push(reset); },
    renderHistory() { calls.render++; },
    openLightbox: (list, index) => { calls.lightbox.push({ list: plain(list), index }); },
    closeModal() { calls.closed++; },
    toast() {},
    $: (id) => els[id] || null,
    esc: (s) => String(s == null ? "" : s),
    JSON, Object, Array, Set, String, Number, Boolean, Promise, Error, Math, Date,
    URLSearchParams, encodeURIComponent, console
  };
  vm.runInNewContext(
    section + "\nthis.api = { runHistorySearch, clearHistorySearch, loadHistoryModalMore, " +
    "histSearchQuery, histModalList, histModalNextCursor, renderHistoryModalCards, refreshHistoryTop };",
    context);
  return { context, calls, box, status, more, input,
           release: () => { if (hold) { const h = hold; hold = null; h(); } } };
}

const tests = [];
function test(name, fn) { tests.push([name, fn]); }

// ── 搜尋結果與 S.hist 隔離 ───────────────────────────────────────
test("搜尋結果不寫入 S.hist（最近圖片列不受影響）", async () => {
  const f = fixture();
  await f.context.api.runHistorySearch("cat");
  assert.deepEqual(ids(f.context.S.hist), ["g1"], "S.hist 不可被搜尋結果覆蓋");
  assert.deepEqual(ids(f.context.S.histModalItems), ["s1", "s2"]);
});

test("搜尋送出 q 與 limit 參數到後端 API", async () => {
  const f = fixture();
  await f.context.api.runHistorySearch("cat");
  assert.equal(f.calls.api.length, 1);
  assert.ok(f.calls.api[0].includes("q=cat"), f.calls.api[0]);
  assert.ok(f.calls.api[0].includes("limit=30"), f.calls.api[0]);
});

test("搜尋查的是完整資料庫，不是前端已載入的 30 筆", async () => {
  // 後端回應與前端 S.hist 內容無關：搜尋結果來自 API 回應
  const f = fixture({ general: [{ image_id: "g1" }], search: [{ image_id: "s9" }] });
  await f.context.api.runHistorySearch("cat");
  assert.deepEqual(ids(f.context.S.histModalItems), ["s9"]);
  assert.deepEqual(ids(f.context.S.hist), ["g1"]);
});

test("搜尋模式下列表取自搜尋狀態，一般模式取自 S.hist", async () => {
  const f = fixture();
  assert.deepEqual(ids(f.context.api.histModalList()), ["g1"]);
  await f.context.api.runHistorySearch("cat");
  assert.deepEqual(ids(f.context.api.histModalList()), ["s1", "s2"]);
});

// ── 空白／清除 ───────────────────────────────────────────────────
test("空白關鍵字不送出查詢，回到一般列表", async () => {
  const f = fixture();
  await f.context.api.runHistorySearch("   ");
  assert.equal(f.calls.api.length, 0, "空白查詢不可打到後端");
  assert.equal(f.context.S.histModalQuery, "");
  assert.deepEqual(ids(f.context.api.histModalList()), ["g1"]);
});

test("清除搜尋清空關鍵字並恢復一般歷史列表", async () => {
  const f = fixture();
  await f.context.api.runHistorySearch("cat");
  f.input.value = "cat";
  f.context.api.clearHistorySearch();
  assert.equal(f.context.S.histModalQuery, "");
  assert.equal(f.context.S.histModalItems.length, 0);
  assert.equal(f.input.value, "", "輸入框也要清空");
  assert.deepEqual(ids(f.context.api.histModalList()), ["g1"]);
  assert.ok(f.box.innerHTML.includes("general.png"), "卡片必須回到一般列表");
});

test("關鍵字會去除頭尾空白並限制 200 字", () => {
  const f = fixture();
  assert.equal(f.context.api.histSearchQuery("  cat  "), "cat");
  assert.equal(f.context.api.histSearchQuery("x".repeat(500)).length, 200);
  assert.equal(f.context.api.histSearchQuery(""), "");
  assert.equal(f.context.api.histSearchQuery(null), "");
});

// ── 分頁 ─────────────────────────────────────────────────────────
test("搜尋的載入更多沿用關鍵字與 cursor", async () => {
  const f = fixture({ nextCursor: "100|s1" });
  await f.context.api.runHistorySearch("cat");
  f.calls.api.length = 0;
  await f.context.api.loadHistoryModalMore();
  assert.equal(f.calls.api.length, 1);
  assert.ok(f.calls.api[0].includes("q=cat"), f.calls.api[0]);
  assert.ok(/cursor=100%7Cs1/.test(f.calls.api[0]), f.calls.api[0]);
  // 結果只進搜尋清單
  assert.deepEqual(ids(f.context.S.histModalItems), ["s1", "s2"]);
  assert.deepEqual(ids(f.context.S.hist), ["g1"]);
});

test("查詢改變時 cursor 重設（新的查詢不帶 cursor）", async () => {
  const f = fixture({ nextCursor: "100|s1" });
  await f.context.api.runHistorySearch("cat");
  f.calls.api.length = 0;
  await f.context.api.runHistorySearch("dog");
  assert.equal(f.calls.api.length, 1);
  assert.ok(!f.calls.api[0].includes("cursor"), f.calls.api[0]);
  assert.ok(f.calls.api[0].includes("q=dog"), f.calls.api[0]);
  // 舊 cursor 不可沿用到新查詢：新的 cursor 只由新回應決定
  assert.ok(!f.calls.api[0].includes("100"), f.calls.api[0]);
});

test("一般模式的載入更多沿用既有分頁流程", async () => {
  const f = fixture();
  await f.context.api.loadHistoryModalMore();
  assert.deepEqual(f.calls.loadHistory, [false]);
  assert.equal(f.calls.api.length, 0, "一般模式不可打帶 q 的查詢");
});

// ── 點擊結果開燈箱 ───────────────────────────────────────────────
test("點擊搜尋結果卡片開啟正確圖片的燈箱", async () => {
  const f = fixture();
  await f.context.api.runHistorySearch("cat");
  const cards = f.box.querySelectorAll(".hist-card");
  assert.equal(cards.length, 2);
  cards[1].onclick();
  assert.equal(f.calls.closed, 1);
  assert.equal(f.calls.lightbox.length, 1);
  assert.equal(f.calls.lightbox[0].index, 1);
  assert.deepEqual(ids(f.calls.lightbox[0].list), ["s1", "s2"]);
  assert.equal(f.calls.lightbox[0].list[1].filename, "cat2.png");
});

test("一般模式的卡片開啟一般歷史的燈箱", async () => {
  const f = fixture();
  f.context.api.renderHistoryModalCards();
  const cards = f.box.querySelectorAll(".hist-card");
  assert.equal(cards.length, 1);
  cards[0].onclick();
  assert.deepEqual(ids(f.calls.lightbox[0].list), ["g1"]);
});

// ── 狀態顯示 ─────────────────────────────────────────────────────
test("搜尋中顯示載入狀態", async () => {
  const f = fixture({ hold: true });
  const p = f.context.api.runHistorySearch("cat");
  assert.equal(f.status.textContent, "搜尋中…");
  assert.ok(f.box.innerHTML.includes("搜尋中"), f.box.innerHTML);
  f.release();
  await p;
  assert.equal(f.status.textContent, "關鍵字「cat」找到 2 筆");
});

test("沒有結果時顯示清楚的空結果提示", async () => {
  const f = fixture({ search: [] });
  await f.context.api.runHistorySearch("cat");
  assert.ok(f.box.innerHTML.includes("找不到符合"), f.box.innerHTML);
  assert.ok(f.box.innerHTML.includes("清除"), f.box.innerHTML);
});

test("搜尋失敗時保留錯誤狀態且不影響一般歷史", async () => {
  const f = fixture({ failSearch: true });
  await f.context.api.runHistorySearch("cat");
  assert.ok(f.context.S.histModalError, "必須留下錯誤訊息");
  assert.ok(f.box.innerHTML.includes("搜尋失敗"), f.box.innerHTML);
  assert.deepEqual(ids(f.context.S.hist), ["g1"], "失敗不可清掉一般歷史");
  assert.equal(f.status.textContent.startsWith("搜尋失敗"), true);
});

test("搜尋失敗後仍可清除並回到一般列表", async () => {
  const f = fixture({ failSearch: true });
  await f.context.api.runHistorySearch("cat");
  f.context.api.clearHistorySearch();
  assert.equal(f.context.S.histModalError, "");
  assert.ok(f.box.innerHTML.includes("general.png"), f.box.innerHTML);
});

// ── 生成後即時更新不相容 ─────────────────────────────────────────
test("搜尋模式下生成後的即時更新不會覆蓋搜尋結果", async () => {
  const f = fixture();
  await f.context.api.runHistorySearch("cat");
  // 模擬生成完成：refreshHistoryTop 取回一般列表並合併到 S.hist
  await f.context.api.refreshHistoryTop();
  assert.deepEqual(ids(f.context.S.histModalItems), ["s1", "s2"], "搜尋結果不可被一般列表取代");
  assert.ok(f.box.innerHTML.includes("cat.png"), f.box.innerHTML);
  assert.ok(!f.box.innerHTML.includes("general.png"), f.box.innerHTML);
});

test("搜尋模式下背景刷新仍會更新最近圖片列（S.hist）", async () => {
  const f = fixture();
  await f.context.api.runHistorySearch("cat");
  await f.context.api.refreshHistoryTop();
  assert.deepEqual(ids(f.context.S.hist), ["g1"]);
  assert.ok(f.calls.render >= 1, "一般歷史條仍要重繪");
});

// ── 靜態契約：UI 接線 ───────────────────────────────────────────
test("歷史庫視窗有搜尋框、搜尋鍵與清除鍵", () => {
  const modal = app.slice(app.indexOf("async function openHistoryModal()"),
                          app.indexOf("function itemByIndex("));
  assert.ok(modal.includes('id="histSearchInput"'), "缺少搜尋輸入框");
  assert.ok(modal.includes('id="histSearchBtn"'), "缺少搜尋按鈕");
  assert.ok(modal.includes('id="histSearchClear"'), "缺少清除按鈕");
  assert.ok(modal.includes("搜尋檔名或提示詞（含補充描述）"), "提示文字不符規格");
});

test("搜尋輸入框限制 200 字，Enter 可直接搜尋", () => {
  const modal = app.slice(app.indexOf("async function openHistoryModal()"),
                          app.indexOf("function itemByIndex("));
  assert.ok(/maxlength="\$\{HISTORY_SEARCH_MAX\}"/.test(modal), "輸入框必須限制長度");
  assert.ok(/e\.key === "Enter"/.test(modal), "Enter 必須能觸發搜尋");
  assert.ok(modal.includes("runHistorySearch"), "搜尋按鈕必須呼叫搜尋");
  assert.ok(modal.includes("clearHistorySearch"), "清除按鈕必須呼叫清除");
});

test("搜尋區段不得寫入 S.hist（保持與最近圖片列隔離）", () => {
  const searchSrc = sliceSection("/* ==== HISTORY_SEARCH_START", "/* ==== HISTORY_SEARCH_END");
  assert.ok(!/S\.hist\s*=[^=]/.test(searchSrc), "搜尋區段不可賦值 S.hist");
  const renderSrc = sliceSection("function renderHistoryModalCards()", "async function refreshHistoryTop()");
  assert.ok(!/S\.hist\s*=[^=]/.test(renderSrc), "卡片重繪不可賦值 S.hist");
});

let passed = 0;
for (const [name, fn] of tests) {
  await fn();
  passed++;
  console.log("PASS " + name);
}
console.log(passed + " history search UI checks passed");
