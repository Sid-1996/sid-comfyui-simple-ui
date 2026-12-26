// lora_download_ui_test.mjs — 下載按鈕與作者建議保存的隔離契約／行為測試
// 不開瀏覽器、不連 7860/8188；靜態檢查 app.js/index.html + 用 vm 跑保存函式。
// 執行：node devtools/lora_download_ui_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
// cvSaveDownloadedAuthor() 使用的 loraSet()／loraDownloadedAuthorState() 已隨 LORA_CORE／LORA_PERSIST_CORE
// 外移到 lora_core.js；第 6 項用「真正的」函式跑，不要用假函式。
const LoraCore = new Function(fs.readFileSync(path.join(ROOT, "lora_core.js"), "utf8") +
  "\nreturn globalThis.LoraCore;")();
assert.ok(LoraCore && typeof LoraCore.loraDownloadedAuthorState === "function", "lora_core.js 載入失敗");

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}
const between = (src, start, end) => {
  const a = src.indexOf(start);
  const b = end ? src.indexOf(end, a + 1) : src.length;
  assert.ok(a >= 0 && b > a, "找不到區段：" + start);
  return src.slice(a, b);
};

test("1 探索卡片提供下載按鈕，只攜帶 versionId", () => {
  assert.match(app, /data-cv-download="\$\{esc\(String\(v\.id\)\)\}"/);
  const card = between(app, "function cvRenderCard", "function renderExplore");
  assert.match(card, /f && f\.primary && \/\\\.safetensors\$\/i\.test\(f\.name \|\| ""\)/);
  const dl = between(app, "async function cvDownload", "function cvOpenModal");
  assert.match(dl, /JSON\.stringify\(\{ versionId: Number\(raw\) \}\)/);
  assert.doesNotMatch(dl, /downloadUrl|cvVersionUrl|https?:\/\//, "前端不得傳 URL 給下載 API");
  assert.match(dl, /"X-SimpleUI": "1"/);
});

test("2 UI 狀態清楚：下載中／成功／失敗與 aria-live", () => {
  assert.match(html, /id="cvDlStatus"[^>]*aria-live="polite"/);
  const block = between(app, "function renderExplore", "function cvPreviewHtml");
  assert.match(block, /dlBox\.hidden = d\.state === "idle"/);
  assert.match(app, /download: \{ vid: null, state: "idle", message: "" \}/);
  const dl = between(app, "async function cvDownload", "function cvOpenModal");
  assert.match(dl, /正在從 Civitai 下載並安裝/);
  assert.match(dl, /cvSetDownload\(Number\(raw\), "done"/);
  assert.match(dl, /cvSetDownload\(Number\(raw\), "error"/);
});

test("3 下載後刷新本機 LoRA 清單", () => {
  const dl = between(app, "async function cvDownload", "function cvOpenModal");
  assert.match(dl, /await refreshLoraList\(true\)/);
  assert.match(dl, /renderLoraPick\(\)/);
  assert.match(dl, /renderLoraSelected\(\)/);
});

test("4 作者建議保存只碰 authorSuggestions.civitai", () => {
  const fn = between(app, "function cvSaveDownloadedAuthor", "async function cvDownload");
  assert.match(fn, /loraSet\(S\.loras, name, \{ authorSuggestions:/);
  assert.match(fn, /local: cur \? cur\.authorSuggestions\.local : \{ groups: \[\] \}/);
  // civitai 狀態的組裝（versionId／groups／fetchedAt／fingerprint）已移到 lora_core.js 的
  // loraDownloadedAuthorState()；app.js 這裡只帶入既有的 civitai 狀態與伺服器回應。
  assert.match(fn, /const civ = loraDownloadedAuthorState\(cur \? cur\.authorSuggestions\.civitai : null, vid, author\)/);
  assert.match(fn, /civitai: civ/);
  assert.match(fn, /loraSave\(\)/);
  assert.doesNotMatch(fn, /triggers|personalTriggers|prompt|#pos|enabled|autoTrigger/,
                      "不得自動改個人詞、Prompt 或自動啟用");
  // 伺服器回空建議詞時，既有的非空建議詞不得被清掉
  const kept = LoraCore.loraDownloadedAuthorState(
    { versionId: 111, groups: [["old_word"]], fetchedAt: 5, fingerprint: "fp_old" }, 222, { groups: [] });
  assert.deepEqual(kept.groups, [["old_word"]]);
  assert.equal(kept.fetchedAt, 5);
  assert.equal(kept.fingerprint, "fp_old");
  const dl = between(app, "async function cvDownload", "function cvOpenModal");
  assert.doesNotMatch(dl, /localStorage|sessionStorage/, "下載狀態不得進 localStorage");
});

test("5 回收筒入口可見且仍呼叫既有 recycle API", () => {
  const pick = between(app, "function renderLoraPick", "function loraAuthor");
  assert.match(pick, />移至回收筒<\/span>/);
  assert.match(pick, /data-lora-act="recycle"/);
  const recycle = between(app, "async function recycleLora", "function loraOnPickClick");
  assert.match(recycle, /fetch\("\/api\/lora-recycle"/);
  assert.match(recycle, /window\.confirm\(/);
  assert.doesNotMatch(recycle, /api\/lora-delete|permanent/);
  assert.match(recycle, /不會永久刪除/);
});

test("6 vm 行為：保存作者建議不清個人詞、不開 autoTrigger、不碰 Prompt", () => {
  const fn = between(app, "function cvSaveDownloadedAuthor", "async function cvDownload");
  const item = {
    name: "installed.safetensors", triggers: ["my_trigger"], autoTrigger: false, enabled: true,
    authorSuggestions: {
      local: { groups: [["local_word"]] },
      civitai: { versionId: null, groups: [], fetchedAt: null, fingerprint: null }
    }
  };
  const state = { S: { loras: [item] }, saves: 0 };
  const ctx = {
    S: state.S,
    loraItem: name => state.S.loras.find(x => x.name === name) || null,
    loraSet: LoraCore.loraSet,
    loraDownloadedAuthorState: LoraCore.loraDownloadedAuthorState,
    loraSave: () => { state.saves++; }
  };
  vm.runInNewContext(fn + `
    cvSaveDownloadedAuthor("installed.safetensors", 2211883, {
      groups: [["miku"], ["blue eyes"]], fetchedAt: 123456, fingerprint: "abc123"
    });`, ctx);
  const got = state.S.loras[0];
  assert.deepEqual(got.triggers, ["my_trigger"]);
  assert.equal(got.autoTrigger, false);
  assert.equal(got.enabled, true);
  assert.deepEqual(got.authorSuggestions.local.groups, [["local_word"]]);
  assert.deepEqual(JSON.parse(JSON.stringify(got.authorSuggestions.civitai)), {
    versionId: 2211883, groups: [["miku"], ["blue eyes"]],
    fetchedAt: 123456, fingerprint: "abc123"
  });
  assert.equal(state.saves, 1);
});

console.log("\n6 UI contract tests passed");
