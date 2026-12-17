# 任務：LoRA 資源回收筒功能－正式環境非破壞性實機驗收

## 目標與範圍
對已實作的 LoRA「移至 Windows 資源回收筒」功能進行正式環境驗收，確認 ComfyUI custom node bridge、Simple UI API 與真實 Chrome UI 的串接可用。這是驗收任務，不是功能擴充；除修正驗收中發現的明確 blocker 外，不改產品程式碼。

Repo：C:\\ComfyUI\\simple_ui
既有實作報告：devtools/reports/lora-recycle-bin-implementation.md
ComfyUI bridge：C:\\ComfyUI\\ComfyUI_windows_portable\\ComfyUI\\custom_nodes\\sid_simple_ui_lora_bridge\\__init__.py

## 本次授權
使用者已明確表示生圖服務目前全關閉，必要的 ComfyUI / Simple UI 啟動、停止或重啟不必再詢問，可依本任務需要執行。請先確認實際狀態與 PID，避免多開；完成後將本次啟動的服務停止，恢復任務前的服務狀態。

允許：
- 唯讀調查、執行相關隔離測試與正式環境非破壞性 API／瀏覽器驗收。
- 依專案既有流程啟動、停止 ComfyUI 與 Simple UI；不做生圖、不使用 GPU 生成。
- 更新本次新報告，若需修正本功能明確 blocker，可最小範圍修改相關程式碼與測試並記錄。
- 使用 OpenCode browse MCP 操作使用者真正的 Chrome；先確認 browse status，僅操作本任務自行開啟的分頁。

明確禁止：
- 絕對不得對任何正式 LoRA 模型呼叫成功的 recycle 操作，不得移動、刪除、覆蓋或改名任何正式模型檔案。
- 不得按下 UI 確認刪除；若要驗證確認對話框，只能取消。
- 不得讀寫或清除使用者 localStorage、個人設定、歷史資料或其他使用者資料。
- 不得執行生圖、批次生成或 GPU 負載測試。
- 不得修改模型、Workflow、輸出圖片、Civitai Key／登入憑證。
- 不得 stage、commit、push、reset、restore、stash、checkout、clean；不得刪除或覆蓋任何既有修改、未追蹤檔案或報告。
- 不得為了讓測試通過而清除使用者 Chrome 資料或修改正式環境設定。
- 不引入依賴、不擴大功能範圍。

## 開始前必讀與現況重查
1. C:\\ComfyUI\\AGENTS.md
2. C:\\ComfyUI\\simple_ui\\AGENTS.md
3. C:\\ComfyUI\\simple_ui\\devtools\\LESSONS.md（目前已知不存在；重新確認並註明）
4. devtools/README.md、相關啟動腳本／ui_control.ps1、server.py、app.js、bridge custom node、既有實作報告及相關測試。
5. 執行 codegraph status；若索引過期，只記錄，不要在唯讀驗收中任意重建。
6. 重新確認 Repo、Branch、HEAD、Remote、完整 git status；不要沿用任務提示內的舊狀態。開始時已知：
   - Branch main
   - HEAD b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b
   - origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git
   - 工作區有多項既存修改與大量未追蹤報告，必須原樣保留。
7. 確認 8188／7860 服務與相關 Python 行程現況，確認沒有重複 server.py 或 ComfyUI instance。

## 驗收步驟
### A. 修改前基準
- 執行與本功能直接相關的隔離測試：
  - python devtools/lora_recycle_bin_test.py
  - python devtools/lora_live_path_bridge_test.py
  - node devtools/lora_recycle_bin_ui_test.mjs
  - python devtools/lora_api_test.py
  - node devtools/lora_core_test.mjs
- 記錄結果；若測試本身會改動正式資料或需要正式服務，先檢查其實際內容，不可盲目執行。
- 執行 node --check app.js、python -m py_compile server.py；依需要檢查 custom node 語法。

