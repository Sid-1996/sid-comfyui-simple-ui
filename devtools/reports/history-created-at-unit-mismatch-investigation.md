# History created_at 單位不一致調查

- 日期：2026-11-29
- 任務性質：唯讀調查
- Repo：`C:\ComfyUI\simple_ui`
- Branch / HEAD：`main` / `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`
- Remote：`origin` → `https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- 正式服務：Simple UI 7860 PID 4628；ComfyUI 8188 PID 12708。調查期間未停止或重啟。

## 1. 目標與範圍

調查「新生成圖片消失、無法放大、未出現在最近」的資料流，特別檢查生成輸出、History SQLite 入庫、最近列表排序／分頁、圖片讀取與前端結果呈現。

只讀 Repo、程式碼、測試、正式 SQLite（`mode=ro`）及 HTTP GET；未修改程式、DB、localStorage、圖片、模型、設定或服務。未生圖。未執行 Git 寫入。

## 2. 開始時 Repo 狀態

- `git status --short --branch`：`## main...origin/main`
- HEAD：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`
- Remote fetch/push 均指向預期 GitHub Repo。
- 工作區已有多個 tracked modified、untracked 測試、`history_db.py`、既有 reports 與資料目錄；全部保留。
- staged diff 為空。
- CodeGraph：51 files / 1,941 nodes / 8,324 edges；Pending Changes Added 2 / Modified 5，未 sync（唯讀任務不更新索引）。
- `C:\ComfyUI\AGENTS.md`、Repo `AGENTS.md` 已讀；`devtools/LESSONS.md` 不存在。

## 3. 已確認根因：`images.created_at` 單位混用

### 寫入來源

1. 正常生成入庫：`history_db.py::ingest()` 新增 `images` 時使用 `int(payload.get("at") or now_ms())`，前端 `app.js::ingestHistory()` 的 `payload.at` 為 `Date.now()`，單位毫秒。
2. Rescan 新增既有圖片：`history_db.py::rescan()` 新增 `images` 時使用 `int(stat["mtime_ns"] or now_ms())`，單位奈秒。
3. 舊 Gallery migration 新增圖片時使用 `item.at` 或 `now_ms()`，通常是毫秒；PNG/其他 rescan 路徑則可寫入奈秒。

### 正式 DB 唯讀統計

- `images` 共 186 筆，全部 status=`ok`。
- `created_at` 毫秒量級：10 筆，範圍 `1795719976497` 至 `1795885369405`。
- `created_at` 奈秒量級：176 筆，範圍 `1795004047145702600` 至 `1795719975833198000`。
- 176 筆奈秒量級記錄均對應 `meta_source='png_prompt_graph'`；10 筆毫秒量級記錄均對應 `meta_source='ui_ingest'`。
- `list_images()` 直接 `ORDER BY i.created_at DESC, i.image_id DESC`。因此 176 筆舊掃描圖片的奈秒數值全部大於新生成圖片的毫秒數值，會壓在新生成圖片之前。
- 正式 `/api/history?limit=5` 回傳第一筆為舊的 `ui_9894797f-..._00002_.png`，而非最近生成圖片。
- 最近生成的 3 張圖片均存在輸出目錄且已入 DB：
  - `ui_97d72da4-14a2-48dd-a601-9735a286010a_00001_.png`
  - `ui_fee19108-81ce-4be5-840b-21fd6b30f60a_00001_.png`
  - `ui_948a694f-003c-4c26-bd47-23ac66996906_00001_.png`
- 最近兩張的 DB image endpoint 與 `/comfy/view` 均回 HTTP 200，回傳正確 `image/png`，位元組數分別 1,581,382 與 1,358,517。
- SQLite `integrity_check=ok`（前一輪現場讀取）；本輪只讀查詢無 DB 寫入。

**結論：最近列表排序錯誤是已證實的 P1 Bug。** 目前 176 筆舊圖把 10 筆正常生成入庫的圖壓到後面，且 cursor 也沿用同一錯誤欄位，因此不只是首屏排序，分頁順序也不可靠。

## 4. 其他資料流檢查

### 4.1 生成結果呈現

`app.js::generate()` 在 ComfyUI `waitFor(pid)` 成功後讀 `hist.outputs["7"].images`，建立 `/comfy/view?...` URL，寫入 `S.results` 與 `S.gallery`、localStorage `ui.gallery`，呼叫 `renderResults()`、`renderHistory()` 並顯示 results stage；之後才 await `ingestHistory()`。

因此，SQLite 最近列表排序錯誤本身不會解釋「生成完成當下結果卡片完全不出現」；若結果區也消失，還需針對實際 Chrome 當次執行確認 `waitFor`、輸出節點 ID、圖片載入 error handler、`syncGallery()` 與 localStorage 狀態。此次未操作使用者 Chrome，也未讀取使用者 localStorage，不能宣稱這一部分已定位。

### 4.2 History 入庫後圖片 URL

`ingestHistory()` 在 API 回 `status='indexed'` 後，把圖片 URL 從 `/comfy/view` 改成 `/api/history/image/{image_id}`，再 render 結果與歷史。正式 HTTP GET 測試兩個最近生成圖片的 history image endpoint 均 HTTP 200，故目前未見後端讀圖 endpoint 對這兩張失效。

### 4.3 前端放大

`renderResults()` 產生 `.shot` 圖片卡；放大控制的事件委派與 `openLightbox()`／`paintLightbox()` 需在實際 Chrome 檢查。History 縮圖使用 `S.hist`，點擊後同樣進 `openLightbox()`。本次未能重現使用者所述放大失敗，不能將其歸因於單位混用。

### 4.4 Pending

正式 DB `pending_ingest` 中有 9 筆 `status='indexed', reason='root_unknown'`，是先前待確認 root 的歷史紀錄，不代表本次 3 張新圖仍 pending；最近 3 張已在 `images` 與 `generation` 表中。

## 5. 測試基準／唯讀測試

本次調查未修改程式，執行既有相關測試：

- `python devtools/history_db_test.py`：36/36 通過。
- `python devtools/history_api_test.py`：14/14 通過。
- `node devtools/history_pending_ui_test.mjs`：57 checks 通過。
- `node devtools/history_reuse_test.mjs`：15/15 通過。
- `git diff --check`：無 whitespace error；只有既有 LF/CRLF warnings。

現有測試未涵蓋 `created_at` 毫秒與奈秒混存時，排序及 cursor 是否仍保持正確，因此測試全過仍未攔截此 Bug。

## 6. 修正方向建議（尚未實作）

1. 先定義 `images.created_at` 唯一單位為毫秒（與 `now_ms()`、前端 `Date.now()`、API `at` 一致）。
2. 新增圖片時，rescan 應將檔案 `st_mtime_ns` 轉成毫秒（整數除以 1,000,000），不能再把奈秒直接寫進 `created_at`；`mtime_ns` 欄位仍保留原始奈秒精度供檔案變更偵測使用。
3. 對既有正式 DB 的 176 筆錯誤量級資料，必須設計可驗證、可重複執行且不影響 `mtime_ns`、user_meta、generation、image_id 的修正／migration。不得在未備份及未授權前直接改正式 DB。
4. cursor 比較與排序必須繼續共用同一個標準化毫秒欄位，並加入跨單位混存回歸測試（排序、分頁、同時間 tie-break）。
5. 另行以使用者平常 Chrome 唯讀檢查一次真實結果卡片、放大按鈕、Network image request、console、`ui.gallery` 是否包含當次結果；不可重生圖片作為除錯前提。

## 7. 未解決事項與風險

- 已確認最近列表排序 P1 Bug，但尚未修改。
- 「生成完成後結果卡片完全消失」與「放大失效」尚未在使用者 Chrome 重現；後端圖片檔及 image endpoint 對最近兩張可正常讀取。
- 不排除前端圖片 `error` handler／`syncGallery()` 或事件委派另有問題，需真實 Chrome Network/Console 證據。
- 不能僅靠修排序就宣稱所有症狀已修好。
- 正式服務與正式 DB 未被本次任務修改。

## 8. Git 最終狀態

- 無 stage／commit／push／reset／restore／stash／checkout／clean。
- 未修改 Repo 追蹤檔案；僅新增本調查報告。
- 本次檢查結束時服務 PID 未變（7860: 4628；8188: 12708）。
