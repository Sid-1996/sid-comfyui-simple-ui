# Agent Quickstart — 從零把 Sid-simple-ui 架起來

> 給第一次接手的 AI Coding Agent（或新來的開發者）。目標是讀完這份文件，就能在一台乾淨的 Windows 機器上把這套「一頁式生圖工作流」架起來並跑出第一張圖，不需要再問人。
>
> 一般使用者請看 [`README.md`](../README.md)；本專案的開發規範請看 [`AGENTS.md`](../AGENTS.md)。
>
> **文件版本與時效**：本文件描述的是本倉庫 `main` 分支在 2026-12-18 的程式碼狀態（專案版本請看 Git 提交紀錄）。**本文件以現行程式碼為準；文件與程式不一致時一律以程式碼為準**，並請在同一次改動裡把文件修好。

---

## 0. 三十秒摘要

1. 這是一個**頁面**，不是整套服務：使用者自己裝 ComfyUI，本專案只提供一個前端頁面。
2. 跑起來只需要兩件事：本機有 **Python 3.10+**，以及**使用者自己啟動的 ComfyUI**。
3. 啟動只有一行：`python server.py` → 開 <http://127.0.0.1:7860>。
4. 一切都是本機的：沒有雲端、沒有 CDN、沒有第三方 Python 套件、沒有 build step。
5. 動手前先跑 `python devtools/doctor.py`（唯讀自我檢查），它會告訴你缺什麼。

---

## 1. 這是什麼專案、跟 ComfyUI 的關係

- **Sid-simple-ui 是 ComfyUI 的外部單頁前端**，不是 ComfyUI 本體，也不是任何雲端繪圖服務。
- 使用者自己安裝、自己啟動、自己維護 ComfyUI（含 Python、顯示卡驅動、模型、LoRA）。
- 本專案提供：單頁介面（點標籤、按一顆生成鍵）、一個本機靜態伺服器（`server.py`）、以及把瀏覽器請求轉發給 ComfyUI 的反向代理。
- **本 Repo 不包含**：ComfyUI、Checkpoint、LoRA、WD14 反推模型與其專用 venv、任何使用者資料、任何憑證。
- **可選功能現況**：探索中心可以匿名瀏覽 Civitai 公開模型（不需要 API Key）；程式碼內另有「下載並安裝」按鈕，會把模型下載並安裝進 ComfyUI 的 LoRA 目錄（需要對外網路，且只在本專案的 Windows 環境下可用）。不需要就忽略。
- 前端把提示詞、標籤、歷史等交給 ComfyUI 執行；**圖片由 ComfyUI 輸出到使用者的輸出資料夾**，本專案不保存圖片本體。

一句話：**使用者自己準備 ComfyUI 與模型，你只要把這個頁面架起來。**

---

## 2. 前置條件與檢查清單

| # | 條件 | 怎麼確認（都是唯讀） | 沒過怎麼辦 |
|---|---|---|---|
| 1 | Windows 桌面環境 | — | 本專案以 Windows 為主要目標平台（DPAPI、tkinter 等只在 Windows 成立） |
| 2 | Python 3.10 以上 | `python --version` | 升級 Python；或用 Windows 啟動器 `py server.py` |
| 3 | 使用者已安裝 ComfyUI | 使用者自己的安裝 | 請使用者依 ComfyUI 官方文件自行安裝；**不要**代裝 |
| 4 | ComfyUI 已啟動且在本機 | 開 <http://127.0.0.1:8188>，或跑 `python devtools/doctor.py` | 先請使用者啟動 ComfyUI；本專案不會自動猜位置（除非使用者自己設定 `COMFY_LAUNCH_CMD`） |
| 5 | ComfyUI 有 Checkpoint（單一檔案 `.safetensors`） | 右欄下拉有模型；或 doctor 的「ComfyUI 連線」段 | 把模型放進 ComfyUI 安裝目錄下的 `models\checkpoints` 再重啟 ComfyUI；見第 2.2 節 |
| 6 | 需要 LoRA 時才要 | doctor 會列出可用 LoRA 數量 | 把 LoRA 放進 ComfyUI 安裝目錄下的 `models\loras`；見第 2.2 節 |
| 7 | 7860 埠號可用 | doctor 的「Sid-simple-ui 埠號」段 | 被占用就設定 `SIMPLE_UI_PORT`（見第 3 節） |
| 8 | 資料目錄可寫 | doctor 的「資料目錄」段 | 檢查 `%LOCALAPPDATA%` 權限；多半不需要手動處理 |


