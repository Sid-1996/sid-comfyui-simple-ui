// conflict_history_recompute.mjs — 以正式歷史 DB 的唯讀副本離線重算衝突
// 用法：node devtools/conflict_history_recompute.mjs [history_rows.json]
// 預設：C:\ComfyUI\tmp\diag\history_rows.json（由唯讀複製的 history.sqlite3 轉出）
//
// 三種算法並列，方便對照前一份設計文件的估算：
//   A) 提示詞文字掃描：與 docs/tag-fusion-pipeline-design.md 的 32+24+35 同口徑
//   B) 真實程式碼重算（全部紀錄）：提示詞切成標籤後餵進 PromptComposer.detectConflicts
//   C) 真實程式碼重算（有 sel 的紀錄）：用 sel_json + loras_json 還原來源，帶來源標記
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DUMP = process.argv[2] || "C:\\ComfyUI\\tmp\\diag\\history_rows.json";

const ctx = {};
ctx.window = ctx;
["prompt_core.js", "tag_categories.js", "tag_semantics.js"].forEach(function (f) {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx);
});
const P = ctx.PromptComposer;
const Dict = { tr: function (s) { return String(s); }, leftover: function () { return []; } };

const rows = JSON.parse(fs.readFileSync(DUMP, "utf8"));

function tokens(prompt) {
  return String(prompt || "").split(",").map(function (t) {
    return t.trim().replace(/^\((.*)\)$/, "$1").split(":")[0].trim();
  }).filter(Boolean);
}

// ── A) 提示詞文字掃描（與設計文件同口徑）────────────────────
const A = { total: rows.length, eyes: 0, nsfw: 0, count: 0, hairlen: 0, haircolor: 0, union: 0 };
rows.forEach(function (r) {
  const low = String(r.prompt || "").toLowerCase();
  if (low.indexOf("purple eyes") >= 0 && low.indexOf("blue eyes") >= 0) A.eyes++;
  if (low.indexOf("censored") >= 0 && low.indexOf("uncensored") >= 0) A.nsfw++;
  if (low.indexOf("1girl") >= 0 && low.indexOf("1boy") >= 0) A.count++;
  if (low.indexOf("blonde hair") >= 0 && low.indexOf("long hair") >= 0) A.hairlen++;
  if (low.indexOf("black hair") >= 0 && low.indexOf("blonde hair") >= 0) A.haircolor++;
  const e = low.indexOf("purple eyes") >= 0 && low.indexOf("blue eyes") >= 0;
  const n = low.indexOf("censored") >= 0 && low.indexOf("uncensored") >= 0;
  const c = low.indexOf("1girl") >= 0 && low.indexOf("1boy") >= 0;
  if (e || n || c) A.union++;
});

// ── B) 真實程式碼重算（全部紀錄）──────────────────────────
const B = { total: rows.length, flagged: 0, hardRecords: 0, softOnlyRecords: 0, byType: {}, byKind: {}, byTypeRecords: {}, clean: 0, cleanSamples: [] };
rows.forEach(function (r) {
  const model = P.derivePromptModel({
    sel: tokens(r.prompt).map(function (t) { return { t: t, w: 1 }; }),
    extra: "", loras: [], qualityTags: false, negativeRaw: ""
  }, { Dict });
  const res = P.compose(model);
  if (!res.conflicts.length) {
    B.clean++;
    if (B.cleanSamples.length < 6) B.cleanSamples.push({ id: r.image_id, prompt: r.prompt });
    return;
  }
  B.flagged++;
  if (res.conflicts.some(function (c) { return c.level === "hard"; })) B.hardRecords++;
  else B.softOnlyRecords++;
  res.conflicts.forEach(function (c) {
    const k = c.kind + "/" + c.level;
    B.byType[k] = (B.byType[k] || 0) + 1;
    B.byKind[c.kind] = (B.byKind[c.kind] || 0) + 1;
    if (!B.byTypeRecords[k]) B.byTypeRecords[k] = [];
    if (B.byTypeRecords[k].indexOf(r.image_id) < 0) B.byTypeRecords[k].push(r.image_id);
  });
});

// ── C) 真實程式碼重算（有 sel 的紀錄，帶來源）──────────────
const C = { rows: 0, flagged: 0, byType: {}, byKind: {}, mix: [], mixFine: 0, mixCoarse: 0, hard: [] };
rows.forEach(function (r) {
  let sel = [], loras = [];
  try { sel = r.sel_json ? JSON.parse(r.sel_json) : []; } catch (e) { sel = []; }
  try { loras = r.loras_json ? JSON.parse(r.loras_json) : []; } catch (e) { loras = []; }
  if (!sel.length) return;
  C.rows++;
  const model = P.derivePromptModel({
    sel: sel, extra: r.extra_raw || "", loras: loras, qualityTags: false, negativeRaw: r.neg || ""
  }, { Dict });
  const res = P.compose(model);
  if (!res.conflicts.length) return;
  C.flagged++;
  res.conflicts.forEach(function (c) {
    const k = c.kind + "/" + c.level;
    C.byType[k] = (C.byType[k] || 0) + 1;
    C.byKind[c.kind] = (C.byKind[c.kind] || 0) + 1;
    if (c.kind === "character_settings_mix") {
      C.mix.push({ id: r.image_id, why: c.why, kinds: c.kinds || [] });
      if ((c.kinds || []).length) C.mixFine++;
      else C.mixCoarse++;
    }
    if (c.level === "hard") C.hard.push({ id: r.image_id, why: c.why });
  });
});

Object.keys(B.byTypeRecords).forEach(function (k) { B.byTypeRecords[k] = B.byTypeRecords[k].length; });
console.log(JSON.stringify({ A: A, B: B, C: C }, null, 2));