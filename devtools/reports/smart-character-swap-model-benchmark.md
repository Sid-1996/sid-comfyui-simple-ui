# Smart Character Swap — Qwen3-VL 本機原型安裝與效能測試

日期：2026-12-04  
任務性質：隔離模型安裝、單張圖片推論與資源測試  
設備：DESKTOP-ADPHHAP  
授權：使用者同意下載 Qwen 模型、安裝獨立 llama.cpp CUDA runtime、執行單張圖片 Benchmark。未授權修改 Simple UI、正式服務操作、ComfyUI 共存壓力測試或 Git 寫入。

## 1. Repo 基準與工作範圍

- Repo：`C:\\ComfyUI\\simple_ui`
- Branch：`main`
- HEAD：`17ab0d04a41c98cf58400dafa88c6ad852350798`
- Remote：`https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- 起始狀態：`main...origin/main [ahead 4]`
- 起始工作區已有修改：`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`；以及多個既有未追蹤測試、報告與 `代辦項目.md`。本次均未修改、覆蓋、清理或 stage。
- CodeGraph：60 files、2,235 nodes、9,276 edges；pending changes 5 added、2 modified。未執行 sync，避免本次任務碰觸索引以外內容。
- `devtools/LESSONS.md` 仍不存在；已讀取根目錄及 Repo 的 AGENTS.md。
- 本次不修改任何 Repo 程式碼、設定或正式服務。

## 2. 硬體與測試前狀態

- GPU：NVIDIA GeForce RTX 3060 12GB（12,288 MiB）。
- Driver：621.40；NVIDIA-SMI 回報 CUDA UMD 13.5。
- CPU：Intel Core i5-7600K @ 3.80GHz，4 cores。
- RAM：15.97 GiB。
- 關閉遊戲後測試前：GPU 約 1,109 MiB used、0% utilization；系統可用 RAM 約 6.19 GiB。
- C: 可用約 267 GiB；D: 可用約 1.4 TiB。
- 7860 / 8188 當時未啟動；沒有啟動或停止正式 ComfyUI / Simple UI / WD14。

## 3. 安裝內容與路徑

安裝在獨立資料夾，不使用 Simple UI、ComfyUI 或 WD14 的 Python 環境。

### llama.cpp

- Release：`ggml-org/llama.cpp b12963`（2026-12-03 pre-release）。
- Binary：Windows x64 CUDA 13.5。
- Runtime：同版 `cudart-llama-bin-win-cuda-13.5-x64.zip`。
- 安裝路徑：`D:\\AI\\llama.cpp\\b12963\\bin`
- 版本輸出：`1.1.0-dev (build 12963, commit debcc4d99)`
- CUDA DLL：`ggml-cuda.dll`、`cublas64_13.dll`、`cublasLt64_13.dll`、`cudart64_13.dll`。
- CUDA 裝置列舉：`CUDA0: NVIDIA GeForce RTX 3060 (12287 MiB, 11255 MiB free)`。

注意：最初的主程式 ZIP 雖含 `ggml-cuda.dll`，但單獨解壓後 `--list-devices` 顯示 none。補下載同版本 cudart runtime ZIP 並合併 DLL 後，CUDA0 正常出現。沒有安裝 CUDA Toolkit，也沒有修改系統 PATH。

### Qwen3-VL

模型目錄：`D:\\AI\\models\\qwen3-vl-2b`

| 檔案 | 大小 | SHA-256 |
|---|---:|---|
| `Qwen3VL-2B-Instruct-Q4_K_M.gguf` | 1,107,409,952 bytes | `089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae` |
| `mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf` | 445,053,216 bytes | `f9a68fabba69c3b81e153367b2c7521030b0fa8bb0de400c9599c8e6725f9c82` |

所有下載檔案均與官方 API / Release metadata 提供的 SHA-256 一致：

- llama.cpp CUDA binary ZIP：`5fca80f2c8b7efbb916482a9b482678eb9762f1b6948ee3bd166f5f20e7d9245`
- llama.cpp cudart ZIP：`c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba`

原始 ZIP 保留在 `D:\\AI\\llama.cpp\\b12963`，沒有刪除任何下載檔案。模型採 Qwen 官方 GGUF，模型卡標示 Apache-2.0。

## 4. 推論配置

- Engine：llama.cpp CUDA 13.5，build 12963。
- LLM：Qwen3-VL-2B-Instruct Q4_K_M。
- Vision Projector：Q8_0。
- Context：4096。
- GPU offload：99 layers。
- CPU threads：4。
- Flash Attention：on。
- Image minimum tokens：1024（依 llama.cpp 載入時對 Qwen-VL grounding 的提示設定）。
- Parallel slots：1。
- 臨時 API：只綁定 `127.0.0.1:18081`，未對 LAN 開放、未設 Windows 常駐服務。
- 測試圖片：既有測試 fixture `devtools/reports/amora-lora-ab-20261126/image_A.png`，1024×1024、1,152,522 bytes。只讀取該一張圖片，沒有新增或覆蓋原始圖片。

## 5. 實際推論結果

### 啟動與圖片辨識

- `llama-mtmd-cli` 單次圖片分析完整命令執行時間：3.213 秒，包含模型載入、圖片編碼與輸出。
- CLI 成功回傳三點圖片描述；模型辨識到單一動漫人物、長黑髮、藍眼、臉部表情及上半身構圖。
- llama-server 的 `/health` 由啟動到 ready：2.104 秒（模型檔已被前面的 hash / CLI 讀取，屬程序冷啟動、作業系統檔案快取可能已暖，不代表冷磁碟讀取時間）。

### Server API 推論速度

| 測試 | 輸出 tokens | 生成速度 | API wall time |
|---|---:|---:|---:|
| 自然語言描述 #1 | 77 | 175.7 tokens/s | 1.228 s |
| 自然語言描述 #2（prompt cache） | 74 | 179.9 tokens/s | 0.496 s |
| JSON 角色屬性分析 | 200 | 160.6 tokens/s | 1.960 s |
| 逐一評估來源標籤 | 147 | 180.4 tokens/s | 1.497 s |

以上皆為單張 1024×1024 圖片。實際速度是本機實測，不是預估值；短輸出、單張圖片，不代表多圖或長輸出效能。

### JSON 與語意品質

- 一般提示詞要求 JSON object，`ConvertFrom-Json` 成功解析，欄位包含 character_count、character、preserve_tags、character_specific_tags、uncertain_tags、conflict_tags、confidence。
- 將輸出限制在 220 tokens 時曾截斷 JSON，解析失敗；增加到 320 tokens 後，逐標籤 JSON 完整解析成功。整合時需設定足夠輸出上限並驗證 JSON，不可直接信任模型回覆。
- llama.cpp API 的 `response_format: json_object` 測試產生了不符合需求的 Pollinations image URL 內容；此模型／目前組合不應直接依賴該模式。使用一般提示詞要求 JSON，再由程式解析及驗證較可靠。
- 自由形式的 `conflict_tags` 有誤判：一次把圖片可見的 blush 當成衝突，另一次將全部來源標籤都列為衝突。這代表不能讓模型直接輸出「刪除哪些標籤」並自動套用。
- 改成逐項評估來源標籤（supported / contradicted / uncertain）後，模型對本張圖片的 5 個來源標籤（1girl、solo、upper body、looking at viewer、simple background）均判為 supported，JSON 可解析。
- 建議正式設計採「逐標籤評估＋理由＋信心」，由現有規則引擎檢查，低信心／衝突一律保留並交由使用者確認。單張樣本不足以證明複雜場景的分類準確率。

## 6. VRAM / RAM 實測

- llama-server 載入模型後，程序 Working Set 約 1.52 GiB。
- 模型載入時系統可用 RAM 約 4.45 GiB。
- server loaded 時 GPU total used 約 3,524 MiB。
- 推論期間以 200ms 間隔取樣，GPU total used peak 約 3,621 MiB；當時桌面背景基線約 1,069 MiB，推估模型額外占用峰值約 2.55 GiB。
- 這是 RTX 3060 12GB 上單獨跑 Vision AI 的結果；ComfyUI 未同時載入 checkpoint，不能推論與 SDXL 生圖共存已通過。
- 停止臨時 server 後：port 18081 CLOSED、llama-server process 不存在、GPU 回到約 1,149 MiB used、0% utilization，系統可用 RAM 約 5.81 GiB。

## 7. 結論

**原型安裝與單張圖片推論：通過。**

1. RTX 3060 12GB 可完整載入此 Qwen 2B Q4 + Q8 mmproj，單獨執行時 VRAM 額外占用約 2.4–2.55 GiB。
2. 單張圖片暖機後生成速度約 160–180 tokens/s；150–200 tokens 的結構化輸出約 1.5–2 秒。模型啟動約 2.1 秒（檔案快取可能已暖）。
3. 16GB RAM 在模型載入時仍有約 4.45 GiB 可用，暫時未見 RAM 壓力。
4. 目前不必升級 GPU 或 RAM，也不需要把 WD14 改成 GPU。維持 WD14 CPU、Vision AI 按需啟動的方向。
5. 模型能辨識角色外觀並輸出可解析 JSON，但「衝突標籤」語意仍需規則引擎與逐項評估約束；不可自動刪除標籤。

## 8. 未測試與下一步

- 只測一張既有 1024×1024 圖片；沒有測多角色、複雜服裝、專屬配件、相似角色、低解析度、沒有原始 Prompt 等情境。
- 沒有測 WD14 與 Qwen 同時執行；沒有測 ComfyUI 載入 checkpoint 時的 VRAM 共存；這些不在本次授權範圍。
- 沒有修改 Simple UI、WD14、Windows PATH、系統服務或正式環境。
- 沒有執行 Repo 程式測試（本次沒有程式碼修改）；GPU Benchmark 即為本任務驗收。
- 建議下一步先做少量代表性圖片的語意驗收，特別是服裝／配件與多角色，再決定是否把 Qwen 包成 Simple UI 的按需本機分析 adapter。此後續測試或程式整合需另行確認授權。

## 9. Git 最終狀態

- Branch / HEAD 未變：`main` / `17ab0d04a41c98cf58400dafa88c6ad852350798`。
- 原有 tracked modifications 與 untracked files 均保留。
- `git diff --check` 無 whitespace error；仍有原本檔案 LF/CRLF 提醒。
- 本次僅新增本報告；未 stage、commit、push 或執行其他 Git 寫入。
