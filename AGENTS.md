# AGENTS.md — Sid-simple-ui 開發規範（公開版）

> 這份文件給 AI Coding Agent 與開發者閱讀。一般使用者請看 `README.md`。
>
> **本文件以目前工作區程式碼為準。** 文件的 HEAD、Git 數量、測試數字都是歷史快照；開始任務時先重新查 Git 與 CodeGraph。

## 0. 先讀這裡

如果你（或你的 agent）第一次接觸這個專案，**先讀 [`docs/agent-quickstart.md`](docs/agent-quickstart.md)**：

- 這個專案是什麼、與 ComfyUI 的關係（外部單頁前端，使用者自備 ComfyUI、模型與顯卡）
- 前置條件與檢查清單、取得程式碼與啟動步驟（`python server.py` → <http://127.0.0.1:7860>）
- 第一次成功的判定條件、常見失敗的白話排查
- 檔案地圖速查、資料契約與資料存放位置（瀏覽器 `ui.*` 鍵、伺服器端資料夾）
- 測試與開發流程（隔離 profile、mock 服務）、修改前端時的紅線

開始任務前先跑一次唯讀的環境自我檢查：

```powershell
python devtools/doctor.py
```

`devtools/doctor.py` 不會啟動或停止任何服務、不會修改任何檔案或設定、不會安裝任何東西，也不會碰 ComfyUI；它只回報「正常／需要注意／不影響」，可加 `--comfy-url` / `--ui-port` 覆寫檢查位址。

兩份文件的分工：**quickstart 負責「把它架起來」，本文件（AGENTS.md）負責「改得對」**。兩者都只描述現行程式碼的行為；文件與程式不一致時以程式碼為準。

**審查與交付**：所有進入 `main` 的改動（含 AI Agent 產出）依 [`docs/code-review-standard.md`](docs/code-review-standard.md) 判定品質與紅線、依 [`docs/code-review-process.md`](docs/code-review-process.md) 執行流程；提交前先跑唯讀門禁 `python devtools/review_gate.py`（用法見 [`devtools/README.md`](devtools/README.md)）。

---

## 1. 專案定位與產品目標

Sid-simple-ui 是 ComfyUI 的**外部極簡生圖前端**：使用者自己安裝並啟動 ComfyUI，本專案只提供一個單頁介面，讓使用者點標籤、按一顆生成鍵就得到圖片。

產品目標：一屏到底、只有一個主要動作、錯誤訊息用白話、沒有死路。任何修改都不得破壞「猴子也能上手」的簡單性。

公開 Repo 不包含 ComfyUI、模型、WD14 Worker 或任何使用者資料；Repo 裡**有** LoRA「下載並安裝」的程式碼（見 §5.1 與 §10.2），但不含任何模型檔。不要假設開發者本機環境存在。

## 2. Repository 結構與檔案職責

```
index.html          版面骨架（頂列 / 標籤庫 / 舞台 / 設定 / 動作列）；同時決定 JS 載入順序
app.css             設計 token 與全部樣式（深紫主題）
app.js              主 orchestrator：生成流程、進度、取消、歷史、燈箱、LoRA/Civitai UI、快捷鍵（IIFE）
tags.js             標籤庫、選取/組裝/統計、標籤正規化；暴露 window.Tags（IIFE）
dict.js             中文 → Danbooru 英文對照與轉義；暴露 window.Dict（IIFE）
prompt_core.js      PromptModel v2 + PromptComposer：純資料層，提示詞正規化與組裝（IIFE）
tag_categories.js   標籤分類表；暴露 window.TagCategories（IIFE）
tag_semantics.js    標籤語意基礎：canonical／alias／slot／互斥／來源權限；暴露 window.TagSemantics（IIFE）
smart_swap_core.js  Smart Character Swap 的純規則 planner／逐項選擇／fingerprint；暴露 window.SmartSwapCore（IIFE）
lora_migration.js   ui.loras v1→v2 的交易式遷移與安全備份；暴露 window.LoraMigration（IIFE）
lora_core.js        LoRA 純資料層：ui.loras v1/v2 解析與序列化、觸發詞清理／去重／上限、作者建議與採用紀錄（含連結／套用／解除 Civitai 版本的持久化規則）、快照取詞、固定 Workflow wf() 與 LoRA 節點串接；暴露 window.LoraCore（IIFE）
civitai_core.js     探索中心純資料層：LoRA 版本對 Checkpoint 的適配分級、最佳版本挑選、穩定排序與篩選、成熟內容判斷；暴露 window.CivitaiCore（IIFE）
category_apply_core.js 分類套用純資料層：標籤→分類、候選建立、套用規劃、補充描述合併去重；暴露 window.CategoryApplyCore（IIFE）
conflict_action_core.js 衝突處理的純邏輯：穩定指紋、每側可做動作與來源說明、移除計算、LoRA 觸發詞「本次不帶入」抑制表、記憶體復原堆疊；暴露 window.ConflictActionCore（IIFE）
conflict_notice.js  生成前衝突提示卡的呈現層（分級／來源分組／可點晶片，輸出 HTML 字串）；暴露 window.ConflictNotice（IIFE）
history_detail_core.js 歷史圖片「這張的設定」與「兩張比較」的純資料層：設定模型、標籤／LoRA／參數差異；暴露 window.HistoryDetailCore（IIFE）
history_db.py       SQLite 歷史資料庫：歷史索引與 metadata 的唯一真相（圖片本體留在檔案系統）
comfy_lora_paths.py Windows 唯讀重建 ComfyUI LoRA 搜尋路徑（Phase B1；不下載、不碰 GPU）
r18.json            成人標籤資料（目前沒有 runtime 程式碼讀取它；成人標籤實際內嵌在 tags.js，只有 devtools/doctor.py 的核心檔案清單會檢查它存在）
server.py           標準庫 HTTP 伺服器：靜態檔 + /comfy 代理 + /ws 隧道 + 所有 /api 路由
assets/             介面圖片與 icon
devtools/           開發者測試工具與歷史報告，不是一般使用者流程；見 devtools/README.md
docs/               設計文件：agent-quickstart.md（agent 上手）、tag-fusion-pipeline-design.md、tag-fusion-pipeline-phase1-implementation.md、tag-taxonomy-alignment.md
gen_assets.py       一次性產生介面素材的工具
代辦項目.md         產品代辦項目與方向基準（不是技術債清單）；改產品功能前先讀開頭的「產品使命與不可偏離的原則」
ui_control.ps1 /
ui_panel.pyw /
ui_panel.ps1        開發者本機輔助控制台，含環境專屬路徑；公開使用者不要使用
SECURITY.md         安全政策入口
LICENSE             MIT
```

