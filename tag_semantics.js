/* tag_semantics.js — 標籤語意基礎：canonical／alias／slot／互斥／來源權限
 *
 * 純資料層：不碰 DOM、localStorage、網路、瀏覽器 UI 或正式服務。
 * 與 TagCategories 並存、不取代它：
 *   TagCategories 回答「這是什麼分類的詞」（character／clothing／pose…）。
 *   TagSemantics  回答「這是什麼屬性、同一屬性有哪些互斥值、這個詞是誰說的」。
 * 「同分類」不等於「互斥」：互斥只由 slot 決定，與 TagCategories 的分類完全正交。
 *
 * 設計約束（依 simple_ui/AGENTS.md）：
 *   原生 JS、IIFE、掛 window.TagSemantics；無框架、無 build step、無外部相依。
 *   只用系統字、無 CDN。無 DOM、無 localStorage、無網路。
 */
(function (root) {
  "use strict";

  // 語意資料版本。任何會改變 slot／alias／互斥判定的修改都必須 bump，
  // 因為 Smart Swap 的 fingerprint 會把它算進去，版本改變時舊預覽必須失效。
  var VERSION = "tag-semantics/1";

  /* ── 正規化 ───────────────────────────────────────────────
   * NFKC + 小寫 + 底線/空白互通 + 收斂連續空白。
   * 與 tags.js／smart_swap_core.js 的既有規則一致，額外做 NFKC
   * （全形英文字母、NBSP、U+3000 的處理一致）。
   */
  function normalize(tag) {
    var s = String(tag == null ? "" : tag);
    if (!s) return "";
    if (typeof s.normalize === "function") {
      try { s = s.normalize("NFKC"); } catch (e) { /* 不支援就略過 */ }
    }
    return s.toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  }

  /* ── Slot（屬性）定義 ──────────────────────────────────────
   * exclusive: true 表示同一 slot 的不同值互斥（例如兩種眼色不能同時成立）。
   * 目前只支援 eye_color 與 hair_color；hair_length／hairstyle／skin／body／
   * clothing／pose／expression／composition／background／quality 一律不建互斥規則，
   * 交給呼叫端保守處理（保留來源）。
   *
   * 值清單以 Danbooru 正名為準（tools/models/danbooru_tags.csv 驗證）：
   *   eye_color 11 筆、hair_color 11 筆皆為有效正名。
   *   注意：silver hair、light brown hair、auburn hair、dark brown hair
   *   不在 Danbooru 詞表內；其中 silver hair 另以別名處理（見 ALIASES）。
   */
  var SLOT_DEFS = {
    eye_color: {
      label: "眼睛顏色",
      exclusive: true,
      values: [
        "black eyes", "blue eyes", "brown eyes", "green eyes", "grey eyes",
        "orange eyes", "pink eyes", "purple eyes", "red eyes", "white eyes", "yellow eyes"
      ]
    },
    hair_color: {
      label: "髮色",
      exclusive: true,
      values: [
        "black hair", "blonde hair", "blue hair", "brown hair", "green hair", "grey hair",
        "orange hair", "pink hair", "purple hair", "red hair", "white hair"
      ]
    }
  };

  /* ── Alias（同一標籤的其他寫法）──────────────────────────────
   * 全部來自 Danbooru 別名表（tools/tag_lookup.py 驗證）：
   *   gray eyes / silver eyes → grey eyes
   *   gray hair → grey hair
   *   dark hair → black hair
   *   blond hair / gold hair / yellow hair → blonde hair
   *   violet eyes → purple eyes、violet hair / lavender hair → purple hair
   *   amber eyes / golden eyes / gold eyes / hazel eyes → yellow eyes
   *   …等
   * 例外一則：silver hair 不是 Danbooru 標籤，但存在於前端標籤庫（tags.js CATS）；
   *   依 Danbooru 對「silver eyes → grey eyes」的處理，本模組視為 grey hair 的別名。
   * 例外二則：yellow hair → blonde hair 沿用 Danbooru 別名表；
   *   本專案的詞表沒有 yellow hair，因此不會誤觸。
   */
  var ALIASES = {
    // ── 眼色 ──
    "dark eyes": "black eyes",
    "light blue eyes": "blue eyes",
    "browneyes": "brown eyes",
    "light brown eyes": "brown eyes",
    "green-eyes": "green eyes",
    "greeneyes": "green eyes",
    "gray eyes": "grey eyes",
    "silver eyes": "grey eyes",
    "light purple eyes": "purple eyes",
    "purpleeyes": "purple eyes",
    "violet eyes": "purple eyes",
    "red eye": "red eyes",
    "redeyes": "red eyes",
    "amber eyes": "yellow eyes",
    "golden eyes": "yellow eyes",
    "gold eyes": "yellow eyes",
    "hazel eyes": "yellow eyes",
    "hazeleyes": "yellow eyes",
    "yelloweyes": "yellow eyes",
    // ── 髮色 ──
    "blackhair": "black hair",
    "black-hair": "black hair",
    "dark hair": "black hair",
    "blond": "blonde hair",
    "blonde": "blonde hair",
    "blondehair": "blonde hair",
    "blond hair": "blonde hair",
    "gold hair": "blonde hair",
    "yellow hair": "blonde hair",
    "bluehair": "blue hair",
    "brunette": "brown hair",
    "chocolate hair": "brown hair",
    "greenhair": "green hair",
    "gray hair": "grey hair",
    "silver hair": "grey hair",
    "magenta hair": "pink hair",
    "pinkhair": "pink hair",
    "lavender hair": "purple hair",
    "violet hair": "purple hair",
    "redhead": "red hair",
    "red head": "red hair",
    "whitehair": "white hair"
  };

  /* ── 來源權限 ───────────────────────────────────────────────
   * rank 越大越可信。canProposeReplace 表示這個來源提出的詞
   * 可以成為「替換候選」（仍需同 slot 且明確互斥）。
   * canAutoApply 表示這個來源的替換候選預設是否套用。
   */
  // 每筆權限與 SOURCES 本身都凍結：sourcePolicy() 回傳的就是內部物件，
  // 外部呼叫端若能改到它，canResolveConflict() 的判斷會被一起改掉。
  var SOURCES = Object.freeze({
    "user-confirmed": Object.freeze({ rank: 3, canProposeReplace: true,  canAutoApply: true,  label: "你確認的特徵" }),
    "lora-trigger":   Object.freeze({ rank: 2, canProposeReplace: true,  canAutoApply: false, label: "LoRA 觸發詞" }),
    "author-word":    Object.freeze({ rank: 1, canProposeReplace: true,  canAutoApply: false, label: "LoRA 作者建議詞" }),
    "reverse-tag":    Object.freeze({ rank: 0, canProposeReplace: false, canAutoApply: false, label: "從圖片推測的標籤" }),
    "freetext":       Object.freeze({ rank: 0, canProposeReplace: false, canAutoApply: false, label: "自由文字" })
  });

  // ── 索引（載入時建立一次）────────────────────────────────
  var SLOT_INDEX = Object.create(null);        // canonical value → slot id
  var CANONICAL_LIST = Object.create(null);    // canonical value → [所有同義寫法]
  var ALIAS_INDEX = Object.create(null);       // alias → canonical
  Object.keys(SLOT_DEFS).forEach(function (slot) {
    SLOT_DEFS[slot].values.forEach(function (value) {
      SLOT_INDEX[value] = slot;
      CANONICAL_LIST[value] = [value];
    });
  });
  Object.keys(ALIASES).forEach(function (alias) {
    var target = ALIASES[alias];
    if (!SLOT_INDEX[target]) return;              // 別名必須有對應的 slot 值
    ALIAS_INDEX[alias] = target;
    var list = CANONICAL_LIST[target];
    if (list.indexOf(alias) < 0) list.push(alias);
  });
  // 排序讓輸出穩定（不依物件鍵順序）。
  Object.keys(CANONICAL_LIST).forEach(function (k) {
    CANONICAL_LIST[k] = CANONICAL_LIST[k].slice().sort();
  });

  /* ── 查詢 API ──────────────────────────────────────────── */

  /** 正規化文字（任何詞都會回傳字串；未知詞不會被丟掉）。 */
  function normalizeTag(tag) { return normalize(tag); }

  /**
   * 標準詞。已知（在語意字典內）回傳標準寫法；未知詞回 null，不猜測。
   * 別名會被解析成同一個標準詞（例如 "gray hair" → "grey hair"）。
   */
  function canonical(tag) {
    var n = normalize(tag);
    if (!n) return null;
    if (Object.prototype.hasOwnProperty.call(SLOT_INDEX, n)) return n;
    if (Object.prototype.hasOwnProperty.call(ALIAS_INDEX, n)) return ALIAS_INDEX[n];
    return null;
  }

  /** 別名清單：同一標準詞的其他寫法（不含輸入本身）。未知詞回空陣列。 */
  function aliasesOf(tag) {
    var c = canonical(tag);
    if (!c) return [];
    var self = normalize(tag);
    return CANONICAL_LIST[c].filter(function (x) { return x !== self; });
  }

  /** 屬性資訊：{ slot, value, canonical, label, exclusive }；未知詞回 null。 */
  function slotOf(tag) {
    var c = canonical(tag);
    if (!c) return null;
    var slot = SLOT_INDEX[c];
    if (!slot) return null;
    var def = SLOT_DEFS[slot];
    return {
      slot: slot,
      value: c,
      canonical: c,
      label: def.label,
      exclusive: def.exclusive === true
    };
  }

  /** slot 的所有標準值。 */
  function slotMembers(slot) {
    var def = SLOT_DEFS[slot];
    return def ? def.values.slice() : [];
  }

  /** 兩個詞是否互斥（同 slot、明確互斥、且不是同一個標準詞）。 */
  function isExclusive(a, b) {
    var sa = slotOf(a), sb = slotOf(b);
    if (!sa || !sb) return false;
    if (sa.slot !== sb.slot) return false;
    if (!sa.exclusive) return false;
    return sa.canonical !== sb.canonical;
  }

  /**
   * 互斥關係明細：{ slot, label, kind:"exclusive", a, b }；不互斥回 null。
   * 只有同 slot 且明確互斥才算；不同 slot、同值、別名一律 null。
   */
  function conflict(a, b) {
    var sa = slotOf(a), sb = slotOf(b);
    if (!sa || !sb) return null;
    if (sa.slot !== sb.slot) return null;
    if (!sa.exclusive) return null;
    if (sa.canonical === sb.canonical) return null;
    return { slot: sa.slot, label: sa.label, kind: "exclusive", a: sa.canonical, b: sb.canonical };
  }

  /** 來源權限；未知來源回 null。 */
  function sourcePolicy(source) {
    var key = String(source == null ? "" : source);
    if (!Object.prototype.hasOwnProperty.call(SOURCES, key)) return null;
    return SOURCES[key];
  }

  /**
   * 這個詞能不能參與特徵替換？
   * 條件：來源允許提出替換，且這個詞有明確的 slot（不知道是什麼屬性就不猜）。
   */
  function canResolveConflict(tag, source) {
    var policy = sourcePolicy(source);
    if (!policy || !policy.canProposeReplace) return false;
    return !!slotOf(tag);
  }

  /** 語意資料版本。 */
  function version() { return VERSION; }

  var api = {
    VERSION: VERSION,
    version: version,
    normalize: normalizeTag,
    canonical: canonical,
    aliasesOf: aliasesOf,
    slotOf: slotOf,
    slotMembers: slotMembers,
    isExclusive: isExclusive,
    conflict: conflict,
    canResolveConflict: canResolveConflict,
    sourcePolicy: sourcePolicy,
    slots: Object.freeze(Object.keys(SLOT_DEFS).map(function (k) {
      return Object.freeze({ id: k, label: SLOT_DEFS[k].label, exclusive: SLOT_DEFS[k].exclusive === true });
    })),
    sources: Object.freeze(Object.keys(SOURCES).map(function (k) {
      return Object.freeze(Object.assign({ id: k }, SOURCES[k]));
    }))
  };

  root.TagSemantics = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
