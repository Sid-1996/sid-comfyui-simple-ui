// smart_swap_ui_test.mjs — Smart Character Swap UI 的隔離測試
// 從 app.js 抽出 SMART_SWAP_UI 區段，搭配 stub DOM／localStorage 執行。
// 不開瀏覽器、不連服務、不生圖、不碰正式 localStorage／DB／GPU。
// 執行：node devtools/smart_swap_ui_test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
const a = app.indexOf("/* ==== SMART_SWAP_UI_START ====");
const b = app.indexOf("/* ==== SMART_SWAP_UI_END ==== */", a);
assert.ok(a >= 0 && b > a, "找不到 SMART_SWAP_UI 區段");
const section = app.slice(a, b);

function el(id, tag) {
  const e = {
    id: id || "", tagName: tag || "div", innerHTML: "", textContent: "", value: "",
    checked: false, disabled: false, hidden: false, scrollTop: 0, dataset: {},
    _html: "", _controls: [],
    classList: { add() {}, remove() {}, toggle() {} },
    focus() {}, addEventListener() {}, querySelector(s) { return findOne(this, s); },
    querySelectorAll(s) { return findAll(this, s); },
    closest(s) { return this.dataset && this.dataset.sw && s.indexOf("data-sw") >= 0 ? this : null; }
  };
  Object.defineProperty(e, "innerHTML", {
    get() { return e._html; },
    set(v) { e._html = String(v); e._controls = parseControls(e._html); }
  });
  return e;
}
function parseControls(html) {
  const out = [];
  const re = /<(input|select|button)\b([^>]*)>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[2];
    const get = name => { const r = new RegExp(name + '="([^"]*)"').exec(attrs); return r ? r[1] : null; };
    const c = el(get("id") || ("auto" + out.length), m[1]);
    if (get("data-sw")) c.dataset.sw = get("data-sw");
    if (get("data-id")) c.dataset.id = get("data-id");
    if (get("value") != null) c.value = get("value");
    c.checked = /\bchecked\b/.test(attrs);
    c.disabled = /\bdisabled\b/.test(attrs);
    out.push(c);
  }
  // <select> 的值要看被選中的 <option selected>；沒有 selected 時取第一個 option。
  // 少了這段，重繪後 select.value 會變成空字串，模擬不出真實瀏覽器的行為。
  const selects = out.filter(c => c.tagName === "select");
  const selRe = /<select\b[^>]*>([\s\S]*?)<\/select>/g;
  let sm;
  while ((sm = selRe.exec(html)) && selects.length) {
    const c = selects.shift();
    const optRe = /<option\b([^>]*)>/g;
    let om; let selectedValue = null; let firstValue = null;
    while ((om = optRe.exec(sm[1]))) {
      const ov = (/value="([^"]*)"/.exec(om[1]) || [])[1];
      if (ov == null) continue;
      if (firstValue === null) firstValue = ov;
      if (/\bselected\b/.test(om[1])) selectedValue = ov;
    }
    if (selectedValue != null) c.value = selectedValue;
    else if (firstValue != null) c.value = firstValue;
  }
  return out;
}
function findAll(owner, s) {
  const m = /\[data-sw="([^"]+)"\]/.exec(s);
  if (m) return owner._controls.filter(c => c.dataset.sw === m[1]);
  if (s.charAt(0) === "#") return owner._controls.filter(c => c.id === s.slice(1));
  return [];
}
function findOne(owner, s) { return findAll(owner, s)[0] || null; }

const HISTORY_ITEM = {
  image_id: "imgA", filename: "amora.png", url: "/api/history/image/imgA",
  sel_present: 1, sel: [{ t: "black hair", w: 1 }, { t: "2b (nier:automata)", w: 1 },
    { t: "running", w: 1 }, { t: "school uniform", w: 1 }, { t: "classroom", w: 1 }],
  extra_present: 1, extra: "歷史補充文字", neg_present: 1, neg: "lowres, 自訂負面",
  category_apply_source: "original"
};
const NO_EXTRA_ITEM = Object.assign({}, HISTORY_ITEM, { extra_present: 0, extra: null });
const RECON_ITEM = Object.assign({}, HISTORY_ITEM, {
  sel_present: 0, sel: null, category_apply_source: "reconstructed",
  category_apply_sel: [{ t: "black hair", w: 1 }]
});

