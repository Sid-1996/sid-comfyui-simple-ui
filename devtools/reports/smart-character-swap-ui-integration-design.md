# Smart Character Swap UI 整合設計（唯讀）

- 日期：2026-12-04（Asia/Taipei）
- 任務性質：為原型 A 設計最小可行 UI 整合；本輪只做唯讀調查並新增本報告，未修改任何程式、HTML、CSS、測試、設定或資料。
- 依據：`smart-character-swap-rule-design.md`、`smart-character-swap-prototype-a.md`、`smart_swap_core.js`、現行 `app.js`／`index.html`／`app.css`／`tags.js`／`history_db.py`。

## 1. 環境與起始狀態

| 項目 | 本輪重新確認結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui`（唯一本專案 repo） |
| Branch | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Git 狀態 | `main...origin/main [ahead 4]`；tracked 修改 `app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`；既有未追蹤測試／報告與 `代辦項目.md` 全部保留，含上一輪新增的 `smart_swap_core.js`、`devtools/smart_swap_core_test.mjs`、`devtools/reports/smart-character-swap-prototype-a.md`。 |
| CodeGraph | `codegraph status`：70 files、2,609 nodes、10,790 edges，`✓ Index is up to date`。未執行 sync。 |
| `devtools/LESSONS.md` | **不存在**，未建立。 |
| 必讀文件 | `C:\ComfyUI\AGENTS.md`、`simple_ui/AGENTS.md`、rule-design、prototype-a 報告、`smart_swap_core.js` 均已讀取。 |
| 本輪未做 | 未重跑測試（唯讀設計任務）；未操作瀏覽器、生圖、GPU、WD14、Vision、Qwen；未連正式服務；未動 localStorage／DB／模型／使用者資料；未做任何 Git 寫入。 |

## 2. 調查範圍與關鍵程式碼位置

### A. 歷史圖片來源

| 位置 | 已證實行為 |
|---|---|
| `app.js:31-61` `S` | `S.hist`（SQLite 唯一真相）、`S.gallery`（舊資料，只作一次性遷移來源）、`S.results`（舞台最近一批）、`S.lbList`／`S.lbIndex`（燈箱目前清單）。 |
| `app.js:1372-1390` `loadHistory()` | `GET /api/history?limit=30&cursor=…` 填入 `S.hist`；不分頁重置。 |
| `app.js:1411-1472` `renderHistoryModalCards()` | 歷史庫卡片 `<div class="hist-card" data-i>`；`onclick` → `closeModal()` → `openLightbox(target, idx)`。搜尋結果用 `S.histModalItems`，一般列表用 `S.hist`。 |
| `app.js:1248-1267` `renderResults()` | 生成結果卡片已有「正向套用／狀態還原」按鈕，由 `hasPositiveSnapshot(it)` 決定是否 disable。 |
| `app.js:1870-1875` `openLightbox()` / `paintLightbox()` | 燈箱以 `S.lbList[S.lbIndex]` 取得完整 item；`paintLightbox()` 已依 `caHistoryData(it)`、`cpSourceKind(it)` 設定 `#lbPrompt`、`#lbRestore`、`#lbApply`、`#lbCompose` 的 disabled／title。 |
| `app.js:2140-2145` `hasPositiveSnapshot()` | 要求 `sel` 是 `{t:string}` 陣列且 `extra` 是字串，才允许完整正向還原。 |
| `app.js:2169-2179` `caHistoryData()` | `category_apply_source === "original"` 且 `sel` 陣列 → original；`reconstructed` 且 `category_apply_sel` 陣列 → reconstructed；其餘／缺 marker 但 `sel` 有效 → 舊相容 original；否則 unavailable。 |
| `app.js:2642-2676` `cpSourceKind()` / `cpSourceSel()` / `cpHasExtra()` | 有 `sel_present` 時以 flag 為準：`1` + `sel` 陣列才是 original；`category_apply_source === "reconstructed"` + 非空 `category_apply_sel` 是 reconstructed；其餘 unavailable。`extra_present === 1` 且字串才算有補充描述。 |
| `history_db.py:1040-1062` `_category_apply_data()` | `sel_present=1` → original；`sel_present=0` 但 `sel_json` 有殘留 → unavailable（不重建）；`meta_source === "png_prompt_graph"` + `prompt_present=1` + prompt 非空 → 由 prompt token 切分出 `category_apply_sel` → reconstructed；其餘 unavailable。推定資料永不寫回 `sel`。 |
| `history_db.py:1065-1101` `_row_item()` | API item 欄位：`image_id`、`url`、`filename`、`w/h`、`seed`、`at`、`prompt`/`prompt_present`、`neg`/`neg_present`、`extra`/`extra_present`、`sel`/`sel_present`、`loras`/`loras_present`、`ckpt`、`steps`、`cfg`、`category_apply_source`、`category_apply_sel`。**沒有 `character_count`。** |
| `app.js:1968-2065` / `2000-2131` | `buildReusePlan()`、`buildPositiveReusePlan()`、`commitReuse()`：既有「讀歷史 → 預覽 → 確認才寫入」模式。 |

