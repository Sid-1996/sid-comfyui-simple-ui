// shot_reverse_test.mjs — 結果卡直接 WD14 反推（隔離 Node 測試）
//
// 不連服務、不開瀏覽器、不用 GPU：靜態檢查結果卡按鈕與分層樣式，
// 並從 app.js 抽取 reverseImageUrl 與舞台點擊處理器，在 vm 中以最小 stub 執行。
// 執行：node devtools/shot_reverse_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const css = fs.readFileSync(path.join(root, "app.css"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

const reverseStart = app.indexOf("  // 從同源圖片（結果卡或燈箱）直接送進既有 WD14 反推視窗；");
const reverseEnd = app.indexOf("  function download(it) {", reverseStart);
const stageStart = app.indexOf('$("stageResults").onclick = e => {');
const stageEnd = app.indexOf('$("histBar").onclick', stageStart);
assert.ok(reverseStart >= 0 && reverseEnd > reverseStart && stageStart >= 0 && stageEnd > stageStart,
  "找不到 reverseImageUrl 或舞台點擊處理器；app.js 結構可能已變動");

const els = {
  stageResults: { onclick: null },
  revError: { hidden: true, textContent: "" },
  revRun: { disabled: false },
  revStatus: { textContent: "" }
};
const $ = id => els[id] || null;
const context = {
  $, RV: { running: false },
  S: { results: [], hist: [], lbList: [], lbIndex: 0 },
  location: { href: "http://127.0.0.1:7860/", origin: "http://127.0.0.1:7860" },
  URL, Error, Number, String, Math, Object, Array, console,
  File: class FileStub {
    constructor(parts, name, opts) {
      this.parts = parts;
      this.name = name;
      this.type = (opts && opts.type) || "";
      this.size = (parts[0] && parts[0].size) || 0;
    }
  },
  events: [], toasts: [], picked: null, downloaded: null, last: null,
  fetchImpl: null,
  toast(msg) { context.toasts.push(msg); },
  openReverse() { context.events.push("openReverse"); },
  closeLightbox() { context.events.push("closeLightbox"); },
  rvPick(file) { context.events.push("rvPick"); context.picked = file; },
  rvError(msg) { context.events.push("rvError"); els.revError.textContent = msg; els.revError.hidden = false; },
  openLightbox(list, index) { context.last = { list, index }; },
  download(it) { context.downloaded = it; },
  reuseSeed() {}, reuseTextPrompt() {}, reusePrompt() {}, confirmDelete() {},
  async fetch(url, opts) {
    context.events.push("fetch:" + url);
    assert.equal(opts.credentials, "same-origin");
    return context.fetchImpl(url, opts);
  }
};
vm.runInNewContext(
  app.slice(reverseStart, reverseEnd) + "\n" + app.slice(stageStart, stageEnd) +
  "\nthis.reverseShotImage = reverseShotImage;" +
  "\nthis.reverseLightboxImage = reverseLightboxImage;" +
  "\nthis.stageClick = $('stageResults').onclick;", context);

function reset() {
  context.events = [];
  context.toasts = [];
  context.picked = null;
  context.downloaded = null;
  context.last = null;
  context.RV.running = false;
  els.revError.hidden = true;
  els.revError.textContent = "";
  els.revRun.disabled = false;
  els.revStatus.textContent = "";
  context.S.results = [];
  context.S.hist = [];
  context.S.lbList = [];
  context.S.lbIndex = 0;
}
function okFetch(blob, contentLength) {
  return async url => ({
    ok: true,
    status: 200,
    headers: { get: k => k === "content-length" ? contentLength : null },
    blob: async () => blob
  });
}
function clickStage(i, act) {
  const card = { dataset: { i: String(i) } };
  const actEl = act ? { dataset: { act } } : null;
  context.stageClick({ target: { closest(sel) {
    if (sel === "[data-act]") return actEl;
    if (sel === ".shot") return card;
    return null;
  } } });
}
function shot(i, name) {
  return { url: "/api/history/image/" + name, filename: name, seed: i, w: 512, h: 512 };
}

const flush = () => new Promise(r => setImmediate(r));
let pass = 0;
function test(name, fn) { fn(); pass++; console.log("PASS " + name); }
async function testAsync(name, fn) { await fn(); pass++; console.log("PASS " + name); }

