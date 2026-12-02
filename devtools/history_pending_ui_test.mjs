// history_pending_ui_test.mjs — P0 前端暫存與 API 資料流靜態/純函式測試
// 不開瀏覽器、不碰正式 localStorage、不連正式服務。
// 執行：node devtools/history_pending_ui_test.mjs
import fs from "node:fs";
import path from "node:path";

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")));
const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const server = fs.readFileSync(path.join(ROOT, "server.py"), "utf8");
let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error(msg);
  passed++;
  console.log("  PASS " + msg);
}
function section(src, start, end) {
  const a = src.indexOf(start);
  const b = a >= 0 ? src.indexOf(end, a + start.length) : -1;
  if (a < 0 || b < 0) throw new Error("找不到程式區段：" + start);
  return src.slice(a, b);
}

// ── 前端暫存上限與白話提示（真的執行純函式）────────────────────────
const pendingSrc = section(app, "/* ── HISTORY_PENDING_START", "/* ── HISTORY_PENDING_END");
const capMatch = app.match(/const HISTORY_PENDING_CAP = \d+;/);
if (!capMatch) throw new Error("找不到 HISTORY_PENDING_CAP 定義");
const pending = new Function(capMatch[0] + "\n" + pendingSrc +
  "\nreturn { hpPush, hpWarn, HISTORY_PENDING_CAP };")();
check(pending.HISTORY_PENDING_CAP === 50, "前端暫存上限為 50 筆");
let arr = [];
for (let i = 0; i < 60; i++) arr = pending.hpPush(arr, { generation_id: "g" + i }).items;
check(arr.length === 50 && arr[0].generation_id === "g10", "超過上限時丟最舊的，保留最新 50 筆");
const r = pending.hpPush(arr, { generation_id: "g60" });
check(r.dropped === 1 && r.items.length === 50, "回傳丟棄筆數供提示使用");
check(pending.hpWarn(10).includes("10 筆") && pending.hpWarn(10).includes("可能無法復原"),
  "超出上限明確提示可能遺失的紀錄數量");
check(pending.hpWarn(0) === "", "沒有丟失時不顯示警告");

// ── API 資料流：只走 image_id，localStorage 不再是顯示真相 ──────────
check(app.includes('"/api/history/status"') && app.includes('"/api/history/migrate"') &&
      app.includes('"/api/history/ingest"') && app.includes('"/api/history/retry"') &&
      app.includes('"/api/history/rescan"'),
  "分頁／狀態／遷移／ingest／重試／重掃 API 全部接入");
check(app.includes('"/api/history/image/" +'), "前端讀圖只組 image_id URL");
check(!/history\/image\?filename=|history\/image\?path=/.test(app), "歷史讀圖不接受任意檔名或路徑參數");
const render = section(app, "function renderHistory()", "/* ── 圖片同步");
check(render.includes("S.hist.map") && !render.includes("S.gallery.map"),
  "歷史列表改由 SQLite API 的 S.hist 提供");
check(!/S\.gallery\.slice\(0,\s*24\)/.test(app), "前端不再用 24 筆上限顯示歷史");
check(app.includes("historyApi(\"/api/history?\""), "歷史列表走分頁 API");
const ingest = section(app, "async function ingestHistory(", "async function retryHistoryPending(");
check(ingest.includes("generation_id: genId") && ingest.includes("historyWrite(\"/api/history/ingest\""),
  "生成後以同一 generation_id 寫入 SQLite");
check(ingest.includes('hasOwnProperty.call(snap, "loras")'), "loras 缺欄位與 [] 語意明確區分");
check(/j\.status === "pending_root"/.test(ingest) && ingest.includes("pendingPush("),
  "root 未確認只進前端暫存，不顯示為已保存");
check(/if \(j\.status === "indexed"\)/.test(ingest) && ingest.includes('"/api/history/image/" + id'),
  "入庫成功才把結果圖改為 image_id URL");
