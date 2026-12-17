# History Library 正式啟用 Runbook：輸出資料夾變更與 Root 一致性

- 任務性質：**唯讀調查 + Runbook 設計**。本報告整合「輸出資料夾變更與 History Root 一致性」調查，不修改程式碼、不變更正式設定、不建立 DB、不呼叫正式 API、不讀寫 localStorage。
- 與既有報告的關係：本報告是 `history-library-activation-readiness.md` 的**指定補充章節收錄處**，依交付要求整合在此單一檔案，不另建第二份重複報告。
- 標記：`[已驗證]`＝本次直接查證原始碼／本機 metadata；`[推論]`＝依程式碼推導；`[未知]`／`[需決策]`＝無法從程式碼證明，需實機或使用者決定。

## 一、開始前狀態與必讀

- Repo `C:/ComfyUI/simple_ui`、Branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Remote 不變、Ahead/Behind `0/0`、Staged 空；modified/untracked 與 `activation-readiness.md` §2 相同，全部保留。
- `git diff --check` exit 0；CodeGraph `up to date` 但 `Pending Changes: Added 4 / Modified 2`，依指示未 sync。
- 7860/8188 無監聽、無 Python 程序；正式 `%LOCALAPPDATA%\SidSimpleUI` 無 `history*`；`output_dir.txt` 仍為 `D:\ComfyUI_output`。
- 必讀：根／專案 AGENTS、devtools/README、slim design、P0 實作報告、history_db.py、server.py、app.js、ui_control.ps1、start_comfyui.bat、activation-readiness.md。

## 二、實際行為追查（10 項）

### 1. UI 操作路徑 `[已驗證]`

`index.html:239-240`：右側「輸出設定」面板內顯示 `#outPath` 與 `#btnSetOutput`（「設定資料夾」）；`app.js:4537` 綁定 `$("btnSetOutput").onclick = openOutputDirModal`。另一入口：刪除確認modal的「去設定」（`app.js:2276` → `openOutputDirModal()`）。

### 2. 前端讀取、保存、變更 `[已驗證]`

- 讀取：`app.js::applyOutputStatus()`（145-158 行）接收 `/api/status` 的 `output`/`output_ok`/`output_error`，更新 `S.outDir`/`S.outOk`/`S.outError` 與 `#outPath`，並呼叫 `syncDeleteButtons()`（輸出未設定時停用刪除按鈕）。開頁與資料夾設定後都會重新 GET `/api/status`（`app.js:217`、`2413`、`4717`）。
- 變更：`app.js::openOutputDirModal()`（2384-2429 行）以 `#outDirInput` 預填目前 `S.outDir`，按「儲存」後 `POST /api/output-dir`，body `{path}`，附 `X-SimpleUI: 1`；成功後再 GET `/api/status` 更新畫面；若 `persisted === false` 明確提示「已即時生效但無法永久保存」。

### 3. 後端 API、設定檔與寫入位置 `[已驗證]`

`server.py::_set_output_dir()`（2137-2176 行）：同源守衛 → 呼叫 `set_output_dir(raw)` → 回 `{ok, output, persisted}`，保存失敗回 `persisted:false` + `OUTPUT_NOT_PERSISTED`。

`server.py::set_output_dir()`（511-531 行）：`_validate_output_dir()` 驗證後，在 `_OUTPUT_LOCK` 內同時更新全域 `OUTPUT_DIR` 並呼叫 `_persist_output_dir()`。`_persist_output_dir()`（499-508 行）寫入 `%LOCALAPPDATA%\SidSimpleUI\output_dir.txt`。

`_output_dir_conflicts()`（474-488 行）拒絕：磁碟根、程式資料夾內、與 WD14 暫存重疊。`_parse_output_dir()`（352-369 行）要求絕對路径、存在、是資料夾、可列出、可寫入。

啟動讀取順序（534-548 行）：`COMFY_OUTPUT_DIR` 明確設定但無效 → 保持錯誤不回退；未設定才讀 `output_dir.txt`。

### 4. 更改輸出資料夾時各對象是否同步 `[已驗證]／[未知]`

| 對象 | 是否同步 | 證據 |
|---|---|---|
| `server.py` 全域 `OUTPUT_DIR` | **是，立即** | `set_output_dir()` 在鎖內更新（526 行）；`/api/status` 當次即回新值 |
| `%LOCALAPPDATA%\SidSimpleUI\output_dir.txt` | **是（除非寫入失敗）** | `_persist_output_dir()`（501-505 行）；失敗時 `persisted:false`，本次仍生效但重啟後失效 |
| ComfyUI 啟動參數 `--output-directory` | **否** | UI 變更只呼叫 `set_output_dir()`，`_set_output_dir()` 內沒有任何 ComfyUI 呼叫或程序操作 |
| 已執行中的 ComfyUI process | **否** | 同上；`server.py::start_comfy()`（1349-1364 行）只在新啟動時於 `COMFY_LAUNCH_CMD` 缺少該 flag 時附加目前 `OUTPUT_DIR`，不會修改已執行行程 |
| History Library root 設定／授權 | **否** | `_set_output_dir()` 完全沒有呼叫 `history_db.*`；`history_roots` 沒有任何因更改輸出資料夾而取消授權或更新 `path_real` 的程式碼（全 repo 只有 `confirm_root()` 會寫 `authorized=1`） |

`[已驗證]` 另一啟動路徑：`ui_control.ps1:416` 直接以硬編碼 `--output-directory D:\ComfyUI_output` 啟動 ComfyUI；使用者從 UI 改資料夾**不會改變這個啟動參數**。

`[未知]` 目前／未來實際運行的 ComfyUI 程序輸出位置：本機當下無 ComfyUI 行程可查 argv；日後若由外部腳本啟動，Simple UI 無法證明其實際輸出 root。

