# 標籤語意基礎 S1 ＋ Smart Swap 接入 S2 — 實作報告

- 日期：2026-12-04（Asia/Taipei）
- Repo：`C:\ComfyUI\simple_ui`
- 依據：`devtools/reports/smart-character-swap-tag-foundation-investigation-2026-12-04.md`（S1／S2 設計與四階段規劃）
- 任務性質：正式開發。**未執行任何 Git 寫入**；未啟停正式服務、未生圖、未動正式 localStorage／Prompt／LoRA／歷史 DB、未操作真實瀏覽器。

---

## 1. 任務目標與授權範圍

### 1.1 目標

| 階段 | 目標 | 狀態 |
|---|---|---|
| **S1** | 建立共用標籤語意基礎模組 `tag_semantics.js`（canonical／alias／slot／互斥／來源權限） | 完成 |
| **S2** | 讓 Smart Swap 使用語意模組，支援 LoRA 作者詞觸發的互斥特徵替換候選 | 完成 |

核心案例（任務書指定）已達成：

- 原圖 `blue eyes` ＋ 目標 LoRA 作者詞 `purple eyes` → **提出「blue eyes → purple eyes」替換候選**。
- 該候選**預設不勾選**；使用者勾選後才替換；取消或未勾選時保留原圖標籤。

### 1.2 授權範圍遵守情況

| 項目 | 狀態 |
|---|---|
| 新增 `tag_semantics.js` | 依授權新增 |
| 修改 Smart Swap 相關程式碼（`smart_swap_core.js`、`app.js`） | 依授權 |
| 修改 HTML script 載入順序（`index.html`） | 依授權 |
| 新增／修改必要測試 | 依授權 |
| 執行低風險測試、語法檢查、回歸測試 | 依授權 |
| 新增任務報告 | 依授權 |
| **超出授權的動作** | **無**（未做 S3／S4、未動 `sel` 格式、未整合外部 AI、未動正式資料與服務、未做任何 Git 寫入） |

---

## 2. 開始時 Repo / Branch / HEAD / Remote / Git status

> 開工前重新確認，未沿用前一份調查報告的環境資訊。

`
Repo   : C:\ComfyUI\simple_ui
Branch : main   （追蹤 origin/main）
HEAD   : 17ab0d04a41c98cf58400dafa88c6ad852350798
Remote : origin  https://github.com/Sid-1996/sid-comfyui-simple-ui.git (fetch & push 同址)
Status : ## main...origin/main [ahead 4]
`

**開工前 tracked 修改（7 個，全部保留）**：`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`、`tags.js`。

**開工前 untracked（60 個，全部保留）**。其中與本任務相關者：

`
?? smart_swap_core.js                 ← S2 有修改（但檔案本身仍是 untracked）
?? devtools/smart_swap_core_test.mjs  ← S2 有修改（新增測試）
?? devtools/smart_swap_ui_test.mjs    ← S2 有修改（新增測試 + 測試替身）
?? devtools/reports/smart-character-swap-tag-foundation-investigation-2026-12-04.md
`

> 這三支 swap 相關檔案至今仍未進版控。S2 在其上繼續修改是本任務授權範圍內的事，但**它們仍不受 git 保護**，建議後續決定是否納管。

### 2.1 必讀文件

`C:\ComfyUI\AGENTS.md`、`simple_ui\AGENTS.md`、三份 Smart Swap 既有報告（safety-ux-diagnosis／safe-apply-ux-redesign／safe-apply-review-fixes）、`devtools/reports/smart-character-swap-tag-foundation-investigation-2026-12-04.md`（本輪的設計依據）、`smart_swap_core.js`、`app.js`、`tags.js`、`tag_categories.js`、`index.html`、`app.css`、相關測試。

`devtools/LESSONS.md` **不存在**（依指示只記錄，未建立）。

---

## 3. CodeGraph 狀態

**開工前**：`72 files / 2,706 nodes / 11,594 edges / 15.02 MB`，`[OK] Index is up to date`。

