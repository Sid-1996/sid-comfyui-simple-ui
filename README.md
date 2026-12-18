# Sid-simple-ui：ComfyUI 簡易生圖介面

一個給「不想碰 ComfyUI 節點」的人用的單頁生圖前端。你把 ComfyUI 留在背景，改用這個頁面點標籤、按一顆生成鍵就有圖。

> 這是我自己日常在用、順手整理出來的公開版本。歡迎參考、自用或改造。

## 這個專案能做什麼

Sid-simple-ui 是 ComfyUI 的**外部極簡前端**，不是 ComfyUI 本身，也不是雲端代繪服務。

- 你連接的是**自己電腦上自行安裝與啟動的 ComfyUI**
- 生圖使用你自己的硬體、Checkpoint、模型與資源
- 不需要連接開發者的電腦，也不使用任何外部代繪服務
- 不需要學習 ComfyUI 的節點操作

> ComfyUI 必須由你自己安裝、啟動與管理；它的 Python、顯示卡驅動與模型請依 ComfyUI 官方文件準備，不屬於本專案。

## 主要功能一覽

介面維持「左邊標籤、中間舞台、右邊設定、底部一顆生成鍵」的單頁配置，但實際能做的事比看起來多：

| 功能 | 你可以怎麼用 | 需要額外準備嗎 |
|---|---|---|
| **Prompt／Tag 編輯與組裝** | 點中文標籤，或補上自己的描述；介面會自動對照成模型看得懂的英文標籤，並組好正面／負面提示詞 | 不用 |
| **品質詞管理** | 右欄勾選是否加入「masterpiece、best quality」這類品質詞；不用手動背關鍵字 | 不用 |
| **歷史提示詞與重複使用** | 每次生成的文字與設定會留在歷史裡；點歷史圖片就能把當時的提示詞、標籤、LoRA 再套回來修改 | 不用 |
| **歷史提示詞分類套用** | 從歷史挑一張，按分類逐項決定要套用或移除哪些標籤，可以先預覽差異再確認 | 不用 |
| **本機 LoRA 選取** | 讀取你 ComfyUI 裡已安裝的 LoRA，可同時選多個、各自調整權重，並管理觸發詞（Trigger Words） | 需先自行把 LoRA 放進 ComfyUI |
| **Civitai LoRA Explorer** | 在介面裡搜尋 Civitai 的公開模型、看版本與圖片；「不需要」先把模型下載回來才能瀏覽 | 需要網路；**不需要 API Key** |
| **模型版本與作者建議觸發詞** | 查看特定版本的建議觸發詞，自行決定是否加入你的 LoRA 觸發詞清單 | 需要網路 |
| **Personal API Key（選用）** | 可在右欄設定自己的 Civitai API Key，金鑰只存放在本機並可測試連線、隨時移除 | 不需要；基本生圖與公開探索都不用它 |
| **WD14 圖片反推** | 上傳圖片反推出標籤，再選擇性地加入目前選取 | 選用功能，公開版預設不含 |
| **自訂輸出目錄** | 在右欄指定 ComfyUI 的輸出資料夾，用來開啟資料夾與安全刪圖；設定後立即生效 | 只有用到刪圖／開資料夾時才需要 |

> 重點：**基本生圖完全不需要 Civitai 帳號或 API Key**。Civitai 相關功能都是線上的「選用探索」，本機 LoRA 則是你自己裝在 ComfyUI 裡的模型，兩者是不同的事。

## 系統需求

- Windows 桌面環境（建議 Windows 10 / 11）
- **Python 3.10 或更新版本**
- 已安裝並可自行啟動的 ComfyUI（任何安裝方式都可以，不限 Windows portable 版）
- 基本服務（含 `server.py`）只用 Python 標準庫，**不需 `pip install` 任何第三方套件**
- 前端使用原生 HTML / CSS / JavaScript，**不需要 Node.js、npm 或 Build System**
- 本專案主要在 **Windows** 上驗收。其他平台的靜態頁與代理原理上可用，但 LoRA 路徑重建、API Key 加密與「開啟圖片資料夾」是 Windows 專用；細節見 [`docs/agent-quickstart.md`](docs/agent-quickstart.md) 的「平台支援」一節

## 安裝與啟動

以下假設你已經自己安裝並啟動 ComfyUI，且它監聽 `http://127.0.0.1:8188`（ComfyUI 預設值）。這種情況不需要設定任何環境變數。