### 5. 是否需要重新啟動 `[已驗證]／[推論]`

- Simple UI：**不需要**。記憶體 `OUTPUT_DIR` 立即生效。
- ComfyUI：**需要重新啟動才會改實際輸出位置**，且必須以新的 `--output-directory` 啟動；若沿用 `ui_control.ps1` 的硬編碼參數，即使重啟仍輸出到舊 `D:\ComfyUI_output` `[需決策]` 是否要修改啟動器（超出本任務範圍）。

### 6. 既有已索引舊 root 如何處理 `[已驗證]`

`history_roots` 的舊列保留 `authorized=1, confirmed_at, status='active'`；沒有任何程式會因輸出資料夾改變而反授權、標 `offline`/`invalid` 或刪除舊 root 列。`images`/`generation`/`user_meta` 全部留在原 root_id 下。

### 7. 舊 root 圖片能否瀏覽／讀取／重掃／安全刪除 `[已驗證]`

- 瀏覽：**可以**。`list_images()` 不過滤 root；`GET /api/history` 照常列出。
- 讀取：**可以**。`history_db.resolve_image_path()` 只要求該圖片的 root `authorized/readable/status=active`，舊 root 仍符合。
- 重掃：**可以**。`rescan()` 以 `confirmed_roots()` iterate 所有已確認 root；舊 root 仍在清單中，因此會被完整遞迴重掃（檔案存在 → updated，不存在 → missing）。
- 實體刪除：**不可以**。`server.py::_history_delete()`（2001-2047 行）要求 `DB root == 目前 OUTPUT_DIR`；切換後舊 root 會回 `409 ROOT_MISMATCH`，且 core 再比對一次 `expected_root` 防止競態。軟移除（`POST /<id>/remove`）仍可用，只改 `images.status='removed'`，保留 user_meta。

### 8. 新 root 是否自動授權／掃描／觸發 pending retry `[已驗證]`

- 自動授權：**不會**。GET `/api/history/roots` 呼叫 `_history_candidates()`（`server.py:1848-1872`），把目前 `OUTPUT_DIR`（新值）透過 `add_root()` 建立候選，`authorized=0, confirmed_at=NULL`（`history_db.py:370-378`）。
- 自動掃描：**不會**。rescan 只由 UI「重新整理歷史」POST `/api/history/rescan` 觸發。
- 觸發 pending retry：**只在使用者按「確認為來源」時**。`app.js::confirmHistoryRoot()`（1511-1520 行）呼叫 `/roots/confirm` 後執行 `retryHistoryPending()`（重送前端暫存 + DB retry），但**不呼叫 rescan**。`[推論]` 若 pending payload 的檔案在舊 root 且舊 root 仍授權，ingest 可能直接成功；若新舊 root 都有同名檔案，會因 ambiguous 留在 pending。

### 9. 切換回既有 root 的延續性 `[已驗證]／[推論]`

`add_root()` 以 `path_real` 查既有列，root_id 由 `real.casefold()` 的 SHA256 決定（`history_db.py:366-369`）；同一路徑返回同一列，`confirm_root()` 再把 `authorized/confirmed_at` 設回。`images.location_key = root_id + rel_path + type`，因此切回後：

- 不會建立重複圖片紀錄（UNIQUE location_key）；`[推論]` rescan 只更新 size/mtime 並沿用原 `image_id`。
- `user_meta`（favorite/tags/note）與 generation 保留在同一 `image_id` 上。
- 不會因切換本身把圖片標 missing 或 removed；舊 root 從未被反授權，rescan 沒有「未在本次清單就標缺失」的跨 root 處理（missing 只對該 root 的既有紀錄做）。`[未知]` 若使用者手動移動或刪除實體檔案，仍會被 rescan 標 missing（既有設計）。

`[未知]` 大小寫不同但指向同一資料夾的路徑：`add_root()` 先以 `path_real` 精確查，再以 casefold 產生同 root_id；若 `path_real` 字串不同，可能觸發 PK 衝突而被 `_history_candidates` 靜默略過（`server.py:1856-1859`）。未實測，屬邊界風險。

### 10. 路徑異常／寫入失敗處理 `[已驗證]`

- 不存在／非資料夾／不可列出／不可寫入／磁碟根／在程式資料夾內／與 WD14 暫存重疊：`_parse_output_dir()` 或 `_output_dir_conflicts()` 回錯誤 → `set_output_dir()` 回 `(False, err, False)` → API 400 `OUTPUT_DIR_INVALID`，**目前 `OUTPUT_DIR` 與 `output_dir.txt` 都不變**。
- 路徑有效但 `output_dir.txt` 寫入失敗：回 `(True, err, False)`，`OUTPUT_DIR` 已更新、API 200 `persisted:false`，前端保留 modal 顯示警告。
- 取消請求出錯：前端 catch 顯示「無法連到本機服務」，`output_dir.txt` 不被改写。

## 三、Runbook 情境 A–D

### 情境 A：首次啟用（現況 D:\ComfyUI_output）

1. 盤點：確認無服務、無重複 server.py、output_dir.txt 內容、182 張 PNG metadata 與 `ui_assets` 17 張（詳見 readiness 報告）。
2. 由使用者備份 localStorage 三 key；保存 `output_dir.txt` 副本。
3. 啟動 Simple UI → 建立 DB（無建立前備份）。
4. 開頁 → GET roots 建立候選；核對候選路徑與 `output_dir.txt` 一致；**由使用者按「確認為來源」**。
5. 確認 ComfyUI 實際輸出位置：目前無行程，由操作者啟動 ComfyUI 並核對其 `--output-directory` 或實際寫入位置是否為正式 Root `D:\ComfyUI_output`；這是**驗證**，不是重新決定 Root；未完成前不 rescan。
6. **既定產品決策（不再詢問）**：正式 Root 為 `D:\ComfyUI_output`，並接受完整遞迴掃描，包含 `ui_assets` 的 17 張圖片；因此直接按「重新整理歷史」（182 張、約 210.5 MiB）。
7. 驗收：`/api/history/status` 的 integrity=`ok`、roots authorized=1、pending=0；列表筆數與分頁正常；`image_id` 讀圖 200。

