# 歷史 Prompt `sel` 有限度相容實作報告（A 方案）

- 日期：2026-11-29（Asia/Taipei）
- 依據：`devtools/reports/history-prompt-sel-compatibility-design.md`；前置調查 `history-prompt-sel-compatibility-investigation.md`
- 性質：有限度相容實作 + 隔離測試；**未修改正式 SQLite、圖片、使用者資料，未操作服務，未做 Git 寫入**。

## 1. 修改檔案清單

| 檔案 | 狀態 | 說明 |
|---|---|---|
| `history_db.py` | 既有 untracked，本次在其上修改 | 新增 tokenize helper、來源判定、`_row_item()` 新增兩個 API 欄位 |
| `app.js` | 既有 modified，本次在其上修改 | 新增來源隔離 helper、推定警告、候選安全預設、未知詞保留、阻止隱含刪除、Lightbox 入口 |
| `app.css` | 既有 modified，本次在其上修改 | 新增 `.ca-recon-warning` / `.ca-unknown` 樣式 |
| `devtools/history_prompt_sel_compat_test.py` | 新增 untracked | 後端隔離測試 11 項 |
| `devtools/category_apply_compat_test.mjs` | 新增 untracked | 前端 planner／UI 隔離測試 10 項 |
| `devtools/reports/history-prompt-sel-compatibility-implementation.md` | 新增 untracked | 本報告 |

未修改：`server.py`、`tag_categories.js`、SQLite schema／migration／rescan、PNG、ComfyUI workflow、WD14、LoRA workflow、其他 History Library 功能。

## 2. 開始前 Repo / Branch / HEAD / Remote / Git 狀態

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main`） |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| staged | 無 |
| modified（既有，全部保留） | `AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`devtools/test_ui_panel_reporting.py`、`index.html`、`server.py`、`ui_panel.pyw` |
| untracked（既有，全部保留） | `history_db.py`、兩份 history 測試、`devtools/reports/` 下多份報告、兩個 A/B 原始資料目錄等 |

`devtools/LESSONS.md`：**不存在**（`File not found`），已記錄。
CodeGraph：`51 files / 1,941 nodes / 8,324 edges`，**Pending Changes: Modified 3 files**；依指示未執行 `codegraph sync`，呼叫關係另以 Grep/Read 佐證。

## 3. 測試基準（修改前）

| 測試 | 結果 |
|---|---|
| `node devtools/category_apply_test.mjs` | 28 / 28 PASS |
| `node devtools/category_apply_ui_test.mjs` | 23 tests PASS |
| `python devtools/history_db_test.py` | 36 tests OK |
| `python devtools/history_api_test.py` | 14 tests OK |

基準全部通過，沒有既存失敗需要記錄。

## 4. 實際實作內容與關鍵程式位置

### 4.1 後端 `history_db.py`

- **`_tokenize_prompt_for_category_apply(prompt)`（965 行）**：純函式。只依 `[,\r\n]+` 切分、trim、丟空段，回 `[{"t": 原文, "w": 1}, ...]`；保留順序與重複，不解析括號權重、不做別名／翻譯／語意分類；空結果回 `None`。
- **`_category_apply_data(row)`（974 行）**：集中判定來源。
  - `sel_present == 1`：有效 list（含 `[]`）→ `("original", [])`；JSON 損壞 → `("unavailable", [])`，**不 fallback 重建**。
  - 其餘情況需同時符合 `meta_source == "png_prompt_graph"`、`prompt_present == 1`、`prompt` 是非空字串、tokenize 非空 → `("reconstructed", tokens)`；否則 `unavailable`。
  - 任何 tokenize 例外被捕捉，回 `unavailable`，不讓列表 API 失敗。