1. 取得程式碼。公開倉庫：<https://github.com/Sid-1996/sid-comfyui-simple-ui>。**放在任意資料夾都可以**（例如 `C:\sid-comfyui-simple-ui`）；有 Git 的話直接複製下面這行，PowerShell 與 CMD 通用：

   ```powershell
   git clone https://github.com/Sid-1996/sid-comfyui-simple-ui.git C:\sid-comfyui-simple-ui
   cd C:\sid-comfyui-simple-ui
   ```

   沒有 Git 也可以在 GitHub 頁面按 Code → Download ZIP，解壓縮後就是同一份程式碼。

2. 確認 Python 可以使用：

   ```powershell
   python --version
   ```

   如果系統回應找不到 `python`，可改用 Windows 的 `py` 啟動器，例如 `py --version`、`py server.py`。

3. 先啟動你自己的 ComfyUI，並確認它正在運行。

4. 在 Repo 目錄啟動 Sid-simple-ui：

   **PowerShell**

   ```powershell
   cd C:\sid-comfyui-simple-ui
   python server.py
   ```

   **CMD**

   ```cmd
   cd /d C:\sid-comfyui-simple-ui
   python server.py
   ```

5. 開啟瀏覽器：<http://127.0.0.1:7860>

6. 看到頁面後，在右欄選擇你已安裝的 Checkpoint、點幾個左邊的標籤，再按「生成」。**右欄清單是空的，先看下方「模型要放在哪裡」**（多半是模型沒放對資料夾）。

停止服務時，在該終端機按 `Ctrl + C`，或直接關閉該終端機視窗。

> 如果沒有設定 `COMFY_LAUNCH_CMD`，本介面**不會**猜你的 ComfyUI 安裝在哪裡，也不會自動啟動任何程式。請自己先啟動 ComfyUI。

## 如何連接自己的 ComfyUI

Sid-simple-ui 預設向本機 `http://127.0.0.1:8188` 連線。如果你的 ComfyUI 在不同 Port（例如 `8189`），啟動前設定 `COMFY_URL`：

**PowerShell**（設定與指令之間用分號；也可以拆成兩行分別執行）

```powershell
$env:COMFY_URL = "http://127.0.0.1:8189"; python server.py
```

**CMD（命令提示字元）**

```cmd
set "COMFY_URL=http://127.0.0.1:8189"
python server.py
```

注意事項：

- 只支援本機 loopback 位址：`127.0.0.1` 或 `localhost`。
- **不支援 LAN 或遠端 ComfyUI**（例如 `192.168.x.x` 或網域名稱）。
- 只寫到位址與 Port，不要加路徑、query 或 fragment。
- 環境變數只對目前終端機有效；重開視窗後需要重新設定。

## 基本操作說明

1. 右欄選擇你已安裝的 Checkpoint。
2. 左邊點標籤（建議 3～6 個），也可以用搜尋框找標籤。
3. 必要時在「補充描述」與「負面提示詞」補充自己的文字；右欄的品質詞開關可一併加入常用品質詞。
4. 可調整尺寸、張數、步數、CFG 與種子。
5. 按「生成」，進度會顯示在中間舞台；生成中可以取消。
6. 完成後結果會顯示在舞台上，並加入下方歷史縮圖。點縮圖可放大查看，並從那裡重複使用提示詞或做分類套用。

常用快捷鍵：

| 按鍵 | 功能 |
|---|---|
| `Ctrl + Enter` / `Cmd + Enter` | 生成 |
| `Esc` | 關閉視窗；生成中連按兩次才會取消 |
| `/` | 聚焦標籤搜尋框 |
| `?` | 顯示說明 |
| `←` / `→` | 在放大檢視中切換上一張／下一張 |

### 提示詞與標籤

- 中文標籤會自動換成模型看得懂的 Danbooru 英文標籤；你也可以直接在補充描述寫英文或中文。
- 品質詞（例如 `masterpiece`、`best quality`）由右欄開關統一管理，會放在提示詞前面，不需要自己手動加。
- 觸發詞（Trigger Words）是 LoRA 專用的，管理方式見下方「本機 LoRA」。

### 歷史提示詞與分類套用

- 每張生成結果都會保存當時的文字、標籤、尺寸與 LoRA 設定。點歷史縮圖可放大；在放大檢視裡可以「重複使用」把設定套回目前畫面。
- 「分類套用」會列出歷史與目前標籤的差異，讓你按分類勾選要加入或移除的項目，並可同時處理補充描述；確認前都可先預覽。

