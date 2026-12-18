// conflict_detect_test.mjs — 第一階段「衝突偵測」單元測試
// 純資料層：不開瀏覽器、不連服務、不碰 localStorage／GPU／正式歷史。
// 執行：node devtools/conflict_detect_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = {};
ctx.window = ctx;
["prompt_core.js", "tag_categories.js", "tag_semantics.js"].forEach(function (f) {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx);
});
const P = ctx.PromptComposer;
const S = ctx.TagSemantics;
const TC = ctx.TagCategories;
const Dict = { tr: function (s) { return String(s); }, leftover: function () { return []; } };

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

let seq = 0;
function tag(text, weight) {
  seq++;
  return { id: "t" + seq, kind: "tag", owner: "user", origin: "tag-db", text: text,
    weight: weight == null ? 1 : weight, order: seq, lora: null, disabled: false,
    raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null };
}
function trig(text, lora) {
  seq++;
  return { id: "l" + seq, kind: "lora-trigger", owner: "user", origin: "manual", text: text,
    weight: null, order: seq, lora: lora || "", disabled: false,
    raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null };
}
function compose(positive) {
  return P.compose({ v: 2, qualityTags: false, negativeRaw: "", positive: positive });
}

// ── ① 兩種眼色同時出現 ────────────────────────────────────
test("① 兩種眼色同時出現 → 硬衝突（eye_color）", function () {
  const res = compose([tag("purple eyes"), tag("blue eyes")]);
  const c = res.conflicts.filter(function (x) { return x.kind === "exclusive_slot"; });
  assert.equal(c.length, 1);
  assert.equal(c[0].level, "hard");
  assert.equal(c[0].slot, "eye_color");
  assert.deepEqual(Array.from(c[0].tags).sort(), ["blue eyes", "purple eyes"]);
  assert.equal(c[0].sides.length, 2);
  assert.ok(c[0].why.indexOf("眼睛顏色") >= 0, "白話說明要提到眼睛顏色");
  // 既有組裝結果完全不變
  assert.equal(res.pos, "purple eyes, blue eyes");
  assert.equal(res.neg, "");
});

// ── ② 髮色與髮長並存（不同屬性，不算衝突）──────────────────
test("② blonde hair + long hair：長度與髮色並存不算衝突", function () {
  const res = compose([tag("blonde hair"), tag("long hair")]);
  assert.deepEqual(Array.from(res.conflicts), [], "不同屬性不應產生任何衝突");
  assert.equal(res.pos, "blonde hair, long hair");
  // 但同樣是髮色的兩種值就是硬衝突
  const two = compose([tag("blonde hair"), tag("black hair")]);
  const c = two.conflicts.filter(function (x) { return x.kind === "exclusive_slot"; });
  assert.equal(c.length, 1);
  assert.equal(c[0].slot, "hair_color");
});

// ── ③ 1girl + 1boy ───────────────────────────────────────
test("③ 1girl 與 1boy 同時出現 → 硬衝突（角色人數）", function () {
  const res = compose([tag("1girl"), tag("1boy")]);
  const c = res.conflicts.filter(function (x) { return x.kind === "flag_exclusive"; });
  assert.equal(c.length, 1);
  assert.equal(c[0].group, "character_count");
  assert.equal(c[0].level, "hard");
  assert.deepEqual(Array.from(c[0].tags).sort(), ["1boy", "1girl"]);
  assert.equal(res.pos, "1girl, 1boy", "既有組裝結果不變");
  // solo 與 1girl 可以共存，不算衝突
  const ok = compose([tag("solo"), tag("1girl")]);
  assert.deepEqual(Array.from(ok.conflicts), []);
});

// ── ④ censored + uncensored ───────────────────────────────
test("④ censored 與 uncensored 同時出現 → 硬衝突（內容分級）", function () {
  const res = compose([tag("censored"), tag("uncensored")]);
  const c = res.conflicts.filter(function (x) { return x.kind === "flag_exclusive"; });
  assert.equal(c.length, 1);
  assert.equal(c[0].group, "nsfw");
  assert.equal(c[0].level, "hard");
  assert.equal(res.pos, "censored, uncensored");
});

// ── ⑤ 服裝同槽多件（軟互斥）──────────────────────────────
test("⑤ 同一服裝槽多件 → 軟互斥提醒（不阻擋、可疊穿不誤報）", function () {
  const res = compose([tag("school uniform"), tag("black serafuku"), tag("pleated skirt"), tag("black skirt")]);
  const c = res.conflicts.filter(function (x) { return x.kind === "apparel_slot"; });
  assert.equal(c.length, 2, "整套服裝與下身各一處");
  const set = c.filter(function (x) { return x.slot === "apparel_outfit_set"; })[0];
  assert.equal(set.level, "soft", "服裝是軟互斥，不是硬衝突");
  assert.deepEqual(Array.from(set.tags).sort(), ["black serafuku", "school uniform"]);
  const bottom = c.filter(function (x) { return x.slot === "apparel_bottom"; })[0];
  assert.deepEqual(Array.from(bottom.tags).sort(), ["black skirt", "pleated skirt"]);
  // 疊穿（外套＋上衣＋襪子）不該被誤報
  const layers = compose([tag("white shirt"), tag("jacket"), tag("thighhighs"), tag("shoes")]);
  assert.deepEqual(Array.from(layers.conflicts), [], "可疊穿的部位不應互相衝突");
  // 同一件衣服的不同描述只算小提醒
  const variant = compose([tag("dress"), tag("white dress")]);
  const info = variant.conflicts.filter(function (x) { return x.kind === "apparel_slot"; })[0];
  assert.equal(info.level, "info");
});