**可重用入口結論：** 歷史卡片與歷史庫卡片最終都進 `openLightbox()`；`paintLightbox()` 已有「依來源種類禁用按鈕＋白話 title」的成熟模式。原型 A 不需要另建歷史管理機制，只要新增一個燈箱按鈕。

### B. 目標 LoRA

| 位置 | 已證實行為 |
|---|---|
| `app.js:31-49` `S.loras` / `S.loraList` / `S.loraMeta` | `S.loras` 是 v2 狀態 `{v:2, items:[...]}`；`S.loraList` 來自 `GET /api/loras`（`{name, display, sub}`）；`S.loraMeta` 是 metadata 快取。 |
| `app.js:583-609` `loraAuthorDefault()` / `loraParseAuthor()` | item 的 `authorSuggestions = { local:{groups:string[][]}, civitai:{versionId,groups,fetchedAt,fingerprint} }`；`groups` 的每個元素是一整組字串，邊界被保留。 |
| `app.js:561-571` `loraCivitaiGroups()` | Civitai `trainedWords` 的字串元素先拆成詞群再存入 `groups`。 |
| `app.js:672-795` `loraParseState()` / `loraSet()` | `loraSet()` 回傳新陣列，只覆蓋傳入 patch 欄位；item 欄位含 `name`、`display`、`strength`、`triggers`（個人詞）、`autoTrigger`、`enabled`、`authorSuggestions`、`noTriggerNeeded`。 |
| `app.js:828-845` `loraEnabled()` / `loraSnapshot()` | `enabled !== false` 才算啟用；snapshot 只帶 `personalTriggers`，`autoTrigger` 決定是否注入 Prompt；作者建議不進 snapshot。 |
| `app.js:4605-4633` `loraOnPickClick()` | 在 LoRA Modal 按「toggle」會**立刻** `loraSet(...,{enabled:on})` → `loraSave()` 寫入 `ui.loras`；`LORA.active` 只是「目前正在編輯哪一筆」的介面狀態。 |
| `app.js:4640-4656` `loraSaveTriggerInput()` | 個人觸發詞由使用者手動加入並立即保存；不是身份錨點。 |
| `app.js:4279-4292` `loraRenderAuthorGroups()` | 作者詞以「建議 1／整組加入／單詞加入」呈現，可作為「候選來源」但預設不加入。 |
| `server.py:645-678` `_lora_meta_extract()` | 從 safetensors metadata 取 `triggerWords`（作者提供），不代表角色身份特徵。 |
| `index.html:427-448` `#loraModal` | 只有搜尋、挑選清單、觸發詞面板、關閉；**沒有角色身份錨點輸入或確認入口**。全 repo 搜尋 `identityAnchor` 只出現在 `smart_swap_core.js`。 |

**身分錨點結論：** 目前沒有任何可靠身份錨點 UI。不能把 `authorSuggestions.local/civitai.groups`、`triggerWords`、`personalTriggers`、`display` 自動當作身份錨點；必須新增最小「使用者明確確認」步驟。

### C. Prompt 與套用路徑

