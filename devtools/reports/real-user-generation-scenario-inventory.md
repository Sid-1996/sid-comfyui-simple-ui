# 真實使用者自架與產圖工作流待辦盤點

- 日期：2026-11-28（Asia/Taipei）
- 任務性質：唯讀調查；只新增本報告，不修改程式、測試、設定、正式服務或使用者資料；不執行 Git 寫入。
- 調查來源：本機 `devtools/reports/` 中的 Open-Source Readiness Phase 2B/2C/3/3R1 系列、`history-creative-workflow-audit.md`、`history-library-p0-implementation.md`、History Library slim design / activation readiness，以及兩份 LoRA 真實生圖 A/B 報告。
- 分類：已驗證＝報告有實際測試或直接原始碼查證；Agent 回報＝報告記載但本輪未重跑；未驗證＝來源明確說未執行；推論＝由多份報告對照得出。

## 1. 結論摘要

原先「真實使用者需求模擬」分成兩條不同主線：

1. **開源使用者自架與基本產圖（2026-11-23）**：Phase 2B/2C 完成多輪實作；Phase 3R1-V 使用公開 Repo 全新 Clone、隔離 Python、Mock ComfyUI、隔離 Port 與真實瀏覽器，完成部署及基本生成流程驗證。這證明隔離環境下的 HTTP/WS/前端流程可運作，但不是連接真實 ComfyUI 或 GPU 的獨立使用者端到端生圖。
2. **歷史圖片與創作工作流（2026-11-28）**：唯讀調查提出 A–H 八種情境；其後 P0 History Library 已實作 SQLite 歷史庫、分頁、舊 Gallery 遷移、讀圖、重掃與 Root 管理，S1–S5 及 last_scan_at 修正亦已完成。但 P0 實作報告明確排除正式生圖與正式瀏覽器驗收；八種情境不能一概視為已完成。

另有兩份真實 LoRA A/B 生圖報告，證明特定 LoRA 在特定模型、seed、參數下確實參與推論；這是局部真實生圖驗證，不等同於完整開源新使用者部署驗收。

## 2. 開源自架與基本產圖（Phase 2B–3R1）

### 2.1 已完成且有報告證據

- Phase 2B-1：WD14 不再是基本服務啟動必要條件；隔離測試 14/14。未做真實 WD14 推論或正式 ComfyUI 生圖。
- Phase 2B-2：新增 `COMFY_URL`，HTTP、狀態檢查、WebSocket 共用設定；只允許 loopback，支援同機任意 Port，不支援 LAN/遠端。
- Phase 2B-3：另有獨立實作報告，Phase 2C implementation 報告記載其後端 41/41、前端 23/23 回歸通過。
- Phase 2C：README 安裝啟動說明、WD14 錯誤分類、Port 提示修正；18/18 README/Port 隔離測試、10/10 WD14 前端測試。
- Phase 3：最初公開部署隔離測試發現開發者路徑依賴及 WebSocket handshake bytes 問題，故當時不能通過。
- Phase 3R1-R：修正 WD14 暫存路徑安全與日誌失敗不應取消使用者啟動指令。
- Phase 3R1-V：公開 Repo 全新 Clone（HEAD `d7e3fe7c...`）、Python 3.13.15、兩個 Mock ComfyUI、獨立 Port、隔離 LOCALAPPDATA/APPDATA/TEMP。報告記載：
  - 靜態/隔離測試 65/0。
  - HTTP 整合 19/0（無輸出目錄）及 24/0（有輸出目錄）。
  - WebSocket 六種模式逐 byte 驗證通過。
  - 真實瀏覽器對 Mock 完成按生成、讀 history、顯示結果圖；console 0 錯誤。
  - 開發者 logs/tmp/tools snapshot 前後 IDENTICAL。
- Phase 3R1-V-R：修正靜態檔案路徑字串前綴漏洞及 README Python 版本敘述；隔離 HTTP 路徑安全 19 pass，HTTP 回歸 8 pass，語法與 diff-check 通過。