- **`_row_item()`（1025 行附近）**：新增 `category_apply_source` 與 `category_apply_sel`（無資料時為 `null`）。`sel`／`sel_present` 語意完全不變。`list_images()` 與 `get_image_detail()` 共用 `_row_item()`，marker 一致。
- 未查詢或回傳 `raw_graph_json`；`_SELECT` 未改動。

### 4.2 前端 `app.js`

- **`CA_RECON_WARNING`（1868 行）**：設計文件指定的固定警告文案，逐字使用。
- **`caHistoryData(item)`（1870 行）**：唯一入口。`original` 只用 `item.sel`；`reconstructed` 只用 `item.category_apply_sel`；其餘 `unavailable`。舊 API 沒有 marker 但 `sel` 為有效陣列時視為 `original`，避免既有 UX 退化。 **绝不把推定資料寫回 `item.sel`。**
- **`caOpen()` / `caRebuild()` / `caCurrentPlan()`**：改為透過 `CA.source`／`CA.historySel` 取得歷史資料；`CA` 新增兩欄。完整 Prompt 還原相關函式（`hasPositiveSnapshot`、`buildPositiveReusePlan`、`buildReusePlan`、`reusePrompt`、`reuseTextPrompt`）完全未改，仍只看原始 `sel`／`extra`。
- **`caBuildCandidates()`（1941 行）**：新增 `opts.reconstructed`；推定模式下 (a) 所有候選 `checked=false`，角色快捷也不覆寫；(b) `cat === "unknown"` 不進候選。original 模式行為完全不變。
- **`caPlanApply()`**：新增選用 `opts`；推定模式若「已勾選歷史移除但該分類沒有已勾選目前來源」，取消該移除並回報 `stats.blockedCurrentMissing`，避免隱含刪除。Model B 基底／順序／單次提交行為未重寫。
- **`caRender()`（2205 行附近）**：推定模式在視窗最上方顯示固定警告與「推定資料不能完整還原歷史提示詞」；新增「未判定、將原樣保留（N）」區塊列出 unknown token；有阻斷分類時顯示「目前提示詞沒有可帶入的該分類內容」；推定模式隱藏「還原已保存的提示詞狀態…」按鈕。
- **`caCommit()`**：提交前再次比對 `caHistoryData(CA.it).source` 與 `CA.source`，不一致則不提交。
- **`paintLightbox()`（1632 行）**：`lbApply` 停用改看 `caData.source === "unavailable"`，推定時按鈕顯示「分類替換（推定）」；`lbPrompt`／`lbRestore` 仍由 `hasPositiveSnapshot(it)` 控制。

### 4.3 `app.css`

- 1496 行起新增 `.ca-recon-warning`（`--warn` 邊框與淡黃底、`role="alert"` 可見警示）與 `.ca-unknown`（未知詞原樣保留區），沿用既有 CSS 變數與圓角，未重新設計 Lightbox。

## 5. 新增測試與結果

### 5.1 後端 `devtools/history_prompt_sel_compat_test.py` — **11 / 11 OK**

使用暫存目錄、合成 SQLite 與合成 root，未碰正式 DB：

1. original 有效 sel → source=original，原始 sel 不變，`category_apply_sel=null`。
2. original 有效空陣列 → 不重建。
3. `sel_present=1` 但 JSON 無效 → unavailable，不 fallback。
4. PNG Graph + prompt → reconstructed，token 原文／順序／`w=1` 正確，原始 `sel` 仍為 null。
5. 非 PNG source → unavailable。
6. `prompt_present=0`／空字串／null → unavailable。
7. tokenize 保留順序、重複、BREAK、權重括號與未知詞。
8. CRLF／LF／逗號分割與空段丟棄。
9. mock tokenizer 拋錯 → API 仍回 unavailable，列表與詳情不失敗。
10. list 與 detail 的 marker／欄位一致。
11. 回應不含 `raw_graph_json`。

### 5.2 前端 `devtools/category_apply_compat_test.mjs` — **10 / 10 PASS**