> 「確認 ComfyUI 在跑」有兩種唯讀方式：直接開 <http://127.0.0.1:8188> 看它自己的介面；或跑 `python devtools/doctor.py`，它會用唯讀 GET 問 `/system_stats`、`/object_info/CheckpointLoaderSimple`、`/models/loras`。

# Agent Quickstart — 從零把 Sid-simple-ui 架起來

> 給第一次接手的 AI Coding Agent（或新來的開發者）。目標是讀完這份文件，就能在一台乾淨的 Windows 機器上把這套「一頁式生圖工作流」架起來並跑出第一張圖，不需要再問人。
>
> 一般使用者請看 [`README.md`](../README.md)；本專案的開發規範請看 [`AGENTS.md`](../AGENTS.md)。
>
> **文件版本與時效**：本文件描述的是本倉庫 `main` 分支在 2026-12-18 的程式碼狀態（專案版本請看 Git 提交紀錄）。**本文件以現行程式碼為準；文件與程式不一致時一律以程式碼為準**，並請在同一次改動裡把文件修好。

---

## 0. 三十秒摘要

1. 這是一個**頁面**，不是整套服務：使用者自己裝 ComfyUI，本專案只提供一個前端頁面。
2. 跑起來只需要兩件事：本機有 **Python 3.10+**，以及**使用者自己啟動的 ComfyUI**。
3. 啟動只有一行：`python server.py` → 開 <http://127.0.0.1:7860>。
4. 一切都是本機的：沒有雲端、沒有 CDN、沒有第三方 Python 套件、沒有 build step。
5. 動手前先跑 `python devtools/doctor.py`（唯讀自我檢查），它會告訴你缺什麼。

---

## 1. 這是什麼專案、跟 ComfyUI 的關係

- **Sid-simple-ui 是 ComfyUI 的外部單頁前端**，不是 ComfyUI 本體，也不是任何雲端繪圖服務。
- 使用者自己安裝、自己啟動、自己維護 ComfyUI（含 Python、顯示卡驅動、模型、LoRA）。
- 本專案提供：單頁介面（點標籤、按一顆生成鍵）、一個本機靜態伺服器（`server.py`）、以及把瀏覽器請求轉發給 ComfyUI 的反向代理。
- **本 Repo 不包含**：ComfyUI、Checkpoint、LoRA、WD14 反推模型與其專用 venv、任何使用者資料、任何憑證。
- **可選功能現況**：探索中心可以匿名瀏覽 Civitai 公開模型（不需要 API Key）；程式碼內另有「下載並安裝」按鈕，會把模型下載並安裝進 ComfyUI 的 LoRA 目錄（需要對外網路，且只在本專案的 Windows 環境下可用）。不需要就忽略。
- 前端把提示詞、標籤、歷史等交給 ComfyUI 執行；**圖片由 ComfyUI 輸出到使用者的輸出資料夾**，本專案不保存圖片本體。

一句話：**使用者自己準備 ComfyUI 與模型，你只要把這個頁面架起來。**

---

## 2. 前置條件與檢查清單

| # | 條件 | 怎麼確認（都是唯讀） | 沒過怎麼辦 |
|---|---|---|---|
| 1 | Windows 桌面環境 | — | 本專案以 Windows 為主要目標平台（DPAPI、tkinter 等只在 Windows 成立） |
| 2 | Python 3.10 以上 | `python --version` | 升級 Python；或用 Windows 啟動器 `py server.py` |
| 3 | 使用者已安裝 ComfyUI | 使用者自己的安裝 | 請使用者依 ComfyUI 官方文件自行安裝；**不要**代裝 |
| 4 | ComfyUI 已啟動且在本機 | 開 <http://127.0.0.1:8188>，或跑 `python devtools/doctor.py` | 先請使用者啟動 ComfyUI；本專案不會自動猜位置（除非使用者自己設定 `COMFY_LAUNCH_CMD`） |
| 5 | ComfyUI 有 Checkpoint | 右欄下拉有模型；或 doctor 的「ComfyUI 連線」段 | 把 `.safetensors` 放進 ComfyUI 的 `models/checkpoints` 再重啟 ComfyUI |
| 6 | 需要 LoRA 時才要 | doctor 會列出可用 LoRA 數量 | 把 LoRA 放進 ComfyUI 的 `models/loras` |
| 7 | 7860 埠號可用 | doctor 的「Sid-simple-ui 埠號」段 | 被占用就設定 `SIMPLE_UI_PORT`（見第 3 節） |
| 8 | 資料目錄可寫 | doctor 的「資料目錄」段 | 檢查 `%LOCALAPPDATA%` 權限；多半不需要手動處理 |

### 2.1 平台支援：以 Windows 為主

