# History 正式資料庫安全修復流程準備報告

日期：2026-11-29
任務性質：只準備工具與隔離測試，**不執行任何正式 DB 操作**

## 1. 任務目標與範圍

讓正式 DB（`C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3`，盤點確認 176 筆奈秒、10 筆毫秒、`anomaly=0`）的修復只需在完成獨立審查、取得一次明確操作授權後，由操作者執行兩條命令（先 dry-run、再 apply）即可。

本次只修改：

- `devtools/history_created_at_migrate.py`（新增正式 DB opt-in 與安全檢查）
- `devtools/history_production_migration_test.py`（新增，專屬隔離測試）

未修改：`history_db.py` 既有資料讀寫邏輯、UI、其他功能、任何既有報告。

## 2. 開始時 Repo／Branch／HEAD／Remote／Git 狀態

shell 工具仍故障（見第 4 節），以下由唯讀 `.git` 檔案直接取得：

- Repo：`C:\ComfyUI\simple_ui`（唯一專案 repo）。
- `.git/HEAD`：`ref: refs/heads/main`。
- `.git/refs/heads/main`：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`。
- `.git/config`：`origin` = `https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`branch.main` 追蹤 `origin/main`。
- 完整 `git status --short`、staged 狀態：**本次無法重新執行**。依同日較早唯讀盤點報告：存在既有 tracked modified 與 untracked 檔案／報告，未 stage；沒有執行清理或 Git 寫入。此為歷史快照，不假設仍是現況。

必讀檔案已讀：`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`（對話中亦重新注入）、`devtools/LESSONS.md`（**不存在**）、`devtools/history_created_at_migrate.py`、`history_db.py`、`devtools/reports/history-created-at-unit-fix.md`、`devtools/reports/history-created-at-production-db-readonly-inventory.md`。

`codegraph status` CLI：因 shell 故障無法執行。CodeGraph MCP 索引先前已發現過期（`list_images` 回傳行號與實際不符），本次一律以實際程式碼為準。

## 3. 與盤點報告的一致性檢查

盤點報告（同日）記載的正式 DB 路徑、schema 版本（1）、表筆數（images/generation/user_meta 各 186、history_roots 1、pending_ingest 9、app_state 1）、176 ns / 10 ms / 0 anomaly，與本次工具的分類常數（`H.MS_MIN/MS_MAX/NS_MIN/NS_MAX`）及 `EXPECTED_PRODUCTION_DB` 一致；本次同時以 `--db` 精確路徑比對，消除環境變數覆寫造成誤連的風險。

盤點報告指出原工具拒絕正式 DB（含 dry-run）；本次保留該預設拒絕，另加不可誤觸的 opt-in。盤點報告提到 `SIMPLE_UI_HISTORY_DB`／`SIMPLE_UI_HISTORY_BACKUP_DIR` 環境覆寫未驗證；本次工具完全不讀這兩個環境變數，改以命令列明確的路徑與備份目錄為準，因此不受該未知項影響。

盤點報告也指出服務未執行；本次工具**不會**嘗試停止或重啟服務，正式執行前必須由操作者自行確認服務已停止。

## 4. 測試基準與結果

**未能執行任何 shell 指令。** 錯誤原文（每次相同）：

```
Command failed: <任意指令>: failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317) (os error -1073283067)
```

已有替代管道結論（前兩輪已驗證）：automation shell action 同錯；Playwright `browser_run_code_unsafe` 因瀏覽器未安裝不可用；Code Mode tool catalog 沒有可直接呼叫的 shell／exec 工具。本輪再次搜尋 `exec`／`run command`／`terminal`／`spawn process`／`python`／`node`／`evaluate code` 等關鍵字，結果相同。

因此下列驗收命令**全部未執行，沒有實際結果**（不是通過、不是失敗）：

| 驗收命令 | 本輪結果 |
|---|---|
| `python devtools/history_db_test.py` | 未執行 |
| `python devtools/history_api_test.py` | 未執行 |
| `python devtools/history_created_at_test.py` | 未執行 |
| `python devtools/history_production_migration_test.py` | 未執行 |
| `python -m py_compile ...` | 未執行 |
| `git diff --check` | 未執行 |
| `codegraph status` CLI | 未執行 |

