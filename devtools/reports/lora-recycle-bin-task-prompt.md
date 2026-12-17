# 任務：LoRA 項目新增「移至資源回收筒」按鈕

## 目標
在 LoRA 選擇清單每個本機 LoRA 項目旁新增垃圾桶按鈕。使用者按下後先確認檔名，確認後將對應 .safetensors 檔案移至 Windows 資源回收筒（可還原），不得永久刪除。成功後刷新清單並清理該 LoRA 的目前選取狀態；失敗時保留原檔並清楚提示。

## 本次授權
允許唯讀調查、修改本專案程式碼與測試、執行相關隔離測試、建立任務報告。
明確禁止：
- 不要直接移動、刪除或覆蓋任何現有 LoRA 模型檔案；只可在隔離測試建立臨時假檔並測試回收筒行為，測試結束清理自己建立的暫存測試資料。
- 不要操作正式 ComfyUI / Simple UI / WD14 服務，不啟停服務、不連正式 ComfyUI、不使用 GPU。
- 不讀寫正式使用者資料、localStorage、模型設定或個人資料。
- 不做任何 Git 寫入：不得 stage/commit/push/reset/restore/stash/checkout/clean；不得刪除或覆蓋既有未追蹤報告或使用者修改。
- 不引入第三方依賴、框架或外部 API。
若遇到上述範圍外需求或無法證明操作安全，停止並在報告說明。

## 開始前必讀
1. C:\ComfyUI\AGENTS.md
2. C:\ComfyUI\simple_ui\AGENTS.md
3. devtools/LESSONS.md（目前不存在，註明）
4. 先執行 codegraph status；目前索引顯示有 pending changes，必須註明並以當前實際程式碼為準，不得將舊索引當成完整依據。
5. 任務相關程式碼與測試。優先使用 CodeGraph 理解呼叫關係，再查必要的程式碼片段。

## 開始前狀態（已由協作端確認，請勿假裝重新確認）
- Repo：C:\ComfyUI\simple_ui
- Branch：main
- HEAD：b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b
- Remote：origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git
- 工作區開始時已有多項修改及大量未追蹤報告；務必保留，不得覆蓋。
- Git 寫入未授權。

## 調查／實作要求
- 先讀目前 /api/loras 的清單來源與 comfy_lora_paths.py 的路徑解析，確定 ComfyUI 可能有多個 LoRA 根目錄、子資料夾與路徑別名時的正確處理。
- 先執行修改前相關測試作為基準，至少評估 devtools/lora_api_test.py、devtools/lora_ui_test.mjs、devtools/lora_core_test.mjs；只跑不需要正式服務的隔離測試。記錄實際結果。
- 後端新增受限 POST API（名稱依現有慣例），只接受清單中有效的相對 LoRA 名稱，副檔名限定 .safetensors；必須從已驗證的 LoRA roots 解析唯一實際檔案，防止 traversal、絕對路徑、symlink/junction 逃逸、路徑競態與任意檔案移動。不得信任前端傳來的絕對路徑。
- 移至 Windows 資源回收筒，使用 Windows Shell 可還原方式（例如 SHFileOperationW / FOF_ALLOWUNDO，或等價可靠方法）。禁止使用 os.remove、Path.unlink、shutil.move 到臨時資料夾或其他永久刪除／偽回收筒替代。若系統 API 無法保證回收筒行為，明確失敗，不可退化永久刪除。
- 後端操作前再次確認來源檔案仍存在、仍位於允許根目錄且是普通檔案；避免 symlink/reparse point 逃逸。若有多個同名候選、來源不唯一或路徑狀態變動，拒絕操作。
- 同源／本機 API 防護遵循專案現有模式；回應使用穩定錯誤碼與白話中文，不洩漏不必要的本機絕對路徑。
- UI 在每個本機 LoRA 項目旁新增明確垃圾桶 icon button（inline SVG，stroke 1.75，沿用樣式 token，不用 emoji）。按鈕不能觸發該項目的選取／切換；需有 aria-label/title。
- 按鈕觸發確認對話框，顯示 LoRA 顯示名稱與檔名，說明會移至 Windows 資源回收筒而非永久刪除。取消不得送 API。
- 成功後刷新本機清單；若該 LoRA 正被選取，移除該項目設定並更新觸發詞／目前 prompt UI，避免殘留不存在的模型；不得清除其他 LoRA 或歷史紀錄。若目前選取資料結構有不易安全移除的耦合，先以程式碼證據採最小安全處理並在報告說明。
- 失敗時不改動前端選取狀態，顯示可理解錯誤；API 失敗不可假裝成功。
- 不改變 LoRA 權重、觸發詞、作者建議、歷史快照、Workflow 與現有選取/搜尋功能。

## 測試要求
- 後端用暫存根目錄與假 .safetensors 檔測試成功移入回收筒、取消／拒絕、檔案不存在、非法路徑、非 .safetensors、多候選或 symlink/reparse point 逃逸、API 錯誤回應。不要碰真實模型目錄。
- 若 Windows 回收筒 API 在隔離測試環境不適合自動化，將核心「路徑驗證」與「Shell recycle 呼叫」分開注入測試；至少驗證 Shell 呼叫收到 FOF_ALLOWUNDO 並拒絕永久刪除 fallback。
- UI 測試需涵蓋：每列按鈕存在、按鈕點擊不選取 LoRA、取消不發 API、確認成功刷新清單及清除被刪 LoRA 的選取狀態、失敗保留選取狀態並顯示錯誤。
- 保留並回歸現有 LoRA 功能。

## 驗收條件
1. 每個本機 LoRA 列有垃圾桶按鈕。
2. 取消確認完全不呼叫 API。
3. 確認後只將指定 LoRA 移入 Windows 資源回收筒，可還原。
4. 成功後清單與選取狀態一致，其他 LoRA 與歷史不受影響。
5. 非法路徑、越界路徑、symlink/reparse point、歧義路徑、API 失敗均拒絕且不移動檔案。
6. 相關測試通過，語法檢查通過，git diff --check 通過。

## 停止條件
- 無法證明 LoRA roots 與檔案路徑安全，或多根目錄映射有歧義。
- 需要操作正式模型或正式服務才能完成測試。
- Windows 回收筒 API 不可用且無法可靠隔離測試。
- 發現與本次任務無關的既有使用者修改需覆蓋。
遇到停止條件即停止，不要擴大範圍。

## 報告
建立新報告：devtools/reports/lora-recycle-bin-delete.md（不得覆蓋既有檔案）。
小任務報告至少包含：修改檔案清單、關鍵實作位置與安全判斷、修改前測試基準、修改後已執行測試與結果、未執行測試與原因、正式服務／模型／使用者資料是否受影響、Git 最終狀態與本次 diff 範圍。