> 注意：`codegraph status` 必須在 `simple_ui` 目錄下執行；在上層 `C:\ComfyUI` 執行會顯示「Not initialized」（那是上層目錄沒有索引，不是索引壞掉）。

**收工後**：已 `codegraph sync`（Synced 6 changed files；Added: 2, Modified: 4；+443 nodes），結果 `74 files / 2,741 nodes / 11,821 edges / 15.42 MB`，`[OK] Index is up to date`。

`.codegraph/` 由 `.gitignore` 忽略，是衍生索引，不進版控。

---

## 4. 測試基準與結果

### 4.1 開工前基準（全部低風險，不開瀏覽器、不連正式服務、不佔 GPU）

| 測試 | 開工前 | 收工後 |
|---|---:|---:|
| `devtools/smart_swap_core_test.mjs` | 27/27 | **40/40** |
| `devtools/smart_swap_ui_test.mjs` | 64/64 | **69/69** |
| `devtools/tag_semantics_test.mjs` | —（新增） | **20/20** |
| `devtools/tags_selection_api_test.mjs` | 11/11 | 11/11 |
| `devtools/category_apply_test.mjs` | 28/28 | 28/28 |
| `devtools/category_apply_compat_test.mjs` | 10/10 | 10/10 |
| `devtools/prompt_core_test.mjs` | 6/6 | 6/6 |
| `devtools/lora_core_test.mjs` | 37/37 | 37/37 |
| `devtools/prompt_integration_contract_test.mjs` | PASS | PASS |

全部 exit 0。**開工前沒有任何紅燈**，本輪沒有把既有失敗誤算成新問題。

### 4.2 語法檢查

`app.js`、`tags.js`、`dict.js`、`tag_categories.js`、`prompt_core.js`、`lora_migration.js`、`smart_swap_core.js`、`tag_semantics.js`、三支本輪測試檔 —— 全部 `node --check` exit 0。

`git diff --check` exit 0（只有改動前就存在的 LF/CRLF 提示，非本輪造成）。

---

## 5. S1 模組 API 與資料結構

### 5.1 模組定位

`tag_semantics.js`（`C:\ComfyUI\simple_ui\tag_semantics.js`，11,291 bytes，IIFE，掛 `window.TagSemantics`）。

**與 `TagCategories` 的分工（兩者正交，不取代）**：

| 模組 | 回答的問題 |
|---|---|
| `TagCategories` | 這是什麼**分類**的詞（character／clothing／pose…） |
| `TagSemantics` | 這是什麼**屬性**、同一屬性有哪些**互斥值**、這個詞是**誰說的** |

「同分類」不等於「互斥」：互斥**只由 slot 決定**。程式碼結構上分成兩層，不靠註解提醒。

純資料層：不碰 DOM、localStorage、網路、瀏覽器 UI、正式服務；無框架、無 build step、無外部相依。

### 5.2 對外 API

`js
window.TagSemantics = Object.freeze({
  VERSION, version(),          // 語意資料版本
  normalize(tag),              // NFKC + 小寫 + 底線/空白互通 + 收斂空白
  canonical(tag),              // 標準詞；未知詞回 null（不猜）
  aliasesOf(tag),              // 同一標準詞的其他寫法（不含輸入本身）
  slotOf(tag),                 // { slot, value, canonical, label, exclusive }；未知詞回 null
  slotMembers(slot),           // slot 的所有標準值
  isExclusive(a, b),           // 同 slot + 明確互斥 + 不同標準詞
  conflict(a, b),              // { slot, label, kind:"exclusive", a, b } 或 null
  canResolveConflict(tag, src),// 這個來源能不能提出替換候選
  sourcePolicy(source),        // 來源權限（rank／canProposeReplace／canAutoApply）
  slots, sources               // 凍結的清單
});
`

### 5.3 三層資料結構

**第一層：Slot（屬性）**

`js
var SLOT_DEFS = {
  eye_color:  { label: "眼睛顏色", exclusive: true, values: [ …11 筆… ] },
  hair_color: { label: "髮色",     exclusive: true, values: [ …11 筆… ] }
};
`

