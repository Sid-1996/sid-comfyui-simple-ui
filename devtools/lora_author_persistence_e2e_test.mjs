// lora_author_persistence_e2e_test.mjs — 作者建議觸發詞持久化「隔離瀏覽器」端到端測試
// 覆蓋驗收 a–e：
//   a 貼上不同版本但抓取失敗 → 既有作者建議詞仍在、畫面有白話提示
//   b 按「取消版本連結」→ 只清 versionId，作者建議詞與我的觸發詞都保留
//   c 歷史還原「以歷史取代」→ 不在歷史裡的 LoRA 條目與作者建議詞不消失
//   d loraSave 後伺服器端 /api/lora-settings 有存檔；清掉 localStorage 後可一鍵還原
//   e 伺服器端 Civitai 建議詞快取：上游掛掉仍能還原作者建議詞
//
// 完全隔離：自己的 headless Chrome profile（不碰使用者 Chrome）＋ 自己的 server.py
// （隨機 port、暫存 LOCALAPPDATA）＋ 本機 mock Civitai。不連正式 7860/8188、不動 GPU、
// 不寫正式 localStorage、不呼叫真實 Civitai。
// 執行：node devtools/lora_author_persistence_e2e_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "lora-e2e-"));

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log("  PASS " + name); }
  catch (e) { failures.push(name); console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
    s.on("error", reject);
  });
}
async function waitPort(port, ms = 30000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const ok = await new Promise(res => {
      const s = net.connect(port, "127.0.0.1");
      s.on("connect", () => { s.destroy(); res(true); });
      s.on("error", () => res(false));
      setTimeout(() => { s.destroy(); res(false); }, 400);
    });
    if (ok) return;
    await sleep(150);
  }
  throw new Error("port " + port + " 未在時限內開啟");
}

// ── mock Civitai（只在本機；trainedWords 必須是逗號分隔字串）──────────
const MOCK_PORT = await freePort();
const MOCK_PY = path.join(TMP, "mock_civitai.py");
fs.writeFileSync(MOCK_PY, [
  "import http.server, json, os",
  "PORT = int(os.environ['PORT'])",
  "class H(http.server.BaseHTTPRequestHandler):",
  "    def log_message(self, *a): pass",
  "    def _json(self, code, obj):",
  "        raw = json.dumps(obj).encode()",
  "        self.send_response(code)",
  "        self.send_header('Content-Type', 'application/json')",
  "        self.send_header('Content-Length', str(len(raw)))",
  "        self.end_headers()",
  "        self.wfile.write(raw)",
  "    def do_GET(self):",
  "        if '/model-versions/' in self.path:",
  "            vid = int(self.path.rsplit('/', 1)[-1])",
  "            return self._json(200, {",
  "                'id': vid, 'modelId': 2898222, 'name': 'v' + str(vid),",
  "                'baseModel': 'Illustrious', 'baseModelType': 'Standard',",
  "                'trainedWords': ['amora, star savior', 'blue hair, long hair']})",
  "        return self._json(404, {'error': 'not found'})",
  "http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()",
  ""
].join("\n"));
const mock = spawn("python", [MOCK_PY], { env: Object.assign({}, process.env, { PORT: String(MOCK_PORT) }), stdio: "ignore" });
await waitPort(MOCK_PORT);

