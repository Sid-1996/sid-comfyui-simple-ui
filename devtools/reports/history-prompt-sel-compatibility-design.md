# 歷史 Prompt sel 有限度相容技術設計

- 日期：2026-11-29（Asia/Taipei）
- 性質：技術設計；不含程式實作、正式 DB 修改、服務操作或 Git 寫入
- 產品決策：採用 A「有限度相容」
- 前置調查：`history-prompt-sel-compatibility-investigation.md`

## 1. 目標與非目標

### 目標

讓缺少原始 `sel` 的 PNG 歷史圖片，能以明確標記的推定 token 參與「分類套用（Model B）」；同時保護原始資料、完整 Prompt 還原與其他歷史功能。

Model B 不變：
- 歷史 Prompt 是基底。
- 只替換使用者確認的分類。
- 未選分類保留歷史內容及順序。
- 目前 Prompt 是替換來源。
- Negative、LoRA、生成設定不因分類套用而變更。

### 非目標

- 不從 PNG Graph 偽造或回填原始 `sel`。
- 不寫入或遷移正式 SQLite。
- 不修改圖片、metadata、localStorage 或模型。
- 不在本階段處理 T3–T8。
- 不新增語意分類模型、外部依賴或背景批次工作。
- 不讓推定資料支援完整 Prompt 還原。

## 2. 已核對的現況

本次直接檢查：
- Repo：`C:\ComfyUI\simple_ui`
- Branch：`main`
- HEAD：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- 工作區有既存 modified/untracked；不得清理或覆蓋。
- CodeGraph：51 files / 1,941 nodes / 8,324 edges，Pending Changes: Modified 3 files；唯讀任務不執行 sync。

重要程式位置：
- `history_db.py::_row_item()`：輸出 `sel`、`sel_present`、`prompt`。
- `history_db.py::_SELECT`：已選取 `g.prompt`，未選取 `raw_graph_json`。
- `history_db.py::parse_prompt_graph()`：取得 KSampler 正向 CLIPTextEncode 的扁平文字。
- `app.js::paintLightbox()`：目前分類套用按鈕只檢查 `Array.isArray(it.sel)`。
- `app.js::caOpen()`：再次以 `it.sel` 作為必要條件。
- `app.js::caBuildCandidates()` / `caPlanApply()`：分類候選與 Model B 純資料規劃。
- `app.js::hasPositiveSnapshot()`、`buildPositiveReusePlan()`、`buildReusePlan()`：完整正向套用／還原的安全條件。
- `app.js::reusePrompt()`：完整還原入口。
- `tag_categories.js`：前端標籤到分類的唯一現有分類表。

正式 DB 前次唯讀統計為 182 筆，其中 176 筆缺少原始 sel、6 筆有完整 sel；這是前次調查數據，不當作本次重新讀取的現況。

## 3. 核心設計決策：原始 sel 與分類套用資料分離

**不得把重建結果寫入或冒充 `item.sel`。**

建議 API 保留既有欄位語意：
- `sel`：只代表 DB 原始保存的 sel。缺失時仍為 null。
- `sel_present`：維持 DB 原始 presence 值，不因重建改成 1。

新增分類套用專用欄位：

```json
{
  "sel": null,
  "sel_present": 0,
  "category_apply_source": "reconstructed",
  "category_apply_sel": [
    {"t": "token from positive prompt", "w": 1}
  ]
}
```

來源枚舉：
- `original`：原始 sel 通過資料形狀驗證。前端使用既有 `item.sel`；`category_apply_sel` 可省略或為 null。
- `reconstructed`：符合明確條件的 PNG Graph 正向 Prompt 被切分為 token。前端只可把 `category_apply_sel` 用於分類套用。
- `unavailable`：不符合來源條件、文字不存在、解析結果為空或資料格式異常；分類套用停用。

前端新增單一 helper，例如 `caHistoryData(item)`：
- source=original 且 sel 為有效陣列 → 回傳原始 sel。
- source=reconstructed 且 category_apply_sel 為有效陣列 → 回傳推定 sel 並攜帶 source。
- 其他情況 → 回傳 unavailable。

`caOpen()`、`caRebuild()`、`caCurrentPlan()` 只能透過此 helper 取得歷史分類套用資料，不可直接把推定資料放回 `item.sel`。

### 為何不直接回填 item.sel

目前 `item.sel` 同時被分類套用、完整 Prompt 還原與正向 Prompt 套用使用。直接回填會讓 `hasPositiveSnapshot()` 可能把推定資料誤認為完整快照。專用欄位可從結構上隔離這個風險，也不破壞既有 API 欄位語意。

## 4. 後端推定來源與 Tokenize 規則

### 來源條件

只有同時符合以下條件才允許 source=reconstructed：
1. 原始 `sel_present=0`，且沒有有效原始 sel。
2. `meta_source == "png_prompt_graph"`。
3. `prompt_present == 1`。
4. `prompt` 是非空字串。
5. tokenize 後至少有一個非空 token。

若 `sel_present=1` 但 JSON 無效，不可退回推定；應標記 unavailable，避免掩蓋原始資料損壞。
若來源不是已確認的 PNG Graph，即使 prompt 字串存在，也不可推定。
若原始 sel 有效，即使是空陣列，也以 original 為準。