本專案是在 Windows 上開發與驗收的。`server.py` 只用 Python 標準庫，核心頁面在別的平台「可能跑得動」，但下面幾件事是 Windows 專用：

| 功能 | 非 Windows 的狀況 |
|---|---|
| 靜態頁、`/comfy` 代理、生成流程 | 程式碼本身沒有 Windows 專用依賴，原理上可用，但**未經官方驗證**，屬自行承擔 |
| 使用者資料位置 | 沒有 `LOCALAPPDATA`／`APPDATA` 時會退回系統暫存目錄（順序：LOCALAPPDATA → APPDATA → 暫存目錄） |
| Civitai 個人 API Key | 金鑰用 Windows DPAPI 加密，非 Windows 上 `server.py` 會直接回「只能在 Windows 上使用本機金鑰保護」 |
| 「開啟圖片資料夾」 | 呼叫 Windows 專用的 `os.startfile`，其他平台會失敗（回 500 `OPEN_FAILED`） |
| LoRA 路徑重建（`comfy_lora_paths.py`） | 是 Windows 唯讀實作；其他平台無法重建 LoRA 根目錄，LoRA 清單與「下載並安裝」會不可用 |
| `ui_control.ps1` / `ui_panel.pyw` / `ui_panel.ps1` | PowerShell 與 tkinter 桌面控制台，開發者電腦專用，其他平台不需要 |

> 其他平台的話：先照第 3 節把 `server.py` 跑起來，再用 `python devtools/doctor.py` 確認 ComfyUI 連線與埠號；把 LoRA 相關功能當成沒有即可。

### 2.2 支援的模型與模型資料夾

**支援什麼 Checkpoint**：

- 支援**單一檔案的 Checkpoint**（`.safetensors`，模型與 CLIP 在同一個檔案裡），例如 SD 1.5／Illustrious 系列。右欄清單直接來自 ComfyUI 的 `CheckpointLoaderSimple` 節點（`app.js` 讀 `/object_info/CheckpointLoaderSimple` 的 `ckpt_name`），生成流程也用同一個節點載入。
- **不支援**需要另外組裝的架構：例如 Flux（`diffusion_models` 的本體 + 額外的 CLIP／T5／VAE），要用到別的節點而不是 `CheckpointLoaderSimple`，這個介面的固定流程讀不到。
- **症狀**：右欄下拉是空的、或看不到你那個模型 → 先確認是不是放錯資料夾（下一段），再確認是不是上面那種不支援的架構。
- LoRA 不受同樣限制：清單直接來自 ComfyUI 原生的 LoRA 清單，ComfyUI 認得的 LoRA 都會列出；但架構不符的 LoRA 要到生成時才會報錯。

**模型放在哪裡**（相對 ComfyUI 安裝目錄）：

| 類型 | 預設資料夾 |
|---|---|
| Checkpoint | `ComfyUI\models\checkpoints` |
| LoRA | `ComfyUI\models\loras` |

- ComfyUI 另外也會把「輸出資料夾」底下的 `checkpoints`、`loras` 一起算進搜尋路徑。
- 放完模型要**重啟 ComfyUI**（或等 ComfyUI 重新掃描），右欄清單才會出現新模型。
- **清單是空的時候，先去看上面這兩個資料夾**，再回頭確認架構是否被支援。

---

## 3. 取得程式碼與啟動

### 3.1 取得程式碼

```bash
git clone https://github.com/Sid-1996/sid-comfyui-simple-ui.git
cd sid-comfyui-simple-ui
```

公開倉庫網址：<https://github.com/Sid-1996/sid-comfyui-simple-ui>。**放在任意資料夾都可以**（上面只是範例）。或直接下載 ZIP 再解壓縮。**不需要** `pip install` 任何東西：後端只用 Python 標準庫，前端沒有套件、沒有 build step。

### 3.2 啟動

```powershell
python server.py
```

預設監聽 <http://127.0.0.1:7860>。停止服務：在該終端機按 `Ctrl + C`。

### 3.3 常用環境變數（啟動前設定，重啟後生效）

