// history_search_e2e_test.mjs — 歷史庫搜尋 UI 的隔離端對端驗收
//
// 自己起一個隔離的 server.py（隨機 Port + 暫存 SQLite + 暫存輸出資料夾 + 暫存 LOCALAPPDATA），
// 用 headless Chrome 的 CDP 操作真實頁面。
// 不連正式 7860/8188、不碰正式 DB／圖片／localStorage、不碰使用者 Chrome、不產生 GPU 工作。
//
// 執行：node devtools/history_search_e2e_test.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "hist-search-e2e-"));
const OUT = path.join(TMP, "outputs");
const DATA = path.join(TMP, "data");
const BACKUPS = path.join(TMP, "backups");
const LOGS = path.join(TMP, "logs");
for (const d of [OUT, DATA, BACKUPS, LOGS]) fs.mkdirSync(d, { recursive: true });

let passed = 0;
function ok(name) { passed++; console.log("  PASS " + name); }
const check = (cond, msg) => { if (!cond) throw new Error(msg); };
const sleepMs = sleep;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on("error", reject);
  });
}

// ── 合成 PNG（不碰任何正式圖片）────────────────────────────────
function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c;
    }
  }
  let crc = -1;
  for (const b of buf) crc = (crc >>> 8) ^ table[(crc ^ b) & 0xff];
  return (crc ^ -1) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function makePng(file, rgb) {
  const w = 16, h = 16;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const off = y * (w * 3 + 1);
    raw[off] = 0;
    for (let x = 0; x < w; x++) {
      raw[off + 1 + x * 3] = rgb[0];
      raw[off + 2 + x * 3] = rgb[1];
      raw[off + 3 + x * 3] = rgb[2];
    }
  }
  fs.writeFileSync(file, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]));
}

const ROWS = [
  { file: "sunset.png", rgb: [250, 200, 100], prompt: "1girl, sunset beach", extra: "yellow dress" },
  { file: "cat.png", rgb: [200, 60, 60], prompt: "1girl, cat ears", extra: "cat costume" },
  { file: "mountain.png", rgb: [60, 200, 90], prompt: "landscape, mountain", extra: "fog" }
];

