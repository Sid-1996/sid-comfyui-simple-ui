// smart_swap_core_test.mjs — Smart Character Swap 原型 A 純規則測試
// 不開瀏覽器、不連服務、不生圖：直接載入 tag_categories.js 與 smart_swap_core.js。
// 執行：node devtools/smart_swap_core_test.mjs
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
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "smart_swap_core.js"), "utf8"), ctx);
const S = ctx.SmartSwapCore;
const coreSrc = fs.readFileSync(path.join(ROOT, "smart_swap_core.js"), "utf8");
assert.ok(S && typeof S.planCharacterSwap === "function", "SmartSwapCore 載入失敗");
assert.ok(ctx.TagCategories && typeof ctx.TagCategories.of === "function", "TagCategories 載入失敗");
assert.ok(ctx.TagSemantics && typeof ctx.TagSemantics.slotOf === "function", "TagSemantics 載入失敗");

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}
function source(o = {}) {
  return Object.assign({
    sel: [], posText: "", negRaw: "lowres, bad anatomy",
    sourceType: "original", complete: true, characterCount: 1
  }, o);
}
function target(o = {}) {
  return Object.assign({
    name: "amora.safetensors", display: "Amora", enabled: false,
    triggerWords: ["amora", "blonde hair"], personalTriggers: ["amora"],
    authorGroups: [],
    identityAnchor: { confirmed: true, name: "Amora", traits: ["blonde hair", "purple eyes"] }
  }, o);
}
const plan = (src, tgt) => S.planCharacterSwap({ source: src, target: tgt },
  { TagCategories: ctx.TagCategories, TagSemantics: ctx.TagSemantics });
// Array.from 把 vm realm 的陣列轉成 host realm，避免 deepEqual 因 prototype 不同誤判。
const keys = p => Array.from(p.nextSel, e => S.norm(e.t));
const item = (p, t) => p.items.find(x => x.t === t);
const actions = p => p.items.map(x => x.action);
const hasKey = (p, t) => keys(p).includes(S.norm(t));

// 1. Amora 對黑髮非目標圖：不得因髮型相似判成 Amora。
test("1 Amora／黑髮非目標：髮型相似不產生身份結論，僅特徵衝突可替換", () => {
  const p = plan(source({ sel: [
    { t: "black hair" }, { t: "single hair bun" }, { t: "2b (nier:automata)" },
    { t: "sitting" }, { t: "classroom" }
  ] }), target({ authorGroups: [
    { source: "metadata", group: ["amora", "blonde hair", "single hair bun"] }
  ] }));
  assert.equal(item(p, "single hair bun").action, "keep", "相似髮型不得被當成身份替換");
  assert.ok(!/身份/.test(item(p, "single hair bun").reason), "理由不得宣稱髮型代表身份");
  assert.equal(item(p, "black hair").action, "replace");
  assert.equal(item(p, "black hair").to.t, "blonde hair");
  assert.equal(item(p, "black hair").slot, "hair_color");
  assert.equal(item(p, "2b (nier:automata)").to.t, "Amora");
  assert.ok(hasKey(p, "single hair bun") && hasKey(p, "sitting") && hasKey(p, "classroom"));
  assert.ok(p.preview.text.includes("替換：black hair → blonde hair"));
});

// 2. 黑髮與確認錨點衝突：只提出可審查候選；作者 trigger 不得猜身份。
test("2a 有使用者確認金髮錨點：提出可審查的外觀替換候選", () => {
  const p = plan(source({ sel: [{ t: "black hair" }] }), target());
  const it = item(p, "black hair");
  assert.ok(["replace", "review"].includes(it.action));
  assert.equal(it.to && it.to.t, "blonde hair");
  assert.ok(it.reason.includes("你確認"));
  assert.ok(p.preview.lines.some(l => l.includes("black hair")));
});
test("2b 只有作者 trigger 說金髮：不得 replace，也不得當成身份錨點", () => {
  const p = plan(source({ sel: [{ t: "black hair" }] }), target({
    identityAnchor: null,
    authorGroups: [{ source: "metadata", group: ["blonde hair"] }]
  }));
  assert.equal(item(p, "black hair").action, "keep");
  assert.ok(!actions(p).includes("replace"), "沒有可信錨點不可自動替換");
  assert.equal(item(p, "blonde hair").action, "review", "作者詞只能列為候選");
  assert.equal(item(p, "blonde hair").source, "metadata");
  assert.equal(p.autoApplicable, false);
  assert.ok(p.blockReasons.some(r => r.includes("身份錨點")));
});