### 情境 B：日後透過 UI 更改輸出位置

1. 使用者在「輸出設定 → 設定資料夾」輸入新路徑並儲存；確認回應 `persisted:true`（否則重啟後會失效）。
2. 生效時間點 `[已驗證]`：Simple UI 立即；ComfyUI **不變**；History root **不變**。
3. 若要讓 ComfyUI 改輸出：需由操作者以新 `--output-directory` 重新啟動 ComfyUI；若使用 `ui_control.ps1`，其參數為硬編碼，需先決定如何處理（超出本任務）。
4. History 新 root 授權：開歷史庫 → GET roots 出現新候選（authorized=false）→ 使用者按「確認為來源」→ 系統重試 pending；**不會自動 rescan**。
5. 舊 root 歷史保留：所有 images/generation/user_meta 仍在；列表、讀圖、軟移除、重掃都可用；實體刪除會被 `ROOT_MISMATCH` 擋下（已知限制）。
6. 停止條件：未確認 ComfyUI 實際輸出就 rescan；把新目錄當成已授權；要求刪除舊 root 圖片。

### 情境 C：三個位置不一致

現況可能是：Simple UI `OUTPUT_DIR`=新目錄、ComfyUI 仍寫舊目錄、History 授權 root=舊目錄（新目錄只是候選）。

可繼續 `[已驗證]`：歷史列表／讀圖／軟移除／舊 root rescan；新生成 ingest 只要舊 root 仍授權且檔案存在，仍會入庫到舊 root。

應停止 `[已驗證]／[推論]`：
- 不要對新目錄按 rescan 或假設其已授權；
- 不要執行舊 root 圖片的實體刪除（`ROOT_MISMATCH`，且 ComfyUI 內容比對也不会通過）；
- 不要依設定檔路徑改動就宣稱 ComfyUI 已改輸出；
- 若新舊 root 都授權且同名檔案都存在，ingest 會 ambiguous → pending，需先澄清。

恢復：用 UI 把輸出資料夾設回舊路徑（最安全），或由操作者讓 ComfyUI 以正確 `--output-directory` 重啟並重新確認 root；恢復後核對 `/api/status.output` 與 `/api/history/roots` 的 authorized 路徑一致。

### 情境 D：切換回既有 root

1. 用 UI 設回原路徑 → `add_root()` 返回既有 root 列（同 root_id）。
2. 若之前曾確認過，列仍 authorized；若不曾確認，重新按「確認為來源」。
3. 不按 rescan 也不會產生重複；按 rescan 時 `location_key` 命中既有列 → 更新技術欄位、沿用 image_id/user_meta。
4. 驗收：DB 筆數不增加、favorite/tags/note 不變、無新增 missing/removed。

## 四、六個必要問題的直接回答

1. **UI 更改後哪些設定會改變？** `[已驗證]` 只改變 Simple UI 記憶體 `OUTPUT_DIR` 與（成功時）`output_dir.txt`；不改 ComfyUI 參數或行程，不改 History root 授權。
2. **哪些服務需要重新啟動？** `[已驗證]` Simple UI 不需要；ComfyUI 要改實際輸出位置必須以新參數重新啟動（啟動器硬編碼問題見情境 B）。
3. **History 是否自動切換 Root？** `[已驗證]` 不會；新路徑只成為未授權候選，舊授權仍有效。
4. **舊 Root 歷史如何保留？** `[已驗證]` 完整保留；可瀏覽／讀取／重掃／軟移除；實體刪除因 root 比對被擋下（已知限制）。
5. **新 Root 如何安全授權與索引？** `[已驗證]` 開歷史庫取得候選 → 核對路徑 → 使用者按確認 →（可選）再按「重新整理歷史」；不得未確認就 rescan。
6. **三位置不一致如何停止／恢復？** 見情境 C：只做唯讀與舊 root 操作，停止 rescan／實體刪除／授權推定；設回舊路徑或重啟 ComfyUI 後重新核對再繼續。

## 五、已知限制與需決策

1. `[已驗證]` 沒有任何 Output→History 同步機制；兩者必須分開管理。
2. `[已驗證]` 舊 root 圖片在Output切換後無法走歷史實體刪除（`ROOT_MISMATCH`）；需另訂程序（超出本任務）。
3. `[已驗證]` `ui_control.ps1` 與 `start_comfyui.bat` 的 `--output-directory D:\ComfyUI_output` 為硬編碼；UI 更改不會改它。
4. `[未知]` 實際 ComfyUI 程序輸出 root 需使用者確認；目前無行程可查。
5. `[未知]` 大小寫不同的同一路徑可能無法加入候選（PK 衝突被靜默略過）；未實測。
6. `[需決策]` 是否修改啟動器以跟隨新輸出目錄。**localStorage 三 key 備份與 DB 首次 Backup API 備份已有明確 Runbook 程序（R1-2.2、R1-4），不再是待產品決策事項；正式 Root `D:\ComfyUI_output` 與完整遞迴（含 `ui_assets` 17 張）亦已是採用決策。**

## 六、已執行與未執行

**已執行**：唯讀原始碼追蹤（app.js、server.py、history_db.py、ui_control.ps1、start_comfyui.bat、index.html）、本機 metadata（無服務／無 DB／output_dir.txt／port）、Git 與 diff-check。

