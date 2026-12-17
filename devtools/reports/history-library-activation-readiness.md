# History Library 正式環境啟用準備調查（唯讀）

- 任務性質：**唯讀調查**。未啟用、未遷移、未修正程式碼、未建立 DB、未呼叫正式 API、未讀寫 localStorage、未讀取圖片內容。
- 標記：`[已驗證]`＝本次直接查證；`[推論]`＝依程式碼推導；`[未確認]`＝需實機／使用者提供；`[需決策]`＝需產品負責人決定。

## 1. 目標與範圍

評估 Sid-simple-ui 歷史圖片資料庫正式啟用前的準備狀態，回答七個問題：正式輸出 root 能否證明、該目錄內容、第一次啟動/root 確認/rescan/gallery 遷移實際流程、備份與復原能力、需決策事項、最小風險逐步方案、風險。本報告不構成授權，也不執行方案。

## 2. 開始前狀態（重新查詢，未沿用舊回報）

| 項目 | `[已驗證]` 值 |
|---|---|
| Repo | `C:/ComfyUI/simple_ui`（唯一本專案 repo；未碰上游 `.git`） |
| Branch / HEAD | `main` / `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Ahead / Behind | `0 / 0`；Staged 空 |
| `git status --short` | modified：`AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`index.html`、`server.py`；untracked：`history_db.py`、三支 devtools 測試、既有 history/documentation 報告、兩個 A/B 目錄、`history-library-p0-implementation.md` |
| `git diff --check` | exit 0（僅既有 LF→CRLF 警告） |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges；`Pending Changes: Added 4 / Modified 2`；依指示**未 sync** |
| 連接埠 | 7860、8188、7861、18188、18189、9788、9789、9790 全部 free |
| Python 程序 | 無 `python.exe` / `pythonw.exe` 進程（無正式 ComfyUI／Simple UI／WD14 需要考量） |
| `%LOCALAPPDATA%\SidSimpleUI` | 僅 `logs/`、`wd14-tmp/`、`civitai_key.bin`、`output_dir.txt`；**無任何 `history*` 檔案或目錄** |
| 環境變數 | `SIMPLE_UI_HISTORY_DB`、`SIMPLE_UI_HISTORY_BACKUP_DIR`、`COMFY_OUTPUT_DIR`、`COMFY_URL` 皆未設定 |
| 預設 DB / backup 路徑 | `%LOCALAPPDATA%\SidSimpleUI\history.sqlite3` / `...\history_backups`（目前不存在） |

必讀文件全部讀取（AGENTS×2、devtools/README、slim design、P0 實作報告、history_db.py、server.py、app.js、ui_control.ps1、start_comfyui.bat）。文件與程式碼未發現影響本調查的實質差異；以程式碼為準。

## 3. 正式輸出 root 證據與資料夾 metadata

### 3.1 root 證據（三項獨立來源一致）

| 來源 | 證據 `[已驗證]` |
|---|---|
| `start_comfyui.bat` 第 3 行 | `python.exe -s ComfyUI\main.py --windows-standalone-build --output-directory D:\ComfyUI_output` |
| `ui_control.ps1` 第 416 行 | `$comfyArgs = @('-s','ComfyUI\main.py','--windows-standalone-build','--output-directory','D:\ComfyUI_output')` |
| Simple UI 保存設定 | `%LOCALAPPDATA%\SidSimpleUI\output_dir.txt` 內容為 `D:\ComfyUI_output`；`server.py:535-548` 在 `COMFY_OUTPUT_DIR` 未設定時讀取此檔 |

`D:\ComfyUI_output` 存在、`os.path.realpath` 仍為 `D:\ComfyUI_output`、`os.access(R_OK)`=True、`os.access(W_OK)`=True（只做權限檢查，未建立測試檔）。

**結論**：設定層面有「啟動參數 + 控制台啟動參數 + Simple UI 保存值」三項證據一致指向 `D:\ComfyUI_output`，可 strong 認定為預期正式 root。但 `[需決策]` 依架構契約 B，外部 ComfyUI 的實際執行期 root 仍必須由使用者在 UI 按「確認為來源」；目前無 ComfyUI 行程可查實際 argv，故**不能宣稱已由執行期證明**。

`C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\output` 只有 0-byte `_output_images_will_be_put_here`，属預設 placeholder，**不得當作正式 root** `[已驗證]`。

### 3.2 資料夾 metadata（只讀名稱／大小／時間，未開啟圖片內容）

