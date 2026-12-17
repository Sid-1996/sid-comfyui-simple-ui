# G1 Amora 同角色不同動作－實際生圖驗收紀錄

- 日期：2026-12-03（Asia/Taipei）
- 狀態：**阻塞，未進入正式服務啟動與生圖**
- 實際生成：**0 / 最多 4 張**
- 本報告僅記錄本次已完成的唯讀前置核對與阻塞原因；未宣稱 G1 通過。

## 1. 本次授權與實際執行範圍

使用者明確授權啟動正式 ComfyUI、Simple UI，最多生成 4 張，並執行真實瀏覽器操作、歷史保存與找回驗收。

本次實際執行：
- 確認設備連線、Repo／Branch／HEAD／Remote／Git 狀態。
- 讀取 readiness、既有 Amora A/B、官方版本交叉核對報告及 AGENTS 文件。
- 唯讀檢查 Amora LoRA、推薦來源圖片、History SQLite 對應紀錄。
- **未啟動服務、未操作瀏覽器、未生成圖片**：目前可用工具清單沒有專案要求的 OpenCode browse relay（status／navigate／snapshot／click／eval 等）工具。專案 AGENTS 明確要求使用使用者本機真正 Chrome 的 browse relay 驗收，不能用隔離瀏覽器或 HTTP 請求冒充真實瀏覽器驗收。缺少此工具時繼續執行會違反驗收方式，因此依停止原則中止。

## 2. Repo／Branch／HEAD／Remote／Git 狀態

- Repo：`C:\ComfyUI\simple_ui`
- Branch：`main`
- HEAD：`afbd60d84173fc72e70a49e06910f3d3d69748c2`
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- 上游狀態：`ahead 3`
- 起始 Git 狀態：1 個 tracked modified（`devtools/reports/README.md`）、41 個 untracked；無 staged。
- `git diff --check`：沒有 whitespace error；有既存 LF→CRLF 提醒。
- 本次沒有 Git 寫入；未 stage／commit／push／reset／restore／stash／checkout／clean。
- 本報告為本次唯一新增檔案。

## 3. 必讀文件與前置報告

- `C:\ComfyUI\AGENTS.md`：已讀取。
- `C:\ComfyUI\simple_ui\AGENTS.md`：已讀取。
- `devtools/LESSONS.md`：指定路徑不存在；根目錄 `LESSONS.md` 亦不存在。未自行建立。
- `devtools/reports/g1-same-character-different-actions-readiness.md`：已讀取。
- `devtools/reports/g1-real-generation-preflight.md`：不存在，故本次直接補做唯讀核對。
- `devtools/reports/amora-lora-real-generation-ab-test.md`：已讀取。
- `devtools/reports/amora-star-savior-official-crosscheck.md`：已讀取。

## 4. 唯讀素材核對

### 4.1 Amora LoRA

- 路徑：`C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\models\loras\Amora.safetensors`
- 大小：228,458,292 bytes
- SHA-256：`C46B816CB90118E85CE4CE7F857B24E9E918DF3ED9B6AE3930A61B6424F708F5`
- 與既有 A/B 報告中的 SHA-256 一致。
- metadata 的 `modelspec.architecture` 為 `stable-diffusion-xl-v1-base/lora`；沒有可供 UI 自動擷取的 trigger words metadata。
- 既有 A/B 實測已證明：Amora + Group 1 + weight 0.8 可喚起角色；只有 LoRA、沒有觸發詞時不能可靠喚起角色。

### 4.2 Group 1 觸發詞

既有 A/B 報告記錄的 Group 1 原文：

```
amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye,single hair bun, mole under eye,,mature_female
```

History SQLite 對推薦來源圖保存的 LoRA snapshot 亦包含 10 個個人觸發詞、weight 0.8、autoTrigger=true。該 snapshot 包含 `blue eyes` 與 `mature_female`，本次未改寫或刪減原始設定。

### 4.3 推薦來源圖片