| 位置 | 已證實行為 |
|---|---|
| `app.js:381-389` `composeCurrentPrompt()` | 唯一入口：`PromptComposer.derivePromptModel({sel, extra:$("pos").value, loras:S.loras, qualityTags, negativeRaw:$("neg").value}, {Dict})` → `compose()`。 |
| `app.js:393-421` `snapshotNow()` | 生成前讀 `Tags.snapshot()`、`#pos`、`#neg`、`loraSnapshot(S.loras)`、設定；不重組 Prompt，Negative 走 Composer 解析但不被 Smart Swap 碰。 |
| `app.js:1044` `generate()` | 呼叫一次 `snapshotNow()`，历史 `ingestHistory()` 存入 prompt/neg/extra/sel/loras。 |
| `tags.js:1028` / `1030-1037` | `snapshot()` 深拷貝；`restore(sel)` 會**切到 manual 排序**並 `commit()` 寫入 `sel` 等 key；所以沒有標籤變更時不要呼叫。 |
| `tags.js:1040+` `addTags()` | 增量加入、去重、不覆蓋；RV／Compose 用它。 |
| `app.js:2606-2628` `caCommit()` | 先比對 `caHistoryData(CA.it).source !== CA.source` → 拒絕並提示重新預覽；再 `Tags.restore(plan.nextSel)`（只一次）；`#pos` 與 `ui.extra` 只在 extraMode 非 keep 時寫入；最後 `closeModal()/closeLightbox()`。 |
| `app.js:2779-2784` `cpCommitTags()` | 只呼叫 `Tags.addTags()`；Compose 只新增不移除。 |
| `app.js:5325-5358` `rvApply()` | 先重算 `rvBuildApplyPlan()` 再寫入，失敗不變動；底部用 `addTags()`、未知詞用 `#pos` 增量合併。 |
| `app.js:441-460` `syncExtraFromStorage()` | 跨分頁同步時若 `#pos` 正在被編輯（activeElement）就不覆蓋；`tags:change` 通知 `syncGo()`（`app.js:5760`）。 |
| `app.js:5467-5476` | 初始化讀 `ui.extra`；`#pos` 的原生 `input` 事件立即寫 `ui.extra` 並 `updateWarn()`／`syncGo()`。程式化設定 `.value` 不觸發 input，故可安全寫入。 |

**接入結論：** 原型 A 的 `planCharacterSwap()` 可放在 `caOpen/cpOpen` 旁邊，做純讀取；`buildApplyView()` 的 `sel`／`posText` 是確認階段的唯一來源。提交模式沿用 `caCommit`：先驗新鮮度 → 再一次寫入 → 關視窗 → toast。

### D. UI 版面與互動

| 位置 | 已證實行為 |
|---|---|
| `index.html:94/106` | `#pos`、`#neg` 是右欄 textarea；`#neg` 不參與 Smart Swap。 |
| `index.html:157` / `274-294` | `#history` 歷史區與 `#lightbox`（`.lb-top` + `.lb-actions` 按鈕列 + 左右導覽 + 反推按鈕）。 |
| `index.html:427-459` | `#loraModal` 與共用 `#modal`（`.modal-head` / `#modalBody` / `.modal-foot`）。 |
| `index.html:461-466` | script 順序：`dict → prompt_core → tags → tag_categories → lora_migration → app.js`；**尚未載入 `smart_swap_core.js`**。 |
| `app.css:1453-1525` | `.modal`、`.modal-card`、`.modal-body`（可捲）、`.prompt-diff`、`.ca-recon-warning`、`.modal-foot`、640px 響應式。 |
| `app.css:1591-1676` | `.rev-grid`（兩欄）、`.rev-left/.rev-right`、`.rev-tags`、`.rev-tag`（含 `.on`／`.dim`）、`.rev-group-head`；可完全 reused。 |
| `app.css:1909-1911` | 900px 以下 `.rev-grid` 改單欄、`.modal-card-lg` 96vw。 |
| `app.js:5673-5691` | 燈箱按鈕用 `.onclick`；`#modalBody` 用事件委派（`click`/`change`/`input`/`keydown`）搭配 `data-*`；重繪後不用重綁。 |
| `app.js:3343-3359` `openModal()/closeModal()` | 共用 Modal 已處理 `openDialog`、PV 清理與 `S.histModalOpen=false`。 |

**版面結論：** 不需要新的常駐面板。用共用 `#modal` 做「智慧換角預覽」，按鈕放燈箱既有 `.lb-actions`，樣式重用 `.rev-*`／`.prompt-diff`／`.ca-recon-warning`。

## 3. 原型 A 現況與不足（不可假裝已具備）