// 3. Amora 近景：來源已支持的特徵不得無故移除。
test("3 Amora 近景：來源已支援特徵全保留、不重複加入", () => {
  const p = plan(source({ sel: [
    { t: "Amora" }, { t: "blonde hair" }, { t: "single hair bun" },
    { t: "purple eyes" }, { t: "close-up" }, { t: "smile" }
  ] }), target());
  assert.deepEqual(keys(p), ["amora", "blonde hair", "single hair bun", "purple eyes", "close-up", "smile"]);
  assert.equal(p.counts.replace, 0);
  assert.equal(p.counts.add, 0);
  assert.equal(item(p, "blonde hair").reason.includes("已支援"), true);
});

// 4. G1b 跑步全身圖：running / full body / 服裝 / 表情 / 背景全部保留。
test("4 G1b 跑步全身：動作構圖服裝表情背景保留，只換角色名", () => {
  const p = plan(source({ sel: [
    { t: "2b (nier:automata)" }, { t: "running" }, { t: "full body" },
    { t: "school uniform" }, { t: "smile" }, { t: "classroom" }
  ] }), target({ authorGroups: [
    { source: "metadata", group: ["running", "school uniform", "skirt"] }
  ] }));
  for (const t of ["running", "full body", "school uniform", "smile", "classroom"]) {
    assert.equal(item(p, t).action, "keep", t + " 應保留");
    assert.ok(hasKey(p, t), t + " 應留在結果");
  }
  assert.equal(item(p, "2b (nier:automata)").to.t, "Amora");
  assert.ok(!hasKey(p, "skirt"));
  assert.ok(p.preview.text.includes("服裝、姿勢、表情、構圖、背景與風格：保留來源。"));
});

// 5. 作者詞含制服／裙子：不得自動覆蓋來源服裝。
test("5 作者制服／裙子不覆蓋來源服裝", () => {
  const p = plan(source({ sel: [{ t: "school uniform" }, { t: "2b (nier:automata)" }] }), target({
    authorGroups: [
      { source: "civitai-trainedWords", group: ["Amora", "school uniform", "skirt"] },
      { source: "metadata", group: ["blonde hair"] }
    ]
  }));
  assert.ok(hasKey(p, "school uniform"), "來源制服必須保留");
  assert.equal(item(p, "school uniform").action, "keep");
  assert.ok(!hasKey(p, "skirt"));
  assert.equal(item(p, "skirt").action, "review");
  assert.equal(item(p, "skirt").source, "civitai-trainedWords");
  assert.ok(item(p, "skirt").reason.includes("不覆蓋來源"));
});

// 6. #pos 未知自由文字逐字保留。
test("6 #pos 未知自由文字逐字保留、不拆解", () => {
  const txt = "在樹下，something_weird   保留；未知詞 long_hair";
  const src = source({ sel: [{ t: "solo" }], posText: txt });
  const p = plan(src, target());
  assert.equal(p.nextPosText, txt);
  assert.equal(S.buildApplyView(p, { source: src }).posText, txt);
  const ft = p.items.find(x => x.side === "freetext");
  assert.equal(ft.action, "keep");
  assert.equal(ft.t, txt);
  assert.ok(!p.items.some(x => x.t === "something_weird"), "自由文字不得被拆成標籤");
});

// 7. 只有 WD14 重推資料：標示 reconstructed／inferred。
test("7 WD14 重推資料標示推測，不偽裝原始且不寫回歷史", () => {
  const p = plan(source({ sourceType: "reconstructed", sel: [
    { t: "black hair" }, { t: "2b (nier:automata)" }
  ] }), target());
  assert.equal(p.inferred, true);
  assert.ok(p.sourceLabel.includes("reconstructed"));
  assert.ok(p.preview.text.includes("WD14"));
  assert.equal(p.autoApplicable, false);
  assert.ok(!actions(p).includes("replace") && !actions(p).includes("add"));
  assert.equal(p.items.every(x => x.inferred), true);
  assert.equal(p.historyWrite, "none");
});

// 8. character_count > 1 或 unknown：阻止自動套用。
test("8 多角色或角色數不明阻止自動套用", () => {
  for (const count of [2, 3, "unknown", null, "many"]) {
    const p = plan(source({ characterCount: count, sel: [{ t: "black hair" }] }), target());
    assert.equal(p.autoApplicable, false, "count=" + count);
    assert.ok(!actions(p).includes("replace") && !actions(p).includes("add"));
    assert.ok(p.blockReasons.some(r => r.includes("角色數量")), "count=" + count);
  }
});

