// conflict_notice_test.mjs — 生成前衝突提示卡片（呈現層 + 誤報修正）
// 純資料層測試：不開瀏覽器、不連服務、不碰 localStorage／GPU／正式歷史。
// 執行：node devtools/conflict_notice_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = {};
ctx.window = ctx;
["prompt_core.js", "tag_categories.js", "tag_semantics.js", "conflict_notice.js"].forEach(function (f) {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx);
});
const P = ctx.PromptComposer;
const S = ctx.TagSemantics;
const TC = ctx.TagCategories;
const CN = ctx.ConflictNotice;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

let seq = 0;
function tag(text) {
  seq++;
  return { id: "t" + seq, kind: "tag", owner: "user", origin: "tag-db", text: text,
    weight: 1, order: seq, lora: null, disabled: false,
    raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null };
}
function trig(text, lora) {
  seq++;
  return { id: "l" + seq, kind: "lora-trigger", owner: "user", origin: "manual", text: text,
    weight: null, order: seq, lora: lora || "Amora.safetensors", disabled: false,
    raw: null, translated: [], untranslated: [], fragments: [], adoptionId: null };
}
function compose(list) {
  return P.compose({ v: 2, qualityTags: false, negativeRaw: "", positive: list });
}
function countOf(hay, needle) {
  if (!needle) return 0;
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) >= 0) { n++; i += needle.length; }
  return n;
}

// 真實案例（作者畫面那一組）：自己選的標籤 + Amora LoRA 觸發詞
const USER_TAGS = ["purple eyes", "black hair", "thigh strap", "jewelry"];
const LORA_TAGS = ["cleavage", "black dress", "flower", "bare shoulders", "detached sleeves",
  "high heels", "thigh strap", "jewelry", "gloves", "hair ornament", "no panties", "purple rose",
  "black gloves", "long sleeves", "purple dress", "choker", "blue eyes"];
function mockEntries() {
  const list = USER_TAGS.map(tag);
  LORA_TAGS.forEach(function (t) { list.push(trig(t, "Amora.safetensors")); });
  return list;
}

// ── ① 資料層：既有欄位不得破壞 ──────────────────────────
test("① 衝突物件仍帶既有欄位（tags／sides／level／slot／group）", function () {
  const res = compose(mockEntries());
  assert.ok(res.conflicts.length > 0, "要有衝突");
  res.conflicts.forEach(function (c) {
    assert.ok(Array.isArray(c.tags), "tags 必須是陣列");
    assert.ok(Array.isArray(c.sides), "sides 必須是陣列");
    assert.ok(typeof c.level === "string", "level 必須是字串");
    assert.ok("slot" in c && "group" in c && "kind" in c, "slot／group／kind 不得消失");
    assert.ok(typeof c.why === "string" && c.why.length > 0, "why 不得為空");
  });
});

// ── ② apparel fallback：thigh strap 與 jewelry 不再同槽 ──
test("② thigh strap 與 jewelry 不再被判成同一個槽", function () {
  const a = S.apparelSlotOf("thigh strap");
  const b = S.apparelSlotOf("jewelry");
  assert.ok(a && b, "兩個詞都要有槽");
  assert.notEqual(a.slot, b.slot, "大腿帶與首飾不得同槽：" + a.slot + " vs " + b.slot);
  const res = compose(mockEntries());
  const bad = res.conflicts.filter(function (c) {
    return c.kind === "apparel_slot" && c.tags.indexOf("thigh strap") >= 0 && c.tags.indexOf("jewelry") >= 0;
  });
  assert.equal(bad.length, 0, "不得再出現「thigh strap、jewelry」同槽的提醒");
  res.conflicts.filter(function (c) { return c.kind === "apparel_slot"; }).forEach(function (c) {
    assert.ok(!(c.tags.indexOf("thigh strap") >= 0 && c.tags.indexOf("jewelry") >= 0));
  });
});