`index.html` 的實際 `<script>` 順序（修改前先確認模組相依）：

```
dict.js → prompt_core.js → tags.js → tag_categories.js → lora_migration.js → lora_core.js
→ civitai_core.js → category_apply_core.js → tag_semantics.js → smart_swap_core.js
→ conflict_action_core.js → conflict_notice.js → history_detail_core.js → app.js
```

相依重點：`tags.js` 在載入時就使用 `window.Dict.esc()`，並呼叫 `window.PromptComposer.isQualityWord()`，因此 **prompt_core.js 必須早於 tags.js**；`tag_categories.js` 雖在 tags.js 之後，但 tags.js 以 `window.TagCategories && ...` 防衛式讀取。`smart_swap_core.js` 依賴 `window.TagSemantics` 與 `window.TagCategories`，因此 **tag_semantics.js 與 tag_categories.js 都必須早於 smart_swap_core.js**；語意模組缺席時 planner 一律保守保留，不做猜測。`lora_core.js` 自足（只在 `loraAdoptionRecord()` 防衛式使用 `crypto.randomUUID`），`app.js` 以解構 `const { … } = window.LoraCore` 沿用同名函式。`conflict_action_core.js` 選用 `TagSemantics.normalize()`（缺席時退回口徑相同的本地實作）；`civitai_core.js` 與 `category_apply_core.js` 也是自足的純模組（後者只在函式內延後讀取 `window.TagCategories`）。`conflict_notice.js` 不依賴任何其他模組（自帶 `esc()`）。`history_detail_core.js` 選用 `CategoryApplyCore.caHistoryData()` 與 `TagSemantics.normalize()`（缺席時退回口徑相同的本地實作），自足可單獨載入。`app.js` 消費以上全部全域，必須最後載入。`index.html` 的 `<script>` 區塊上方有同樣內容的相依註解，改順序時兩處一起改。

## 3. 技術架構

- 前端：原生 HTML / CSS / JavaScript，沒有框架、沒有 build step、沒有外部 CDN 或外部字型。
- 後端：`server.py` 只用 **Python 標準庫**；`comfy_lora_paths.py` 也只用標準庫（Windows only）。
- 各 JS 檔案以 IIFE 包裹，透過 `window.*` 對外提供 API。**純資料層**（不碰 DOM、不碰 localStorage、不發網路請求）：`prompt_core.js`、`tag_categories.js`、`tag_semantics.js`、`lora_migration.js`、`lora_core.js`、`civitai_core.js`、`category_apply_core.js`、`smart_swap_core.js`、`conflict_action_core.js`、`history_detail_core.js`；`conflict_notice.js` 是**呈現層**（輸出 HTML 字串、含 UI 文案，同樣不碰 live DOM／localStorage／網路）。
- `app.js` 內仍有一批以 `*_START／*_END` 註解標記的純邏輯區塊（devtools 測試靠字串擷取它們）。改動或搬移這些區塊前，先確認對應的 devtools 測試；要讓一段邏輯可獨立測試或重用時，比照 `lora_core.js`／`conflict_action_core.js` 的模式抽成獨立檔案。已外移的區塊會在原位置留下一行「已外移至 …」註解與解構；其中 `/* ==== CATEGORY_APPLY_PLANNER_START` 這個開頭刻意保留，因為多支 devtools 測試以它作為前後區段的界線。
- 不任意引入 React、Vue、其他前端框架、Build System、外部字型或 CDN。

## 4. 前端模組、全域 API 與相容性