// 9. 缺欄／錯型別／缺少可信錨點：保守 fail closed，不拋例外。
test("9 來源缺欄或型別錯誤 fail closed", () => {
  const bad = [
    source({ sel: undefined, complete: false }),
    source({ sel: [{ t: 123 }, null, "x"], complete: true }),
    source({ sel: "not-array", complete: true }),
    { characterCount: 1 }
  ];
  bad.forEach((s, i) => {
    const p = plan(s, target());
    assert.equal(p.autoApplicable, false, "case " + i);
    assert.ok(!actions(p).includes("replace") && !actions(p).includes("add"));
  });
});
test("9b 目標 LoRA 缺乏可信身份錨點 fail closed", () => {
  for (const anchor of [null, undefined, { confirmed: false, name: "Amora" }, { confirmed: true, name: "" }]) {
    const p = plan(source({ sel: [{ t: "black hair" }, { t: "2b (nier:automata)" }] }), target({ identityAnchor: anchor }));
    assert.equal(p.autoApplicable, false);
    assert.ok(!actions(p).includes("replace") && !actions(p).includes("add"));
  }
});

// 10. Negative raw string 逐字不變，完全不參與規劃。
test("10 Negative 逐字不變且不進入任何 item", () => {
  const neg = "lowres, bad anatomy, 自訂負面詞, Amora";
  const src = source({ sel: [{ t: "solo" }], negRaw: neg });
  const p = plan(src, target());
  assert.equal(p.negativeRaw, neg);
  assert.equal(p.negativeAction, "untouched");
  assert.equal(S.buildApplyView(p, { source: src }).negativeRaw, neg);
  assert.ok(!p.items.some(x => x.source === "negative" || x.t === neg));
  assert.ok(p.preview.text.includes("Negative Prompt：完全不處理，逐字不變。"));
});

// 11. 目標 LoRA 未啟用：只說確認時啟用，規劃無副作用。
test("11 未啟用 LoRA 不在規劃階段改動 ui.loras", () => {
  const p = plan(source({ sel: [{ t: "solo" }] }), target({ enabled: false }));
  assert.equal(p.targetLora.enabledNow, false);
  assert.equal(p.targetLora.willEnableOnConfirm, true);
  assert.ok(p.preview.text.includes("確認套用時才會啟用"));
  assert.equal(p.sideEffects.uiLoras, "none");
  assert.equal(p.sideEffects.localStorage, "none");
  assert.equal(p.sideEffects.history, "none");
  assert.ok(!/localStorage\s*\./.test(coreSrc), "核心不得存取 localStorage");
  assert.ok(!/target_match|confidence/.test(coreSrc), "核心不得使用 Qwen 決策欄位");
  const on = plan(source({ sel: [{ t: "solo" }] }), target({ enabled: true }));
  assert.equal(on.targetLora.willEnableOnConfirm, false);
});

// 12. 重複標籤／底線空格正規化／順序保持。
test("12 重複標籤去重但保留原始顯示文字與來源順序", () => {
  const p = plan(source({ sel: [
    { t: "long hair", w: 0.8 }, { t: "long_hair", w: 1.2 },
    { t: "blue eyes" }, { t: "unknown weird" }
  ] }), target());
  assert.equal(S.norm("long_hair"), S.norm("long hair"));
  assert.equal(keys(p).filter(k => k === "long hair").length, 1);
  assert.equal(p.nextSel[0].t, "long hair", "保留先出現的原始寫法");
  assert.equal(p.nextSel[0].w, 0.8);
  assert.equal(item(p, "long_hair").action, "keep");
  assert.ok(item(p, "long_hair").reason.includes("重複"));
  assert.deepEqual(Array.from(keys(p).slice(0, 3)), ["long hair", "purple eyes", "unknown weird"], "順序保持");
  assert.ok(hasKey(p, "purple eyes"));
  assert.ok(p.preview.text.includes("blue eyes → purple eyes"));
});

// 13. 作者詞來源與群組邊界保持，不攤平成無來源字串清單。
test("13 作者詞來源／群組邊界逐字保留", () => {
  const groups = [
    { source: "metadata", group: ["Amora", "blonde hair"] },
    { source: "civitai-trainedWords", group: ["single hair bun, side ponytail", "school uniform"] }
  ];
  const src = source({ sel: [{ t: "solo" }] });
  const p = plan(src, target({ authorGroups: groups }));
  assert.deepEqual(JSON.parse(JSON.stringify(p.authorGroups)), groups);
  const authored = p.items.filter(x => x.side === "target-author");
  assert.ok(authored.length >= 4);
  assert.ok(authored.some(x => x.source === "metadata" && x.groupIndex === 0));
  assert.ok(authored.some(x => x.source === "civitai-trainedWords" && x.groupIndex === 1));
  const grouped = authored.find(x => x.t === "single hair bun, side ponytail");
  assert.ok(grouped, "逗號群組必須原樣保留，不得攤平");
  assert.deepEqual(Array.from(grouped.groupMembers), groups[1].group);
  assert.equal(grouped.wordIndex, 0);
  assert.ok(!p.items.some(x => x.t === "single hair bun"), "不得拆成無來源的單詞");
});

