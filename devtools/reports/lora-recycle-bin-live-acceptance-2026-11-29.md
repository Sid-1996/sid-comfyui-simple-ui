# LoRA 資源回收筒功能 — 正式環境非破壞性實機驗收報告

日期：2026-11-29
任務來源：`devtools/reports/lora-recycle-bin-live-acceptance-task.md`
任務性質：驗收（非功能擴充）
**總結：阻塞，未完成實機驗收；未對正式環境做任何寫入或破壞性操作。**

## 1. 任務目標與授權範圍

目標：對已實作的 LoRA「移至 Windows 資源回收筒」功能做正式環境驗收，覆蓋 ComfyUI custom node bridge、Simple UI API 與真實 Chrome UI 串接；除明確 blocker 外不改產品程式碼。

授權：使用者表示生圖服務全關閉，必要時可啟動／停止 ComfyUI 與 Simple UI，不必再詢問；可做非破壞性 API／瀏覽器驗收與隔離測試；可建立新報告。

禁止（本報告確認全部遵守）：不對任何正式 LoRA 呼叫成功 recycle；不按 UI 確認刪除；不讀寫 localStorage／使用者資料；不生圖、不用 GPU；不改模型／Workflow／輸出／Civitai 憑證；不 Git 寫入；不覆蓋既有修改或報告。

## 2. 開始前 Repo／Branch／HEAD／Remote／Git 狀態

shell 工具故障（見第 5 節），以下由唯讀 `.git` 檔案取得：

- Repo：`C:\ComfyUI\simple_ui`。
- Branch：`main`（`.git/HEAD` = `ref: refs/heads/main`）。
- HEAD（`.git/refs/heads/main`）：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`。
- Remote（`.git/config`）：`origin` → `https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`branch.main` 追蹤 `origin/main`。
- 完整 `git status --short`、staged 狀態：**未能重新執行**。已知工作區有多項既存修改與大量未追蹤報告（任務指示與既有報告皆載明）；本次未清理、覆蓋或還原任何內容，也未做 Git 寫入。

## 3. 必讀文件、CodeGraph 與服務現況

### 3.1 必讀文件

已讀：`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`、`devtools/README.md`、`devtools/reports/lora-recycle-bin-implementation.md`、`devtools/reports/lora-recycle-bin-live-acceptance-task.md`、`ui_control.ps1`、bridge custom node `sid_simple_ui_lora_bridge/__init__.py`、`server.py` 相關路由、`app.js::recycleLora()`、三支 recycle 相關測試檔。

`devtools/LESSONS.md`：**不存在**（唯讀搜尋再次確認）。

### 3.2 CodeGraph

- `codegraph status` CLI：因 shell 故障無法執行。
- CodeGraph MCP `codegraph_explore` 可用，已用來查 `recycleLora`／`_lora_recycle`／`_lora_bridge_lookup`／`_validate_live_lora_path` 的呼叫關係。
- 索引可疑似過期：MCP 回傳的 `server.py` 回收函式位置與 Grep 實得的 `_lora_recycle`（2325 行）不一致。依任務指示只記錄，不在唯讀驗收中重建索引；一切以實際程式碼為準。

### 3.3 服務開始前狀態

- 使用者指示：生圖服務目前全關閉。
- 以 Chrome relay 分別導航 `http://127.0.0.1:7860/api/status` 與 `http://127.0.0.1:8188/system_stats` 做唯讀探測，兩者皆回 `net::ERR_CONNECTION_REFUSED`，與「服務未啟動」一致。
- 無法取得 PID／行程清單（shell 故障）；因此**無法獨立確認**是否有重複 `server.py` 或 ComfyUI instance。依停止條件，此不確定性也是不啟動服務的理由之一。

## 4. 隔離測試基準

**未執行。** shell 工具無法啟動任何行程，下列命令全無實際結果：

- `python devtools/lora_recycle_bin_test.py`
- `python devtools/lora_live_path_bridge_test.py`
- `node devtools/lora_recycle_bin_ui_test.mjs`
- `python devtools/lora_api_test.py`
- `node devtools/lora_core_test.mjs`
- `node --check app.js`、`python -m py_compile server.py`、custom node 語法檢查

既有實作報告記載的 13/18/7/27/37 PASS 是該次任務的歷史快照，**不可**當作本次基準或本次通過證據。未修改任何測試或程式來掩蓋缺乏基準。

## 5. 阻塞原因：shell 執行環境故障

本次嘗試過所有可用的指令執行管道，全部在同一處失敗：

1. `shell` 工具直接執行 `cmd.exe /c "echo SHELL_PROBE"`（以及一般指令）：
   `failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317)`
2. `automation` 的 shell action（`cmd.exe /c echo AUTOMATION_SHELL_PROBE`）：`lastOutcome: failed`，`lastOutput` 同上錯誤；探測用 automation 已刪除。
3. Code Mode tool catalog 搜尋 `exec`／`terminal`／`spawn process`／`cmd.exe`／`shell`：沒有可直接呼叫的 shell/exec 工具。