const bootstrap = section(app, "async function historyBootstrap()", "function pendingPush(");
check(bootstrap.includes('saveJSON("ui.historyMigration"') &&
      bootstrap.includes("S.histMigrateDone = true"),
  "舊 gallery 遷移成功才寫完成 marker");
check(bootstrap.includes("S.gallery.length") && bootstrap.includes("/api/history/migrate"),
  "舊 localStorage 一次性遷移到 SQLite");
check(!/removeItem\("ui\.gallery"\)/.test(app), "不清空舊 gallery（遷移失敗可重試）");
check(app.includes('"ui.historyPending"') && app.includes('saveJSON("ui.historyPending"'),
  "SQLite 不可用時才用 ui.historyPending 暫存");
check(app.includes("history_db.image_id") === false, "前端不自行讀本機絕對路徑");

// ── UI element 與後端路由 ───────────────────────────────────────────
check(html.includes('id="btnHistoryLib"'), "頂列有完整歷史庫入口");
check(html.includes('id="lbRemove"'), "燈箱有軟移除按鈕（不刪圖片）");
for (const route of ['/api/history/status', '/api/history/roots', '/api/history/ingest',
                     '/api/history/retry', '/api/history/rescan', '/api/history/migrate',
                     '/api/history/user-meta']) {
  check(server.includes('"' + route + '"'), "後端路由存在：" + route);
}
check(server.includes("/api/history/image/"), "後端安全讀圖路由存在");
check(server.includes("history_db.ensure_schema(HISTORY_DB_PATH"), "正式 DB 只在 main() 初始化");
check(/remove_image\(conn, m\.group\(1\)\)/.test(server), "remove 走 soft remove");
check(server.includes("history_db.mark_deleted"), "delete 才標 deleted");


// ── 修正 B：Pending 載入與重試的狀態轉換（真的執行函式，不只是字串比對）────────
const hp = new Function(capMatch[0] + "\n" + pendingSrc + "\nreturn { hpLoad, hpPush };")();
const stored = [];
for (let i = 0; i < 60; i++) stored.push({
  generation_id: "stored-" + i, at: i,
  payload: { generation_id: "stored-" + i, seed: i, images: [{ filename: "a.png" }] }
});
const restored = hp.hpLoad(stored);
check(restored.length === 50 && restored[0].generation_id === "stored-10" &&
      restored[49].generation_id === "stored-59",
  "localStorage 恢復前端暫存：只留最新 50 筆且保留原 generation_id");
check(JSON.stringify(restored[0].payload) === JSON.stringify(stored[10].payload),
  "恢復時原 payload 內容不變");
check(hp.hpLoad("not an array").length === 0, "非 Array 的暫存資料安全降級為空");
check(app.includes('loadJSON("ui.historyPending", [])') && app.includes("hpLoad(S.histPending)"),
  "初始化確實由 loadJSON('ui.historyPending') 恢復並經 hpLoad 驗證");
check(app.includes("尚未正式存入歷史庫"), "前端暫存明確顯示尚未正式保存");

const retrySrc = section(app, "/* ── HISTORY_RETRY_START", "/* ── HISTORY_RETRY_END");
function makeRetry(state, ingestImpl, dbRetryImpl) {
  const calls = [];
  const write = async (p, body) => {
    calls.push({ path: p, body });
    if (p === "/api/history/ingest") return ingestImpl(body);
    if (p === "/api/history/retry")
      return dbRetryImpl ? dbRetryImpl(body) : { ok: true, retry: { indexed: 0, items: [] } };
    throw new Error("unexpected path: " + p);
  };
  const fn = new Function(
    "S", "historyWrite", "saveJSON", "toast", "refreshHistoryStatus", "loadHistory", "openHistoryModal",
    retrySrc + "\nreturn retryHistoryPending;")(
    state, write,
    (k, v) => { state.saved = JSON.parse(JSON.stringify(v)); },
    (m, kind) => { state.toasts.push({ m, kind }); },
    async () => {}, async () => {}, () => {});
  return { fn, calls };
}
function rec(id) {
  return { generation_id: id, at: 1, why: "test",
    payload: { generation_id: id, seed: 7, images: [{ filename: "a.png" }] } };
}
function stateWith(...ids) {
  return { histPending: ids.map(rec), saved: null, toasts: [] };
}

