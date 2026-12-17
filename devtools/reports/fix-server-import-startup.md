# Simple UI 啟動失敗與「開啟介面」誤報修復報告

> 本機任務報告；`devtools/reports/` 不納入版控。報告內的狀態為本次任務當下快照。

## 1. 任務目標及授權範圍

**目標：**修復 P1 問題——Simple UI（7860）無法啟動，以及控制台「開啟介面」在完成前就無條件回報成功。
本次僅做兩件事：(A) 修復 `server.py` 的本地模組搜尋路徑；(B) 修復 `ui_panel.pyw::open_ui()` 的服務狀態檢查與錯誤回報。

**授權範圍：**修改 `server.py`、`ui_panel.pyw`；為必要測試修改或新增測試；執行相關測試與低風險驗證；
修復完成後啟動 Simple UI 並驗證 7860 監聽及 HTTP 回應；建立本機報告。

**禁止項目（皆遵守）：**不停止／重啟／修改 ComfyUI；不改 `python313._pth` 或 ComfyUI 安裝目錄；
不碰模型、正式 DB、localStorage、使用者圖片；不生圖、不跑 WD14／GPU 測試；
不搬移／刪除／覆蓋使用者資料；不做任何 Git 寫入；不順手重構其他模組。

## 2. Repo、Branch、HEAD、Remote、Git status

開工前重新確認（未沿用舊紀錄）：

| 項目 | 值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main`） |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |

開工前 Git status：

- Tracked modified（9 個，全部保留）：`AGENTS.md`、`README.md`、`app.css`、`app.js`、
  `devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、
  `index.html`、`server.py`
- Untracked（全部保留）：`devtools/history_api_test.py`、`devtools/history_db_test.py`、
  `devtools/history_pending_ui_test.mjs`、`history_db.py`、`devtools/reports/` 下多份既有報告、
  `amora-lora-ab-20261126/`、`lora-ab-20261126/` 等

`devtools/LESSONS.md`：**不存在**（讀取回 `File not found`），已記錄。

## 3. CodeGraph 狀態

開工前後皆執行 `codegraph status`（專案路徑 `C:\ComfyUI\simple_ui`）：
**Index is up to date**，51 files / 1,941 nodes / 8,324 edges。
依指示未執行 `codegraph sync`（避免改動 `.codegraph/`）；修改後索引可能略過期，
本次結論以原始碼與實際執行結果為準。

## 4. 修改前測試基線

| 項目 | 結果 |
|---|---|
| `python devtools/test_ui_panel_reporting.py` | **9 tests passed** |
| `python -m py_compile server.py ui_panel.pyw` | 通過（無輸出） |
| embedded Python 重現 import 失敗 | `ModuleNotFoundError: No module named 'history_db'`（見 §8） |
| 既有 `server.py` 啟動／import 測試 | **沒有專門的啟動或 import 測試**；既有覆蓋集中在 `test_ui_control_process.ps1`（程序控制）與 `test_ui_panel_reporting.py`（訊息回報） |
| 既有控制台行為測試隔離方式 | `test_ui_panel_reporting.py` 以 `importlib` 載入 `ui_panel.pyw`，只置換 `subprocess.run`，不開 tkinter 視窗、不呼叫 `ui_control.ps1`、不碰正式服務 |

因此採用最小必要做法：在既有 `test_ui_panel_reporting.py` 增加 `open_ui()` 的 mock 測試，
並以 embedded Python 直接執行 `server.py` 的 import 前段作為啟動驗證（見 §7、§8）。

## 5. 根因與實際程式碼位置

1. `server.py:33`（修改前）為 `import history_db`，但沒有把腳本所在目錄加入 `sys.path`。
2. `ui_control.ps1:456` 用 ComfyUI embedded Python 啟動 `server.py`：
   `C:\ComfyUI\ComfyUI_windows_portable\python_embeded\python.exe`。
3. 該 embedded Python 目錄的 `python313._pth` 內容為 `../ComfyUI`、`python313.zip`、`.`、
   `Lib\site-packages`，**不含 `C:\ComfyUI\simple_ui`**；實測即使從別的目錄執行腳本，
   `sys.path[0]` 仍固定為 `C:\ComfyUI\ComfyUI_windows_portable\ComfyUI`，不會加入腳本目錄。