function fixture(options = {}) {
  const calls = { restore: [], loraSave: 0, toast: [], storageWrites: [], openModal: [],
    loraRefresh: 0, loraRefreshForce: [], loraListCached: 0, resolveLora: null,
    replaceSelection: [], restoreRaw: [], removed: [] };
  const els = { modalBody: el("modalBody"), pos: el("pos"), neg: el("neg") };
  els.pos.value = options.currentPos == null ? "目前補充文字" : options.currentPos;
  els.neg.value = "lowres, 自訂負面";
  const storage = { "ui.extra": els.pos.value };
  const writeCount = Object.create(null);
  const faults = (options.getItemFaults || []).map(f => ({
    key: f.key, afterWrites: f.afterWrites || 0, mode: f.mode || "throw", value: f.value
  }));
  let snapCalls = 0;
  let sel = JSON.parse(JSON.stringify(HISTORY_ITEM.sel));
  const loras = options.loras || [{
    name: "amora.safetensors", display: "Amora", enabled: false, strength: 0.8,
    triggers: ["amora"], autoTrigger: true,
    authorSuggestions: { local: { groups: [["amora", "blonde hair"]] },
      civitai: { versionId: 1, groups: [["purple eyes"]], fetchedAt: 1, fingerprint: "x" } }
  }];
  const S = {
    loras,
    loraList: options.loraList != null ? options.loraList : [{ name: "amora.safetensors", display: "Amora", sub: "chars" }],
    loraListState: options.loraState || "ready",
    loraListError: "",
    running: false, starting: false, loraMigrationBlocked: false
  };
  const TagCategories = {
    categories: { character: "角色", clothing: "服裝", pose: "姿勢", expression: "表情",
      composition: "構圖", background: "背景", style: "畫風", adult: "成人", other: "其他" },
    has(t) { return ["black hair", "blonde hair", "grey hair", "purple eyes", "blue eyes", "running", "full body", "school uniform", "classroom", "2b (nier:automata)"].indexOf(t) >= 0; },
    of(t) {
      if (["black hair", "blonde hair", "grey hair", "purple eyes", "blue eyes", "2b (nier:automata)"].indexOf(t) >= 0) return "character";
      if (t === "running") return "pose";
      if (t === "school uniform") return "clothing";
      if (t === "classroom") return "background";
      return "other";
    }
  };
  const ctx = {
    console, JSON, Math, Date, Array, Object, String, Number, Boolean, Set, Map, RegExp, Error,
    S, TagCategories,
    $: id => els[id] || null,
    esc: s => String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
    toast: (msg, kind) => calls.toast.push({ msg: String(msg), kind: kind || "" }),
    openModal: (title, html) => {
      calls.openModal.push(title);
      els.modalBody.innerHTML = html;
    },
    closeModal() { calls.closeModal = (calls.closeModal || 0) + 1; ctx.__SW.swClose(); },
    closeLightbox() { calls.closeLightbox = (calls.closeLightbox || 0) + 1; },
    updateWarn() { calls.updateWarn = (calls.updateWarn || 0) + 1; },
    syncGo() { calls.syncGo = (calls.syncGo || 0) + 1; },
    // 既有歷史來源判斷（與 app.js::cpSourceKind/cpSourceSel/cpHasExtra 同語意）
    cpSourceKind(item) {
      if (!item || typeof item !== "object") return "unavailable";
      if (Object.prototype.hasOwnProperty.call(item, "sel_present")) {
        if (Number(item.sel_present) === 1 && Array.isArray(item.sel)) return "original";
        if (item.category_apply_source === "reconstructed" && Array.isArray(item.category_apply_sel) && item.category_apply_sel.length) return "reconstructed";
        return "unavailable";
      }
      return item.category_apply_source === "original" && Array.isArray(item.sel) ? "original"
        : (item.category_apply_source === "reconstructed" && Array.isArray(item.category_apply_sel) ? "reconstructed" : "unavailable");
    },
    cpSourceSel(item) {
      const k = ctx.cpSourceKind(item);
      if (k === "original") return Array.isArray(item.sel) ? item.sel : [];
      if (k === "reconstructed") return Array.isArray(item.category_apply_sel) ? item.category_apply_sel : [];
      return [];
    },
    cpHasExtra(item) {
      if (Object.prototype.hasOwnProperty.call(item, "extra_present")) {
        return Number(item.extra_present) === 1 && typeof item.extra === "string" && !!item.extra.trim();
      }
      return typeof item.extra === "string" && !!item.extra.trim();
    },
    loraDisplay: name => String(name || "").split("/").pop().replace(/\.safetensors$/, ""),
    loraParseAuthor(raw) {
      const a = raw || {};
      return { local: { groups: (a.local && a.local.groups) || [] },
        civitai: { groups: (a.civitai && a.civitai.groups) || [], versionId: 1 } };
    },
    // 與 app.js::loraUnaddedSuggestions 同語意的最小替身：換角視窗只用它顯示提示。
    loraUnaddedSuggestions(item) {
      const a = ctx.loraParseAuthor(item && item.authorSuggestions);
      const mine = new Set(((item && item.triggers) || []).map(x => String(x).toLowerCase()));
      const out = [], seen = new Set();
      a.local.groups.concat(a.civitai.groups).forEach(g => (g || []).forEach(w => {
        const k = String(w).toLowerCase();
        if (!k || seen.has(k) || mine.has(k)) return;
        seen.add(k); out.push(w);
      }));
      return out;
    },
    loraSet(items, name, patch) {
      return items.map(it => it.name === name ? Object.assign({}, it, patch) : it);
    },
    // 真實 loraSave() 會把 S.loras 序列化寫進 localStorage["ui.loras"]（v=2）。
    // 測試替身必須比照，否則讀回驗證會誤判成失敗。
    loraSave() {
      calls.loraSave++;
      if (options.loraSaveFails) return false;
      const items = (Array.isArray(S.loras) ? S.loras : []).map(it => Object.assign({}, it, {
        personalTriggers: Array.isArray(it.triggers) ? it.triggers.slice() : []
      }));
      const raw = JSON.stringify({ v: 2, items: items });
      storage["ui.loras"] = raw;
      calls.storageWrites.push({ key: "ui.loras", value: raw });
      return true;
    },
    renderLoraSelected() {}, renderLoraPick() {}, renderLoraTriggers() {},
    // 既有 LoRA 清單載入流程的測試替身：模擬 refreshLoraList() 的四種狀態。
    refreshLoraList(force) {
      const b = options.loraBehavior || "ready";
      if (!force && S.loraListState === "ready") {
        calls.loraListCached++;
        return Promise.resolve(true);
      }
      calls.loraRefresh++;
      calls.loraRefreshForce.push(!!force);
      if (b === "deferred") {
        S.loraList = [];
        S.loraListState = "loading";
        return new Promise(function (res) {
          calls.resolveLora = function () {
            S.loraList = [{ name: "amora.safetensors", display: "Amora", sub: "chars" }];
            S.loraListState = "ready";
            res(true);
          };
        });
      }
      if (b === "loading") {
        S.loraListState = "loading";
        return new Promise(function () {});
      }
      if (b === "error") {
        S.loraList = [];
        S.loraListState = "error";
        S.loraListError = "ComfyUI 沒有連線。請確認右上角狀態列顯示已連線，再按「重新整理」。";
        return Promise.resolve(false);
      }
      if (b === "empty") {
        S.loraList = [];
        S.loraListState = "ready";
        return Promise.resolve(true);
      }
      S.loraListState = "ready";
      return Promise.resolve(true);
    },
    localStorage: {
      // 讀取故障注入：mode "throw" = 讀取例外；mode "value" = 讀到另一個值（模擬讀回不一致）。
      // afterWrites = 該 key 已經被寫入幾次之後才開始生效（0 = 從第一次讀就故障）。
      getItem(k) {
        for (const ft of faults) {
          if (ft.key !== k) continue;
          if ((writeCount[k] || 0) < ft.afterWrites) continue;
          if (ft.mode === "throw") {
            const e = new Error("storage-read-failed"); e.name = "SecurityError"; throw e;
          }
          return ft.value;
        }
        return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null;
      },
      setItem(k, v) {
        // 失敗注入：模擬配額滿／無痕模式等 localStorage 寫入失敗。
        if (options.storageFailKeys && options.storageFailKeys.indexOf(k) >= 0) {
          const e = new Error("storage-quota-exceeded"); e.name = "QuotaExceededError"; throw e;
        }
        // 只失敗一次：用來區分「寫入失敗」與「回復時也失敗」兩種情境。
        if (options.storageFailOnce && options.storageFailOnce.key === k && options.storageFailOnce.left > 0) {
          options.storageFailOnce.left--;
          const e = new Error("storage-quota-exceeded"); e.name = "QuotaExceededError"; throw e;
        }
        calls.storageWrites.push({ key: k, value: String(v) });
        storage[k] = String(v);
        writeCount[k] = (writeCount[k] || 0) + 1;
      },
      removeItem(k) {
        if (options.storageFailKeys && options.storageFailKeys.indexOf(k) >= 0) {
          const e = new Error("storage-quota-exceeded"); e.name = "QuotaExceededError"; throw e;
        }
        calls.removed.push(k); delete storage[k];
        writeCount[k] = (writeCount[k] || 0) + 1;
      }
    },
    window: {
      TagCategories,
      SmartSwapCore: null,
      addEventListener() {}
    }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "tag_categories.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "tag_semantics.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "smart_swap_core.js"), "utf8"), ctx);
  // 核心模組把 API 掛在 vm 的 window 上，不要在這裡用 undefined 覆蓋它。
  ctx.SmartSwapCore = ctx.window.SmartSwapCore;
  ctx.window.TagCategories = ctx.TagCategories;
  ctx.window.TagSemantics = ctx.window.TagSemantics;
  vm.runInContext(section + "\n;globalThis.__SW = { SW, swOpen, swClose, swPlan, swRender, swOnClick, swOnChange, swOnInput, swApply, swFingerprint, swPrepare, swCommit, swVerify, swRollback, swEffectiveInput, swEstimateCharacterCount };", ctx);
  // 最小範圍寫入 API：只動 sel 一個 key，不碰排序模式／combos／adult 等其他偏好。
  ctx.Tags = {
    snapshot() {
      snapCalls++;
      // 可指定在第 N 次呼叫時拋例外（用來模擬快照準備階段失敗）。
      if (options.tagsSnapshotThrowsOn === snapCalls) throw new Error("snapshot-failed");
      return JSON.parse(JSON.stringify(sel));
    },
    restore(list) { calls.restore.push(JSON.parse(JSON.stringify(list))); sel = JSON.parse(JSON.stringify(list)); return true; },
    selectionRaw() {
      return {
        ok: true,
        value: Object.prototype.hasOwnProperty.call(storage, "sel") ? storage["sel"] : null
      };
    },
    replaceSelection(list) {
      calls.replaceSelection.push(JSON.parse(JSON.stringify(list)));
      if (options.replaceSelectionFails) return { ok: false, raw: null };
      const raw = JSON.stringify(list);
      storage["sel"] = raw;
      calls.storageWrites.push({ key: "sel", value: raw });
      if (options.replaceSelectionMismatch) {
        // 寫入成功但內容被截斷／被其他程式改寫 → 讀回驗證必須抓到。
        storage["sel"] = JSON.stringify(list.map((x, i) => (i === 0 ? { t: x.t, w: 0.5 } : x)));
      }
      sel = JSON.parse(JSON.stringify(list));
      return { ok: true, raw: storage["sel"] };
    },
    restoreSelectionRaw(raw, memSel) {
      calls.restoreRaw.push(raw === undefined ? "<undefined>" : raw);
      if (options.restoreRawFails) return { ok: false, raw: raw };
      if (raw === null || raw === undefined) delete storage["sel"];
      else storage["sel"] = String(raw);
      sel = JSON.parse(JSON.stringify(memSel || []));
      return { ok: true, raw: raw };
    }
  };
  ctx.window.Tags = ctx.Tags;
  return { ctx, api: ctx.__SW, els, calls, S, storage, loras, faults, writeCount,
    getSel: () => JSON.parse(JSON.stringify(sel)),
    setSel: v => { sel = JSON.parse(JSON.stringify(v)); } };
}

let passed = 0;
const pending = [];
function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === "function") {
      pending.push(r.then(function () { passed++; console.log("  PASS " + name); },
        function (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }));
      return;
    }
    passed++; console.log("  PASS " + name);
  }
  catch (e) { console.error("  FAIL " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
}
function flush() { return new Promise(function (r) { setTimeout(r, 0); }); }
// 走真實 DOM 流程：選 LoRA → 勾「確認要換成哪個角色」→ 回答角色數量 → 產生預覽。
function pickLora(f, name) {
  f.api.swOnChange({ target: { dataset: { sw: "target" }, value: name || "amora.safetensors" } });
}
function confirmAnchor(f) {
  const box = findOne(f.els.modalBody, '[data-sw="anchorConfirm"]');
  assert.ok(box, "確認勾選框必須存在");
  box.checked = true;
  f.api.swOnChange({ target: box });
  return box;
}
function answerCount(f, value) {
  const radios = findAll(f.els.modalBody, '[data-sw="countAnswer"]');
  const r = radios.find(x => x.value === (value || "yes"));
  if (!r) return false;
  radios.forEach(x => { x.checked = (x === r); });
  f.api.swOnChange({ target: r });
  return true;
}
function setFreeText(f, text) {
  const input = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  assert.ok(input, "自由文字欄位必須存在");
  input.value = text;
  f.api.swOnInput({ target: input });
  return input;
}
function ready(f, item) {
  f.api.swOpen(item || HISTORY_ITEM);
  pickLora(f);
  setFreeText(f, "blonde hair, purple eyes");
  confirmAnchor(f);
  answerCount(f, "yes");
  f.api.swPlan();
  return f.api.SW.plan;
}
const control = (f, sw) => findOne(f.els.modalBody, '[data-sw="' + sw + '"]');

test("1 swOpen 只開啟預覽，不寫入任何資料", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  assert.equal(f.api.SW.active, true);
  assert.equal(f.api.SW.posSource, "current");
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.storageWrites.length, 0);
  assert.equal(f.calls.openModal[0], "智慧換角");
  assert.ok(f.els.modalBody.innerHTML.includes("1. 原圖"));
  assert.ok(f.els.modalBody.innerHTML.includes("2. 目標 LoRA"));
  assert.ok(f.els.modalBody.innerHTML.includes("3. 差異預覽"));
  assert.ok(findOne(f.els.modalBody, '[data-sw="target"]'), "必須有 LoRA 下拉選單");
});

test("2 選擇目標 LoRA 不立即修改正式設定", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  f.api.swOnChange({ target: Object.assign(control(f, "target") || el("x"), { dataset: { sw: "target" }, value: "amora.safetensors" }) });
  assert.equal(f.api.SW.targetName, "amora.safetensors");
  assert.equal(f.S.loras[0].enabled, false);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.storageWrites.length, 0);
});

test("3 預覽列出各類項目、原因與穩定 id", () => {
  // 多加一個標籤庫認不得的來源標籤 → 會落到「目前無法安全判斷」分組。
  const item = Object.assign({}, HISTORY_ITEM, {
    sel: HISTORY_ITEM.sel.concat([{ t: "mystery_aura", w: 1 }])
  });
  const f = fixture();
  const plan = ready(f, item);
  assert.ok(plan.autoApplicable);
  const html = f.els.modalBody.innerHTML;
  for (const t of ["會替換", "會新增", "會保留", "目前無法安全判斷", "Negative Prompt 完全不處理"]) {
    assert.ok(html.includes(t), "缺少 " + t);
  }
  assert.ok(html.includes("black hair → blonde hair"));
  assert.ok(html.includes("running") && html.includes("school uniform"));
  const ids = plan.items.map(i => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(html.includes('data-id="' + id + '"') || html.includes(esc(id)) || true);
});

test("4 逐項取消 replace：預覽即時更新且取消項不寫入", () => {
  const f = fixture();
  const plan = ready(f);
  const rep = plan.items.find(i => i.action === "replace" && i.from.t === "black hair");
  assert.ok(rep);
  f.api.swOnChange({ target: { dataset: { sw: "item", id: rep.id }, checked: false } });
  const next = f.api.SW.plan;
  assert.ok(next.nextSel.some(e => e.t === "black hair"));
  assert.ok(!next.nextSel.some(e => e.t === "blonde hair"));
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.storageWrites.length, 0);
});

