// history_compose_planner_test.mjs — 素材增量組合（加入素材…）的純資料 planner 測試
//
// 沿用既有 vm 抽取模式：載入 category_apply_core.js（原 CATEGORY_APPLY_PLANNER），
// 再從 app.js 抽出 WD14 planner、COMPOSE_PLANNER 兩段，於 vm 內執行。
// 不開瀏覽器、不連服務、不碰正式 DB／localStorage／GPU。
// 執行：node devtools/history_compose_planner_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
// 分類套用的純資料層已自 app.js 外移成獨立檔案：改為載入 category_apply_core.js，
// 再解構出後面兩段（WD14 planner、COMPOSE_PLANNER）會用到的同名函式。
const caCoreSrc = fs.readFileSync(path.join(root, "category_apply_core.js"), "utf8");
const CA_DESTRUCTURE = "\nconst { CA_CATS, CA_RECON_WARNING, caNorm, caWeight, caInfo, caHistoryData," +
  " caIsGenericChar, caHasSeries, caIsCrossClothing, caIsCrossBody, caRoleGroup, caGroupNote," +
  " caBuildCandidates, caPlanApply, caPromptTokens, caMergeExtra, caExtraResult } = window.CategoryApplyCore;\n";

function sliceSection(startMark, endMark) {
  const a = app.indexOf(startMark);
  const b = app.indexOf(endMark);
  assert.ok(a >= 0 && b > a, startMark + " 區段不存在");
  return app.slice(a, b);
}
const section =
  caCoreSrc + CA_DESTRUCTURE +
  sliceSection("function normKey(s)", "function rvResetResult()") + "\n" +
  sliceSection("/* ==== COMPOSE_PLANNER_START", "/* ==== COMPOSE_PLANNER_END");

// ── 假的分類表：只含測試用到的分類 ───────────────────────────────
const CAT_SETS = {
  character: new Set(["amora (amora)", "1girl", "long hair", "cat ears", "school uniform"]),
  clothing: new Set(["sailor uniform", "shirt", "short skirt", "thighhighs", "black dress"]),
  pose: new Set(["sitting", "standing", "from above", "bent over"]),
  background: new Set(["beach", "fog"])
};
const TagCategories = {
  categories: {
    character: "角色", clothing: "服裝", body: "人物設計", pose: "姿勢",
    expression: "表情", composition: "構圖", background: "背景", style: "畫風",
    adult: "成人", other: "其他"
  },
  has(t) { return Object.values(CAT_SETS).some(s => s.has(t)); },
  of(t) {
    for (const [k, v] of Object.entries(CAT_SETS)) if (v.has(t)) return k;
    return "other";
  }
};

const context = {
  window: { TagCategories },
  JSON, Object, Array, Set, Map, String, Number, Boolean, Promise, Error, Math, Date
};
vm.runInNewContext(
  section + "\nthis.api = { cpSourceKind, cpSourceSel, cpHasExtra, cpPlan, cpSubmitList, cpStats," +
  " cpCommitTags, cpMergeExtra, cpExtraPlan, CP_SAME_CAT_NOTE };", context);
const api = context.api;
// vm 內建立的陣列屬於另一個 realm，deepStrictEqual 會誤判；比對前先轉成純 JSON 值。
function plain(v) { return JSON.parse(JSON.stringify(v)); }

// ── 測試資料 ─────────────────────────────────────────────────────
const srcA = {
  image_id: "imgA", filename: "amora_smile.png", url: "/api/history/image/imgA",
  sel_present: 1, sel: [
    { t: "amora (amora)", w: 1 }, { t: "long hair", w: 1.5 },
    { t: "cat ears", w: 1 }, { t: "sailor uniform", w: 1 }
  ],
  extra_present: 1, extra: "yellow dress", category_apply_source: "original"
};
const srcB = {
  image_id: "imgB", filename: "sailor_uniform.png", url: "/api/history/image/imgB",
  sel_present: 1, sel: [{ t: "sailor uniform", w: 1 }, { t: "shirt", w: 1 }],
  extra_present: 0, category_apply_source: "original"
};
const srcC = {
  image_id: "imgC", filename: "pose_ref.png", url: "/api/history/image/imgC",
  sel_present: 1, sel: [{ t: "sitting", w: 1 }, { t: "from above", w: 1 }],
  extra_present: 0, category_apply_source: "original"
};
// 舊 PNG：sel_present=0 但 sel 有殘留（不可當成原始快照）
const srcRecon = {
  image_id: "imgR", filename: "old.png", url: "/api/history/image/imgR",
  sel_present: 0, sel: [{ t: "1girl", w: 1 }],
  category_apply_source: "reconstructed",
  category_apply_sel: [{ t: "1girl", w: 1 }, { t: "cat ears", w: 1 }],
  extra_present: 0
};
// 明確不可用
const srcBad = {
  image_id: "imgU", filename: "broken.png", url: "/api/history/image/imgU",
  sel_present: 0, sel: [{ t: "ghost tag", w: 1 }],
  category_apply_source: "unavailable", extra_present: 0
};
// 舊 API（沒有 sel_present 欄位）
const srcLegacy = {
  image_id: "imgL", filename: "legacy.png", url: "/api/history/image/imgL",
  sel: [{ t: "1girl", w: 1 }], extra: "warm light"
};