已由程式碼／測試證實：`smart_swap_core.js` 提供 `planCharacterSwap()`、`buildApplyView()`、`norm()`；產生 frozen plan，`items[]` 有五種 action 與 `reason`、`from/to/candidate`；`preview.lines/text` 是白話字串；reconstructed／多角色／缺錨點／缺欄皆 fail closed；Negative 只 echo；未啟用 LoRA 只寫在 preview，不寫 `ui.loras`；16 項測試通過。

**不足以直接支撐 UI 的地方（必須在下一階段補，且未授權本輪修改）：**

1. **沒有逐項人工勾選。** `items[]` 只是分類結果，`buildApplyView()` 直接回傳 `plan.nextSel`，沒有 `checked／disabled／overrides` 參數；目前只能全盤接受或全盤不放。這與「不確定項目預設不勾選」冲突。
2. **item id 不穩定。** 目前是 `it1…itN` 流水號；一旦來源或錨點變動，id 會錯位，不適合作為勾選狀態的 key。
3. **沒有 `character_count` 來源。** 歷史 API 無此欄位（`history_db.py:1070-1101` 已證實），原型 A 要求嚴格 `1`；原型 B 的 Qwen 也不應在此階段引入。
4. **沒有 LoRA → `authorGroups` 轉接。** `authorSuggestions.local.groups`／`.civitai.groups` 需由 UI 轉成 `{source, group}[]`；原型 A 不負責讀 `S.loras`。
5. **沒有身份錨點 UI／持久協定。** 只能由 UI 以暫存 state 建立 `{confirmed:true,name,traits}`；本輪不授權新增 localStorage key 或 per-LoRA profile。
6. **沒有 script 載入。** `index.html` 尚未引用 `smart_swap_core.js`。
7. **`preview.lines` 是純文字。** 適合顯示原因，不適合當勾選控制項；需直接渲染 `plan.items[]`。
8. **`buildApplyView()` 沒有「是否要啟用 LoRA」的機器可讀欄位**（只有 `targetLora.willEnableOnConfirm`），UI 需自行據此呼叫既有 `loraSet/loraSave`。

## 4. 推薦方案（最小修改、最大重用）

### 4.1 功能入口

**單一入口：燈箱新增一顆「智慧換角」按鈕**（`#lbSwap`，放在 `#lbApply` 與 `#lbCompose` 之間）。

理由（程式碼證實）：所有歷史圖片來源（舞台最近圖卡、歷史庫搜尋／一般卡片）最終都進 `openLightbox()`；`paintLightbox()` 已計算來源種類並控制同列按鈕，照抄即可。歷史卡片本身不加第二組按鈕，避免「一屏只有一個主動作」被稀釋。

`paintLightbox()` 新增邏輯：
- `cpSourceKind(it) === "unavailable"` → `#lbSwap.disabled = true`，title「這筆紀錄缺少可用標籤資料，不能智慧換角」。
- `reconstructed` → 按鈕可用但標題加「（推定）」，點開後显示固定警告且預覽只讀。
- `original` → 正常可用。

### 4.2 操作流程（逐步）

1. 使用者在燈箱按「智慧換角」→ `swOpen(S.lbList[S.lbIndex])`。
2. `swOpen()` 建立**暫存** `SW = { it, source, sourceType, sel, posText, negRaw, targetName, anchor:{name,traits,confirmed}, countConfirmed:false, plan:null, fingerprint:null, disabled:new Set() }`；**不寫任何資料**。
3. `openModal("智慧換角", …)` 渲染：
   - 來源提示（original／reconstructed 警告）＋「只換角色；不會複製這張圖的姿勢、構圖或背景」。
   - 目標 LoRA `<select>`：選項取自 `S.loraList`（`{name, display, sub}`），**只設定 `SW.targetName`，不呼叫 `loraOnPickClick`、不改 `S.loras`**。
   - 身份錨點表單：角色名稱輸入、外觀特徵候選（由該 LoRA 的 `authorSuggestions.local.groups`／`.civitai.groups`／`personalTriggers` 產生，**全部預設不勾**）＋自由輸入、勾選「我確認以上是目標角色身份」、勾選「這張圖只有一位角色」。
   - 「產生預覽」按鈕 → `swPlan()`。