| 項目 | `[已驗證]` 值 |
|---|---|
| 檔案總數 | 182（全部 `.png`） |
| 根層級圖片 | 165 |
| 子資料夾數量 | 1：`ui_assets` |
| `ui_assets` 內圖片 | 17 |
| 非圖片檔案 | 0 |
| 總大小 | 220,703,923 bytes（約 210.5 MiB） |
| 時間範圍 | 2026-11-18 20:14 ～ 2026-11-27 03:11 |
| 根層檔名型態 | `ui_00005_.png` 等舊 counter 格式；`ui_<uuid>_00001_.png` 等新 fileTag 格式（與 Simple UI 兩種生成時期一致，屬推論） |
| `ui_assets` 檔名 | `mascot-idle/happy/sorry/think`、`stage-empty/loading`、`cat-common/person/hair/face/clothes/accessory/pose/camera/scene/style`、`bg-pattern`（共 17，皆為介面素材用途，與 `gen_assets.py` 的 `ui_assets/` prefix 一致） |

### 3.3 rescan 覆蓋範圍與混合用途風險

`[已驗證]` `history_db.rescan()` 以 `_iter_root_files()` 完整遞迴 `os.walk`，對每個副檔名在 `ALLOWED_EXT`（png/jpg/jpeg/webp/gif）的檔案建立索引；沒有「只索引 Simple UI 生成圖」的過濾，也沒有排除資料夾清單。因此在確認 `D:\ComfyUI_output` 後執行 rescan，會把 182 張全部納入，包含 `ui_assets/` 下 17 張**介面素材**（非使用者生成歷史）`[推論→需決策]`。

`[需決策]` 是否接受這 17 張被列為歷史圖片；若要排除，現有設計沒有排除機制，需由產品負責人決定是「接受索引」還是另行處理（本任務不得改程式或移動使用者檔案）。

## 4. 第一次啟動、root 確認、rescan 流程（程式碼依據）

| 問題 | 答案與依據 |
|---|---|
| 1. 啟動 Simple UI 是否立即建立正式 SQLite DB？ | `[已驗證]` 是。`server.py::main()` 在啟動時呼叫 `history_db.ensure_schema(HISTORY_DB_PATH, HISTORY_BACKUP_DIR)`（2884 行）；`HISTORY_DB_PATH` 預設 `%LOCALAPPDATA%\SidSimpleUI\history.sqlite3`。初始化例外只印到 stderr，服務仍 continued（基本生圖不受影響）。 |
| 2. DB 建立前是否有自動備份？ | `[已驗證]` 新 DB（檔案不存在）走 `action="created"`，`backup=None`；`backup_db()` 只在「既有 DB 且版本 < SCHEMA_VERSION」的 migration 路徑被呼叫（248-249 行）。首次建立沒有可備份的舊資料，也不建立 backup 檔。 |
| 3. 候選 root 是否會自動授權？ | `[已驗證]` 不會。`_history_candidates()` 呼叫 `add_root()`，其 SQL 寫入 `authorized=0, confirmed_at=NULL`（`history_db.py:370-378`）。前端 `loadHistoryRoots()` 僅 GET `/api/history/roots` 後渲染。 |
| 4. 使用者確認 root 前是否會掃描圖片？ | `[已驗證]` 不會。Bootstrap 只呼叫 status/roots/migrate/list；`rescan()` 只由 POST `/api/history/rescan`（UI「重新整理歷史」）觸發。`migrate_legacy()` 在沒有 confirmed root 時只寫 `pending_ingest(reason='root_unknown')`，不建圖片索引。 |
| 5. 確認 root 後是否需要手動 rescan？ | `[已驗證]` 是。`confirmHistoryRoot()` 只做 `/roots/confirm` + `refreshHistoryStatus()` + `retryHistoryPending()`，**沒有呼叫 rescan**。既有 182 張圖要手動按「重新整理歷史」才會進索引。 |
| 6. rescan 是否遞迴索引整個 root？ | `[已驗證]` 是，含子資料夾（`ui_assets`）。`os.walk(followlinks=False)` + 對每個目錄 realpath/commonpath 過濾，逃逸的 symlink/junction 不 descend、不索引。 |
| 7. walk error／不能讀／重複檔案如何處理？ | `[已驗證]` `onerror=_raise_walk_error` 讓子目錄列舉錯誤向外拋；該 root 本輪 `skipped += 1` 並跳過，**不索引部分結果、不執行 missing 判斷**，其他 root 照常。單檔路徑不安全或非檔案 → `skipped += 1`。相同 `location_key` → 更新 size/mtime、把 missing/offline 復原為 ok，不新增列，`user_meta` 不動。PNG 解析失敗不中斷批次。 |
| 8. rescan 是否可能把其他用途圖片納入？ | `[已驗證]` 會，見 3.3 的 `ui_assets` 17 張。 |
| 9. 是否可安全中止與重新執行？ | `[已驗證]` 沒有背景掃描／queue；rescan 是同步 HTTP 請求，關閉頁面或停止服務即可中止；重跑幂等（UNIQUE + 沿用 image_id）。`[推論]` 182 張同步掃描會讓該請求阻塞一段時間，需在使用者空閒時執行。 |

