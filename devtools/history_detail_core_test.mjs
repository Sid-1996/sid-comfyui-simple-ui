// history_detail_core_test.mjs — 歷史圖片「這張的設定」與「兩張比較」的純資料層測試
// 不開瀏覽器、不連服務、不碰 localStorage／GPU／正式歷史。
// 執行：node devtools/history_detail_core_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function load(files) {
  const ctx = {};
  ctx.window = ctx;
  (files || []).forEach(f => vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx));
  return ctx;
}
// 完整載入：含選用依賴（CategoryApplyCore／TagSemantics）
const FULL = load(["tag_semantics.js", "category_apply_core.js", "history_detail_core.js"]);
const HDC = FULL.HistoryDetailCore;
// 只載入本模組：選用依賴缺席時要退回本地判定
const BARE = load(["history_detail_core.js"]).HistoryDetailCore;

// 模組在 vm 的另一個 realm 裡建立陣列與物件，原型不同；嚴格 deepEqual 會因此失敗，
// 所以一律先轉成本 realm 的純資料再比。
const plain = x => JSON.parse(JSON.stringify(x === undefined ? null : x));
const eq = (actual, expected, msg) => assert.deepEqual(plain(actual), plain(expected), msg);

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS " + name); }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
}

function item(o) {
  return Object.assign({
    image_id: "img-1", filename: "a.png", url: "/api/history/image/img-1",
    w: 1024, h: 1216, seed: 12345, at: 1, status: "ok",
    prompt: "masterpiece, 1girl, smile, sunset", prompt_present: 1,
    neg: "lowres", neg_present: 1, extra: "", extra_present: 1,
    sel: [{ t: "1girl", w: 1 }, { t: "smile", w: 1.2 }], sel_present: 1,
    loras: [{ name: "Amora.safetensors", display: "Amora", strength: 0.8,
              personalTriggers: ["amora girl"], autoTrigger: true, noTriggerNeeded: false }],
    loras_present: 1,
    ckpt: "WAI-NSFW-Illustrious-SDXL.safetensors", steps: 25, cfg: 6, sampler: "euler",
    favorite: 0, category_apply_source: "original", category_apply_sel: null
  }, o || {});
}
const names = list => list.map(x => x.t || x.name);

console.log("history_detail_core_test");

// ── buildDetail ───────────────────────────────────────────────
test("① 完整紀錄：設定值、LoRA、標籤與權重都帶出來，沒有缺少項目", () => {
  const d = HDC.buildDetail(item());
  assert.equal(d.dataKind, "original");
  assert.equal(d.partial, false);
  eq(d.missing, []);
  const by = Object.fromEntries(d.settings.map(s => [s.key, s]));
  assert.equal(by.ckpt.value, "WAI-NSFW-Illustrious-SDXL", "模型顯示去掉副檔名");
  assert.equal(by.ckpt.title, "WAI-NSFW-Illustrious-SDXL.safetensors", "完整檔名放 title");
  assert.equal(by.size.value, "1024×1216");
  assert.equal(by.seed.value, "12345");
  assert.equal(by.steps.value, "25");
  assert.equal(by.cfg.value, "6");
  assert.equal(by.sampler.value, "euler");
  assert.equal(d.lorasKnown, true);
  assert.equal(d.loras.length, 1);
  assert.equal(d.loras[0].display, "Amora");
  assert.equal(d.loras[0].strength, 0.8);
  eq(d.loras[0].triggers, ["amora girl"]);
  assert.equal(d.loras[0].autoTrigger, true);
  eq(d.tags, [{ t: "1girl", w: 1 }, { t: "smile", w: 1.2 }]);
  eq(d.tokens, []);
  assert.equal(d.prompt, "masterpiece, 1girl, smile, sunset");
});

test("①b 沒有欄位的權重當 1；格式不對的 sel 項目被略過", () => {
  const d = HDC.buildDetail(item({ sel: [{ t: "1girl" }, { t: "cat_ears", w: "1.15" }, null, "bad", { t: "   " }] }));
  eq(d.tags, [{ t: "1girl", w: 1 }, { t: "cat_ears", w: 1.15 }]);
});