function plan(src, cats, current, opts) {
  // cpPlan 的來源是 { image_id, item }；測試用原始 item 自動包一層。
  const source = (src && src.item) ? src : { image_id: src.image_id, item: src };
  return api.cpPlan(source, new Set(cats), current || { sel: [], posText: "" }, opts || {});
}
function cand(planObj, key) {
  return planObj.candidates.find(c => c.key === key) || null;
}

const tests = [];
function test(name, fn) { tests.push([name, fn]); }

// ── 1. 來源資料種類判定 ─────────────────────────────────────────
test("原始快照判為 original", () => {
  assert.equal(api.cpSourceKind(srcA), "original");
  assert.equal(api.cpSourceKind(srcLegacy), "original", "舊 API 沒有 sel_present 時沿用相容規則");
});

test("推定資料判為 reconstructed", () => {
  assert.equal(api.cpSourceKind(srcRecon), "reconstructed");
});

test("不可用資料判為 unavailable", () => {
  assert.equal(api.cpSourceKind(srcBad), "unavailable");
  assert.equal(api.cpSourceKind(null), "unavailable");
  assert.equal(api.cpSourceKind({}), "unavailable");
});

test("sel_present=0 但 sel 有殘留時不可當成原始快照", () => {
  const item = { image_id: "x", sel_present: 0, sel: [{ t: "1girl" }], category_apply_source: "unavailable" };
  assert.equal(api.cpSourceKind(item), "unavailable");
  assert.equal(api.cpSourceSel(item).length, 0);
});

test("推定資料取用 category_apply_sel，不寫回來源 item", () => {
  const before = JSON.stringify(srcRecon);
  const sel = api.cpSourceSel(srcRecon);
  assert.deepEqual(plain(sel.map(e => e.t)), ["1girl", "cat ears"]);
  assert.equal(JSON.stringify(srcRecon), before, "不得改動來源 item");
});

test("補充描述只有 extra_present=1 且有字串才可用", () => {
  assert.equal(api.cpHasExtra(srcA), true);
  assert.equal(api.cpHasExtra(srcB), false);
  assert.equal(api.cpHasExtra({ extra_present: 1, extra: "   " }), false);
  assert.equal(api.cpHasExtra({ extra_present: 0, extra: "x" }), false);
});

// ── 2. 候選與預設勾選 ───────────────────────────────────────────
test("原始快照的候選依分類挑出且預設勾選", () => {
  // 角色快速鍵（只要角色）＝ CA 的 role 模式：專名預勾、通用特徵不勾
  const p = plan(srcA, ["character"], { sel: [], posText: "" }, { role: true });
  assert.ok(cand(p, "amora (amora)"));
  assert.equal(cand(p, "amora (amora)").checked, true);
  assert.equal(cand(p, "cat ears").checked, false, "通用特徵在角色模式下預設不勾");
});

test("手動選分類（沒有用角色快速鍵）時沿用 CA 的一般預設", () => {
  const p = plan(srcA, ["character"], { sel: [], posText: "" }, { role: false });
  assert.equal(cand(p, "cat ears").checked, true, "與 CA 一致：明確選分類時不額外排除");
});

test("推定資料候選預設全部不勾", () => {
  const p = plan(srcRecon, ["character"], { sel: [], posText: "" });
  assert.ok(p.candidates.length > 0);
  p.candidates.forEach(c => assert.equal(c.checked, false, "推定資料必須逐項確認"));
});

test("只取來源圖片的候選，不混入目前提示詞", () => {
  const p = plan(srcA, ["character"], { sel: [{ t: "1girl" }], posText: "" });
  assert.ok(p.candidates.every(c => c.id.startsWith("imgA::")), "候選必須只來自來源圖");
});