**未執行**：UI 實際更改輸出資料夾、啟動／停止服務、呼叫任何 API、建立 DB／backup、讀寫 localStorage、讀取或刪除任何圖片、Git 寫入、CodeGraph sync。

## 七、Git 與正式資料影響

Git 狀態與開始前相同，只新增本報告；HEAD/Remote/Ahead-Behind/staged 不變，`git diff --check` exit 0，未執行任何 Git 寫入。正式服務、正式 DB、正式 localStorage、使用者圖片皆未受影響；7860/8188 仍 free，`%LOCALAPPDATA%\SidSimpleUI` 無 `history*`。

本報告僅供 ChatGPT 與產品負責人審查；不代表正式啟用授權，Runbook 未執行。

---

# History Library Activation Runbook — R1 補正

> 本節為 ChatGPT 獨立審查補正。原§一至§七全部保留；以下修正與原節衝突時以本節為準。
> 本輪只修改本報告，未修改程式碼、未建立正式 DB、未呼叫正式 API、未讀寫 localStorage、未操作正式服務。

## R1.0 開始前重新確認

- Repo `C:/ComfyUI/simple_ui`、Branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Remote 不變、Ahead/Behind `0/0`、Staged 空；modified/untracked 清單與原§一相同，全部保留。
- `git diff --check` exit 0；`codegraph status` 見 R1-5.1。
- 7860/8188 無監聽；正式 `%LOCALAPPDATA%\SidSimpleUI` 無 `history*`；未建立 DB 或 backup dir。

## R1-1 同步既定產品決策

以下為**已採用決策**，不再是待使用者決定的事項：

1. 正式 History Root 為 `D:\ComfyUI_output`（與 `output_dir.txt`、`start_comfyui.bat`、`ui_control.ps1` 的 `--output-directory` 一致）。
2. 接受完整遞迴 rescan，包含 `ui_assets/` 內 17 張介面素材；第一次 rescan 預期索引 182 張（165 根層 + 17 子資料夾，約 210.5 MiB）。
3. 仍需由操作者**驗證** ComfyUI 實際輸出位置是否與正式 Root 一致；這是程序性核對，不是重新決定 Root。
4. `activation-readiness.md` 中把 `ui_assets` 列為 `[需決策]` 的舊文字，以本節為準：已決定納入。

原§三情境 A 第 6 步、§五第 6 項已同步改寫；不再要求使用者再次選擇索引範圍。

## R1-2 Legacy Gallery migration 防護

### R1-2.1 實際程式行為 `[已驗證]`

- `app.js::historyBootstrap()`（1365-1389 行）在 `init()` 中被呼叫（4697 行）。只要 SQLite marker 不是 `done` 且 `S.gallery.length > 0`，首次開啟 UI 就會自動 `POST /api/history/migrate`。**操作者無法在 UI 中延後這一步**。
- `server.py::_history_route_post()`（1974-1985 行）呼叫 `history_db.migrate_legacy()` 後，**無條件**寫入 `app_state.history_migration = {"status":"done", migrated, pending}` 並 commit；即使 `out["skipped"] > 0` 或 `out["pending"] > 0` 也照樣寫。
- `history_db.migrate_legacy()`（1338-1419 行）的 `skipped` 來源包含：非 dict 項目、`legacy_fingerprint` 已存在（重複）、單筆 DB 例外 rollback。
- 前端收到 200 後也寫 `ui.historyMigration` marker（1375-1378 行），因此**前端也不會再自動重送**。
- `pending` 項目是「root 未確認／檔案 ambiguous／找不到」而寫入 `pending_ingest(reason='root_unknown')`，不是成功索引。

**結論**：`done` marker 只代表「API 成功回應」，**不代表所有舊資料都成功遷移**；`migrated + pending + skipped` 才等於輸入筆數，必須逐項核對。

### R1-2.2 啟用前必須保留的 localStorage 備份

由使用者在**首次開啟新版 UI 之前**，自行保存以下三個 key 的原始字串（本 Runbook 不代為讀寫）：

- `ui.gallery`：舊歷史陣列（最多 24 筆），遷移唯一的輸入來源。
- `ui.historyPending`：尚未正式入庫的前端暫存。
- `ui.historyMigration`：marker；保留原始值（尚未存在也要記錄「不存在」）。

保存方式由使用者決定（例如瀏覽器開發者工具檢視 value 並另存文字檔）；備份檔需放在与本機瀏覽器 profile 不同的位置。**不得假設可直接重跑 migration**：marker 一旦為 `done`，前端不會再送，後端也沒有「重跑 migration」API。

### R1-2.3 核對與停止條件

首次開頁後，必須從兩處核對：

1. `POST /api/history/migrate` 的回應 `migration`：`migrated`、`pending`、`skipped` 三數；輸入筆數 = 三者總和。
2. `GET /api/history/status`：`migration`（含 migrated/pending）、`pending.pending`、`counts`。**此階段不抽核圖片列表**：Root 未確認時，migration 會把無法解析的圖片放入 `pending_ingest`，不會立即建立正常 images 紀錄；最終圖片列表與 `image_id` 讀圖抽核必須等到 Root 確認與 Pending retry 完成後才做（見 R2-1）。

停止條件（任一成立即暂停正式啟用，**不得 rescan、不得宣稱完成**）：

- `skipped > 0`（部分遷移或結果不明）；
- `migrated + pending + skipped` 與備份的 `ui.gallery` 筆數不一致；
- `pending.pending > 0` 且無法確認這些項目已由後端持久化；
- API 回應 4xx/5xx 或 marker 狀態不是 `done`；
- 核對時找不到舊 gallery 中可見的檔案且原因不明。

### R1-2.4 已寫入 done marker 但仍有漏項的處理