| 變數 | 預設值 | 說明 |
|---|---|---|
| `COMFY_URL` | `http://127.0.0.1:8188` | 使用者的 ComfyUI 在哪裡。**只接受本機 `127.0.0.1` / `localhost`，且必須明確指定 port**，不可帶路徑、query、帳密；LAN 或遠端位址會被拒絕 |
| `SIMPLE_UI_PORT` | `7860` | 本頁面的埠號（不是 ComfyUI 的埠號） |
| `COMFY_OUTPUT_DIR` | 未設定 | ComfyUI 的輸出資料夾。只有「刪圖」「開啟圖片資料夾」需要；未設定時基本生圖照常 |
| `COMFY_LAUNCH_CMD` | 未設定 | 由本介面代為啟動 ComfyUI 的指令字串。不設定就**完全不會**自動啟動任何程式 |
| `SIMPLE_UI_LOG_DIR` | `%LOCALAPPDATA%\SidSimpleUI\logs` | 診斷日誌目錄 |
| `SIMPLE_UI_HISTORY_DB` | `%LOCALAPPDATA%\SidSimpleUI\history.sqlite3` | 歷史資料庫（SQLite）路徑 |
| `SIMPLE_UI_HISTORY_BACKUP_DIR` | `%LOCALAPPDATA%\SidSimpleUI\history_backups` | 歷史資料庫備份目錄 |
| `WD14_PY` / `WD14_WORKER` | 未設定 | 圖片反推（WD14 EVA02）的 Python 與 Worker 路徑，選用 |
| `WD14_VIT_PY` / `WD14_VIT_WORKER` | 未設定 | 圖片反推（WD14 ViT v3）的 Python 與 Worker 路徑，選用 |
| `WD14_TMP` | `%LOCALAPPDATA%\SidSimpleUI\wd14-tmp` | 反推暫存圖目錄，選用 |

| `CIVITAI_API` | `https://civitai.com/api/v1` | Civitai API 根路徑 | 只在隔離測試時覆寫成 mock；一般使用者不要設 |
| `CIVITAI_DOWNLOAD_BASE` | `https://civitai.com/api/download/models` | Civitai 模型下載來源 | 同上，僅供隔離測試 |

以上變數集中在 `server.py` 開頭定義。文件有沒有漏列，`python devtools/doctor.py` 的「文件一致性」檢查會幫你抓。

PowerShell 範例：（設定與指令之間用分號；也可以拆成兩行分別執行）

```powershell
$env:COMFY_URL = "http://127.0.0.1:8189"; $env:SIMPLE_UI_PORT = "7861"; python server.py
```

CMD 範例：（命令提示字元；`set` 用引號包住整個 `名稱=值`，避免值帶到尾端空白）

```cmd
set "COMFY_URL=http://127.0.0.1:8189"
set "SIMPLE_UI_PORT=7861"
python server.py
```

環境變數只對目前終端機有效，關掉視窗就沒了。

### 3.4 第一次跑之前先自我檢查（建議）

```bash
python devtools/doctor.py
```

doctor.py 是**唯讀**腳本：不會啟動或停止任何服務、不會修改任何檔案或設定、不會安裝任何東西、對 ComfyUI 只送唯讀 GET。它會逐項列出「正常／需要注意／不影響」：

| 檢查項 | 它在做什麼 | 不過代表什麼 |
|---|---|---|
| Python 版本 | 確認 >= 3.10 | 太舊，先升級 |
| 專案檔案 | 確認核心檔案都在 | clone 不完整 |
| ComfyUI 連線 | 唯讀問 `/system_stats`、讀 Checkpoint 與 LoRA 清單 | ComfyUI 沒開／埠號錯／沒裝模型 |
| Sid-simple-ui 埠號 | 測 7860 是否有人監聽，並辨識是不是本專案 | 被占用需改 `SIMPLE_UI_PORT` |
| 資料目錄 | 檢查 `%LOCALAPPDATA%\SidSimpleUI` 是否存在且可寫 | 歷史與日誌寫不進去 |
| ComfyUI 輸出資料夾 | 顯示環境變數與介面保存的輸出路徑 | 只有刪圖／開資料夾會受影響 |
| 瀏覽器 localStorage | 列出前端會用到的鍵與注意事項 | 屬提醒，不阻擋 |
| 選用功能 | WD14／Civitai Key 是否設定 | 選用，不影響基本生圖 |
| Node.js | 找不找得到 node | 只影響跑 `devtools` 的 JavaScript 測試 |

可覆寫檢查位址：

```bash
python devtools/doctor.py --comfy-url http://127.0.0.1:8189 --ui-port 7861
python devtools/doctor.py --json
python devtools/doctor.py --no-network   # 不對外連線，只做本機檔案、埠號與文件檢查
```

---

### 3.5 啟動、停止與日誌