4. `swPlan()` 組 input 呼叫 `SmartSwapCore.planCharacterSwap(input, {TagCategories: window.TagCategories}, {disabled: SW.disabled})`，存 `SW.plan` 與 `SW.fingerprint`。渲染 `swRender()`。
5. `swRender()` 依 `plan.items` 分成四區（見 §4.3），每個可變更項目前有核取方塊；`keep`/`unknown` 只讀。
6. 使用者勾／取消某項 → `SW.disabled` 更新 → 重新呼叫 `swPlan()`（純函式，便宜）→ `swRender()`；不做增量修改。
7. 按「套用」→ `swApply()`：先 `swFresh()` 驗證 → 用 `buildApplyView()` 一次更新 `#pos`／`ui.extra`／`Tags.restore(sel)` → 必要時才啟用目標 LoRA → 關 Modal／Lightbox → toast。
8. 按「取消」或直接關 Modal → `closeModal()`、`SW = null`；**不寫任何東西**，燈箱回到原圖。

### 4.3 預覽呈现

 reuse 既有 class，四區對應 `plan.items[].action`：

| 區塊（白話標題） | action | 呈現 |
|---|---|---|
| 會替換 | `replace` | `from.t → to.t`＋`reason`，核取方塊；取消時复原來源詞。 |
| 會新增 | `add` | `t`＋`reason`，核取方塊；取消時不加入。 |
| 保留（不改） | `keep` | 只讀，显示 `reason`（例如「服裝保留來源」）。 |
| 需要你確認 | `review`／`unknown` | `candidateTo || t`＋`reason`，核取方塊（review 可改勾；unknown 只讀）。 |

固定區塊（不可勾、不可編輯）：
- `plan.preview.lines` 的白話摘要（可逐行 `<p>`，用 `Dict.esc()` 轉義）。
- `<section class="prompt-diff">`：套用後 Positive = `plan.nextSel` 逐字 join；補充描述 = `plan.nextPosText`（**逐字原樣，唯讀**）。
- 「Negative Prompt：完全不處理，逐字不變」——只显示文字，不显示 `#neg` 內容、不提供輸入框。
- 目標 LoRA 未啟用時：「確認後才會啟用這個 LoRA；取消不會動到它」。
- `blockReasons[]` 以 `.ca-recon-warning` 的 `role="alert"` 列出，且「套用」按鈕 disabled。

不得显示 `cat`、`group`、`slot`、`key`、`source` 等內部欄位；這些只存在於 `items[]` 供程式判斷。

### 4.4 資料流與寫入邊界

**讀取（`swOpen`／`swPlan`）：**

| 欄位 | 來源 |
|---|---|
| 來源 sel | `cpSourceSel(it)` → `sel` 或 `category_apply_sel` |
| posText | `it.extra` 若 `extra_present===1` 且為字串，否則 `""`；**來源是歷史圖的補充描述**，不是目前 `#pos`（原型 A 的 `nextPosText` 即逐字保留此值） |
| negRaw | `it.neg` 若 `neg_present===1`，否則 `""`（只 echo） |
| sourceType/complete | `cpSourceKind(it)`：`original`／`reconstructed`／`unavailable`；`complete = kind !== "unavailable"` |
| characterCount | `SW.countConfirmed ? 1 : "unknown"`（**唯一來源是使用者明確勾選**） |
| 目標 LoRA | `it` 無關；`S.loraList` 找 name → `display`；`S.loras` 找 item → `enabled`、`authorSuggestions`、`triggers` |
| identityAnchor | 只在 `SW.anchor.confirmed === true` 時成立，內容完全來自表單輸入 |
| TagCategories | `window.TagCategories` 注入 |

> 注意：原型 A 的 `nextPosText` 等於傳入的 `posText`，所以「套用後 #pos」在原型 A 是**歷史圖的補充描述逐字保留**，不是目前 `#pos`。若設計目標是「保留目前 #pos」，UI 應把 `source.posText` 設為目前 `$(#pos).value`，並在預覽明確標示「補充描述：保留你目前正在寫的文字」。這是**待確認的產品決策**（見 §8），不得由工程師自行假設。

**規劃階段禁止寫入：** 不呼叫 `Tags.restore/addTags`、`loraSet/loraSave`、`localStorage.setItem`、`historyWrite`、`saveJSON`、`persistSettings`、`composeCurrentPrompt`（唯讀即可）。

**確認階段唯一允許的寫入（全部在 `swApply()` 同一個事件處理內）：**