1. 保留 R1-2.2 的 localStorage 備份，不要清除、不要改寫 `ui.gallery`。
2. 記錄 `migrated/pending/skipped` 與 DB 查詢結果，視為「部分遷移」事件，停止後續 rescan。
3. `pending` 項目：可在確認正確 Root 後走既有 `POST /api/history/retry` 路徑（前端「重試未保存紀錄」），但這是 pending 重播，**不是重跑 migration**。
4. `skipped` 項目：現有程式沒有自動補遷機制；不得自行清除 marker 或手動改 DB 假裝完成。需由產品負責人決定補救方式（可能需要離線 DB 操作或程式修正），本 Runbook 不提供未授權的 DB 手寫步驟。
5. 若決定放棄這次 DB，應先完整備份 DB 與 localStorage 備份，再另行規劃重建；不得直接在正式 DB 上試錯。

## R1-3 正式啟用順序（依實際程式行為重排）

### R1-3.1 必須順序

| 步驟 | 動作 | 讀取 | 寫入／建立 | 大掃描 | 使用者授權 |
|---|---|---|---|---|---|
| 1 | 備份 localStorage 三 key（R1-2.2），保存 `output_dir.txt` 副本 | 瀏覽器（由使用者） | 外部備份檔 | 否 | 是 |
| 2 | 啟動 Simple UI，**先不開啟 UI 頁面**；讓 `server.py::main()` 建立 SQLite DB | `output_dir.txt` | `history.sqlite3` + WAL/SHM + schema | 否 | 是 |
| 3 | 確認 ComfyUI 實際輸出位置（查行程 command line 或實際寫入位置），核對是否為 `D:\ComfyUI_output` | ComfyUI 程序／輸出位置 | 無 | 否 | 是（驗證動作） |
| 4 | 以 SQLite Backup API 建立首次備份並驗證（R1-4），備份完成才繼續 | 正式 DB | 備份檔（不同儲存位置） | 否 | 建議 |
| 5 | 開啟 UI；`historyBootstrap()` 會自動觸發 Gallery migration | `ui.gallery`、DB | images/generation/pending、marker | 否 | 是（開頁即觸發） |
| 6 | 核對 migration 的 `migrated/pending/skipped` 與 total（R1-2.3）；異常即停止 | API 回應、DB | 無 | 否 | 否 |
| 7 | 確認 History Root：GET roots → 核對候選路徑為 `D:\ComfyUI_output` → 由操作者按「確認為來源」 | roots | authorized/confirmed_at | 否 | 是 |
| 8 | 執行 Pending retry（確認 root 時已自動執行一次）；因 API 每次最多處理 20 筆，需重複直到 pending=0 或出現 failed，詳見 R2-2 | pending_ingest / 前端暫存 | images/generation | 否 | 是 |
| 9 | 資料完整性驗收：依 R2-3 分别核對 gallery 輸入、migration 結果、DB pending、generation、images；之後才做列表／`image_id` 抽核 | DB / API | 無 | 否 | 否 |
| 10 | 最後才執行首次 rescan（182 張，含 `ui_assets` 17 張） | 檔案 metadata、PNG prompt | images/generation/user_meta | **是** | 是 |

### R1-3.2 與現有程式行為的落差（如實說明）

**無法完全控制自動 migration**：一旦開啟 UI，`historyBootstrap()` 必定觸發 migration（R1-2.1）。因此：

- 步驟 1–4（備份、DB 建立、ComfyUI 輸出核對、DB 首次備份與驗證）**必須在第一次瀏覽器導向 UI 之前完成**；
- 不能在「開頁後才發現 ComfyUI 輸出不一致」再事後補救 migration；
- 若步驟 3 發現 ComfyUI 實際輸出不是 `D:\ComfyUI_output`，**不要開啟 UI**，先由操作者修正啟動參數／重啟 ComfyUI並重新核對，再從步驟 4 繼續。

最小風險替代流程：若無法在開頁前取得 ComfyUI 實際輸出證據，則**暫緩正式啟用**（不開 UI、不遷移、不 rescan），保留 R1-2.2 備份；待可驗證後再從步驟 2 執行。不得假裝可以控制自動 migration 或跳過核對。

### R1-3.3 原情境 A 的修正

原§三情境 A 第 3–7 步以本節 R1-3.1 取代；差異：DB 建立後先備份、開頁前先確認 ComfyUI 輸出、migration 結果核對在 root 確認之前、rescan 移到最後。`ui_assets` 已採用納入，不再「決定範圍」。

## R1-4 DB 備份補強

### R1-4.1 現有機制與缺口 `[已驗證]`

- `history_db.backup_db()`（180-195 行）以 `sqlite3.Connection.backup()` 取得一致性快照，寫入 `HISTORY_BACKUP_DIR`（預設 `%LOCALAPPDATA%\SidSimpleUI\history_backups`）。
- `ensure_schema()` 只在「既有 DB 且需 migration」時呼叫 `backup_db()`（248-249 行）；**首次建立 DB（`action=created`）沒有備份**（223-232 行）。
- 沒有手動備份 API／UI 按鈕，也沒有 restore API。
- `open_db()` 設 `journal_mode=WAL`；直接複製 `history.sqlite3` 而忽略 `-wal`/`-shm` 會遺失尚未 checkpoint 的提交，不得作為備份程序。

### R1-4.2 正式啟用前首次備份程序（設計，未執行）

1. DB 建立後、開頁前，使用 SQLite Backup API（不是複製主檔）建立備份。示意命令（由操作者執行；本 Runbook 未執行）：
   `python -c "import sqlite3; s=sqlite3.connect(r'<DB路徑>'); d=sqlite3.connect(r'<備份路徑>'); s.backup(d); d.close(); s.close()"`