// ── ⑥ 角色設定混用（兩來源各一套）────────────────────────
test("⑥ 兩來源各帶一套角色設定 → 角色設定混用", function () {
  const res = compose([
    tag("long hair"), tag("school uniform"),
    trig("short hair", "Amora.safetensors"), trig("kimono", "Amora.safetensors")
  ]);
  const mix = res.conflicts.filter(function (x) { return x.kind === "character_settings_mix"; });
  assert.ok(mix.length >= 1, "必須點名角色設定混用");
  const kinds = Array.from(mix[0].kinds).map(function (k) { return k.kind; }).sort();
  assert.deepEqual(kinds, ["hair_length", "outfit"], "要指出重複的是哪些屬性");
  assert.ok(mix[0].why.indexOf("角色設定") >= 0);
  const srcs = new Set(mix[0].sides.map(function (s) { return s.source; }));
  assert.equal(srcs.size, 2, "兩造要分得出來自哪個來源");
  // 同一個詞兩邊都有不算混用（compose 會去重）
  const same = compose([tag("long hair"), trig("long hair", "Amora.safetensors")]);
  assert.deepEqual(Array.from(same.conflicts), [], "同一個詞不會打架");
});

// ── ⑦ LoRA 觸發詞分類標示 ───────────────────────────────
test("⑦ LoRA 觸發詞可標出所屬分類與語意屬性", function () {
  assert.equal(TC.of("dress"), "clothing");
  assert.equal(TC.of("blonde hair"), "character");
  assert.equal(S.attributeKindOf("dress").kind, "outfit");
  assert.equal(S.attributeKindOf("blonde hair").kind, "hair_color");
  assert.equal(S.attributeKindOf("purple eyes").kind, "eye_color");
  assert.equal(S.attributeKindOf("hair ornament").kind, "accessory");
  assert.equal(S.attributeKindOf("long hair").kind, "hair_length");
  assert.equal(S.attributeKindOf("twintails").kind, "hair_style");
  assert.equal(S.attributeKindOf("some random phrase"), null);
  // 觸發詞造成的衝突要標得出來源是 LoRA
  const res = compose([tag("black hair"), trig("blonde hair", "Amora.safetensors")]);
  const c = res.conflicts.filter(function (x) { return x.kind === "exclusive_slot"; })[0];
  const sides = c.sides.map(function (s) { return s.source; });
  assert.ok(sides.indexOf("sel") >= 0, "自己選的標籤要有來源");
  assert.ok(sides.indexOf("lora:Amora.safetensors") >= 0, "LoRA 觸發詞要有來源");
  assert.ok(c.sides.some(function (s) { return s.sourceLabel.indexOf("Amora") >= 0; }));
});

// ── ⑧ 乾淨樣本零誤報（取自正式歷史的真實提示詞）──────────
const CLEAN_SAMPLES = [
  ["masterpiece", "best quality", "amazing quality", "fox girl", "ahoge", "pout", "white thighhighs",
    "peace sign", "nude", "small breasts", "navel", "shiny skin", "glossy skin", "cinematic lighting",
    "dramatic rim lighting", "sparkles", "pink and red pop art background", "white and red striped pattern",
    "star effects"],
  ["masterpiece", "best quality", "amazing quality", "fox girl", "ahoge", "white thighhighs", "peace sign",
    "small breasts", "crying", "white shirt", "wet clothes", "day", "loli", "shiny skin", "glossy skin",
    "cinematic lighting", "dramatic rim lighting", "sparkles", "white and red striped pattern", "star effects"],
  ["masterpiece", "best quality", "amazing quality", "usada pekora", "petite", "black thighhighs",
    "knees up", "blurry background", "soft glow", "soft volumetric lighting", "on bed",
    "semi-realistic anime", "subsurface scattering", "glossy highlights", "wet shiny skin",
    "wet reflective skin", "censored", "ahegao", "nsfw", "nude", "sweat"]
];

test("⑧ 正式歷史的乾淨樣本零誤報", function () {
  CLEAN_SAMPLES.forEach(function (tokens) {
    const res = compose(tokens.map(function (t) { return tag(t); }));
    assert.deepEqual(Array.from(res.conflicts), [],
      "乾淨樣本不得有任何衝突：" + tokens.join(", "));
  });
});

