/* civitai_core.js — 探索中心的純資料層：版本級適配分類與 Strict 排序（不碰 DOM、localStorage、網路）
 *
 * 由 app.js 的 CIVITAI_CORE 區塊外移而來（程式碼逐字保留）：
 *   - CV_LEVELS 與 cvClassify()：模型版本對目前 Checkpoint 的適配分級（exact／review／unknown／bad）
 *   - cvBestVersionInfo()／cvBestVersion()：挑出作為適配依據的版本（同級不替換，保持穩定順序）
 *   - cvSortItems()／cvFilterItems()：依適配級別穩定排序、隱藏「不建議」
 *   - cvImageSafety()：卡片縮圖的成熟內容判斷
 *   - cvStatusKey()／cvVersionUrl()：狀態鍵與版本頁網址
 *
 * 分級標籤與「原因」文案寫在 cvClassify() 的回傳值裡，要改措辭就是改這個檔。
 * app.js 以解構取得同名常數與函式，呼叫端不需改名；
 * devtools/lora_explorer_core_test.mjs 直接載入本檔做無瀏覽器測試。
 *
 * 設計約束（依 simple_ui/AGENTS.md）：原生 JS、IIFE、掛 window.CivitaiCore；
 * 無框架、無 build step、不碰 DOM／localStorage／網路。
 */
(function (root) {
  "use strict";

  const CV_LEVELS = Object.freeze([
    { key: "exact", label: "完全適配" },
    { key: "review", label: "需要確認" },
    { key: "unknown", label: "需要確認（未知基底）" },
    { key: "bad", label: "不建議" }
    ]);

  function cvText(v) { return String(v == null ? "" : v).trim(); }

  function cvIsOtherFamily(base) {
    return base === "pony" || base.indexOf("pony") === 0 ||
      /^sd (1\.|2\.|3\.)/.test(base) || base.indexOf("flux") === 0;
  }

  // 回傳 {level, key, label, reason}；level 愈小愈優先
  function cvClassify(baseModel, baseModelType, ckptBase) {
    const base = cvText(baseModel).toLowerCase();
    const btype = cvText(baseModelType).toLowerCase();
    const ckpt = cvText(ckptBase);
    if (!ckpt) return { level: 2, key: "unknown", label: "需要確認",
      reason: "目前 Checkpoint 基底無法可靠辨識" };
    if (!base) return { level: 2, key: "unknown", label: "需要確認",
      reason: "這個版本沒有基底資訊" };
    if (base === "other") return { level: 2, key: "unknown", label: "需要確認",
      reason: "Civitai 標為 Other，無法確認基底" };

    if (ckpt.toLowerCase() === "illustrious") {
      if (base === "illustrious") {
        if (btype === "standard") return { level: 0, key: "exact", label: "完全適配",
          reason: "與目前 Checkpoint 同為 Illustrious / Standard" };
        return { level: 1, key: "review", label: "需要確認",
          reason: "同為 Illustrious，但版本類型不是 Standard" };
      }
      if (base === "noobai" || base.indexOf("sdxl") === 0) {
        return { level: 1, key: "review", label: "需要確認",
          reason: "同屬 SDXL 架構家族，但基底不同於 Illustrious" };
      }
      // 「不建議」清單是針對 Illustrious 驗證過的規則，不可套用到其他 Checkpoint
      if (cvIsOtherFamily(base)) return { level: 3, key: "bad", label: "不建議",
        reason: "與 Illustrious 不同基底系列，已有明確不建議依據" };
      return { level: 2, key: "unknown", label: "需要確認",
        reason: "未建立與 Illustrious 的相容性依據" };
    }

    // Checkpoint 已知但不是 Illustrious：目前沒有可靠規則可給「完全適配」
    if (base === ckpt.toLowerCase()) return { level: 1, key: "review", label: "需要確認",
      reason: "基底名稱相同，但尚未建立此 Checkpoint 的完全適配規則" };
    return { level: 2, key: "unknown", label: "需要確認",
      reason: "與目前 Checkpoint 的相容性未知" };
  }

  // 回傳 {version, index, cls}：卡片圖片必須來自實際被選為最佳適配依據的版本。
  // 同級不替換（嚴格小於），因此保持既有穩定順序與四級規則。
  function cvBestVersionInfo(versions, ckptBase) {
    const list = Array.isArray(versions) ? versions : [];
    let best = null, index = -1;
    list.forEach((v, i) => {
      const c = cvClassify(v && v.baseModel, v && v.baseModelType, ckptBase);
      if (!best || c.level < best.level) { best = c; index = i; }
    });
    if (!best) return { version: null, index: -1, cls: cvClassify(null, null, ckptBase) };
    return { version: list[index] || null, index: index, cls: best };
  }

  function cvBestVersion(versions, ckptBase) {
    return cvBestVersionInfo(versions, ckptBase).cls;
  }

  // 成熟內容判斷（卡片縮圖、詳細預覽、切圖共用）。
  // publicSafe 由後端依官方 nsfw=false 搜尋過濾標記；不解讀 nsfwLevel 數字。
  // 明確成熟、無法判定、或模型層級 nsfw 的圖片在未開啟成熟內容時一律不顯示。
  function cvImageSafety(img, model, showMature) {
    if (!img) return false;
    if (showMature) return true;              // 沿用既有行為：成熟模式顯示全部
    if (img.mature || !img.publicSafe) return false;
    if (model && model.nsfw) return false;    // 模型層級保護維持不變
    return true;
  }

  // 穩定排序：同級內保留 Civitai API 的原始順序
  function cvSortItems(items, ckptBase) {
    return (Array.isArray(items) ? items : [])
      .map((item, i) => ({ item, i, best: cvBestVersion(item && item.versions, ckptBase) }))
      .sort((a, b) => (a.best.level - b.best.level) || (a.i - b.i))
      .map(x => x.item);
  }

  // 篩選：hideBad 時只隱藏「最佳版本仍為不建議」的模型；未知基底保守保留。
  function cvFilterItems(items, hideBad, ckptBase) {
    const list = Array.isArray(items) ? items : [];
    if (!hideBad) return list;
    return list.filter(it => {
      const b = cvBestVersion(it && it.versions, ckptBase);
      return !b || b.level < 3;
    });
  }

  function cvStatusKey(name) { return cvText(name).toLowerCase(); }

  function cvVersionUrl(modelId, versionId) {
    const m = encodeURIComponent(String(modelId == null ? "" : modelId));
    const v = encodeURIComponent(String(versionId == null ? "" : versionId));
    return "https://civitai.com/models/" + m + "?modelVersionId=" + v;
  }

  root.CivitaiCore = Object.freeze({
    CV_LEVELS, cvText, cvIsOtherFamily, cvClassify, cvBestVersionInfo, cvBestVersion,
    cvImageSafety, cvSortItems, cvFilterItems, cvStatusKey, cvVersionUrl
  });
})(typeof window !== "undefined" ? window : globalThis);