1. 先寫 DOM／storage 的補充描述：`$("pos").value = view.posText` → `localStorage.setItem("ui.extra", view.posText)`（用既有 `saveJSON` 亦可）。程式化指派不觸發 `input` 事件，故不會被監聽器重寫。
2. 若 `view.sel` 與目前 `Tags.snapshot()` 正規化後不同：`window.Tags.restore(view.sel)`（**單次**；沒有差異就不呼叫，避免把排序改成 manual）。`tags:change` 會自動 `syncGo()`。
3. 若 `plan.targetLora.willEnableOnConfirm`：`S.loras = loraSet(S.loras, targetName, {enabled:true})` → `loraSave()` → `renderLoraSelected()/renderLoraPick()/renderLoraTriggers()`。只改 `enabled`，其餘欄位由 `loraSet` 保留。
4. `updateWarn()`、`closeModal()`、`closeLightbox()`、白話 toast。

**不寫：** `#neg`、`S.settings.neg`、`S.settings`（seed／尺寸／步數／CFG／ckpt）、`S.hist`／`ui.gallery`／歷史 DB、其他 LoRA、模型、任何新 localStorage key。

### 4.5 取消與確認的精確行為

- **Cancel／X／點遮罩／Esc**：沿用 `closeModal()`（`app.js:3349`），`SW = null`；不呼叫任何寫入函式；燈箱仍顯示原圖，可再按其他按鈕。
- **Confirm 前置**：`swFresh()` 回傳 false → toast「資料已經改了，請按『產生預覽』重新看一次」，**不寫入**、不關視窗。
- **Confirm 成功**：依 §4.4 順序寫入；不需要重新生圖，使用者再按既有「生成」即可（沿用現有流程）。
- **Confirm 失敗（例外）**：寫入前先算出所有目標值，任一驗證失敗即整筆放弃；不要先寫 sel 再改 pos 造成半套狀態。

### 4.6 Stale plan 防護（具體做法）

`swPlan()` 完成時記錄：

```
SW.fingerprint = JSON.stringify({
  image_id: SW.it.image_id || SW.it.url,
  sel: window.Tags.snapshot(),
  pos: $("pos").value,
  neg: $("neg").value,
  targetName: SW.targetName,
  anchor: SW.anchor,
  countConfirmed: SW.countConfirmed,
  authorGroups: SW.authorGroups,
  enabled: <S.loras 中該 LoRA 的 enabled>,
  sourceType: SW.sourceType
});
```

- `swApply()` 重新計算同一字串並比較；不同就拒絕（比對 `caCommit()` 的 source 檢查更嚴格）。
- 預覽開啟期間註冊 `tags:change` 與 `#pos` 的 `input` 監聽（計入 `SW.listeners`）：任一觸發 → `SW.stale = true`，「套用」disabled，显示「資料已變更，請重新產生預覽」。
- `window.focus`／storage 同步（`syncSharedState()`）可能改 `Tags`／`#pos`，但兩者都会觸發上述事件或可在 `swRender()` 前再比一次 fingerprint。
- `closeModal()` 時移除監聽並清空 `SW`，避免跨視窗殘留。
- `S.running || S.starting` 時「套用」disabled（生成中不容許改 Prompt）。
- 不自動 silent replan；「重新產生預覽」是明確動作，重新讀取目前資料。

### 4.7 重新規劃的時機

- 目標 LoRA 改變、身份錨點任一欄位改變、角色數確認勾選改變、任何 item 勾選改變 → `swPlan()`。
- `#pos`／`/tags` 在外部改變 → 標記 stale，等使用者按「重新產生預覽」。
- 燈箱切到下一張（`lbNext/lbPrev`）→ `SW` 作廢；若預覽開著先關掉或以 fingerprint 拒絕。

## 5. 替代方案（最多一個）

**替代入口：在 `#loraModal` 每筆 LoRA 增加「設為換角目標」按鈕**，只寫 `SW.targetName`（不呼叫 `loraOnPickClick`、不 `loraSave`），再引導到燈箱選圖。

取捨：優點是「先選角色再選圖」也直觀；缺點是要改 LoRA Modal 的 render／事件委派、且仍必須另做身份錨點表單，改動面比「燈箱單入口」大，還容易讓使用者混淆「啟用」與「選為目標」。**不推薦**；可留待 UI 実測後若使用者找不到入口再評估。

