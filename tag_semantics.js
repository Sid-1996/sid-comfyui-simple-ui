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

  /* ── 服裝軟互斥槽（apparel soft slots）──────────────────────
   * 服裝可以疊穿（外套＋裙＋襪），所以「同一槽多件」不是硬互斥，只是提醒。
   * 因此這裡是**獨立的資料表**，不放進 SLOT_DEFS：既有 slotOf／isExclusive／
   * conflict／Smart Swap fingerprint 完全不受影響（VERSION 也不必 bump）。
   *
   * 只有列在表內的詞才有槽；未列出的詞一律不猜（保守）。
   * 每個詞只出現在一個槽，避免同一件衣服被算成兩個位置。
   * level:"set" 是整套服裝級（制服、禮服…）；level:"piece" 是單件級。
   */
  var APPAREL_SLOTS = {
    outfit_set: {
      label: "整套服裝", level: "set",
      tags: ["school uniform", "serafuku", "black serafuku", "dress", "white dress",
        "kimono", "japanese clothes", "summer uniform", "winter uniform", "military uniform",
        "chinese clothes", "hanfu", "suit", "business suit", "tuxedo", "gothic lolita",
        "maid uniform", "nurse uniform", "wedding dress", "bikini", "swimsuit", "leotard",
        "lingerie", "battle suit", "bodysuit", "armor", "black dress", "purple dress"]
    },
    top: {
      label: "上衣", level: "piece",
      tags: ["shirt", "white shirt", "t-shirt", "blouse", "sweater", "tank top", "crop top",
        "sports bra", "bra", "camisole", "turtleneck", "sweatshirt", "jersey"]
    },
    bottom: {
      label: "下身", level: "piece",
      tags: ["skirt", "pleated skirt", "black skirt", "frilled skirt", "miniskirt", "long skirt",
        "shorts", "pants", "jeans", "hakama"]
    },
    outer: {
      label: "外套", level: "piece",
      tags: ["jacket", "coat", "blazer", "cardigan", "cape", "shawl", "overcoat",
        "trench coat", "windbreaker", "hoodie"]
    },
    sleeves: {
      label: "袖子", level: "piece",
      tags: ["long sleeves", "wide sleeves", "detached sleeves", "short sleeves"]
    },
    legwear: {
      label: "腿部襪品", level: "piece",
      tags: ["thighhighs", "socks", "stockings", "pantyhose", "knee highs",
        "over-knee socks", "tights", "legwarmers"]
    },
    footwear: {
      label: "鞋子", level: "piece",
      tags: ["shoes", "sneakers", "boots", "loafers", "high heels", "sandals",
        "mary janes", "slippers", "platform shoes"]
    },
    headwear: {
      label: "頭部配件", level: "piece",
      tags: ["hat", "beret", "headband", "hairband", "cap", "helmet", "veil", "hood"]
    },
    hair_accessory: {
      label: "髮飾", level: "piece",
      tags: ["hair ornament", "hair ribbon", "hair bow", "hair flower", "ribbon", "bow",
        "flower", "purple rose"]
    },
    neckwear: {
      label: "頸部配件", level: "piece",
      tags: ["necklace", "choker", "necktie", "tie", "collar", "sailor collar",
        "white sailor collar", "detached collar", "scarf"]
    },
    wristwear: {
      label: "手部配件", level: "piece",
      tags: ["bracelet", "wristwatch", "gloves", "black gloves", "armband"]
    },
    facewear: {
      label: "臉部配件", level: "piece",
      tags: ["glasses"]
    },
    waistwear: {
      label: "腰部配件", level: "piece",
      tags: ["belt", "sash", "obi", "apron"]
    },
    ear_ornament: {
      label: "耳飾", level: "piece",
      tags: ["earrings", "earring", "ear cuff"]
    },
    leg_ornament: {
      label: "腿部飾物", level: "piece",
      tags: ["thigh strap", "thigh ribbon", "garter", "garter belt", "leg ribbon"]
    },
    ankle_ornament: {
      label: "腳踝飾物", level: "piece",
      tags: ["anklet", "ankle bracelet", "ankle ribbon"]
    },
    jewelry: {
      label: "珠寶", level: "piece",
      tags: ["jewelry", "jewelries", "gemstone", "brooch"]
    },
    misc_accessory: {
      label: "其他配件", level: "piece",
      tags: ["badge", "keychain"]
    }
  };

  /* ── 角色旗標互斥（不是 slot）──────────────────────────────
   * 設計文件的「角色旗標互斥」：同一個角色不能同時是 1girl 與 1boy，
   * 也不能同時 censored 與 uncensored。
   * 這是**旗標表**而不是互斥 slot：放進 SLOT_DEFS 會改變既有互斥邏輯與
   * Smart Swap fingerprint，所以刻意分開維護。
   *
   * pairs：兩兩直接互斥。
   * scale：有高低順序的量（髮長）；不同階且非包含關係才算衝突，
   *        「long hair」與「very long hair」是包含關係，不算衝突。
   */
  var FLAG_GROUPS = {
    character_count: {
      label: "角色人數",
      pairs: [["1girl", "1boy"], ["1girl", "1other"], ["1boy", "1other"],
        ["1girl", "1others"], ["1boy", "1others"], ["1other", "1others"]]
    },
    nsfw: {
      label: "內容分級",
      pairs: [["censored", "uncensored"]]
    },
    hair_length: {
      label: "髮長",
      scale: { "short hair": 1, "medium hair": 2, "long hair": 3, "very long hair": 4, "extremely long hair": 5 }
    }
  };

  /* ── 角色設定的「屬性種類」────────────────────────────────
   * 衝突偵測要看「這批標籤是不是角色設定」，不能只看單一 slot。
   * 這裡定義角色外觀的種類（髮長／髮型／髮色／眼色／服裝／配件），
   * 兩來源各帶一套同一種類時＝角色設定混用。
   * hair_color／eye_color 取自既有 slot；outfit／accessory 取自服裝軟互斥槽。
   */
  var HAIR_STYLE_TAGS = ["twintails", "ponytail", "side ponytail", "pigtails", "braid",
    "braided hair", "bun hair", "single hair bun", "double bun", "drill hair",
    "antenna hair", "ahoge", "bangs", "blunt bangs", "swept bangs", "messy hair",
    "curly hair", "wavy hair", "straight hair", "afro", "mohawk", "bob cut",
    "hime cut", "side bangs", "hair over one eye"];

  var ATTRIBUTE_KIND_DEFS = [
    { kind: "hair_length", label: "髮長",
      tags: ["short hair", "medium hair", "long hair", "very long hair", "extremely long hair"] },
    { kind: "hair_style", label: "髮型", tags: HAIR_STYLE_TAGS },
    { kind: "hair_color", label: "髮色", tags: SLOT_DEFS.hair_color.values },
    { kind: "eye_color", label: "眼睛顏色", tags: SLOT_DEFS.eye_color.values },
    { kind: "outfit", label: "服裝",
      slots: ["outfit_set", "top", "bottom", "outer", "sleeves", "legwear", "footwear"] },
    { kind: "accessory", label: "配件",
      slots: ["headwear", "hair_accessory", "neckwear", "wristwear", "facewear",
        "waistwear", "ear_ornament", "leg_ornament", "ankle_ornament",
        "jewelry", "misc_accessory"] }
  ];

  /* ── 分類群組（category groups）─────────────────────────────
   * 把 TagCategories 的分類歸成幾個群組，讓衝突偵測知道
   * 「這批標籤算不算角色設定」，而不只是看單一分類。
   * character／clothing／body 屬於角色設定；其餘是場景、風格或分級旗標。
   */
  var CATEGORY_GROUP_DEFS = {
    character_settings: { label: "角色設定", categories: ["character", "clothing", "body"] },
    content_flags: { label: "內容分級", categories: ["adult"] },
    scene: { label: "場景", categories: ["expression", "pose", "composition", "background"] },
    style: { label: "風格", categories: ["style"] },
    other: { label: "其他", categories: ["other"] }
  };

  // ── 索引（載入時建立一次）────────────────────────────────
  var APPAREL_INDEX = Object.create(null);      // canonical tag → slot id
  Object.keys(APPAREL_SLOTS).forEach(function (id) {
    APPAREL_SLOTS[id].tags.forEach(function (tag) {
      var key = normalize(tag);
      if (!APPAREL_INDEX[key]) APPAREL_INDEX[key] = id;   // 每個詞只歸一個槽
    });
  });

  var ATTRIBUTE_INDEX = Object.create(null);    // canonical tag → { kind, label }
  ATTRIBUTE_KIND_DEFS.forEach(function (def) {
    (def.tags || []).forEach(function (tag) {
      var key = normalize(tag);
      if (!ATTRIBUTE_INDEX[key]) ATTRIBUTE_INDEX[key] = { kind: def.kind, label: def.label };
    });
    (def.slots || []).forEach(function (slotId) {
      var slot = APPAREL_SLOTS[slotId];
      if (!slot) return;
      slot.tags.forEach(function (tag) {
        var key = normalize(tag);
        if (!ATTRIBUTE_INDEX[key]) ATTRIBUTE_INDEX[key] = { kind: def.kind, label: def.label };
      });
    });
  });

  var CATEGORY_GROUP_INDEX = Object.create(null); // 分類 → 群組 id
  Object.keys(CATEGORY_GROUP_DEFS).forEach(function (id) {
    CATEGORY_GROUP_DEFS[id].categories.forEach(function (cat) {
      CATEGORY_GROUP_INDEX[cat] = id;
    });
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

  /* ── 服裝軟互斥槽查詢 ─────────────────────────────────── */

  /**
   * 服裝槽資訊：{ slot, label, level }；不在任何槽的詞回 null。
   * 這是**軟互斥**：同一槽多件只是提醒，不是錯誤，也不影響既有互斥邏輯。
   */
  function apparelSlotOf(tag) {
    var key = normalize(tag);
    if (!key || !Object.prototype.hasOwnProperty.call(APPAREL_INDEX, key)) return null;
    var slot = APPAREL_INDEX[key];
    var def = APPAREL_SLOTS[slot];
    return { slot: slot, label: def.label, level: def.level === "set" ? "set" : "piece" };
  }

  /** 所有服裝槽（不含每個槽的詞表）。 */
  function apparelSlots() {
    return Object.keys(APPAREL_SLOTS).map(function (id) {
      return Object.freeze({ id: id, label: APPAREL_SLOTS[id].label, level: APPAREL_SLOTS[id].level });
    });
  }

  /* ── 角色旗標互斥查詢 ───────────────────────────────────── */

  /**
   * 旗標互斥明細：{ group, label, kind:"pair"|"scale", a, b }；不互斥回 null。
   * pairs 是直接兩兩互斥；scale 有高低順序，不同階且非包含關係才算衝突
   * （「long hair」與「very long hair」是包含關係，不算衝突）。
   */
  function flagConflict(a, b) {
    var na = normalize(a), nb = normalize(b);
    if (!na || !nb || na === nb) return null;
    var ids = Object.keys(FLAG_GROUPS);
    for (var i = 0; i < ids.length; i++) {
      var group = FLAG_GROUPS[ids[i]];
      if (group.pairs) {
        for (var j = 0; j < group.pairs.length; j++) {
          var pair = group.pairs[j];
          if ((pair[0] === na && pair[1] === nb) || (pair[0] === nb && pair[1] === na)) {
            return { group: ids[i], label: group.label, kind: "pair", a: na, b: nb };
          }
        }
      } else if (group.scale) {
        var la = group.scale[na], lb = group.scale[nb];
        if (la == null || lb == null || la === lb) continue;
        // 包含關係（very long hair ⊃ long hair）不算衝突
        if (na.indexOf(" " + nb) >= 0 || nb.indexOf(" " + na) >= 0) continue;
        return { group: ids[i], label: group.label, kind: "scale", a: na, b: nb };
      }
    }
    return null;
  }

  /** 某個旗標群組的所有成員值。 */
  function flagMembers(group) {
    var def = FLAG_GROUPS[group];
    if (!def) return [];
    if (def.scale) return Object.keys(def.scale);
    var out = [];
    (def.pairs || []).forEach(function (pair) {
      pair.forEach(function (v) { if (out.indexOf(v) < 0) out.push(v); });
    });
    return out;
  }

  /** 所有旗標群組（id + 標籤）。 */
  function flagGroups() {
    return Object.keys(FLAG_GROUPS).map(function (id) {
      return Object.freeze({ id: id, label: FLAG_GROUPS[id].label });
    });
  }

  /* ── 角色設定屬性種類 ───────────────────────────────────── */

  /**
   * 外觀屬性種類：{ kind, label }；不屬於任何角色設定屬性回 null。
   * 用來判斷「兩來源是不是各帶了一套角色設定」。
   */
  function attributeKindOf(tag) {
    var key = normalize(tag);
    if (!key || !Object.prototype.hasOwnProperty.call(ATTRIBUTE_INDEX, key)) return null;
    var hit = ATTRIBUTE_INDEX[key];
    return { kind: hit.kind, label: hit.label };
  }

  /** 所有外觀屬性種類。 */
  function attributeKinds() {
    return ATTRIBUTE_KIND_DEFS.map(function (def) {
      return Object.freeze({ id: def.kind, label: def.label });
    });
  }

  /* ── 分類群組查詢 ───────────────────────────────────────── */

  /** 分類所屬的群組 id；未知分類回 "other"。 */
  function categoryGroupOf(category) {
    var key = String(category == null ? "" : category);
    if (!Object.prototype.hasOwnProperty.call(CATEGORY_GROUP_INDEX, key)) return "other";
    return CATEGORY_GROUP_INDEX[key];
  }

  /** 所有分類群組（含其包含的分類）。 */
  function categoryGroups() {
    return Object.keys(CATEGORY_GROUP_DEFS).map(function (id) {
      return Object.freeze({
        id: id, label: CATEGORY_GROUP_DEFS[id].label,
        categories: Object.freeze(CATEGORY_GROUP_DEFS[id].categories.slice())
      });
    });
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
    apparelSlotOf: apparelSlotOf,
    apparelSlots: apparelSlots,
    flagConflict: flagConflict,
    flagMembers: flagMembers,
    flagGroups: flagGroups,
    attributeKindOf: attributeKindOf,
    attributeKinds: attributeKinds,
    categoryGroupOf: categoryGroupOf,
    categoryGroups: categoryGroups,
    slots: Object.freeze(Object.keys(SLOT_DEFS).map(function (k) {
      return Object.freeze({ id: k, label: SLOT_DEFS[k].label, exclusive: SLOT_DEFS[k].exclusive === true });
    })),
    sources: Object.freeze(Object.keys(SOURCES).map(function (k) {
      return Object.freeze(Object.assign({ id: k }, SOURCES[k]));
    }))
  };

  root.TagSemantics = Object.freeze(api);
})(typeof window !== "undefined" ? window : globalThis);