test("② 舊紀錄（推定資料）：列出缺少的欄位，詞不帶權重", () => {
  const d = HDC.buildDetail(item({
    sel_present: 0, sel: null, loras_present: 0, loras: null,
    ckpt: null, steps: null, cfg: null, sampler: null,
    extra_present: 0, extra: null, neg_present: 0, neg: null,
    category_apply_source: "reconstructed", category_apply_sel: ["1girl", "solo"]
  }));
  assert.equal(d.dataKind, "reconstructed");
  assert.equal(d.partial, true);
  eq(d.tokens, ["1girl", "solo"]);
  eq(d.tags, []);
  assert.equal(d.lorasKnown, false);
  eq(d.missing, ["模型", "步數", "CFG", "LoRA", "補充描述", "負面提示詞"],
    "取樣器本來就是選填，不列為缺少");
  assert.equal(d.extra, null);
  assert.equal(d.neg, null);
  assert.ok(d.settings.find(s => s.key === "ckpt").ok === false);
  assert.ok(d.settings.find(s => s.key === "size").ok === true, "尺寸仍可從生成紀錄取得");
});

test("②b 完全沒有標籤資料的舊紀錄：unavailable，缺少項目含「標籤」", () => {
  const d = HDC.buildDetail(item({
    sel_present: 0, sel: null, category_apply_source: "unavailable", category_apply_sel: null
  }));
  assert.equal(d.dataKind, "unavailable");
  assert.ok(d.missing.includes("標籤"));
  eq(d.tokens, []);
});

test("③ 有保存快照但沒用 LoRA：是一種答案，不算缺少", () => {
  const d = HDC.buildDetail(item({ loras: [], loras_present: 1 }));
  assert.equal(d.lorasKnown, true);
  eq(d.loras, []);
  assert.ok(!d.missing.includes("LoRA"));
});

test("④ 舊式觸發詞欄位 triggers 也能顯示；autoTrigger=false 原樣帶出", () => {
  const d = HDC.buildDetail(item({ loras: [{ name: "X.safetensors", strength: 1, triggers: [" xx ", ""], autoTrigger: false }] }));
  eq(d.loras[0].triggers, ["xx"]);
  assert.equal(d.loras[0].autoTrigger, false);
  assert.equal(d.loras[0].display, "X.safetensors", "沒有 display 時用 name");
});

// ── buildCompare ──────────────────────────────────────────────
const sel = list => list.map(([t, w]) => ({ t, w: w == null ? 1 : w }));

test("⑤ 標籤差異：只在左邊／只在右邊／相同數量；底線與空格、大小寫視為同一個", () => {
  const a = item({ image_id: "a", sel: sel([["1girl"], ["smile", 1.2], ["long_hair"], ["red_dress"]]) });
  const b = item({ image_id: "b", sel: sel([["1girl"], ["smile", 1.2], ["Long Hair"], ["blue_dress"], ["solo"]]) });
  const c = HDC.buildCompare(a, b);
  assert.equal(c.sameImage, false);
  assert.equal(c.tags.comparable, true);
  eq(names(c.tags.aOnly), ["red_dress"]);
  eq(names(c.tags.bOnly), ["blue_dress", "solo"]);
  eq(c.tags.changed, []);
  assert.equal(c.tags.sameCount, 3, "1girl、smile、long hair 視為相同");
  assert.equal(c.hasDiff, true);
  eq(c.notes, [], "資料完整時不出現說明");
});

test("⑤b 權重不同單獨列出，左右權重都帶出來", () => {
  const a = item({ image_id: "a", sel: sel([["smile", 1.2]]) });
  const b = item({ image_id: "b", sel: sel([["smile"]]) });
  const c = HDC.buildCompare(a, b);
  eq(c.tags.changed, [{ t: "smile", wa: 1.2, wb: 1 }]);
  assert.equal(c.tags.sameCount, 0);
  eq(c.tags.aOnly, []);
  eq(c.tags.bOnly, []);
});