async function api(base, method, p, body) {
  const headers = { "X-SimpleUI": "1" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(base + p, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
  const t = await r.text();
  try { return { status: r.status, json: JSON.parse(t) }; } catch (e) { return { status: r.status, json: {} }; }
}

async function waitFor(fn, timeout = 15000, label = "condition") {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error("等待逾時：" + label);
    await sleepMs(200);
  }
}

// ── 主流程 ──────────────────────────────────────────────────────
let server = null, chrome = null;
try {
  const port = await freePort();
  const cdpPort = await freePort();
  const base = "http://127.0.0.1:" + port;

  server = spawn("python", ["server.py"], {
    cwd: ROOT, stdio: "ignore",
    env: {
      ...process.env,
      SIMPLE_UI_PORT: String(port),
      COMFY_URL: "http://127.0.0.1:18199",        // 刻意連不上：不碰真 ComfyUI
      LOCALAPPDATA: TMP,                          // DATA_DIR（金鑰檔／lora_settings／civitai_suggestions）也隔離
      COMFY_OUTPUT_DIR: OUT,
      SIMPLE_UI_HISTORY_DB: path.join(DATA, "history.sqlite3"),
      SIMPLE_UI_HISTORY_BACKUP_DIR: BACKUPS,
      SIMPLE_UI_LOG_DIR: LOGS
    }
  });

  await waitFor(async () => {
    const r = await api(base, "GET", "/api/status");
    return r.status === 200;
  }, 20000, "隔離 server 啟動");

  // 確認輸出資料夾為歷史來源（只在自己的暫存資料夾）
  const roots = await api(base, "GET", "/api/history/roots");
  // Windows 上 Node os.tmpdir() 可能給 8.3 短路徑（RUNNER~1），而後端 realpath() 給完整帳號名；
  // 用本次唯一暫存目錄名稱比對，避開 drive／大小寫／8.3 別名差異。
  const marker = "/" + path.basename(TMP).toLowerCase() + "/outputs";
  const root = (roots.json.roots || []).find(r =>
    String(r.path || "").replace(/\\/g, "/").toLowerCase().endsWith(marker));
  check(root, "找不到隔離輸出資料夾的 root 候選：" + JSON.stringify({
    OUT, marker, paths: (roots.json.roots || []).map(r => r.path)
  }));
  const conf = await api(base, "POST", "/api/history/roots/confirm", { root_id: root.root_id });
  check(conf.json.ok, "確認 root 失敗");

  for (let i = 0; i < ROWS.length; i++) {
    const row = ROWS[i];
    makePng(path.join(OUT, row.file), row.rgb);
    const ing = await api(base, "POST", "/api/history/ingest", {
      generation_id: "e2e-" + i, at: 1000 + i,
      images: [{ filename: row.file, subfolder: "", type: "output" }],
      prompt: row.prompt, neg: "bad", extra: row.extra,
      sel: [{ t: "1girl", w: 1 }], loras: [], seed: i, steps: 25, cfg: 6,
      ckpt: "a", width: 512, height: 512
    });
    check(ing.json.status === "indexed", "入庫失敗：" + JSON.stringify(ing.json));
  }
  const all = await api(base, "GET", "/api/history?limit=30");
  check(all.json.history.count === ROWS.length, "歷史筆數不符：" + all.json.history.count);

  const launched = await launch({ width: 1600, height: 900, port: cdpPort });
  chrome = launched.chrome;
  const cdp = launched.cdp;

  await cdp.send("Page.navigate", { url: base + "/" });
  await waitFor(async () => await cdp.eval(() => !!document.querySelector("#btnHistoryLib")),
                15000, "首頁載入");
  // 等歷史條載入
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll("#histBar .thumb").length === 3),
                15000, "最近圖片列載入");
  ok("隔離 UI 開啟，歷史條顯示 3 筆");

  const stripBefore = await cdp.eval(() =>
    [...document.querySelectorAll("#histBar .thumb img")].map(i => i.getAttribute("src")));
  check(stripBefore.length === 3, "最近圖片列應有 3 張");

  // 開啟完整歷史庫
  await cdp.eval(() => document.querySelector("#btnHistoryLib").click());
  await waitFor(async () => await cdp.eval(() => !!document.querySelector("#histSearchInput")),
                10000, "歷史庫視窗開啟");
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll(".hist-cards .hist-card").length === 3),
                10000, "全部紀錄卡片載入");
  ok("完整歷史庫視窗開啟，顯示 3 筆");

  const hasSearch = await cdp.eval(() => {
    const i = document.querySelector("#histSearchInput");
    return {
      placeholder: i ? i.getAttribute("placeholder") : "",
      maxlength: i ? i.getAttribute("maxlength") : "",
      hasBtn: !!document.querySelector("#histSearchBtn"),
      hasClear: !!document.querySelector("#histSearchClear")
    };
  });
  check(hasSearch.placeholder === "搜尋檔名或提示詞（含補充描述）", "提示文字不符：" + hasSearch.placeholder);
  check(hasSearch.maxlength === "200", "長度上限不符：" + hasSearch.maxlength);
  check(hasSearch.hasBtn && hasSearch.hasClear, "缺少搜尋／清除按鈕");
  ok("搜尋輸入框、搜尋鍵、清除鍵與提示文字正確");

  // Enter 搜尋（檔名命中）
  await cdp.eval(() => {
    const i = document.querySelector("#histSearchInput");
    i.value = "sunset";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 1 &&
    document.querySelector(".hist-card-meta").textContent.includes("sunset.png")),
    10000, "Enter 搜尋結果");
  ok("Enter 可搜尋，結果只剩檔名命中的那一筆");

  // 補充描述命中
  await cdp.eval(() => {
    const i = document.querySelector("#histSearchInput");
    i.value = "fog";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 1 &&
    document.querySelector(".hist-card-meta").textContent.includes("mountain.png")),
    10000, "補充描述搜尋");
  ok("補充描述可搜尋");

  // 最近圖片列不受搜尋影響
  const stripAfter = await cdp.eval(() =>
    [...document.querySelectorAll("#histBar .thumb img")].map(i => i.getAttribute("src")));
  check(JSON.stringify(stripAfter) === JSON.stringify(stripBefore), "搜尋後最近圖片列被改動");
  ok("搜尋結果不影響「最近」圖片列");

  // 點擊搜尋結果 → 燈箱開啟正確圖片
  await cdp.eval(() => {
    const i = document.querySelector("#histSearchInput");
    i.value = "cat";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 1 &&
    document.querySelector(".hist-card-meta").textContent.includes("cat.png")),
    10000, "cat 搜尋結果");
  await cdp.eval(() => document.querySelector(".hist-cards .hist-card").click());
  await waitFor(async () => await cdp.eval(() => {
    const lb = document.querySelector("#lightbox");
    return lb && !lb.hidden && document.querySelector("#lbMeta").textContent.includes("cat.png");
  }), 10000, "燈箱開啟");
  const lbInfo = await cdp.eval(() => ({
    meta: document.querySelector("#lbMeta").textContent,
    src: document.querySelector("#lbImg").getAttribute("src"),
    count: document.querySelector("#lbCount").textContent
  }));
  check(lbInfo.meta.includes("cat.png"), "燈箱顯示錯誤圖片：" + lbInfo.meta);
  check(/\/api\/history\/image\//.test(lbInfo.src), "燈箱圖片來源錯誤：" + lbInfo.src);
  ok("點擊搜尋結果可開啟正確圖片的燈箱");
  await cdp.eval(() => document.querySelector("#lbClose").click());

  // 清除搜尋 → 回到全部紀錄
  await cdp.eval(() => document.querySelector("#btnHistoryLib").click());
  await waitFor(async () => await cdp.eval(() => !!document.querySelector("#histSearchClear")),
                10000, "重新開啟歷史庫");
  await cdp.eval(() => {
    const i = document.querySelector("#histSearchInput");
    i.value = "cat";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 1), 10000, "cat 搜尋結果");
  await cdp.eval(() => document.querySelector("#histSearchClear").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 3 &&
    document.querySelector("#histSearchInput").value === ""),
    10000, "清除搜尋");
  ok("清除搜尋可回到全部紀錄並清空輸入框");

  // 無結果提示
  await cdp.eval(() => {
    const i = document.querySelector("#histSearchInput");
    i.value = "zzz-not-found";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelector(".hist-cards").textContent.includes("找不到符合")), 10000, "無結果提示");
  ok("沒有結果時有清楚的空結果提示");

  // ── 分頁：資料量超過一頁時，載入更多必須沿用查詢條件 ──────────
  await cdp.eval(() => document.querySelector("#histSearchClear").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 3), 10000, "清除搜尋回到全部紀錄");
  for (let i = 0; i < 35; i++) {
    const name = "bulk" + String(i).padStart(2, "0") + ".png";
    makePng(path.join(OUT, name), [120, 120, 200]);
    const ing = await api(base, "POST", "/api/history/ingest", {
      generation_id: "e2e-bulk-" + i, at: 2000 + i,
      images: [{ filename: name, subfolder: "", type: "output" }],
      prompt: "bulk prompt art", neg: "bad", extra: "bulk extra",
      sel: [], loras: [], seed: i, steps: 25, cfg: 6, ckpt: "a", width: 512, height: 512
    });
    check(ing.json.status === "indexed", "批次入庫失敗：" + JSON.stringify(ing.json));
  }
  await cdp.eval(() => document.querySelector("#btnHistoryLib").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 30), 15000, "一般列表第一頁");
  const moreGeneral = await cdp.eval(() => {
    const b = document.querySelector("#histModalMore");
    return !!(b && !b.hidden);
  });
  check(moreGeneral, "一般列表應出現「載入更多」");
  await cdp.eval(() => document.querySelector("#histModalMore").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 38), 15000, "一般列表載入更多");
  ok("一般列表的「載入更多」可續取下一頁");

  await cdp.eval(() => {
    const i = document.querySelector("#histSearchInput");
    i.value = "bulk";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 30), 15000, "搜尋結果第一頁");
  const moreSearch = await cdp.eval(() => {
    const b = document.querySelector("#histModalMore");
    return !!(b && !b.hidden);
  });
  check(moreSearch, "搜尋結果應出現「載入更多」");
  await cdp.eval(() => document.querySelector("#histModalMore").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".hist-cards .hist-card").length === 35), 15000, "搜尋結果載入更多");
  ok("搜尋結果的「載入更多」沿用查詢條件與 cursor");

  // 版面：整頁不捲動
  const layout = await cdp.eval(() => {
    const de = document.documentElement;
    return {
      scrollH: de.scrollHeight, innerH: window.innerHeight,
      scrollW: de.scrollWidth, innerW: window.innerWidth,
      bodyScrollH: document.body.scrollHeight,
      bodyClientH: document.body.clientHeight
    };
  });
  check(layout.scrollH <= layout.innerH + 1, "整頁出現垂直捲動：" + JSON.stringify(layout));
  check(layout.scrollW <= layout.innerW + 1, "整頁出現水平捲動：" + JSON.stringify(layout));
  check(layout.bodyScrollH <= layout.bodyClientH + 1, "body 被裁切");
  ok("版面維持一屏，不產生整頁捲動");

  // Console 無錯誤
  check(cdp.consoleErrors.length === 0, "Console 有錯誤：" + JSON.stringify(cdp.consoleErrors));
  check(cdp.pageErrors.length === 0, "頁面有例外：" + JSON.stringify(cdp.pageErrors));
  ok("Console 0 錯誤、0 頁面例外");

  console.log("\n" + passed + " history search E2E checks passed");
} finally {
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (server) server.kill(); } catch (e) { /* ignore */ }
  await sleepMs(300);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}