// 14. 純函式：不修改輸入，重複呼叫結果一致。
test("14 純函式：不修改輸入且結果可重現", () => {
  const input = { source: source({ sel: [{ t: "black hair" }, { t: "running" }], posText: "原始文字" }),
    target: target({ authorGroups: [{ source: "metadata", group: ["blonde hair"] }] }) };
  const snapshot = JSON.stringify(input);
  const a = S.planCharacterSwap(input, { TagCategories: ctx.TagCategories });
  const b = S.planCharacterSwap(input, { TagCategories: ctx.TagCategories });
  assert.equal(JSON.stringify(input), snapshot, "輸入不得被改動");
  assert.equal(JSON.stringify(a.nextSel), JSON.stringify(b.nextSel));
  assert.equal(a.preview.text, b.preview.text);
  assert.equal(a.nextPosText, "原始文字");
});

// ── UI 原型所需的新增能力（穩定 id／逐項選擇／pos 來源／fingerprint）──
const DEPS = { TagCategories: ctx.TagCategories, TagSemantics: ctx.TagSemantics };
const withOpts = (src, tgt, opts) => S.planCharacterSwap({ source: src, target: tgt }, DEPS, opts);

test("15 穩定 item id：相同輸入可重現且不含流水號", () => {
  const src = source({ sel: [{ t: "black hair" }, { t: "2b (nier:automata)" }], posText: "目前文字" });
  const a = S.planCharacterSwap({ source: src, target: target() }, DEPS);
  const b = S.planCharacterSwap({ source: src, target: target() }, DEPS);
  const ids = Array.from(a.items, i => i.id);
  assert.deepEqual(ids, Array.from(b.items, i => i.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => !/^it\d+$/.test(id)));
});

test("16 逐項取消 replace：來源詞保留、套用視圖一致", () => {
  const src = source({ sel: [{ t: "black hair" }, { t: "running" }] });
  const base = S.planCharacterSwap({ source: src, target: target() }, DEPS);
  const rep = base.items.find(i => i.action === "replace" && i.from && i.from.t === "black hair");
  assert.ok(rep && rep.change && rep.change.kind === "replace");
  const overrides = new Map([[rep.id, false]]);
  const next = S.planCharacterSwap({ source: src, target: target() }, DEPS, { overrides });
  assert.ok(hasKey(next, "black hair"));
  assert.ok(!hasKey(next, "blonde hair"));
  assert.deepEqual(JSON.stringify(next.nextSel),
    JSON.stringify(S.buildApplyView(base, { source: src }, { overrides }).sel));
});

test("17 逐項取消 add：該標籤不加入", () => {
  const src = source({ sel: [{ t: "solo" }] });
  const base = S.planCharacterSwap({ source: src, target: target() }, DEPS);
  const add = base.items.find(i => i.action === "add" && i.t === "Amora");
  assert.ok(add && add.change && add.change.kind === "add");
  const next = withOpts(src, target(), { overrides: new Map([[add.id, false]]) });
  assert.ok(!hasKey(next, "Amora"));
  assert.ok(hasKey(base, "Amora"));
});

test("18 review／unknown 預設不套用；明確勾選才生效", () => {
  const blocked = S.planCharacterSwap({ source: source({ sel: [{ t: "black hair" }, { t: "unknown weird" }] }),
    target: target({ identityAnchor: null }) }, DEPS);
  assert.equal(blocked.autoApplicable, false);
  assert.ok(blocked.items.every(i => i.applied === false));
  assert.ok(hasKey(blocked, "black hair") && hasKey(blocked, "unknown weird"));
  const src = source({ sel: [{ t: "solo" }] });
  const base = S.planCharacterSwap({ source: src,
    target: target({ authorGroups: [{ source: "metadata", group: ["skirt"] }] }) }, DEPS);
  const rev = base.items.find(i => i.side === "target-author" && i.t === "skirt");
  assert.equal(rev.action, "review");
  assert.equal(rev.selected, false);
  assert.equal(rev.applied, false);
  assert.ok(!hasKey(base, "skirt"));
  const on = withOpts(src, target({ authorGroups: [{ source: "metadata", group: ["skirt"] }] }),
    { overrides: new Map([[rev.id, true]]) });
  assert.ok(hasKey(on, "skirt"), "明確勾選作者詞才加入");
});