### 本機 LoRA（你自己的模型）

- 這裡的 LoRA 是**你已經放進 ComfyUI 的模型**。請先依 ComfyUI 的方式安裝，介面會自動列出可用清單。
- 可以同時選多個 LoRA，每個都能單獨調整權重；順序就是串接順序。
- 每個 LoRA 可以有自己的觸發詞。你可以自行輸入，也可以從 Civitai 版本資訊參考作者建議，再決定要不要自動加入提示詞；若某個模型不需要觸發詞，也有對應開關。
- 觸發詞會連同 LoRA 設定一起保存在歷史裡，所以舊圖重複使用時也能還原。

### Civitai LoRA Explorer（線上探索，選用）

- 這是在介面裡**搜尋 Civitai 公開模型**的功能，只讀取公開資訊、查看版本與作者建議觸發詞。
- 公開搜尋**不需要 API Key**，也不需要在本機先裝模型。
- 它和上面的「本機 LoRA」是兩件事：Explorer 用來找靈感與查資料；要實際生圖，仍須把模型安裝到你的 ComfyUI。
- 此功能需要網路；連不上時會顯示白話提示，不影響基本生圖。

### Personal API Key（選用）

- 右欄可設定你自己的 Civitai API Key，用來做本機安全保存與連線測試；你也可隨時移除。
- **金鑰只存在這台電腦**，不會放進瀏覽器儲存空間，也不會顯示在網址或一般設定裡。設定、測試、移除都只從本機頁面傳到本機服務，服務端只把它送到 Civitai 官方來驗證帳號。
- 若金鑰損壞或這台電腦無法讀取，介面會提示重新輸入，不會把內容印出來。
- **不需要 API Key 也能生圖、瀏覽公開模型或使用本機 LoRA。** 不設定時相關按鈕會顯示未設定，其他功能完全正常。

## Checkpoint、Workflow 與 LoRA

- Checkpoint 清單由 ComfyUI 動態提供，右欄下拉選單會列出你已安裝的模型。
- 基本生圖是一條固定流程（載入 Checkpoint → 文字編碼 → 取樣 → 解碼 → 存檔）；**當你選了 LoRA，介面會自動在流程中串上 LoRA 節點**，不需要你改 Workflow 或程式碼。
- 選 0 個 LoRA 時流程與原本完全相同；選 1 個或多個時，會依你設定的順序與權重依序串接，觸發詞則進入提示詞。
- 本 Repo 沒有附任何 Checkpoint 或 LoRA，你必須自行安裝符合 ComfyUI 的模型。

### 支援哪一種 Checkpoint

- **支援**：單一檔案的 Checkpoint（`.safetensors`，模型與 CLIP 在同一個檔案裡），例如 SD 1.5／Illustrious 系列。右欄清單直接來自 ComfyUI 的 `CheckpointLoaderSimple` 節點，生成流程也用同一個節點載入。
- **不支援**：需要另外組裝的模型架構。例如 Flux（`diffusion_models` 的本體 + 額外的 CLIP／T5／VAE），那要用到別的節點而不是 `CheckpointLoaderSimple`，這個介面的固定流程讀不到。
- **症狀**：右欄下拉是空的、或清單裡看不到你那個模型 → 先確認是不是放錯資料夾（見下一段），再確認是不是上面那種不支援的架構。
- LoRA 不受同樣限制：LoRA 清單直接來自 ComfyUI 原生的 LoRA 清單，ComfyUI 認得的 LoRA 都會列出；但架構不符的 LoRA 要到生成時才會報錯。

### 模型要放在哪裡

| 類型 | 預設資料夾（相對 ComfyUI 安裝目錄） |
|---|---|
| Checkpoint | `ComfyUI\models\checkpoints` |
| LoRA | `ComfyUI\models\loras` |

- ComfyUI 另外也會把「輸出資料夾」底下的 `checkpoints`、`loras` 一起算進搜尋路徑。
- 放完模型要**重啟 ComfyUI**（或等 ComfyUI 重新掃描），右欄清單才會出現新模型。
- **清單是空的時候，先去看上面這兩個資料夾**，再回頭確認架構是否被支援。

---

## 環境變數及進階設定


環境變數都要在啟動 `server.py` **之前**設定，重啟服務後才會生效。

