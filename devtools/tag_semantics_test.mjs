// tag_semantics_test.mjs — 標籤語意基礎（tag_semantics.js）單元測試
// 純資料：不開瀏覽器、不連服務、不碰 localStorage／GPU。
// 執行：node devtools/tag_semantics_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = {};
ctx.window = ctx;
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "tag_categories.js"), "utf8"), ctx);
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "tag_semantics.js"), "utf8"), ctx);
const S = ctx.TagSemantics;
const src = fs.readFileSync(path.join(ROOT, "tag_semantics.js"), "utf8");
assert.ok(S && typeof S.slotOf === "function", "TagSemantics 載入失敗");

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

// ── 1. canonical 正規化 ────────────────────────────────────
test("1 canonical 正規化：大小寫、空白、底線互通", () => {
  assert.equal(S.canonical("BLUE EYES"), "blue eyes");
  assert.equal(S.canonical("  blue   eyes  "), "blue eyes");
  assert.equal(S.canonical("blue_eyes"), "blue eyes");
  assert.equal(S.normalize("Blue_Eyes"), "blue eyes");
  assert.equal(S.normalize(""), "");
  assert.equal(S.normalize(null), "");
  assert.equal(S.normalize(undefined), "");
});

test("1b 未知標籤一律回 unknown（null），不猜測", () => {
  assert.equal(S.canonical("school uniform"), null);
  assert.equal(S.canonical("masterpiece"), null);
  assert.equal(S.canonical("some random phrase"), null);
  assert.equal(S.slotOf("school uniform"), null);
  assert.equal(S.slotOf(""), null);
  assert.equal(S.slotOf(null), null);
  assert.equal(S.canonical(""), null);
});

test("1c 未支援的屬性不建立互斥規則（hair_length／hairstyle／others）", () => {
  ["long hair", "short hair", "medium hair", "very long hair",
   "twintails", "ponytail", "school uniform", "sitting", "smile",
   "masterpiece", "best quality", "heterochromia"].forEach(t => {
    assert.equal(S.slotOf(t), null, t + " 不得有 slot");
  });
  assert.equal(S.isExclusive("long hair", "short hair"), false);
  assert.equal(S.isExclusive("long hair", "very long hair"), false);
  assert.equal(S.isExclusive("medium hair", "short hair"), false);
  assert.equal(S.isExclusive("masterpiece", "best quality"), false);
  assert.equal(S.isExclusive("school uniform", "casual clothes"), false);
});

// ── 2. alias 對應 ─────────────────────────────────────────
test("2 alias 對應到同一個 canonical 值", () => {
  assert.equal(S.canonical("gray hair"), "grey hair");
  assert.equal(S.canonical("grey hair"), "grey hair");
  assert.equal(S.canonical("silver hair"), "grey hair");
  assert.equal(S.canonical("gray eyes"), "grey eyes");
  assert.equal(S.canonical("silver eyes"), "grey eyes");
  assert.equal(S.canonical("dark hair"), "black hair");
  assert.equal(S.canonical("blond hair"), "blonde hair");
  assert.equal(S.canonical("violet eyes"), "purple eyes");
  assert.equal(S.canonical("amber eyes"), "yellow eyes");
  assert.equal(S.canonical("hazel eyes"), "yellow eyes");
});

test("2b aliasesOf 回傳同一標準詞的其他寫法，且不含輸入本身", () => {
  assert.deepEqual(Array.from(S.aliasesOf("grey hair")).sort(), ["gray hair", "silver hair"]);
  assert.deepEqual(Array.from(S.aliasesOf("gray hair")).sort(), ["grey hair", "silver hair"]);
  assert.deepEqual(Array.from(S.aliasesOf("blue eyes")), ["light blue eyes"]);
  assert.deepEqual(Array.from(S.aliasesOf("unknown tag")), []);
});

// ── 3. 同一標籤不同寫法不產生衝突 ──────────────────────────
test("3 同一 canonical 的不同寫法不互斥", () => {
  assert.equal(S.isExclusive("gray hair", "grey hair"), false);
  assert.equal(S.isExclusive("silver hair", "grey hair"), false);
  assert.equal(S.isExclusive("gray eyes", "grey eyes"), false);
  assert.equal(S.conflict("gray hair", "grey hair"), null);
  assert.equal(S.conflict("blue eyes", "blue eyes"), null);
});

// ── 4/5/6. 互斥判定 ───────────────────────────────────────
test("4 同 slot 的不同眼色互斥", () => {
  assert.equal(S.isExclusive("blue eyes", "purple eyes"), true);
  assert.equal(S.isExclusive("purple eyes", "blue eyes"), true);
  assert.equal(S.isExclusive("blue eyes", "red eyes"), true);
  const c = S.conflict("blue eyes", "purple eyes");
  assert.equal(c.slot, "eye_color");
  assert.equal(c.kind, "exclusive");
  assert.equal(c.a, "blue eyes");
  assert.equal(c.b, "purple eyes");
  assert.equal(c.label, S.slotOf("blue eyes").label);
});