test("19 #pos 預設是目前文字；未知自由文字逐字保留", () => {
  const txt = "tree  something???  保留";
  const src = source({ sel: [{ t: "solo" }], posText: txt,
    historyExtra: "歷史文字", historyExtraPresent: true });
  const p = S.planCharacterSwap({ source: src, target: target() }, DEPS);
  assert.equal(p.nextPosText, txt);
  assert.equal(p.posSource, "current");
  assert.equal(p.posSources.current, txt);
  const ft = p.items.find(i => i.side === "freetext");
  assert.equal(ft.t, txt);
});

test("20 切換到歷史 extra：plan 與套用視圖同步更新", () => {
  const src = source({ sel: [{ t: "solo" }], posText: "目前文字",
    historyExtra: "歷史圖片的補充描述", historyExtraPresent: true });
  const p = withOpts(src, target(), { posSource: "history" });
  assert.equal(p.nextPosText, "歷史圖片的補充描述");
  assert.equal(p.posSource, "history");
  const view = S.buildApplyView(p, { source: src });
  assert.equal(view.posText, "歷史圖片的補充描述");
  assert.equal(view.posSource, "history");
  const fromBase = S.buildApplyView(S.planCharacterSwap({ source: src, target: target() }, DEPS),
    { source: src }, { posSource: "history" });
  assert.equal(fromBase.posText, "歷史圖片的補充描述");
});

test("21 歷史 extra 缺失時不當成空字串覆蓋目前 #pos", () => {
  const src = source({ sel: [{ t: "solo" }], posText: "目前文字", historyExtraPresent: true });
  const p = withOpts(src, target(), { posSource: "history" });
  assert.equal(p.nextPosText, "目前文字");
  assert.equal(p.posSource, "current");
  assert.equal(p.posSources.history, null);
  assert.equal(p.posSources.historyAvailable, false);
});

test("22 Negative 在 plan／apply view 中逐字不變", () => {
  const neg = "lowres, bad anatomy, 自訂-C";
  const input = { source: source({ sel: [{ t: "solo" }], negRaw: neg }), target: target() };
  const p = S.planCharacterSwap(input, DEPS);
  const v = S.buildApplyView(p, input);
  assert.equal(p.negativeRaw, neg);
  assert.equal(v.negativeRaw, neg);
  assert.equal(v.negativeAction, "untouched");
  assert.ok(!p.items.some(i => i.source === "negative"));
});

test("23 規劃與投影不寫入輸入、不改 LoRA 狀態", () => {
  const input = { source: source({ sel: [{ t: "solo" }] }), target: target({ enabled: false }) };
  const snap = JSON.stringify(input);
  const p = S.planCharacterSwap(input, DEPS, { overrides: new Map() });
  S.buildApplyView(p, input, { overrides: new Map() });
  assert.equal(JSON.stringify(input), snap);
  assert.equal(p.sideEffects.uiLoras, "none");
  assert.equal(p.sideEffects.localStorage, "none");
  assert.equal(p.targetLora.enabledNow, false);
  assert.equal(p.targetLora.willEnableOnConfirm, true);
});

test("24 fingerprint 穩定且覆蓋 Prompt／LoRA／錨點選擇", () => {
  const base = { image_id: "a", sourceType: "original", sel: [{ t: "x" }], pos: "p", uiExtra: "p",
    targetName: "amora", loraExists: true, enabled: false, triggers: ["a"], autoTrigger: true,
    strength: 1, anchor: { name: "Amora", traits: [] }, countConfirmed: true,
    overrides: [["id", false]], posSource: "current", running: false };
  const fp = S.fingerprint(base);
  assert.equal(fp, S.fingerprint(JSON.parse(JSON.stringify(base))));
  const changes = [
    { pos: "new" }, { uiExtra: "new" }, { sel: [{ t: "y" }] }, { enabled: true },
    { triggers: ["b"] }, { autoTrigger: false }, { strength: 2 },
    { anchor: { name: "Other", traits: [] } }, { countConfirmed: false },
    { overrides: [["id", true]] }, { posSource: "history" }, { running: true },
    { loraExists: false }
  ];
  changes.forEach(patch => assert.notEqual(S.fingerprint(Object.assign({}, base, patch)), fp,
    "fingerprint 必須隨 " + JSON.stringify(patch) + " 改變"));
});

test("25 reconstructed／unavailable／多角色一律不可套用", () => {
  const cases = [
    source({ sourceType: "reconstructed", sel: [{ t: "black hair" }] }),
    source({ sourceType: "unavailable", sel: [{ t: "black hair" }] }),
    source({ characterCount: 2, sel: [{ t: "black hair" }] }),
    source({ characterCount: "unknown", sel: [{ t: "black hair" }] })
  ];
  cases.forEach(src => {
    const p = S.planCharacterSwap({ source: src, target: target() }, DEPS);
    assert.equal(p.autoApplicable, false);
    assert.ok(!actions(p).includes("replace"));
    assert.ok(p.items.every(i => i.applied === false));
    assert.equal(S.buildApplyView(p, { source: src }).applyable, false);
  });
});