同日較早報告的 36/36、14/14 是修改前歷史快照，不可當作本次結果。本次只做靜態逐行重讀，沒有以「測試案例存在」取代執行結果。

## 5. 修改檔案與關鍵程式碼位置

### `devtools/history_created_at_migrate.py`

- `EXPECTED_PRODUCTION_DB`（約 55 行）：盤點確認的正式 DB 絕對路徑常數；測試可 patch 成隔離檔。
- `resolve_db_path()`（約 70–98 行）：單一路徑安全閘。
  - 必須絕對路徑、檔案必須存在。
  - `allow_production=True` 時，解析後路徑必須**精確等於** `EXPECTED_PRODUCTION_DB`，否則拒絕；因此不是通用繞過。
  - `allow_production=False` 時，正式 DB 與任何含 `SidSimpleUI` 的路徑都拒絕（保留原行為）。
- `assert_is_isolated_db()`（約 101 行）：向後相容的包裝，維持隔離 DB 既有安全限制。
- `verify_schema()`（約 138 行）：檢查 `schema_meta.version == H.SCHEMA_VERSION` 與七個主要表存在；同時用於 DB 與備份。
- `verify_backup()`（約 197 行）：重新開啟備份，檢查 integrity、schema、表筆數，**並比對完整資料快照**與 migration 前一致。
- `_production_backup_dir()`（約 218 行）：正式 DB 必須明確給絕對 `--backup-dir`，且不可在正式 DB 目錄或其子目錄、不可位於 `SidSimpleUI` 下。
- `_assert_writable()`（約 232 行）：正式寫入前以 `BEGIN IMMEDIATE` + 1 秒 busy timeout 探測寫入條件；鎖定或失敗即拒絕，不強制繼續。
- `inspect()`（約 154 行）：回傳 `production`、`schema_errors` 等新欄位；仍為唯讀。
- `migrate()`（約 318 行）：以 `allow_production` 取代舊 `strict_path`；正式 DB 寫入時建立唯一 tag 的備份（`prod-<uuid>`，不覆蓋既有備份）；其餘 backup／transaction／`verify_after`／commit 後驗證／`restore_from_backup()` 完全沿用前兩輪已撰寫的實作，未重寫。
- `main()`（約 371 行）：新增 `--allow-production` 並傳入 `migrate()`。

### `devtools/history_production_migration_test.py`（新增）

全部使用 `tempfile` + 隔離 SQLite；`setUp` 把 `M.EXPECTED_PRODUCTION_DB` patch 到 temp 內的模擬路徑，`tearDown` 還原。真實正式 DB 完全未被開啟。

## 6. 正式 DB opt-in 完整參數規則

| 意圖 | 必要參數 | 結果 |
|---|---|---|
| 隔離 DB 唯讀盤點 | `--db <絕對路徑>` | 原有行為，正式路徑仍拒絕 |
| 隔離 DB 寫入 | `--db <絕對路徑> --apply [--backup-dir ...]` | 原有行為 |
| 正式 DB 唯讀盤點 | `--db "C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3" --allow-production` | 只讀；不建備份、不寫入 |
| 正式 DB 寫入 | 上述再加 `--apply --backup-dir <正式DB目錄外的絕對路徑>` | 備份 → 驗證 → 單一 transaction → commit 後驗證 → 失敗自動還原 |

拒絕條件（皆給明確錯誤）：缺 `--db`／非絕對路徑／檔案不存在／`--allow-production` 搭配非精確正式路徑／正式路徑缺 opt-in／正式 DB 寫入缺 `--backup-dir` 或備份目錄在正式 DB 目錄內／schema 不符／integrity 不良／anomaly 非 0／寫入鎖定／備份驗證失敗／commit 後驗證失敗且還原失敗。注意：缺 `--apply` 時是唯讀 dry-run，不是錯誤。

`--allow-production` 單獨使用**仍只是 dry-run**；它不會讓任何非精確路徑取得正式 DB 權限。

## 7. 備份、transaction、驗證、rollback 實際流程