test("⑥ LoRA 差異：權重不同、觸發詞不同、只在一邊", () => {
  const mk = (name, strength, triggers, auto) => ({ name, display: name, strength, personalTriggers: triggers, autoTrigger: auto !== false });
  const a = item({ image_id: "a", loras: [mk("Amora.safetensors", 0.8, ["amora girl"]), mk("OnlyA.safetensors", 1, [])] });
  const b = item({ image_id: "b", loras: [mk("amora.safetensors", 0.9, ["amora girl"]), mk("Style.safetensors", 1, ["style"])] });
  let c = HDC.buildCompare(a, b);
  assert.equal(c.loras.comparable, true);
  eq(names(c.loras.aOnly), ["OnlyA.safetensors"]);
  eq(names(c.loras.bOnly), ["Style.safetensors"]);
  assert.equal(c.loras.changed.length, 1);
  assert.equal(c.loras.changed[0].name, "Amora.safetensors");
  assert.equal(c.loras.changed[0].a.strength, 0.8);
  assert.equal(c.loras.changed[0].b.strength, 0.9);

  c = HDC.buildCompare(
    item({ image_id: "a", loras: [mk("Amora.safetensors", 0.8, ["amora girl"])] }),
    item({ image_id: "b", loras: [mk("Amora.safetensors", 0.8, ["amora girl", "extra"])] }));
  assert.equal(c.loras.changed.length, 1, "觸發詞不同也算差異");

  c = HDC.buildCompare(
    item({ image_id: "a", loras: [mk("Amora.safetensors", 0.8, ["amora girl"], true)] }),
    item({ image_id: "b", loras: [mk("Amora.safetensors", 0.8, ["amora girl"], false)] }));
  assert.equal(c.loras.changed.length, 1, "自動帶入觸發詞的開關不同也算差異");

  c = HDC.buildCompare(
    item({ image_id: "a", loras: [mk("Amora.safetensors", 0.8, ["amora girl"])] }),
    item({ image_id: "b", loras: [mk("Amora.safetensors", 0.80, ["amora girl"])] }));
  assert.equal(c.loras.changed.length, 0);
  assert.equal(c.loras.sameCount, 1);
});

test("⑦ 生成設定：逐欄標記是否相同；補充描述與負面也比", () => {
  const a = item({ image_id: "a", ckpt: "A.safetensors", steps: 25, cfg: 6, seed: 1, extra: "sunset", neg: "lowres" });
  const b = item({ image_id: "b", ckpt: "B.safetensors", steps: 25, cfg: 7.5, seed: 2, extra: "sunset", neg: "worst quality" });
  const c = HDC.buildCompare(a, b);
  const by = Object.fromEntries(c.settings.map(s => [s.key, s]));
  assert.equal(by.ckpt.same, false);
  assert.equal(by.ckpt.a, "A");
  assert.equal(by.ckpt.b, "B");
  assert.equal(by.steps.same, true);
  assert.equal(by.cfg.same, false);
  assert.equal(by.cfg.b, "7.5");
  assert.equal(by.seed.same, false);
  assert.equal(by.size.same, true);
  assert.equal(c.extra.same, true);
  assert.equal(c.neg.same, false);
  assert.equal(c.neg.a, "lowres");
  assert.equal(c.neg.b, "worst quality");
  assert.equal(c.hasDiff, true);
});

test("⑧ 同一張圖跟自己比：沒有差異，並明講是同一張", () => {
  const c = HDC.buildCompare(item(), item());
  assert.equal(c.sameImage, true);
  assert.equal(c.hasDiff, false);
  assert.equal(c.notes.some(n => n.includes("同一張圖")), true);
});

test("⑨ 有一邊沒保存標籤：標籤不能比，並用白話說明", () => {
  const a = item({ image_id: "a" });
  const b = item({ image_id: "b", sel_present: 0, sel: null, category_apply_source: "unavailable", category_apply_sel: null });
  const c = HDC.buildCompare(a, b);
  assert.equal(c.tags.comparable, false);
  eq(c.tags.aOnly, []);
  assert.ok(c.notes.some(n => n.includes("沒有保存標籤")));
});