### 不讀取 raw_graph_json

`_SELECT` 已經取得 `g.prompt`，這是 `parse_prompt_graph()` 從正向 CLIPTextEncode.text 取出的扁平字串。第一階段只需要這個欄位即可切 token，**不必新增 raw_graph_json 查詢、不必將完整 Graph 傳給前端**。

這比調查報告中的「讀取 raw_graph_json 再重建」更小、更低成本，也避免把大量 Graph 資料帶入列表 API。

### 第一階段保守 Tokenize

- 只依逗號、CR/LF 切分，與現有 `caPromptTokens()` 的分隔方式一致。
- 每段 trim，空段丟棄。
- 保留原始 token 文字與出現順序。
- 第一階段不解析括號權重；每項暫以 `w: 1` 表示。
- 不自動做別名替換、詞形正規化、翻譯或語意改寫。
- 重複 token 不在後端刪除，以免改變歷史字串資訊；planner 的既有 key 去重行為另行測試。
- `BREAK`、未知詞、自由文字、LoRA trigger、品質詞一律保留原文字，不假裝知道來源。

不解析權重的原因：括號可能是 tag 名稱或作品消歧文字；把 `(word:1.2)` 一律當權重可能誤拆真實標籤。未來若要支援，需先定義嚴格格式與歧義測試，不納入第一階段。

## 5. 前端分類套用規則

### Lightbox 入口

- original：維持現有啟用方式與文案。
- reconstructed：分類套用可啟用，title 明確說明是推定資料；入口旁顯示「推定」提示。
- unavailable：維持停用。

完整 Prompt 套用及完整還原按鈕仍由原始 `item.sel` 與 `extra` 條件控制，不可因 category_apply_sel 存在而啟用。

### 推定資料警告

分類套用視窗最上方固定顯示：

「這張圖片沒有保存原始標籤。以下項目由歷史正向 Prompt 切分而來，無法分辨原始標籤、自由文字、LoRA trigger 或品質詞。分類僅供參考；請逐項確認後再套用。」

警告不可只放 tooltip 或隱藏在說明按鈕。

### 候選預設值

- reconstructed 歷史側的所有候選一律預設不勾選，包括已知分類、角色專名與 style/quality 類。
- reconstructed 模式下，目前 Prompt 側候選也先不自動勾選，避免歷史項目未移除、目前角色卻先加入，造成雙角色或重複內容。
- 使用者可逐項勾選歷史側要移除的項目，以及目前側要帶入的項目。
- original 模式維持既有候選預設與角色分組邏輯，不改變既有 UX。
- 角色快速模式仍可切換候選分組，但不得覆蓋 reconstructed 的「全部預設不勾選」安全規則。

### 未知 token

- 未知 token 不加入任何可替換候選。
- 在獨立「未判定、將原樣保留」區域列出數量與必要的 token 預覽。
- 未知 token 永遠保留在 Model B 的歷史基底與原始順序中。
- 不因使用者選取「其他」分類就把 unknown 當成確定的 other 分類。
- 若未來需要手動刪除未知詞，應設計成明確的獨立人工操作，不混入分類替換。

已知分類也只代表字典對應，不代表來源已知。例如 quality token 或 LoRA trigger 可能命中分類表；所以 reconstructed 歷史候選仍一律預設不勾選。

### 目前 Prompt 為空

在開啟分類套用時即時計算 `window.Tags.snapshot()` 與目前正向補充描述。

若使用者選擇替換某分類，但目前 Prompt 在該分類沒有可帶入項目：
- 顯示「目前提示詞沒有可帶入的該分類內容」。
- 不允許該分類進行隱含的刪除式替換。
- 使用者先設定目前角色／標籤，再重新預覽。
- 不由 Agent 或系統自行補寫角色或標籤。

若產品未來需要「清空某分類」，應另外提供明確的清空動作與二次確認，不把空來源解讀成一般替換。

### 完整還原入口

分類套用視窗的「還原已保存的提示詞狀態…」：
- original：維持既有入口。
- reconstructed：隱藏或停用，並顯示「推定資料不能完整還原歷史提示詞」。
- unavailable：不可進入分類套用。

`hasPositiveSnapshot()`、`buildPositiveReusePlan()`、`buildReusePlan()`、`commitReuse()` 仍只接受原始 `item.sel` 與完整 extra；不可改成讀 `category_apply_sel`。

## 6. Model B 規劃器的最小調整

不重寫 planner。

- `caPlanApply()` 的 Model B 順序與一次提交行為保持不變。
- `caBuildCandidates()` 增加 source context，只有 reconstructed 模式套用「歷史側全部預設 unchecked、未知詞不列入候選」規則。
- 歷史基底仍包含所有 token，包含未知 token；未知 token 不可因候選過濾而從 `nextSel` 消失。
- 未選分類及未勾選的歷史項目保持原文字與相對順序。
- 目前側選取項目只在使用者確認後加入。
- `caCommit()` 仍只更新 Positive tags 與使用者明確選擇的 extra；Negative、LoRA、生成設定不變。
- 提交前再次確認來源 marker 與 preview 所用資料一致，避免 modal 開啟後資料被替換或狀態混用。