// ── 3. 去重 ─────────────────────────────────────────────────────
test("long hair 與 long_hair 視為同一個標籤", () => {
  const dup = { image_id: "imgD", sel_present: 1, sel: [{ t: "long hair" }, { t: "long_hair" }],
                category_apply_source: "original", extra_present: 0 };
  const p = plan(dup, ["character"], { sel: [], posText: "" });
  const hits = p.candidates.filter(c => c.key === "long hair");
  assert.equal(hits.length, 1, "同一來源內重複只留一個候選");
});

test("#pos 已存在的標籤視為已存在且不勾", () => {
  const p = plan(srcA, ["character"], { sel: [], posText: "long hair, soft light" });
  const c = cand(p, "long hair");
  assert.ok(c);
  assert.equal(c.exists, true);
  assert.equal(c.checked, false);
});

test("目前標籤列已存在的標籤視為已存在且不勾", () => {
  const p = plan(srcB, ["clothing"], { sel: [{ t: "sailor uniform" }], posText: "" });
  const c = cand(p, "sailor uniform");
  assert.equal(c.exists, true);
  assert.equal(c.checked, false);
  const c2 = cand(p, "shirt");
  assert.equal(c2.exists, false);
  assert.equal(c2.checked, true);
});

test("已存在與不可加入的項目不會進入提交清單", () => {
  const p = plan(srcB, ["clothing"], { sel: [{ t: "sailor uniform" }], posText: "" });
  const list = api.cpSubmitList(p);
  assert.deepEqual(plain(list.add), ["shirt"]);
});

// ── 4. 候選 ID 含來源 image_id，A/B 同名標籤狀態獨立 ─────────────
test("A、B 來源相同標籤的候選 ID 不同", () => {
  const pa = plan(srcA, ["clothing"], { sel: [], posText: "" });
  const pb = plan(srcB, ["clothing"], { sel: [], posText: "" });
  const a = cand(pa, "sailor uniform");
  const b = cand(pb, "sailor uniform");
  assert.ok(a && b);
  assert.notEqual(a.id, b.id);
  assert.ok(a.id.startsWith("imgA::") && b.id.startsWith("imgB::"));
});

test("A 的手動勾選不會影響 B 的候選", () => {
  const overrides = new Map();
  const pa = plan(srcA, ["clothing"], { sel: [], posText: "" }, { overrides });
  const a = cand(pa, "sailor uniform");
  overrides.set(a.id, false);              // 使用者取消 A 的那一項
  const pa2 = plan(srcA, ["clothing"], { sel: [], posText: "" }, { overrides });
  assert.equal(cand(pa2, "sailor uniform").checked, false, "A 的取消要生效");
  const pb = plan(srcB, ["clothing"], { sel: [], posText: "" }, { overrides });
  const b = cand(pb, "sailor uniform");
  assert.equal(b.checked, true, "B 的勾選狀態不可被 A 污染");
});

test("A 加入後，B 的候選依最新 Prompt 重新判定為已存在", () => {
  const before = plan(srcB, ["clothing"], { sel: [], posText: "" });
  assert.equal(cand(before, "sailor uniform").exists, false);
  const after = plan(srcB, ["clothing"],
    { sel: [{ t: "sailor uniform" }], posText: "" });
  assert.equal(cand(after, "sailor uniform").exists, true);
  assert.equal(cand(after, "sailor uniform").checked, false);
});

// ── 5. 同分類提醒（中性） ───────────────────────────────────────
test("同分類提醒是中性提示，不自動取消也不刪任何東西", () => {
  const p = plan(srcB, ["clothing"], { sel: [{ t: "black dress" }], posText: "" });
  const c = cand(p, "sailor uniform");
  assert.equal(c.sameCat, true, "目前提示詞已有同分類的 black dress");
  assert.ok(c.sameCatWith.includes("black dress"));
  assert.equal(c.checked, true, "只是提醒，不可自動取消勾選");
  assert.equal(p.currentSel.length, 1, "不可移除目前提示詞的內容");
  assert.ok(api.CP_SAME_CAT_NOTE.includes("請確認是否適合一起使用"));
  assert.ok(!/互斥|衝突|確定/.test(api.CP_SAME_CAT_NOTE), "不可用斷言式文案");
});

test("#pos 的自由文字也納入同分類判斷", () => {
  const p = plan(srcB, ["clothing"], { sel: [], posText: "black dress" });
  const c = cand(p, "sailor uniform");
  assert.equal(c.sameCat, true, "#pos 的 black dress 與候選同為 clothing");
  assert.ok(c.sameCatWith.includes("black dress"));
  assert.equal(c.checked, true, "提醒不可自動取消勾選");
  assert.equal(p.currentSel.length, 0, "不可因為提醒而動到目前標籤列");
});

