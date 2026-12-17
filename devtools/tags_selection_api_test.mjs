// tags_selection_api_test.mjs — 直接載入真實 tags.js，驗證最小範圍選取 API
// 覆蓋：Tags.selectionRaw / Tags.replaceSelection / Tags.restoreSelectionRaw
// 不開瀏覽器、不連服務、不碰正式 localStorage。
// 執行：node devtools/tags_selection_api_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "tags.js"), "utf8");

function stubEl(tag) {
  const e = {
    tagName: tag || "div", innerHTML: "", textContent: "", value: "", checked: false,
    scrollTop: 0, scrollLeft: 0, className: "", dataset: {}, style: {},
    children: [], open: false,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    removeChild() {},
    insertBefore(c) { this.children.push(c); return c; },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, focus() {}, blur() {}, click() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    closest() { return null; }, remove() {}, contains() { return false; },
    get firstChild() { return null; }, get lastChild() { return null; },
    parentNode: null, parentElement: null
  };
  return e;
}

function fixture(options = {}) {
  const store = new Map();
  const writes = [];
  const failKeys = new Set(options.failKeys || []);
  const failReadKeys = new Set(options.failReadKeys || []);
  const localStorage = {
    getItem(k) {
      if (failReadKeys.has(k)) { const e = new Error("read failed"); e.name = "SecurityError"; throw e; }
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      if (failKeys.has(k)) { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; }
      writes.push(k); store.set(k, String(v));
    },
    removeItem(k) { writes.push(k); store.delete(k); },
    clear() { writes.push("*clear*"); store.clear(); },
    key(i) { const a = Array.from(store.keys()); return i < a.length ? a[i] : null; },
    get length() { return store.size; }
  };
  const els = new Map();
  const document = {
    getElementById(id) {
      if (!els.has(id)) els.set(id, stubEl("div"));
      return els.get(id);
    },
    createElement(tag) { return stubEl(tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {}
  };
  const ctx = {
    console, JSON, Math, Date, Array, Object, String, Number, Boolean, Set, Map, RegExp, Error,
    isNaN, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
    document, localStorage,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    PromptComposer: { isQualityWord() { return false; } },
    Dict: { esc: s => String(s == null ? "" : s), DICT: {} },
    dispatchEvent() { return true; },
    addEventListener() {}, removeEventListener() {}
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const Tags = ctx.window.Tags;
  assert.ok(Tags, "tags.js 必須掛上 window.Tags");
  Tags.init();
  // 預先放好其他偏好 key，確認新 API 不會動到它們。
  const others = {
    combos: JSON.stringify([{ name: "x", tags: ["a"] }]),
    adult: "0",
    showEn: "0",
    "ui.moreCats": "0",
    "ui.selSortMode": "auto",
    "ui.learnedTags": JSON.stringify({ general: [], positive: [], negative: [] })
  };
  Object.keys(others).forEach(k => store.set(k, others[k]));
  return { Tags, store, writes, others };
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

test("1 selectionRaw 回傳 { ok, value }；不存在時 value 是 null", () => {
  const f = fixture();
  let r = f.Tags.selectionRaw();
  assert.equal(r.ok, true, "讀取成功時 ok 要是 true");
  assert.equal(r.value, null, "key 不存在時 value 要是 null");
  f.store.set("sel", JSON.stringify([{ t: "black hair", w: 1 }]));
  r = f.Tags.selectionRaw();
  assert.equal(r.ok, true);
  assert.equal(r.value, JSON.stringify([{ t: "black hair", w: 1 }]));
});

test("1b selectionRaw 讀取失敗時必須回報 ok=false，不可讓呼叫端誤以為 key 不存在", () => {
  const f = fixture({ failReadKeys: ["sel"] });
  const r = f.Tags.selectionRaw();
  assert.equal(r.ok, false, "讀取失敗必須回報失敗");
  assert.equal(r.value, null);
  assert.ok(r.error, "必須附上錯誤訊息");
});

test("2 replaceSelection 只寫 sel，其他偏好完全不動", () => {
  const f = fixture();
  f.store.set("sel", JSON.stringify([{ t: "old", w: 1 }]));
  f.writes.length = 0;
  const r = f.Tags.replaceSelection([{ t: "black hair", w: 1 }, { t: "red hair", w: 1 }]);
  assert.equal(r.ok, true);
  assert.deepEqual(f.writes, ["sel"], "只能寫 sel 一個 key，實際寫了: " + JSON.stringify(f.writes));
  assert.equal(f.store.get("sel"), JSON.stringify([{ t: "black hair", w: 1 }, { t: "red hair", w: 1 }]));
  assert.deepEqual(f.Tags.snapshot(), [{ t: "black hair", w: 1 }, { t: "red hair", w: 1 }]);
  Object.keys(f.others).forEach(k => {
    assert.equal(f.store.get(k), f.others[k], "其他偏好被動到了: " + k);
  });
});

test("3 replaceSelection 失敗時回報失敗且不動記憶體", () => {
  const f = fixture({ failKeys: ["sel"] });
  f.store.set("sel", JSON.stringify([{ t: "old", w: 1 }]));
  f.Tags.replaceSelection([{ t: "a", w: 1 }]);
  f.store.set("sel", JSON.stringify([{ t: "old", w: 1 }]));
  const r = f.Tags.replaceSelection([{ t: "new", w: 1 }]);
  assert.equal(r.ok, false, "寫入失敗必須回報失敗");
  assert.equal(f.store.get("sel"), JSON.stringify([{ t: "old", w: 1 }]), "失敗時不得留下半套資料");
});

test("4 replaceSelection 不會把排序模式切成手動", () => {
  const f = fixture();
  f.store.set("ui.selSortMode", "auto");
  f.Tags.replaceSelection([{ t: "zebra", w: 1 }, { t: "apple", w: 1 }]);
  assert.equal(f.store.get("ui.selSortMode"), "auto", "排序模式不得被改動");
  const order = f.Tags.snapshot().map(x => x.t);
  assert.deepEqual(order, ["zebra", "apple"], "寫入順序不得被重新排序");
});

test("5 restoreSelectionRaw 遇到 null 會移除 sel 這個 key", () => {
  const f = fixture();
  f.store.set("sel", JSON.stringify([{ t: "new", w: 1 }]));
  const mem = [{ t: "old", w: 1 }];
  const r = f.Tags.restoreSelectionRaw(null, mem);
  assert.equal(r.ok, true);
  assert.equal(f.store.has("sel"), false, "原本沒有這個 key 時要移除");
  assert.deepEqual(f.Tags.snapshot(), mem, "記憶體要回復成套用前的選取");
});

test("6 restoreSelectionRaw 遇到空字串會原樣寫回", () => {
  const f = fixture();
  const r = f.Tags.restoreSelectionRaw("", [{ t: "old", w: 1 }]);
  assert.equal(r.ok, true);
  assert.equal(f.store.get("sel"), "");
  assert.deepEqual(f.Tags.snapshot(), [{ t: "old", w: 1 }]);
});

test("7 restoreSelectionRaw 遇到正常內容會原樣寫回", () => {
  const f = fixture();
  const raw = JSON.stringify([{ t: "black hair", w: 1 }, { t: "red hair", w: 1 }]);
  const r = f.Tags.restoreSelectionRaw(raw, [{ t: "black hair", w: 1 }, { t: "red hair", w: 1 }]);
  assert.equal(r.ok, true);
  assert.equal(f.store.get("sel"), raw);
  assert.deepEqual(f.Tags.snapshot().map(x => x.t), ["black hair", "red hair"]);
});

test("8 restoreSelectionRaw 沒給記憶體時會用 raw 解析", () => {
  const f = fixture();
  const raw = JSON.stringify([{ t: "a", w: 2 }]);
  const r = f.Tags.restoreSelectionRaw(raw);
  assert.equal(r.ok, true);
  assert.deepEqual(f.Tags.snapshot(), [{ t: "a", w: 2 }]);
});

test("9 restoreSelectionRaw 失敗時回報失敗且不動記憶體", () => {
  const f = fixture({ failKeys: ["sel"] });
  const before = f.Tags.snapshot();
  const r = f.Tags.restoreSelectionRaw(JSON.stringify([{ t: "x", w: 1 }]), before);
  assert.equal(r.ok, false, "回復失敗必須回報失敗");
  assert.deepEqual(f.Tags.snapshot(), before, "失敗時記憶體不得改動");
});

test("10 restoreSelectionRaw 只動 sel，其他偏好完全不動", () => {
  const f = fixture();
  f.store.set("sel", JSON.stringify([{ t: "new", w: 1 }]));
  f.writes.length = 0;
  f.Tags.restoreSelectionRaw(JSON.stringify([{ t: "old", w: 1 }]), [{ t: "old", w: 1 }]);
  assert.deepEqual(f.writes, ["sel"], "只能動 sel，實際動了: " + JSON.stringify(f.writes));
  Object.keys(f.others).forEach(k => {
    assert.equal(f.store.get(k), f.others[k], "其他偏好被動到了: " + k);
  });
});

console.log("\n" + passed + " tags selection API tests passed");
