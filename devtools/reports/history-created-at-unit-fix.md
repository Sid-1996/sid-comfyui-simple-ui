# History created_at 單位混用修正報告

- 日期：2026-11-29
- 任務性質：程式修正 + 隔離測試 + 獨立 migration 工具
- Repo：`C:\ComfyUI\simple_ui`（唯一專案 repo；上游 ComfyUI repo 未触碰）
- 狀態：**ChatGPT 審查發現的兩項問題已補正（見第 14 節）；shell 仍故障，驗收測試仍未執行**

## 1. 目標與範圍

修正 `images.created_at` 混用毫秒／奈秒造成的 History 排序與 cursor 分頁錯誤，並提供獨立、可驗證、可重複執行的正式 DB migration 工具。

本次實際修改：
- `history_db.py`：統一寫入單位、排序／cursor／nextCursor／API `at` 共用標準化毫秒值。
- `devtools/history_created_at_migrate.py`（新增）：獨立 migration 工具。
- `devtools/history_created_at_test.py`（新增）：隔離回歸測試。

未修改：正式 DB、正式服務、使用者圖片／localStorage、schema version、其他資料表的時間欄位、Git 狀態。

## 2. 開始時 Repo／Branch／HEAD／Remote／Git 狀態

本機 shell 工具故障（見第 4 節），以下為可用方式的直接讀取結果：

- Repo：`C:\ComfyUI\simple_ui`。
- `.git/HEAD` = `ref: refs/heads/main`。
- `.git/refs/heads/main` = `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`。
- `.git/config`：`remote "origin"` URL = `https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`branch "main"` 追蹤 `origin/main`。
- `git status --short --branch` 與 staged 狀態：**本次無法重新執行**。依同日較早的唯讀調查報告（`history-created-at-unit-mismatch-investigation.md`）記錄：`## main...origin/main`、工作區已有多個 tracked modified／untracked 測試／既有 reports／資料目錄全部保留、staged diff 為空。此為歷史快照，非本次重新驗證結果。

正式服務（同日較早調查報告，僅供參考，本次未重新查證）：Simple UI 7860 PID 4628；ComfyUI 8188 PID 12708。本次未啟動、停止、重啟或修改任何服務。

`devtools/LESSONS.md`：不存在（唯讀搜尋無結果）。

必讀檔案已依序閱讀：`C:\ComfyUI\AGENTS.md`、`simple_ui\AGENTS.md`（本次對話亦重新注入）、`history_db.py`、`devtools/history_db_test.py`、`devtools/history_api_test.py`、唯讀調查報告。

## 3. CodeGraph 狀態

- `codegraph status` CLI **無法執行**（shell 故障，見第 4 節）。
- CodeGraph MCP `codegraph_explore` 可用，已用它探索 `history_db.py::ingest/rescan/list_images`、`server.py` 呼叫端與 backup／migration／transaction 慣例。
- **索引過期跡象**：MCP 回傳 `list_images` 位於 `history_db.py:1006`，實際檔案修改前位於 1047 行。文件／索引與程式碼不一致時以實際程式碼為準（本報告依此處理）。
- 同日較早報告記錄索引狀態：51 files / 1,941 nodes / 8,324 edges；Pending Changes Added 2 / Modified 5，未 sync。本次唯讀任務不更新索引。

`server.py` 呼叫端（Grep 唯讀確認）：`list_images` 於 1907 行（`/api/history`）、`ingest` 於 1932 行、`rescan` 於 1945 行。全部沿用既有簽章，呼叫端未改。

## 4. 測試基準及結果（重要限制）

**本次未能執行任何 shell 指令。** 工具錯誤原文（每次嘗試皆相同）：

```
Command failed: <任意指令>: failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317) (os error -1073283067)
```

已嘗試且失敗的替代管道：

