
/* ============================================================
   app.js — 互動與生成邏輯
   ・ComfyUI 狀態 / 一鍵啟動
   ・WebSocket 真實進度 + 取消
   ・結果 / 歷史 / 大圖 / 提示詞視窗
   ============================================================ */
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => window.Dict.esc(s);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const QUALITY = "masterpiece, best quality, amazing quality, ";
  const DEFAULT_NEG = "worst quality, low quality, bad anatomy, bad hands, extra fingers, missing fingers, deformed hands, mutated hands, fused fingers, watermark, text, signature, blurry, child, loli, shota";

  const DEFAULTS = {
    size: "1024x1024", n: 1, quality: true, neg: DEFAULT_NEG,
    steps: 25, cfg: 6, ckpt: "", seed: -1,
    // LoRA 觸發詞放在提示詞的位置："front" = 緊接品質詞（預設），"end" = 排在最後。
    // 存進既有的 ui.settings；舊資料沒有這個欄位時視為 "front"。
    loraTriggerPos: "front"
  };

  function loadJSON(k, d) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }
    catch (e) { return d; }
  }
  function saveJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 無痕模式 */ }
  }

  // 前端暫存上限：必須在任何讀取它的函式被呼叫前完成初始化（避免 TDZ）。
  const HISTORY_PENDING_CAP = 50;

  const S = {
    running: false, starting: false, cancelled: false, promptId: null, comfyUp: false, external: false,
    outDir: "", outOk: false, outError: "",
    settings: Object.assign({}, DEFAULTS, loadJSON("ui.settings", {})),
    gallery: loadJSON("ui.gallery", []),
    // 完整歷史：SQLite 是唯一真相；ui.gallery 只作為一次性遷移來源保留，不再當歷史顯示來源
    hist: [], histCursor: null, histLoading: false, histError: "", histStatus: null,
    // 生成完成後的即時刷新：刷新進行中與「需要再刷一次」的旗標
    histRefreshing: false, histNeedReload: false, histModalOpen: false,
    // 歷史庫視窗的獨立狀態：搜尋結果與 S.hist 完全隔離，
    // 不會影響主畫面的「最近」圖片列、一般歷史列表與既有分頁 cursor。
    histModalItems: [], histModalCursor: null, histModalQuery: "",
    histModalLoading: false, histModalError: "", histModalSeq: 0,
    histPending: loadJSON("ui.historyPending", []), histMigrateDone: false,
    histRoots: [], histRootError: "",
    results: [], lbList: [], lbIndex: 0, queue: 0,
    ws: null, t0: 0, seedUsed: null,
    loras: [], loraMigration: null, loraMigrationBlocked: false,
    loraList: [], loraListState: "idle", loraListError: "", loraMeta: {},
    // Civitai 作者建議的暫時狀態（錯誤/讀取中），不進 localStorage
    loraCiv: {},
    civitai: {
      ckptName: "", ckpt: null, ckptState: "idle", ckptError: "",
      query: "", sort: "Highest Rated", period: "AllTime", nsfw: false,
      hideBad: !!loadJSON("ui.cvHideBad", false),
      items: [], nextCursor: null, state: "idle", error: "",
      statusSeq: 0, searchSeq: 0, statusReq: null, searchReq: null, debounce: null,
      // 一鍵下載：單一任務、只存暫時狀態，不進 localStorage、不做下載歷史
      download: { vid: null, state: "idle", message: "" },
      // API Key 狀態只在記憶體；Key 本身永不進 localStorage／DOM 持久狀態
      key: { configured: false, username: "", tier: "", error: "", state: "idle",
             formOpen: false, busy: false, result: "", resultKind: "" }
    }
  };
  // 舊 gallery 只作遷移來源：不再截 24 筆，避免連遷移都漏掉使用者既有紀錄
  S.gallery = Array.isArray(S.gallery) ? S.gallery : [];
  // 恢復前端暫存：hpLoad 只做安全降級，任何例外都保留原始讀取內容，
  // 絕不把 localStorage 裡尚未入庫的紀錄改寫成空陣列。
  try {
    S.histPending = hpLoad(S.histPending);
  } catch (e) {
    // 保留 S.histPending 原值（loadJSON 讀到的內容），不覆寫、不寫回 localStorage
  }
  try {
    const marker = loadJSON("ui.historyMigration", null);
    S.histMigrateDone = !!(marker && marker.status === "done");
  } catch (e) {
    // marker 只影響是否再次遷移，不碰 pending 資料
  }
  let PV = null;   // 模型詳細預覽的當前狀態（不進 localStorage）

  /* ── HISTORY_PENDING_START ───────────────────────────────
     前端暫存只在 SQLite 不可用時使用，永遠不算正式保存，最多 50 筆。 */
  // 啟動時從 localStorage 恢復前端暫存：驗證 Array、只留最新 50 筆、保留原 generation_id
  function hpLoad(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.slice(-HISTORY_PENDING_CAP).filter(x =>
      x && typeof x === "object" && typeof x.generation_id === "string" &&
      x.generation_id && x.payload && typeof x.payload === "object");
  }
  function hpPush(arr, rec, cap) {
    const next = Array.isArray(arr) ? arr.slice() : [];
    next.push(rec);
    let dropped = 0;
    while (next.length > (cap || HISTORY_PENDING_CAP)) { next.shift(); dropped++; }
    return { items: next, dropped };
  }
  function hpWarn(dropped) {
    return dropped > 0
      ? `有 ${dropped} 筆生成紀錄已超過前端暫存上限而遺失；圖片仍在輸出資料夾，但 Prompt/LoRA 可能無法復原。`
      : "";
  }
  /* ── HISTORY_PENDING_END ───────────────────────────────── */

  async function historyApi(path, opt) {
    const r = await fetch(path, Object.assign({ cache: "no-store" }, opt || {}));
    let j = {};
    try { j = await r.json(); } catch (e) { /* ignore */ }
    if (!r.ok || (j && j.ok === false)) throw new Error(j.error || ("HTTP " + r.status));
    return j;
  }
  function historyWrite(path, body) {
    return historyApi(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-SimpleUI": "1" },
      body: JSON.stringify(body || {})
    });
  }

  /* ── 小工具 ────────────────────────────────────────────── */
  function toast(msg, kind, ms) {
    const el = document.createElement("div");
    el.className = "toast " + (kind || "");
    el.textContent = msg;
    $("toasts").appendChild(el);
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 220);
    }, ms || 3200);
  }

  async function api(path, opt) {
    const r = await fetch("/comfy" + path, opt);
    if (!r.ok) {
      let t = "";
      try { t = await r.text(); } catch (e) { /* ignore */ }
      throw new Error(path + " → " + r.status + " " + t.slice(0, 300));
    }
    return r;
  }

  // 圖片 complete key：filename + subfolder + type，相容舊版只存 url/filename 的紀錄
  function itemQuery(it) {
    return new URLSearchParams(((it && it.url) || "").split("?")[1] || "");
  }
  function fileKey(it) {
    const q = itemQuery(it);
    const name = String(it && it.filename != null ? it.filename : (q.get("filename") || ""));
    const sub = String(it && it.subfolder != null ? it.subfolder : (q.get("subfolder") || "")) || "";
    const typ = String(it && it.type != null ? it.type : (q.get("type") || "output")) || "output";
    return name + "\u0000" + sub + "\u0000" + typ;
  }

  function applyOutputStatus(j) {
    if (!j) return;
    S.outOk = typeof j.output_ok === "boolean" ? j.output_ok : !!j.output;
    S.outError = j.output_error || "";
    S.outDir = j.output || "";
    const label = $("outPath");
    if (label) {
      label.textContent = S.outOk ? "圖片存到 " + S.outDir
        : (S.outError || "輸出目錄未設定 · 刪圖已停用");
      label.title = S.outOk ? S.outDir
        : "點右欄「設定資料夾」指定 ComfyUI 輸出資料夾，或於啟動前設定 COMFY_OUTPUT_DIR";
    }
    syncDeleteButtons();
  }

  function syncDeleteButtons() {
    document.querySelectorAll('#stageResults [data-act="del"], #histBar .thumb-del').forEach(b => {
      b.disabled = !S.outOk;
      b.title = S.outOk ? "刪除這張" : "尚未設定輸出資料夾，請到右欄輸出設定指定";
    });
  }

  function translateError(e) {
    const m = String((e && e.message) || e).toLowerCase();
    if (/out of memory|allocation|oom|memory/.test(m))
      return "顯卡記憶體不夠：把尺寸改小或張數改成 1，再試一次。";
    if (/ckpt_name|value not in list|not in list/.test(m))
      return "模型沒載入：按右上角的狀態列重新連線。";
    if (/502|failed to fetch|not reachable/.test(m))
      return "ComfyUI 沒回應：按右上角狀態列把它叫起來。";
    if (/501|400/.test(m) && m.includes("prompt"))
      return "提示詞格式有問題，按「完整提示詞」看看內容。";
    return "生成失敗：" + ((e && e.message) || "未知錯誤");
  }

  /* ── 對話框管理：焦點、背景 inert、Esc 疊層 ─────────────── */
  const dialogStack = [];   // { el, close, opener }，最後一個是最上層
  let lastEscAt = 0;
  function topDialog() { return dialogStack.length ? dialogStack[dialogStack.length - 1] : null; }
  function refreshInert() {
    dialogStack.forEach((d, i) => { d.el.inert = i !== dialogStack.length - 1; });
    const app = document.querySelector(".app");
    if (app) app.inert = dialogStack.length > 0;
  }
  function openDialog(el, close, focusEl) {
    if (!el || dialogStack.some(d => d.el === el)) return;
    dialogStack.push({ el, close, opener: document.activeElement });
    el.hidden = false;
    refreshInert();
    const target = focusEl ||
      el.querySelector("button:not([hidden]):not([disabled]), input:not([disabled]), select, textarea");
    if (target) { try { target.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function closeDialog(el) {
    if (!el) return;
    el.hidden = true;
    const i = dialogStack.findIndex(d => d.el === el);
    if (i < 0) return;
    const d = dialogStack.splice(i, 1)[0];
    el.inert = false;
    refreshInert();
    const op = d.opener;
    if (op && op !== document.body && document.contains(op) && !op.closest("[hidden]") && !op.closest("[inert]")) {
      try { op.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  /* ── ComfyUI 狀態 ──────────────────────────────────────── */
  async function checkComfy(silent) {
    if (!silent) setStatus("checking", "檢查 ComfyUI…");
    // 外部模式由後端 /api/status 提供；即使 ComfyUI 檢查失敗也要先知道，避免顯示錯誤的「點我開啟」
    try {
      const st = await fetch("/api/status", { cache: "no-store" }).then(r => r.json());
      if (st && typeof st.external === "boolean") S.external = st.external;
      applyOutputStatus(st);
    } catch (e) { /* 保持前一次已知狀態 */ }
    try {
      const r = await fetch("/comfy/system_stats", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      S.comfyUp = true;
      setStatus("up", "ComfyUI 已連線");
      if (!S.ws) connectWS();
      if (!$("ckpt").options.length) loadCkpts();
      return true;
    } catch (e) {
      S.comfyUp = false;
      setStatus("down", S.external ? "ComfyUI 未連線 · 外部模式" : "ComfyUI 沒開 · 點我開啟");
      return false;
    }
  }

  function setStatus(state, text) {
    const p = $("statusPill");
    p.dataset.state = state === "checking" ? "" : state;
    $("statusText").textContent = text;
  }

  async function startComfy() {
    if (S.running) return false;
    setStatus("starting", "正在啟動 ComfyUI…");
    toast("正在啟動 ComfyUI，第一次要 20～40 秒…", "warn", 5000);
    try {
      const r = await fetch("/start-comfy", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (j.ok) {
        S.comfyUp = true;
        setStatus("up", "ComfyUI 已連線");
        toast("ComfyUI 啟動完成，可以開始了", "ok");
        connectWS();
        await loadCkpts();
        return true;
      }
      // 外部連線模式：後端拒絕代啟動，直接顯示原因，不重試、不誤導去看 logs
      if (j.code === "EXTERNAL_COMFY") {
        S.comfyUp = false;
        setStatus("down", "ComfyUI 未連線 · 外部模式");
        toast(j.error || "目前是外部連線模式，請自行啟動 ComfyUI", "warn", 6000);
        return false;
      }
      // 沒有明確啟動設定時，後端不會猜開發者路徑；直接把白話原因顯示給使用者
      if (j.code && j.error) {
        S.comfyUp = false;
        setStatus("down", "ComfyUI 未連線 · 請自行啟動");
        toast(j.error, "warn", 6000);
        return false;
      }
    } catch (e) { /* 下面統一處理 */ }
    setStatus("down", "ComfyUI 開不起來 · 點我重試");
    toast("ComfyUI 啟動失敗，請看 logs/comfyui.err.log", "err", 6000);
    return false;
  }

  async function ensureComfy() {
    if (S.comfyUp) return true;
    if (await checkComfy(true)) return true;
    if (S.external) return false;   // 外部模式不代啟動，交給使用者
    return startComfy();
  }

  async function loadCkpts() {
    try {
      const j = await (await api("/object_info/CheckpointLoaderSimple")).json();
      const list = (j.CheckpointLoaderSimple.input.required.ckpt_name[0]) || [];
      const sel = $("ckpt");
      sel.innerHTML = list.length
        ? list.map(x => {
            const short = x.replace(/\.(safetensors|ckpt|pt|pth|bin)$/i, "");
            return `<option value="${esc(x)}" title="${esc(x)}">${esc(short)}</option>`;
          }).join("")
        : '<option value="">（找不到模型）</option>';
      const want = list.includes(S.settings.ckpt) ? S.settings.ckpt
        : (list.find(x => /wai|illustrious/i.test(x)) || list[0] || "");
      if (want) { sel.value = want; S.settings.ckpt = want; saveJSON("ui.settings", S.settings); }
    } catch (e) { /* 狀態列已表達 */ }
  }

  /* ── WebSocket 真實進度（經 7860 同源代理）─────────────── */
  let wsTries = 0;

  function connectWS() {
    if (S.ws) { try { S.ws.close(); } catch (e) { /* ignore */ } S.ws = null; }
    let cid;
    try { cid = crypto.randomUUID(); } catch (e) { cid = String(Math.random()).slice(2) + Date.now(); }
    let ws;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    try { ws = new WebSocket(proto + "//" + location.host + "/ws?clientId=" + cid); }
    catch (e) { return; }
    S.ws = ws;
    ws.onopen = () => { wsTries = 0; };
    ws.onmessage = ev => {
      if (typeof ev.data !== "string") return;   // 預覽圖等二進位訊息
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      onWs(m);
    };
    ws.onerror = () => { /* 交給 onclose */ };
    ws.onclose = () => {
      S.ws = null;
      if (!S.comfyUp) return;
      wsTries++;
      const delay = Math.min(30000, 2000 * wsTries);   // 失敗時退避，避免洗版
      setTimeout(() => { if (!S.ws && S.comfyUp) connectWS(); }, delay);
    };
  }

  function onWs(m) {
    if (m.type === "progress" && m.data && m.data.prompt_id === S.promptId) {
      setProgress(m.data.value, m.data.max);
    } else if (m.type === "execution_start" && m.data && m.data.prompt_id === S.promptId) {
      setProgress(0, S.settings.steps);
    } else if (m.type === "executing" && m.data && m.data.prompt_id === S.promptId && m.data.node === null) {
      setProgress(S.settings.steps, S.settings.steps);
    } else if (m.type === "status" && m.data && m.data.status && m.data.status.exec_info) {
      S.queue = m.data.status.exec_info.queue_remaining || 0;
    } else if (m.type === "execution_error" && m.data && m.data.prompt_id === S.promptId) {
      S.lastError = m.data.exception_message || m.data.exception_type || "";
    }
  }

  function setProgress(v, m) {
    const pct = m > 0 ? Math.min(100, Math.round(v / m * 100)) : 0;
    $("progPct").textContent = pct + "%";
    $("progStep").textContent = m ? `第 ${v}/${m} 步` : "準備中";
    const c = 2 * Math.PI * 52;
    $("ringFg").style.strokeDashoffset = String(c * (1 - pct / 100));
  }

  /* ── 舞台切換 ──────────────────────────────────────────── */
  function showStage(which) {
    $("stageEmpty").hidden = which !== "empty";
    $("stageProgress").hidden = which !== "progress";
    $("stageResults").hidden = which !== "results";
  }

  /* ── 隨機配一組：標籤 + 補充描述一起換（不動種子，避免偷偷鎖死）── */
  function surpriseCombo() {
    const name = window.Tags.applyRandomCombo();
    const pos = $("pos");
    if (pos) {
      pos.value = "";
      try { localStorage.removeItem("ui.extra"); } catch (e) { /* 無痕模式 */ }
    }
    updateWarn();
    syncGo();
    return name;
  }

  /* ── 生成 ──────────────────────────────────────────────── */
  function composePrompt() { return composeCurrentPrompt().pos; }

  function composeCurrentPrompt(selected) {
    const posEl = $("pos") || {};
    const negEl = $("neg") || {};
    const model = window.PromptComposer.derivePromptModel({
      sel: Array.isArray(selected) ? selected : window.Tags.snapshot(), extra: posEl.value || "",
      // 衝突處理器「本次不帶入」的觸發詞只在這裡被濾掉，不改 ui.loras 持久設定
      loras: conflictLorasForPrompt(S.loras),
      qualityTags: S.settings.quality === true, negativeRaw: negEl.value == null ? "" : negEl.value,
      loraTriggerPos: S.settings.loraTriggerPos === "end" ? "end" : "front"
    }, { Dict: window.Dict });
    return { model, result: window.PromptComposer.compose(model, { defaultNegative: DEFAULT_NEG }) };
  }

  // 生成前取「完整且一致」的快照：標籤狀態（深拷貝）+ 組裝好的提示詞 + 負面 + 設定
  // payload 與 history 記錄都從這一份出來，不在流程中混用不同時間點的狀態
  function snapshotNow() {
    const sel = window.Tags.snapshot();
    const posEl = $("pos") || {};
    const negEl = $("neg") || {};
    const composed = composeCurrentPrompt(sel);
    // LoRA 觸發詞維持獨立來源；Composer 只負責組裝，不改持久化欄位。
    const loras = loraSnapshot(S.loras);
    return {
      sel,
      pos: composed.result.pos,
      neg: composed.result.neg,
      posHash: composed.result.posHash,
      promptModel: composed.model,
      entries: composed.result.snapshotEntries,
      snapshotEntries: composed.result.snapshotEntries,
      effective: composed.result.effective,
      negativeEntries: composed.result.negativeEntries,
      effectiveNegative: composed.result.effectiveNegative,
      negativeParse: composed.result.negativeParse,
      conflicts: composed.result.conflicts || [],
      extraRaw: posEl.value || "",
      ckpt: $("ckpt") ? $("ckpt").value : "",
      w: S.settings.size.split("x").map(Number)[0],
      h: S.settings.size.split("x").map(Number)[1],
      n: S.settings.n,
      steps: Number($("steps").value) || 25,
      cfg: Number($("cfg").value) || 6,
      seed: readSeed(),
      loras
    };
  }

  // ── 生成診斷紀錄（request_id 對應前後端紀錄）────────────
  let genSeq = 0;
  function hashStr(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h.toString(36); }
  function logGen(event, obj) {
    const rec = Object.assign({ t: Date.now(), event }, obj || {});
    const arr = loadJSON("ui.genLog", []);
    arr.push(rec);
    if (arr.length > 50) arr.splice(0, arr.length - 50);
    saveJSON("ui.genLog", arr);
    console.log("[gen]", JSON.stringify(rec));
  }

  // ── 跨分頁狀態同步 ─────────────────────────────────────
  // storage event 只通知「其他」分頁；本分頁的按鈕/輸入仍即時更新 state。
  // 下列函式只讀取 localStorage → 更新記憶體/UI，不寫回，避免寫入迴圈與覆蓋他人選擇。
  const SHARED_KEYS = new Set(["sel", "adult", "showEn", "ui.learnedTags", "ui.extra", "ui.selSortMode"]);

  function syncExtraFromStorage() {
    const el = $("pos");
    if (!el) return;
    // 編輯中保護：#pos 正在被使用者輸入時，不可被其他分頁的 ui.extra 靜默覆蓋，
    // 否則會丟失尚未完成的輸入。失焦後的下一次同步（focus/手動）會再對齊。
    if (document.activeElement === el) return;
    let v = null;
    try { v = localStorage.getItem("ui.extra"); } catch (e) { return; }
    const next = v || "";   // key 被刪除時，與初始化規則一致：補充描述為空
    if (el.value === next) return;
    el.value = next;        // 程式化設定不觸發 input/change，因此不會寫回
    updateWarn();
    syncGo();
  }

  // storage event、window.focus、generate 前共用同一套同步邏輯
  function syncSharedState() {
    if (window.Tags && typeof window.Tags.syncFromStorage === "function") window.Tags.syncFromStorage();
    syncExtraFromStorage();
  }

  /* ==== LORA_CORE_START ====
     純資料層：不碰 DOM、localStorage、網路。
     devtools/lora_core_test.mjs 直接擷取這一段做無瀏覽器測試。  */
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
  /* ==== LORA_CORE_END ==== */

  /* ==== LORA_PERSIST_CORE_START ====
     作者建議觸發詞的持久化規則：純函式，不碰 DOM／localStorage／網路。
     devtools/lora_author_persistence_test.mjs 直接擷取這一段做無瀏覽器測試。 */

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

  /* ==== LORA_PERSIST_CORE_END ==== */

  // Migration operates on an injectable storage in tests; the application only supplies its own store here.
  const loraLoadResult = window.LoraMigration.readAndMigrate(
    localStorage, loraParseState,
    items => loraSerialize(items)
  );
  S.loras = loraLoadResult.state.items;
  S.loraMigration = loraLoadResult.state.migration || null;
  S.loraMigrationResult = loraLoadResult.result;
  S.loraMigrationBlocked = !loraLoadResult.result.ok;

  /* ==== CIVITAI_CORE_START ====
     純資料層：版本級適配分類與 Strict 排序。不碰 DOM、localStorage、網路。
     devtools/lora_explorer_core_test.mjs 直接擷取這一段做無瀏覽器測試。  */
  const CV_LEVELS = [
    { key: "exact", label: "完全適配" },
    { key: "review", label: "需要確認" },
    { key: "unknown", label: "需要確認（未知基底）" },
    { key: "bad", label: "不建議" }
  ];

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
  /* ==== CIVITAI_CORE_END ==== */


  // 非阻塞提醒：只讀取狀態、不改變 Prompt、不擋生成；同一個狀態只提醒一次。
  const loraReminded = new Set();
  function loraRemindBeforeGenerate() {
    const enabled = loraEnabled(S.loras);
    if (!enabled.length) return;
    let first = "", count = 0;
    enabled.forEach(it => {
      const state = loraReminderState(it, loraUnaddedSuggestionCount(it));
      if (state === "none") return;
      const key = it.name.toLowerCase() + "|" + state;
      if (loraReminded.has(key)) return;
      loraReminded.add(key);
      count++;
      if (first) return;
      const name = it.display || loraDisplay(it.name);
      first = state === "autoOff"
        ? `${name} 的觸發詞已加入，但目前不會自動加入 Prompt（到右欄「角色 LoRA → 觸發詞」可開啟）`
        : state === "hasSuggestions"
          ? `${name} 有作者建議的觸發詞尚未加入，到右欄「角色 LoRA → 觸發詞」可挑選`
          : `${name} 還沒設觸發詞；若這個模型不需要，請到右欄按「這個 LoRA 不需要 Trigger Words」`;
    });
    if (first) toast(count > 1 ? `${first}（另有 ${count - 1} 個 LoRA）` : first, "warn", 6500);
  }

  /* ── 觸發詞分類（依 tag_categories／tag_semantics 判定）─────
   * 讓使用者看得到每個觸發詞帶了什麼進來（角色？服裝？髮色？）。
   */
  const TRIGGER_CAT_LABEL = {
    character: "角色", clothing: "服裝", body: "身形", pose: "姿勢", expression: "表情",
    composition: "構圖", background: "背景", style: "風格", adult: "成人", other: "其他"
  };

  // 作者建議詞的分類標示（比 TRIGGER_CAT_LABEL 更完整，用於逐詞勾選清單）
  const LORA_SUG_TAG_LABEL = {
    character: "角色", clothing: "服裝配件", body: "人物設計", pose: "姿勢動作",
    expression: "表情視線", composition: "畫面構圖", background: "背景場景",
    style: "畫風品質", adult: "成人內容", other: "其他"
  };

  function triggerCategory(tag) {
    const t = String(tag || "").trim();
    const cats = window.TagCategories;
    const sem = window.TagSemantics;
    let label = "自訂詞";
    let id = "other";
    if (cats && typeof cats.of === "function") {
      const known = typeof cats.has === "function" ? cats.has(t) : true;
      if (known) {
        id = String(cats.of(t) || "other");
        label = TRIGGER_CAT_LABEL[id] || "其他";
      }
    }
    let detail = "";
    if (sem && typeof sem.attributeKindOf === "function") {
      const k = sem.attributeKindOf(t);
      if (k && k.label) detail = k.label;
    }
    return { id: id, label: label, detail: detail };
  }

  // 觸發詞分類的短標籤：分類 + 語意屬性（服裝・整套服裝）
  function triggerCategoryTag(tag) {
    const c = triggerCategory(tag);
    return c.detail && c.detail !== c.label ? c.label + "・" + c.detail : c.label;
  }

  function triggerCategorySummary(triggers) {
    const counts = new Map();
    (Array.isArray(triggers) ? triggers : []).forEach(t => {
      const key = triggerCategoryTag(t);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return Array.from(counts.entries()).map(([k, v]) => k + " " + v).join("、");
  }

  /* ── 生成前衝突提示（只提示，不阻擋生成）────────────────────
   * 第一階段只做偵測與說明：不刪標籤、不改提示詞、不擋生成，
   * 使用者自己決定要不要調整。
   * 呈現交給純資料層 window.ConflictNotice：hard 置頂、soft 摺疊成展開區塊、
   * info 收成一行；標籤與來源各只出現一次。
   * 這是一張可摺疊、可關閉的卡片（內容比 toast 長，toast 承載不住）。
   *
   * 一鍵處理（逐顆確認，不做批次全自動）：
   *   - 自選標籤（source=sel）可以真的移除 → Tags.removeTags()（只寫 sel）
   *   - LoRA 觸發詞（source=lora:*）不能移除 → 只做「本次生成不再帶入」
   *     （記憶體抑制表，不改 ui.loras 持久設定）
   *   - 復原資料只留記憶體（重新整理就消失，不新增 localStorage key）
   *   - 寫入一律 fail-closed：失敗不動記憶體，提示「沒有改動」
   */
  const CNF = {
    undo: null,        // ConflictActionCore.undoStack()
    suppress: {},      // { loraName: { normalizedTrigger: true } }（只在記憶體）
    kept: {},          // { sideKey: true }（已保留的那一側）
    active: null,      // { key }（目前展開動作的晶片；key 是穩定指紋，重算後仍指向同一件事）
    note: null,        // { title, lines }（來源說明）
    log: [],           // 最近幾筆處理紀錄
    collapsed: false,  // 使用者按「收合」後維持收起，直到自己按「展開」（重畫不得翻掉）
    softOpen: false,   // soft 摺疊區塊是否展開（重畫不得翻掉）
    dismissed: false   // 使用者按 ✕ 關閉後不再自動跳出
  };
  // 面板最後一次畫出來的 HTML：內容沒變就不重畫，免得捲動位置與摺疊狀態被洗掉
  let cnLastHtml = "";
  // 面板最後一次重算用的衝突清單：晶片的 ci／si 要對應到它
  let cnLastList = [];

  function conflictCore() { return window.ConflictActionCore || null; }

  // 只影響這次組裝：把被抑制的觸發詞從 LoRA 清單拿掉（不改 ui.loras 持久設定）
  function conflictLorasForPrompt(items) {
    const core = conflictCore();
    if (!core || !CNF.suppress || !Object.keys(CNF.suppress).length) return items;
    return core.filterLoras(items, CNF.suppress);
  }

  // 目前提示詞的衝突清單（純記憶體運算，不寫任何資料）
  function conflictListNow() {
    try {
      const sel = window.Tags.snapshot();
      const composed = composeCurrentPrompt(sel);
      return composed.result.conflicts || [];
    } catch (e) { return []; }
  }

  function conflictLog(line) {
    CNF.log.push(String(line || ""));
    if (CNF.log.length > 8) CNF.log.shift();
  }

  // 重畫衝突卡（conflicts 為 null 時用目前的提示詞重算）
  function renderConflictPanel(conflicts) {
    const panel = $("conflictPanel");
    const CN = window.ConflictNotice;
    const core = conflictCore();
    if (!panel || !CN || !core) return;
    const list = Array.isArray(conflicts) ? conflicts : conflictListNow();
    if (!list.length) {
      panel.innerHTML = "";
      panel.hidden = true;
      panel.classList.toggle("cn-collapsed", !!CNF.collapsed);
      cnLastHtml = "";
      cnLastList = [];
      CNF.active = null;
      return;
    }
    cnLastList = list;
    const keptSides = {}, pendingSides = {}, actions = {};
    list.forEach(function (c, ci) {
      const sides = Array.isArray(c.sides) ? c.sides : [];
      const keptHere = sides.some(function (s, si) { return CNF.kept[core.sideKey(c, ci, si)]; });
      sides.forEach(function (s, si) {
        const key = ci + ":" + si;
        if (CNF.kept[core.sideKey(c, ci, si)]) keptSides[key] = true;
        else if (keptHere) pendingSides[key] = true;
        actions[key] = core.sideActions(c, s);
      });
    });
    // 展開中的動作列要用「穩定指紋」找回：重算後衝突順序會變，索引不一定還在原位
    let active = null;
    list.forEach(function (c, ci) {
      (c.sides || []).forEach(function (s, si) {
        if (CNF.active && CNF.active.key === core.sideKey(c, ci, si)) active = { ci: ci, si: si };
      });
    });
    const model = CN.buildModel(list, {
      active: active,
      keptSides: keptSides,
      pendingSides: pendingSides,
      actions: actions,
      undoLabel: CNF.undo && CNF.undo.size() ? "復原上一步" : null,
      log: CNF.log.slice(-3),
      note: CNF.note,
      collapsed: CNF.collapsed,
      softOpen: CNF.softOpen
    });
    const html = CN.renderHTML(model);
    // 內容沒變就不重畫：每次重算都換掉 innerHTML 會讓捲動位置與摺疊狀態跳動（看起來像卡片自己縮放）
    if (cnLastHtml !== html) {
      const oldBody = panel.querySelector(".cn-body");
      const keepScroll = oldBody ? oldBody.scrollTop : 0;
      panel.innerHTML = html;
      cnLastHtml = html;
      const newBody = panel.querySelector(".cn-body");
      if (newBody && keepScroll) newBody.scrollTop = keepScroll;
    }
    panel.hidden = false;
    // 收合狀態由 CNF 決定：重畫不得把使用者按下的收合翻回來
    panel.classList.toggle("cn-collapsed", !!CNF.collapsed);
  }

  // 生成前呈現（沿用既有呼叫點：只提示，不擋生成）
  function showConflictNotice(conflicts) {
    CNF.dismissed = false;
    CNF.note = null;
    renderConflictPanel(conflicts);
  }

  // 選取改變後即時重算（讓使用者在按生成前就能處理衝突）
  let conflictRefreshTimer = null;
  function scheduleConflictRefresh() {
    if (conflictRefreshTimer) clearTimeout(conflictRefreshTimer);
    conflictRefreshTimer = setTimeout(function () {
      conflictRefreshTimer = null;
      if (CNF.dismissed) return;
      if (S && S.running) return;
      renderConflictPanel(null);
    }, 150);
  }

  // 動作：保留這個
  function conflictKeep(conflict, ci, si) {
    const core = conflictCore();
    const side = (conflict.sides || [])[si];
    if (!core || !side) return;
    CNF.kept[core.sideKey(conflict, ci, si)] = true;
    CNF.note = { title: "已保留「" + side.tag + "」",
      lines: ["對面的標籤已標成「待處理」；想改的話，點它再選一個動作。"] };
    conflictLog("保留「" + side.tag + "」");
    renderConflictPanel(null);
  }

  // 動作：查看來源（純資訊，不改任何資料）
  function conflictSource(conflict, si) {
    const core = conflictCore();
    const side = (conflict.sides || [])[si];
    if (!core || !side) return;
    const info = core.sourceInfo(conflict, side);
    CNF.note = { title: info.title, lines: info.lines };
    conflictLog("查看來源：" + side.tag);
    renderConflictPanel(null);
  }

  // 動作：移除自選標籤（只寫 sel；失敗不動記憶體）
  function conflictRemoveSel(tag) {
    const T = window.Tags;
    const before = T.selectionRaw();
    if (!before.ok) { toast("讀不到目前的選取，沒有改動", "warn", 6000); return; }
    const memSel = T.snapshot();
    const r = T.removeTags([tag]);
    if (!r.ok) { toast("瀏覽器儲存無法寫入，沒有改動", "err", 7000); return; }
    if (!r.removed) { toast("「" + tag + "」不在你的選取裡，沒有改動", "warn", 6000); return; }
    CNF.undo.push({ type: "sel", label: "移除「" + tag + "」", raw: before.value, memSel: memSel, after: r.raw });
    CNF.note = null;
    CNF.active = null;
    conflictLog("已移除「" + tag + "」");
    toast("已移除「" + tag + "」；下一次生成會用新的設定", "ok", 5000);
    renderConflictPanel(null);
  }

  // 動作：LoRA 觸發詞「本次生成不再帶入」（只留記憶體，不改 ui.loras）
  function conflictSuppress(side) {
    const core = conflictCore();
    const name = core ? core.loraName(side) : "";
    if (!core || !name) { toast("這個來源不能只本次不帶入，沒有改動", "warn", 6000); return; }
    const prev = core.isSuppressed(CNF.suppress, name, side.tag);
    CNF.suppress = core.setSuppress(CNF.suppress, name, side.tag);
    CNF.undo.push({ type: "lora", label: "本次不帶入「" + side.tag + "」", name: name, tag: side.tag, prev: prev });
    CNF.note = null;
    CNF.active = null;
    conflictLog("本次生成不再帶入「" + side.tag + "」");
    toast("本次生成不再帶入這個觸發詞；之後要到 LoRA 設定才會永久改掉", "ok", 6500);
    renderConflictPanel(null);
  }

  // 動作入口
  function applyConflictAction(actionId, ci, si) {
    const core = conflictCore();
    if (!core) return;
    const list = cnLastList.length ? cnLastList : conflictListNow();
    const conflict = list[ci];
    if (!conflict) return;
    const side = (conflict.sides || [])[si];
    if (!side) return;
    if (actionId === "keep") conflictKeep(conflict, ci, si);
    else if (actionId === "source") conflictSource(conflict, si);
    else if (actionId === "remove") conflictRemoveSel(side.tag);
    else if (actionId === "suppress") conflictSuppress(side);
  }

  // 復原上一步（只在記憶體；失敗不動記憶體）
  function undoConflictAction() {
    const core = conflictCore();
    const T = window.Tags;
    const entry = CNF.undo ? CNF.undo.peek() : null;
    if (!entry) { toast("沒有可復原的動作", "warn", 4000); return; }
    if (entry.type === "sel") {
      const cur = T.selectionRaw();
      if (!cur.ok) { toast("讀不到目前的選取，沒有改動", "err", 6000); return; }
      if (entry.after && cur.value !== entry.after) {
        toast("其他分頁已改過選取，為避免蓋掉你的變更，這次不復原", "warn", 8000);
        return;
      }
      const r = T.restoreSelectionRaw(entry.raw, entry.memSel);
      if (!r.ok) { toast("回復失敗，選取維持原狀", "err", 7000); return; }
    } else if (entry.type === "lora") {
      CNF.suppress = entry.prev
        ? core.setSuppress(CNF.suppress, entry.name, entry.tag)
        : core.clearSuppress(CNF.suppress, entry.name, entry.tag);
    }
    CNF.undo.pop();
    CNF.active = null;
    CNF.note = null;
    conflictLog("已復原：" + entry.label);
    toast("已復原：" + entry.label, "ok", 5000);
    renderConflictPanel(null);
  }

  // 卡片互動（事件委派，只綁一次）
  function bindConflictPanel() {
    const panel = $("conflictPanel");
    if (!panel || panel.dataset.cnBound === "1") return;
    panel.dataset.cnBound = "1";
    // soft 摺疊區塊的展開狀態也要記下來：重畫會重建 <details>，
    // 不記的話使用者展開的區塊會在下次重算時自己縮回去。
    panel.addEventListener("toggle", function (ev) {
      const t = ev.target;
      if (!t || !t.closest) return;
      if (!t.closest("details.cn-details")) return;
      const open = !!t.open;
      // 狀態沒變就不動：重畫後重建的 <details> 也會再發一次 toggle，不能因此反覆重畫
      if (CNF.softOpen === open) return;
      CNF.softOpen = open;
      cnLastHtml = "";   // 下次重畫要依新的展開狀態重建
    }, true);
    panel.addEventListener("click", function (ev) {
      const t = ev.target;
      if (!t || !t.closest) return;
      const chip = t.closest(".cn-chip-act");
      if (chip) {
        const ci = Number(chip.dataset.ci), si = Number(chip.dataset.si);
        const core = conflictCore();
        const c = cnLastList[ci];
        if (!core || !c) return;
        // 用穩定指紋記住是哪一顆晶片：重算後衝突順序變了，動作列也不會跳到別列
        const key = core.sideKey(c, ci, si);
        CNF.active = (CNF.active && CNF.active.key === key) ? null : { key: key };
        CNF.note = null;
        renderConflictPanel(null);
        return;
      }
      const act = t.closest("[data-act]");
      if (act) {
        applyConflictAction(act.dataset.act, Number(act.dataset.ci), Number(act.dataset.si));
        return;
      }
      if (t.closest("[data-cn-undo]")) { undoConflictAction(); return; }
      const toggle = t.closest("[data-cn-toggle]");
      if (toggle) {
        // 收合狀態存在 CNF：重畫（renderConflictPanel）時必須沿用，不能被翻回來
        CNF.collapsed = !CNF.collapsed;
        panel.classList.toggle("cn-collapsed", CNF.collapsed);
        toggle.textContent = CNF.collapsed ? "展開" : "收合";
        toggle.setAttribute("aria-expanded", String(!CNF.collapsed));
        cnLastHtml = "";   // 下次重畫時按鈕文字要跟著狀態走
        return;
      }
      if (t.closest("[data-cn-close]")) {
        CNF.dismissed = true;
        CNF.collapsed = false;
        CNF.softOpen = false;
        CNF.active = null;
        cnLastHtml = "";
        cnLastList = [];
        panel.innerHTML = "";
        panel.classList.toggle("cn-collapsed", !!CNF.collapsed);
        panel.hidden = true;
      }
    });
  }

  async function generate() {
    if (S.running || S.starting) return;

    // 先同步最新持久化狀態（標籤）：若本分頁記憶體是過期的空值，下面會誤觸發「幫我配一組」並覆蓋其他分頁的選擇
    // #pos 不在此同步：snapshotNow() 直接讀 DOM，避免生成前被其他分頁的 ui.extra 覆蓋正在編輯的內容
    if (window.Tags && typeof window.Tags.syncFromStorage === "function") window.Tags.syncFromStorage();

    // 防呆：什麼都沒選就自動配一組，不讓使用者卡住
    if (!window.Tags.hasContent()) {
      const name = surpriseCombo();
      toast(`幫你套用了「${name}」`, "ok");
    }

    // 等 ComfyUI 起床的期間也算忙碌，避免連點送出兩份
    S.starting = true;
    syncGo();
    const comfyOk = await ensureComfy();
    S.starting = false;
    if (!comfyOk) { syncGo(); return; }

    // ① 選了 LoRA 就先確認它還在本機清單中；無效模型不可靜默略過
    if (!(await verifySelectedLoras())) { syncGo(); return; }

    // ①b 非阻塞提醒：不檢驗 Prompt、不擋生成，也不修改任何設定
    loraRemindBeforeGenerate();

    // ② 生成前同步標籤狀態（#pos 由 snapshotNow 直接讀 DOM，不從 storage 覆蓋）
    if (window.Tags && typeof window.Tags.syncFromStorage === "function") window.Tags.syncFromStorage();

    // ③ 取快照（標籤狀態、提示詞、負面、設定、LoRA 一次進）——之後請求與紀錄同源
    const snap = snapshotNow();
    // 生成前把衝突講清楚：只提示，不擋生成，也不刪任何標籤
    showConflictNotice(snap.conflicts);
    const genId = "G" + (++genSeq) + "-" + Date.now().toString(36);
    // 檔名專用 tag：ComfyUI 用「目前目錄最大編號 + 1」產生檔名，刪除最新版後
    // 下一次生成會重用同名檔。每次生成給一個 UUID（只有 hex 與 -，Windows/ComfyUI 都安全），
    // 讓舊圖即使被刪也不會與新圖身份碰撞；與 genId 分開，後者仍供診斷追蹤用。
    let fileTag;
    try { fileTag = crypto.randomUUID(); }
    catch (e) { fileTag = Date.now().toString(36) + "-" + Math.floor(Math.random() * 4294967295).toString(36); }
    logGen("trigger", { genId, fileTag, sel: snap.sel.map(s => s.t) });

    const ckpt = snap.ckpt;
    if (!ckpt) {
      toast("模型還沒載入好，稍等幾秒再按一次", "warn");
      loadCkpts();
      syncGo();
      return;
    }

    const w = snap.w, h = snap.h;
    let seed = snap.seed;
    if (!Number.isFinite(seed) || seed < 0) seed = Math.floor(Math.random() * 4294967295);
    S.seedUsed = seed;

    const o = {
      ckpt, pos: snap.pos, neg: snap.neg,
      w, h, n: snap.n, seed,
      steps: snap.steps, cfg: snap.cfg,
      fileTag,
      loras: snap.loras
    };
    const selSnap = snap.sel;
    const extraSnap = snap.extraRaw;
    const negSnap = snap.neg.trim();

    logGen("snapshot", { genId, posLen: snap.pos.length, negLen: snap.neg.length, posHash: hashStr(snap.pos), seed, steps: snap.steps, cfg: snap.cfg, tags: snap.sel.map(s => s.t), loras: snap.loras.map(l => l.name + "@" + l.strength) });

    S.running = true;
    S.cancelled = false;
    S.promptId = null;
    S.lastError = "";
    S.t0 = Date.now();
    S.queue = 0;
    syncGo();
    showStage("progress");
    setProgress(0, o.steps);
    $("progPct").textContent = "0%";
    $("progStep").textContent = "送出中…";

    try {
      const res = await (await api("/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Request-Id": genId },
        body: JSON.stringify({ prompt: wf(o) })
      })).json();

      const pid = res.prompt_id;
      S.promptId = pid;
      logGen("submit", { genId, promptId: pid || "", posHash: hashStr(o.pos) });

      // 取消發生在「已送出、尚未登記 prompt_id」之間：把剛送出的 job 刪掉，不要讓它自己跑
      if (S.cancelled) {
        try {
          await api("/queue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: [pid] }) });
        } catch (e) { /* 可能已經開始執行 */ }
        try { await api("/interrupt", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); } catch (e) { /* ignore */ }
        return;
      }

      const hist = await waitFor(pid);
      if (!hist || S.cancelled) return;

      const status = hist.status || {};
      if (status.status_str === "error") {
        throw new Error(S.lastError || "ComfyUI 回報錯誤（看 ComfyUI 視窗或 logs）");
      }
      if (o.n > 1) {
        const msgs = status.messages || [];
        const failed = msgs.find(m => m[0] === "execution_error");
        if (failed) throw new Error(failed[1].exception_message || "生成中斷");
      }

      const outs = (hist.outputs && hist.outputs["7"] && hist.outputs["7"].images) || [];
      if (!outs.length) throw new Error("沒有拿到圖片，請再試一次");
      logGen("result", { genId, promptId: pid || "", outs: outs.length, posHash: hashStr(o.pos) });

      const items = outs.map(f => ({
        url: "/comfy/view?filename=" + encodeURIComponent(f.filename) +
             "&subfolder=" + encodeURIComponent(f.subfolder || "") +
             "&type=" + (f.type || "output"),
        filename: f.filename,
        seed, w, h,
        sel: selSnap,
        extra: extraSnap,
        neg: negSnap,
        prompt: o.pos,
        loras: snap.loras,
        at: Date.now()
      }));

      S.results = items;
      S.gallery = [...items, ...S.gallery].slice(0, 24);
      saveJSON("ui.gallery", S.gallery);
      renderResults(items);
      renderHistory();
      showStage("results");
      // 完整歷史：沿用同一個 fileTag UUID 當 generation_id；root 未確認時只寫 pending
      await ingestHistory(items, snap, o, fileTag);
      const secs = Math.round((Date.now() - S.t0) / 1000);
      // 標籤學習與統計：只在拿到 validate 過的輸出後執行（失敗／取消／讀歷史都不會到這裡）
      const splitTok = (raw) => String(raw || "").split(",").map(t => t.trim())
        .map(t => t.replace(/^\((.*)\)$/, "$1").split(":")[0].trim())
        .filter(Boolean);
      try {
        if (window.Tags && typeof window.Tags.learn === "function") {
          window.Tags.learn(splitTok(extraSnap), "general");
          window.Tags.learn((selSnap || []).map(x => x.t), "positive");
          window.Tags.learn(splitTok(negSnap), "negative");
        }
      } catch (e) { /* 學習失敗不影響生成結果 */ }
      // 統計：一次任務一筆（fileTag 是 UUID），多張圖片不重複計；寫入失敗也不影響生圖
      try {
        if (window.Tags && typeof window.Tags.recordGeneration === "function") {
          window.Tags.recordGeneration({
            jobId: fileTag, at: Date.now(),
            pos: splitTok(o.pos), neg: splitTok(o.neg)
          });
        }
      } catch (e) { /* 統計失敗不影響生成結果 */ }

      toast(`完成！${secs} 秒 · ${items.length} 張`, "ok");
    } catch (e) {
      if (!S.cancelled) {
        toast(translateError(e), "err", 6500);
        showStage(S.results.length ? "results" : "empty");
      }
    } finally {
      S.running = false;
      S.promptId = null;
      syncGo();
    }
  }

  async function waitFor(pid) {
    const end = Date.now() + 15 * 60 * 1000;
    while (Date.now() < end) {
      if (S.cancelled) return null;
      try {
        const hs = await (await api("/history/" + pid)).json();
        if (hs[pid]) return hs[pid];
      } catch (e) {
        if (S.cancelled) return null;
        throw e;
      }
      await sleep(700);
    }
    throw new Error("等超過 15 分鐘，先看看 ComfyUI 視窗")
  }

  async function cancel() {
    if (!S.running) return;
    S.cancelled = true;
    const hdr = { "Content-Type": "application/json" };
    try {
      if (S.promptId) await api("/queue", { method: "POST", headers: hdr, body: JSON.stringify({ delete: [S.promptId] }) });
    } catch (e) { /* 可能已經開始跑 */ }
    try { await api("/interrupt", { method: "POST", headers: hdr, body: "{}" }); } catch (e) { /* ignore */ }
    toast("已取消這次生成", "warn");
    showStage(S.results.length ? "results" : "empty");
    S.running = false;
    S.promptId = null;
    syncGo();
  }

  /* ── 結果與歷史 ────────────────────────────────────────── */
  function renderResults(items) {
    const box = $("stageResults");
    box.dataset.n = String(items.length);
    const portrait = items[0] && items[0].h > items[0].w;
    const cols = items.length === 1 ? 1 : (items.length === 4 && portrait ? 4 : 2);
    box.style.setProperty("--cols", cols);
    box.innerHTML = items.map((it, i) =>
      `<figure class="shot" data-i="${i}">
        <img src="${esc(it.url)}" alt="${esc(it.filename)}" loading="lazy">
        <div class="shot-actions">
          <button type="button" data-act="zoom">放大</button>
          <button type="button" data-act="dl">下載</button>
          <button type="button" data-act="seed">同種子</button>
          <button type="button" data-act="prompt"${hasPositiveSnapshot(it) ? "" : " disabled"} title="套用正向提示詞。來源：歷史圖片；寫入目前提示詞。替換正向標籤與補充描述，保留 Negative、LoRA 和生成設定。">正向套用</button>
          <button type="button" data-act="restore"${hasPositiveSnapshot(it) ? "" : " disabled"} title="還原已保存的提示詞狀態。來源：歷史圖片；生成設定保留。">狀態還原</button>
          <button type="button" data-act="del" class="danger">刪除</button>
        </div>
        <figcaption class="shot-meta">${it.w}×${it.h} · 種子 ${it.seed}</figcaption>
      </figure>`
    ).join("");
    // 圖被刪掉時不要留下破圖，先藏起來再讓後台同步
    box.querySelectorAll("img").forEach(img => {
      img.addEventListener("error", () => {
        const card = img.closest(".shot");
        if (card) card.style.visibility = "hidden";
        syncGallery();
      }, { once: true });
    });
    syncDeleteButtons();
  }

  function renderHistory() {
    const box = $("histBar");
    const has = S.hist.length > 0;
    $("history").hidden = !has && !S.histError && !S.histPending.length;
    let html = S.hist.map((it, i) =>
      `<div class="thumb-wrap">
        <button type="button" class="thumb" data-i="${i}" title="${esc(it.filename)}" aria-label="檢視第 ${i + 1} 張">
          <img src="${esc(it.url)}" alt="" loading="lazy">
        </button>
        <button type="button" class="thumb-del" data-del="${i}" title="移除索引（不刪圖片）" aria-label="從歷史移除第 ${i + 1} 張">×</button>
      </div>`).join("");
    if (S.histError) html = `<p class="hist-note">歷史讀取失敗：${esc(S.histError)}。稍後再試或按「重新整理歷史」。</p>` + html;
    if (S.histCursor) html += `<button type="button" class="hist-more" id="histMore">載入更多</button>`;
    if (S.histPending.length) html +=
      `<p class="hist-note">${S.histPending.length} 筆生成紀錄尚未正式存入歷史庫（可在歷史庫重試）；圖片仍在輸出資料夾。</p>`;
    box.innerHTML = html;
    syncDeleteButtons();
    const more = $("histMore");
    if (more) more.onclick = () => loadHistory(false);
    box.querySelectorAll("img").forEach(img => {
      img.addEventListener("error", () => {
        const t = img.closest(".thumb-wrap");
        if (t) t.style.visibility = "hidden";
        loadHistory(true);   // 後端讀圖失敗會標 missing；重新同步把卡片移出一般列表
      }, { once: true });
    });
  }

  /* ── 圖片同步：使用者可能在資料夾直接刪圖 ─────────────────
     開頁 / 回到視窗 / 每 45 秒問一次後台（後台再問 ComfyUI），
     把已刪除的圖默默移掉，舞台、歷史列、燈箱一起更新，
     不留破圖也不跳錯誤。                                      */
  let syncing = false;
  async function syncGallery() {
    if (syncing || !S.gallery.length) return;
    syncing = true;
    try {
      const files = S.gallery.map(it => {
        const q = itemQuery(it);
        return {
          filename: it.filename,
          subfolder: q.get("subfolder") || "",
          type: q.get("type") || "output"
        };
      });
      const r = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files })
      });
      if (!r.ok) return;
      const j = await r.json();
      // 後台說「ComfyUI 沒開」時不要動任何東西，避免誤刪
      if (j.comfy === false) return;
      const gone = new Set((j.missing || []).map(fileKey));
      if (!gone.size) return;

      const keep = S.gallery.filter(it => !gone.has(fileKey(it)));
      const alive = new Set(keep.map(it => it.url));
      S.gallery = keep;
      saveJSON("ui.gallery", S.gallery);

      // 舞台：還在的就重畫；目前看的那批全沒了，就退回最新一批，真的沒圖才回空狀態
      S.results = S.results.filter(it => alive.has(it.url));
      if (!S.running) {
        if (!S.results.length && S.gallery.length) {
          const lastAt = S.gallery[0].at;
          S.results = S.gallery.filter(g => g.at === lastAt);
        }
        if (S.results.length) renderResults(S.results);
        else showStage("empty");
      }
      renderHistory();

      // 燈箱：正在看的那張若被刪，跳到還存在的；都沒有就關掉
      if (!$("lightbox").hidden) {
        const lb = S.lbList.filter(it => alive.has(it.url));
        if (!lb.length) closeLightbox();
        else {
          S.lbList = lb;
          S.lbIndex = Math.min(S.lbIndex, lb.length - 1);
          paintLightbox();
        }
      }
    } catch (e) {
      /* 後台靜默：後端沒開或連線失敗時什麼都不做 */
    } finally {
      syncing = false;
    }
  }

  /* ── 完整歷史：SQLite API 分頁與一次性遷移 ─────────────────── */

  async function loadHistory(reset) {
    if (S.histLoading) return;
    if (reset) { S.hist = []; S.histCursor = null; S.histError = ""; }
    S.histLoading = true;
    try {
      const qs = new URLSearchParams({ limit: "30" });
      if (S.histCursor) qs.set("cursor", S.histCursor);
      const j = await historyApi("/api/history?" + qs.toString());
      const h = j.history || {};
      const seen = new Set(S.hist.map(x => x.image_id));
      (h.items || []).forEach(it => { if (!seen.has(it.image_id)) S.hist.push(it); });
      S.histCursor = h.nextCursor || null;
      S.histError = "";
    } catch (e) {
      S.histError = e.message || String(e);
    } finally {
      S.histLoading = false;
      renderHistory();
    }
  }

  /* ==== HISTORY_LIVE_REFRESH_START ====
     生成完成、ingest 成功後，讓「最近」條與歷史庫立刻出現新圖，不必重新整理頁面。
     做法：取回最新一頁（後端以 created_at DESC 排序），把尚未出現的項目補到最前面。
     - 不重置 S.hist、不動分頁 cursor：使用者已載入的舊頁不會被清掉；
     - 以 image_id 去重：重複呼叫或與背景載入撞期都不會產生重複項目；
     - 補進來的項目來自後端 API，帶完整 sel／loras，燈箱的還原與分類替換照常可用。 */
  function mergeHistoryItems(current, incoming) {
    const base = Array.isArray(current) ? current : [];
    const seen = new Set(base.map(x => x && x.image_id));
    const fresh = [];
    (Array.isArray(incoming) ? incoming : []).forEach(it => {
      if (!it || !it.image_id || seen.has(it.image_id)) return;
      seen.add(it.image_id);
      fresh.push(it);
    });
    return fresh.concat(base);
  }

  function renderHistoryModalCards() {
    // 歷史庫視窗正好開著時，生成完成也要立刻看到新圖。
    // 視窗沒開（或其他視窗）時什麼都不做。
    if (!S.histModalOpen) return;
    const body = $("modalBody");
    const box = body && body.querySelector(".hist-cards");
    // 搜尋模式只顯示搜尋結果；一般模式顯示既有歷史列表。兩者互不干擾。
    const searching = !!S.histModalQuery;
    const list = searching ? (S.histModalItems || []) : S.hist;
    const more = $("histModalMore");
    if (more) {
      const cursor = searching ? S.histModalCursor : S.histCursor;
      more.hidden = !cursor;
    }
    const status = body && body.querySelector(".hist-search-status");
    if (status) {
      if (S.histModalLoading) {
        status.textContent = searching ? "搜尋中…" : "讀取中…";
        status.classList.remove("is-error");
      } else if (searching && S.histModalError) {
        status.textContent = "搜尋失敗：" + S.histModalError;
        status.classList.add("is-error");
      } else if (searching) {
        status.textContent = `關鍵字「${S.histModalQuery}」找到 ${list.length} 筆`;
        status.classList.remove("is-error");
      } else {
        status.textContent = "";
        status.classList.remove("is-error");
      }
    }
    if (!box) return;
    if (S.histModalLoading) {
      box.innerHTML = `<p class="meta">${searching ? "搜尋中…" : "讀取中…"}</p>`;
      return;
    }
    if (searching && S.histModalError) {
      box.innerHTML = `<p class="hist-note">搜尋失敗：${esc(S.histModalError)}。請稍後再試，或按「清除」回到全部紀錄。</p>`;
      return;
    }
    if (!list.length) {
      box.innerHTML = searching
        ? `<p class="meta">找不到符合「${esc(S.histModalQuery)}」的圖片。換個關鍵字，或按「清除」回到全部紀錄。</p>`
        : `<p class="meta">還沒有歷史圖片。</p>`;
      return;
    }
    const cards = list.map((it, i) =>
      `<div class="hist-card" data-i="${i}">
        <img src="${esc(it.url)}" alt="" loading="lazy">
        <span class="hist-card-meta">${esc(it.filename)} · ${it.w || "?"}×${it.h || "?"}</span>
      </div>`).join("");
    box.innerHTML = cards;
    box.querySelectorAll(".hist-card").forEach(card => {
      card.onclick = () => {
        const idx = +card.dataset.i;
        // 燈箱必須開啟「這一張」：搜尋結果用搜尋清單，一般列表用一般歷史。
        const target = searching ? (S.histModalItems || []) : S.hist;
        if (!target[idx]) return;
        closeModal();
        openLightbox(target, idx);
      };
    });
  }

  async function refreshHistoryTop() {
    // 已有一次刷新在進行時先記住要求，等前一次結束後補跑，不丟失這張新圖。
    if (S.histRefreshing) { S.histNeedReload = true; return; }
    S.histRefreshing = true;
    try {
      const j = await historyApi("/api/history?limit=30");
      const items = (j.history && j.history.items) || [];
      S.hist = mergeHistoryItems(S.hist, items);
      S.histError = "";
    } catch (e) {
      // 取不到新清單時保留原本看得到的歷史，不可因為重新整理失敗而清空。
      S.histError = S.histError || (e.message || String(e));
    } finally {
      S.histRefreshing = false;
      renderHistory();
      renderHistoryModalCards();
      if (S.histNeedReload) { S.histNeedReload = false; refreshHistoryTop(); }
    }
  }
  /* ==== HISTORY_LIVE_REFRESH_END ==== */

  /* ==== HISTORY_SEARCH_START ====
     完整歷史庫的關鍵字搜尋。
     - 查詢送到後端 /api/history?q=，直接查完整 SQLite，不是過濾前端已載入的 30 筆；
     - 搜尋結果放在獨立狀態（S.histModal*），完全不碰 S.hist，
       因此不會影響主畫面的「最近」圖片列、一般歷史列表與既有分頁 cursor；
     - 一般歷史模式沿用既有的 S.hist／S.histCursor 與分頁流程；
     - 查詢改變時 cursor 一律重設，載入更多沿用目前關鍵字與 cursor。 */
  const HISTORY_SEARCH_MAX = 200;   // 與後端既有契約一致

  function histSearchQuery(raw) {
    return String(raw == null ? "" : raw).trim().slice(0, HISTORY_SEARCH_MAX);
  }

  // 歷史庫視窗目前要顯示的清單與下一頁 cursor：搜尋中用搜尋狀態，否則用一般歷史。
  function histModalList() {
    return S.histModalQuery ? (S.histModalItems || []) : S.hist;
  }
  function histModalNextCursor() {
    return S.histModalQuery ? S.histModalCursor : S.histCursor;
  }

  async function runHistorySearch(raw) {
    const q = histSearchQuery(raw);
    const seq = (S.histModalSeq || 0) + 1;
    S.histModalSeq = seq;
    S.histModalError = "";
    // 空白關鍵字＝一般歷史列表，不送出查詢。
    if (!q) {
      S.histModalQuery = "";
      S.histModalItems = [];
      S.histModalCursor = null;
      S.histModalLoading = false;
      renderHistoryModalCards();
      return;
    }
    S.histModalQuery = q;
    S.histModalLoading = true;
    renderHistoryModalCards();
    try {
      const qs = new URLSearchParams({ limit: "30", q: q });
      const j = await historyApi("/api/history?" + qs.toString());
      if (S.histModalSeq !== seq) return;   // 已有更新的查詢，丟棄這次結果
      const h = j.history || {};
      S.histModalItems = h.items || [];
      S.histModalCursor = h.nextCursor || null;
    } catch (e) {
      if (S.histModalSeq !== seq) return;
      S.histModalError = e.message || String(e);
      S.histModalItems = [];
      S.histModalCursor = null;
    } finally {
      if (S.histModalSeq === seq) {
        S.histModalLoading = false;
        renderHistoryModalCards();
      }
    }
  }

  function clearHistorySearch() {
    // 取消進行中的查詢，避免舊結果晚到又把搜尋結果灌回來。
    S.histModalSeq = (S.histModalSeq || 0) + 1;
    S.histModalQuery = "";
    S.histModalItems = [];
    S.histModalCursor = null;
    S.histModalError = "";
    S.histModalLoading = false;
    const input = $("histSearchInput");
    if (input) input.value = "";
    renderHistoryModalCards();
  }

  async function loadHistoryModalMore() {
    if (S.histModalLoading) return;
    // 一般歷史模式：沿用既有的分頁流程。
    if (!S.histModalQuery) {
      await loadHistory(false);
      renderHistoryModalCards();
      return;
    }
    // 搜尋模式：沿用目前關鍵字與 cursor 取下一頁，結果只進搜尋清單。
    const q = S.histModalQuery;
    const seq = (S.histModalSeq || 0) + 1;
    S.histModalSeq = seq;
    S.histModalLoading = true;
    renderHistoryModalCards();
    try {
      const qs = new URLSearchParams({ limit: "30", q: q });
      if (S.histModalCursor) qs.set("cursor", S.histModalCursor);
      const j = await historyApi("/api/history?" + qs.toString());
      if (S.histModalSeq !== seq) return;
      const h = j.history || {};
      const seen = new Set((S.histModalItems || []).map(x => x.image_id));
      (h.items || []).forEach(it => { if (!seen.has(it.image_id)) S.histModalItems.push(it); });
      S.histModalCursor = h.nextCursor || null;
    } catch (e) {
      if (S.histModalSeq !== seq) return;
      S.histModalError = e.message || String(e);
    } finally {
      if (S.histModalSeq === seq) {
        S.histModalLoading = false;
        renderHistoryModalCards();
      }
    }
  }
  /* ==== HISTORY_SEARCH_END ==== */

  async function refreshHistoryStatus() {
    try { S.histStatus = await historyApi("/api/history/status"); }
    catch (e) { S.histStatus = { error: e.message || String(e) }; }
  }

  async function historyBootstrap() {
    await refreshHistoryStatus();
    await loadHistoryRoots();   // bootstrap 也建立候選；不自動授權、不自動掃描
    const st = S.histStatus || {};
    // 舊 ui.gallery 一次性遷移：以 SQLite 內的 marker 為準；成功才標記，失敗保留舊資料可重試
    S.histMigrateDone = !!(st.migration && st.migration.status === "done");
    if (!S.histMigrateDone && S.gallery.length) {
      try {
        const out = await historyWrite("/api/history/migrate", { items: S.gallery });
        const m = out.migration || {};
        S.histMigrateDone = true;
        saveJSON("ui.historyMigration", {
          status: "done", at: Date.now(), migrated: m.migrated || 0, pending: m.pending || 0
        });
        if (m.pending) toast(`另有 ${m.pending} 筆舊紀錄等確認輸出資料夾後才會入庫`, "warn", 7000);
        await refreshHistoryStatus();
      } catch (e) {
        S.histError = "舊歷史遷移失敗，可到歷史庫重試：" + (e.message || e);
      }
    }
    await loadHistory(true);
    if ((S.histStatus && S.histStatus.pending && S.histStatus.pending.pending || 0) > 0) {
      toast("有生成紀錄尚未正式存入歷史庫，請到歷史庫確認輸出資料夾或重試。", "warn", 7000);
    }
  }

  function pendingPush(payload, why) {
    const rec = { generation_id: payload.generation_id, at: Date.now(), why, payload };
    const r = hpPush(S.histPending, rec, HISTORY_PENDING_CAP);
    S.histPending = r.items;
    saveJSON("ui.historyPending", S.histPending);
    const w = hpWarn(r.dropped);
    toast(w || (`這筆尚未正式存入歷史庫（${why}），可到歷史庫重試。`), "warn", w ? 9000 : 6500);
    renderHistory();
  }

  async function ingestHistory(items, snap, o, genId) {
    const payload = {
      generation_id: genId,
      at: Date.now(),
      images: items.map(f => {
        const q = itemQuery(f);
        return {
          filename: f.filename,
          subfolder: q.get("subfolder") || "",
          type: q.get("type") || "output"
        };
      }),
      prompt: o.pos, neg: o.neg, extra: snap.extraRaw, sel: snap.sel,
      prompt_model: snap.promptModel,
      seed: o.seed, steps: o.steps, cfg: o.cfg, ckpt: o.ckpt,
      // 尺寸欄位名與 SQLite 的 generation.width/height 一致（舊 payload 的 w/h 由後端相容）
      width: o.w, height: o.h, batch_size: o.n,
      sampler: "dpmpp_2m", scheduler: "karras"
    };
    // loras_present：缺欄位 0；[] 是明確清空（1 且空陣列），兩者不可混為一談
    if (Object.prototype.hasOwnProperty.call(snap, "loras") && Array.isArray(snap.loras)) {
      payload.loras = snap.loras;
    }
    try {
      const j = await historyWrite("/api/history/ingest", payload);
      if (j.status === "indexed") {
        (j.image_ids || []).forEach((id, i) => {
          if (items[i]) { items[i].image_id = id; items[i].url = "/api/history/image/" + id; }
        });
        renderResults(items);
        await refreshHistoryStatus();
        // 新圖立刻進「最近」條與歷史庫，不必重新整理頁面
        await refreshHistoryTop();
      } else if (j.status === "pending_root") {
        pendingPush(payload, "尚未確認輸出資料夾");
      } else {
        pendingPush(payload, "資料庫尚未入庫");
      }
    } catch (e) {
      pendingPush(payload, "無法連到歷史資料庫");
    }
  }

  /* ── HISTORY_RETRY_START ─────────────────────────────────
     先把前端暫存逐筆以原 payload／原 generation_id 重新送入 ingest；
     只有 indexed（正式入庫）或 pending_root（後端已持久化到 SQLite pending_ingest）
     才可移除前端副本。任何失敗／無法確認都保留，且絕不顯示為已保存。 */
  async function retryHistoryPending() {
    let frontSaved = 0;
    let frontKept = 0;
    const remaining = [];
    for (const rec of S.histPending) {
      const payload = rec && rec.payload;
      if (!payload || !rec.generation_id ||
          payload.generation_id !== rec.generation_id) {
        remaining.push(rec);
        frontKept++;
        continue;
      }
      try {
        const ing = await historyWrite("/api/history/ingest", payload);
        if (ing.status === "indexed" || ing.status === "pending_root") {
          // indexed = 已入庫；pending_root = DB 已持久化，後續交給 DB retry
          frontSaved++;
        } else {
          remaining.push(rec);
          frontKept++;
        }
      } catch (e) {
        remaining.push(rec);
        frontKept++;
      }
    }
    S.histPending = remaining;
    saveJSON("ui.historyPending", S.histPending);   // 失敗的仍寫回，不清空

    try {
      const j = await historyWrite("/api/history/retry", {});
      const r = j.retry || {};
      const indexed = new Set((r.items || []).filter(x => x.status === "indexed")
        .map(x => x.generation_id));
      // DB retry 明確 indexed 的前端副本也可移除；其餘保留
      if (indexed.size) {
        S.histPending = S.histPending.filter(x => !indexed.has(x.generation_id));
        saveJSON("ui.historyPending", S.histPending);
      }
      await refreshHistoryStatus();
      await loadHistory(true);
      toast(`重試完成：前端 ${frontSaved} 筆已交由 SQLite、保留 ${S.histPending.length} 筆；`
        + `資料庫入庫 ${r.indexed || 0} 筆，仍待處理 ${(r.still_pending || 0) + (r.failed || 0)} 筆。`,
        (S.histPending.length || r.failed) ? "warn" : "ok", 7000);
    } catch (e) {
      // DB retry 失敗：前端暫存仍保留在 localStorage，不清空
      toast("資料庫重試失敗：" + (e.message || e) + "；前端暫存仍保留。", "err", 7000);
    }
    openHistoryModal();
  }
  /* ── HISTORY_RETRY_END ─────────────────────────────────── */

  async function rescanHistory() {
    try {
      const j = await historyWrite("/api/history/rescan", { batch: 200, parseMetadata: true });
      const r = j.rescan || {};
      await refreshHistoryStatus();
      await loadHistory(true);
      toast(`重新整理完成：新增 ${r.added || 0}、更新 ${r.updated || 0}、解析 ${r.parsed || 0} 筆。`, "ok");
      openHistoryModal();
    } catch (e) {
      toast("重新整理失敗：" + (e.message || e), "err", 6000);
    }
  }

  async function confirmHistoryRoot(rootId) {
    try {
      await historyWrite("/api/history/roots/confirm", { root_id: rootId });
      await refreshHistoryStatus();
      await retryHistoryPending();
      toast("已確認為歷史圖片來源，開始補入先前待處理的紀錄。", "ok");
    } catch (e) {
      toast("確認失敗：" + (e.message || e), "err", 6000);
    }
  }

  /* ── HISTORY_ROOTS_START ─────────────────────────────────
     開啟歷史庫時主動向後端取得候選來源，再刷新 status 後才渲染；
     GET /api/history/roots 只建立候選，不會自動授權或掃描未確認 root。 */
  async function loadHistoryRoots() {
    try {
      const j = await historyApi("/api/history/roots");
      S.histRoots = Array.isArray(j.roots) ? j.roots : [];
      S.histRootError = "";
      await refreshHistoryStatus();
    } catch (e) {
      S.histRootError = e.message || String(e);
    }
    return S.histRoots;
  }
  /* ── HISTORY_ROOTS_END ─────────────────────────────────── */

  async function openHistoryModal() {
    await loadHistoryRoots();
    const st = S.histStatus || {};
    const roots = S.histRoots.length ? S.histRoots : (st.roots || []);
    const pend = st.pending || {};
    // 卡片交給 renderHistoryModalCards() 產生：生成完成後視窗開著也能立刻看到新圖
    const rootRows = roots.length ? roots.map(r =>
      `<div class="hist-root">
        <span class="hist-root-path">${esc(r.path)}</span>
        <span class="hist-root-state">${r.authorized && r.confirmed_at
          ? "已確認 · " + new Date(r.confirmed_at).toLocaleString()
          : "候選（尚未確認）"}</span>
        ${r.authorized && r.confirmed_at ? "" : `<button type="button" class="btn btn-soft" data-root="${esc(r.root_id)}">確認為來源</button>`}
      </div>`).join("") : `<p class="meta">尚無來源資料夾候選。請在右欄設定輸出資料夾，或於下方新增。</p>`;
    S.histModalOpen = true;
    openModal("完整歷史庫", `
      <p class="meta">目前 ${st.counts ? st.counts.images || 0 : 0} 筆索引；尚未正式保存 ${pend.pending || 0} 筆，失敗 ${pend.failed || 0} 筆。</p>
      <div class="hist-tools">
        <button type="button" class="btn btn-soft" id="histRescan">重新整理歷史</button>
        <button type="button" class="btn btn-soft" id="histRetry">重試未保存紀錄</button>
        <button type="button" class="btn btn-soft" id="histRefresh">更新狀態</button>
      </div>
      <h3>歷史圖片來源（需你確認）</h3>
      <p class="meta">Simple UI 的輸出設定與啟動參數都只是候選；外部已運行的 ComfyUI 一律要你確認實際來源資料夾。</p>
      ${S.histRootError ? `<p class="hist-note">讀取候選來源失敗：${esc(S.histRootError)}。仍可於下方手動新增。</p>` : ""}
      <div class="hist-roots">${rootRows}</div>
      <div class="hist-add-root">
        <input id="histRootInput" type="text" placeholder="新增來源資料夾完整路徑" autocomplete="off" spellcheck="false">
        <button type="button" class="btn btn-soft" id="histAddRoot">加入候選</button>
      </div>
      <h3>全部紀錄</h3>
      <div class="hist-search">
        <input id="histSearchInput" type="search" maxlength="${HISTORY_SEARCH_MAX}" placeholder="搜尋檔名或提示詞（含補充描述）" value="${esc(S.histModalQuery || "")}" autocomplete="off" spellcheck="false">
        <button type="button" class="btn btn-soft" id="histSearchBtn">搜尋</button>
        <button type="button" class="btn btn-soft" id="histSearchClear">清除</button>
      </div>
      <p class="hist-search-status" id="histSearchStatus" role="status" aria-live="polite"></p>
      <div class="hist-cards"></div>
      <button type="button" class="btn btn-soft" id="histModalMore" hidden>載入更多</button>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>關閉</button>
      </div>`);
    $("histRescan").onclick = () => { closeModal(); rescanHistory(); };
    $("histRetry").onclick = () => { closeModal(); retryHistoryPending(); };
    $("histRefresh").onclick = async () => {
      await refreshHistoryStatus(); await loadHistory(true); openHistoryModal();
    };
    const add = async () => {
      const path = $("histRootInput").value.trim();
      if (!path) { toast("請輸入資料夾路徑", "warn"); return; }
      try {
        await historyWrite("/api/history/roots", { path, source_type: "user_added" });
        await refreshHistoryStatus(); openHistoryModal();
      } catch (e) { toast("加入失敗：" + (e.message || e), "err", 6000); }
    };
    $("histAddRoot").onclick = add;
    $("histRootInput").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); add(); } };
    $("modalBody").querySelectorAll("[data-root]").forEach(b => {
      b.onclick = () => { closeModal(); confirmHistoryRoot(b.dataset.root); };
    });
    const more = $("histModalMore");
    if (more) more.onclick = () => { loadHistoryModalMore(); };
    // 搜尋：Enter 或按鈕都送出；空白關鍵字等同一般列表；清除按鈕回到全部紀錄。
    const sInput = $("histSearchInput");
    if (sInput) {
      sInput.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); runHistorySearch(sInput.value); }
      });
      sInput.addEventListener("input", () => {
        if (sInput.value.length > HISTORY_SEARCH_MAX) {
          sInput.value = sInput.value.slice(0, HISTORY_SEARCH_MAX);
        }
      });
    }
    const sBtn = $("histSearchBtn");
    if (sBtn) sBtn.onclick = () => { runHistorySearch(sInput ? sInput.value : ""); };
    const sClear = $("histSearchClear");
    if (sClear) sClear.onclick = () => { clearHistorySearch(); };
    renderHistoryModalCards();
    // 開啟時取最新資料：一般模式重載第一頁，搜尋模式重查目前關鍵字，
    // 不沿用上一次殘留的畫面狀態。
    if (S.histModalQuery) await runHistorySearch(S.histModalQuery);
    else await loadHistory(true);
    renderHistoryModalCards();
  }

  function itemByIndex(i) { return S.hist[i]; }

  /* ── 大圖 ──────────────────────────────────────────────── */
  function openLightbox(list, index) {
    S.lbList = list;
    S.lbIndex = index;
    openDialog($("lightbox"), closeLightbox, $("lightbox"));
    paintLightbox();
  }

  function paintLightbox() {
    const it = S.lbList[S.lbIndex];
    if (!it) return closeLightbox();
    $("lbImg").src = it.url;
    $("lbImg").alt = it.filename;
    $("lbCount").textContent = `${S.lbIndex + 1} / ${S.lbList.length}`;
    $("lbMeta").textContent = `${it.w}×${it.h} · 種子 ${it.seed} · ${it.filename}`;
    const many = S.lbList.length > 1;
    $("lbPrev").hidden = !many;
    $("lbNext").hidden = !many;
    const positiveReady = hasPositiveSnapshot(it);
    $("lbPrompt").disabled = !positiveReady;
    $("lbPrompt").title = positiveReady ? "來源：這張歷史圖片；寫入目前提示詞的正向標籤與補充描述。Negative、LoRA 和生成設定保留。" : "這筆舊紀錄缺少完整提示詞資料，無法安全套用。";
    $("lbRestore").disabled = !positiveReady;
    $("lbRestore").title = positiveReady ? "來源：這張歷史圖片；確認後還原已保存的提示詞狀態。尺寸、步數、CFG、Seed 和模型保留。" : "這筆舊紀錄缺少完整提示詞資料，無法安全還原。";
    const caData = caHistoryData(it);
    $("lbApply").disabled = caData.source === "unavailable";
    // 素材增量：同樣要求這張圖有可用的標籤資料（推定資料可用但需逐項確認）
    $("lbCompose").disabled = cpSourceKind(it) === "unavailable";
    $("lbCompose").title = cpSourceKind(it) === "unavailable"
      ? "這筆紀錄缺少可用標籤資料，不能作為素材來源。"
      : "從這張歷史圖片挑素材，逐次加入目前提示詞。只會新增，不會移除你已選的標籤。";
    $("lbApply").textContent = caData.source === "reconstructed" ? "分類替換（推定）" : "分類替換";
    $("lbApply").title = caData.source === "reconstructed"
      ? "推定分類資料：由歷史正向 Prompt 切分而來，請逐項確認後再套用。"
      : caData.source === "original"
        ? "基底：歷史圖片；替換來源：目前提示詞；寫入目標：目前提示詞。已選分類替換，未選分類保留歷史內容。"
        : "這筆舊紀錄缺少標籤資料，無法安全分類替換。";
    const swKind = cpSourceKind(it);
    const swBtn = $("lbSwap");
    if (swBtn) {
      swBtn.disabled = swKind === "unavailable";
      swBtn.textContent = swKind === "reconstructed" ? "智慧換角（推定）" : "智慧換角";
      swBtn.title = swKind === "unavailable"
        ? "這筆紀錄缺少可用標籤資料，不能智慧換角。"
        : swKind === "reconstructed"
          ? "標籤是從圖片重新推測的，不是原始 Prompt；只提供預覽，需你逐項確認。"
          : "只換角色特徵；服裝、動作、背景與補充描述預設保留，確認後才寫入。";
    }
  }

  function lbStep(d) {
    if (S.lbList.length < 2) return;
    S.lbIndex = (S.lbIndex + d + S.lbList.length) % S.lbList.length;
    paintLightbox();
  }

  function closeLightbox() {
    closeDialog($("lightbox"));
    $("lbImg").src = "";
  }

  async function reverseLightboxImage() {
    if (RV.running) { toast("正在分析圖片，請完成後再試。", "warn"); return; }
    const it = S.lbList[S.lbIndex];
    if (!it || !it.url) return;
    let imageUrl;
    try {
      imageUrl = new URL(it.url, location.href);
      if (imageUrl.origin !== location.origin) throw new Error("外部圖片無法直接讀取");
    } catch (e) {
      toast("無法讀取這張圖片，請先下載後從反推視窗選取。", "warn", 5000);
      return;
    }
    closeLightbox();
    openReverse();
    $("revError").hidden = true;
    $("revRun").disabled = true;
    $("revStatus").textContent = "正在載入這張圖片…";
    try {
      const response = await fetch(imageUrl.href, { credentials: "same-origin" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const contentLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > 20 * 1024 * 1024)
        throw new Error("圖片超過 20 MB");
      const blob = await response.blob();
      if (blob.size > 20 * 1024 * 1024) throw new Error("圖片超過 20 MB");
      const filename = String(it.filename || "history-image").split(/[\\/]/).pop();
      rvPick(new File([blob], filename, { type: blob.type || "application/octet-stream" }));
    } catch (e) {
      rvError("讀取圖片失敗。請先下載後，從這個視窗選取圖片再試。");
      $("revStatus").textContent = "尚未載入圖片。";
    }
  }

  function download(it) {
    const a = document.createElement("a");
    a.href = it.url;
    a.download = it.filename || "image.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function reuseSeed(it) {
    $("seed").value = String(it.seed);
    S.settings.seed = it.seed;
    saveJSON("ui.settings", S.settings);
    updateAdvSummary();
    toast(`已套用種子 ${it.seed}，按生成就能重現`, "ok");
  }

  function buildReusePlan(it) {
    const item = it && typeof it === "object" ? it : {};
    const positiveReady = hasPositiveSnapshot(item);
    const positive = buildPositiveReusePlan(item);
    const hasLoras = Array.isArray(item.loras);
    const loraList = hasLoras ? item.loras.map(l => {
      const prev = loraItem(l && l.name);
      return {
        name: l && l.name, display: l && l.display, strength: l && l.strength,
        triggers: l && (l.personalTriggers || l.triggers), autoTrigger: l && l.autoTrigger, enabled: true,
        noTriggerNeeded: l && l.noTriggerNeeded,
        authorSuggestions: prev ? prev.authorSuggestions : null
      };
    }) : null;
    return {
      source: item,
      positiveReady,
      positiveError: positiveReady ? "" : "這筆舊紀錄缺少完整提示詞資料，無法安全套用。",
      positive,
      sel: positive ? positive.sel : null,
      extra: positive ? positive.extra : null,
      // Full restore is explicit: an existing empty neg clears, while an absent legacy field is preserved.
      negAction: Object.prototype.hasOwnProperty.call(item, "neg") && typeof item.neg === "string" ? "replace" : "keep",
      neg: typeof item.neg === "string" ? item.neg : "",
      loraAction: hasLoras ? "replace" : "keep",
      loraList,
      // 以歷史為底，但保留目前沒被歷史提到的 LoRA 條目與它們的作者建議詞
      loraMerged: hasLoras ? loraMergeHistoryLoras(loraList, S.loras) : null,
      summary: hasLoras
        ? (loraList.length ? `會替換目前 LoRA（${loraList.length} 個）。` : "會清空目前 LoRA（這筆歷史保存的角色清單為空）。")
        : "這筆歷史沒有 LoRA 欄位，目前 LoRA 保留。"
    };
  }

  // 歷史還原「以歷史取代」：以歷史為底，但保留目前沒被歷史提到的 LoRA
  // 條目與它們的作者建議觸發詞（不讓目前的設定憑空消失）。
  function loraMergeHistoryLoras(historyItems, currentItems) {
    const hist = Array.isArray(historyItems) ? historyItems : [];
    const cur = Array.isArray(currentItems) ? currentItems : [];
    const key = n => String(n || "").toLowerCase();
    const histKeys = new Set(hist.map(l => key(l && l.name)));
    const out = hist.map(l => Object.assign({}, l));
    const kept = [];
    cur.forEach(it => {
      if (!it || !it.name) return;
      if (histKeys.has(key(it.name))) return;   // 歷史有提到 → 以歷史為準
      out.push(Object.assign({}, it));           // 歷史沒提到 → 保留目前這筆
      kept.push(it.name);
    });
    return { items: out, kept: kept };
  }

  function buildPositiveReusePlan(item) {
    if (!hasPositiveSnapshot(item)) return null;
    const sel = JSON.parse(JSON.stringify(item.sel));
    const currentSel = window.Tags && typeof window.Tags.snapshot === "function"
      ? JSON.parse(JSON.stringify(window.Tags.snapshot())) : [];
    const key = e => String(e && e.t || "").toLowerCase().trim().replace(/[_\s]+/g, " ");
    const targetKeys = new Set(sel.map(key)), currentKeys = new Set(currentSel.map(key));
    const currentByKey = new Map();
    currentSel.forEach(e => { if (!currentByKey.has(key(e))) currentByKey.set(key(e), e); });
    const retained = [], weightChanges = [];
    sel.forEach(e => {
      const current = currentByKey.get(key(e));
      if (!current) return;
      const from = positiveTagWeight(current), to = positiveTagWeight(e);
      if (from === to) retained.push(e);
      else weightChanges.push({ t: e.t, from, to });
    });
    return {
      sel, extra: item.extra, currentSel,
      currentExtra: $("pos") ? String($("pos").value || "") : "",
      added: sel.filter(e => !currentKeys.has(key(e))),
      removed: currentSel.filter(e => !targetKeys.has(key(e))),
      retained, weightChanges
    };
  }

  // Match caWeight(): stored tag weights must be finite and positive; otherwise they mean 1.
  function positiveTagWeight(entry) {
    const weight = Number(entry && entry.w);
    return Number.isFinite(weight) && weight > 0 ? weight : 1;
  }

  function positiveWeightLabel(weight) { return positiveTagWeight({ w: weight }).toFixed(1); }

  function reuseDiffList(entries, empty) {
    return entries.length ? `<ul>${entries.map(e => {
      const weight = positiveTagWeight(e);
      return `<li>${esc(e.t)}${Number.isFinite(weight) && Math.abs(weight - 1) > 1e-9 ? ` × ${weight.toFixed(1)}` : ""}</li>`;
    }).join("")}</ul>` : `<p class="meta">${empty}</p>`;
  }

  function positiveLabels(entries) {
    return entries.map(e => {
      const weight = positiveTagWeight(e);
      return `${e.t}${Math.abs(weight - 1) > 1e-9 ? ` (${weight.toFixed(1)})` : ""}`;
    }).join(", ");
  }

  function positiveReusePreview(plan) {
    if (!plan) return '<p role="alert">缺少完整的正向提示詞資料，目前內容不會變更。</p>';
    return `<section class="prompt-diff" aria-label="正向提示詞差異預覽">
      <div><h3>目前 Positive</h3><pre>${esc(positiveLabels(plan.currentSel) + (plan.currentExtra ? (plan.currentSel.length ? ", " : "") + plan.currentExtra : "") || "（空的）")}</pre></div>
      <div><h3>套用後 Positive</h3><pre>${esc(positiveLabels(plan.sel) + (plan.extra ? (plan.sel.length ? ", " : "") + plan.extra : "") || "（空的）")}</pre></div>
      <div class="prompt-diff-cols">
        <section><h3>新增</h3>${reuseDiffList(plan.added, "沒有新增標籤")}</section>
        <section><h3>移除</h3>${reuseDiffList(plan.removed, "沒有移除標籤")}</section>
        <section><h3>保留</h3>${reuseDiffList(plan.retained, "沒有相同標籤")}</section>
        <section><h3>權重變更</h3>${plan.weightChanges.length
          ? `<ul>${plan.weightChanges.map(change => `<li>${esc(change.t)}：${positiveWeightLabel(change.from)} → ${positiveWeightLabel(change.to)}</li>`).join("")}</ul>`
          : '<p class="meta">沒有權重變更</p>'}</section>
      </div>
      <div><h3>補充描述</h3><p><b>目前：</b>${esc(plan.currentExtra || "（空的）")}</p><p><b>套用後：</b>${esc(plan.extra || "（空的）")}</p></div>
    </section>`;
  }

  /* ── 狀態還原視窗：可調整內容 ────────────────────────────────
     套用動作固定在視窗下緣（sticky），不論內容多長都看得到、隨時能按。
     可調整：勾選要還原的歷史正向標籤、Negative 模式、LoRA 模式、補充描述模式。
     預設狀態（全部勾選、Negative／LoRA 依欄位存在與否）與原本「全有或全無」完全一致。 */
  let RU = null;          // 目前視窗狀態
  let ruBound = false;    // modalBody 事件只綁一次

  function reuseKey(e) {
    return String(e && e.t || "").toLowerCase().trim().replace(/[_\s]+/g, " ");
  }

  // 預設狀態：全部標籤勾選；Negative／LoRA 依紀錄欄位是否存在決定（等同舊行為）。
  function reuseStateOf(plan) {
    const hist = plan.positive ? plan.positive.sel : [];
    const checked = new Set();
    hist.forEach((e, i) => checked.add(i));
    return {
      checked: checked,
      negMode: plan.negAction === "replace" ? (plan.neg ? "replace" : "clear") : "keep",
      loraMode: plan.loraAction === "replace"
        ? ((plan.loraList && plan.loraList.length) ? "replace" : "clear")
        : "keep",
      extraMode: "replace"
    };
  }

  // 套用後的選取：
  //   全部勾選 → 完全還原（整組換成歷史標籤，與原本「全有或全無」相同）。
  //   部分勾選 → 只把勾選的歷史標籤帶入目前提示詞；其餘保留目前內容。
  function reuseResultSel(plan, st) {
    const hist = plan.positive ? plan.positive.sel : [];
    const allChecked = hist.every((e, i) => st.checked.has(i));
    if (allChecked) return hist.slice();
    const cur = (window.Tags && typeof window.Tags.snapshot === "function")
      ? window.Tags.snapshot()
      : (plan.positive ? plan.positive.currentSel : []);
    const out = cur.map(e => ({ t: e.t, w: e.w }));
    const idx = {};
    out.forEach((e, i) => { const k = reuseKey(e); if (!(k in idx)) idx[k] = i; });
    hist.forEach((e, i) => {
      if (!st.checked.has(i)) return;
      const k = reuseKey(e);
      const j = idx[k];
      if (j === undefined) { idx[k] = out.length; out.push({ t: e.t, w: e.w }); }
      else out[j] = { t: e.t, w: e.w };
    });
    return out;
  }
  // 套用後各部分的結果（keep 表示不動目前值）。
  function reuseApply(plan, st) {
    return {
      sel: reuseResultSel(plan, st),
      negMode: st.negMode,
      negText: st.negMode === "keep" ? null : (st.negMode === "clear" ? "" : (plan.neg || "")),
      loraMode: st.loraMode,
      // replace：以歷史為底，但保留目前沒被歷史提到的 LoRA 條目與作者建議詞
      loraList: st.loraMode === "keep" ? null
        : (st.loraMode === "clear" ? []
          : ((plan.loraMerged && plan.loraMerged.items) || plan.loraList || [])),
      loraKept: st.loraMode === "replace" && plan.loraMerged ? plan.loraMerged.kept : [],
      extraMode: st.extraMode,
      extra: st.extraMode === "keep" ? null : (st.extraMode === "clear" ? "" : (plan.extra || ""))
    };
  }

  function commitReuse(plan, st) {
    if (!plan || !plan.positiveReady) {
      toast("這筆舊紀錄缺少完整提示詞資料，無法安全套用", "warn");
      return false;
    }
    const state = st || reuseStateOf(plan);
    // 明確清空 LoRA 是不可逆的破壞性動作 → 一定先問一次
    if (state.loraMode === "clear") {
      // 真實瀏覽器一定有 confirm；非瀏覽器測試環境沒有時直接略過這次確認
      if (typeof window !== "undefined" && typeof window.confirm === "function") {
        const ok = window.confirm(
          "確定要清空目前的 LoRA 設定嗎？\n\n" +
          "會一併移除所有 LoRA 的權重、我的觸發詞與作者建議觸發詞。\n" +
          "（按取消就不會動到任何東西。）");
        if (!ok) { toast("沒有清空任何東西。", "ok", 2500); return false; }
      }
    }
    const r = reuseApply(plan, state);
    let nextLoras = null;
    if (r.loraMode !== "keep") {
      nextLoras = loraParseItems({ v: 2, items: r.loraList });
      const saved = window.LoraMigration.saveState(localStorage, { items: nextLoras }, loraSerialize);
      S.loraMigrationResult = saved;
      if (!saved.ok) { toast(saved.message, "err", 6500); return false; }
    }
    try { window.Tags.restore(r.sel); }
    catch (e) { toast("套用失敗，目前提示詞沒有變更", "err"); return false; }
    if (r.extraMode !== "keep") {
      $("pos").value = r.extra;
      try { localStorage.setItem("ui.extra", r.extra); } catch (e) { /* ignore */ }
    }
    if (r.negMode !== "keep") { $("neg").value = r.negText; persistSettings(); }
    if (r.loraMode !== "keep") {
      S.loras = nextLoras;
      S.loraCiv = {};
      if (LORA.active && !loraItem(LORA.active)) { LORA.active = null; LORA.editing = -1; }
      renderLoraSelected(); renderLoraPick(); renderLoraTriggers();
      renderLoraBackupNotice();
    }
    updateWarn();
    toast("已還原這張圖保存的提示詞狀態；生成設定保留", "ok");
    return true;
  }

  function reuseNegLabel(mode) {
    return mode === "keep" ? "保留目前內容" : mode === "clear" ? "將清空" : "取代";
  }

  function reuseLoraLabel(mode, plan) {
    if (mode === "keep") return "保留目前內容";
    if (mode === "clear") return "將清空";
    return (plan.loraList && plan.loraList.length) ? "取代" : "將清空";
  }

  function reuseExtraLabel(mode) {
    return mode === "keep" ? "保留目前內容" : mode === "clear" ? "將清空" : "取代";
  }

  function reuseSummaryText(plan, st) {
    const total = plan.positive ? plan.positive.sel.length : 0;
    const loraCount = (plan.loraList && plan.loraList.length) || 0;
    const negBit = st.negMode === "keep" ? "目前 Negative 保留"
      : st.negMode === "replace" ? "會以歷史 Negative 取代" : "會清空目前 Negative";
    const keptCount = (st.loraMode === "replace" && plan.loraMerged) ? plan.loraMerged.kept.length : 0;
    const loraBit = st.loraMode === "keep" ? "目前 LoRA 保留"
      : st.loraMode === "replace"
        ? ("會替換目前 LoRA（" + loraCount + " 個）"
          + (keptCount ? "；會保留 " + keptCount + " 個目前不在歷史裡的 LoRA 設定（含作者建議詞）" : ""))
        : "會清空目前 LoRA（包含作者建議觸發詞，套用前會再問一次）";
    const extraBit = st.extraMode === "keep" ? "補充描述保留目前"
      : st.extraMode === "replace" ? "補充描述以歷史文字取代" : "會清空補充描述";
    return "將還原 " + st.checked.size + " / " + total + " 個歷史正向標籤 · "
      + negBit + " · " + loraBit + " · " + extraBit;
  }

  function reuseTagRow(e, i, st) {
    const w = positiveTagWeight(e);
    const zh = (window.Tags && typeof window.Tags.tagZh === "function") ? window.Tags.tagZh(e.t) : "";
    return '<label class="ru-tag"><input type="checkbox" data-ru-tag="' + i + '"'
      + (st.checked.has(i) ? " checked" : "") + "><span class=\"ru-tag-t\">"
      + esc(e.t) + (Math.abs(w - 1) > 1e-9 ? ' <i>×' + w.toFixed(1) + "</i>" : "")
      + (zh ? '<span class="ru-tag-zh">' + esc(zh) + "</span>" : "") + "</span></label>";
  }

  function reuseModeRadios(group, current, options, allowReplace) {
    return options.map(o => {
      const dis = (o[0] === "replace" && !allowReplace) ? " disabled" : "";
      return '<label class="ru-mode"><input type="radio" name="ru' + group + '" data-ru-mode="' + group
        + '" value="' + o[0] + '"' + (current === o[0] ? " checked" : "") + dis + "> " + esc(o[1]) + "</label>";
    }).join(" ");
  }

  function reusePreviewHtml(plan, st) {
    const r = reuseApply(plan, st);
    const curPos = ($("pos") && $("pos").value) || "";
    const curNeg = ($("neg") && $("neg").value) || "";
    const curLoras = (S.loras || []).map(l => esc(l.display || l.name) + " × " + Number(l.strength || 0).toFixed(2)).join("、");
    const nowTags = (window.Tags && typeof window.Tags.snapshot === "function")
      ? window.Tags.snapshot().map(e => e.t) : [];
    const tags = r.sel.map(e => {
      const w = positiveTagWeight(e);
      return e.t + (Math.abs(w - 1) > 1e-9 ? " (" + w.toFixed(1) + ")" : "");
    });
    const extraText = r.extraMode === "keep" ? curPos : (r.extra || "");
    if (extraText) tags.push(extraText);
    const posText = tags.join(", ") || "（空的）";
    const negText = r.negMode === "keep" ? curNeg : (r.negText || "");
    const loraText = r.loraMode === "keep" ? curLoras
      : (r.loraList && r.loraList.length
        ? r.loraList.map(l => esc(l.display || l.name) + " × " + Number(l.strength || 0).toFixed(2)).join("、")
        : "（清空）");
    return "<h3>目前 Positive</h3><pre>" + esc(nowTags.join(", ") || "（空的）") + "</pre>"
      + "<h3>套用後 Positive</h3><pre>" + esc(posText) + "</pre>"
      + "<h3>套用後 Negative</h3><pre>" + esc(negText || "（空的）") + "</pre>"
      + "<h3>套用後 LoRA</h3><pre>" + esc(loraText || "（空的）") + "</pre>";
  }

  function reuseHtml(plan, st) {
    const ready = plan.positiveReady;
    const hist = plan.positive ? plan.positive.sel : [];
    const total = hist.length;
    const curNeg = ($("neg") && $("neg").value) || "";
    const curPos = ($("pos") && $("pos").value) || "";
    const curLoras = (S.loras || []).map(l => esc(l.display || l.name) + " × " + Number(l.strength || 0).toFixed(2)).join("、");
    const histLoras = (plan.loraList || []).map((l, i) => esc(l.display || l.name) + " × " + Number(l.strength || 0).toFixed(2) + "（第 " + (i + 1) + " 個）").join("、");
    const out = [];
    out.push('<div class="ru-scroll">');
    out.push('<p class="meta">來源：這張歷史圖片。寫入目標：目前提示詞。</p>');
    out.push('<div class="ru-summary" id="ruSummary">' + esc(reuseSummaryText(plan, st)) + "</div>");
    if (!ready) out.push('<p role="alert" class="ru-warn">' + esc(plan.positiveError) + "目前內容不會變更。</p>");
    out.push('<section class="ru-sec" aria-label="正向標籤勾選">');
    out.push('<details class="ru-details" open><summary>要還原的正向標籤（<span id="ruTagCount">' + st.checked.size + " / " + total + "</span>）</summary>");
    out.push('<div class="ru-tools"><button type="button" class="btn btn-soft btn-sm" data-ru-all>全選</button>'
      + '<button type="button" class="btn btn-soft btn-sm" data-ru-none>全不選</button>'
      + '<span class="meta">全部勾選＝整組還原（與原本相同）；只勾一部分＝只帶入勾選的標籤，其餘保留目前提示詞。</span></div>');
    out.push('<div class="ru-tags">' + hist.map((e, i) => reuseTagRow(e, i, st)).join("") + "</div>");
    out.push("</details></section>");
    out.push('<section class="ru-sec prompt-diff" aria-label="Negative 還原差異">');
    out.push('<h3 id="ruNegLabel">Negative · ' + esc(reuseNegLabel(st.negMode)) + "</h3>");
    out.push('<div class="ru-modes">' + reuseModeRadios("neg", st.negMode,
      [["keep", "保留目前"], ["replace", "以歷史取代"], ["clear", "清空"]], plan.negAction === "replace") + "</div>");
    out.push('<details class="ru-details"><summary>Negative 完整文字</summary><div class="ru-full">'
      + "<p><b>目前：</b></p><pre>" + esc(curNeg || "（空的）") + "</pre>"
      + "<p><b>歷史：</b></p><pre>" + esc(plan.negAction === "replace" ? (plan.neg || "（歷史 Negative 是空的）") : "（這筆紀錄沒有 Negative 欄位）") + "</pre></div></details>");
    out.push("</section>");
    out.push('<section class="ru-sec prompt-diff" aria-label="LoRA 還原差異">');
    out.push('<h3 id="ruLoraLabel">LoRA · ' + esc(reuseLoraLabel(st.loraMode, plan)) + "</h3>");
    out.push('<div class="ru-modes">' + reuseModeRadios("lora", st.loraMode,
      [["keep", "保留目前"], ["replace", "以歷史取代"], ["clear", "清空"]], plan.loraAction === "replace") + "</div>");
    out.push('<details class="ru-details"><summary>LoRA 完整清單</summary><div class="ru-full">'
      + "<p><b>目前：</b></p><p>" + (curLoras || "（空的）") + "</p>"
      + "<p><b>歷史：</b></p><p>" + (histLoras || "（這筆紀錄沒有 LoRA 欄位）") + "</p></div></details>");
    out.push("</section>");
    out.push('<section class="ru-sec" aria-label="補充描述模式">');
    out.push('<h3 id="ruExtraLabel">補充描述 · ' + esc(reuseExtraLabel(st.extraMode)) + "</h3>");
    out.push('<div class="ru-modes">' + reuseModeRadios("extra", st.extraMode,
      [["keep", "保留目前"], ["replace", "以歷史取代"], ["clear", "清空"]], true) + "</div>");
    out.push('<details class="ru-details"><summary>補充描述完整文字</summary><div class="ru-full">'
      + "<p><b>目前：</b></p><pre>" + esc(curPos || "（空的）") + "</pre>"
      + "<p><b>歷史：</b></p><pre>" + esc((plan.extra || "") || "（空的）") + "</pre></div></details>");
    out.push("</section>");
    out.push('<section class="ru-sec prompt-diff" id="ruPreview" aria-label="套用後預覽">' + reusePreviewHtml(plan, st) + "</section>");
    out.push('<p class="meta">尺寸、步數、CFG、Seed、模型及其他生成設定都保留目前值。</p>');
    out.push("</div>");   // ru-scroll 結束
    out.push('<div class="modal-foot ru-foot"><button type="button" class="btn btn-ghost" data-close>取消</button>'
      + '<button type="button" class="btn btn-primary" data-reuse="confirm"' + (ready ? "" : " disabled")
      + ">還原已保存的提示詞狀態</button></div>");
    return out.join("");
  }

  function reuseUpdate() {
    if (!RU) return;
    const body = $("modalBody");
    if (!body || !body.querySelector) return;
    const plan = RU.plan, st = RU.state;
    const sum = body.querySelector("#ruSummary");
    if (sum) sum.textContent = reuseSummaryText(plan, st);
    const cnt = body.querySelector("#ruTagCount");
    if (cnt) cnt.textContent = st.checked.size + " / " + (plan.positive ? plan.positive.sel.length : 0);
    const nl = body.querySelector("#ruNegLabel");
    if (nl) nl.textContent = "Negative · " + reuseNegLabel(st.negMode);
    const ll = body.querySelector("#ruLoraLabel");
    if (ll) ll.textContent = "LoRA · " + reuseLoraLabel(st.loraMode, plan);
    const el = body.querySelector("#ruExtraLabel");
    if (el) el.textContent = "補充描述 · " + reuseExtraLabel(st.extraMode);
    const pv = body.querySelector("#ruPreview");
    if (pv) pv.innerHTML = reusePreviewHtml(plan, st);
  }

  function reuseOnChange(e) {
    if (!RU) return;
    const t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.ruTag !== undefined) {
      const i = Number(t.dataset.ruTag);
      if (t.checked) RU.state.checked.add(i); else RU.state.checked.delete(i);
      reuseUpdate();
      return;
    }
    const g = t.dataset.ruMode;
    if (!g) return;
    if (g === "neg") RU.state.negMode = t.value;
    else if (g === "lora") RU.state.loraMode = t.value;
    else if (g === "extra") RU.state.extraMode = t.value;
    reuseUpdate();
  }

  function reuseOnClick(e) {
    if (!RU) return;
    const t = e.target;
    if (!t || !t.closest) return;
    const all = t.closest("[data-ru-all]");
    const none = t.closest("[data-ru-none]");
    if (!all && !none) return;
    const total = RU.plan.positive ? RU.plan.positive.sel.length : 0;
    const next = new Set();
    if (all) for (let i = 0; i < total; i++) next.add(i);
    RU.state.checked = next;
    const body = $("modalBody");
    if (body && body.querySelectorAll) {
      body.querySelectorAll("[data-ru-tag]").forEach(cb => {
        cb.checked = next.has(Number(cb.dataset.ruTag));
      });
    }
    reuseUpdate();
  }

  function reuseBind() {
    const body = $("modalBody");
    if (!body) return;
    if (!ruBound && typeof body.addEventListener === "function") {
      ruBound = true;
      body.addEventListener("change", reuseOnChange);
      body.addEventListener("click", reuseOnClick);
    }
    const confirm = body.querySelector('[data-reuse="confirm"]');
    if (confirm) confirm.onclick = () => { if (RU && commitReuse(RU.plan, RU.state)) closeModal(); };
  }

  function reusePrompt(it) {
    const plan = buildReusePlan(it);
    RU = { plan: plan, state: reuseStateOf(plan) };
    openModal("還原已保存的提示詞狀態", reuseHtml(plan, RU.state));
    const mb = $("modalBody");
    if (mb && mb.classList) mb.classList.add("ru-modal");
    reuseBind();
    reuseUpdate();
  }

  function reuseTextPrompt(it) {
    const item = it && typeof it === "object" ? it : {};
    const plan = buildPositiveReusePlan(item);
    if (!plan) {
      toast("這筆舊紀錄缺少完整提示詞資料，無法安全套用", "warn");
      return false;
    }
    openModal("套用正向提示詞", `<p>來源：這張歷史圖片。寫入目標：目前提示詞。</p>
      <p>將這張歷史圖片的正向標籤與補充描述套用到目前提示詞；目前 Negative、LoRA 與生成設定不會改變。</p>
      ${positiveReusePreview(plan)}
      <div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>取消</button>
      <button type="button" class="btn btn-primary" data-positive-reuse="confirm">套用正向提示詞</button></div>`);
    const confirm = $("modalBody").querySelector('[data-positive-reuse="confirm"]');
    confirm.onclick = () => {
      try { window.Tags.restore(plan.sel); }
      catch (e) { toast("套用失敗，目前提示詞沒有變更", "err"); return; }
      $("pos").value = plan.extra;
      try { localStorage.setItem("ui.extra", plan.extra); } catch (e) { /* ignore */ }
      updateWarn();
      closeModal();
      toast("已套用歷史圖片的正向提示詞；目前 Negative、LoRA 與生成設定保留", "ok");
    };
    return true;
  }

  function hasPositiveSnapshot(item) {
    return !!item && typeof item === "object" &&
      Object.prototype.hasOwnProperty.call(item, "sel") && Array.isArray(item.sel) &&
      item.sel.every(entry => entry && typeof entry === "object" && typeof entry.t === "string") &&
      Object.prototype.hasOwnProperty.call(item, "extra") && typeof item.extra === "string";
  }

  /* ==== CATEGORY_APPLY_PLANNER_START ====
     純資料層：不碰 DOM、不碰 localStorage、不呼叫 Tags.restore。
     devtools/category_apply_test.mjs 會擷取這一段做無瀏覽器測試。  */
  const CA_CATS = ["character", "clothing", "body", "pose", "expression",
    "composition", "background", "style", "adult", "other"];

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
  /* ==== CATEGORY_APPLY_PLANNER_END ==== */

  /* ── 分類套用：UI 狀態與渲染（預覽階段完全不碰正式狀態）── */
  const CA = { it: null, source: "original", historySel: [], cats: new Set(), checked: new Set(), candidates: [], overrides: new Map(), extraMode: "keep", role: false, presetKey: "" };
  const CA_QUICK = [
    ["role", "只換角色", ["character"], true],
    ["clothing", "只換服裝", ["clothing"], false],
    ["body", "只換人物設計", ["body"], false],
    ["pose", "只換姿勢", ["pose"], false],
    ["expression", "只換表情", ["expression"], false],
    ["composition", "只換構圖", ["composition"], false],
    ["background", "只換背景", ["background"], false],
    ["style", "只換畫風", ["style"], false]
  ];
  function caCatName(c) {
    const names = window.TagCategories && window.TagCategories.categories;
    return (names && names[c]) || c;
  }
  function caCurrentPlan() {
    return caPlanApply(CA.historySel, window.Tags.snapshot(), CA.checked, CA.candidates,
      { reconstructed: CA.source === "reconstructed" });
  }
  function caExtraPreviewValue(current) {
    return CA.extraMode === "keep" ? current : CA.extraText;
  }
  function caRebuild() {
    CA.candidates = caBuildCandidates(CA.historySel, window.Tags.snapshot(), CA.cats,
      { role: CA.role, reconstructed: CA.source === "reconstructed" });
    // 手動勾選只是覆寫；分類或模式改變時，其餘項目一律用新的預設值。
    CA.checked = new Set(CA.candidates
      .filter(c => (CA.overrides.has(c.id) ? CA.overrides.get(c.id) : c.checked))
      .map(c => c.id));
  }
  function caOpen(it) {
    const TC = window.TagCategories;
    if (!TC || typeof TC.has !== "function" || typeof TC.of !== "function" || !TC.categories) {
      toast("分類資料沒有載入，請重新整理頁面再試；也可以用「還原已保存的提示詞狀態」。", "warn", 6000);
      return;
    }
    const historyData = caHistoryData(it);
    if (historyData.source === "unavailable") {
      toast("這筆舊紀錄缺少完整標籤資料，無法安全分類替換", "warn");
      return;
    }
    CA.it = it;
    CA.source = historyData.source;
    CA.historySel = historyData.sel;
    CA.cats = new Set(); CA.checked = new Set(); CA.candidates = []; CA.overrides = new Map();
    CA.extraMode = "keep"; CA.role = false; CA.presetKey = "";
    openModal("按分類替換提示詞", "");
    caRender();
    const first = $("modalBody").querySelector('[data-ca="preset"]');
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }
  function caRender() {
    const body = $("modalBody");
    if (!body || !CA.it) return;
    const sc = body.scrollTop;
    const recon = CA.source === "reconstructed";
    const hist = Array.isArray(CA.historySel) ? CA.historySel : [];
    const cur = window.Tags.snapshot();
    const plan = caCurrentPlan();
    const unknownTokens = recon ? hist.filter(e => caInfo(e).cat === "unknown") : [];
    // 候選不分是否被勾選都要顯示，否則使用者無法手動選取跨分類項目。
    const removeCandidates = CA.candidates.filter(c => c.side === "history");
    const addCandidates = CA.candidates.filter(c => c.side === "current");
    const countsH = {}, countsC = {};
    hist.forEach(e => { const i = caInfo(e); countsH[i.cat] = (countsH[i.cat] || 0) + 1; });
    cur.forEach(e => { const i = caInfo(e); countsC[i.cat] = (countsC[i.cat] || 0) + 1; });
    const chip = c => {
      // 即時勾選狀態只有一個來源：CA.checked。c.checked 只是建立時的預設值。
      const checked = CA.checked.has(c.id);
      const zh = window.Tags.tagZh(c.t);
      const wc = plan.stats.weightChanges.find(x => x.t === c.t);
      const weight = (c.w === 1 ? "" : " (" + c.w.toFixed(1) + ")") +
        (wc ? " <i>" + wc.from.toFixed(1) + "→" + wc.to.toFixed(1) + "</i>" : "");
      const ambiguous = c.group === "generic" || c.group === "name-possible" ||
        c.group === "other" || c.group === "unknown" || c.group.indexOf("cross-") === 0;
      const label = (ambiguous ? "⚠ " : "") + (zh ? zh + " · " + c.t : c.t) + weight;
      return '<button type="button" class="rev-tag' + (checked ? " on" : "") +
        (window.Tags.isAdult(c.t) ? " adult" : "") + '" data-ca="item" data-id="' + esc(c.id) +
        '" aria-pressed="' + checked + '" title="' + esc(c.note || c.t) + '">' + esc(label) + "</button>";
    };
    const quickHtml = CA_QUICK.map(q =>
      '<button type="button" class="btn btn-soft btn-sm rev-mode-btn' +
      (CA.presetKey === q[0] ? " on" : "") + '" data-ca="preset" data-preset="' + q[0] + '">' +
      esc(q[1]) + "</button>").join("");
    const catHtml = CA_CATS.map(c => {
      const note = c === "other" ? "（含未分類，需逐項確認）" : "";
      return '<button type="button" class="rev-cat' + (CA.cats.has(c) ? " on" : "") +
        '" data-ca="cat" data-cat="' + c + '" aria-pressed="' + CA.cats.has(c) + '">' +
        esc(caCatName(c) + note) + "<b>圖 " + (countsH[c] || 0) + " / 現在 " + (countsC[c] || 0) + "</b></button>";
    }).join("");
    const curPos = ($("pos") && $("pos").value) || "";
    const histExtra = CA.it.extra || "";
    const extraRadios = [
      ["keep", "補充描述：保留目前內容（不讀歷史文字）"],
      ["replace", "補充描述：以歷史圖片文字取代目前內容"],
      ["merge", "補充描述：目前內容＋歷史圖片文字（去重合併）"]
    ]
      .map(o => '<label><input type="radio" name="caExtra" data-ca="extra" data-mode="' + o[0] + '"' +
        (CA.extraMode === o[0] ? " checked" : "") +
        (o[0] !== "keep" && !(Object.prototype.hasOwnProperty.call(CA.it, "extra") && typeof CA.it.extra === "string") ? " disabled" : "") +
        "> " + esc(o[1]) + "</label>").join(" ");
    const extraText = CA.extraMode === "keep" ? "" :
      '<textarea id="caExtraText" class="prompt-box" rows="4" aria-label="補充描述結果">' + esc(CA.extraText) + "</textarea>";
    // 可套用與否必須同時考慮標籤與補充描述；caCommit() 早已允許只改補充描述。
    const hasTagChanges = !!(plan.stats.removeCount || plan.stats.addCount);
    const hasExtraChange = CA.extraMode !== "keep";
    const canApply = hasTagChanges || hasExtraChange;
    const hint = canApply ? "" : '<p class="meta">目前沒有可替換的項目。請先選分類，或勾選下面的候選標籤。</p>';
    const blockedHint = (plan.stats.blockedCurrentMissing && plan.stats.blockedCurrentMissing.length)
      ? '<p class="ca-recon-warning" role="alert">目前提示詞沒有可帶入的該分類內容（' +
        esc(plan.stats.blockedCurrentMissing.map(caCatName).join("、")) + '）；這些歷史分類不會被移除。</p>'
      : "";
    const reconWarning = recon
      ? '<p class="ca-recon-warning" role="alert"><b>推定資料</b>：' + esc(CA_RECON_WARNING) +
        ' 推定資料不能完整還原歷史提示詞。</p>'
      : "";
    const footLabel = hasTagChanges
      ? "套用（移除 " + plan.stats.removeCount + " · 加入 " + plan.stats.addCount + "）"
      : (hasExtraChange ? "套用補充描述" : "套用（移除 0 · 加入 0）");
    body.innerHTML = reconWarning +
      '<p class="meta">以這張歷史圖片為基底。替換來源：目前提示詞；寫入目標：目前提示詞。已選分類會用目前同分類內容取代歷史內容；未選分類保留歷史內容。</p>' +
      "<h3>快速替換（先預覽，確認後才會套用）</h3>" +
      '<div class="rev-modes">' + quickHtml + "</div>" +
      "<h3>選擇要替換的分類（可多選）</h3>" +
      '<div class="rev-cats">' + catHtml + "</div>" +
      '<div class="rev-grid">' +
        '<div class="rev-left"><div class="rev-group-head"><h3>歷史圖片中將被替換的標籤</h3><b id="caRemoveCount">' +
        plan.stats.removeCount + "</b></div>" +
        '<div id="caRemoveList" class="rev-tags">' + (removeCandidates.length ? removeCandidates.map(chip).join("") : '<span class="rev-empty">尚無</span>') + "</div>" +
        '<p class="meta">這些標籤原本屬於歷史圖片，套用後會由目前提示詞中相同分類的標籤取代。</p></div>' +
        '<div class="rev-right"><div class="rev-group-head"><h3>將從目前提示詞帶入的標籤</h3><b id="caAddCount">' +
        plan.stats.addCount + "</b></div>" +
        '<div id="caAddList" class="rev-tags">' + (addCandidates.length ? addCandidates.map(chip).join("") : '<span class="rev-empty">尚無</span>') + "</div>" +
        '<p class="meta">這些標籤會從目前提示詞帶入，取代歷史圖片中選取分類的內容。⚠ 表示需要你確認；角色專屬服裝與表情不會自動帶入。</p></div>' +
      "</div>" +
      (recon && unknownTokens.length
        ? '<section class="ca-unknown"><h3>未判定、將原樣保留（' + unknownTokens.length + '）</h3>' +
          '<pre>' + esc(unknownTokens.map(e => e.t).join(", ")) + '</pre>' +
          '<p class="meta">這些文字不在分類表，不能安全替換；套用後仍會保留在原本順序中。</p></section>'
        : "") +
      blockedHint +
      '<section class="prompt-diff ca-final" aria-label="分類套用後 Positive"><h3>套用後 Positive（標籤與補充描述）</h3>' +
        '<p class="meta">歷史內容是基底；勾選分類採用目前內容，其他歷史標籤保留。</p>' +
        '<pre id="caFinalTags">' + esc(plan.nextSel.map(e => e.t + (Number(e.w) !== 1 ? " (" + Number(e.w).toFixed(1) + ")" : "")).join(", ") || "（沒有標籤）") + '</pre>' +
        '<p><b>補充描述結果：</b></p><pre id="caFinalExtra">' + esc(caExtraPreviewValue(curPos) || "（空的）") + '</pre>' +
      '</section>' +
      "<h3>補充描述（與上方標籤分類替換分開）</h3>" +
      (!(Object.prototype.hasOwnProperty.call(CA.it, "extra") && typeof CA.it.extra === "string") ? '<p class="meta">歷史紀錄缺少補充描述；保留目前內容，無法安全替換或合併歷史文字。</p>' : "") +
      '<div class="rev-rating">' + extraRadios + "</div>" +
      '<p class="meta">目前提示詞：' + esc(curPos || "（空的）") + "</p>" +
      '<p class="meta">歷史圖片：' + esc(histExtra || "（空的）") + "</p>" +
      extraText +
      hint +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-close>取消</button>' +
        (recon ? "" : '<button type="button" class="btn btn-soft" data-ca="full">還原已保存的提示詞狀態…</button>') +
        '<button type="button" class="btn btn-primary" id="caApply" data-ca="apply"' +
        (canApply ? "" : " disabled") + ">" + esc(footLabel) + "</button>" +
      "</div>";
    body.scrollTop = sc;
  }
  function caOnClick(e) {
    const b = e.target.closest("[data-ca]");
    if (!b) return;
    const kind = b.dataset.ca;
    if (kind === "preset") {
      const p = CA_QUICK.find(x => x[0] === b.dataset.preset);
      if (!p) return;
      CA.presetKey = p[0]; CA.role = p[3]; CA.cats = new Set(p[2]); CA.overrides = new Map();
      caRebuild(); caRender();
    } else if (kind === "cat") {
      const c = b.dataset.cat;
      if (CA.cats.has(c)) CA.cats.delete(c); else CA.cats.add(c);
      // 角色模式的有效狀態跟著 character 分類走，不留下孤立的 CA.role。
      if (!CA.cats.has("character")) CA.role = false;
      CA.presetKey = "";
      caRebuild(); caRender();
    } else if (kind === "item") {
      const id = b.dataset.id;
      const next = !CA.checked.has(id);
      CA.overrides.set(id, next);
      if (next) CA.checked.add(id); else CA.checked.delete(id);
      caRender();
    } else if (kind === "full") {
      const it = CA.it;
      closeModal(); closeLightbox();
      if (it) reusePrompt(it);
    } else if (kind === "apply") {
      caCommit();
    }
  }
  function caOnChange(e) {
    const b = e.target;
    if (!b || b.dataset.ca !== "extra") return;
    if (b.dataset.mode !== "keep" && !(CA.it && Object.prototype.hasOwnProperty.call(CA.it, "extra") && typeof CA.it.extra === "string")) {
      toast("歷史紀錄缺少補充描述，無法安全替換或合併", "warn");
      return;
    }
    CA.extraMode = b.dataset.mode;
    // 文字框預填「確定後會寫入的內容」，使用者改了就以改過的為準。
    CA.extraText = caExtraResult(CA.extraMode, ($("pos") && $("pos").value) || "", CA.it.extra || "");
    caRender();
  }
  function caOnInput(e) {
    if (e.target && e.target.id === "caExtraText") {
      CA.extraText = e.target.value;
      const finalExtra = $("modalBody").querySelector("#caFinalExtra");
      if (finalExtra) finalExtra.textContent = CA.extraText || "（空的）";
    }
  }
  function caCommit() {
    if (!CA.it) return;
    if (caHistoryData(CA.it).source !== CA.source) {
      toast("來源資料已變更，請重新預覽後再套用", "warn");
      closeModal(); closeLightbox();
      return;
    }
    const plan = caCurrentPlan();
    const changed = !!(plan.stats.removeCount || plan.stats.addCount);
    if (!changed && CA.extraMode === "keep") { toast("沒有可套用的變更", "warn"); return; }
    // 只有標籤真的變動時才提交，避免只改補充描述時連排序模式也被改掉。
    if (changed) window.Tags.restore(plan.nextSel);   // 單次提交
    if (CA.extraMode !== "keep") {
      $("pos").value = CA.extraText;
      try { localStorage.setItem("ui.extra", CA.extraText); } catch (e) { /* 無痕模式 */ }
      updateWarn();
    }
    closeModal();
    closeLightbox();
    const note = CA.extraMode === "keep" ? "" :
      "，補充描述已" + (CA.extraMode === "replace" ? "取代" : "合併");
    toast("已寫回目前提示詞：分類替換（移除 " + plan.stats.removeCount + "、加入 " + plan.stats.addCount + "）" + note, "ok");
  }



  /* ==== COMPOSE_PLANNER_START ====
     跨圖片素材增量組合：從多張歷史圖片挑標籤，逐次「增量加入」目前提示詞。
     與 Model B（分類替換）完全獨立：Model B 以歷史圖片為基底、目前提示詞是替換來源；
     本功能以「目前提示詞」為基底、歷史圖片只是增量來源，只會新增、絕不刪除既有內容。
     純資料層：不碰 DOM、不碰 localStorage、不呼叫 Tags.restore()。
     唯一寫入標籤的入口是 Tags.addTags()（增量）。 */
  const COMPOSE_MAX_QUERY = 200;

  // 同分類提醒：中性提示，不代表兩個標籤必然互斥。
  const CP_SAME_CAT_NOTE = "同分類已有其他標籤，請確認是否適合一起使用。";

  // 來源資料種類：original（原始快照）／reconstructed（推定資料）／unavailable（不可用）
  function cpSourceKind(item) {
    if (!item || typeof item !== "object") return "unavailable";
    // 有 presence flag 時以 flag 為準：sel_present=0 是明確缺失，不可被舊相容路徑繞過。
    if (Object.prototype.hasOwnProperty.call(item, "sel_present")) {
      if (Number(item.sel_present) === 1 && Array.isArray(item.sel)) return "original";
      if (item.category_apply_source === "reconstructed" &&
          Array.isArray(item.category_apply_sel) && item.category_apply_sel.length) {
        return "reconstructed";
      }
      return "unavailable";
    }
    // 舊 API 沒有 sel_present：沿用 caHistoryData() 的相容規則。
    const legacy = caHistoryData(item);
    return (legacy && legacy.source) || "unavailable";
  }

  function cpSourceSel(item) {
    const kind = cpSourceKind(item);
    if (kind === "original") return Array.isArray(item.sel) ? item.sel : [];
    if (kind === "reconstructed") {
      return Array.isArray(item.category_apply_sel) ? item.category_apply_sel : [];
    }
    return [];
  }

  // 補充描述是否可選：需要 extra_present=1 且 extra 是有效字串。
  function cpHasExtra(item) {
    if (!item || typeof item !== "object") return false;
    if (Object.prototype.hasOwnProperty.call(item, "extra_present")) {
      return Number(item.extra_present) === 1 &&
        typeof item.extra === "string" && !!item.extra.trim();
    }
    // 舊 API 沒有 extra_present：有 extra 字串即可（沿用既有相容判斷）。
    return typeof item.extra === "string" && !!item.extra.trim();
  }

  /**
   * 計算某個來源圖片的候選與三態判定。純資料：不改任何狀態。
   * current = { sel: 目前標籤列, posText: 目前補充描述 }
   * opts    = { role: 角色模式, overrides: 使用者手動勾選, addedTags: 其他來源已加入的標籤 }
   */
  function cpPlan(source, cats, current, opts) {
    const o = opts || {};
    const item = (source && source.item) || {};
    const imageId = String((source && source.image_id) || "");
    const kind = cpSourceKind(item);
    const currentSel = Array.isArray(current && current.sel) ? current.sel : [];
    const posText = String((current && current.posText) || "");
    const posKeys = new Set(rvPromptTokens(posText));
    const currentKeys = new Set(currentSel.map(e => caNorm(e && e.t)));
    const overrides = (o.overrides instanceof Map) ? o.overrides : new Map();
    const addedTags = Array.isArray(o.addedTags) ? o.addedTags : [];

    // 同分類既有內容：目前提示詞 + 其他來源已加入的標籤 + #pos 自由文字
    // （只拿來提醒，不刪任何東西）
    const byCat = new Map();
    const pushCat = (cat, t) => {
      if (!cat) return;
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(t);
    };
    currentSel.forEach(e => { const i = caInfo(e); pushCat(i.cat, i.t); });
    addedTags.forEach(t => { const i = caInfo({ t: t }); pushCat(i.cat, t); });
    // #pos 的自由文字也要納入同分類判斷：只有分類表認得的 token 才算，
    // 未知文字不可憑空推定分類（caInfo 的 has=false → cat=unknown）。
    posKeys.forEach(k => {
      const i = caInfo({ t: k });
      if (!i.has) return;
      pushCat(i.cat, k);
    });

    const want = cats instanceof Set ? cats : new Set(Array.isArray(cats) ? cats : []);
    const list = kind === "unavailable" ? [] : caBuildCandidates(
      cpSourceSel(item), [], want,
      { role: !!o.role, reconstructed: kind === "reconstructed" });

    const candidates = [];
    const seen = new Set();
    list.forEach(c => {
      // 只取來源圖片的候選，不混入 Model B 的「目前 Prompt 替換來源」候選
      if (c.side !== "history") return;
      if (!c.key || seen.has(c.key)) return;   // 同一來源內重複只留第一個
      seen.add(c.key);
      // 候選 ID 必須含來源 image_id：A、B 兩張圖的同名標籤勾選狀態互不污染
      const id = imageId + "::" + c.key;
      // 含逗號不是單一標籤，不可餵給 Tags.addTags()
      const blocked = String(c.t || "").includes(",");
      const exists = currentKeys.has(c.key) || posKeys.has(c.key);
      const ambiguous = c.group === "name-possible" || c.group === "generic" ||
        c.group === "other" || c.group === "unknown" ||
        (!!c.group && c.group.indexOf("cross-") === 0);
      const sameCatWith = (byCat.get(c.cat) || []).filter(x => caNorm(x) !== c.key);
      const defaultChecked = !exists && !blocked && !!c.checked;
      const checked = overrides.has(id) ? !!overrides.get(id) : defaultChecked;
      candidates.push({
        id: id, key: c.key, t: c.t, cat: c.cat, group: c.group,
        note: c.note || caGroupNote(c.group),
        ambiguous: ambiguous, blocked: blocked, exists: exists,
        sameCat: sameCatWith.length > 0, sameCatWith: sameCatWith,
        defaultChecked: defaultChecked, checked: checked,
        w: 1   // 不繼承來源權重，一律 1
      });
    });
    return {
      kind: kind, imageId: imageId, candidates: candidates,
      currentSel: currentSel, posText: posText
    };
  }

  // 確認時真正會寫入的標籤（已存在／不可加入的一律跳過）
  function cpSubmitList(plan) {
    const add = [], skipped = [];
    (plan && plan.candidates ? plan.candidates : []).forEach(c => {
      if (!c.checked) return;
      if (c.exists || c.blocked) { skipped.push(c); return; }
      add.push(c.t);
    });
    return { add: add, skipped: skipped };
  }

  // 補充描述的增量合併：沿用 rvMergePrompt()，保留目前原文並去重。
  function cpMergeExtra(posText, extraText) {
    const t = String(extraText == null ? "" : extraText).trim();
    if (!t) return { text: String(posText == null ? "" : posText), added: 0, skipped: 0 };
    return rvMergePrompt(String(posText == null ? "" : posText), [t], []);
  }

  // 補充描述計畫：預設關閉（enabled=false）時完全不動目前內容。
  function cpExtraPlan(posText, extraText, enabled) {
    const base = String(posText == null ? "" : posText);
    if (!enabled) return { enabled: false, text: base, added: 0 };
    const m = cpMergeExtra(base, extraText);
    return { enabled: true, text: m.text, added: m.added };
  }

  // 提交標籤：唯一寫入入口是 Tags.addTags()（增量）。
  // 這裡刻意不接受 restore 之類的整組替換介面，避免誤用。
  function cpCommitTags(addList, tags) {
    const t = tags || (typeof window !== "undefined" ? window.Tags : null);
    if (!t || typeof t.addTags !== "function") return 0;
    if (!addList || !addList.length) return 0;
    return t.addTags(addList) || 0;
  }

  function cpStats(plan) {
    const s = { add: 0, exists: 0, blocked: 0, ambiguous: 0, sameCat: 0, total: 0 };
    (plan && plan.candidates ? plan.candidates : []).forEach(c => {
      s.total++;
      if (c.exists) s.exists++;
      else if (c.blocked) s.blocked++;
      else if (c.checked) s.add++;
      if (c.ambiguous) s.ambiguous++;
      if (c.sameCat) s.sameCat++;
    });
    return s;
  }
  /* ==== COMPOSE_PLANNER_END ==== */

  /* ==== COMPOSE_UI_START ====
     「加入素材（增量）」：獨立 modal、獨立狀態（COMPOSE）。
     不碰 S.hist／S.histModal*（歷史搜尋）、不碰 CA（Model B）、不新增 localStorage key。 */
  const COMPOSE = {
    sources: [],            // [{ image_id, filename, url, item, kind, added: [] }]
    activeId: null,
    cats: new Set(),
    role: false,
    presetKey: "",
    overrides: new Map(),   // 候選 ID → 使用者手動勾選（候選 ID 含來源 image_id）
    extraInclude: false,
    // 來源搜尋：自己的 query／items／cursor／loading／seq，不污染既有歷史搜尋狀態
    q: "", items: [], cursor: null, loading: false, seq: 0, error: ""
  };
  const CP_PRESETS = [
    ["role", "只要角色", ["character"], true],
    ["clothing", "只要服裝", ["clothing"], false],
    ["pose", "只要姿勢", ["pose"], false]
  ];
  const CP_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"];
  let CP_PLAN = null;   // 目前來源的計畫（重繪時更新，供勾選切換使用）

  function cpLabel(i) { return CP_LABELS[i] || ("#" + (i + 1)); }
  function cpActiveSource() {
    for (const s of COMPOSE.sources) if (s.image_id === COMPOSE.activeId) return s;
    return null;
  }
  function cpAddedTags() {
    const out = [];
    COMPOSE.sources.forEach(s => (s.added || []).forEach(t => out.push(t)));
    return out;
  }
  function cpFindItem(imageId) {
    for (const it of COMPOSE.items) if (it && it.image_id === imageId) return it;
    return null;
  }

  function cpAddSource(item, silent) {
    if (!item || typeof item !== "object") return false;
    const kind = cpSourceKind(item);
    if (kind === "unavailable") {
      if (!silent) toast("這筆紀錄缺少可用標籤資料，不能作為素材來源", "warn", 5000);
      return false;
    }
    const imageId = String(item.image_id || "");
    if (!imageId) return false;
    if (COMPOSE.sources.some(s => s.image_id === imageId)) {
      if (!silent) toast("這張圖已經是來源了", "warn", 4000);
      return false;
    }
    COMPOSE.sources.push({
      image_id: imageId,
      filename: String(item.filename || ""),
      url: String(item.url || ""),
      item: item, kind: kind, added: []
    });
    COMPOSE.activeId = imageId;
    COMPOSE.extraInclude = false;
    return true;
  }

  function cpRemoveSource(imageId) {
    const i = COMPOSE.sources.findIndex(s => s.image_id === imageId);
    if (i < 0) return;
    const removed = COMPOSE.sources[i];
    COMPOSE.sources.splice(i, 1);
    // 只清除該來源自己的候選狀態；其他來源與已加入的提示詞內容都不動
    Array.from(COMPOSE.overrides.keys())
      .filter(k => k.indexOf(imageId + "::") === 0)
      .forEach(k => COMPOSE.overrides.delete(k));
    if (COMPOSE.activeId === imageId) {
      COMPOSE.activeId = COMPOSE.sources.length ? COMPOSE.sources[0].image_id : null;
      COMPOSE.extraInclude = false;
    }
    cpRender();
    const n = (removed && removed.added || []).length;
    toast(n ? ("已移除來源；先前加入的 " + n + " 個標籤仍保留在目前提示詞") : "已移除來源", "ok", 5000);
  }

  async function cpSearch(query) {
    const q = String(query == null ? "" : query).trim().slice(0, COMPOSE_MAX_QUERY);
    const seq = ++COMPOSE.seq;          // 競態保護：舊查詢晚到時丟棄
    COMPOSE.q = q;
    COMPOSE.error = "";
    if (!q) {
      COMPOSE.items = []; COMPOSE.cursor = null; COMPOSE.loading = false;
      cpRender();
      return;
    }
    COMPOSE.loading = true;
    cpRender();
    try {
      const qs = new URLSearchParams({ limit: "30", q: q });
      const j = await historyApi("/api/history?" + qs.toString());
      if (COMPOSE.seq !== seq) return;
      const h = j.history || {};
      COMPOSE.items = h.items || [];
      COMPOSE.cursor = h.nextCursor || null;
    } catch (e) {
      if (COMPOSE.seq !== seq) return;
      COMPOSE.error = e.message || String(e);
      COMPOSE.items = [];
      COMPOSE.cursor = null;
    } finally {
      if (COMPOSE.seq === seq) { COMPOSE.loading = false; cpRender(); }
    }
  }

  async function cpSearchMore() {
    if (COMPOSE.loading || !COMPOSE.cursor || !COMPOSE.q) return;
    const seq = ++COMPOSE.seq;
    COMPOSE.loading = true;
    cpRender();
    try {
      const qs = new URLSearchParams({ limit: "30", q: COMPOSE.q, cursor: COMPOSE.cursor });
      const j = await historyApi("/api/history?" + qs.toString());
      if (COMPOSE.seq !== seq) return;
      const h = j.history || {};
      const seen = new Set(COMPOSE.items.map(x => x.image_id));
      (h.items || []).forEach(it => { if (!seen.has(it.image_id)) COMPOSE.items.push(it); });
      COMPOSE.cursor = h.nextCursor || null;
    } catch (e) {
      if (COMPOSE.seq !== seq) return;
      COMPOSE.error = e.message || String(e);
    } finally {
      if (COMPOSE.seq === seq) { COMPOSE.loading = false; cpRender(); }
    }
  }

  function cpToggleCat(cat) {
    if (COMPOSE.cats.has(cat)) COMPOSE.cats.delete(cat); else COMPOSE.cats.add(cat);
    COMPOSE.presetKey = "";
    if (!COMPOSE.cats.has("character")) COMPOSE.role = false;
    cpRender();
  }

  function cpPreset(key) {
    const p = CP_PRESETS.find(x => x[0] === key);
    if (!p) return;
    COMPOSE.presetKey = key;
    COMPOSE.role = !!p[3];
    COMPOSE.cats = new Set(p[2]);
    cpRender();
  }

  function cpToggleCandidate(id) {
    if (!CP_PLAN) return;
    const c = CP_PLAN.candidates.find(x => x.id === id);
    if (!c || c.exists || c.blocked) return;
    COMPOSE.overrides.set(id, !c.checked);
    cpRender();
  }

  function cpOpen(item) {
    COMPOSE.sources = [];
    COMPOSE.activeId = null;
    COMPOSE.cats = new Set();
    COMPOSE.role = false;
    COMPOSE.presetKey = "";
    COMPOSE.overrides = new Map();
    COMPOSE.extraInclude = false;
    COMPOSE.q = ""; COMPOSE.items = []; COMPOSE.cursor = null;
    COMPOSE.loading = false; COMPOSE.error = ""; COMPOSE.seq++;
    CP_PLAN = null;
    openModal("加入素材（增量）", `
      <p class="meta">只會新增素材，不會移除你已選的標籤。挑幾張歷史圖片，逐次把角色、服裝、姿勢加進目前提示詞。</p>
      <h3>來源圖片</h3>
      <div class="cp-sources" id="cpSourceList"></div>
      <div class="cp-search">
        <input id="cpSearchInput" type="search" maxlength="${COMPOSE_MAX_QUERY}" placeholder="搜尋其他歷史圖片（檔名或提示詞）" autocomplete="off" spellcheck="false">
        <button type="button" class="btn btn-soft" id="cpSearchBtn">搜尋</button>
        <button type="button" class="btn btn-soft" id="cpSearchClear">清除</button>
      </div>
      <p class="cp-note" id="cpSearchStatus" role="status" aria-live="polite"></p>
      <div class="cp-results" id="cpSearchResults"></div>
      <h3>選擇要加入的素材</h3>
      <div class="rev-modes" id="cpPresets"></div>
      <div class="rev-cats" id="cpCats"></div>
      <p class="cp-note" id="cpSourceNote"></p>
      <div class="rev-tags" id="cpCandidates"></div>
      <section class="prompt-diff" aria-label="加入前後對照">
        <div><h3>目前 Positive</h3><pre id="cpCurrentTags"></pre></div>
        <div><h3>加入後 Positive</h3><pre id="cpAfterTags"></pre></div>
      </section>
      <p class="cp-note" id="cpStats"></p>
      <label class="cp-extra"><input type="checkbox" id="cpExtra"><span id="cpExtraText">也加入這張圖的補充描述</span></label>
      <p class="cp-note" id="cpExtraPreview"></p>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>取消</button>
        <button type="button" class="btn btn-soft" id="cpAdd">加入目前提示詞</button>
        <button type="button" class="btn btn-primary" id="cpDone">完成</button>
      </div>`);
    const sb = $("cpSearchBtn");
    if (sb) sb.onclick = () => { cpSearch($("cpSearchInput") ? $("cpSearchInput").value : ""); };
    const sc = $("cpSearchClear");
    if (sc) sc.onclick = () => {
      const inp = $("cpSearchInput");
      if (inp) inp.value = "";
      cpSearch("");
    };
    const addBtn = $("cpAdd");
    if (addBtn) addBtn.onclick = () => { cpSubmit(); };
    const doneBtn = $("cpDone");
    if (doneBtn) doneBtn.onclick = () => { closeModal(); closeLightbox(); };
    if (item) cpAddSource(item, true);
    cpRender();
  }

  function cpSubmit() {
    const src = cpActiveSource();
    if (!src) { toast("請先選一張來源圖片", "warn", 4000); return; }
    // 1) 讀當下最新狀態（使用者可能已在預覽期間改過提示詞）
    const curSel = (window.Tags && window.Tags.snapshot) ? window.Tags.snapshot() : [];
    const posText = ($("pos") && $("pos").value) || "";
    // 2) 重算計畫
    const plan = cpPlan(src, COMPOSE.cats, { sel: curSel, posText: posText },
      { role: COMPOSE.role, overrides: COMPOSE.overrides, addedTags: cpAddedTags() });
    const list = cpSubmitList(plan);
    // 3) 標籤：唯一入口是 addTags（增量），絕不呼叫 restore
    const added = cpCommitTags(list.add, window.Tags);
    // 4) 補充描述：使用者明確勾選才合併
    let addedExtra = 0;
    if (COMPOSE.extraInclude && cpHasExtra(src.item)) {
      const m = cpExtraPlan(posText, src.item.extra, true);
      if (m.added) {
        $("pos").value = m.text;
        try { localStorage.setItem("ui.extra", m.text); } catch (e) { /* 無痕模式 */ }
        addedExtra = m.added;
        updateWarn();
      }
    }
    // 5) 來源已加入數量只計實際新增
    if (added > 0) src.added = (src.added || []).concat(list.add.slice(0, added));
    syncGo();
    // 6) 回報；modal 保持開啟，方便切下一個來源
    const total = added + addedExtra;
    if (total) {
      toast("已加入目前提示詞：" + total + " 個（標籤 " + added + "、補充描述 " + addedExtra + "）", "ok", 5000);
    } else {
      toast("沒有新增內容：選到的素材已經在目前提示詞裡", "warn", 5000);
    }
    cpRender();
  }

  function cpRender() {
    const src = cpActiveSource();
    const curSel = (window.Tags && window.Tags.snapshot) ? window.Tags.snapshot() : [];
    const posText = ($("pos") && $("pos").value) || "";
    const plan = src ? cpPlan(src, COMPOSE.cats, { sel: curSel, posText: posText },
      { role: COMPOSE.role, overrides: COMPOSE.overrides, addedTags: cpAddedTags() })
      : { kind: "unavailable", imageId: "", candidates: [], currentSel: curSel, posText: posText };
    CP_PLAN = plan;
    const list = cpSubmitList(plan);
    const stats = cpStats(plan);

    const srcBox = $("cpSourceList");
    if (srcBox) {
      srcBox.innerHTML = COMPOSE.sources.length ? COMPOSE.sources.map((s, i) =>
        '<div class="cp-source' + (s.image_id === COMPOSE.activeId ? " on" : "") + '">' +
          '<button type="button" class="cp-source-pick" data-cp="source" data-id="' + esc(s.image_id) + '">' +
            '<img src="' + esc(s.url) + '" alt="" loading="lazy">' +
            '<span class="cp-source-meta">' +
              '<b>來源 ' + esc(cpLabel(i)) + '</b>' +
              '<span class="cp-source-name">' + esc(s.filename) + '</span>' +
              '<span class="cp-source-state">已加入 ' + (s.added || []).length + ' 個</span>' +
            '</span>' +
          '</button>' +
          '<button type="button" class="cp-source-x" data-cp="remove" data-id="' + esc(s.image_id) + '" ' +
            'title="移除這個來源（已加入的標籤仍保留）">移除</button>' +
        '</div>').join("")
        : '<p class="meta">還沒有來源圖片。請從燈箱的「加入素材…」進入，或在下方搜尋歷史圖片。</p>';
    }

    const st = $("cpSearchStatus");
    if (st) {
      st.textContent = COMPOSE.loading ? "搜尋中…"
        : (COMPOSE.error ? "搜尋失敗：" + COMPOSE.error : "");
      st.classList.toggle("is-error", !!COMPOSE.error);
    }

    const res = $("cpSearchResults");
    if (res) {
      const inQueue = new Set(COMPOSE.sources.map(s => s.image_id));
      if (COMPOSE.loading) {
        res.innerHTML = '<p class="meta">搜尋中…</p>';
      } else if (COMPOSE.items.length) {
        res.innerHTML = COMPOSE.items.map(it => {
          const kind = cpSourceKind(it);
          const dup = inQueue.has(it.image_id);
          const bad = kind === "unavailable";
          const off = bad || dup;
          const why = bad ? "這筆紀錄缺少可用標籤資料，不能作為素材來源"
            : (dup ? "這張圖已經是來源了" : ("加入來源：" + it.filename));
          return '<button type="button" class="cp-result' + (off ? " off" : "") + '" ' +
            'data-cp="addsrc" data-id="' + esc(it.image_id) + '"' + (off ? " disabled" : "") +
            ' title="' + esc(why) + '">' +
            '<img src="' + esc(it.url) + '" alt="" loading="lazy">' +
            '<span>' + esc(it.filename) + '</span></button>';
        }).join("") + (COMPOSE.cursor
          ? '<button type="button" class="cp-more" data-cp="more">載入更多</button>' : "");
      } else {
        res.innerHTML = COMPOSE.q
          ? '<p class="meta">找不到符合的歷史圖片。換個關鍵字試試。</p>' : "";
      }
    }

    const pre = $("cpPresets");
    if (pre) {
      pre.innerHTML = CP_PRESETS.map(p =>
        '<button type="button" class="btn btn-soft btn-sm rev-mode-btn' +
        (COMPOSE.presetKey === p[0] ? " on" : "") + '" data-cp="preset" data-preset="' +
        esc(p[0]) + '">' + esc(p[1]) + "</button>").join("");
    }

    const catBox = $("cpCats");
    if (catBox) {
      catBox.innerHTML = CA_CATS.map(c =>
        '<button type="button" class="rev-cat' + (COMPOSE.cats.has(c) ? " on" : "") +
        '" data-cp="cat" data-cat="' + esc(c) + '" aria-pressed="' + COMPOSE.cats.has(c) + '">' +
        esc(caCatName(c)) + "</button>").join("");
    }

    const note = $("cpSourceNote");
    if (note) {
      if (!src) {
        note.innerHTML = '<p class="meta">請先選一張來源圖片。</p>';
      } else if (src.kind === "reconstructed") {
        note.innerHTML = '<p class="ca-recon-warning" role="alert"><b>推定資料</b>：' +
          esc(CA_RECON_WARNING) + "</p>";
      } else {
        note.innerHTML = '<p class="meta">來源：原始標籤快照（' + esc(src.filename) + "）。</p>";
      }
    }

    const cands = $("cpCandidates");
    if (cands) {
      if (!src) {
        cands.innerHTML = '<span class="rev-empty">尚無</span>';
      } else if (!plan.candidates.length) {
        cands.innerHTML = '<span class="rev-empty">這張圖在選到的分類沒有標籤，可以改選其他分類。</span>';
      } else {
        cands.innerHTML = plan.candidates.map(c => {
          const adult = (window.Tags && window.Tags.isAdult && window.Tags.isAdult(c.t)) ? " adult" : "";
          const mark = c.ambiguous ? "⚠ " : "";
          const title = (c.note || "") + (c.sameCat ? " " + CP_SAME_CAT_NOTE : "");
          const state = c.exists ? "已存在" : (c.blocked ? "無法加入" : "");
          return '<button type="button" class="rev-tag' + (c.checked ? " on" : "") + adult +
            (c.exists || c.blocked ? " dim" : "") + '" data-cp="item" data-id="' + esc(c.id) + '"' +
            (c.exists || c.blocked ? " disabled" : "") +
            ' aria-pressed="' + (c.checked ? "true" : "false") + '" title="' + esc(title) + '">' +
            esc(mark + c.t) + (state ? ' <i>' + esc(state) + "</i>" : "") + "</button>";
        }).join("");
      }
    }

    const cur = $("cpCurrentTags");
    const after = $("cpAfterTags");
    const curText = plan.currentSel.map(e => e.t + (Number(e.w) !== 1 ? " (" + Number(e.w).toFixed(1) + ")" : "")).join(", ");
    const addText = list.add.join(", ");
    if (cur) cur.textContent = curText || "（空的）";
    if (after) {
      after.textContent = (curText ? curText + (addText ? ", " : "") : "") + addText || "（沒有變化）";
    }

    const statsBox = $("cpStats");
    if (statsBox) {
      const perSource = COMPOSE.sources.map((s, i) => cpLabel(i) + " " + (s.added || []).length).join("、");
      statsBox.textContent = "即將加入 " + stats.add + " · 已存在略過 " + stats.exists +
        " · 需確認 " + stats.ambiguous + " · 同分類提醒 " + stats.sameCat +
        (stats.blocked ? " · 無法加入 " + stats.blocked : "") +
        "　各來源已加入：" + (perSource || "無");
    }

    const extraBox = $("cpExtra");
    const extraTextBox = $("cpExtraText");
    const canExtra = !!(src && cpHasExtra(src.item));
    if (extraBox) {
      extraBox.disabled = !canExtra;
      extraBox.checked = canExtra && !!COMPOSE.extraInclude;
    }
    if (extraTextBox) {
      extraTextBox.textContent = canExtra
        ? ("也加入這張圖的補充描述：" + String(src.item.extra || "").trim())
        : "這張圖沒有可用的補充描述";
    }
    const extraPrev = $("cpExtraPreview");
    if (extraPrev) {
      if (canExtra && COMPOSE.extraInclude) {
        const m = cpExtraPlan(posText, src.item.extra, true);
        extraPrev.textContent = "加入後補充描述：" + (m.text || "（空的）");
      } else {
        extraPrev.textContent = "目前補充描述：" + (posText || "（空的）") + "（不會變動）";
      }
    }

    const addBtn = $("cpAdd");
    if (addBtn) {
      addBtn.disabled = !list.add.length;
      addBtn.textContent = list.add.length
        ? ("加入目前提示詞（" + list.add.length + "）") : "加入目前提示詞";
    }
  }

  function cpOnClick(e) {
    const b = e.target.closest ? e.target.closest("[data-cp]") : null;
    if (!b) return;
    const kind = b.dataset.cp;
    if (kind === "source") {
      COMPOSE.activeId = b.dataset.id;
      COMPOSE.extraInclude = false;
      cpRender();
    } else if (kind === "remove") {
      cpRemoveSource(b.dataset.id);
    } else if (kind === "addsrc") {
      cpAddSource(cpFindItem(b.dataset.id));
      cpRender();
    } else if (kind === "more") {
      cpSearchMore();
    } else if (kind === "cat") {
      cpToggleCat(b.dataset.cat);
    } else if (kind === "preset") {
      cpPreset(b.dataset.preset);
    } else if (kind === "item") {
      cpToggleCandidate(b.dataset.id);
    }
  }

  function cpOnChange(e) {
    if (e.target && e.target.id === "cpExtra") {
      COMPOSE.extraInclude = !!e.target.checked;
      cpRender();
    }
  }

  function cpOnKeydown(e) {
    if (e.target && e.target.id === "cpSearchInput" && e.key === "Enter") {
      e.preventDefault();
      cpSearch(e.target.value);
    }
  }
  /* ==== COMPOSE_UI_END ==== */



  /* ── 刪圖 ─────────────────────────────────────────────── */

    /* ==== SMART_SWAP_UI_START ====
     Smart Character Swap：燈箱入口、暫存選擇、純函式 plan、白話預覽與安全套用。
     預覽／取消／切換／勾選都不寫入 Tags、S.loras、localStorage、歷史或 Negative。
     套用採「準備 → 寫入 → 讀回驗證 → 失敗則回復」的補償式流程；不是原子交易。
     UI 只講白話：不出現 identity anchor／trainedWords／character_count 等內部術語。 */
  const SW = {
    active: false, it: null, sourceType: "unavailable", sourceSel: [],
    targetName: "",
    anchor: { name: "", nameOverride: "", traits: [], triggerTraits: [], traitsText: "", confirmed: false },
    countConfirmed: false, countDenied: false, advancedOpen: false,
    posSource: "current", overrides: new Map(),
    plan: null, input: null, fingerprint: "", stale: false, applying: false,
    // 預覽當時的資料快照：只為了在資料真的變了時說清楚「哪裡變了」
    snapshot: null, staleReason: ""
  };
  function swSourceInfo(it) {
    const o = it && typeof it === "object" ? it : {};
    return {
      kind: cpSourceKind(o),
      sel: cpSourceSel(o),
      extra: (Number(o.extra_present) === 1 && typeof o.extra === "string") ? o.extra : "",
      extraAvailable: cpHasExtra(o),
      neg: (Number(o.neg_present) === 1 && typeof o.neg === "string") ? o.neg : ""
    };
  }
  function swTargetItem(name) {
    return ((Array.isArray(S.loras) ? S.loras : []).find(x => x && x.name === name)) || null;
  }
  function swTargetDisplay(name) {
    const entry = (Array.isArray(S.loraList) ? S.loraList : []).find(x => x && x.name === name);
    const it = swTargetItem(name);
    return (entry && entry.display) || (it && it.display) || loraDisplay(name);
  }
  function swAuthorGroups(item) {
    const a = loraParseAuthor(item && item.authorSuggestions);
    const out = [];
    a.local.groups.forEach(g => out.push({ source: "local", group: g.slice() }));
    a.civitai.groups.forEach(g => out.push({ source: "civitai-trainedWords", group: g.slice() }));
    return out;
  }
  // 目前 #pos 的實際文字（live，不快取）：預覽與套用以它為準。
  function swCurrentPosText() {
    const el = $("pos");
    return String((el && el.value) || "");
  }
  // 角色名稱自動帶入：LoRA 的個人觸發詞優先（模型真正吃的提示詞）；沒有觸發詞就留空。
  function swAutoAnchorName() {
    const item = swTargetItem(SW.targetName);
    if (!item) return "";
    const trig = Array.isArray(item.triggers) ? item.triggers : [];
    for (const t of trig) {
      const s = String(t == null ? "" : t).trim();
      if (s) return s;
    }
    return "";
  }
  // 從觸發詞推導外觀特徵：只留標籤庫認得、且屬於角色特徵分類的詞。
  function swAutoTraits() {
    const item = swTargetItem(SW.targetName);
    if (!item) return [];
    const trig = Array.isArray(item.triggers) ? item.triggers : [];
    const name = swAutoAnchorName().toLowerCase();
    const tc = window.TagCategories;
    const out = [];
    trig.forEach(t => {
      const s = String(t == null ? "" : t).trim();
      if (!s) return;
      if (s.toLowerCase() === name) return;
      if (!tc || typeof tc.has !== "function" || !tc.has(s)) return;
      const cat = typeof tc.of === "function" ? (tc.of(s) || "other") : "other";
      if (cat !== "character") return;
      if (window.PromptComposer && window.PromptComposer.isQualityWord && window.PromptComposer.isQualityWord(s)) return;
      if (out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }
  // 使用者自己改的名字優先；沒有就用 LoRA 自動帶入的名字。
  function swEffectiveAnchorName() {
    const o = String(SW.anchor.nameOverride || "").trim();
    return o || swAutoAnchorName();
  }
  function swReadForm() {
    const body = $("modalBody");
    if (!body) return;
    const q = s => body.querySelector(s);
    const sel = q('[data-sw="target"]');
    if (sel) SW.targetName = sel.value || "";
    const conf = q('[data-sw="anchorConfirm"]');
    if (conf) SW.anchor.confirmed = !!conf.checked;
    const nameOverride = q('[data-sw="anchorName"]');
    if (nameOverride) SW.anchor.nameOverride = String(nameOverride.value || "");
    let yes = false, no = false;
    body.querySelectorAll('[data-sw="countAnswer"]').forEach(r => {
      if (!r.checked) return;
      if (r.value === "yes") yes = true;
      else if (r.value === "no") no = true;
    });
    SW.countConfirmed = yes;
    SW.countDenied = no;
    const radios = body.querySelectorAll('[data-sw="posSource"]');
    for (const r of radios) { if (r.checked) { SW.posSource = r.value; break; } }
    // 作者詞一律不會被提升成身份特徵：它們只會在同 slot 互斥時提出「替換候選」，
    // 由使用者在預覽裡逐項勾選。這裡刻意不讀任何作者詞勾選框（舊的未接通路徑已移除）。
    // 自由文字只在使用者真的動過欄位時才更新（見 swOnInput／swOnChange）。
    // Modal 重繪造成的空欄位不得清掉使用者輸入的特徵，所以這裡不從 DOM 讀它。
    swSyncAnchorTraits();
  }
  function swParseTraitsText(text) {
    return String(text == null ? "" : text).split(/[,，\n]+/).map(x => x.trim()).filter(Boolean);
  }
  /* 有效特徵分成兩個可信度等級，planner 才知道替換候選能不能預設套用：
   *   traits        = 使用者自由文字親手輸入的外觀特徵（使用者明確確認）
   *   triggerTraits = LoRA 個人觸發詞推導出的外觀特徵（使用者沒有親手確認）
   * 同一個詞兩邊都有時以使用者確認的那份為準。 */
  function swSyncAnchorTraits() {
    const seen = new Set();
    const out = [];
    const push = t => {
      const k = String(t == null ? "" : t).trim();
      if (!k || seen.has(k)) return;
      seen.add(k); out.push(k);
    };
    swParseTraitsText(SW.anchor.traitsText).forEach(push);
    SW.anchor.traits = out;
    const trigSeen = new Set();
    SW.anchor.triggerTraits = swAutoTraits().filter(t => {
      const k = String(t == null ? "" : t).trim();
      if (!k || trigSeen.has(k) || seen.has(k)) return false;
      trigSeen.add(k); return true;
    });
    return out;
  }
  // 角色數量推估：只看來源標籤裡明確的人數線索；看不出來就是「不確定」，不猜。
  const SW_MULTI_COUNT_TAGS = ["2girls", "2boys", "3girls", "3boys", "4girls", "4boys",
    "5girls", "5boys", "2others", "3others", "multiple girls", "multiple boys",
    "group", "couple", "twins", "everyone"];
  // 單人且指定角色類別的標記：同一張圖同時出現兩種以上，代表人數線索互相矛盾 → 不確定。
  const SW_SINGLE_CATEGORY_TAGS = ["1girl", "1boy", "1other"];
  // 通用單人標記：不指定角色類別，因此不與上面的類別標記互相衝突。
  const SW_GENERIC_SINGLE_TAGS = ["solo", "solo_focus"];
  function swEstimateCharacterCount(sel) {
    const list = (Array.isArray(sel) ? sel : []).map(e => String(e && e.t || "").toLowerCase().trim());
    if (!list.length) return "unknown";
    // 多人標記優先級最高：只要有明確多人標記就一律判為多人，不看其他線索。
    for (const t of list) if (SW_MULTI_COUNT_TAGS.indexOf(t) >= 0) return "multi";
    // 單人類別標記：不同類別同時出現（1girl + 1boy、1girl + 1other…）是互相矛盾，
    // 不能認定只有一位角色，也不得自行猜測性別 → 一律判為不確定，交由使用者回答。
    const categories = new Set();
    for (const t of list) if (SW_SINGLE_CATEGORY_TAGS.indexOf(t) >= 0) categories.add(t);
    if (categories.size > 1) return "unknown";
    if (categories.size === 1) return "single";
    // 只有通用單人標記（solo／solo_focus）也算單人。
    for (const t of list) if (SW_GENERIC_SINGLE_TAGS.indexOf(t) >= 0) return "single";
    return "unknown";
  }
  // 有效角色數量：多人一律擋下；使用者說不是單人也是多人；不確定且沒回答就是未知。
  function swEffectiveCharacterCount(sel) {
    if (SW.countDenied) return 2;
    const est = swEstimateCharacterCount(sel);
    if (est === "multi") return 2;
    if (est === "single") return 1;
    if (SW.countConfirmed) return 1;
    return "unknown";
  }
  // planner 與 fingerprint 讀的同一份有效來源：只組一次，兩邊都用它。
  // extra（補充描述的兩份來源）由呼叫端組一次傳進來，planner 與指紋才不會各讀一次而對不上。
  function swEffectiveInput(extra) {
    swSyncAnchorTraits();
    const ex = extra || swExtraState();
    const info = swSourceInfo(SW.it || {});
    const item = swTargetItem(SW.targetName);
    const anchorName = swEffectiveAnchorName();
    return {
      source: {
        sel: info.sel,
        posText: ex.domPos,
        historyExtra: info.extra,
        historyExtraPresent: info.extraAvailable,
        negRaw: info.neg,
        sourceType: info.kind,
        complete: info.kind !== "unavailable",
        characterCount: swEffectiveCharacterCount(info.sel)
      },
      target: {
        name: SW.targetName,
        display: swTargetDisplay(SW.targetName),
        enabled: item ? item.enabled !== false : false,
        identityAnchor: SW.anchor.confirmed && anchorName
          ? { confirmed: true, name: anchorName, traits: SW.anchor.traits.slice(),
              triggerTraits: (SW.anchor.triggerTraits || []).slice() }
          : null,
        authorGroups: swAuthorGroups(item),
        triggerWords: [],
        personalTriggers: item && Array.isArray(item.triggers) ? item.triggers.slice() : []
      }
    };
  }
  function swBuildInput() { return swEffectiveInput(); }
  function swOverrideList() {
    return Array.from(SW.overrides.entries())
      .map(e => [String(e[0]), !!e[1]])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  }
  // 語意資料版本：slot／alias／互斥規則一改，舊預覽必須失效（fail-closed）。
  function swSemanticsVersion() {
    const ts = window.TagSemantics;
    return (ts && typeof ts.version === "function") ? String(ts.version()) : "none";
  }
  // 補充描述的兩份來源一次讀完：畫面上的 #pos 與儲存的 ui.extra。
  // planner、fingerprint、快照三者共用這一份，避免「指紋讀 ui.extra、計畫讀 #pos」而對不上。
  function swExtraState() {
    const rd = swRawRead("ui.extra");
    return {
      domPos: swCurrentPosText(),
      stored: rd.ok ? rd.value : null,
      readFailed: !rd.ok
    };
  }
  // 目前已選的標籤：套用時會整組取代，所以也算計畫依賴的資料。
  // 讀原始字串而不是記憶體物件：讀取失敗時不會讓指紋計算拋錯，
  // 失敗與否另外用旗標帶進指紋（讀不到與讀到空值必須分得開）。
  function swCurrentSel() {
    try {
      const raw = (window.Tags && typeof window.Tags.selectionRaw === "function")
        ? window.Tags.selectionRaw() : null;
      if (raw && raw.ok) return { raw: String(raw.value == null ? "" : raw.value), readFailed: false };
      return { raw: null, readFailed: true };
    } catch (e) {
      return { raw: null, readFailed: true };
    }
  }
  // 穩定指紋：涵蓋 planner 的完整有效輸入（來源標籤、作者建議詞、目標 LoRA、逐項選擇）
  // 與即將寫入的目標值；不因無關的畫面狀態改變。
  function swFingerprint(input, extra) {
    // 寫入目標同樣要能分辨「讀不到」與「讀到 null」：
    // 讀取失敗時指紋會與讀取成功時不同，舊預覽自然失效（fail-closed）。
    const ex = extra || swExtraState();
    const inp = input || swEffectiveInput(ex);
    const cur = swCurrentSel();
    return window.SmartSwapCore.fingerprint({
      request: {
        input: inp,
        overrides: swOverrideList(),
        posSource: SW.posSource,
        semantics: { version: swSemanticsVersion() }
      },
      writeTarget: {
        uiExtra: ex.stored,
        uiExtraReadFailed: ex.readFailed,
        // 已選標籤也要算進去：套用時會整組取代，期間被改過就不能照舊套用。
        currentSel: cur.raw,
        currentSelReadFailed: cur.readFailed
      }
    });
  }
  // 預覽當時的資料快照：只在「資料真的變了」時用來說明是哪一塊變了。
  function swSnapshotOf(input, extra) {
    const ex = extra || swExtraState();
    const inp = input || swEffectiveInput(ex);
    const cur = swCurrentSel();
    const j = v => { try { return JSON.stringify(v); } catch (e) { return "?"; } };
    return {
      currentSel: j(cur.raw),
      currentSelReadFailed: !!cur.readFailed,
      posText: String(inp.source.posText || ""),
      storedExtra: ex.stored === null || ex.stored === undefined ? "" : String(ex.stored),
      sourceSel: j(inp.source.sel),
      historyExtra: String(inp.source.historyExtra || ""),
      historyExtraPresent: !!inp.source.historyExtraPresent,
      negRaw: String(inp.source.negRaw || ""),
      sourceType: String(inp.source.sourceType || ""),
      characterCount: String(inp.source.characterCount),
      targetName: String(inp.target.name || ""),
      targetEnabled: !!inp.target.enabled,
      targetTriggers: j(inp.target.personalTriggers),
      targetAuthor: j(inp.target.authorGroups),
      anchor: j(inp.target.identityAnchor),
      semantics: swSemanticsVersion()
    };
  }
  function swOpen(it) {
    if (!window.SmartSwapCore || typeof window.SmartSwapCore.planCharacterSwap !== "function") {
      toast("換角功能尚未載入，請重新整理頁面再試", "warn"); return;
    }
    const info = swSourceInfo(it);
    if (info.kind === "unavailable") { toast("這筆舊紀錄缺少可用標籤資料，不能智慧換角", "warn"); return; }
    SW.active = true; SW.it = it; SW.sourceType = info.kind; SW.sourceSel = info.sel;
    SW.targetName = "";
    SW.anchor = { name: "", nameOverride: "", traits: [], triggerTraits: [], traitsText: "", confirmed: false };
    SW.countConfirmed = false; SW.countDenied = false; SW.advancedOpen = false;
    SW.posSource = "current"; SW.overrides = new Map();
    SW.plan = null; SW.input = null; SW.fingerprint = ""; SW.stale = false; SW.applying = false;
    openModal("智慧換角", "");
    // 先確保 LoRA 清單已載入或正在載入，Modal 才不會停在空清單。
    swEnsureLoraList();
    swRender();
  }
  // LoRA 清單狀態簽章：只用來判斷「重新載入後畫面是否真的需要重畫」。
  function swLoraListSignature() {
    const n = Array.isArray(S.loraList) ? S.loraList.length : 0;
    return String(S.loraListState || "idle") + ":" + n;
  }
  // 沿用既有的 refreshLoraList()，不另建 API 流程。
  // 清單已載入時不重複請求；載入完成後只在內容真的變了才重畫 Modal。
  function swEnsureLoraList() {
    const before = swLoraListSignature();
    let p = null;
    try { p = refreshLoraList(); } catch (e) { return; }
    if (!p || typeof p.then !== "function") return;
    p.then(() => {
      if (!SW.active) return;
      if (swLoraListSignature() !== before) swRender();
    }, () => { /* 失敗原因由 refreshLoraList 記在 S.loraListError */ });
  }
  function swClose() {
    SW.active = false; SW.it = null; SW.plan = null; SW.input = null;
    SW.overrides = new Map(); SW.stale = false; SW.applying = false;
    SW.snapshot = null; SW.staleReason = "";
  }
  function swPlan() {
    if (!SW.active) return;
    // 補充描述只讀一次：planner、指紋、快照共用同一份資料，
    // 這樣「同一份資料」一定得到「同一個指紋」。
    const extra = swExtraState();
    let input = null, plan = null;
    try {
      input = swEffectiveInput(extra);
      plan = window.SmartSwapCore.planCharacterSwap(input,
        { TagCategories: window.TagCategories, TagSemantics: window.TagSemantics },
        { overrides: SW.overrides, posSource: SW.posSource });
    } catch (e) {
      // 產生預覽失敗時不能變成「按了沒反應」的死路：
      // 保留原本的預覽（資料沒變），並用白話話語告知可以再按一次。
      toast("產生預覽失敗，請再按一次「產生預覽」", "err", 5000);
      swRender();
      return;
    }
    SW.input = input;
    SW.plan = plan;
    SW.fingerprint = swFingerprint(input, extra);
    SW.snapshot = swSnapshotOf(input, extra);
    SW.stale = false;
    SW.staleReason = "";
    swRender();
  }
  // 判斷預覽是否還能套用：**以指紋為唯一準據**。
  // 事件（tags:change／#pos input）只負責提醒「可能變了」；
  // 真的變不變由指紋比對決定，所以單純重畫畫面不會讓有效的預覽失效。
  function swCheckStale(source) {
    if (!SW.active || SW.applying) return;
    if (!SW.plan || !SW.fingerprint) return;   // 還沒有預覽，沒有東西會過期
    let fp = "";
    try { fp = swFingerprint(); }
    catch (e) {
      // 指紋算不出來＝無法確認資料是否改變 → 保守擋下（fail-closed）
      swSetStale("無法確認資料是否改變了，請按「產生預覽」重新看一次。");
      return;
    }
    if (fp === SW.fingerprint) {
      // 資料沒變（只是重畫）→ 預覽仍然有效
      if (SW.stale) { SW.stale = false; SW.staleReason = ""; swRender(); }
      return;
    }
    swSetStale(swStaleReason());
  }
  function swSetStale(reason) {
    const msg = reason || "資料在預覽期間改變了，請按「產生預覽」重新看一次。";
    if (SW.stale && SW.staleReason === msg) return;
    SW.stale = true;
    SW.staleReason = msg;
    swRender();
  }
  // 說清楚「哪裡變了」：比對預覽當時的快照與現在的資料，只講白話。
  function swStaleReason() {
    let now = null;
    try { now = swSnapshotOf(swEffectiveInput(), swExtraState()); }
    catch (e) { now = null; }
    const old = SW.snapshot;
    if (!old || !now) return "資料在預覽期間改變了，請按「產生預覽」重新看一次。";
    const diffs = [];
    if (old.currentSel !== now.currentSel) diffs.push("你已選的標籤");
    if (old.posText !== now.posText || old.storedExtra !== now.storedExtra) diffs.push("補充描述");
    if (old.targetName !== now.targetName || old.targetEnabled !== now.targetEnabled ||
        old.targetTriggers !== now.targetTriggers || old.targetAuthor !== now.targetAuthor) {
      diffs.push("目標 LoRA 的設定");
    }
    if (old.anchor !== now.anchor) diffs.push("角色名稱或外觀特徵");
    if (old.sourceSel !== now.sourceSel || old.historyExtra !== now.historyExtra ||
        old.historyExtraPresent !== now.historyExtraPresent) diffs.push("原圖的標籤資料");
    if (old.negRaw !== now.negRaw) diffs.push("負面提示詞");
    if (old.semantics !== now.semantics) diffs.push("標籤對應規則");
    if (!diffs.length) return "資料在預覽期間改變了，請按「產生預覽」重新看一次。";
    return diffs.join("、") + "在預覽期間變了，請按「產生預覽」重新看一次。";
  }
  function swItemLabel(it) {
    const word = it.to ? it.to.t : (it.candidateTo || it.t);
    return it.from ? it.from.t + " → " + word : word;
  }
  // slot 的白話名稱：優先用語意模組自己的標籤，避免兩處各寫一份而漂移。
  function swSlotText(it) {
    const ts = window.TagSemantics;
    if (ts && typeof ts.slotOf === "function" && it.to) {
      const info = ts.slotOf(it.to.t);
      if (info && info.label) return info.label;
    }
    const SLOT_TEXT = { hair_color: "髮色", eye_color: "眼睛顏色", hair_length: "頭髮長度", identity: "角色名稱" };
    return SLOT_TEXT[it.slot] || "";
  }
  // 每個項目的白話說明：不顯示 slot 代號、分類代號或作者來源代號。
  function swItemNote(it) {
    const SLOT_TEXT = { hair_color: "髮色", eye_color: "眼睛顏色", hair_length: "頭髮長度", identity: "角色名稱" };
    const CAT_TEXT = { clothing: "服裝", pose: "姿勢", expression: "表情", composition: "構圖",
      background: "背景", style: "畫風", adult: "成人內容", body: "身體特徵", character: "角色特徵", other: "其他" };
    if (it.action === "replace") {
      const s = swSlotText(it);
      if (it.traitSource === "author-word") {
        const who = it.authorSource === "civitai-trainedWords"
          ? "LoRA 作者在 Civitai 提供的建議詞"
          : (it.authorSource === "local" ? "LoRA 檔案裡的觸發詞" : "LoRA 作者建議的詞");
        return who + (s ? "跟你原本的是同一種特徵（" + s + "）但值不一樣，兩者互斥" : "跟你原本的標籤不一樣") +
          "；要不要換由你決定。";
      }
      if (it.traitSource === "lora-trigger") {
        return "LoRA 觸發詞帶出的特徵" + (s ? "（" + s + "）" : "") + "跟你原本的不一樣；要不要換由你決定。";
      }
      return s ? "這是" + s + "，跟目標角色不一樣，會換掉。" : "跟目標角色不一樣，會換掉。";
    }
    if (it.action === "add") {
      // 個人 LoRA 觸發詞不會再走「新增」路徑（只有互斥時才會提出替換候選）。
      return "會加進提示詞。";
    }
    if (it.action === "review") {
      return it.side === "target-author"
        ? "LoRA 作者建議的詞，系統還不確定適不適合，要不要用由你決定。"
        : "系統還不確定，要不要用由你決定。";
    }
    if (it.action === "unknown") return "看不出是什麼，先原樣保留。";
    if (it.side === "freetext") return "補充描述逐字保留，不會改寫。";
    if (it.side === "target-author") return "作者建議詞，與上面的新增／替換是同一個詞，不重複加入。";
    if (it.group === "generic") return "通用外觀詞，先保留原樣。";
    const cat = CAT_TEXT[it.cat] || "這項";
    return "這是" + cat + "，換角色時先保留原樣。";
  }
  function swGroup(actions, title) {
    const act = Array.isArray(actions) ? actions : [actions];
    const list = (SW.plan.items || []).filter(i => act.indexOf(i.action) >= 0);
    if (!list.length) return "";
    const rows = list.map(it => {
      const checkable = !!it.change && SW.plan.autoApplicable;
      const label = esc(swItemLabel(it)) + "</span><small>" + esc(swItemNote(it)) + "</small>";
      return checkable
        ? '<label class="sw-item"><input type="checkbox" data-sw="item" data-id="' + esc(it.id) + '"' +
          (it.selected ? " checked" : "") + "> <span>" + label + "</label>"
        : '<div class="sw-item sw-readonly"><span>' + label + "</div>";
    }).join("");
    return "<h3>" + esc(title) + "（" + list.length + "）</h3><div class=\"sw-list\">" + rows + "</div>";
  }
  // 摘要用白話句，不用 planner 的原始統計句。
  function swFriendlySummary(plan) {
    const c = plan.counts || {};
    const items = Array.isArray(plan.items) ? plan.items : [];
    // 只算「真的會套用」的替換／新增；沒勾的另外說，不混在數字裡。
    const sel = items.filter(i => i.selected);
    const replaceSel = sel.filter(i => i.action === "replace").length;
    const addSel = sel.filter(i => i.action === "add").length;
    const pending = items.filter(i => i.action === "replace" && !i.selected).length;
    let s = "會換掉 " + replaceSel + " 個標籤、加上 " + addSel + " 個、保留 " + (c.keep || 0) + " 個不動。";
    if (pending) s += " 另有 " + pending + " 個可以換但還沒勾，勾了才會換。";
    const unsure = (c.review || 0) + (c.unknown || 0);
    if (unsure) s += " 另有 " + unsure + " 個目前無法安全判斷，要不要用由你決定。";
    if (!plan.autoApplicable) s += " 這次不會直接套用。";
    return s;
  }
  // planner 的阻擋理由轉白話：不顯示欄位名、角色數代號等內部術語。
  function swFriendlyBlock(reason) {
    const r = String(reason || "");
    if (r.indexOf("來源資料不足") === 0) return "這張圖缺少可用的原始標籤資料，不能智慧換角。";
    if (r.indexOf("來源資料不完整") === 0) return "這張圖的資料不完整，不能智慧換角。";
    if (r.indexOf("來源 Positive 標籤不足") === 0) return "這張圖的原始標籤太少，不能智慧換角。";
    if (r.indexOf("角色數量不是一位") === 0) return swCountBlockText();
    if (r.indexOf("來源欄位格式錯誤") === 0) return "這張圖的資料格式不正確，不能智慧換角。";
    if (r.indexOf("缺少使用者確認的目標身份錨點") === 0) return "還沒確認要換成哪個角色，先在下面打勾確認。";
    if (r.indexOf("來源為 WD14 推測") === 0) return "這張圖的標籤是從圖片重新推測的，不是原本的設定，只會給你參考，不能直接套用。";
    return "目前這張圖的資料不足以安全地更換角色。";
  }
  function swCountBlockText() {
    const est = swEstimateCharacterCount(swSourceInfo(SW.it || {}).sel);
    if (est === "multi") return "這張圖看起來有多位角色，目前一次只能換一位，不能套用。";
    if (SW.countDenied) return "你說這張圖不只一位角色，目前一次只能換一位，不能套用。";
    return "還不確定這張圖有幾位角色，請在上面回答一次。";
  }
  function swCountHtml() {
    const est = swEstimateCharacterCount(swSourceInfo(SW.it || {}).sel);
    if (est === "multi") {
      return '<p class="ca-recon-warning" role="alert">' + esc(swCountBlockText()) + "</p>";
    }
    let head = "";
    if (SW.countDenied) {
      head = '<p class="ca-recon-warning" role="alert">' + esc(swCountBlockText()) + "</p>";
    } else if (SW.countConfirmed) {
      head = '<p class="meta">你已確認：這張圖只有一位主要角色。</p>';
    } else if (est === "single") {
      head = '<p class="meta">從原始標籤看起來只有一位主要角色。</p>';
    } else {
      head = '<p class="ca-recon-warning" role="alert">看不出這張圖有幾位角色。<b>這張圖只有一位主要角色嗎？</b></p>';
    }
    // 選項必須一直留在畫面上：重繪後若選項消失，使用者的回答就會被清掉。
    const needOptions = (est === "unknown" || SW.countConfirmed || SW.countDenied);
    if (!needOptions) return head;
    return head +
      '<label class="sw-check"><input type="radio" name="swCount" data-sw="countAnswer" value="yes"' +
      (SW.countConfirmed ? " checked" : "") + "> 是，只有一位</label>" +
      '<label class="sw-check"><input type="radio" name="swCount" data-sw="countAnswer" value="no"' +
      (SW.countDenied ? " checked" : "") + "> 不，不只一位</label>";
  }
  function swRender() {
    const body = $("modalBody");
    if (!body || !SW.active) return;
    const sc = body.scrollTop;
    const info = swSourceInfo(SW.it || {});
    const plan = SW.plan;
    const loras = Array.isArray(S.loraList) ? S.loraList : [];
    const loraState = String(S.loraListState || "idle");
    const opts = loras.map(l => '<option value="' + esc(l.name) + '"' +
      (l.name === SW.targetName ? " selected" : "") + ">" + esc(l.display || loraDisplay(l.name)) + "</option>").join("");
    const anchorName = swEffectiveAnchorName();
    const autoTraits = swAutoTraits();
    let html = "";

    // ── 1. 原圖 ──
    html += "<h3>1. 原圖</h3>";
    html += '<p class="meta">來源：' + (SW.sourceType === "reconstructed"
      ? "這張圖的標籤是從圖片重新推測的，不是原始 Prompt。" : "這張歷史圖片的原始 Prompt。") + "</p>";
    if (SW.sourceType === "reconstructed") {
      html += '<p class="ca-recon-warning" role="alert"><b>推測資料</b>：標籤是從圖片重新推測的，不能當成原始 Prompt；只提供預覽，不會自動套用。</p>';
    }
    html += '<p class="meta">只更換角色，原圖的服裝、姿勢、表情、構圖與背景都會保留。</p>';
    html += swCountHtml();

    // ── 2. 目標 LoRA ──
    html += "<h3>2. 目標 LoRA</h3>";
    if (loraState === "loading" || loraState === "idle") {
      html += '<p class="meta">正在讀取本機 LoRA 清單…</p>';
    } else if (loraState === "error") {
      html += '<p class="ca-recon-warning" role="alert">' +
        esc(S.loraListError || "讀不到 LoRA 清單，請確認 ComfyUI 已連線後再試。") + "</p>";
      html += '<p class="meta">請先到右欄「角色 LoRA」按「重新整理」，或確認右上角顯示「ComfyUI 已連線」。</p>';
    } else if (loras.length) {
      html += '<select id="swLora" data-sw="target" aria-label="目標 LoRA"><option value="">請選擇…</option>' + opts + "</select>";
    } else {
      html += '<p class="meta">目前沒有本機 LoRA 可選，請先到「角色 LoRA」加入。</p>';
    }
    if (SW.targetName) {
      html += '<p class="meta">LoRA：<b>' + esc(swTargetDisplay(SW.targetName)) + "</b></p>";
      html += '<p class="meta">會寫進提示詞的角色名稱：' +
        (anchorName ? "<b>" + esc(anchorName) + "</b>" : "<b>（還沒有）</b>") + "</p>";
      if (!anchorName) {
        html += '<p class="meta">這個 LoRA 沒有觸發詞，請到下面「進階修正」填上要換成的角色名稱。</p>';
      }
      const authorLeft = swTargetItem(SW.targetName)
        ? loraUnaddedSuggestions(swTargetItem(SW.targetName)) : [];
      if (authorLeft.length) {
        html += '<p class="meta">這個 LoRA 有 ' + authorLeft.length + " 個作者建議詞還沒加入我的觸發詞。" +
          '<button type="button" class="btn btn-ghost btn-sm" data-sw="addAuthor">加入作者建議詞</button></p>';
      }
      if (autoTraits.length) {
        html += '<p class="meta">LoRA 觸發詞裡的外觀特徵：' + esc(autoTraits.join("、")) +
          "（不會直接加進標籤；只有跟原圖標籤互斥時，才會在下面問你要不要換）</p>";
      }
      html += '<label class="sw-check"><input type="checkbox" data-sw="anchorConfirm"' +
        (SW.anchor.confirmed ? " checked" : "") + (anchorName ? "" : " disabled") +
        "> 確認要把原圖的角色換成「" + esc(anchorName) + "」</label>";
    }
    html += '<p><button type="button" class="btn btn-soft" data-sw="advanced">' +
      (SW.advancedOpen ? "收起進階修正（選填）" : "進階修正（選填）") + "</button></p>";
    html += '<div class="sw-advanced"' + (SW.advancedOpen ? "" : " hidden") + ">";
    html += '<label class="sw-field">角色名稱（一般不用改） <input id="swAnchorName" data-sw="anchorName" type="text" maxlength="120" value="' +
      esc(SW.anchor.nameOverride || "") + '" placeholder="留空就用 LoRA 的觸發詞"></label>';
    html += '<label class="sw-field">其他你確認的外觀特徵（選填） <input id="swTraitsText" data-sw="anchorTraitsText" type="text" maxlength="300" value="' +
      esc(SW.anchor.traitsText || "") + '" placeholder="例如：blonde hair, purple eyes"></label>';
    html += '<p class="meta">兩項都可以不填；不填時只會更換角色名稱。</p>';
    html += "</div>";

    // ── 3. 差異預覽 ──
    html += "<h3>3. 差異預覽（還沒寫入任何東西）</h3>";
    const canPlan = !!(SW.targetName && SW.anchor.confirmed && anchorName);
    html += '<p><button type="button" class="btn btn-soft" data-sw="plan"' + (canPlan ? "" : " disabled") + ">產生預覽</button></p>";
    if (!plan) {
      html += '<p class="meta">先選 LoRA 並確認要換成哪個角色，再按「產生預覽」。</p>';
    } else {
      html += '<p class="meta">' + esc(swFriendlySummary(plan)) + "</p>";
      plan.blockReasons.forEach(r => {
        html += '<p class="ca-recon-warning" role="alert">' + esc(swFriendlyBlock(r)) + "</p>";
      });
      html += swGroup("replace", "會替換") + swGroup("add", "會新增") +
        swGroup("keep", "會保留") + swGroup(["review", "unknown"], "目前無法安全判斷");
      const view = window.SmartSwapCore.buildApplyView(plan, SW.input);
      html += '<section class="prompt-diff"><h3>套用後的正向標籤</h3><pre>' +
        esc(view.sel.map(e => e.t).join(", ") || "（沒有標籤）") + "</pre></section>";
      html += "<h3>補充描述</h3>";
      html += '<label class="sw-check"><input type="radio" name="swPos" data-sw="posSource" value="current"' +
        (SW.posSource === "current" ? " checked" : "") + "> 保留目前的補充描述</label>";
      html += '<pre class="sw-preview">' + esc(swCurrentPosText() || "（空的）") + "</pre>";
      html += '<label class="sw-check"><input type="radio" name="swPos" data-sw="posSource" value="history"' +
        (SW.posSource === "history" ? " checked" : "") + (info.extraAvailable ? "" : " disabled") +
        "> 改用原圖的補充描述</label>";
      html += '<pre class="sw-preview">' + (info.extraAvailable ? esc(info.extra || "（空的）") : "（這筆紀錄沒有可用的補充描述）") + "</pre>";
      html += '<section class="prompt-diff"><h3>最後會寫入的補充描述</h3><pre>' +
        esc(view.posText || "（空的）") + "</pre></section>";
      html += '<p class="meta">Negative Prompt 完全不處理，逐字不變。</p>';
      if (plan.targetLora.willEnableOnConfirm) {
        html += '<p class="meta">確認後才會啟用這個 LoRA；取消不會動到它。</p>';
      }
      if (SW.stale) {
        html += '<p class="ca-recon-warning" role="alert">' +
          esc(SW.staleReason || "資料在預覽期間改變了，請按「產生預覽」重新看一次。") + "</p>";
      }
    }
    html += '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>取消</button>' +
      '<button type="button" class="btn btn-primary" data-sw="apply"' +
      (!plan || !plan.autoApplicable || SW.stale ? " disabled" : "") + ">確認套用</button></div>";
    body.innerHTML = html;
    body.scrollTop = sc;
  }
  function swOnClick(e) {
    const b = e.target.closest && e.target.closest("[data-sw]");
    if (!b || !SW.active) return;
    const kind = b.dataset.sw;
    if (kind === "plan") { swReadForm(); swPlan(); }
    else if (kind === "apply") swApply();
    else if (kind === "advanced") { SW.advancedOpen = !SW.advancedOpen; swRender(); }
    else if (kind === "addAuthor") {
      const item = swTargetItem(SW.targetName);
      if (!item) return;
      loraAddAuthorWords(item.name, loraUnaddedSuggestions(item), "Civitai");
      swRender();
    }
  }
  function swOnChange(e) {
    if (!SW.active || SW.applying) return;
    const el = e.target, kind = el && el.dataset ? el.dataset.sw : "";
    if (!kind) return;
    if (kind === "target") {
      const next = el.value || "";
      if (next !== SW.targetName) {
        // 舊目標的身份確認、特徵與勾選全部作廢；新 LoRA 必須重新確認，不可沿用。
        SW.targetName = next;
        SW.anchor = { name: "", nameOverride: "", traits: [], triggerTraits: [], traitsText: "", confirmed: false };
        SW.overrides = new Map();
        SW.plan = null;
        SW.input = null;
        SW.fingerprint = "";
        SW.stale = false;
      }
      swRender(); return;
    }
    // 自由文字特徵：使用者確實動過欄位（失焦後的最終值）才更新狀態。
    if (kind === "anchorTraitsText") SW.anchor.traitsText = String(el.value || "");
    if (kind === "anchorName") SW.anchor.nameOverride = String(el.value || "");
    swReadForm();
    if (kind === "item") { SW.overrides.set(el.dataset.id, !!el.checked); swPlan(); return; }
    if (kind === "posSource") { swPlan(); return; }
    if (kind === "countAnswer") { if (SW.plan) swPlan(); else swRender(); return; }
    swRender();
  }
  function swOnInput(e) {
    if (!SW.active || SW.applying) return;
    const el = e.target, kind = el && el.dataset ? el.dataset.sw : "";
    // 自由文字特徵由 input 事件直接更新狀態；不重繪（重繪會打斷輸入）。
    if (kind === "anchorTraitsText") {
      SW.anchor.traitsText = String(el.value || "");
      swSyncAnchorTraits();
      return;
    }
    if (kind === "anchorName") {
      SW.anchor.nameOverride = String(el.value || "");
      swSyncAnchorTraits();
      return;
    }
  }
  /* ── 套用交易：準備 → 寫入 → 讀回驗證 → 失敗則回復 ────────────────
     localStorage 沒有跨 key 的原子交易；這裡用「快照 + 最小寫入 + 讀回驗證 +
     補償式回復」達到本機可接受的可靠性。任何失敗都不宣稱已套用。 */
  // 讀取結果必須分清楚三種情形：讀到 null（key 不存在）、讀到字串、讀取例外。
  // 讀取例外不可被當成 null，否則會把「讀不到」誤判成「不存在」，
  // 進而在回復時把原本存在的值清掉。
  function swRawRead(key) {
    try {
      const v = localStorage.getItem(key);
      return { ok: true, value: (v === undefined) ? null : v };
    } catch (e) {
      return { ok: false, value: null, error: String((e && e.message) || e) };
    }
  }
  function swRawSet(key, raw) {
    try {
      if (raw === null || raw === undefined) {
        if (typeof localStorage.removeItem === "function") localStorage.removeItem(key);
        return true;
      }
      localStorage.setItem(key, String(raw));
      return true;
    } catch (e) { return false; }
  }
  // 交易會碰到的四個 key：快照、回復與回復後的讀回比對都以此為準。
  const SW_SNAPSHOT_KEYS = ["sel", "ui.extra", "ui.loras", "ui.loras.migrationBackup"];
  function swPrepare() {
    // 快照的 key 名稱必須與 localStorage 的 key 完全一致，
    // 否則回復後的逐 key 讀回比對會拿到 undefined 而誤判回復失敗。
    const raw = {};
    // 必要快照讀取失敗時立刻中止：不可把讀取例外當成 null 繼續交易，
    // 也不可因為讀不到就去清空原本存在的 key。
    for (const k of SW_SNAPSHOT_KEYS) {
      const rd = swRawRead(k);
      if (!rd.ok) {
        const err = new Error("snapshot-read-failed:" + k);
        err.snapshotKey = k;
        err.cause = rd.error;
        throw err;
      }
      raw[k] = rd.value;
    }
    return {
      raw: raw,
      memSel: window.Tags.snapshot(),
      memLoras: JSON.parse(JSON.stringify(Array.isArray(S.loras) ? S.loras : [])),
      domPos: swCurrentPosText()
    };
  }
  function swCommit(view, enableNeeded) {
    const written = [];
    // 1) LoRA：最容易失敗，先做。
    if (enableNeeded) {
      S.loras = loraSet(S.loras, SW.targetName, { enabled: true });
      if (!loraSave()) throw new Error("lora-save-failed");
      written.push("loras");
    }
    // 2) 補充描述
    try { localStorage.setItem("ui.extra", view.posText); }
    catch (e) { throw new Error("extra-write-failed"); }
    written.push("extra");
    // 3) 標籤選取：只寫 sel，不動其他偏好。
    const r = window.Tags.replaceSelection(view.sel);
    if (!r || r.ok !== true) throw new Error("sel-write-failed");
    written.push("sel");
    return written;
  }
  function swVerify(view, enableNeeded, written) {
    // 標籤選取
    if (written.indexOf("sel") >= 0) {
      const rdSel = swRawRead("sel");
      if (!rdSel.ok) throw new Error("sel-readback-failed");
      let parsed = null;
      try { parsed = JSON.parse(rdSel.value == null ? "null" : rdSel.value); } catch (e) { parsed = null; }
      if (!Array.isArray(parsed)) throw new Error("sel-readback-failed");
      const want = view.sel.map(x => [x.t, x.w]);
      const got = parsed.map(x => [x && x.t, x && x.w]);
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error("sel-readback-mismatch");
    }
    // 補充描述
    if (written.indexOf("extra") >= 0) {
      const rdExtra = swRawRead("ui.extra");
      if (!rdExtra.ok) throw new Error("extra-readback-failed");
      const a = String(rdExtra.value == null ? "" : rdExtra.value);
      const b = String(view.posText == null ? "" : view.posText);
      if (a !== b) throw new Error("extra-readback-mismatch");
    }
    // LoRA：以內容語意確認，不比對位元組。
    if (written.indexOf("loras") >= 0) {
      const rdLoras = swRawRead("ui.loras");
      if (!rdLoras.ok) throw new Error("loras-readback-failed");
      let obj = null;
      try { obj = rdLoras.value == null ? null : JSON.parse(rdLoras.value); } catch (e) { obj = null; }
      if (!obj || obj.v !== 2 || !Array.isArray(obj.items)) throw new Error("loras-readback-failed");
      const hit = obj.items.find(it => it && it.name === SW.targetName);
      if (!hit || hit.enabled !== true) throw new Error("loras-readback-mismatch");
    }
  }
  function swRollback(snap) {
    const issues = [];
    // 標籤選取：儲存值與記憶體一起回復
    let r = null;
    try { r = window.Tags.restoreSelectionRaw(snap.raw["sel"], snap.memSel); }
    catch (e) { r = null; }
    if (!r || r.ok !== true) issues.push("sel");
    // 補充描述
    if (!swRawSet("ui.extra", snap.raw["ui.extra"])) issues.push("extra");
    // LoRA 設定與遷移備份
    if (!swRawSet("ui.loras", snap.raw["ui.loras"])) issues.push("loras");
    if (!swRawSet("ui.loras.migrationBackup", snap.raw["ui.loras.migrationBackup"])) issues.push("loras-backup");
    // 記憶體與畫面
    S.loras = JSON.parse(JSON.stringify(snap.memLoras));
    const p = $("pos");
    if (p) p.value = snap.domPos;
    try { renderLoraSelected(); renderLoraPick(); renderLoraTriggers(); } catch (e) { /* ignore */ }
    try { updateWarn(); } catch (e) { /* ignore */ }
    // 讀回驗證回復結果：四個 key 都要「成功讀到」才比對。
    // 讀取例外或值不一致，一律算回復失敗，不可宣稱回復成功。
    SW_SNAPSHOT_KEYS.forEach(k => {
      const rd = swRawRead(k);
      if (!rd.ok) { issues.push(k + "-read-failed"); return; }
      if (rd.value !== snap.raw[k]) issues.push(k + "-verify");
    });
    return { ok: issues.length === 0, issues: issues };
  }
  function swApply() {
    if (!SW.active || !SW.plan || SW.applying) return;
    const plan = SW.plan;
    if (!plan.autoApplicable) { toast("目前來源不安全，不能自動套用", "warn"); return; }
    if (S.running || S.starting) { toast("現在正在生圖，請等這次生成結束再套用", "warn"); return; }
    if (SW.stale || swFingerprint() !== SW.fingerprint) {
      // 最後一道閘門：指紋不一致就擋下，並說明是哪一塊變了（不寫入任何資料）。
      SW.stale = true;
      SW.staleReason = swStaleReason();
      toast("資料已變更，請重新產生預覽後再套用", "warn");
      swRender();
      return;
    }
    const view = window.SmartSwapCore.buildApplyView(plan, SW.input);
    if (!view.applyable) { toast("目前來源不安全，不能自動套用", "warn"); return; }
    const item = swTargetItem(SW.targetName);
    if (!item) { SW.stale = true; toast("目標 LoRA 已不存在，請重新選擇", "warn"); swRender(); return; }
    if (S.loraMigrationBlocked) { toast("LoRA 資料尚未完成安全遷移，未寫入任何內容", "err"); return; }
    const before = window.Tags.snapshot();
    const sameSel = JSON.stringify(before.map(x => [x.t, x.w])) ===
      JSON.stringify(view.sel.map(x => [x.t, x.w]));
    const currentPos = swCurrentPosText();
    const enableNeeded = plan.targetLora.willEnableOnConfirm && item.enabled === false;
    // 沒有任何正向變更時不獨自啟用 LoRA，避免「只開了一條 LoRA」的半套狀態。
    if (sameSel && view.posText === currentPos) {
      toast("沒有可套用的變更", "warn"); return;
    }
    SW.applying = true;
    try {
      SW.anchor.name = swEffectiveAnchorName();
      // 快照必須在 try 內準備：快照失敗時還沒寫入任何東西，
      // 也不能對一份從未成功建立的快照做回復。
      let snap = null;
      try {
        snap = swPrepare();
      } catch (e) {
        SW.stale = true;
        toast("讀不到目前的資料，已中止套用，沒有寫入任何東西。請重新整理頁面後再試", "err", 9000);
        try { swRender(); } catch (e2) { /* ignore */ }
        return;
      }
      let written = [];
      try {
        written = swCommit(view, enableNeeded);
        swVerify(view, enableNeeded, written);
      } catch (e) {
        const rb = swRollback(snap);
        SW.stale = true;
        if (rb.ok) {
          toast("套用沒有完成，資料已回復原狀，請重新預覽後再試", "err", 6000);
        } else {
          toast("套用失敗，而且資料回復狀態無法確認。請重新整理頁面確認標籤與 LoRA 設定後再操作", "err", 9000);
        }
        try { swRender(); } catch (e2) { /* ignore */ }
        return;
      }
      // 全部讀回驗證通過，才同步畫面並收工。
      const p = $("pos");
      if (p) p.value = view.posText;
      if (enableNeeded) {
        try { renderLoraSelected(); renderLoraPick(); renderLoraTriggers(); } catch (e) { /* ignore */ }
      }
      updateWarn();
      closeModal(); closeLightbox();
      toast("已套用換角：替換 " + plan.counts.replace + "、新增 " + plan.counts.add +
        "；補充描述已按你選的來源寫入", "ok");
    } finally {
      // 無論成功或失敗，套用狀態都必須確實恢復，畫面才不會卡住不能操作。
      SW.applying = false;
    }
  }
  /* ==== SMART_SWAP_UI_END ==== */
  function confirmDelete(it) {
    if (!it) return;
    if (!S.outOk) {
      openModal("無法刪除圖片", `
        <p>還沒有設定輸出資料夾，所以不能刪圖（避免刪到其他資料夾）。</p>
        <p>請在右欄「輸出設定」按「設定資料夾」，指定你的 ComfyUI 輸出資料夾；也可以在啟動前設定 COMFY_OUTPUT_DIR。</p>
        <div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-close>知道了</button>
          <button type="button" class="btn btn-primary" id="btnGoSetOutput">去設定</button>
        </div>`);
      $("btnGoSetOutput").onclick = () => { closeModal(); openOutputDirModal(); };
      return;
    }
    openModal("刪除這張圖？", `
      <div class="del-preview"><img src="${esc(it.url)}" alt=""></div>
      <p class="del-name">${esc(it.filename)}</p>
      <p>圖片會移到 Windows 資源回收筒（之後還能還原），歷史紀錄也會一起移除。若回收筒失敗，圖片與紀錄都會保留。</p>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>取消</button>
        <button type="button" class="btn btn-danger" id="btnDoDelete">刪除</button>
      </div>`);
    $("btnDoDelete").onclick = () => { closeModal(); doDelete(it); };
  }

  // 從歷史、舞台、燈箱一起移除，避免留下破圖
  function dropImages(urls) {
    const gone = new Set(urls);
    S.hist = S.hist.filter(it => !gone.has(it.url));
    S.gallery = S.gallery.filter(it => !gone.has(it.url));
    saveJSON("ui.gallery", S.gallery);

    S.results = S.results.filter(it => !gone.has(it.url));
    if (!S.running) {
      if (!S.results.length && S.gallery.length) {
        const lastAt = S.gallery[0].at;
        S.results = S.gallery.filter(g => g.at === lastAt);
      }
      if (S.results.length) renderResults(S.results);
      else showStage("empty");
    }
    renderHistory();

    if (!$("lightbox").hidden) {
      const lb = S.lbList.filter(it => !gone.has(it.url));
      if (!lb.length) closeLightbox();
      else {
        S.lbList = lb;
        S.lbIndex = Math.min(S.lbIndex, lb.length - 1);
        paintLightbox();
      }
    }
  }

  async function removeHistoryItem(it) {
    if (!it || !it.image_id) { toast("這筆還沒有正式入庫，無法移除索引。", "warn"); return; }
    try {
      await historyWrite("/api/history/" + encodeURIComponent(it.image_id) + "/remove", {});
      dropImages([it.url]);
      toast("已從歷史移除；圖片、收藏、標籤與備註都保留。", "ok");
    } catch (e) {
      toast("移除失敗：" + (e.message || e), "err", 6000);
    }
  }

  async function doDelete(it) {
    if (it.image_id) {
      try {
        const j = await historyWrite(
          "/api/history/" + encodeURIComponent(it.image_id) + "/delete", {});
        dropImages([it.url]);
        toast(j.status === "already_gone" ? "圖片已不存在" : "已刪除，檔案在資源回收筒", "ok");
      } catch (e) {
        toast("刪不掉：" + (e.message || e) + "。圖片與紀錄都保留。", "err", 5000);
      }
      return;
    }
    const q = itemQuery(it);
    try {
      const r = await fetch("/api/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: it.filename,
          subfolder: q.get("subfolder") || "",
          type: q.get("type") || "output"
        })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok !== true) throw new Error(j.error || ("HTTP " + r.status));
      if (j.status !== "deleted" && j.status !== "already_gone")
        throw new Error(j.error || "後端沒有明確回報刪除結果");
      dropImages([it.url]);
      toast(j.status === "already_gone" ? "圖片已不存在，已從紀錄移除"
        : (j.recycled ? "已刪除，檔案在資源回收筒" : "已刪除"), "ok");
    } catch (e) {
      toast("刪不掉：" + (e.message || e) + "。圖片與紀錄都保留。", "err", 5000);
    }
  }


  function openModal(title, html) {
    const mb = $("modalBody");
    if (mb && mb.classList) mb.classList.remove("ru-modal");
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = html;
    openDialog($("modal"), closeModal, $("modalBody").querySelector("button"));
  }

  function closeModal() {
    if (SW.active) swClose();
    RU = null;          // 關掉狀態還原視窗就清掉可調整狀態
    const mb = $("modalBody");
    if (mb && mb.classList) mb.classList.remove("ru-modal");
    S.histModalOpen = false;
    if (PV) {
      const main = $("pvMain");
      if (main) { main.onerror = null; main.removeAttribute("src"); }
      const strip = $("pvStrip");
      if (strip) strip.onclick = null;
      PV = null;
    }
    closeDialog($("modal"));
  }

  // 輸出資料夾：由後端驗證並保存，前端只負責輸入完整路徑
  function openOutputDirModal() {
    openModal("設定輸出資料夾", `
      <p class="meta">貼上你的 ComfyUI 輸出資料夾完整路徑。瀏覽器無法取得本機完整路徑，請直接輸入或貼上。</p>
      <input id="outDirInput" type="text" value="${esc(S.outDir || "")}" placeholder="例如 C:\\Users\\YourName\\ComfyUI\\output" autocomplete="off" spellcheck="false">
      <p class="meta" id="outDirHint">${S.outOk
        ? "資料夾必須已存在且可寫入；設定後立即生效，若無法永久保存會明確告知。"
        : "請貼上你的 ComfyUI 輸出資料夾完整路徑；資料夾必須已存在且可寫入。設定後立即生效，若無法永久保存會明確告知。"}</p>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>取消</button>
        <button type="button" class="btn btn-primary" id="btnSaveOutputDir">儲存</button>
      </div>`);
    const input = $("outDirInput");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    const save = async () => {
      const path = input.value.trim();
      if (!path) { toast("請輸入資料夾路徑", "warn"); return; }
      const hint = $("outDirHint");
      try {
        const r = await fetch("/api/output-dir", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-SimpleUI": "1" },
          body: JSON.stringify({ path })
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) {
          hint.textContent = j.error || ("設定失敗（HTTP " + r.status + "）");
          return;
        }
        const st = await fetch("/api/status", { cache: "no-store" }).then(x => x.json());
        applyOutputStatus(st);
        if (j.persisted === false) {
          // 本次已生效，但保存失敗：不可顯示「永久保存成功」，讓使用者看到完整訊息
          hint.textContent = j.warning || "已即時生效，但無法永久保存，重新啟動後可能失效。";
          toast("輸出資料夾已即時生效，但無法永久保存（重啟後可能失效）", "warn", 6000);
          return;
        }
        closeModal();
        toast("輸出資料夾已設定並保存", "ok");
      } catch (e) {
        hint.textContent = "無法連到本機服務：" + (e.message || e);
      }
    };
    $("btnSaveOutputDir").onclick = save;
    input.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); save(); } };
  }

  // 提示詞逐詞呈現：LoRA 觸發詞標出屬於哪一支 LoRA（來源旗標沿用第一階段既有的 entry.lora）。
  // 這只是顯示層的說明，送進模型的文字仍然是乾淨的觸發詞本身。
  function promptTokenView(composed) {
    const items = (composed.result.effective || []).map(x => ({
      token: x.token,
      kind: x.kind,
      lora: x.lora == null ? "" : String(x.lora)
    }));
    if (!items.length) return "";
    const loraName = name => {
      const it = (S.loras || []).find(x => x && x.name === name);
      return (it && it.display) || name || "未標名 LoRA";
    };
    const chips = items.map(it => {
      const isTrig = it.kind === "lora-trigger";
      const label = isTrig ? it.lora : "";
      return `<span class="ptok${isTrig ? " ptok-lora" : ""}">${esc(it.token)}${
        isTrig ? `<i class="ptok-src" title="來自 LoRA：${esc(loraName(label))}">${esc(loraName(label))}</i>` : ""
      }</span>`;
    }).join("");
    return `<div class="prompt-tokens">${chips}</div>`;
  }

  function showPromptModal() {
    const composed = composeCurrentPrompt();
    const p = composed.result.pos;
    const neg = composed.result.neg;
    const loras = loraSnapshot(S.loras);
    const conflicts = composed.result.conflicts || [];
    const groups = composed.result.loraGroups || [];
    const posLabel = composed.result.loraTriggerPos === "end" ? "最後" : "前面";
    openModal("完整提示詞", `
      <p class="meta" style="margin-bottom:8px">這就是真正送進模型的內容（正面 ${p.split(",").filter(x => x.trim()).length} 個標籤）。</p>
      ${loras.length ? `<p class="meta" style="margin-bottom:8px">角色 LoRA：${loras.map(l => esc(l.display) + " × " + l.strength.toFixed(2)).join("、")}</p>` : ""}
      ${groups.length ? `<p class="meta" style="margin-bottom:8px">LoRA 觸發詞位置：${posLabel}（${groups.map(g => esc((S.loras || []).find(x => x && x.name === g.name) ? ((S.loras || []).find(x => x.name === g.name).display || g.name) : g.name) + "：" + g.words.join("、")).join("；")}）</p>` : ""}
      ${conflicts.length ? `<h3>生成前的提醒（只是提醒，不會擋生成）</h3><div class="prompt-box">${conflicts.map(c => esc(c.why)).join("<br>")}</div>` : ""}
      ${p ? promptTokenView(composed) : ""}
      <div class="prompt-box prompt-final">${p ? esc(p) : "（空的）"}</div>
      ${neg ? `<h3>負面提示詞</h3><div class="prompt-box">${esc(neg)}</div>` : ""}
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>關閉</button>
        <button type="button" class="btn btn-soft" id="btnCopyPrompt">複製提示詞</button>
      </div>`);
    const cp = $("btnCopyPrompt");
    if (cp) cp.onclick = async () => {
      try {
        await navigator.clipboard.writeText(p);
        toast("已複製", "ok");
      } catch (e) {
        toast("複製失敗，請手動選取", "warn");
      }
    };
  }

  /* ── 角色 LoRA：選取、權重、觸發詞 ─────────────────────── */
  const LORA = { filter: "", active: null, editing: -1 };
  const loraRecyclePending = new Set();
  let loraListReq = null;
  // 版本網址輸入框的暫存（重新繪製面板時不遺失），不進 localStorage
  const cvInputs = {};
  // Civitai 建議詞讀取：每個 LoRA 的請求世代序號 + 進行中請求。
  // seq 遞增辨識每次獨立操作（取消連結也會遞增），只有序號仍最新的回應才可更新狀態；
  // pending 用於防重複，避免同一 LoRA 同一版本的相同請求重複發送。皆不進 localStorage。
  const civReqSeq = {};
  const civReqPending = {};

  function loraItem(name) {
    const i = loraFind(S.loras, name);
    return i >= 0 ? S.loras[i] : null;
  }

  function loraInfo(name) {
    const k = String(name || "").toLowerCase();
    return S.loraList.find(x => x.name.toLowerCase() === k) || null;
  }

  function loraSave() {
    if (S.loraMigrationBlocked) {
      toast(S.loraMigrationResult && S.loraMigrationResult.message || "LoRA 資料尚未安全遷移，暫時無法保存。", "err", 6500);
      return false;
    }
    const saved = window.LoraMigration.saveState(localStorage, { items: S.loras }, loraSerialize);
    S.loraMigrationResult = saved;
    if (!saved.ok) toast(saved.message, "err", 6500);
    renderLoraBackupNotice();
    // 瀏覽器存檔成功後，同步一份到本機伺服器（fire-and-forget）。
    // 瀏覽器資料不見時可由此還原；伺服器沒有回應也不影響本機操作。
    if (saved.ok) loraSyncServer();
    // LoRA 設定真的變了（觸發詞、權重、啟用狀態…）→ 通知外面。
    // 智慧換角靠這個事件知道「目標 LoRA 變了」，預覽必須重新產生。
    if (saved.ok) {
      try { window.dispatchEvent(new CustomEvent("lora:change", { detail: { source: "save" } })); }
      catch (e) { /* 沒有監聽者就算 */ }
    }
    return saved.ok;
  }

  /* ── LoRA 設定的伺服器端副本 ──────────────────────────────
     瀏覽器 localStorage 的 ui.loras 是唯一真相；這裡另存一份到本機伺服器
     （DATA_DIR/lora_settings.json），當瀏覽器資料不見或被清掉時可一鍵還原。
     完全 fire-and-forget：伺服器沒開、離線或失敗都不影響本機任何操作。 */
  const LORA_SYNC = { pending: false, timer: null, serverFound: false, serverItems: null, checked: false, dismissed: false };

  function loraSyncServer() {
    try {
      if (LORA_SYNC.pending) return;
      LORA_SYNC.pending = true;
      fetch("/api/lora-settings", {
        method: "PUT", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-SimpleUI": "1" },
        body: JSON.stringify({ items: loraSerialize(S.loras).items })
      }).catch(() => { /* 伺服器沒開就算了，不影響本機 */ })
        .finally(() => { LORA_SYNC.pending = false; });
    } catch (e) { LORA_SYNC.pending = false; }
  }

  // 啟動自我檢查：localStorage 的 ui.loras 不存在或為空、而伺服器端有存檔
  // → 在 LoRA 視窗顯示可忽略的提示與還原按鈕（不阻擋任何操作）。
  function loraCheckServerBackup() {
    fetch("/api/lora-settings", { cache: "no-store" })
      .then(async r => {
        if (!r.ok) return null;
        const j = await r.json();
        return (j && j.ok) ? j : null;
      })
      .then(j => {
        if (!j) return;
        LORA_SYNC.checked = true;
        LORA_SYNC.serverFound = j.found === true;
        LORA_SYNC.serverItems = Array.isArray(j.items) ? j.items : [];
        // 本機有東西就不提示（避免騷擾）
        const localHas = Array.isArray(S.loras) && S.loras.length > 0;
        if (localHas || !LORA_SYNC.serverFound || !LORA_SYNC.serverItems.length) {
          renderLoraRestoreNotice();
          return;
        }
        renderLoraRestoreNotice();
      })
      .catch(() => { /* 離線就不提示 */ });
  }

  function renderLoraRestoreNotice() {
    const box = $("loraRestoreNotice");
    if (!box) return;
    const show = LORA_SYNC.serverFound && !LORA_SYNC.dismissed &&
      Array.isArray(S.loras) && S.loras.length === 0 &&
      Array.isArray(LORA_SYNC.serverItems) && LORA_SYNC.serverItems.length > 0;
    if (!show) { box.hidden = true; box.replaceChildren(); return; }
    const n = LORA_SYNC.serverItems.length;
    box.hidden = false;
    box.innerHTML = `<div class="lora-backup-head">LoRA 設定似乎不見了</div>
      <p>瀏覽器裡沒有 LoRA 設定，但本機伺服器還留著一份（${n} 個 LoRA，含作者建議觸發詞）。要還原嗎？</p>
      <p class="lora-backup-actions">
        <button type="button" class="btn btn-soft btn-sm" data-lora-restore="yes">還原 LoRA 設定</button>
        <button type="button" class="btn btn-ghost btn-sm" data-lora-restore="no">先不用</button>
      </p>`;
  }

  // 還原前先備份目前 localStorage 內容（寫進既有備份鍵，不新增 ui.* 鍵）
  async function loraRestoreFromServer() {
    if (!Array.isArray(LORA_SYNC.serverItems) || !LORA_SYNC.serverItems.length) {
      toast("伺服器端沒有可還原的 LoRA 設定。", "warn");
      return;
    }
    const items = loraParseItems({ v: 2, items: LORA_SYNC.serverItems });
    if (!items.length) { toast("伺服器端的 LoRA 設定無法解析，沒有覆蓋任何東西。", "err", 6500); return; }
    // 先把目前 localStorage 的原始內容備份起來（既有備份鍵）
    let currentRaw = null;
    try { currentRaw = localStorage.getItem("ui.loras"); } catch (e) { currentRaw = null; }
    if (currentRaw) {
      try {
        window.LoraMigration.writeRequests(localStorage, [{
          reason: "quarantine", itemName: null,
          payload: { kind: "raw-json", value: currentRaw },
          note: "還原伺服器端 LoRA 設定前，自動備份原本的本機內容。"
        }], items.length);
      } catch (e) { /* 備份失敗不擋還原 */ }
    }
    const saved = window.LoraMigration.saveState(localStorage, { items: items }, loraSerialize);
    if (!saved.ok) { toast(saved.message || "還原失敗，原本的資料沒有變動。", "err", 6500); return; }
    S.loras = items;
    S.loraMigrationResult = saved;
    S.loraMigrationBlocked = false;
    S.loraCiv = {};
    if (LORA.active && !loraItem(LORA.active)) { LORA.active = null; LORA.editing = -1; }
    LORA_SYNC.dismissed = true;
    renderLoraRestoreNotice();
    renderLoraBackupNotice();
    renderLoraSelected();
    renderLoraPick();
    renderLoraTriggers();
    toast("已從伺服器還原 LoRA 設定（含作者建議觸發詞）。", "ok", 4500);
  }

  function renderLoraBackupNotice() {
    const box = $("loraBackupNotice");
    if (!box) return;
    const parsed = window.LoraMigration.parseBackup(localStorage);
    if (parsed.error) {
      box.hidden = false;
      box.innerHTML = `<div class="lora-backup-head">遷移備份狀態無法讀取</div><p>${esc(parsed.error.message)}</p>`;
      return;
    }
    const records = parsed.value.backups.filter(window.LoraMigration.validateRecord);
    if (!records.length) { box.hidden = true; box.replaceChildren(); return; }
    const canConfirm = !S.loraMigrationBlocked && S.loraMigrationResult && S.loraMigrationResult.ok;
    box.hidden = false;
    box.innerHTML = `<div class="lora-backup-head">LoRA 遷移備份：${records.filter(x => x.status === "pending").length} 筆待確認</div>` +
      (S.loraMigrationBlocked && S.loraMigrationResult ? `<p>${esc(S.loraMigrationResult.message)} 目前不會覆寫原始資料；重新整理可重試遷移。</p>` : "") +
      records.map(x => {
        const words = x.payload.kind === "item" && x.payload.value.triggers;
        const canRestore = canConfirm && x.status === "pending" && x.itemName && loraFind(S.loras, x.itemName) >= 0 &&
          Array.isArray(words) && words.every(w => typeof w === "string");
        return `<div class="lora-backup-row"><span><b>${x.status === "pending" ? "待確認" : x.status === "confirmed" ? "已確認" : "已捨棄"}</b> · ${esc(x.itemName || "整份資料")} · ${esc(x.reason)}</span>` +
          (x.status === "pending" && canConfirm ? `<span class="lora-backup-actions">${canRestore ? `<button type="button" class="btn btn-ghost btn-sm" data-backup-restore="${esc(x.backupId)}">還原舊詞</button>` : ""}<button type="button" class="btn btn-soft btn-sm" data-backup-confirm="${esc(x.backupId)}">保留目前結果</button></span>` : "") +
          `</div>`;
      }).join("");
  }

  function confirmLoraBackup(backupId, restoreOldWords) {
    if (S.loraMigrationBlocked || !S.loraMigrationResult || !S.loraMigrationResult.ok) {
      toast("遷移結果尚未成功保存，現在不能確認。", "err", 6500);
      return;
    }
    if (restoreOldWords) {
      const current = window.LoraMigration.parseBackup(localStorage);
      const record = current.error ? null : current.value.backups.find(x => x.backupId === backupId && x.status === "pending");
      const words = record && record.payload && record.payload.kind === "item" && record.payload.value && record.payload.value.triggers;
      const index = record && record.itemName ? loraFind(S.loras, record.itemName) : -1;
      if (!Array.isArray(words) || !words.every(w => typeof w === "string") || index < 0) {
        toast("這筆備份沒有可還原的舊詞，原設定與備份都保留。", "err", 6500);
        return;
      }
      const next = S.loras.slice();
      next[index] = Object.assign({}, next[index], { triggers: loraCleanTriggerList(next[index].triggers.concat(words)) });
      const savedState = window.LoraMigration.saveState(localStorage, { items: next }, loraSerialize);
      if (!savedState.ok || !savedState.verified) { toast(savedState.message, "err", 6500); return; }
      S.loras = next;
      S.loraMigrationResult = savedState;
      renderLoraSelected(); renderLoraPick(); renderLoraTriggers();
    }
    const saved = window.LoraMigration.confirmBackup(localStorage, backupId);
    S.loraMigrationResult = saved.ok ? S.loraMigrationResult : saved;
    renderLoraBackupNotice();
    toast(saved.ok ? "已確認目前的 LoRA 遷移結果；備份仍保留。" : saved.message, saved.ok ? "ok" : "err", 6500);
  }

  // 清單還沒載入時不亂標「找不到」，避免 ComfyUI 暫時離線就嚇使用者
  function loraAvailable(name) {
    if (S.loraListState !== "ready") return true;
    return !!loraInfo(name);
  }

  function translateLoraError(e) {
    const m = String((e && e.message) || e || "");
    if (/failed to fetch|networkerror|load failed|aborterror/i.test(m))
      return "無法連到本機生圖服務，請確認 simple_ui 還開著，再按「重新整理」。";
    return m || "讀不到 LoRA 清單，請稍後再按「重新整理」。";
  }

  // API 資料格式統一的白話訊息（HTML、invalid JSON、缺欄位或型別錯誤都用它）
  const LORA_FORMAT_ERROR = "目前無法讀取 LoRA 清單，生圖服務回傳的資料格式不正確。請重新整理；如果持續發生，請重新啟動生圖介面後再試。";

  // 不是 JSON 就只說「格式不正確」：HTML fallback 只能證明回應不是預期 JSON，
  // 不能證明是「服務版本過舊」（可能是代理、錯誤頁或其他路由回應）。
  async function loraReadJSON(r) {
    const text = await r.text();
    try { return JSON.parse(text); }
    catch (e) { throw new Error(LORA_FORMAT_ERROR); }
  }

  function loraSubLabel(name) {
    return loraSub(name) || "根目錄";
  }

  // 作者建議觸發詞清單「顯示全部／收起」：純介面狀態。
  // 只放 sessionStorage（關掉分頁就消失），不進 LoRA 資料、不新增 ui.* localStorage 資料鍵。
  const LORA_SUG_EXPAND_KEY = "loraSugExpanded";
  function loraSugExpanded() {
    try { return sessionStorage.getItem(LORA_SUG_EXPAND_KEY) === "1"; }
    catch (e) { return false; }
  }
  function loraSugSetExpanded(v) {
    try {
      if (v) sessionStorage.setItem(LORA_SUG_EXPAND_KEY, "1");
      else sessionStorage.removeItem(LORA_SUG_EXPAND_KEY);
    } catch (e) { /* sessionStorage 不可用就只在本次頁面生效 */ }
  }

  // 重繪前存下捲動位置與焦點，重繪後還原。
  // 勾選／取消勾選會整個重畫 #loraList：捲動容器被重建 → scrollTop 歸零（畫面一直跳），
  // 剛點的那顆 checkbox 也失去焦點，連續勾選要重新找。
  function loraCaptureView() {
    const snap = { sug: [], outer: [], focus: null };
    const box = $("loraList");
    if (!box) return snap;
    Array.prototype.forEach.call(box.querySelectorAll(".lora-sug-list"), (el, i) => {
      snap.sug.push({ i: i, top: el.scrollTop });
    });
    // 外層捲動容器（右欄面板本身）也要留住位置，否則清單長度變化會把畫面拉回上方
    let p = box.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const st = window.getComputedStyle ? window.getComputedStyle(p) : null;
      const oy = st ? st.overflowY : "";
      if (oy === "auto" || oy === "scroll") snap.outer.push({ el: p, top: p.scrollTop });
      p = p.parentElement;
    }
    const a = document.activeElement;
    if (a && a.dataset && a.dataset.loraAct === "adopt-word") {
      const row = a.closest ? a.closest(".lora-row") : null;
      snap.focus = {
        name: row ? (row.dataset.name || "") : "",
        word: a.dataset.word || "",
        checked: !!a.checked
      };
    }
    return snap;
  }

  function loraRestoreView(snap) {
    if (!snap) return;
    const box = $("loraList");
    if (box) {
      const lists = box.querySelectorAll(".lora-sug-list");
      snap.sug.forEach(s => {
        const el = lists[s.i];
        if (el) el.scrollTop = s.top;
      });
    }
    snap.outer.forEach(o => {
      if (o.el && o.el.isConnected !== false) o.el.scrollTop = o.top;
    });
    if (snap.focus && snap.focus.word) {
      const q = v => (window.CSS && CSS.escape) ? CSS.escape(v) : String(v).replace(/"/g, '\\"');
      const sel = '.lora-row[data-name="' + q(snap.focus.name) + '"] input[data-lora-act="adopt-word"][data-word="' + q(snap.focus.word) + '"]';
      const el = document.querySelector(sel);
      if (el) {
        el.checked = snap.focus.checked;
        try { el.focus({ preventScroll: true }); }
        catch (e) { try { el.focus(); } catch (e2) { /* 忽略 */ } }
      }
    }
  }

  // 作者建議逐詞清單：每個詞都能單獨勾選加入「我的觸發詞」。
  // 服裝／配件類的詞另外標示，讓使用人不會在不知情下多帶一整套衣服。
  function loraRenderSuggestionList(it) {
    const rows = loraAuthorWordRows(it);
    if (!rows.length) return "";
    const items = rows.map(r => {
      const cat = triggerCategory(r.word);
      const label = (LORA_SUG_TAG_LABEL[cat.id] || "其他") + (cat.detail ? "・" + cat.detail : "");
      // 服裝／配件類要能一眼看出來：分類是 clothing，或語意屬性帶到服裝／配件
      const cloth = cat.id === "clothing" || /服裝|配件/.test(cat.detail || "");
      return `<label class="lora-sug-item${r.added ? " on" : ""}" title="${esc(r.word)}｜${esc(label)}${cloth ? "（服裝／配件類，勾了會影響角色穿著）" : ""}">
            <input type="checkbox" data-lora-act="adopt-word" data-src="${r.src}" data-g="${r.gi}" data-word="${esc(r.word)}"${r.added ? " checked" : ""}>
            <span class="lora-sug-w">${esc(r.word)}</span>
            <span class="lora-sug-tag${cloth ? " cloth" : ""}">${esc(label)}</span>
          </label>`;
    }).join("");
    const expanded = loraSugExpanded();
    return `<div class="lora-sug">
          <div class="lora-sug-head">作者建議觸發詞（勾選就加入「我的觸發詞」）<button type="button" class="lora-sug-expand" data-lora-act="toggle-sug" aria-expanded="${expanded ? "true" : "false"}">${expanded ? "收起" : "顯示全部"}</button></div>
          <div class="lora-sug-list${expanded ? " expanded" : ""}">${items}</div>
        </div>`;
  }

  // 我的觸發詞：每個詞標明是「我的」還是從作者建議來的，兩者不混在一起
  function loraRenderMyTriggers(it) {
    if (!it.triggers.length) return "";
    const chips = it.triggers.map(t => {
      const src = loraTriggerSourceLabel(it, t);
      return `<span class="lora-sug-item static" title="${esc(t)}｜${esc(src)}">
            <span class="lora-sug-w">${esc(t)}</span>
            <span class="lora-sug-tag${src === "我的" ? "" : " from-author"}">${esc(src)}</span>
          </span>`;
    }).join("");
    return `<div class="lora-sug">
          <div class="lora-sug-head">我的觸發詞（${it.autoTrigger ? "會帶進提示詞" : "不會自動帶進提示詞"}${it.noTriggerNeeded ? " · 已確認不需要觸發詞" : ""}）</div>
          <div class="lora-sug-list">${chips}</div>
        </div>`;
  }

  function renderLoraSelected() {
    // 重繪前後保留捲動位置與焦點（否則勾選後畫面會跳回上方、勾選框也掉焦點）
    const snap = loraCaptureView();
    loraRenderSelectedInner();
    loraRestoreView(snap);
  }

  function loraRenderSelectedInner() {
    const box = $("loraList");
    if (!box) return;
    const items = loraEnabled(S.loras);
    const count = $("loraCount");
    if (count) count.textContent = String(items.length);
    if (!items.length) {
      box.innerHTML = `<p class="lora-empty">還沒套用角色。按上面的「選擇」加入本機 LoRA。</p>`;
      return;
    }
    box.innerHTML = items.map(it => {
      const miss = !loraAvailable(it.name);
      const left = loraUnaddedSuggestionCount(it);
      const note = miss
        ? `<span class="lora-note bad">本機已找不到這個模型，生成前請移除</span>`
        : it.noTriggerNeeded
          ? `<span class="lora-note">已確認不需要觸發詞</span>`
          : left > 0
            ? `<span class="lora-note">還有 ${left} 個作者建議觸發詞未加入（勾選下面清單即可加入）</span>`
            : !it.triggers.length
              ? `<span class="lora-note">尚未確認觸發詞</span>`
              : `<span class="lora-note">${it.autoTrigger ? "觸發詞" : "觸發詞（不自動加入）"} ${it.triggers.length}</span>`;
      return `<div class="lora-row${miss ? " missing" : ""}" data-name="${esc(it.name)}">
        <div class="lora-row-top">
          <span class="lora-name" title="${esc(it.name)}">${esc(it.display)}</span>
          <button type="button" class="lora-x" data-lora-act="remove" title="移除這個角色" aria-label="移除 ${esc(it.display)}">×</button>
        </div>
        <span class="lora-sub" title="${esc(it.name)}">${esc(loraSubLabel(it.name))}</span>
        <div class="lora-row-ctl">
          <input type="range" min="${LORA_UI_MIN}" max="${LORA_UI_MAX}" step="0.05" value="${esc(it.strength)}" data-lora-act="strength" aria-label="${esc(it.display)} 權重">
          <input type="number" class="lora-num" min="${-LORA_LIMIT}" max="${LORA_LIMIT}" step="0.05" value="${esc(it.strength.toFixed(2))}" data-lora-act="strength-num" aria-label="${esc(it.display)} 權重數值">
        </div>
        ${note}
        ${it.triggers.length ? `<span class="lora-note">觸發詞帶入：${esc(triggerCategorySummary(it.triggers))}（共 ${it.triggers.length} 個）</span>` : ""}
        ${loraRenderMyTriggers(it)}
        ${loraRenderSuggestionList(it)}
      </div>`;
    }).join("");
  }

  function loraOnListInput(e) {
    const act = e.target && e.target.dataset ? e.target.dataset.loraAct : "";
    if (act !== "strength" && act !== "strength-num") return;
    const row = e.target.closest(".lora-row");
    if (!row) return;
    const v = loraWeight(e.target.value);
    if (act === "strength") {
      const num = row.querySelector('[data-lora-act="strength-num"]');
      if (num) num.value = v.toFixed(2);
    } else {
      const rng = row.querySelector('[data-lora-act="strength"]');
      if (rng) rng.value = String(Math.max(LORA_UI_MIN, Math.min(LORA_UI_MAX, v)));
    }
    S.loras = loraSet(S.loras, row.dataset.name, { strength: v });
  }

  function loraOnListChange(e) {
    const act = e.target && e.target.dataset ? e.target.dataset.loraAct : "";
    if (act === "strength" || act === "strength-num") { loraSave(); return; }
    if (act === "adopt-word") {
      const cb = e.target;
      const row = cb.closest ? cb.closest(".lora-row") : null;
      const name = row ? row.dataset.name : "";
      const word = cb.dataset.word || "";
      if (!name || !word) return;
      if (cb.checked) loraAdoptWord(name, word, cb.dataset.src, Number(cb.dataset.g));
      else loraUnadoptWord(name, word);
    }
  }

  // 勾選一個作者建議詞 → 加進「我的觸發詞」並記下來源
  function loraAdoptWord(name, word, src, gi) {
    const it = loraItem(name);
    if (!it) return;
    const plan = loraAddPlan(it.triggers, [word]);
    if (!plan.added) {
      toast(plan.room === 0
        ? `我的觸發詞已滿（${LORA_MAX_TRIGGERS} 個），請先移除一些再加入`
        : "這個詞已經在你的觸發詞裡", "warn");
      return;
    }
    const records = loraAdoptionRecordsFor(it, [word], src, gi, "word");
    S.loras = loraSet(S.loras, name, { triggers: plan.next, noTriggerNeeded: false, adoptionRecords: records });
    loraSave();
    renderLoraSelected(); renderLoraPick(); renderLoraTriggers();
    toast("已加入觸發詞：" + word, "ok", 1800);
  }

  // 取消勾選 → 從「我的觸發詞」移除這個詞（作者建議仍保留，只是不帶入提示詞）
  function loraUnadoptWord(name, word) {
    const it = loraItem(name);
    if (!it) return;
    const key = loraNorm(word);
    const next = loraCleanTriggerList(it.triggers).filter(t => loraNorm(t) !== key);
    const records = (Array.isArray(it.adoptionRecords) ? it.adoptionRecords : []).filter(r => r && r.wordKey !== key);
    S.loras = loraSet(S.loras, name, { triggers: next, adoptionRecords: records });
    loraSave();
    renderLoraSelected(); renderLoraPick(); renderLoraTriggers();
    toast("已從我的觸發詞移除：" + word, "ok", 1800);
  }

  function loraOnListClick(e) {
    // 「顯示全部／收起」：純介面狀態，切換後重畫清單（捲動位置會被還原）
    const tog = e.target.closest('[data-lora-act="toggle-sug"]');
    if (tog) {
      loraSugSetExpanded(!loraSugExpanded());
      renderLoraSelected();
      return;
    }
    const btn = e.target.closest('[data-lora-act="remove"]');
    if (!btn) return;
    const row = btn.closest(".lora-row");
    if (!row) return;
    const name = row.dataset.name;
    // 移除＝停用並保留權重／觸發詞，之後重新加入不用重設
    S.loras = loraSet(S.loras, name, { enabled: false });
    if (LORA.active && LORA.active.toLowerCase() === name.toLowerCase()) {
      LORA.active = null;
      LORA.editing = -1;
    }
    loraSave();
    renderLoraSelected();
    renderLoraPick();
    renderLoraTriggers();
    toast("已移除角色；你手動輸入的描述沒有被改動", "ok", 3200);
  }

  // 取最新清單；force=true 時即使已載入也重取。回傳 Promise<boolean>
  function refreshLoraList(force) {
    if (loraListReq) return loraListReq;
    if (!force && S.loraListState === "ready") return Promise.resolve(true);
    S.loraListState = "loading";
    S.loraListError = "";
    renderLoraPick();
    loraListReq = fetch("/api/loras", { cache: "no-store" })
      .then(async r => {
        const j = await loraReadJSON(r);
        if (!r.ok || !j || typeof j !== "object" || !j.ok) {
          // 後端有明確 code 時優先用它的白話訊息；沒有時依照 error code 給可理解的指示
          throw new Error((j && j.error) || (j && j.code === "COMFY_OFFLINE"
            ? "ComfyUI 沒有連線。請確認右上角狀態列顯示已連線，再按「重新整理」。"
            : "目前無法讀取 LoRA 清單，請重新整理；如果持續發生，請重新啟動生圖介面後再試。"));
        }
        // 成功的回應必須有 loras 陣列；缺欄位或型別錯誤不可冒充「正常空清單」
        if (!Array.isArray(j.loras)) throw new Error(LORA_FORMAT_ERROR);
        const seen = new Set();
        S.loraList = j.loras
          .filter(x => x && loraNameOk(x.name))
          .map(x => ({
            name: x.name,
            display: String(x.display || loraDisplay(x.name)),
            sub: String(x.sub || loraSub(x.name))
          }))
          .filter(x => {
            const k = x.name.toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        S.loraListState = "ready";
        return true;
      })
      .catch(e => {
        S.loraList = [];
        S.loraListState = "error";
        S.loraListError = translateLoraError(e);
        return false;
      })
      .finally(() => {
        loraListReq = null;
        renderLoraSelected();
        renderLoraPick();
      });
    return loraListReq;
  }

  async function verifySelectedLoras() {
    if (!loraEnabled(S.loras).length) return true;
    if (!(await refreshLoraList(true))) {
      toast("讀不到 LoRA 清單。請確認 ComfyUI 已連線（右上角狀態列），再按一次生成。", "warn", 7000);
      return false;
    }
    const missing = loraEnabled(S.loras).filter(l => !loraAvailable(l.name));
    renderLoraSelected();
    if (!missing.length) return true;
    const names = missing.map(l => l.display || loraDisplay(l.name)).join("、");
    toast(`找不到角色 LoRA：${names}。本機可能已刪除，請到右欄「角色 LoRA」移除後再生成。`, "err", 9000);
    return false;
  }

  function openLoraModal() {
    LORA.filter = "";
    $("loraSearch").value = "";
    if (!LORA.active) {
      const first = loraEnabled(S.loras)[0];
      LORA.active = first ? first.name : null;
    }
    renderLoraPick();
    renderLoraTriggers();
    renderLoraRestoreNotice();
    openDialog($("loraModal"), closeLoraModal, $("loraSearch"));
    refreshLoraList(true);
    loraCheckServerBackup();
  }

  function closeLoraModal() {
    LORA.editing = -1;
    closeDialog($("loraModal"));
  }

  /* ── LoRA 探索中心（Civitai 公開搜尋）───────────────────── */
  const CV = S.civitai;

  function cvCkptName() { return $("ckpt") ? ($("ckpt").value || "") : ""; }

  function cvTranslate(e) {
    const m = String((e && e.message) || e || "");
    if (/failed to fetch|networkerror|load failed|aborterror/i.test(m))
      return "連不到本機生圖服務，請確認簡單生圖還開著，再按一次「搜尋」。";
    return m || "搜尋失敗，請稍後再試一次。";
  }

  function cvAbort(which) {
    const key = which === "status" ? "statusReq" : "searchReq";
    try { if (CV[key]) CV[key].abort(); } catch (e) { /* ignore */ }
    CV[key] = null;
  }

  function cvLoadStatus(force) {
    const name = cvCkptName();
    if (!force && CV.ckptState === "ready" && CV.ckptName === cvStatusKey(name)) return;
    cvAbort("status");
    const seq = ++CV.statusSeq;
    CV.ckptName = cvStatusKey(name);
    CV.ckptState = "loading";
    CV.ckptError = "";
    renderExplore();
    if (!name) {
      CV.ckptState = "ready";
      CV.ckpt = { name: "", size: null, baseModel: null, confidence: "unknown", source: null, reason: "NO_CHECKPOINT" };
      renderExplore();
      return Promise.resolve();
    }
    const ctrl = new AbortController();
    CV.statusReq = ctrl;
    return fetch("/api/civitai/status?ckpt=" + encodeURIComponent(name),
                 { cache: "no-store", signal: ctrl.signal })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
        return j;
      })
      .then(j => {
        if (seq !== CV.statusSeq) return;
        CV.ckpt = j.checkpoint || null;
        CV.ckptState = "ready";
        CV.ckptError = j.error || "";
        renderExplore();
      })
      .catch(e => {
        if (seq !== CV.statusSeq || (e && e.name === "AbortError")) return;
        CV.ckpt = null;
        CV.ckptState = "error";
        CV.ckptError = cvTranslate(e);
        renderExplore();
      })
      .finally(() => { if (CV.statusReq === ctrl) CV.statusReq = null; });
  }

  function cvOnCkptChange() {
    CV.items = [];
    CV.nextCursor = null;
    CV.state = "idle";
    cvLoadStatus(true);
    renderExplore();
  }

  function cvSearchParams(cursor) {
    const p = new URLSearchParams();
    p.set("q", CV.query.trim());
    p.set("sort", CV.sort);
    p.set("period", CV.period);
    p.set("nsfw", CV.nsfw ? "1" : "0");
    if (cursor) p.set("cursor", cursor);
    return p.toString();
  }

  function cvRunSearch(reset) {
    try { if (CV.debounce) clearTimeout(CV.debounce); } catch (e) { /* ignore */ }
    CV.debounce = null;
    if (!CV.query.trim()) {
      CV.items = []; CV.nextCursor = null; CV.state = "idle"; CV.error = "";
      renderExplore();
      return Promise.resolve();
    }
    if (reset) {
      cvAbort("search");
      CV.items = [];
      CV.nextCursor = null;
      CV.state = "loading";
      CV.error = "";
    } else {
      if (CV.state === "loading" || !CV.nextCursor) return Promise.resolve();
      CV.state = "loading";
      CV.error = "";
    }
    const seq = ++CV.searchSeq;
    const cursor = reset ? "" : CV.nextCursor;
    renderExplore();
    const ctrl = new AbortController();
    CV.searchReq = ctrl;
    return fetch("/api/civitai/search?" + cvSearchParams(cursor),
                 { cache: "no-store", signal: ctrl.signal })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
        return j;
      })
      .then(j => {
        if (seq !== CV.searchSeq) return;
        const more = Array.isArray(j.items) ? j.items : [];
        CV.items = reset ? more : CV.items.concat(more);
        CV.nextCursor = j.nextCursor || null;
        CV.state = "ready";
        renderExplore();
      })
      .catch(e => {
        if (seq !== CV.searchSeq || (e && e.name === "AbortError")) return;
        CV.state = "error";
        CV.error = cvTranslate(e);
        renderExplore();
      })
      .finally(() => { if (CV.searchReq === ctrl) CV.searchReq = null; });
  }

  function cvQueueSearch() {
    try { if (CV.debounce) clearTimeout(CV.debounce); } catch (e) { /* ignore */ }
    CV.debounce = setTimeout(() => cvRunSearch(true), 280);
  }

  function cvSetDownload(vid, state, message) {
    CV.download = { vid, state, message };
    renderExplore();
  }

  // 下載成功後才把「同一版本」的作者建議寫入既有 ui.loras v2 結構。
  // 只動 authorSuggestions.civitai；個人觸發詞、autoTrigger、Prompt 與既有審核流程都不碰。
  function cvSaveDownloadedAuthor(name, vid, author) {
    const cur = loraItem(name);
    // 伺服器回空建議詞時（抓不到 trainedWords）不得覆蓋既有的非空建議詞
    const civ = loraDownloadedAuthorState(cur ? cur.authorSuggestions.civitai : null, vid, author);
    S.loras = loraSet(S.loras, name, { authorSuggestions: {
      local: cur ? cur.authorSuggestions.local : { groups: [] },
      civitai: civ
    }});
    loraSave();
    return civ.groups.length > 0;
  }

  const CV_DL_TIMEOUT_MS = 10 * 60 * 1000;
  let cvDlAbort = null, cvDlTimer = null, cvDlTimedOut = false;

  function cvCancelRequest(vid) {
    fetch("/api/civitai/download/cancel", {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-SimpleUI": "1" },
      body: JSON.stringify({ versionId: Number(vid) })
    }).catch(() => {});
  }

  function cvCancelDownload() {
    if (CV.download.state !== "loading" || !CV.download.vid) return;
    if (cvDlAbort) cvDlAbort.abort();
  }

  async function cvDownload(vid) {
    if (CV.download.state === "loading") {
      toast("已有下載正在進行，請等它完成或先按「取消下載」。", "warn", 4000);
      return;
    }
    const raw = String(vid || "");
    if (!/^\d{1,10}$/.test(raw)) return;
    const ctl = new AbortController();
    cvDlAbort = ctl;
    cvDlTimedOut = false;
    cvDlTimer = setTimeout(() => { cvDlTimedOut = true; ctl.abort(); }, CV_DL_TIMEOUT_MS);
    cvSetDownload(Number(raw), "loading", "正在從 Civitai 下載並安裝，請稍候…（可按「取消下載」停止）");
    try {
      const r = await fetch("/api/civitai/download/start", {
        method: "POST", cache: "no-store", signal: ctl.signal,
        headers: { "Content-Type": "application/json", "X-SimpleUI": "1" },
        body: JSON.stringify({ versionId: Number(raw) })
      });
      const j = await loraReadJSON(r);
      if (!r.ok || !j || j.ok !== true) throw new Error((j && j.error) || ("HTTP " + r.status));
      const name = String((j.file && j.file.name) || "");
      if (!loraNameOk(name)) throw new Error("模型已安裝，但回傳的名稱不正確。請按「角色 LoRA」視窗的「重新整理」確認。");
      cvSaveDownloadedAuthor(name, Number(raw), j.author);
      await refreshLoraList(true);
      renderLoraSelected();
      renderLoraPick();
      renderLoraTriggers();
      cvSetDownload(Number(raw), "done",
        `已安裝「${name}」。作者建議詞已保存，請到「角色 LoRA → 觸發詞」確認後再加入我的觸發詞。`);
      toast("模型已安裝，作者建議詞已保存。", "ok", 4000);
    } catch (e) {
      if (e && e.name === "AbortError") {
        const msg = cvDlTimedOut ? "下載逾時，已停止。" : "已取消下載。";
        cvCancelRequest(raw);   // 通知後端停止串流與清理暫存檔
        cvSetDownload(Number(raw), "error",
          msg + "若檔案已完成傳輸，模型可能仍會安裝，請重新整理清單確認。");
        toast(msg, "warn", 5000);
      } else {
        const msg = cvTranslate(e);
        cvSetDownload(Number(raw), "error", msg);
        toast(msg, "err", 6000);
      }
    } finally {
      clearTimeout(cvDlTimer);
      cvDlTimer = null;
      cvDlAbort = null;
    }
  }

  function cvOpenModal() {
    cvLoadStatus(true);
    cvKeyRefresh();          // 每次開啟都重新向後端取得 Key 狀態
    openDialog($("exploreModal"), cvCloseModal, $("cvSearch"));
    renderExplore();
  }

  function cvCloseModal() {
    cvAbort("status");
    cvAbort("search");
    try { if (CV.debounce) clearTimeout(CV.debounce); } catch (e) { /* ignore */ }
    CV.debounce = null;
    CV.key.formOpen = false;
    const ki = $("cvKeyInput");
    if (ki) ki.value = "";
    renderKeyUI();
    closeDialog($("exploreModal"));
  }

  /* ── Civitai Personal API Key（只在本機後端保存）──────────── */
  function renderKeyUI() {
    const k = CV.key;
    const status = $("cvKeyStatus"), form = $("cvKeyForm"), input = $("cvKeyInput");
    if (!status || !form) return;
    if (k.state === "loading") status.textContent = "正在讀取 Civitai API Key 狀態…";
    else if (k.configured) {
      status.textContent = "已設定 Civitai API Key" +
        (k.username
          ? "：" + k.username + (k.tier ? "（" + k.tier + "）" : "")
          : "（尚未測試連線）") +
        (k.error ? " · " + k.error : "");
    } else status.textContent = "未設定 Civitai API Key（仍可匿名搜尋公開 LoRA）";
    $("cvKeyEdit").hidden = k.formOpen;
    $("cvKeyTest").hidden = !k.configured || k.formOpen;
    $("cvKeyRemove").hidden = !k.configured || k.formOpen;
    form.hidden = !k.formOpen;
    if (input && !k.formOpen) input.value = "";
    const result = $("cvKeyResult");
    if (result) {
      result.hidden = !k.result;
      result.textContent = k.result || "";
      result.className = "cv-key-result" + (k.resultKind ? " " + k.resultKind : "");
    }
    ["cvKeyEdit", "cvKeyTest", "cvKeyRemove", "cvKeySave", "cvKeyCancel"].forEach(id => {
      const b = $(id); if (b) b.disabled = k.busy;
    });
  }

  function cvKeyPost(path, body) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-SimpleUI": "1" },
      body: body ? JSON.stringify(body) : "{}"
    });
  }

  function cvKeyMsg(r, j) {
    if (j && j.error) return j.error;
    return "操作失敗（HTTP " + r.status + "），請稍後再試一次。";
  }

  function cvKeyRefresh() {
    const k = CV.key;
    k.state = "loading";
    k.result = ""; k.resultKind = "";   // 舊的成功／失敗訊息不跨次開啟殘留
    renderKeyUI();
    return fetch("/api/civitai/key/status", { cache: "no-store" })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(cvKeyMsg(r, j));
        return j;
      })
      .then(j => {
        k.configured = !!j.configured;
        k.username = ""; k.tier = ""; k.error = j.error || "";
        k.state = "ready"; renderKeyUI();
      })
      .catch(e => {
        k.state = "error"; k.error = "讀取金鑰狀態失敗，請重新整理。"; renderKeyUI();
      });
  }

  function cvKeySave() {
    const k = CV.key, input = $("cvKeyInput");
    const value = (input && input.value || "").trim();
    if (!value) {
      k.result = "請先貼上你的 Civitai API Key。"; k.resultKind = "err"; renderKeyUI(); return;
    }
    k.busy = true; renderKeyUI();
    return cvKeyPost("/api/civitai/key", { key: value })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(cvKeyMsg(r, j));
        k.configured = true; k.formOpen = false;
        k.username = ""; k.tier = "";   // 換了新金鑰，舊的測試結果不再代表它
        k.result = "金鑰已儲存，建議按「測試連線」確認。"; k.resultKind = "ok";
      })
      .catch(e => { k.result = e.message || "儲存失敗，請再試一次。"; k.resultKind = "err"; })
      .finally(() => {
        k.busy = false;
        if (input) input.value = "";
        renderKeyUI();
      });
  }

  function cvKeyTest() {
    const k = CV.key;
    k.busy = true; renderKeyUI();
    return cvKeyPost("/api/civitai/key/test")
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(cvKeyMsg(r, j));
        k.username = j.username || ""; k.tier = j.tier || "";
        k.result = "連線成功：" + (k.username || "Civitai 帳號") +
          (k.tier ? "（" + k.tier + "）" : "");
        k.resultKind = "ok";
      })
      .catch(e => { k.result = e.message || "測試失敗，請稍後再試。"; k.resultKind = "err"; })
      .finally(() => { k.busy = false; renderKeyUI(); });
  }

  function cvKeyRemove() {
    const k = CV.key;
    k.busy = true; renderKeyUI();
    return cvKeyPost("/api/civitai/key/remove")
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(cvKeyMsg(r, j));
        k.configured = false; k.username = ""; k.tier = "";
        k.result = "已移除本機金鑰。若要撤銷 Civitai 端授權，請到帳號設定刪除該金鑰。";
        k.resultKind = "ok";
      })
      .catch(e => { k.result = e.message || "移除失敗，請稍後再試。"; k.resultKind = "err"; })
      .finally(() => { k.busy = false; renderKeyUI(); });
  }

  function cvBadge(cls) {
    return `<span class="cv-badge ${esc(cls.key)}">${esc(cls.label)}</span>`;
  }

  function cvCkptBase() {
    return CV.ckpt && CV.ckpt.baseModel ? CV.ckpt.baseModel : null;
  }

  // 圖片 URL 只信任 Civitai 官方圖片 CDN；任何異常直接不顯示，不組裝錯誤 URL。
  function cvImageUrl(raw) {
    if (typeof raw !== "string" || !raw) return "";
    try {
      const u = new URL(raw);
      if (u.protocol !== "https:" || u.hostname.toLowerCase() !== "image.civitai.com") return "";
      if ((u.port && u.port !== "443") || u.username || u.password) return "";
      if (!u.pathname.startsWith("/") || u.pathname.split("/").indexOf("..") >= 0) return "";
      return u.href;
    } catch (e) { return ""; }
  }

  // URL 驗證與成熟內容判斷分離：所有入口都走同一套 cvImageSafety()。
  function cvImageVisible(img, model, showMature) {
    if (!img || !cvImageUrl(img.url)) return false;
    return cvImageSafety(img, model, showMature);
  }

  function cvPickImage(version, model, showMature) {
    const list = (version && version.images) || [];
    for (const img of list) if (cvImageVisible(img, model, showMature)) return img;
    return null;
  }

  function cvPreviewKey(item, version) {
    return String(item.modelId) + "|" + String(version && version.id);
  }

  function cvRenderCard(item, ckptBase) {
    const bestInfo = cvBestVersionInfo(item.versions, ckptBase);
    const best = bestInfo.cls;
    const cls = best ? best.key : "unknown";
    const stats = item.stats || {};
    // 圖片只取自「決定卡片等級的那個版本」，不跨版本混用。
    const cover = cvPickImage(bestInfo.version, item, CV.nsfw);
    const versions = (item.versions || []).filter(v =>
      !CV.hideBad || cvClassify(v.baseModel, v.baseModelType, ckptBase).level < 3
    ).map(v => {
      const c = cvClassify(v.baseModel, v.baseModelType, ckptBase);
      const lv = CV_LEVELS.find(x => x.key === c.key) || CV_LEVELS[2];
      const words = (v.trainedWords || []).slice(0, 8).join(", ");
      const f = (v.files || []).find(x => x.primary) || (v.files || [])[0];
      const file = f
        ? `<div class="cv-file">${esc(f.name)} · ${esc(f.format || "未知格式")} · ${esc(Math.round(f.sizeKB || 0).toLocaleString())} KB${f.primary ? " · 主要檔" : ""}</div>`
        : `<div class="cv-file">沒有可讀取的檔案資訊</div>`;
      const canDownload = !!(f && f.primary && /\.safetensors$/i.test(f.name || ""));
      const busy = CV.download.state === "loading" && CV.download.vid === v.id;
      const dl = canDownload
        ? `<button type="button" class="btn btn-soft btn-sm cv-dl" data-cv-download="${esc(String(v.id))}" ${busy ? "disabled" : ""}>${busy ? "正在下載…" : "下載並安裝"}</button>`
        : "";
      return `<div class="cv-ver">
        <div class="cv-ver-head">${cvBadge(lv)}<b>${esc(v.name || "未命名版本")}</b></div>
        <div class="cv-meta">基底：${esc(v.baseModel || "未知")}${v.baseModelType ? " · " + esc(v.baseModelType) : ""} · ${esc(lv.label)}</div>
        <div class="cv-meta">${esc(c.reason || "")}</div>
        ${words ? `<div class="cv-words">觸發詞：${esc(words)}</div>` : ""}
        ${file}
        <div class="cv-ver-acts">${dl}<a class="cv-link" href="${esc(cvVersionUrl(item.modelId, v.id))}" target="_blank" rel="noopener noreferrer">在 Civitai 開啟這個版本 ↗</a></div>
      </div>`;
    }).join("");
    const thumb = cover
      ? `<button type="button" class="cv-thumb" data-cv-preview="${esc(cvPreviewKey(item, bestInfo.version))}" aria-label="預覽 ${esc(item.name || "模型")} 圖片" title="看預覽圖">
           <span class="cv-thumb-ph">無預覽</span>
           <img src="${esc(cover.thumb || cover.url)}" alt="" width="64" height="80" loading="lazy" decoding="async" data-cv-fallback="${esc(cover.url)}">
         </button>`
      : `<div class="cv-thumb cv-thumb-none"><span class="cv-thumb-ph">無預覽</span></div>`;
    return `<div class="cv-card" data-level="${cls}">
      <div class="cv-card-main">
        ${thumb}
        <div class="cv-card-head">
          <div class="cv-card-title"><b>${esc(item.name || "未命名模型")}</b>
            ${item.nsfw ? `<span class="cv-nsfw">成熟內容</span>` : ""}</div>
          <div class="cv-meta">${esc(item.creator || "未知作者")} · 下載 ${esc(stats.downloadCount || 0)} · 喜歡 ${esc(stats.thumbsUpCount || 0)}</div>
          ${best && best.reason ? `<div class="cv-meta">${esc(best.reason)}</div>` : ""}
        </div>
      </div>
      <div class="cv-vers">${versions}</div>
    </div>`;
  }

  function renderExplore() {
    renderKeyUI();
    const dlBox = $("cvDlStatus");
    if (dlBox) {
      const d = CV.download;
      dlBox.hidden = d.state === "idle" && !d.message;
      dlBox.className = "cv-dl-status" +
        (d.state === "error" ? " bad" : d.state === "done" ? " ok" : "");
      dlBox.textContent = d.message || "";
    }
    const dlCancel = $("cvDlCancel");
    if (dlCancel) dlCancel.hidden = CV.download.state !== "loading";
    const head = $("cvCkptInfo");
    if (head) {
      const c = CV.ckpt;
      if (CV.ckptState === "loading") head.textContent = "正在辨識目前 Checkpoint…";
      else if (CV.ckptState === "error") head.textContent = "Checkpoint 辨識失敗：" + CV.ckptError;
      else if (c && c.baseModel) head.textContent =
        `目前 Checkpoint：${c.name} · 基底 ${c.baseModel}（${c.source === "civitai-exact-file" ? "已精確比對檔案" : "來源不明"}）`;
      else {
        const base = "目前 Checkpoint 基底未知；所有 LoRA 版本最高只能視為需要確認。";
        head.textContent = CV.ckptError ? base + " 辨識失敗原因：" + CV.ckptError : base;
      }
    }
    const goBtn = $("cvGo");
    if (goBtn) goBtn.disabled = CV.state === "loading";
    const moreBtn = $("cvMore");
    if (moreBtn) moreBtn.hidden = !CV.nextCursor || CV.state === "loading";
    const box = $("cvResults");
    if (!box) return;
    if (CV.state === "idle") {
      box.innerHTML = `<p class="lora-empty">輸入關鍵字搜尋 Civitai 的公開 LoRA。結果會依目前 Checkpoint 的適配程度排序，但不會隱藏任何模型。</p>`;
      return;
    }
    if (CV.state === "loading" && !CV.items.length) {
      box.innerHTML = `<p class="lora-empty">正在搜尋 Civitai…</p>`;
      return;
    }
    if (CV.state === "error" && !CV.items.length) {
      box.innerHTML = `<div class="lora-error">${esc(CV.error)}
        <div style="margin-top:6px"><button type="button" class="btn btn-ghost btn-sm" id="cvRetry">重試</button></div></div>`;
      return;
    }
    if (!CV.items.length) {
      box.innerHTML = `<p class="lora-empty">找不到符合的 LoRA。換一個關鍵字，或開啟「顯示成熟內容」再試一次。</p>`;
      return;
    }
    const ckptBase = CV.ckpt && CV.ckpt.baseModel ? CV.ckpt.baseModel : null;
    const visible = cvFilterItems(CV.items, CV.hideBad, ckptBase);
    if (!visible.length) {
      box.innerHTML = `<p class="lora-empty">目前 ${CV.items.length} 個結果全部是「不建議」。取消勾選「隱藏不建議」就能看到。</p>`;
      return;
    }
    const sorted = cvSortItems(visible, ckptBase);
    const groups = [[], [], [], []];
    sorted.forEach(it => {
      const b = cvBestVersion(it.versions, ckptBase);
      groups[b ? b.level : 2].push(it);
    });
    box.innerHTML = groups.map((list, level) => {
      if (!list.length) return "";
      const lv = CV_LEVELS[level];
      return `<section class="cv-group">
        <h3 class="cv-group-title cv-lv-${lv.key}">${esc(lv.label)}（${list.length}）</h3>
        ${list.map(it => cvRenderCard(it, ckptBase)).join("")}
      </section>`;
    }).join("") + (CV.error ? `<div class="lora-error" style="margin-top:10px">${esc(CV.error)}</div>` : "");
    // 卡片縮圖失敗先退回原圖；原圖也失敗就隱藏，由固定佔位圖接管（不撐動版面）。
    box.querySelectorAll("img[data-cv-fallback]").forEach(img => {
      img.addEventListener("error", function () {
        if (this.dataset.fallbackDone) { this.hidden = true; return; }
        this.dataset.fallbackDone = "1";
        this.src = this.dataset.cvFallback;
      });
    });
  }

  /* ── 模型詳細預覽：沿用通用 Modal / dialogStack，不碰本機圖片燈箱 ── */
  function cvPreviewHtml() {
    return `<div class="cv-pv">
      <div class="cv-pv-stage"><img id="pvMain" class="cv-pv-main" alt="模型預覽圖"></div>
      <div class="cv-pv-info">
        <h3 id="pvName"></h3>
        <p class="cv-meta" id="pvCreator"></p>
        <p class="cv-meta" id="pvVersion"></p>
        <p class="cv-meta" id="pvBase"></p>
        <p id="pvBadge"></p>
        <p class="cv-meta" id="pvReason"></p>
        <p class="cv-words" id="pvWords"></p>
        <p class="cv-meta" id="pvCount"></p>
        <div id="pvStrip" class="cv-pv-strip"></div>
        <div class="modal-foot">
          <a id="pvLink" class="btn btn-soft btn-sm" href="#" target="_blank" rel="noopener noreferrer">在 Civitai 開啟這個版本 ↗</a>
          <button type="button" class="btn btn-ghost" data-close>關閉</button>
        </div>
      </div>
    </div>`;
  }

  function cvPreviewImageError(e) {
    const el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.fallbackDone) {
      el.onerror = null; el.removeAttribute("src");
      const stage = el.closest(".cv-pv-stage");
      if (stage) stage.classList.add("failed");
      return;
    }
    el.dataset.fallbackDone = "1";
    el.src = el.dataset.original || "";
  }

  function cvPaintPreview() {
    if (!PV) return;
    const im = PV.images[PV.index];
    if (!im) return;
    const main = $("pvMain");
    if (main) {
      main.onerror = cvPreviewImageError;
      main.dataset.original = im.url;
      main.dataset.fallbackDone = "";
      main.src = im.thumb || im.url;
      main.alt = "預覽圖 " + (PV.index + 1);
      const stage = main.closest(".cv-pv-stage");
      if (stage) stage.classList.remove("failed");
    }
    const strip = $("pvStrip");
    if (strip) strip.innerHTML = PV.images.map((x, i) =>
      `<button type="button" class="cv-pv-thumb${i === PV.index ? " on" : ""}" data-pv-index="${i}" aria-label="第 ${i + 1} 張" aria-pressed="${i === PV.index}"><img src="${esc(x.thumb || x.url)}" alt="" width="48" height="60" loading="lazy" decoding="async" data-cv-fallback="${esc(x.url)}"></button>`).join("");
    const v = PV.version || {};
    const c = PV.cls || {};
    const words = (v.trainedWords || []).slice(0, 8).join(", ");
    if ($("pvName")) $("pvName").textContent = PV.item.name || "未命名模型";
    if ($("pvCreator")) $("pvCreator").textContent = "作者：" + (PV.item.creator || "未知作者");
    if ($("pvVersion")) $("pvVersion").textContent = "版本：" + (v.name || "未命名版本");
    if ($("pvBase")) $("pvBase").textContent = "基底：" + (v.baseModel || "未知") + (v.baseModelType ? " · " + v.baseModelType : "");
    if ($("pvBadge")) $("pvBadge").innerHTML = cvBadge(c);
    if ($("pvReason")) $("pvReason").textContent = c.reason || "";
    if ($("pvWords")) $("pvWords").textContent = words ? "觸發詞：" + words : "";
    if ($("pvCount")) $("pvCount").textContent = "圖片 " + (PV.index + 1) + " / " + PV.images.length;
    const link = $("pvLink");
    if (link) link.href = cvVersionUrl(PV.item.modelId, v.id);
  }

  function cvOpenPreview(key) {
    const parts = String(key || "").split("|");
    const item = (CV.items || []).find(x => String(x.modelId) === parts[0]);
    if (!item) return;
    const version = (item.versions || []).find(v => String(v.id) === parts[1]);
    if (!version) return;
    const images = (version.images || []).filter(im => cvImageVisible(im, item, CV.nsfw)).map(im => {
      const url = cvImageUrl(im.url);
      return { url: url, thumb: cvImageUrl(im.thumb) || url };
    });
    if (!images.length) return;
    PV = { item: item, version: version, cls: cvClassify(version.baseModel, version.baseModelType, cvCkptBase()),
           images: images, index: 0 };
    openModal("模型預覽", cvPreviewHtml());
    const strip = $("pvStrip");
    if (strip) {
      strip.onclick = e => {
        const b = e.target && e.target.closest("[data-pv-index]");
        if (!b || !PV) return;
        const i = Number(b.dataset.pvIndex);
        if (!Number.isInteger(i) || i < 0 || i >= PV.images.length) return;
        PV.index = i;
        cvPaintPreview();
      };
      // 縮圖失敗時退回原圖（同一容器只綁一次，因為 openModal 每次重建 DOM）。
      strip.addEventListener("error", e => {
        const img = e.target;
        if (!img || img.tagName !== "IMG" || img.dataset.fallbackDone) return;
        img.dataset.fallbackDone = "1";
        img.src = img.dataset.cvFallback || "";
      }, true);
    }
    cvPaintPreview();
  }

  function renderLoraPick() {
    const box = $("loraPickList");
    if (!box) return;
    const foot = $("loraFootMeta");
    if (foot) foot.textContent = `已加入 ${loraEnabled(S.loras).length} 個 · 本機 ${S.loraList.length} 個可用`;
    if (S.loraListState === "loading") {
      box.innerHTML = `<p class="lora-empty">正在讀取本機 LoRA…</p>`;
      return;
    }
    if (S.loraListState === "error") {
      box.innerHTML = `<div class="lora-error">${esc(S.loraListError)}
        <div style="margin-top:6px"><button type="button" class="btn btn-ghost btn-sm" data-lora-act="retry">重新整理</button></div></div>`;
      return;
    }
    if (!S.loraList.length) {
      // 只有「API 正常回傳空清單」才會到這裡；錯誤狀態在上面已經 return
      box.innerHTML = `<div class="lora-empty">
        <p>本機還沒有角色 LoRA。可以先到模型平台挑選喜歡的角色模型，再放進 ComfyUI 的 LoRA 資料夾。</p>
        <a class="btn btn-soft btn-sm lora-ext-link" href="https://civitai.com/models?types=LORA" target="_blank" rel="noopener noreferrer">前往 Civitai 挑選 LoRA <span class="lora-ext-mark" aria-hidden="true">↗</span></a>
        <p class="meta">這會開啟外部網站。放好模型後按下面的按鈕重新整理。</p>
        <button type="button" class="btn btn-ghost btn-sm" data-lora-act="retry">重新整理</button>
      </div>`;
      return;
    }
    const q = LORA.filter.trim().toLowerCase();
    const list = q
      ? S.loraList.filter(x => (x.display + " " + x.name + " " + x.sub).toLowerCase().indexOf(q) >= 0)
      : S.loraList;
    if (!list.length) {
      box.innerHTML = `<p class="lora-empty">找不到符合「${esc(LORA.filter.trim())}」的 LoRA。</p>`;
      return;
    }
    box.innerHTML = list.map(x => {
      const it = loraItem(x.name);
      const on = !!(it && it.enabled !== false);
      const recycling = loraRecyclePending.has(x.name.toLowerCase());
      return `<div class="lora-pick${on ? " on" : ""}" data-name="${esc(x.name)}">
        <button type="button" class="lora-pick-main" data-lora-act="toggle">
          <span class="lora-pick-name">${esc(x.display)}</span>
          <span class="lora-pick-sub">${esc(loraSubLabel(x.name))} · 觸發詞 ${it ? it.triggers.length : 0}</span>
        </button>
        <span class="lora-pick-state">${on ? "已加入" : "加入"}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-lora-act="triggers">觸發詞</button>
        <button type="button" class="btn btn-danger btn-sm lora-recycle" data-lora-act="recycle"
          title="移至 Windows 資源回收筒（可還原，不會永久刪除）" aria-label="將 ${esc(x.display)} 移至資源回收筒" ${recycling ? "disabled" : ""}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5"/></svg>
          <span>移至回收筒</span>
        </button>
      </div>`;
    }).join("");
  }

  function loraAuthor(name) {
    const it = loraItem(name);
    return loraParseAuthor(it && it.authorSuggestions);
  }

  function loraSetLocalGroups(name, groups) {
    const it = loraItem(name);
    if (!it) return;
    const next = loraNormGroups([Array.isArray(groups) ? groups : []]);
    if (JSON.stringify(it.authorSuggestions.local.groups) === JSON.stringify(next)) return;
    S.loras = loraSet(S.loras, name, { authorSuggestions: {
      local: { groups: next }, civitai: it.authorSuggestions.civitai
    }});
    loraSave();
  }

  function loraRenderAuthorGroups(groups, src) {
    if (!groups.length) return `<p class="lora-empty">這個來源沒有提供建議詞。</p>`;
    return groups.map((words, gi) => {
      const shown = words.slice(0, 20);
      return `<div class="lora-group">
        <div class="lora-group-head"><b>建議 ${gi + 1}（${words.length}）</b>
          <button type="button" class="btn btn-ghost btn-sm" data-lora-act="add-group" data-src="${src}" data-g="${gi}">整組加入</button>
        </div>
        <div class="lora-group-words">${shown.map((w, wi) =>
          `<button type="button" class="lora-word" data-lora-act="add-word" data-src="${src}" data-g="${gi}" data-w="${wi}" title="加入這個詞">${esc(w)} +</button>`
        ).join("")}${words.length > shown.length ? `<span class="lora-status">…還有 ${words.length - shown.length} 個</span>` : ""}</div>
      </div>`;
    }).join("");
  }

  function renderLoraTriggers(keepInput) {
    const box = $("loraTrigPanel");
    if (!box) return;
    const prev = keepInput && $("loraTrigInput") ? $("loraTrigInput").value : "";
    const it = LORA.active ? loraItem(LORA.active) : null;
    if (!it) {
      box.innerHTML = `<p class="lora-empty">選一個 LoRA（按右邊的「觸發詞」）就能管理它的觸發詞。</p>`;
      return;
    }
    const author = loraAuthor(it.name);
    const m = S.loraMeta[it.name];

    // 個人 Trigger Words：唯一會注入 Prompt 的來源
    const chips = it.triggers.length
      ? it.triggers.map((t, i) => `<span class="lora-trig-chip">
          <button type="button" data-lora-act="edit-trig" data-i="${i}" title="編輯">${esc(t)}</button>
          <span style="font:10.5px/1.5 var(--font);color:var(--muted);padding:0 6px;border-left:1px solid var(--border)" title="這個觸發詞屬於哪一類">${esc(triggerCategoryTag(t))}</span>
          <button type="button" data-lora-act="del-trig" data-i="${i}" title="移除" aria-label="移除 ${esc(t)}">×</button>
        </span>`).join("")
      : `<p class="lora-empty">還沒有我的觸發詞。可以自己新增，或從下方建議詞加入。</p>`;
    const personal = `
      <section class="lora-section lora-personal">
        <h3 class="lora-section-title">我的觸發詞（只有這裡的詞會自動加入提示詞）</h3>
        <label class="switch-row">
          <input type="checkbox" id="loraAuto" ${it.autoTrigger ? "checked" : ""}>
          <span class="switch-ui" aria-hidden="true"></span>
          <span class="switch-text">自動加入提示詞<small>${it.autoTrigger ? "目前會加在描述最後面" : "目前不會自動加入提示詞"}</small></span>
        </label>
        <div class="lora-trig-input">
          <input id="loraTrigInput" type="text" placeholder="輸入觸發詞，逗號分隔可一次加多個" autocomplete="off">
          <button type="button" class="btn btn-ghost btn-sm" id="loraTrigSave">${LORA.editing >= 0 ? "更新" : "新增"}</button>
        </div>
        <div class="lora-trig-chips">${chips}</div>
        <button type="button" class="btn btn-ghost btn-sm" data-lora-act="no-trigger">${it.noTriggerNeeded ? "取消「不需要觸發詞」" : "這個模型不需要觸發詞"}</button>
        <p class="meta">${it.noTriggerNeeded
          ? "已確認不需要，生圖前不再提醒；加入任何我的觸發詞會自動取消這個確認。"
          : "還沒確認需不需要。建議詞只是參考，加入後才會生效。"}</p>
      </section>`;

    // 從模型檔案讀取的建議詞（與 Civitai 分開）
    let localHtml;
    if (!m || m.state === "loading") localHtml = `<p class="lora-status">讀取模型資訊…</p>`;
    else if (m.state === "error") localHtml = `<p class="lora-status bad">讀不到本機模型資訊：${esc(m.error || "")}</p>`;
    else if (m.state === "none") localHtml = `<p class="lora-status">這個來源沒有提供建議詞：沒有可讀取的資料，請手動新增。</p>`;
    else {
      const bits = [];
      if (m.meta.architecture) bits.push(m.meta.architecture);
      if (m.meta.networkDim) bits.push("dim " + m.meta.networkDim);
      if (m.meta.resolution) bits.push(m.meta.resolution);
      localHtml = `<p class="lora-status">${esc(bits.join(" · ") || "模型資訊")}</p>` +
        loraRenderAuthorGroups(author.local.groups, "local") +
        (author.local.groups.length
          ? `<button type="button" class="btn btn-ghost btn-sm" data-lora-act="use-meta">全部加入我的觸發詞</button>` : "");
    }

    // Civitai 指定版本建議
    const cv = author.civitai;
    const cs = S.loraCiv[it.name];
    const cvLoading = !!(cs && cs.state === "loading");
    const cvKept = cv.groups.length > 0 && !cv.versionId;   // 取消連結後仍保留的建議詞
    let cvStatus;
    if (!cv.versionId) {
      cvStatus = cvKept
        ? `<p class="lora-status">已取消版本連結，作者建議觸發詞仍保留在本機（下方仍看得到、也還能加入）。要重新連到 Civitai，把網址貼進來按「讀取建議」即可。</p>`
        : `<p class="lora-status">還沒選版本。把下面網址貼進來，按「讀取建議」即可。</p>`;
    } else {
      const bits = ["來源：Civitai", "已選版本：" + cv.versionId];
      if (cv.fetchedAt) bits.push("上次取得：" + new Date(cv.fetchedAt).toLocaleString());
      if (cvLoading) bits.push("正在讀取，請稍候…");
      else if (cs && cs.state === "error") bits.push("取得失敗：" + cs.error + (cs.hadData ? "（仍顯示先前已取得的建議）" : ""));
      else if (cs && cs.changed) bits.push("作者建議已更新");
      else if (cs && cs.state === "ready" && !cv.groups.length) bits.push("這個版本沒有提供建議詞");
      if (cs && cs.fromCache) bits.push("來源：本機快取（剛才連不上 Civitai）");
      if (cs && cs.warning) bits.push(cs.warning);
      cvStatus = `<p class="lora-status${cs && cs.state === "error" ? " bad" : ""}">${esc(bits.join(" · "))}</p>`;
    }
    const civitai = `
      <section class="lora-section">
        <h3 class="lora-section-title">Civitai 作者提供的建議詞</h3>
        <p class="meta">這是選用功能，不知道怎麼設定可以直接略過，不影響生圖。</p>
        <div class="lora-cv-help">
          <p class="meta">到模型網站找到你下載的模型，選「跟你下載的檔案相同的版本」，複製該版本的頁面網址貼在下面。選錯版本，建議詞可能不適用。</p>
          <p class="meta lora-cv-example">網址長這樣：https://civitai.com/models/2898222?modelVersionId=3276795</p>
        </div>
        <div class="lora-cv-link">
          <input id="loraCvId" type="text" placeholder="貼上版本頁面網址（也可以只貼數字）" autocomplete="off" value="${esc(cvInputs[it.name] || "")}">
          <button type="button" class="btn btn-ghost btn-sm" data-lora-act="cv-link" ${cvLoading ? "disabled" : ""}>${cv.versionId ? "重新讀取" : "讀取建議"}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-lora-act="cv-unlink" ${cv.versionId ? "" : "disabled"}>取消版本連結</button>
        </div>
        <p class="meta">取消版本連結只會移除「版本連結」；作者建議觸發詞與你自己的觸發詞都會保留，也不影響生圖。</p>
        ${cvStatus}
        ${(cv.versionId || cvKept) ? loraRenderAuthorGroups(cv.groups, "civitai") +
          (cv.groups.length
            ? `<button type="button" class="btn btn-ghost btn-sm" data-lora-act="use-cv">全部加入我的觸發詞</button>` : "") : ""}
      </section>`;

    box.innerHTML = `
      <div class="lora-trig-head">
        <b>${esc(it.display)}</b>
        <span class="lora-pick-state">${it.enabled === false ? "未加入" : "已加入"}</span>
      </div>
      ${personal}
      <section class="lora-section">
        <h3 class="lora-section-title">從模型檔案讀取的建議詞</h3>
        ${localHtml}
      </section>
      ${civitai}`;
    if (LORA.editing >= 0 && it.triggers[LORA.editing] != null) {
      $("loraTrigInput").value = it.triggers[LORA.editing];
    } else if (prev) {
      $("loraTrigInput").value = prev;
    }
    if (!m) loadLoraMeta(it.name);
    if (cv.versionId && !S.loraCiv[it.name]) loadCivMeta(it.name);
    // 伺服器端有 Civitai 建議詞快取時優先採用（瀏覽器資料不見或網路不通也能拿回）
    if (cv.versionId && !cv.groups.length) loraAdoptServerSuggestion(it.name, cv.versionId);
  }

  function loadLoraMeta(name) {
    if (!name || S.loraMeta[name]) return;
    S.loraMeta[name] = { state: "loading" };
    fetch("/api/lora-meta?name=" + encodeURIComponent(name), { cache: "no-store" })
      .then(async r => {
        const j = await loraReadJSON(r);
        if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
        S.loraMeta[name] = j.meta
          ? { state: "ready", meta: j.meta }
          : { state: "none", error: j.error || "" };
        loraSetLocalGroups(name, j.meta && j.meta.triggerWords);
      })
      .catch(e => { S.loraMeta[name] = { state: "error", error: translateLoraError(e) }; })
      .finally(() => {
        if (LORA.active === name && !$("loraModal").hidden) renderLoraTriggers(true);
      });
  }

  // 匿名公開端點：不帶 Bearer、不讀 API Key；失敗只更新暫時狀態，不清掉既有建議
  // 伺服器端快取的作者建議詞：瀏覽器沒有或版本連結剛好重貼時，
  // 直接採用伺服器那份（離線也能拿回建議詞）。
  function loraAdoptServerSuggestion(name, versionId) {
    if (!name || !versionId) return;
    if (LORA_SYNC.civSuggestPending && LORA_SYNC.civSuggestPending[name]) return;
    LORA_SYNC.civSuggestPending = LORA_SYNC.civSuggestPending || {};
    LORA_SYNC.civSuggestPending[name] = true;
    fetch("/api/civitai/suggestions?ids=" + encodeURIComponent(versionId), { cache: "no-store" })
      .then(async r => {
        if (!r.ok) return null;
        const j = await r.json();
        return (j && j.ok) ? j : null;
      })
      .then(j => {
        const hit = j && j.suggestions && j.suggestions[String(versionId)];
        if (!hit || !Array.isArray(hit.groups) || !hit.groups.length) return;
        const cur = loraItem(name);
        if (!cur) return;
        const cv = cur.authorSuggestions.civitai;
        // 只在目前沒有建議詞時補上；已有資料不覆蓋
        if (cv.groups.length) return;
        if (cv.versionId && cv.versionId !== versionId) return;
        const groups = loraNormGroups(hit.groups);
        if (!groups.length) return;
        S.loras = loraSet(S.loras, name, { authorSuggestions: {
          local: cur.authorSuggestions.local,
          civitai: {
            versionId: cv.versionId || versionId,
            groups,
            fetchedAt: Number(hit.fetchedAt) || Date.now(),
            fingerprint: String(hit.fingerprint || "")
          }
        }});
        loraSave();
        if (LORA.active === name && !$("loraModal").hidden) renderLoraTriggers(true);
      })
      .catch(() => { /* 離線就維持原狀 */ })
      .finally(() => { if (LORA_SYNC.civSuggestPending) delete LORA_SYNC.civSuggestPending[name]; });
  }

  function loadCivMeta(name) {
    const it = loraItem(name);
    if (!it) return;
    const vid = it.authorSuggestions.civitai.versionId;
    if (!vid) return;
    // 防重複：同一 LoRA 同一版本已有進行中的請求就不再重複發送；
    // 已完成或失敗後 pending 會被清掉，不阻止使用者重新讀取。
    const pending = civReqPending[name];
    if (pending && pending.vid === vid) return;
    // 同一版本重新讀取時，先記得是否已有成功資料；失敗時仍保留舊建議
    const hadData = it.authorSuggestions.civitai.groups.length > 0;
    // 每次真正發起請求分配遞增序號；只有序號仍是最新的回應才允許更新狀態。
    // 不只比對 versionId：取消後重新連結相同版本是不同操作，舊請求不得污染新操作。
    const seq = (civReqSeq[name] = (civReqSeq[name] || 0) + 1);
    civReqPending[name] = { vid, seq };
    S.loraCiv[name] = { state: "loading", hadData };
    // 立刻反映「讀取中」並禁用按鈕，避免使用者重複點擊 / 測試誤判為可重試
    if (LORA.active === name && !$("loraModal").hidden) renderLoraTriggers(true);
    // offline=1：允許伺服器端在上游連不上時改回本機快取的建議詞
    fetch("/api/civitai/version?id=" + encodeURIComponent(vid) + "&offline=1", { cache: "no-store" })
      .then(async r => {
        const j = await loraReadJSON(r);
        if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
        return j;
      })
      .then(j => {
        // 過期請求（版本已變、已取消、或同版本的新操作已開始）一律丟棄
        if (civReqSeq[name] !== seq) return;
        const cur = loraItem(name);
        if (!cur || cur.authorSuggestions.civitai.versionId !== vid) return;
        const v = j.version || {};
        const applied = loraApplyCivFetched(cur.authorSuggestions.civitai, {
          versionId: vid,
          groups: v.groups,
          fingerprint: v.fingerprint,
          fetchedAt: v.fetchedAt
        });
        const changed = applied.changed;
        // 只更新作者建議；個人 triggers / noTriggerNeeded / 本機建議完全不變
        S.loras = loraSet(S.loras, name, { authorSuggestions: {
          local: cur.authorSuggestions.local,
          civitai: applied.civitai
        }});
        loraSave();
        S.loraCiv[name] = {
          state: "ready", changed,
          warning: v.warning || "",
          hadData: applied.civitai.groups.length > 0,
          fromCache: v.fromCache === true
        };
        if (v.fromCache === true) {
          toast("目前連不上 Civitai，這是先前的建議詞（存在本機伺服器）。", "warn", 4000);
        }
      })
      .catch(e => {
        // 過期請求的失敗不可覆蓋新版本的狀態（成功路徑已有同樣檢查）
        if (civReqSeq[name] !== seq) return;
        const cur = loraItem(name);
        if (!cur || cur.authorSuggestions.civitai.versionId !== vid) return;
        S.loraCiv[name] = { state: "error", error: cvTranslate(e), hadData };
        // 抓不到新的 → 原本的建議詞仍在，不做任何覆寫
        if (hadData) {
          toast("這次沒抓到新的建議詞，已保留原本的建議詞。", "warn", 4500);
        }
      })
      .finally(() => {
        // 只清自己那筆進行中請求；過期請求不重繪、不覆蓋新操作的狀態
        if (civReqPending[name] && civReqPending[name].seq === seq) delete civReqPending[name];
        if (civReqSeq[name] !== seq) return;
        if (LORA.active === name && !$("loraModal").hidden) renderLoraTriggers(true);
      });
  }

  function loraParseCvId(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const m = s.match(/modelVersionId=(\d+)/i) || s.match(/^(\d+)$/);
    if (!m) return null;
    const id = Number(m[1]);
    return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
  }

  // 找出某個詞出自哪一組作者建議（用來記錄 adoption 的來源）
  function loraFindSuggestionGroup(item, word) {
    const a = loraParseAuthor(item && item.authorSuggestions);
    const key = loraNorm(word);
    const lists = [["local", a.local.groups], ["civitai", a.civitai.groups]];
    for (let s = 0; s < lists.length; s++) {
      const groups = lists[s][1];
      for (let gi = 0; gi < groups.length; gi++) {
        if ((groups[gi] || []).some(w => loraNorm(w) === key)) return { src: lists[s][0], gi: gi };
      }
    }
    return null;
  }

  // 記錄這批詞的來源（沿用第一階段既有的 adoptionRecords 格式）
  function loraAdoptionRecordsFor(item, words, src, gi, via) {
    const records = (Array.isArray(item && item.adoptionRecords) ? item.adoptionRecords : []).slice();
    const before = new Set(loraCleanTriggerList(item && item.triggers).map(loraNorm));
    loraCleanTriggerList(words).forEach(w => {
      if (before.has(loraNorm(w))) return;
      const loc = (src && Number.isInteger(gi)) ? { src: src, gi: gi } : loraFindSuggestionGroup(item, w);
      if (!loc) return;
      const rec = loraAdoptionRecord(item, loc.src, loc.gi, w, via || "word");
      if (loraAdoptionRecordOk(rec)) records.push(rec);
    });
    return records;
  }

  function loraAddAuthorWords(name, words, label, src, gi, via) {
    const it = loraItem(name);
    if (!it) return;
    if (!loraCleanTriggerList(words).length) { toast("這個群組沒有可加入的詞", "warn"); return; }
    const plan = loraAddPlan(it.triggers, words);
    if (!plan.added) {
      toast(plan.room === 0 && plan.skipped > 0
        ? `我的觸發詞已滿（${LORA_MAX_TRIGGERS} 個），請先移除一些再加入`
        : "這些詞已經在我的觸發詞裡", "warn");
      return;
    }
    S.loras = loraSet(S.loras, name, {
      triggers: plan.next,
      noTriggerNeeded: false,
      adoptionRecords: loraAdoptionRecordsFor(it, words, src, gi, via)
    });
    loraSave();
    renderLoraSelected();
    renderLoraPick();
    renderLoraTriggers();
    const tail = plan.skipped > 0
      ? `，還有 ${plan.skipped} 個沒加入（已滿 ${LORA_MAX_TRIGGERS} 個）` : "";
    toast(`已加入 ${plan.added} 個觸發詞${label ? "（" + label + "）" : ""}${tail}`,
      plan.skipped > 0 ? "warn" : "ok", plan.skipped > 0 ? 5500 : 2200);
  }

  function loraLinkCv() {
    const it = LORA.active ? loraItem(LORA.active) : null;
    const input = $("loraCvId");
    if (!it || !input) return;
    if (S.loraCiv[it.name] && S.loraCiv[it.name].state === "loading") return;
    const raw = String(input.value || "").trim();
    const parsed = loraParseCvId(raw);
    const prev = it.authorSuggestions.civitai;
    // 只有「輸入框空白」才用已選版本直接重試；有輸入但格式不對要清楚提示且保留原文
    const id = parsed || (!raw ? prev.versionId : null);
    if (!id) {
      toast("請貼上模型頁面的網址，或只貼版本頁面上那一串數字", "warn");
      return;
    }
    cvInputs[it.name] = parsed ? input.value : (cvInputs[it.name] || String(id));
    const same = prev.versionId === id;
    // 只換版本編號，原本的建議詞留著；等 loadCivMeta 真的抓到新的才覆寫。
    // 貼到不同版本但抓取失敗時，舊建議詞不會消失。
    S.loras = loraSet(S.loras, it.name, { authorSuggestions: {
      local: it.authorSuggestions.local,
      civitai: loraLinkCivState(prev, id)
    }});
    loraSave();
    renderLoraSelected();
    renderLoraTriggers();
    loadCivMeta(it.name);
    toast(same ? "正在更新這個版本的建議詞…" : "已選好版本，正在讀取建議詞", "ok", 2000);
  }

  async function recycleLora(name) {
    const key = String(name || "").toLowerCase();
    if (!key || loraRecyclePending.has(key)) return;
    const info = loraInfo(name);
    if (!info) { toast("這個 LoRA 已不在清單中，請先重新整理。", "warn"); return; }
    if (S.loraMigrationBlocked) {
      toast(S.loraMigrationResult && S.loraMigrationResult.message ||
        "LoRA 設定尚未安全保存，暫時不能移動模型。", "err", 6500);
      return;
    }
    const confirmed = window.confirm(
      `確定要將「${info.display}」移至 Windows 資源回收筒嗎？\n\n模型檔案會移到資源回收筒，可再還原；不會永久刪除。`
    );
    if (!confirmed) return;

    loraRecyclePending.add(key);
    renderLoraPick();
    try {
      const response = await fetch("/api/lora-recycle", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-SimpleUI": "1" },
        body: JSON.stringify({ name: info.name })
      });
      const result = await loraReadJSON(response);
      if (!response.ok || !result || result.ok !== true) {
        throw new Error((result && result.error) || "移至資源回收筒失敗，原始模型沒有確認移動。");
      }

      S.loras = S.loras.filter(it => String(it.name || "").toLowerCase() !== key);
      const saved = loraSave();
      if (LORA.active && LORA.active.toLowerCase() === key) {
        LORA.active = null;
        LORA.editing = -1;
      }
      delete S.loraCiv[info.name];
      delete cvInputs[info.name];
      civReqSeq[info.name] = (civReqSeq[info.name] || 0) + 1;
      delete civReqPending[info.name];

      toast(saved
        ? "已移至 Windows 資源回收筒，可以從資源回收筒還原。"
        : "模型已移至資源回收筒，但 LoRA 設定未能保存；請重新整理介面確認。",
        saved ? "ok" : "warn", 6500);

      // ComfyUI 清單可能有快取；仍先要求重新整理，再確保剛移走的項目不殘留。
      await refreshLoraList(true);
      S.loraList = S.loraList.filter(item => item.name.toLowerCase() !== key);
      renderLoraSelected();
      renderLoraPick();
      renderLoraTriggers();
    } catch (error) {
      toast(translateLoraError(error), "err", 6500);
    } finally {
      loraRecyclePending.delete(key);
      renderLoraPick();
    }
  }

  function loraOnPickClick(e) {
    const t = e.target.closest("[data-lora-act]");
    if (!t) return;
    const act = t.dataset.loraAct;
    if (act === "retry") { refreshLoraList(true); return; }
    const row = t.closest(".lora-pick");
    if (!row) return;
    const name = row.dataset.name;
    if (act === "recycle") { recycleLora(name); return; }
    if (act === "toggle") {
      const cur = loraItem(name);
      const on = !(cur && cur.enabled !== false);
      const info = loraInfo(name);
      S.loras = loraSet(S.loras, name, {
        enabled: on,
        display: info ? info.display : loraDisplay(name)
      });
      LORA.active = name;
      LORA.editing = -1;
      loraSave();
      renderLoraSelected();
      renderLoraPick();
      renderLoraTriggers();
    } else if (act === "triggers") {
      LORA.active = name;
      LORA.editing = -1;
      renderLoraTriggers();
    }
  }

  function loraOnPickInput() {
    LORA.filter = $("loraSearch").value;
    renderLoraPick();
  }

  function loraSaveTriggerInput() {
    const it = LORA.active ? loraItem(LORA.active) : null;
    const input = $("loraTrigInput");
    if (!it || !input) return;
    const parts = loraCleanTriggers(String(input.value || "").split(/[,\r\n]+/));
    if (!parts.length) { toast("請先輸入觸發詞", "warn"); return; }
    const next = it.triggers.slice();
    if (LORA.editing >= 0 && LORA.editing < next.length) next.splice(LORA.editing, 1, ...parts);
    else next.push(...parts);
    S.loras = loraSet(S.loras, it.name, { triggers: next, noTriggerNeeded: false });
    LORA.editing = -1;
    loraSave();
    renderLoraSelected();
    renderLoraPick();
    renderLoraTriggers();
    toast("已更新觸發詞", "ok", 2000);
  }

  function loraOnTriggersClick(e) {
    const t = e.target.closest("[data-lora-act]");
    if (!t) return;
    const it = LORA.active ? loraItem(LORA.active) : null;
    if (!it) return;
    const act = t.dataset.loraAct;
    if (act === "del-trig") {
      const idx = Number(t.dataset.i);
      if (!Number.isInteger(idx) || idx < 0 || idx >= it.triggers.length) return;
      const next = it.triggers.slice();
      next.splice(idx, 1);
      // 刪除個人詞不得自動設成「不需要」
      S.loras = loraSet(S.loras, it.name, { triggers: next });
      LORA.editing = -1;
      loraSave();
      renderLoraSelected();
      renderLoraPick();
      renderLoraTriggers();
    } else if (act === "edit-trig") {
      const idx = Number(t.dataset.i);
      if (!Number.isInteger(idx) || idx < 0 || idx >= it.triggers.length) return;
      LORA.editing = idx;
      renderLoraTriggers();
      const input = $("loraTrigInput");
      if (input) {
        input.focus();
        try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) { /* ignore */ }
      }
    } else if (act === "use-meta") {
      const groups = it.authorSuggestions.local.groups;
      loraAddAuthorWords(it.name, groups.reduce((a, g) => a.concat(g), []));
    } else if (act === "use-cv") {
      const groups = it.authorSuggestions.civitai.groups;
      if (!groups.length) { toast("這個來源目前沒有建議詞", "warn"); return; }
      loraAddAuthorWords(it.name, groups.reduce((a, g) => a.concat(g), []), "Civitai");
    } else if (act === "add-group" || act === "add-word") {
      const src = t.dataset.src === "civitai" ? "civitai" : "local";
      const gi = Number(t.dataset.g);
      const groups = it.authorSuggestions[src].groups;
      if (!Number.isInteger(gi) || gi < 0 || gi >= groups.length) return;
      if (act === "add-group") loraAddAuthorWords(it.name, groups[gi], "整組");
      else {
        const wi = Number(t.dataset.w);
        if (!Number.isInteger(wi) || wi < 0 || wi >= groups[gi].length) return;
        loraAddAuthorWords(it.name, [groups[gi][wi]], "逐詞");
      }
    } else if (act === "no-trigger") {
      S.loras = loraSet(S.loras, it.name, { noTriggerNeeded: !it.noTriggerNeeded });
      loraSave();
      renderLoraSelected();
      renderLoraTriggers();
    } else if (act === "cv-link") {
      loraLinkCv();
    } else if (act === "cv-unlink") {
      // 只取消「版本連結」（versionId）；作者建議觸發詞保留在本機，
      // 以後重新貼上網址仍可沿用，不會因為按一次取消就整批消失。
      const keptCount = it.authorSuggestions.civitai.groups.length;
      S.loras = loraSet(S.loras, it.name, { authorSuggestions: {
        local: it.authorSuggestions.local,
        civitai: loraUnlinkCivState(it.authorSuggestions.civitai)
      }});
      delete S.loraCiv[it.name];
      delete cvInputs[it.name];
      // 取消連結：讓讀取中的舊請求失效（不論成功或失敗都不可回頭覆蓋），並解除防重複，
      // 之後重新連結（包含同一版本）算是全新操作。不動個人觸發詞與本機建議。
      civReqSeq[it.name] = (civReqSeq[it.name] || 0) + 1;
      delete civReqPending[it.name];
      loraSave();
      renderLoraSelected();
      renderLoraTriggers();
      toast(keptCount
        ? "已取消版本連結；作者建議觸發詞仍保留在本機，你自己的觸發詞也都還在。"
        : "已取消版本連結；你自己的觸發詞都還在", "ok", 3500);
    }
  }

  function loraOnTriggersChange(e) {
    if (!e.target || e.target.id !== "loraAuto") return;
    const it = LORA.active ? loraItem(LORA.active) : null;
    if (!it) return;
    S.loras = loraSet(S.loras, it.name, { autoTrigger: e.target.checked });
    loraSave();
    renderLoraSelected();
    renderLoraPick();
  }

  function loraOnTriggersKey(e) {
    if (e.key === "Enter" && e.target && e.target.id === "loraTrigInput") {
      e.preventDefault();
      loraSaveTriggerInput();
    } else if (e.key === "Enter" && e.target && e.target.id === "loraCvId") {
      e.preventDefault();
      loraLinkCv();
    } else if (e.key === "Escape" && LORA.editing >= 0) {
      LORA.editing = -1;
      renderLoraTriggers();
    }
  }

  function showHelp() {
    openModal("怎麼用", `
      <div class="mascot-tip">
        <img src="/assets/mascot-happy.webp" alt="">
        <p>照下面做就好，不用記任何語法。卡住就按右上角的 <b>?</b> 再看一次。</p>
      </div>
      <h3>三步驟</h3>
      <ol>
        <li>左邊點標籤（像點菜），點 3～6 個；不確定就按 <b>隨機配一組</b>。</li>
        <li>下面會出現你選的標籤，拖曳可調順序、<kbd>＋</kbd><kbd>−</kbd> 調強度、<kbd>×</kbd> 移除。</li>
        <li>按右下角 <b>生成</b>，約 20 秒出圖；完成後點圖可放大。</li>
      </ol>
      <h3>想寫自己的描述</h3>
      <p>左下角「補充描述」可以直接打中文，例如「櫻花 夜晚 回頭」。翻不掉的中文會用橘色標出來，點一下會幫你搜尋對應標籤。</p>
      <h3>鍵盤</h3>
      <p><kbd>Ctrl</kbd>+<kbd>Enter</kbd> 生成　<kbd>Esc</kbd> 關閉視窗（生成中連按兩次＝取消）　<kbd>/</kbd> 搜尋標籤　<kbd>←</kbd><kbd>→</kbd> 換圖　<kbd>?</kbd> 這份說明</p>
      <h3>常見問題</h3>
      <p><b>按生成沒反應？</b>看右上角狀態列：黃燈就是 ComfyUI 沒開，點一下會自動幫你啟動。</p>
      <p><b>顯卡記憶體不夠？</b>把尺寸改小、張數改 1，或把步數降到 20。</p>
      <p><b>圖存到哪？</b>${esc(S.outDir || "輸出資料夾")}，右上「圖片資料夾」可以直接打開。</p>
      <div class="modal-foot"><button type="button" class="btn btn-soft" data-close>知道了</button></div>`);
  }

  /* ── 設定 ──────────────────────────────────────────────── */
  function applySettings() {
    const s = S.settings;
    $("sizes").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.size === s.size));
    $("counts").querySelectorAll("button").forEach(b => b.classList.toggle("on", +b.dataset.n === s.n));
    $("q").checked = !!s.quality;
    const lp = $("loraTriggerPos");
    if (lp) lp.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.pos === loraTriggerPos()));
    $("neg").value = s.neg;
    $("steps").value = s.steps;
    $("cfg").value = s.cfg;
    $("seed").value = s.seed;
    $("setHint").textContent = s.size.replace("x", " × ");
    updateAdvSummary();
    updateNegSummary();
  }

  function persistSettings() {
    S.settings.neg = $("neg").value;
    S.settings.steps = Number($("steps").value) || 25;
    S.settings.cfg = Number($("cfg").value) || 6;
    S.settings.seed = readSeed();
    S.settings.ckpt = $("ckpt").value || S.settings.ckpt;
    saveJSON("ui.settings", S.settings);
    updateAdvSummary();
    updateNegSummary();
  }

  // 種子：空白或非數字一律視為 -1（每次隨機），避免 Number("") 變成 0 而悄悄鎖死
  // LoRA 觸發詞位置：只認 "end"，其他一律當成 "front"（預設）。
  // 舊的 ui.settings 沒有這個欄位時視為 "front"。
  function loraTriggerPos() {
    return S.settings.loraTriggerPos === "end" ? "end" : "front";
  }

  function readSeed() {
    const v = String($("seed").value == null ? "" : $("seed").value).trim();
    if (v === "") return -1;
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : -1;
  }

  function updateAdvSummary() {
    const sd = readSeed();
    $("advSummary").textContent =
      `步數 ${$("steps").value || 25} · CFG ${$("cfg").value || 6} · 種子 ${sd < 0 ? "隨機" : sd}`;
    updateSeedLock();
  }

  // 種子固定時，在底列顯示提醒與一鍵解除
  function updateSeedLock() {
    const b = $("seedLock");
    if (!b) return;
    const sd = readSeed();
    b.hidden = sd < 0;
    if (sd >= 0) $("seedLockText").textContent = "種子固定 " + sd;
  }

  function updateNegSummary() {
    const el = $("negSummary");
    if (!el) return;
    const v = ($("neg").value || "").trim();
    el.textContent = !v ? "未設定" : (v === DEFAULT_NEG ? "預設" : "已自訂");
  }

  /* ── 按鈕狀態（單一主動作）─────────────────────────────── */
  function syncGo() {
    const go = $("go");
    if (S.running || S.starting) {
      go.disabled = true;
      go.classList.remove("is-guide");
      $("goText").textContent = S.running ? "生成中…" : "準備中…";
      return;
    }
    go.disabled = false;
    const has = window.Tags.hasContent();
    go.classList.toggle("is-guide", !has);
    $("goText").textContent = has ? "生成" : "幫我配一組";
  }

  /* ── 補充描述 ──────────────────────────────────────────── */
  function updateWarn() {
    const raw = ($("pos").value || "").trim();
    if (!raw) { $("warn").innerHTML = ""; return; }
    const left = window.Dict.leftover(raw);
    $("warn").innerHTML = left.length
      ? `<span>這些中文還沒對應標籤（點一下幫你找）：</span>` +
        left.map(w => `<button type="button" class="wchip" data-w="${esc(w)}">${esc(w)}</button>`).join("")
      : "";
  }

  function updateNegWarn() {
    const raw = ($("neg").value || "").trim();
    const el = $("negWarn");
    if (!el) return;
    if (!raw) { el.innerHTML = ""; return; }
    const left = window.Dict.leftover(raw);
    el.innerHTML = left.length
      ? `<span>這些中文還沒對應標籤：</span>` + left.map(w => `<span class="wchip">${esc(w)}</span>`).join("")
      : "";
  }

  /* ── 圖片反推（WD14 EVA02）───────────────────────────────── */
  const RV = {
    file: null, dataUrl: "", running: false,
    model: "eva02",   // "eva02"（預設，高品質）或 "vit"（快速）
    rating: null, general: [], character: [], timing: null,
    picked: new Set(),
    // 分類瀏覽：cat="*" 表示目前模式下的全部；mode="all" 表示不過濾
    cat: "*", mode: "all", catsReady: !!(window.TagCategories && window.TagCategories.of)
  };
  // 與後端 sniff_image() 一致：只收這四種，其餘 mime 不當成成功載入
  const RV_MIME = /^image\/(png|jpe?g|webp|gif)$/i;
  let rvLoadSeq = 0;

  // 提示詞去重用的正規化：底線與空格視為同一個標籤
  function normKey(s) {
    return String(s || "").toLowerCase().trim().replace(/[_\s]+/g, " ");
  }

  // 從 prompt 取出「完整標籤」：逗號／換行分隔，並拆解 (tag:1.2) 權重外框。
  // 只用於比對，不重寫原始文字。
  function rvPromptTokens(text) {
    const out = new Set();
    String(text == null ? "" : text).split(/[,\r\n]+/).forEach(seg => {
      let t = String(seg).trim();
      if (!t) return;
      const m = t.match(/^\(\s*([^()]*?)\s*\)$/);
      if (m) t = String(m[1]).split(":")[0].trim();
      const k = normKey(t);
      if (k) out.add(k);
    });
    return out;
  }

  /**
   * 增量合併正向提示詞：只回傳新文字與統計，不碰 negative、不重寫原有內容。
   * picked 內是 WD14 英文 tag（可能含底線）；寫入時轉成專案慣用的空格英文名稱。
   * existing 是已在底部列的標籤，視為「已存在」以免重複。
   */
  function rvMergePrompt(promptText, picked, existing) {
    const have = new Set((existing || []).map(x => normKey(x)));
    rvPromptTokens(promptText).forEach(k => have.add(k));
    const add = [];
    let skipped = 0;
    (picked || []).forEach(raw => {
      if (typeof raw !== "string" && typeof raw !== "number") return;
      const name = String(raw).replace(/_/g, " ").trim();
      if (!name) return;
      const k = normKey(name);
      if (!k) return;
      if (have.has(k)) { skipped++; return; }
      have.add(k);
      add.push(name);
    });
    const base = String(promptText == null ? "" : promptText);
    const text = add.length
      ? (base.trim() ? base + ", " + add.join(", ") : add.join(", "))
      : base;
    return { text: text, added: add.length, skipped: skipped };
  }

  /**
   * 雙路徑分流：只處理明確選取的標籤，並跨「底部標籤列」與「#pos」整體去重。
   * resolve(tag) 由 Tags.matchTag 提供：回傳 CATS 正名代表已知，回傳 null 代表未知。
   * 注意：CATS 分類為 other 的標籤仍可能被 matchTag 找到，仍屬已知，走底部列。
   */
  function rvSplitPicked(picked, selected, posText, resolve) {
    const have = new Set((selected || []).map(s =>
      normKey(typeof s === "string" ? s : (s && s.t))));
    rvPromptTokens(posText).forEach(k => have.add(k));
    const toBottom = [], toExtra = [];
    let skipped = 0;
    const skippedTags = [];
    (picked || []).forEach(raw => {
      if (typeof raw !== "string" && typeof raw !== "number") return;
      const name = String(raw).replace(/_/g, " ").trim();
      if (!name) return;
      const k = normKey(name);
      if (!k) return;
      if (have.has(k)) { skipped++; skippedTags.push(name); return; }
      have.add(k);   // 同一批 picked 中重複的正規化標籤只處理一次
      const lib = resolve ? resolve(name) : null;
      if (lib) {
        const libKey = normKey(lib);
        if (libKey !== k && have.has(libKey)) { skipped++; skippedTags.push(name); return; }
        have.add(libKey);
        toBottom.push(lib);
      } else toExtra.push(name);
    });
    return { toBottom: toBottom, toExtra: toExtra, skipped: skipped, skippedTags: skippedTags };
  }

  function rvBuildApplyPlan(picked, selected, posText, resolve) {
    const split = rvSplitPicked(picked, selected, posText, resolve);
    const extra = rvMergePrompt(posText, split.toExtra, []);
    return { ...split, extraText: extra.text, extraAdded: extra.added };
  }

  function rvResetResult() {
    RV.rating = null; RV.general = []; RV.character = []; RV.timing = null;
    RV.picked = new Set();
    RV.cat = "*"; RV.mode = "all";
    $("revRating").hidden = true;
    $("revTags").innerHTML = "";
    $("revSelList").innerHTML = "";
    $("revTagCount").textContent = "";
    $("revSelCount").textContent = "已選 0 個";
    rvRenderPicked();
    $("revFootMeta").textContent = "";
    rvUpdateApply();
  }

  function rvUpdateApply() {
    const n = RV.picked.size;
    const plan = rvBuildApplyPlan(Array.from(RV.picked), window.Tags.selected(), $("pos").value || "",
      name => window.Tags.matchTag(name));
    const preview = $("rvApplyPreviewBody");
    if (preview) {
      const list = values => values.length
        ? `<ul>${values.map(v => `<li>${esc(v)}</li>`).join("")}</ul>`
        : '<p class="meta">（沒有）</p>';
      const changed = plan.toBottom.length + plan.extraAdded;
      preview.innerHTML = changed
        ? `<section><h4>準備新增至標籤列 · ${plan.toBottom.length}</h4>${list(plan.toBottom)}</section>
           <section><h4>準備新增至補充描述 · ${plan.extraAdded}</h4>${list(plan.toExtra)}</section>
           <section><h4>已存在、將略過 · ${plan.skipped}</h4>${list(plan.skippedTags)}</section>`
        : `<p role="status">沒有可新增內容。${plan.skipped ? `已選內容都已存在，將略過 ${plan.skipped} 個。` : "選取標籤後，這裡會顯示實際寫入位置。"}</p>
           <section><h4>已存在、將略過 · ${plan.skipped}</h4>${list(plan.skippedTags)}</section>`;
    }
    // 尚未選取時停用加入按鈕，避免空操作；選取後才允許送入提示詞。
    $("revApply").disabled = n === 0;
    $("revApply").classList.toggle("dim", n === 0);
    $("revApply").title = n === 0 ? "請先點選想加入的標籤" : "";
    $("revApply").textContent = "加入目前提示詞（" + n + "）";
    $("revSelCount").textContent = "已選 " + n + " 個";
    $("revClear").disabled = n === 0;
    rvUpdateSelectionActions();
  }

  /* ── 分類瀏覽（分類依 TagCategories，成人標記依 Tags.isAdult）── */
  const RV_MODE_CATS = {
    all: null,
    character: new Set(["character", "expression"]),
    clothing: new Set(["clothing"]),
    body: new Set(["body"]),
    pose: new Set(["pose"]),
    composition: new Set(["composition"])
  };
  const RV_CAT_ORDER = ["character", "clothing", "body", "pose", "expression",
    "composition", "background", "style", "adult", "other"];

  function rvCatOf(name) {
    // 分類資料缺失時安全退回 other，不影響原有反推與加入提示詞流程
    if (!RV.catsReady) return "other";
    try { return window.TagCategories.of(name) || "other"; }
    catch (e) { return "other"; }
  }
  function rvCatName(id) {
    const c = RV.catsReady && window.TagCategories.categories;
    return (c && c[id]) || id;
  }
  function rvItems() {
    const out = [], seen = new Set();
    (RV.general || []).concat(RV.character || []).forEach(t => {
      const name = String((t && t.name) || "");
      if (!name || seen.has(name)) return;
      seen.add(name);
      const lib = window.Tags.matchTag(name);
      out.push({
        name: name,
        label: name.replace(/_/g, " "),
        zh: lib ? window.Tags.tagZh(lib) : "",
        score: (t && t.score) || 0,
        cat: rvCatOf(name),
        adult: window.Tags.isAdult(name)
      });
    });
    return out;
  }
  function rvAllowed() { return RV_MODE_CATS[RV.mode] || null; }
  function rvVisible() {
    const allow = rvAllowed();
    return rvItems().filter(it =>
      (!allow || allow.has(it.cat)) && (RV.cat === "*" || it.cat === RV.cat));
  }
  function rvRenderCats() {
    const allow = rvAllowed();
    const all = rvItems();
    const counts = {};
    RV_CAT_ORDER.forEach(c => { counts[c] = all.filter(it => it.cat === c &&
      (!allow || allow.has(c))).length; });
    $("revCats").innerHTML = RV_CAT_ORDER.map(c => {
      const on = RV.cat === c;
      const dim = allow && !allow.has(c) ? " dim" : "";
      return '<button type="button" class="rev-cat' + (on ? " on" : "") + dim +
        '" data-cat="' + esc(c) + '" role="tab" aria-selected="' + on + '">' +
        esc(rvCatName(c)) + '<b>' + counts[c] + '</b></button>';
    }).join("");
    $("revCatWarn").hidden = RV.catsReady;
  }
  function rvRenderModes() {
    document.querySelectorAll("#revModes .rev-mode-btn").forEach(b => {
      b.classList.toggle("on", b.dataset.mode === RV.mode);
    });
  }
  function rvRenderPicked() {
    const names = Array.from(RV.picked);
    $("revSelCount").textContent = "已選 " + names.length + " 個";
    if (!names.length) {
      $("revSelList").innerHTML = '<span class="rev-empty">尚未選取，點選上方標籤即可加入暫存</span>';
      return;
    }
    const byName = {};
    rvItems().forEach(it => { byName[it.name] = it; });
    $("revSelList").innerHTML = names.map(n => {
      const it = byName[n] || { label: String(n).replace(/_/g, " ") };
      const text = it.zh ? (it.zh + " · " + it.label) : it.label;
      return '<button type="button" class="rev-chip" data-drop="' + esc(n) +
        '" title="點一下取消">' + esc(text) + '<span>✕</span></button>';
    }).join("");
  }

  function rvError(msg) {
    const el = $("revError");
    el.textContent = msg;
    el.hidden = false;
  }

  function rvExplain(e) {
    const m = String((e && e.message) || e);
    const code = (e && e.code) || "";
    const status = e && e.status;
    // 後端 /api/reverse 的 WORKER_ERROR 包含「資源不存在」與「服務暫時失敗」：
    // 先用 code 判斷大類，再從 error 內容區分是否為找不到 Worker（server.py 找不到 WD14 Python/Worker）。
    if (code === "WD14_NOT_CONFIGURED" ||
        (code === "WORKER_ERROR" && /找不到 WD14|未安裝|not found/i.test(m)))
      return "WD14 反推功能尚未安裝或未完成設定，所以這張圖沒有分析了。基本生圖不受影響，可以繼續用；若要啟用反推，請先準備 WD14 的 Worker、模型與 Python 環境。";
    if (code === "WORKER_ERROR")
      return "反推服務暫時沒回應，按一下 F5 重新整理再試；基本生圖不受影響。";
    // 忙碌（429）不是失敗：直接顯示後端的白話訊息，不要冠「反推失敗」
    if (code === "BUSY" || /太多|等一下再試|稍等|忙碌/.test(m)) return m;
    if (code === "TMP_FAIL") return "暫存圖片失敗，請重新選一次圖片再試。";
    if (/逾時/.test(m)) return "分析太久了，這次沒等到結果。按「反推標籤」再試一次，或換張小一點的圖。";
    if (status === 502 || status === 503 || /Failed to fetch|network error/i.test(m))
      return "反推服務沒回應，按一下 F5 重新整理再試。";
    if (/只認|格式/.test(m)) return "這個檔案格式不行，請換 PNG 或 JPG 圖片。";
    if (/太大/.test(m)) return "圖片太大囉，換小一點的再試（最長邊 1024px 會自動縮）。";
    if (/太小/.test(m)) return "這張圖太小了，看不出內容，換大一點的試試。";
    if (/壞了|空的/.test(m)) return "圖片資料有問題，重新選一次圖片就好。";
    return "反推失敗：" + m;
  }

  function rvDownscale(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const max = 1024;
        const w0 = img.naturalWidth || img.width;
        const h0 = img.naturalHeight || img.height;
        if (!w0 || !h0 || Math.max(w0, h0) <= max) { resolve(dataUrl); return; }
        const k = max / Math.max(w0, h0);
        const w = Math.max(1, Math.round(w0 * k));
        const h = Math.max(1, Math.round(h0 * k));
        const cv = document.createElement("canvas");
        cv.width = w; cv.height = h;
        const ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        try { resolve(cv.toDataURL("image/png")); } catch (e) { reject(e); }
      };
      img.onerror = () => reject(new Error("decode failed"));
      img.src = dataUrl;
    });
  }

  function rvPick(file) {
    if (!file) return;
    if (RV.running) {
      toast("正在分析中，請等分析完成再更換圖片", "warn");
      return;
    }
    $("revError").hidden = true;
    if (!RV_MIME.test(file.type || "")) {
      rvError("這不是圖片，請選 PNG、JPG、WebP 或 GIF。");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      rvError("圖片太大了（上限 20 MB），請換小一點的。");
      return;
    }
    const seq = ++rvLoadSeq;
    const prevFile = RV.file, prevUrl = RV.dataUrl;
    // 失敗（含被更新的貼上取代）時不要動到已經成功的圖片與狀態
    const fail = msg => {
      if (seq !== rvLoadSeq) return;
      RV.file = prevFile;
      RV.dataUrl = prevUrl;
      $("revRun").disabled = !RV.dataUrl;
      rvError(msg);
    };
    RV.file = file;
    RV.dataUrl = "";
    $("revRun").disabled = true;
    const reader = new FileReader();
    reader.onerror = () => fail("圖片讀取失敗，換一張試試。");
    reader.onload = () => {
      if (seq !== rvLoadSeq) return;
      rvDownscale(reader.result).then(url => {
        if (seq !== rvLoadSeq) return;
        rvResetResult();
        RV.dataUrl = url;
        $("revPreview").src = url;
        $("revPreview").hidden = false;
        $("revHint").hidden = true;
        $("revFileMeta").textContent = (file.name || "貼上的圖片") + " · " +
          Math.max(1, Math.round(file.size / 1024)) + " KB";
        $("revRun").disabled = false;
        $("revStatus").textContent = "準備好了，按「反推標籤」開始。";
      }).catch(() => fail("圖片讀取失敗，換一張試試。"));
    };
    reader.readAsDataURL(file);
  }

  async function rvRun() {
    if (RV.running || !RV.dataUrl) return;
    RV.running = true;
    $("revRun").disabled = true;
    $("revRun").textContent = "分析中…";
    $("revError").hidden = true;
    $("revStatus").textContent = "正在分析圖片，大約要 5～15 秒，請稍等…";
    try {
      const r = await fetch("/api/reverse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          image: RV.dataUrl, threshold: 0.35, character_threshold: 0.85,
          model: RV.model
        })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        // 保留後端錯誤碼與 HTTP status，讓 rvExplain 用 code 判斷，而不是只猜訊息文字
        const err = new Error(j.error || ("HTTP " + r.status));
        err.code = j.code || "";
        err.status = r.status;
        throw err;
      }
      RV.rating = j.rating || null;
      RV.general = Array.isArray(j.general) ? j.general : [];
      RV.character = Array.isArray(j.character) ? j.character : [];
      RV.timing = j.timing || {};
      rvRender();
      const n = RV.general.length + RV.character.length;
      $("revStatus").textContent = n
        ? ("找到 " + n + " 個候選標籤，點選想加入的項目；也可批次選取目前顯示的標籤。")
        : "這張圖沒找到標籤，換一張試試。";
    } catch (e) {
      rvError(rvExplain(e));
      $("revStatus").textContent = "";
    } finally {
      RV.running = false;
      $("revRun").disabled = !RV.dataUrl;
      $("revRun").textContent = "反推標籤";
      rvUpdateApply();
    }
  }

  function rvRenderTags() {
    const list = rvVisible();
    const el = $("revTags");
    $("revTagCount").textContent = list.length ? ("（" + list.length + "）") : "";
    if (!list.length) {
      el.innerHTML = '<div class="rev-empty">這個分類沒有標籤，換一個分類或模式看看。</div>';
      rvUpdateSelectionActions();
      return;
    }
    el.innerHTML = list.map(it => {
      const tip = it.zh ? (it.zh + " · " + it.name) : it.name;
      const text = it.zh ? (it.zh + " · " + it.label) : it.label;
      return '<button type="button" class="rev-tag' + (it.adult ? " adult" : "") +
        (RV.picked.has(it.name) ? " on" : "") + '" data-name="' + esc(it.name) +
        '" title="' + esc(tip) + '"><span>' + esc(text) + '</span><i>' +
        Math.round(it.score * 100) + '</i></button>';
    }).join("");
    rvUpdateSelectionActions();
  }

  function rvRender() {
    const r = RV.rating;
    if (r && r.name) {
      $("revRating").hidden = false;
      $("revRating").innerHTML = "內容分級：<b>" + esc(r.name) + "</b>" +
        "<span class=\"meta\">（" + Math.round((r.score || 0) * 100) + "%，只供參考）</span>";
    } else {
      $("revRating").hidden = true;
    }
    // 反推結果只作候選清單；必須由使用者明確點選，才會進入暫存區。
    RV.picked = new Set();
    rvRenderCats();
    rvRenderModes();
    rvRenderTags();
    rvRenderPicked();
    const t = RV.timing || {};
    const bits = [];
    if (t.inference_seconds) bits.push("推論 " + t.inference_seconds + "s");
    if (t.total_seconds) bits.push("合計 " + t.total_seconds + "s");
    $("revFootMeta").textContent = bits.join(" · ");
    rvUpdateApply();
  }

  function rvToggleTag(e) {
    const b = e.target.closest(".rev-tag");
    if (!b) return;
    const name = b.dataset.name;
    if (RV.picked.has(name)) RV.picked.delete(name);
    else RV.picked.add(name);
    b.classList.toggle("on", RV.picked.has(name));
    rvRenderPicked();
    rvUpdateApply();
  }

  function rvDropChip(e) {
    const b = e.target.closest(".rev-chip");
    if (!b) return;
    RV.picked.delete(b.dataset.drop);
    rvRenderPicked();
    rvRenderTags();
    rvUpdateApply();
  }

  // 批次操作只作用於目前畫面實際顯示的標籤，跨分類已選項目不受影響。
  function rvSetVisible(on) {
    rvVisible().forEach(it => { if (on) RV.picked.add(it.name); else RV.picked.delete(it.name); });
    rvRenderTags();
    rvRenderPicked();
    rvUpdateApply();
  }

  function rvUpdateSelectionActions() {
    const visible = rvVisible();
    const selected = visible.reduce((n, it) => n + (RV.picked.has(it.name) ? 1 : 0), 0);
    $("revSelAll").disabled = !visible.length || selected === visible.length;
    $("revSelNone").disabled = selected === 0;
  }

  function rvPickCat(cat) {
    const allow = rvAllowed();
    if (allow && !allow.has(cat)) RV.mode = "all";
    RV.cat = (RV.cat === cat) ? "*" : cat;
    rvRenderCats();
    rvRenderModes();
    rvRenderTags();
  }

  function rvPickMode(mode) {
    RV.mode = mode;
    RV.cat = "*";   // 讓該模式的所有分類一次顯示（角色模式含 character + expression）
    rvRenderCats();
    rvRenderModes();
    rvRenderTags();
  }

  function rvApply() {
    if (!RV.picked.size) { toast("請先勾選想加的標籤", "warn"); return; }
    const posBefore = ($("pos").value || "");
    let split;
    try {
      split = rvBuildApplyPlan(Array.from(RV.picked), window.Tags.selected(), posBefore,
        name => window.Tags.matchTag(name));
    } catch (e) {
      toast("加入失敗，原提示詞未變更", "warn");
      return;
    }
    // 路徑一：CATS 已知 → 底部標籤列（addTags 自帶去重並透過 tags:change 更新 UI）
    const addedBottom = split.toBottom.length ? window.Tags.addTags(split.toBottom) : 0;
    // 路徑二：CATS 未知 → 正向提示詞欄位（增量合併，保留原始格式）
    let addedExtra = 0;
    if (split.toExtra.length) {
      if (split.extraAdded) {
        $("pos").value = split.extraText;
        try { localStorage.setItem("ui.extra", split.extraText); } catch (e) { /* 無痕模式 */ }
        addedExtra = split.extraAdded;
        updateWarn();
      }
    }
    if (!addedBottom) syncGo();   // 底部路徑已由 tags:change 觸發，避免重複更新
    // RV.picked 故意不清空：使用者可以再檢查、調整，或用「清空暫存」自行清除
    closeReverse();
    const total = addedBottom + addedExtra;
    if (total) {
      toast("已加入目前提示詞：" + total + " 個標籤（底部 " + addedBottom + "、補充描述 " + addedExtra + "）" +
        (split.skipped ? "，略過 " + split.skipped + " 個重複" : ""), "ok");
    } else {
      toast("目前提示詞已包含所選標籤，沒有新增內容", "warn");
    }
  }

  function openReverse() {
    $("revRun").disabled = !RV.dataUrl;
    openDialog($("revModal"), closeReverse, $("revDrop"));   // 打開就能直接 Ctrl+V，不必先點反推區
  }

  function closeReverse() { closeDialog($("revModal")); }
  /* ── 初始化 ────────────────────────────────────────────── */
  function init() {
    window.Tags.init();

    // 設定
    applySettings();
    $("sizes").onclick = e => {
      const b = e.target.closest("button");
      if (!b) return;
      S.settings.size = b.dataset.size;
      applySettings(); persistSettings();
    };
    $("counts").onclick = e => {
      const b = e.target.closest("button");
      if (!b) return;
      S.settings.n = +b.dataset.n;
      applySettings(); persistSettings();
    };
    $("q").onchange = () => {
      S.settings.quality = $("q").checked;
      persistSettings();
      syncGo();
    };
    const ltp = $("loraTriggerPos");
    if (ltp) ltp.onclick = e => {
      const b = e.target.closest("button[data-pos]");
      if (!b) return;
      S.settings.loraTriggerPos = b.dataset.pos === "end" ? "end" : "front";
      applySettings();
      persistSettings();
      toast(S.settings.loraTriggerPos === "end"
        ? "LoRA 觸發詞會排在提示詞最後面"
        : "LoRA 觸發詞會排在品質詞後面、標籤前面", "ok");
    };
    ["neg", "steps", "cfg", "seed"].forEach(id => {
      $(id).addEventListener("change", persistSettings);
    });
    const btnNegClear = $("btnNegClear");
    if (btnNegClear) btnNegClear.onclick = () => { $("neg").value = ""; persistSettings(); toast("已清除負面提示詞", "ok"); };
    const btnNegDefault = $("btnNegDefault");
    if (btnNegDefault) btnNegDefault.onclick = () => { $("neg").value = DEFAULT_NEG; persistSettings(); toast("已套用預設負面", "ok"); };
    const btnNegCopy = $("btnNegCopy");
    if (btnNegCopy) btnNegCopy.onclick = async () => {
      try { await navigator.clipboard.writeText($("neg").value); toast("已複製負面", "ok"); }
      catch (e) { toast("複製失敗", "warn"); }
    };
    $("ckpt").onchange = () => { persistSettings(); cvOnCkptChange(); };

    // LoRA 探索中心
    $("btnLoraExplore").onclick = cvOpenModal;
    $("exploreClose").onclick = cvCloseModal;
    $("cvKeyEdit").onclick = () => {
      CV.key.formOpen = true; CV.key.result = ""; CV.key.resultKind = "";
      renderKeyUI();
      const i = $("cvKeyInput"); if (i) i.focus();
    };
    $("cvKeyCancel").onclick = () => {
      CV.key.formOpen = false;
      const i = $("cvKeyInput"); if (i) i.value = "";
      renderKeyUI();
    };
    $("cvKeySave").onclick = cvKeySave;
    $("cvKeyTest").onclick = cvKeyTest;
    $("cvKeyRemove").onclick = cvKeyRemove;
    $("exploreModal").onclick = e => {
      if (e.target.id === "exploreModal" || e.target.closest("[data-close]")) cvCloseModal();
    };
    $("cvGo").onclick = () => cvRunSearch(true);
    $("cvMore").onclick = () => cvRunSearch(false);
    $("cvSearch").addEventListener("input", () => {
      CV.query = $("cvSearch").value;
      cvQueueSearch();
    });
    $("cvSearch").addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); cvRunSearch(true); }
    });
    $("cvSort").onchange = () => { CV.sort = $("cvSort").value; cvRunSearch(true); };
    $("cvPeriod").onchange = () => { CV.period = $("cvPeriod").value; cvRunSearch(true); };
    $("cvNsfw").onchange = () => { CV.nsfw = !!$("cvNsfw").checked; cvRunSearch(true); };
    $("cvHideBad").checked = !!CV.hideBad;
    $("cvHideBad").onchange = () => {
      CV.hideBad = !!$("cvHideBad").checked;
      saveJSON("ui.cvHideBad", CV.hideBad);
      renderExplore();
    };
    $("cvResults").addEventListener("click", e => {
      if (e.target && e.target.id === "cvRetry") { cvRunSearch(true); return; }
      const dl = e.target && e.target.closest("[data-cv-download]");
      if (dl) { cvDownload(dl.dataset.cvDownload); return; }
      const pv = e.target && e.target.closest("[data-cv-preview]");
      if (pv) cvOpenPreview(pv.dataset.cvPreview);
    });
    $("cvDlCancel").onclick = cvCancelDownload;

    // 角色 LoRA：選取清單在主畫面，搜尋／觸發詞在視窗
    renderLoraSelected();
    $("btnLoraPick").onclick = openLoraModal;
    $("loraClose").onclick = closeLoraModal;
    $("loraModal").onclick = e => { if (e.target.id === "loraModal" || e.target.closest("[data-close]")) closeLoraModal(); };
    $("loraSearch").addEventListener("input", loraOnPickInput);
    $("loraPickList").addEventListener("click", loraOnPickClick);
    $("loraList").addEventListener("input", loraOnListInput);
    $("loraList").addEventListener("change", loraOnListChange);
    $("loraList").addEventListener("click", loraOnListClick);
    $("loraTrigPanel").addEventListener("click", loraOnTriggersClick);
    $("loraTrigPanel").addEventListener("change", loraOnTriggersChange);
    $("loraTrigPanel").addEventListener("keydown", loraOnTriggersKey);
    $("loraRestoreNotice").addEventListener("click", e => {
      const yes = e.target.closest("[data-lora-restore]");
      if (!yes) return;
      if (yes.dataset.loraRestore === "yes") { loraRestoreFromServer(); return; }
      LORA_SYNC.dismissed = true;
      renderLoraRestoreNotice();
    });
    $("loraBackupNotice").addEventListener("click", e => {
      const restore = e.target.closest("[data-backup-restore]");
      if (restore) { confirmLoraBackup(restore.dataset.backupRestore, true); return; }
      const b = e.target.closest("[data-backup-confirm]");
      if (b) confirmLoraBackup(b.dataset.backupConfirm, false);
    });
    $("loraTrigPanel").addEventListener("click", e => {
      if (e.target && e.target.id === "loraTrigSave") loraSaveTriggerInput();
    });
    $("btnDice").onclick = () => {
      $("seed").value = String(Math.floor(Math.random() * 4294967295));
      persistSettings();
    };

    // 補充描述：只還原「新版」欄位，舊版 UI 留下的整段英文提示詞不再帶入（避免偷偷塞 89 個標籤）
    try {
      const v = localStorage.getItem("ui.extra");
      if (v) { $("pos").value = v; }
    } catch (e) { /* ignore */ }
    $("pos").addEventListener("input", () => {
      try { localStorage.setItem("ui.extra", $("pos").value); } catch (e) { /* ignore */ }
      updateWarn();
      syncGo();
    });
    $("neg").addEventListener("input", () => {
      persistSettings();
      updateNegWarn();
    });
    updateNegWarn();
    $("warn").onclick = e => {
      const b = e.target.closest(".wchip");
      if (!b) return;
      const w = b.dataset.w;
      $("search").value = w;
      $("search").dispatchEvent(new Event("input"));
      toast(`已搜尋「${w}」，點標籤取代它`, "ok");
    };

    // 底列
    $("go").onclick = () => generate();
    $("btnCancel").onclick = () => cancel();
    $("btnClear").onclick = () => { window.Tags.clear(); updateWarn(); syncGo(); };
    $("btnPreview").onclick = showPromptModal;
    // 衝突卡：事件委派 + 選取改變後即時重算（讓使用者按生成前就能處理衝突）
    CNF.undo = conflictCore() ? conflictCore().undoStack() : null;
    bindConflictPanel();
    window.addEventListener("tags:change", scheduleConflictRefresh);
    renderConflictPanel(null);
    $("btnHelp").onclick = showHelp;
    // 圖片反推（WD14）
    $("btnReverse").onclick = openReverse;
    $("revClose").onclick = closeReverse;
    $("revClose2").onclick = closeReverse;
    $("revRun").onclick = rvRun;
    $("revApply").onclick = rvApply;
    // 反推模型切換（EVA02 預設 / ViT 快速）
    const revModelBtns = $("revModal").querySelectorAll(".rev-model-btn");
    revModelBtns.forEach(b => {
      b.onclick = () => {
        RV.model = b.dataset.model;
        revModelBtns.forEach(x => x.classList.toggle("on", x === b));
      };
    });
    $("revModal").onclick = e => { if (e.target.id === "revModal") closeReverse(); };
    $("revTags").onclick = rvToggleTag;
    $("revSelList").onclick = rvDropChip;
    $("revCats").onclick = e => {
      const b = e.target.closest(".rev-cat");
      if (b) rvPickCat(b.dataset.cat);
    };
    $("revModes").onclick = e => {
      const b = e.target.closest(".rev-mode-btn");
      if (b) rvPickMode(b.dataset.mode);
    };
    $("revSelAll").onclick = () => rvSetVisible(true);
    $("revSelNone").onclick = () => rvSetVisible(false);
    $("revClear").onclick = () => { RV.picked.clear(); rvRenderTags(); rvRenderPicked(); rvUpdateApply(); };
    $("revDrop").onclick = () => $("revFile").click();
    $("revDrop").onkeydown = e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("revFile").click(); }
    };
    $("revDrop").ondragover = e => { e.preventDefault(); $("revDrop").classList.add("over"); };
    $("revDrop").ondragleave = () => $("revDrop").classList.remove("over");
    $("revDrop").ondrop = e => {
      e.preventDefault();
      $("revDrop").classList.remove("over");
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      rvPick(f);
    };
    $("revFile").onchange = e => {
      const f = e.target.files && e.target.files[0];
      rvPick(f);
      e.target.value = "";
    };
    // 只在反推區貼上：從 clipboard 取第一個 image/* 檔案，其餘（含文字）完全不碰
    $("revDrop").addEventListener("paste", e => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      let file = null;
      for (const it of Array.from(items)) {
        if (it.kind === "file" && /^image\//i.test(it.type || "")) {
          file = it.getAsFile();
          if (file) break;
        }
      }
      if (!file) return;
      e.preventDefault();
      rvPick(file);   // 格式/容量檢查、縮圖、預覽都交給既有流程
    });
    // 圖片拖到視窗空白處時，不要讓瀏覽器直接開圖
    window.addEventListener("dragover", e => e.preventDefault());
    window.addEventListener("drop", e => e.preventDefault());

    $("btnRandom").onclick = () => {
      const n = surpriseCombo();
      toast(`套用「${n}」`, "ok");
    };
    $("btnEmptyRandom").onclick = () => { $("btnRandom").click(); };
    const openFolder = async () => {
      if (!S.outOk) {
        toast(S.outError || "尚未設定輸出資料夾，請到右欄輸出設定指定", "warn", 5000);
        return;
      }
      try {
        const r = await fetch("/open-output");
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
      } catch (e) {
        toast("無法開啟資料夾：" + (e.message || e), "err", 5000);
      }
    };
    $("btnOpenFolder").onclick = openFolder;
    $("btnSetOutput").onclick = openOutputDirModal;

    // 輸出設定收合／展開：只改 class 與可及性，不碰任何設定值或 localStorage
    const settingsPanel = document.querySelector(".settings");
    const setCollapsed = on => {
      const ws = document.querySelector(".workspace");
      const rail = $("settingsRail");
      if (!ws || !settingsPanel || !rail) return;
      ws.classList.toggle("settings-collapsed", on);
      settingsPanel.classList.toggle("collapsed", on);
      settingsPanel.querySelectorAll(".set-head, .set-body, .set-foot").forEach(el => {
        el.inert = on;
        if (on) el.setAttribute("aria-hidden", "true");
        else el.removeAttribute("aria-hidden");
      });
      rail.hidden = !on;
    };
    $("btnSettingsCollapse").onclick = () => setCollapsed(true);
    $("settingsRail").onclick = () => setCollapsed(false);
    window.addEventListener("resize", () => {
      if (innerWidth <= 1100 && settingsPanel.classList.contains("collapsed")) setCollapsed(false);
    });

    // 狀態列：點一下 = 檢查 / 啟動（外部模式只提示，不代啟動）
    $("statusPill").onclick = async () => {
      const ok = await checkComfy(true);
      if (ok) return;
      if (S.external) {
        toast("目前是外部連線模式，請自行啟動 ComfyUI，或檢查 COMFY_URL 的設定。", "warn", 6000);
        return;
      }
      startComfy();
    };

    // 舞台事件
    $("stageResults").onclick = e => {
      const act = e.target.closest("[data-act]");
      const card = e.target.closest(".shot");
      if (!card) return;
      const it = S.results[+card.dataset.i];
      if (!it) return;
      const gIdx = it.image_id ? S.hist.findIndex(x => x.image_id === it.image_id)
                               : S.hist.findIndex(x => x.url === it.url);
      // 已入庫且 S.hist 找得到 → 用歷史清單與正確索引。
      // 找不到（剛生成、S.hist 尚未同步、或尚未入庫）→ 用目前 S.results 與卡片索引；
      // 不可退回 S.hist 的固定第 0 張，否則新圖放大會顯示舊歷史圖。
      const inHist = gIdx >= 0;
      const lbList = inHist ? S.hist : S.results;
      const lbI = inHist ? gIdx : +card.dataset.i;
      if (act) {
        const a = act.dataset.act;
        if (a === "zoom") openLightbox(lbList, lbI);
        if (a === "dl") download(it);
        if (a === "seed") reuseSeed(it);
        if (a === "prompt") reuseTextPrompt(it);
        if (a === "restore") reusePrompt(it);
        if (a === "del") confirmDelete(it);
      } else {
        openLightbox(lbList, lbI);
      }
    };
    $("histBar").onclick = e => {
      const del = e.target.closest(".thumb-del");
      if (del) {
        const it = S.hist[+del.dataset.del];
        if (it) removeHistoryItem(it);
        return;
      }
      const t = e.target.closest(".thumb");
      if (!t) return;
      openLightbox(S.hist, +t.dataset.i);
    };
    // 橫向捲動：把垂直滾輪轉成水平捲動（滑鼠指向時才能用滾輪）
    function enableWheelScroll(el) {
      if (!el) return;
      el.addEventListener("wheel", e => {
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        if (el.scrollWidth <= el.clientWidth) return;
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }, { passive: false });
    }
    enableWheelScroll($("histBar"));

    // 大圖
    $("lbClose").onclick = closeLightbox;
    $("lbPrev").onclick = () => lbStep(-1);
    $("lbNext").onclick = () => lbStep(1);
    $("lightbox").onclick = e => { if (e.target.id === "lightbox") closeLightbox(); };
    $("lbDownload").onclick = () => download(S.lbList[S.lbIndex]);
    $("lbRemove").onclick = () => removeHistoryItem(S.lbList[S.lbIndex]);
    $("lbDel").onclick = () => confirmDelete(S.lbList[S.lbIndex]);
    $("lbSeed").onclick = () => { reuseSeed(S.lbList[S.lbIndex]); closeLightbox(); };
    $("lbPrompt").onclick = () => { reuseTextPrompt(S.lbList[S.lbIndex]); closeLightbox(); };
    $("lbRestore").onclick = () => { reusePrompt(S.lbList[S.lbIndex]); closeLightbox(); };
    $("lbApply").onclick = () => caOpen(S.lbList[S.lbIndex]);
    $("lbCompose").onclick = () => cpOpen(S.lbList[S.lbIndex]);
    if ($("lbSwap")) $("lbSwap").onclick = () => swOpen(S.lbList[S.lbIndex]);
    $("lbReverse").onclick = reverseLightboxImage;

    // 視窗
    $("modalClose").onclick = closeModal;
    $("modal").onclick = e => {
      if (e.target.id === "modal" || e.target.closest("[data-close]")) closeModal();
    };
    // 分類套用：事件委派，重繪預覽後不需要重新綁定。
    $("modalBody").addEventListener("click", caOnClick);
    $("modalBody").addEventListener("change", caOnChange);
    $("modalBody").addEventListener("input", caOnInput);
    // 素材增量組合：同樣用事件委派，與分類套用共用 modalBody。
    $("modalBody").addEventListener("click", cpOnClick);
    $("modalBody").addEventListener("change", cpOnChange);
    $("modalBody").addEventListener("keydown", cpOnKeydown);
    // 智慧換角：與分類套用／素材組合共用 modalBody，但只用 data-sw，互不干擾。
    $("modalBody").addEventListener("click", swOnClick);
    $("modalBody").addEventListener("change", swOnChange);
    $("modalBody").addEventListener("input", swOnInput);
    // 標籤事件只當「可能變了」的提醒：真正的判定由指紋比對決定，
    // 因此單純重畫（收藏、學習標籤、跨分頁同步…）不會讓有效的預覽失效。
    window.addEventListener("tags:change", (e) => {
      if (!SW.active || SW.applying) return;
      swCheckStale((e && e.detail && e.detail.reason) || "render");
    });
    $("pos").addEventListener("input", () => { if (SW.active && !SW.applying) swCheckStale("pos"); });
    // 目標 LoRA 的設定變了（觸發詞、權重、啟用狀態…）→ 預覽依賴的資料變了。
    window.addEventListener("lora:change", () => { if (SW.active && !SW.applying) swCheckStale("lora"); });

    // 進階設定：行內收合，記住展開狀態
    const advBox = $("advBox");
    try { advBox.open = localStorage.getItem("ui.advOpen") === "1"; } catch (e) { /* ignore */ }
    window.Tags.refresh();
    advBox.addEventListener("toggle", () => {
      try { localStorage.setItem("ui.advOpen", advBox.open ? "1" : "0"); } catch (e) { /* ignore */ }
      if (window.Tags && typeof window.Tags.refresh === "function") window.Tags.refresh();
    });
    renderLoraBackupNotice();
    renderLoraRestoreNotice();
    // 啟動自我檢查：瀏覽器沒有 LoRA 設定、但伺服器端有存檔 → 顯示可忽略的還原提示
    loraCheckServerBackup();
    const startupBackups = window.LoraMigration.parseBackup(localStorage);
    if (startupBackups.error) toast(startupBackups.error.message, "err", 6500);
    else {
      const count = startupBackups.value.backups.filter(x => x && x.status === "pending").length;
      if (count) toast(`有 ${count} 筆 LoRA 遷移備份待確認；可在角色 LoRA 區查看狀態。`, "warn", 7000);
    }
    $("seedLock").onclick = () => {
      $("seed").value = "-1";
      persistSettings();
      toast("種子已改回每次隨機", "ok");
    };
    ["neg", "steps", "cfg", "seed"].forEach(id => {
      $(id).addEventListener("input", persistSettings);
    });

    // 快捷鍵
    document.addEventListener("keydown", e => {
      const tag = (e.target.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select";
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); if (!topDialog()) generate(); return; }
      if (e.key === "Escape") {
        const td = topDialog();
        if (td) { td.close(); return; }   // 最上層的視窗先關（刪除確認會浮在燈箱上）
        if (S.running) {
          // 生成中誤按 Esc 很容易：連按兩次才真的取消
          const now = Date.now();
          if (now - lastEscAt < 1500) { lastEscAt = 0; cancel(); }
          else { lastEscAt = now; toast("再按一次 Esc 取消生成", "warn", 1500); }
        }
        return;
      }
      const td = topDialog();
      if (td && td.el === $("lightbox")) {
        if (e.key === "ArrowLeft") lbStep(-1);
        if (e.key === "ArrowRight") lbStep(1);
        return;
      }
      if (td) return;
      if (typing) return;
      if (e.key === "/") { e.preventDefault(); $("search").focus(); }
      if (e.key === "?") showHelp();
    });

    $("btnHistoryLib").onclick = openHistoryModal;

    // 舞台初始狀態：歷史由 SQLite 分頁載入；載入完成後顯示最近一批，不再依赖 ui.gallery 24 筆
    renderHistory();
    showStage("empty");
    historyBootstrap().then(() => {
      if (!S.running && S.hist.length) {
        const lastAt = S.hist[0].at;
        const lastBatch = S.hist.filter(g => g.at === lastAt);
        S.results = lastBatch;
        renderResults(lastBatch);
        showStage("results");
      }
    });

    window.addEventListener("tags:change", () => { syncGo(); });
    window.addEventListener("storage", (e) => {
      if (!e || !e.key) return;
      // 統計的 main/evt/fav/broken key 都要觸發重建，但重建是唯讀，不會產生寫入迴圈
      if (SHARED_KEYS.has(e.key) || e.key.indexOf("ui.tagStats") === 0) syncSharedState();
    });
    updateWarn();
    syncGo();

    // 輸出資料夾：由後端回報，不在前端寫死路徑
    fetch("/api/status", { cache: "no-store" }).then(r => r.json()).then(j => {
      applyOutputStatus(j);
      if (j && typeof j.external === "boolean") S.external = j.external;
    }).catch(() => { /* 保持預設文字 */ });

    // ComfyUI 狀態：開場檢查 + 每 20 秒輕量更新
    checkComfy();
    setInterval(() => { if (!S.running) checkComfy(true); }, 20000);

    // 圖片被刪的同步：開頁一次，之後回到視窗 / 每 45 秒各一次
    $("lbImg").addEventListener("error", () => { if (!$("lightbox").hidden) syncGallery(); });
    syncGallery();
    window.addEventListener("focus", () => {
      if (!S.running) syncGallery();
      syncSharedState();   // 與 storage event 共用同一套同步邏輯
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !S.running) syncGallery();
    });
    setInterval(() => { if (!S.running) syncGallery(); }, 45000);
    setInterval(() => {
      if (!S.running) return;
      const secs = Math.round((Date.now() - S.t0) / 1000);
      const ahead = Math.max(0, S.queue - 1);
      $("progSub").textContent = `已用 ${secs} 秒` +
        (ahead > 0 ? ` · 還有 ${ahead} 個排隊` : "");
    }, 1000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
