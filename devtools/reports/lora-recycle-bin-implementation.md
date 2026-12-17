# LoRA 資源回收筒刪除功能實作

日期：2026-11-29

## 1. 目標與授權範圍

在 LoRA 選擇清單每個本機模型旁加入刪除入口。使用者二次確認後，將模型移至 Windows 資源回收筒；成功後刷新清單並移除該模型的個人選取設定；失敗時保留原檔與原選取狀態。

本次授權：新增 ComfyUI custom node、修改 Simple UI、執行隔離測試、建立報告；不操作現有模型、不啟停正式服務、不做 Git 寫入。

## 2. 開始前狀態與測試基準

- Repo：C:\ComfyUI\simple_ui
- Branch：main
- HEAD：b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b
- Remote：origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git
- 開始時工作區已有多項使用者修改與未追蹤報告；本任務未清理、覆蓋或整理既有內容。
- devtools/LESSONS.md 不存在。
- CodeGraph 開始時索引最新。

修改前基準：
- python devtools/lora_api_test.py：27 tests passed。
- node devtools/lora_core_test.mjs：37 tests passed。
- node devtools/lora_ui_test.mjs：失敗。測試瀏覽器回到 chrome-error://chromewebdata/，等待 app 載入逾時（app 載入 false）。未為了讓測試通過而啟動正式 Simple UI。

## 3. 實作內容

### 3.1 ComfyUI live-path bridge

新增：

C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\custom_nodes\sid_simple_ui_lora_bridge\__init__.py

- 註冊 GET /simpleui/lora-path，不新增可見 Workflow 節點。
- 在 live ComfyUI process 內呼叫 folder_paths.get_full_path_or_raise("loras", name)，與 ComfyUI 內建 LoRA loader 使用相同解析器。
- 取得 folder_paths.get_folder_paths("loras")，逐一檢查同名候選；多個不同實體檔案同名時回報歧義，交由 Simple UI 拒絕刪除。
- 拒絕絕對路徑、磁碟代號、..、空路徑段、ADS 冒號及非 .safetensors。
- API 僅接受 loopback 來源、X-Sid-SimpleUI-Bridge: 1 與專用 User-Agent: SidSimpleUIBridge/1；一般瀏覽器無法透過 fetch 設定該 User-Agent。
- Bridge 本身只解析路徑，不搬動或刪除檔案。

### 3.2 Simple UI 後端

修改 server.py：

- 新增 POST /api/lora-recycle，沿用既有 X-SimpleUI + Origin 同源守衛。
- 先確認名稱仍存在於 ComfyUI 即時 LoRA 清單，再向 bridge 查詢 live path。
- 驗證唯一候選、絕對路徑、root/name 精確對應、root 邊界、普通檔案型別、.safetensors 副檔名，並拒絕 symlink / junction / reparse point。
- Bridge 不可用、模型不在清單、路徑歧義或任何安全驗證失敗時，均停止且不呼叫 Shell。
- 使用 Windows SHFileOperationW 的 FO_DELETE + FOF_ALLOWUNDO 移至資源回收筒；不使用 os.remove、unlink 或 shutil.move 作為永久刪除替代方案。Shell 回報失敗或原路徑仍存在時回報失敗。
- 回應只包含成功狀態，不把絕對路徑回傳瀏覽器。
- 額外封鎖 /comfy/simpleui/lora-path 反向代理路徑，避免透過既有 /comfy/* 代理讀取 bridge 絕對路徑。

### 3.3 LoRA 選擇 UI

修改 app.js、app.css：

- 每個本機 LoRA 項目旁新增紅色資源回收筒按鈕。
- 點擊後使用 window.confirm 二次確認，文案明確說明移至 Windows 資源回收筒、可還原且不永久刪除。
- 請求期間停用該項目刪除按鈕，避免重複提交。
- API 成功後才移除 S.loras 中該模型設定、清除 active 編輯狀態與該模型的 Civitai 請求狀態，並刷新 LoRA 清單。
- API 失敗時不改動 S.loras，原選取、權重與觸發詞設定保留。
- 若檔案已成功移動但 localStorage 設定保存失敗，UI 會警告設定未保存，不冒充完整成功。

## 4. 新增測試

- devtools/lora_recycle_bin_test.py：13 項隔離後端測試。使用 TemporaryDirectory 測試檔與替身 Shell，不接觸正式模型。
- devtools/lora_live_path_bridge_test.py：18 項 bridge 測試。stub folder_paths、PromptServer、aiohttp，不啟動 ComfyUI。
- devtools/lora_recycle_bin_ui_test.mjs：7 項 UI contract 測試，檢查確認流程、同源 Header、失敗保留狀態、成功後清理及 Shell 回收旗標。

## 5. 測試結果

| 測試 | 結果 |
|---|---:|
| python -m py_compile server.py devtools/lora_recycle_bin_test.py devtools/lora_live_path_bridge_test.py | 通過 |
| node --check app.js | 通過 |
| python devtools/lora_recycle_bin_test.py | 13 PASS |
| python devtools/lora_live_path_bridge_test.py | 18 PASS |
| node devtools/lora_recycle_bin_ui_test.mjs | 7 PASS |
| Windows SHFileOperationW smoke test（僅一次性 temp 測試檔） | 通過；檔案已進資源回收筒，原路徑消失 |
| python devtools/lora_api_test.py | 27 PASS |
| node devtools/lora_core_test.mjs | 37 PASS |
| git diff --check | 通過；只有既有 LF/CRLF 提示，無 whitespace error |
| codegraph sync / codegraph status | 已同步，索引最新 |

本次沒有啟動或重啟 ComfyUI / Simple UI，沒有呼叫正式 bridge API，沒有移動任何現有模型，也沒有執行生圖或 GPU 測試。

## 6. 尚未完成的實機驗收與風險

1. Custom node 尚未由正式 ComfyUI 載入驗證。需使用者手動重啟 ComfyUI，確認啟動日誌沒有 custom node 載入錯誤。
2. Simple UI 後端尚未載入新版程式。server.py 的新 API 需在使用者手動重啟 Simple UI 後才會生效。
3. 尚未對任何正式 LoRA 執行實際資源回收筒移動。Windows SHFileOperationW 已用本次建立的一次性 temp 測試檔實際驗證，檔案成功進入資源回收筒且原路徑消失；正式模型仍未觸碰。資源回收筒內會留有一個 sid-simple-ui-recycle-smoke-*.tmp 測試項目。
4. node devtools/lora_ui_test.mjs 的基準測試因 Chrome 頁面載入失敗而未能完成；本次以 UI contract 測試補足靜態流程檢查，沒有宣稱真實瀏覽器 E2E 通過。
5. 若多個 LoRA roots 有同名模型、路徑含 symlink/junction/reparse point、bridge 未載入或 Shell 無法移入回收筒，功能會拒絕操作；這是刻意的 fail-closed 行為。

## 7. Git 最終狀態

- 未執行 stage、commit、push、reset、restore、stash、checkout 或 clean。
- app.js、app.css、server.py 在任務開始前已是使用者修改中的檔案；本次只在已確認的 LoRA 清單 UI、API 路由與 LoRA helper 區域加入功能，未覆寫其他既有修改。
- 本次新增三個測試檔；本報告亦為新檔。
- 既有未追蹤報告與其他使用者修改全部保留。