test("②b 同槽的合理提醒仍要抓到", function () {
  const sleeves = compose([tag("detached sleeves"), tag("long sleeves")]);
  const s1 = sleeves.conflicts.filter(function (c) { return c.kind === "apparel_slot"; });
  assert.equal(s1.length, 1, "detached sleeves／long sleeves 要有提醒");
  assert.deepEqual(Array.from(s1[0].tags).sort(), ["detached sleeves", "long sleeves"]);
  const dresses = compose([tag("lingerie"), tag("black dress"), tag("purple dress")]);
  const s2 = dresses.conflicts.filter(function (c) { return c.kind === "apparel_slot"; });
  assert.equal(s2.length, 1, "lingerie／black dress／purple dress 要有提醒");
  assert.equal(s2[0].tags.length, 3);
  const layers = compose([tag("white shirt"), tag("jacket"), tag("thighhighs"), tag("shoes")]);
  assert.deepEqual(Array.from(layers.conflicts), [], "可疊穿不應誤報");
});

// ── ③ character_settings_mix：只列真正互斥的屬性 ──────────
test("③ 角色設定混用只列互斥屬性，配件重複不算在內", function () {
  const res = compose(mockEntries());
  const mix = res.conflicts.filter(function (c) { return c.kind === "character_settings_mix"; });
  mix.forEach(function (c) {
    assert.ok(c.kinds.every(function (k) { return k.kind !== "accessory"; }), "配件不得算進兩套角色設定");
    assert.ok(c.why.indexOf("配件") < 0, "說明不得再提到配件");
    c.tags.forEach(function (t) { assert.ok(c.why.indexOf(t) < 0, "這一列不得重列標籤：" + t); });
  });
  // 沒有被硬衝突講清楚的互斥屬性 → 仍要點名，而且只列互斥的那一種
  const two = compose([tag("school uniform"), tag("black hair"),
    trig("kimono", "Amora.safetensors"), trig("blonde hair", "Amora.safetensors")]);
  const m2 = two.conflicts.filter(function (c) { return c.kind === "character_settings_mix"; });
  assert.equal(m2.length, 1, "整套服裝互相衝突時要有一列角色設定混用");
  const kinds = Array.from(m2[0].kinds).map(function (k) { return k.kind; });
  assert.deepEqual(kinds.sort(), ["hair_color", "outfit"], "只列真正互斥的屬性（髮色、整套服裝）：");
  assert.ok(kinds.indexOf("accessory") < 0, "配件不得算進兩套角色設定");
  assert.ok(m2[0].why.indexOf("服裝") >= 0, "說明要點名服裝");
});

test("③b 只有配件重複時，不得產生角色設定混用那一列", function () {
  const res = compose([tag("thigh strap"), trig("jewelry", "Amora.safetensors")]);
  const mix = res.conflicts.filter(function (c) { return c.kind === "character_settings_mix"; });
  assert.equal(mix.length, 0, "可並存的配件重複不算兩套角色設定");
});

// ── ④ why 只放結論句，不重複列標籤／來源 ──────────────────
test("④ why 不再重複列標籤與來源", function () {
  const res = compose(mockEntries());
  res.conflicts.forEach(function (c) {
    assert.ok(c.why.indexOf("來源：") < 0, "why 不得重複來源：" + c.why);
    (c.tags || []).forEach(function (t) {
      assert.ok(c.why.indexOf(t) < 0, "why 不得重複標籤「" + t + "」：" + c.why);
    });
  });
});

