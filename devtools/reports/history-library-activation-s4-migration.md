# History Library 正式啟用 S4 — Gallery Migration、Root 確認與 Pending Retry 結果

## 1. 目標、範圍與授權

- 目標：將 `ui.gallery` 6 筆遷移進 SQLite、確認正式 Root `D:\ComfyUI_output`、完成 Pending retry，並抽核 6 筆舊圖可列出／可讀取。
- 授權：開啟正式 UI、讓 `historyBootstrap()` 自動 migration、確認候選路徑完全相符的 Root、執行必要 retry、讀取 History 狀態／列表／圖片、新增本報告、修正 S3 報告 §6 第 2 點。
- 明確未授權且**未執行**：Rescan、清空／刪除／修改 `ui.gallery`、增刪圖片或模型、改程式碼／正式設定／ComfyUI 啟動器／WD14、啟停 ComfyUI／WD14、Git 寫入、手動改 SQLite marker/pending、重跑 migration 或清除 marker。
- 必讀：根／專案 AGENTS、runbook（R1/R2）、S1 備份報告、S3 DB 報告、readiness、`server.py`、`history_db.py`、`app.js`、`index.html` 均已讀。`codegraph status`：47 files / 1,631 nodes / 7,201 edges，`Pending Changes: Added 4 / Modified 2`；**未**執行 `codegraph sync`。

## 2. 開始前環境與 Git

| 項目 | 值 |
|---|---|
| Repo | `C:/ComfyUI/simple_ui` |
| Branch / HEAD | `main` / `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Ahead / Behind | `0 / 0` |
| Staged | 0 |
| Git status | 9 個既有 modified、多筆既有 untracked 全數保留；`git diff --check` exit 0（僅既有 LF→CRLF 警告） |
| PID 16912 | 仍為 `"C:\Users\user\AppData\Local\Programs\Python\Python313\python.exe" "C:\ComfyUI\simple_ui\server.py"`，ExecutablePath 一致 |
| 7860 / 8188 | 7860 `Listen`，OwningProcess **16912**（與 PID 相符）；8188 無監聽 |
| ComfyUI / WD14 | 無相關程序；全機只有 1 個 python 行程（PID 16912） |
| `output_dir.txt` | 17 bytes，內容 `D:\ComfyUI_output`；`D:\ComfyUI_output` 存在 |
| 正式 DB / S3 備份 | 皆存在；開始前 integrity `ok`、schema 1、7 表、五張業務表全 0 筆（基線） |
| S3 備份 SHA-256 | `6bd946bbd2bb8409232669487d81b409b439d3c6d161ed70a809b32ea6b7eaa3`（與 S3 報告一致） |
| S1 備份 | 目錄與檔案完整；`ui.gallery.raw.txt` 14,005 bytes、SHA-256 `e5f790de…af30`、`output_dir.txt` 17 bytes、SHA-256 `36888e2f…783d`；兩個不存在 key 仍無值檔 |

無 PID/port 不符、無不明程序、無 DB 缺失、Root 一致 → 未觸發停止條件。

## 3. 開 UI 前：Gallery 輸入比對（不開正式 UI）

因 7860 已被正式 server（PID 16912）占用，不能另起 temp server。改用**同源非 UI 頁面** `http://127.0.0.1:7860/api/status`（GET，唯讀，不載入 `index.html`／`app.js`、不觸發 `historyBootstrap()`）搭配 Browse MCP 讀取 localStorage：

| Key | 目前 Origin | S1 備份 | 比對 |
|---|---|---|---|
| `ui.gallery` | 存在、14,005 字元、SHA-256 `e5f790de4a49f606f35eed445b1955c3d5d88bf1ad932c115a473876b487af30`、陣列 6 筆 | 14,005 bytes、同 SHA-256、6 筆 | **完全一致** |
| `ui.historyPending` | 不存在 | 不存在（無值檔） | 一致 |
| `ui.historyMigration` | 不存在 | 不存在（無值檔） | 一致 |

S1 備份重新計算 SHA-256 與 manifest 相符；JSON 可解析、陣列長度 6。確認目前瀏覽器資料未被新增／刪除／修改後才開啟 UI。報告只記錄筆數／長度／雜湊，未輸出 Prompt／Negative／LoRA 原文。

## 4. S2 ComfyUI 輸出位置證據與限制