## 7. API 契約與效能

修改集中在 `history_db.py::_row_item()` / 純函式 tokenize helper，以及前端分類套用讀取 helper。

- `list_images()` 和 `get_image_detail()` 共用 `_row_item()`，因此列表與詳情需回傳一致 marker。
- 不新增 endpoint，不改 DB schema，不改既有欄位語意。
- 不查詢或回傳 `raw_graph_json`。
- 只對缺少原始 sel 且來源符合條件的紀錄 tokenize；原始完整紀錄不做重建。
- API 新增欄位僅供新版本前端使用；舊欄位維持相容。
- 若 tokenize 失敗，回傳 unavailable，不應讓整個歷史列表 API 失敗。

## 8. 實作後測試驗收

### 後端單元測試

1. 原始 sel 有效 → source=original，原始 sel 不變。
2. 原始 sel 是有效空陣列 → source=original，不嘗試重建。
3. sel_present=1 但 JSON 無效 → unavailable，不 fallback。
4. PNG Graph + prompt_present=1 + 非空 prompt → reconstructed。
5. 非 PNG Graph source 即使有 prompt → unavailable。
6. prompt_present=0 / null / 空字串 → unavailable。
7. tokenize 保留 token 順序、重複、原文；空白段丟棄。
8. CRLF、LF、逗號分隔正確。
9. 權重括號與 BREAK 不被錯誤解析或丟棄。
10. unknown token 原樣輸出。

### 前端 planner/UI 測試

1. original 模式既有 28 項 planner 測試全數維持通過。
2. reconstructed lightbox 分類套用啟用並顯示警告。
3. reconstructed 不會啟用 lbPrompt / lbRestore。
4. reconstructed 不會讓 reusePrompt / reuseTextPrompt / buildPositiveReusePlan 通過。
5. reconstructed 歷史候選全部預設 unchecked。
6. reconstructed 目前側候選也不自動勾選。
7. unknown token 不出現在可替換候選，且在結果中原樣保留。
8. 已知 style/quality token 與可能的 LoRA trigger 不會自動勾選。
9. 使用者只勾選指定項目時，未選分類與未知詞保持原順序。
10. 沒有目前同分類來源時，不允許隱含刪除式替換。
11. 有目前來源時，預覽精確顯示移除、加入與最終 Positive。
12. commit 後 Negative、LoRA、生成設定不變。
13. unavailable 紀錄維持停用。
14. API 列表與 detail 的 marker 一致。

### 真實驗收順序

1. 先用 6 筆原始 sel 完整紀錄中的一筆，回歸原始分類套用。
2. 再用指定的兩張舊圖，確認 reconstructed 警告、未知詞保留、候選預設不勾選。
3. 使用者先自行準備目前 Prompt 的角色／標籤內容。
4. 先做 UI 預覽，不提交、不生圖；確認結果無誤後再授權真實 T1/T2。
5. 真實 T1/T2 生圖仍須獨立取得當次授權；本設計不沿用舊授權。

## 9. 風險與取捨

- 推定分類不能知道 token 的來源；即使字典命中也可能是 quality 或 LoRA trigger。以全數預設不勾選、固定警告與人工確認控制。
- 未知 token 不參與分類替換，代表某些角色詞可能無法直接替換；這是避免誤刪的刻意取捨。
- 權重第一階段保留原文但暫以 w=1 表示，可能無法在預覽中準確顯示原始權重；不得宣稱推定資料可完整還原權重。
- 空的目前 Prompt 不允許默默移除歷史分類，避免 T1/T2 變成意外清空。
- API 讀取時重建不寫 DB，但每次歷史列表載入會執行少量字串切分；只處理缺 sel 的項目，成本低且不涉及 PNG 重新解析。

## 10. 建議實作範圍

建議下一個實作任務只改：
- `history_db.py`：tokenize helper、`_row_item()` API 欄位。
- `app.js`：來源 helper、lightbox 狀態、reconstructed 警告、候選預設與 unknown 保留、完整還原隔離。
- `app.css`：推定資料提示樣式（沿用既有 CSS 變數）。
- 必要的既有測試檔與新增純隔離測試。

不預期需要改：
- SQLite schema / migration / rescan。
- `raw_graph_json` 保存方式。
- ComfyUI workflow、WD14、LoRA workflow。
- `tag_categories.js` 分類資料。
- 圖片檔案或輸出目錄。
- 其他 History Library 功能。

## 11. 設計結論

**結論：可進入實作規劃，尚未授權實作。**

採用「專用分類套用資料欄位 + API 讀取時保守 tokenize + 明確 source marker + reconstructed 全部人工確認 + unknown 固定保留」的方案。

相較直接回填 `item.sel`，此方案更能從資料結構上防止推定結果流入完整 Prompt 還原等功能；而且利用既有 `prompt` 欄位，不需讀取或暴露 raw graph。

本設計未修改程式、測試、正式 DB、圖片、設定或服務；未執行 Git 寫入。