- `shell` 工具直接執行（`echo hi`、`python --version`、`git -C ... status` 等）：全部同上錯誤。
- `automation` 的 `shell` action（`trigger: at`，`echo SHELL_PROBE_OK`）：`lastOutcome: failed`，`lastOutput` 同上錯誤；該測試 automation 已刪除。
- `playwright.browser_run_code_unsafe`：瀏覽器未安裝（`chrome-for-testing` 不存在於 `C:\Users\user\AppData\Local\ms-playwright\chromium-1255\...`）。
- Code Mode 的 tool catalog 中沒有可直接呼叫的 shell／exec 工具。

因此：

- 修改前基準 `python devtools/history_db_test.py`、`python devtools/history_api_test.py`：**未執行，無本次結果**。
- 同日較早唯讀調查報告記錄的歷史基準：`history_db_test.py` 36/36 通過、`history_api_test.py` 14/14 通過；那是修改前的另一輪快照，**不可當作本次修改後的結果**。
- `python -m py_compile`、`node --check`、`git diff --check`：均未執行。
- 新增測試 `devtools/history_created_at_test.py`：已撰寫但**未執行**。

未偽造任何測試數字或通過結果；修改後的正確性需由審查者／恢復 shell 後補跑驗證。

## 5. 根因與實際修改位置

既有寫入 `images.created_at` 的路徑共三處，已全部改走同一正規化函式：

| 路徑 | 修改前 | 修改後 |
|---|---|---|
| `history_db.py::ingest()`（約 916 行） | `int(payload.get("at") or now_ms())` | `_created_at_ms(payload.get("at"))` |
| `history_db.py::rescan()`（約 1344 行） | `int(stat["mtime_ns"] or now_ms())`（奈秒直接寫入，根因） | `_created_at_ms(stat["mtime_ns"])` |
| `history_db.py::legacy migration`（約 1501 行） | `int(item.get("at") or now_ms())` | `_created_at_ms(item.get("at"))` |

`retry_pending()` 重播時呼叫 `ingest()`，因此一併覆蓋，無需另改。其他資料表（`history_roots`、`generation`、`pending_ingest`、`user_meta`）的時間欄位未動。

新增於 `history_db.py`：

- 常數 `MS_MIN`／`MS_MAX`（2000–2100 毫秒範圍）、`NS_PER_MS = 1_000_000`、`NS_MIN`／`NS_MAX`。
- `_created_at_ms(value)`：毫秒原樣保留；奈秒且換算後落在合理毫秒範圍才用整數除法 `// NS_PER_MS`；bool／字串／0／負數／換算後超範圍一律退回 `now_ms()`，不猜測、不做浮點轉換。
- 三個常數加入 `__all__`，供 migration 工具明確引用。

`mtime_ns` 欄位仍寫入原始 `os.stat().st_mtime_ns`，語意未變；`indexed_at` 仍用 `now_ms()`。

## 6. 排序與 cursor 的標準化方式

`history_db.py` 新增單一 SQL 運算式：

```sql
CASE WHEN i.created_at BETWEEN NS_MIN AND NS_MAX
     THEN CAST(i.created_at / 1000000 AS INTEGER)
     ELSE i.created_at END
```

同一運算式同時用於：

1. `_SELECT` 的 `created_at_ms` alias（API `at` 來源，避免奈秒原值回前端）。
2. `list_images()` 的 `ORDER BY ... DESC, i.image_id DESC`。
3. `list_images()` 的 cursor `WHERE`（`<` 與同值時的 `image_id <`）。
4. `nextCursor` 的產生（改為標準化毫秒值）。

cursor 輸入端用 `_created_at_ms(int(c_at))` 再比較，因此舊 cursor 若帶奈秒值仍可正確接上；解析失敗維持原本忽略 cursor 的行為。tie-break 仍維持 `image_id DESC` 方向。

索引取捨：`idx_images_order(created_at DESC, image_id)` 無法被 CASE 運算式利用；依任務指示「資料量不大，優先簡單、正確、容易維護」，不新增 schema 或 expression index。

異常值（不在毫秒／奈秒合理範圍）在 SQL 端原樣保留以維持確定性；這類資料由獨立 migration 工具在寫入前阻擋，不猜測轉換。

## 7. Migration 工具使用方式及安全限制

檔案：`devtools/history_created_at_migrate.py`（獨立、只用標準庫 + `history_db`）。

