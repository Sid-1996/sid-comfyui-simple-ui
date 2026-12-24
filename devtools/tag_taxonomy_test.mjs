// tag_taxonomy_test.mjs — 標籤分類體系一致性測試
// 純資料測試：不開瀏覽器、不連服務、不碰 GPU、不碰使用者資料。
// 執行：node devtools/tag_taxonomy_test.mjs
//
// 驗收範圍：
//   1. 粗分類 id 不得新增（消費端 app.js 有硬編碼清單 CA_CATS / RV_MODE_CATS）
//   2. tag_categories.js 的 MAP 值必須是合法粗分類 id
//   3. tags.js CATS 內每個標籤都必須在 MAP 收錄（不得掉進未定義的 other）
//   4. CATS 標籤的粗分類必須落在「UI 可見分類 → 允許粗分類集合」內
//   5. 例外清單每一筆都要真的存在，且值與宣告一致（避免例外表腐爛）
//   6. CATS 的中文名不得再用英文佔位
//   7. 成人向 UI 分類不得外流到 style／非成人粗分類
//   8. other 桶保留項不得殘留明顯成人／身體／表情／服裝／姿勢詞
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");

// ── 載入 tag_categories.js ───────────────────────────────
const tcSrc = read("tag_categories.js");
function objectLiteral(src, marker) {
  const i = src.indexOf(marker);
  assert.ok(i >= 0, "找不到 " + marker);
  const j = src.indexOf("{", i);
  let depth = 0, inStr = false, esc = false;
  for (let k = j; k < src.length; k++) {
    const ch = src[k];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return src.slice(j, k + 1); }
  }
  throw new Error("字面值不平衡：" + marker);
}
const MAP = eval("(" + objectLiteral(tcSrc, "const MAP = Object.freeze(") + ")");
const CATEGORIES = eval("(" + objectLiteral(tcSrc, "const CATEGORIES = Object.freeze(") + ")");
const win = {};
new Function("window", tcSrc)(win);
const TC = win.TagCategories;

// ── 載入 tags.js 的 CATS ─────────────────────────────────
const tagsSrc = read("tags.js");
function catsLiteral(src) {
  const i = src.indexOf("const CATS = [");
  const j = src.indexOf("[", i);
  let depth = 0, inStr = false, esc = false;
  for (let k = j; k < src.length; k++) {
    const ch = src[k];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === "[") depth++;
    else if (ch === "]") { depth--; if (depth === 0) return src.slice(j, k + 1); }
  }
  throw new Error("CATS 字面值不平衡");
}
const CATS = eval(catsLiteral(tagsSrc));
const ENTRIES = [];
for (const [cat, blob] of CATS)
  for (const p of String(blob).split("|")) {
    if (!p) continue;
    const i = p.indexOf(":");
    ENTRIES.push({ cat, en: i < 0 ? p : p.slice(0, i), zh: i < 0 ? "" : p.slice(i + 1) });
  }

const norm = v => String(v || "").toLowerCase().replace(/[_\s]+/g, " ").trim();
const bucket = tag => MAP[norm(tag)] || "other";

// ── 對照表：UI 可見分類 → 允許的粗分類集合 ───────────────
const ALLOWED = {
  "常用":        ["style", "character", "background", "composition", "body", "pose", "expression", "clothing"],
  "人物":        ["character", "body"],
  "頭髮":        ["character", "clothing"],
  "臉&表情":     ["expression", "character", "body"],
  "服裝":        ["clothing", "body"],
  "配件":        ["clothing", "character", "body", "other"],
  "動作":        ["pose", "composition", "expression"],
  "構圖&光影":   ["composition", "style", "background"],
  "場景":        ["background", "composition", "style", "adult"],
  "風格":        ["style"],
  "成人向":      ["adult", "body", "clothing"],
  "成人·身體服裝": ["adult", "body", "clothing"],
  "成人·動作":   ["adult", "pose", "body"],
  "成人·R18":    ["adult", "body", "clothing"],
};

// ── 例外清單（附理由）──────────────────────────────────
const EXCEPTIONS = [
  { cat: "配件", en: "holding bottle", map: "pose",
    why: "配件分類裡的『拿著瓶子』是動作性標籤，粗分類只能是姿勢動作" },
  { cat: "場景", en: "detached collar", map: "clothing",
    why: "『分離領』本質是服裝配件，被收在場景分類是 UI 分類本身的歸屬問題" },
  { cat: "成人·R18", en: "ganguro", map: "character",
    why: "角色造型風格，不是成人內容；列為例外避免為了對齊而硬塞進 adult" },
  { cat: "成人·R18", en: "asian", map: "character",
    why: "角色特徵，不是成人內容" },
  { cat: "成人·R18", en: "virgin", map: "character",
    why: "角色設定，不是成人內容" },
];

