// lora_author_persistence_test.mjs — 作者建議觸發詞持久化回歸測試
// 覆蓋診斷報告列出的四條資料遺失路徑，以及新增的伺服器端落地／快取：
//   a 貼上不同版本的 Civitai 網址但抓取失敗 → 既有建議詞仍在
//   b 按「取消版本連結」→ 建議詞仍在、versionId 清掉
//   c 歷史還原「以歷史取代」→ 不在歷史裡的 LoRA 與作者建議詞不消失
//   d loraSave 後伺服器端有存檔；GET 可取回（瀏覽器清空後的還原來源）
//   e 伺服器端 Civitai 快取生效：清掉 localStorage 後仍能拿回建議詞
// 不開瀏覽器、不連正式 7860/8188、不碰使用者 localStorage、不動 GPU、不連真實 Civitai。
// 執行：node devtools/lora_author_persistence_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appSrc = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");

// ── 純邏輯層：載入 lora_core.js（LORA_CORE + 已併入的 LORA_PERSIST_CORE）──────────
const coreSrc = fs.readFileSync(path.join(ROOT, "lora_core.js"), "utf8");
// 歷史合併函式位於 app.js 的歷史還原區段（獨立的純函式），另外取出
const mergeStart = appSrc.indexOf("function loraMergeHistoryLoras(");
const mergeEnd = appSrc.indexOf("function buildPositiveReusePlan(", mergeStart);
assert.ok(mergeStart >= 0 && mergeEnd > mergeStart, "找不到 loraMergeHistoryLoras");
// 歷史合併函式用到 loraParseAuthor／loraNormGroups（在 LoraCore 上），先解構再接該區段
const pureSrc = coreSrc +
  "\nconst { loraParseAuthor, loraNormGroups, loraLinkCivState, loraApplyCivFetched," +
  " loraUnlinkCivState, loraDownloadedAuthorState } = globalThis.LoraCore;\n" +
  appSrc.slice(mergeStart, mergeEnd);

const L = new Function(pureSrc + `
return { loraParseAuthor, loraNormGroups, loraLinkCivState, loraApplyCivFetched,
  loraUnlinkCivState, loraDownloadedAuthorState, loraMergeHistoryLoras };`)();

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log("  PASS " + name); }
  catch (e) { failures.push(name); console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

// ── 隔離環境：暫存 LOCALAPPDATA + 隨機 port 的 server.py ───────────
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on("error", reject);
  });
}

