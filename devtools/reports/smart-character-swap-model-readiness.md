# 智慧換角模型可行性調查

日期：2026-12-04  
任務性質：唯讀調查；僅新增本報告  
設備：DESKTOP-ADPHHAP

## 1. 範圍與 Repo 基準

- Repo：`C:\\ComfyUI\\simple_ui`
- Branch：`main`
- HEAD：`17ab0d04a41c98cf58400dafa88c6ad852350798`
- Remote：`https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- Git 起始狀態：`main...origin/main [ahead 4]`
- 起始工作區已有修改：`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`；另有多個未追蹤測試、報告及 `代辦項目.md`。本任務未改動或清理這些內容，未執行任何 Git 寫入。
- CodeGraph：60 files、2,235 nodes、9,276 edges；pending changes 為 5 added、2 modified。依唯讀範圍未執行 `codegraph sync`，索引狀態不完整，探索時以工具回讀的磁碟原始碼為準。
- `devtools/LESSONS.md` 不存在（讀取回報 ENOENT；在 `C:\\ComfyUI` 下未找到該檔）。已讀取 `C:\\ComfyUI\\AGENTS.md` 與本 Repo `AGENTS.md`。

## 2. 本機硬體與當下狀態（唯讀快照）

- GPU：NVIDIA GeForce RTX 3060，12,288 MiB VRAM；Driver 621.40。
- 取樣當下 GPU 使用量約 2,058 MiB、GPU utilization 51%、P0。當下有其他 GPU 程序活動，因此未進行任何 GPU benchmark。
- CPU：Intel Core i5-7600K @ 3.80GHz（4 核心）。
- 系統 RAM：15.97 GiB；取樣當下可用約 3.17 GiB。此數字是當時桌面工作負載快照，不代表重開機後的空閒容量。
- 7860 與 8188 連接埠當下皆 CLOSED；程序清單未見 ComfyUI / WD14 Python Worker 執行個體。
- `llama`、`llama-server`、`llama-cli` 不在目前 PATH。未掃描整台磁碟或使用者模型快取；沒有證據顯示 Qwen / llama.cpp 已安裝。
- 本任務未下載模型、安裝套件、啟動服務或執行 GPU 負載測試。

## 3. 現有 WD14 與標籤能力

- WD14 程式位於 Repo 外的 `C:\\ComfyUI\\tools`，使用獨立 `wd14-venv`；ONNX Runtime 1.32.0，available providers 包含 Azure 與 CPU，沒有 CUDA provider。
- `wd14_core.py` 明確建立 `InferenceSession(... providers=["CPUExecutionProvider"])`，並在偵測到 CUDA provider 時拒絕啟動。WD14 必須維持 CPU，不應為智慧換角改成 GPU。
- `wd14_worker.py` 是 JSON Lines 常駐子行程；Simple UI 的 `Wd14Worker` 在需要時 lazy spawn、載入後維持存活，使用單一推論佇列。不是每次請求都重新載入模型，也不是目前已實作閒置自動卸載。
- `ui_control.ps1` 啟動 Simple UI 時，會暫時注入本機 WD14 路徑環境變數，啟動後還原 PowerShell Process 環境。故目前 shell 看到 WD14 環境變數 unset，不代表 WD14 設定遺失。
- `tag_categories.js` 已有 character、clothing、body、pose、expression、composition、background、style、adult、other 分類，並有大量 Danbooru 標籤映射。這可作為換角規則基礎，但 character 類同時包含角色身份與外觀特徵，不能直接視為完整的角色身份辨識。
- `PromptComposer` 已有統一 Prompt 組裝入口，支援 tag、freetext、lora-trigger、quality，Negative 保留 raw string；現有 LoRA 流程已有 personalTriggers、autoTrigger、metadata / 作者建議詞。新功能應沿用這些契約，不建立第二套 Prompt 狀態或 LoRA 管理。
- 既有專案紀錄曾在 RTX 3060 上量得 WD14 Worker 啟動約 2.1–2.9 秒、暖機後單張約 4.9–7.6 秒；此為歷史測量，非本次重測。

## 4. Vision AI 候選配置

建議先以官方 Qwen GGUF 候選做原型：

- LLM：`Qwen3VL-2B-Instruct-Q4_K_M.gguf`，模型檔約 1.11 GB。
- Vision projector：`mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf`，模型檔約 445 MB。
- 兩個檔案合計約 1.55 GB（磁碟檔案大小，不等於執行時 RAM / VRAM）。
- 推論引擎：具 NVIDIA CUDA backend 的 llama.cpp Windows x64 build；以本機 loopback 提供 API，僅由 Simple UI 呼叫。
- 初始 Context：4096；一次只分析一張經縮放的圖片；輸出限制為精簡 JSON，不要求長篇描述。
- 模型只負責語意判斷、角色特徵歸類及不確定／衝突提示；實際標籤新增、保留、移除由規則引擎產生可審查計畫。低信心項目預設保留，不自動刪除。
- 官方 Qwen GGUF 頁面提供 Q4_K_M LLM 與 Q8_0 / F16 mmproj，並列出 llama.cpp、NVIDIA GPU CUDA 與 Windows 使用方式；Qwen3-VL-2B GGUF 採 Apache-2.0 授權。

## 5. 速度與資源判斷

- 尚無本機 Qwen 模型、llama.cpp CUDA 執行檔或本機 benchmark，因此不能宣稱已知 RTX 3060 的實際 tokens/s 或單張耗時。
- 初步規劃可先用「暖機後單張分析約 5–15 秒」作為待驗收目標，不是效能保證；實際結果取決於 CUDA build、圖片 token 數、輸出長度、context、GPU 當下餘裕及 ComfyUI 是否持有模型。
- Q4 LLM + Q8 mmproj 檔案合計約 1.55 GB。執行時還有 CUDA context、KV cache、vision 工作區及緩衝，VRAM 需另外量測；不可把磁碟檔案大小當 VRAM 用量。
- RTX 3060 12GB 有機會完整 GPU offload 2B 量化模型，但不能據此保證與 ComfyUI 已載入的 SDXL checkpoint 同時運作。應避免 CPU offload 作為預設，因 i5-7600K 僅 4 核心且本次快照可用 RAM 只有約 3.17 GiB。
- WD14 維持 CPU；Vision AI 只在規則引擎無法判斷時啟動。是否需在 Vision 推論前釋放 ComfyUI VRAM，必須以受控測試確認，不應先假設現有服務能安全地自動卸載模型。
- 建議先用單張、短輸出、4096 context 驗證；不要批次分析或長時間常駐。若必須頻繁呼叫，才評估短暫常駐及閒置卸載，避免為了少數請求引入複雜服務管理。

## 6. 結論與下一步

**可進入隔離原型評估；尚不能宣告模型部署與 ComfyUI 共存已驗證。**

1. 首選候選定為 Qwen3-VL-2B Q4_K_M + mmproj Q8_0，不先比較更大的 3B / 7B 模型。
2. 先取得具 CUDA backend 的 llama.cpp Windows x64 build，再做單張圖冷啟動、暖機延遲、VRAM peak、RAM peak、JSON 輸出正確性測試。
3. 第二階段才測 ComfyUI 載入 checkpoint 時的 VRAM 共存；測試需另行取得高負載 GPU / 服務操作授權。
4. 驗收圖片至少涵蓋一般單角色、角色專屬服裝／配件、多角色、相似角色、Negative Prompt、缺少原始 Prompt 的歷史圖片。
5. 不改動現有 WD14 CPU 執行器；不新增獨立 LoRA 管理或 Prompt 組裝系統。

## 7. 未執行項目與注意事項

- 未執行測試、模型下載、套件安裝、GPU benchmark、ComfyUI / Simple UI / WD14 啟動；均超出本次唯讀授權或當下 GPU 正忙。
- CodeGraph 索引有 pending changes，未同步；`devtools/LESSONS.md` 缺失。
- `.gitignore` 目前沒有忽略 `devtools/reports/` 的規則；目前 Git 狀態也已有大量未追蹤報告。本報告依任務流程新增，但不修改 .gitignore，故會呈現為未追蹤檔案。
- 本任務沒有修改任何既有程式碼、設定、模型、使用者資料或 Git 狀態。

## 8. 外部技術來源

- Qwen 官方模型卡與 llama.cpp / Windows 使用說明：https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF
- Qwen 官方 GGUF 檔案清單與各量化檔案大小：https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/tree/main
- llama.cpp 官方 CUDA backend 建置說明：https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md
- Qwen 官方本機 llama.cpp 執行說明：https://github.com/QwenLM/Qwen3/blob/main/docs/source/run_locally/llama.cpp.md