// ── ⑤ 呈現層：分級、單次出現、可摺疊 ──────────────────────
test("⑤ 呈現模型分級正確（hard／soft／info）", function () {
  const res = compose(mockEntries());
  const model = CN.buildModel(res.conflicts);
  assert.ok(model, "要有模型");
  assert.ok(model.hard.length >= 1, "要有硬衝突");
  assert.ok(model.soft.length >= 1, "要有軟提醒");
  assert.ok(model.info.length >= 1, "要有別名提醒");
  const html = CN.renderHTML(model);
  assert.ok(html.indexOf("cn-sec-hard") >= 0, "hard 區塊要存在");
  assert.ok(html.indexOf("cn-details") >= 0, "soft 要摺疊成 details");
  assert.ok(html.indexOf("還有 ") >= 0, "soft 要有展開區塊的標題");
  assert.ok(html.indexOf("小提醒") >= 0, "info 要收成一行");
  assert.equal(countOf(html, "class=\"cn-info\""), 1, "info 只有一行");
  assert.ok(html.indexOf("cn-row-hard") < html.indexOf("cn-details"), "hard 必須置頂");
  assert.ok(html.indexOf("data-cn-toggle") >= 0, "卡片要可摺疊");
  assert.ok(html.indexOf("data-cn-close") >= 0, "卡片要可關閉");
});

test("⑤b 每個標籤只出現一次、每個來源在每一列只出現一次", function () {
  const res = compose(mockEntries());
  const model = CN.buildModel(res.conflicts);
  const html = CN.renderHTML(model);
  model.rows.forEach(function (row) {
    const one = { rows: [row], hard: [], soft: [], info: [], counts: { hard: 0, soft: 0, info: 0 } };
    if (row.level === "hard") { one.hard = [row]; one.counts.hard = 1; }
    else if (row.level === "soft") { one.soft = [row]; one.counts.soft = 1; }
    else { one.info = [row]; one.counts.info = 1; }
    const rowHtml = CN.renderHTML(one);
    row.groups.forEach(function (g) {
      g.tags.forEach(function (t) {
        assert.equal(countOf(rowHtml, ">" + t + "<"), 1, "列內標籤只能出現一次：" + t);
      });
      if (g.source) assert.equal(countOf(rowHtml, ">" + g.source + "<"), 1, "列內來源只能出現一次：" + g.source);
    });
    (row.sources || []).forEach(function (src) {
      assert.equal(countOf(rowHtml, ">" + src + "<"), 1, "列內來源只能出現一次：" + src);
    });
  });
  const all = [];
  model.rows.forEach(function (row) {
    row.groups.forEach(function (g) { g.tags.forEach(function (t) { if (all.indexOf(t) < 0) all.push(t); }); });
  });
  all.forEach(function (t) {
    assert.ok(countOf(html, ">" + t + "<") <= 1, "整張卡標籤只能出現一次：" + t);
  });
  assert.equal(countOf(html, "可能不是你想要的"), 1, "同一句結論不得重複");
  assert.ok(html.indexOf("不會擋生成") >= 0, "要寫清楚只是提醒、不擋生成");
});

test("⑤c 沒有衝突時不產生卡片", function () {
  assert.equal(CN.buildModel([]), null);
  assert.equal(CN.buildModel(null), null);
  assert.equal(CN.renderHTML(null), "");
});

// ── ⑥ 靜態契約：只提示、不擋生成 ──────────────────────────
test("⑥ 只提示不擋生成（app.js 靜態契約）", function () {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.ok(app.indexOf("function showConflictNotice(") >= 0, "要有呈現衝突的函式");
  assert.ok(app.indexOf("showConflictNotice(snap.conflicts)") >= 0, "生成前要呈現衝突");
  const gen = app.slice(app.indexOf("async function generate()"), app.indexOf("async function waitFor("));
  assert.ok(gen.indexOf("showConflictNotice(") >= 0, "生成流程要呼叫提示函式");
  assert.ok(gen.indexOf("confirm(") < 0, "不得用 confirm 擋生成");
  assert.ok(gen.indexOf("alert(") < 0, "不得用 alert 擋生成");
  assert.ok(gen.indexOf("api(\"/prompt\"") > gen.indexOf("showConflictNotice("), "提示要在送出之前");
  const fn = app.slice(app.indexOf("function showConflictNotice("), app.indexOf("async function generate()"));
  assert.ok(fn.indexOf("return false") < 0 && fn.indexOf("throw") < 0, "提示函式不得中斷生成");
});