### 2.2 仍不能宣稱完成的驗證

以下在上述報告中明確列為未執行或未驗證：

- 全新 Windows 使用者帳號／非管理員帳號實際安裝部署。
- 在獨立使用者環境連接其自己的真實 ComfyUI，實際完成 GPU 生圖。
- 真實 ComfyUI WebSocket 首幀時序（Mock 已測多種模式，但不是實際 ComfyUI）。
- 真實 WD14 Worker 推論。
- 跨 LAN/遠端 ComfyUI（Phase 2B-2 明確只支援 loopback）。
- 不同 Windows 環境／權限配置的實際部署差異。

因此，Phase 3R1-V 的「核心驗收目標達成」應精確解讀為：乾淨 Clone 的隔離 Mock 部署與瀏覽器基本生成流程通過；不能升格成真實外部使用者已完成 GPU 生圖。

## 3. 歷史圖片與創作工作流 A–H

來源：`history-creative-workflow-audit.md` §8–§18。該報告是唯讀程式碼與 UX 分析，沒有執行生圖、WD14、GPU 或正式瀏覽器測試。

| 情境 | 原始需求 | 盤點結果（結合後續 P0 / S1–S5） |
|---|---|---|
| A 角色創作 | 從歷史取角色，換服裝/姿勢/場景 | 分類套用 Model B 已實作；角色分類候選分層已有後續實作紀錄。真實創作結果未做端到端驗證。 |
| B 構圖迭代 | 保留姿勢/構圖/背景/服裝，只換角色 | Model B 的歷史為基底、目前內容替換選取分類已實作；仍需真實使用情境驗證文案與結果是否符合心智模型。 |
| C 圖片反推 | 對目前/剛生成/歷史圖片直接 WD14 | WD14 選檔/拖曳/貼上流程已存在；原調查指出結果卡/燈箱缺少直接「反推這張」入口。未找到該入口已完成的證據。 |
| D 跨圖素材組合 | A 圖角色 + B 圖服裝 + C 圖姿勢 | 原調查指出歷史來源缺少增量加入；只有手動 copy 或下載後 WD14。未找到歷史增量加入已完成的證據。 |
| E 歷史搜尋 | 依日期、Prompt、檔名找圖 | History Library P0 已加入後端分頁與 q API；P0 報告仍記載前端尚無搜尋框，屬 P1。日期分組/日期篩選亦未找到完成證據。 |
| F 版本探索 | 從既有結果延伸並建立版本關聯 | 原調查建議可選 parent 欄位；未找到已實作證據。 |
| G 品質/光影探索 | 在分類套用中分開品質詞與光影詞 | 原調查列為 P1 UX 建議；未找到後續完成證據。 |
| H Prompt 比較 | 唯讀比較歷史與目前 Prompt | 原調查建議燈箱比較入口，且必須不 commit；未找到後續完成證據。 |

### 3.1 已由後續 History Library 工作解決的基礎限制

- 原本 localStorage `ui.gallery` 最多 24 筆、無後端歷史 API。
- P0 已建立 SQLite 單一真相、`/api/history` cursor 分頁、前端歷史庫 UI、舊 Gallery 一次性遷移、Root 確認、圖片讀取與重掃。
- S1–S5 已完成正式資料備份、DB 建立、舊 Gallery migration、Root 確認及 182 張圖片 Rescan；`ui_assets` 17 張亦已納入。
- last_scan_at 程式修正已完成獨立審查，但正式 DB 的欄位值要等下次正式 Rescan 才更新。

這解決的是「歷史資料能保存、索引與分頁讀取」的底層能力，不代表日期/Prompt 搜尋 UI、素材增量組合、比較、版本關聯等創作操作已完成。

### 3.2 仍待真實創作驗證的核心情境

優先值得拿真實使用者任務驗證的是：
1. 從歷史挑一張圖，只換角色、保留構圖與其他元素（A/B）。
2. 從歷史圖片直接反推 WD14，不需先下載（C）。
3. 跨不同歷史圖片組合角色、服裝、姿勢（D）。
4. 找回較早圖片並比較 Prompt（E/H）。
5. 從一張滿意結果延伸出下一版並追溯來源（F）。

