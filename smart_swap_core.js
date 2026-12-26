/* smart_swap_core.js — Smart Character Swap：純規則 planner／逐項選擇／fingerprint
 *
 * 只做規劃與投影，不執行：不碰 DOM、localStorage、網路、模型、正式服務或歷史資料。
 * 分類一律使用注入的既有 window.TagCategories，不建立第二套分類表；
 * 角色分組規則沿用 app.js 的 ca* 規則（同型判斷式），LoRA 詞保留來源／群組邊界。
 *
 * 暴露：window.SmartSwapCore = { version, norm, planCharacterSwap, buildApplyView, fingerprint }
 */
(function (root) {
  "use strict";

  var VERSION = "prototype-ui/1";

  // 與 category_apply_core.js::caNorm（原 app.js）相同：底線／空白互通、大小寫不拘。
  function norm(s) {
    return String(s == null ? "" : s).toLowerCase().trim().replace(/[_\s]+/g, " ");
  }
  function weight(entry) {
    var w = Number(entry && entry.w);
    return Number.isFinite(w) && w > 0 ? w : 1;
  }
  function hasSeries(t) { return /\([^)]+\)/.test(String(t || "")); }

  // 與 app.js::CA_GENERIC_CHAR 同一組判斷式：character 類裡的通用外觀詞。
  var GENERIC_CHAR = [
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
  var GENERIC_PARENS = new Set([
    "organ", "medium", "object", "style", "weapon", "symbol", "emblem",
    "shape", "food", "chess", "creature", "animal", "flower", "plant",
    "pattern", "gemstone", "cup", "company", "phrase", "character",
    "female", "male", "bunny", "swimsuit", "casual",
    "1st costume", "2nd costume", "first ascension", "second ascension", "third ascension"
  ]);
  function isGenericChar(t) {
    var s = norm(t);
    return GENERIC_CHAR.some(function (re) { return re.test(s); });
  }
  function isCrossClothing(t) { return /cosplay/.test(norm(t)) || hasSeries(t); }
  function isCrossBody(t) {
    var s = norm(t);
    if (!hasSeries(s)) return false;
    var inner = (((s.match(/\(([^)]*)\)/) || [])[1] || "")).trim();
    return !!inner && !GENERIC_PARENS.has(inner);
  }

  // 保留的類別：換角色時一律沿用來源，不因作者詞或同分類而改動。
  var PRESERVE_CATS = Object.freeze(["clothing", "pose", "expression", "composition", "background", "style", "adult"]);

  /* ── 語意層（TagSemantics）────────────────────────────────
   * 互斥關係只由語意層的 slot 決定：「同分類」不等於「互斥」。
   * 語意模組不存在時一律保守（不替換），不做任何猜測。
   * 目前語意層只認 eye_color 與 hair_color；hair_length 等不建立互斥規則。 */
  function resolveSem(deps) {
    var s = (deps && deps.TagSemantics) || (root && root.TagSemantics) || null;
    if (!s || typeof s.slotOf !== "function" || typeof s.isExclusive !== "function") return null;
    return s;
  }
  // 兩個詞的互斥關係：{ slot, label } 或 null（同 slot 且明確互斥才算）。
  function conflictOf(sem, aTag, bTag) {
    if (!sem || !aTag || !bTag) return null;
    if (typeof sem.conflict === "function") {
      var c = sem.conflict(aTag, bTag);
      return c ? { slot: c.slot, label: c.label } : null;
    }
    if (!sem.isExclusive(aTag, bTag)) return null;
    var info = sem.slotOf(aTag);
    return info ? { slot: info.slot, label: info.label } : null;
  }
  // 詞的標準形式；未知詞回 null（不猜）。
  function canonicalOf(sem, tag) {
    if (!sem || typeof sem.canonical !== "function") return null;
    return sem.canonical(tag) || null;
  }
  // 來源標籤與錨點特徵是否其實是同一個標準詞（只是寫法不同）。
  function sameCanonical(sem, tag, anchor) {
    if (!sem || !anchor) return false;
    var c = canonicalOf(sem, tag);
    if (!c) return false;
    var lists = [anchor.traits || [], anchor.triggerTraits || []];
    for (var i = 0; i < lists.length; i++) {
      for (var j = 0; j < lists[i].length; j++) {
        if (canonicalOf(sem, lists[i][j]) === c) return true;
      }
    }
    return false;
  }
  // 依可信度順序找互斥候選：使用者確認 > LoRA 個人觸發詞 > 作者詞。
  // 找不到回 null（保留來源）。
  function findTraitConflict(sem, sourceTag, anchor, authorIndex) {
    if (!sem) return null;
    var i, c, list;
    if (anchor && anchor.traits) {
      list = anchor.traits;
      for (i = 0; i < list.length; i++) {
        c = conflictOf(sem, sourceTag, list[i]);
        if (c) return {
          trait: list[i], slot: c.slot, label: c.label, traitSource: "user-confirmed",
          defaultSelected: true,
          reason: "與你確認的目標特徵明確互斥（" + (c.label || c.slot) + "），可替換。"
        };
      }
    }
    if (anchor && anchor.triggerTraits) {
      list = anchor.triggerTraits;
      for (i = 0; i < list.length; i++) {
        c = conflictOf(sem, sourceTag, list[i]);
        if (c) return {
          trait: list[i], slot: c.slot, label: c.label, traitSource: "lora-trigger",
          defaultSelected: false,
          reason: "LoRA 觸發詞帶出的特徵與你原本的標籤同屬「" + (c.label || c.slot) +
            "」且互斥；可替換，但預設不勾選。"
        };
      }
    }
    var ac = authorConflict(sem, sourceTag, authorIndex);
    if (ac) {
      // 同一個作者詞只能用一次：來源有兩個同 slot 標籤時，另一個必須原樣保留。
      authorIndex.consumed[ac.canonical] = true;
      return {
        trait: ac.text, slot: ac.slot, label: ac.label, traitSource: "author-word",
        authorSource: ac.source, groupIndex: ac.groupIndex, wordIndex: ac.wordIndex,
        defaultSelected: false,
        reason: "LoRA 作者建議的詞與你原本的標籤同屬「" + (ac.label || ac.slot) +
          "」且互斥；可替換，但預設不勾選。"
      };
    }
    return null;
  }
  // 作者詞索引：只有語意層認得、且來源允許提出替換的詞才進索引。
  function buildAuthorIndex(sem, groups) {
    var idx = { bySlot: Object.create(null), consumed: Object.create(null) };
    if (!sem) return idx;
    groups.forEach(function (g) {
      g.group.forEach(function (word, wi) {
        if (typeof word !== "string" || !word.trim()) return;
        if (typeof sem.canResolveConflict === "function" && !sem.canResolveConflict(word, "author-word")) return;
        var info = typeof sem.slotOf === "function" ? sem.slotOf(word) : null;
        if (!info || !info.exclusive) return;
        if (!idx.bySlot[info.slot]) idx.bySlot[info.slot] = [];
        idx.bySlot[info.slot].push({
          text: word, canonical: info.canonical || norm(word), slot: info.slot, label: info.label,
          source: g.source, groupIndex: g.groupIndex, wordIndex: wi
        });
      });
    });
    return idx;
  }
  // 來源標籤找作者詞候選：同 slot、不同值、且尚未被其他來源標籤用掉。
  function authorConflict(sem, sourceTag, authorIndex) {
    if (!sem || !authorIndex || !authorIndex.bySlot) return null;
    var info = sem.slotOf(sourceTag);
    if (!info || !info.exclusive) return null;
    var list = authorIndex.bySlot[info.slot];
    if (!list || !list.length) return null;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.canonical === info.canonical) continue;      // 同一個值：不是互斥
      if (authorIndex.consumed[c.canonical]) continue;    // 已被別的來源標籤用掉
      return c;
    }
    return null;
  }

  function infoOf(tc, t) {
    var has = !!(tc && typeof tc.has === "function" && tc.has(t));
    var cat = has ? (typeof tc.of === "function" ? (tc.of(t) || "other") : "other") : "unknown";
    return { t: t, key: norm(t), has: has, cat: cat, group: roleGroup(has, cat, t) };
  }
  function roleGroup(has, cat, t) {
    if (cat === "clothing") return isCrossClothing(t) ? "cross-clothing" : null;
    if (cat === "body") return isCrossBody(t) ? "cross-body" : null;
    if (cat === "expression") return "cross-expression";
    if (cat !== "character") return null;
    if (isGenericChar(t)) return "generic";
    return hasSeries(t) ? "name-certain" : "name-possible";
  }

  function cleanTraitList(list) {
    return (Array.isArray(list) ? list : [])
      .filter(function (x) { return typeof x === "string" && x.trim(); })
      .map(function (x) { return x.trim(); });
  }
  function readAnchor(target) {
    var a = target && target.identityAnchor;
    if (!a || typeof a !== "object" || a.confirmed !== true) return null;
    var name = typeof a.name === "string" ? a.name.trim() : "";
    // traits：使用者明確確認的外觀特徵（可信度最高）。
    var traits = cleanTraitList(a.traits);
    // triggerTraits：LoRA 個人觸發詞推導出的外觀特徵（不是使用者親手確認）。
    var triggerTraits = cleanTraitList(a.triggerTraits);
    if (!name && !traits.length && !triggerTraits.length) return null;
    return Object.freeze({
      name: name, traits: Object.freeze(traits), triggerTraits: Object.freeze(triggerTraits),
      source: "user-confirmed"
    });
  }
  function authorGroupsOf(target) {
    var raw = (target && Array.isArray(target.authorGroups)) ? target.authorGroups : [];
    return raw.map(function (g, gi) {
      var src = (g && typeof g.source === "string" && g.source.trim()) ? g.source.trim() : "unknown";
      var words = (g && Array.isArray(g.group)) ? g.group.slice() : [];
      return Object.freeze({ source: src, group: Object.freeze(words), groupIndex: gi });
    });
  }

  function validateSource(source) {
    var s = source && typeof source === "object" ? source : {};
    var invalid = [];
    var type = s.sourceType;
    if (type !== "original" && type !== "reconstructed") type = "unavailable";
    if (type === "unavailable") invalid.push("sourceType");
    var complete = s.complete === true;
    if (!complete) invalid.push("complete");
    var count = s.characterCount;
    if (count !== 1) invalid.push("characterCount");
    var selRaw = Array.isArray(s.sel) ? s.sel : [];
    if (!Array.isArray(s.sel)) invalid.push("sel");
    var sel = [];
    selRaw.forEach(function (e, i) {
      if (!e || typeof e !== "object") { invalid.push("sel[" + i + "]"); return; }
      if (typeof e.t !== "string" || !e.t.trim()) { invalid.push("sel[" + i + "].t"); return; }
      sel.push({ t: e.t, w: weight(e), index: i });
    });
    var posText = typeof s.posText === "string" ? s.posText : "";
    if (typeof s.posText !== "string" && s.posText != null) invalid.push("posText");
    var historyExtra = typeof s.historyExtra === "string" ? s.historyExtra : "";
    var historyExtraPresent = s.historyExtraPresent === true && typeof s.historyExtra === "string";
    var negRaw = typeof s.negRaw === "string" ? s.negRaw : "";
    if (typeof s.negRaw !== "string" && s.negRaw != null) invalid.push("negRaw");
    return {
      sourceType: type, complete: complete, characterCount: count, sel: sel,
      posText: posText, historyExtra: historyExtra, historyExtraPresent: historyExtraPresent,
      negRaw: negRaw, invalid: invalid
    };
  }

  function preserveLine(cat) {
    return ({
      clothing: "服裝", pose: "姿勢", expression: "表情",
      composition: "構圖", background: "背景", style: "畫風", adult: "成人內容"
    })[cat] || cat;
  }

  // 穩定 item id：由語意（side/key/來源位置）產生，不使用 plan 陣列 index。
  function idFactory() {
    var used = Object.create(null);
    return function (base) {
      var n = used[base] || 0;
      used[base] = ++n;
      return n === 1 ? base : base + "#" + n;
    };
  }
  function overrideValue(overrides, id) {
    if (!overrides) return null;
    if (typeof overrides.has === "function" && typeof overrides.get === "function") {
      return overrides.has(id) ? !!overrides.get(id) : null;
    }
    if (typeof overrides === "object" && Object.prototype.hasOwnProperty.call(overrides, id)) {
      return !!overrides[id];
    }
    return null;
  }
  function selectionFor(item, overrides) {
    var o = overrideValue(overrides, item.id);
    if (o !== null) return o;                              // 使用者明確勾選優先
    if (item.defaultSelected === false) return false;      // 預設不勾選（例如作者詞觸發的替換）
    var chosen = !!item.change && (item.action === "replace" || item.action === "add");
    return chosen;
  }

  // 由來源 sel 與最終選擇重建 Positive：與 plan.nextSel 共用同一套邏輯。
  function buildSel(rawSel, items, canAuto, overrides) {
    var byIndex = Object.create(null), emitted = Object.create(null), seen = Object.create(null), out = [];
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (it.side === "source" && typeof it.sourceIndex === "number") byIndex[it.sourceIndex] = it;
    });
    (Array.isArray(rawSel) ? rawSel : []).forEach(function (e, i) {
      var k = norm(e.t);
      if (seen[k]) return;                 // 重複標籤：只留先出現的原始寫法
      var it = byIndex[i];
      if (!it) return;
      seen[k] = true;
      var applied = canAuto && selectionFor(it, overrides) && it.change && it.change.kind === "replace";
      if (applied) {
        var tk = norm(it.change.to);
        if (!emitted[tk]) { out.push({ t: it.change.to, w: e.w }); emitted[tk] = true; return; }
      }
      out.push({ t: e.t, w: e.w });
      emitted[k] = true;
    });
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (it.side !== "anchor" && it.side !== "target-author") return;
      if (!it.change || it.change.kind !== "add") return;
      if (!canAuto || !selectionFor(it, overrides)) return;
      var k = norm(it.change.to);
      if (emitted[k]) return;
      out.push({ t: it.change.to, w: it.weight || 1 });
      emitted[k] = true;
    });
    return out;
  }

  function posTextFor(src, opts) {
    var wantHistory = !!(opts && opts.posSource === "history");
    if (wantHistory && src.historyExtraPresent && typeof src.historyExtra === "string") return src.historyExtra;
    return src.posText;
  }
  function chosenPosSource(src, opts) {
    var wantHistory = !!(opts && opts.posSource === "history");
    return (wantHistory && src.historyExtraPresent) ? "history" : "current";
  }

  /**
   * planCharacterSwap(input, deps, opts) -> plan（純函式）
   * input.source: { sel:[{t,w}], posText（目前 #pos）, historyExtra, historyExtraPresent,
   *                 negRaw, sourceType, complete, characterCount }
   * input.target: { name, display, enabled, identityAnchor, authorGroups:[{source,group:[]}], ... }
   * deps: { TagCategories }（未提供時讀 root.TagCategories）
   * opts: { overrides: Map|物件（item id -> boolean）, posSource: "current"|"history" }
   */
  function planCharacterSwap(input, deps, opts) {
    var tc = (deps && deps.TagCategories) || (root && root.TagCategories) || null;
    var sem = resolveSem(deps);
    var src = validateSource(input && input.source);
    var target = (input && input.target && typeof input.target === "object") ? input.target : {};
    var anchor = readAnchor(target);
    var authorGroups = authorGroupsOf(target);
    // 作者詞索引只收「語意層認得 + 來源允許提出替換」的詞；其餘維持 review。
    var authorIndex = buildAuthorIndex(sem, authorGroups);
    var blockReasons = [];
    if (src.sourceType === "unavailable") blockReasons.push("來源資料不足，無法判斷原始 Positive。");
    if (!src.complete) blockReasons.push("來源資料不完整。");
    if (!src.sel.length) blockReasons.push("來源 Positive 標籤不足。");
    if (src.characterCount !== 1) blockReasons.push("角色數量不是一位；目前只支援單角色，不自動套用。");
    if (src.invalid.length) blockReasons.push("來源欄位格式錯誤：" + src.invalid.join("、") + "。");
    if (!anchor) blockReasons.push("缺少使用者確認的目標身份錨點，不猜測身份。");
    var inferred = src.sourceType === "reconstructed";
    if (inferred) blockReasons.push("來源為 WD14 推測（非原始 Prompt），所有變更需人工確認。");
    var canAuto = blockReasons.length === 0;
    var overrides = opts && opts.overrides;

    var items = [];
    var usedKeys = Object.create(null);
    var usedTo = Object.create(null);
    var sourceCanonicals = Object.create(null);
    var consumedAuthor = Object.create(null);
    var nextId = idFactory();
    var anchorNameKey = anchor && anchor.name ? norm(anchor.name) : null;
    var anchorTraitKeys = anchor ? anchor.traits.map(norm) : [];
    function pushItem(item, baseId) {
      item.id = nextId(baseId);
      item.action = ["keep", "add", "replace", "review", "unknown"].indexOf(item.action) >= 0 ? item.action : "unknown";
      item.inferred = inferred;
      item.weight = item.weight == null ? 1 : item.weight;
      item.change = item.change || null;
      item.selected = selectionFor(item, overrides);
      item.applied = canAuto && item.selected && !!item.change;
      items.push(item);
      return item;
    }
    function remember(key) { usedKeys[key] = true; }

    // 1) 來源 Positive：依原順序逐項分類；重複（底線／空格正規化後）只留第一個顯示文字。
    src.sel.forEach(function (e, i) {
      var inf = infoOf(tc, e.t);
      var baseId = "s:" + inf.key;
      if (usedKeys[inf.key]) {
        pushItem({ action: "keep", side: "source", sourceIndex: i, t: e.t, key: inf.key,
          cat: inf.cat, group: inf.group, reason: "與前面的標籤重複，保留先出現的寫法，不重複加入。" }, baseId + "-dup");
        return;
      }
      remember(inf.key);
      var srcCanon = canonicalOf(sem, e.t);
      if (srcCanon) sourceCanonicals[srcCanon] = true;
      var base = { side: "source", sourceIndex: i, t: e.t, key: inf.key, cat: inf.cat, has: inf.has, group: inf.group, weight: e.w };
      var action = "keep", reason = "", to = null, slot = null, candidate = null, change = null;
      var traitSource = null, authorSource = null, defaultSelected = null;

      if (!inf.has || inf.cat === "unknown") {
        action = "unknown";
        reason = "無法辨識的來源詞，原樣保留，不拆解也不刪除。";
      } else if (PRESERVE_CATS.indexOf(inf.cat) >= 0 || (inf.group && inf.group.indexOf("cross-") === 0)) {
        action = "keep";
        reason = "預設保留來源的" + preserveLine(inf.cat) + "，換角色不覆蓋。";
      } else if (inf.group === "name-certain" || inf.group === "name-possible") {
        if (anchorNameKey && anchorNameKey !== inf.key && !usedTo[anchorNameKey]) {
          action = canAuto ? "replace" : "review";
          to = anchor.name;
          slot = "identity";
          reason = canAuto ? "依你確認的目標角色身份，替換來源角色名。" : "來源角色名與目標不同；需你確認後才替換。";
          change = { kind: "replace", to: to };
        } else {
          action = "keep";
          reason = anchorNameKey === inf.key ? "來源角色名與目標一致，保留。" : "缺少可確認的目標角色名，保留來源。";
        }
      } else if (inf.cat === "character") {
        var equalAnchor = anchorTraitKeys.indexOf(inf.key) >= 0 || inf.key === anchorNameKey ||
          sameCanonical(sem, inf.t, anchor);
        if (equalAnchor) {
          action = "keep";
          reason = "來源已支援的目標特徵，保留且不重複加入。";
        } else if (anchor) {
          // 依可信度找互斥候選：使用者確認 > LoRA 個人觸發詞 > 作者詞。
          var hit = findTraitConflict(sem, inf.t, anchor, authorIndex);
          if (hit) {
            action = canAuto ? "replace" : "review";
            to = hit.trait;
            slot = hit.slot;
            traitSource = hit.traitSource;
            authorSource = hit.authorSource || null;
            defaultSelected = hit.defaultSelected === false ? false : null;
            reason = canAuto ? hit.reason : "與目標特徵互斥（" + (hit.label || hit.slot) + "），但需你確認後才替換。";
            change = { kind: "replace", to: to };
            if (hit.traitSource === "author-word") consumedAuthor[norm(hit.trait)] = true;
          } else {
            action = "keep";
            reason = "通用外觀特徵，不一概而論；保留來源。";
          }
        } else {
          action = "keep";
          reason = "通用外觀特徵，缺少可信身份錨點，保留來源。";
        }
      } else {
        action = "keep";
        reason = "非角色身份分類，保留來源。";
      }

      if ((action === "replace" || action === "review") && to && !canAuto) {
        candidate = to;
        action = "review";
      }
      if (action === "replace" && to) {
        var toKey = norm(to);
        if (!toKey || toKey === inf.key) {
          action = "keep"; reason = "目標詞與來源相同，保留原寫法。"; to = null; change = null;
        } else if (usedTo[toKey]) {
          action = "review"; candidate = to; to = null; change = null;
          reason = "目標詞已由前一項加入，保留原詞待確認。";
        }
      }
      if (to) usedTo[norm(to)] = true;

      var item = pushItem(Object.assign({}, base, {
        action: action, reason: reason, slot: slot,
        traitSource: traitSource, authorSource: authorSource, defaultSelected: defaultSelected,
        from: { t: e.t, w: e.w }, to: to ? { t: to, w: e.w } : null,
        candidate: candidate, change: change
      }), baseId);
      if (item.action === "review" && candidate && !to) item.candidateTo = candidate;
    });

    // 2) 身份錨點帶入的必要詞：只有使用者確認過的才可能 auto add。
    if (anchor) {
      if (anchor.name && !usedTo[anchorNameKey] && !usedKeys[anchorNameKey]) {
        pushItem({ action: canAuto ? "add" : "review", side: "anchor", t: anchor.name, key: anchorNameKey,
          source: "user-anchor", reason: canAuto ? "你確認的目標角色啟動詞，加入提示詞。" : "你確認的目標角色名稱；需確認後才加入。",
          from: null, to: canAuto ? { t: anchor.name, w: 1 } : null,
          candidate: canAuto ? null : anchor.name,
          change: { kind: "add", to: anchor.name } }, "a:name:" + anchorNameKey);
        if (canAuto) usedTo[anchorNameKey] = true;
      }
      anchor.traits.forEach(function (tr) {
        var k = norm(tr);
        if (usedTo[k] || usedKeys[k]) return;
        pushItem({ action: canAuto ? "add" : "review", side: "anchor", t: tr, key: k, source: "user-anchor",
          traitSource: "user-confirmed",
          reason: canAuto ? "你確認的目標角色特徵，加入提示詞。" : "你確認的目標特徵；需確認後才加入。",
          from: null, to: canAuto ? { t: tr, w: 1 } : null, candidate: canAuto ? null : tr,
          change: { kind: "add", to: tr } }, "a:trait:" + k);
        if (canAuto) usedTo[k] = true;
      });
      // LoRA 個人觸發詞（anchor.triggerTraits）刻意不在這裡新增：
      //   它只用來「找明確 slot 互斥的替換候選」（見 findTraitConflict），沒有互斥衝突時一律不新增。
      //   觸發詞本來就由 LoRA 機制單獨注入提示詞，planner 再加一次會重複、也會污染標籤清單。
      //   觸發詞也不得被升格成「使用者親手確認的特徵」（那是 anchor.traits 的專屬路徑）。
    }

    // 3) 作者詞：保留來源與群組邊界；預設不自動加入，也不覆蓋來源服裝／動作。
    authorGroups.forEach(function (g) {
      g.group.forEach(function (word, wi) {
        if (typeof word !== "string" || !word.trim()) return;
        var key = norm(word);
        // 已被替換候選消耗的作者詞：不再另立一筆（避免同一個詞既被加又被換）。
        if (consumedAuthor[key]) return;
        var inf = infoOf(tc, word);
        var action, reason;
        if (usedTo[key] || usedKeys[key]) {
          action = "keep"; reason = "與來源或身份錨點重複，不重複加入。";
        } else if (canonicalOf(sem, word) && sourceCanonicals[canonicalOf(sem, word)]) {
          action = "keep"; reason = "與來源標籤是同一個特徵的不同寫法，不重複加入。";
        } else if (!anchor) {
          action = "review"; reason = "作者提供的詞，不等於身份錨點；需你確認。";
        } else if (PRESERVE_CATS.indexOf(inf.cat) >= 0 || (inf.group && inf.group.indexOf("cross-") === 0)) {
          action = "review"; reason = "作者詞屬" + preserveLine(inf.cat) + "，預設不覆蓋來源，需你確認。";
        } else if (anchorTraitKeys.indexOf(key) >= 0 || key === anchorNameKey) {
          action = "review"; reason = "作者詞與你確認的錨點相符，但來源沒有對應詞；需你確認是否加入。";
        } else {
          action = "review"; reason = "作者詞未經你確認為身份特徵，只列為候選，不自動加入。";
        }
        pushItem({ action: action, side: "target-author", t: word, key: key, cat: inf.cat,
          has: inf.has, group: inf.group, source: g.source, groupMembers: g.group.slice(),
          groupIndex: g.groupIndex, wordIndex: wi, reason: reason, from: null, to: null, candidate: null,
          change: action === "review" ? { kind: "add", to: word } : null },
        "w:" + g.source + ":" + g.groupIndex + ":" + wi + ":" + key);
      });
    });

    // 4) #pos 自由文字：不解析、不重寫；来源由 opts.posSource 決定，預設是目前文字。
    if (src.posText) {
      pushItem({ action: "keep", side: "freetext", t: src.posText, source: "freetext",
        reason: "補充描述逐字保留，不自動改寫未知文字。" }, "f:pos");
    }

    var nextSel = buildSel(src.sel, items, canAuto, overrides);
    var posText = posTextFor(src, opts);
    var posSource = chosenPosSource(src, opts);

    // 5) Negative 完全不參與規劃：只原樣回傳，沒有任何 item 指向它。
    var counts = { keep: 0, add: 0, replace: 0, review: 0, unknown: 0 };
    items.forEach(function (it) { counts[it.action]++; });

    var lines = [];
    lines.push(inferred ? "來源：依圖片重新推測（WD14），不是原始 Prompt。" : "來源：原始 Prompt。");
    if (anchor && anchor.name) lines.push("角色：來源 → " + anchor.name + "（依你確認的身份錨點）。");
    items.forEach(function (it) {
      if (it.action === "replace") lines.push("替換：" + it.from.t + " → " + it.to.t + "。" + it.reason);
      else if (it.action === "add") lines.push("新增：" + it.t + "。" + it.reason);
      else if (it.action === "review") lines.push("需你確認：" + (it.candidateTo || it.t) + "。" + it.reason);
      else if (it.action === "unknown") lines.push("保留（無法辨識）：" + it.t + "。");
    });
    lines.push("服裝、姿勢、表情、構圖、背景與風格：保留來源。");
    lines.push("#pos 補充描述：使用" + (posSource === "history" ? "歷史圖片的文字" : "目前的文字") + "，逐字保留。");
    lines.push("Negative Prompt：完全不處理，逐字不變。");
    var enabledNow = target.enabled === true;
    lines.push("目標 LoRA：" + (target.display || target.name || "未指定") +
      (enabledNow ? "（已啟用）。" : "（目前未啟用；確認套用時才會啟用，規劃過程不會改動它）。"));
    blockReasons.forEach(function (r) { lines.push("不自動套用：" + r); });

    var summary = counts.replace + " 項替換、" + counts.add + " 項新增、" +
      counts.review + " 項待確認、" + counts.keep + " 項保留、" + counts.unknown + " 項無法辨識。";
    if (!canAuto) summary += "本次不自動套用，需人工確認。";

    return Object.freeze({
      version: VERSION,
      sourceLabel: inferred ? "reconstructed（WD14 推測／inferred）" : (src.sourceType === "original" ? "original" : "unavailable"),
      inferred: inferred,
      complete: src.complete,
      characterCount: src.characterCount,
      autoApplicable: canAuto,
      blockReasons: Object.freeze(blockReasons.slice()),
      items: Object.freeze(items),
      counts: Object.freeze(counts),
      overrides: overrides || null,
      posSource: posSource,
      posSources: Object.freeze({
        current: src.posText,
        history: src.historyExtraPresent ? src.historyExtra : null,
        historyAvailable: src.historyExtraPresent
      }),
      nextSel: Object.freeze(nextSel.map(function (e) { return Object.freeze({ t: e.t, w: e.w }); })),
      nextPosText: posText,
      negativeRaw: src.negRaw,
      negativeAction: "untouched",
      targetLora: Object.freeze({
        name: typeof target.name === "string" ? target.name : "",
        display: typeof target.display === "string" ? target.display : "",
        enabledNow: enabledNow,
        willEnableOnConfirm: !enabledNow
      }),
      authorGroups: Object.freeze(authorGroups.map(function (g) {
        return Object.freeze({ source: g.source, group: Object.freeze(g.group.slice()) });
      })),
      sideEffects: Object.freeze({
        uiLoras: "none", localStorage: "none", history: "none", generation: "none", negative: "none"
      }),
      historyWrite: "none",
      preview: Object.freeze({
        summary: summary,
        lines: Object.freeze(lines.slice()),
        text: lines.join("\n")
      })
    });
  }

  // 純投影：依目前使用者選擇重算套用視圖。opts 可覆蓋 plan 的 overrides／posSource。
  function buildApplyView(plan, input, opts) {
    var p = plan || {};
    var src = validateSource(input && input.source);
    var overrides = (opts && opts.overrides) || p.overrides || null;
    var posSource = (opts && opts.posSource) || p.posSource || "current";
    var canAuto = p.autoApplicable === true;
    var raw = input && input.source && typeof input.source.negRaw === "string" ? input.source.negRaw : (p.negativeRaw || "");
    return Object.freeze({
      applyable: canAuto,
      sel: Object.freeze(buildSel(src.sel, p.items, canAuto, overrides).map(function (e) {
        return Object.freeze({ t: e.t, w: e.w });
      })),
      posText: posTextFor(src, { posSource: posSource }),
      posSource: chosenPosSource(src, { posSource: posSource }),
      negativeRaw: raw,
      negativeAction: "untouched",
      targetLora: p.targetLora
    });
  }

  // 穩定 fingerprint：key 排序後序列化，供 UI 比對「預覽期間資料是否改變」。
  function stable(value) {
    if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
    if (value && typeof value === "object") {
      return "{" + Object.keys(value).sort().map(function (k) {
        return JSON.stringify(k) + ":" + stable(value[k]);
      }).join(",") + "}";
    }
    return JSON.stringify(value) === undefined ? "null" : JSON.stringify(value);
  }
  function fingerprint(state) { return stable(state || {}); }

  root.SmartSwapCore = Object.freeze({
    version: VERSION,
    norm: norm,
    planCharacterSwap: planCharacterSwap,
    buildApplyView: buildApplyView,
    fingerprint: fingerprint
  });
})(typeof window !== "undefined" ? window : globalThis);
