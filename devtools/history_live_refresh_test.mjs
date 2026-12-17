// history_live_refresh_test.mjs — 生成後歷史即時更新的回歸測試
//
// 純資料 + stub：從 app.js 抽出 HISTORY_LIVE_REFRESH 區段在 vm 內執行。
// 不開瀏覽器、不連服務、不碰正式 SQLite、不觸發 GPU。
// 執行：node devtools/history_live_refresh_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const dbSrc = fs.readFileSync(path.join(root, "history_db.py"), "utf8");

const a = app.indexOf("/* ==== HISTORY_LIVE_REFRESH_START");
const b = app.indexOf("/* ==== HISTORY_LIVE_REFRESH_END");
assert.ok(a >= 0 && b > a, "HISTORY_LIVE_REFRESH 區段不存在");
const section = app.slice(a, b);

// vm 內建立的陣列／物件屬於另一個 realm，prototype 與本 realm 不同，
// deepStrictEqual 會因此誤判失敗。比對前先轉成純 JSON 值。
function plain(v) { return JSON.parse(JSON.stringify(v)); }
function ids(list) { return plain(list).map(x => x.image_id); }

function fixture(options = {}) {
  const calls = { render: 0, api: [], items: (options.items || []).slice() };
  const context = {
    S: {
      hist: (options.hist || []).slice(),
      histRefreshing: false, histNeedReload: false, histError: "", histModalOpen: false
    },
    historyApi: async (p) => {
      calls.api.push(p);
      if (options.fail) throw new Error("backend down");
      return { ok: true, history: { items: calls.items.slice(), nextCursor: null, count: calls.items.length } };
    },
    renderHistory() { calls.render++; },
    $() { return null; },
    esc(s) { return String(s); },
    toast() {},
    JSON, Object, Array, Set, String, Number, Boolean, Promise, Error
  };
  vm.runInNewContext(section + "\nthis.api = { mergeHistoryItems, refreshHistoryTop, renderHistoryModalCards };", context);
  return { context, calls };
}

const tests = [];
function test(name, fn) { tests.push([name, fn]); }

// ── 純資料：合併規則 ──────────────────────────────────────────────
test("mergeHistoryItems：新項目補在最前面、既有項目保留", () => {
  const f = fixture();
  const out = f.context.api.mergeHistoryItems(
    [{ image_id: "old1" }, { image_id: "old2" }],
    [{ image_id: "new1" }, { image_id: "old1" }]
  );
  assert.deepEqual(ids(out), ["new1", "old1", "old2"]);
});

test("mergeHistoryItems：重複呼叫不會產生重複項目", () => {
  const f = fixture();
  const once = f.context.api.mergeHistoryItems([], [{ image_id: "n1" }, { image_id: "n2" }]);
  const twice = f.context.api.mergeHistoryItems(once, [{ image_id: "n1" }, { image_id: "n2" }]);
  assert.deepEqual(ids(twice), ["n1", "n2"]);
});

test("mergeHistoryItems：沒有 image_id 的項目一律忽略", () => {
  const f = fixture();
  const out = f.context.api.mergeHistoryItems([{ image_id: "old" }], [{}, null, { image_id: "" }, { image_id: "new" }]);
  assert.deepEqual(ids(out), ["new", "old"]);
});

test("mergeHistoryItems：不修改傳入的陣列", () => {
  const f = fixture();
  const base = [{ image_id: "old" }];
  const incoming = [{ image_id: "new" }];
  f.context.api.mergeHistoryItems(base, incoming);
  assert.deepEqual(ids(base), ["old"]);
  assert.deepEqual(ids(incoming), ["new"]);
});

test("mergeHistoryItems：非陣列輸入安全降級", () => {
  const f = fixture();
  assert.deepEqual(plain(f.context.api.mergeHistoryItems(null, null)), []);
  assert.deepEqual(ids(f.context.api.mergeHistoryItems(undefined, [{ image_id: "x" }])), ["x"]);
});

// ── 行為：刷新後 S.hist 立刻出現新圖 ───────────────────────────────
test("refreshHistoryTop：取最新一頁並把新圖放到最前面", async () => {
  const f = fixture({ hist: [{ image_id: "old1" }, { image_id: "old2" }], items: [{ image_id: "new" }] });
  await f.context.api.refreshHistoryTop();
  assert.deepEqual(ids(f.context.S.hist), ["new", "old1", "old2"]);
  assert.equal(f.calls.api[0], "/api/history?limit=30");
  assert.ok(f.calls.render >= 1);
});