因此無法：跑測試、查 PID／行程、啟動 ComfyUI／Simple UI、讀取啟動日誌、停止本次啟動的服務、執行 `git status`／`git diff --check`。已停止重試，不以任何其他工具冒充已執行。

## 6. 逐項驗收結果

| 項目 | 狀態 | 證據／說明 |
|---|---|---|
| A. 修改前隔離測試基準（5 組 + 語法檢查） | **阻塞** | shell 故障，見第 4、5 節 |
| B1. 確認唯一正確啟動方式（ui_control.ps1／啟動腳本） | **已驗證（唯讀）** | 已讀 `ui_control.ps1`：Python/ComfyRoot/ServerScript/Logs/Port 固定，並有完整路徑比對的停止與重複清理邏輯；未實際呼叫 |
| B2. ComfyUI 啟動、API 就緒、custom node 載入、啟動日誌無錯誤 | **阻塞** | 服務未啟動，且無 shell 可啟動 |
| B3. `GET /simpleui/lora-path` 已註冊 | **阻塞（唯讀程式碼確認）** | bridge `__init__.py` 有 `@PromptServer.instance.routes.get("/simpleui/lora-path")`；但未在 live process 驗證 |
| B4. 以真實 LoRA 名稱做唯讀路徑解析 | **阻塞** | 需 live ComfyUI；未取得任何 LoRA 名稱或絕對路徑 |
| B5. 惡意輸入（不存在／絕對路徑／`..`／非 `.safetensors`）被拒絕 | **阻塞（唯讀程式碼確認）** | `_safe_lora_name()` 有相對應檢查；未 live 驗證 |
| B6. Simple UI `/api/loras`、`/comfy/simpleui/lora-path` 封鎖 | **阻塞** | 服務未啟動 |
| C0. browse relay 狀態 | **已驗證** | 第一次查為 `paired-offline`；稍後再查為 `connected: true`（`chrome-this-computer`），符合任務要求先查 status |
| C1. 正式 UI 頁面載入與回收筒按鈕存在 | **阻塞** | 7860 未監聽，無頁面可載入 |
| C2. 點擊回收筒按鈕、檢查確認文案、按取消 | **阻塞** | 同上；未呼叫任何 confirm，未送出任何 POST |
| C3. Console／Network 無本功能錯誤 | **阻塞** | 無頁面可觀測 |
| C4. 失敗時的錯誤呈現邏輯 | **阻塞** | 無服務可模擬，且不得觸發成功刪除 |
| D. 關閉分頁、停止本次啟動服務、復原狀態 | **已驗證（無需動作）** | 本次沒有成功建立任何分頁（`tabs.list` 回 `[]`），也沒有啟動任何服務，故無遺留進程或分頁可清理 |

## 7. 禁止項目遵守情形

- 是否實際觸發 recycle API（含成功或失敗 POST）：**否**。
- 是否碰觸、移動、刪除、覆蓋或改名任何正式 LoRA 模型：**否**。
- 是否按下 UI 確認刪除：**否**（連確認視窗都未出現）。
- 是否執行生圖／GPU 測試：**否**。
- 是否讀寫或清除 localStorage／使用者資料：**否**。
- 是否呼叫 Civitai 或其他外部 API：**否**。
- 是否修改 Windows 資源回收筒既有內容：**否**。
- 是否 Git 寫入：**否**。
- 是否修改產品程式碼：**否**。

絕對模型路徑、憑證與個人資料：本報告未記錄任何此類內容；唯讀橋接測試亦未在 live 環境取得路徑。

## 8. 程式碼修改

**沒有修改任何程式碼或測試。** 唯讀 investigations 未發現可在本階段確認的明確 blocker；唯一 blocker 是執行環境（shell）故障，不屬於本功能的程式問題，因此不修改產品程式碼。

## 9. 未完成項目、風險與建議下一步

1. 全部 live 驗收（B、C 章節）未完成：需在 shell 可用的環境重新執行本任務。
2. 服務 PID／重複 instance 無法確認；恢復 shell 後應先跑 `ui_control.ps1 -Action status` 與 port/process 檢查，再依既有流程啟動。
3. 建議下一步順序：修復 shell → 跑第 4 節基準 → 確認服務全關 → 啟動 ComfyUI（查日誌與 route）→ 啟動 Simple UI → 唯 readonly bridge 測試 → Chrome 分頁做按鈕／確認文案／取消與 Network／Console 檢查 → 停止本次啟動服務。
4. 每次都要遵守「不呼叫成功 recycle、不按確認、不碰正式模型」的底線；本報告所有未驗證項目都應在真實環境補做，不可用靜態檢查冒充。

## 10. 最終 Git 與環境狀態

- 無 Git 寫入（未 stage／commit／push／reset／restore／stash／checkout／clean）。
- `git status`、`git diff --check` 因 shell 故障未能執行；與開始時的差異僅為**新增本報告一個檔案**，其餘既有修改、未追蹤檔案與報告全部保留。
- 服務：7860／8188 仍舊未監聽（本次未啟動任何東西）；Chrome relay 連線中但沒有本任务建立的分頁。