// ── other 桶保留項的關鍵字防護（回歸用）──────────────
const LEAK_KEYWORDS = {
  adult: ["nude", "naked", "pussy", "penis", "fellatio", "anal", "masturbat", "cum", "ejaculat",
          "nipple", "boobs", "tits", "hentai", "porn", "rape", "bdsm", "bondage", "paizuri"],
  expression: ["smile", "blush", "expressions", "crying", "pouting", "tears"],
  body: ["collarbone", "navel", "thigh", "freckles", "tattoo"],
  clothing: ["apron", "serafuku", "leotard", "pantyhose", "swimsuit", "hoodie"],
  pose: ["holding ", "sitting", "standing", "kneeling"],
};

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { failed++; console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

const KNOWN_CATEGORY_IDS = ["character", "clothing", "body", "pose", "expression",
  "composition", "background", "style", "adult", "other"];

test("1 粗分類 id 集合固定，未新增（消費端有硬編碼清單）", () => {
  assert.deepEqual(Object.keys(CATEGORIES).sort(), [...KNOWN_CATEGORY_IDS].sort(),
    "CATEGORIES 的 key 集合與既定 10 個 id 不一致");
});

test("2 MAP 每個值都是合法粗分類 id", () => {
  const bad = Object.keys(MAP).filter(k => !KNOWN_CATEGORY_IDS.includes(MAP[k]));
  assert.deepEqual(bad, [], "MAP 有非法分類值：" + bad.slice(0, 10).join(", "));
});

test("3 CATS 每個標籤都在 MAP 收錄（不得掉進未定義 other）", () => {
  const missing = ENTRIES.filter(e => !(norm(e.en) in MAP));
  assert.deepEqual(missing.map(m => m.en), [], "有標籤沒被分類表收錄");
});

test("4 CATS 標籤的粗分類落在 UI 分類允許集合內", () => {
  const exKey = new Set(EXCEPTIONS.map(e => e.cat + "|" + norm(e.en)));
  const bad = [];
  for (const e of ENTRIES) {
    if (exKey.has(e.cat + "|" + norm(e.en))) continue;
    const m = bucket(e.en);
    const allow = ALLOWED[e.cat];
    assert.ok(allow, "UI 分類「" + e.cat + "」沒有定義允許集合");
    if (!allow.includes(m)) bad.push(e.cat + " / " + e.en + " -> " + m);
  }
  assert.deepEqual(bad, [], "粗分類與 UI 分類不一致：" + bad.slice(0, 12).join(" ; "));
});

test("5 例外清單每一筆都存在且值一致（例外表不得腐爛）", () => {
  for (const ex of EXCEPTIONS) {
    const hit = ENTRIES.find(e => e.cat === ex.cat && norm(e.en) === norm(ex.en));
    assert.ok(hit, "例外清單的標籤不存在：" + ex.cat + " / " + ex.en);
    assert.equal(bucket(ex.en), ex.map, "例外標籤的值已改變：" + ex.en);
    assert.ok(ex.why && ex.why.length > 5, "例外缺少理由：" + ex.en);
  }
});

test("6 CATS 的中文名不得再用英文佔位", () => {
  const bad = ENTRIES.filter(e => !e.zh || e.zh === e.en || /^[\x20-\x7e]+$/.test(e.zh))
    .map(e => e.cat + " / " + e.en);
  assert.deepEqual(bad, [], "仍有英文佔位中文名：" + bad.join(", "));
});

test("7 成人向 UI 分類不外流到 style／場景／構圖；pose 僅限成人·動作", () => {
  const exKey = new Set(EXCEPTIONS.map(e => e.cat + "|" + norm(e.en)));
  const adultCats = CATS.map(c => c[0]).filter(c => /^成人/.test(c));
  const bad = [];
  for (const e of ENTRIES) {
    if (!adultCats.includes(e.cat)) continue;
    if (exKey.has(e.cat + "|" + norm(e.en))) continue;
    const m = bucket(e.en);
    if (m === "style" || m === "background" || m === "composition") bad.push(e.cat + " / " + e.en + " -> " + m);
    if (m === "pose" && e.cat !== "成人·動作") bad.push(e.cat + " / " + e.en + " -> " + m);
    if (m === "character" && !e.cat.startsWith("成人")) bad.push(e.cat + " / " + e.en + " -> " + m);
  }
  assert.deepEqual(bad, [], "成人標籤外流到非成人粗分類：" + bad.join(", "));
});

test("8 other 桶不得殘留明顯成人／身體／表情／服裝／姿勢詞", () => {
  const others = Object.keys(MAP).filter(k => MAP[k] === "other");
  const leaks = [];
  for (const [cat, words] of Object.entries(LEAK_KEYWORDS)) {
    for (const k of others) {
      const low = k.toLowerCase();
      for (const w of words) {
        const re = new RegExp("(^|\\W)" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|\\W)");
        if (re.test(low)) leaks.push(cat + ": " + k);
      }
    }
  }
  assert.deepEqual(leaks, [], "other 桶疑似仍有可分類標籤：" + leaks.slice(0, 15).join(", "));
});

test("9 粗分類數量健全：各桶非空，other 已收斂", () => {
  const cnt = {};
  for (const k of Object.keys(MAP)) cnt[MAP[k]] = (cnt[MAP[k]] || 0) + 1;
  for (const id of KNOWN_CATEGORY_IDS) assert.ok(cnt[id] > 0, "分類 " + id + " 是空的");
  assert.ok(cnt.other < 2554, "other 沒有下降（" + cnt.other + "）");
});

test("10 語意層版本未變（避免未套用的換角預覽一次失效）", () => {
  const semSrc = read("tag_semantics.js");
  const w = {};
  new Function("window", semSrc)(w);
  assert.ok(w.TagSemantics, "tag_semantics.js 載入失敗");
  assert.equal(w.TagSemantics.version(), "tag-semantics/1",
    "tag_semantics.js 的 VERSION 被改動，換角預覽 fingerprint 會失效");
});

test("11 TagCategories.of() 對 CATS 標籤回傳與 MAP 一致的值", () => {
  for (const e of ENTRIES) {
    assert.equal(TC.of(e.en), bucket(e.en),
      "of() 與 MAP 不一致：" + e.en);
  }
});

console.log("\n=== tag_taxonomy_test: PASS " + passed + " / FAIL " + failed + " ===");
if (failed) process.exit(1);