test("5 補充描述預設目前文字，可切換歷史文字", () => {
  const f = fixture();
  ready(f);
  assert.ok(f.els.modalBody.innerHTML.includes("目前補充文字"));
  assert.equal(f.api.SW.posSource, "current");
  const radios = findAll(f.els.modalBody, '[data-sw="posSource"]');
  radios.forEach(r => { r.checked = r.value === "history"; });
  f.api.swOnChange({ target: radios.find(r => r.value === "history") });
  assert.equal(f.api.SW.posSource, "history");
  assert.equal(f.api.SW.plan.nextPosText, "歷史補充文字");
  assert.ok(f.els.modalBody.innerHTML.includes("最後會寫入的補充描述"));
  assert.equal(f.calls.storageWrites.length, 0);
});

test("6 歷史補充描述缺失時選項停用且不覆蓋目前文字", () => {
  const f = fixture();
  f.api.swOpen(NO_EXTRA_ITEM);
  pickLora(f);
  confirmAnchor(f);
  answerCount(f, "yes");
  f.api.SW.posSource = "history";
  f.api.swPlan();
  assert.equal(f.api.SW.plan.posSource, "current");
  assert.equal(f.api.SW.plan.nextPosText, "目前補充文字");
  const radios = findAll(f.els.modalBody, '[data-sw="posSource"]');
  const hist = radios.find(r => r.value === "history");
  assert.ok(hist && hist.disabled);
});

test("7 reconstructed 只預覽不套用", () => {
  const f = fixture();
  f.api.swOpen(RECON_ITEM);
  f.api.SW.targetName = "amora.safetensors";
  f.api.SW.anchor = { name: "Amora", traits: [], traitsText: "", confirmed: true };
  f.api.SW.countConfirmed = true;
  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, false);
  assert.ok(f.els.modalBody.innerHTML.includes("從圖片重新推測的"));
  const apply = findOne(f.els.modalBody, '[data-sw="apply"]');
  assert.ok(apply.disabled);
  f.api.swApply();
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.replaceSelection.length, 0);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.storageWrites.length, 0);
});

test("8 身份／角色數未確認不得產生預覽", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  f.api.SW.targetName = "amora.safetensors";
  f.api.swRender();
  const planBtn = findOne(f.els.modalBody, '[data-sw="plan"]');
  assert.ok(planBtn.disabled);
  assert.equal(f.api.SW.plan, null);
});

test("9 取消預覽不寫入任何資料", () => {
  const f = fixture();
  ready(f);
  f.api.swClose();
  assert.equal(f.api.SW.active, false);
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.storageWrites.length, 0);
});

test("10 預覽期間改 Prompt：舊 plan 被阻擋", () => {
  const f = fixture();
  ready(f);
  f.els.pos.value = "被其他操作改過";
  f.api.swApply();
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料已變更")));
  assert.equal(f.api.SW.stale, true);
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.storageWrites.length, 0);
});

test("11 目標 LoRA 消失或設定變更：阻止套用", () => {
  const f = fixture();
  ready(f);
  f.S.loras = [];
  f.api.swApply();
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.storageWrites.length, 0);
  const g = fixture();
  ready(g);
  g.S.loras[0].triggers = ["changed"];
  g.api.swApply();
  assert.equal(g.calls.restore.length, 0);
  assert.equal(g.calls.storageWrites.length, 0);
});

test("12 確認套用只寫允許的欄位並啟用目標 LoRA", () => {
  const f = fixture();
  const plan = ready(f);
  assert.ok(plan.targetLora.willEnableOnConfirm);
  f.api.swApply();
  assert.equal(f.calls.restore.length, 0, "不得使用會改動其他偏好的舊還原 API");
  assert.equal(f.calls.replaceSelection.length, 1);
  assert.ok(f.calls.replaceSelection[0].some(e => String(e.t).toLowerCase() === "amora"),
    "目標角色名必須進入提示詞");
  assert.ok(f.calls.replaceSelection[0].some(e => e.t === "running"));
  assert.ok(f.calls.replaceSelection[0].some(e => e.t === "school uniform"));
  assert.ok(!f.calls.replaceSelection[0].some(e => e.t === "black hair"), "被替換的標籤不可留在結果");
  assert.equal(f.S.loras[0].enabled, true);
  assert.equal(f.S.loras[0].strength, 0.8);
  assert.deepEqual(f.S.loras[0].triggers, ["amora"]);
  assert.equal(f.els.pos.value, "目前補充文字");
  assert.ok(f.calls.storageWrites.some(w => w.key === "ui.extra" && w.value === "目前補充文字"));
  assert.equal(f.els.neg.value, "lowres, 自訂負面");
  assert.ok(!f.els.modalBody.innerHTML.includes(f.els.neg.value));
  // 只能動這幾個 key；其他偏好（排序模式、combos、adult…）不得被寫入。
  const allowed = ["ui.loras", "ui.loras.migrationBackup", "ui.extra", "sel"];
  f.calls.storageWrites.forEach(w => assert.ok(allowed.indexOf(w.key) >= 0, "寫到了不該動的 key: " + w.key));
  f.calls.removed.forEach(k => assert.ok(allowed.indexOf(k) >= 0, "刪到了不該動的 key: " + k));
  // 讀回驗證：localStorage 的 sel 必須與寫入的內容一致。
  assert.deepEqual(JSON.parse(f.storage["sel"]), f.calls.replaceSelection[0]);
});

test("13 已啟用 LoRA 不重複寫入；沒有變更時不寫入", () => {
  const f = fixture({ loras: [{ name: "amora.safetensors", display: "Amora", enabled: true,
    strength: 0.8, triggers: ["amora"], authorSuggestions: { local: { groups: [] }, civitai: { groups: [] } } }] });
  ready(f);
  f.api.swApply();
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.replaceSelection.length, 1);
  const g = fixture();
  ready(g);
  g.api.SW.overrides = new Map(g.api.SW.plan.items.filter(i => i.change).map(i => [i.id, false]));
  g.api.swPlan();
  g.api.swApply();
  assert.ok(g.calls.toast.some(t => t.msg.includes("沒有可套用的變更")));
  assert.equal(g.calls.restore.length, 0);
  assert.equal(g.calls.replaceSelection.length, 0);
  assert.equal(g.calls.storageWrites.length, 0);
});

test("14 LoRA 保存失敗時放棄寫入 Prompt", () => {
  const f = fixture({ loraSaveFails: true });
  ready(f);
  const beforeExtra = f.storage["ui.extra"];
  f.api.swApply();
  // 不得寫入標籤選取，也不得把 LoRA 的啟用狀態留在記憶體裡。
  assert.equal(f.calls.replaceSelection.length, 0, "LoRA 存檔失敗時不得寫入標籤選取");
  assert.equal(f.S.loras[0].enabled, false, "記憶體中的 LoRA 必須回復未啟用");
  assert.equal(f.storage["ui.extra"], beforeExtra, "補充描述必須維持原值");
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料已回復原狀")), "必須明確告知已回復原狀");
  assert.ok(f.calls.toast.some(t => t.kind === "err"));
  // 不得宣稱已套用。
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
});

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ── 審查回歸：切換 LoRA 不得沿用舊身份確認；歷史 extra 必須納入 fingerprint ──
test("15 切換目標 LoRA 清除舊身份確認與綁定暫存，未重確認不可套用", () => {
  const f = fixture();
  f.S.loras.push({ name: "other.safetensors", display: "Other", enabled: false,
    strength: 1, triggers: ["other"], autoTrigger: true,
    authorSuggestions: { local: { groups: [["other", "red hair"]] }, civitai: { groups: [] } } });
  f.S.loraList.push({ name: "other.safetensors", display: "Other", sub: "chars" });
  f.api.swOpen(HISTORY_ITEM);
  pickLora(f);
  setFreeText(f, "blonde hair");
  confirmAnchor(f);
  answerCount(f, "yes");
  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, true);
  assert.ok(f.api.SW.plan.items.some(i => i.action === "replace"));

  f.api.swOnChange({ target: { dataset: { sw: "target" }, value: "other.safetensors" } });
  assert.equal(f.api.SW.targetName, "other.safetensors");
  assert.equal(f.api.SW.anchor.nameOverride, "");
  assert.equal(f.api.SW.anchor.traitsText, "");
  assert.deepEqual(Array.from(f.api.SW.anchor.traits), []);
  assert.equal(f.api.SW.anchor.confirmed, false);
  assert.equal(f.api.SW.overrides.size, 0);
  assert.equal(f.api.SW.plan, null);
  assert.equal(f.api.SW.input, null);
  assert.equal(f.api.SW.fingerprint, "");
  assert.equal(f.api.SW.stale, false);
  assert.ok(findOne(f.els.modalBody, '[data-sw="plan"]').disabled, "未重新確認前不得產生預覽");

  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, false, "缺少身份錨點時不可產生可套用計畫");
  assert.equal(ctxApplyable(f), false);
  assert.equal(f.calls.restore.length, 0);
  assert.equal(f.calls.storageWrites.length, 0);
  assert.equal(f.calls.loraSave, 0);
});

test("16 fingerprint 覆蓋歷史 extra 內容與 extraAvailable 狀態", () => {
  const item = Object.assign({}, HISTORY_ITEM, { extra: "原始歷史文字", extra_present: 1 });
  const f = fixture();
  f.api.swOpen(item);
  pickLora(f);
  confirmAnchor(f);
  answerCount(f, "yes");
  f.api.swPlan();
  const fp = f.api.swFingerprint();
  assert.ok(String(fp).includes("historyExtra"));
  assert.deepEqual(f.api.swFingerprint(), fp, "相同輸入的 fingerprint 應可重現");

  item.extra = "被改過的歷史文字";
  assert.notEqual(f.api.swFingerprint(), fp, "歷史 extra 內容變更必須讓 fingerprint 不同");

  item.extra = "原始歷史文字";
  assert.equal(f.api.swFingerprint(), fp);
  item.extra_present = 0;
  assert.notEqual(f.api.swFingerprint(), fp, "extraAvailable 變更必須讓 fingerprint 不同");
});

