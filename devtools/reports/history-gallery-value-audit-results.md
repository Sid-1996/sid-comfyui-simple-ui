# 舊 Gallery 唯讀盤點結果（實際資料）

- 性質：**唯讀盤點**。未遷移、未 retry、未 rescan、未建立正式 DB、未修改 localStorage／正式設定／使用者資料、未啟動正式 Simple UI 或 ComfyUI、未執行任何 Git 寫入操作。
- 資料來源：原 Origin `http://127.0.0.1:7860` 的 localStorage，由本機 `%TEMP%` 內一次性 HTTP 服務提供的盤點頁，透過 Browse MCP（使用者本機 Chrome）讀取。
- 隱私：Prompt／Negative／LoRA trigger 原文**从未離開瀏覽器**。瀏覽器端用 Web Crypto SHA-256 雜湊後，只把雜湊值與結構性統計送到本機 temp server；本報告不含任何原文。

## 1. 執行方式與隔離

| 項目 | 實際結果 |
|---|---|
| 必讀文件 | `C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md` 已讀 |
| CodeGraph | 任務開始先跑 `codegraph status`：`Pending Changes: Added 4 / Modified 2`。唯讀任務**未**執行 `codegraph sync`，索引視為可能過期，僅供參考 |
| 臨時工具位置 | `%TEMP%\gallery-audit-7860\`（`audit_server.py` + `audit.html`），Repo 外、完成後已刪除 |
| 7860 事前檢查 | 啟動前 `Get-NetTCPConnection -LocalPort 7860` 無任何連線／監聽，確認空閒才啟動 |
| 臨時服務 | Python 標準庫 `ThreadingHTTPServer`，僅綁 `127.0.0.1:7860`；只提供 `GET /__audit` 與 `POST /__audit/submit`，其他路徑（含正式 `index.html`／`app.js`）一律 404 |
| 服務日誌 | 只有 `GET /__audit` 200、`POST /__audit/submit` 200、`GET /favicon.ico` 404；**沒有**任何正式 API、`historyBootstrap()` 或 `/api/*` 請求 |
| 瀏覽器 | `browse status` = connected（`chrome-this-computer`）；盤點頁以 Browse MCP 開啟並讀取，結束已關閉該分頁 |

## 2. localStorage 實際狀態

| Key | 是否存在 | 原始字串長度 | 解析結果 |
|---|---|---|---|
| `ui.gallery` | 是 | 14,005 字元 | JSON 陣列，6 筆，解析成功 |
| `ui.historyPending` | 否 | 0 | 無此 key（`null`） |
| `ui.historyMigration` | 否 | 0 | 無此 key（`null`） |

> migration marker 不存在，代表這 6 筆舊 gallery **尚未**被標記為已遷移；pending 也完全沒有積壓。

## 3. Gallery 統計（6 筆）

### 3.1 筆數與重複

| 指標 | 數值 |
|---|---|
| 總筆數 | 6 |
| 唯一 filename / url | 6 / 6 |
| 重複（filename / url / 內容簽章） | 0 / 0 / 0 |
| 內容簽章定義 | SHA-256(正規化 prompt hash + 正規化 neg hash + seed + filename) |

### 3.2 欄位完整度

| 欄位 | 存在 | 非空 |
|---|---|---|
| `url`、`filename`、`seed`、`w`、`h`、`sel`、`extra`、`neg`、`prompt`、`loras`、`at` | 6/6（全部 11 個欄位） | — |
| `prompt` / `neg` / `extra` / `sel` | — | 6/6 |
| `loras` | 6/6 | **0/6**（6 筆都是空陣列） |

### 3.3 Prompt / Negative / extra 字元數分布

| 欄位 | min | max | 平均 | p50 | p90 | 分布 |
|---|---|---|---|---|---|---|
| `prompt` | 661 | 680 | 670.8 | 672 | 679.5 | 6 筆全在 501–1500 區間 |
| `neg` | 248 | 248 | 248 | 248 | 248 | 6 筆全在 201–500 區間 |
| `extra` | 140 | 140 | 140 | 140 | 140 | 6 筆全在 51–200 區間 |

`neg` 與 `extra` 六筆完全相同；`prompt` 有 4 種不同內容（6 筆共 4 個不同 hash）。

### 3.4 sel / 標籤

- 每筆 39–40 個標籤（平均 39.5，中位數 39.5）。
- 結構有效（`{t: string, w: number}`）共 **237/237**，全部有效。

### 3.5 LoRA

- 6 筆的 `loras` 皆為空陣列：LoRA 數量 0–0，權重樣本數 0。
- `name` / `display` / `strength` / `personalTriggers` / `autoTrigger` / `noTriggerNeeded` 等 snapshot 欄位出現次數全為 0。
- 結論：這批舊資料**沒有任何 LoRA 或 trigger word 需要保留**。

### 3.6 時間與圖片路徑

| 項目 | 數值 |
|---|---|
| `at` 範圍 | 2026-11-27 03:06:16 ~ 03:11:57（+08:00），時間跨度 340.6 秒 |
| 圖片路徑存在 | **6/6 存在**於 `D:\ComfyUI_output`，缺失 0，未檢查 0 |
| `url` 格式 | 6/6 皆為有效的 `/comfy/view?filename=...&subfolder=...&type=...` |

> 圖片存在性是用本機檔案索引比對（ComfyUI 未啟動，無法走 `/api/check` 的 `HEAD /view`）；此為盤點用的存在性證據，不取代正式 UI 的 `/api/check` 判斷。

### 3.7 Pending

- 0 筆；key 不存在。無 `why` 分布、無 `generation_id`、無 payload 欄位可統計。

## 4. PNG metadata 與 Gallery 重複程度（雜湊比對）

比對方式：讀取每筆對應 PNG 的 `prompt` tEXt chunk（ComfyUI SaveImage 寫入的 API prompt JSON），從 KSampler 的 `positive` / `negative` 連結取出 CLIPTextEncode 的文字，以 SHA-256 比對； LoRA 以 `lora_name` 的 hash 集合比對；seed／尺寸／權重直接比對數值。**全程不輸出文字原文**。

| 比對項目 | 結果 |
|---|---|
| 有 `prompt` chunk 且解析成功 | 6/6（無解析失敗） |
| 正面 prompt：完全一致 / 正規化後一致 | 6/6 / 6/6 |
| 負面 prompt：完全一致 / 正規化後一致 | 6/6 / 6/6 |
| seed 一致 | 6/6 |
| 尺寸 (w,h) 一致 | 6/6 |
| LoRA 集合一致（兩邊皆空） | 6/6 |
| 可比欄位命中率 | **30/30 = 100%** |

**PNG 獨有、Gallery 沒有**：`steps`、`cfg`、`sampler_name`、`scheduler`、`ckpt_name` 等生成參數（6/6 具備）。

**Gallery 獨有、PNG 沒有**：結構化 `sel`（39–40 組標籤＋權重）、`extra`（140 字補充描述）、`at`（建立時間戳）。PNG 只存組裝後的最終 prompt 文字，無法還原原本選了哪些標籤與權重。

## 5. 遷移價值結論：**部分（低優先）**

- 6 筆資料完整、無重複、圖片全在，但集中在同一個 5 分 40 秒的時段，且**完全沒有 LoRA**。
- 核心生成資訊（正／負 prompt、seed、尺寸）與 PNG metadata **100% 重複**，即使不遷移也能從圖片.metadata 還原；PNG 還多了 steps/cfg/sampler/ckpt。
- 真正只有 Gallery 才有的，是 `sel`（標籤＋權重）、`extra`、`at` 三類結構化／時間資訊。這部分不遷移就會遺失。
- 因此不是「全部值得」（大部分 redundant），也不是「不值得」（仍有 PNG 沒有的結構化資料）：**部分值得，但優先順序低**。

**建議**

1. **不另寫遷移工具**。專案既有 `historyBootstrap()` → `/api/history/migrate` 的一次性遷移路徑已可處理這 6 筆；本次盤點刻意沒有觸發它。
2. 下次正式開啟 UI 時讓既有流程自動遷移即可。在 `ui.historyMigration` 出現 `status:"done"` 之前，**不要清空 `ui.gallery`**。
3. 若 SQLite 歷史庫已由其他來源涵蓋這 6 筆，可不額外搬移；`ui.gallery` 保留作為安全備份即可。

## 6. 服務停止與環境確認

| 項目 | 結果 |
|---|---|
| 臨時服務 PID | 8104（`C:\Users\user\AppData\Local\Programs\Python\Python313\python.exe ...\gallery-audit-7860\audit_server.py`） |
| 監聽 | 僅 `127.0.0.1:7860`，OwningProcess = 8104 |
| 停止 | `Stop-Process -Id 8104 -Force`；`ProcessStillAlive = false` |
| 7860 釋放 | `Port7860Connections = 0`（無任何連線或監聽） |
| 臨時檔案 | `%TEMP%\gallery-audit-7860\` 已整目錄刪除，`TempDirExists = false` |
| 8188 / ComfyUI | 未啟動、未停止、未修改；盤點期間亦未監聽 |
| 正式 UI / WD14 Worker | 未啟動、未停止、未修改 |
| Git | 只新增本報告；其餘既有 modified / untracked 檔案完全未動；無 commit／stage／push／reset／checkout／clean |
| 資料外洩 | 無原始 Prompt／Negative／trigger word 進入聊天、報告或外部服務；雜湊比對全在本機完成 |
