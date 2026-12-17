# History Library 正式啟用 S1 — 備份與前置核對結果

- 任務範圍：僅執行 Runbook / R1 / R2 的**步驟 1（備份）與前置核對**。完成後即停止，**未進入 UI migration、未建立 DB、未 rescan、未 retry、未呼叫任何正式 API**。
- 必讀文件：`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`、`devtools/reports/history-library-activation-runbook.md`（含 R1/R2 補正）、`devtools/reports/history-gallery-value-audit-results.md`，均已讀。
- `codegraph status`：47 files / 1,631 nodes / 7,201 edges，`Pending Changes: Added 4 / Modified 2`；依指示**未**執行 `codegraph sync`。
- 隱私：Prompt／Negative／LoRA trigger 原文**未輸出到聊天、報告或外部服務**；報告只含存在狀態、長度、筆數與 SHA-256。

## 1. 開始前環境（重新查證，不沿用舊報告）

| 項目 | 實際讀取值 |
|---|---|
| Repo | `C:/ComfyUI/simple_ui`（唯一本專案 repo） |
| Branch / HEAD | `main` / `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`（fetch/push） |
| Ahead / Behind | `0 / 0` |
| Staged | 0 個檔案 |
| `git diff --check` | exit 0（只有 LF→CRLF 的既有 warning） |
| Git status | 既有 9 個 modified、多筆 untracked 全數保留；詳細清單見第 7 節 |
| 7860 / 8188 | 啟動前後皆 0 個連線／監聽 |
| Python / pythonw 程序 | 0 個（Simple UI、ComfyUI、WD14 Worker 皆未在執行） |
| `D:\ComfyUI_output` | 存在；根層 PNG 165 張；`ui_assets` 子資料夾存在 |
| `output_dir.txt` | `C:\Users\user\AppData\Local\SidSimpleUI\output_dir.txt`，17 bytes，SHA-256 `36888e2fef003370eadb4ccd974be23165f0b781b23f5846bc3e1fc17814783d`，內容指向 `D:\ComfyUI_output` |
| `%LOCALAPPDATA%\SidSimpleUI` | 只有 `logs/`、`wd14-tmp/`、`civitai_key.bin`、`output_dir.txt`；`history*` 檔案數 0（未建立 DB／backup dir） |

## 2. 備份方式與位置

