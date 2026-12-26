/* lora_core.js — LoRA 純資料層與 Workflow 串接（不碰 DOM、localStorage、網路）
 *
 * 由 app.js 的 LORA_CORE 與 LORA_PERSIST_CORE 區塊外移而來（程式碼逐字保留）：
 *   - 解析／清理／正規化 ui.loras v1/v2 資料（loraParseState／loraSerialize／…）
 *   - 個人觸發詞與作者建議的清洗、去重、上限、採用紀錄（adoptionRecords）
 *   - 固定生圖 Workflow（wf）與 LoRA 節點動態串接（loraApplyToWorkflow）
 *   - 快照與「自動帶入觸發詞」的取詞（loraSnapshot／loraTokensFromSnapshot）
 *   - 作者建議的持久化規則：連結／套用／解除 Civitai 版本、下載安裝後保留既有建議詞
 *     （loraLinkCivState／loraApplyCivFetched／loraUnlinkCivState／loraDownloadedAuthorState）
 *
 * app.js 以解構取得同名常數與函式，呼叫端不需改名；
 * devtools/lora_core_test.mjs、lora_migration_test.mjs、lora_author_persistence_test.mjs
 * 直接載入本檔做無瀏覽器測試。
 *
 * 設計約束（依 simple_ui/AGENTS.md）：原生 JS、IIFE、掛 window.LoraCore；
 * 無框架、無 build step、不碰 DOM／localStorage／網路（crypto 有防衛檢查）。
 */