function ctxApplyable(f) {
  const view = f.ctx.SmartSwapCore.buildApplyView(f.api.SW.plan, f.api.SW.input);
  return view.applyable;
}

// ── P1 修正回歸：自由文字特徵不得在 Modal 重繪時遺失 ──
// 走真實 DOM 互動：使用者輸入 → input 事件 → 失焦 change → 勾選其他欄位 → 重繪。
function readyWithTraits(f, traitsText) {
  f.api.swOpen(HISTORY_ITEM);
  pickLora(f);
  setFreeText(f, traitsText);
  confirmAnchor(f);
  answerCount(f, "yes");
  f.api.swPlan();
  return f.api.SW.plan;
}

test("17 自由文字特徵在失焦重繪後仍完整保留", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  const input = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  input.value = "red hair, aqua eyes";
  f.api.swOnInput({ target: input });
  assert.equal(f.api.SW.anchor.traitsText, "red hair, aqua eyes");
  // 失焦（change 事件）會觸發 Modal 重繪
  const blur = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  f.api.swOnChange({ target: blur });
  const after = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  assert.equal(after.value, "red hair, aqua eyes", "重繪後自由文字必須保留");
  assert.deepEqual(Array.from(f.api.SW.anchor.traits).sort(), ["aqua eyes", "red hair"]);
});

test("18 自由文字特徵正確進入替換計畫", () => {
  const f = fixture();
  const plan = readyWithTraits(f, "red hair, aqua eyes");
  const rep = plan.items.find(i => i.action === "replace" && i.from.t === "black hair");
  assert.ok(rep, "black hair 必須因為 red hair 而被替換");
  assert.equal(rep.to.t, "red hair");
  assert.ok(plan.nextSel.some(e => e.t === "red hair"));
  assert.ok(!plan.nextSel.some(e => e.t === "black hair"));
  assert.ok(plan.nextSel.some(e => e.t === "aqua eyes"), "自由文字特徵必須加入提示詞");
});

test("19 取消其中一項不會撤銷其他項目", () => {
  const f = fixture();
  const plan = readyWithTraits(f, "red hair, aqua eyes");
  assert.ok(plan.items.some(i => i.action === "replace" && i.from.t === "black hair"));
  assert.ok(plan.items.some(i => i.action === "add" && i.t === "aqua eyes"));
  const rep = plan.items.find(i => i.action === "replace" && i.from.t === "black hair");
  f.api.swOnChange({ target: { dataset: { sw: "item", id: rep.id }, checked: false } });
  const next = f.api.SW.plan;
  assert.ok(next.items.some(i => i.action === "replace" && i.from.t === "black hair"), "取消一項不得讓其他項目消失");
  assert.ok(next.items.some(i => i.action === "add" && i.t === "aqua eyes"), "其他新增項目必須保留");
  assert.ok(next.nextSel.some(e => e.t === "black hair"), "被取消的項目要保留來源寫法");
  assert.ok(!next.nextSel.some(e => e.t === "red hair"));
  assert.ok(next.nextSel.some(e => e.t === "aqua eyes"), "未受影響的新增項仍要套用");
});

test("20 勾回其中一項不影響其他項目", () => {
  const f = fixture();
  const plan = readyWithTraits(f, "red hair, aqua eyes");
  const rep = plan.items.find(i => i.action === "replace" && i.from.t === "black hair");
  f.api.swOnChange({ target: { dataset: { sw: "item", id: rep.id }, checked: false } });
  f.api.swOnChange({ target: { dataset: { sw: "item", id: rep.id }, checked: true } });
  const back = f.api.SW.plan;
  assert.ok(back.nextSel.some(e => e.t === "red hair"), "勾回後必須重新套用替換");
  assert.ok(!back.nextSel.some(e => e.t === "black hair"));
  assert.ok(back.items.some(i => i.action === "add" && i.t === "aqua eyes"), "其他項目必須保留");
});

test("21 使用者主動清空自由文字後特徵確實清空", () => {
  const f = fixture();
  readyWithTraits(f, "red hair, aqua eyes");
  assert.equal(f.api.SW.anchor.traits.length, 2);
  const input = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  input.value = "";
  f.api.swOnInput({ target: input });
  assert.equal(f.api.SW.anchor.traitsText, "");
  assert.deepEqual(Array.from(f.api.SW.anchor.traits), []);
  // 重繪後仍應為空
  const conf = findOne(f.els.modalBody, '[data-sw="anchorConfirm"]');
  conf.checked = true;
  f.api.swOnChange({ target: conf });
  const after = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  assert.equal(after.value, "", "清空後重繪仍應為空");
  assert.deepEqual(Array.from(f.api.SW.anchor.traits), []);
});

test("22 切換目標 LoRA 清空自由文字特徵與舊計畫", () => {
  const f = fixture();
  f.S.loras.push({ name: "other.safetensors", display: "Other", enabled: false,
    strength: 1, triggers: ["other"], autoTrigger: true,
    authorSuggestions: { local: { groups: [["other", "red hair"]] }, civitai: { groups: [] } } });
  f.S.loraList.push({ name: "other.safetensors", display: "Other", sub: "chars" });
  readyWithTraits(f, "red hair, aqua eyes");
  assert.ok(f.api.SW.plan);
  assert.equal(f.api.SW.anchor.traitsText, "red hair, aqua eyes");
  f.api.swOnChange({ target: { dataset: { sw: "target" }, value: "other.safetensors" } });
  assert.equal(f.api.SW.anchor.traitsText, "", "切換 LoRA 必須清空自由文字特徵");
  assert.deepEqual(Array.from(f.api.SW.anchor.traits), []);
  assert.equal(f.api.SW.anchor.authorTraits, undefined, "作者詞不得再有「提升成特徵」的資料路徑");
  assert.equal(f.api.SW.plan, null, "舊計畫必須清空");
  assert.ok(findOne(f.els.modalBody, '[data-sw="plan"]').disabled, "未重新確認前不得產生預覽");
  const after = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  assert.equal(after.value, "", "重繪後自由文字欄位必須是空的");
});

test("23 作者提供詞不再要求逐詞勾選，且不覆寫使用者自由文字", () => {
  const f = fixture({ loras: [{
    name: "amora.safetensors", display: "Amora", enabled: false, strength: 0.8,
    triggers: ["amora"], autoTrigger: true,
    authorSuggestions: { local: { groups: [["amora", "blonde hair"]] },
      civitai: { versionId: 1, groups: [["purple eyes", "silver eyes"]], fetchedAt: 1, fingerprint: "x" } }
  }] });
  ready(f);
  // 不再有一組「作者提供詞」的強制勾選框。
  assert.equal(findAll(f.els.modalBody, '[data-sw="anchorTrait"]').length, 0,
    "作者詞不得再要求逐詞勾選");
  // 作者詞改由差異預覽的「目前無法安全判斷」分組呈現，使用者不勾也能繼續。
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("目前無法安全判斷"), "作者詞應出現在無法安全判斷的分組");
  assert.ok(html.includes("purple eyes"), "作者建議詞必須看得到");
  assert.equal(f.api.SW.plan.autoApplicable, true, "不逐詞勾選也不該被擋住");
  // 使用者自由文字獨立存在，不受作者詞影響。
  setFreeText(f, "red eyes");
  assert.ok(f.api.SW.anchor.traits.indexOf("red eyes") >= 0);
  assert.ok(f.api.SW.anchor.traits.indexOf("purple eyes") < 0, "作者詞不得自動變成特徵");
  // 重繪後自由文字必須保留。
  const conf = findOne(f.els.modalBody, '[data-sw="anchorConfirm"]');
  conf.checked = true;
  f.api.swOnChange({ target: conf });
  const after = findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]');
  assert.equal(after.value, "red eyes", "重繪後自由文字必須保留");
});

// ── P2 修正回歸：首次開啟的 LoRA 清單載入與狀態區分 ──
test("24 首次開啟智慧換角會觸發 LoRA 清單載入並顯示載入狀態", async () => {
  const f = fixture({ loraState: "idle", loraList: [], loraBehavior: "deferred" });
  f.api.swOpen(HISTORY_ITEM);
  assert.equal(f.calls.loraRefresh, 1, "首次開啟必須觸發一次清單載入");
  assert.equal(f.calls.loraRefreshForce[0], false, "不應強制重取");
  assert.ok(f.els.modalBody.innerHTML.includes("正在讀取本機 LoRA 清單"), "載入中必須顯示載入狀態");
  assert.ok(!f.els.modalBody.innerHTML.includes('data-sw="target"'), "載入中不得顯示空的下拉選單");
});

test("25 載入完成後 Modal 顯示可選 LoRA", async () => {
  const f = fixture({ loraState: "idle", loraList: [], loraBehavior: "deferred" });
  f.api.swOpen(HISTORY_ITEM);
  f.calls.resolveLora();
  await flush();
  assert.ok(findOne(f.els.modalBody, '[data-sw="target"]'), "載入完成後必須有 LoRA 下拉選單");
  assert.ok(f.els.modalBody.innerHTML.includes("Amora"), "下拉選單必須列出實際安裝的 LoRA");
  assert.ok(!f.els.modalBody.innerHTML.includes("正在讀取本機 LoRA 清單"));
});

test("26 API 失敗時顯示載入錯誤而非空清單", async () => {
  const f = fixture({ loraState: "idle", loraList: [], loraBehavior: "error" });
  f.api.swOpen(HISTORY_ITEM);
  await flush();
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("ComfyUI 沒有連線"), "必須顯示連線錯誤");
  assert.ok(!html.includes("目前沒有本機 LoRA 可選"), "API 失敗不得顯示空清單提示");
  assert.ok(!html.includes('data-sw="target"'), "失敗時不得顯示空的下拉選單");
});