{
  const st = stateWith("g-down");
  const t = makeRetry(st, async () => { throw new Error("DB unavailable"); },
                      async () => { throw new Error("DB unavailable"); });
  await t.fn();
  check(st.histPending.length === 1 && st.histPending[0].generation_id === "g-down" &&
        st.saved && st.saved[0].generation_id === "g-down",
    "SQLite 不可用時前端暫存不會消失");
}
{
  const st = stateWith("g-indexed");
  const t = makeRetry(st, async () => ({ ok: true, status: "indexed" }),
                      async () => ({ ok: true, retry: { indexed: 1,
                        items: [{ generation_id: "g-indexed", status: "indexed" }] } }));
  await t.fn();
  check(st.histPending.length === 0 && st.saved.length === 0, "indexed 後才移除前端副本");
  check(t.calls[0].path === "/api/history/ingest" &&
        t.calls[0].body.generation_id === "g-indexed" && t.calls[0].body.seed === 7,
    "重新送入使用原 generation_id 與原 payload");
  check(t.calls[1].path === "/api/history/retry", "前端暫存處理完才執行 DB retry");
}
{
  const st = stateWith("g-pending-root");
  const t = makeRetry(st, async () => ({ ok: true, status: "pending_root" }),
                      async () => ({ ok: true, retry: { indexed: 0, items: [] } }));
  await t.fn();
  check(st.histPending.length === 0 && st.saved.length === 0,
    "pending_root 後由 SQLite pending_ingest 接手，前端副本可安全移除");
}
{
  const st = stateWith("g-failed");
  const t = makeRetry(st, async () => ({ ok: true, status: "failed" }), null);
  await t.fn();
  check(st.histPending.length === 1 && st.saved[0].generation_id === "g-failed",
    "無法確認持久化時保留前端暫存");
}
{
  const st = stateWith("g-dup");
  const t = makeRetry(st, async () => ({ ok: true, status: "indexed" }), null);
  await t.fn();
  await t.fn();
  const ingests = t.calls.filter(c => c.path === "/api/history/ingest");
  check(ingests.length === 1, "重複重試不會重複送入 ingest（不會產生重複紀錄）");
}

// ── 修正 E：開啟歷史庫載入候選來源，不自動授權 ────────────────────────
const rootsSrc = section(app, "/* ── HISTORY_ROOTS_START", "/* ── HISTORY_ROOTS_END");
{
  const st = { histRoots: [], histRootError: "old" };
  let refreshed = 0;
  const fn = new Function("S", "historyApi", "refreshHistoryStatus",
    rootsSrc + "\nreturn loadHistoryRoots;")(
    st,
    async p => {
      check(p === "/api/history/roots", "候選來源走 GET /api/history/roots");
      return { ok: true, roots: [{ root_id: "r1", authorized: false, confirmed_at: null }] };
    },
    async () => { refreshed++; });
  await fn();
  check(st.histRoots.length === 1 && st.histRoots[0].authorized === false &&
        st.histRoots[0].confirmed_at === null, "候載入後仍是未授權候選，不自動確認");
  check(refreshed === 1 && st.histRootError === "", "取得候選後刷新 status，並清除舊錯誤");
}
{
  const st = { histRoots: [{ root_id: "old" }], histRootError: "" };
  const fn = new Function("S", "historyApi", "refreshHistoryStatus",
    rootsSrc + "\nreturn loadHistoryRoots;")(
    st, async () => { throw new Error("network down"); }, async () => {});
  await fn();
  check(st.histRootError.includes("network down") && st.histRoots.length === 1,
    "候選 API 失敗時保留明確錯誤，既有候選不被清空");
}
check(section(app, "async function openHistoryModal()", "    const st = S.histStatus || {}").includes("await loadHistoryRoots()"),
  "開啟歷史庫前先載入候選來源");
