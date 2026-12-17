# LoRA live path bridge：最小實作方式調查

日期：2026-11-29
任務性質：唯讀調查
結論：**可行，建議以一個 ComfyUI custom node 擴充註冊唯讀 API；目前未安裝、未修改、未重啟。**

## 1. 本輪範圍與安全界線

- 只讀取 Sid-simple-ui 與本機 ComfyUI 原始碼、啟動批次檔及 custom_nodes 目錄清單。
- 未修改 ComfyUI 上游、custom_nodes、Simple UI 或正式設定。
- 未啟動／停止／重啟任何服務，未呼叫正式 ComfyUI API，未讀取模型檔案內容，未移動模型或使用者資料。
- 未執行 GPU、生圖或外部 API；未做 Git 寫入。

## 2. 已確認的關鍵證據

### 2.1 ComfyUI 本身有精確的 LoRA 路徑解析函式

- `ComfyUI/folder_paths.py:450-467`：`get_full_path(folder_name, filename)` 會依 `folder_names_and_paths[folder_name][0]` 的順序尋找第一個存在的檔案。
- `ComfyUI/nodes.py:744`：內建 LoRA 載入器使用 `folder_paths.get_full_path_or_raise("loras", lora_name)`。
- `ComfyUI/comfy_extras/nodes_hooks.py:321`、`nodes_train.py:687`、`nodes_lora_stack.py:11`、`nodes_lora_debug.py:41` 也使用同一解析機制。
- `ComfyUI/server.py:763`：既有 `/view_metadata/{folder_name}` 路由也透過 `folder_paths.get_full_path()` 解析實際檔案，但只回傳 metadata，不回傳路徑。

因此，若要取得「ComfyUI 當下真正會載入的檔案」，不必自行重建 YAML 或猜測目錄；在 ComfyUI 執行環境內呼叫同一個 `get_full_path_or_raise("loras", name)` 即可取得相同解析結果。

### 2.2 ComfyUI 官方支援 custom node 註冊 HTTP API 路由

- `ComfyUI/custom_nodes/example_node.py.example:116-119` 官方範例直接使用 `from server import PromptServer`，再以 `@PromptServer.instance.routes.get("/hello")` 註冊 API。
- `ComfyUI/server.py:260-329`：建立 `PromptServer` 時設定 `PromptServer.instance`，並建立 `self.routes`。
- `ComfyUI/main.py:612`：建立 PromptServer 後才呼叫 `nodes.init_extra_nodes(...)` 載入 custom nodes，因此 custom node 匯入時可取得 `PromptServer.instance`。
- `ComfyUI/nodes.py:2255-2347`：custom node loader 支援 `NODE_CLASS_MAPPINGS` 或 V3 `comfy_entrypoint`；官方範例採 V3 extension。
- `ComfyUI/server.py:1342-1348`：啟動階段會把已註冊的 `self.routes` 加入 aiohttp app。

這代表只需新增一個獨立 custom node 資料夾與 `__init__.py`，即可註冊唯讀路徑查詢 API；不需要修改 ComfyUI 上游 `server.py` 或 `folder_paths.py`，也不需要新增依賴。

### 2.3 本機啟動方式允許 custom nodes

- `C:\ComfyUI\ComfyUI_windows_portable\start_comfyui.bat` 使用 `python_embeded\\python.exe -s ComfyUI\\main.py --windows-standalone-build --output-directory D:\\ComfyUI_output`，沒有傳入 `--disable-all-custom-nodes`。
- `ComfyUI/custom_nodes` 目錄存在，目前目錄清單可見 `example_node.py.example`、`websocket_image_save.py` 及 `__pycache__`。
- `ComfyUI/main.py:180-200` 與 `ComfyUI/nodes.py:2354-2396` 顯示 custom nodes 會在正常啟動流程中載入；實際是否成功載入新擴充，仍須安裝後重啟才能驗證，本輪沒有做。

## 3. 建議的最小橋接設計

新增一個獨立資料夾，例如：

`C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\custom_nodes\sid_simple_ui_lora_bridge\__init__.py`

此擴充只註冊一個唯讀端點，例如 `GET /simpleui/lora-path`：

