import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const css = fs.readFileSync(path.join(root, "app.css"), "utf8");
const server = fs.readFileSync(path.join(root, "server.py"), "utf8");

function test(name, fn) {
  fn();
  console.log("  PASS " + name);
}

test("每個本機 LoRA 清單項目有獨立資源回收筒按鈕", () => {
  assert.match(app, /data-lora-act="recycle"/);
  assert.match(app, /aria-label="刪除 \$\{esc\(x\.display\)\}"/);
  assert.match(app, /loraRecyclePending\.has\(x\.name\.toLowerCase\(\)\)/);
});

test("刪除前二次確認，明確說明可還原且不永久刪除", () => {
  assert.match(app, /window\.confirm\(/);
  assert.match(app, /移至 Windows 資源回收筒/);
  assert.match(app, /可再還原；不會永久刪除/);
});

test("只有使用者確認後才 POST，且帶同源自訂 Header", () => {
  const start = app.indexOf("async function recycleLora");
  const end = app.indexOf("function loraOnPickClick", start);
  const fn = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(fn.indexOf("if (!confirmed) return;") < fn.indexOf('fetch("/api/lora-recycle"'));
  assert.match(fn, /"X-SimpleUI": "1"/);
  assert.match(fn, /JSON\.stringify\(\{ name: info\.name \}\)/);
});

test("API 失敗不改變原本選取；成功後才移除設定並刷新清單", () => {
  const start = app.indexOf("async function recycleLora");
  const end = app.indexOf("function loraOnPickClick", start);
  const fn = app.slice(start, end);
  const responseCheck = fn.indexOf("if (!response.ok || !result || result.ok !== true)");
  const stateRemove = fn.indexOf("S.loras = S.loras.filter");
  assert.ok(responseCheck >= 0 && stateRemove > responseCheck);
  assert.match(fn, /await refreshLoraList\(true\)/);
  assert.match(fn, /renderLoraSelected\(\)/);
  assert.match(fn, /renderLoraTriggers\(\)/);
  assert.match(fn, /catch \(error\)/);
});

test("移除成功時清理 active、Civitai 請求與個人 LoRA 設定", () => {
  const start = app.indexOf("async function recycleLora");
  const end = app.indexOf("function loraOnPickClick", start);
  const fn = app.slice(start, end);
  assert.match(fn, /S\.loras = S\.loras\.filter/);
  assert.match(fn, /LORA\.active = null/);
  assert.match(fn, /delete S\.loraCiv\[info\.name\]/);
  assert.match(fn, /delete civReqPending\[info\.name\]/);
});

test("按鈕有危險色、固定尺寸，不擠壓清單文字", () => {
  assert.match(app, /class="btn btn-danger btn-sm lora-recycle"/);
  assert.match(css, /\.lora-recycle \{ flex: none; width: 30px; padding: 0; \}/);
});

test("後端 API 使用 Windows Shell FOF_ALLOWUNDO，不呼叫永久刪除", () => {
  assert.match(server, /if self\.path == "\/api\/lora-recycle":\s+return self\._lora_recycle\(\)/);
  assert.match(server, /\/comfy\/simpleui\/lora-path/);
  assert.match(server, /X-Sid-SimpleUI-Bridge/);
  assert.match(server, /SidSimpleUIBridge\/1/);
  const start = server.indexOf("def _shell_recycle");
  const end = server.indexOf("# ── LoRA 探索中心", start);
  const fn = server.slice(start, end);
  assert.match(fn, /FO_DELETE/);
  assert.match(fn, /0x0040/);
  assert.doesNotMatch(fn, /os\.remove\(|\.unlink\(|shutil\.move\(/);
});

console.log("\n7 UI contract tests passed");