## 6. 需修改檔案與責任分工（預估，未實際修改）

| 檔案 | 預估改動 | 責任 |
|---|---|---|
| `smart_swap_core.js` | 加稳定 item id（例如 `side + ":" + key + ":" + action`）與第三參數 `opts.disabled`；把 `nextSel` 改由最終決策兩段式產生，讓取消 replace/add 能反映到 view。 | 規則層／純函式；先補測試再接 UI。 |
| `index.html` | 在 `app.js` 前加 `<script src="/smart_swap_core.js">`；`#lb-actions` 加一顆 `#lbSwap`。 | UI 骨架。 |
| `app.js` | 新增 `SW` 暫存狀態與 `swOpen/swPlan/swRender/swOnClick/swApply/swFresh`；`paintLightbox()` 控制按鈕；`#lbSwap.onclick` 與 `#modalBody` 事件委派（沿用 `data-*`）；重用 `loraSet/loraSave/openModal/closeModal/Dict.esc/Tags.restore/updateWarn`。 | 流程與寫入邊界；最需要審查。 |
| `app.css` | 僅新增少數修飾 class（例如 `.sw-*`），其餘重用 `.rev-*`／`.prompt-diff`／`.ca-recon-warning`／`.modal-foot`。 | 樣式；注意不捲動與 hover 不變尺寸。 |
| `devtools/smart_swap_core_test.mjs` | 補「逐項 disable 後 nextSel 正確」「稳定 id」測試。 | 規則層測試。 |
| `devtools/smart_swap_ui_test.mjs`（新） | 仿 `history_compose_ui_test.mjs` 的 stub DOM／window 測試：`swOpen/swPlan/swApply` 不寫入、stale 拒絕、Negative 不變。 | UI 邏輯測試。 |

`server.py`、API、workflow、`tags.js`、`prompt_core.js`、`tag_categories.js`、`lora_migration.js`、歷史 DB、模型、既有報告：不需要改。

## 7. 測試案例與 UI 驗收規格

### 7.1 純函式（下一階段補）

1. `opts.disabled` 取消 replace → `nextSel` 保留來源原詞、Display 文字不變。
2. 取消 add → `nextSel` 不出現該新增詞。
3. 同一輸入重複規劃 → item id 完全相同。
4. reconstructed／`characterCount !== 1`／無錨點 → 即使 `disabled` 為空也無 `replace`/`add`。
5. Negative 在 `buildApplyView()` 前後逐字相同（含中文與自訂詞）。

### 7.2 UI（需另行授權與瀏覽器實測，本輪未做）

1. `original` 圖：燈箱「智慧換角」可用；`reconstructed` 显示（推定）；`unavailable` disabled 且有白話 title。
2. 未勾「我確認身份」／未勾「只有一位角色」→ 無法產生可套用預覽，按「產生預覽」只得到 blocked 說明。
3. 作者 trigger 只在候選清單、全部預設不勾；把作者詞勾成錨點後，plan 的 `replace` 才可能出現。
4. 黑髮非目標圖＋金髮錨點：preview 有「黑髮 → 金髮」與原因；相似髮型不会被當身份。
5. G1b 跑步全身圖：running／full body／來源服裝／表情／背景在「保留」區且出現在套用後 Positive。
6. 作者制服／裙子：在「需要你確認」区，取消勾選後不出現於 `nextSel`，來源制服仍在。
7. 取消任一勾選後「套用後 Positive」即時更新；不勾不會寫。
8. 預覽期間改 `#pos` 或點底部標籤 → 「套用」disabled 並提示重新預覽；按重新預覽才恢復。
9. 按「取消」→ localStorage／`Tags.snapshot()`／`S.loras`／`#neg` 與 Opening 前逐字相同。
10. 按「套用」→ `sel` 一次更新、`ui.extra` 與 `#pos` 一致、`#neg` 逐字不變、其他 LoRA 的 strength/triggers/autoTrigger 不變、只有目標 LoRA 從 disabled 變 enabled。
11. 已啟用目標 LoRA 時，套用不重複寫入 `ui.loras`（`willEnableOnConfirm === false`）。
12. 套用後按「生成」→ 既有_progress／結果／歷史縮圖正常，Console 0 錯誤。
13. 版面：`document.scrollHeight <= innerHeight`、`scrollWidth <= innerWidth`、`.modal-body` 内部可捲但右欄不裁切；900px／640px 響應式不破版。
14. 用 `browse` 在 `http://127.0.0.1:7860/?v=N` 實測（本輪未做，見 §9）。