以 `tag_categories.js` + `app.js` 區塊 + DOM stub，不開瀏覽器：

1. `caHistoryData` 四種來源與隔離（推定不寫回 `item.sel`）。
2. 完整 Prompt 還原相關五個函式都不讀 `category_apply_sel`（原始碼切片驗證）。
3. Lightbox 分類套用看 source marker；`lbPrompt`／`lbRestore` 仍看 `hasPositiveSnapshot`。
4. reconstructed 顯示固定警告、不顯示完整還原入口。
5. 歷史／目前候選全部預設未勾選，角色快捷與 quality/style 不覆寫。
6. unknown 不進候選，但在獨立區與最終 Positive 原樣保留。
7. 目前無同分類來源時不允許隱含刪除，UI 出現指定訊息且不提交。
8. 有目前來源時精確移除／加入，未選分類與 unknown 保持順序。
9. commit 前來源不一致則不提交。
10. unavailable 維持停用。

### 5.3 既有測試回歸（修改後）

| 測試 | 結果 |
|---|---|
| `node devtools/category_apply_test.mjs` | 28 / 28 PASS |
| `node devtools/category_apply_ui_test.mjs` | 23 tests PASS |
| `python devtools/history_db_test.py` | 36 tests OK |
| `python devtools/history_api_test.py` | 14 tests OK |
| `node --check app.js` | 通過 |
| `python -m py_compile history_db.py` | 通過 |
| `git diff --check` | 通過（僅既有檔案 CRLF 警告，無 whitespace error） |

## 6. 未執行測試及原因

- **未執行真實 T1/T2 生圖**：本任務不包含生圖授權；設計文件亦要求另取當次授權。
- **未執行 WD14／GPU 測試**：授權禁止。
- **未以新程式碼在正式 7860 做端對端 UI 驗證**：正式 Simple UI（PID 16512）是在修改前啟動的，記憶體內仍是舊程式；本任務禁止重啟服務，因此未重啟。唯讀 `GET /api/history?limit=1` 仍回 200，且因舊程式在記憶體中尚無新 marker，已如實記錄。
- **未執行 Rescan、migration 或任何正式 DB 寫入**：授權禁止。
- **未執行 `codegraph sync`**：避免改動索引檔。

## 7. 正式 DB、服務、圖片是否受影響

**否。** 正式 SQLite 未被寫入或升級；兩個服務 PID 不變（Simple UI 16512、ComfyUI 12708），7860／8188 仍監聽；未移動、刪除或覆蓋任何圖片；未改 localStorage、模型或設定。所有測試使用 Temp 目錄與合成資料。

## 8. 最終 Git 狀態

HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Branch `main` 不變，**未做任何 Git 寫入**（add／commit／push／reset／restore／stash／checkout／clean）。

相較開工前：

- 既有 11 個 modified 檔全數保留（`app.css`、`app.js` 本次在其上追加修改）。
- 既有 untracked 全數保留（`history_db.py` 本次在其上追加修改，两个 A/B 原始資料目錄未触碰）。
- 本次新增 untracked：`devtools/history_prompt_sel_compat_test.py`、`devtools/category_apply_compat_test.mjs`、本報告。

## 9. 未解決問題與風險

- **正式服務仍是舊程式**：需由使用者在正常維護時重啟 Simple UI 才會載入新 API／前端；本次未重啟。
- 推定分類仍無法辨識 token 來源，quality／LoRA trigger 可能命中分類表；靠全數未勾選、固定警告與人工確認控制。
- 權重第一階段一律 `w=1`，`(word:1.2)` 原樣保留但不解析，不得宣稱可還原原始權重。
- unknown token 不進候選，因此某些角色詞無法直接替換；這是刻意的安全取捨。
- 目前 Prompt 正向為空時，同分類阻斷會避免誤刪，但使用者需先設定目前 Prompt 才能完成替換。
- CodeGraph 索引仍有 pending changes，查新符號可能落後。