- 路徑：`D:\ComfyUI_output\ui_2358be59-8874-4292-846a-54028eee7bfb_00001_.png`
- 檔案存在，大小 1,197,712 bytes。
- SHA-256：`9376A4EA2D68EE5DF87B232D1819247C3E078B727567D1C1D6CDDBBB4A142292B`
- PNG prompt graph 可讀；Checkpoint 為 `WAI-Nsfw-Illustrious-17.safetensors`，LoRA 為 Amora、weight 0.8，seed 1343787733，steps 25，CFG 6，sampler `dpmpp_2m`，scheduler `karras`，1024×1024，原圖 batch_size=2。
- SQLite 對應 generation 記錄存在，`sel_present=1`、`loras_present=1`；LoRA snapshot 與上列一致。
- **不適合直接當作乾淨中性站姿 R0**：來源 Prompt／標籤快照含大量成人與成人姿勢內容，且原始畫面不是乾淨中性站姿。若後續執行，應以已確認的角色觸發詞與固定外觀描述建立乾淨 R0，不可把來源圖整組原樣套用後只改 pose。

## 5. 服務狀態與停止原因

重新檢查時：
- ComfyUI：未啟動，8188 無監聽。
- Simple UI：未啟動，7860 無監聽。
- 未發現 ComfyUI／本專案 server.py 執行行程。
- 本次沒有啟動服務，因為目前工作環境無法呼叫專案指定的真實 Chrome browse relay；無法完成啟動後的真實 UI 煙霧測試、LoRA 面板確認、生成操作及 History UI 找回驗收。
- 未以 HTTP、隔離瀏覽器或直接呼叫 ComfyUI API 取代真實 Chrome 驗收。

## 6. 評分與驗收結果

| 項目 | 結果 |
|---|---|
| R0 中性站姿 | 未執行 |
| R1 站姿延伸 | 未執行 |
| R2 坐姿 | 未執行 |
| R3 跑步 | 未執行 |
| 角色一致性／動作正確性／差異／便利性 | 未評分 |
| 真實 Chrome UI 操作 | 阻塞：browse relay 工具不可用 |
| History UI 保存與找回 | 未執行 |
| 實際生圖張數 | 0 |

## 7. 未解決阻塞與下一步

1. 需要讓本次工作環境能使用專案 AGENTS 指定的 OpenCode browse relay 工具，並先確認 relay status 為 connected、Chrome browser 已連線。
2. `devtools/LESSONS.md` 不存在；本次沒有建立或修改文件。
3. 前置報告 `g1-real-generation-preflight.md` 不存在；本次已以唯讀方式補核對必要素材，但沒有把這視為先前 Agent 已交付。
4. 真正開始生成前仍需在 UI 中確認 Amora LoRA、weight 0.8、Group 1 觸發詞確實載入；若 UI 當前設定與歷史 snapshot 不一致，不得擅自寫入 localStorage 或永久設定。
5. 解決瀏覽器工具阻塞後，沿用本次授權範圍即可重新執行；最多 4 張，不需要重新擴大生圖張數授權。若需修改設定或程式，必須另行取得授權。

## 8. 最終 Git 狀態

本次沒有任何 Git 寫入。起始既存修改與未追蹤檔案全部保留；只新增本報告。

---

# 第二輪執行（2026-12-03 13:15～13:35）：正式服務啟動 ＋ 4 張實際生圖

> 追加說明：上方第 1～8 節是前一次執行的紀錄（當時因工作環境無法使用本專案指定的 browse relay 而阻塞）。本次執行**沒有覆蓋或刪改**那些內容，只在本檔末端追加本節；檔案路徑與版控狀態都沒有變動。

- 狀態：**完成**
- 實際生成：**4 / 4 張**（R0、R1、R2、R3）
- 驗收方式：使用者本機真實 Chrome（browse relay，`chrome-this-computer`），不是隔離瀏覽器、不是直接呼叫 ComfyUI API
- 服務：本次依授權啟動 ComfyUI 與 Simple UI，**驗收後保持運行**（未停止）

## 9. 開始前 Repo／Branch／HEAD／Git 狀態