| 變數 | 預設值 | 用途 | 什麼時候需要設定 |
|---|---|---|---|
| `COMFY_URL` | `http://127.0.0.1:8188` | 你的 ComfyUI 在哪裡 | ComfyUI 不在預設 8188 Port 時 |
| `COMFY_OUTPUT_DIR` | 未設定 | 刪圖與「開啟輸出資料夾」使用的目錄 | 只有你需要這兩個功能時 |
| `SIMPLE_UI_PORT` | `7860` | 本頁面的 Port（不是 ComfyUI 的 Port） | 7860 被佔用時 |
| `COMFY_LAUNCH_CMD` | 未設定 | 由本介面代為啟動 ComfyUI 的指令 | 想使用自動啟動時 |
| `SIMPLE_UI_LOG_DIR` | 見下方 | 診斷日誌目錄 | 想改日誌位置時 |
| `SIMPLE_UI_HISTORY_DB` | 見下方 | 歷史資料庫（SQLite）路徑 | 想改歷史資料庫位置時 |
| `SIMPLE_UI_HISTORY_BACKUP_DIR` | 見下方 | 歷史資料庫備份目錄 | 想改備份位置時 |
| `WD14_PY` / `WD14_WORKER` | 未設定 | EVA02 反推的 Python 與 Worker | 自行架設 WD14 時 |
| `WD14_VIT_PY` / `WD14_VIT_WORKER` | 未設定 | ViT v3 反推的 Python 與 Worker | 自行架設 WD14 ViT 時 |
| `WD14_TMP` | 見下方 | 反推暫存圖目錄 | 想改暫存位置時 |

另有僅供隔離測試用的 `CIVITAI_API` 與 `CIVITAI_DOWNLOAD_BASE`（把 Civitai 指向本機 mock），一般使用者**不要設定**；完整清單見 [`docs/agent-quickstart.md`](docs/agent-quickstart.md) 第 3.3 節。

### `COMFY_OUTPUT_DIR` 與圖片保存

- **不是基本生圖的必要條件**。不設定也可以生圖、看圖、載入歷史。
- 最簡單的做法是點右欄輸出設定的「設定資料夾」，貼上你的 ComfyUI 輸出資料夾完整路徑；設定後立即生效，不需要重開介面，下次啟動也會記住。若無法寫入保存設定，介面會明確告訴你「已生效但重啟後可能失效」，不會假裝已經永久保存。
- 也可以使用環境變數（適合自動化或進階使用者）。啟動時環境變數優先於介面儲存的設定；若環境變數有明確設定但路徑無效，會顯示錯誤且不回退到舊的保存設定（基本生圖仍可使用）。
- 必須指向**你的 ComfyUI 實際使用的輸出資料夾**，而且該資料夾必須已存在。
- 未設定時，「刪除圖片」與「開啟圖片資料夾」會停用。
- 為避免刪錯圖，刪除前會比較 ComfyUI 回傳的圖片內容與本機檔案；內容不一致時不會刪除，也不會移除歷史紀錄。
- **圖片本身由 ComfyUI 輸出到這個資料夾**，本 Repo 不保存任何生成圖片。

**PowerShell**（設定與指令之間用分號；也可以拆成兩行分別執行）

```powershell
$env:COMFY_OUTPUT_DIR = "C:\Users\YourName\ComfyUI\output"; python server.py
```

### `SIMPLE_UI_PORT`

預設 `7860`。若已被其他程式佔用：

**PowerShell**（設定與指令之間用分號；也可以拆成兩行分別執行）

```powershell
$env:SIMPLE_UI_PORT = "7861"; python server.py
```

然後開啟 <http://127.0.0.1:7861>。

### `COMFY_LAUNCH_CMD`（選用）

- 預設未設定；本介面**不會**猜測或啟動任何 ComfyUI。
- 只有明確設定時，當 ComfyUI 尚未連線、而介面需要代為啟動時，才會執行你指定的指令。你可以在生圖流程或狀態列觸發啟動；執行內容完全來自該設定。
- 指令寫成一個字串，含空白的路徑請用引號包住，例如：

  **PowerShell**（設定與指令之間用分號；也可以拆成兩行分別執行）

  ```powershell
  $env:COMFY_LAUNCH_CMD = '"C:\Path\To\Python\python.exe" "C:\Path\To\ComfyUI\main.py"'; python server.py
  ```

- 若同時設定 `COMFY_OUTPUT_DIR`，且指令中沒有 `--output-directory`，啟動時會自動附加該參數。
- 指令格式錯誤或啟動失敗時，介面會顯示明確原因。