- **前景啟動**（最常見）：在專案資料夾執行 `python server.py`，視窗會一直開著；按 `Ctrl + C` 或關掉視窗就會停止服務。
- **背景啟動**（想讓它自己待著）：Windows 上可用 `Start-Process python -ArgumentList "server.py" -WindowStyle Hidden`。但這樣沒有主控台可按 `Ctrl + C`，要停止時得自己用工作管理員結束那支 `python.exe`（或用 `Stop-Process -Id <PID>`）。
- **只跑一份**：`server.py` 在 Windows 上允許重複綁定同一個埠號，**同時開兩份 7860 會互相搶請求**（症狀是「改了程式卻沒生效」或路由突然 404）。改完程式碼請先確認舊的那份已關掉再開新的；`python devtools/doctor.py` 會告訴你 7860 目前有沒有人在聽。
- **日誌**：診斷日誌預設在 `%LOCALAPPDATA%\SidSimpleUI\logs`（可用 `SIMPLE_UI_LOG_DIR` 改）。畫面沒反應時先看這裡。
- **歷史資料庫**：`%LOCALAPPDATA%\SidSimpleUI\history.sqlite3`，備份在 `history_backups\`（可用 `SIMPLE_UI_HISTORY_DB` / `SIMPLE_UI_HISTORY_BACKUP_DIR` 改）。

---

## 4. 第一次成功的判定條件

### 4.0 第一次使用的必做清單

照順序做完這幾件，就算架好了（括號內為選用）：

- [ ] **1. 自己的 ComfyUI 已在跑**：開 <http://127.0.0.1:8188> 看得到它自己的介面。
- [ ] **2. 模型已就位**：至少一個 `.safetensors` 放進 ComfyUI 的 `models\checkpoints`；右欄下拉會自己列出來，**不需要手動輸入路徑**。
- [ ] **3. 選 checkpoint**：右欄下拉選一個（每次生圖都要用）。
- [ ] **4. 標籤從哪來**：左欄是中文分類（角色特徵、服裝配件、頭髮、場景、姿勢動作等），直接點就好；分類太多時按「更多分類 ▾」展開；要找特定標籤就用搜尋框（按 `/` 直接聚焦）。中文標籤會自動換算成模型看得懂的英文標籤。
- [ ] **5. 補充描述**：右下的「補充描述」可以自由寫，會排在標籤之後一起送出。
- [ ] （選用）**設輸出資料夾**：右欄輸出設定的「設定資料夾」貼上 ComfyUI 的輸出資料夾完整路徑；只有要用「刪圖」或「開啟圖片資料夾」才需要。
- [ ] （選用）**LoRA**：把 `.safetensors` 放進 ComfyUI 的 `models\loras`，介面會自動列出，可同時選多個並各自調權重。
- [ ] （選用）**成人內容**：需在設定裡主動開啟，預設不顯示。

三件事都成立才算「架好了」：

1. **頁面能開**：瀏覽器打開 <http://127.0.0.1:7860>，畫面出現「標籤庫 / 舞台 / 設定 / 生成鍵」四個區塊，且 Console 沒有紅字錯誤。
2. **ComfyUI 已連線**：右欄能看到自己的 Checkpoint 清單（清單來自 ComfyUI）；頁面狀態列沒有顯示「沒連線」。
3. **真的能產出一張圖**：右欄選一個 Checkpoint → 左邊點 3～6 個標籤 → 按「生成」→ 進度條走完 → 舞台上出現圖片 → 下方歷史縮圖也出現該圖。

可選的加分驗收（不影響成功判定）：

- 燈箱：點歷史縮圖能放大，`←` / `→` 可切圖。
- 取消：生成中按一次 `Esc` 不會中斷，連按兩次才取消。
- 一屏不捲動：頁面本身不應該有垂直或水平捲動（只有標籤庫與舞台內部可以捲）。

---

## 5. 常見失敗的白話排查

| 你看到的現象 | 真正原因 | 下一步按哪裡／做什麼 |
|---|---|---|
| 開 <http://127.0.0.1:7860> 整頁打不開 | server.py 沒跑，或 `python` 指令不存在 | 回到專案資料夾執行 `python server.py`；找不到指令就用 `py server.py` |
| 啟動時就報錯退出，訊息提到 `COMFY_URL 設定錯誤` | `COMFY_URL` 寫成 LAN IP、少了 port、多了路徑 | 改成 `http://127.0.0.1:<port>` 形式後重啟 |
| 終端機報「Address already in use」 | 7860 已被占用（可能是上一個 server.py 沒關乾淨） | 先關掉舊的；或設 `SIMPLE_UI_PORT=7861` 再開 <http://127.0.0.1:7861> |
| 頁面開得起來，但右欄沒有模型 | ComfyUI 沒啟動，或 `COMFY_URL` 指錯埠號 | 開 <http://127.0.0.1:8188> 確認 ComfyUI 活著；跑 `python devtools/doctor.py` 看診斷 |
| 按生成沒反應，ComfyUI 視窗沒動 | 提示詞或標籤是空的，或 checkpoint 沒選 | 右欄先選 Checkpoint，左邊至少點幾個標籤，再按生成 |
| 頁面一直顯示「尚未設定啟動指令」 | 這是正常設計：沒有 `COMFY_LAUNCH_CMD` 就不會自動啟動 ComfyUI | 請使用者自己先啟動 ComfyUI |
| 歷史／日誌寫不進去 | `%LOCALAPPDATA%\SidSimpleUI` 不可寫 | 跑 doctor 看「資料目錄」段；確認權限或改用其他帳戶 |
| 刪圖與「開資料夾」是灰的 | 尚未設定 ComfyUI 輸出資料夾 | 右欄輸出設定的「設定資料夾」，貼上 ComfyUI 的輸出資料夾完整路徑 |
| LoRA 清單是空的 | LoRA 沒放進 ComfyUI，或 ComfyUI 沒跑 | 放進 ComfyUI 的 `models/loras`，重啟 ComfyUI |
| 提示「反推標籤尚未安裝」 | 公開 Repo 不含 WD14 Worker 與模型 | 忽略；基本生圖不受影響 |
| Python 啟動就說語法錯誤 | Python 太舊（< 3.10） | 升級 Python |