| 順序 | 檔案 | 職責 | 對外全域 | 依賴 |
|---|---|---|---|---|
| 1 | `dict.js` | 中英對照表、`tr()`、`leftover()`、`esc()` | `window.Dict = { DICT, tr, leftover, esc }` | 無 |
| 2 | `prompt_core.js` | PromptEntry 正規化、PromptModel v2、單一組裝入口 `compose()`、品質詞白名單 | `window.PromptModel`、`window.PromptComposer` | 無（`Dict` 由呼叫端注入） |
| 3 | `tags.js` | 標籤渲染、選取、snapshot/restore、學習、個人統計與收藏、跨分頁同步 | `window.Tags` | `Dict`、`PromptComposer`（必要）；`TagCategories`（選用，有防衛檢查） |
| 4 | `tag_categories.js` | 分類表（`of()`、`list()` 等） | `window.TagCategories`（`Object.freeze`） | 無 |
| 5 | `lora_migration.js` | 交易式讀寫、備份寫入、quarantine、確認還原；寫入後讀回驗證 | `window.LoraMigration`（含 `keys`） | 無（storage 由呼叫端注入） |
| 6 | `lora_core.js` | LoRA 純資料層：`ui.loras` v1/v2 解析與序列化、觸發詞清理／去重／上限、作者建議與採用紀錄、快照取詞、固定 Workflow `wf()` 與 `loraApplyToWorkflow()` | `window.LoraCore`（`Object.freeze`） | 無（`crypto.randomUUID` 有防衛檢查） |
| 7 | `civitai_core.js` | 探索中心純資料層：`CV_LEVELS`、`cvClassify()`（版本對 Checkpoint 的適配分級）、`cvBestVersionInfo()`、`cvSortItems()`／`cvFilterItems()`、`cvImageSafety()`、`cvVersionUrl()`；含分級標籤與原因文案 | `window.CivitaiCore`（`Object.freeze`） | 無 |
| 8 | `category_apply_core.js` | 分類套用純資料層：`CA_CATS`、`caInfo()`（標籤→分類）、`caHistoryData()`、`caBuildCandidates()`／`caPlanApply()`、`caExtraResult()`；含群組說明文案 | `window.CategoryApplyCore`（`Object.freeze`） | `TagCategories`（選用，有防衛檢查） |
| 9 | `tag_semantics.js` | 語意基礎：`normalize()`／`canonical()`／`aliasesOf()`／`slotOf()`／`isExclusive()`／`conflict()`／`canResolveConflict()`／`sourcePolicy()`／`version()` | `window.TagSemantics`（`Object.freeze`） | 無（純資料層） |
| 10 | `smart_swap_core.js` | 換角 planner：替換／新增／保留／待確認分類、角色數量與身分錨點閘門、逐項選擇、fingerprint | `window.SmartSwapCore`（`version`／`norm`／`planCharacterSwap`／`buildApplyView`／`fingerprint`） | `TagCategories`、`TagSemantics`（皆為選用，缺席時保守） |
| 11 | `conflict_action_core.js` | 衝突處理純邏輯：穩定指紋（`fingerprint()`／`sideKey()`）、每側可做動作與來源說明、`planRemove()`、LoRA 觸發詞抑制表、記憶體復原堆疊 | `window.ConflictActionCore`（`Object.freeze`） | `TagSemantics`（選用：`normalize()`） |
| 12 | `conflict_notice.js` | 衝突提示卡呈現層：`buildModel()` 分級（hard／soft／info）與來源分組、`buildUndoModel()` 復原列、`renderHTML()` 輸出卡片 HTML；含 UI 文案 | `window.ConflictNotice`（`Object.freeze`） | 無（自帶 `esc()`） |
| 13 | `history_detail_core.js` | 歷史圖片設定模型：`buildDetail()`（模型／尺寸／種子／步數／CFG／取樣器／LoRA／標籤／補充描述／負面／完整提示詞）、`buildCompare()`（標籤／LoRA／參數差異與可否比較的判定）；純函式、不改寫來源 item | `window.HistoryDetailCore`（`Object.freeze`） | `CategoryApplyCore`、`TagSemantics`（皆為選用，缺席時退回本地判定） |
| 14 | `app.js` | 把上述模組接成完整流程；DOM/網路/localStorage 都在這一層 | 無（不掛全域） | 以上全部 |

API 摘要（修改時沿用既有簽章）：

- `window.Dict`：`DICT`、`tr()`、`leftover()`、`esc()`；動態 HTML 必須用 `esc()` 或同等轉義避免 XSS。
- `window.PromptModel`：`derive()`、`translateWithFragments()`。
- `window.PromptComposer`：`derivePromptModel()`、`compose()`、`isQualityWord()`、`qualityWords()` 等；**Prompt 組裝只走這個入口**，不要在 app.js 另寫一套。
- `window.Tags`：標籤操作與統計，例如 `init()`、`buildPrompt()`、`applyRandomCombo()`、`snapshot()`、`selected()`、`restore()`、`addTags()`（**增量，不覆蓋**）、`matchTag()`、`tagZh()`、`isAdult()`、`learn()`、`recordGeneration()`、`syncFromStorage()`、`syncStatsFromStorage()`、`toggleFavorite()`、`isFavorite()`、`statsSnapshot()`、`statsKeys()`、`canonicalTag()`、`hasContent()`。
- `window.TagCategories`：分類查詢（例如 `of()`）。
- `window.TagSemantics`：語意查詢（`normalize()`、`canonical()`、`aliasesOf()`、`slotOf()`、`isExclusive()`、`conflict()`、`canResolveConflict()`、`sourcePolicy()`、`version()`）。**「同分類」不等於「互斥」**：互斥只由 slot 決定。目前只支援 `eye_color` 與 `hair_color`；`hair_length` 等不建立互斥規則。語意版本會算進 Smart Swap 的 fingerprint，版本一改舊預覽即失效。
- `window.LoraMigration`：`safeSetJSON()`、`replaceJSON()`、`parseBackup()`、`writeRequests()`、`readAndMigrate()`、`saveState()`、`confirmBackup()`、`validateRecord()`、`keys`（`lora` / `backup` / `corrupt`）。
- `window.LoraCore`：`loraParseState()`、`loraParseItems()`、`loraSerialize()`、`loraSet()`、`loraRemove()`、`loraSnapshot()`、`loraTokensFromSnapshot()`、`loraApplyToWorkflow()`、`wf()`、`loraWeight()`、`loraCleanTriggers()`、`loraAddPlan()`、`loraLinkCivState()`／`loraApplyCivFetched()`／`loraUnlinkCivState()`／`loraDownloadedAuthorState()`（作者建議的持久化規則）等。**LoRA 資料解析、Workflow 建構與 LoRA 節點串接只走這裡**；`app.js` 以解構沿用同名函式。
- `window.ConflictActionCore`：`fingerprint()`、`sideKey()`、`sideActions()`、`sourceInfo()`、`planRemove()`、`suppressMap()`、`setSuppress()`／`clearSuppress()`／`isSuppressed()`／`filterLoras()`、`undoStack()`。抑制表與復原堆疊**只在記憶體**，不落地、不新增 localStorage key；寫入一律 fail-closed。
- `window.ConflictNotice`：`buildModel()`、`renderHTML()`；摺疊狀態（`collapsed`／`softOpen`）由呼叫端帶入，重畫時必須照它畫，否則使用者的收合／展開會被翻掉。`buildUndoModel()`＋`renderHTML()` 另有「復原列」：沒有衝突、但復原堆疊還有項目時，卡片收成一列（`cn-head-undo`，只有「復原上一步」與「✕」），最後一個衝突被解除時復原入口不得跟著整張卡消失；`app.js` 在使用者按 ✕ 關掉這一列時清掉復原堆疊。
- `window.CivitaiCore`：`cvClassify()`、`cvBestVersionInfo()`／`cvBestVersion()`、`cvSortItems()`、`cvFilterItems()`、`cvImageSafety()`、`cvStatusKey()`、`cvVersionUrl()`、`CV_LEVELS`。**適配分級與排序只走這裡**；分級標籤與原因文案在 `cvClassify()` 的回傳值。
- `window.CategoryApplyCore`：`caInfo()`、`caHistoryData()`、`caBuildCandidates()`、`caPlanApply()`、`caExtraResult()`／`caMergeExtra()`／`caPromptTokens()`、`caRoleGroup()`、`caGroupNote()`、`CA_CATS`、`CA_RECON_WARNING`。**分類套用的候選與套用規劃只走這裡**（只回傳新陣列，絕不寫回 `item.sel`）；`app.js` 的 COMPOSE_PLANNER 也以解構使用它。