1. `inspect()` 以 `mode=ro` 取得快照、分組、integrity、schema 錯誤。
2. 拒絕：schema 錯誤／integrity 非 ok／anomaly 非 0。
3. 若無 ns 資料：直接回報「無需轉換」，不建備份、不寫入（重複執行安全）。
4. 正式 DB：先驗備份目錄位置，再以 `BEGIN IMMEDIATE` 探測可寫性；失敗即拒絕。
5. `H.backup_db()` 使用 **SQLite Backup API**（`src.backup(dst)`），檔名含毫秒時間戳與唯一 tag（正式為 `prod-<uuid>`），不覆蓋既有備份；檔名唯一。
6. `verify_backup()` 重新唯讀開啟備份：integrity、`schema_meta` 版本、七個表、表筆數與**完整快照**都必須與 migration 前一致；失敗就不開始 migration。
7. 單一 `BEGIN IMMEDIATE` transaction 只執行 `UPDATE images SET created_at = CAST(created_at / 1000000 AS INTEGER) WHERE image_id=?`，逐筆限定 ns 候選；`mtime_ns`、其他欄位、其他表完全不碰。
8. transaction 內先呼叫 `verify_after()`：integrity、表筆數、image_id 集合、所有非 `created_at` 欄位、`generation`／`user_meta` 完整快照、所有 `created_at` 皆為毫秒、轉換值符合預期。失敗即 rollback。
9. commit 後用新連線再驗一次並再驗備份；失敗時關閉所有連線，呼叫 `restore_from_backup()` 從已驗證備份還原，並重新確認 integrity、表筆數與原始快照；還原失敗回報「資料狀態不確定」與備份位置。

## 8. 新增隔離測試覆蓋

`devtools/history_production_migration_test.py` 預期覆蓋：

1. 無 `--allow-production` 時正式路徑被拒絕（dry-run 與 apply 皆然）。
2. `--allow-production` 但沒有 `--db`：argparse 回 `SystemExit(2)`。
3. opt-in 搭配非精確路徑（一般 DB、同目錄其他 DB）皆拒絕。
4. 正式 DB dry-run 不改 DB bytes 與資料快照、不建備份。
5. 正式 DB `--apply` 缺 opt-in 被拒絕。
6. 備份目錄缺漏或位於正式 DB 目錄／SidSimpleUI 下被拒絕。
7. 寫入鎖定探測失敗時拒絕且連備份都不建立。
8. 備份驗證失敗時不開始 migration、DB 快照不變。
9. 正常 migration 只改 `created_at`（其餘欄位與表逐欄比對）。
10. commit 後驗證失敗自動從備份還原，回到原快照。
11. WAL 模式下備份與快照驗證正確。
12. anomaly 資料拒絕 migration。
13. 重複執行安全，第二次不再次轉換。
14. 隔離 DB 原有 dry-run／apply 行為由 `history_created_at_test.py` 既有案例覆蓋，未退化。

**執行結果：無（shell 故障）。**

## 9. 正式 DB 是否完全未被存取

**是，完全未存取。**

- 本任務沒有連線、讀取、备份、dry-run、migration 或修改正式 DB。
- 新增測試以 patch `EXPECTED_PRODUCTION_DB` 的方式指向 temp 檔案，所有讀寫都在隔離 SQLite 檔進行；未使用真實正式路徑。
- 未建立正式 DB 備份；未啟動、停止或重啟任何服務；未操作使用者圖片／模型／設定／localStorage；未 GPU 生圖；未做任何 Git 寫入。

## 10. 正式 DB 修復命令（請在完成獨立審查與明確授權後，由操作者執行）

> **危險：第二條是正式資料寫入命令。本任務絕對沒有執行，也不應在審查前執行。**
> 執行前請操作者自行確認：Simple UI／ComfyUI服務已停止、DB 絕對路徑無環境變數覆寫、備份目錄存在於正式 DB 目錄之外。

### 步驟 1：唯讀盤點（不寫入，可先確認 176/10/0）

在 PowerShell 執行：

```powershell
cd C:\ComfyUI\simple_ui
python devtools/history_created_at_migrate.py --db "C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3" --allow-production
```