check(app.includes('id="histAddRoot"') && app.includes('"/api/history/roots"'),
  "候選 API 失敗時仍可手動新增 root");


// ── R4：真正執行完整 IIFE 初始化順序（捕捉 TDZ 與資料保護）────────────────
const iifeStart = "(function () {";
const initStart = app.indexOf(iifeStart);
const initEnd = app.indexOf("/* ── 小工具", initStart);
if (initStart < 0 || initEnd < 0) throw new Error("找不到 app.js 的 IIFE 初始化區段");
const initSrc = app.slice(initStart + iifeStart.length, initEnd);

function runInit(storage, jsonStub) {
  const documentStub = {};
  const windowStub = { Dict: { esc: s => s } };
  const localStorageStub = {
    getItem: k => Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null,
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: k => { delete storage[k]; }
  };
  const fn = new Function(
    "document", "window", "localStorage", "fetch", "JSON",
    initSrc + "\nreturn { S, hpLoad, HISTORY_PENDING_CAP };");
  return fn(documentStub, windowStub, localStorageStub,
    async () => { throw new Error("no fetch in init"); },
    jsonStub || JSON);
}
function r4rec(id) {
  return { generation_id: id, at: 1, why: "r4",
    payload: { generation_id: id, seed: 1, images: [{ filename: "a.png" }] } };
}

{
  const raw = JSON.stringify([r4rec("r4-a"), r4rec("r4-b")]);
  const store = { "ui.historyPending": raw, "ui.historyMigration": JSON.stringify({ status: "done" }) };
  const ctx = runInit(store);
  check(ctx.HISTORY_PENDING_CAP === 50 && ctx.S.histPending.length === 2 &&
        ctx.S.histPending[0].generation_id === "r4-a" &&
        ctx.S.histPending[1].generation_id === "r4-b",
    "R4-A1 完整初始化無 TDZ，原有 Pending 正確載入");
  check(store["ui.historyPending"] === raw,
    "R4-B1 初始化不會改寫 localStorage 原始 Pending 內容");
}
{
  const many = [];
  for (let i = 0; i < 60; i++) many.push(r4rec("cap-" + i));
  const store = { "ui.historyPending": JSON.stringify(many) };
  const ctx = runInit(store);
  check(ctx.S.histPending.length === 50 &&
        ctx.S.histPending[0].generation_id === "cap-10" &&
        ctx.S.histPending[49].generation_id === "cap-59",
    "R4-A2 完整初始化仍維持 50 筆上限與原有排序");
}
{
  const raw = '{"not":"an array"}';
  const store = { "ui.historyPending": raw };
  const ctx = runInit(store);
  check(Array.isArray(ctx.S.histPending) && ctx.S.histPending.length === 0 && store["ui.historyPending"] === raw,
    "R4-B2 非 Array 安全降級，但不覆寫原始持久化資料");
}
{
  // 讓 hpLoad 在 arr.slice 時拋錯，驗證 catch 不會把原始資料改成 []
  const keep = [r4rec("keep-1")];
  const proxy = new Proxy(keep, {
    get(t, p) { if (p === "slice") throw new Error("simulated hpLoad failure"); return Reflect.get(t, p); }
  });
  const realParse = JSON.parse;
  const jsonStub = {
    parse: s => (String(s).includes("keep-1") ? proxy : realParse(s)),
    stringify: JSON.stringify
  };
  const store = { "ui.historyPending": JSON.stringify(keep) };
  const ctx = runInit(store, jsonStub);
  check(ctx.S.histPending === proxy && ctx.S.histPending.length === 1,
    "R4-B3 hpLoad 例外時保留原始讀取內容，不替換成空陣列");
}
{
  const store = {
    "ui.historyPending": JSON.stringify([r4rec("marker-test")]),
    "ui.historyMigration": "{broken json"
  };
  const ctx = runInit(store);
  check(ctx.S.histPending.length === 1 && ctx.S.histPending[0].generation_id === "marker-test",
    "R4-B4 migration marker 損壞不影響 Pending 恢復");
}

console.log(passed + " history pending/API UI checks passed");