```powershell
# 唯讀盤點（預設；不建立備份、不寫入）
python devtools/history_created_at_migrate.py --db <隔離DB絕對路徑>

# 實際寫入（僅限隔離 DB；本任務禁止對正式 DB 使用）
python devtools/history_created_at_migrate.py --db <隔離DB絕對路徑> --apply [--backup-dir <目錄>]
```

安全設計：

- `--db` 必要，沒有任何預設 DB 路徑； `--apply` 才寫入。
- 安全閘拒絕 `%LOCALAPPDATA%\SidSimpleUI\history.sqlite3` 以及任何路徑中含有 `SidSimpleUI` 資料夾的 DB（連 dry-run 也拒絕）。
- 盤點輸出：DB 路徑、總筆數、毫秒量級、奈秒候選、異常值、預計轉換數、轉換前後範圍、integrity。
- 分類保守：只有落在 `[MS_MIN, MS_MAX]` 才算毫秒、落在 `[NS_MIN, NS_MAX]` 才算奈秒候選；其餘（含 NULL、bool、字串、超大值）一律 anomaly，執行 apply 時停止，不轉換。
- `--apply` 流程：SQLite Backup API 建立備份 → 備份可開啟／`integrity_check=ok`／重要表筆數比對 → 單一 `BEGIN IMMEDIATE` transaction 只更新 `images.created_at` → 完整驗證（image_id 集合、`mtime_ns`、其他 images 欄位、`generation`、`user_meta`、表筆數、毫秒範圍、integrity）→ commit → 新連線再驗一次。
- 任一驗證失敗即 rollback，回報備份路徑；極端情況下（rollback 後仍與快照不符）從備份還原。
- 已全部是毫秒時直接回報「無需轉換」，不建立備份、不寫入；重複執行安全。
- 不修改 schema version、不掛入啟動流程。

## 8. 隔離 DB 測試結果

`devtools/history_created_at_test.py` 已新增，使用 `tempfile` 與獨立 SQLite DB，預期覆蓋：

1. rescan 新增圖片 `created_at` 為毫秒、`mtime_ns` 保留奈秒。
2. ingest 正常毫秒輸入；奈秒輸入正規化；異常輸入退回 `now_ms()`。
3. 混合毫秒／奈秒排序。
4. 混合單位跨頁 cursor（12 筆、每頁 3 筆）。
5. 多頁無重複、無遺漏。
6. 同標準化時間的 `image_id` tie-break。
7. API `at` 為毫秒（`list_images` 與 `get_image_detail`）。
8. migration dry-run 不修改 DB、不建備份。
9. migration 只轉換符合條件的奈秒資料。
10. migration 不二次轉換毫秒資料。
11. 異常資料停止且不寫入。
12. 驗證失敗時 rollback 且備份存在。
13. 備份可開啟、`integrity_check=ok`、表筆數一致。
14. `image_id`／`mtime_ns`／`generation`／`user_meta` 不變。
15. 正式 DB 路徑拒絕。

**執行結果：無（shell 故障）。** 以上為測試設計與覆蓋對照，不是通過證據。

## 9. 備份與 rollback 測試證據

程式層證據：`devtools/history_created_at_migrate.py::migrate()` 在寫入前呼叫 `H.backup_db()`（`SQLite Backup API`），並以 `verify_backup()` 驗證備份可唯讀開啟、`integrity_check == "ok"`、七個表筆數與 migration 前一致；失敗路徑呼叫 `conn.rollback()` 並把備份路徑放進回傳結果與 CLI 輸出。

測試案例 `test_rollback_on_verification_failure` 以 `mock.patch.object(M, "verify_after", return_value=["forced failure"])` 強迫驗證失敗，預期 DB 快照不變、備份檔存在、錯誤訊息含 rollback。

**實際執行證據：無（shell 故障）。**

## 10. 未執行測試及原因

