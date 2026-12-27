/* ============================================================
   history_detail_core.js — 歷史圖片「這張的設定」與「兩張比較」的純資料層
   ------------------------------------------------------------
   buildDetail(item, opt)   一筆歷史 item → 可直接顯示的設定模型
   buildCompare(a, b, opt)  兩筆歷史 item → 差異模型
   只讀 item、只回傳新物件：不碰 DOM／localStorage／網路，絕不寫回 item。

   - 資料完整度沿用 CategoryApplyCore.caHistoryData() 的三態判定
     （original／reconstructed／unavailable）；該模組缺席時退回相同口徑的本地判定。
   - 標籤與 LoRA 名稱的比對鍵優先用 TagSemantics.normalize()（或 opt.normalize），
     不在這裡另立一套正規化規則。
   ============================================================ */
(function () {
  const root = typeof window !== "undefined" ? window : this;

  const VERSION = "history-detail/1";

  // 顯示用的生成設定欄位；取樣器舊紀錄不一定有，所以不列為「缺少」。
  const SETTING_DEFS = Object.freeze([
    Object.freeze({ key: "ckpt", label: "模型", optional: false }),
    Object.freeze({ key: "size", label: "尺寸", optional: false }),
    Object.freeze({ key: "seed", label: "種子", optional: false }),
    Object.freeze({ key: "steps", label: "步數", optional: false }),
    Object.freeze({ key: "cfg", label: "CFG", optional: false }),
    Object.freeze({ key: "sampler", label: "取樣器", optional: true })
  ]);
  const LABELS = Object.freeze({
    loras: "LoRA", tags: "標籤", extra: "補充描述", neg: "負面提示詞"
  });

  function text(v) { return v == null ? "" : String(v); }
  function num(v) {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function round2(n) { return Math.round(n * 100) / 100; }
  const CKPT_EXT = /\.(safetensors|ckpt|pt|pth|bin)$/i;
  // 模型顯示名：去掉副檔名（完整檔名另放 title）。
  function shortName(v) { return v ? String(v).replace(CKPT_EXT, "") : v; }

  // 比對鍵：優先用 TagSemantics.normalize()；模組缺席時退回相同口徑（底線與空白互通、大小寫不拘）。
  function defaultNormalize(s) {
    const TS = root.TagSemantics;
    if (TS && typeof TS.normalize === "function") return TS.normalize(s);
    return String(s == null ? "" : s).toLowerCase().replace(/[_\s]+/g, " ").trim();
  }

  // 與 CategoryApplyCore.caHistoryData() 同口徑；模組在就一律用它，避免兩邊判定漂移。
  function defaultHistoryData(item) {
    const CA = root.CategoryApplyCore;
    if (CA && typeof CA.caHistoryData === "function") return CA.caHistoryData(item);
    if (!item || typeof item !== "object") return { source: "unavailable", sel: [] };
    const source = item.category_apply_source;
    if (source === "original" && Array.isArray(item.sel)) return { source: "original", sel: item.sel };
    if (source === "reconstructed" && Array.isArray(item.category_apply_sel)) {
      return { source: "reconstructed", sel: item.category_apply_sel };
    }
    if (source === undefined && Array.isArray(item.sel)) return { source: "original", sel: item.sel };
    return { source: "unavailable", sel: [] };
  }

  function tagWeight(e) {
    const w = num(e && e.w);
    return w == null ? 1 : round2(w);
  }
  // sel 的元素是 { t, w }；只留有名字的項目，不改原始順序。
  function tagEntries(list) {
    return (Array.isArray(list) ? list : [])
      .filter(e => e && typeof e === "object" && text(e.t).trim())
      .map(e => ({ t: text(e.t).trim(), w: tagWeight(e) }));
  }

  function settingValue(item, key) {
    if (key === "size") {
      const w = num(item.w), h = num(item.h);
      return w != null && h != null ? w + "×" + h : null;
    }
    const v = item[key];
    if (v == null || v === "") return null;
    const n = num(v);
    return n == null ? String(v) : String(round2(n));
  }

  // LoRA 快照：{ name, display, strength, personalTriggers, autoTrigger, noTriggerNeeded }
  function loraData(item) {
    const list = Array.isArray(item.loras) ? item.loras : [];
    const entries = list.filter(l => l && typeof l === "object").map(l => {
      const raw = Array.isArray(l.personalTriggers) ? l.personalTriggers
        : (Array.isArray(l.triggers) ? l.triggers : []);
      return {
        name: text(l.name),
        display: text(l.display || l.name),
        strength: num(l.strength),
        triggers: raw.map(t => text(t).trim()).filter(Boolean),
        autoTrigger: l.autoTrigger !== false,
        noTriggerNeeded: l.noTriggerNeeded === true
      };
    });
    // known：這張圖有保存 LoRA 快照（空的也是一種答案：沒有用 LoRA）；舊紀錄則是完全沒有這份資料。
    return { known: item.loras_present === 1 || Array.isArray(item.loras), entries };
  }

  function buildDetail(item, opt) {
    const o = opt || {};
    const normalize = typeof o.normalize === "function" ? o.normalize : defaultNormalize;
    const historyData = typeof o.historyData === "function" ? o.historyData : defaultHistoryData;
    const it = item && typeof item === "object" ? item : {};
    const data = historyData(it);
    const loras = loraData(it);

    const settings = SETTING_DEFS.map(def => {
      const value = settingValue(it, def.key);
      const out = { key: def.key, label: def.label, value, ok: value != null, optional: def.optional };
      if (def.key === "ckpt") {
        out.title = value;                      // 完整檔名放 tooltip
        out.value = shortName(value);
      }
      return out;
    });

    const extraKnown = it.extra_present === 1;
    const negKnown = it.neg_present === 1;
    const missing = [];
    settings.forEach(s => { if (!s.ok && !s.optional) missing.push(s.label); });
    if (!loras.known) missing.push(LABELS.loras);
    if (data.source === "unavailable") missing.push(LABELS.tags);
    if (!extraKnown) missing.push(LABELS.extra);
    if (!negKnown) missing.push(LABELS.neg);

    return {
      imageId: it.image_id == null ? null : it.image_id,
      filename: text(it.filename),
      dataKind: data.source,
      settings,
      loras: loras.entries,
      lorasKnown: loras.known,
      tags: data.source === "original" ? tagEntries(data.sel) : [],
      // 推定資料是從提示詞切出來的詞，沒有權重，也不保證是標籤。
      tokens: data.source === "reconstructed"
        ? (Array.isArray(data.sel) ? data.sel : []).map(t => text(t).trim()).filter(Boolean) : [],
      extra: extraKnown ? text(it.extra) : null,
      extraKnown,
      neg: negKnown ? text(it.neg) : null,
      negKnown,
      prompt: typeof it.prompt === "string" && it.prompt.trim() ? it.prompt : null,
      missing,
      partial: missing.length > 0 || data.source !== "original"
    };
  }

  // 比較用的標籤側欄：推定資料的詞一律當權重未知，不拿去判斷「權重不同」。
  function tagSide(item, historyData) {
    const d = historyData(item);
    if (d.source === "unavailable") return { kind: d.source, list: [] };
    const src = Array.isArray(d.sel) ? d.sel : [];
    if (d.source === "original") {
      return { kind: d.source, list: tagEntries(src).map(e => ({ t: e.t, w: e.w, known: true })) };
    }
    return {
      kind: d.source,
      list: src.map(t => text(t).trim()).filter(Boolean).map(t => ({ t, w: 1, known: false }))
    };
  }
  function indexByKey(list, normalize, keyOf) {
    const map = new Map();
    list.forEach(e => {
      const k = normalize(keyOf(e));
      if (k && !map.has(k)) map.set(k, e);
    });
    return map;
  }
  function triggerSet(entry, normalize) {
    return entry.triggers.map(normalize).filter(Boolean).sort().join("\u0001");
  }

  function buildCompare(a, b, opt) {
    const o = opt || {};
    const normalize = typeof o.normalize === "function" ? o.normalize : defaultNormalize;
    const historyData = typeof o.historyData === "function" ? o.historyData : defaultHistoryData;
    const A = a && typeof a === "object" ? a : {};
    const B = b && typeof b === "object" ? b : {};
    const sameImage = A.image_id != null && B.image_id != null ? A.image_id === B.image_id : false;

    // ── 標籤 ──
    const ta = tagSide(A, historyData), tb = tagSide(B, historyData);
    const tagsComparable = ta.kind !== "unavailable" && tb.kind !== "unavailable";
    // 有一邊沒有標籤資料時，不能把另一邊的標籤說成「只在這邊」：沒保存不等於沒有選。
    let aOnly = [], bOnly = [], changed = [], tagsSame = 0;
    if (tagsComparable) {
      const ma = indexByKey(ta.list, normalize, e => e.t);
      const mb = indexByKey(tb.list, normalize, e => e.t);
      ma.forEach((e, k) => {
        const other = mb.get(k);
        if (!other) { aOnly.push({ t: e.t, w: e.w }); return; }
        const wa = e.known ? e.w : null, wb = other.known ? other.w : null;
        if (wa != null && wb != null && round2(wa) !== round2(wb)) {
          changed.push({ t: e.t, wa: round2(wa), wb: round2(wb) });
        } else tagsSame++;
      });
      mb.forEach((e, k) => { if (!ma.has(k)) bOnly.push({ t: e.t, w: e.w }); });
    }

    // ── LoRA ──
    const la = loraData(A), lb = loraData(B);
    const lorasComparable = la.known && lb.known;
    let loraAOnly = [], loraBOnly = [], loraChanged = [], lorasSame = 0;
    if (lorasComparable) {
      const mapA = indexByKey(la.entries, normalize, e => e.name);
      const mapB = indexByKey(lb.entries, normalize, e => e.name);
      mapA.forEach((e, k) => {
        const other = mapB.get(k);
        if (!other) { loraAOnly.push(e); return; }
        const strengthDiff = e.strength != null && other.strength != null && round2(e.strength) !== round2(other.strength);
        const triggerDiff = triggerSet(e, normalize) !== triggerSet(other, normalize);
        if (strengthDiff || triggerDiff || e.autoTrigger !== other.autoTrigger) {
          loraChanged.push({ name: e.name, display: e.display || e.name, a: e, b: other });
        } else lorasSame++;
      });
      mapB.forEach((e, k) => { if (!mapA.has(k)) loraBOnly.push(e); });
    }

    // ── 生成設定 ──（是否相同看完整值；模型另外給去掉副檔名的顯示名）
    const settings = SETTING_DEFS.map(def => {
      const va = settingValue(A, def.key), vb = settingValue(B, def.key);
      const disp = def.key === "ckpt" ? shortName : (x => x);
      return { key: def.key, label: def.label, a: disp(va), b: disp(vb), aTitle: va, bTitle: vb, same: va === vb };
    });

    const textSide = key => {
      const ka = A[key === "extra" ? "extra_present" : "neg_present"] === 1;
      const kb = B[key === "extra" ? "extra_present" : "neg_present"] === 1;
      const va = ka ? text(A[key]) : null, vb = kb ? text(B[key]) : null;
      const comparable = ka && kb;
      return { comparable, a: va, b: vb, same: comparable ? va.trim() === vb.trim() : false };
    };
    const extra = textSide("extra"), neg = textSide("neg");

    const notes = [];
    if (sameImage) notes.push("這兩個是同一張圖，設定完全相同。");
    if (!tagsComparable) notes.push("有其中一張沒有保存標籤，無法比較標籤差異。");
    else if (ta.kind === "reconstructed" || tb.kind === "reconstructed") {
      notes.push("有其中一張的標籤是從提示詞推定的，標籤差異僅供參考。");
    }
    if (!lorasComparable) notes.push("有其中一張沒有保存 LoRA 資料，無法比較 LoRA。");
    if (!extra.comparable) notes.push("有其中一張沒有保存補充描述，無法比較這一項。");
    if (!neg.comparable) notes.push("有其中一張沒有保存負面提示詞，無法比較這一項。");

    const side = it => ({ imageId: it.image_id == null ? null : it.image_id, filename: text(it.filename) });
    const hasDiff = !sameImage && (aOnly.length + bOnly.length + changed.length > 0
      || loraAOnly.length + loraBOnly.length + loraChanged.length > 0
      || settings.some(s => !s.same)
      || (extra.comparable && !extra.same)
      || (neg.comparable && !neg.same));

    return {
      a: side(A), b: side(B),
      sameImage,
      tags: { comparable: tagsComparable, aKind: ta.kind, bKind: tb.kind, aOnly, bOnly, changed, sameCount: tagsSame },
      loras: { comparable: lorasComparable, aOnly: loraAOnly, bOnly: loraBOnly, changed: loraChanged, sameCount: lorasSame },
      settings,
      extra, neg,
      notes,
      hasDiff
    };
  }

  root.HistoryDetailCore = Object.freeze({
    buildDetail, buildCompare, SETTING_DEFS,
    version() { return VERSION; }
  });
})();