(function (root) {
  "use strict";

  const LORA_VERSION = 2;
  const LORA_DEFAULT_WEIGHT = 0.8;     // 角色 LoRA 常見起始值；兩個 strength 共用
  const LORA_UI_MIN = -2;
  const LORA_UI_MAX = 2;
  const LORA_LIMIT = 100;              // ComfyUI LoraLoader 的節點上限（-100～100）
  const LORA_MAX_TRIGGERS = 40;
  const LORA_EXT = ".safetensors";
  // 作者建議的上限；與個人觸發詞分開，避免單一異常來源撐爆介面
  const LORA_AUTHOR_GROUPS = 20;
  const LORA_AUTHOR_WORD_LEN = 200;
  const LORA_AUTHOR_ITEM_LEN = 4000;

  // 觸發詞比對：大小寫、底線、多餘空白都視為同一個
  function loraNorm(s) {
    return String(s == null ? "" : s).normalize("NFKC").toLowerCase().trim().replace(/[_\s]+/g, " ");
  }

  // 非數值一律回預設；超過節點極限才夾住，不把合理範圍限死
  function loraWeight(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return LORA_DEFAULT_WEIGHT;
    return Math.round(Math.max(-LORA_LIMIT, Math.min(LORA_LIMIT, n)) * 100) / 100;
  }

  // ComfyUI 的相對名稱（可含子資料夾）。只做格式檢查，不碰檔案系統。
  function loraNameOk(name) {
    if (typeof name !== "string") return false;
    const s = name.trim();
    if (!s || s.length > 512 || s.indexOf("\0") >= 0) return false;
    if (s.charAt(0) === "/" || s.charAt(0) === "\\" || /^[a-zA-Z]:/.test(s)) return false;
    if (s.split(/[\\/]+/).some(seg => seg === "" || seg === "..")) return false;
    return s.toLowerCase().endsWith(LORA_EXT);
  }

  function loraDisplay(name) {
    const base = String(name || "").split(/[\\/]/).pop() || "";
    return base.replace(/\.safetensors$/i, "") || base;
  }

  function loraSub(name) {
    const parts = String(name || "").split(/[\\/]/);
    parts.pop();
    return parts.join(" / ");
  }

  // 只清理與去重，不套用個人詞 40 上限；供「統計未加入數量」使用。
  function loraCleanTriggerList(list) {
    const out = [], seen = new Set();
    (Array.isArray(list) ? list : []).forEach(raw => {
      const t = String(raw == null ? "" : raw).replace(/[\r\n]+/g, " ").trim();
      if (!t || t.length > 200) return;
      const k = loraNorm(t);
      if (!k || seen.has(k)) return;
      seen.add(k);
      out.push(t);
    });
    return out;
  }

  // 個人詞的保存上限仍舊是 40；截斷只在這裡發生。
  function loraCleanTriggers(list) {
    return loraCleanTriggerList(list).slice(0, LORA_MAX_TRIGGERS);
  }

  // 計算「加入作者建議到個人詞」的實際結果。
  // 回報數量必須等於保存前後的差值，不能先把未受上限截斷的數量報給使用者。
  function loraAddPlan(existing, words) {
    const cur = loraCleanTriggers(existing);
    const clean = loraCleanTriggerList(words);
    const before = new Set(cur.map(loraNorm));
    const fresh = clean.filter(t => !before.has(loraNorm(t)));
    const room = Math.max(0, LORA_MAX_TRIGGERS - cur.length);
    const taking = fresh.slice(0, room);
    const next = loraCleanTriggers(cur.concat(taking));
    return {
      next,
      added: Math.max(0, next.length - cur.length),
      skipped: fresh.length - taking.length,
      room,
      duplicates: clean.length - fresh.length
    };
  }

  // ── 作者建議（只讀，永不自動注入）────────────────────────
  // 群組是 string[][]；保留「哪一組有哪些詞」的關係，不攤平成一個字串。
  function loraNormGroups(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    (raw.slice(0, LORA_AUTHOR_GROUPS)).forEach(g => {
      if (!Array.isArray(g)) return;
      const words = loraCleanTriggers(g.filter(x => typeof x === "string"));
      if (words.length) out.push(words);
    });
    return out;
  }

  // Civitai trainedWords：每個元素是一整串逗號分隔詞組。先拆詞再乾淨化。
  function loraCivitaiGroups(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    raw.slice(0, LORA_AUTHOR_GROUPS).forEach(item => {
      if (typeof item !== "string" || !item.trim() || item.length > LORA_AUTHOR_ITEM_LEN) return;
      const words = loraCleanTriggers(item.split(/[,\r\n]+/));
      if (words.length) out.push(words);
    });
    return out;
  }

  function loraFingerprint(groups, versionId) {
    const src = JSON.stringify([versionId == null ? "" : String(versionId), loraNormGroups(groups)]);
    let h = 2166136261;
    for (let i = 0; i < src.length; i++) {
      h ^= src.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function loraAuthorDefault() {
    return {
      local: { groups: [] },
      civitai: { versionId: null, groups: [], fetchedAt: null, fingerprint: null }
    };
  }

  // 白名單式解析：只接受已知欄位，壞的建議不能毀掉個人 triggers
  function loraParseAuthor(raw, fallback) {
    const a = (raw && typeof raw === "object") ? raw
      : (fallback && typeof fallback === "object" ? fallback : {});
    const local = a.local && typeof a.local === "object" ? a.local : {};
    const c = a.civitai && typeof a.civitai === "object" ? a.civitai : {};
    const n = Number(c.versionId);
    const versionId = Number.isFinite(n) && n > 0 && n <= 2147483647 ? Math.floor(n) : null;
    const t = Number(c.fetchedAt);
    const fetchedAt = Number.isFinite(t) && t > 0 ? t : null;
    return {
      local: { groups: loraNormGroups(local.groups) },
      civitai: {
        versionId,
        groups: loraNormGroups(c.groups),
        fetchedAt,
        fingerprint: typeof c.fingerprint === "string" ? c.fingerprint.slice(0, 80) : null
      }
    };
  }

  function loraSuggestionCount(item) {
    const a = loraParseAuthor(item && item.authorSuggestions);
    return a.local.groups.concat(a.civitai.groups).reduce((n, g) => n + g.length, 0);
  }

  // 尚未加入個人 triggers 的作者建議詞：合併 local／Civitai、展平群組、
  // 以 loraNorm 正規化去重後，再扣除個人詞。只回傳新陣列，不改原始資料或個人詞順序。
  function loraUnaddedSuggestions(item) {
    const a = loraParseAuthor(item && item.authorSuggestions);
    const mine = new Set(loraCleanTriggerList(item && item.triggers).map(loraNorm));
    const out = [], seen = new Set();
    a.local.groups.concat(a.civitai.groups).forEach(group => {
      (Array.isArray(group) ? group : []).forEach(raw => {
        const t = String(raw == null ? "" : raw).trim();
        const k = loraNorm(t);
        if (!k || seen.has(k) || mine.has(k)) return;
        seen.add(k);
        out.push(t);
      });
    });
    return out;
  }

  function loraUnaddedSuggestionCount(item) {
    return loraUnaddedSuggestions(item).length;
  }

  // 作者建議的「逐詞」清單：每個詞帶來源（模型檔／Civitai）、群組位置與是否已在我的觸發詞裡。
  // 只讀既有 authorSuggestions 與 triggers，不改動任何資料。
  function loraAuthorWordRows(item) {
    const a = loraParseAuthor(item && item.authorSuggestions);
    const mine = new Set(loraCleanTriggerList(item && item.triggers).map(loraNorm));
    const rows = [], seen = new Set();
    [["local", a.local.groups], ["civitai", a.civitai.groups]].forEach(pair => {
      const src = pair[0], groups = pair[1];
      groups.forEach((group, gi) => {
        (Array.isArray(group) ? group : []).forEach(raw => {
          const t = String(raw == null ? "" : raw).trim();
          const k = loraNorm(t);
          if (!k || seen.has(k)) return;
          seen.add(k);
          rows.push({ word: t, key: k, src: src, gi: gi, added: mine.has(k) });
        });
      });
    });
    return rows;
  }

  // 群組識別碼：沿用既有 adoptionRecords.sourceGroupId 的格式（g_ + 8 碼 hex），不另創格式
  function loraGroupId(words) {
    const s = (Array.isArray(words) ? words : []).map(w => loraNorm(w)).join("|");
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16761191); }
    return "g_" + (h >>> 0).toString(16).padStart(8, "0");
  }

  // 產生一筆 adoption record：欄位沿用第一階段既有格式（adoptionId／source／sourceGroupId／…）
  function loraAdoptionRecord(item, src, gi, word, via) {
    const it = item || {};
    const a = loraParseAuthor(it.authorSuggestions);
    const groups = src === "civitai" ? a.civitai.groups : a.local.groups;
    const g = Array.isArray(groups[gi]) ? groups[gi] : [];
    const id = (typeof crypto !== "undefined" && crypto && typeof crypto.randomUUID === "function")
      ? crypto.randomUUID()
      : "00000000-0000-4000-8000-000000000000".replace(/0/g, () => Math.floor(Math.random() * 16).toString(16));
    const source = src === "civitai"
      ? { kind: "author-civitai", versionId: a.civitai.versionId, localFingerprint: null, sourceFingerprint: a.civitai.fingerprint }
      : { kind: "author-local", versionId: null, localFingerprint: loraFingerprint(a.local.groups, null), sourceFingerprint: null };
    return {
      adoptionId: id,
      source: source,
      sourceGroupId: loraGroupId(g),
      word: String(word == null ? "" : word).slice(0, 200),
      wordKey: loraNorm(word),
      adoptedAt: Date.now(),
      via: via || "word"
    };
  }

  // 個人觸發詞的來源標籤：有 adoption 紀錄＝來自作者建議，否則視為自己輸入
  function loraTriggerSourceLabel(item, word) {
    const key = loraNorm(word);
    const rows = Array.isArray(item && item.adoptionRecords) ? item.adoptionRecords : [];
    const rec = rows.find(r => r && r.wordKey === key);
    const kind = rec && rec.source ? rec.source.kind : "";
    if (kind === "author-civitai") return "作者建議（Civitai）";
    if (kind === "author-local") return "作者建議（模型檔）";
    return "我的";
  }

  // 非阻塞提醒的狀態判斷（純函式，供 devtools 驗證）。
  // unaddedCount 可省略；省略時由(item 的)作者建議與個人詞即時計算，
  // 避免呼叫端誤把「建議總數」當成「尚未加入數量」。
  // 優先順序：停用／noTriggerNeeded → 尚未加入 → autoOff → 一般狀態；
  // 不可讓 autoOff 掩蓋仍有未加入建議詞的事實。
  function loraReminderState(item, unaddedCount) {
    if (!item || item.enabled === false) return "none";
    if (item.noTriggerNeeded === true) return "none";
    const left = unaddedCount == null ? loraUnaddedSuggestionCount(item) : unaddedCount;
    if (left > 0) return "hasSuggestions";
    const has = Array.isArray(item.triggers) && item.triggers.length > 0;
    if (has && item.autoTrigger === false) return "autoOff";
    return has ? "none" : "missing";
  }

  function loraAdoptionRecordOk(r) {
    if (!r || typeof r !== "object" || Array.isArray(r)) return false;
    const keys = ["adoptionId", "source", "sourceGroupId", "word", "wordKey", "adoptedAt", "via"];
    if (Object.keys(r).some(k => !keys.includes(k)) || keys.some(k => !Object.prototype.hasOwnProperty.call(r, k))) return false;
    if (typeof r.adoptionId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(r.adoptionId)) return false;
    if (typeof r.sourceGroupId !== "string" || !/^g_(unknown_)?[0-9a-f]{8}(\.[1-9][0-9]*)?$/.test(r.sourceGroupId)) return false;
    if (typeof r.word !== "string" || !r.word.length || r.word.length > 200 || typeof r.wordKey !== "string" || !r.wordKey.length || r.wordKey.length > 200) return false;
    if (r.wordKey !== loraNorm(r.word) || !Number.isInteger(r.adoptedAt) || r.adoptedAt < 0 || !["word", "group", "all-local", "migration"].includes(r.via)) return false;
    const s = r.source;
    if (!s || typeof s !== "object" || Array.isArray(s) || Object.keys(s).some(k => !["kind", "versionId", "localFingerprint", "sourceFingerprint"].includes(k)) ||
      ["kind", "versionId", "localFingerprint", "sourceFingerprint"].some(k => !Object.prototype.hasOwnProperty.call(s, k))) return false;
    if (!["author-local", "author-civitai"].includes(s.kind) || !(s.localFingerprint === null || typeof s.localFingerprint === "string") ||
      !(s.sourceFingerprint === null || typeof s.sourceFingerprint === "string")) return false;
    return s.kind === "author-civitai"
      ? Number.isInteger(s.versionId) && s.versionId > 0 && s.versionId <= 2147483647 && s.localFingerprint === null
      : s.versionId === null;
  }

  // Parse once into usable v2 items plus explicit backup requests. Migration owns persistence.
  function loraParseState(raw) {
    const hasVersion = raw && typeof raw === "object" && Object.prototype.hasOwnProperty.call(raw, "v");
    const knownVersion = !hasVersion || raw.v === 1 || raw.v === 2;
    const src = raw && typeof raw === "object" && Array.isArray(raw.items) ? raw.items : [];
    const migration = { quarantine: [], backups: [], reason: null, needsWrite: !raw || raw.v !== 2, blocked: false };
    const inferredV2 = !knownVersion && src.some(it => it && typeof it === "object" && Object.prototype.hasOwnProperty.call(it, "personalTriggers"));
    if (!knownVersion && typeof raw.v === "number") {
      migration.reason = "unknown-version"; migration.blocked = true;
      migration.backups.push({ reason: "quarantine", itemName: null, payload: { kind: "raw-json", value: JSON.stringify(raw) }, note: "不支援的 LoRA 版本；未降級解析，原始資料已隔離保全。" });
      return { v: LORA_VERSION, items: [], migration };
    }
    if (!knownVersion) {
      migration.reason = "invalid-version";
      migration.backups.push({ reason: "quarantine", itemName: null, payload: { kind: "raw-json", value: JSON.stringify(raw) }, note: "版本欄位無法辨識；依內容推測前已保全整包原始資料。" });
    }
    if (raw && typeof raw === "object" && !Array.isArray(raw) && !Array.isArray(raw.items)) {
      migration.reason = "quarantine"; migration.blocked = true;
      migration.backups.push({ reason: "quarantine", itemName: null, payload: { kind: "raw-json", value: JSON.stringify(raw) }, note: "LoRA 清單欄位格式錯誤；原始資料已隔離保全。" });
      return { v: LORA_VERSION, items: [], migration };
    }
    if (raw != null && (typeof raw !== "object" || Array.isArray(raw))) {
      migration.reason = "quarantine"; migration.blocked = true;
      migration.backups.push({ reason: "quarantine", itemName: null, payload: { kind: "raw-json", value: JSON.stringify(raw) }, note: "LoRA 資料外層格式錯誤；原始資料已隔離保全。" });
      return { v: LORA_VERSION, items: [], migration };
    }

    const items = [], seen = new Set();
    const quarantine = (it, name, reason, note) => {
      migration.quarantine.push({ itemName: name || null, reason, value: it });
      const isItemObject = it !== null && typeof it === "object" && !Array.isArray(it);
      migration.backups.push({ reason: reason === "type-error" ? "type-error" : "quarantine", itemName: isItemObject ? (name || null) : null,
        payload: isItemObject ? { kind: "item", value: it } : { kind: "raw-json", value: JSON.stringify(it) }, note });
      migration.reason = "quarantine";
    };
    src.forEach(it => {
      const name = it && typeof it === "object" && typeof it.name === "string" ? it.name.trim() : "";
      if (!it || typeof it !== "object" || Array.isArray(it) || !loraNameOk(name)) {
        quarantine(it, name, "quarantine", "無效 LoRA 名稱或資料列；原始資料已隔離保全。"); return;
      }
      if (seen.has(name.toLowerCase())) { quarantine(it, name, "quarantine", "重複 LoRA 資料列；原始資料已隔離保全。"); return; }
      seen.add(name.toLowerCase());
      const v2 = raw && raw.v === 2 || inferredV2;
      const hasPersonal = Object.prototype.hasOwnProperty.call(it, "personalTriggers");
      const hasLegacy = Object.prototype.hasOwnProperty.call(it, "triggers");
      const personalValid = Array.isArray(it.personalTriggers) && it.personalTriggers.every(x => typeof x === "string");
      const legacyValid = Array.isArray(it.triggers) && it.triggers.every(x => typeof x === "string");
      const adoptionValid = Array.isArray(it.adoptionRecords);
      const adoptionRows = adoptionValid ? it.adoptionRecords.filter(loraAdoptionRecordOk) : [];
      const badAdoption = adoptionValid && adoptionRows.length !== it.adoptionRecords.length;
      const author = it.authorSuggestions;
      const authorShapeOk = author == null || (typeof author === "object" && !Array.isArray(author) &&
        ["local", "civitai"].every(k => author[k] == null || (typeof author[k] === "object" && !Array.isArray(author[k]) &&
          (author[k].groups == null || (Array.isArray(author[k].groups) && author[k].groups.every(g => Array.isArray(g) && g.every(w => typeof w === "string")))))));
      const malformed = (hasPersonal && !personalValid) || (hasLegacy && !legacyValid) ||
        (v2 && Object.prototype.hasOwnProperty.call(it, "adoptionRecords") && !adoptionValid) || badAdoption || !authorShapeOk ||
        (Object.prototype.hasOwnProperty.call(it, "display") && typeof it.display !== "string") ||
        (Object.prototype.hasOwnProperty.call(it, "strength") && (typeof it.strength !== "number" || !Number.isFinite(it.strength))) ||
        (Object.prototype.hasOwnProperty.call(it, "enabled") && typeof it.enabled !== "boolean") ||
        (Object.prototype.hasOwnProperty.call(it, "autoTrigger") && typeof it.autoTrigger !== "boolean") ||
        (Object.prototype.hasOwnProperty.call(it, "noTriggerNeeded") && typeof it.noTriggerNeeded !== "boolean");
      if (malformed) quarantine(it, name, "type-error", "欄位型別或採用紀錄格式錯誤；有效資料已保留，原始資料已隔離保全。");

      const v2Words = personalValid ? loraCleanTriggerList(it.personalTriggers) : [];
      const v1Words = legacyValid ? loraCleanTriggerList(it.triggers) : [];
      let triggers;
      if (personalValid && legacyValid && v2Words.length === 0 && v1Words.length > 0) {
        // M6: an intentional v2 empty list wins; persist old words separately before writing.
        triggers = [];
        migration.backups.push({ reason: "v1-data-v2-empty", itemName: name,
          payload: { kind: "item", value: { triggers: it.triggers, personalTriggers: it.personalTriggers } },
          note: "v2 為有效空陣列；v1 舊詞已保全，不自動合回。" });
      } else if (personalValid && legacyValid && loraNormList(v2Words) !== loraNormList(v1Words)) {
        // M5: v2 order wins; append only v1 words not already present by wordKey.
        triggers = loraCleanTriggerList(v2Words.concat(v1Words));
        migration.backups.push({ reason: "dual-conflict", itemName: name,
          payload: { kind: "item", value: { triggers: it.triggers, personalTriggers: it.personalTriggers } },
          note: "v1 與 v2 觸發詞衝突；已依 wordKey 合併，原始兩欄已保全。" });
      } else if (v2 && personalValid) triggers = v2Words.slice();
      else if (personalValid) triggers = v2Words.slice();
      else if (v2 && hasPersonal) triggers = [];
      else if (legacyValid) triggers = v1Words.slice();
      else triggers = [];

      const item = {
        name, display: typeof it.display === "string" && it.display.trim() ? it.display.trim().slice(0, 200) : loraDisplay(name),
        strength: loraWeight(it.strength), triggers: loraCleanTriggerList(triggers),
        adoptionRecords: adoptionRows, autoTrigger: it.autoTrigger !== false, enabled: it.enabled !== false,
        authorSuggestions: loraParseAuthor(it.authorSuggestions), noTriggerNeeded: it.noTriggerNeeded === true
      };
      if (v2 && !Object.prototype.hasOwnProperty.call(it, "adoptionRecords")) {
        migration.needsWrite = true;
        if (!migration.reason) migration.reason = "field-missing-v2";
      }
      items.push(item);
    });
    if (inferredV2) migration.needsWrite = true;
    return { v: LORA_VERSION, items, migration };
  }

  function loraNormList(items) { return loraCleanTriggerList(items).map(loraNorm).join("\0"); }

  function loraParseItems(raw) { return loraParseState(raw).items; }

  function loraSerialize(items) {
    return {
      v: LORA_VERSION,
      items: (Array.isArray(items) ? items : []).map(it => ({
        name: it.name,
        display: it.display,
        strength: loraWeight(it.strength),
        personalTriggers: loraCleanTriggerList(it.triggers),
        adoptionRecords: Array.isArray(it.adoptionRecords) ? it.adoptionRecords : [],
        autoTrigger: !!it.autoTrigger,
        enabled: !!it.enabled,
        authorSuggestions: loraParseAuthor(it.authorSuggestions),
        noTriggerNeeded: !!it.noTriggerNeeded
      }))
    };
  }

  function loraFind(items, name) {
    const k = String(name || "").toLowerCase();
    return (Array.isArray(items) ? items : []).findIndex(it => it.name.toLowerCase() === k);
  }

  // 回傳新陣列；同名視為同一筆並合併欄位，不就地改動呼叫端資料
  function loraSet(items, name, patch) {
    const list = Array.isArray(items) ? items.slice() : [];
    const clean = typeof name === "string" ? name.trim() : "";
    if (!loraNameOk(clean)) return list;
    const i = loraFind(list, clean);
    const base = i >= 0 ? Object.assign({}, list[i]) : {
      name: clean, display: loraDisplay(clean), strength: LORA_DEFAULT_WEIGHT,
      triggers: [], autoTrigger: true, enabled: false,
      authorSuggestions: loraAuthorDefault(), noTriggerNeeded: false,
      adoptionRecords: [], migrationBackup: null
    };
    const p = patch && typeof patch === "object" ? patch : {};
    if (p.display != null) base.display = String(p.display).trim().slice(0, 200) || loraDisplay(clean);
    if (p.strength != null) base.strength = loraWeight(p.strength);
    if (p.triggers != null) base.triggers = loraCleanTriggers(p.triggers);
    if (p.autoTrigger != null) base.autoTrigger = !!p.autoTrigger;
    if (p.enabled != null) base.enabled = !!p.enabled;
    if (p.authorSuggestions != null) {
      base.authorSuggestions = loraParseAuthor(p.authorSuggestions, base.authorSuggestions);
    }
    if (p.noTriggerNeeded != null) base.noTriggerNeeded = !!p.noTriggerNeeded;
    if (p.adoptionRecords != null) {
      // 只接受通過既有格式檢查的紀錄；壞紀錄不寫進資料，寧可少記也不污染存檔
      base.adoptionRecords = (Array.isArray(p.adoptionRecords) ? p.adoptionRecords : []).filter(loraAdoptionRecordOk);
    }
    if (i >= 0) list[i] = base; else list.push(base);
    return list;
  }

  function loraRemove(items, name) {
    return (Array.isArray(items) ? items : []).filter(
      it => it.name.toLowerCase() !== String(name || "").toLowerCase());
  }

  function loraEnabled(items) {
    return (Array.isArray(items) ? items : []).filter(it => it.enabled !== false && loraNameOk(it.name));
  }

  // 本次生成要用的固定資料（順序＝使用者加入順序＝Workflow 串接順序）
  // 職責是「完整保存個人設定」：即使 autoTrigger 關閉，觸發詞也要留在快照／歷史，
  // 才能還原。要不要放進 Prompt，由 loraTokensFromSnapshot() 單獨判斷。
  // 作者建議是「目前 LoRA 的最新 metadata」，不進快照／歷史，避免舊歷史讓它回退。
  function loraSnapshot(items) {
    return loraEnabled(items).map(it => ({
      name: it.name,
      display: it.display || loraDisplay(it.name),
      strength: loraWeight(it.strength),
      personalTriggers: loraCleanTriggerList(it.triggers),
      autoTrigger: it.autoTrigger !== false,
      noTriggerNeeded: it.noTriggerNeeded === true
    }));
  }

  // 只組合「自動加入」的 LoRA 觸發詞；跨 LoRA 去重、保持第一次出現的順序。
  // 舊快照沒有 autoTrigger 欄位時視為啟用，維持相容。
  function loraTokensFromSnapshot(list) {
    const out = [], seen = new Set();
    (Array.isArray(list) ? list : []).forEach(l => {
      if (!l || l.autoTrigger === false) return;
      const triggers = Array.isArray(l.personalTriggers) ? l.personalTriggers : (Array.isArray(l.triggers) ? l.triggers : []);
      triggers.forEach(raw => {
        const t = String(raw || "").trim();
        const k = loraNorm(t);
        if (!k || seen.has(k)) return;
        seen.add(k);
        out.push(t);
      });
    });
    return out;
  }

  // 把 LoRA 鏈接進「剛建好的」Workflow；0 個時原封不動回傳，維持與舊版完全等效
  function loraApplyToWorkflow(nodes, loras) {
    const list = (Array.isArray(loras) ? loras : []).filter(l => l && loraNameOk(l.name));
    if (!list.length) return nodes;
    const ids = Object.keys(nodes).map(Number).filter(n => Number.isFinite(n));
    let next = (ids.length ? Math.max.apply(null, ids) : 0) + 1;
    let model = ["1", 0];   // CheckpointLoaderSimple: MODEL
    let clip = ["1", 1];    // CheckpointLoaderSimple: CLIP
    list.forEach(l => {
      const id = String(next++);
      const w = loraWeight(l.strength);
      nodes[id] = { class_type: "LoraLoader", inputs: {
        model,
        clip,
        lora_name: l.name,
        strength_model: loraWeight(l.strengthModel == null ? w : l.strengthModel),
        strength_clip: loraWeight(l.strengthClip == null ? w : l.strengthClip)
      } };
      model = [id, 0];
      clip = [id, 1];
    });
    // 正面與負面共用同一條 CLIP 鏈，KSampler 用最後的 MODEL
    nodes["2"].inputs.clip = clip;
    nodes["3"].inputs.clip = clip;
    nodes["5"].inputs.model = model;
    return nodes;
  }

  function wf(o) {
    const nodes = {
      "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: o.ckpt } },
      "2": { class_type: "CLIPTextEncode", inputs: { text: o.pos, clip: ["1", 1] } },
      "3": { class_type: "CLIPTextEncode", inputs: { text: o.neg, clip: ["1", 1] } },
      "4": { class_type: "EmptyLatentImage", inputs: { width: o.w, height: o.h, batch_size: o.n } },
      "5": { class_type: "KSampler", inputs: {
        model: ["1", 0], positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0],
        seed: o.seed, steps: o.steps, cfg: o.cfg,
        sampler_name: "dpmpp_2m", scheduler: "karras", denoise: 1 } },
      "6": { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
      "7": { class_type: "SaveImage", inputs: { images: ["6", 0], filename_prefix: "ui_" + o.fileTag } }
    };
    return loraApplyToWorkflow(nodes, o.loras);
  }

  /* ── 作者建議的持久化規則（純函式；原 app.js 的 LORA_PERSIST_CORE 區塊）──────
     連結／套用／解除 Civitai 版本時，既有建議詞不因失敗或貼錯版本而消失。
     devtools/lora_author_persistence_test.mjs 直接載入本檔做無瀏覽器測試。 */

  // 連結 Civitai 版本：先只換 versionId，原本的建議詞保留到新的真的抓到為止。
  // 抓取失敗時舊建議詞仍在（資料不因貼錯版本而消失）。
  function loraLinkCivState(prevCiv, newVersionId) {
    const prev = loraParseAuthor({ civitai: prevCiv || {} }).civitai;
    const id = Number(newVersionId);
    const versionId = Number.isFinite(id) && id > 0 && id <= 2147483647 ? Math.floor(id) : null;
    return {
      versionId,
      groups: prev.groups,          // 保留舊建議詞
      fetchedAt: prev.fetchedAt,
      fingerprint: prev.fingerprint
    };
  }

  // 抓取成功才套用新的建議詞；失敗時保留舊的，回傳是否真的換掉。
  function loraApplyCivFetched(prevCiv, fetched) {
    const prev = loraParseAuthor({ civitai: prevCiv || {} }).civitai;
    const f = fetched && typeof fetched === "object" ? fetched : {};
    const groups = loraNormGroups(f.groups);
    const fingerprint = typeof f.fingerprint === "string" ? f.fingerprint : "";
    const fetchedAt = Number(f.fetchedAt) || Date.now();
    // 以伺服器回應的版本為準；沒有才沿用原本綁定的版本
    const fv = Number(f.versionId);
    const next = {
      versionId: Number.isFinite(fv) && fv > 0 ? Math.floor(fv)
        : (prev.versionId != null ? prev.versionId : null),
      groups,
      fetchedAt,
      fingerprint
    };
    const changed = !!prev.fingerprint && prev.fingerprint !== fingerprint;
    return { civitai: next, changed, got: groups.length > 0 };
  }

  // 取消版本連結：只清 versionId，作者建議觸發詞保留不動。
  function loraUnlinkCivState(prevCiv) {
    const prev = loraParseAuthor({ civitai: prevCiv || {} }).civitai;
    return {
      versionId: null,
      groups: prev.groups,
      fetchedAt: prev.fetchedAt,
      fingerprint: prev.fingerprint
    };
  }

  // 探索中心下載安裝：伺服器回空建議詞時不得清掉既有的非空建議詞。
  function loraDownloadedAuthorState(prevCiv, vid, author) {
    const prev = loraParseAuthor({ civitai: prevCiv || {} }).civitai;
    const a = author && typeof author === "object" ? author : {};
    const incoming = loraNormGroups(a.groups);
    const groups = incoming.length ? incoming : prev.groups;
    return {
      versionId: Number(vid) || prev.versionId || null,
      groups,
      fetchedAt: incoming.length ? (Number(a.fetchedAt) || Date.now()) : prev.fetchedAt,
      fingerprint: incoming.length ? String(a.fingerprint || "") : prev.fingerprint
    };
  }

  root.LoraCore = Object.freeze({
    LORA_VERSION, LORA_DEFAULT_WEIGHT, LORA_UI_MIN, LORA_UI_MAX, LORA_LIMIT,
    LORA_MAX_TRIGGERS, LORA_EXT, LORA_AUTHOR_GROUPS, LORA_AUTHOR_WORD_LEN, LORA_AUTHOR_ITEM_LEN,
    loraNorm, loraWeight, loraNameOk, loraDisplay, loraSub,
    loraCleanTriggerList, loraCleanTriggers, loraAddPlan,
    loraNormGroups, loraCivitaiGroups, loraFingerprint, loraAuthorDefault, loraParseAuthor,
    loraSuggestionCount, loraUnaddedSuggestions, loraUnaddedSuggestionCount,
    loraAuthorWordRows, loraGroupId, loraAdoptionRecord, loraTriggerSourceLabel,
    loraReminderState, loraAdoptionRecordOk, loraParseState, loraNormList, loraParseItems,
    loraSerialize, loraFind, loraSet, loraRemove, loraEnabled, loraSnapshot,
    loraTokensFromSnapshot, loraApplyToWorkflow, wf,
    loraLinkCivState, loraApplyCivFetched, loraUnlinkCivState, loraDownloadedAuthorState
  });
})(typeof window !== "undefined" ? window : globalThis);