// ── S2：作者詞觸發的互斥替換候選（TagSemantics）────────────────
const authorTarget = (words, source, extra) => Object.assign(target({
  identityAnchor: { confirmed: true, name: "Amora", traits: [] },
  authorGroups: [{ source: source || "civitai-trainedWords", group: words }]
}), extra || {});

test("26 作者詞與原圖眼色互斥時產生 replace 候選，且預設不勾選", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), authorTarget(["purple eyes"]));
  const it = item(p, "blue eyes");
  assert.equal(it.action, "replace", "同 slot 互斥必須提出替換候選");
  assert.equal(it.to.t, "purple eyes");
  assert.equal(it.slot, "eye_color");
  assert.equal(it.traitSource, "author-word");
  assert.equal(it.selected, false, "作者詞觸發的替換候選預設不得勾選");
  assert.equal(it.applied, false);
  assert.ok(hasKey(p, "blue eyes"), "未勾選時來源標籤必須保留");
  assert.ok(!hasKey(p, "purple eyes"), "未勾選時不得加入目標詞");
});

test("27 勾選作者詞的替換候選後才移除來源詞並加入目標詞", () => {
  const src = source({ sel: [{ t: "blue eyes" }] });
  const tgt = authorTarget(["purple eyes"]);
  const base = plan(src, tgt);
  const rep = base.items.find(i => i.action === "replace" && i.from && i.from.t === "blue eyes");
  assert.ok(rep && rep.change && rep.change.kind === "replace");
  const on = S.planCharacterSwap({ source: src, target: tgt }, DEPS, { overrides: new Map([[rep.id, true]]) });
  assert.ok(!hasKey(on, "blue eyes"), "勾選後必須移除來源詞");
  assert.ok(hasKey(on, "purple eyes"), "勾選後必須加入目標詞");
  assert.deepEqual(JSON.stringify(on.nextSel),
    JSON.stringify(S.buildApplyView(on, { source: src }).sel), "preview 與 apply 投影必須一致");
  const off = S.planCharacterSwap({ source: src, target: tgt }, DEPS, { overrides: new Map([[rep.id, false]]) });
  assert.ok(hasKey(off, "blue eyes"), "取消後來源詞必須保留");
  assert.ok(!hasKey(off, "purple eyes"), "取消後不得加入目標詞");
});

test("28 作者詞沒有對應原圖眼色時維持一般候選，不自動套用", () => {
  const p = plan(source({ sel: [{ t: "black hair" }] }), authorTarget(["purple eyes"]));
  const w = item(p, "purple eyes");
  assert.equal(w.action, "review");
  assert.equal(w.selected, false);
  assert.equal(w.applied, false);
  assert.ok(!hasKey(p, "purple eyes"));
  assert.equal(item(p, "black hair").action, "keep");
});

test("29 作者服裝詞不得觸發眼睛顏色替換", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), authorTarget(["school uniform"], "metadata"));
  assert.equal(item(p, "blue eyes").action, "keep", "服裝詞不得造成眼色替換");
  assert.ok(!actions(p).includes("replace"));
  assert.equal(item(p, "school uniform").action, "review");
});

test("30 作者畫質詞不得觸發角色特徵替換", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), authorTarget(["masterpiece"], "metadata"));
  assert.equal(item(p, "blue eyes").action, "keep");
  assert.ok(!actions(p).includes("replace"));
  assert.equal(item(p, "masterpiece").action, "review");
});

test("31 未知作者詞維持 review，不刪任何來源詞", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }, { t: "running" }] }), authorTarget(["totally unknown word"]));
  assert.equal(item(p, "totally unknown word").action, "review");
  assert.equal(item(p, "blue eyes").action, "keep");
  assert.equal(item(p, "running").action, "keep");
  assert.ok(hasKey(p, "blue eyes") && hasKey(p, "running"));
});

test("32 與來源同一 canonical 的別名作者詞不得重複加入", () => {
  const p = plan(source({ sel: [{ t: "grey hair" }] }), authorTarget(["gray hair"]));
  const w = item(p, "gray hair");
  assert.equal(w.action, "keep", "同一個特徵的不同寫法不得重複加入");
  assert.ok(!hasKey(p, "gray hair"));
  assert.ok(hasKey(p, "grey hair"));
});

test("33 不同 slot 的作者詞不得刪掉來源標籤", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }, { t: "black hair" }] }), authorTarget(["blonde hair"], "metadata"));
  assert.ok(hasKey(p, "blue eyes"), "眼色不得被髮色候選刪掉");
  const rep = p.items.find(i => i.action === "replace");
  assert.equal(rep.from.t, "black hair");
  assert.equal(rep.to.t, "blonde hair");
  assert.equal(rep.slot, "hair_color");
});