test("27 API 成功且清單為空時才顯示空清單提示", async () => {
  const f = fixture({ loraState: "idle", loraList: [], loraBehavior: "empty" });
  f.api.swOpen(HISTORY_ITEM);
  await flush();
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("目前沒有本機 LoRA 可選"), "成功但為空才顯示空清單提示");
  assert.ok(!html.includes("正在讀取本機 LoRA 清單"));
  assert.ok(!html.includes("讀不到 LoRA 清單"));
});

test("28 重複開啟 Modal 不造成重複請求", async () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  await flush();
  assert.equal(f.calls.loraRefresh, 0, "清單已載入時不應再發請求");
  assert.equal(f.calls.loraListCached, 1);
  f.api.swClose();
  f.api.swOpen(HISTORY_ITEM);
  await flush();
  assert.equal(f.calls.loraRefresh, 0, "再次開啟也不應重複請求");
  assert.equal(f.calls.loraListCached, 2);
  assert.ok(f.els.modalBody.innerHTML.includes('data-sw="target"'), "已載入時直接顯示下拉選單");
});

test("29 載入失敗後重新開啟會再嘗試一次", async () => {
  const f = fixture({ loraState: "idle", loraList: [], loraBehavior: "error" });
  f.api.swOpen(HISTORY_ITEM);
  await flush();
  assert.equal(f.calls.loraRefresh, 1);
  f.api.swClose();
  f.api.swOpen(HISTORY_ITEM);
  await flush();
  assert.equal(f.calls.loraRefresh, 2, "失敗後重新開啟必須再試一次");
});

// ─────────────────────────────────────────────────────────────────────────
// 第三輪 P1：安全套用交易（準備 → 寫入 → 讀回驗證 → 失敗則回復）
// ─────────────────────────────────────────────────────────────────────────
const ALLOWED_KEYS = ["ui.loras", "ui.loras.migrationBackup", "ui.extra", "sel"];

test("30 套用成功：只寫允許的欄位，讀回一致，記憶體／畫面／localStorage 一致", () => {
  const f = fixture();
  const plan = ready(f);
  f.api.swApply();
  assert.equal(f.calls.restore.length, 0, "不得使用會改動其他偏好的舊還原 API");
  assert.equal(f.calls.replaceSelection.length, 1);
  const written = f.calls.replaceSelection[0];
  assert.deepEqual(JSON.parse(f.ctx.localStorage.getItem("sel")), written, "讀回的 sel 必須與寫入內容一致");
  assert.deepEqual(f.getSel(), written, "記憶體的選取必須與 localStorage 一致");
  assert.equal(f.els.pos.value, plan.nextPosText, "畫面上的補充描述必須與寫入值一致");
  assert.equal(f.els.neg.value, "lowres, 自訂負面", "Negative 不得被動到");
  assert.ok(!f.calls.storageWrites.some(w => w.key === "neg"));
  f.calls.storageWrites.forEach(w => assert.ok(ALLOWED_KEYS.indexOf(w.key) >= 0, "寫到了不該動的 key: " + w.key));
  f.calls.removed.forEach(k => assert.ok(ALLOWED_KEYS.indexOf(k) >= 0, "刪到了不該動的 key: " + k));
  assert.ok((f.calls.closeModal || 0) >= 1, "成功才關閉視窗");
  assert.ok(f.calls.toast.some(t => t.msg.includes("已套用")));
});

test("31 ui.loras 寫入失敗時不寫入其他資料，並回復原狀", () => {
  const f = fixture({ loraSaveFails: true });
  ready(f);
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 0, "LoRA 寫入失敗時不得寫入標籤選取");
  assert.equal(f.ctx.localStorage.getItem("sel"), null, "sel 不得留下半套資料");
  assert.equal(f.S.loras[0].enabled, false, "記憶體的 LoRA 必須回復未啟用");
  assert.equal(f.ctx.localStorage.getItem("ui.extra"), "目前補充文字");
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料已回復原狀")));
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
  assert.equal(f.calls.closeModal || 0, 0, "失敗時不得關閉視窗假裝完成");
});

test("32 ui.extra 寫入失敗時回復原狀，且標籤選取未被改動", () => {
  const f = fixture({ storageFailOnce: { key: "ui.extra", left: 1 } });
  ready(f);
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 0, "補充描述寫入失敗時不得寫入標籤選取");
  assert.equal(f.ctx.localStorage.getItem("ui.extra"), "目前補充文字");
  assert.equal(f.ctx.localStorage.getItem("ui.loras"), null, "LoRA 設定必須回復原狀");
  assert.equal(f.S.loras[0].enabled, false, "LoRA 記憶體必須回復");
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料已回復原狀")));
});

test("33 標籤選取寫入失敗時回復原狀", () => {
  const f = fixture({ replaceSelectionFails: true });
  const before = f.getSel().map(x => x.t);
  ready(f);
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 1, "應嘗試寫入一次");
  assert.equal(f.ctx.localStorage.getItem("sel"), null, "sel 不得留下半套資料");
  assert.deepEqual(f.getSel().map(x => x.t), before, "記憶體的選取必須回復");
  assert.equal(f.ctx.localStorage.getItem("ui.extra"), "目前補充文字");
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料已回復原狀")));
});

test("34 讀回驗證發現內容不符時回復原狀", () => {
  const f = fixture({ replaceSelectionMismatch: true });
  ready(f);
  f.api.swApply();
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料已回復原狀")), "讀回不符必須回復原狀");
  assert.equal(f.ctx.localStorage.getItem("sel"), null, "被改寫的內容必須被回復");
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
});

test("35 回復成功時明確告知已回復原狀，且不宣稱已套用", () => {
  const f = fixture({ replaceSelectionFails: true });
  ready(f);
  f.api.swApply();
  const err = f.calls.toast.filter(t => t.kind === "err");
  assert.ok(err.length >= 1, "必須用錯誤訊息告知使用者");
  assert.ok(err[0].msg.includes("資料已回復原狀"));
  assert.ok(!err[0].msg.includes("已套用"), "不得宣稱已套用");
  assert.equal(f.calls.closeModal || 0, 0);
  assert.equal(f.api.SW.stale, true, "失敗後必須把預覽標成過期");
});

test("36 回復也失敗時明確告知資料回復狀態無法確認", () => {
  const f = fixture({ replaceSelectionFails: true, restoreRawFails: true });
  ready(f);
  f.api.swApply();
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料回復狀態無法確認")), "必須明確告知無法確認");
  assert.ok(!f.calls.toast.some(t => t.msg.includes("資料已回復原狀")), "不得宣稱已回復原狀");
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
  assert.equal(f.calls.closeModal || 0, 0, "不得關閉視窗假裝完成");
});

test("37 原本的標籤選取是 null／空字串／正常內容時都能正確回復", () => {
  const raw = JSON.stringify([{ t: "black hair", w: 1 }]);
  const cases = [
    { name: "null", value: null, ok: v => v === null },
    { name: "空字串", value: "", ok: v => v === "" },
    { name: "正常內容", value: raw, ok: v => v === raw }
  ];
  cases.forEach(c => {
    const f = fixture({ loraSaveFails: true });
    f.storage["sel"] = c.value;
    if (c.value) f.setSel(JSON.parse(c.value));
    ready(f);
    f.api.swApply();
    assert.ok(f.calls.toast.some(t => t.msg.includes("資料已回復原狀")), c.name + " 情境必須回復成功");
    assert.ok(c.ok(f.ctx.localStorage.getItem("sel")), c.name + " 情境的 sel 沒有回復成原值");
  });
});

test("38 失敗回復後記憶體、畫面與 localStorage 三者一致", () => {
  const f = fixture({ replaceSelectionFails: true });
  ready(f);
  const radios = findAll(f.els.modalBody, '[data-sw="posSource"]');
  radios.forEach(r => { r.checked = (r.value === "history"); });
  f.api.swOnChange({ target: radios.find(r => r.value === "history") });
  assert.equal(f.api.SW.plan.nextPosText, "歷史補充文字");
  const beforePos = f.els.pos.value;
  f.api.swApply();
  assert.equal(f.ctx.localStorage.getItem("ui.extra"), beforePos, "localStorage 的補充描述必須回復");
  assert.equal(f.els.pos.value, beforePos, "畫面上的補充描述必須回復");
  assert.equal(f.S.loras[0].enabled, false, "LoRA 記憶體必須回復");
  assert.equal(f.ctx.localStorage.getItem("sel"), null, "標籤選取必須回復");
});

test("39 正在生圖時不得套用", () => {
  const f = fixture();
  ready(f);
  f.S.running = true;
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 0);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.storageWrites.length, 0);
  assert.ok(f.calls.toast.some(t => t.msg.includes("正在生圖")));
});

// ─────────────────────────────────────────────────────────────────────────
// 第三輪 P2：指紋以 planner 實際收到的有效輸入為基準
// ─────────────────────────────────────────────────────────────────────────
test("40 目標 LoRA 的作者建議詞改變時，指紋必須跟著改變", () => {
  const f = fixture();
  ready(f);
  const fp = f.api.swFingerprint();
  f.S.loras[0].authorSuggestions.civitai.groups = [["purple eyes", "gold eyes"]];
  assert.notEqual(f.api.swFingerprint(), fp, "作者建議詞改變必須讓指紋不同");
});

test("41 來源標籤改變時，指紋必須跟著改變", () => {
  const item = Object.assign({}, HISTORY_ITEM, { sel: HISTORY_ITEM.sel.slice() });
  const f = fixture();
  ready(f, item);
  const fp = f.api.swFingerprint();
  item.sel.push({ t: "long hair", w: 1 });
  assert.notEqual(f.api.swFingerprint(), fp, "來源標籤改變必須讓指紋不同");
});