async function waitForServer(port, proc, ms = 30000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error("server.py 提早結束（exit " + proc.exitCode + "）");
    const ok = await new Promise(resolve => {
      const s = net.connect(port, "127.0.0.1");
      s.on("connect", () => { s.destroy(); resolve(true); });
      s.on("error", () => resolve(false));
      setTimeout(() => { s.destroy(); resolve(false); }, 500);
    });
    if (ok) return;
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error("server.py 未在時限內啟動");
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lora-persist-"));
const port = await freePort();
const env = Object.assign({}, process.env, {
  LOCALAPPDATA: tmp, APPDATA: tmp, SIMPLE_UI_PORT: String(port),
  PYTHONPATH: ROOT            // 讓隔離的 python 片段 import 得到 server 模組
});
const proc = spawn("python", [path.join(ROOT, "server.py")], {
  cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"]
});
proc.stdout.resume(); proc.stderr.resume();

async function api(method, p, body, headers) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, {
    method,
    headers: Object.assign({ "Content-Type": "application/json" }, headers || {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* 非 JSON 回應 */ }
  return { status: res.status, json, text };
}

// ══ 前端純邏輯 ═══════════════════════════════════════════════════

const AMORA = {
  versionId: 3484585,
  groups: [["amora", "star savior"], ["blue hair", "long hair"]],
  fetchedAt: 1700000000000,
  fingerprint: "fp-amora"
};

await test("a 貼上不同版本：只換 versionId，原本的建議詞原封不動保留", () => {
  const next = L.loraLinkCivState(AMORA, 9999999);
  assert.equal(next.versionId, 9999999, "版本編號換成新的");
  assert.deepEqual(next.groups, AMORA.groups, "舊建議詞不得被清空");
  assert.equal(next.fetchedAt, AMORA.fetchedAt);
  assert.equal(next.fingerprint, AMORA.fingerprint);
});

await test("a 抓取成功才覆寫建議詞", () => {
  const applied = L.loraApplyCivFetched(AMORA, {
    versionId: 9999999, groups: [["new word"]], fingerprint: "fp-new", fetchedAt: 1700000009999
  });
  assert.deepEqual(applied.civitai.groups, [["new word"]], "成功才套用新的建議詞");
  assert.equal(applied.civitai.versionId, 9999999);
  assert.equal(applied.changed, true, "fingerprint 不同 → 標示已更新");
  assert.equal(applied.got, true);
});

await test("a 抓取失敗時完全不動既有建議詞", () => {
  // 失敗路徑（前端 catch）不會呼叫 loraApplyCivFetched；
  // 這裡驗證舊資料在「只換版本」的動作後仍然完整
  const linked = L.loraLinkCivState(AMORA, 9999999);
  assert.deepEqual(linked.groups, AMORA.groups, "失敗後建議詞必須還在");
  assert.deepEqual(linked.groups[0], ["amora", "star savior"]);
  // 空結果是合法狀態（這個版本本來就沒建議詞）
  const empty = L.loraApplyCivFetched(AMORA, { versionId: 9999999, groups: [] });
  assert.equal(empty.got, false);
});

await test("b 取消版本連結：只清 versionId，作者建議觸發詞保留", () => {
  const unlinked = L.loraUnlinkCivState(AMORA);
  assert.equal(unlinked.versionId, null, "versionId 被清掉");
  assert.deepEqual(unlinked.groups, AMORA.groups, "作者建議觸發詞必須保留");
  assert.equal(unlinked.fingerprint, AMORA.fingerprint);
  const local = L.loraParseAuthor({ local: { groups: [["local word"]] }, civitai: AMORA });
  assert.deepEqual(local.local.groups, [["local word"]], "本機來源不受影響");
});

await test("c 歷史還原以歷史為底：保留目前沒被歷史提到的 LoRA 與其作者建議詞", () => {
  const history = [{ name: "history.safetensors", display: "History", strength: 0.85 }];
  const current = [
    { name: "history.safetensors", display: "History", strength: 0.9,
      authorSuggestions: { civitai: AMORA } },
    { name: "amora.safetensors", display: "Amora", strength: 0.8,
      authorSuggestions: { civitai: AMORA } },
    { name: "koseki.safetensors", display: "Koseki", strength: 0.7,
      authorSuggestions: { civitai: { versionId: null, groups: [] } } }
  ];
  const merged = L.loraMergeHistoryLoras(history, current);
  assert.deepEqual(merged.items.map(x => x.name),
    ["history.safetensors", "amora.safetensors", "koseki.safetensors"],
    "歷史沒提到的兩筆都要留下");
  assert.deepEqual(merged.kept, ["amora.safetensors", "koseki.safetensors"]);
  const amora = merged.items.find(x => x.name === "amora.safetensors");
  assert.deepEqual(amora.authorSuggestions.civitai.groups, AMORA.groups,
    "留下來的 LoRA 必須帶著它的作者建議詞");
  const koseki = merged.items.find(x => x.name === "koseki.safetensors");
  assert.deepEqual(koseki.authorSuggestions.civitai.groups, [],
    "空白狀態原樣保留，不被填入不存在的建議詞");
  assert.deepEqual(current[1].authorSuggestions.civitai.groups, AMORA.groups,
    "不得就地改動傳入的資料");
});

await test("6 探索中心下載安裝：伺服器回空建議詞不得覆蓋既有非空建議詞", () => {
  const next = L.loraDownloadedAuthorState(AMORA, 3484585, { groups: [], fingerprint: "", fetchedAt: 1 });
  assert.deepEqual(next.groups, AMORA.groups, "空建議詞不得清掉既有的建議詞");
  assert.equal(next.fingerprint, AMORA.fingerprint);
  assert.equal(next.fetchedAt, AMORA.fetchedAt);
  const fresh = L.loraDownloadedAuthorState(AMORA, 3484585,
    { groups: [["brand new"]], fingerprint: "fp-fresh", fetchedAt: 42 });
  assert.deepEqual(fresh.groups, [["brand new"]], "有非空新值才覆蓋");
  assert.equal(fresh.fingerprint, "fp-fresh");
  assert.equal(fresh.fetchedAt, 42);
});

// ── 靜態契約：確認 app.js / index.html 真的接上這些規則 ────────────
function srcBetween(from, to) {
  const a = appSrc.indexOf(from);
  const b = appSrc.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, "找不到區段：" + from);
  return appSrc.slice(a, b);
}

await test("靜態契約：loraLinkCv 用 loraLinkCivState（不再自行清空 groups）", () => {
  const seg = srcBetween("function loraLinkCv()", "async function recycleLora(");
  assert.ok(seg.includes("loraLinkCivState(prev, id)"), "必須走純邏輯的保留規則");
  assert.ok(!/groups:\s*same\s*\?\s*prev\.groups\s*:\s*\[\]/.test(seg),
    "不可再出現『不同版本就把 groups 清空』的舊寫法");
});

await test("靜態契約：cv-unlink 用 loraUnlinkCivState 且 toast 說明建議詞保留", () => {
  const seg = srcBetween('act === "cv-unlink"', "function loraOnTriggersChange(");
  assert.ok(seg.includes("loraUnlinkCivState"), "必須走純邏輯的取消連結規則");
  assert.ok(!seg.includes("civitai: { versionId: null, groups: [], fetchedAt: null, fingerprint: null }"),
    "不可再把 groups 一起清空");
  assert.ok(seg.includes("作者建議觸發詞仍保留在本機"), "toast 必須說明建議詞保留");
});

await test("靜態契約：歷史還原以歷史取代時用合併結果，且清空模式有二次確認", () => {
  const seg = srcBetween("function reuseApply(plan, st)", "function reuseNegLabel(");
  assert.ok(seg.includes("plan.loraMerged"), "套用時必須使用合併後的清單");
  const commit = srcBetween("function commitReuse(plan, st)", "function reuseNegLabel(");
  assert.ok(/loraMode === "clear"[\s\S]{0,2000}window\.confirm\(/.test(commit),
    "clear 模式必須有二次確認");
  assert.ok(commit.includes("會一併移除"), "確認訊息要說明會影響什麼");
});

await test("靜態契約：探索中心下載安裝用 loraDownloadedAuthorState（空值不覆蓋）", () => {
  const seg = srcBetween("function cvSaveDownloadedAuthor(", "const CV_DL_TIMEOUT_MS");
  assert.ok(seg.includes("loraDownloadedAuthorState"), "必須走純邏輯的空值保護");
});

await test("靜態契約：loraSave 成功後同步伺服器；啟動時自我檢查並有還原按鈕", () => {
  const save = srcBetween("function loraSave()", "function renderLoraBackupNotice()");
  assert.ok(save.includes("loraSyncServer()"), "loraSave 成功後要呼叫伺服器同步");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(html.includes('id="loraRestoreNotice"'), "缺少還原提示的容器");
  const restore = srcBetween("async function loraRestoreFromServer()", "function renderLoraBackupNotice()");
  assert.ok(restore.includes("LoraMigration.writeRequests"), "還原前必須先備份目前本機內容");
  assert.ok(restore.includes('"ui.loras"'), "備份必須落在既有的鍵上，不新增 ui.* 鍵");
});

await test("靜態契約：伺服器端有 Civitai 快取就優先採用", () => {
  const seg = srcBetween("function loraAdoptServerSuggestion(", "function loadCivMeta(");
  assert.ok(seg.includes("/api/civitai/suggestions"), "必須查伺服器端建議詞快取");
  assert.ok(seg.includes("if (cv.groups.length) return;"), "已有建議詞時不得覆蓋");
});

// ══ 後端：隔離 server.py ════════════════════════════════════════
try {
  await waitForServer(port, proc);
} catch (e) {
  console.error("  FAIL 隔離 server.py 啟動失敗\n    " + e.message);
  process.exitCode = 1;
}

const LORA_ITEMS = [
  { name: "Amora.safetensors", display: "Amora", strength: 0.8,
    personalTriggers: ["amora"],
    authorSuggestions: { local: { groups: [] },
      civitai: { versionId: 3484585, groups: [["amora", "star savior"]], fetchedAt: 1, fingerprint: "fp" } } },
  { name: "KosekiBijouIL.safetensors", display: "Koseki", strength: 0.8,
    personalTriggers: [],
    authorSuggestions: { local: { groups: [] },
      civitai: { versionId: null, groups: [], fetchedAt: null, fingerprint: null } } }
];

await test("d PUT /api/lora-settings：伺服器端落地存檔", async () => {
  const r = await api("PUT", "/api/lora-settings", { items: LORA_ITEMS }, { "X-SimpleUI": "1" });
  assert.equal(r.status, 200, "PUT 應回 200：" + r.text);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.count, 2);
});

await test("d GET /api/lora-settings：取回剛才的存檔（含作者建議詞）", async () => {
  const r = await api("GET", "/api/lora-settings");
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.found, true);
  assert.equal(r.json.items.length, 2);
  const amora = r.json.items.find(x => x.name === "Amora.safetensors");
  assert.deepEqual(amora.authorSuggestions.civitai.groups, [["amora", "star savior"]],
    "作者建議觸發詞必須完整落地");
  const koseki = r.json.items.find(x => x.name === "KosekiBijouIL.safetensors");
  assert.deepEqual(koseki.authorSuggestions.civitai.groups, [], "空白狀態也要原樣保存");
  assert.equal(koseki.authorSuggestions.civitai.versionId, null);
});

