// history_compose_e2e_test.mjs — 素材增量組合（加入素材…）的隔離端對端驗收
//
// 自己起一個隔離的 server.py（隨機 Port + 暫存 SQLite + 暫存輸出資料夾 + 暫存 LOCALAPPDATA），
// 用 headless Chrome 的 CDP 操作真實頁面。
// 不連正式 7860/8188、不碰正式 DB／圖片／localStorage、不碰使用者 Chrome、不產生 GPU 工作。
//
// 執行：node devtools/history_compose_e2e_test.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "compose-e2e-"));
const OUT = path.join(TMP, "outputs");
const DATA = path.join(TMP, "data");
const BACKUPS = path.join(TMP, "backups");
const LOGS = path.join(TMP, "logs");
for (const d of [OUT, DATA, BACKUPS, LOGS]) fs.mkdirSync(d, { recursive: true });

let passed = 0;
function ok(name) { passed++; console.log("  PASS " + name); }
const check = (cond, msg) => { if (!cond) throw new Error(msg); };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on("error", reject);
  });
}

// ── 合成 PNG ────────────────────────────────────────────────────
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

// A：角色　B：服裝　C：姿勢
const ROWS = [
  { file: "amora_smile.png", rgb: [250, 200, 100],
    sel: [{ t: "1girl", w: 1 }, { t: "long hair", w: 1 }], extra: "warm sunset light" },
  { file: "black_dress.png", rgb: [200, 60, 60],
    sel: [{ t: "white shirt", w: 1 }, { t: "black dress", w: 1 }], extra: "" },
  { file: "pose_ref.png", rgb: [60, 200, 90],
    sel: [{ t: "sitting", w: 1 }, { t: "standing", w: 1 }], extra: "" }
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
    await sleep(200);
  }
}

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

  await waitFor(async () => (await api(base, "GET", "/api/status")).status === 200, 20000, "隔離 server 啟動");

  const roots = await api(base, "GET", "/api/history/roots");
  // Windows 上 Node os.tmpdir() 可能給 8.3 短路徑（RUNNER~1），而後端 realpath() 給完整帳號名；
  // 用本次唯一暫存目錄名稱比對，避開 drive／大小寫／8.3 別名差異。
  const marker = "/" + path.basename(TMP).toLowerCase() + "/outputs";
  const root = (roots.json.roots || []).find(r =>
    String(r.path || "").replace(/\\/g, "/").toLowerCase().endsWith(marker));
  check(root, "找不到隔離輸出資料夾的 root 候選：" + JSON.stringify({
    OUT, marker, paths: (roots.json.roots || []).map(r => r.path)
  }));
  check((await api(base, "POST", "/api/history/roots/confirm", { root_id: root.root_id })).json.ok,
    "確認 root 失敗");

  for (let i = 0; i < ROWS.length; i++) {
    const row = ROWS[i];
    makePng(path.join(OUT, row.file), row.rgb);
    const ing = await api(base, "POST", "/api/history/ingest", {
      generation_id: "compose-" + i, at: 1000 + i,
      images: [{ filename: row.file, subfolder: "", type: "output" }],
      prompt: row.sel.map(s => s.t).join(", "), neg: "bad", extra: row.extra,
      sel: row.sel, loras: [], seed: i, steps: 25, cfg: 6, ckpt: "a", width: 512, height: 512
    });
    check(ing.json.status === "indexed", "入庫失敗：" + JSON.stringify(ing.json));
  }

  const launched = await launch({ width: 1920, height: 1080, port: cdpPort });
  chrome = launched.chrome;
  const cdp = launched.cdp;

  await cdp.send("Page.navigate", { url: base + "/" });
  await waitFor(async () => await cdp.eval(() => !!document.querySelector("#btnHistoryLib")), 15000, "首頁載入");
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll("#histBar .thumb").length === 3),
                15000, "最近圖片列");
  ok("隔離 UI 開啟，歷史條顯示 3 筆");

  // 先放一個服裝標籤進目前提示詞：稍後用來驗證「重複略過」與「同分類提醒」
  await cdp.eval(() => { window.Tags.addTags(["black dress"]); });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll("#selBar .pill").length === 1), 10000, "預先放一個標籤");
  const negBefore = await cdp.eval(() => document.querySelector("#neg").value);
  const posBefore = await cdp.eval(() => document.querySelector("#pos").value);
  const seedBefore = await cdp.eval(() => document.querySelector("#seed").value);
  const stepsBefore = await cdp.eval(() => document.querySelector("#steps").value);

  // ── 來源 A：從歷史庫開圖 → 燈箱 → 加入素材 ───────────────
  await cdp.eval(() => document.querySelector("#btnHistoryLib").click());
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll(".hist-cards .hist-card").length === 3),
                10000, "歷史庫卡片");
  await cdp.eval(() => {
    const cards = [...document.querySelectorAll(".hist-cards .hist-card")];
    const a = cards.find(c => c.querySelector(".hist-card-meta").textContent.includes("amora_smile"));
    a.click();
  });
  await waitFor(async () => await cdp.eval(() => {
    const lb = document.querySelector("#lightbox");
    return lb && !lb.hidden;
  }), 10000, "燈箱開啟");
  const lbBtn = await cdp.eval(() => {
    const b = document.querySelector("#lbCompose");
    return { exists: !!b, text: b ? b.textContent : "", disabled: b ? b.disabled : true };
  });
  check(lbBtn.exists, "燈箱缺少加入素材按鈕");
  check(lbBtn.text.includes("加入素材"), "按鈕文案不符：" + lbBtn.text);
  ok("燈箱有「加入素材…」按鈕");

  // 燈箱動作列在 1920×1080 不擠壓
  const lbLayout = await cdp.eval(() => {
    const row = document.querySelector(".lb-actions");
    const de = document.documentElement;
    return {
      scrollW: row.scrollWidth, clientW: row.clientWidth,
      docScrollW: de.scrollWidth, innerW: window.innerWidth,
      buttons: row.querySelectorAll("button").length
    };
  });
  check(lbLayout.scrollW <= lbLayout.clientW + 1, "燈箱動作列溢出：" + JSON.stringify(lbLayout));
  check(lbLayout.docScrollW <= lbLayout.innerW + 1, "整頁水平捲動");
  ok("燈箱動作列在 1920×1080 不擠壓（" + lbLayout.buttons + " 顆按鈕）");

  await cdp.eval(() => document.querySelector("#lbCompose").click());
  await waitFor(async () => await cdp.eval(() => !!document.querySelector("#cpSearchInput")), 10000, "素材 modal");
  const modalTitle = await cdp.eval(() => document.querySelector("#modalTitle").textContent);
  check(modalTitle === "加入素材（增量）", "modal 標題不符：" + modalTitle);
  const srcCount = await cdp.eval(() => document.querySelectorAll(".cp-source").length);
  check(srcCount === 1, "初始應有 1 個來源，實際 " + srcCount);
  ok("「加入素材（增量）」modal 開啟，自動建立來源 A");

  // A：選角色分類 → 加入
  await cdp.eval(() => document.querySelector('.rev-cat[data-cp="cat"][data-cat="character"]').click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll("#cpCandidates .rev-tag").length === 2), 10000, "A 的候選");
  await cdp.eval(() => document.querySelector("#cpAdd").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll("#selBar .pill").length === 3), 10000, "A 的標籤加入");
  const afterA = await cdp.eval(() => window.Tags.selected().map(e => e.t));
  check(afterA.includes("1girl") && afterA.includes("long hair"), "A 的標籤沒有加入：" + JSON.stringify(afterA));
  ok("來源 A（角色）加入 2 個標籤，既有內容保留");

  // ── 來源 B：搜尋 → 加入來源 → 選服裝 → 加入 ───────────────
  await cdp.eval(() => {
    const i = document.querySelector("#cpSearchInput");
    i.value = "dress";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".cp-result[data-cp='addsrc']").length >= 1), 10000, "搜尋來源 B");
  await cdp.eval(() => document.querySelector(".cp-result[data-cp='addsrc']").click());
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll(".cp-source").length === 2),
                10000, "來源 B 加入");
  await cdp.eval(() => document.querySelector('.rev-cat[data-cp="cat"][data-cat="clothing"]').click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll("#cpCandidates .rev-tag").length === 2), 10000, "B 的候選");
  const bPreview = await cdp.eval(() => ({
    stats: document.querySelector("#cpStats").textContent,
    chips: [...document.querySelectorAll("#cpCandidates .rev-tag")].map(c => ({
      text: c.textContent, disabled: c.disabled, title: c.title
    }))
  }));
  const dupChip = bPreview.chips.find(c => c.text.includes("black dress"));
  check(dupChip && dupChip.disabled, "已存在的標籤必須不可勾選：" + JSON.stringify(bPreview.chips));
  check(bPreview.stats.includes("已存在略過 1"), "統計未標示已存在：" + bPreview.stats);
  const sameCatChip = bPreview.chips.find(c => c.text.includes("white shirt"));
  check(sameCatChip.title.includes("同分類已有其他標籤"), "缺少同分類提醒：" + sameCatChip.title);
  check(!/互斥|確定衝突/.test(sameCatChip.title), "同分類提醒不可用斷言文案");
  ok("來源 B 預覽：重複標籤略過、同分類中性提醒");

  await cdp.eval(() => document.querySelector("#cpAdd").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll("#selBar .pill").length === 4), 10000, "B 的標籤加入");
  const afterB = await cdp.eval(() => window.Tags.selected().map(e => e.t));
  check(afterB.filter(t => t === "black dress").length === 1, "重複標籤被重複加入：" + JSON.stringify(afterB));
  check(afterB.includes("white shirt") && afterB.includes("1girl") && afterB.includes("long hair"),
    "B 加入後 A 的內容遺失：" + JSON.stringify(afterB));
  ok("來源 B（服裝）加入 1 個新標籤，A 的內容與重複標籤都正確");

  // ── 來源 C：搜尋 → 加入來源 → 選姿勢 → 加入 ───────────────
  await cdp.eval(() => {
    const i = document.querySelector("#cpSearchInput");
    i.value = "pose";
    i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll(".cp-result[data-cp='addsrc']").length >= 1), 10000, "搜尋來源 C");
  await cdp.eval(() => {
    const r = [...document.querySelectorAll(".cp-result[data-cp='addsrc']")]
      .find(x => x.textContent.includes("pose_ref"));
    r.click();
  });
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll(".cp-source").length === 3),
                10000, "來源 C 加入");
  await cdp.eval(() => document.querySelector('.rev-cat[data-cp="cat"][data-cat="pose"]').click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll("#cpCandidates .rev-tag").length === 2), 10000, "C 的候選");
  await cdp.eval(() => document.querySelector("#cpAdd").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelectorAll("#selBar .pill").length === 6), 10000, "C 的標籤加入");
  const afterC = await cdp.eval(() => window.Tags.selected().map(e => e.t));
  check(["1girl", "long hair", "white shirt", "black dress", "sitting", "standing"]
    .every(t => afterC.includes(t)), "A→B→C 內容不完整：" + JSON.stringify(afterC));
  ok("來源 C（姿勢）加入 2 個標籤，A／B 的內容全部保留");

  // 補充描述預設不變
  const posAfter = await cdp.eval(() => document.querySelector("#pos").value);
  check(posAfter === posBefore, "補充描述被改動：" + posBefore + " → " + posAfter);
  ok("補充描述維持原狀（預設不加入）");

  // 其他設定未動
  const settingsAfter = await cdp.eval(() => ({
    neg: document.querySelector("#neg").value,
    seed: document.querySelector("#seed").value,
    steps: document.querySelector("#steps").value
  }));
  check(settingsAfter.neg === negBefore, "Negative 被改動");
  check(settingsAfter.seed === seedBefore, "種子被改動");
  check(settingsAfter.steps === stepsBefore, "步數被改動");
  ok("Negative、種子、步數都沒有被改動");

  // 移除來源不影響已加入的內容
  await cdp.eval(() => document.querySelector(".cp-source-x[data-cp='remove']").click());
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll(".cp-source").length === 2),
                10000, "移除來源");
  const afterRemove = await cdp.eval(() => window.Tags.selected().map(e => e.t));
  check(afterRemove.length === 6, "移除來源後標籤數量變了：" + JSON.stringify(afterRemove));
  ok("移除來源不會移除已加入的標籤");

  // 完成 → 關閉 modal
  await cdp.eval(() => document.querySelector("#cpDone").click());
  await waitFor(async () => await cdp.eval(() => document.querySelector("#modal").hidden), 10000, "關閉 modal");
  ok("「完成」關閉 modal，流程結束");

  // ── Model B 仍可正常開啟且語意未變 ────────────────────────
  await cdp.eval(() => document.querySelector("#btnHistoryLib").click());
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll(".hist-cards .hist-card").length === 3),
                10000, "重新開啟歷史庫");
  await cdp.eval(() => {
    const cards = [...document.querySelectorAll(".hist-cards .hist-card")];
    cards.find(c => c.querySelector(".hist-card-meta").textContent.includes("amora_smile")).click();
  });
  await waitFor(async () => await cdp.eval(() => !document.querySelector("#lightbox").hidden), 10000, "燈箱");
  await cdp.eval(() => document.querySelector("#lbApply").click());
  await waitFor(async () => await cdp.eval(() =>
    document.querySelector("#modalTitle").textContent === "按分類替換提示詞"), 10000, "Model B modal");
  const caText = await cdp.eval(() => document.querySelector("#modalBody").textContent);
  check(caText.includes("以這張歷史圖片為基底"), "Model B 語意文案消失");
  check(caText.includes("未選分類保留歷史內容"), "Model B 保留語意文案消失");
  ok("Model B（分類替換）仍可正常開啟，語意未變");
  await cdp.eval(() => document.querySelector("#modal").querySelector("[data-close]").click());

  // 版面與 Console
  const layout = await cdp.eval(() => {
    const de = document.documentElement;
    return { scrollH: de.scrollHeight, innerH: window.innerHeight,
             scrollW: de.scrollWidth, innerW: window.innerWidth };
  });
  check(layout.scrollH <= layout.innerH + 1, "整頁垂直捲動：" + JSON.stringify(layout));
  check(layout.scrollW <= layout.innerW + 1, "整頁水平捲動：" + JSON.stringify(layout));
  ok("主頁維持一屏，不產生整頁捲動");

  check(cdp.consoleErrors.length === 0, "Console 有錯誤：" + JSON.stringify(cdp.consoleErrors));
  check(cdp.pageErrors.length === 0, "頁面有例外：" + JSON.stringify(cdp.pageErrors));
  ok("Console 0 錯誤、0 頁面例外");

  console.log("\n" + passed + " history compose E2E checks passed");
} finally {
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (server) server.kill(); } catch (e) { /* ignore */ }
  await sleep(300);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}
