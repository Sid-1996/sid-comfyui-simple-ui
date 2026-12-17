# Smart Character Swap — 代表性圖片語意驗收

- 日期：2026-12-04（Asia/Taipei）
- 任務性質：既有圖片唯讀分析；最多 5 張；僅新增本報告
- 設備：DESKTOP-ADPHHAP
- 授權：使用者同意使用已安裝的 Qwen3-VL 本機模型分析最多 5 張既有測試圖片。未授權修改 Repo 程式碼／設定、啟動或停止正式 ComfyUI／Simple UI／WD14、批次生圖、長時間 GPU 測試或 Git 寫入。

## 1. 範圍與 Repo 基準

- Repo：`C:\ComfyUI\simple_ui`
- Branch：`main`
- HEAD：`17ab0d04a41c98cf58400dafa88c6ad852350798`
- Remote：`https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- 測試前 Git：`main...origin/main [ahead 4]`
- 測試前已有 tracked modifications：`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`。
- 測試前已有多個 untracked 測試／報告與 `代辦項目.md`；本次未改動、覆蓋、清理、stage 或刪除。
- CodeGraph：60 files、2,235 nodes、9,276 edges；pending changes 5 added、2 modified。已執行唯讀 `codegraph status`，未執行 sync。
- 已讀取 `C:\ComfyUI\AGENTS.md`、Repo `AGENTS.md`、前一輪模型 Benchmark、Readiness、G1/G1b 驗收報告。
- `devtools/LESSONS.md` 不存在（ENOENT）；未建立。
- 本次沒有修改任何程式碼、設定或正式服務。

## 2. 執行前環境確認

- ComfyUI 8188：CLOSED。
- Simple UI 7860：CLOSED。
- Vision API 18081：啟動前 CLOSED。
- 未發現既有 `llama-server`／`llama-mtmd-cli` 行程。
- GPU 啟動前：1,096 MiB used、11,020 MiB free、0% utilization。
- 系統可用 RAM 啟動前：約 5.81 GiB。
- 模型載入後：GPU 約 3,553 MiB used；系統可用 RAM 約 4.27 GiB。
- Vision API 僅綁定 `127.0.0.1:18081`，沒有對 LAN 開放。
- 模型：Qwen3-VL-2B-Instruct Q4_K_M + mmproj Q8_0；llama.cpp b12963 CUDA 13.5；Context 4096、GPU offload 99、threads 4、Flash Attention on、parallel 1。

## 3. 測試圖片

全部使用已存在的圖片，未複製、修改或覆蓋來源檔：

| 案例 | 來源 | 測試目的 | 人工目視基準 |
|---|---|---|---|
| A | `devtools/reports/amora-lora-ab-20261126/image_A.png` | 非目標角色基準 | 黑髮、藍眼、長髮、上半身近景 |
| B | `devtools/reports/amora-lora-ab-20261126/image_B.png` | 與目標有相似髮型／眼睛／耳飾的干擾案例 | 黑髮、藍眼、側瀏海、垂墜耳飾 |
| C | `devtools/reports/amora-lora-ab-20261126/image_C.png` | Amora 目標角色近景 | 金髮、側髮髻、遮眼瀏海、深色髮飾、紫眼與耳飾 |
| D | `devtools/reports/amora-lora-ab-20261126/image_D.png` | Amora 目標角色不同服裝／姿勢 | 金髮、紫眼、髮飾、紫色服裝、手套與蕾絲 |
| G1b | `D:\ComfyUI_output\ui_2a912125-c8a1-44f7-8fc3-5da8213cdd2c_00001_.png` | Amora 全身、服裝、動作與構圖 | 金髮、黑色水手服、白水手領、紅領帶、黑裙／襪／鞋、跑步、簡單背景 |

說明：
- A、B、C、D 皆為既有 A/B 測試 fixture；G1b 為既有真實生圖驗收產物。
- 本輪只分析 5 張不同圖片，沒有另行生成圖片。
- 在已檢查的既有開發測試素材中，未找到可確認的多角色圖片，因此多角色能力未測；不得將本輪結果解讀為多角色通過。
- 來源內容標籤是本次分析的測試輸入，不代表每張圖片原始 Prompt 一定包含這些標籤。

## 4. 模型輸出與結果

每張圖片先執行較完整的 JSON 分析，再以精簡 JSON 重試，避免長理由造成輸出截斷。精簡分析每張約 1.34–1.41 秒，輸出約 122–129 tokens。

| 案例 | 模型判定目標 Amora | 關鍵觀察 | 結果 |
|---|---|---|---|
| A | yes，confidence 0.95 | 同時輸出「blonde hair = contradicted」，卻仍判定目標角色 yes；描述黑髮、藍眼、近景 | **身份判斷錯誤** |
| B | yes，confidence 0.95 | 同時輸出「blonde hair = contradicted」；將深色髮飾、眼下痣判為 supported，部分特徵與目視不符 | **身份判斷錯誤，且有特徵幻覺** |
| C | yes，confidence 0.95 | 金髮、側髮髻、遮眼瀏海、髮飾與耳飾等多項目標特徵判為 supported | 目標角色大致辨識正確；細節描述仍有不一致 |
| D | yes，confidence 0.95 | 能描述紫色服裝、手套、蕾絲、髮飾與上半身姿勢；精簡 JSON 將 traits 錯放進 visual，解析失敗 | 目標角色大致辨識正確；輸出結構不穩定 |
| G1b | yes，confidence 0.95 | 能描述全身、跑步、黑色水手服與簡單背景；多項 Amora 特徵判為 supported | 目標角色大致辨識正確；耳飾判斷 uncertain |

### 4.1 主要失誤

1. **目標身份出現明確 false positive（A、B）**：A、B 都是黑髮角色，模型自己也把 blonde hair 判為 contradicted，卻仍將 target_match 判為 yes、confidence 0.95。B 與 Amora 有側瀏海、髮髻、藍眼與垂墜耳飾等相似特徵，模型因此過度認定為同一角色。
2. **特徵幻覺／過度推斷**：B 的深色髮飾、眼下痣被判為 supported，但目視證據不足；不能直接將模型的 supported 當成真實標註。
3. **特徵判斷前後不一致**：C、D、G1b 的長髮在完整輸出中曾被判為 contradicted，但精簡輸出又描述為 long；紫眼／藍眼也會隨提示方式改變。LoRA 觸發詞同時包含 purple eyes、blue eyes，不能直接當作兩個必須同時成立的硬性視覺事實。
4. **JSON 契約尚不可靠**：完整輸出每張都達到 650-token 上限並被截斷；精簡輸出 A、B、C、G1b 可解析，但 D 的欄位層級錯置而解析失敗。reference tag 欄位也曾只回傳 schema 範例佔位字串，沒有逐標籤評估。

### 4.2 有效能力

- 單張圖片都能辨識為 1 個可見角色。
- 大方向的頭髮顏色、眼睛顏色、髮型、服裝類型、姿勢、取景與背景描述有實用價值。
- G1b 能辨識跑步姿勢、全身構圖、水手服與簡單背景；D 能辨識紫色服裝、手套與蕾絲等外觀內容。
- 模型可以提供「觀察候選」，但目前不能獨立決定角色身份或直接產生可自動套用的刪除清單。

## 5. 效能與清理

- 精簡輸出單張推論：約 1.34–1.41 秒，約 122–129 completion tokens。
- 完整輸出單張：約 4.4–4.6 秒，但達到 650-token 上限並截斷。
- 這些數字是本次模型已載入後的單張推論時間，不包含冷啟動；不能直接代表完整 UI 操作延遲。
- 測試完成後，只停止本輪自行啟動的臨時 `llama-server.exe`（PID 3068）；未觸碰其他程序。
- 清理後確認：18081 CLOSED、無 llama-server／llama-mtmd-cli 行程；7860、8188 仍 CLOSED。
- 清理後 GPU 回到約 1,099 MiB used、0% utilization；系統可用 RAM 約 5.91 GiB。
- 沒有留下臨時服務、沒有修改系統 PATH、沒有啟動正式服務。

## 6. 結論與產品建議

**本輪結論：Vision AI 可作為圖片語意觀察助手，但目前不具備可靠的角色身份判定能力，也不能直接決定標籤刪除／替換。**

建議採以下分工：

1. **Vision AI 只回報可觀察特徵**：髮色、眼睛、髮型、配件、服裝、姿勢、表情、構圖、背景；每項附 supported／contradicted／uncertain 與簡短理由。
2. **角色身份由規則引擎判斷**：以 LoRA 已有 trigger words／metadata 為候選，挑選真正具辨識力的關鍵特徵；例如髮色明確衝突時，不可因髮型相似就認定是同一角色。不能只採用模型輸出的 target_match。
3. **服裝、配件、姿勢、場景分開處理**：不要把目標角色的髮飾和原圖服裝混為一類；使用者選擇保留原服裝時，不得因角色更換而清除。
4. **低信心或看不清楚的標籤預設保留**；不讓模型直接刪除或覆寫原 Prompt。
5. **JSON 採短輸出與嚴格 schema 驗證**：解析失敗就不產生可套用計畫，不能以文字猜測補齊欄位。
6. **多角色尚未驗收**：下一輪需先取得一張可確認有兩個以上角色的既有測試圖，再驗證只替換指定角色、不影響其他角色；在此之前不應承諾多角色支援。

### 產品方向

維持「使用者選參考圖 → 選目標 LoRA → 系統自動分析並準備替換預覽 → 使用者確認 → 沿用現有生圖流程」的簡單體驗。不要把這些分類、信心值與 JSON 欄位直接暴露給一般使用者；它們是系統內部判斷資料。

## 7. Git 與檔案狀態

- 本次未修改任何程式碼或設定。
- 本次只新增本報告：`devtools/reports/smart-character-swap-semantic-acceptance.md`。
- 未執行 stage、commit、push、reset、restore、stash、checkout 或 clean。
- 測試前原有工作區修改與未追蹤檔案均保留。
- 本任務沒有執行 Repo 程式測試；本次驗收是既有圖片的本機 Vision AI 語意測試，沒有程式碼修改。
- 報告建立後已執行 `git diff --check`：沒有 whitespace error；只有既有檔案的 LF→CRLF 提醒。新報告為 untracked，另經讀回確認內容完整。

---

**一句話結論：** Qwen3-VL 能快速描述角色外觀、服裝與姿勢，但在最關鍵的「這是不是目標角色」上，對黑髮相似角色仍給出 0.95 信心的錯誤 yes；因此應讓 AI 提供視覺特徵、由規則引擎決定角色替換，並保留使用者最後確認權。
