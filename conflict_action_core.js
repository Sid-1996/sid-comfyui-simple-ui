/* conflict_action_core.js — 衝突處理的純邏輯層（不碰 DOM、不碰 localStorage、不發網路）
 *
 * 負責四件事，其餘都交給 app.js：
 *   1) 指紋：衝突物件沒有穩定 id，用 kind＋slot＋group＋sides 產生指紋（動作對應鍵）。
 *   2) 每個標籤可做的動作：自選標籤可「移除」；LoRA 觸發詞只能「本次生成不再帶入」。
 *   3) 純計算：移除一顆標籤後的新選取、LoRA 觸發詞抑制表。
 *   4) 記憶體復原堆疊（不落地，重新整理就消失）。
 *
 * 設計約束（依 simple_ui/AGENTS.md）：原生 JS、IIFE、掛 window.ConflictActionCore；
 * 無框架、無 build step、不碰 DOM／localStorage／網路。
 */
(function (root) {
  "use strict";

  var SEL_SOURCE = "sel";
  var LORA_PREFIX = "lora:";

  function txt(v) { return String(v == null ? "" : v).trim(); }

  /* 標籤正規化優先走 TagSemantics.normalize()（NFKC＋小寫＋底線/空白收斂），
   * 與 tags.js 的 norm 口徑一致；語意模組缺席時退回本地實作（含底線收斂），
   * 避免含底線的標籤在 planRemove／抑制表比對不到。
   * 本專案的正規化以 TagSemantics 為準，不要在這裡另創規則。 */
  function norm(v) {
    var s = txt(v);
    if (root.TagSemantics && typeof root.TagSemantics.normalize === "function") {
      try { return root.TagSemantics.normalize(s); } catch (e) { /* 退回本地實作 */ }
    }
    return s.toLowerCase().replace(/[_\s]+/g, " ").trim();
  }

  /* ── ① 指紋：動作對應鍵 ────────────────────────────────
   * 衝突物件沒有穩定 id，重算後索引會變；用「種類＋槽＋群組＋兩側的標籤與來源」
   * 產生可重現的指紋，重算後仍指向同一件事。
   */
  function fingerprint(conflict) {
    if (!conflict || typeof conflict !== "object") return "";
    var sides = Array.isArray(conflict.sides) ? conflict.sides : [];
    var tagPart = sides.map(function (s) {
      return txt(s && s.tag) + "@" + txt(s && s.source);
    }).join(",");
    return [txt(conflict.kind), txt(conflict.slot), txt(conflict.group), tagPart].join("|");
  }

  function sideKey(conflict, ci, si) {
    // ci 不參與：重算後衝突的索引會變，指紋才指得到同一件事
    return fingerprint(conflict) + "#" + si;
  }

  /* ── ② 每個標籤可做的動作 ──────────────────────────────
   * 只有使用者自己選的標籤（source = sel）可以真的移除；
   * LoRA 觸發詞（source = lora:<name>）不能移除，只能「本次生成不再帶入」。
   */
  function canRemove(side) { return !!side && txt(side.source) === SEL_SOURCE; }
  function canSuppress(side) { return !!side && txt(side.source).indexOf(LORA_PREFIX) === 0; }
  function loraName(side) {
    var s = txt(side && side.source);
    return s.indexOf(LORA_PREFIX) === 0 ? s.slice(LORA_PREFIX.length) : "";
  }

  function sideActions(conflict, side) {
    var acts = [];
    acts.push({ id: "keep", label: "保留這個", hint: "維持它，並把對面的標籤標成待處理。", tone: "soft" });
    if (canRemove(side)) {
      acts.push({ id: "remove", label: "移除這個標籤", hint: "只移除你選的標籤；其他設定不動。", tone: "danger" });
    }
    if (canSuppress(side)) {
      acts.push({ id: "suppress", label: "本次生成不再帶入這個觸發詞", hint: "只影響這一次；之後要到 LoRA 設定才能改回來。", tone: "warn" });
    }
    acts.push({ id: "source", label: "查看來源", hint: "說明它從哪裡來、怎麼改。", tone: "soft" });
    return acts;
  }

  /* 來源說明：純資訊，不改任何資料 */
  function sourceInfo(conflict, side) {
    var src = txt(side && side.source);
    var tag = txt(side && side.tag);
    if (src === SEL_SOURCE) {
      return { title: "你選的標籤", lines: [
        "「" + tag + "」是你自己在標籤庫點選的，存放在瀏覽器的選取清單裡。",
        "要改它：這裡可以直接移除，或回到標籤庫重新點選。"
      ] };
    }
    if (src.indexOf(LORA_PREFIX) === 0) {
      var name = loraName(side);
      return { title: "LoRA 觸發詞（" + name + "）", lines: [
        "「" + tag + "」是 LoRA「" + name + "」的個人觸發詞，會自動帶入提示詞。",
        "要永久改它：到 LoRA 面板修改這個 LoRA 的觸發詞；這裡只能做「本次生成不再帶入」。",
        "注意：少了觸發詞，這個 LoRA 的角色可能會走樣。"
      ] };
    }
    if (src === "wd14") {
      return { title: "圖片反推標籤", lines: [
        "「" + tag + "」是從圖片反推出來的標籤。",
        "要改它：重新反推一次圖片，或在提示詞裡自行刪除。"
      ] };
    }
    if (src === "author-local" || src === "author-civitai") {
      return { title: "LoRA 作者建議詞", lines: [
        "「" + tag + "」是 LoRA 作者建議的觸發詞。",
        "要改它：到 LoRA 面板調整這個 LoRA 的作者建議詞。"
      ] };
    }
    if (src === "freetext" || src === "manual") {
      return { title: "自由文字／手動輸入", lines: [
        "「" + tag + "」來自補充描述或手動輸入。",
        "要改它：直接編輯右側的補充描述文字。"
      ] };
    }
    return { title: src || "來源未標記", lines: [
      "「" + tag + "」的來源沒有標記，所以這裡不能直接改它。"
    ] };
  }

  /* ── ③ 純計算 ─────────────────────────────────────────
   * 移除一顆標籤：保留其他項目的順序與權重，只少那一筆。
   */
  function planRemove(selection, tag) {
    var list = Array.isArray(selection) ? selection : [];
    var want = norm(tag);
    var next = [], removed = [];
    list.forEach(function (item) {
      if (item && norm(item.t) === want) {
        if (removed.indexOf(txt(item.t)) < 0) removed.push(txt(item.t));
        return;
      }
      next.push(item);
    });
    return { sel: next, removed: removed, changed: next.length !== list.length };
  }

  /* LoRA 觸發詞抑制表（只在記憶體，不落地） */
  function suppressMap() { return {}; }

  function setSuppress(map, name, tag) {
    var next = {};
    Object.keys(map || {}).forEach(function (k) { next[k] = Object.assign({}, map[k]); });
    var key = txt(name);
    next[key] = Object.assign({}, next[key] || {});
    next[key][norm(tag)] = true;
    return next;
  }

  function clearSuppress(map, name, tag) {
    var next = {};
    Object.keys(map || {}).forEach(function (k) { next[k] = Object.assign({}, map[k]); });
    var key = txt(name);
    if (next[key]) {
      var copy = Object.assign({}, next[key]);
      delete copy[norm(tag)];
      if (Object.keys(copy).length) next[key] = copy;
      else delete next[key];
    }
    return next;
  }

  function isSuppressed(map, name, tag) {
    return !!(map && map[txt(name)] && map[txt(name)][norm(tag)]);
  }

  /* 把被抑制的觸發詞從 LoRA 清單拿掉（只影響這次組裝，不改持久設定） */
  function filterLoras(items, map) {
    var list = Array.isArray(items) ? items : [];
    if (!map || !Object.keys(map).length) return list;
    return list.map(function (it) {
      if (!it) return it;
      var hits = map[txt(it.name)];
      if (!hits || !Object.keys(hits).length) return it;
      var keep = function (t) { return !hits[norm(t)]; };
      var triggers = Array.isArray(it.triggers) ? it.triggers.filter(keep) : it.triggers;
      var personal = Array.isArray(it.personalTriggers) ? it.personalTriggers.filter(keep) : it.personalTriggers;
      if (triggers === it.triggers && personal === it.personalTriggers) return it;
      return Object.assign({}, it, { triggers: triggers, personalTriggers: personal });
    });
  }

  /* ── ④ 記憶體復原堆疊（重新整理就消失，不新增 localStorage key） ── */
  function undoStack() {
    var stack = [];
    return {
      push: function (entry) { stack.push(entry); return entry; },
      peek: function () { return stack.length ? stack[stack.length - 1] : null; },
      pop: function () { return stack.length ? stack.pop() : null; },
      size: function () { return stack.length; },
      list: function () { return stack.slice(); },
      clear: function () { stack = []; }
    };
  }

  root.ConflictActionCore = Object.freeze({
    SEL_SOURCE: SEL_SOURCE,
    LORA_PREFIX: LORA_PREFIX,
    fingerprint: fingerprint,
    sideKey: sideKey,
    canRemove: canRemove,
    canSuppress: canSuppress,
    loraName: loraName,
    sideActions: sideActions,
    sourceInfo: sourceInfo,
    planRemove: planRemove,
    suppressMap: suppressMap,
    setSuppress: setSuppress,
    clearSuppress: clearSuppress,
    isSuppressed: isSuppressed,
    filterLoras: filterLoras,
    undoStack: undoStack
  });
})(typeof window !== "undefined" ? window : globalThis);