### B. 正式服務啟動與 bridge 驗收
- 依 C:\\ComfyUI\\AGENTS.md 與現有 ui_control.ps1／啟動腳本，確認唯一正確的 ComfyUI、Simple UI 啟動方式；不得自行猜命令。
- ComfyUI 先啟動，等待 API 就緒；確認 custom node 已載入且 GET /simpleui/lora-path 已註冊。
- 讀取 ComfyUI 啟動日誌，確認無 custom node import／route 註冊錯誤。
- 以正式 ComfyUI 的即時 LoRA 清單選取一個確實存在的 LoRA 名稱，只對 GET bridge 做唯讀路徑解析；絕對路徑只能在工具內部處理，不得輸出到報告或終端交付摘要。
- 對不存在名稱、絕對路徑、含 ..、非 .safetensors 名稱等輸入，確認 bridge 拒絕。
- 不可呼叫任何會移動檔案的 API，不可呼叫成功的 POST /api/lora-recycle。
- Simple UI 啟動後，確認 /api/loras 可正常回傳；確認 /comfy/simpleui/lora-path 經 proxy 會被封鎖，且不洩漏絕對路徑。

### C. 真實 Chrome UI 驗收
- 使用 browse status 確認真正 Chrome relay connected；若不可用，記錄阻礙，不可改用內建 browser 冒充真實驗收。
- 新開自己的分頁到 http://127.0.0.1:7860/?v=lora-recycle-live-acceptance-20261129，後續操作固定使用該 tab，結束時關閉自己建立的分頁。
- 確認 LoRA 清單每個本機項目顯示回收筒按鈕；檢查 Console 與 Network 無本功能錯誤。
- 對一個存在的 LoRA 點擊回收筒按鈕，只驗證確認視窗文案，然後必須按「取消」；確認沒有發出 POST /api/lora-recycle、沒有檔案變動。
- 如可安全做到，透過瀏覽器唯讀檢查 API 失敗時的錯誤呈現邏輯；不得修改 localStorage 或觸發成功刪除。
- 記錄實際 Chrome viewport、頁面載入、按鈕存在、確認文案、取消後 Network 證據與 Console 結果。

### D. 結束與恢復
- 關閉自己建立的 Chrome 分頁。
- 停止本次任務啟動的 ComfyUI 與 Simple UI，恢復開始時服務均停止的狀態；不可終止任務前已存在的行程。
- 再確認 8188／7860 及相關 PID，確認沒有遺留本次啟動的服務。
- 不要清理 Windows 資源回收筒內既有 smoke-test 項目；不得碰它。

## 停止條件
- 啟動流程可能操作到非本專案服務或有重複 instance。
- 啟動／驗收造成正式服務異常或使用者工作正在執行。
- bridge 回傳路徑不唯一、路徑安全驗證失敗或無法確定測試對象。
- browse relay 不可用：只停止真實 Chrome 驗收部分，不可用其他瀏覽器冒充。
- 任何步驟可能碰觸正式模型、使用者資料或需要呼叫成功 recycle API。
- 發現超出本任務的重大問題；先停止並報告，不擴大修復。

## 報告
建立新報告：
devtools/reports/lora-recycle-bin-live-acceptance-2026-11-29.md

報告至少包含：
- 任務目標、授權範圍、開始前 Repo／Branch／HEAD／Remote／Git 狀態。
- 必讀文件、CodeGraph 狀態、服務開始前狀態。
- 隔離測試基準及結果。
- ComfyUI bridge、Simple UI API、真實 Chrome 的逐項結果；每項標示「已驗證／未驗證／阻塞」，附可重現證據但不含任何絕對模型路徑、憑證或個人資料。
- 是否實際觸發 recycle API（必須為否）、是否碰觸正式模型（必須為否）、是否執行生圖（必須為否）。
- 服務是否恢復原狀、任務後 PID／Port 狀態。
- 如有程式碼修改，列明原因、最小 diff、測試結果；若沒有修改也明確寫出。
- Git 最終狀態、git diff --check、與開始時差異；不得執行 Git 寫入。
- 未完成項目、風險與建議下一步。

## 完成回報
只需回報完成／未完成、報告路徑、最重要驗收結果、阻礙／風險、Git 是否有變動。不得只貼摘要而省略報告內容。
