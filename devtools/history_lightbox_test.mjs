// history_lightbox_test.mjs — 新生成圖片放大不得顯示舊歷史圖（隔離 Node 測試）
//
// 不連服務、不開瀏覽器、不用 GPU：直接從 app.js 抽取舞台與歷史列的點擊處理器，
// 在 vm 中以最小 stub 執行，驗證 openLightbox 收到的 list 與 index。
// 執行：node devtools/history_lightbox_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");

const stageStart = app.indexOf('$("stageResults").onclick = e => {');
const stageEnd = app.indexOf('$("histBar").onclick', stageStart);
const histStart = stageEnd;
const histEnd = app.indexOf("// 橫向捲動", histStart);
assert.ok(stageStart >= 0 && stageEnd > stageStart && histEnd > histStart,
  "找不到舞台／歷史列點擊處理器；app.js 結構可能已變動");

const elements = { stageResults: { onclick: null }, histBar: { onclick: null } };
const $ = id => elements[id] || null;
const context = {
  $, S: { results: [], hist: [] },
  openLightbox(list, index) { context.last = { list, index }; },
  download(it) { context.downloaded = it; },
  reuseSeed() {}, reuseTextPrompt() {}, reusePrompt() {}, confirmDelete() {},
  removeHistoryItem(it) { context.removed = it; },
  console, Array, String, Number, Object, Math
};
vm.runInNewContext(
  app.slice(stageStart, stageEnd) + "\n" + app.slice(histStart, histEnd) +
  "\nthis.stageClick = $('stageResults').onclick;" +
  "\nthis.histClick = $('histBar').onclick;", context);

function clickStage(i, act) {
  const card = { dataset: { i: String(i) } };
  const actEl = act ? { dataset: { act } } : null;
  context.stageClick({ target: { closest(sel) {
    if (sel === "[data-act]") return actEl;
    if (sel === ".shot") return card;
    return null;
  } } });
  return context.last;
}
function clickHist(i, del = false) {
  const delEl = del ? { dataset: { del: String(i) } } : null;
  const thumbEl = del ? null : { dataset: { i: String(i) } };
  context.histClick({ target: { closest(sel) {
    if (sel === ".thumb-del") return delEl;
    if (sel === ".thumb") return thumbEl;
    return null;
  } } });
}

let pass = 0;
function test(name, fn) { fn(); pass++; console.log("PASS " + name); }

function reset(results, hist) {
  context.S.results = results;
  context.S.hist = hist;
  context.last = null;
  context.downloaded = null;
  context.removed = null;
}
const old = image_id => ({ image_id, url: "/api/history/image/" + image_id, filename: "old-" + image_id + ".png" });
const fresh = (n, id) => ({
  ...(id ? { image_id: id } : {}),
  url: id ? "/api/history/image/" + id : "/comfy/view?filename=new" + n + ".png",
  filename: "new" + n + ".png", seed: n, w: 512, h: 512
});

test("S.hist 有舊圖、S.results 有新圖：點新圖必須開啟新圖，不是第一張舊圖", () => {
  const n = fresh(1, "id-new-1");
  reset([n], [old("id-old-1"), old("id-old-2")]);
  const got = clickStage(0);
  assert.equal(got.list, context.S.results, "新圖未同步進 S.hist 時應使用 S.results");
  assert.equal(got.index, 0);
  assert.equal(got.list[got.index], n);
});

test("S.results 多張新圖：點第二張必須放大第二張，不得固定第一張", () => {
  const items = [fresh(1), fresh(2), fresh(3)];
  reset(items, [old("id-old-1")]);
  const got = clickStage(1);
  assert.equal(got.list, context.S.results);
  assert.equal(got.index, 1);
  assert.equal(got.list[got.index].filename, "new2.png");
});

test("S.hist 已有相同 image_id：仍使用 S.hist 與對應項目", () => {
  const n = fresh(1, "id-new-1");
  const hist = [old("id-old-1"), old("id-old-2"), n];
  reset([n], hist);
  const got = clickStage(0);
  assert.equal(got.list, hist);
  assert.equal(got.index, 2);
  assert.equal(got.list[got.index], n);
});

test("新圖沒有 image_id 且 S.hist 有舊圖：用 S.results 與卡片索引", () => {
  const items = [fresh(1), fresh(2)];
  reset(items, [old("id-old-1")]);
  const got = clickStage(1);
  assert.equal(got.list, context.S.results);
  assert.equal(got.index, 1);
  assert.equal(got.list[got.index].filename, "new2.png");
});

test("新圖沒有 image_id 且 S.hist 為空：仍使用整包 S.results（可上一張／下一張）", () => {
  const items = [fresh(1), fresh(2)];
  reset(items, []);
  const got = clickStage(1);
  assert.equal(got.list, context.S.results);
  assert.equal(got.index, 1);
  assert.equal(got.list.length, 2);
});

test("縮圖（無 data-act）與放大鍵（zoom）行為一致", () => {
  const items = [fresh(1), fresh(2)];
  reset(items, [old("id-old-1")]);
  const byZoom = clickStage(1, "zoom");
  reset(items, [old("id-old-1")]);
  const byImage = clickStage(1);
  assert.equal(byZoom.list, context.S.results);
  assert.equal(byZoom.index, 1);
  assert.equal(byImage.list, context.S.results);
  assert.equal(byImage.index, 1);
});

test("其它舞台動作（下載）仍作用於點到的那張圖", () => {
  const items = [fresh(1), fresh(2)];
  reset(items, [old("id-old-1")]);
  clickStage(1, "dl");
  assert.equal(context.downloaded, items[1]);
  assert.equal(context.last, null, "下載不應開啟燈箱");
});

test("歷史列點擊仍使用 S.hist 與原始索引，未被舞台修正影響", () => {
  const hist = [old("id-old-1"), old("id-old-2")];
  reset([], hist);
  context.last = null;
  clickHist(1);
  assert.equal(context.last.list, hist);
  assert.equal(context.last.index, 1);
});

test("歷史列刪除仍呼叫 removeHistoryItem，不開啟燈箱", () => {
  const hist = [old("id-old-1")];
  reset([], hist);
  clickHist(0, true);
  assert.equal(context.removed, hist[0]);
  assert.equal(context.last, null);
});

console.log(`\n${pass} history lightbox tests passed`);