- 備份目錄：`D:\SidSimpleUI-Activation-Backup\20261128_162616\`（時間戳命名；建立前確認父目錄不存在、目標目錄不存在，且目錄非空時拒絕寫入，避免覆蓋既有備份）。
- 讀取方式：與前次盤點相同的隔離法 — `%TEMP%\gallery-backup-7860-20261128_162616\` 內的一次性 Python 標準庫 HTTP 服務，**只綁 `127.0.0.1:7860`**，只提供 `GET /__backup` 與 `POST /__backup/save`，其他路徑（含正式 `index.html`／`app.js`／任何 `/api/*`）一律 404。透過 Browse MCP（`browse status` = connected，`chrome-this-computer`）開啟專用備份頁，從原 Origin 以 `localStorage.getItem()` **唯讀**取得三個 key 的原始字串。
- 服務日誌只有 `GET /__backup` 與 `POST /__backup/save`，**沒有**任何正式 UI／API 請求，也未觸發 `historyBootstrap()`。
- 原始字串以 UTF-8 **原樣寫入**備份檔（無 BOM、無附加換行）；不存在的 key 不寫值檔，只在 `manifest.json` 記 `present: false`，**沒有補值**。
- `manifest.json` 只含中繼資料（存在狀態、長度、雜湊、是否驗證成功、gallery 筆數），不含任何原文。

## 3. 備份驗證結果

| Key | 存在 | 值檔 | 原始長度 | SHA-256（備份前＝備份後） | 驗證 | 筆數 |
|---|---|---|---|---|---|---|
| `ui.gallery` | 是 | `ui.gallery.raw.txt`（14,005 bytes） | 14,005 | `e5f790de4a49f606f35eed445b1955c3d5d88bf1ad932c115a473876b487af30` | 一致；JSON 可解析、型別 `list` | **6** |
| `ui.historyPending` | 否 | 無（不補值） | 0 | N/A | 記錄為不存在 | 0 |
| `ui.historyMigration` | 否 | 無（不補值） | 0 | N/A | 記錄為不存在 | 0 |

獨立複驗（備份完成後重新讀檔）：

1. `ui.gallery.raw.txt` 重新讀回 14,005 bytes，SHA-256 與上表完全相同；`json.loads()` 成功，元素數 6。
2. `manifest.json` 的 `sha256Before == sha256After`，`verified = true`。
3. 再次用 Browse MCP 在備份頁讀取**目前** localStorage：`ui.gallery` 長度 14,005、SHA-256 `e5f790de4a49f606f35eed445b1955c3d5d88bf1ad932c115a473876b487af30`，與備份完全相同；另兩 key 仍為不存在 → **localStorage 未被修改**。
4. `manifest.json` SHA-256：`278527026eba3fdc9bfbd8dde59706a8fd93dea779c46b049ce1919c22fe9449`。

> Gallery 筆數 6 與前次盤點結果一致，無需改用其他數值。

### 3.1 `output_dir.txt` 備份與比對

| 項目 | 結果 |
|---|---|
| 來源 | `C:\Users\user\AppData\Local\SidSimpleUI\output_dir.txt`，17 bytes |
| 備份 | `D:\SidSimpleUI-Activation-Backup\20261128_162616\output_dir.txt`，17 bytes |
| 位元組比對 | **完全一致**（`True`） |
| 兩邊 SHA-256 | 皆為 `36888e2fef003370eadb4ccd974be23165f0b781b23f5846bc3e1fc17814783d` |

## 4. 環境核對

| 項目 | 結果 |
|---|---|
| 正式 Root | `D:\ComfyUI_output`（已確認存在，根層 165 PNG + `ui_assets`） |
| `output_dir.txt` 與正式 Root | **一致**（皆為 `D:\ComfyUI_output`） |
| ComfyUI 程序狀態 | 無 python/pythonw 程序，8188 無監聽 → **實際運行輸出位置尚未驗證**；依要求**未自行啟動 ComfyUI** |
| 正式 Root 與 ComfyUI 實際輸出是否相同 | 因 ComfyUI 未執行，**尚未驗證**；依 Runbook R1-3.2，此項未完成前不得開啟 UI（會自動 migration） |
| 備份位置與正式資料位置 | 備份在 `D:\SidSimpleUI-Activation-Backup\...`，與輸出目錄、瀏覽器 profile、`%LOCALAPPDATA%\SidSimpleUI` 分開；未覆蓋任何既有備份 |

## 5. 臨時服務與清理

| 項目 | 結果 |
|---|---|
| 臨時服務 PID | 最終為 1628（`python.exe ...\gallery-backup-7860-20261128_162616\backup_server.py`），僅監聽 `127.0.0.1:7860` |
| 終止 | `Stop-Process -Id 1628 -Force`；`PIDAlive = false` |
| 7860 釋放 | `Port7860 = 0` |
| Browse 分頁 | 備份頁分頁已關閉 |
| 臨時程式與頁面 | `%TEMP%\gallery-backup-7860-20261128_162616\` 已整目錄刪除，`TempDirExists = false` |
| 正式備份 | `D:\SidSimpleUI-Activation-Backup\20261128_162616\` 保留，`BackupDirExists = true`，內含 `manifest.json`、`output_dir.txt`、`ui.gallery.raw.txt` |

## 6. 阻礙與處置（如實記錄）

1. 第一次 POST 回 500 `FileExistsError`：因前置 shell 已建立備份目錄，而臨時 server 初版用 `exist_ok=False`。確認目錄**完全空白、未寫入任何檔案**後，把臨時 server 改為「目錄存在且非空才拒絕」，重啟服務後再試。
2. 第二次 POST 回 500 `KeyError: 'itemCount'`：檔案已全部寫入，`manifest.json` 亦已完成，但 server 在組「回傳摘要」時對不存在的 key 存取了不存在的欄位。**未重試 POST**（目錄非空守衛會擋下，避免覆蓋），改為直接從磁碟獨立驗證備份檔與 manifest，全部通過。
3. 兩次失敗都只發生在臨時工具，未影響正式資料，也未產生第二份備份或覆蓋既有備份。

## 7. Git 與正式資料影響

- Git：Branch/HEAD/Remote/Ahead-Behind/Staged 與開始前相同；既有 modified（`AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`index.html`、`server.py`）與既有 untracked 檔案全數未動。**本輪只新增本報告**，未執行任何 Git 寫入操作（無 commit／stage／push／reset／checkout／clean）。
- 正式服務：Simple UI、ComfyUI、WD14 Worker 皆未啟動、未停止、未修改；7860/8188 仍空閒。
- 正式 DB：未建立；`%LOCALAPPDATA%\SidSimpleUI` 的 `history*` 檔案數仍為 0。
- 圖片資料：未讀取、未移動、未刪除、未修改；`D:\ComfyUI_output` 與 `ui_assets` 保持原狀。
- localStorage：只讀取，未寫入；備份後再次取回的 hash 與長度與備份一致。

## 8. 未完成事項與風險（留待 ChatGPT 審查與後續階段）

1. **尚未進入 UI migration**，也未建立 DB、DB 首次 Backup API 備份、確認 History Root、Pending retry、最終圖片抽核或 rescan。依指示本階段到此為止。
2. ComfyUI 未執行 → **實際輸出位置尚未驗證**。依 Runbook R1-3.2，若開頁前仍無法取得證據，應暫緩正式啟用；不得假裝可延後自動 migration。
3. 首次建立 DB 沒有自動備份（R1-4），後續仍需用 SQLite Backup API 建立並驗證首次備份。
4. migration 的 `done` marker 無法區分完整／部分遷移，`skipped` 沒有內建補遷機制（R1-2）；後續核對須逐項比對 `migrated + pending + skipped == 6`。
5. `ui_control.ps1`／`start_comfyui.bat` 的 `--output-directory D:\ComfyUI_output` 為硬編碼，UI 更改輸出資料夾不會同步（既有已知限制）。
6. CodeGraph pending changes 未 sync；新符號查詢以原始碼為準。

> 本報告僅記錄 S1 備份與前置核對結果，**不代表正式啟用授權**；等待 ChatGPT 獨立審查後再決定是否進入下一階段。