2. 備份檔必須放在**與正式 DB 不同的儲存位置**（不同磁碟／外部備份位置）；不要把 backup dir 與 DB 放在同一目錄當作唯一備援。
3. 驗證備份可讀且完整：以**唯讀**方式開啟備份檔，執行 `PRAGMA integrity_check` 應回 `ok`，並比對 `SELECT COUNT(*) FROM images`、`SELECT version FROM schema_meta` 與正式 DB 一致。
4. 驗證成功後才繼續 R1-3.1 步驟 5（開頁 migration）；驗證失敗即停止，不遷移、不 rescan。
5. 後續每次 schema migration 前仍由既有 `ensure_schema()` 自動備份；日常定期備份需由使用者／維運另行安排（現有程式沒有排程備份）。

### R1-4.3 復原原則

- 需要還原時，優先用 Backup API 產生的備份檔；不要拿只複製主檔的副本還原。
- 若備份與 `-wal`/`-shm` 一起保存，需統一時間點；WAL/SHM 不能單獨跨版本混用。
- 非 migration 的 DB 損壞沒有自動還原路徑；需由操作者依備份檔人工處理，並先停止正式服務（需授權）。

## R1-5 調查描述修正

### R1-5.1 CodeGraph 狀態 `[已驗證]`

本輪 `codegraph status` 同時顯示：

- `✓ Index is up to date`（47 files / 1,631 nodes / 7,201 edges / 9.68 MB / node:sqlite WAL）——表示既有索引沒有過期警告；
- `Pending Changes: Added 4 files / Modified 2 files`——表示自上次 sync 後有新增／修改檔案尚未進入索引。

兩者不矛盾：索引對已收錄檔案仍可查詢，但新增檔案（如 `history_db.py`、新測試）與修改檔案的內容可能查不到。依指示**未執行 `codegraph sync`**；符號查詢以實際原始碼為準。原§一「`up to date` 但 `Pending Changes`」的描述保留，並以本節為精確說明。

### R1-5.2 Windows 路徑大小寫差異時 `add_root` 的實際例外處理 `[已驗證→修正]`

原§二第 9 項的 `[未知]` 改為以下**程式碼可證明**的行為：

- `history_db.add_root()`（358-383 行）先以 `_validate_root_path()` 取得 `real`，再以 `real.casefold()` 算出 `root_id`（366 行），但查重使用 `SELECT ... WHERE path_real=?`（367 行，**精確比對，沒有 casefold**）。
- 若傳入的路徑與既有列**完全相同**：找到既有列，直接回傳（368-369 行），不新增也不報錯。
- 若僅大小寫不同（例如 `D:\comfyui_output` 與 `D:\ComfyUI_output`）：`path_real` 精確查不到，`INSERT` 沿用同一個 casefold `root_id` → 觸發 PRIMARY KEY 衝突 → `conn.rollback()` 並拋例外（370-381 行）。
- 呼叫端 `server.py::_history_candidates()` 的 `add()` 以 `except (HistoryDBError, OSError)` 捕捉並**靜默略過**（1856-1859 行），因此使用者不會看到錯誤，該大小寫變體不會成為候選，也不會覆蓋既有 root。

這不是「已自動正規化並合併」；是**例外被吞掉、候選被略過**。操作上應統一使用 `D:\ComfyUI_output` 的既定大小寫；若必須接受其他大小寫寫法，屬程式修正範圍（本任務不做）。

### R1-5.3 其他同步

- 原§五第 6 項中 `ui_assets` 的 `[需決策]` 已移除（見 R1-1）。
- 原§三情境 A 第 5 步的 `[需決策]` 改為操作者的**驗證**動作；正式 Root 不再重新決定。

## R1-6 本輪驗證與 Git 狀態

- **已執行**：重新讀取 AGENTS×2、runbook、readiness、app.js、server.py、history_db.py；`codegraph status`；Git 完整狀態與 `git diff --check`（exit 0）。
- **未執行**：任何正式服務操作、DB/backup 建立、API 呼叫、localStorage 讀寫、migration/retry/rescan、Git 寫入、CodeGraph sync、程式碼修改。
- Git：Branch `main`、HEAD `b9c25d0`、Remote 不變、Staged 空、Ahead/Behind `0/0`；modified/untracked 與開始前相同；**本輪只修改本報告**，未執行任何 Git 寫入。
- 正式服務／DB／localStorage／圖片：完全未受影響；7860/8188 仍 free，`%LOCALAPPDATA%\SidSimpleUI` 無 `history*`。

## R1-7 尚未解決的風險

1. 自動 migration 不可延後；若開頁前無法確認 ComfyUI 輸出，只能暫緩啟用（R1-3.2）。
2. `done` marker 與部分遷移無法區分；`skipped` 補救沒有內建機制（R1-2.4）。
3. 首次 DB 建立沒有自動備份；必須由 Runbook 步驟 4 補上（R1-4）。
4. 大小寫不同的路徑會被靜默略過，需統一使用正式路徑拼法（R1-5.2）。
5. `ui_control.ps1`／`start_comfyui.bat` 硬編碼輸出路徑、_output→History 無同步機制、舊 root 不能實體刪除：維持原§五已列限制。
6. CodeGraph pending changes 未 sync，新符號查詢以原始碼為準。

本節僅供 ChatGPT 與產品負責人審查；不代表正式啟用授權，Runbook 未執行。

---

# History Library Activation Runbook — R2 最終流程補正

> 本節修正 ChatGPT R1 第二輪審查提出的 3 個執行流程缺口。原報告與 R1 全部保留；與原／R1 衝突時以本節為準。
> 本輪只修改本報告，未修改程式碼、未建立 DB、未呼叫正式 API、未操作服務。

