// history_compose_ui_test.mjs — 素材增量組合（加入素材…）的 UI 層隔離測試
//
// 純資料 + stub DOM：載入 category_apply_core.js，再從 app.js 抽出 planner 與 UI 區段，於 vm 內執行。
// 不開瀏覽器、不連服務、不碰正式 DB／localStorage／GPU。
// 執行：node devtools/history_compose_ui_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
// 分類套用的純資料層已自 app.js 外移成獨立檔案：改為載入 category_apply_core.js，
// 再解構出後面三段（WD14 planner、COMPOSE_PLANNER、COMPOSE_UI）會用到的同名函式。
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
  sliceSection("/* ==== COMPOSE_PLANNER_START", "/* ==== COMPOSE_PLANNER_END") + "\n" +
  sliceSection("/* ==== COMPOSE_UI_START", "/* ==== COMPOSE_UI_END");

const CAT_SETS = {
  character: new Set(["amora (amora)", "1girl", "long hair", "cat ears", "school uniform"]),
  clothing: new Set(["sailor uniform", "shirt", "short skirt", "thighhighs", "black dress"]),
  pose: new Set(["sitting", "standing", "from above", "bent over"])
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

const ITEM_A = {
  image_id: "imgA", filename: "amora.png", url: "/api/history/image/imgA",
  sel_present: 1, sel: [{ t: "amora (amora)", w: 1 }, { t: "cat ears", w: 1 }],
  extra_present: 1, extra: "yellow dress", category_apply_source: "original"
};
const ITEM_B = {
  image_id: "imgB", filename: "sailor.png", url: "/api/history/image/imgB",
  sel_present: 1, sel: [{ t: "sailor uniform", w: 1 }, { t: "shirt", w: 1 }],
  extra_present: 0, category_apply_source: "original"
};
const ITEM_RECON = {
  image_id: "imgR", filename: "old.png", url: "/api/history/image/imgR",
  sel_present: 0, sel: [{ t: "ghost", w: 1 }],
  category_apply_source: "reconstructed",
  category_apply_sel: [{ t: "1girl", w: 1 }],
  extra_present: 0
};
const ITEM_BAD = {
  image_id: "imgU", filename: "broken.png", url: "/api/history/image/imgU",
  sel_present: 0, sel: [{ t: "ghost", w: 1 }],
  category_apply_source: "unavailable", extra_present: 0
};

function el(id) {
  const e = {
    id, innerHTML: "", textContent: "", value: "", checked: false, disabled: false,
    hidden: false, dataset: {}, _onclick: null,
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, v) {
        if (v === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); }
        else if (v) this._s.add(c); else this._s.delete(c);
      }
    },
    focus() {}, addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }
  };
  Object.defineProperty(e, "onclick", {
    get() { return e._onclick; }, set(fn) { e._onclick = fn; }
  });
  return e;
}