4. 結果：`server.py` 一啟動就 `ModuleNotFoundError` 退出 → 7860 永不監聽。
5. `ui_panel.pyw::open_ui()`（修改前 240–243 行）直接 `webbrowser.open(url)` 後無條件寫入
   「已開啟生圖介面」，既不檢查 `port_up(7860)`，也不檢查 `webbrowser.open()` 回傳值，
   因此服務沒開時仍誤報成功。

## 6. 修改檔案與修改內容

| 檔案 | 位置 | 內容 |
|---|---|---|
| `server.py` | 原 `import history_db` 前（約 33 行） | `os`、`sys` 已存在，未重複匯入；新增三行註解 + `sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))`。路徑由 `__file__` 取得，非硬編碼，不設定永久環境變數，不改 `._pth`。 |
| `ui_panel.pyw` | `Console.open_ui()` | 先 `port_up(7860)`；未監聽則不開瀏覽器、顯示「生圖介面尚未啟動，請先按『開始生圖』。」並設紅色；已監聽才 `webbrowser.open(url)`；回傳真顯示成功訊息，回傳假顯示「無法開啟瀏覽器，請手動開啟 <url>」；例外顯示「開啟瀏覽器失敗：<原因>。請手動開啟 <url>」，不讓 UI 崩潰。未更動 `act()`／start 流程，未新增自動啟動。 |
| `devtools/test_ui_panel_reporting.py` | 新增 9 個检查 | 以 `FakePanel`／`FakeMsg` + mock `port_up` 與 `webbrowser.open`，覆蓋未啟動、成功、失敗、例外四種情境；不開真實瀏覽器。 |

未修改 `ui_control.ps1`、`python313._pth`、服務設定、DB 或任何既有報告。

## 7. 測試項目及結果

修改後 `python devtools/test_ui_panel_reporting.py` → **18 tests passed**（原 9 + 新增 9）：

| 新增檢查 | 結果 |
|---|---|
| 7860 未啟動不呼叫瀏覽器 | PASS |
| 7860 未啟動提示先開始生圖 | PASS |
| 7860 未啟動不顯示成功訊息 | PASS |
| 7860 已啟動才呼叫瀏覽器 | PASS |
| 瀏覽器回傳成功才顯示已開啟 | PASS |
| 瀏覽器回傳失敗不顯示成功 | PASS |
| 瀏覽器回傳失敗顯示可手動開啟的網址 | PASS |
| 瀏覽器例外不造成 UI 崩潰且顯示錯誤 | PASS |
| 瀏覽器例外仍提供手動網址 | PASS |

其他檢查：

- `python -m py_compile server.py ui_panel.pyw devtools/test_ui_panel_reporting.py`：通過。
- `git diff --check`：通過（僅既有追蹤檔的 CRLF 警告，無 whitespace error）。
- 未執行 `history_db_test.py`／`history_api_test.py`：本次未改動 history 邏輯，且不得執行正式 Rescan；兩份測試在上一個任務已通過。

## 8. embedded Python import 驗證證據

使用實際 embedded Python 執行檔
`C:\ComfyUI\ComfyUI_windows_portable\python_embeded\python.exe`，
以 `server.py` 原始碼的 import 前段（含 `__file__` 設為 `server.py`）執行：

- **修改前：**
  ```
  File "server.py", line 33, in <module>
      import history_db
  ModuleNotFoundError: No module named 'history_db'
  ```
- **修改後：**
  ```
  IMPORT OK C:\ComfyUI\simple_ui\history_db.py
  ```
- 未手動 `sys.path.insert`、未設定 PYTHONPATH、未改用系統 Python；修改的是 `server.py` 自身。
- 最終的正式啟動（§9）也由 embedded Python 完成，為最強證據。

## 9. Simple UI 啟動驗收

啟動前確認：`ui_control.ps1 -Action status` 回
`{"Comfy":true,"UI":false,"ServerCount":0,"ComfyCount":1,"ForeignText":""}`，
無既有 server、無外部占用、ComfyUI 正常 → 安全啟動。

以專案既有方式啟動：
```
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ui_control.ps1 -Action start
```
回傳 `{"Ok":true,"Result":"started","Cleaned":0,...}`。