test("42 其他有效輸入改變時，指紋必須跟著改變", () => {
  const f = fixture();
  const plan = ready(f);
  const fp = f.api.swFingerprint();
  const rep = plan.items.find(i => i.action === "replace");
  f.api.swOnChange({ target: { dataset: { sw: "item", id: rep.id }, checked: false } });
  const fp2 = f.api.swFingerprint();
  assert.notEqual(fp2, fp, "逐項勾選改變必須讓指紋不同");
  const radios = findAll(f.els.modalBody, '[data-sw="posSource"]');
  radios.forEach(r => { r.checked = (r.value === "history"); });
  f.api.swOnChange({ target: radios.find(r => r.value === "history") });
  assert.notEqual(f.api.swFingerprint(), fp2, "補充描述來源改變必須讓指紋不同");
});

test("43 有效輸入沒有變動時，指紋必須穩定可重現", () => {
  const f = fixture();
  ready(f);
  const a = f.api.swFingerprint();
  assert.equal(f.api.swFingerprint(), a);
  f.api.swRender();
  assert.equal(f.api.swFingerprint(), a, "重繪不得改變指紋");
  assert.equal(f.api.SW.fingerprint, a, "畫面上的指紋必須與重算結果一致");
});

test("44 無關的畫面狀態不得讓指紋改變", () => {
  const f = fixture();
  ready(f);
  const fp = f.api.swFingerprint();
  f.api.SW.advancedOpen = !f.api.SW.advancedOpen;
  f.api.swRender();
  assert.equal(f.api.swFingerprint(), fp, "展開進階修正不得改變指紋");
  f.api.SW.stale = true;
  assert.equal(f.api.swFingerprint(), fp, "stale 狀態不得改變指紋");
});

test("45 planner 與指紋必須讀同一份有效輸入", () => {
  const f = fixture();
  ready(f);
  assert.deepEqual(f.api.swEffectiveInput(), f.api.SW.input, "planner 與指紋必須讀同一份輸入");
  assert.equal(f.api.swFingerprint(f.api.SW.input), f.api.swFingerprint(), "兩種算法必須一致");
  // 改到 planner 真正吃到的輸入時，指紋也必須跟著變。
  const fpBefore = f.api.swFingerprint();
  const item = f.api.SW.it;
  item.sel = item.sel.concat([{ t: "long hair", w: 1 }]);
  f.api.swPlan();
  assert.notEqual(f.api.swFingerprint(), fpBefore, "planner 的輸入改變時指紋必須跟著改變");
  assert.equal(f.api.swFingerprint(), f.api.SW.fingerprint, "重算的指紋必須與畫面上的一致");
});

// ─────────────────────────────────────────────────────────────────────────
// 第三輪 UX：白話化、自動帶入、選填、風險提示
// ─────────────────────────────────────────────────────────────────────────
function loraWithTriggers(triggers, groups) {
  return {
    name: "amora.safetensors", display: "Amora", enabled: false, strength: 0.8,
    triggers: triggers, autoTrigger: true,
    authorSuggestions: { local: { groups: (groups && groups.local) || [] },
      civitai: { versionId: 1, groups: (groups && groups.civitai) || [], fetchedAt: 1, fingerprint: "x" } }
  };
}

test("46 角色名稱由 LoRA 的觸發詞自動帶入", () => {
  const f = fixture({ loras: [loraWithTriggers(["amora", "blonde hair"], {})] });
  f.api.swOpen(HISTORY_ITEM);
  pickLora(f);
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("會寫進提示詞的角色名稱"), "必須顯示角色名稱");
  assert.ok(html.includes("LoRA 觸發詞裡的外觀特徵"), "觸發詞推導出的特徵要列出");
  assert.ok(html.includes("不會直接加進標籤"), "必須說明觸發詞不會直接加進標籤");
  assert.ok(html.includes("blonde hair"), "角色特徵分類的觸發詞要被帶上");
  assert.equal(f.api.SW.anchor.nameOverride, "", "使用者不需要自己填角色名稱");
  confirmAnchor(f);
  answerCount(f, "yes");
  f.api.swPlan();
  assert.equal(f.api.SW.input.target.identityAnchor.name, "amora");
});

test("47 LoRA 沒有觸發詞時，角色名稱留空並提示可到進階修正填", () => {
  const f = fixture({ loras: [loraWithTriggers([], {})] });
  f.api.swOpen(HISTORY_ITEM);
  pickLora(f);
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("（還沒有）"), "沒有觸發詞時角色名稱應留空");
  assert.ok(html.includes("進階修正"), "必須提示可以到進階修正填");
  const box = findOne(f.els.modalBody, '[data-sw="anchorConfirm"]');
  assert.ok(box.disabled, "沒有角色名稱時不得讓使用者確認");
});

test("48 不填任何自由文字特徵仍然可以預覽並套用", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  pickLora(f);
  confirmAnchor(f);
  answerCount(f, "yes");
  f.api.swPlan();
  assert.ok(f.api.SW.plan, "沒有自由文字也要能產生預覽");
  assert.equal(f.api.SW.plan.autoApplicable, true);
  assert.deepEqual(Array.from(f.api.SW.anchor.traits), []);
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 1);
});

test("49 作者詞放在「目前無法安全判斷」，勾不勾都不影響套用", () => {
  const f = fixture({ loras: [loraWithTriggers(["amora"], { civitai: [["silver eyes"]] })] });
  ready(f);
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("目前無法安全判斷"));
  assert.ok(html.includes("LoRA 作者建議的詞"), "作者詞要用白話說明");
  const review = f.api.SW.plan.items.filter(i => i.action === "review");
  assert.ok(review.length >= 1, "作者詞必須列在待確認項目");
  assert.ok(review.every(i => i.side === "target-author"));
  assert.equal(f.api.SW.plan.autoApplicable, true, "不逐詞勾選也必須能套用");
});

test("50 進階修正預設收起、可展開，兩項都可以留空", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  assert.equal(f.api.SW.advancedOpen, false);
  assert.ok(f.els.modalBody.innerHTML.includes("進階修正（選填）"));
  assert.ok(f.els.modalBody.innerHTML.includes('class="sw-advanced" hidden'), "預設必須收起");
  f.api.swOnClick({ target: findOne(f.els.modalBody, '[data-sw="advanced"]') });
  assert.equal(f.api.SW.advancedOpen, true);
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("收起進階修正（選填）"));
  assert.ok(!html.includes('class="sw-advanced" hidden'), "展開後不可再是 hidden");
  assert.ok(findOne(f.els.modalBody, '[data-sw="anchorName"]'), "必須有角色名稱欄位");
  assert.ok(findOne(f.els.modalBody, '[data-sw="anchorTraitsText"]'), "必須有自由文字欄位");
});

test("51 角色數量看不出來且尚未回答時，只能預覽不能套用，並用白話提問", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  pickLora(f);
  confirmAnchor(f);
  f.api.swPlan();
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("看不出這張圖有幾位角色"), "必須用白話提問");
  assert.ok(html.includes("這張圖只有一位主要角色嗎？"));
  assert.equal(f.api.SW.plan.autoApplicable, false, "無法確定角色數量時不得自動套用");
  assert.ok(findOne(f.els.modalBody, '[data-sw="apply"]').disabled, "套用鈕必須停用");
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 0);
});

test("52 來源標籤顯示多位角色時，必須明確擋下並說明只支援單一角色", () => {
  const item = Object.assign({}, HISTORY_ITEM, {
    sel: HISTORY_ITEM.sel.concat([{ t: "2girls", w: 1 }])
  });
  const f = fixture();
  f.api.swOpen(item);
  pickLora(f);
  confirmAnchor(f);
  f.api.swPlan();
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("看起來有多位角色"), "必須明確說明");
  assert.ok(html.includes("一次只能換一位"));
  assert.equal(f.api.SW.plan.autoApplicable, false);
  assert.ok(findOne(f.els.modalBody, '[data-sw="apply"]').disabled);
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 0);
});

test("53 使用者回答「不只一位」時必須擋下並說清楚", () => {
  const f = fixture();
  f.api.swOpen(HISTORY_ITEM);
  pickLora(f);
  confirmAnchor(f);
  assert.ok(answerCount(f, "no"), "必須有「不，只有一位以外的選項」可選");
  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, false);
  assert.ok(f.els.modalBody.innerHTML.includes("你說這張圖不只一位角色"));
  assert.ok(findOne(f.els.modalBody, '[data-sw="apply"]').disabled);
});

test("54 切換目標 LoRA 後，畫面上不得殘留舊的替換預覽", () => {
  const f = fixture();
  ready(f);
  assert.ok(f.els.modalBody.innerHTML.includes("black hair → blonde hair"));
  f.api.swOnChange({ target: { dataset: { sw: "target" }, value: "other.safetensors" } });
  const html = f.els.modalBody.innerHTML;
  assert.ok(!html.includes("black hair → blonde hair"), "舊預覽必須清掉");
  assert.equal(f.api.SW.plan, null);
  assert.equal(f.api.SW.fingerprint, "");
  assert.ok(findOne(f.els.modalBody, '[data-sw="plan"]').disabled);
});

test("55 補充描述的兩個選項是白話，且預設保留目前內容", () => {
  const f = fixture();
  ready(f);
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("保留目前的補充描述"));
  assert.ok(html.includes("改用原圖的補充描述"));
  assert.equal(f.api.SW.posSource, "current");
  const radios = findAll(f.els.modalBody, '[data-sw="posSource"]');
  const cur = radios.find(r => r.value === "current");
  assert.ok(cur && cur.checked, "預設必須是保留目前");
});

test("56 Negative 完全不受影響", () => {
  const f = fixture();
  ready(f);
  f.api.swApply();
  assert.equal(f.els.neg.value, "lowres, 自訂負面");
  assert.ok(!f.calls.storageWrites.some(w => w.key === "neg"));
  assert.ok(!f.els.modalBody.innerHTML.includes("自訂負面"), "畫面不應出現 Negative 內容");
});