預期輸出：總筆數 186、毫秒 10、奈秒 176、異常 0、預計轉換 176、`integrity_check: ok`、可安全執行：是、`已寫入：否`。

### 步驟 2：正式寫入（不可在本任務執行）

```powershell
cd C:\ComfyUI\simple_ui
python devtools/history_created_at_migrate.py --db "C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3" --allow-production --apply --backup-dir "C:\Users\user\AppData\Local\SidSimpleUI_migration_backups"
```

- `--backup-dir` 必須是**正式 DB 目錄之外**的絕對路徑；上例使用 `SidSimpleUI_migration_backups`（不在 `SidSimpleUI` 內），也可改用其他由操作者指定的外部目錄。
- 成功輸出應含 `已寫入：是；轉換筆數：176` 與備份檔完整路徑。
- 任何 `錯誤：` 行都代表未成功；若出現「資料狀態不確定，請勿使用此 DB」，保留輸出的備份位置並停止使用該 DB，交由人工處理。

### 步驟 3（選用，寫入後再次確認）

```powershell
cd C:\ComfyUI\simple_ui
python devtools/history_created_at_migrate.py --db "C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3" --allow-production
```

預期：奈秒 0、毫秒 186、預計轉換 0。

## 11. 未執行項目與剩餘風險

1. **所有測試與 `py_compile`、`git diff --check` 未執行**（shell 故障）；本報告不提供任何通過數字。請恢復 shell 後先跑第 4 節表格中的命令，再進行正式授權。
2. 正式 DB 的 186 筆分布來自同日盤點快照；正式執行前必須先跑步驟 1 重新盤點，若數字不符即停止。
3. 正式服務是否帶有 `SIMPLE_UI_HISTORY_DB` 覆寫仍屬盤點報告的未驗證項；本工具以命令列精確路徑為準，但操作者仍須確認服務已停止且沒有其他程序持有 DB。
4. `--backup-dir` 由工具檢查「不在正式 DB 目錄／SidSimpleUI 下」，但仍需操作者確認該目錄有足夠空間與寫入權限。
5. 正式寫入後，執行中的舊版 7860 服務需依正常流程重新啟動才會載入修正後的 `history_db.py`；本任務未操作服務。
6. 工具不會自動停止／重啟服務，也不會自動確認外部程序是否持有 DB；寫入鎖定探測只能降低風險，不能取代操作者確認。
7. Git：本任務無 stage／commit／push／reset／restore／stash／checkout／clean；`git status`／`git diff --check` 因 shell 故障未能執行。

---

## 12. 補正紀錄：快照涵蓋全部七張表

### 12.1 問題

Original `snapshot()` 只逐列保存 `images`／`generation`／`user_meta`，其餘 `history_roots`／`pending_ingest`／`app_state`／`schema_meta` 只比較筆數。這不足以證明「只允許 `images.created_at` 改變」，因為其他表的欄位值被改動但列數不變時不會被發現。

### 12.2 修改

- `devtools/history_created_at_migrate.py`
  - 新增 `SNAPSHOT_KEYS`：七張表各自的逐列索引欄位（`version`／`root_id`／`image_id`／`image_id`／`image_id`／`generation_id`／`key`）。
  - `snapshot()` 新增 `data["tables"]`：七張表各自 `{主鍵值: 整列 dict}` 的完整逐列資料；`counts` 改為由實際列數計算。既有 `data["images"]`／`["generation"]`／`["user_meta"]` 改為指向同一個 dict 的別名，結構與呼叫端行為不變。
  - `verify_backup()` 明確比對 `snap["tables"] != before["tables"]`，錯誤訊息為「備份七張表完整資料快照與 migration 前不一致」。
  - `verify_after()` 改為：非 `images` 的六張表逐列完全相同；`images` 的 `image_id` 集合不變、除 `created_at` 外所有欄位（含 `mtime_ns`）逐列相同、`created_at` 只做預期毫秒轉換並落在毫秒範圍。
  - `restore_from_backup()` 還原後新增 `snap["tables"]` 與原始快照的明確比對。
  - 未修改 `history_db.py`、UI 或其他功能。