### 資料與日誌位置

- 診斷日誌預設放在 `%LOCALAPPDATA%\SidSimpleUI\logs`。
- 反推暫存圖預設放在 `%LOCALAPPDATA%\SidSimpleUI\wd14-tmp`。
- 資料根目錄的優先順序是 `LOCALAPPDATA`、`APPDATA`、系統暫存目錄；若沒有 `LOCALAPPDATA`，會依序改用後兩者。
- 在介面設定的輸出資料夾路徑會存入上述資料根目錄的 `output_dir.txt`；若刪除該檔或換電腦，需要重新設定。若該檔無法寫入，介面會顯示「已生效但重啟後可能失效」，不會顯示為永久保存成功。
- 可用 `SIMPLE_UI_LOG_DIR` / `WD14_TMP` 改成自訂的**絕對路徑**；設定無效時，WD14 會回明確錯誤，日誌會退回預設位置，兩者都不會阻止基本服務啟動。
- 本程式只會使用上述設定的日誌與暫存目錄，不會掃描或清理其他位置的日誌及暫存資料；你自行指定的目錄仍會正常使用。

## WD14 反推功能（選用）

- 可以上傳一張圖，讓 WD14 反推出可能的標籤，再選擇性地加入目前選取；只會增量加入，不會覆蓋你原本選好的標籤或補充描述。
- 基本生圖**完全不依賴 WD14**；沒有 WD14 時，所有基本功能都正常使用。
- 公開 Repo **不包含完整的 WD14 Worker、模型與專用 Python 環境**。Clone 之後不能假設反推功能已經可用。
- 沒有設定 WD14 相關環境變數時，反推**不會啟動任何 Worker**，也不會尋找別處的資源；按「反推標籤」會顯示「尚未安裝或未完成設定」。
- EVA02 與 ViT v3 各自獨立；只設定其中一套，另一套仍會顯示未設定。
- 目前尚無公開的 WD14 安裝指引；一般使用者不需要設定任何 `WD14_*` 變數，直接忽略此功能即可。
- `WD14_TMP` 未設定時，暫存圖放在本機使用者資料目錄下，不會放在 Repo 或 ComfyUI 輸出目錄；背景清理只會刪除本程式產生且過期的暫存檔。

## 根目錄的控制台腳本（作者本機用，一般使用者不需要）

這三支只影響作者自己那台電腦的啟動流程，**公開使用者不需要執行它們**；一般情況直接跑 `python server.py` 就好。

| 腳本 | 做什麼 | 一般使用者要執行嗎 |
|---|---|---|
| `ui_panel.pyw` | 桌面控制台視窗（`pythonw` + tkinter，沒有命令視窗）：用按鈕啟動／關閉／重新啟動生圖介面；按 X 只關視窗，不會停止服務 | **不用**。內含開發者電腦的專屬路徑（Python、`ui_control.ps1`），直接執行會找不到檔案 |
| `ui_panel.ps1` | 同一個控制台的舊版 WinForms 實作，保留作備用 | **不用**。同樣內含開發者電腦的專屬路徑 |
| `ui_control.ps1` | 控制台的核心動作（`-Action start`／`stop`／`restart`／`status`，輸出 JSON），供上面兩個視窗呼叫；停止時比對完整路徑，避免誤關別的 `server.py` | **不用**。路徑寫死成開發者電腦上的 ComfyUI 與本專案位置 |

> 想停掉重複的 7860 服務，一般使用者直接在自己開的那個終端機按 `Ctrl + C` 即可。

---

## 常見問題與故障排除