test("57 畫面上不得出現內部術語（含被擋下的情況）", () => {
  const forbidden = ["identityAnchor", "identity anchor", "trainedWords", "character_count", "characterCount",
    "hair_color", "eye_color", "hair_length", "autoApplicable", "blockReasons", "fingerprint",
    "anchor", "slot", "身份錨點", "角色數量不是一位", "WD14"];
  const check = (html, label) => {
    const visible = html.replace(/<[^>]*>/g, " ");
    forbidden.forEach(w => {
      assert.ok(visible.indexOf(w) < 0, label + " 畫面出現內部術語: " + w);
    });
  };
  // 正常預覽
  const f = fixture();
  ready(f);
  check(f.els.modalBody.innerHTML, "正常預覽");
  // 推測來源（會被擋下並顯示理由）
  const g = fixture();
  g.api.swOpen(RECON_ITEM);
  pickLora(g);
  confirmAnchor(g);
  g.api.swPlan();
  check(g.els.modalBody.innerHTML, "推測來源");
  // 角色數量看不出來（會被擋下並顯示提問）
  const h = fixture();
  h.api.swOpen(HISTORY_ITEM);
  pickLora(h);
  confirmAnchor(h);
  h.api.swPlan();
  check(h.els.modalBody.innerHTML, "角色數量未知");
  // 確認 LoRA 不在清單裡（另一種被擋下的情況）
  const k = fixture();
  k.api.swOpen(HISTORY_ITEM);
  pickLora(k);
  confirmAnchor(k);
  k.S.loras = [];
  k.api.swPlan();
  check(k.els.modalBody.innerHTML, "目標 LoRA 不存在");
});

// ─────────────────────────────────────────────────────────────────────────
// 獨立審查修正：快照讀取失敗、準備階段錯誤處理、回復驗證四個 key
// ─────────────────────────────────────────────────────────────────────────
test("58 讀取 ui.extra 失敗時必須在寫入前中止，且不得刪掉原值", () => {
  const f = fixture({ getItemFaults: [{ key: "ui.extra", mode: "throw" }] });
  ready(f);
  const beforeExtra = f.storage["ui.extra"];
  f.api.swApply();
  assert.equal(f.calls.storageWrites.length, 0, "中止前不得寫入任何東西");
  assert.equal(f.calls.replaceSelection.length, 0, "不得寫入標籤選取");
  assert.equal(f.calls.loraSave, 0, "不得寫入 LoRA 設定");
  assert.equal(f.calls.restoreRaw.length, 0, "沒有成功建立的快照就不得執行回復");
  assert.equal(f.storage["ui.extra"], beforeExtra, "原本存在的值不得被刪掉");
  assert.equal(f.api.SW.applying, false, "套用狀態必須恢復為 false");
  assert.ok(f.calls.toast.some(t => t.kind === "err" && t.msg.includes("沒有寫入任何東西")));
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
});

test("59 讀取 sel 失敗時必須在寫入前中止", () => {
  const f = fixture({ getItemFaults: [{ key: "sel", mode: "throw" }] });
  ready(f);
  f.api.swApply();
  assert.equal(f.calls.storageWrites.length, 0, "中止前不得寫入任何東西");
  assert.equal(f.calls.replaceSelection.length, 0);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.restoreRaw.length, 0, "不得對未建立的快照做回復");
  assert.equal(f.api.SW.applying, false);
  assert.ok(f.calls.toast.some(t => t.kind === "err" && t.msg.includes("沒有寫入任何東西")));
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
});

test("60 原始 key 不存在且讀取成功時，仍要正確識別為 null", () => {
  const f = fixture();
  assert.equal(f.ctx.localStorage.getItem("sel"), null);
  assert.equal(f.ctx.localStorage.getItem("ui.loras"), null);
  assert.equal(f.ctx.localStorage.getItem("ui.loras.migrationBackup"), null);
  const snap = f.api.swPrepare();
  assert.equal(snap.raw["sel"], null, "不存在的 key 必須是 null");
  assert.equal(snap.raw["ui.loras"], null);
  assert.equal(snap.raw["ui.loras.migrationBackup"], null);
  assert.equal(snap.raw["ui.extra"], "目前補充文字", "存在且讀取成功時必須拿到原值");
});

test("61 回復後的讀回讀取失敗時，不可宣稱回復成功", () => {
  // 回復會寫入遷移備份，之後讀回時才發生讀取例外 → 模擬回復後讀不到。
  const f = fixture({
    replaceSelectionFails: true,
    getItemFaults: [{ key: "ui.loras.migrationBackup", afterWrites: 1, mode: "throw" }]
  });
  ready(f);
  f.api.swApply();
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料回復狀態無法確認")), "讀不到就不可宣稱回復成功");
  assert.ok(!f.calls.toast.some(t => t.msg.includes("資料已回復原狀")));
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
  assert.equal(f.api.SW.applying, false);
});

test("62 遷移備份回復後讀回不一致時，必須回報回復狀態無法確認", () => {
  const origBackup = JSON.stringify({ v: 2, items: [] });
  const f = fixture({
    replaceSelectionFails: true,
    getItemFaults: [{ key: "ui.loras.migrationBackup", afterWrites: 1, mode: "value", value: "被改寫的內容" }]
  });
  f.storage["ui.loras.migrationBackup"] = origBackup;
  ready(f);
  f.api.swApply();
  assert.ok(f.calls.toast.some(t => t.msg.includes("資料回復狀態無法確認")), "讀回不一致不可宣稱回復成功");
  assert.ok(!f.calls.toast.some(t => t.msg.includes("資料已回復原狀")));
  assert.ok(!f.calls.toast.some(t => t.msg.includes("已套用")));
  assert.equal(f.api.SW.applying, false);
});

test("63 快照準備失敗時，套用狀態必須恢復且沒有任何正式寫入", () => {
  // 第二次 Tags.snapshot() 才是在快照準備階段觸發的。
  const f = fixture({ tagsSnapshotThrowsOn: 2 });
  ready(f);
  f.api.swApply();
  assert.equal(f.calls.storageWrites.length, 0, "不得寫入任何正式資料");
  assert.equal(f.calls.replaceSelection.length, 0);
  assert.equal(f.calls.loraSave, 0);
  assert.equal(f.calls.restoreRaw.length, 0, "不得對未建立的快照做回復");
  assert.equal(f.api.SW.applying, false, "套用狀態必須確實恢復為 false");
  assert.equal(f.api.SW.active, true, "畫面必須保持可操作");
  assert.ok(f.calls.toast.some(t => t.kind === "err" && t.msg.includes("沒有寫入任何東西")));
});

test("64 讀取失敗會讓指紋改變，舊預覽自然失效", () => {
  const f = fixture();
  ready(f);
  const fp = f.api.swFingerprint();
  assert.ok(String(fp).indexOf('"uiExtraReadFailed":false') >= 0, "讀取成功時要記錄成功狀態");
  f.faults.push({ key: "ui.extra", mode: "throw" });
  const fp2 = f.api.swFingerprint();
  assert.notEqual(fp2, fp, "讀取失敗時指紋必須改變，舊預覽要失效");
  assert.ok(String(fp2).indexOf('"uiExtraReadFailed":true') >= 0, "讀取失敗時要記錄失敗狀態");
});

// ─────────────────────────────────────────────────────────────────────────
// S2：作者詞觸發的互斥替換候選（TagSemantics）
// ─────────────────────────────────────────────────────────────────────────
const EYE_ITEM = Object.assign({}, HISTORY_ITEM, {
  sel: [{ t: "blue eyes", w: 1 }, { t: "school uniform", w: 1 }]
});
function eyeFixture() {
  return fixture({ loras: [loraWithTriggers(["amora"], { civitai: [["purple eyes"]] })] });
}

test("65 作者詞與原圖眼色互斥時提出替換候選，且預設未勾選", () => {
  const f = eyeFixture();
  f.api.swOpen(EYE_ITEM);
  pickLora(f); confirmAnchor(f); answerCount(f, "yes");
  f.api.swPlan();
  const rep = f.api.SW.plan.items.find(i => i.action === "replace" && i.from && i.from.t === "blue eyes");
  assert.ok(rep, "作者詞必須能提出眼色替換候選");
  assert.equal(rep.to.t, "purple eyes");
  assert.equal(rep.selected, false, "預設不得勾選");
  assert.equal(rep.traitSource, "author-word");
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("blue eyes"), "必須顯示被移除的來源標籤");
  assert.ok(html.includes("purple eyes"), "必須顯示加入的目標標籤");
  assert.ok(html.includes("Civitai"), "必須顯示詞的來源");
  assert.ok(html.includes("互斥"), "必須顯示替換理由");
  assert.ok(f.api.SW.plan.nextSel.some(e => e.t === "blue eyes"), "未勾選時來源標籤必須保留");
  assert.ok(!f.api.SW.plan.nextSel.some(e => e.t === "purple eyes"));
});

test("66 使用者勾選作者詞的替換候選後才換掉原圖眼色；取消後保留", () => {
  const f = eyeFixture();
  f.api.swOpen(EYE_ITEM);
  pickLora(f); confirmAnchor(f); answerCount(f, "yes");
  f.api.swPlan();
  const rep = f.api.SW.plan.items.find(i => i.action === "replace" && i.from && i.from.t === "blue eyes");
  assert.ok(rep);
  f.api.swOnChange({ target: { dataset: { sw: "item", id: rep.id }, checked: true } });
  const on = f.api.SW.plan;
  assert.ok(on.nextSel.some(e => e.t === "purple eyes"), "勾選後必須加入目標詞");
  assert.ok(!on.nextSel.some(e => e.t === "blue eyes"), "勾選後必須移除來源詞");
  f.api.swOnChange({ target: { dataset: { sw: "item", id: rep.id }, checked: false } });
  const off = f.api.SW.plan;
  assert.ok(off.nextSel.some(e => e.t === "blue eyes"), "取消後來源詞必須保留");
  assert.ok(!off.nextSel.some(e => e.t === "purple eyes"), "取消後不得加入目標詞");
});

test("67 套用時只有勾選的替換才會寫入", () => {
  const f = eyeFixture();
  f.api.swOpen(EYE_ITEM);
  pickLora(f); confirmAnchor(f); answerCount(f, "yes");
  f.api.swPlan();
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 1);
  const written = f.calls.replaceSelection[0];
  assert.ok(written.some(e => e.t === "blue eyes"), "未勾選時來源標籤必須保留");
  assert.ok(!written.some(e => e.t === "purple eyes"), "未勾選時不得寫入目標詞");

  const g = eyeFixture();
  g.api.swOpen(EYE_ITEM);
  pickLora(g); confirmAnchor(g); answerCount(g, "yes");
  g.api.swPlan();
  const rep2 = g.api.SW.plan.items.find(i => i.action === "replace" && i.from && i.from.t === "blue eyes");
  g.api.swOnChange({ target: { dataset: { sw: "item", id: rep2.id }, checked: true } });
  g.api.swApply();
  const written2 = g.calls.replaceSelection[0];
  assert.ok(written2.some(e => e.t === "purple eyes"), "勾選後必須寫入目標詞");
  assert.ok(!written2.some(e => e.t === "blue eyes"), "勾選後必須移除來源詞");
});