## 10. 特別需要 ChatGPT 獨立審查的項目

1. `caHistoryData()` 的舊 API fallback（`source === undefined` 且有 `sel` → original）是否可能讓舊後端或异常回應誤判。
2. `caPlanApply()` 的 `blockedCurrentMissing` 取消移除邏輯是否完全不影響 original 模式的既有 Model B 語意（28 項既有測試已通過，但仍建議獨立審查）。
3. `caCommit()` 的 source 一致性檢查是否足以防止「modal 開啟後資料被替換」的競態。
4. 推定模式隱藏「完整還原」入口而非只停用，是否符合 UX 預期。
5. unknown token 在 `caPlanApply()` 中即使沒有任何候選也永遠保留，是否在某些邊界（重複 key、大小寫正規化）下仍可能被移除。
6. 正式 UI 重啟前的新舊程式混用風險：舊前端 + 新後端（或反之）的相容性是否需要額外防護。


## 11. ChatGPT 獨立審查補正（2026-11-29）

### 審查範圍與結果

ChatGPT 直接讀取本報告、`history_db.py`、`app.js`、`app.css`、兩份新增測試，並重新執行相關測試。確認原始 `sel`／推定 `category_apply_sel` 分離、未知 token 保留、Model B 未選分類保留歷史順序、目前分類來源缺失時阻止隱含刪除、Negative／LoRA／生成設定不由分類 planner 修改。

### 發現並修正：presence flag 與 sel_json 不一致

原實作在 `sel_present=0` 但 `sel_json` 仍含有效陣列時，會忽略矛盾並從 PNG Prompt 重建；同時 `_row_item()` 仍可能把殘留陣列輸出為 `item.sel`。由於前端完整快照判斷會檢查 `item.sel` 陣列及 `extra`，這可能錯誤啟用完整還原。

已在本次獨立審查中做最小修正：
- `_category_apply_data()`：當 `sel_present=0` 但 `sel_json` 非 NULL，標記 `unavailable`，不 fallback 重建。
- `_row_item()`：只有 `sel_present=1` 才將解碼後的資料輸出到 `sel`；presence=0 時輸出 null，避免殘留 JSON 冒充原始完整快照。
- `devtools/history_prompt_sel_compat_test.py`：新增 list/detail 不一致資料測試，確認 source=unavailable、category_apply_sel=null、sel=null、sel_present=0。

### 獨立重跑測試

- 後端相容性測試：12/12 OK（原 11 項 + 不一致資料案例）。
- 前端相容性測試：10/10 PASS。
- 原分類 planner：28/28 PASS。
- 原分類 UI：23/23 PASS。
- History DB：36/36 OK。
- History API：14/14 OK。
- `node --check app.js`：通過。
- `python -m py_compile history_db.py`：通過。
- `git diff --check`：通過；只有既有 LF/CRLF 提示，無 whitespace error。

### 最終審查結論

**可進入受控 UI 驗收。** 資料來源隔離的已知 P1 缺口已修正並有回歸測試。正式 Simple UI 仍是修改前啟動的舊程式；本次沒有重啟，也沒有正式 DB／圖片／設定操作。需由使用者另行授權正常重啟後，才能驗證新 API 與真實 Lightbox UI。真實 T1/T2 生圖仍需另外授權。

### Git 與工作區

未執行 Stage／Commit／Push 或其他 Git 寫入。Branch、HEAD 維持不變；既有 modified／untracked 全數保留。本次獨立審查僅補正既有 untracked 的 `history_db.py`、新增一項既有測試檔案例，並追加本報告；正式服務與資料未受影響。


## 12. 受控 UI 驗收（2026-11-29）

### 服務重啟

