# LoRA 移至資源回收筒：安全可行性調查

日期：2026-11-29
狀態：**停止實作（安全前置條件未滿足）**

## 1. 目標與範圍

評估在 LoRA 選擇清單新增垃圾桶按鈕，使用者確認後將指定 `.safetensors` 移至 Windows 資源回收筒。

本輪只做唯讀程式調查；未修改應用程式、未移動或刪除任何模型、未操作正式服務、未執行 GPU 或外部 API，也未做 Git 寫入。

## 2. 已確認的程式事實

1. `server.py::fetch_lora_list()` 透過 ComfyUI 的 `GET /models/loras` 取得的是相對名稱清單；`H._loras()` 只回傳 `name/display/sub`，沒有實際檔案絕對路徑。
2. `server.py` 沒有 import 或呼叫 `comfy_lora_paths.py`，目前沒有可供刪除 API 使用的已驗證 LoRA 根目錄。
3. `comfy_lora_paths.py` 開頭明確說明：短命子程序重新 import `folder_paths`、重讀 YAML 只能得到「重建候選」，不能證明 live ComfyUI 的實際路徑；prestartup script 可能在載入後改變路徑，YAML 也可能在啟動後變更。
4. `comfy_lora_paths.py::resolve_lora_paths()` 即使成功重建候選，仍回傳 `grade=B / LIVE_UNVERIFIED`，並明確記錄「缺少 live process 的獨立驗證來源」。這不是可安全刪除的路徑證據。
5. ComfyUI 清單名稱可含子資料夾；多個 LoRA 根目錄可能有相同相對名稱。只依相對名稱拼接某個推測根目錄，可能移錯檔案。

## 3. 阻擋原因

**目前無法證明「清單上的 LoRA 名稱」對應到哪一個實際檔案。**

即使後端使用 Windows Shell 的 `FOF_ALLOWUNDO` 移入資源回收筒，也只保證「指定的路徑可還原」，不能保證「指定的路徑就是 ComfyUI 清單中那個 LoRA」。若選錯同名檔案，仍會造成使用者模型被錯誤移走。

因此依停止條件，不新增會對推測路徑執行檔案移動的 API，也不先放一顆無法安全工作的垃圾桶按鈕。

## 4. 建議的最小解法

先補足一個**來自正在執行的 ComfyUI 的即時路徑解析來源**，對指定相對名稱回傳 ComfyUI 當下真正解析到的檔案路徑；Simple UI 再對該路徑做根目錄白名單、普通檔案、reparse point、路徑競態與副檔名驗證，最後才呼叫 Windows Shell 移至資源回收筒。

目前專案沒有這個 live path API。要補足它，可能需要在 ComfyUI 執行環境增加本機擴充／自訂節點或等價的 live-process 橋接；這會擴大到 ComfyUI 安裝內容與正式環境，超出本次授權。

## 5. 測試與 Git

- 修改前測試：未執行；已在確認路徑來源不足後停止，沒有程式修改需要建立測試基準。
- 修改後測試：未執行；沒有程式修改。
- 正式服務、模型、使用者資料：未操作。
- Git：未寫入。開始時 branch `main`，HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；工作區原有修改與未追蹤檔案均保留。
- CodeGraph：開始時有 pending changes；本調查以實際檔案為準。
- `devtools/LESSONS.md`：不存在。

## 6. 結論

**暫不可進入 UI／刪除 API 實作。** 需要先決定是否授權擴大範圍，為 ComfyUI 增加一個只回報 live LoRA 實際解析路徑的本機橋接。沒有這個來源前，不應以猜測路徑執行任何檔案移動。