## R2.0 開始前重新確認

- Repo `C:/ComfyUI/simple_ui`、Branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Remote 不變、Ahead/Behind `0/0`、Staged 空；modified/untracked 與 R1.0 相同，全部保留。
- `git diff --check` exit 0；`codegraph status`：`✓ Index is up to date`，但 `Pending Changes: Added 4 / Modified 2`；依指示**未 sync**，符號查詢以原始碼為準。
- 7860/8188 無監聽；正式 `%LOCALAPPDATA%\SidSimpleUI` 無 `history*`；本輪未建立 DB/backup。

## R2-1 Migration 驗收順序修正

### R2-1.1 為什麼原順序不對 `[已驗證]`

`history_db.migrate_legacy()`（1338-1419 行）在 `roots = confirmed_roots(conn)` 為空、或 `_candidate_location()` 回 `missing`/`ambiguous` 時，會把該筆以 `pending_ingest(reason='root_unknown')` 保存（`generation_id='legacy:'+fingerprint`），**不會建立正常的 images 列**。所以在「確認 Root 之前」用 `GET /api/history` 抽核圖片，會得到「舊圖不在列表」的結果，這是預期行為，不是遷移失敗。

### R2-1.2 正確驗收順序（六步）

| 順序 | 動作 | 驗收對象 | 說明 |
|---|---|---|---|
| 1 | 開啟 UI，`historyBootstrap()` 自動執行 Legacy Gallery migration | `POST /api/history/migrate` 回應 | 不可延後（R1-2.1） |
| 2 | 核對 `migrated / pending / skipped` | migration API 回應 + R1-2.2 的 localStorage 備份筆數 | 這是 **Migration API 回應驗收**；`skipped>0` 即停止 |
| 3 | 確認 History Root（候選為 `D:\ComfyUI_output`）→ 操作者按「確認為來源」 | `/api/history/roots`、DB roots | 讓原本 pending 的舊圖有可解析位置 |
| 4 | 執行 Pending retry（可能需多次，見 R2-2） | `/api/history/retry` 回應 + `/api/history/status` | 把 pending 轉為 indexed 或確認 failed |
| 5 | 確認 Pending 處理結果 | `pending.pending=0` 且 `pending.failed=0` | 有 failed 即停止，不得宣稱完成 |
| 6 | 最後才用 `GET /api/history` 分頁抽核舊 gallery 檔名，並點開燈箱確認 `/api/history/image/<image_id>` 200 | 最終圖片列表 + 讀圖 | 這是 **最終圖片列表驗收**，與步驟 2 不同 |

原文 R1-2.3 第 2 點的「migration 後立即 `GET /api/history` 抽核」已改寫為「只查 `/api/history/status` 的 migration/pending/counts」；R1-3.1 第 9 步的資料驗收改為 R2-3 的定義。最終抽核只在步驟 6。

## R2-2 Pending retry 的 20 筆限制

### R2-2.1 程式碼證據 `[已驗證]`

- `history_db.retry_pending(conn, generation_id=None, limit=20)`（910 行）：無指定 generation_id 時，`SELECT ... WHERE status='pending' ORDER BY created_at LIMIT ?` 以 **limit=20** 取樣。因此一次 API 呼叫最多處理 20 筆 DB pending。
- `server.py::_history_route_post()`（1930-1936 行）：`POST /api/history/retry` 呼叫 `retry_pending(conn, data.get("generation_id"))`，沒有傳 limit，使用預設 20；回傳 `{ok:true, retry:{attempted,indexed,still_pending,failed,items[]}}`。
- 舊 `ui.gallery` 最多 24 筆，加上遷移產生的 pending，**不能假設一次 retry 就清空**。

### R2-2.2 UI 重試按鈕的實際行為 `[已驗證]`

- `showHistoryModal()` 中的「重試未保存紀錄」按鈕 `#histRetry` 綁定 `closeModal(); retryHistoryPending();`（`app.js` 約 1503 行）。
- `app.js::retryHistoryPending()`（1446-1495 行）每次執行：
  1. 先逐筆把前端 `S.histPending` 以原 payload／原 generation_id POST `/api/history/ingest`（`indexed`/`pending_root` 才移除前端副本）；
  2. 再呼叫**一次** `POST /api/history/retry`（最多處理 20 筆 DB pending）；
  3. 以 toast 回報「前端已交由 SQLite / 保留 / 資料庫入庫 / 仍待處理」，並重新開啟歷史庫 modal。
- `confirmHistoryRoot()`（1511-1520 行）在確認 root 後**只自動呼叫一次** `retryHistoryPending()`，沒有自動重複迴圈。
- 操作者重複方式：每次重試結束 modal 會重新開啟；若已關閉，點頂列「歷史庫」重新開啟，再按「重試未保存紀錄」。**每按一次 = 一次 DB retry（最多 20 筆）**，需手動重複。

### R2-2.3 Runbook 規定（重複重試迴圈）

1. 確認 Root 後，按「重試未保存紀錄」一次。
2. 記錄本次回應：`attempted / indexed / still_pending / failed`，以及 `/api/history/status` 的 `pending.pending / pending.indexed / pending.failed`。
3. 若 `pending.pending > 0` 且 `failed = 0`：再次開啟歷史庫並重按「重試未保存紀錄」；重複直到 `pending.pending = 0`。
4. 若出現 `failed > 0`：**停止**。failed 不是成功；`retry_pending()` 只選取 `status='pending'`，且 `attempts >= MAX_RETRIES(5)` 會轉為 `failed`（927、934-936 行），自動 retry 不會再處理它。需依 R1-2.4 升級處理，不得宣稱全部遷移完成。
5. 不得因單次 API 回應 `ok:true` 就宣稱完成；`ok:true` 只代表該次呼叫成功，不代表所有 pending 已清空。
6. 每次重試後都要重新讀 `/api/history/status`，以 DB 狀態為準，不以 toast 為準。