補充 `[已驗證]` 來源：`server.py::main()` 2881-2888、`_history_candidates()` 1848-1872、`_history_route_get/post()` 1874-1999、`history_db.py::add_root/confirm_root/rescan`。

## 5. 舊 `ui.gallery` migration 流程

| 問題 | 答案與依據 |
|---|---|
| 1. 首次開頁是否自動送入遷移？ | `[已驗證]` 是。`app.js::init()` 呼叫 `historyBootstrap()`（4697 行）；若 DB marker 非 `done` 且 `S.gallery.length > 0`，POST `/api/history/migrate`（1371-1373 行）。 |
| 2. 未確認 root 時舊資料如何保存？ | `[已驗證]` `migrate_legacy()` 對每筆找不到的位置寫 `pending_ingest`，`generation_id='legacy:'+legacy_fingerprint`、`reason='root_unknown'`（1380-1389 行）；payload 保留原 prompt/neg/sel/loras，exist 實體圖才建 images 列。 |
| 3. marker 何時寫入？失敗能否重試？ | `[已驗證]` 後端在 `/api/history/migrate` 成功回應前寫 `app_state.history_migration=done` 並 commit（1981-1984 行）；前端另寫 `ui.historyMigration`。例外不寫 marker，下次開頁可重跑（幂等靠 legacy_fingerprint）。 |
| 4. `ui.gallery` 是否會被刪除或覆蓋？ | `[已驗證]` 不會。遷移只讀取 `S.gallery`；generate/sync/delete 仍照原邏輯 `saveJSON("ui.gallery", ...)`。`[未確認]` 實際瀏覽器內的筆數與內容（本任務禁止讀取 localStorage）。 |
| 5. `loras` 缺失 vs `[]` 語意 | `[已驗證]` `_payload_values()` 以 presence 旗標保留：缺欄位 `loras_present=0`，空陣列 `1` 且值 `[]`。 |
| 6. 找不到實體圖片時？ | `[已驗證]` `_candidate_location()` 回 `missing`/`ambiguous` → 寫 `pending_ingest`，不建立 missing 狀態的 images 列；待 root 確認後由 retry 處理。不是直接丟棄。 |
| 7. 如何避免重複遷移？ | `[已驗證]` `generation.legacy_fingerprint` UNIQUE；重跑時既有 fingerprint 直接 `skipped`（1354-1358 行），marker 也阻斷前端重送。 |
| 8. localStorage 被清除後舊 Gallery 是否還有副本？ | `[已驗證]` **沒有**。程式中沒有任何將 `ui.gallery` 備份到伺服器或 DB 的機制（DB 只在遷移成功後保存衍生資料）。`[需決策]` 若尚未遷移就清除 localStorage，舊 gallery 無法復原；因此啟用前必須先自行保存瀏覽器資料（本任務不得代為讀寫）。 |

## 6. DB 備份與復原能力

### 6.1 現有機制（`[已驗證]`）

- `open_db()` 每條連線設 `journal_mode=WAL`、`synchronous=NORMAL`、`foreign_keys=ON`、`busy_timeout=5000`。WAL/SHM 與主檔共同構成完整狀態。
- `backup_db()` 用 SQLite Backup API 產生 `history-<tag>-<ms>.sqlite3` 到 backup dir；能取得一致性快照（含 WAL 中已提交資料）。
- `ensure_schema()`：新 DB → 無備份；既有 DB 且需 migration → **先備份**，在單一 `BEGIN IMMEDIATE` 內建表並更新版本；失敗 rollback，並由 `_restore_backup()` 清 WAL/SHM 後複製回原檔。
- `history_status()` 只讀暴露 `integrity_check()` 結果、pending/failed 筆數、migration marker、roots。
- **沒有**手動備份 API／UI 按鈕、**沒有** restore API／UI，`_restore_backup()` 僅 migration 失敗時內部呼叫。

### 6.2 五種情境的保護範圍

