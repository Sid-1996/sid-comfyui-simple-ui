# History Library 正式啟用 S3 — 建立 SQLite DB 與首次備份結果

- 目標與範圍：在正式環境建立空白 History SQLite DB，並用 `history_db.backup_db()` 的 **SQLite Backup API** 建立首次備份與完整性驗證。**未進入 Gallery migration、未 retry、未 rescan、未加入／授權任何 History Root、未開啟 UI、未呼叫任何會寫入 History 的 API。**
- 結束狀態：後端 `server.py` **保持運行**（PID 16912），等待 ChatGPT 獨立審查；未開瀏覽器。

## 1. 必讀與前置核對

### 1.1 文件

| 文件 | 結果 |
|---|---|
| `C:\ComfyUI\AGENTS.md` | 已讀 |
| `C:\ComfyUI\simple_ui\AGENTS.md` | 已讀 |
| `devtools/LESSONS.md` | **找不到**：在 `C:\ComfyUI` 下以 `**/LESSONS.md` 搜尋無結果，因此無法讀取；其餘必讀文件已讀完後才繼續，並如實記錄於此 |
| `devtools/reports/history-library-activation-runbook.md`（含 R1/R2） | 已讀 |
| `devtools/reports/history-library-activation-s1-backup.md` | 已讀 |
| `server.py` | 已核對 `main()`（2876–2904 行）、`comfy_up()`、`_purge_loop()`、`Wd14Worker.__init__/_spawn()`、HISTORY_DB_PATH／BACKUP_DIR 讀取（114–119 行） |
| `history_db.py` | 已核對 `ensure_schema()`（212–278 行）、`backup_db()`（180–195 行）、`open_db()`、`_SCHEMA_SQL`、`SCHEMA_VERSION=1` |

`codegraph status`：47 files / 1,631 nodes / 7,201 edges，`Pending Changes: Added 4 / Modified 2`；依指示**未**執行 `codegraph sync`。

### 1.2 啟動前環境（重新查證）