## R2-3 資料筆數驗收的精確定義

### R2-3.1 五種數字不可混為一談

| 名稱 | 來源 | 意義 | 不可直接相等比較的對象 |
|---|---|---|---|
| `N_gallery` | R1-2.2 備份的 `ui.gallery` JSON 陣列長度 | migration 的輸入筆數（舊版最多 24） | 不等於最終 images 數量 |
| `migrated / pending / skipped` | `POST /api/history/migrate` 回應 | 該次 migration 的處理結果；三者總和應等於 `N_gallery` | `migrated` 不等於最終列表可見數（pending 尚未入庫） |
| DB pending 狀態筆數 | `GET /api/history/status` 的 `pending.pending / pending.indexed / pending.failed` | 目前 SQLite `pending_ingest` 的狀態分布（也可能含非 gallery 的 generation pending） | 不完全等於本次 migration 的 `pending`（可能含既有 pending） |
| generation 紀錄筆數 | `GET /api/history/status` 的 `counts.generation` | `generation` 表列數，一張圖片一列；legacy、新生成 ingest、rescan 解析都可能寫入 | 不等於 `N_gallery`（location_key 去重／重複遷移會讓實際列數較少） |
| images 唯一圖片筆數 | `GET /api/history/status` 的 `counts.images`（`location_key` UNIQUE） | DB 中索引的圖片紀錄總數，可包含 rescan 索引的非 gallery 圖片 | **不得要求等於 `N_gallery`**；首次 rescan 後預期約 182（含 `ui_assets` 17 張） |

### R2-3.2 可操作的核對程序（未執行）

**Migration 後（R2-1 步驟 2）**：

- 記錄 `N_gallery` 與回應的 `migrated/pending/skipped`；檢查三者總和等於 `N_gallery`。
- 讀 `/api/history/status`，記錄 `migration` marker 與 `pending.pending/indexed/failed`、`counts.generation`、`counts.images` 作為基線。
- 不要求 `counts.images == N_gallery`；不抽核列表。

**Retry 完成後（R2-1 步驟 5）**：

- 重複 retry 直到 `pending.pending = 0` 且 `pending.failed = 0`；記錄最終 `counts.generation` 與 `counts.images`。
- generation 增量期望約為 `migrated + 成功 retry 的 pending`，但因 `location_key` 去重可能較少，故以「不減少、且可查到對應 generation_id」為驗收，不強制精確等式。
- 以 `legacy:` 前綴的 generation_id（R1-2 的 legacy payload 契約）或 gallery 備份中的 filename 抽核 DB 有對應列；查不到則依 R1-2.4 停止。

**最終圖片列表抽核（R2-1 步驟 6）**：

- 用 `GET /api/history?limit=100` 分頁取得列表，確認每個可解析的 gallery 檔名都出現在某一頁（以 filename 比對）。
- 點開至少一張，確認 img src 為 `/api/history/image/<image_id>` 且 Network 回 200；確認沒有本機絕對路徑出現在 URL。
- 若 `pending.failed > 0` 或檔名缺失，停止；不進入 rescan。

**Rescan 後（最後一步）**：

- 才預期 `counts.images` 接近 182（165 根層 + 17 `ui_assets`），並檢查 `statuses.missing = 0`；這是索引覆蓋驗收，與 migration 筆數驗收無關。

## R2-4 原文同步修正

- 原§五第 6 項已改寫：localStorage 三 key 備份（R1-2.2）與 DB 首次 Backup API 備份（R1-4）已有明確程序，不再是待產品決策；剩下的決策只有「是否修改啟動器以跟隨新輸出目錄」。
- R1-2.3 第 2 點：移除 migration 後立即 `GET /api/history` 抽核，改為只查 status；最終抽核移至 R2-1 步驟 6。
- R1-3.1 第 8–9 步：第 8 步標註 20 筆限制與重複重試；第 9 步改為 R2-3 的分項核對，不再寫「資料筆數與備份一致」這種模糊條件。

## R2-5 本輪驗證與 Git 狀態

- **已執行**：重讀 AGENTS×2、runbook、app.js、server.py、history_db.py；`codegraph status`；Git 完整狀態與 `git diff --check`（exit 0）。
- **未執行**：任何服務操作、DB/backup 建立、API 呼叫、localStorage 讀寫、migration/retry/rescan、Git 寫入、CodeGraph sync。
- Git：Branch `main`、HEAD `b9c25d0`、Remote 不變、Staged 空、Ahead/Behind `0/0`；modified/untracked 與開始前相同；**本輪只修改本報告**，未執行任何 Git 寫入。
- 正式服務／DB／localStorage／圖片：完全未受影響；7860/8188 仍 free，`%LOCALAPPDATA%\SidSimpleUI` 無 `history*`。

## R2-6 尚未解決的風險

1. 每次 retry 上限 20 筆，舊 gallery 最多 24 筆 + 既有 pending，操作者必須重複按按鈕；可按次數沒有上限，但 `failed` 是自動重試的終態（R2-2.3）。
2. `done` marker 仍無法區分完整／部分遷移（R1-2），`skipped` 沒有內建補遷機制。
3. 自動 migration 不可延後，所有前置（備份、DB、ComfyUI 輸出核對、DB 首次備份）仍須在開頁前完成（R1-3.2）。
4. `counts.images` 與 `N_gallery` 本來就不同；誤用等式會誤判（R2-3.1）。
5. CodeGraph pending changes 未 sync；新符號查詢以原始碼為準。

本節僅供 ChatGPT 與產品負責人審查；不代表正式啟用授權，Runbook 未執行。