## 8. 未解決的產品決策（需使用者確認，不得由實作者自行猜）

1. **`posText` 到底用誰？** 原型 A 寫的是「來源 Positive 標籤＋`#pos` 自由文字」，但歷史 item 的 `extra` 是該圖當時的補充描述；「保留目前 #pos」與「保留來源 #pos」會得到不同結果。推薦：預覽提供唯讀一行說明，並明確讓使用者選「保留我現在寫的補充描述／保留這張圖的補充描述」；在決策前，實作者應先停在這裡問使用者。
2. **身份錨點是否跨 LoRA 記住？** 目前不授權新增 localStorage key 或 per-LoRA profile；MVP 為每次重新輸入。是否改為存進既有 `ui.loras` 的版本化欄位，需另行授權與遷移測試。
3. **「連角色服裝一起換」選項**：設計報告列為選用；原型 A 已把作者服裝詞降為 `review`，是否要加獨立開關，待 UI 實測後決定。
4. **作者詞候選的文案**：要讓使用者懂「這些是作者寫的，不等於你確認的身份」，但仍可一手勾選；建議字串需與 UX 一起定稿。
5. **替代入口是否要做**（§5）：待真實使用者找不到入口再評估。

## 9. 風險與已證實／設計建議對照

| 項目 | 狀態 |
|---|---|
| 歷史 item 有 `sel_present`／`extra_present`／`category_apply_source`／`category_apply_sel`／`neg`／`loras` | **程式碼證實**（`history_db.py:1070-1101`） |
| 歷史 API **沒有** `character_count` | **程式碼證實**；因此必須靠使用者確認 |
| LoRA Modal 的 toggle 會立刻寫 `ui.loras` | **程式碼證實**（`app.js:4614-4625`） |
| 沒有身份錨點 UI／localStorage key | **程式碼證實**（全 repo 搜尋） |
| `index.html` 尚未載入 `smart_swap_core.js` | **程式碼證實** |
| 原型 A 無逐項勾選、id 為 `itN` | **程式碼證實**（`smart_swap_core.js`） |
| `Tags.restore()` 會改排序模式 | **程式碼證實**（`tags.js:1030-1037`） |
| `#pos` 程式化指派不觸發 input | **程式碼證實**（`app.js:5472`） |
| 燈箱為最自然入口、可重用 `.rev-*`／`#modal` | **設計建議**（由上述路徑推導，尚未實測） |
| 以 `SW.fingerprint` 防 stale plan | **設計建議**（仿 `caCommit` 既有模式） |
| 把作者詞列出供使用者手動勾成錨點 | **設計建議**；需确保 default 全不勾且文案清楚 |
| `posText` 來源決策（§8.1） | **未解決**，需使用者回答 |

主要風險：來源標籤本身標錯時（原型 A 不接 Vision）plan 只會反映來源；因此預覽是唯一人工關卡，不可跳過。reconstructed 來源一律只讀，不能假裝原始 Prompt。多角色／看不清楚時宁可停用。

## 10. 未執行的測試及原因

- 未重跑四組基準測試：任務明確為唯讀設計，且無程式碼改動；既有基準數字見 prototype-a 報告。
- 未執行任何 UI／瀏覽器實測：禁止操作真實瀏覽器；本輪亦未修改 UI。
- 未執行生圖／GPU／WD14／Vision／Qwen：禁止且超出原型 A 範圍。
- 未連正式 7860／8188、未讀寫 localStorage／DB／使用者資料：禁止。
- 未執行 `codegraph sync`：索引顯示 up to date，且本輪唯讀。
- 未修改任何既有檔案：只新增本報告；Git 無 stage／commit／push／checkout／reset／restore／stash／clean。

---

**一句話結論：** 最小方案是「燈箱一顆『智慧換角』按鈕 → 共用 Modal 預覽 → 使用者明確確認身份錨點與單角色 → 純函式 plan → 確認後一次寫入」，但原型 A 仍需補逐項勾選、稳定 id 與 LoRA/錨點轉接，且 `posText` 來源與錨點持久化是必須先問使用者的產品決策。
