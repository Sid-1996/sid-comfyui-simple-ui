/* category_apply_core.js — 分類套用的純資料層（不碰 DOM、不碰 localStorage、不呼叫 Tags.restore）
 *
 * 由 app.js 的 CATEGORY_APPLY_PLANNER 區塊外移而來（程式碼逐字保留）：
 *   - CA_CATS 與 caInfo()：標籤 → 分類（經 window.TagCategories，選用、有防衛檢查）
 *   - caHistoryData()：分類套用資料的唯一讀取入口（original／reconstructed／unavailable）
 *   - caBuildCandidates()／caPlanApply()：候選建立與套用規劃（只回傳新陣列，絕不寫回 item.sel）
 *   - caPromptTokens()／caMergeExtra()／caExtraResult()：補充描述的合併去重
 *   - 角色專名／通用外觀特徵／跨分類候選的分層規則（caRoleGroup 等）
 *   - caGroupNote()／CA_RECON_WARNING：UI 會顯示的說明文案
 *
 * COMPOSE_PLANNER（多圖素材增量組合）仍在 app.js，以解構使用本檔的同名函式。
 * app.js 以解構取得同名常數與函式，呼叫端不需改名；
 * devtools/category_apply_test.mjs 直接載入本檔做無瀏覽器測試。
 *
 * 設計約束（依 simple_ui/AGENTS.md）：原生 JS、IIFE、掛 window.CategoryApplyCore；
 * 無框架、無 build step、不碰 DOM／localStorage／網路。
 */