| 情境 | 現有保護 | 不能保護／風險 |
|---|---|---|
| 1. 新 DB 第一次建立 | transaction + rollback；無舊資料可損 | 沒有建立前備份（不需要）；初始化失敗可能留下空 DB 檔，需重新啟動重試 |
| 2. 既有 DB schema migration | Backup API + transaction + 失敗還原 | 備份只發生在 migration 路径；備份目錄需可寫，否則 `backup_path=None`，失敗時無檔可還原 |
| 3. 舊 gallery 遷移 | 每筆 transaction；marker 只在成功後寫；`ui.gallery` 原樣保留 | 沒有 `ui.gallery` 的獨立副本；API 200 但部分項 `skipped` 時 marker 仍寫 `done`，需人工核對 migration 回應的 `migrated/pending/skipped` |
| 4. rescan | 逐檔 transaction；不碰 user_meta；幂等 | 不建立備份；大量檔案同步掃描；混合用途圖片會被索引 |
| 5. DB 損壞／初始化失敗 | `main()` catch 後基本生圖仍可用；migration 失敗會還原備份 | 非 migration 的損壞**沒有自動還原**；需要人工從 backup dir 選檔還原；WAL/SHM 若只備份主檔會遺失近期提交 |

### 6.3 建議啟用前備份清單（未執行）

1. **瀏覽器 localStorage**：`ui.gallery`、`ui.historyPending`、`ui.historyMigration` —— 需由使用者自行從隔離／正式 Chrome profile 匯出保存；現有程式沒有備份功能，本任務不得代為讀寫。
2. **SQLite DB**：`history.sqlite3` 及同期 `history.sqlite3-wal`、`history.sqlite3-shm`（目前不存在，建立後納入）；其實目前尚無正式 DB，無需備份，但要在方案中加入「建立後首次備份」步驟。
3. **History backup directory**：`%LOCALAPPDATA%\SidSimpleUI\history_backups`（目前不存在）；納入外部備份，避免與 DB 放在同一顆磁碟而同時遺失。
4. **`output_dir.txt`**：`%LOCALAPPDATA%\SidSimpleUI\output_dir.txt`（內容 `D:\ComfyUI_output`）；保存副本以便復原輸出設定。
5. `civitai_key.bin`：若做完整資料目錄備份可一并納入，但**不得讀取其內容**。
6. 不備份／不改動：`D:\ComfyUI_output` 內 182 張圖片本體（只唯讀統計，不複製）。

`[需決策]` 是否將上述備份納入使用者的例行備份機制及保留天數。

## 7. 正式啟用建議步驟（提出但未執行）

| 步驟 | 讀取 | 寫入／建立 | 大量掃描 | 需使用者授權 | 中止／復原 |
|---|---|---|---|---|---|
| 0. 清場與盤點：確認 7860/8188 無foreign佔用、無重複 server.py；確認 `D:\ComfyUI_output` 内容与本報告一致 | 只讀 port/程序/目錄 metadata | 無 | 否 | 否（若無程序） | 不影響資料 |
| 1. 由使用者自行備份 localStorage 三 key，並保存 `output_dir.txt` 副本 | 只讀瀏覽器（由使用者操作） | 產生外部備份檔 | 否 | **是** | 保留原檔即可 |
| 2. 正常啟動 Simple UI（控制台「開始生圖」） | `output_dir.txt` → `OUTPUT_DIR` | 建立 `history.sqlite3`（WAL/SHM）＋ schema | 否 | **是** | 失敗時停止；DB 為空可移除重建（需使用者同意） |
| 3. 開頁確認候選：`/api/history/status` + `/api/history/roots` | DB/roots | 建立候選 root 列（authorized=0） | 否 | 否 | 不掃描、不授權 |
| 4. 使用者在「歷史庫」按「確認為來源」，核對路徑是 `D:\ComfyUI_output` | roots | `authorized=1, confirmed_at`；重試 pending | 否 | **是** | 若誤確認，需人工修正 DB（目前無取消確認 API）`[需決策]` |
| 5. 第一次 rescan（建議先決定 ui_assets 範圍） | 182 張圖的路徑/大小/mtime、PNG prompt metadata | 最多 182 筆 images/generation/user_meta | **是**（210.5 MiB、含 17 張素材） | **是** | 可中斷；幂等重跑；不刪圖；不碰 user_meta |
| 6. 舊 gallery 遷移：步骤 2 開頁時已自動執行；檢查 `/api/history/status` 的 migration 與 pending/skipped | `ui.gallery`（前端）、DB | images/generation/pending、marker | 否（按位置查找） | **是**（開頁即觸發） | 失敗不寫 marker，下次重試；`ui.gallery` 未被改 |
| 7. 驗收：列表筆數、分頁、`image_id` 讀圖、rescan 後狀態、pending=0、`integrity_check=ok` | 唯讀 API/DB | 無 | 否 | 否 | 異常先停止，不刪資料 |
| 8. 建立後首次備份 DB + WAL/SHM 到外部位置 | DB | 備份副本 | 否 | 建議 | 用 SQLite Backup API 或完整三檔一起複製 |