test("5 同 slot 的不同髮色互斥", () => {
  assert.equal(S.isExclusive("black hair", "blonde hair"), true);
  assert.equal(S.isExclusive("blonde hair", "white hair"), true);
  assert.equal(S.conflict("black hair", "blonde hair").slot, "hair_color");
});

test("6 不同 slot 不互斥（眼色 vs 髮色）", () => {
  assert.equal(S.isExclusive("blue eyes", "black hair"), false);
  assert.equal(S.isExclusive("purple eyes", "blonde hair"), false);
  assert.equal(S.conflict("blue eyes", "black hair"), null);
});

test("6b 未知詞一律不互斥", () => {
  assert.equal(S.isExclusive("school uniform", "casual clothes"), false);
  assert.equal(S.isExclusive("blue eyes", "totally unknown"), false);
  assert.equal(S.conflict("blue eyes", "totally unknown"), null);
});

// ── 7. slot 內容與查詢 ─────────────────────────────────────
test("7 slotOf 回傳 slot／值／標籤，slotMembers 可列出成員", () => {
  const s = S.slotOf("purple eyes");
  assert.equal(s.slot, "eye_color");
  assert.equal(s.value, "purple eyes");
  assert.equal(s.canonical, "purple eyes");
  assert.equal(s.exclusive, true);
  assert.ok(S.slotMembers("eye_color").indexOf("purple eyes") >= 0);
  assert.ok(S.slotMembers("hair_color").indexOf("black hair") >= 0);
  assert.deepEqual(Array.from(S.slotMembers("nope")), []);
});

// ── 8. 來源權限 ───────────────────────────────────────────
test("8 canResolveConflict：來源決定能不能提出替換候選", () => {
  assert.equal(S.canResolveConflict("purple eyes", "user-confirmed"), true);
  assert.equal(S.canResolveConflict("purple eyes", "lora-trigger"), true);
  assert.equal(S.canResolveConflict("purple eyes", "author-word"), true);
  assert.equal(S.canResolveConflict("purple eyes", "reverse-tag"), false);
  assert.equal(S.canResolveConflict("purple eyes", "freetext"), false);
  assert.equal(S.canResolveConflict("purple eyes", "unknown-source"), false);
  assert.equal(S.canResolveConflict("school uniform", "author-word"), false,
    "沒有明確 slot 的詞不得參與替換");
});

test("8b 來源可信度排序：使用者確認 > LoRA 觸發詞 > 作者詞", () => {
  const u = S.sourcePolicy("user-confirmed");
  const l = S.sourcePolicy("lora-trigger");
  const a = S.sourcePolicy("author-word");
  const w = S.sourcePolicy("reverse-tag");
  assert.ok(u.rank > l.rank && l.rank > a.rank && a.rank > w.rank);
  assert.equal(u.canAutoApply, true);
  assert.equal(l.canAutoApply, false);
  assert.equal(a.canAutoApply, false);
  assert.equal(S.sourcePolicy("nope"), null);
});

test("8c sourcePolicy 回傳的物件不可修改（凍結）", () => {
  const p = S.sourcePolicy("author-word");
  assert.ok(Object.isFrozen(p), "來源權限物件必須是凍結的");
  assert.throws(() => { p.rank = 99; }, TypeError, "凍結物件在 strict mode 下賦值必須拋錯");
  assert.throws(() => { p.canProposeReplace = false; }, TypeError);
  assert.throws(() => { p.canAutoApply = true; }, TypeError);
  assert.equal(S.sourcePolicy("author-word").rank, 1, "修改不得影響後續查詢");
  assert.equal(S.sourcePolicy("author-word").canProposeReplace, true);
});

test("8d 修改 sourcePolicy 回傳值不得改變 canResolveConflict 的判斷", () => {
  const rev = S.sourcePolicy("reverse-tag");
  assert.equal(S.canResolveConflict("purple eyes", "reverse-tag"), false);
  assert.throws(() => { rev.canProposeReplace = true; }, TypeError);
  assert.equal(S.canResolveConflict("purple eyes", "reverse-tag"), false,
    "外部不得改掉來源權限");
  const uc = S.sourcePolicy("user-confirmed");
  assert.throws(() => { uc.canAutoApply = false; }, TypeError);
  assert.equal(S.canResolveConflict("purple eyes", "user-confirmed"), true);
  assert.equal(S.sourcePolicy("user-confirmed").canAutoApply, true, "既有權限不得變動");
});