相容性注意：

- 調整載入順序前，先確認上述依賴；`dict.js` 與 `prompt_core.js` **不能**排在 `tags.js` 之後。
- HTML 跳脫有**兩份**：`dict.js` 的 `esc()`（不跳脫單引號）與 `conflict_notice.js` 自帶的 `esc()`（多跳脫單引號）。兩份刻意並存（後者不依賴載入順序）；改其中一份的規則時要同步檢查另一份。
- 標籤正規化以 `TagSemantics.normalize()` 為基準（NFKC → 小寫 → 底線與空白收斂 → 去頭尾空白）。`tags.js` 與 `smart_swap_core.js` 的 `norm()`、`lora_core.js` 的 `loraNorm()`、`category_apply_core.js` 的 `caNorm()`、`app.js` 的 `normKey()` 各有一份本地實作，都把底線視同空白；`conflict_action_core.js` 優先呼叫 `TagSemantics.normalize()`。新增程式碼不要再複製一份 `norm()`，優先注入 `TagSemantics.normalize()`。
- `Tags.restore()` 會切到手動排序以保留快照順序；`Tags.addTags()` 才是增量加入。兩者用途不同，不可互換。
- 舊快照可能缺少 `autoTrigger`、`personalTriggers` 等欄位；讀取時須保留預設值（缺 `autoTrigger` 視為啟用）。
- **Smart Swap 的個人 LoRA 觸發詞只做互斥替換**：觸發詞（`anchor.triggerTraits`）只用來找「同 slot 且明確互斥」的替換候選；**沒有互斥衝突時一律不得自動新增**，替換候選也預設不勾選，使用者勾選才生效。觸發詞本來就由 LoRA 機制單獨注入提示詞，planner 再加一次會重複並污染標籤清單。只有使用者親手輸入並確認的 `anchor.traits` 才有「預設套用」的待遇；作者詞維持 review／add 規則不變。
- `TagSemantics.sourcePolicy()` 回傳的是凍結物件（`Object.freeze`）：外部不得修改來源權限，`canResolveConflict()` 的判斷只讀內部表。
- 保持既有快捷鍵與互動：`Ctrl/Cmd+Enter` 生成、`Esc` 關閉最上層視窗（生成中連按兩次才取消）、`/` 聚焦搜尋、`?` 顯示說明、燈箱 `←`/`→` 切圖。
- 保持「一屏不捲動」與 hover 不改變元素尺寸（英文標籤展開曾造成閃爍）。
- 只用系統字（微軟正黑體），CSS 優先沿用 `app.css` 開頭的設計變數。

## 5. 後端 API 路由（`server.py`）

伺服器沿用 `http.server` + `socketserver.ThreadingMixIn`，路由集中在 `do_GET` / `do_POST` / `do_PUT` 分派。新增路由比照辦理，不要把邏輯散到各處。

### 5.1 已確認的現行路由