| 驗收項目 | 結果 |
|---|---|
| Simple UI PID | **16512**；`python_embeded\python.exe C:\ComfyUI\simple_ui\server.py` |
| 7860 監聽 | **是**（OwningProcess 16512） |
| HTTP `GET http://127.0.0.1:7860/` | **200**，內容長度 27222 |
| `server.err.log` | 啟動後被重新建立、大小 0、內容空白（mtime 23:27:47）；**沒有新的 `ModuleNotFoundError`** |
| `server.log` | 大小 0，無錯誤 |
| 歷史庫初始化 | `GET /api/history/status` 回 `ok:true`、`schemaVersion:1`、`integrity:"ok"`、`counts.images=182`、`history_roots=1`；無新的啟動錯誤。該 root `last_scan_at` 仍為 `null`（未執行 Rescan，符合授權）。 |
| ComfyUI | PID **12708** 不變，8188 仍監聽；未停止、未重啟 |

**控制台「開啟介面」行為驗收：**

- 隔離測試（§7）涵蓋四種情境，全部通過。
- 以真實 7860 狀態直接呼叫載入自磁碟的新版 `Console.open_ui()`（mock 瀏覽器、不開真實視窗）：
  - `real port_up(7860) = True` → browser calls `['http://127.0.0.1:7860']`，訊息
    「已開啟生圖介面（請到瀏覽器操作）。」
  - 模擬 port 未啟動 → browser calls `[]`（完全不呼叫），訊息
    「生圖介面尚未啟動，請先按「開始生圖」。」
- **限制：**目前桌面正在運行的控制台行程（PID 14492）是在本次修改前啟動的，記憶體內仍是舊版
  `open_ui()`。本次未終止或重啟該控制台（避免干擾使用者），因此上述是以「載入新版檔案 + 真實 port
  狀態 + mock 瀏覽器」驗證邏輯；要讓桌面按鈕本身使用新行為，需由使用者重新開啟控制台。

## 10. 未執行測試及原因

- **未執行正式 Rescan**：授權禁止；歷史 root 的 `last_scan_at` 保持原值。
- **未執行生圖／WD14／GPU 測試**：授權明確禁止。
- **未執行大量 devtools E2E／瀏覽器測試**：與本次兩處修改無直接關聯，且多數會連正式 7860 或需要真實瀏覽器。
- **未重啟桌面控制台行程**：避免干擾使用者；已如實說明驗收方式與限制。
- **未執行 `codegraph sync`**：避免改動 `.codegraph/` 索引檔。

## 11. 未解決問題與風險

- **桌面控制台需重新開啟**：現行 PID 14492 仍執行舊版 `open_ui()`，會繼續無條件回報成功；
  重新雙擊 `生圖控制台.lnk` 後才會載入新版。
- **`history_db.py` 仍是 untracked**：`server.py` 現在依賴它；日後提交時必須一併納入，
  否則部署環境會再次出現 `ModuleNotFoundError`。
- **`._pth` 未改**：符合授權；代價是任何新增的本地模組 import 都需要自行處理 `sys.path`
  （本次已在 `server.py` 處理）。
- **Server 由 `ui_control.ps1 start` 啟動**：若之後有人直接以別的方式啟動（例如在 ComfyUI 目錄下執行），
  仍可能碰到路徑問題；本次未擴大修改啟動器。
- 啟動後 `server.err.log` 被重新建立為空檔，舊的錯誤堆疊已不存在；這是 `Start-Process -RedirectStandardError`
  的正常行為，不是使用者資料遺失。

## 12. 最終 Git status、diff 與 `git diff --check`

HEAD 仍為 `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`，Branch `main`。
**未執行任何 Git 寫入**（add／commit／push／reset／restore／stash／checkout／clean）。

相較開工前，Git status 的變化僅是：

- `server.py`：原本已 modified，本次在其上增加 import 路徑修復。
- `ui_panel.pyw`：**新增 modified**（本次修改 `open_ui()`）。
- `devtools/test_ui_panel_reporting.py`：**新增 modified**（本次新增 9 個檢查）。
- 新增 untracked 報告：`devtools/reports/fix-server-import-startup.md`（本檔）。
- 其餘 8 個原有 modified 檔與所有 untracked 檔（含兩個 A/B 原始資料目錄）完全未動。

`git diff --check`：通過（只有既有檔案的 `LF will be replaced by CRLF` 警告，無 whitespace error）。
`git diff --stat` 的整體數字包含大量既有使用者修改，不能解讀為本次變更量；本次實際變更限於上述三支程式／測試檔與本報告。