test("⑨b 有一邊是推定資料：可比，但註明僅供參考，且不判斷權重不同", () => {
  const a = item({ image_id: "a", sel: sel([["smile", 1.2]]) });
  const b = item({ image_id: "b", sel_present: 0, sel: null,
                   category_apply_source: "reconstructed", category_apply_sel: ["smile"] });
  const c = HDC.buildCompare(a, b);
  assert.equal(c.tags.comparable, true);
  eq(c.tags.changed, [], "推定資料沒有權重，不能說權重不同");
  assert.equal(c.tags.sameCount, 1);
  assert.ok(c.notes.some(n => n.includes("推定")));
});

test("⑩ 有一邊沒保存 LoRA／補充描述／負面：對應項目不能比", () => {
  const a = item({ image_id: "a" });
  const b = item({ image_id: "b", loras_present: 0, loras: null, extra_present: 0, extra: null, neg_present: 0, neg: null });
  const c = HDC.buildCompare(a, b);
  assert.equal(c.loras.comparable, false);
  eq(c.loras.aOnly, []);
  assert.equal(c.extra.comparable, false);
  assert.equal(c.neg.comparable, false);
  assert.equal(c.extra.same, false);
  ["LoRA", "補充描述", "負面提示詞"].forEach(word => {
    assert.ok(c.notes.some(n => n.includes(word)), "缺少說明：" + word);
  });
});

test("⑪ 純函式：不改動傳入的歷史資料", () => {
  const a = item({ image_id: "a" }), b = item({ image_id: "b", sel: sel([["cat"]]) });
  const before = JSON.stringify([a, b]);
  HDC.buildDetail(a); HDC.buildCompare(a, b);
  assert.equal(JSON.stringify([a, b]), before);
});

test("⑫ 選用依賴缺席時仍可運作，判定與完整載入一致", () => {
  const recon = item({ sel_present: 0, sel: null, category_apply_source: "reconstructed", category_apply_sel: ["1girl"] });
  const unavailable = item({ sel_present: 0, sel: null, category_apply_source: "unavailable" });
  [item(), recon, unavailable].forEach(x => {
    assert.equal(BARE.buildDetail(x).dataKind, HDC.buildDetail(x).dataKind);
  });
  const c = BARE.buildCompare(
    item({ image_id: "a", sel: sel([["long_hair"]]) }),
    item({ image_id: "b", sel: sel([["Long Hair"]]) }));
  assert.equal(c.tags.sameCount, 1, "本地正規化同樣把底線與空格、大小寫視為相同");
});

test("⑬ 可注入正規化與資料判定；輸入為空或缺值不丟例外", () => {
  const calls = [];
  const c = HDC.buildCompare(item({ image_id: "a" }), item({ image_id: "b" }), {
    normalize: s => { calls.push(s); return String(s || "").toUpperCase(); },
    historyData: () => ({ source: "unavailable", sel: [] })
  });
  assert.equal(c.tags.comparable, false);
  assert.ok(calls.length > 0);
  assert.doesNotThrow(() => HDC.buildDetail(null));
  assert.doesNotThrow(() => HDC.buildCompare(null, undefined));
  const d = HDC.buildDetail({});
  assert.equal(d.dataKind, "unavailable");
  assert.equal(d.imageId, null);
  assert.ok(d.partial);
});

test("⑭ 對外 API 凍結、版本可讀", () => {
  assert.equal(Object.isFrozen(HDC), true);
  assert.equal(Object.isFrozen(HDC.SETTING_DEFS), true);
  assert.equal(typeof HDC.version(), "string");
  eq(HDC.SETTING_DEFS.map(s => s.label), ["模型", "尺寸", "種子", "步數", "CFG", "取樣器"]);
});

console.log(`\n${passed} history detail core tests passed`);
if (passed < 18) { console.error("預期 18 項全過"); process.exitCode = 1; }