- 任務提供的 S2 結論：以 Embedded Python 直接啟動 ComfyUI，日誌出現 `Asset scan [output] directories: ['D:\\ComfyUI_output']`；8188 曾監聽，驗證後停止 PID 2700，7860／8188 皆已釋放。
- **文件缺口**：在 `C:\ComfyUI\simple_ui\devtools\reports` 與 `%TEMP%` 搜尋不到獨立的 S2 報告，也找不到含上述日誌字串或 `2700` 的檔案；本次可取得的 S2 證據僅為任務描述本身。已如實記錄，未因此改動任何資料。
- 另行核對「相關設定沒有改變」：`start_comfyui.bat:3` 與 `ui_control.ps1:416` 仍為 `--output-directory D:\ComfyUI_output`，`output_dir.txt` 亦為同一路徑；本次**未再次啟動 ComfyUI**。
- 依授權修正 S3 報告 §6 第 2 點為：「S3 階段未啟動 ComfyUI；實際輸出位置已由 S2 實機驗證為 `D:\ComfyUI_output`」。其餘 S3 內容未動。

## 5. Migration（自動觸發）

- 正式 UI 只導向一次 `http://127.0.0.1:7860/`，未手動呼叫 migration API、未重新整理頁面。
- Browse network capture 在導向期間捕獲 6 筆 `/api/history*` XHR/Fetch（含 status／roots／migration），responseCount 6、failureCount 0，全部 HTTP 200。DB marker 於此時寫入（`at=1795856472860`），證實 migration 已由本次開頁自動執行。

| 項目 | 值 |
|---|---|
| `N_gallery` | **6**（S1 備份與目前 Origin 一致） |
| `migrated` | **0** |
| `pending` | **6** |
| `skipped` | **0**（由 `N_gallery - migrated - pending` 推導） |
| 三者總和 | **6 == N_gallery** ✅ |
| API 狀態 | 成功（marker 寫入 `done`；捕獲請求無 failure） |

**證據限制（如實記錄）**：network capture 因工具操作順序過早呼叫 `stop`，response body 未保留，故 **migration API 的原始 response body 無法逐欄直接引證**。上表數字由 DB 權威狀態重建：marker 的 `migrated`／`pending` 是後端直接從 response 寫入；`skipped` 由筆數守恆推導。遷移前 `pending_ingest` 6 筆皆為 `root_unknown/pending`、`images`/`generation` 均 0，與 `migrated=0, pending=6` 完全一致。此限制不涉及資料竄改，也未重跑 migration。

遷移後立即讀 `GET /api/history/status`：marker `{"status":"done","at":1795856472860,"migrated":0,"pending":6}`；`pending.pending=6`（確認 Root 前），`counts.images=0`、`counts.generation=0`；`roots` 已有 1 筆候選。此階段未抽核圖片列表（符合 R2-1）。

## 6. Root 確認

- 在正式 UI 點「歷史庫」，UI 顯示**單一候選**，路徑 `D:\ComfyUI_output`、狀態「候選（尚未確認）」、root_id `a4db430016161ab9c5f0`。與正式 Root **精確相符**（大小寫、路徑階層一致），無其他不明候選。
- 由 UI 按該筆「確認為來源」；`POST /api/history/roots/confirm` 回 200。
- 確認後 `/api/history/status` 的 root：`path=D:\ComfyUI_output`、`authorized=true`、`readable=true`、`writable=true`、`status=active`、`confirmed_at=1795856529311`、`last_scan_at=null`（**未 rescan**）。
- 未按「重新整理歷史」，未呼叫 `/api/history/rescan`。

## 7. Pending Retry

- Root 確認時 `confirmHistoryRoot()` 自動執行一次 `retryHistoryPending()`（UI toast：「資料庫入庫 6 筆，仍待處理 0 筆」；network capture 見 `POST /api/history/retry` 200）。
- 以 DB 為準：`pending_ingest` 6 筆全部 `status=indexed`，`pending.pending=0`、`pending.failed=0`、`pending.indexed=6`。
- 因 pending 已歸零且無 failed，**未再按「重試未保存紀錄」**；無額外 retry 呼叫、無重複重試、無進展停滯。

## 8. 最終 6 筆 Gallery 對應與讀圖抽核

在 UI 以 `GET /api/history?limit=100` 取得列表（`count=6`、`nextCursor=null`）。為避免輸出使用者內容，以 S1 備份中 filename 的 SHA-256 與列表項 filename 的 SHA-256 比對：

| S1 索引 | filename 比對 | image_id | prompt/neg/extra/sel/loras present | meta_source |
|---|---|---|---|---|
| 0 | 找到 | `f2de4bafd9e549d294a1e7d6` | 1/1/1/1/1 | `ui_ingest` |
| 1 | 找到 | `5deb4e8e02fab705d9a085d0` | 1/1/1/1/1 | `ui_ingest` |
| 2 | 找到 | `46f85f8888fbb48f031553e9` | 1/1/1/1/1 | `ui_ingest` |
| 3 | 找到 | `8d740f84fee75d335e5062e7` | 1/1/1/1/1 | `ui_ingest` |
| 4 | 找到 | `0b7aa5f7061f7f5d9d7adcda` | 1/1/1/1/1 | `ui_ingest` |
| 5 | 找到 | `e65e0d5b3a36e8f09137f99d` | 1/1/1/1/1 | `ui_ingest` |