**第二層：Alias（同一標籤的其他寫法）** —— 全部來自 Danbooru 別名表（`tools/tag_lookup.py` 驗證）。

**第三層：來源權限**

`js
var SOURCES = {
  "user-confirmed": { rank: 3, canProposeReplace: true,  canAutoApply: true  },
  "lora-trigger":   { rank: 2, canProposeReplace: true,  canAutoApply: false },
  "author-word":    { rank: 1, canProposeReplace: true,  canAutoApply: false },
  "reverse-tag":    { rank: 0, canProposeReplace: false, canAutoApply: false },
  "freetext":       { rank: 0, canProposeReplace: false, canAutoApply: false }
};
`

`canResolveConflict(tag, source)` 的判定：**來源允許提出替換** 且 **這個詞有明確 slot**。不知道是什麼屬性就不猜 —— 這是「保守」的核心。

---

## 6. 第一批 slot / canonical / alias 清單

### 6.1 eye_color（11 筆，全部是 Danbooru 有效正名）

`black eyes`、`blue eyes`、`brown eyes`、`green eyes`、`grey eyes`、`orange eyes`、`pink eyes`、`purple eyes`、`red eyes`、`white eyes`、`yellow eyes`

別名（→ 正名）：`dark eyes`→black eyes、`light blue eyes`→blue eyes、`browneyes`／`light brown eyes`→brown eyes、`green-eyes`／`greeneyes`→green eyes、`gray eyes`／`silver eyes`→grey eyes、`light purple eyes`／`purpleeyes`／`violet eyes`→purple eyes、`red eye`／`redeyes`→red eyes、`amber eyes`／`golden eyes`／`gold eyes`／`hazel eyes`／`hazeleyes`／`yelloweyes`→yellow eyes。

### 6.2 hair_color（11 筆，全部是 Danbooru 有效正名）

`black hair`、`blonde hair`、`blue hair`、`brown hair`、`green hair`、`grey hair`、`orange hair`、`pink hair`、`purple hair`、`red hair`、`white hair`

別名：`blackhair`／`black-hair`／`dark hair`→black hair、`blond`／`blonde`／`blondehair`／`blond hair`／`gold hair`／`yellow hair`→blonde hair、`bluehair`→blue hair、`brunette`／`chocolate hair`→brown hair、`greenhair`→green hair、`gray hair`／`silver hair`→grey hair、`magenta hair`／`pinkhair`→pink hair、`lavender hair`／`violet hair`→purple hair、`redhead`／`red head`→red hair、`whitehair`→white hair。

### 6.3 明確不做的事

| 項目 | 決定 | 理由 |
|---|---|---|
| `hair_length`（long／short／medium／very long hair） | **不建 slot** | 任務書 §5.3 明列暫不支援；長度需要語境判斷，硬性互斥會誤刪 |
| hairstyle／skin tone／body type | 不建 slot | 同上 |
| clothing／pose／expression／composition／background | 不建 slot | 換角色時一律保留來源（既有 `PRESERVE_CATS` 行為） |
| quality／style／general tags（`masterpiece` 等） | 不建 slot | 不是角色特徵 |
| `heterochromia` | **不建 slot** | 異色瞳與單一眼色**可以共存**，放進眼色 slot 會造成誤判 |

### 6.4 兩處需要主動揭露的取捨

1. **`silver hair` → 視為 `grey hair` 的別名。**
   `silver hair` 存在於前端標籤庫（`tag_categories.js:8754`）但**不是 Danbooru 標籤**。依 Danbooru 對「silver eyes → grey eyes」的既有處理，本模組比照辦理。效果：兩者視為同一特徵，不會互相判為互斥、也不會重複加入。
2. **舊的核心內建 slot 表已移除，其中三個詞不再有互斥規則**：`auburn hair`、`light brown hair`、`dark brown hair` —— 這三個**不是 Danbooru 有效正名**（`tag_lookup.py` 驗證為 missing），因此不進語意字典。舊表另有 `hair_length`（long／short hair）一組互斥規則，依任務書 §5.3 一併移除。

   **行為變更揭露**：舊版 planner 會把「long hair ↔ short hair」視為可替換；新版不會。這是為了避免把「very long hair／medium hair」這類需要語境判斷的長度值硬性互斥化。既有測試中**沒有任何一項依賴 long／short hair 的替換**（已 grep 確認），因此 27 項核心測試全數維持通過。