1. 僅接受一個 LoRA 相對名稱；嚴格拒絕絕對路徑、磁碟代號、空路徑段、`.`／`..`、NUL、斜線異常及非 `.safetensors`。
2. 在 live ComfyUI process 內呼叫 `folder_paths.get_full_path_or_raise("loras", name)`，取得與內建 LoRA Loader 相同優先順序的實際解析結果。
3. 同時取得 `folder_paths.get_folder_paths("loras")` 作為 live roots 證據；回傳給 Simple UI server 的資訊包含解析路徑與 root 資訊，不讓瀏覽器直接取得本機絕對路徑。
4. 不做任何檔案移動或刪除；本端點只回答「ComfyUI 目前會解析到哪個檔案」。
5. 端點錯誤使用穩定錯誤碼；檔案不存在、名稱不在目前清單、路徑越界或無法驗證時一律拒絕。

## 4. 必須保留的安全判斷

- `folder_paths.get_full_path()` 本身不是完整安全驗證器：它會對傳入名稱做 `os.path.join`／`os.path.relpath`，而 `os.path.isfile()` 會跟隨 symlink。因此 bridge 必須先嚴格驗證相對名稱，不能把前端輸入直接交給它。
- `folder_paths.get_full_path()` 會選擇第一個存在的 root。這與 ComfyUI LoRA Loader 的實際行為一致；若同名檔存在於多個 roots，bridge 應額外列出候選數量／根目錄索引，交由 Simple UI 的刪除政策決定是否拒絕歧義，不可默默選錯。
- Simple UI 執行資源回收筒操作前仍須重新查詢 bridge，並再次驗證來源檔案、root 邊界、普通檔案屬性與 Windows reparse point；不可信任先前 UI 載入清單時的舊路徑。
- 若要拒絕 symlink／junction 逃逸，需以 Windows reparse point／檔案屬性檢查處理來源與路徑元件；單靠 `realpath` 或 `isfile` 不足。
- 路徑查詢 API 僅供 Simple UI server 對 ComfyUI loopback 呼叫；不得把絕對路徑直接傳回瀏覽器，也不得把它做成公開網路服務。

## 5. 後續正式實作範圍

在取得使用者授權後，可分成同一個小任務完成：

1. 在 ComfyUI `custom_nodes` 新增上述最小唯讀 bridge（不修改上游核心檔案）。
2. Simple UI server 新增內部呼叫 bridge 的路徑查詢函式；bridge 不可用時刪除功能停用並顯示明確提示。
3. 再新增 Simple UI 的受限刪除 API，僅在使用者 UI 二次確認後執行 Windows Shell `FOF_ALLOWUNDO` 資源回收筒操作；禁止永久刪除 fallback。
4. UI 每列新增垃圾桶按鈕、確認視窗；成功才刷新清單與選取狀態。
5. 用 mock Comfy bridge、暫存模型根目錄及隔離測試覆蓋路徑驗證與 API；不得用正式模型做刪除測試。

## 6. 測試、環境與 Git 狀態

- 本輪為唯讀調查，未執行修改前測試（沒有程式修改）。
- 未執行修改後測試（沒有程式修改）。
- 未驗證實際 custom node 載入成功；需在安裝後經使用者授權重啟 ComfyUI 才能驗證。
- 正式服務、模型、使用者資料：未操作。
- Repo：`C:\ComfyUI\simple_ui`；Branch：`main`；HEAD：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`。
- 工作區原有修改與未追蹤報告均保留；本輪只新增本報告，沒有 Git 寫入。
- CodeGraph：開始時 `pendingChanges=0`，索引最新。
- `devtools/LESSONS.md` 不存在。

## 7. 結論

**橋接方案可行，且比重建 YAML 路徑可靠得多。** 建議採用 ComfyUI custom node route，直接使用 live `folder_paths.get_full_path_or_raise("loras", name)`，與 ComfyUI 自己載入 LoRA 的路徑解析保持一致。

本輪尚未安裝或修改 custom node，也未重啟 ComfyUI。下一步若使用者授權，才進入 bridge + Simple UI 垃圾桶功能的正式實作；因安裝 custom node 需要寫入 ComfyUI 正式環境，且要重啟 ComfyUI 才能載入，必須另外明確授權這兩項操作。