| Method | 路徑 | Handler | 參數 / 行為 |
|---|---|---|---|
| GET | `/` 等其他前端路徑 | `_static()` | 首頁；不存在的前端路由回退到 `index.html`；副檔名白名單 `ALLOWED` + `realpath()`/`commonpath()` 邊界檢查 |
| GET/POST | `/comfy/*` | `_proxy()` | 透明代理到 `COMFY_URL` |
| GET | `/comfy/simpleui/lora-path` | 內聯 | 一律回 404：橋接（bridge）的回應含本機絕對路徑，只由 `server.py` 後端自行取用，**不經瀏覽器代理** |
| GET | `/ws?clientId=...` | `_ws_tunnel()` | WebSocket 隧道，需 `Sec-WebSocket-Key`，改寫 Host/Origin |
| GET | `/open-output` | 內聯 | `os.startfile(OUTPUT_DIR)`；未設定回 409 `OUTPUT_DIR_UNSET` |
| GET | `/api/status` | 內聯 | 回 `{comfy, output, external, output_ok, output_error}` |
| GET | `/api/loras` | `_loras()` | 讀 ComfyUI 原生 `/models/loras`；回 `{ok, comfy, count, loras:[{name, display, sub}]}`；離線 503 `COMFY_OFFLINE` |
| GET | `/api/lora-meta?name=...` | `_lora_meta()` | 讀 safetensors metadata（觸發詞/base model）；缺 name 400 `LORA_NAME_INVALID`、找不到 404 `LORA_NOT_FOUND`、無 metadata 回 200 `meta:null` + `NO_METADATA` |
| GET | `/api/civitai/status?ckpt=...` | `_civitai_status()` | `identify_checkpoint(ckpt)`；回 `{ok, checkpoint, error?}`；ckpt 不合法 400 `CHECKPOINT_NAME_INVALID`。**匿名**，不碰 API Key |
| GET | `/api/civitai/search?q=&sort=&period=&nsfw=&cursor=` | `_civitai_search()` | Civitai 公開模型搜尋；`q` 1–200 字、`sort`/`period` 白名單、`nsfw` 布林、`cursor` 分頁；回 `{ok, items, nextCursor, count}`。**匿名** |
| GET | `/api/civitai/version?id=...` | `_civitai_version()` | `id` 必須 1–10 位數字；查單一版本的 `trainedWords`／圖片；回 `{ok, version}`；404 `CIVITAI_VERSION_NOT_FOUND`。**匿名** |
| GET | `/api/civitai/suggestions?ids=...` | `_civitai_suggestions()` | 伺服器端快取的 Civitai 作者建議詞；`ids` 為逗號／空白分隔的版本 id（各 1–10 位數字）；回 `{ok, suggestions:{<id>:…}, count}`。**匿名** |
| GET | `/api/lora-settings` | `_lora_settings_get()` | 讀伺服器端的 LoRA 設定副本（`lora_settings.json`）；回 `{ok, found, items, savedAt, hasPrevious}` |
| PUT | `/api/lora-settings` | `_lora_settings_put()` | body `{"items":[...], "previous"?:[...]}`；需 `X-SimpleUI: 1` + Origin 同 host 白名單；上限 `LORA_SETTINGS_MAX_BYTES`（4 MiB），原子寫入；400 `BAD_JSON`／`ITEMS_INVALID`、413 `TOO_LARGE`、500 `SAVE_FAILED` |
| POST | `/api/lora-recycle` | `_lora_recycle()` | body `{"name":"..."}`；同源守衛；經 ComfyUI 橋接確認 LoRA 實際位置後，才把模型檔移至資源回收筒（絕對路徑不回傳瀏覽器）。400 `LORA_NAME_INVALID`、503 `COMFY_OFFLINE`／`LORA_BRIDGE_UNAVAILABLE`、409 `LORA_PATH_AMBIGUOUS`／`LORA_PATH_ESCAPE`／`LORA_REPARSE_POINT`、500 `RECYCLE_FAILED` |
| POST | `/api/civitai/download/start` | `_civitai_download_start()` | body `{"versionId":"..."}`；同源守衛；後端重新驗證 metadata、live roots 與檔案完整性後，才安裝進 ComfyUI 的 LoRA 目錄；400 `BAD_VERSION_ID`。**匿名**（不使用 API Key） |
| POST | `/api/civitai/download/cancel` | `_civitai_download_cancel()` | body `{"versionId":"..."}`；同源守衛；要求停止進行中的下載；回 `{ok, cancelled, message}` |
| GET | `/api/history`、`/api/history/status`、`/api/history/roots`、`/api/history/<id>`、`/api/history/image/<id>` | `_history_route_get()` | SQLite 歷史庫讀取：列表（`limit`／`cursor`／`q`／`favorite`）、狀態、根目錄、單筆詳情、圖片 bytes。單筆詳情找不到回 404 `IMAGE_NOT_FOUND`；未列出的 history 路徑回 404 `NOT_FOUND` |
| POST | `/api/history/*` | `_history_route_post()` | `ingest`、`retry`、`rescan`、`roots`、`roots/confirm`、`user-meta`、`user-meta/reset`、`migrate`、`<id>/remove`、`<id>/delete`；全部需同源守衛（`_history_guard()`）：歷史寫入、待送重試、重掃、根目錄管理、使用者標記、一次性遷移、移除／刪圖 |
| GET | `/api/civitai/key/status` | `_civitai_key_status()` | 唯讀；回 `{ok, configured, error}`，**永不回傳 Key 或密文** |
| POST | `/api/check` | `_check_files()` | body `{"files":[...]}`；向 ComfyUI `/view` 發 HEAD 檢查是否存在；ComfyUI 沒開時全部當「還在」，避免誤刪歷史 |
| POST | `/api/delete` | `_delete_file()` | 路徑邊界 + 類型 `output` + ComfyUI `/view` GET 串流 SHA-256 內容比對；任一不符即取消刪除 |
| POST | `/api/reverse` | `_reverse()` | WD14 反推（選用），見 §7 |
| POST | `/api/output-dir` | `_set_output_dir()` | body `{"path":"<絕對路徑>"}`；需 `X-SimpleUI: 1` + Origin 同 host 白名單；回 `persisted:false` + `OUTPUT_NOT_PERSISTED` 表示已生效但保存失敗 |
| POST | `/start-comfy` | 內聯 | 由 `COMFY_LAUNCH_CMD` 啟動；外部 ComfyUI 模式回 409 `EXTERNAL_COMFY` |
| POST | `/api/civitai/key` | `_civitai_key_set()` | body `{"key":"..."}`；`X-SimpleUI` + Origin 守衛；長度 8–512 且只含可列印 ASCII；DPAPI 加密寫入本機；400 `KEY_INVALID` / 500 `KEY_SAVE_FAILED` |
| POST | `/api/civitai/key/test` | `_civitai_key_test()` | 讀本機金鑰，以 Bearer 呼叫固定官方 `/me`；只回 whitelist `{ok, username, tier}`，**不回 id/email/原始 body/Key**；409 `KEY_NOT_SET` |
| POST | `/api/civitai/key/remove` | `_civitai_key_remove()` | 刪除本機金鑰檔；需同源守衛；回 `{ok, configured:false}` |

`/api/check`、`/api/reverse`、`/start-comfy`、`/api/civitai/download/start`、`/api/civitai/download/cancel` 用 GET 會回 405 `use POST`；未列出的 POST 路徑回 404；`/api/lora-settings` 只接受 GET／PUT。

### 5.2 路由規則

- JSON 回應優先 `_json(code, obj)`；原始位元組（圖片、靜態檔）用 `_send()`。
- 錯誤回應包含適當 HTTP status、穩定 `code` 與白話中文 `error`，不要破壞既有格式。
- 外部輸入（query、POST body、圖片、路徑）都要驗證；拒絕時不要部分寫入。
- 輸出資料夾來源：`COMFY_OUTPUT_DIR`（明確設定但無效時保持錯誤，**不回退**）→ 未設定才讀 `output_dir.txt` → 未設定。三種來源共用驗證（絕對、存在、可讀寫、非磁碟根、不在 Repo 內、不與 `WD14_TMP` 重疊）。

## 6. ComfyUI 代理、WebSocket 與生圖 Workflow

### 6.1 代理與資料流

- 前端**不得**直連 ComfyUI（例如 `ws://127.0.0.1:8188`）：ComfyUI 有同源檢查會回 403。
- HTTP 走同源 `/comfy/*`，由 `_proxy()` 轉送；WebSocket 走同源 `/ws?clientId=...`，由 `_ws_tunnel()` 轉發並改寫 Host/Origin。
- `_ws_tunnel()` 必須保留握手後剩餘 bytes 與握手階段已送出資料的補送；WS frame 原封不動。
- ComfyUI 位址只用 `COMFY_URL`（loopback only），不要新增第二套來源或偷偷回退固定 Port。
- 前端使用的 ComfyUI 端點：`/system_stats`、`/object_info/CheckpointLoaderSimple`、`/prompt`、`/history/<pid>`、`/view`、`/queue`、`/interrupt`，以及 `/models/loras`、`/view_metadata/loras`。