- `devtools/history_production_migration_test.py`
  - `setUp` 增加 `H.set_app_state(conn, "snapshot-marker", {"v": 1})`，讓 `app_state` 有可改動的列。
  - 新增 `test_full_snapshot_detects_changes_in_other_tables()`：只 UPDATE `history_roots.display_name` 與 `app_state.value`（列數不變），驗證 `verify_backup()` 與 `verify_after()` 都能辨識完整快照差異。
  - 新增 `test_full_snapshot_allows_only_created_at_change()`：正常 migration 後，六張非 images 表逐列相同，`images` 僅 `created_at` 改變。

### 12.3 實際測試結果

**shell 仍故障，本補正的所有驗收命令皆未執行。** 錯誤原文：

```
Command failed: <任意指令>: failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317) (os error -1073283067)
```

未執行項目：`history_db_test.py`、`history_api_test.py`、`history_created_at_test.py`、`history_production_migration_test.py`、`py_compile`、`git diff --check`、`codegraph status`。本報告不提供任何通過數字；新增測試案例存在不代表已通過。

### 12.4 本補正的安全狀態

- 未連接、未 dry-run、未備份、未 migration 正式 DB。
- 未操作正式服務、使用者資料或 Git；未覆蓋既有報告（僅在本報告末尾新增章節）。
- 正式修復命令（第 10 節）內容不變，仍須等獨立審查與明確授權後由操作者執行。

## 13. ChatGPT 獨立驗收紀錄（2026-11-29）

### 13.1 連線與實際測試

Remote Desktop Commander 設備 DESKTOP-ADPHHAP：Online。Agent 回報 PowerShell 啟動失敗後，改用 cmd.exe 從 Repo 根目錄實際執行：

| 命令 | 實際結果 |
|---|---:|
| python devtools\history_db_test.py | 36/36 通過 |
| python devtools\history_api_test.py | 14/14 通過 |
| python devtools\history_created_at_test.py | 16/16 通過 |
| python devtools\history_production_migration_test.py | 15/15 通過 |
| 合計 | **81/81 通過** |
| python -m py_compile devtools\history_created_at_migrate.py devtools\history_production_migration_test.py | 通過（命令鏈成功執行至後續 Git 檢查） |
| git diff --check | 通過；僅既有 LF/CRLF 提醒 |

### 13.2 獨立程式碼審查

- 直接讀取 migration 工具、專屬測試、readiness 報告及 history_db.py 實際 DDL。
- 七張表的快照索引欄位均與實際 schema 主鍵一致：schema_meta.version、history_roots.root_id、images.image_id、generation.image_id、user_meta.image_id、pending_ingest.generation_id、app_state.key。
- snapshot() 將七張表完整逐列資料保存於 tables；verify_backup()、verify_after()、restore_from_backup() 均以完整快照執行驗證。
- verify_after() 對非 images 六張表要求完全相同；images 僅允許指定列的 created_at 按預期轉換，並檢查 image_id 集合及其餘欄位（含 mtime_ns）。
- 新增測試涵蓋 history_roots 與 app_state 欄位值改變但筆數不變的情境，以及正常 migration 僅改變 created_at；上述測試實際通過。
- 審查未發現阻擋本次補正的問題。

### 13.3 Git 與正式資料安全

重新確認：
- Repo：C:\ComfyUI\simple_ui
- Branch：main
- HEAD：b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b
- Remote：origin → https://github.com/Sid-1996/sid-comfyui-simple-ui.git
- git status --short：存在多項既有 modified 與 untracked 檔案；本任務兩個程式檔及 readiness 報告為 untracked；未 stage。
- git diff --check 通過，但 Git 不會將 untracked 檔案納入一般 diff 檢查；因此此結果不代表 untracked 檔案受該命令檢查。
- 未執行任何 Git 寫入。
- 正式 DB 未連線、未 dry-run、未備份、未 migration；未操作正式服務或使用者資料。

### 13.4 獨立驗收結論

**七張表完整快照補正通過，可進入正式 DB 修復授權階段。**

本次驗收僅使用隔離測試資料；正式 DB 修復仍須另取得使用者明確授權，並於操作前重新確認服務狀態及正式 DB 現況。