| 項目 | 實際值 |
|---|---|
| Repo | `C:/ComfyUI/simple_ui` |
| Branch / HEAD | `main` / `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Ahead / Behind | `0 / 0` |
| Staged | 0 個檔案 |
| Git status | 9 個既有 modified、多筆既有 untracked 全數保留（含 S1/S2 報告、`history_db.py`） |
| 7860 / 8188 | 皆 0 個連線／監聽 |
| Python / pythonw 程序 | 0 個 |
| `%LOCALAPPDATA%\SidSimpleUI` | `logs/`、`wd14-tmp/`、`civitai_key.bin`(308B)、`output_dir.txt`(17B)；`history.sqlite3` 不存在、`history_backups` 不存在 |
| 環境覆寫 | `SIMPLE_UI_HISTORY_DB`、`SIMPLE_UI_HISTORY_BACKUP_DIR`：Process／User／Machine 三層皆未設定（空字串） |
| `output_dir.txt` | 17 bytes，內容 `D:\ComfyUI_output`（與正式 Root 一致） |
| S1 備份 | `D:\SidSimpleUI-Activation-Backup\20261128_162616\` 存在；`ui.gallery.raw.txt` 14,005 bytes / SHA-256 `e5f790de…af30`、`output_dir.txt` 17 bytes / SHA-256 `36888e2f…783d`，兩者與 manifest 相符；兩個不存在的 key 仍無值檔、gallery 筆數 6 |

無占用、無不明程序、無既有 DB、資料與 S1 一致 → 未觸發停止條件。

### 1.3 啟動安全性核對（原始碼）

- `main()` 只呼叫 `history_db.ensure_schema(HISTORY_DB_PATH, HISTORY_BACKUP_DIR)`，并在 `action == "migrated"` 時才印訊息；**沒有** migrate／retry／rescan／root 相關呼叫。
- `ensure_schema()` 在 DB 不存在時走 `action="created"`：BEGIN IMMEDIATE → 建表 → 寫入 `schema_meta(version=1)` → commit；只有 DB 已存在且版本異常才會 backup＋migrate。本任務啟動前 DB 不存在，且啟動後沒有「資料庫已升級」訊息、backup dir 原先為空 → 實際為 **created**。
- `comfy_up()` 只是 TCP port 探測（0.35s timeout），**不會**啟動 ComfyUI。
- `WD14 = Wd14Worker()` 僅建立物件（`proc=None`）；子行程只在 `_spawn()` 被呼叫時啟動，而 `_spawn()` 只由反推 API 路徑觸發。`WD14.stop()` 在 `finally` 只處理已存在的 proc。
- `_purge_loop()`／`purge_wd14_tmp()` 只清理符合專案命名格式的過期 WD14 暫存檔，不涉及輸出圖片、模型或正式設定。

## 2. 啟動與服務狀態

| 項目 | 實際值 |
|---|---|
| Python | `C:\Users\user\AppData\Local\Programs\Python\Python313\python.exe` |
| 啟動命令 | `"C:\Users\user\AppData\Local\Programs\Python\Python313\python.exe" "C:\ComfyUI\simple_ui\server.py"`（工作目錄 `C:\ComfyUI\simple_ui`） |
| 啟動方式 | 直接啟動 `server.py`；**未**使用 `ui_control.ps1 -Action start`（避免連帶啟動 ComfyUI） |
| PID | **16912** |
| ExecutablePath | `C:\Users\user\AppData\Local\Programs\Python\Python313\python.exe` |
| 監聽 | `127.0.0.1:7860`，State=`Listen`，OwningProcess=**16912**（與本次 PID 一致，無舊 server.py 干擾） |
| 8188 | 無監聽（ComfyUI 未啟動） |
| 啟動後程序 | 全機只有 1 個 python 行程（PID 16912）；**沒有 WD14 Worker、沒有 ComfyUI** |
| 日誌 | 重定向到 `%TEMP%\s3_server_stdout.log`／`s3_server_stderr.log`，兩檔皆 0 bytes（Python stdout 緩衝，未 flush）；`main()` 無錯誤輸出、無「歷史資料庫已升級」訊息。`%LOCALAPPDATA%\SidSimpleUI\logs` 內既有檔案未被本次寫入 |

## 3. DB 與首次備份

### 3.1 檔案

| 項目 | 完整路徑 | 大小 | SHA-256 |
|---|---|---|---|
| 正式 DB | `C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3` | 86,016 bytes | `eb281ddfbd417566ab85b4954f9bbb5e66906833c3c0e1c486b32e66a416ff25` |
| 首次備份 | `C:\Users\user\AppData\Local\SidSimpleUI\history_backups\history-initial-1795855530185.sqlite3` | 86,016 bytes | `6bd946bbd2bb8409232669487d81b409b439d3c6d161ed70a809b32ea6b7eaa3` |

> 兩檔 SHA-256 不同是正常現象：Backup API 寫入的是一致快照，且 journal mode／頁面配置可能不同；以 integrity／version／表格與筆數比對為驗收依據。

### 3.2 SQLite Backup API 執行證據

- 以系統 Python 3.13 執行：`sys.path.insert(0, r'C:\ComfyUI\simple_ui'); import history_db; history_db.backup_db(db, bdir, 'initial')`。
- `backup_db()` 內容（180–195 行）：`os.makedirs(backup_dir, exist_ok=True)` → `src = open_db(db_path)` → `dst = sqlite3.connect(dest)` → **`src.backup(dst)`** → 關閉連線 → 回傳 dest。**未使用 `shutil.copy`／檔案複製建立備份**。
- 備份目錄在建立前為空（`backup_dir_before: []`），建立後只有 `history-initial-1795855530185.sqlite3`（`backup_dir_after` 僅此一項）；沒有覆蓋任何既有檔案。

### 3.3 兩庫驗證（皆以只讀 URI 開啟）

| 檢查項 | 正式 DB | 備份 DB | 備份 DB（`immutable=1`） |
|---|---|---|---|
| `PRAGMA integrity_check` | `ok` | `ok` | `ok` |
| `schema_meta.version` | 1 | 1 | 1（與 `history_db.SCHEMA_VERSION` 一致） |
| 必要表格 | 7/7 | 7/7 | 7/7 |
| `images` / `generation` / `user_meta` / `pending_ingest` / `history_roots` | 全 0 | 全 0 | 全 0 |

表格清單（兩庫相同）：`app_state`、`generation`、`history_roots`、`images`、`pending_ingest`、`schema_meta`、`user_meta`。

獨立性補充：以 `file:...?mode=ro&immutable=1` 開啟備份（完全忽略 WAL/SHM）仍回 `integrity_check=ok` 且版次、表格、筆數全部正確 → **備份檔可獨立讀取，不依賴正式 DB 的 WAL/SHM**。驗證過程在備份目錄產生該備份自己的 `-wal`(0 bytes)／`-shm`(32,768 bytes) 附檔；正式 DB 目錄的 `history.sqlite3-wal` 亦為 0 bytes。未刪除或改動任何檔案。

## 4. 未執行項目與原因

| 項目 | 狀態 | 原因 |
|---|---|---|
| Gallery migration | 未執行 | 本階段只建立空白 DB 與備份；依指示不進入 S4 |
| Pending retry | 未執行 | 無 pending 資料，且屬後續階段 |
| Rescan | 未執行 | 需先確認 Root 與 ComfyUI 實際輸出，屬最後一步 |
| `/api/history/roots` | 未呼叫 | 該 GET 路由會建立 Root 候選；依指示避免 |
| `/api/history/migrate`／`retry`／`rescan` 及其他 History 寫入 API | 未呼叫 | 明確禁止 |
| 開啟 UI／瀏覽器 | 未執行 | 開頁會觸發 `historyBootstrap()` 自動 migration |
| ComfyUI／WD14 啟動或停止 | 未執行 | 明確禁止；目前亦無相關程序 |
| localStorage／Civitai Key／模型／圖片讀寫 | 未執行 | 明確禁止 |
| 程式碼／文件修改（本報告除外） | 未執行 | 明確禁止 |
| Git 寫入 | 未執行 | 明確禁止 |
| `codegraph sync` | 未執行 | 明確禁止 |

## 5. 結束時狀態與影響

- 服務：PID 16912（`server.py`，系統 Python 3.13）**仍運行**，監聽 `127.0.0.1:7860`；8188 無監聽；全機僅此一個 Python 程序。
- Git：Branch/HEAD/Remote/Ahead-Behind/Staged 與開始前相同；既有 modified/untracked 全數保留；**只新增本報告**，無任何 Git 寫入。
- S1 備份：重新比對 `ui.gallery.raw.txt` 與 `output_dir.txt` 的 SHA-256，與 manifest 完全一致（`unchanged: true`），未被修改。
- 正式服務／資料：ComfyUI、WD14、瀏覽器、localStorage、Civitai Key、`D:\ComfyUI_output` 與 `ui_assets` 均未受影響；既有 DB 不存在，本次建立的 DB 與備份皆為新檔案，未覆蓋任何既有檔案。

## 6. 尚存風險

1. `devtools/LESSONS.md` 不存在，無法吸收其中的經驗教訓；已如實記錄，未因此修改任何程式碼。
2. S3 階段未啟動 ComfyUI；實際輸出位置已由 S2 實機驗證為 `D:\ComfyUI_output`。
3. DB 與備份檔皆處於 WAL journal mode，目錄中有 0-byte `-wal` 與 `-shm` 附檔；`immutable=1` 驗證已證明備份主檔 self-contained，但搬移備份時建議整組一起保存或先確認 WAL 已 checkpoint。
4. `done` marker 無法區分完整／部分 migration，`skipped` 無內建補遷機制；後續核對需逐項比對 `migrated + pending + skipped == 6`（S1 備份的 gallery 筆數）。
5. CodeGraph pending changes 未 sync；新符號查詢以原始碼為準。
6. stdout/stderr 日誌檔為空（Python 緩衝），本次以程序 CommandLine、PID、port 持有者與 DB 實際狀態作為啟動證據。

> 本報告僅記錄 S3 結果，**不代表可進入 migration**；等待 ChatGPT 獨立審查後再決定下一步。