---

## 6. 檔案地圖速查（以現行程式碼為準）

根目錄：

| 檔案 | 負責什麼 |
|---|---|
| `index.html` | 版面骨架：頂列、左側標籤庫、中間舞台、右側設定、底部動作列。同時決定 JavaScript 載入順序 |
| `app.css` | 全部樣式與設計 token（深紫主題）。字體只用系統字（微軟正黑體） |
| `app.js` | 主 orchestrator：生成流程、WebSocket 進度、取消、歷史、燈箱、LoRA／Civitai UI、快捷鍵、localStorage 讀寫 |
| `tags.js` | 標籤庫、選取與組裝、學習、個人統計與收藏、跨分頁同步。暴露 `window.Tags` |
| `dict.js` | 中文 → Danbooru 英文對照與 HTML 轉義。暴露 `window.Dict` |
| `prompt_core.js` | 純資料層：PromptModel v2 與 PromptComposer（**提示詞組裝的唯一入口**）。暴露 `window.PromptModel` / `window.PromptComposer` |
| `tag_categories.js` | 標籤分類表。暴露 `window.TagCategories` |
| `tag_semantics.js` | 標籤語意：canonical／alias／slot／互斥／來源權限。暴露 `window.TagSemantics` |
| `smart_swap_core.js` | 智慧換角（Smart Swap）的純規則 planner。暴露 `window.SmartSwapCore` |
| `lora_migration.js` | `ui.loras` v1→v2 的交易式遷移與安全備份。暴露 `window.LoraMigration` |
| `server.py` | 標準庫 HTTP 伺服器：靜態檔、`/comfy/*` 反向代理、`/ws` 隧道、全部 `/api/*` 路由 |
| `history_db.py` | SQLite 歷史資料庫（索引與 metadata 的唯一真相；圖片本體留在檔案系統） |
| `comfy_lora_paths.py` | Windows 唯讀重建 ComfyUI 的 LoRA 搜尋路徑（不下載、不碰 GPU） |
| `r18.json` | 成人標籤資料 |
| `assets/` | 介面圖片與 icon |
| `gen_assets.py` | 一次性產生介面素材的工具 |
| `ui_panel.pyw` | 桌面控制台視窗（pythonw + tkinter，沒有命令視窗）：按鈕啟動／關閉／重新啟動生圖介面，按 X 只關視窗。內含開發者電腦的專屬路徑，**一般使用者不需要執行** |
| `ui_panel.ps1` | 同一個控制台的舊版 WinForms 實作（保留備用）。內含開發者電腦的專屬路徑，一般使用者不需要 |
| `ui_control.ps1` | 控制台核心動作（`-Action start`／`stop`／`restart`／`status`，輸出 JSON），供上面兩個視窗呼叫；停止時比對完整路徑避免誤關別的 `server.py`。路徑寫死成開發者電腦的位置，公開使用者不可直接使用 |
| `.github/workflows/ci.yml` | CI：JS/Python 語法檢查與純資料測試（ubuntu + windows） |

JavaScript 載入順序（改動前先看相依關係）：

```
dict.js → prompt_core.js → tags.js → tag_categories.js → lora_migration.js → tag_semantics.js → smart_swap_core.js → app.js
```

其他目錄：

- `devtools/` — 測試工具與歷史報告；使用方式見 [`devtools/README.md`](../devtools/README.md)。
- `docs/` — 設計文件（本檔案即其中之一）。