## 14. 正式 DB Migration 與寫入後驗收（2026-11-29）

### 14.1 Shell 與服務前置確認

- Remote Desktop Commander：Online。
- Agent／Remote shell 直接指定 `pwsh.exe` 時回報 PATH 找不到；確認 PowerShell 7.7.0 已安裝，WindowsApps 執行別名可由 Windows PowerShell 5.1 呼叫。
- 本次以 Windows PowerShell 5.1 啟動 PowerShell 7.7.0 子程序，正式 dry-run、apply 及後續獨立驗證均透過該 pwsh 子程序執行成功；未安裝套件或修改系統設定。
- 寫入前檢查 7860、8188 均無 LISTEN socket；未發現 Python／ComfyUI 程序。故無需停止服務。
- 正式 DB 路徑確認：`C:\\Users\\user\\AppData\\Local\\SidSimpleUI\\history.sqlite3`。
- 備份目錄原先不存在；C: 可用空間約 298 GB，正式 DB 約 995,328 bytes。

### 14.2 正式唯讀 dry-run

實際執行：
`python devtools/history_created_at_migrate.py --db "C:\\Users\\user\\AppData\\Local\\SidSimpleUI\\history.sqlite3" --allow-production`

結果：
- 總筆數：186
- 毫秒：10
- 奈秒候選：176
- anomaly：0
- 預計轉換：176
- integrity_check：ok
- 可安全執行：是
- 已寫入：否

與先前盤點相符，未觸發停止條件。

### 14.3 正式 Migration

實際執行：
`python devtools/history_created_at_migrate.py --db "C:\\Users\\user\\AppData\\Local\\SidSimpleUI\\history.sqlite3" --allow-production --apply --backup-dir "C:\\Users\\user\\AppData\\Local\\SidSimpleUI_migration_backups"`

結果：
- 程序退出碼：0
- 已寫入：是
- 轉換筆數：176
- 程式內部備份驗證、transaction 後驗證及備份完整性驗證均未回報錯誤。
- 備份檔：`C:\\Users\\user\\AppData\\Local\\SidSimpleUI_migration_backups\\history-prod-1aeb7b56a5a8-1795924184383.sqlite3`

### 14.4 ChatGPT 獨立寫入後驗證

另以臨時唯讀驗證腳本，從備份取得 migration 前完整快照，直接呼叫工具的 `verify_after()` 與 `verify_backup()`，並重新檢查正式 DB 與備份：

| 項目 | 備份（migration 前） | 正式 DB（migration 後） |
|---|---:|---:|
| integrity_check | ok | ok |
| schema errors | 0 | 0 |
| images | 186 | 186 |
| generation | 186 | 186 |
| user_meta | 186 | 186 |
| history_roots | 1 | 1 |
| pending_ingest | 9 | 9 |
| app_state | 1 | 1 |
| schema_meta | 1 | 1 |
| created_at 毫秒 | 10 | 186 |
| created_at 奈秒 | 176 | 0 |
| anomaly | 0 | 0 |

- 備份快照涵蓋七張表完整逐列資料。
- `verify_after`：空錯誤清單；非 images 六張表完全相同，images 僅 176 筆指定 `created_at` 轉換，其他欄位（含 `mtime_ns`）不變。
- `verify_backup`：空錯誤清單。
- 預期轉換數：176；實際轉換數：176。
- 獨立驗證輸出：`POST_MIGRATION_FULL_VERIFICATION=PASS`。
- 備份檔與正式 DB 大小均為 995,328 bytes。

### 14.5 收尾狀態

- 臨時驗證腳本已刪除，確認不存在。
- 7860／8188 仍無監聽程序；沒有啟動任何服務。
- Git branch、HEAD 未變；沒有 staged changes，也沒有任何 Git 寫入。
- 使用者原有 modified／untracked 檔案全部保留。
- 正式 DB 修復完成；未操作圖片或其他使用者資料。

### 14.6 結論

**正式 DB 的 176 筆奈秒 created_at 已全部轉為毫秒；186 筆均為毫秒、anomaly 0、七張表完整快照驗證通過、備份驗證通過。**

正式服務保持停止狀態，依使用者授權不自動啟動。