await test("d 寫入路由有同源守衛：沒有 X-SimpleUI 一律拒絕", async () => {
  const r = await api("PUT", "/api/lora-settings", { items: [] });
  assert.equal(r.status, 403, "缺守衛標頭必須 403");
  assert.equal(r.json.code, "FORBIDDEN");
  const bad = await api("PUT", "/api/lora-settings", { items: [] },
    { "X-SimpleUI": "1", "Origin": "http://evil.example" });
  assert.equal(bad.status, 403, "跨站 Origin 必須 403");
});

await test("d 格式錯誤的寫入不會破壞既有存檔", async () => {
  const before = await api("GET", "/api/lora-settings");
  const bad = await api("PUT", "/api/lora-settings", { items: "not-an-array" }, { "X-SimpleUI": "1" });
  assert.equal(bad.status, 400);
  const after = await api("GET", "/api/lora-settings");
  assert.deepEqual(after.json.items, before.json.items, "壞的請求不得覆寫存檔");
});

const pySnippet = (lines) => spawnSync("python", ["-c", lines.join("\n")],
  { cwd: ROOT, env, encoding: "utf8" });

await test("e 伺服器端 Civitai 建議詞快取：寫入後可由 /api/civitai/suggestions 取回", async () => {
  const py = pySnippet([
    "import server",
    "server.save_civitai_suggestion(3484585, [['amora','star savior'],['blue hair']], 'fp-amora', 1700000000000)",
    "print('OK')"
  ]);
  assert.equal(py.status, 0, "python 落地失敗：" + (py.stderr || ""));
  assert.ok(py.stdout.includes("OK"), py.stdout);

  const r = await api("GET", "/api/civitai/suggestions?ids=3484585,9999999");
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.count, 1, "只應有實際寫入的那一筆");
  const hit = r.json.suggestions["3484585"];
  assert.deepEqual(hit.groups, [["amora", "star savior"], ["blue hair"]],
    "伺服器端快取必須保留完整的建議詞分組");
  assert.equal(hit.fingerprint, "fp-amora");
});