| 狀況 | 可能原因與處理 |
|---|---|
| 執行 `python` 顯示找不到指令 | Python 未安裝或未加入 PATH；可改用 `py server.py`，或重新安裝 Python 並勾選加入 PATH。 |
| Port 已被佔用 | 7860 被其他程式使用；改設 `SIMPLE_UI_PORT` 並開啟對應網址。 |
| 頁面顯示 ComfyUI 沒連線 | ComfyUI 沒啟動，或 `COMFY_URL` 指向錯誤 Port；先啟動 ComfyUI，或確認 `COMFY_URL`。 |
| 顯示尚未設定啟動指令 | 這是正常的：本介面不會猜你的 ComfyUI 安裝位置，也不會在未設定時自動啟動。請先自行啟動 ComfyUI；若要讓介面代啟動，請設定 `COMFY_LAUNCH_CMD`。 |
| 啟動時出現 `COMFY_URL 設定錯誤` | 檢查是否寫成 LAN IP、少了 Port、或含額外路徑。 |
| 可以按生成，但不能刪圖 / 開資料夾 | 尚未設定輸出資料夾；請點右欄輸出設定的「設定資料夾」，貼上 ComfyUI 輸出資料夾路徑。設定後立即生效，不必重啟。 |
| Checkpoint 清單是空的 | 模型沒放對資料夾，或架構不被支援。把 `.safetensors` 放進 ComfyUI 安裝目錄下的 `models\checkpoints` 並重啟 ComfyUI；仍看不到就是該架構（例如 Flux）不在支援範圍。 |
| LoRA 清單是空的 | 請確認 LoRA 已依 ComfyUI 的方式安裝（預設放在 ComfyUI 安裝目錄下的 `models\loras`），且 ComfyUI 正在運行。 |
| Civitai 搜尋顯示連不上或請稍後再試 | 檢查網路連線；此功能需要對外連線，但不影響基本生圖。 |
| 反推標籤顯示尚未安裝 | 公開 Repo 不含 WD14 資源；基本生圖不受影響，可忽略此功能。 |

## 資料儲存、備份及解除安裝

### 資料儲存與備份

- 生成歷史、偏好設定與 LoRA 選擇存放在**瀏覽器**的儲存空間中。清除瀏覽器資料會讓這些設定與歷史消失，請事先留意。
- 個人 API Key 是例外：它存放在本機伺服器的資料目錄並加密保存，不進瀏覽器儲存空間。移除金鑰只會刪除本機紀錄；若要讓金鑰在 Civitai 端失效，請到 Civitai 帳號設定自行撤銷。
- 圖片本身由你的 ComfyUI 輸出，不在本 Repo 內。
- 更新前請先備份你自己修改過的檔案。若是 Git clone，可先執行 `git status` 檢查工作區；若有自己的修改，請另外備份，不要直接覆蓋或捨棄。

### 解除安裝

1. 停止你自己啟動的 Sid-simple-ui 程序（在終端機按 `Ctrl + C` 或關閉終端機）。
2. 刪除本 Repo 的資料夾即可。
3. **不要刪除你的 ComfyUI、模型、輸出圖片或其他資料**；它們不在本 Repo 內。

## 給 AI agent 與新開發者

如果你要讓 AI agent 或新來的開發者接手這個專案，請先讀 [`docs/agent-quickstart.md`](docs/agent-quickstart.md)。那份文件是一條端到端的上手路徑：前置條件與檢查清單、取得程式碼與啟動步驟、第一次成功的判定條件、常見失敗的白話排查、檔案地圖速查、資料契約與資料存放位置、測試與開發流程，以及修改這個前端時的紅線。

動手前建議先跑一次唯讀的環境自我檢查：

```powershell
python devtools/doctor.py
```

`devtools/doctor.py` 不會啟動或停止任何服務、不會修改任何檔案或設定、不會安裝任何東西，只會逐項回報「正常／需要注意／不影響」：Python 版本、ComfyUI 是否已連線、7860 埠號是否被占用、資料目錄是否可寫、瀏覽器端 localStorage 的注意事項等。可用 `--comfy-url` 與 `--ui-port` 覆寫檢查位址；`--no-network` 會跳過對 ComfyUI 的連線檢查，`--json` 方便程式解析。

程式碼修改規範請看 [`AGENTS.md`](AGENTS.md)。

---

## 授權與致謝

授權：Fair AI Public License 1.0-SD（詳見 `LICENSE`）。

> 若你要 fork 或改作本專案再散布：必須附上這份授權文字與對應的原始碼、保留原作者署名，且**不得**把授權改得更嚴格。細節見 [`docs/agent-quickstart.md`](docs/agent-quickstart.md) 第 7.4 節與 [`LICENSE`](LICENSE) 全文。

致謝：ComfyUI、NovelAI-tag-generator（標籤格式參考）。

> 如果你是 AI Coding Agent 或新來的開發者：先讀 [`docs/agent-quickstart.md`](docs/agent-quickstart.md)（端到端上手路徑，含唯讀自我檢查腳本 `devtools/doctor.py`），再讀 [`AGENTS.md`](AGENTS.md)（修改程式碼的規範）。一般使用者不需要閱讀這兩份文件。