function fixture(options = {}) {
  const calls = {
    openModal: [], closeModal: 0, closeLightbox: 0, toast: [], api: [],
    addTags: [], restore: [], storage: [], syncGo: 0, updateWarn: 0
  };
  const els = {};
  for (const id of ["modalBody", "cpSourceList", "cpSearchInput", "cpSearchBtn", "cpSearchClear",
    "cpSearchStatus", "cpSearchResults", "cpPresets", "cpCats", "cpSourceNote", "cpCandidates",
    "cpCurrentTags", "cpAfterTags", "cpStats", "cpExtra", "cpExtraText", "cpExtraPreview",
    "cpAdd", "cpDone", "pos"]) els[id] = el(id);

  let sel = (options.sel || []).slice();
  const apiRoutes = options.routes || null;
  const holds = [];

  const context = {
    window: {
      TagCategories,
      Tags: {
        snapshot() { return JSON.parse(JSON.stringify(sel)); },
        selected() { return sel; },
        addTags(list) { calls.addTags.push(list.slice()); list.forEach(t => sel.push({ t, w: 1 })); return list.length; },
        restore(list) { calls.restore.push(list); sel = list.slice(); return true; },
        isAdult() { return false; },
        matchTag() { return null; }
      }
    },
    $: (id) => els[id] || null,
    esc: (s) => String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
    toast: (msg, kind) => { calls.toast.push({ msg: String(msg), kind: kind || "" }); },
    openModal: (title, html) => { calls.openModal.push({ title, html }); },
    closeModal: () => { calls.closeModal++; },
    closeLightbox: () => { calls.closeLightbox++; },
    historyApi: async (p) => {
      calls.api.push(p);
      if (options.hold) {
        return await new Promise(resolve => { holds.push(() => resolve(route(p))); });
      }
      return route(p);
    },
    localStorage: { setItem: (k, v) => calls.storage.push([k, v]) },
    updateWarn() { calls.updateWarn++; },
    syncGo() { calls.syncGo++; },
    caCatName(c) { return (TagCategories.categories && TagCategories.categories[c]) || c; },
    JSON, Object, Array, Set, Map, String, Number, Boolean, Promise, Error, Math, Date,
    URLSearchParams, encodeURIComponent, console
  };
  function route(p) {
    if (apiRoutes) return apiRoutes(p);
    if (/[?&]q=/.test(p)) {
      return { ok: true, history: { items: [ITEM_B].slice(), nextCursor: "1|imgB", count: 1 } };
    }
    return { ok: true, history: { items: [], nextCursor: null, count: 0 } };
  }
  vm.runInNewContext(
    section + "\nthis.api = { cpOpen, cpRender, cpAddSource, cpRemoveSource, cpSearch, cpSearchMore," +
    " cpToggleCat, cpPreset, cpToggleCandidate, cpSubmit, cpOnClick, cpOnChange, cpOnKeydown, COMPOSE };",
    context);
  return { context, calls, els, release: () => { const h = holds.shift(); if (h) h(); } };
}

const tests = [];
function test(name, fn) { tests.push([name, fn]); }
// vm 內建立的陣列屬於另一個 realm，deepStrictEqual 會誤判；比對前先轉成純 JSON 值。
function plain(v) { return JSON.parse(JSON.stringify(v)); }

// ── 開啟與初始來源 ─────────────────────────────────────────────
test("從燈箱開啟時建立來源 A 並開啟獨立 modal", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  assert.equal(f.calls.openModal.length, 1);
  assert.equal(f.calls.openModal[0].title, "加入素材（增量）");
  assert.equal(f.context.api.COMPOSE.sources.length, 1);
  assert.equal(f.context.api.COMPOSE.sources[0].image_id, "imgA");
  assert.equal(f.context.api.COMPOSE.activeId, "imgA");
  assert.ok(f.calls.openModal[0].html.includes("只會新增素材，不會移除你已選的標籤"));
});

test("燈箱來源的資料不可用時不會成為來源，並有白話提示", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_BAD);
  assert.equal(f.context.api.COMPOSE.sources.length, 0);
  const r = f.context.api.cpAddSource(ITEM_BAD);
  assert.equal(r, false);
  assert.ok(f.calls.toast.some(t => t.msg.includes("缺少可用標籤資料")));
});

test("推定資料來源會顯示既有警語且候選預設不勾", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_RECON);
  f.context.api.cpToggleCat("character");
  assert.ok(f.els.cpSourceNote.innerHTML.includes("推定資料"));
  assert.ok(f.els.cpSourceNote.innerHTML.includes("無法分辨原始標籤"));
  assert.ok(!/ rev-tag on/.test(f.els.cpCandidates.innerHTML), "推定資料候選不可預設勾選");
});

// ── 來源搜尋 ─────────────────────────────────────────────────────
test("搜尋歷史圖片使用自己的狀態，不動既有歷史搜尋", async () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  await f.context.api.cpSearch("sailor");
  assert.equal(f.calls.api.length, 1);
  assert.ok(f.calls.api[0].includes("q=sailor"));
  assert.equal(f.context.api.COMPOSE.items.length, 1);
  assert.equal(f.context.api.COMPOSE.items[0].image_id, "imgB");
  assert.equal(f.context.S, undefined, "不得把狀態塞進 S");
});