---

## 7. S1 相容性驗證

| 檢查 | 結果 |
|---|---|
| `TagCategories` 行為完全不變 | ✓ 12b 測試逐項驗證 `of()`／`has()` 結果與既有相同 |
| 語意模組與分類表互相獨立 | ✓ 同一個詞可以同時有分類與 slot（`blue eyes` = character ＋ eye_color） |
| 不修改輸入物件 | ✓ 測試 10 對 frozen 輸入與一般物件都驗證 |
| 不碰 DOM／localStorage／網路 | ✓ 測試 11b 以原始碼掃描驗證（`localStorage.`／`document.`／`fetch(@BT@@／`XMLHttpRequest` 皆無） |
| Node 環境可直接使用 | ✓ 測試 11：純 `vm` 載入，無瀏覽器 |
| 不影響其他模組 | ✓ tags／prompt_core／lora_migration／category_apply 全部維持原測試數 |
| 語意模組缺席時的行為 | ✓ 核心測試 36：模擬模組未載入 → planner 一律保守保留，不替換 |

---

## 8. S2 planner 資料流變更

### 8.1 變更前的資料流

`
作者詞（metadata / Civitai trainedWords）
  → target.authorGroups
  → planner 第 3 段：全部 action="review"、change={kind:"add"}
  → 只能「新增」，永遠走不到互斥比對
`

### 8.2 變更後的資料流

`
① TagSemantics 建立「slot × canonical × alias × 來源權限」
② 作者詞索引：只有「語意層認得 + 來源允許提出替換」的詞進索引
   （buildAuthorIndex：canResolveConflict(word, "author-word") 為真且 slot.exclusive）
③ 來源標籤逐項比對互斥候選，找可信度順序的第一個命中：
   1. 使用者確認的特徵（anchor.traits）      → 預設套用（既有行為不變）
   2. LoRA 個人觸發詞（anchor.triggerTraits）→ 可提出，預設不勾選
   3. 作者詞（authorIndex）                   → 可提出，預設不勾選
④ 命中即把「來源標籤那一項」升級成 replace 候選（帶 slot 與來源）
⑤ 同一個作者詞只能用一次（authorIndex.consumed）
   → 來源有兩個同 slot 標籤時，另一個原樣保留，不會被靜默刪掉