### 6.2 生圖 Workflow（基礎 + 動態 LoRA）

基礎 Workflow 在 `lora_core.js::wf()`（原為 app.js 內的 LORA_CORE 區塊，已外移成獨立檔案），固定節點：

```
"1" CheckpointLoaderSimple → "2"/"3" CLIPTextEncode → "4" EmptyLatentImage
→ "5" KSampler → "6" VAEDecode → "7" SaveImage（輸出從 "7" 讀取）
```

`loraApplyToWorkflow(nodes, loras)` 會在**新建好的** Workflow 上動態串接 `LoraLoader`：

- **0 個 LoRA：**原封不動回傳，與舊版完全等效。
- **1 個或多個：**依使用者加入順序，從現有最大節點 id + 1 開始新增 `LoraLoader`；每一節把上一節的 `model`/`clip` 接下去，最後把 `nodes["2"]`、`nodes["3"]` 的 `clip` 與 `nodes["5"]` 的 `model` 改為鏈尾。
- 正面與負面**共用同一條 CLIP 鏈**，KSampler 用最後的 MODEL。
- 權重：`strength_model` / `strength_clip` 各自經過 `loraWeight()` 正規化；沒有分別設定時共用 `strength`。LoRA 節點上限由 `LORA_LIMIT`（100）約束。
- **Trigger Words 不進 Workflow 節點**：由 `loraTokensFromSnapshot()` 從快照取出 `autoTrigger !== false` 的 `personalTriggers`，跨 LoRA 去重後由 PromptComposer 併入提示詞；快照仍完整保存所有觸發詞（即使不自動加入），以供歷史還原。作者建議是「目前 metadata」，不進快照／歷史。
- 快照與歷史：`snapshotNow()` 把 `sel`、`pos/neg`、`entries`、`promptModel`、`loras`、尺寸/種子等一次取出；其中的 `loras` 就是 `loraSnapshot()` 結果，隨歷史記錄保存（歷史的正式真相在伺服器端 SQLite，見 §8.2），因此「重複使用」能還原 LoRA 與觸發詞。

> 「Workflow 永遠固定」是舊描述；正確說法是**基礎 Workflow 固定，LoRA 節點依選取動態擴展**。

## 7. WD14 選用功能及 Worker 邊界

- WD14 是**選用功能**，不是基本生圖的必要依賴；缺少時基本服務必須照常啟動與運作。
- 公開 Repo **不包含**完整 Worker、模型與專用 Python venv。不要假設任何外部 WD14 路徑存在，也不要把它們搬進 Repo 當成必要依賴。
- 未設定 WD14 環境變數時，`/api/reverse` 回 503 `WD14_NOT_CONFIGURED`；真正執行期故障才用 `WORKER_ERROR`，不要混為一談。
- EVA02 與 ViT v3 各自使用獨立設定，不可因其中一套不存在而誤用另一套。
- WD14 一律使用 `CPUExecutionProvider`；**不可為 WD14 使用 GPU**，以免影響 ComfyUI 生圖。
- 暫存圖放在 Sid-simple-ui 自己管理的使用者資料目錄；成功即刪，逾時／崩潰保留交 TTL 清理；清理只針對本程式命名格式的過期檔案，不遞迴、不追蹤 symlink 逃逸。
- 不要自動下載模型、建立 venv 或安裝依賴。

## 8. 持久化資料契約（需要維持相容性）

只記錄**穩定契約**；短暫 UI 狀態（展開與否、Loading 旗標等）不算資料格式。

### 8.1 舊版既有 key（不可改變或清空）

| Key | 格式 / 說明 |
|---|---|
| `sel` | 已選標籤陣列，元素為 `{ t: <英文標籤>, w: <權重> }` |
| `combos` | 使用者儲存的標籤組合 |
| `adult` | `"1"` / `"0"`，成人標籤開關 |
| `showEn` | `"1"` / `"0"`，顯示英文標籤開關 |

補充描述用 **`ui.extra`**；**不得重新讀取舊的 `pos` key**。

### 8.2 目前正式使用的 `ui.` key

| Key | 格式 / 說明 |
|---|---|
| `ui.extra` | 補充描述純文字（`#pos`） |
| `ui.settings` | 偏好設定（checkpoint、尺寸、張數、品質詞開關、負面詞、種子等） |
| `ui.gallery` | 舊版瀏覽器端歷史陣列，最多 24 筆；每筆含 `url`、`filename`、`seed`、`w`、`h`、`sel`、`extra`、`neg`、`prompt`、`loras`、`at`。**歷史的正式真相在伺服器端 SQLite**（`history_db.py` → `%LOCALAPPDATA%\SidSimpleUI\history.sqlite3`）；`ui.gallery` 只保留作為一次性遷移來源與相容寫入，不再當歷史顯示來源，格式仍不可變 |
| `ui.genLog` | 生成診斷環形緩衝，最多 50 筆；**不是**使用者可見歷史，可丟棄 |
| `ui.learnedTags` | 常用標籤學習；現行格式 `{general, positive, negative}` 陣列物件，仍相容舊的陣列格式 |
| `ui.moreCats` / `ui.selSortMode` / `ui.advOpen` | `"1"`/`"0"` 或 `auto`/`manual` 等簡單 UI 狀態 |
| `ui.loras` | LoRA 狀態 v2：`{v:2, items:[...], migration?}`。item 欄位：`name`、`display`、`strength`、`personalTriggers`、`autoTrigger`、`enabled`、`authorSuggestions`、`noTriggerNeeded`、`adoptionRecords` |
| `ui.loras.migrationBackup` | `{v:1, backups:[BackupRecord]}`。BackupRecord 含 `backupId`(uuid v4)、`createdAt`、`reason`、`sourceKey`、`itemName`、`payload`、`status`(`pending`/`confirmed`/`discarded`)、`confirmedAt?`、`note` |
| `ui.loras.migrationBackup.corrupt` | 備份 JSON 損壞時的原始字串救援欄位；存在時不得覆寫 |
| `ui.tagStats` | 個人標籤統計的**可重建物化快照**：`{version:1, tags:{...}, updatedAt}` |
| `ui.tagStats.evt.<id>` | 事件列 `{at, pos, neg}`；id 用 generation/job 識別，同任務不重複計 |
| `ui.tagStats.fav.<encodeURIComponent(tag)>` | 收藏 `{tag, favorite, at}`；收藏只寫這個 key |
| `ui.tagStats.broken.<timestamp>` | 格式損壞的 `ui.tagStats` 原始字串隔離區，不自動覆寫 |