// ── 自己的 server.py（暫存 DATA_DIR、隨機 port、mock Civitai）────────
const PORT = await freePort();
const env = Object.assign({}, process.env, {
  LOCALAPPDATA: TMP, APPDATA: TMP, SIMPLE_UI_PORT: String(PORT),
  COMFY_URL: "http://127.0.0.1:1",                       // ComfyUI 故意不可達（本測試不生圖）
  CIVITAI_API: "http://127.0.0.1:" + MOCK_PORT + "/api/v1"
});
function startServer() {
  const s = spawn("python", [path.join(ROOT, "server.py")], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  s.stdout.resume(); s.stderr.resume();
  return s;
}
let srv = startServer();
await waitPort(PORT);
// 重啟隔離 server：清掉行程內的記憶體快取，只剩 DATA_DIR 的落地檔（驗證磁碟副本真的能用）
async function restartServer() {
  try { srv.kill(); } catch (e) {}
  await sleep(1200);
  srv = startServer();
  await waitPort(PORT);
  await sleep(600);
}
const BASE = "http://127.0.0.1:" + PORT + "/";
const H = { "Content-Type": "application/json", "X-SimpleUI": "1", "Origin": BASE.replace(/\/$/, "") };

// ── 歷史資料：一張圖 + 一筆含 sel/extra/loras 的生成紀錄 ──────────────
const HIST_DIR = path.join(TMP, "history-out");
fs.mkdirSync(HIST_DIR, { recursive: true });
const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64");
fs.writeFileSync(path.join(HIST_DIR, "e2e_history.png"), PNG_1x1);
{
  const r1 = await fetch(BASE + "api/history/roots", {
    method: "POST", headers: H,
    body: JSON.stringify({ path: HIST_DIR, source_type: "user_added" })
  });
  const j1 = await r1.json();
  assert.ok(j1.ok && j1.root && j1.root.root_id, "歷史來源加入失敗：" + JSON.stringify(j1));
  const r2 = await fetch(BASE + "api/history/roots/confirm", {
    method: "POST", headers: H, body: JSON.stringify({ root_id: j1.root.root_id })
  });
  const j2 = await r2.json();
  assert.ok(j2.ok, "歷史來源確認失敗：" + JSON.stringify(j2));
  const r3 = await fetch(BASE + "api/history/ingest", {
    method: "POST", headers: H,
    body: JSON.stringify({
      generation_id: "e2e-gen-1",
      images: [{ filename: "e2e_history.png", subfolder: "", type: "output" }],
      prompt: "1girl, blue hair", neg: "worst quality", extra: "",
      sel: [{ t: "blue eyes", w: 1 }],
      loras: [{ name: "Amora.safetensors", display: "Amora", strength: 0.8,
                personalTriggers: ["amora"], autoTrigger: true, noTriggerNeeded: false }],
      seed: 1234, width: 1024, height: 1024
    })
  });
  const j3 = await r3.json();
  assert.ok(j3.ok && j3.status === "indexed", "歷史紀錄寫入失敗：" + JSON.stringify(j3));
}

const { cdp, chrome } = await launch({ width: 1600, height: 1000, port: 9333 });

// 對話框（clear 模式二次確認）一律按「取消」，並記錄有沒有跳出確認框
const dialogs = [];
cdp.ws.addEventListener("message", async ev => {
  const m = JSON.parse(ev.data);
  if (m.method === "Page.javascriptDialogOpening") {
    dialogs.push({ type: m.params.type, message: m.params.message });
    await cdp.send("Page.handleJavaScriptDialog", { accept: false });
  }
});

const SEED = {
  v: 2,
  items: [
    { name: "Amora.safetensors", display: "Amora", strength: 0.8,
      personalTriggers: ["amora"], adoptionRecords: [], autoTrigger: true, enabled: true,
      authorSuggestions: { local: { groups: [] },
        civitai: { versionId: 3484585, groups: [["amora", "star savior"], ["blue hair", "long hair"]],
                   fetchedAt: Date.now(), fingerprint: "fp-amora" } },
      noTriggerNeeded: false },
    { name: "KosekiBijouIL.safetensors", display: "Koseki", strength: 0.7,
      personalTriggers: ["koseki"], adoptionRecords: [], autoTrigger: true, enabled: true,
      authorSuggestions: { local: { groups: [["koseki local word"]] },
        civitai: { versionId: 999111, groups: [["koseki word"]], fetchedAt: Date.now(), fingerprint: "fp-koseki" } },
      noTriggerNeeded: false }
  ]
};
const SETTINGS = { size: "1024x1024", n: 1, quality: true, neg: "worst quality", steps: 25, cfg: 6,
                   ckpt: "WAI-Nsfw-Illustrious-17.safetensors", seed: -1, loraTriggerPos: "front" };

await cdp.send("Page.navigate", { url: BASE + "?v=persistence-e2e" });
await sleep(2000);
await cdp.eval((seed, settings) => {
  localStorage.setItem("ui.loras", JSON.stringify(seed));
  localStorage.setItem("ui.settings", JSON.stringify(settings));
  localStorage.setItem("sel", JSON.stringify([{ t: "blue eyes", w: 1 }]));
  localStorage.setItem("ui.extra", "");
  return true;
}, SEED, SETTINGS);
await cdp.send("Page.reload", { ignoreCache: true });
await sleep(2500);

const readState = () => cdp.eval(() => {
  const raw = localStorage.getItem("ui.loras");
  const obj = raw ? JSON.parse(raw) : null;
  const items = (obj && obj.items) || [];
  const amora = items.find(x => x.name === "Amora.safetensors");
  const koseki = items.find(x => x.name === "KosekiBijouIL.safetensors");
  return {
    exists: !!raw, count: items.length,
    names: items.map(x => x.name),
    amoraGroups: amora ? amora.authorSuggestions.civitai.groups : null,
    amoraVersion: amora ? amora.authorSuggestions.civitai.versionId : null,
    amoraTriggers: amora ? amora.personalTriggers : null,
    kosekiLocal: koseki ? koseki.authorSuggestions.local.groups : null,
    kosekiCiv: koseki ? koseki.authorSuggestions.civitai.groups : null
  };
});

async function openLoRA() {
  await cdp.eval(() => { document.getElementById("btnLoraPick").click(); return true; });
  await sleep(1200);
}
async function toastText() {
  return cdp.eval(() => [...document.querySelectorAll(".toast")].map(e => e.textContent).join(" | "));
}

// ── 前置：讀得到隔離 profile 的 LoRA 設定 ──────────────────────────
await test("前置：ui.loras 讀得到，Amora 有 2 組作者建議詞、Koseki 也有本機+作者建議", async () => {
  const s = await readState();
  assert.equal(s.exists, true);
  assert.equal(s.count, 2);
  assert.equal(s.amoraGroups.length, 2);
  assert.equal(s.kosekiLocal.length, 1);
  assert.equal(s.kosekiCiv.length, 1);
});

await test("前置：開啟 LoRA 視窗後，伺服器端已落地 Civitai 建議詞快取", async () => {
  await openLoRA();
  await sleep(1500);   // 讓 renderLoraTriggers → loadCivMeta → server 落地
  const res = await fetch(BASE + "api/civitai/suggestions?ids=3484585");
  const j = await res.json();
  assert.equal(j.ok, true);
  assert.equal(j.count, 1, "伺服器端必須有建議詞快取");
  assert.deepEqual(j.suggestions["3484585"].groups, [["amora", "star savior"], ["blue hair", "long hair"]]);
});

// ── a. 貼上不同版本但抓取失敗 ────────────────────────────────────
await test("a 貼上不同版本但抓取失敗 → 既有建議詞仍在、versionId 更新、有白話提示", async () => {
  mock.kill();                    // 模擬連不到 Civitai
  await sleep(400);
  await cdp.eval(() => {
    const inp = document.getElementById("loraCvId");
    inp.value = "https://civitai.com/models/2898222?modelVersionId=9999999";
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    const btn = document.querySelector('[data-lora-act="cv-link"]');
    btn.click();
    return true;
  });
  await sleep(2500);
  const s = await readState();
  assert.equal(s.amoraVersion, 9999999, "版本編號要換成新的");
  assert.equal(s.amoraGroups.length, 2, "舊的建議詞必須仍在（不得被清空）");
  assert.deepEqual(s.amoraGroups[0], ["amora", "star savior"]);
  assert.deepEqual(s.amoraTriggers, ["amora"], "我的觸發詞不受影響");
  const t = await toastText();
  assert.ok(/沒抓到新的建議詞|保留原本的建議詞|仍顯示先前已取得的建議/.test(t), "要有白話提示：" + t);
});

// ── b. 取消版本連結 ────────────────────────────────────────────
await test("b 按「取消版本連結」→ 只清 versionId，建議詞與我的觸發詞都保留", async () => {
  await cdp.eval(() => { document.querySelector('[data-lora-act="cv-unlink"]').click(); return true; });
  await sleep(1200);
  const s = await readState();
  assert.equal(s.amoraVersion, null, "versionId 必須清掉");
  assert.equal(s.amoraGroups.length, 2, "作者建議觸發詞必須保留");
  assert.deepEqual(s.amoraGroups[1], ["blue hair", "long hair"]);
  assert.deepEqual(s.amoraTriggers, ["amora"], "我自己的觸發詞不受影響");
  const t = await toastText();
  assert.ok(/作者建議觸發詞仍保留在本機/.test(t), "toast 必須說明建議詞保留：" + t);
  const panel = await cdp.eval(() => document.getElementById("loraTrigPanel").textContent);
  assert.ok(/作者建議觸發詞與你自己的觸發詞都會保留/.test(panel), "面板也要說明建議詞還在：" + panel.slice(0, 200));
});

// ── d. loraSave 後伺服器端有存檔 ─────────────────────────────────
await test("d loraSave 後伺服器端 /api/lora-settings 有存檔（含作者建議詞）", async () => {
  const res = await fetch(BASE + "api/lora-settings");
  const j = await res.json();
  assert.equal(j.ok, true);
  assert.equal(j.found, true, "伺服器端必須有存檔");
  assert.ok(j.items.length >= 1, "存檔要有 LoRA 條目");
  const amora = j.items.find(x => x.name === "Amora.safetensors");
  assert.ok(amora, "存檔要有 Amora");
  assert.equal((amora.authorSuggestions.civitai.groups || []).length, 2, "存檔要含作者建議詞");
});

// ── e. 伺服器端 Civitai 快取：上游掛掉仍能還原 ────────────────────
await test("e 上游掛掉時，伺服器端快取仍可還原作者建議詞", async () => {
  // 重啟 server：記憶體快取清空，只剩 DATA_DIR/civitai_suggestions.json 的落地副本
  await restartServer();
  const res = await fetch(BASE + "api/civitai/version?id=3484585&offline=1");
  const j = await res.json();
  assert.equal(j.ok, true, "上游不可達時應回快取：" + JSON.stringify(j).slice(0, 200));
  assert.equal(j.version.fromCache, true, "必須標示來自本機快取");
  assert.deepEqual(j.version.groups, [["amora", "star savior"], ["blue hair", "long hair"]]);
});

await test("e 清掉 localStorage 的 ui.loras 後重開頁面 → 出現可忽略的還原提示並可一鍵還原", async () => {
  await cdp.eval(() => { localStorage.removeItem("ui.loras"); return true; });
  await cdp.send("Page.reload", { ignoreCache: true });
  await sleep(3000);
  const shown = await cdp.eval(() => {
    const box = document.getElementById("loraRestoreNotice");
    return { hidden: !box || box.hidden, text: box ? box.textContent : "" };
  });
  assert.equal(shown.hidden, false, "還原提示必須顯示：" + JSON.stringify(shown));
  assert.ok(/LoRA 設定似乎不見了/.test(shown.text), "提示文字：" + shown.text);
  const dismiss = await cdp.eval(() => {
    const no = document.querySelector('[data-lora-restore="no"]');
    if (!no) return false;
    no.click();
    return document.getElementById("loraRestoreNotice").hidden === true;
  });
  assert.equal(dismiss, true, "提示必須可以忽略");
  await cdp.send("Page.reload", { ignoreCache: true });
  await sleep(3000);
  const restored = await cdp.eval(() => {
    const yes = document.querySelector('[data-lora-restore="yes"]');
    if (!yes) return false;
    yes.click();
    return true;
  });
  assert.equal(restored, true, "還原按鈕必須存在且可按");
  await sleep(1800);
  const s = await readState();
  assert.equal(s.exists, true, "還原後 ui.loras 必須回來");
  assert.equal(s.count, 2, "還原後兩個 LoRA 都要回來");
  assert.equal(s.amoraGroups.length, 2, "還原後作者建議觸發詞必須回來");
  assert.deepEqual(s.kosekiLocal[0], ["koseki local word"], "還原後本機建議詞也要回來");
});

// ── c. 歷史還原 replace 不讓目前的 LoRA 條目與建議詞消失 ──────────
await test("c 歷史還原「以歷史取代」→ 不在歷史裡的 LoRA 與建議詞不消失，且套用前有提示", async () => {
  // 先把 Koseki 的建議詞寫回去（上一段清掉 localStorage 又還原，這裡確認起始狀態）
  const before = await readState();
  assert.equal(before.count, 2);
  assert.equal(before.kosekiLocal.length, 1);

  // 走真實介面路徑：舞台結果的「狀態還原」→ 還原視窗
  await cdp.send("Page.reload", { ignoreCache: true });
  await sleep(3000);
  const opened = await cdp.eval(() => {
    const btn = document.querySelector('#stageResults [data-act="restore"]');
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.equal(opened, true, "必須找到歷史圖的「狀態還原」按鈕");
  await sleep(1200);

  // 套用前：摘要要說明會保留不在歷史裡的 LoRA
  const summary = await cdp.eval(() => {
    const el = document.getElementById("ruSummary");
    return el ? el.textContent : "";
  });
  assert.ok(/會保留/.test(summary), "套用前摘要要說明會保留：" + summary);

  // clear 模式必須有二次確認；按取消 → 什麼都不動
  await cdp.eval(() => {
    const radio = document.querySelector('input[data-ru-mode="lora"][value="clear"]');
    radio.checked = true;
    radio.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  });
  await sleep(400);
  dialogs.length = 0;
  await cdp.eval(() => { document.querySelector('[data-reuse="confirm"]').click(); return true; });
  await sleep(800);
  assert.ok(dialogs.length === 1, "clear 模式必須跳二次確認框（實際 " + dialogs.length + " 次）");
  assert.ok(/清空/.test(dialogs[0].message || ""), "確認框文字要說明清空：" + (dialogs[0] && dialogs[0].message));
  const afterCancel = await readState();
  assert.equal(afterCancel.count, 2, "按取消後 LoRA 不得被清空");
  assert.equal(afterCancel.kosekiLocal.length, 1, "按取消後建議詞不得消失");

  // 改成 replace → 套用
  await cdp.eval(() => {
    const radio = document.querySelector('input[data-ru-mode="lora"][value="replace"]');
    radio.checked = true;
    radio.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  });
  await sleep(400);
  await cdp.eval(() => { document.querySelector('[data-reuse="confirm"]').click(); return true; });
  await sleep(1200);
  const after = await readState();
  assert.equal(after.count, 2, "replace 後應保留兩個 LoRA（歷史 1 筆 + 目前未提到的 1 筆）");
  assert.ok(after.names.includes("KosekiBijouIL.safetensors"), "不在歷史裡的 Koseki 不得消失");
  assert.deepEqual(after.kosekiLocal[0], ["koseki local word"], "Koseki 的作者建議詞不得消失");
  assert.deepEqual(after.kosekiCiv[0], ["koseki word"], "Koseki 的 Civitai 建議詞不得消失");
  assert.equal(after.amoraGroups.length, 2, "Amora 的作者建議詞不得消失");
});

await test("全程沒有未捕捉的 JS 例外", async () => {
  assert.equal(cdp.pageErrors.length, 0, "page errors: " + JSON.stringify(cdp.pageErrors.slice(0, 3)));
});

console.log("");
console.log(passed + " 項通過" + (failures.length ? "，失敗 " + failures.length + " 項" : ""));

try { chrome.kill(); } catch (e) {}
try { srv.kill(); } catch (e) {}
try { mock.kill(); } catch (e) {}
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