使用者明確授權只重啟 Simple UI。專案 `ui_control.ps1 -Action restart` 會連帶停止 ComfyUI，因此沒有使用該動作；改為先核對 PID 16512 的 executable 與 command line 確為本專案 `server.py`，確認 ComfyUI queue running/pending 均為 0，只停止 PID 16512，再透過 `ui_control.ps1 -Action start` 啟動 Simple UI。

- Simple UI：舊 PID 16512 → 新 PID 4628，7860 正常監聽，`ui_control status` 回報 UI=true、ServerCount=1。
- ComfyUI：PID 12708 前後不變，8188 正常監聽。
- 重啟前後 ComfyUI queue 均為 0 running / 0 pending。
- 新服務首頁 HTTP 200；History API status 正常，DB integrity=ok。

### 實際 API 資料

以唯讀 GET `/api/history` 分頁完整讀取 182 筆：
- `original`：6 筆；每筆 `sel_present=1` 且 `sel` 為 Array（39–40 entries）。
- `reconstructed`：176 筆。
- 指定 `stage-loading_00001_.png`：list/detail 均為 reconstructed，`sel=null`、`sel_present=0`、`category_apply_sel` 21 entries。
- 指定 `ui_5bab4312-479e-4b11-b785-fda1b70ae6be_00001_.png`：list/detail 均為 reconstructed，`sel=null`、`sel_present=0`、`category_apply_sel` 15 entries。

### Chrome UI 驗收

目前工作階段沒有提供專案 Browse 工具，因此使用本機 Chrome 158 headless，以獨立暫存 profile 載入 `http://127.0.0.1:7860/`，透過 Chrome DevTools Protocol 執行實際 DOM/UI 事件。此為真實 Chrome 引擎的隔離 UI 驗收，但不是使用者原本互動式 Chrome profile 的驗收。

- 原始 6 筆：逐一從歷史庫開啟 Lightbox，全部顯示一般「分類替換」，分類替換／正向 Prompt 套用／完整還原按鈕均啟用。
- `stage-loading_00001_.png`：Lightbox 顯示「分類替換（推定）」；正向 Prompt 套用與完整還原停用。分類視窗顯示固定推定警告；選角色分類後歷史候選 6 個、目前候選 0 個，預設勾選 0。4 個未知 token 顯示「未判定、將原樣保留」。人工勾選歷史角色候選但目前沒有同分類來源時，UI 顯示阻擋提示，候選不被移除，套用按鈕保持停用。
- `ui_5bab4312-479e-4b11-b785-fda1b70ae6be_00001_.png`：Lightbox 同樣顯示推定模式，完整還原與正向套用停用；分類警告存在；選角色分類後歷史候選 3 個、目前候選 0 個，預設勾選 0；套用按鈕停用。
- 在隔離 profile 的測試提示詞中放入 `1boy`、`short hair`，確認目前側候選 2 個、歷史側候選 6 個，初始勾選 0。人工選取歷史 `1girl` 與目前 `1boy` 後，預覽顯示以 `1boy` 取代 `1girl`，未知 token 仍原樣保留。**只驗證預覽，沒有按下套用。**
- 隔離 Chrome profile 與截圖暫存檔已清除；未使用使用者原本 Chrome profile 或其 localStorage。

### 資料與服務安全

本次僅使用 GET API、頁面互動與隔離瀏覽器暫存資料；未呼叫任何 History POST API，未提交分類套用，未修改正式 DB、圖片、使用者 localStorage、模型或生成設定。未生圖、未執行 WD14。未執行 Git 寫入。

### 驗收結論

**隔離 Chrome UI 驗收通過。** 原始 6 筆仍維持完整功能；兩張指定舊圖皆可進入推定分類套用，完整還原入口正確停用，未知 token 顯示保留，缺少目前分類來源時阻止隱含刪除。使用者若要驗證自己目前 Chrome profile 中的實際 Prompt 候選，仍可在原本瀏覽器自行檢視；本次不曾讀取或改動該 profile。真實 T1/T2 生圖仍未執行，需另行授權。