test("結果卡有反推入口與主次分層，且既有按鈕與頂列／燈箱入口都保留", () => {
  const renderStart = app.indexOf("  function renderResults(items) {");
  const renderEnd = app.indexOf("  function renderHistory()", renderStart);
  const render = app.slice(renderStart, renderEnd);
  assert.ok(render.includes('data-act="reverse"'), "結果卡缺少 data-act=reverse");
  for (const act of ["zoom", "dl", "seed", "prompt", "restore", "del"])
    assert.ok(render.includes(`data-act="${act}"`), "結果卡缺少既有動作 " + act);
  assert.ok(render.includes('class="act-primary" data-act="reverse"'));
  assert.ok(render.includes('class="act-sub danger" data-act="del"'));
  assert.ok(css.includes(".shot-actions button.act-primary") && css.includes(".shot-actions button.act-sub"));
  assert.ok(html.includes('id="btnReverse"') && html.includes('id="lbReverse"'));
  assert.ok(!/reverseImageUrl[\s\S]*?\/api\/reverse/.test(render), "結果卡不另建 API 呼叫");
});

await testAsync("結果卡點反推：送進既有 WD14 視窗、不關燈箱、不開燈箱、檔案名稱與類型正確", async () => {
  reset();
  const items = [shot(1, "old.png"), shot(2, "sub/new2.png")];
  context.S.results = items;
  context.S.hist = [shot(0, "hist.png")];
  const blob = { size: 1024, type: "image/png" };
  context.fetchImpl = okFetch(blob, "1024");
  clickStage(1, "reverse");
  await flush();
  assert.deepEqual(context.events.slice(0, 2), ["openReverse", "fetch:http://127.0.0.1:7860/api/history/image/sub/new2.png"]);
  assert.ok(context.events.includes("rvPick"), "未把圖片交給 rvPick");
  assert.ok(!context.events.includes("closeLightbox"), "結果卡反推不應呼叫 closeLightbox");
  assert.equal(context.last, null, "結果卡反推不應開啟燈箱");
  assert.equal(context.picked.name, "new2.png", "檔名應去掉路徑");
  assert.equal(context.picked.type, "image/png");
  assert.equal(context.picked.size, 1024);
});

await testAsync("燈箱反推仍先關燈箱再開反推視窗，並使用目前燈箱圖片", async () => {
  reset();
  const item = shot(7, "lb.png");
  context.S.lbList = [shot(0, "other.png"), item];
  context.S.lbIndex = 1;
  context.fetchImpl = okFetch({ size: 512, type: "image/png" }, "512");
  await context.reverseLightboxImage();
  assert.deepEqual(context.events.slice(0, 2), ["closeLightbox", "openReverse"]);
  assert.ok(context.events.includes("fetch:http://127.0.0.1:7860/api/history/image/lb.png"));
  assert.equal(context.picked.name, "lb.png");
});

await testAsync("外部圖片網址被拒絕，不開啟反推視窗", async () => {
  reset();
  context.toasts = [];
  await context.reverseShotImage({ url: "https://example.com/a.png", filename: "a.png" });
  assert.equal(context.events.length, 0);
  assert.ok(context.toasts.some(m => m.includes("下載") && m.includes("選取")));
});

await testAsync("分析中再次點擊反推會被擋下，不重入", async () => {
  reset();
  context.RV.running = true;
  await context.reverseShotImage(shot(1, "a.png"));
  assert.equal(context.events.length, 0);
  assert.ok(context.toasts.some(m => m.includes("正在分析")));
});

await testAsync("讀取圖片失敗時顯示白話錯誤並還原狀態", async () => {
  reset();
  context.fetchImpl = async () => { throw new Error("HTTP 404"); };
  await context.reverseShotImage(shot(1, "missing.png"));
  assert.ok(context.events.includes("rvError"));
  assert.equal(els.revStatus.textContent, "尚未載入圖片。");
  assert.equal(context.picked, null);
});

await testAsync("超過 20 MB 的圖片不交給 rvPick", async () => {
  reset();
  context.fetchImpl = okFetch({ size: 21 * 1024 * 1024, type: "image/png" }, String(21 * 1024 * 1024));
  await context.reverseShotImage(shot(1, "huge.png"));
  assert.ok(context.events.includes("rvError"));
  assert.equal(context.picked, null);
});

test("其它結果卡動作不受反推入口影響", () => {
  reset();
  const items = [shot(1, "a.png"), shot(2, "b.png")];
  context.S.results = items;
  context.S.hist = [];
  clickStage(1, "dl");
  assert.equal(context.downloaded, items[1]);
  assert.equal(context.last, null);
});

console.log(`\n${pass} shot reverse tests passed`);