(function (root) {
  "use strict";

  const CA_CATS = Object.freeze(["character", "clothing", "body", "pose", "expression",
    "composition", "background", "style", "adult", "other"]);

  function caNorm(s) {
    return String(s == null ? "" : s).toLowerCase().trim().replace(/[_\s]+/g, " ");
  }
  function caWeight(entry) {
    const w = Number(entry && entry.w);
    return Number.isFinite(w) && w > 0 ? w : 1;
  }
  function caInfo(entry) {
    const t = String((entry && entry.t) || "");
    const TC = window.TagCategories;
    const has = !!(TC && typeof TC.has === "function" && TC.has(t));
    const cat = has ? (TC.of(t) || "other") : "unknown";
    return { t, key: caNorm(t), has, cat, w: caWeight(entry) };
  }
  const CA_RECON_WARNING = "這張圖片沒有保存原始標籤。以下項目由歷史正向 Prompt 切分而來，無法分辨原始標籤、自由文字、LoRA trigger 或品質詞。分類僅供參考；請逐項確認後再套用。";
  // 唯一的分類套用資料入口：推定資料只從專用欄位讀，绝不寫回 item.sel。
  function caHistoryData(item) {
    if (!item || typeof item !== "object") return { source: "unavailable", sel: [] };
    const source = item.category_apply_source;
    if (source === "original" && Array.isArray(item.sel)) return { source: "original", sel: item.sel };
    if (source === "reconstructed" && Array.isArray(item.category_apply_sel)) {
      return { source: "reconstructed", sel: item.category_apply_sel };
    }
    // 舊 API 沒有 marker 但 sel 是有效陣列：視為原始資料，維持既有行為。
    if (source === undefined && Array.isArray(item.sel)) return { source: "original", sel: item.sel };
    return { source: "unavailable", sel: [] };
  }

  // character 分類混了大量通用外觀特徵：這些不能被當成角色專名自動換掉。
  const CA_GENERIC_CHAR = [
    /^\d+\+?\s*(boy|girl|other|male|female|people|person)s?$/,
    /\b(solo|everyone|multiple|group|couple|twins?|brothers?|sisters?|family|friends?)\b/,
    /\b(hair|bangs|braid|ponytail|twintail|ahoge|sidelocks|hairband|hairclip)\b/,
    /\b(eye|eyes|pupil|iris|eyelash|eyelashes|heterochromia)\b/,
    /\b(aged?|age|young|old|child|teen|mature|adult|baby|toddler)\b/,
    /\b(animal ears|cat ears|fox ears|rabbit ears|dog ears|tail|horns?|wings?|fang|pointy ears|antennae)\b/,
    /\b(maid|nurse|angel|demon|elf|vampire|witch|princess|knight|idol|teacher|student|ghost|doll|robot|monster|animal|dog|cat|bird|dragon)\b/,
    /\b(breasts?|ass|legs?|feet|collarbone|mole|scar|tattoo|skin|muscle)\b/,
    /^(cat ?girl|catgirl|fox girl|dragon girl|rabbit girl)\b/
  ];
  function caIsGenericChar(t) {
    const s = caNorm(t);
    return CA_GENERIC_CHAR.some(re => re.test(s));
  }
  function caHasSeries(t) { return /\([^)]+\)/.test(String(t || "")); }
  function caIsCrossClothing(t) {
    const s = caNorm(t);
    return /cosplay/.test(s) || caHasSeries(t);
  }
  // body 幾乎都是通用身體特徵；實測 737 筆只有 oripathy lesion (arknights)
  // 帶明確作品識別。排除 organ/medium 等通用消歧括號，不把 crest 類當角色名。
  const CA_GENERIC_PARENS = new Set([
    "organ", "medium", "object", "style", "weapon", "symbol", "emblem",
    "shape", "food", "chess", "creature", "animal", "flower", "plant",
    "pattern", "gemstone", "cup", "company", "phrase", "character",
    "female", "male", "bunny", "swimsuit", "casual",
    "1st costume", "2nd costume", "first ascension", "second ascension", "third ascension"
  ]);
  function caIsCrossBody(t) {
    const s = caNorm(t);
    if (!caHasSeries(s)) return false;
    const inner = ((s.match(/\(([^)]*)\)/) || [])[1] || "").trim();
    return !!inner && !CA_GENERIC_PARENS.has(inner);
  }
  function caRoleGroup(info) {
    if (info.cat !== "character") {
      if (info.cat === "clothing" && caIsCrossClothing(info.t)) return "cross-clothing";
      if (info.cat === "body" && caIsCrossBody(info.t)) return "cross-body";
      if (info.cat === "expression") return "cross-expression";
      return null;
    }
    if (caIsGenericChar(info.t)) return "generic";
    return caHasSeries(info.t) ? "name-certain" : "name-possible";
  }
  function caGroupNote(group) {
    switch (group) {
      case "name-certain": return "角色專名（含作品名，預先勾選，可取消）";
      case "name-possible": return "可能是角色名，也可能是通用詞，請確認";
      case "generic": return "通用外觀特徵（髮型／眼睛／人數／年齡等，預設不換）";
      case "cross-clothing": return "角色專屬服裝或 Cosplay，請確認是否一起換";
      case "cross-body": return "與作品／角色相關的人物設計，請確認是否一起換";
      case "cross-expression": return "表情可能影響角色辨識，請確認";
      case "other": return "已分類為「其他」，需逐項確認";
      case "unknown": return "不在分類表中的標籤，需逐項確認";
      default: return "";
    }
  }
  function caBuildCandidates(historySel, currentSel, cats, opts) {
    const want = cats instanceof Set ? new Set(cats)
      : new Set(Array.isArray(cats) ? cats : []);
    // 推定資料：所有候選預設不勾選，未知詞不列入候選（但仍留在歷史基底）。
    const reconstructed = !!(opts && opts.reconstructed);
    // 角色模式只有在 character 仍被選取時才有效，避免與UI狀態分離。
    const roleActive = !!(opts && opts.role) && want.has("character");
    const out = [];
    const seen = { history: new Set(), current: new Set() };
    [["history", historySel], ["current", currentSel]].forEach(pair => {
      const side = pair[0], list = pair[1];
      (Array.isArray(list) ? list : []).forEach((entry, index) => {
        if (!entry || typeof entry.t !== "string" || !entry.t.trim()) return;
        const info = caInfo(entry);
        if (reconstructed && info.cat === "unknown") return;
        if (!info.key || seen[side].has(info.key)) return;
        seen[side].add(info.key);
        const inCats = want.has(info.cat);
        const group = caRoleGroup(info);
        // 跨分類候選只在角色模式有效、且該分類未被使用者明確勾選時額外出現。
        const roleCross = roleActive && !inCats && !!group && group.indexOf("cross-") === 0;
        const needsOther = !info.has || info.cat === "other";
        if (needsOther && !want.has("other")) return;
        if (!inCats && !roleCross && !needsOther) return;
        let finalGroup = group || info.cat;
        let checked;
        if (needsOther) {
          finalGroup = info.has ? "other" : "unknown";
          checked = false;
        } else if (roleActive && !inCats && group) {
          finalGroup = group;
          checked = false;
        } else if (roleActive && info.cat === "character" && group) {
          // 角色模式內的 character 仍分層：專名預勾、通用特徵不勾。
          finalGroup = group;
          checked = group === "name-certain";
        } else {
          // 使用者明確勾選的分類（含手動加進來的 expression/clothing/body）
          // 一律恢復一般分類的預設行為，不沿用角色模式的預設不勾選。
          checked = true;
        }
        if (reconstructed) checked = false;
        out.push({
          id: side + ":" + info.key, side, index,
          t: info.t, key: info.key, w: info.w, cat: info.cat, has: info.has,
          group: finalGroup, note: caGroupNote(finalGroup), checked
        });
      });
    });
    return out;
  }
  function caPlanApply(historySel, currentSel, checkedIds, candidates, opts) {
    const checked = checkedIds instanceof Set ? checkedIds : new Set(checkedIds || []);
    const list = Array.isArray(candidates) ? candidates : [];
    const reconstructed = !!(opts && opts.reconstructed);
    const hist = (Array.isArray(historySel) ? historySel : [])
      .filter(e => e && typeof e.t === "string" && e.t.trim());
    const removeSet = new Set(), addList = [], seenAdd = new Set(), oldW = new Map();
    list.forEach(c => {
      if (!checked.has(c.id)) return;
      if (c.side === "history") {
        removeSet.add(c.key);
        if (!oldW.has(c.key)) oldW.set(c.key, c.w);
      } else if (!seenAdd.has(c.key)) {
        seenAdd.add(c.key);
        addList.push(c);
      }
    });
    const addByCat = new Map();
    addList.forEach(c => {
      if (!addByCat.has(c.cat)) addByCat.set(c.cat, []);
      addByCat.get(c.cat).push(c);
    });
    // 推定資料：目前 Prompt 沒有同分類來源時，不允許「移除但不加入」的隱含刪除。
    let blockedCats = [];
    if (reconstructed) {
      const blocked = new Set();
      list.forEach(c => {
        if (checked.has(c.id) && c.side === "history" && !addByCat.has(c.cat)) blocked.add(c.cat);
      });
      if (blocked.size) {
        list.forEach(c => {
          if (c.side === "history" && checked.has(c.id) && blocked.has(c.cat)) {
            removeSet.delete(c.key);
            oldW.delete(c.key);
          }
        });
        blockedCats = Array.from(blocked);
      }
    }
    const result = [], usedCats = new Set(), addedKeys = new Set();
    // 人工取消移除的歷史標籤仍留在結果裡：目前的同 key 標籤不得再插入一次。
    const keepKeys = new Set(hist
      .filter(e => !removeSet.has(caNorm(e.t)))
      .map(e => caNorm(e.t)));
    const pushAdds = cat => {
      (addByCat.get(cat) || []).forEach(c => {
        if (keepKeys.has(c.key) || result.some(x => caNorm(x.t) === c.key)) return;
        result.push({ t: c.t, w: c.w });
        addedKeys.add(c.key);
      });
      usedCats.add(cat);
    };
    hist.forEach(entry => {
      const info = caInfo(entry);
      if (addByCat.has(info.cat) && !usedCats.has(info.cat)) pushAdds(info.cat);
      if (!removeSet.has(info.key)) result.push({ t: entry.t, w: caWeight(entry) });
    });
    addByCat.forEach((v, cat) => { if (!usedCats.has(cat)) pushAdds(cat); });
    const weightChanges = [];
    addList.forEach(c => {
      const from = oldW.get(c.key);
      if (from != null && Math.abs(from - c.w) > 1e-9) {
        weightChanges.push({ t: c.t, from, to: c.w });
      }
    });
    return {
      nextSel: result,
      remove: list.filter(c => c.side === "history" && checked.has(c.id)),
      add: list.filter(c => c.side === "current" && checked.has(c.id) && addedKeys.has(c.key)),
      stats: { removeCount: removeSet.size, addCount: addedKeys.size, weightChanges,
        blockedCurrentMissing: blockedCats }
    };
  }
  function caPromptTokens(text) {
    const out = new Set();
    String(text == null ? "" : text).split(/[,\r\n]+/).forEach(seg => {
      let t = String(seg).trim();
      if (!t) return;
      const m = t.match(/^\(\s*([^()]*?)\s*\)$/);
      if (m) t = String(m[1]).split(":")[0].trim();
      const k = caNorm(t);
      if (k) out.add(k);
    });
    return out;
  }
  function caMergeExtra(current, history) {
    const base = String(current == null ? "" : current);
    const have = caPromptTokens(base);
    const add = [];
    String(history == null ? "" : history).split(/[,\r\n]+/).forEach(seg => {
      const s = String(seg).trim();
      if (!s) return;
      const k = caNorm(s);
      if (k && !have.has(k)) { have.add(k); add.push(s); }
    });
    return add.length ? (base.trim() ? base.trim() + ", " + add.join(", ") : add.join(", ")) : base;
  }
  function caExtraResult(mode, current, history) {
    if (mode === "replace") return String(history == null ? "" : history);
    if (mode === "merge") return caMergeExtra(current, history);
    return String(current == null ? "" : current);
  }

  root.CategoryApplyCore = Object.freeze({
    CA_CATS, CA_RECON_WARNING, caNorm, caWeight, caInfo, caHistoryData,
    caIsGenericChar, caHasSeries, caIsCrossClothing, caIsCrossBody, caRoleGroup, caGroupNote,
    caBuildCandidates, caPlanApply, caPromptTokens, caMergeExtra, caExtraResult
  });
})(typeof window !== "undefined" ? window : globalThis);