後端路由一覽（都在 `server.py`，新增路由比照辦理）：`/api/status`、`/api/loras`、`/api/lora-meta`、`/api/history*`（列表／ingest／roots／搜尋／遷移等）、`/api/check`、`/api/delete`、`/api/reverse`、`/api/output-dir`、`/api/civitai/*`、`/comfy/*` 代理、`/ws` 隧道。

---

## 7. 資料契約與資料存放位置

### 7.1 瀏覽器端（localStorage）

| Key | 內容 | 備註 |
|---|---|---|
| `sel` | 已選標籤，元素為 `{ t: <英文標籤>, w: <權重> }` | 格式不可變更 |
| `combos` | 使用者儲存的標籤組合 | 格式不可變更 |
| `adult` | `"1"` / `"0"` | 成人標籤開關 |
| `showEn` | `"1"` / `"0"` | 顯示英文標籤 |
| `ui.extra` | 補充描述純文字（`#pos`） | **不得**回頭讀舊的 `pos` key |
| `ui.settings` | 偏好設定：checkpoint、尺寸、張數、品質詞開關、負面詞、種子等 | 格式需相容 |
| `ui.gallery` | 瀏覽器端歷史快取 | 歷史的正式真相在伺服器端 SQLite，這份是快取 |
| `ui.learnedTags` | 常用標籤學習 | 現行格式 `{general, positive, negative}`，仍相容舊陣列格式 |
| `ui.loras` | LoRA 狀態 v2：`{v:2, items:[...]}` | 每項含 `name`、`strength`、`personalTriggers`、`autoTrigger`、`enabled` 等 |
| `ui.loras.migrationBackup` | LoRA 遷移備份（`pending` 狀態不可自動清空） | |
| `ui.tagStats` | 個人標籤統計的**可重建**快照 | 真正的真相是 `ui.tagStats.evt.*` |
| `ui.tagStats.evt.*` / `ui.tagStats.fav.*` | 統計事件列與收藏 | 唯一真相來源 |
| `ui.moreCats` / `ui.selSortMode` / `ui.advOpen` | 簡單 UI 狀態 | |

其他隨手可見的鍵：`ui.genLog`（診斷環形緩衝，可丟棄）、`ui.moreCats` 等。

### 7.2 伺服器端（本機）

根目錄為 `%LOCALAPPDATA%\SidSimpleUI`（若沒有 `LOCALAPPDATA`，依序退回 `APPDATA`、系統暫存目錄）：

| 路徑 | 內容 |
|---|---|
| `history.sqlite3` | 完整歷史資料庫（索引與 metadata 的唯一真相） |
| `history_backups/` | 歷史資料庫備份 |
| `logs/` | 診斷日誌 |
| `output_dir.txt` | 介面裡設定的 ComfyUI 輸出資料夾路徑 |
| `lora_settings.json` | 瀏覽器 `ui.loras` 的整份副本（含作者建議觸發詞） |
| `civitai_suggestions.json` | Civitai 作者建議觸發詞快取 |
| `civitai_key.bin` | 個人 API Key（Windows DPAPI 加密）。**不在瀏覽器儲存空間**，也不進 URL／日誌 |

### 7.3 隱私紅線

- **使用者資料只在本機**：瀏覽器 localStorage 與 `%LOCALAPPDATA%\SidSimpleUI` 都是使用者自己的電腦上的資料。
- 公開 Repo **不含**任何使用者資料、生成圖片、憑證或含個人畫面的截圖。
- 提交前請確認：沒有把 localStorage 內容、API Key、圖片、含個人畫面的截圖、作者機器的絕對路徑寫進檔案。
- 產出的截圖若含個人畫面，留在本機、不要提交（專案 `.gitignore` 已排除 `devtools/reports/*.png`）。

---

### 7.4 授權與再散布（fork／改作前必讀）

本專案採 **Fair AI Public License 1.0-SD**（[`LICENSE`](../LICENSE)）。要點：

- 散布任何部分（**包含修改後的版本**）時，必須**同時附上這份授權文字與對應的原始碼**。
- 衍生作品必須用**同一份授權**，或用「允許這份授權所允許的一切」的授權；**不得**把授權改得更嚴格。
- 這份授權**不是自由軟體授權**（帶有與 Stable Diffusion 相容的 Prohibited Uses 條款）。要發布自己的版本，請先讀完 [`LICENSE`](../LICENSE) 全文。
- 非模型部分（也就是本專案的程式碼與文件）也可以選擇以 **GNU AGPL 3.0 或更新版本**發布，但 No Harm 與 No Liability 條款仍然適用。
- **要保留原作者署名與授權聲明**，不要把整份介面改名後當成自己的作品發布。
- 生成的圖片（output）不在這份授權的涵蓋範圍內，原作者對輸出不主張任何權利。