相容規則：

- `LoraMigration` 寫入後會讀回驗證版本與筆數；失敗時保留備份、不覆寫原資料。備份狀態為 `pending` 時不要自動確認或清空。
- `ui.tagStats` 壞掉時先搬到 `broken` 再重建；`evt`/`fav` 是唯一真相來源，`ui.tagStats` 只是快照，不可把 live evt 計數寫回快照。
- 不要用 `Tags.restore()` 做 WD14／探索結果的增量加入；那會整組替換選取。
- 不要刪除使用者設定、清空 localStorage 或改變既有 key 格式；修改前先想清楚舊資料的讀取路徑。

### 8.3 Personal API Key（不是 localStorage）

- Key **不進 localStorage、不進 DOM 持久狀態、不進 URL/query、不進任何測試 fixture 或報告**。
- 實際保護（Windows）：`server.py` 用 DPAPI (`CryptProtectData`/`CryptUnprotectData`) 加密，原子寫入 `DATA_DIR` 底下的金鑰檔；明文只在函式區域變數中短暫存在，不快取於全域、不寫日誌。
- 前端只拿到 `{configured, error}`；`key/status` 永不回傳 Key 或密文，`key/test` 只回白名單欄位 `username`／`tier`。
- Agent 不得輸出、記錄、推測或保存真實憑證；不得擅自修改使用者的金鑰或相關設定。測試一律用假金鑰 + mock 服務。

## 9. UI / UX 設計規範

- 只有一個主要動作（生成），維持一屏操作。
- 中文文案要白話；錯誤訊息要告訴使用者下一步按哪裡。
- 圖示使用 inline SVG（stroke 1.75），不要用 emoji 當功能圖示。
- hover 不改變元素尺寸；空間不足用 tooltip 或固定空間。
- 內部區域可捲動，但整頁不捲動。
- 18+ 內容預設隱藏，需明確開啟。
- 說明文字不得小於 12px（`--fs-xs`）；字級、圓角、按鈕高度走 `app.css` token（`--fs-*`、`--r-*`、`--h-*`），不寫裸 px。
- 低效能降級只關裝飾：`html[data-perf="lite"]`（核心數 1～4，由 `index.html` 標記）與 `prefers-reduced-transparency` 只關閉背景漂移與毛玻璃，不得影響功能、對比或資訊。

## 10. 安全性與資料保護（含 Civitai 整合）

### 10.1 通用

- 不得假設使用者本機路徑，不得把環境專屬絕對路徑寫成公開部署的必要條件。
- 刪圖前保留路徑邊界、類型檢查、ComfyUI `/view` 串流 SHA-256 內容比對；無法確認時不刪，ComfyUI 未連線時不可移除歷史紀錄。
- 靜態檔案不得回傳 Repo 外部檔案；路徑檢查失敗一律拒絕。
- 不可擅自清理使用者圖片、輸出資料、設定或其他本機資料；未經授權不得停止或重啟正式服務。
- 對外連線僅限本機 loopback；不要加入遠端或 LAN ComfyUI 支援，除非有明確需求。

### 10.2 Civitai / Personal API Key（以現行程式碼為準）

- **本機保護：**Key 以 DPAPI 加密存於 `DATA_DIR`，原子寫入；明文不快取、不寫日誌；前端只見 `configured`／`error`。
- **同源限制：**`/api/civitai/key`、`/api/civitai/key/test`、`/api/civitai/key/remove` 與 `/api/output-dir` 都要求 `X-SimpleUI: 1`，且 `Origin` 存在時必須是同 host 同 port 的 `http://127.0.0.1:<port>` 或 `http://localhost:<port>`；不符合回 403 `FORBIDDEN`。
- **Bearer 附加限制：**`_civitai_auth_allowed()` 只允許 HTTPS、`civitai.com` 官方 host、port 443、無 URL 帳密；解析異常一律不附加 Bearer。目前公開搜尋、status、version、suggestions 與模型下載**都是匿名 (`auth=False`)**，不讀 API Key；Key 僅用於 `/me` 連線測試，不得宣稱它解鎖了其他功能。
- **Redirect 安全：**帶 Bearer 的請求用 `_open_without_redirect()`；遇到 301/302/303/307/308 一律回 `REDIRECT_BLOCKED`，避免憑證跟著導向別的主機。
- **圖片 URL 白名單：**Explorer 圖片只接受 `https://image.civitai.com`，port 443、無 userinfo、`..` 路徑段拒絕；只取中繼資料與縮圖網址，**不下載、不代理圖片**。
- **不外洩憑證：**錯誤處理不回顯 HTTP body/header/Key/例外內容；`_civitai_me()` 不讀也不回 HTTPError body；侷限在白名單欄位。
- **不授權不呼叫：**不得在測試或文件中呼叫真實 Civitai API；用 `lora_mock_civitai.py` 等 mock。不得擅自設定、測試或移除使用者的 Key。
- **已實作／未實作以現行程式碼為準：**探索中心的 LoRA「下載並安裝」**已實作**（`/api/civitai/download/start`／`cancel`；需對外網路、僅 Windows，且 ComfyUI 端須安裝橋接以回報 LoRA 位置）。獨立的 Download Worker 與 OAuth 登入**不在**現行產品中（OAuth 是歷史設計，見 `devtools/reports/lora-oauth-s1-design.md`）；不要把它們寫成已實作。

## 11. 開發風格與修改原則