| 項目 | 原因 |
|---|---|
| 修改前基準 `history_db_test.py`／`history_api_test.py` | shell 無法啟動 pwsh |
| `py_compile`／`node --check` | 同上 |
| 新增 `history_created_at_test.py` 全部案例 | 同上 |
| `git diff --check` | 同上 |
| `codegraph status` CLI | 同上 |
| 正式 DB migration（明確禁止） | 授權範圍外，未執行 |
| 正式服務重啟以載入新程式（明確禁止） | 授權範圍外，未執行 |

補充：修改後的新程式尚未被正式 7860 服務載入；即使程式碼正確，執行中的服務仍使用舊模組，需由使用者依正常流程重啟才會生效（本次未操作）。

## 11. 正式服務與正式 DB 是否受影響

- 正式 DB：**未讀取、未備份、未 migration、未寫入**。
- 正式服務（7860／8188／WD14）：未啟動、未停止、未重啟、未修改設定。
- 使用者圖片、輸出資料夾、模型、localStorage：未操作。
- Git：未 stage／commit／push／reset／restore／stash／checkout／clean。

## 12. 未解決問題、風險及需特別審查項目

1. **最高優先：所有測試與語法檢查未執行。** 請恢復 shell 後先跑基準與新增測試，再進行獨立審查。
2. CodeGraph 索引過期；本次以實際程式碼為準。審查時請勿以 MCP 回傳的行號判斷修改位置。
3. SQL CASE 運算式使既有 `idx_images_order` 失效；資料量小可接受，但若未來資料量大需重新評估 expression index。
4. 標準化 cursor 改為攜帶毫秒值；舊 cursor 在讀取時會被正規化，但若有外部呼叫端自行解讀 cursor 內容，需確認相容性（現有呼叫端只有前端直接回傳）。
5. Migration 工具對「2000-01-01 之前的毫秒值」視為 anomaly 並停止；正式 DB 的 186 筆落在 2026 年附近，不受影響，但若其他環境有更早資料需人工確認。
6. 異常值在 SQL 排序端原樣保留（確定性優先）；migration 工具會阻止異常資料進入正式 DB 的轉換流程。
7. 修改後的程式碼尚未經正式服務載入驗證；本次只改原始碼。

## 13. 完成後 Git 狀態與 `git diff --check`

- 本次沒有任何 Git 寫入操作。
- `git status --short` 與 `git diff --check`：**未能執行**（shell 故障）。
- 預期變動檔案（依實際寫入工具紀錄）：
  - 修改：`simple_ui/history_db.py`
  - 新增：`simple_ui/devtools/history_created_at_migrate.py`
  - 新增：`simple_ui/devtools/history_created_at_test.py`
  - 新增：`simple_ui/devtools/reports/history-created-at-unit-fix.md`（本報告；reports 不進版控）
- 既有修改、報告與未追蹤檔案均未覆蓋或刪除。

---

## 14. 審查後補正（2026-11-29，第二輪）

### 14.1 補正 A：測試 fixture 的單位與溢位

ChatGPT 審查指出 `devtools/history_created_at_test.py::Base.seed()` 有兩處問題：

1. `mt = created_at * H.NS_PER_MS` 在 `created_at` 已經是奈秒時又乘以 1,000,000，產生約 1e24 的「mtime_ns」，不是合理的 Unix epoch nanoseconds。
2. 異常測試用 `10 ** 30` 當 `created_at`，超過 SQLite INTEGER 上限（9.22e18），**建立測試資料時就会 OverflowError**，導致測不到想測的 migration 異常處理。

修正：

- 新增 `_mtime_ns_for(created_at)`：奈秒量級原樣保留、毫秒量級才乘 `NS_PER_MS`、異常值改用固定合理奈秒 `MS_A * NS_PER_MS`。
- `Base.seed()` 改呼叫 `_mtime_ns_for()`；`mtime_ns` 显式傳入時仍優先使用。
- 異常值改為 `ANOMALY_MS = 9_000_000_000_000_000_000`（大於 `NS_MAX`、但小於 SQLite int64 上限），保留「異常資料必須停止」的測試意圖，且 fixture 本身不再溢位。
- 所有原有測試案例意圖與數量保留，另新增一例（見 14.2）。

### 14.2 補正 B：commit 後驗證失敗的處理