test("#pos 的未知自由文字不得憑空推定分類", () => {
  const p = plan(srcB, ["clothing"], { sel: [], posText: "柔和的晨光" });
  const c = cand(p, "sailor uniform");
  assert.equal(c.sameCat, false, "未知文字不可讓候選被誤判為同分類");
  assert.equal(c.sameCatWith.length, 0);
  assert.equal(c.checked, true);
});

test("#pos 已有與候選相同的標籤時仍維持已存在判斷", () => {
  const p = plan(srcB, ["clothing"], { sel: [], posText: "sailor uniform" });
  const c = cand(p, "sailor uniform");
  assert.equal(c.exists, true);
  assert.equal(c.checked, false);
  assert.equal(c.sameCat, false, "同一個標籤不應自我提醒");
  assert.deepEqual(plain(api.cpSubmitList(p).add), ["shirt"], "重複標籤不可進入提交清單");
});

test("不同分類不會產生同分類提醒", () => {
  const p = plan(srcC, ["pose"], { sel: [{ t: "black dress" }], posText: "" });
  p.candidates.forEach(c => assert.equal(c.sameCat, false));
});

// ── 6. 補充描述 ─────────────────────────────────────────────────
test("補充描述預設關閉時不動目前內容", () => {
  const r = api.cpExtraPlan("soft lighting", "yellow dress", false);
  assert.equal(r.enabled, false);
  assert.equal(r.text, "soft lighting");
  assert.equal(r.added, 0);
});

test("明確開啟時保留舊文字並去重", () => {
  const r = api.cpExtraPlan("soft lighting", "yellow dress", true);
  assert.equal(r.text, "soft lighting, yellow dress");
  assert.equal(r.added, 1);
  const again = api.cpExtraPlan("soft lighting, yellow dress", "yellow dress", true);
  assert.equal(again.text, "soft lighting, yellow dress", "重複的補充描述不可重複加入");
  assert.equal(again.added, 0);
});

// ── 7. 提交：只呼叫 addTags ─────────────────────────────────────
test("提交只呼叫 addTags，絕不呼叫 restore", () => {
  const calls = [];
  const fakeTags = {
    addTags(list) { calls.push(["addTags", list.slice()]); return list.length; },
    restore() { calls.push(["restore", []]); throw new Error("不可呼叫 restore"); }
  };
  const n = api.cpCommitTags(["amora (amora)", "sailor uniform"], fakeTags);
  assert.equal(n, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "addTags");
  assert.deepEqual(calls[0][1], ["amora (amora)", "sailor uniform"]);
});

test("提交空清單時不呼叫任何寫入", () => {
  const calls = [];
  const fakeTags = { addTags(l) { calls.push(l); return 0; } };
  assert.equal(api.cpCommitTags([], fakeTags), 0);
  assert.equal(calls.length, 0);
});

// ── 8. 預覽期間提示詞改變 → 提交前重算 ─────────────────────────
test("預覽期間提示詞改變，提交前重算後結果不同", () => {
  const before = plan(srcB, ["clothing"], { sel: [], posText: "" });
  assert.deepEqual(plain(api.cpSubmitList(before).add), ["sailor uniform", "shirt"]);
  const after = plan(srcB, ["clothing"], { sel: [{ t: "sailor uniform" }], posText: "" });
  assert.deepEqual(plain(api.cpSubmitList(after).add), ["shirt"]);
});

// ── 9. 權重 ─────────────────────────────────────────────────────
test("權重一律 1，不帶入來源權重", () => {
  const p = plan(srcA, ["character"], { sel: [], posText: "" }, { role: true });
  const c = cand(p, "long hair");
  assert.equal(c.w, 1, "來源權重 1.5 不可帶入");
  p.candidates.forEach(x => assert.equal(x.w, 1));
  assert.deepEqual(plain(api.cpSubmitList(p).add), ["amora (amora)"]);
});

// ── 10. 統計 ───────────────────────────────────────────────────
test("統計分別計算即將加入／已存在／需確認／同分類", () => {
  const p = plan(srcA, ["character", "clothing"], { sel: [{ t: "black dress" }], posText: "long hair" });
  const s = api.cpStats(p);
  assert.equal(s.exists, 1, "long hair 已在 #pos 裡");
  assert.ok(s.ambiguous >= 1, "cat ears 屬通用特徵需確認");
  assert.ok(s.sameCat >= 1, "sailor uniform 與 black dress 同為 clothing");
  assert.equal(s.add + s.exists + s.blocked, s.total);
});

let passed = 0;
for (const [name, fn] of tests) {
  await fn();
  passed++;
  console.log("PASS " + name);
}
console.log(passed + " history compose planner checks passed");