test("⑥b 卡片是獨立面板，不是 toast", function () {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(html.indexOf("id=\"conflictPanel\"") >= 0, "要有獨立面板容器");
  assert.ok(html.indexOf("conflict_notice.js") >= 0, "要載入呈現層模組");
  const css = fs.readFileSync(path.join(ROOT, "app.css"), "utf8");
  assert.ok(css.indexOf(".cn-panel") >= 0, "要有卡片樣式");
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.ok(app.indexOf("$(\"conflictPanel\")") >= 0, "app.js 要渲染到獨立面板");
});

// ── ⑦ 復原列：沒有衝突但還有可復原的動作時，卡片不得連同復原入口一起消失 ──
test("⑦ 沒有可復原的動作就不產生復原列（空清單的既有契約不變）", function () {
  assert.equal(CN.buildUndoModel({}), null);
  assert.equal(CN.buildUndoModel({ undoLabel: "" }), null);
  assert.equal(CN.buildUndoModel(null), null);
  assert.equal(CN.buildModel([]), null, "空清單的 buildModel 仍要回 null");
  assert.equal(CN.renderHTML(null), "", "沒有模型仍要回空字串");
});

test("⑦b 復原列：一顆可按的復原鈕、一顆關閉鈕，沒有內文也沒有收合鈕", function () {
  const html = CN.renderHTML(CN.buildUndoModel({ undoLabel: "復原上一步", last: "移除「purple eyes」" }));
  assert.ok(html.indexOf("目前沒有衝突了") >= 0, "要告訴使用者現在沒有衝突");
  assert.ok(html.indexOf("上一個動作：移除「purple eyes」。") >= 0, "要寫清楚剛才做了什麼");
  assert.ok(html.indexOf("不是故意的話，按「復原」就能還原") >= 0, "要告訴使用者下一步按哪裡");
  assert.equal(countOf(html, "cn-sub"), 2, "說明固定兩行：動作一行、提示一行（不靠自動斷行）");
  assert.equal(countOf(html, "data-cn-undo"), 1, "要正好一顆復原鈕");
  assert.ok(html.indexOf("data-cn-undo disabled") < 0, "復原鈕要可以按");
  assert.ok(html.indexOf(">↺ 復原上一步</button>") >= 0, "按鈕文字要跟一般卡片一致");
  assert.equal(countOf(html, "data-cn-close"), 1, "要能關閉");
  assert.ok(html.indexOf("data-cn-toggle") < 0, "沒有內文就不該有收合鈕");
  assert.ok(html.indexOf("cn-body") < 0, "復原列沒有內文");
  assert.ok(html.indexOf("cn-row") < 0, "復原列不列衝突");
});

test("⑦c 復原列：動作名稱一律轉義；同樣狀態重畫結果相同", function () {
  const state = { undoLabel: "復原上一步", last: "移除「<img src=x onerror=alert(1)>」" };
  const html = CN.renderHTML(CN.buildUndoModel(state));
  assert.ok(html.indexOf("<img") < 0, "不得把動作名稱當 HTML 吃進去");
  assert.ok(html.indexOf("&lt;img src=x onerror=alert(1)&gt;") >= 0, "要轉義成純文字");
  assert.equal(html, CN.renderHTML(CN.buildUndoModel(state)), "同樣狀態重畫要一模一樣（重畫不得閃爍）");
  assert.equal(state.last, "移除「<img src=x onerror=alert(1)>」", "不得改動輸入");
  const noLast = CN.renderHTML(CN.buildUndoModel({ undoLabel: "復原上一步" }));
  assert.ok(noLast.indexOf("上一個動作：") < 0, "沒有動作名稱就不要留下「上一個動作：」");
  assert.ok(noLast.indexOf("不是故意的話，按「復原」就能還原") >= 0, "仍要告訴使用者可以復原");
  assert.equal(countOf(noLast, "cn-sub"), 1, "沒有動作名稱時只有一行提示");
});

console.log("\n" + passed + " conflict notice tests passed");