ChatGPT 審查指出 `migrate()` 原本在 commit 後重新連線驗證失敗時，只把錯誤放進 `errors` 就回傳，**已提交的錯誤結果被保留**。

修正：

- 新增 `restore_from_backup(db_path, backup_path, before)`：
  - 呼叫 `H._restore_backup()`（先移除 WAL/SHM 再複製備份）。
  - 重新開啟 DB 並檢查 `integrity_check == "ok"`、七個重要表筆數與 migration 前快照一致、完整 `snapshot()` 與原始快照逐欄相同。
  - 回傳錯誤清單；空清單代表已安全還原。
- `migrate()` 的 commit 後區段改為：
  - 收集 `verify_after()` 與 `verify_backup()` 的錯誤。
  - 只要有錯，就把 `applied` 設回 `False`、`converted` 設回 `0`，並在**確認所有 DB 連線已關閉後**呼叫 `restore_from_backup()`。
  - 還原成功：回報「已從備份還原至 migration 前狀態」與備份位置。
  - 還原失敗：明確回報「資料狀態不確定，請勿使用此 DB」與備份位置。
- 新增隔離測試 `test_post_commit_verification_failure_restores_backup()`：以 `mock.patch.object(M, "verify_after", side_effect=...)` 讓**第 2 次**（commit 後）驗證失敗、第 1 次（transaction 內）正常通過；測試先關閉 setUp 的連線以避免 Windows 檔案鎖定，再確認 `applied=False`、備份檔存在、DB 快照回到 migration 前、`integrity_check=ok`、表筆數一致。

### 14.3 本輪驗收執行結果

**全部未執行。** shell 工具在本輪仍以相同錯誤失敗：

```
Command failed: <任意指令>: failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317) (os error -1073283067)
```

本輪再次嘗試 `python --version` 仍失敗；另以 Code Mode `search()` 以 `exec`／`run command`／`terminal`／`spawn process`／`python`／`node`／`evaluate code` 等多組關鍵字搜尋完整 tool catalog，唯一具 RCE 能力的 `playwright.browser_run_code_unsafe` 在上一輪已證實因瀏覽器未安裝而不可用。沒有可執行的替代管道。

因此以下驗收項目**沒有實際結果**（不是「通過」，也不是「失敗」）：

| 驗收項目 | 本輪結果 |
|---|---|
| `python devtools/history_db_test.py` | 未執行 |
| `python devtools/history_api_test.py` | 未執行 |
| `python devtools/history_created_at_test.py` | 未執行 |
| `python -m py_compile history_db.py devtools/history_created_at_migrate.py devtools/history_created_at_test.py` | 未執行 |
| `git diff --check` | 未執行 |

本輪修改只做了靜態逐行重讀，沒有以「測試案例存在」取代執行結果。

### 14.4 補正後的檔案變動

- 修改：`devtools/history_created_at_test.py`（fixture、`ANOMALY_MS`、新增 post-commit 還原測試）。
- 修改：`devtools/history_created_at_migrate.py`（新增 `restore_from_backup()`、改寫 commit 後驗證失敗流程）。
- 修改：本報告（新增第 14 節並更新狀態列）。
- `history_db.py` 本輪未再修改。

### 14.5 剩餘風險與需審查項目

1. **最高優先**：兩輪合計五項 shell 驗收全部未執行；請恢復 shell 後依序跑 `history_db_test.py`、`history_api_test.py`、`history_created_at_test.py`、`py_compile`、`git diff --check`。
2. 新增的 post-commit 還原測試依賴 Windows 檔案鎖行為：測試中已先關閉 `self.conn`；若在另一環境仍發生還原失敗，會回報「資料狀態不確定」與備份位置，屬安全失敗而非靜默通過。
3. `restore_from_backup()` 使用 `history_db._restore_backup()`（既有私有函式）；它會移除 `-wal`／`-shm` 後複製備份，呼叫前必須沒有其他連線指向該 DB——文件中已註明，migration 流程也已在關閉連線後才呼叫。
4. 正式 DB、正式服務、使用者資料、Git 寫入：本輪同樣完全未操作；未執行正式 migration。