| 項目 | 值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main [ahead 3]`） |
| HEAD | `afbd60d84173fc72e70a49e06910f3d3d69748c2`（`docs: modernize project and developer guides`，2026-12-02 18:50:20 +0800） |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| 上游差異 | ahead 3 / behind 0（`git rev-list --left-right --count HEAD...origin/main` → `3  0`） |
| 起始工作區 | 1 個 tracked modified（`devtools/reports/README.md`）＋ 43 個 untracked（含本報告與 `g1-same-character-different-actions-readiness.md`）；無 staged |
| 服務狀態 | ComfyUI 與 Simple UI **皆未啟動**（`ui_control.ps1 -Action status` → `{"Comfy":false,"UI":false,"ServerCount":0,"ComfyCount":0,"ForeignText":""}`；無任何 python 行程、7860/8188 無監聽） |
| 使用者工作 | 無。啟動前 `GET /comfy/queue` → `queue_running=[] queue_pending=[]` |

必讀文件：`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`、`代辦項目.md`（`11.1`、`12`、`13`）、`devtools/reports/g1-same-character-different-actions-readiness.md`、`devtools/reports/amora-lora-real-generation-ab-test.md`、`devtools/reports/amora-star-savior-official-crosscheck.md`。

- `devtools/LESSONS.md`：**不存在**（指定路徑與根目錄都沒有；本輪未建立）。
- `devtools/reports/g1-real-generation-preflight.md`：**不存在**（本報告第 7 節亦有相同記載）。

## 10. 服務啟動與瀏覽器驗收結果

| 項目 | 結果 |
|---|---|
| 啟動方式 | `powershell -NoProfile -File C:\ComfyUI\simple_ui\ui_control.ps1 -Action start`（官方控制台核心，同時啟動 ComfyUI 與 Simple UI） |
| ComfyUI | PID **2944**，`python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --output-directory D:\ComfyUI_output`，監聽 8188 |
| Simple UI | PID **11820**，`python_embeded\python.exe C:\ComfyUI\simple_ui\server.py`，監聽 7860 |
| 重複行程 | 無（`ServerCount=1, ComfyCount=1, ForeignText=""`）；沒有「多個 server.py 同時綁 7860」的已知問題 |
| Queue | 啟動前與 4 張生成完成後皆為空（未插隊、未殘留任務） |
| 瀏覽器 | `browse status` → `connected:true`、`chrome-this-computer`（extension 0.1.5）。所有操作都在使用者本機 Chrome 的 `http://127.0.0.1:7860/` 上完成 |
| UI 煙霧測試 | 狀態列「ComfyUI 已連線」；Console 錯誤 **0**（`pageConsole.read` → entries 為空）；`scrollHeight <= innerHeight` 且 `scrollWidth <= innerWidth` 皆成立（一屏不捲動未被破壞） |
| LoRA 面板 | `/api/loras` 正常列出本機 2 支（Amora、Star Savior - Serpang）；可加入、權重可調、觸發詞面板可編輯 |
| 歷史功能 | 歷史庫分頁正常；4 張新圖全部入庫並可在歷史庫第一頁依序找到 |

## 11. 固定條件（四輪完全一致）

| 項目 | 值 | 來源 |
|---|---|---|
| Checkpoint | `WAI-Nsfw-Illustrious-17.safetensors`（唯一可選） | `#ckpt` 選單 |
| LoRA | `Amora.safetensors`，weight **0.80**，順序第 1 | LoRA 面板 |
| 觸發詞（Group 1，10 詞） | `amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye, single hair bun, mole under eye, mature_female`，autoTrigger = on | LoRA 觸發詞面板逐字輸入 |
| Sampler / Scheduler | `dpmpp_2m` / `karras` | 固定 workflow（`app.js::wf()`） |
| steps / CFG | 25 / 6 | 進階設定 |
| 尺寸 / 張數 | 1024×1024 / **1** | 右欄（張數由原本的 2 改為 1，避免超過 4 張上限） |
| Negative | 現有預設 DEFAULT_NEG（未被改寫） | 負面提示詞欄 |
| Seed | **20261203**（R0 選定，R1～R3 沿用） | `#seed` |
| 品質詞 | 開啟（`masterpiece, best quality, amazing quality` 前綴） | `#q` |
| 固定標籤 | `solo, simple background, 1girl, full body` | 左側標籤庫 |
| 角色外觀描述 | **不手動加**，只靠 LoRA ＋ 觸發詞，避免與 LoRA 觸發詞互相干擾 | readiness 報告 `6.2 |

## 12. 逐輪紀錄

### 12.1 每輪操作

| 輪次 | 目標 | 到達方式 | 變動標籤 |
|---|---|---|---|
| R0 | 乾淨中性站姿（基準） | 清空原本的 39 個標籤與舊補充描述 → 加入 5 個固定標籤 → 張數 1、種子 20261203 → 生成 | — |
| R1 | 站姿延伸（回頭） | **從 R0 的歷史紀錄延伸**：歷史庫 → 第一張 → 燈箱「還原已保存的提示詞狀態」→ 確認 → 加 `looking back` → 生成 | ＋`looking back` |
| R2 | 坐姿 | **從 R1 的結果卡延伸**：結果卡「狀態還原」→ 移除 `standing`、`looking back` → 加 `sitting` → 生成 | −`standing` −`looking back` ＋`sitting` |
| R3 | 跑步 | **從 R2 的結果卡延伸**：「狀態還原」→ 移除 `sitting` → 加 `running` → 生成 | −`sitting` ＋`running` |

> 每輪生成前都開「完整提示詞」檢查，確認舊動作標籤已完全移除、沒有兩組互斥姿勢同時存在。
> **未使用**「只換姿勢」快捷預設：readiness 報告 `5.4 已指出該預設只移除 `pose` 分類，而成人姿勢詞屬 `adult`；本輪基準乾淨，採手動改標籤更能控制變因，也避開該已知限制。