- 先讀程式碼再改文件；文件與程式不一致時以程式碼為準，並在交付時記錄差異。
- 優先修改既有檔案與函式，避免大規模重寫。
- 沿用現有命名、錯誤碼與回傳格式。
- 不引入框架、build step、外部 CDN 或第三方 Python 套件。
- 不為宣稱支援舊 Python 而加入相容層；本專案要求 Python 3.10+。

## 12. 測試及驗收標準

基本語法檢查：

```powershell
node --check app.js
node --check tags.js
node --check dict.js
node --check prompt_core.js
node --check tag_categories.js
node --check tag_semantics.js
node --check lora_migration.js
node --check lora_core.js
node --check civitai_core.js
node --check category_apply_core.js
node --check smart_swap_core.js
node --check conflict_action_core.js
node --check conflict_notice.js
node --check history_detail_core.js
python -m py_compile server.py
python -m py_compile history_db.py
python -m py_compile comfy_lora_paths.py
python -m py_compile devtools/doctor.py
```

- 測試工具、前置條件與隔離方式見 [`devtools/README.md`](devtools/README.md)；**不要**假設所有測試都需要正式 7860 與 8188。
- `python devtools/doctor.py` 是唯讀環境自我檢查；其中「文件一致性」檢查會比對 `docs/agent-quickstart.md` 提到的檔名與 `server.py` 的環境變數，**對不上就回非零**（CI 會擋）。改了檔名或環境變數，記得一起改 quickstart。這項檢查**只比對 quickstart，不比對本文件**：改了模組清單、載入順序或路由時，本文件的 §2／§4／§5 要手動同步。上面的語法檢查清單與 `.github/workflows/ci.yml` 一致，新增 JS／Python 檔案時兩處一起補。CI 的 Node 單元測試步驟列出所有純 Node 的 `devtools/*_test.mjs`，新增這類測試時一起補進去——不在清單上的測試不受 CI 保護，曾經默默失效一段時間。
- 依修改範圍執行實際測試，不要只依賴語法檢查。
- UI 修改應盡可能透過瀏覽器操作驗證（載入、按鈕、Console 錯誤、版面不捲動）。
- 需要隔離驗證時，使用獨立 Clone、Mock 服務與獨立 Port；不要連接正式服務。啟動 `server.py` 做隔離驗證時**三個環境變數都要明確設定**：`SIMPLE_UI_PORT`（不要落到預設的 7860）、`COMFY_URL`（指向 mock）、`LOCALAPPDATA`（`DATA_DIR` 內有金鑰檔、`lora_settings.json`、`civitai_suggestions.json`，只隔離歷史資料庫並不夠）；開瀏覽器之前先確認它只在測試埠號上聆聽。在行程內 `import server` 的 Python 測試沒有環境變數可用，要直接覆寫 `server.DATA_DIR` 與 `server._KEY_PATH`（比照 `devtools/lora_personal_key_test.py`）；`civitai_suggestions.json`、`lora_settings.json`、`output_dir.txt` 都跟著 `DATA_DIR` 走，不覆寫就會把 mock 資料寫進開發者真實的資料夾。
- 不要為了追求測試數量執行沒有價值的測試；不要大量生成圖片或佔用 GPU 進行驗收。
- 涉及 API 回傳格式、localStorage、代理、WS 或 API Key 的修改，必須做相容性回歸。

### 12.1 瀏覽器工具路由：`browse` 與 `browser` 是兩套，不可混用

| 工具 | 身份 | 適合 | 不適合 |
|---|---|---|---|
| **`browse` MCP（`tools.browse.*`）** | OpenCode 瀏覽器擴充 relay，操作**使用者本機真正的 Chrome**（含其登入狀態與既有分頁） | 任何「使用者目前看到的頁面」：正式 UI 驗收、需登入頁面、network／console 除錯、外部頁面唯讀查核 | 單純在 App 裡展示工作區檔案 |
| **`browser` 工具（`tools.browser.*`）** | OpenCode 桌面 App 內建隔離瀏覽器／檔案預覽，**不是使用者的 Chrome**，通常沒有使用者登入狀態 | 把工作區 HTML／PNG／Markdown 顯示給使用者看、App 內預覽 | 不可拿來聲稱「已在使用者瀏覽器實測」；不可用來判斷需登入頁面（會誤判成登入遮罩） |

- 口訣：**看使用者真實頁面用 `browse`；在 App 裡秀檔案用 `browser`。**
- 用 `browse` 前先看 `browse status`，必須 `connected: true` 且有已連線 browser；`paired-offline`／`reconnecting` 時稍後再查，不要換 `browser` 冒充已連線。
- `browse navigate` 不帶 `tab` 開新分頁並回傳 `tab`，後續呼叫都帶同一個 `tab`，結束關掉自己開的分頁；使用者借出的 `lent: true` 分頁不可動。
- 唯讀查核開 `readOnly: true`；要舉證真的看過頁面就用 `browse screenshot`。
- `browse.eval` 隔離世界看不到 `window.Tags`／`window.Dict`；需讀頁面自身 JS 全域才用 `world: "main"`。
- 教訓：2026-11-26 查核 civitai.red 誤用 `browser`，因未登入只見「Log in to view」，差點寫出錯誤結論；涉及真實瀏覽器／登入狀態一律 `browse`。

## 13. 禁止事項與正式環境注意事項

- 不修改或刪除既有報告與使用者修改。
- 不執行未經授權的 Git 寫入操作（commit、push、stage、reset、restore、stash、checkout、clean）。
- 不停止、重啟或修改正式 ComfyUI、simple_ui、WD14 Worker 與正式環境設定。
- 不修改模型、Workflow、輸出圖片或個人資料。
- 不讀取、移動、刪除或版本控制兩個本機 A/B 原始資料目錄（`lora-ab-20261126/`、`amora-lora-ab-20261126/`）。
- 不把私人開發工具、捷徑、個人維護流程、硬體數據或私人路徑寫入公開文件。
- 不承諾尚未實作的功能（例如自動更新、遠端 ComfyUI、內建 WD14 安裝、Civitai OAuth 登入、獨立 Download Worker）。探索中心的 LoRA「下載並安裝」已實作，見 §10.2。

---

如需了解一般使用者如何安裝與操作，請回到 [`README.md`](README.md)。