---

## 8. 測試與開發流程

### 8.1 語法檢查（每次改完必跑）

> 下列指令在 PowerShell、CMD、Git Bash 都能逐行直接貼上執行（沒有 shell 專屬語法）。

```bash
node --check app.js
node --check tags.js
node --check dict.js
node --check prompt_core.js
node --check tag_categories.js
node --check tag_semantics.js
node --check lora_migration.js
node --check smart_swap_core.js
python -m py_compile server.py history_db.py comfy_lora_paths.py
```

### 8.2 必跑的純資料測試（無瀏覽器、無服務、無 GPU）

```bash
node devtools/prompt_core_test.mjs
node devtools/prompt_integration_contract_test.mjs
node devtools/tag_semantics_test.mjs
node devtools/smart_swap_core_test.mjs
node devtools/lora_migration_test.mjs
node devtools/lora_core_test.mjs
node devtools/category_apply_test.mjs
node devtools/history_reuse_test.mjs
```

Python 端（Windows 上跑；用暫存目錄與獨立 SQLite，不碰正式資料庫）：

```bash
python devtools/history_db_test.py
python devtools/history_search_test.py
python devtools/test_output_dir_config.py
python devtools/static_serving_test.py
```

完整清單與各支測試的前置條件見 [`devtools/README.md`](../devtools/README.md)。

### 8.3 瀏覽器測試怎麼隔離

- 用**獨立 headless Chrome profile**（`devtools/cdp_lib.mjs` 會自建暫存 profile），**絕對不要**用使用者平常的瀏覽器資料。
- 用 **mock 服務**取代正式服務：`python devtools/lora_mock_comfy.py --port 18188`、`python devtools/lora_mock_civitai.py --port 18189`。
- 以隔離埠號起自己的 server：`COMFY_URL=http://127.0.0.1:18188 SIMPLE_UI_PORT=7861 python server.py`。
- 測完關掉自己開的分頁與服務，**不要**順手關掉使用者正在用的 7860／8188。
- 會真實生圖（佔 GPU）的測試要先取得使用者同意。

### 8.4 Agent 的操作紀律

- 改動前先讀程式碼；文件與程式不一致時**以程式碼為準**，並在交付時說明差異。
- 除非使用者明確要求，**不要**執行 `git add / commit / push`。
- 不要啟動或停止使用者正在跑的 ComfyUI、`server.py` 或 WD14 Worker。
- 不要安裝／升級相依套件，不要碰使用者的瀏覽器資料、本機設定與使用者資料夾。

---

## 9. 修改這個前端時的紅線

1. **不改資料格式契約**：`sel` / `combos` / `adult` / `showEn` 與所有 `ui.*` 鍵的欄位與語意都要相容；舊資料必須仍能讀。
2. **原生 HTML / CSS / JS**：不用框架、不用 build step、不用外部 CDN、不用外部字型。字體用系統字。
3. **後端只用 Python 標準庫**：不引入第三方 Python 套件；本專案要求 Python 3.10+。
4. **介面用繁體中文**，文案要白話，錯誤訊息要告訴使用者「下一步按哪裡」。
5. **不提交使用者資料**：生成圖片、localStorage 內容、API Key、含個人畫面的截圖、作者機器的絕對路徑，都不能進公開 Repo。文件裡的路徑一律用佔位符或通用寫法。
6. **提示詞組裝只走 `PromptComposer.compose()`**，不要在 `app.js` 另寫一套。
7. **一屏不捲動**、**hover 不改變元素尺寸**（英文標籤展開曾造成無限閃爍）。
8. 圖示用 inline SVG（stroke 1.75），不要用 emoji 當功能圖示。
9. 不要讓前端直連 `ws://127.0.0.1:8188`：ComfyUI 有同源檢查會回 403；一律走同源 `/ws` 隧道。
10. **改作與散布要守授權**：衍生作品須附上 `LICENSE` 與對應原始碼、保留作者署名、不得改成更嚴格的授權（見第 7.4 節）。

---

## 10. 疑難雜症先看哪裡

| 你的狀況 | 看這裡 |
|---|---|
| 我是使用者，只想生圖 | [`README.md`](../README.md) |
| 我要改程式 | [`AGENTS.md`](../AGENTS.md) + 本檔 |
| 我要知道測試怎麼跑、隔離怎麼做 | [`devtools/README.md`](../devtools/README.md) |
| 我要看設計決策 | [`docs/`](../docs) 底下各設計文件 |
| 環境有問題 | `python devtools/doctor.py` |