### 12.2 生成參數與歷史紀錄驗證（唯讀查 SQLite）

| 輪次 | 檔案（`D:\ComfyUI_output`） | image_id | Seed | 差異標籤 | Prompt（前段） | 入庫 |
|---|---|---|---|---|---|---|
| R0 | `ui_159173ad-cfaf-47f7-8064-ec5266f8b4c4_00001_.png`（397,865 bytes） | `319c2e17382a260ee550233c` | 20261203 | `standing` | `masterpiece, best quality, amazing quality, solo, simple background, 1girl, standing, full body, amora, …` | `meta_source=ui_ingest` ✓ |
| R1 | `ui_3478a313-e704-4d5e-b6bf-27e57aa1a575_00001_.png`（396,164 bytes） | `4036253aea276784e84d7bc6` | 20261203 | ＋`looking back` | `… 1girl, standing, full body, looking back, amora, …` | ✓ |
| R2 | `ui_a37b087c-5a79-4dc9-b24e-418c7205d708_00001_.png`（719,584 bytes） | `c6f129191a4c2270614dbda1` | 20261203 | −`standing` −`looking back` ＋`sitting` | `… 1girl, full body, sitting, amora, …` | ✓ |
| R3 | `ui_29268c29-df22-484b-aac8-7baf2cc9ed96_00001_.png`（487,173 bytes） | `9d6cbfe1f016bd030228934e` | 20261203 | −`sitting` ＋`running` | `… 1girl, full body, running, amora, …` | ✓ |

四筆紀錄的 `ckpt / steps / cfg / sampler / scheduler / seed / batch_size / sel / loras（名稱＋權重＋10 個觸發詞＋autoTrigger）/ prompt_model_json` 皆核對一致且完整；`extra_raw` 為空；`generation.width/height` 為 NULL（見 `14 問題 3）。

### 12.3 歷史找回與延伸驗證（真實 UI）

- 重新整理頁面後，歷史庫第一頁前 4 張依序為 R3、R2、R1、R0（`GET /api/history` 以 `created_at DESC` 排序 ✓）。
- 燈箱對 R3：`分類替換` 按鈕可用且標題為「分類替換」（**不是**「分類替換（推定）」）→ `category_apply_source = original`，分類替換可完整使用。
- 燈箱對 R0：「還原已保存的提示詞狀態」可用，預覽顯示 Positive 完全一致、Negative 與 LoRA 由歷史取代、尺寸／步數／CFG／Seed／模型保留。實測還原後 `sel` 回到 5 個標籤、LoRA 回到 `Amora 0.80 觸發詞 10`、`seed` 仍是 20261203、`#pos` 為空、Negative 回到歷史值。
- 分類替換視窗的分類計數正確：角色特徵 圖2／現在2、姿勢動作 圖1／現在1、畫面構圖 圖1／現在1、背景場景 圖1／現在1；快捷預設「只換姿勢」等 8 顆都在。
- **「從上一輪結果繼續延伸」成立**：R1 由 R0 的歷史紀錄延伸、R2 由 R1 的結果卡延伸、R3 由 R2 的結果卡延伸，三次延伸後角色、LoRA 與觸發詞都完整保留。

## 13. 評分