⑥ 已被替換消耗的作者詞不再另立一筆（避免同一個詞既被加又被換）
⑦ 同 canonical 的別名作者詞視為重複 → keep，不重複加入
`

### 8.3 特徵通道拆分（app.js）

原本 LoRA 個人觸發詞與使用者自由文字**混在同一個** `SW.anchor.traits` 陣列裡，planner 無法分辨可信度。現在拆成兩級：

| 通道 | 內容 | 可信度 | 替換候選預設 |
|---|---|---|---|
| `SW.anchor.traits` | 使用者自由文字親手輸入 | user-confirmed | **套用**（既有行為不變） |
| `SW.anchor.triggerTraits` | LoRA 個人觸發詞推導 | lora-trigger | 不勾選 |

planner 的 `identityAnchor` 契約相容：`traits` 仍可傳字串陣列（既有呼叫端與既有測試全部照舊），新增選填的 `triggerTraits`。

### 8.4 順手清掉的未接通路徑

先前診斷報告標記的「`[data-sw="anchorTrait"]` 勾選框是死碼（寫入後從未被讀取、也從未被渲染）」，本輪**直接移除**，而不是把它接成「作者詞 → 身份錨點」的後門：

- `swReadForm()` 不再讀取任何作者詞勾選框。
- `SW.anchor` 的 `authorTraits` 欄位一併移除（三處初始化）。
- 既有 UI 測試 22 的該行斷言改為鎖定「作者詞不得再有『提升成特徵』的資料路徑」。

理由：作者詞現在有**正確且安全**的去處 —— 同 slot 互斥時提出替換候選、由使用者在預覽裡逐項勾選。保留一條未接通的舊路徑只會讓後人誤以為「把作者詞升格成特徵」是預期設計。

### 8.4 關鍵安全條件（全部經測試鎖定）

| 條件 | 行為 | 測試 |
|---|---|---|
| 沒有可信身份錨點 | 作者詞**不得**提出 replace，只能 review | core 2b（既有）、26 |
| 來源標籤不在分類表（unknown） | 原樣保留，不拆解不刪除 | 既有流程不變 |
| 目標詞沒有明確 slot | 不參與互斥判斷 | core 29、30、31 |
| 目標詞與來源詞同一 canonical | 不是互斥，且不重複加入 | core 32 |
| 不同 slot | 不互相刪除 | core 33 |
| WD14 推測來源 | 一律不可自動套用，無 replace | core 35 |
| 語意模組缺席 | 一律保守保留 | core 36 |
| 使用者確認 vs 作者詞 | 使用者確認優先 | core 37 |

---

## 9. 作者詞替換候選的 UI 行為

### 9.1 呈現

候選出現在預覽的**「會替換」**分組（與「會新增」「會保留」「目前無法安全判斷」並列），是一個**預設未勾選**的核取方塊：

| 元素 | 呈現 | 範例 |
|---|---|---|
| 被移除的來源標籤 | 顯示 | `blue eyes` |
| 加入的目標標籤 | 顯示 | `purple eyes` |
| 詞的來源 | 顯示 | 「LoRA 作者在 Civitai 提供的建議詞」／「LoRA 檔案裡的觸發詞」 |
| 替換理由 | 顯示 | 「跟你原本的是同一種特徵（眼睛顏色）但值不一樣，兩者互斥」 |
| 預設狀態 | **未勾選** | 使用者勾選後才替換 |

### 9.2 白話化規則

- slot 名稱優先取自語意模組自己的 `label`（「眼睛顏色」「髮色」），不再另寫一份對照表。
- **畫面不得出現內部術語**：UI 測試 69 掃描渲染結果，確認不出現 `eye_color`／`hair_color`／`slot`／`author-word`／`traitSource`／`TagSemantics`／`canonical`。
- 既有 UI 測試 57 的白話檢查（同樣掃描 `hair_color`／`slot`／`anchor` 等）維持通過。

### 9.3 摘要數字修正

摘要原本用 `plan.counts`（含未勾選的項目）計算「會換掉 N 個標籤」，會誤導。現在**只算真的會套用的**替換／新增，並另外說明有幾個「可以換但還沒勾」：

> 會換掉 1 個標籤、加上 1 個、保留 4 個不動。另有 1 個可以換但還沒勾，勾了才會換。

---

## 10. fingerprint 與安全套用驗證

### 10.1 fingerprint 新增涵蓋項

`request` 內新增 `semantics: { version }`（語意資料版本）。

因此下列任一改變都會讓舊預覽失效（fail-closed）：

| 改變 | 原本是否被涵蓋 | 現在 |
|---|---|---|
| 來源標籤 | ✓（`input.source.sel`） | ✓ |
| 作者詞內容 | ✓（`input.target.authorGroups`） | ✓ |
| 作者詞來源 | ✓（group 的 `source` 欄位） | ✓ |
| slot／canonical 判斷 | ✗（規則改變時指紋不變） | **✓（版本納入指紋）** |
| 替換候選 | ✓（由 input 推導） | ✓ |
| 使用者勾選狀態 | ✓（`overrides`） | ✓ |
| TagSemantics 版本 | ✗ | **✓** |

### 10.2 安全套用架構完全保留

- Preview 與 Apply 仍共用同一份 planner 結果與同一個 `buildSel()`。
- `swRawRead()`、`swPrepare()`、`swCommit()`、`swVerify()`、`swRollback()` 一行未改。
- 回復驗證仍涵蓋四個 key（`sel`／`ui.extra`／`ui.loras`／`ui.loras.migrationBackup`）。
- Negative Prompt 完全不參與規劃，逐字不變。
- `sel` 持久化格式**未改**（仍是 `{t,w}`）。
- 指紋不符時 `swApply()` 拒絕提交且不寫入任何東西。

### 10.3 端到端驗證（隔離測試，非正式資料）

UI 測試 67 走完整條路徑：規劃 → 套用 → 讀回寫入結果。

| 情境 | 寫入 `sel` 的內容 |
|---|---|
| 候選**未勾選**就套用 | 含 `blue eyes`，**不含** `purple eyes` |
| 勾選後套用 | 含 `purple eyes`，**不含** `blue eyes` |

---

## 11. 修改檔案清單

| 檔案 | 改動 | 行數變化 |
|---|---|---|
| `tag_semantics.js` | **新增**：語意基礎模組 | 新檔 11,291 bytes |
| `smart_swap_core.js` | 移除內建 `SLOTS` 表改用語意層；三級可信度找互斥候選；作者詞索引與消耗標記；`defaultSelected` 預設勾選機制；`identityAnchor.triggerTraits` 通道 | — |
| `app.js` | 特徵通道拆分（`traits`／`triggerTraits`）；planner 注入 `TagSemantics`；fingerprint 納入語意版本；作者詞／觸發詞替換候選的白話說明；摘要只算已勾選項目；`swSlotText()` 取用語意層標籤；移除未接通的 `authorTrait` 死碼 | — |
| `index.html` | 新增 `<script src="/tag_semantics.js">`（在 `smart_swap_core.js` 之前） | +1 |
| `devtools/tag_semantics_test.mjs` | **新增**：S1 測試 20 項 | 新檔 |
| `devtools/smart_swap_core_test.mjs` | 載入語意模組；新增 S2 測試 13 項（26–38） | 27 → 40 |
| `devtools/smart_swap_ui_test.mjs` | 測試替身加入語意模組與眼色標籤；新增 S2 測試 5 項（65–69） | 64 → 69 |
| `AGENTS.md` | 補上先前漏列的 `smart_swap_core.js`、新增 `tag_semantics.js`；更新 script 載入順序、相依重點、模組表格、API 摘要 | +13 |
| `devtools/README.md` | 第 12 節新增 `tag_semantics_test.mjs` 一列 | +22（含既有未提交內容） |

**未修改**：`tags.js`、`tag_categories.js`、`dict.js`、`prompt_core.js`、`lora_migration.js`、`history_db.py`、`app.css`、`server.py`。

> `app.css` 與 `history_db.py` 的 diff 是**開工前就存在的未提交修改**，本輪未動。

### 11.1 刪除的程式碼

| 刪除位置 | 內容 | 理由 |
|---|---|---|
| `app.js` `swReadForm()` | 讀取 `[data-sw="anchorTrait"]` 勾選框的三行 | 從未接通的死碼；作者詞改走同 slot 替換候選 |
| `app.js` 三處 `SW.anchor` 初始化 | `authorTraits: []` 欄位 | 欄位已無用途，留著會誤導後人以為作者詞可以升格成特徵 |
| `smart_swap_core.js` | 內建 `SLOTS` 表（hair_color 16 值／eye_color 10 值／hair_length 2 值）與 `slotOf()`／`conflictSlot()` | 互斥關係改由語意層唯一提供，避免兩份定義漂移 |

---

## 12. 新增及執行的測試結果

### 12.1 新增測試

| 檔案 | 新增 | 覆蓋 |
|---|---:|---|
| `devtools/tag_semantics_test.mjs` | 20 | canonical 正規化、alias 對應、同 canonical 不衝突、眼色／髮色互斥、跨 slot 不互斥、未知詞回 null、hair_length 等不建 slot、來源權限與排序、輸入處理、不修改輸入、Node 可用、無 DOM／storage／網路副作用、與 `TagCategories` 並存 |
| `devtools/smart_swap_core_test.mjs` | 13（26–38） | 作者詞觸發 replace 候選、預設不勾選、勾選後才替換、取消後保留、無對應原圖時維持 review、服裝詞／畫質詞不觸發替換、未知詞維持 review、同 canonical 別名不重複加入、跨 slot 不刪除、觸發詞與作者詞來源可分辨、WD14 不觸發替換、語意模組缺席保守保留、使用者確認優先、同一作者詞只用一次 |
| `devtools/smart_swap_ui_test.mjs` | 5（65–69） | 候選 UI 呈現（來源／理由／未勾選）、勾選與取消、套用時只有勾選的才寫入、fingerprint 涵蓋語意版本、無內部術語 |

### 12.2 全部測試結果（收工前最後一次執行）

`
[devtools/tag_semantics_test.mjs]           exit=0  20 tag semantics tests passed
[devtools/smart_swap_core_test.mjs]         exit=0  40 core tests passed
[devtools/smart_swap_ui_test.mjs]           exit=0  69 UI tests passed
[devtools/tags_selection_api_test.mjs]      exit=0  11 tags selection API tests passed
[devtools/category_apply_test.mjs]          exit=0  28 / 28 tests passed
[devtools/category_apply_compat_test.mjs]  exit=0  10 compatibility tests passed
[devtools/prompt_core_test.mjs]             exit=0  6 prompt core tests passed
[devtools/lora_core_test.mjs]               exit=0  37 tests passed
[devtools/prompt_integration_contract_test.mjs] exit=0  PASS
語法檢查 11 檔全部 exit=0；git diff --check exit=0
`

### 12.3 反向驗證（確認新測試不是假通過）

本輪在暫存副本上確認過兩組 mutation 會讓對應測試紅燈：

| 弄壞的地方 | 失敗的測試 |
|---|---|
| `canResolveConflict()` 永遠回 false | core 26、27 |
| `defaultSelected === false` 的分支拿掉 | core 26、27、UI 65、66 |
| fingerprint 不含語意版本 | UI 68 |
| 語意模組缺席時仍做替換 | core 36 |

（第一、二組以等價的「把判斷條件改反」方式在暫存副本驗證，副本已刪除。）

---

## 13. 未執行測試與原因

| 項目 | 原因 |
|---|---|
| 真實 Chrome 的版面驗收（`?v=N` 導航、捲動量測、截圖） | 本輪禁止操作正式瀏覽器 |
| 真實套用路徑（實際寫入正式 `sel`／`ui.extra`／`ui.loras`） | 本輪禁止寫入正式 localStorage；僅以隔離測試覆蓋 |
| 正式服務端對端行為 | 本輪禁止啟停服務 |
| 生圖驗證 | 本輪禁止 GPU 負載 |
| `wd14_*_test.*` | 需本機 WD14 venv，部分會真實反推（CPU）或真實生圖 |
| `lora_ui_test.mjs`／`phase1_*.mjs` | 需起 mock 服務或連正式 7860 |
| Vision／Qwen 自動辨識角色數量與身分 | 不在本次範圍；目前一律 fail-closed |

---

## 14. 已知風險與後續 S3/S4 建議

### 14.1 本輪的已知風險

1. **作者詞的互斥判定仍可能誤判**：LoRA 作者說「purple eyes」但模型實際渲染成別的顏色時，系統會提出替換候選。緩解是**預設不勾選**（fail-closed），把判斷權交給使用者。若產品希望更保守，可再加「連續兩張原圖的眼色不同才提示」這類條件。
2. **語意字典目前只覆蓋 22 個值（眼色 11 ＋ 髮色 11）**。其他外觀屬性（膚色、瞳色、身高、體型）尚未建模，遇到時一律保守保留 —— 這是刻意的，不是遺漏。
3. **`silver hair` 被當成 `grey hair` 的別名**（§6.4）。若使用者明確想要「銀髮」而非「灰髮」的差別，這個判斷會讓兩者互相取代。
4. **舊的 long／short hair 互斥規則已移除**（§6.4）。若使用者習慣靠智慧換角改髮長，現在必須手動改。
5. **`smart_swap_core.js` 與兩支 swap 測試仍是 untracked**。本輪的修改同樣不在 git 保護之下。
6. **真實瀏覽器未驗收**：新的替換候選呈現方式只經隔離測試覆蓋，實際視覺密度（「會替換」分組同時出現已勾選與未勾選項目）還沒在真實 Chrome 量過。

### 14.2 S3 建議（一般標籤功能共用，本次未做）

1. 把 `tags.js::buildPools()` 的 `HAIR_COLORS`／`EYE_COLORS` 改由 `TagSemantics.slotOf()` 供值，消滅 S3 與 S4 兩張表的漂移（現在 `grey hair` 在隨機配對裡仍落在 hairStyle pool）。
2. Category Apply 支援「只換眼色／只換髮色」的逐 slot 替換，消除「只換角色」把整個 character 分類一起換掉的粗略行為。
3. `TagCategories` 的 23.3% `other` 重新分類（工程量大，建議另開一輪）。

### 14.3 S4 建議（持久化來源標記，本次未做）

1. `sel` 增加選填 origin（讀取容忍、寫回保留），讓「WD14 推測」與「使用者手選」在持久化後仍可分辨。
2. 把 `smart_swap_core.js` 的 `GENERIC_CHAR` 與 `app.js` 的 `caIsGenericChar()` 抽成單一來源（目前是兩份複製，會漂移）。
3. 跨層一致性測試：slot 表 vs `TagCategories` vs 前端 CATS 的標籤覆蓋率。

---

## 15. 最終 Git 狀態

`
## main...origin/main [ahead 4]
 M AGENTS.md            （本輪新增）
 M app.css              （開工前既有，未動）
 M app.js               （本輪新增）
 M devtools/README.md   （本輪新增）
 M devtools/reports/README.md （開工前既有，未動）
 M history_db.py        （開工前既有，未動）
 M index.html           （本輪新增）
 M tags.js              （開工前既有，未動）