// ── 既有組裝結果完全不變 ─────────────────────────────────
test("既有組裝結果完全不變：conflicts 純新增，正負面文字與順序照舊", function () {
  const positive = [tag("purple eyes"), tag("blue eyes"), tag("school uniform"), tag("black serafuku")];
  const res = P.compose({ v: 2, qualityTags: true, negativeRaw: "worst_quality, (low quality:1.25)", positive: positive });
  assert.equal(res.pos, "purple eyes, blue eyes, school uniform, black serafuku", "品質詞由 derivePromptModel 產生，compose 不會自己加");
  assert.equal(res.neg, "worst_quality, (low quality:1.25)");
  assert.equal(res.entries.length, positive.length);
  assert.equal(res.effective.length, 4);
  assert.ok(Array.isArray(res.conflicts) && res.conflicts.length > 0, "衝突要照常回報");
  assert.equal(res.posHash, P.compose({ v: 2, qualityTags: true, negativeRaw: "worst_quality, (low quality:1.25)", positive: positive }).posHash);
  // 偵測不得改動輸入的 entry 物件
  const before = JSON.stringify(positive);
  P.detectConflicts(positive, { semantics: S, categories: TC });
  assert.equal(JSON.stringify(positive), before, "輸入不得被改動");
});

test("語意資料表不得影響既有 slot／互斥／版本", function () {
  assert.equal(S.slotOf("long hair"), null, "不得新增硬互斥 slot");
  assert.equal(S.slotOf("school uniform"), null);
  assert.equal(S.isExclusive("long hair", "short hair"), false);
  assert.equal(S.isExclusive("purple eyes", "blue eyes"), true, "既有眼色互斥不變");
  assert.equal(S.canonical("gray hair"), "grey hair", "既有別名不變");
  assert.equal(S.version(), S.VERSION);
  assert.deepEqual(Array.from(S.slots).map(function (x) { return x.id; }), ["eye_color", "hair_color"],
    "既有 slot 清單不得改變");
  assert.deepEqual(Array.from(S.sources).map(function (x) { return x.id; }),
    ["user-confirmed", "lora-trigger", "author-word", "reverse-tag", "freetext"],
    "既有來源權限清單不得改變");
  // 服裝軟互斥槽：每個詞只歸一個槽
  const seen = new Map();
  S.apparelSlots().forEach(function (slot) {
    assert.ok(slot.id && slot.label, "每個服裝槽都要有名稱");
    assert.ok(!seen.has(slot.id));
    seen.set(slot.id, true);
  });
  assert.equal(S.apparelSlotOf("school uniform").slot, "outfit_set");
  assert.equal(S.apparelSlotOf("school uniform").level, "set");
  assert.equal(S.apparelSlotOf("white shirt").slot, "top");
  assert.equal(S.apparelSlotOf("not a tag at all"), null);
  // 分類群組
  assert.equal(S.categoryGroupOf("character"), "character_settings");
  assert.equal(S.categoryGroupOf("clothing"), "character_settings");
  assert.equal(S.categoryGroupOf("background"), "scene");
  assert.equal(S.categoryGroupOf("unknown category"), "other");
});

// ── app.js 呈現層的靜態契約 ───────────────────────────────
test("app.js：生成前呈現衝突（只提示不阻擋）、LoRA 清單標示觸發詞分類", function () {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.ok(app.indexOf("conflicts: composed.result.conflicts || []") >= 0, "快照要帶著衝突清單");
  assert.ok(app.indexOf("function showConflictNotice(") >= 0, "要有呈現衝突的函式");
  assert.ok(app.indexOf("showConflictNotice(snap.conflicts)") >= 0, "生成前要呈現衝突");
  assert.ok(app.indexOf("function triggerCategory(") >= 0, "LoRA 清單要標示觸發詞分類");
  assert.ok(app.indexOf("觸發詞帶入：") >= 0, "LoRA 清單要寫出觸發詞帶了什麼進來");
  assert.ok(app.indexOf("triggerCategoryTag(t)") >= 0, "觸發詞晶片要標出分類");
  const gen = app.slice(app.indexOf("async function generate()"), app.indexOf("async function waitFor(pid)"));
  assert.ok(gen.indexOf("showConflictNotice(") >= 0, "生成流程要呼叫提示函式");
  assert.ok(gen.indexOf("confirm(") < 0, "不得用 confirm 擋生成");
  const atNotice = gen.indexOf("showConflictNotice(");
  const atPrompt = gen.indexOf('api("/prompt"');
  assert.ok(atNotice >= 0 && atPrompt >= 0 && atNotice < atPrompt, "提示要在送出之前出現");
  assert.ok(gen.indexOf("PromptComposer.compose(") < 0, "生成流程不得再組裝一次提示詞");
});

console.log("\n" + passed + " conflict detect tests passed");