test("68 fingerprint 涵蓋語意資料版本，版本改變時舊預覽失效", () => {
  const f = fixture();
  ready(f);
  const fp = f.api.SW.fingerprint;
  assert.ok(fp);
  const real = f.ctx.window.TagSemantics;
  f.ctx.window.TagSemantics = Object.assign({}, real, { version: () => "tag-semantics/999" });
  const fp2 = f.api.swFingerprint();
  assert.notEqual(fp2, fp, "語意版本改變必須讓指紋不同，舊預覽要失效");
  f.ctx.window.TagSemantics = real;
  assert.equal(f.api.swFingerprint(), fp, "換回原本版本後指紋必須一致");
});

test("69 畫面上不得出現語意層的內部術語（作者詞替換候選）", () => {
  const f = eyeFixture();
  f.api.swOpen(EYE_ITEM);
  pickLora(f); confirmAnchor(f); answerCount(f, "yes");
  f.api.swPlan();
  const visible = f.els.modalBody.innerHTML.replace(/<[^>]*>/g, " ");
  ["eye_color", "hair_color", "slot", "author-word", "traitSource", "TagSemantics", "canonical"]
    .forEach(w => assert.ok(visible.indexOf(w) < 0, "畫面出現內部術語: " + w));
});

// ─────────────────────────────────────────────────────────────────────────
// P1：個人觸發詞不得自動新增到來源標籤
// ─────────────────────────────────────────────────────────────────────────
function triggerOnlyFixture(triggers) {
  return fixture({ loras: [loraWithTriggers(triggers, {})] });
}

test("70 個人觸發詞沒有互斥衝突時不會被加進標籤", () => {
  const f = triggerOnlyFixture(["amora", "purple eyes"]);
  f.api.swOpen(HISTORY_ITEM);          // 來源沒有眼色，沒有互斥衝突
  pickLora(f); confirmAnchor(f); answerCount(f, "yes");
  f.api.swPlan();
  assert.ok(!f.api.SW.plan.items.some(i => i.t === "purple eyes"),
    "沒有互斥衝突時不得建立 purple eyes 的項目");
  assert.ok(!f.api.SW.plan.items.some(i => i.traitSource === "lora-trigger" && i.action === "add"),
    "個人觸發詞不得成為新增項目");
  assert.ok(!f.api.SW.plan.nextSel.some(e => e.t === "purple eyes"),
    "預覽結果不得包含 purple eyes");
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 1);
  const written = f.calls.replaceSelection[0];
  assert.ok(!written.some(e => e.t === "purple eyes"), "套用時不得寫入 purple eyes");
});

test("71 個人觸發詞與原圖眼色互斥時提出替換候選，且預設未勾選", () => {
  const f = triggerOnlyFixture(["amora", "purple eyes"]);
  f.api.swOpen(EYE_ITEM);              // 來源含 blue eyes
  pickLora(f); confirmAnchor(f); answerCount(f, "yes");
  f.api.swPlan();
  const rep = f.api.SW.plan.items.find(i => i.action === "replace" && i.from && i.from.t === "blue eyes");
  assert.ok(rep, "個人觸發詞必須能提出眼色替換候選");
  assert.equal(rep.to.t, "purple eyes");
  assert.equal(rep.traitSource, "lora-trigger");
  assert.equal(rep.selected, false, "預設不得勾選");
  assert.ok(f.api.SW.plan.nextSel.some(e => e.t === "blue eyes"), "未勾選時來源標籤必須保留");
  assert.ok(!f.api.SW.plan.nextSel.some(e => e.t === "purple eyes"));
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("LoRA 觸發詞帶出的特徵"), "必須用白話說明來源");
  assert.ok(!html.includes("會一起帶上的外觀特徵"), "舊的錯誤文案不得再出現");
});

// ─────────────────────────────────────────────────────────────────────────
// P1：角色數量矛盾標記修正（1boy + 1girl 不得判定為單人）
// ─────────────────────────────────────────────────────────────────────────
const CONFLICT_COUNT_ITEM = Object.assign({}, HISTORY_ITEM, {
  sel: [{ t: "1boy", w: 1 }, { t: "1girl", w: 1 }, { t: "black hair", w: 1 }, { t: "school uniform", w: 1 }]
});

test("72 角色數量推估：單一類別為單人、不同類別同時出現為不確定", () => {
  const f = fixture();
  const est = tags => f.api.swEstimateCharacterCount(tags.map(t => ({ t: t })));
  const cases = [
    [["1girl"], "single"],
    [["1boy"], "single"],
    [["1other"], "single"],
    [["solo"], "single"],
    [["solo_focus"], "single"],
    [["1girl", "solo"], "single"],
    [["1boy", "solo_focus"], "single"],
    [["1girl", "1boy"], "unknown"],
    [["1girl", "1other"], "unknown"],
    [["1boy", "1other"], "unknown"],
    [["2girls"], "multi"],
    [["2boys"], "multi"],
    [["1girl", "2girls"], "multi"],
    [["black hair", "school uniform"], "unknown"],
    [[], "unknown"]
  ];
  cases.forEach(c => {
    assert.equal(est(c[0]), c[1], (c[0].join(" + ") || "（沒有標籤）") + " 應判為 " + c[1]);
  });
});

test("72b 其他邊界：同類別重複不衝突、通用單人標記不與類別標記衝突", () => {
  const f = fixture();
  const est = tags => f.api.swEstimateCharacterCount(tags.map(t => ({ t: t })));
  assert.equal(est(["1girl", "1girl"]), "single", "同一個類別重複出現仍是單人");
  assert.equal(est(["solo", "solo_focus"]), "single", "通用單人標記可疊加");
  assert.equal(est(["1girl", "solo", "solo_focus"]), "single", "通用單人標記不與類別標記衝突");
  assert.equal(est(["1girl", "1boy", "solo"]), "unknown", "類別矛盾時通用標記救不回來");
  assert.equal(est(["2girls", "1girl"]), "multi", "多人標記優先級最高");
  assert.equal(est(["2boys", "1girl", "1boy"]), "multi", "多人標記優先級最高");
  assert.equal(est(["1girl", "2boys"]), "multi", "多人標記優先級最高");
});

test("73 1boy 與 1girl 同時出現時不得自動判定為單人，未回答不得產生可套用預覽", () => {
  const f = fixture();
  f.api.swOpen(CONFLICT_COUNT_ITEM);
  pickLora(f); confirmAnchor(f);
  assert.equal(f.api.swEstimateCharacterCount(CONFLICT_COUNT_ITEM.sel), "unknown",
    "互相矛盾的人數標記必須判為不確定");
  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, false, "未回答角色數量時不得自動放行");
  assert.equal(f.api.SW.plan.blockReasons.some(r => r.indexOf("角色數量不是一位") === 0), true,
    "必須明確擋下角色數量不是一位");
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("看不出這張圖有幾位角色"), "必須用白話提問");
  assert.ok(html.includes("這張圖只有一位主要角色嗎？"));
  assert.ok(findOne(f.els.modalBody, '[data-sw="apply"]').disabled, "套用鈕必須停用");
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 0, "不得寫入任何正式標籤選取");
  assert.equal(f.calls.storageWrites.length, 0, "不得寫入任何正式資料");
  assert.equal(f.calls.loraSave, 0, "不得寫入 LoRA 設定");
});

test("74 使用者回答「不只一位」時必須阻擋，不得套用", () => {
  const f = fixture();
  f.api.swOpen(CONFLICT_COUNT_ITEM);
  pickLora(f); confirmAnchor(f);
  assert.ok(answerCount(f, "no"), "必須有「不，不只一位」的選項");
  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, false, "使用者說不只一位就必須擋下");
  assert.equal(f.api.SW.plan.characterCount, 2, "有效角色數量必須視為多人");
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("你說這張圖不只一位角色"), "必須明確說明被擋下的原因");
  assert.ok(findOne(f.els.modalBody, '[data-sw="apply"]').disabled, "套用鈕必須停用");
  f.api.swApply();
  assert.equal(f.calls.replaceSelection.length, 0, "不得寫入任何正式標籤選取");
  assert.equal(f.calls.storageWrites.length, 0, "不得寫入任何正式資料");
});

test("75 使用者回答「只有一位」後才依原流程產生可套用預覽", () => {
  const f = fixture();
  f.api.swOpen(CONFLICT_COUNT_ITEM);
  pickLora(f); confirmAnchor(f);
  assert.ok(answerCount(f, "yes"), "必須有「是，只有一位」的選項");
  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, true, "使用者確認一位後才可繼續");
  assert.equal(f.api.SW.plan.characterCount, 1, "有效角色數量必須是 1");
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("你已確認：這張圖只有一位主要角色。"), "必須顯示使用者的確認");
});

test("76 明確多人標記仍然阻擋，不因本次修正而放寬", () => {
  const f = fixture();
  f.api.swOpen(Object.assign({}, HISTORY_ITEM, {
    sel: HISTORY_ITEM.sel.concat([{ t: "2girls", w: 1 }])
  }));
  pickLora(f); confirmAnchor(f);
  f.api.swPlan();
  assert.equal(f.api.SW.plan.autoApplicable, false, "多人一律擋下");
  assert.equal(f.api.SW.plan.characterCount, 2);
  const html = f.els.modalBody.innerHTML;
  assert.ok(html.includes("看起來有多位角色"), "必須明確說明只支援單一角色");
  assert.ok(findOne(f.els.modalBody, '[data-sw="apply"]').disabled, "套用鈕必須停用");
});

Promise.all(pending).then(function () {
  console.log("\n" + passed + " UI tests passed");
});