角色一致性判準（LoRA Group 1 的可辨識特徵）：金髮、紫眼、單側遮眼髮束、單丸子頭＋黑色髮飾、眼下痣、藍色耳飾。

| 輪次 | 角色一致性 0-2 | 動作正確性 0-2 | 動作差異 0-2 | 操作便利性 0-2 | 小計 |
|---|---|---|---|---|---|
| R0 站姿 | **2**（6 項特徵全中） | **2**（直立全身站姿） | 不計（基準） | 1 | 5/6 |
| R1 回頭 | **2**（特徵全中） | **2**（回頭越肩） | **2**（與 R0 明顯不同） | 1 | 7/8 |
| R2 坐姿 | **2**（特徵全中） | **2**（跪坐在地） | **2** | 1 | 7/8 |
| R3 跑步 | **2**（特徵全中） | **2**（跨步奔跑） | **2** | 1 | 7/8 |

- 操作便利性只給 1 分的原因見 `14 問題 2：生成後新圖不會立刻出現在「最近」條與歷史庫，要重新整理頁面才能走歷史路徑找回；改用結果卡的「狀態還原」則是 1 鍵。
- 通過門檻（readiness 報告 `6.3）：角色一致性與動作正確性每輪皆 ≥1 ✓、總分 ≥6/8 ✓、操作便利性 ≥1 ✓ → **G1 通過**。

## 14. 問題歸因（UI 問題／Prompt 組合問題／模型限制）

| # | 現象 | 歸因 | 證據 |
|---|---|---|---|
| 1 | 四張的**服裝都不相同**（深紫長裙／白紫半透長裙／深紫上衣＋白短褲＋裸肩／酒紅上衣＋深色長褲） | **模型限制，不是 UI 缺陷** | 服裝沒有被固定成標籤，LoRA 依姿勢重建服裝。要固定服裝必須在 prompt 明確寫 clothing 標籤（例如 `black dress`、`long dress`），而 UI 已能加這類標籤 |
| 2 | 生成完成後「最近」條與歷史庫第一格仍是舊圖，新圖要**重新整理頁面**才出現 | **UI 缺陷** | `S.hist` 只由 `loadHistory()` 更新；ingest 成功後只呼叫 `renderHistory()`（app.js:1452-1460），新圖從未 push 進 `S.hist`；45 秒的 `syncGallery()` 只做 `/api/check` 存在性檢查、不重載列表。實測：R0 生成後 strip 首張仍是 `cea7d600…`，重新整理後首張才是 `319c2e17…` |
| 3 | 歷史卡顯示 `?×?`、燈箱顯示 `null×null` | **UI 資料缺陷**（readiness 報告 D1 已記錄） | 前端送 `w/h`（app.js:1443）、後端讀 `width/height`（history_db.py:815），四筆新紀錄 `generation.width/height` 皆 NULL |
| 4 | 觸發詞 `mature_female` 送進模型時變成 `mature female`（底線轉成空格） | **Prompt 組合層行為**（不影響本次喚起） | 完整提示詞視窗與 DB 的 `prompt` 都是 `mature female`，LoRA 快照仍保存原始 `mature_female`；角色仍被穩定喚起（4 張特徵一致） |
| 5 | 分類替換的「角色特徵」只有 `1girl`、`solo`，真正的角色（Amora）不在可替換範圍 | **產品語意限制** | Amora 身份來自 LoRA ＋ 觸發詞，存在 `ui.loras`、不屬 `sel`，分類替換不碰 LoRA。G2（不同角色相同姿勢）要換角色必須另外處理 LoRA |
| 6 | 「只換姿勢」快捷預設本輪未被使用 | **刻意避開** | readiness 報告 `5.4：該預設只移除 `pose` 分類，成人姿勢詞屬 `adult`。本輪基準乾淨且採手動改標籤，變因可控 |

## 15. 證據位置

| 證據 | 位置 |
|---|---|
| R0 / R1 / R2 / R3 圖片 | `D:\ComfyUI_output\ui_159173ad-….png`、`ui_3478a313-….png`、`ui_a37b087c-….png`、`ui_29268c29-….png` |
| 介面截圖（生成完成、LoRA 面板、歷史條） | `%TEMP%\g1_final_screen.png`（1123×826） |
| localStorage 變更前備份 | `%TEMP%\g1_ls_backup.json`（`sel`／`ui.extra`／`ui.loras`／`ui.settings`／`ui.gallery` 等 10 個 key） |
| 歷史資料庫 | `%LOCALAPPDATA%\SidSimpleUI\history.sqlite3`（唯讀查詢 `mode=ro`；4 筆新紀錄 `meta_source=ui_ingest`） |
| 瀏覽器分頁 | 使用者本機 Chrome 分頁 `tab 539270908`（`http://127.0.0.1:7860/?v=g1d`），本次結束時保持開啟 |