test("refreshHistoryTop：連續兩次刷新不重複", async () => {
  const f = fixture({ hist: [], items: [{ image_id: "new" }] });
  await f.context.api.refreshHistoryTop();
  await f.context.api.refreshHistoryTop();
  assert.deepEqual(ids(f.context.S.hist), ["new"]);
});

test("refreshHistoryTop：失敗時保留既有歷史且仍重繪", async () => {
  const f = fixture({ hist: [{ image_id: "old" }], fail: true });
  await f.context.api.refreshHistoryTop();
  assert.deepEqual(ids(f.context.S.hist), ["old"]);
  assert.equal(f.context.S.histError, "backend down");
  assert.ok(f.calls.render >= 1);
});

test("refreshHistoryTop：刷新中再來一次會補跑，不丟失新圖", async () => {
  const f = fixture({ hist: [], items: [{ image_id: "new" }] });
  const first = f.context.api.refreshHistoryTop();
  const second = f.context.api.refreshHistoryTop();
  await Promise.all([first, second]);
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(ids(f.context.S.hist), ["new"]);
  assert.ok(f.calls.api.length >= 2, "第二次要求應觸發補跑");
});

test("refreshHistoryTop：成功後清掉先前的 histError", async () => {
  const f = fixture({ hist: [], items: [{ image_id: "new" }] });
  f.context.S.histError = "舊錯誤";
  await f.context.api.refreshHistoryTop();
  assert.equal(f.context.S.histError, "");
});

// ── 歷史庫視窗：生成期間開著也要跟著更新 ──────────────────────────
test("renderHistoryModalCards：視窗沒開時不做任何事", () => {
  const f = fixture();
  assert.doesNotThrow(() => f.context.api.renderHistoryModalCards());
});

test("renderHistoryModalCards：視窗開著但沒有卡片容器就安全跳過", () => {
  const f = fixture();
  f.context.S.histModalOpen = true;
  assert.doesNotThrow(() => f.context.api.renderHistoryModalCards());
});

test("refreshHistoryTop：會通知歷史庫視窗重繪", async () => {
  const f = fixture({ hist: [], items: [{ image_id: "new" }] });
  let modalPaint = 0;
  f.context.renderHistoryModalCards = () => { modalPaint++; };
  await f.context.api.refreshHistoryTop();
  assert.equal(modalPaint, 1, "刷新後必須重繪歷史庫視窗");
});

// ── 靜態契約：ingest payload 與呼叫時機 ───────────────────────────
const ingestStart = app.indexOf("async function ingestHistory(");
const ingestEnd = app.indexOf("/* ── HISTORY_RETRY_START", ingestStart);
assert.ok(ingestStart >= 0 && ingestEnd > ingestStart, "ingestHistory 區段找不到");
const ingestSrc = app.slice(ingestStart, ingestEnd);

test("ingest payload 送出 width/height（與 SQLite 欄位同名）", () => {
  assert.ok(/width:\s*o\.w/.test(ingestSrc), "payload 必須送 width");
  assert.ok(/height:\s*o\.h/.test(ingestSrc), "payload 必須送 height");
  assert.ok(!/[^a-zA-Z]w:\s*o\.w/.test(ingestSrc), "payload 不可再只送 w");
  assert.ok(!/[^a-zA-Z]h:\s*o\.h/.test(ingestSrc), "payload 不可再只送 h");
});

test("ingest 成功後會呼叫 refreshHistoryTop（即時更新歷史）", () => {
  assert.ok(/await refreshHistoryTop\(\)/.test(ingestSrc), "ingest 成功後必須刷新歷史");
  const idx = ingestSrc.indexOf("await refreshHistoryTop()");
  const branch = ingestSrc.indexOf('j.status === "indexed"');
  assert.ok(branch >= 0 && idx > branch, "刷新必須發生在 indexed 分支內");
});

test("refreshHistoryTop 不重置 S.hist、不動分頁 cursor", () => {
  const body = section.slice(section.indexOf("async function refreshHistoryTop"));
  assert.ok(!/S\.hist\s*=\s*\[\]/.test(body), "不可清空 S.hist");
  assert.ok(!/histCursor\s*=\s*null/.test(body), "不可重設分頁 cursor");
});

test("後端同時接受 width/height 與舊的 w/h", () => {
  assert.ok(/"width", "w"/.test(dbSrc), "_payload_values 必須認得 width/w 別名");
  assert.ok(/"height", "h"/.test(dbSrc), "_payload_values 必須認得 height/h 別名");
  assert.ok(/def _dimension/.test(dbSrc), "必須有尺寸合法性檢查");
});

let passed = 0;
for (const [name, fn] of tests) {
  await fn();
  passed++;
  console.log("PASS " + name);
}
console.log(passed + " history live refresh checks passed");