其中 2–5 的對應 UI/功能有明確缺口或尚無完成證據；A/B 的基礎分類套用已有實作，但尚缺真實創作工作流驗收。

## 4. 真實 LoRA 生圖證據（不同層次）

### 4.1 一般 LoRA A/B

`lora-real-generation-ab-test.md`：相同 checkpoint、prompt、seed、參數，只切換單一本地 LoRA；報告記載真實 ComfyUI workflow/history 證據及顯著像素差異。只測一個 LoRA、一個 checkpoint；多 LoRA、UI 按鈕完整路徑、其他 LoRA/Checkpoint 未驗證。

### 4.2 Amora Star Savior A/B

`amora-lora-real-generation-ab-test.md`：授權 7 張真實生圖；同 seed 20261126、Checkpoint WAI-Nsfw-Illustrious-17、LoRA Amora，測無 LoRA、LoRA 無 trigger、Group 1、Group 1+2、不同 weight。報告記載 Group 1 + weight 0.8 能喚起角色；無 trigger 時只滲出部分配件；Group 2 主要影響服裝/姿勢。這是特定模型/LoRA 的真實實驗，不可推廣成所有 LoRA 的普遍結論。

## 5. 建議的後續分流（本報告不授權執行）

### 軌道 A：開源新使用者驗收
只需補一個有明確隔離環境的真實部署驗收：乾淨 Windows 使用者環境、非管理員、自己的 ComfyUI/模型、至少一張真實 GPU 生圖；記錄安裝步驟、環境、連線、輸出與錯誤。不可碰現有正式服務或資料。若無第二台機器/VM，先不要宣稱完成，可保留為未驗證。

### 軌道 B：真實創作工作流驗收
先定義少量具代表性的任務腳本，而不是一次實作 A–H 全部：
- 任務 1：歷史圖只換角色，保留構圖。
- 任務 2：歷史圖直接反推，選候選加入目前 Prompt。
- 任務 3：三張歷史圖跨圖組合素材。
- 任務 4：搜尋並比較舊 Prompt，再延伸生成新版本。

每個任務需記錄使用者目標、操作步驟、實際生成結果、是否符合意圖、卡點與資料保存結果。尚未實作的功能先標成產品缺口，不可把人工 workaround 當作 UI 已支援。

## 6. 本次未做事項與限制

- 未修改任何程式、測試、文件（除本報告）、設定或使用者資料。
- 未連線、啟停正式服務，未執行生圖、WD14 或 GPU 負載。
- 未讀取 localStorage、Cookie、API Key 或圖片內容。
- 未執行 Git 寫入；未 Stage/Commit/Push/Reset/Restore/Stash/Checkout/Clean。
- 舊報告中的 Branch/HEAD/服務 PID 是當時快照，不代表本次現況。

## 7. 主要來源報告

- `devtools/reports/open-source-readiness-phase2b1.md`
- `devtools/reports/open-source-readiness-phase2b2.md`
- `devtools/reports/open-source-readiness-phase2b3.md`
- `devtools/reports/open-source-readiness-phase2c.md`
- `devtools/reports/open-source-readiness-phase2c-implementation.md`
- `devtools/reports/open-source-readiness-phase3.md`
- `devtools/reports/open-source-readiness-phase3r1.md`
- `devtools/reports/open-source-readiness-phase3r1r.md`
- `devtools/reports/open-source-readiness-phase3r1v.md`
- `devtools/reports/open-source-readiness-phase3r1vr.md`
- `devtools/reports/history-creative-workflow-audit.md`
- `devtools/reports/history-library-p0-implementation.md`
- `devtools/reports/history-library-activation-readiness.md`
- `devtools/reports/lora-real-generation-ab-test.md`
- `devtools/reports/amora-lora-real-generation-ab-test.md`