6/6 找到對應，generation 欄位齊全。抽核：在 UI 點開第 1 張歷史卡片進入燈箱，`#lbImg` src 為 `/api/history/image/f2de4bafd9e549d294a1e7d6`，network 捕獲該請求 **HTTP 200**，另以 fetch 驗證 **200 / image/png / 1,424,893 bytes**；URL 為同源相對路徑，**不含本機絕對路徑**。未要求 `counts.images == 6`，亦未混淆 generation／images 數字。

## 9. DB 最終狀態

| 項目 | 值 |
|---|---|
| `PRAGMA integrity_check` | `ok` |
| schema version | 1 |
| 資料表 | `app_state`、`generation`、`history_roots`、`images`、`pending_ingest`、`schema_meta`、`user_meta`（7/7） |
| counts | `images=6`、`generation=6`、`user_meta=6`、`pending_ingest=6`（全 indexed）、`history_roots=1` |
| images status | `ok=6` |
| generation meta_source | `ui_ingest=6` |
| marker | `{"status":"done","at":1795856472860,"migrated":0,"pending":6}` |
| root | `D:\ComfyUI_output`，authorized/readable/writable=1，status=active，confirmed_at 有值，`last_scan_at=null` |
| 正式 DB SHA-256 | `3577dcca0d380c094c6c16db2d1602bac984bbee29a4ae791457f53a87ddc413`（寫入後變化，屬預期） |

## 10. 備份保持與 Rescan 未執行

- S1 備份：`ui.gallery.raw.txt` SHA-256 仍為 `e5f790de…af30`、`output_dir.txt` 仍為 `36888e2f…783d`，與 manifest 相符，**未被修改或刪除**；`ui.gallery` 原內容未被清空。
- S3 首次備份：`history-initial-1795855530185.sqlite3` SHA-256 仍為 `6bd946bb…7eaa3`，**未被覆蓋**；backup dir 沒有新增備份檔。
- **Rescan 未執行**：未按 UI「重新整理歷史」、未呼叫 `POST /api/history/rescan`、未以其他方式啟動掃描；root `last_scan_at=null`，`counts.images=6`（非 182），可佐證。

## 11. 未執行事項、停止條件與風險

- 未執行：Rescan、第二次 migration、清除 marker／localStorage、手動改 DB、Git 寫入、ComfyUI／WD14 操作、圖片增刪改。
- 停止條件：本次未觸發（S1 比對一致、DB integrity ok、PID/port 相符、Root 精確相符、`skipped=0` 且加總為 6、pending 無 failed、6 筆圖片皆可列出且讀圖 200）。
- 風險／限制：
  1. migration API 原始 response body 未保留（見 §5），數字由 DB 權威狀態重建；此為證據完備度問題，不影響實際資料結果。
  2. 找不到獨立 S2 報告檔案（見 §4）；S2 結論取自任務描述，並以啟動器／設定一致性核對，未再次啟動 ComfyUI。
  3. 尚未 rescan；182 張既有圖片（含 `ui_assets` 17 張）尚未索引，這是 S5 的獨立大量操作，不在本授權範圍。
  4. `done` marker 無法區分完整／部分 migration；本次以 `migrated+pending+skipped==6` 與最終 DB 狀態交叉核對通過。
  5. 正式 DB 現在處於 WAL 模式且有 `-wal`/`-shm` 附檔；S3 備份為遷移前快照，如需遷移後還原點應另行建立備份（本次未授權建立）。
  6. CodeGraph pending changes 未 sync；新符號查詢以原始碼為準。

## 12. 服務與 Git 最終狀態

- 服務：Simple UI 後端 **保持運行**，PID 16912，`127.0.0.1:7860` 監聽中；本次開啟的正式 UI 與盤點分頁已關閉（不再有任何頁面連到 7860，避免再次觸發 bootstrap）；8188 無監聽；ComfyUI／WD14 未啟動。
- Git：Branch `main`、HEAD `b9c25d0`、Remote 不變、Ahead/Behind `0/0`、Staged 0；既有 modified/untracked 全數保留。**新增本報告**，另依授權**修改 S3 報告 §6 第 2 點文字**（僅此一行）；無 commit／stage／push／reset／restore／stash／checkout／clean。`git diff --check` exit 0。

> S4 到此為止，**未執行 Rescan**；等待 ChatGPT 讀取報告、DB 與 Git Diff 完成獨立審查後，再決定是否進入 S5。