test("搜尋結果可加入為來源 B、C，且同一張圖不可重複加入", async () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  await f.context.api.cpSearch("sailor");
  assert.equal(f.context.api.cpAddSource(f.context.api.COMPOSE.items[0]), true);
  assert.equal(f.context.api.COMPOSE.sources.length, 2);
  assert.equal(f.context.api.cpAddSource(f.context.api.COMPOSE.items[0]), false, "不可重複加入同一張");
  assert.equal(f.context.api.COMPOSE.sources.length, 2);
});

test("搜尋競態：舊查詢晚到不會覆蓋新查詢", async () => {
  const f = fixture({ hold: true, routes: (p) => {
    const q = /q=([^&]*)/.exec(p);
    return { ok: true, history: { items: [{ image_id: "img" + (q ? q[1] : "x"), filename: "f.png",
      url: "/u", sel_present: 1, sel: [{ t: "1girl" }], extra_present: 0 }], nextCursor: null, count: 1 } };
  } });
  f.context.api.cpOpen(ITEM_A);
  const first = f.context.api.cpSearch("old");
  const second = f.context.api.cpSearch("new");
  f.release();               // 舊查詢先回來
  await first;
  f.release();               // 新查詢再回來
  await second;
  assert.equal(f.context.api.COMPOSE.items[0].image_id, "imgnew");
});

test("載入更多沿用目前關鍵字與 cursor", async () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  await f.context.api.cpSearch("sailor");
  f.calls.api.length = 0;
  await f.context.api.cpSearchMore();
  assert.equal(f.calls.api.length, 1);
  assert.ok(f.calls.api[0].includes("q=sailor"));
  assert.ok(f.calls.api[0].includes("cursor="));
});

// ── 來源切換與移除 ─────────────────────────────────────────────
test("來源可切換，移除來源只影響該來源自己的狀態", async () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  await f.context.api.cpSearch("sailor");
  f.context.api.cpAddSource(f.context.api.COMPOSE.items[0]);
  f.context.api.cpRemoveSource("imgB");
  assert.equal(f.context.api.COMPOSE.sources.length, 1);
  assert.equal(f.context.api.COMPOSE.activeId, "imgA");
  assert.equal(f.calls.restore.length, 0, "移除來源絕不可還原整組選取");
  assert.equal(f.calls.addTags.length, 0, "移除來源不可動目前提示詞");
});

// ── 分類與候選 ───────────────────────────────────────────────────
test("分類可多選，快速鍵可一次設定分類", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  assert.equal(f.context.api.COMPOSE.cats.has("character"), true);
  f.context.api.cpToggleCat("clothing");
  assert.equal(f.context.api.COMPOSE.cats.has("clothing"), true);
  f.context.api.cpPreset("pose");
  assert.equal(f.context.api.COMPOSE.cats.has("pose"), true);
  assert.equal(f.context.api.COMPOSE.cats.has("character"), false);
  assert.ok(f.els.cpPresets.innerHTML.includes("只要角色"));
  assert.ok(f.els.cpPresets.innerHTML.includes("只要服裝"));
  assert.ok(f.els.cpPresets.innerHTML.includes("只要姿勢"));
});

test("候選 chip 可勾選與取消，且預覽同步更新", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  assert.ok(f.els.cpCandidates.innerHTML.includes("amora (amora)"));
  assert.ok(f.els.cpAfterTags.textContent.includes("amora (amora)"));
  // 取消勾選
  f.context.api.cpToggleCandidate("imgA::amora (amora)");
  assert.ok(!f.els.cpAfterTags.textContent.includes("amora (amora)"));
  // 再勾回來
  f.context.api.cpToggleCandidate("imgA::amora (amora)");
  assert.ok(f.els.cpAfterTags.textContent.includes("amora (amora)"));
});

