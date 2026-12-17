# History DB 正式資料庫唯讀盤點

日期：2026-11-29

## 1. 任務範圍

本次只進行 Repo／Git／服務狀態確認與正式 SQLite DB 唯讀盤點。未建立備份、未執行 migration、未修改正式 DB、未操作圖片或其他使用者資料、未啟停服務、未執行生圖、未進行任何 Git 寫入。

## 2. Repo 與設備狀態

- 設備：DESKTOP-ADPHHAP，盤點時 Online。
- Repo：`C:\ComfyUI\simple_ui`
- Branch：`main`
- HEAD：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- Git status：存在既有 tracked modified 與 untracked 檔案／報告；未 stage。完整狀態於盤點當時由 `git status --short` 取得，沒有執行清理或 Git 寫入。
- CodeGraph：51 files、1,941 nodes、8,324 edges；Pending Changes Added 4、Modified 5。未執行 sync。
- 7860／8188 未見監聽結果；Windows tasklist 未找到 python.exe。服務狀態只代表盤點當下。

## 3. 正式 DB 定位

由 `server.py` 的 `_user_data_dir()`、`DATA_DIR`、`HISTORY_DB_PATH` 確認預設正式 DB 路徑：

`C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3`

實際檔案存在，大小 995,328 bytes。目錄同時存在 `history.sqlite3-wal`（0 bytes）與 `history.sqlite3-shm`（32,768 bytes），journal mode 為 WAL。

資料庫路徑符合 server.py 預設 `LOCALAPPDATA\SidSimpleUI\history.sqlite3`。但因正式服務未執行，無法檢查正在執行的服務程序是否帶有 `SIMPLE_UI_HISTORY_DB` 或 `SIMPLE_UI_HISTORY_BACKUP_DIR` 覆寫環境變數；Repo 的 ui_control.ps1／bat／cmd 搜尋未發現這兩個覆寫變數的設定，只有 server.py 讀取它們。正式服務啟動時的環境覆寫仍屬未驗證事項。

## 4. 唯讀 DB 檢查結果

使用 SQLite URI `mode=ro` 連線；只執行 PRAGMA／SELECT，未呼叫任何寫入 API。

- `PRAGMA integrity_check`：`ok`
- `PRAGMA journal_mode`：`wal`
- `schema_meta`：版本 1
- 各表筆數：

| Table | Rows |
|---|---:|
| images | 186 |
| generation | 186 |
| user_meta | 186 |
| history_roots | 1 |
| pending_ingest | 9 |
| schema_meta | 1 |
| app_state | 1 |

### images.created_at 單位分布

依 `history_db.py` 的 MS／NS 範圍常數分類：

| 分類 | 筆數 | 原始最小值 | 原始最大值 |
|---|---:|---:|---:|
| 毫秒 ms | 10 | 1795719976497 | 1795885369405 |
| 奈秒 ns | 176 | 1795004047145702600 | 1795719975833198000 |
| anomaly | 0 | — | — |

- 186 筆 images 的 status 全部為 `ok`。
- 176 筆奈秒記錄的 `mtime_ns` 與原始 `created_at` 相同，符合 rescan 將 mtime_ns 直接寫入 created_at 的舊行為。
- 以奈秒除以 1,000,000 做唯讀排序模擬後，最新 8 筆均來自原本奈秒組；原始排序卻把奈秒組全部排在毫秒組之前。
- Root：`D:\ComfyUI_output`，authorized=1、readable=1、status=active，關聯 186 筆圖片。
- pending_ingest：9 筆，均為 status=`indexed`、reason=`root_unknown`；本輪未修改或重試。

## 5. 備份目錄與 migration 工具

正式備份目錄存在：`C:\Users\user\AppData\Local\SidSimpleUI\history_backups`。目前可見一組既有備份 `history-initial-1795855530185.sqlite3`（86,016 bytes），以及其 WAL／SHM 檔案。這只是檔案存在性檢查，未驗證該備份可還原或與目前 DB 一致；不得視為本次 migration 的有效備份。

目前 `devtools/history_created_at_migrate.py` 的 `inspect()` 預設會呼叫 `assert_is_isolated_db()`；該安全閘會拒絕 `SidSimpleUI` 正式資料目錄。因此 CLI 即使不帶 `--apply` 的 dry-run 也不能直接盤點正式 DB。這是刻意的安全限制，不應為了正式盤點而移除。正式 DB 的本次統計是透過獨立 SQLite 唯讀查詢取得。

## 6. 結論與風險

1. 正式 DB 確認仍有 176 筆奈秒與 10 筆毫秒混用，且沒有 anomaly；本次觀察到的資料分布與修正前調查一致。
2. 正式 DB 完整性檢查通過，表筆數及 Root 關聯完整；沒有發現本次唯讀盤點造成資料變更的跡象。
3. 依現有分類規則，176 筆奈秒值可轉為毫秒；但這只是資料盤點結果，不構成正式寫入授權。
4. migration 工具目前拒絕正式 DB 路徑，正式修復不能直接呼叫該工具的 `--apply`；需先另行設計明確受控的正式操作流程，或由產品負責人批准針對正式 DB 的專用操作方式。
5. 正式服務未執行，故服務啟動時是否存在 DB 路徑環境覆寫仍未驗證。
6. 目前不建議直接 migration，直到正式操作前重新確認服務狀態、DB 絕對路徑、備份策略及備份驗證方式。

## 7. 未執行事項

- 未建立新備份或驗證既有備份可還原。
- 未執行 migration／DB 寫入。
- 未啟動或停止 Simple UI／ComfyUI。
- 未執行 UI／瀏覽器驗收或 GPU 生圖。
- 未執行 Git stage／commit／push／其他寫入。