test("8e 來源權限與可信度排序完全不變", () => {
  const expected = {
    "user-confirmed": { rank: 3, canProposeReplace: true,  canAutoApply: true },
    "lora-trigger":   { rank: 2, canProposeReplace: true,  canAutoApply: false },
    "author-word":    { rank: 1, canProposeReplace: true,  canAutoApply: false },
    "reverse-tag":    { rank: 0, canProposeReplace: false, canAutoApply: false },
    "freetext":       { rank: 0, canProposeReplace: false, canAutoApply: false }
  };
  Object.keys(expected).forEach(k => {
    const p = S.sourcePolicy(k);
    assert.ok(p, k + " 必須存在");
    assert.deepEqual({
      rank: p.rank, canProposeReplace: p.canProposeReplace, canAutoApply: p.canAutoApply
    }, expected[k], k + " 的權限不得改變");
  });
  assert.deepEqual(Array.from(S.sources).map(s => s.id),
    ["user-confirmed", "lora-trigger", "author-word", "reverse-tag", "freetext"],
    "來源清單順序不得改變");
});

// ── 9. 輸入處理 ───────────────────────────────────────────
test("9 重複值與空值處理正確", () => {
  assert.equal(S.slotOf("blue eyes").slot, S.slotOf("blue eyes").slot);
  assert.deepEqual(Array.from(S.aliasesOf("blue eyes")), ["light blue eyes"]);
  assert.equal(S.conflict(null, "blue eyes"), null);
  assert.equal(S.conflict("blue eyes", undefined), null);
  assert.equal(S.canonical("   "), null);
});

test("10 不修改輸入物件", () => {
  const tagObj = { t: "Blue_Eyes", extra: ["x"] };
  const before = JSON.stringify(tagObj);
  S.canonical(tagObj.t);
  S.slotOf(tagObj.t);
  S.aliasesOf(tagObj.t);
  S.isExclusive(tagObj.t, "purple eyes");
  S.conflict(tagObj.t, "purple eyes");
  S.canResolveConflict(tagObj.t, "author-word");
  assert.equal(JSON.stringify(tagObj), before, "輸入物件不得被改動");
  const frozen = Object.freeze({ t: "blue eyes" });
  assert.equal(S.canonical(frozen.t), "blue eyes");
});

// ── 11. 執行環境與副作用 ──────────────────────────────────
test("11 API 在 Node 測試環境可用（不依賴瀏覽器）", () => {
  assert.equal(typeof S.version(), "string");
  assert.ok(S.version().length > 0);
  assert.equal(typeof S.normalize, "function");
  assert.equal(typeof S.canonical, "function");
  assert.equal(typeof S.slotOf, "function");
  assert.equal(typeof S.aliasesOf, "function");
  assert.equal(typeof S.isExclusive, "function");
  assert.equal(typeof S.canResolveConflict, "function");
  assert.ok(Object.isFrozen(S), "對外 API 應為凍結物件");
});

test("11b 語意模組不得碰 DOM／localStorage／網路", () => {
  assert.ok(!/localStorage\s*[.[]/.test(src), "不得使用 localStorage");
  assert.ok(!/\bdocument\s*[.[]/.test(src), "不得使用 document");
  assert.ok(!/\bfetch\s*\(/.test(src), "不得發網路請求");
  assert.ok(!/XMLHttpRequest/.test(src), "不得使用 XMLHttpRequest");
});

test("11c 語意版本可被讀取且穩定", () => {
  assert.equal(S.version(), S.version());
  assert.equal(S.VERSION, S.version());
});

// ── 12. 與既有 TagCategories 並存 ─────────────────────────
test("12 與 TagCategories 並存：既有分類行為完全不變", () => {
  const TC = ctx.TagCategories;
  assert.ok(TC && typeof TC.of === "function", "TagCategories 必須仍可用");
  assert.equal(TC.of("blue eyes"), "character");
  assert.equal(TC.of("purple eyes"), "character");
  assert.equal(TC.of("school uniform"), "clothing");
  assert.equal(TC.of("not a tag at all"), "other");
  assert.equal(TC.has("blue eyes"), true);
  assert.equal(TC.has("not a tag at all"), false);
  // 語意模組不影響分類表：同一個詞可以同時有分類與 slot。
  assert.equal(TC.of("blue eyes"), "character");
  assert.equal(S.slotOf("blue eyes").slot, "eye_color");
  assert.equal(S.slotOf("school uniform"), null);
});

test("12b 語意模組與分類表互相獨立：分類不同不代表互斥", () => {
  // 兩者都在 character 分類，但不同 slot → 不互斥。
  assert.equal(ctx.TagCategories.of("blue eyes"), "character");
  assert.equal(ctx.TagCategories.of("black hair"), "character");
  assert.equal(S.isExclusive("blue eyes", "black hair"), false);
  // 同 slot 就互斥，不管分類怎麼變。
  assert.equal(S.isExclusive("blue eyes", "purple eyes"), true);
});

console.log("\n" + passed + " tag semantics tests passed");