await test("e 快取是選用的：查不到時回空結果，不報錯", async () => {
  const r = await api("GET", "/api/civitai/suggestions?ids=123456");
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.count, 0);
  assert.deepEqual(r.json.suggestions, {});
});

await test("e 上游不可達時 /api/civitai/version 改用伺服器端快取", async () => {
  // 在隔離 DATA_DIR 內另起一份 server module，把上游指向不可達位址後打同一個路由
  const py = pySnippet([
    "import json, threading, http.client",
    "import server",
    "server._civitai_get = lambda *a, **k: (None, 'UNREACHABLE', None)",
    "server._civitai_cache.clear()",
    "srv = server.S(('127.0.0.1', 0), server.H)",
    "port = srv.server_address[1]",
    "threading.Thread(target=srv.serve_forever, daemon=True).start()",
    "conn = http.client.HTTPConnection('127.0.0.1', port, timeout=15)",
    "conn.request('GET', '/api/civitai/version?id=3484585&offline=1')",
    "resp = conn.getresponse(); body = resp.read().decode()",
    "print('STATUS=' + str(resp.status))",
    "print('BODY=' + body)",
    "srv.shutdown()"
  ]);
  assert.equal(py.status, 0, "python 模擬失敗：" + (py.stderr || ""));
  assert.ok(py.stdout.includes("STATUS=200"), "上游不可達但有快取時仍應回 200：" + py.stdout);
  const body = (py.stdout.match(/BODY=(.*)/) || [])[1] || "";
  assert.ok(body.includes("amora"), "上游不可達時仍要拿到伺服器端快取的建議詞：" + py.stdout);
  assert.ok(body.includes("fromCache"), "應標示來源是本機快取：" + py.stdout);
});

console.log("");
console.log(passed + " 項通過" + (failures.length ? "，失敗 " + failures.length + " 項" : ""));

try { proc.kill(); } catch (e) { /* ignore */ }
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
