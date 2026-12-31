// history_detail_e2e_test.mjs — 燈箱「這張的設定」與「加入比較」的隔離端對端驗收
//
// 自己起一個隔離的 server.py（隨機 Port + 暫存 SQLite + 暫存輸出資料夾 + 暫存 LOCALAPPDATA），
// 用合成 PNG 與 /api/history/ingest 種出四筆歷史（其中一筆是只有提示詞的舊式紀錄），
// 再用 headless Chrome 的 CDP 操作真實頁面（1920×1080）。
// 不連正式 7860/8188、不碰正式 DB／圖片／localStorage、不碰使用者 Chrome、不產生 GPU 工作。
//
// 執行：node devtools/history_detail_e2e_test.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "hist-detail-ui-"));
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

// ── 合成 PNG（16×16 純色，不碰任何正式圖片）──────────────────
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
function makePng(file, rgb, w = 16, h = 16) {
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

// at 由新到舊：最近圖片列的順序就是 A、B、C、D
const ROWS = [
  // A 故意用橫圖：開啟設定面板時大圖必須往左讓位，才不會被面板蓋住
  { id: "e2e-a", file: "amora_smile.png", rgb: [250, 200, 100], at: 1004, size: [1920, 1080],
    prompt: "masterpiece, 1girl, (smile:1.2), long hair, red dress, amora girl, sunset",
    neg: "lowres", extra: "sunset", sampler: "euler_ancestral",
    sel: [{ t: "1girl", w: 1 }, { t: "smile", w: 1.2 }, { t: "long_hair", w: 1 }, { t: "red_dress", w: 1 }],
    loras: [{ name: "Amora.safetensors", display: "Amora", strength: 0.8,
              personalTriggers: ["amora girl"], autoTrigger: true }],
    seed: 111, steps: 25, cfg: 6, ckpt: "WAI-Test-SDXL.safetensors", width: 1920, height: 1080 },
  { id: "e2e-b", file: "amora_blue.png", rgb: [100, 160, 250], at: 1003,
    prompt: "masterpiece, 1girl, (smile:1.2), long hair, blue dress, solo, amora girl, sunset",
    neg: "worst quality", extra: "sunset", sampler: "euler_ancestral",
    sel: [{ t: "1girl", w: 1 }, { t: "smile", w: 1.2 }, { t: "Long Hair", w: 1 },
          { t: "blue_dress", w: 1 }, { t: "solo", w: 1 }],
    loras: [{ name: "Amora.safetensors", display: "Amora", strength: 0.9,
              personalTriggers: ["amora girl", "extra"], autoTrigger: true }],
    seed: 222, steps: 28, cfg: 7, ckpt: "WAI-Test-SDXL.safetensors", width: 832, height: 1216 },
  { id: "e2e-c", file: "plain.png", rgb: [120, 220, 140], at: 1002,
    prompt: "1girl, solo", neg: "", extra: "",
    sel: [{ t: "1girl", w: 1 }, { t: "solo", w: 1 }], loras: [],
    seed: 333, steps: 20, cfg: 5.5, ckpt: "Other-Model.safetensors", width: 1024, height: 1024 },
  // 舊式紀錄：只有提示詞，其餘欄位當年都沒有保存
  { id: "e2e-d", file: "legacy.png", rgb: [200, 120, 200], at: 1001,
    prompt: "1girl, old record", width: 512, height: 512 }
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
  await waitFor(async () => (await api(base, "GET", "/api/status")).status === 200, 20000, "隔離 server 啟動");
  check((await api(base, "GET", "/api/status")).json.comfy === false, "隔離實例不應連上 ComfyUI");

  // 確認輸出資料夾為歷史來源（只在自己的暫存資料夾）；沒確認前 ingest 只會進待送佇列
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
  check(conf.json.ok, "確認 root 失敗：" + JSON.stringify(conf.json));

  for (const r of ROWS) {
    makePng(path.join(OUT, r.file), r.rgb, r.size ? r.size[0] : 16, r.size ? r.size[1] : 16);
    const { id, file, rgb, at, ...rest } = r;
    const ing = await api(base, "POST", "/api/history/ingest", Object.assign({
      generation_id: id, at,
      images: [{ filename: file, subfolder: "", type: "output" }]
    }, rest));
    check(ing.json.status === "indexed", "入庫失敗：" + JSON.stringify(ing.json));
  }
  const all = await api(base, "GET", "/api/history?limit=30");
  check(all.json.history.count === ROWS.length, "歷史筆數不符：" + all.json.history.count);
  console.log("  (隔離 server 於 127.0.0.1:" + port + "，已入庫 " + all.json.history.count + " 筆合成歷史)");

  const launched = await launch({ width: 1920, height: 1080, port: cdpPort });
  chrome = launched.chrome;
  const cdp = launched.cdp;
  const key = async (k, code) => {
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
  };
  const openThumb = async name => {
    await cdp.eval(n => document.querySelector('#histBar .thumb[title="' + n + '"]').click(), name);
    await waitFor(async () => await cdp.eval(n => {
      const lb = document.querySelector("#lightbox");
      return lb && !lb.hidden && document.querySelector("#lbMeta").textContent.includes(n);
    }, name), 10000, "燈箱開啟：" + name);
  };
  const detailText = () => cdp.eval(() => document.querySelector("#lbDetailBody").textContent.replace(/\s+/g, " "));
  // 無頭瀏覽器只在截圖時產生畫面，淡入／滑入／位移的動畫會停在第一幀：
  // 要量版面或留下截圖前，先拍一張讓動畫走完
  const settle = async () => { await cdp.shot("b-__warm.png", TMP); await sleep(400); };

  await cdp.send("Page.navigate", { url: base + "/" });
  await waitFor(async () => await cdp.eval(() => document.querySelectorAll("#histBar .thumb").length === 4),
                15000, "最近圖片列載入 4 筆");
  ok("隔離 UI 開啟，最近圖片列顯示 4 筆");

  // ── ① 動作列分層 ───────────────────────────────────────────
  await openThumb("amora_smile.png");
  await settle();
  await cdp.shot("b-bar.png", TMP);
  const bar = await cdp.eval(() => {
    const row = document.querySelector(".lb-actions");
    // 「看得到」用瀏覽器自己的可見性判定，而不是只看有沒有版面框：<details> 收合時裡面的內容不渲染，
    // 但絕對定位的子元素在部分版本仍會回報版面框。不看 opacity：那是淡入動畫的過渡狀態，不是隱藏。
    const visible = id => { const b = document.querySelector("#" + id); return !!b && b.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true }); };
    return {
      scrollW: row.scrollWidth, clientW: row.clientWidth,
      primary: ["lbDetailBtn", "lbSeed", "lbRestore", "lbDownload"].map(visible),
      detailBtnText: document.querySelector("#lbDetailBtn").textContent.trim(),
      extendOpen: document.querySelector("#lbMenuExtend").open,
      moreOpen: document.querySelector("#lbMenuMore").open,
      inExtend: ["lbPrompt", "lbApply", "lbSwap", "lbCompose"].map(id => !!document.querySelector("#lbMenuExtend #" + id)),
      inMore: ["lbReverse", "lbRemove", "lbDel"].map(id => !!document.querySelector("#lbMenuMore #" + id)),
      extendVisible: ["lbPrompt", "lbApply", "lbSwap", "lbCompose"].map(visible),
      chipHidden: document.querySelector("#lbCmpChip").hidden,
      detailHidden: document.querySelector("#lbDetail").hidden
    };
  });
  check(bar.primary.every(Boolean), "主操作按鈕不齊：" + JSON.stringify(bar.primary));
  check(bar.detailBtnText === "這張的設定", "設定按鈕文案不符：" + bar.detailBtnText);
  check(!bar.extendOpen && !bar.moreOpen, "選單預設應為收合");
  check(bar.inExtend.every(Boolean) && bar.inMore.every(Boolean), "按鈕沒有歸到正確的選單");
  check(bar.extendVisible.every(x => !x), "選單收合時裡面的按鈕不應看得到");
  check(bar.chipHidden && bar.detailHidden, "比較捷徑與設定面板預設應隱藏");
  check(bar.scrollW <= bar.clientW + 1, "燈箱動作列溢出：" + bar.scrollW + "/" + bar.clientW);
  ok("動作列分層：4 顆主操作直接看得到，其餘收進「延伸變化」「更多」，不擠壓");

  // ── ② 這張的設定 ───────────────────────────────────────────
  await cdp.eval(() => document.querySelector("#lbDetailBtn").click());
  let txt = await detailText();
  check(await cdp.eval(() => !document.querySelector("#lbDetail").hidden &&
    document.querySelector("#lbDetailBtn").getAttribute("aria-expanded") === "true"), "設定面板沒有開啟");
  for (const s of ["WAI-Test-SDXL", "1920×1080", "111", "25", "6", "euler_ancestral", "×0.8", "amora girl",
                   "smile", "×1.2", "long_hair", "red_dress", "1 個", "sunset", "lowres"]) {
    check(txt.includes(s), "設定面板缺少：" + s + "｜" + txt.slice(0, 300));
  }
  check(!txt.includes("WAI-Test-SDXL.safetensors"), "模型應顯示去掉副檔名的名稱（完整檔名放 title）");
  check(await cdp.eval(() => !document.querySelector("#lbDetailBody .lbd-warn")), "資料完整的紀錄不應出現警告");
  check(await cdp.eval(() => document.querySelector('#lbDetailBody [title="WAI-Test-SDXL.safetensors"]') !== null),
        "模型完整檔名應放在 title");
  ok("「這張的設定」列出模型、尺寸、種子、步數、CFG、LoRA（權重與觸發詞）、標籤（含權重）、補充描述與負面");

  // A 是 1920×1080 的橫圖：等它真的載入、動畫走完再量，才量得到「往左讓位」
  await waitFor(async () => await cdp.eval(() => { const i = document.querySelector("#lbImg"); return i.complete && i.naturalWidth > 0; }),
                5000, "大圖載入");
  await settle();
  const lay = await cdp.eval(() => {
    const r = sel => { const b = document.querySelector(sel).getBoundingClientRect();
      return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    const de = document.documentElement;
    return { panel: r("#lbDetail"), img: r("#lbImg"), next: r("#lbNext"), bar: r(".lb-actions"),
             innerW: innerWidth, innerH: innerHeight, scrollW: de.scrollWidth, scrollH: de.scrollHeight };
  });
  check(lay.panel.r <= lay.innerW && lay.panel.b <= lay.innerH && lay.panel.t >= lay.bar.b - 1,
        "設定面板超出畫面：" + JSON.stringify(lay));
  check(lay.img.r <= lay.panel.l + 1 && lay.img.l >= 0, "大圖與設定面板重疊：" + JSON.stringify({ img: lay.img, panel: lay.panel }));
  check(lay.next.r <= lay.panel.l + 1, "右側換圖鈕被設定面板蓋住：" + JSON.stringify({ next: lay.next, panel: lay.panel }));
  check(lay.img.r <= lay.next.l + 1, "大圖蓋到右側換圖鈕：" + JSON.stringify({ img: lay.img, next: lay.next }));
  check(lay.img.r - lay.img.l > lay.innerW * 0.5, "橫圖應該還是佔畫面一半以上，沒有被壓得太小：" + JSON.stringify(lay.img));
  check(lay.scrollW <= lay.innerW + 1 && lay.scrollH <= lay.innerH + 1, "開啟設定面板後整頁出現捲動");
  ok("設定面板在 1920×1080 內一屏放下，橫圖往左讓位、不重疊換圖鈕與面板、整頁不捲動");
  await cdp.shot("b-detail-panel.png", TMP);

  // 換圖時面板跟著換內容
  await key("ArrowRight", 39);
  await waitFor(async () => (await detailText()).includes("×0.9"), 5000, "面板換圖");
  txt = await detailText();
  check(txt.includes("blue_dress") && txt.includes("amora girl、extra"), "換圖後面板內容沒有更新：" + txt.slice(0, 200));
  ok("用 ← → 換圖時，設定面板跟著顯示新的那一張");

  // ── ③ 加入比較 ─────────────────────────────────────────────
  await key("ArrowLeft", 37);   // 回到 A
  await waitFor(async () => (await detailText()).includes("×0.8"), 5000, "回到 A");
  await cdp.eval(() => document.querySelector('#lbDetailBody [data-lb-act="cmp-add"]').click());
  const added = await cdp.eval(() => ({
    btn: document.querySelector("#lbDetailBody [data-lb-act]").textContent.trim(),
    act: document.querySelector("#lbDetailBody [data-lb-act]").dataset.lbAct,
    chipHidden: document.querySelector("#lbCmpChip").hidden,
    chipText: document.querySelector("#lbCmpChip").textContent.trim()
  }));
  check(added.act === "cmp-clear" && added.btn.includes("已加入比較"), "加入後面板按鈕狀態不符：" + JSON.stringify(added));
  check(!added.chipHidden && added.chipText === "已加入比較", "加入後比較捷徑不符：" + JSON.stringify(added));
  ok("「加入比較」後，面板與動作列都看得到已加入的狀態");

  await key("ArrowRight", 39);   // 到 B
  await waitFor(async () => await cdp.eval(() => document.querySelector("#lbCmpChip").textContent.trim() === "和這張比較"),
                5000, "比較捷徑變成可比較");
  ok("切到另一張圖時，動作列出現「和這張比較」");

  await cdp.eval(() => document.querySelector("#lbCmpChip").click());
  await waitFor(async () => await cdp.eval(() => !document.querySelector("#compareView").hidden), 5000, "比較視窗");
  const cmp = await cdp.eval(() => {
    const v = document.querySelector("#compareView");
    const card = v.querySelector(".cmp-card").getBoundingClientRect();
    return {
      text: v.querySelector("#cmpBody").textContent.replace(/\s+/g, " "),
      imgs: [...v.querySelectorAll(".cmp-side img")].map(i => i.getAttribute("src")),
      caps: [...v.querySelectorAll(".cmp-side figcaption")].map(x => x.textContent.trim()),
      diffCells: v.querySelectorAll("td.is-diff").length,
      // 生成設定表格裡「有差異的那幾列」的列名；其他表格（補充描述／負面）只算差異儲存格
      diffRows: [...v.querySelectorAll(".cmp-sec")].filter(s => s.querySelector("h3").textContent === "生成設定")
        .flatMap(s => [...s.querySelectorAll("tbody tr")].filter(r => r.querySelector("td.is-diff")).map(r => r.querySelector("th").textContent)),
      negDiffCells: [...v.querySelectorAll(".cmp-sec")].filter(s => s.querySelector("h3").textContent === "負面提示詞")
        .flatMap(s => [...s.querySelectorAll("td.is-diff")].map(td => td.textContent)),
      notes: [...v.querySelectorAll(".cmp-notes li")].map(n => n.textContent),
      card: { l: Math.round(card.left), t: Math.round(card.top), r: Math.round(card.right), b: Math.round(card.bottom) },
      innerW: innerWidth, innerH: innerHeight,
      de: { scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight }
    };
  });
  check(cmp.caps.length === 2 && cmp.caps[0].includes("amora_smile.png") && cmp.caps[1].includes("amora_blue.png"),
        "左右順序錯誤：" + JSON.stringify(cmp.caps));
  check(cmp.imgs.length === 2 && cmp.imgs.every(s => /\/api\/history\/image\//.test(s)), "比較圖片來源錯誤");
  for (const s of ["只在左邊", "red_dress", "只在右邊", "blue_dress", "solo", "兩張相同的標籤 3 個",
                   "×0.8 → ×0.9", "觸發詞：amora girl → amora girl、extra", "生成設定"]) {
    check(cmp.text.includes(s), "比較結果缺少：" + s + "｜" + cmp.text.slice(0, 400));
  }
  check(cmp.text.includes("權重不同（沒有）"), "標籤權重兩張相同時應顯示（沒有）");
  // 尺寸／種子／步數／CFG 四列不同（各左右兩格）＋ 負面提示詞左右兩格；模型、取樣器、補充描述相同
  // （A 是 1920×1080、B 是 832×1216，尺寸本來就不同）
  check(cmp.diffRows.join(",") === "尺寸,種子,步數,CFG", "生成設定標為差異的列不符：" + JSON.stringify(cmp.diffRows));
  check(cmp.negDiffCells.join("|") === "lowres|worst quality", "負面提示詞差異不符：" + JSON.stringify(cmp.negDiffCells));
  check(cmp.diffCells === 10, "差異儲存格數目不符（尺寸、種子、步數、CFG 各兩格 + 負面兩格）：" + cmp.diffCells);
  check(cmp.text.includes("補充描述兩張一樣") || /補充描述.*兩張一樣/.test(cmp.text), "補充描述相同時應顯示兩張一樣");
  check(cmp.notes.length === 0, "資料齊全時不應有說明：" + JSON.stringify(cmp.notes));
  check(cmp.card.r <= cmp.innerW && cmp.card.b <= cmp.innerH && cmp.card.l >= 0 && cmp.card.t >= 0,
        "比較視窗超出畫面：" + JSON.stringify(cmp.card));
  check(cmp.de.scrollW <= cmp.innerW + 1 && cmp.de.scrollH <= cmp.innerH + 1, "比較視窗讓整頁捲動");
  ok("「和這張比較」並列兩張圖，列出只在左邊／右邊的標籤、LoRA 權重與觸發詞差異、生成設定逐欄標記");
  await settle();
  await cdp.shot("b-compare.png", TMP);

  // Esc：先關比較視窗，燈箱留著
  await key("Escape", 27);
  await waitFor(async () => await cdp.eval(() => document.querySelector("#compareView").hidden), 5000, "關閉比較視窗");
  check(await cdp.eval(() => !document.querySelector("#lightbox").hidden), "關閉比較視窗後燈箱不應跟著關");
  ok("Esc 先關比較視窗，燈箱還開著");

  // ── ④ 資料不完整的舊紀錄 ───────────────────────────────────
  await key("Escape", 27);
  await waitFor(async () => await cdp.eval(() => document.querySelector("#lightbox").hidden), 5000, "關閉燈箱");
  check(await cdp.eval(() => document.querySelector("#lbDetail").hidden), "關閉燈箱後設定面板應一但收合");
  await openThumb("legacy.png");
  await cdp.eval(() => document.querySelector("#lbDetailBtn").click());
  txt = await detailText();
  const legacy = await cdp.eval(() => ({
    warns: [...document.querySelectorAll("#lbDetailBody .lbd-warn")].map(w => w.textContent.trim()),
    chips: document.querySelectorAll("#lbDetailBody .lbd-chip").length,
    prompt: document.querySelector("#lbDetailBody .lbd-prompt pre")?.textContent || ""
  }));
  check(txt.includes("沒有使用 LoRA") === false && txt.includes("沒有保存 LoRA 資料"), "舊紀錄應說明沒有保存 LoRA：" + txt.slice(0, 200));
  check(txt.includes("沒有保存標籤資料"), "舊紀錄應說明沒有保存標籤");
  check(legacy.warns.length === 1 && /沒有保存 模型、種子、步數、CFG、LoRA、標籤、補充描述、負面提示詞/.test(legacy.warns[0]),
        "缺少項目提示不符：" + JSON.stringify(legacy.warns));
  check(legacy.chips === 0, "沒有標籤資料就不應編出標籤");
  check(legacy.prompt === "1girl, old record", "仍應顯示當時的提示詞：" + legacy.prompt);
  ok("舊紀錄：明講沒有保存哪些資料，不編造標籤，仍看得到當時的提示詞");

  // 拿舊紀錄和完整紀錄比較：不能比的部分要說清楚
  await cdp.eval(() => document.querySelector('#lbDetailBody [data-lb-act="cmp-add"]').click());
  await key("Escape", 27);
  await waitFor(async () => await cdp.eval(() => document.querySelector("#lightbox").hidden), 5000, "關閉燈箱");
  await openThumb("amora_smile.png");
  await waitFor(async () => await cdp.eval(() => document.querySelector("#lbCmpChip").textContent.trim() === "和這張比較"),
                5000, "捷徑可供比較");
  await cdp.eval(() => document.querySelector("#lbCmpChip").click());
  await waitFor(async () => await cdp.eval(() => !document.querySelector("#compareView").hidden), 5000, "比較視窗");
  const cmpLegacy = await cdp.eval(() => {
    const v = document.querySelector("#compareView");
    return { text: v.querySelector("#cmpBody").textContent.replace(/\s+/g, " "),
             notes: [...v.querySelectorAll(".cmp-notes li")].map(n => n.textContent) };
  });
  ["沒有保存標籤", "沒有保存 LoRA", "沒有保存補充描述", "沒有保存負面提示詞"].forEach(s =>
    check(cmpLegacy.notes.some(n => n.includes(s)), "比較舊紀錄時缺少說明：" + s + "｜" + JSON.stringify(cmpLegacy.notes)));
  check(!cmpLegacy.text.includes("只在左邊red_dress") && !cmpLegacy.text.includes("red_dress"),
        "有一邊沒有標籤資料時，不應把另一邊的標籤列成差異");
  check(cmpLegacy.text.includes("無法比較這一項"), "應標示哪些項目無法比較");
  ok("和舊紀錄比較時，逐項說明哪些不能比，不把「沒保存」當成「沒有」");
  await key("Escape", 27);
  await waitFor(async () => await cdp.eval(() => document.querySelector("#compareView").hidden), 5000, "關閉比較視窗");

  // ── ⑤ 選單開合 ─────────────────────────────────────────────
  await cdp.eval(() => document.querySelector("#lbMenuMore > summary").click());
  check(await cdp.eval(() => document.querySelector("#lbMenuMore").open), "點「更多」應展開");
  await cdp.eval(() => document.querySelector("#lbMenuExtend > summary").click());
  const menus = await cdp.eval(() => ({ more: document.querySelector("#lbMenuMore").open, extend: document.querySelector("#lbMenuExtend").open }));
  check(menus.extend && !menus.more, "同時間只應展開一個選單：" + JSON.stringify(menus));
  const popBox = await cdp.eval(() => {
    const det = document.querySelector("#lbMenuExtend");
    const pop = det.querySelector(".lb-menu-pop");
    const p = pop.getBoundingClientRect();
    const sum = det.querySelector(":scope > summary").getBoundingClientRect();
    const vis = el => el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true });
    return { r: Math.round(p.right), b: Math.round(p.bottom), innerW: innerWidth, innerH: innerHeight,
             gap: Math.round(p.top - sum.bottom), sumH: Math.round(sum.height), btnH: Math.round(document.querySelector("#lbSeed").getBoundingClientRect().height),
             visible: vis(pop) && [...pop.querySelectorAll("button")].some(vis) };
  });
  check(popBox.visible && popBox.r <= popBox.innerW && popBox.b <= popBox.innerH, "選單超出畫面：" + JSON.stringify(popBox));
  check(popBox.gap >= 4 && popBox.gap <= 9, "選單應貼著按鈕下方展開（間距 4–9px）：" + popBox.gap);
  check(popBox.sumH === popBox.btnH, "選單按鈕與其他按鈕不同高：" + popBox.sumH + "/" + popBox.btnH);
  await settle();
  await cdp.shot("b-menu-open.png", TMP, { x: Math.max(0, popBox.r - 520), y: 0, width: Math.min(520, popBox.r), height: 260 });
  await cdp.eval(() => document.querySelector("#lbImg").click());   // 點選單以外的地方
  check(await cdp.eval(() => !document.querySelector("#lbMenuExtend").open && !document.querySelector("#lbMenuMore").open), "點外面應收起選單");
  ok("兩個選單互斥展開，點選單以外的地方會收起");

  await cdp.eval(() => document.querySelector("#lbMenuMore > summary").click());
  await key("Escape", 27);
  const afterEsc = await cdp.eval(() => ({ menu: document.querySelector("#lbMenuMore").open, lb: !document.querySelector("#lightbox").hidden }));
  check(!afterEsc.menu && afterEsc.lb, "選單開著按 Esc 應只收選單：" + JSON.stringify(afterEsc));
  await key("Escape", 27);
  await waitFor(async () => await cdp.eval(() => document.querySelector("#lightbox").hidden), 5000, "關閉燈箱");
  ok("選單開著時 Esc 只收選單，再按一次才關燈箱");

  // 選單裡的按鈕仍可用（既有測試與流程都靠 id 綁定）
  await openThumb("plain.png");
  await cdp.eval(() => document.querySelector("#lbMenuMore > summary").click());
  await cdp.eval(() => document.querySelector("#lbReverse").click());
  const rev = await cdp.eval(() => ({ menu: document.querySelector("#lbMenuMore").open, modal: !document.querySelector("#revModal").hidden }));
  check(!rev.menu && rev.modal, "點選單裡的按鈕應執行並收起選單：" + JSON.stringify(rev));
  ok("收進選單的操作仍正常運作（以「用這張圖反推標籤」為例）");

  // ── 收尾 ───────────────────────────────────────────────────
  await key("Escape", 27);
  await waitFor(async () => await cdp.eval(() => document.querySelector("#revModal").hidden), 5000, "關閉反推視窗");
  const layout = await cdp.eval(() => {
    const de = document.documentElement;
    return { scrollH: de.scrollHeight, innerH: innerHeight, scrollW: de.scrollWidth, innerW: innerWidth };
  });
  check(layout.scrollH <= layout.innerH + 1 && layout.scrollW <= layout.innerW + 1, "整頁出現捲動：" + JSON.stringify(layout));
  check(cdp.consoleErrors.length === 0, "Console 有錯誤：" + JSON.stringify(cdp.consoleErrors));
  check(cdp.pageErrors.length === 0, "頁面有例外：" + JSON.stringify(cdp.pageErrors));
  ok("整個流程 Console 0 錯誤、0 頁面例外，整頁不捲動");

  console.log("\n" + passed + " history detail UI checks passed");
} catch (e) {
  console.error("FAIL " + (e && e.stack || e));
  process.exitCode = 1;
} finally {
  try { if (chrome) chrome.kill(); } catch (e) { /* ignore */ }
  try { if (server) server.kill(); } catch (e) { /* ignore */ }
  await sleep(300);
  // 截圖只為人工檢視版面；需要留著看時設 HIST_DETAIL_KEEP=1
  if (!process.env.HIST_DETAIL_KEEP) {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  } else {
    console.log("截圖與暫存資料保留在：" + TMP);
  }
  // cdp_lib 每個 send() 留有 120 秒計時器；明確結束，才不會多停兩分鐘
  process.exit(process.exitCode || 0);
}