**停止條件**（任一發生即暂停）：DB `integrity_check` 非 `ok`；root 路徑不是預期的 `D:\ComfyUI_output`；`ui_assets` 索引範圍未獲決策；localStorage 未備份；backup dir 不可寫；rescan 出現 `skipped > 0` 且原因不明；同時存在多個 server.py 接手 7860；任何需要修改正式圖片或服務的行為。

## 8. 需產品負責人決策事項

1. `ui_assets/` 17 張介面素材是否接受為歷史圖片（無排除機制；替代方案都涉及範圍外變更或移動檔案）。
2. 是否執行第一次 rescan 索引既有 182 張；若只想要「從現在開始」的歷史，可跳過 rescan，只依賴新生成 ingest + gallery 遷移。
3. 是否由使用者在 UI 確認 `D:\ComfyUI_output` 為正式 root（設計要求，不可由程式代為確認）。
4. localStorage 三 key 的備份方式／保存位置／責任人；清除瀏覽器資料前是否先遷移完成。
5. DB 與 backup dir 的例行備份與保留政策；是否使用 `SIMPLE_UI_HISTORY_DB` / `SIMPLE_UI_HISTORY_BACKUP_DIR` 改到受備份的路徑。
6. 誤確認 root 或 DB 非 migration 損壞時的處理責任（現有程式沒有取消確認／restore UI）。
7. 是否需要補充「上一頁」與 modal 即時更新（R3 遗留在範圍外，不影響資料正確性）。

## 9. 已執行與未執行的檢查

**已執行 `[已驗證]`**：AGENTS/裝置/devtools README/slim design/P0 報告全部讀取；`codegraph status`；Git 完整狀態與 `git diff --check`；7860/8188 等 port 與 Python 程序檢查；兩份啟動腳本與 `output_dir.txt`；`D:\ComfyUI_output` 存在/讀寫權限/檔案與子資料夾 metadata（未開檔）；`history_db.py`/`server.py`/`app.js`/`ui_control.ps1` 相關函式原始碼追蹤。

**未執行（禁止）**：啟動或停止任何正式服務；建立 DB/backup dir；呼叫 `/api/history/*`；讀取 Chrome localStorage／Cookie／API Key；讀取或複製圖片內容；rescan/migration/delete/restore；Git 寫入；CodeGraph sync；建立測試檔或資料夾。

## 10. Git 最終狀態

與開始前完全相同：Branch `main`、HEAD `b9c25d0`、Remote 不變、Staged 空、Ahead/Behind `0/0`；modified/untracked 清單同 §2。**唯一新增**本報告；未修改任何既有檔案；未執行任何 Git 寫入；`git diff --check` exit 0。

## 11. 正式服務與資料是否受影響

**無影響。** 未連接正式 7860/8188，未啟動／停止／重啟 ComfyUI、Simple UI、WD14 Worker；未建立或修改 `history.sqlite3`（收尾再次確認 `%LOCALAPPDATA%\SidSimpleUI` 無 `history*`）；未讀寫正式 localStorage；未讀取／複製／移動／刪除任何圖片。所有操作都是唯讀程式碼／metadata 檢查。

## 12. 未解決風險

1. **無執行期 root 證明**：目前無 ComfyUI 行程，三項設定證據一致但實際 argv 仍 `[未確認]`；依設計必須使用者確認。
2. **`ui_assets` 混合用途**：rescan 會索引 17 張素材；無排除機制。
3. **localStorage 沒有伺服器端備份**：啟用前若清除瀏覽器資料且尚未遷移，舊 gallery 不可復原。
4. **首次建立 DB 無自動備份**：雖然此時無舊資料，但建立後到首次外部備份之間有風險窗口。
5. **非 migration 損壞無自動還原**：需人工處理；WAL/SHM 必須一起保存。
6. **CodeGraph 索引過期**（Added 4 / Modified 2）；依指示未 sync，查新符號以原始碼為準。
7. **既有 UX 風險**：無上一頁控制、已開 modal 不即時更新；不影響資料正確性。
8. **多 server.py 綁 7860 的既有部署風險**：正式啟用前仍須依根 AGENTS 的完整路徑比對流程清場。

本報告僅供 ChatGPT 與產品負責人審查；不代表正式啟用授權，方案未執行。