## 16. 未完成項目與風險

未執行（超出本次授權或前置未備妥）：

1. **G2（不同角色相同姿勢）** 與其他驗收項目：本次授權明確排除。
2. **參考圖／Image-to-Image 路徑**：本機沒有 clip_vision／photomaker 模型，程式也沒有 IPAdapter 節點 → 角色一致性只能靠 LoRA ＋ 觸發詞 ＋ 固定描述。
3. **「只換姿勢」快捷預設的真實套用**：刻意避開（理由見 `14 問題 6），其行為仍待專案決策。
4. **多 seed／多權重掃描**：本次只跑單一 seed 20261203，觀察限於「同 seed 換姿勢」，不等於跨 seed 的穩定性。
5. **服裝固定變體**：建議下一輪（可命名 `G1b`）在 prompt 固定 clothing 標籤後重跑，驗證「同角色＋同服裝＋不同姿勢」。

風險與注意事項：

1. **本機 localStorage 已被改動**（授權範圍內的 UI 操作）：`sel` 由原本 39 個標籤改為 G1 的 5 個標籤、`ui.extra` 清空、`ui.loras` 由空改為 Amora（0.80／10 個觸發詞）、`ui.settings` 張數 2→1、種子 -1→20261203。**原值已備份在 `%TEMP%\g1_ls_backup.json`**，需要時可還原；四張 G1 圖片與歷史紀錄不受影響。
2. **服務仍在運行**：ComfyUI PID 2944、Simple UI PID 11820，本次未停止（使用者未要求關閉）。要關閉請用桌面控制台「關閉生圖」。
3. **問題 2 是使用者可直接感受到的摩擦**：會讓「從上一輪結果繼續延伸」多出一次重新整理。建議修復方向：ingest 成功後把新 image 直接 unshift 進 `S.hist`，或在那時呼叫一次 `loadHistory(true)`。
4. **問題 3（尺寸不保存）** 讓歷史卡／燈箱顯示 `?×?`、`null×null`，長期會讓歷史無法重建當時尺寸。

## 17. 最終 Git 狀態

- HEAD `afbd60d84173fc72e70a49e06910f3d3d69748c2`、Branch `main`、`## main...origin/main [ahead 3]` —— **與開始時完全相同**。
- 本次沒有任何 Git 寫入（未 stage／commit／push／reset／restore／stash／checkout／clean）。
- 工作區仍為 1 個 tracked modified（`devtools/reports/README.md`，本次未觸碰）＋ 43 個 untracked；**沒有新增任何檔案路徑**——本報告檔本來就存在於 `devtools/reports/g1-real-generation-acceptance.md`，本次只在其末端追加第 9～17 節，未覆蓋前一次執行的任何內容。
- 唯一產生在專案外的檔案：4 張 PNG（`D:\ComfyUI_output`）、截圖與備份（`%TEMP%`）。

## 18. 一句話結論

**G1 通過**：以 Amora LoRA（0.80）＋ Group 1 觸發詞（10 詞）＋ 固定 seed 20261203，只改 pose 標籤，四輪（站姿 → 回頭 → 坐姿 → 跑步）都成功改變動作，且金髮／紫眼／遮眼髮束／單丸子頭＋黑色髮飾／眼下痣／藍色耳飾六項角色特徵在四張中全部成立，每輪 7/8 分；四張都已入庫、可在歷史庫找回、可從上一輪結果延伸。歸因清楚：**服裝漂移是模型限制**（服裝未固定）、**新圖要重新整理才出現在最近條／歷史庫是 UI 缺陷**（`S.hist` 未即時更新）、**歷史不記錄尺寸是資料缺陷**（`w/h` 與 `width/height` 欄位名不一致）。本輪只動到 UI 操作層的 localStorage（已備份），沒有改任何程式碼、沒有 Git 寫入。