?? tag_semantics.js                       （本輪新增）
?? devtools/tag_semantics_test.mjs        （本輪新增）
?? devtools/smart_swap_core_test.mjs      （本輪修改）
?? devtools/smart_swap_ui_test.mjs        （本輪修改）
?? smart_swap_core.js                     （本輪修改）
?? devtools/reports/tag-semantics-s1-smart-swap-s2-implementation-2026-12-04.md （本輪新增）
（其餘 untracked 檔案維持原樣）
`

- **沒有任何 Git 寫入**：未 stage、未 commit、未 push、未 reset／restore／stash／checkout／clean。
- branch、HEAD（`17ab0d04a41c98cf58400dafa88c6ad852350798`）、`ahead 4` 與開工前完全相同。
- 開工前已存在的未提交修改（`app.css`、`history_db.py`、`devtools/reports/README.md`、`tags.js` 等）**未被覆蓋**。
- 所有開工前存在的 untracked 檔案保留。
- 本輪新增檔案：`tag_semantics.js`、`devtools/tag_semantics_test.mjs`、本報告。本輪修改檔案：`smart_swap_core.js`、`app.js`、`index.html`、`AGENTS.md`、`devtools/README.md`、`devtools/smart_swap_core_test.mjs`、`devtools/smart_swap_ui_test.mjs`。
- `.codegraph/` 已 sync（衍生索引，被 `.gitignore` 忽略，不進版控）。

---

## 16. 結論

**S1 與 S2 均已完成，核心案例達成**：`blue eyes` ＋ 作者詞 `purple eyes` → 提出替換候選、預設不勾選、使用者勾選後才替換、取消則保留原圖標籤。

7 條規則案例（任務書 §5.5／§6.2）全部實作並有測試覆蓋；「同分類不等於互斥」已寫進資料結構（slot 與分類正交），不是靠註解提醒。

沒有 P1 級阻擋。唯一需要產品端留意的是：作者詞觸發的替換候選預設不勾選，是安全優先的取捨；若使用者覺得每次都要手動勾太麻煩，可以在後續調整為「使用者勾選過一次後記住」的模式（屬 S4 的偏好持久化範圍）。
