/* PromptModel v2 and the single PromptComposer entry point. */
(function (root) {
  "use strict";

  const QUALITY_WORDS = [
    "masterpiece", "best quality", "amazing quality", "very aesthetic", "absurdres",
    "ultra-detailed", "8k", "clean sharp lines", "sharp digital rendering",
    "delicate rendering", "high resolution digital illustration"
  ];
  const POSITIVE_KINDS = new Set(["tag", "lora-trigger", "freetext", "quality"]);
  // LoRA trigger words can sit in front of the tags (default) or at the very end (legacy).
  const TRIGGER_POSITION_FRONT = "front";
  const TRIGGER_POSITION_END = "end";
  const TRIGGER_POSITIONS = new Set([TRIGGER_POSITION_FRONT, TRIGGER_POSITION_END]);
  const ORIGINS = new Set(["tag-db", "author-local", "author-civitai", "wd14", "freetext", "manual", "default"]);
  const normalizeText = value => String(value || "").normalize("NFKC").toLowerCase().trim().replace(/[_\s]+/g, " ");
  const promptText = value => String(value == null ? "" : value).replace(/_/g, " ").trim();
  let nextId = 0;
  const id = () => "p" + (++nextId).toString(36) + "-" + Date.now().toString(36);

  function entry(kind, owner, origin, text, weight, order, extra) {
    return Object.assign({
      id: id(), kind, owner, origin, text: String(text == null ? "" : text),
      weight: kind === "tag" ? (Number.isFinite(Number(weight)) ? Number(weight) : 1) : null,
      order, lora: null, disabled: false, raw: null, translated: [], untranslated: [],
      fragments: [], adoptionId: null
    }, extra || {});
  }

  function translateWithFragments(raw, dict) {
    const source = String(raw == null ? "" : raw);
    const fragments = [];
    source.split(/[，、；;\n]+/).forEach(seg => {
      const rawPart = seg.trim();
      if (!rawPart) return;
      const translatedText = String(dict && dict.tr ? dict.tr(rawPart) : rawPart).trim();
      const untranslated = dict && dict.leftover ? dict.leftover(rawPart) : [];
      const missing = Array.isArray(untranslated) ? untranslated.slice() : [];
      fragments.push({ raw: rawPart, translated: translatedText ? translatedText.split(/,\s*/) : [], untranslated: missing });
    });
    return fragments.map(f => ({
      raw: f.raw,
      translated: f.translated.slice(),
      untranslated: f.untranslated.slice(),
      text: f.translated.join(", "),
      fragments: [{ raw: f.raw, translated: f.translated.slice(), untranslated: f.untranslated.slice() }]
    }));
  }

  function derivePromptModel(state, deps) {
    const s = state || {}, d = deps || {};
    const positive = [];
    let order = 0;
    (Array.isArray(s.sel) ? s.sel : []).forEach(item => {
      if (!item || typeof item !== "object") return;
      positive.push(entry("tag", "user", "tag-db", promptText(item.t), item.w, order++));
    });
    translateWithFragments(s.extra, d.Dict).forEach(part => {
      positive.push(entry("freetext", "user", "freetext", part.text, null, order++, {
        raw: part.raw, translated: part.translated, untranslated: part.untranslated,
        fragments: part.fragments
      }));
    });
    (Array.isArray(s.loras) ? s.loras : []).forEach(lora => {
      if (!lora || lora.enabled === false) return;
      const words = Array.isArray(lora.personalTriggers) ? lora.personalTriggers
        : (Array.isArray(lora.triggers) ? lora.triggers : []);
      words.forEach(word => {
        const text = promptText(word);
        if (!text) return;
        positive.push(entry("lora-trigger", "user", "manual", text, null, order++, {
          lora: String(lora.name || ""), disabled: lora.autoTrigger === false
        }));
      });
    });
    if (s.qualityTags === true) {
      QUALITY_WORDS.slice(0, 3).forEach((word, i) => positive.push(
        entry("quality", "system", "default", word, null, i, { disabled: false })
      ));
    }
    // Quality is a stable prefix. LoRA trigger words are one contiguous group:
    // by default right after the quality words (before tags and freetext), so a
    // character trigger sits next to the subject description it belongs to
    // instead of being diluted at the tail of a long prompt.
    // The "end" position keeps the legacy order (tags, freetext, then triggers).
    const tags = positive.filter(x => x.kind === "tag");
    const free = positive.filter(x => x.kind === "freetext");
    const loras = positive.filter(x => x.kind === "lora-trigger");
    const quality = positive.filter(x => x.kind === "quality");
    const triggerPos = TRIGGER_POSITIONS.has(String(s.loraTriggerPos)) ? String(s.loraTriggerPos) : TRIGGER_POSITION_FRONT;
    let n = 0;
    quality.forEach(x => { x.order = n++; });
    if (triggerPos === TRIGGER_POSITION_FRONT) {
      loras.forEach(x => { x.order = n++; });
      tags.forEach(x => { x.order = n++; });
      free.forEach(x => { x.order = n++; });
    } else {
      tags.forEach(x => { x.order = n++; });
      free.forEach(x => { x.order = n++; });
      loras.forEach(x => { x.order = n++; });
    }
    return {
      v: 2, qualityTags: s.qualityTags === true, loraTriggerPos: triggerPos,
      positive, negativeRaw: String(s.negativeRaw == null ? "" : s.negativeRaw)
    };
  }

  function parseNegative(raw, defaultNegative) {
    const source = String(raw == null ? "" : raw);
    const origin = source === String(defaultNegative == null ? "" : defaultNegative) ? "default" : "manual";
    const owner = origin === "default" ? "system" : "user";
    const negativeEntries = [], unparsed = [], seen = new Set(), effectiveNegative = [];
    source.split(/[\r\n,]+/).forEach(tokenRaw => {
      const token = tokenRaw.trim();
      if (!token) return;
      const match = token.match(/^\((.+):([0-9]+(?:\.[0-9]+)?)\)$/);
      const text = promptText(match ? match[1] : token);
      const weight = match ? Number(match[2]) : null;
      const suspicious = !match && (/^[([]/.test(token) || /:[^)]*\)$/.test(token));
      const entryId = "n" + (negativeEntries.length + 1);
      if (suspicious) unparsed.push(token);
      negativeEntries.push({
        entryId, kind: origin === "default" ? "default" : "freetext", owner, origin, text, weight, order: negativeEntries.length,
        disabled: false, raw: token, translated: [], untranslated: [], fragments: [], lora: null, adoptionId: null
      });
      const key = normalizeText(text);
      if (!key || seen.has(key)) return;
      seen.add(key);
      const rendered = weight == null || weight === 1 ? text : `(${text}:${weight.toFixed(1)})`;
      effectiveNegative.push({ entryId, token: rendered, order: effectiveNegative.length });
    });
    return { negativeEntries, effectiveNegative, negativeParse: { mode: "parsed", unparsed } };
  }

  function stableHash(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  /* ── 衝突偵測（只回報，不刪任何標籤）──────────────────────
   * 第一階段的定位：把「會打架的標籤」講清楚，讓使用者自己決定。
   * 因此本函式**只產生清單**：不改輸入、不刪標籤、不動既有組裝結果。
   *
   * 規則資料全部來自 TagSemantics（互斥 slot、服裝軟互斥槽、角色旗標表、
   * 角色設定屬性種類、分類群組）與 TagCategories（分類）。
   * 兩者缺席時保守地回傳空清單：寧可少講，不可亂講。
   */
  const SOURCE_LABEL = {
    "tag-db": "你選的標籤",
    "wd14": "圖片反推標籤",
    "author-local": "LoRA 作者建議詞（本機）",
    "author-civitai": "LoRA 作者建議詞（Civitai）",
    "freetext": "自由文字",
    "manual": "手動輸入",
    "default": "系統預設"
  };

  // 這個標籤是誰帶進來的（來源）。來源不明就標「來源未標記」，不猜。
  function entrySource(x) {
    if (x && x.kind === "lora-trigger") {
      const name = String(x.lora || "").trim();
      return {
        id: name ? "lora:" + name : "lora-trigger",
        label: name ? "LoRA 觸發詞（" + name + "）" : "LoRA 觸發詞"
      };
    }
    const origin = String((x && x.origin) || "");
    if (origin === "tag-db") return { id: "sel", label: SOURCE_LABEL["tag-db"] };
    if (SOURCE_LABEL[origin]) return { id: origin, label: SOURCE_LABEL[origin] };
    return { id: "unknown", label: "來源未標記" };
  }

  // 同一件衣服的不同描述（white dress ⊃ dress）→ 只算提示，不算打架
  function sameGarment(a, b) {
    return a !== b && (a.endsWith(" " + b) || b.endsWith(" " + a));
  }

  // 泛稱（jewelry、hair ornament…）：泛稱＋具體配件不算「多件打架」，
  // 只算同一類的不同寫法。索引鍵是正規化後的標籤。
  var UMBRELLA_TAGS = {
    "jewelry": 1, "jewelries": 1, "accessory": 1, "accessories": 1,
    "ornament": 1, "hair ornament": 1, "hair accessories": 1, "headwear": 1
  };

  // 兩個詞是不是「真的互斥」：只有互斥 slot、旗標互斥、整套服裝才算。
  // 配件、單件服裝、髮型可以並存 → 不算互斥（否則會把「配件重複」講成「兩套角色設定」）。
  function isExclusivePair(a, b, sem) {
    if (!sem) return false;
    if (typeof sem.slotOf === "function") {
      const sa = sem.slotOf(a), sb = sem.slotOf(b);
      if (sa && sb && sa.exclusive === true && sa.slot === sb.slot && sa.canonical !== sb.canonical) return true;
    }
    if (typeof sem.flagConflict === "function" && sem.flagConflict(a, b)) return true;
    if (typeof sem.apparelSlotOf === "function") {
      const aa = sem.apparelSlotOf(a), ab = sem.apparelSlotOf(b);
      if (aa && ab && aa.slot === ab.slot && aa.level === "set") return true;
    }
    return false;
  }

  // 在來源清單裡找到某個標籤
  function findItem(list, text) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].text === text) return list[i];
    }
    return null;
  }

  // 兩個來源帶的屬性種類有沒有交集（同一種屬性兩邊都有 → 走「重複」分支）
  function hasSharedKind(a, b) {
    const keys = Array.from(a.keys());
    for (let i = 0; i < keys.length; i++) {
      if (b.has(keys[i])) return true;
    }
    return false;
  }

  function detectConflicts(entries, options) {
    const opt = options || {};
    const sem = opt.semantics || (root && root.TagSemantics) || null;
    const cats = opt.categories || (root && root.TagCategories) || null;
    const out = [];
    if (!sem) return out;

    const items = (Array.isArray(entries) ? entries : [])
      .filter(x => x && x.disabled !== true)
      .filter(x => x.kind === "tag" || x.kind === "lora-trigger")
      .map(x => ({
        text: String(x.text == null ? "" : x.text).trim(),
        norm: normalizeText(x.text),
        source: entrySource(x),
        category: cats && typeof cats.of === "function" ? String(cats.of(x.text) || "other") : "other"
      }))
      .filter(x => x.text && x.norm);
    if (items.length < 2) return out;

    const sidesOf = list => list.map(it => ({ tag: it.text, source: it.source.id, sourceLabel: it.source.label }));
    const catsOf = list => Array.from(new Set(list.map(it => it.category)));

    // ── ① 互斥 slot（眼色／髮色）────────────────────────────
    if (typeof sem.slotOf === "function") {
      const slotGroups = new Map();
      items.forEach(it => {
        const s = sem.slotOf(it.text);
        if (!s || s.exclusive !== true) return;
        if (!slotGroups.has(s.slot)) slotGroups.set(s.slot, new Map());
        const values = slotGroups.get(s.slot);
        if (!values.has(s.canonical)) values.set(s.canonical, []);
        values.get(s.canonical).push(it);
      });
      slotGroups.forEach((values, slot) => {
        if (values.size < 2) return;
        const canon = Array.from(values.keys());
        const sides = [];
        values.forEach(list => sides.push(list[0]));
        const label = sem.slotOf(sides[0].text).label || slot;
        out.push({
          kind: "exclusive_slot", level: "hard", slot: slot, group: slot,
          title: label,
          tags: canon.slice(), categories: catsOf(sides), sides: sidesOf(sides),
          why: "同一個角色不可能同時有兩種" + label + "，只能選一個。"
        });
      });
    }

    // ── ② 角色旗標互斥（1girl/1boy、censored/uncensored、髮長）──
    if (typeof sem.flagConflict === "function" && typeof sem.flagMembers === "function" &&
        typeof sem.flagGroups === "function") {
      sem.flagGroups().forEach(group => {
        const present = [];
        sem.flagMembers(group.id).forEach(member => {
          const hit = items.find(it => it.norm === normalizeText(member));
          if (hit) present.push(hit);
        });
        for (let i = 0; i < present.length; i++) {
          for (let j = i + 1; j < present.length; j++) {
            const c = sem.flagConflict(present[i].text, present[j].text);
            if (!c) continue;
            out.push({
              kind: "flag_exclusive", level: "hard", slot: null, group: c.group,
              title: c.label,
              tags: [present[i].text, present[j].text], categories: catsOf([present[i], present[j]]),
              sides: sidesOf([present[i], present[j]]),
              why: c.label + "只能選一個，現在同時出現兩種寫法。"
            });
          }
        }
      });
    }

    // ── ③ 服裝軟互斥：同一槽多件（可疊穿，所以只是提醒）────────
    if (typeof sem.apparelSlotOf === "function") {
      const apparel = new Map();
      items.forEach(it => {
        const a = sem.apparelSlotOf(it.text);
        if (!a) return;
        if (!apparel.has(a.slot)) apparel.set(a.slot, new Map());
        const texts = apparel.get(a.slot);
        if (!texts.has(it.norm)) texts.set(it.norm, []);
        texts.get(it.norm).push(it);
      });
      apparel.forEach((texts, slot) => {
        if (texts.size < 2) return;
        const norms = Array.from(texts.keys());
        const sides = [];
        texts.forEach(list => sides.push(list[0]));
        const label = sem.apparelSlotOf(sides[0].text).label;
        const allVariant = norms.every(n => norms.some(o => o !== n && sameGarment(n, o)));
        // 泛稱（jewelry、hair ornament…）＋具體配件不算「多件打架」，只算同一類的不同寫法。
        const hasUmbrella = sides.some(it => UMBRELLA_TAGS[normalizeText(it.text)]);
        const level = allVariant ? "info" : (hasUmbrella ? "info" : "soft");
        out.push({
          kind: "apparel_slot", level: level,
          slot: "apparel_" + slot, group: slot,
          title: label,
          variant: allVariant ? "same_garment" : (hasUmbrella ? "umbrella" : "multiple"),
          tags: norms.slice(), categories: catsOf(sides), sides: sidesOf(sides),
          why: allVariant
            ? "同一件" + label + "的不同說法，會一起送出。"
            : (hasUmbrella
              ? "都屬於" + label + "，會一起送出。"
              : "同一個位置同時出現 " + norms.length + " 件" + label + "。")
        });
      });
    }

    // ── ④ 角色設定混用：兩來源各帶一套角色設定 ──────────────────
    if (typeof sem.attributeKindOf === "function" && typeof sem.categoryGroupOf === "function") {
      const sources = new Map();
      items.forEach(it => {
        if (!sources.has(it.source.id)) sources.set(it.source.id, []);
        sources.get(it.source.id).push(it);
      });
      const ids = Array.from(sources.keys());
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const A = sources.get(ids[i]), B = sources.get(ids[j]);
          const ga = A.filter(it => sem.categoryGroupOf(it.category) === "character_settings");
          const gb = B.filter(it => sem.categoryGroupOf(it.category) === "character_settings");
          if (!ga.length || !gb.length) continue;
          // 只有兩邊都帶了角色設定的外觀屬性才算「角色設定混用」；
          // 只有一邊有（例如 LoRA 觸發詞單獨帶來整套外觀）不算混用。
          const kindsA = new Map(), kindsB = new Map();
          const collect = (list, into) => list.forEach(it => {
            const k = sem.attributeKindOf(it.text);
            if (!k) return;
            if (!into.has(k.kind)) into.set(k.kind, { label: k.label, texts: [] });
            const rec = into.get(k.kind);
            if (rec.texts.indexOf(it.text) < 0) rec.texts.push(it.text);
          });
          collect(ga, kindsA);
          collect(gb, kindsB);
          const repeated = [];
          kindsA.forEach((recA, kind) => {
            const recB = kindsB.get(kind);
            if (!recB) return;
            // 兩邊是同一個詞時會被去重，不算混用
            const same = recA.texts.length === recB.texts.length &&
              recA.texts.every(t => recB.texts.indexOf(t) >= 0);
            if (same) return;
            repeated.push({ kind: kind, label: recA.label, textsA: recA.texts.slice(), textsB: recB.texts.slice() });
          });
          if (repeated.length) {
            // 只把「真的互斥」的屬性算成角色設定混用：配件、單件服裝、髮型可以並存，
            // 那種重複不算「兩套角色設定」，交回各自的軟提醒（apparel_slot）處理。
            // 只列真正互斥的屬性（配件、單件服裝、髮型可以並存，不算）。
            const exclusive = repeated.filter(r => r.textsA.some(t =>
              r.textsB.some(u => isExclusivePair(t, u, sem))));
            // 已經被硬衝突（exclusive_slot／flag_exclusive）講清楚的屬性不再重複點名，
            // 免得同一件事在卡片上出現兩次；若全部都講過了，這一列就不必再出現。
            const covered = function (kind) {
              return out.some(function (c) {
                if (c.level !== "hard") return false;
                if (c.kind === "exclusive_slot" && c.slot === kind) return true;
                if (c.kind === "flag_exclusive" && c.group === kind) return true;
                return false;
              });
            };
            const fresh = exclusive.filter(r => !covered(r.kind));
            if (exclusive.length && fresh.length) {
              const kinds = exclusive.map(r => r.kind);
              const involved = ga.concat(gb).filter(it => {
                const k = sem.attributeKindOf(it.text);
                return k && kinds.indexOf(k.kind) >= 0;
              });
              const tags = [];
              exclusive.forEach(r => {
                r.textsA.concat(r.textsB).forEach(t => { if (tags.indexOf(t) < 0) tags.push(t); });
              });
              out.push({
                kind: "character_settings_mix", level: "soft", slot: null, group: "character_settings",
                title: "兩套角色設定",
                tags: tags, categories: catsOf(involved), sides: sidesOf(involved),
                kinds: exclusive.map(r => ({ kind: r.kind, label: r.label, a: r.textsA.slice(), b: r.textsB.slice() })),
                repeatedKinds: repeated.map(r => ({ kind: r.kind, label: r.label })),
                why: "兩個來源各帶一套角色設定，其中" +
                  fresh.map(r => r.label).join("、") + "互相衝突，只能選一個。"
              });
            }
            // 只有可以並存的重複（配件、單件服裝）→ 不列這一列，避免把配件重複講成兩套角色設定
          } else if (kindsA.size > 0 && kindsB.size > 0 && !hasSharedKind(kindsA, kindsB)) {
            // 兩邊都帶了角色設定的外觀屬性，但沒有同一種屬性重複：點名「兩套角色設定」即可。
            // 每個屬性只列一個代表詞，避免整串標籤被重列一遍。
            const kindIds = Array.from(new Set(Array.from(kindsA.keys()).concat(Array.from(kindsB.keys()))));
            const involved = [];
            kindIds.forEach(function (kind) {
              const ra = kindsA.get(kind), rb = kindsB.get(kind);
              const ia = ra && ra.texts.length ? findItem(ga, ra.texts[0]) : null;
              const ib = rb && rb.texts.length ? findItem(gb, rb.texts[0]) : null;
              if (ia) involved.push(ia);
              if (ib) involved.push(ib);
            });
            const labels = kindIds.map(kind => (kindsA.get(kind) || kindsB.get(kind)).label);
            out.push({
              kind: "character_settings_mix", level: "soft", slot: null, group: "character_settings",
              title: "兩套角色設定",
              tags: involved.map(it => it.text), categories: catsOf(involved),
              sides: sidesOf(involved), kinds: [],
              why: "兩個來源各帶了一套角色設定（" + labels.join("、") +
                "），出圖可能只會用到其中一套。"
            });
          }
        }
      }
    }
    return out;
  }

  const PromptComposer = {
    normalizeText,
    isQualityWord(value) { return QUALITY_WORDS.includes(normalizeText(value)); },
    qualityWords() { return QUALITY_WORDS.slice(); },
    translateWithFragments,
    derivePromptModel,
    detectConflicts,
    compose(model, options) {
      const m = model || { positive: [], negativeRaw: "" };
      const sorted = (Array.isArray(m.positive) ? m.positive : []).filter(x => x && POSITIVE_KINDS.has(x.kind))
        .slice().sort((a, b) => a.order - b.order);
      const entries = sorted.map((x, i) => Object.assign({}, x, { order: i }));
      const snapshotEntries = entries.map((x, i) => {
        const out = { entryId: "e" + (i + 1) };
        Object.keys(x).forEach(key => { if (key !== "id") out[key] = Array.isArray(x[key]) ? JSON.parse(JSON.stringify(x[key])) : x[key]; });
        return out;
      });
      // 同一個詞只留一份：一般標籤／自由文字／品質詞優先於 LoRA 觸發詞，
      // 其餘依先出現者勝。這與舊版（觸發詞排在最後）結果一致，
      // 只是觸發詞換到前面時不會搶走同名標籤的位置。
      const best = new Map();
      entries.forEach(x => {
        if (x.disabled === true) return;
        const key = normalizeText(x.text);
        if (!key) return;
        const cur = best.get(key);
        if (!cur) { best.set(key, x); return; }
        if (cur.kind === "lora-trigger" && x.kind !== "lora-trigger") best.set(key, x);
      });
      const seen = new Set(), effective = [];
      entries.forEach(x => {
        if (x.disabled === true || !String(x.text || "").trim()) return;
        const key = normalizeText(x.text);
        if (!key || seen.has(key)) return;
        if (best.get(key) !== x) return;
        seen.add(key);
        const weight = x.kind === "tag" ? x.weight : null;
        const token = weight == null || weight === 1 ? x.text : `(${x.text}:${Number(weight).toFixed(1)})`;
        effective.push({
          entryId: snapshotEntries[entries.indexOf(x)].entryId, token, order: effective.length,
          kind: x.kind, lora: x.lora == null ? null : String(x.lora)
        });
      });
      // 觸發詞分組：同一批 LoRA 的觸發詞在同一個位置群組呈現，
      // 每個詞都帶著自己的 LoRA 名稱（沿用第一階段既有的 entry.lora 欄位）。
      const loraGroups = [], groupIndex = new Map();
      effective.forEach(item => {
        if (item.kind !== "lora-trigger") return;
        const name = String(item.lora || "");
        const key = name || "__unlabeled__";
        let g = groupIndex.get(key);
        if (!g) {
          g = { name: name, words: [] };
          groupIndex.set(key, g);
          loraGroups.push(g);
        }
        g.words.push(item.token);
      });
      const pos = effective.map(x => x.token).join(", ");
      const negativeRaw = String(m.negativeRaw == null ? "" : m.negativeRaw);
      const parsed = parseNegative(negativeRaw, options && options.defaultNegative);
      // 衝突偵測只回報，不改 pos／neg／entries／effective（既有組裝結果完全不變）
      const conflicts = detectConflicts(entries, {
        semantics: options && options.semantics,
        categories: options && options.categories
      });
      return {
        pos, neg: negativeRaw, posHash: stableHash(pos), entries, snapshotEntries, effective,
        negativeEntries: parsed.negativeEntries, effectiveNegative: parsed.effectiveNegative,
        negativeParse: parsed.negativeParse,
        conflicts: conflicts,
        loraGroups: loraGroups,
        loraTriggerPos: TRIGGER_POSITIONS.has(String(m.loraTriggerPos)) ? String(m.loraTriggerPos) : TRIGGER_POSITION_FRONT
      };
    }
  };

  root.PromptModel = { derive: derivePromptModel, translateWithFragments };
  root.PromptComposer = PromptComposer;
})(typeof window === "object" ? window : globalThis);