// ── 補充描述 ─────────────────────────────────────────────────────
test("補充描述預設關閉，來源沒有補充描述時不提供選項", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  assert.equal(f.els.cpExtra.checked, false);
  assert.equal(f.context.api.COMPOSE.extraInclude, false);
  assert.ok(f.els.cpExtraPreview.textContent.includes("不會變動"));
  assert.ok(f.els.cpExtraText.textContent.includes("yellow dress"));
});

test("明確開啟補充描述後才會變更", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  f.els.cpExtra.checked = true;
  f.context.api.cpOnChange({ target: f.els.cpExtra });
  assert.equal(f.context.api.COMPOSE.extraInclude, true);
  assert.ok(f.els.cpExtraPreview.textContent.includes("yellow dress"));
});

// ── 確認加入 ─────────────────────────────────────────────────────
test("確認後呼叫 addTags，內容正確且 modal 不關閉", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  f.context.api.cpSubmit();
  assert.equal(f.calls.addTags.length, 1);
  assert.deepEqual(plain(f.calls.addTags[0]), ["amora (amora)", "cat ears"]);
  assert.equal(f.calls.restore.length, 0, "絕不可呼叫 restore");
  assert.equal(f.calls.closeModal, 0, "加入一次不關閉 modal");
  assert.ok(f.calls.toast.some(t => t.msg.includes("已加入目前提示詞")));
  assert.equal(f.context.api.COMPOSE.sources[0].added.length, 2);
});

test("確認前會依最新提示詞重算，重複標籤略過", () => {
  const f = fixture({ sel: [{ t: "cat ears", w: 1 }] });
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  f.context.api.cpSubmit();
  assert.equal(f.calls.addTags.length, 1);
  assert.deepEqual(plain(f.calls.addTags[0]), ["amora (amora)"], "已存在的標籤不可重複加入");
});

test("來源沒有可加內容時不呼叫 addTags", () => {
  const f = fixture({ sel: [{ t: "amora (amora)" }, { t: "cat ears" }] });
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  f.context.api.cpSubmit();
  assert.equal(f.calls.addTags.length, 0);
  assert.ok(f.calls.toast.some(t => t.msg.includes("沒有新增內容")));
});

test("關閉／取消不修改目前提示詞", () => {
  const f = fixture();
  f.context.api.cpOpen(ITEM_A);
  f.context.api.cpToggleCat("character");
  f.context.api.cpRender();
  assert.equal(f.calls.addTags.length, 0);
  assert.equal(f.calls.restore.length, 0);
});

// ── XSS ─────────────────────────────────────────────────────────
test("動態文字都經過 escape", () => {
  const f = fixture();
  const nasty = {
    image_id: "imgX", filename: '<img src=x onerror=bad>', url: "/api/history/image/imgX",
    sel_present: 1, sel: [{ t: '<b>1girl</b>' }], extra_present: 0,
    category_apply_source: "original"
  };
  f.context.api.cpOpen(nasty);
  // 不在分類表中的標籤只在選了「其他」分類時才會出現在候選
  f.context.api.cpToggleCat("other");
  assert.ok(!f.els.cpSourceList.innerHTML.includes("<img src=x onerror=bad>"));
  assert.ok(f.els.cpSourceList.innerHTML.includes("&lt;img src=x onerror=bad&gt;"));
  assert.ok(!f.els.cpCandidates.innerHTML.includes("<b>1girl</b>"));
  assert.ok(f.els.cpCandidates.innerHTML.includes("&lt;b&gt;1girl&lt;/b&gt;"));
});

// ── 靜態契約：不得呼叫 restore ──────────────────────────────────
test("COMPOSE UI 區段完全沒有呼叫 Tags.restore", () => {
  const ui = sliceSection("/* ==== COMPOSE_UI_START", "/* ==== COMPOSE_UI_END");
  assert.ok(!/Tags\.restore/.test(ui), "素材增量路徑不可呼叫 restore");
  assert.ok(!/restore\(/.test(ui), "素材增量路徑不可呼叫任何 restore");
});

let passed = 0;
for (const [name, fn] of tests) {
  await fn();
  passed++;
  console.log("PASS " + name);
}
console.log(passed + " history compose UI checks passed");