test("34 個人觸發詞與作者詞來源不得混淆", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), Object.assign(authorTarget(["purple eyes"]), {
    identityAnchor: { confirmed: true, name: "Amora", traits: [], triggerTraits: ["purple eyes"] }
  }));
  const rep = p.items.find(i => i.action === "replace");
  assert.equal(rep.traitSource, "lora-trigger", "個人觸發詞優先於作者詞");
  assert.equal(rep.selected, false, "個人觸發詞的替換候選預設不勾選");
  const authorItem = p.items.find(i => i.side === "target-author" && i.t === "purple eyes");
  assert.ok(authorItem, "作者詞仍要列出");
  assert.notEqual(authorItem.action, "replace", "作者詞不得另外再長一個替換候選");
});

test("35 WD14 推測來源不得自動觸發身份替換", () => {
  const p = plan(source({ sourceType: "reconstructed", sel: [{ t: "blue eyes" }] }), authorTarget(["purple eyes"]));
  assert.equal(p.autoApplicable, false);
  assert.ok(!actions(p).includes("replace"), "推測來源不得產生 replace");
  assert.ok(p.items.every(i => i.applied === false));
  assert.ok(hasKey(p, "blue eyes"));
});

test("36 語意模組缺席時一律保守保留，不得替換", () => {
  const saved = ctx.window.TagSemantics;
  ctx.window.TagSemantics = undefined;          // 模擬語意模組沒有載入
  let noSem;
  try {
    noSem = S.planCharacterSwap({
      source: source({ sel: [{ t: "blue eyes" }] }),
      target: authorTarget(["purple eyes"])
    }, { TagCategories: ctx.TagCategories });
  } finally {
    ctx.window.TagSemantics = saved;
  }
  assert.equal(item(noSem, "blue eyes").action, "keep", "沒有語意層就不得替換");
  assert.ok(!actions(noSem).includes("replace"));
  assert.ok(hasKey(noSem, "blue eyes"));
});

test("37 使用者確認的特徵優先於作者詞，且預設套用", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), Object.assign(authorTarget(["red eyes"]), {
    identityAnchor: { confirmed: true, name: "Amora", traits: ["purple eyes"] }
  }));
  const rep = item(p, "blue eyes");
  assert.equal(rep.to.t, "purple eyes", "使用者確認的特徵優先");
  assert.equal(rep.traitSource, "user-confirmed");
  assert.equal(rep.selected, true, "使用者確認的替換維持既有自動套用行為");
});

test("38 來源有兩個同 slot 標籤時，作者詞只能用一次，另一個必須保留", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }, { t: "red eyes" }] }), authorTarget(["purple eyes"]));
  const reps = p.items.filter(i => i.action === "replace" && i.from &&
    (i.from.t === "blue eyes" || i.from.t === "red eyes"));
  assert.equal(reps.length, 1, "同一個作者詞不得用在兩個來源標籤上");
  const kept = p.items.find(i => i.from && i.from.t === "red eyes" && i.action === "keep");
  assert.ok(kept, "沒有候選的同 slot 來源標籤必須原樣保留");
  assert.ok(hasKey(p, "red eyes"), "未被替換的來源標籤不得消失");
});

// ── P1：個人觸發詞不得自動新增 ─────────────────────────────
const triggerTarget = (traits, extra) => Object.assign(target({
  identityAnchor: { confirmed: true, name: "Amora", traits: [], triggerTraits: traits }
}), extra || {});

test("39 個人觸發詞沒有互斥衝突時不得自動新增", () => {
  const p = plan(source({ sel: [{ t: "smile" }] }), triggerTarget(["purple eyes"]));
  assert.ok(!p.items.some(i => i.t === "purple eyes"), "不得建立 purple eyes 的項目");
  assert.ok(!p.items.some(i => i.traitSource === "lora-trigger" && i.action === "add"),
    "個人觸發詞不得成為新增項目");
  assert.ok(!p.items.some(i => i.action === "add" && i.t === "purple eyes"),
    "不得有把 purple eyes 加進去的項目");
  assert.ok(!hasKey(p, "purple eyes"), "結果不得包含 purple eyes");
  assert.ok(hasKey(p, "smile"), "來源標籤必須保留");
  assert.equal(keys(p).filter(k => k === "purple eyes").length, 0);
});

