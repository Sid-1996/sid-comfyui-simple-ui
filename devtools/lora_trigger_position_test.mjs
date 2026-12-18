// lora_trigger_position_test.mjs — LoRA 觸發詞位置（前面／最後）與來源標示測試
// 純資料層：不開瀏覽器、不連服務、不碰 localStorage／GPU／正式歷史。
// 執行：node devtools/lora_trigger_position_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = {};
ctx.window = ctx;
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "prompt_core.js"), "utf8"), ctx);
const P = ctx.PromptComposer;
const Dict = { tr: function (s) { return String(s); }, leftover: function () { return []; } };

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}

const LORAS = [
  { name: "Amora.safetensors", enabled: true, autoTrigger: true, triggers: ["amora", "blonde hair"] },
  { name: "Rin.safetensors", enabled: true, autoTrigger: true, triggers: ["rin"] }
];
const SEL = [{ t: "1girl", w: 1 }, { t: "long hair", w: 1 }, { t: "blue eyes", w: 1 }];

function derive(extra) {
  return P.derivePromptModel(Object.assign({
    sel: SEL, extra: "under tree", qualityTags: true, negativeRaw: "bad hands", loras: LORAS
  }, extra || {}), { Dict });
}

// ── ① 預設：觸發詞在品質詞之後、標籤之前 ────────────────
test("① 預設順序：品質詞 → LoRA 觸發詞 → 標籤 → 自由文字", function () {
  const res = P.compose(derive());
  assert.equal(res.pos,
    "masterpiece, best quality, amazing quality, amora, blonde hair, rin, 1girl, long hair, blue eyes, under tree",
    "觸發詞必須緊接在品質詞後面，而不是被推到最後");
  assert.equal(res.neg, "bad hands", "負面提示詞完全不動");
});

// ── ② 切到「最後」＝舊版順序 ──────────────────────────
test("② loraTriggerPos=end 時回到舊版順序（標籤、自由文字、觸發詞）", function () {
  const res = P.compose(derive({ loraTriggerPos: "end" }));
  assert.equal(res.pos,
    "masterpiece, best quality, amazing quality, 1girl, long hair, blue eyes, under tree, amora, blonde hair, rin",
    "end 位置必須完全等同舊版輸出");
});

// ── ③ 兩種位置都必須保留同一組詞 ───────────────────────
test("③ front／end 兩種位置的詞集合完全相同（只換位置）", function () {
  const front = P.compose(derive());
  const end = P.compose(derive({ loraTriggerPos: "end" }));
  const key = s => s.split(", ").map(x => x.toLowerCase().trim()).sort().join("|");
  assert.equal(key(front.pos), key(end.pos), "同一批標籤不得因為換位置而增減");
});

// ── ④ 每個觸發詞看得出屬哪支 LoRA ───────────────────────
test("④ 觸發詞群組帶 LoRA 名稱（沿用第一階段既有的 entry.lora 欄位）", function () {
  const res = P.compose(derive());
  assert.ok(Array.isArray(res.loraGroups) && res.loraGroups.length === 2, "每支 LoRA 各一個群組");
  assert.deepEqual(Array.from(res.loraGroups[0].words), ["amora", "blonde hair"]);
  assert.equal(res.loraGroups[0].name, "Amora.safetensors");
  assert.deepEqual(Array.from(res.loraGroups[1].words), ["rin"]);
  assert.equal(res.loraGroups[1].name, "Rin.safetensors");
  // 群組順序＝LoRA 順序；觸發詞在同一個位置群組裡
  const trig = res.effective.filter(x => x.kind === "lora-trigger");
  assert.equal(trig.length, 3);
  assert.deepEqual(Array.from(trig, x => x.lora), ["Amora.safetensors", "Amora.safetensors", "Rin.safetensors"]);
});

// ── ⑤ 觸發詞群組必須相鄰 ───────────────────────────────
test("⑤ 觸發詞在有效輸出裡是連續的一段（群組呈現）", function () {
  const res = P.compose(derive());
  const idx = res.effective.map((x, i) => (x.kind === "lora-trigger" ? i : -1)).filter(i => i >= 0);
  assert.ok(idx.length === 3, "要有三個觸發詞");
  for (let i = 1; i < idx.length; i++) {
    assert.equal(idx[i], idx[i - 1] + 1, "觸發詞必須是連續的一段，中間不得穿插別的種類");
  }
  // 前面只允許品質詞，後面才是標籤與自由文字
  const kinds = res.effective.map(x => x.kind);
  assert.ok(kinds.slice(0, idx[0]).every(k => k === "quality"), "觸發詞之前只會有品質詞");
  assert.ok(kinds.slice(idx[idx.length - 1] + 1).every(k => k === "tag" || k === "freetext"),
    "觸發詞之後是標籤與自由文字");
});

// ── ⑥ 去重規則不變：同名標籤仍然勝過觸發詞 ──────────────
test("⑥ 觸發詞與標籤同名時，標籤仍然勝出（去重規則不變）", function () {
  const model = P.derivePromptModel({
    sel: [{ t: "blonde hair", w: 1.5 }], extra: "", qualityTags: false, negativeRaw: "",
    loras: [{ name: "Amora.safetensors", enabled: true, autoTrigger: true, triggers: ["blonde hair"] }]
  }, { Dict });
  const res = P.compose(model);
  assert.equal(res.pos, "(blonde hair:1.5)", "帶權重的標籤保留，觸發詞不搶位置");
});

// ── ⑦ 關閉自動加入的 LoRA 仍然不注入 ──────────────────
test("⑦ autoTrigger=false 的 LoRA 觸發詞仍然不進入提示詞", function () {
  const model = P.derivePromptModel({
    sel: [{ t: "1girl", w: 1 }], extra: "", qualityTags: false, negativeRaw: "",
    loras: [{ name: "Off.safetensors", enabled: true, autoTrigger: false, triggers: ["offword"] }]
  }, { Dict });
  const res = P.compose(model);
  assert.equal(res.pos, "1girl");
});

// ── ⑧ app.js 靜態契約 ──────────────────────────────────
test("⑧ app.js：設定存在 ui.settings、預設 front、預覽帶出 LoRA 群組", function () {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const index = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(app.indexOf('loraTriggerPos: "front"') >= 0, "預設值是 front");
  assert.ok(app.indexOf('S.settings.loraTriggerPos === "end" ? "end" : "front"') >= 0, "只認 end，其餘當 front");
  assert.ok(app.indexOf("loraTriggerPos: S.settings.loraTriggerPos ===") >= 0, "組裝時要帶入設定");
  assert.ok(index.indexOf('id="loraTriggerPos"') >= 0, "要有切換控件");
  assert.ok(index.indexOf('data-pos="front"') >= 0 && index.indexOf('data-pos="end"') >= 0, "兩個位置都要有");
});

console.log("\n" + passed + " lora trigger position tests passed");