test("40 個人觸發詞與原圖眼色互斥時提出替換候選，且預設不勾選", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), triggerTarget(["purple eyes"]));
  const rep = p.items.find(i => i.action === "replace");
  assert.ok(rep, "必須提出替換候選");
  assert.equal(rep.from.t, "blue eyes");
  assert.equal(rep.to.t, "purple eyes");
  assert.equal(rep.slot, "eye_color");
  assert.equal(rep.traitSource, "lora-trigger");
  assert.equal(rep.selected, false, "個人觸發詞的替換候選預設不得勾選");
  assert.equal(rep.applied, false);
  assert.ok(hasKey(p, "blue eyes"), "未勾選時來源標籤必須保留");
  assert.ok(!hasKey(p, "purple eyes"), "未勾選時不得加入目標詞");
});

test("41 取消個人觸發詞的替換候選：來源保留、目標詞不得被另一條路徑偷偷加入", () => {
  const src = source({ sel: [{ t: "blue eyes" }] });
  const tgt = triggerTarget(["purple eyes"]);
  const base = plan(src, tgt);
  const rep = base.items.find(i => i.action === "replace");
  assert.ok(rep);
  const off = S.planCharacterSwap({ source: src, target: tgt }, DEPS, { overrides: new Map([[rep.id, false]]) });
  assert.ok(hasKey(off, "blue eyes"), "取消後來源詞必須保留");
  assert.ok(!hasKey(off, "purple eyes"), "取消後不得加入目標詞");
  assert.ok(!off.items.some(i => i.traitSource === "lora-trigger" && i.action === "add"),
    "不得存在另一條新增路徑");
  assert.ok(!off.nextSel.some(e => e.t === "purple eyes"));
});

test("42 勾選個人觸發詞的替換候選：移除來源詞並加入目標詞", () => {
  const src = source({ sel: [{ t: "blue eyes" }] });
  const tgt = triggerTarget(["purple eyes"]);
  const base = plan(src, tgt);
  const rep = base.items.find(i => i.action === "replace");
  const on = S.planCharacterSwap({ source: src, target: tgt }, DEPS, { overrides: new Map([[rep.id, true]]) });
  assert.ok(!hasKey(on, "blue eyes"), "勾選後必須移除來源詞");
  assert.ok(hasKey(on, "purple eyes"), "勾選後必須加入目標詞");
  assert.deepEqual(JSON.stringify(on.nextSel),
    JSON.stringify(S.buildApplyView(on, { source: src }).sel), "preview 與 apply 投影必須一致");
});

test("43 來源已有同一個個人觸發詞時不得重複加入", () => {
  const p = plan(source({ sel: [{ t: "purple eyes" }] }), triggerTarget(["purple eyes"]));
  assert.ok(!p.items.some(i => i.action === "add" && i.t === "purple eyes"),
    "不得把觸發詞再新增一次");
  assert.ok(!actions(p).includes("replace"), "同一個值不是互斥");
  assert.equal(p.items.filter(i => i.t === "purple eyes").length, 1, "不得出現重複項目");
  assert.equal(keys(p).filter(k => k === "purple eyes").length, 1, "結果只能有一個 purple eyes");
});

test("44 使用者明確確認的 traits 維持原本行為：提出替換且預設套用", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), target({
    identityAnchor: { confirmed: true, name: "Amora", traits: ["purple eyes"] }
  }));
  const rep = p.items.find(i => i.action === "replace");
  assert.ok(rep);
  assert.equal(rep.from.t, "blue eyes");
  assert.equal(rep.to.t, "purple eyes");
  assert.equal(rep.traitSource, "user-confirmed");
  assert.equal(rep.selected, true, "使用者確認的替換維持既有自動套用行為");
  assert.ok(hasKey(p, "purple eyes"));
  assert.ok(!hasKey(p, "blue eyes"));
});

test("45 作者詞規則不受影響：互斥提替換候選、非互斥維持 review", () => {
  const p = plan(source({ sel: [{ t: "blue eyes" }] }), authorTarget(["purple eyes"]));
  const rep = p.items.find(i => i.action === "replace");
  assert.ok(rep, "作者詞仍須提出互斥替換候選");
  assert.equal(rep.traitSource, "author-word");
  assert.equal(rep.selected, false, "作者詞替換候選預設不勾選");
  assert.ok(hasKey(p, "blue eyes"), "未勾選時來源標籤必須保留");
  assert.ok(!hasKey(p, "purple eyes"), "未勾選時不得加入目標詞");
  const p2 = plan(source({ sel: [{ t: "black hair" }] }), authorTarget(["purple eyes"]));
  const w2 = p2.items.find(i => i.side === "target-author" && i.t === "purple eyes");
  assert.ok(w2, "非互斥的作者詞仍要列出");
  assert.equal(w2.action, "review");
  assert.equal(item(p2, "black hair").action, "keep");
});

console.log("\n" + passed + " core tests passed");

