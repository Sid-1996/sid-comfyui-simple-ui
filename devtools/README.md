# devtools/ — 驗收工具與紀錄

開發者工具區，不影響正式應用（根目錄的檔案才是產品程式碼）。歷史報告索引見 [`reports/README.md`](reports/README.md)；技術規範見根目錄 [`AGENTS.md`](../AGENTS.md)。

### 審查門禁（唯讀）

`python devtools/review_gate.py` 是提交前的唯讀檢查：語法、CI 測試登記漂移、doctor 文件一致性、`<script>` 載入順序、`*_START/*_END` 切片標記、敏感資訊／使用者資料掃描與變更風險提示。不啟動服務、不修改檔案；判據見 [`docs/code-review-standard.md`](../docs/code-review-standard.md)，流程見 [`docs/code-review-process.md`](../docs/code-review-process.md)。

### CI 涵蓋範圍

- `.github/workflows/ci.yml` 除純 Node／Python 單元測試外，另有 `windows-browser-e2e` job 跑三支自起隔離環境、無 GPU 的瀏覽器 E2E：`history_search_e2e_test.mjs`、`history_detail_e2e_test.mjs`、`history_compose_e2e_test.mjs`。三者各自使用隨機 Port、暫存 SQLite／`LOCALAPPDATA`／輸出資料夾與獨立 headless Chrome profile，不碰正式服務與使用者資料。
- `cdp_lib.mjs` 預設使用 Windows 官方 Chrome 路徑，可用 `CHROME_PATH` 環境變數覆寫；需 Node 22+ 的內建 WebSocket，故該 job 固定 Node 24。
- 其餘需本機真實模型／WD14／GPU 的 E2E 仍由 `review_gate.py` 以 INFO 清單提示，須人工在隔離環境驗收。
- 2026-12-31 已在隔離輸出／`LOCALAPPDATA` 下以真實 ComfyUI 0.45.0（RTX 3060）＋WD14 Worker 跑完這 13 支，全數通過；全程未寫入正式 `D:\ComfyUI_output` 或正式 `%LOCALAPPDATA%\SidSimpleUI`。其中 `lora_ui_test.mjs` 的 Checkpoint 精確辨識需以 ComfyUI 的 embedded Python 啟動隔離 server（才能讀到 `folder_paths` 與本機檔案大小），且每次重跑前應重啟 server 以避免 300 秒 Civitai 快取讓 mock 請求計數落空；`wd14_*` 三支的標籤容器為 `#revTags`，反推結果預設不勾選（需點「選取目前顯示」再「加入目前提示詞」）。

## 先讀這段：測試環境不等於正式環境

舊文件寫「全部用 CDP 驅動本機 Chrome」、「每支腳本都用獨立臨時 Chrome profile」、「前置條件：正式 `server.py`（7860）與 ComfyUI（8188）都要開著」——**這三句都不是全部測試的通用事實**。

現況分成幾類：

- **純資料／原始碼檢查**：`node` 直接跑，不開瀏覽器、不連任何服務，只讀程式碼或抽區段執行。
- **隔離 API 測試**：Python 自己起 mock ComfyUI／mock Civitai 與臨時 server（127.0.0.1 隨機 port），不碰正式 7860／8188。
- **隔離 E2E**：用 mock + 獨立 Port（例如 7861/18188/18189）+ 獨立 headless Chrome profile，不碰使用者 Chrome。
- **正式環境 E2E／量測**：少數舊腳本真的連正式 7860，且會真實生成（佔用 GPU）；執行前要格外確認。
- **WD14 測試**：需要本機另架的 WD14 Worker／venv，公開 Repo 不含；部分會真實反推（CPU）或真實生成。

> 不需要為了文件完整性執行大量測試。依修改範圍挑幾支跑即可；歷史報告的測試數字是**當時快照**，不是目前所有測試的固定數量。

## 1. Node 純資料與核心邏輯測試

不開瀏覽器、不連服務、不碰 GPU。命令都在 repo 根目錄執行。

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `prompt_core_test.mjs` | PromptEntry 14 欄位、品質詞、negative 解析、Composer 組裝；用 `vm` 載入 `prompt_core.js` | `node devtools/prompt_core_test.mjs` | 只需 Node；無服務、無 mock、無 port |
| `wd14_preview_test.mjs` | 反推加入前的预览 planner（正規化、去重、不覆蓋既有文字） | `node devtools/wd14_preview_test.mjs` | 從 `app.js` 抽區段執行；無服務、無 GPU |
| `shot_reverse_test.mjs` | 結果卡直接 WD14 反推：按鈕與主次分層、同源送圖、不改燈箱與既有動作、分析中／外部網址／過大／讀取失敗的防護 | `node devtools/shot_reverse_test.mjs` | 靜態檢查 + 從 `app.js` 抽 `reverseImageUrl` 與舞台點擊處理器於 `vm` 執行；無瀏覽器、無服務、無 GPU |
| `tag_taxonomy_test.mjs` | 標籤分類體系一致性：粗分類 id 不得新增、`tag_categories.js` 的 MAP 值必須合法、`tags.js` CATS 每個標籤都有收錄且落在允許的粗分類、例外清單不得腐爛、中文名不得用英文佔位、成人向分類不得外流到 style／非成人粗分類 | `node devtools/tag_taxonomy_test.mjs` | 只讀 `tags.js`／`tag_categories.js`／`app.js`；無瀏覽器、無服務、無 GPU |

## 2. Prompt Composer／整合契約測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `prompt_integration_contract_test.mjs` | 檢查 `app.js`／`tags.js`／`index.html` 的生成、snapshot、preview、history 區段是否與 Composer 契約一致（含 script 順序） | `node devtools/prompt_integration_contract_test.mjs` | 只讀原始碼；無服務、無 port |

## 3. History／分類套用測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `history_reuse_test.mjs` | 文字／完整還原分流、確認流程、snapshot 與生成整合；用假 localStorage | `node devtools/history_reuse_test.mjs` | 純資料 + stub storage；無服務 |
| `history_reuse_adjust_test.mjs` | 歷史「狀態還原」可調整版：逐項勾選標籤、Negative／LoRA／補充描述三種模式、預設狀態與舊「全有或全無」一致、缺資料仍擋下 | `node devtools/history_reuse_adjust_test.mjs` | 純資料 + stub storage；無服務 |
| `category_apply_test.mjs` | 分類套用 planner 純資料（搭配真正的 `tag_categories.js`） | `node devtools/category_apply_test.mjs` | 不開瀏覽器、不連 ComfyUI |
| `category_apply_ui_test.mjs` | 分類套用 UI 層：渲染、事件、XSS 轉義、單次提交、不碰 neg／設定 | `node devtools/category_apply_ui_test.mjs` | 極小 DOM stub；無瀏覽器、無服務 |
| `history_db_test.py` | 歷史資料庫核心：ingest／分頁／排序／軟刪除／root 授權／安全邊界 | `python devtools/history_db_test.py` | 暫存目錄 + 獨立 SQLite；不碰正式 DB |
| `history_created_at_test.py` | `created_at` 毫秒／奈秒統一與 cursor 分頁 | `python devtools/history_created_at_test.py` | 暫存目錄 + 獨立 SQLite；不碰正式 DB |
| `history_prompt_sel_compat_test.py` | `sel`／分類套用資料的相容契約 | `python devtools/history_prompt_sel_compat_test.py` | 暫存目錄 + 獨立 SQLite；不碰正式 DB |
| `history_pending_ui_test.mjs` | pending 暫存、API 路由與前端取用 | `node devtools/history_pending_ui_test.mjs` | 讀原始碼 + stub；無瀏覽器、無服務 |
| `history_dimensions_test.py` | 生成尺寸寫入契約：正式欄位 `width`/`height`、舊別名 `w`/`h`、非法值不落地、列表與燈箱顯示來源 | `python devtools/history_dimensions_test.py` | 暫存目錄 + 獨立 SQLite + 合成 PNG；不碰正式 DB／圖片 |
| `history_live_refresh_test.mjs` | 生成後歷史即時更新：合併規則、去重、分頁 cursor 不動、歷史庫視窗同步重繪、ingest payload 欄位契約 | `node devtools/history_live_refresh_test.mjs` | 從 `app.js` 抽區段於 `vm` 執行 + stub；無瀏覽器、無服務 |
| `history_search_test.py` | 歷史庫關鍵字搜尋：檔名／Positive Prompt／補充描述命中、無結果、cursor 分頁與搜尋條件一致、`%` `_` `\\` 保持字面意義、空白關鍵字、長度上限 | `python devtools/history_search_test.py` | 暫存目錄 + 獨立 SQLite + 臨時 server（隨機 port）；不碰正式 DB／圖片 |
| `history_search_ui_test.mjs` | 搜尋 UI 狀態隔離：搜尋結果不覆蓋 `S.hist`、搜尋／清除／載入更多流程、點擊卡片索引、即時更新不污染搜尋結果、失敗狀態 | `node devtools/history_search_ui_test.mjs` | 從 `app.js` 抽區段於 `vm` 執行 + stub；無瀏覽器、無服務 |
| `history_compose_planner_test.mjs` | 素材增量組合（加入素材…）的純資料 planner：來源資料判為 original／reconstructed／unavailable、推定資料候選預設不勾、不寫回來源 | `node devtools/history_compose_planner_test.mjs` | 載入 `category_apply_core.js`，並從 `app.js` 抽出 WD14 planner、`COMPOSE_PLANNER` 於 `vm` 執行；無瀏覽器、無服務 |
| `history_compose_ui_test.mjs` | 素材增量組合（加入素材…）的 UI 層：從燈箱開啟、來源資料不可用時的白話提示、歷史搜尋使用自己的狀態（含競態與載入更多）、來源切換與移除、分類多選與快速鍵 | `node devtools/history_compose_ui_test.mjs` | `vm` 抽區段 + stub DOM；無瀏覽器、無服務 |
| `history_lightbox_test.mjs` | 新生成圖片放大不得顯示舊歷史圖：舞台點擊用 `S.results` 與卡片索引、歷史列點擊仍用 `S.hist` 與原始索引、下載／刪除等其他動作不受影響 | `node devtools/history_lightbox_test.mjs` | 從 `app.js` 抽出舞台與歷史列的點擊處理器，於 `vm` 以最小 stub 執行；無瀏覽器、無服務 |
| `category_apply_compat_test.mjs` | 推定分類資料（reconstructed）的隔離相容測試：`caHistoryData()` 的來源判定、燈箱在推定資料下的按鈕控制、固定警告、候選預設不勾、unknown 原樣保留、不允許隱含刪除 | `node devtools/category_apply_compat_test.mjs` | 載入 `category_apply_core.js`、`tag_categories.js` 與 `app.js` 的分類套用 UI 區塊；無瀏覽器、無服務 |
| `history_compose_e2e_test.mjs` | 素材增量組合（加入素材…）的端對端驗收：以 headless Chrome 操作真實頁面 | `node devtools/history_compose_e2e_test.mjs` | **自起隔離環境**：隨機 Port 的 server.py + 暫存 SQLite + 暫存輸出資料夾 + 暫存 `LOCALAPPDATA`（`COMFY_URL` 刻意連不上）+ 獨立 headless Chrome profile；不碰正式 7860/8188、不碰使用者 Chrome、無 GPU |
| `history_detail_core_test.mjs` | 歷史圖片「這張的設定」與「兩張比較」的純資料層：完整／推定／無資料三態、LoRA 與標籤權重、標籤／LoRA／參數差異、可否比較的白話判定、純函式不改寫來源 | `node devtools/history_detail_core_test.mjs` | 載入 `tag_semantics.js`＋`category_apply_core.js`＋`history_detail_core.js` 於 `vm`；無瀏覽器、無服務、無 GPU |
| `history_detail_e2e_test.mjs` | 燈箱「這張的設定」面板、「加入比較」並列差異、動作列分層的端對端驗收：版面不重疊不捲動、換圖面板跟著換、舊紀錄不編造資料、選單互斥與 Esc 層級 | `node devtools/history_detail_e2e_test.mjs` | **自起隔離環境**：隨機 Port 的 server.py + 暫存 SQLite + 暫存輸出資料夾 + 暫存 `LOCALAPPDATA`（`COMFY_URL` 刻意連不上）+ 合成 PNG + 獨立 headless Chrome profile；不碰正式 7860/8188、不碰使用者 Chrome、無 GPU；截圖需保留時設 `HIST_DETAIL_KEEP=1` |
| `history_api_test.py` | 歷史 API 路由：狀態與根目錄授權、待送重試入庫、分頁、按 id 讀圖、移除／使用者標記、重掃與舊資料遷移、同源守衛、刪圖前的各種拒絕條件 | `python devtools/history_api_test.py` | 臨時 server（隨機 Port）+ 暫存 SQLite／備份／輸出資料夾 + 合成 PNG；`COMFY_URL` 指向連不上的位址；覆寫 `server.DATA_DIR`／`_KEY_PATH`／`LOG_DIR` 指到暫存目錄；不碰正式 7860/8188、不碰使用者資料 |
| `history_production_migration_test.py` | 正式 DB 一次性遷移的安全閘：未 opt-in 一律拒絕、dry-run 不改位元組、備份目錄必須在正式目錄外、備份驗證失敗或 DB 上鎖時擋下、遷移只動 `created_at` | `python devtools/history_production_migration_test.py` | 把預期的正式 DB 路徑 patch 到暫存目錄，所有讀寫只在暫存 SQLite；不載入正式 DB |

## 4. LoRA Migration／核心／Trigger Words 測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `lora_migration_test.mjs` | v1→v2 交易、backup/quarantine/retry、M1–M8 非物件列原始 JSON 保全 | `node devtools/lora_migration_test.mjs` | `vm` + 假 storage/crypto；無服務 |
| `lora_core_test.mjs` | LoRA 正規化、權重、Trigger Words 清理、snapshot、Workflow 串接（含 0/1/多 LoRA） | `node devtools/lora_core_test.mjs` | 直接載入 `lora_core.js`；無瀏覽器、無 ComfyUI |
| `lora_trigger_words_ui_test.mjs` | Trigger Words／作者建議 UX 的原始碼契約檢查（`app.js`、`lora_core.js`、`app.css`、`server.py`） | `node devtools/lora_trigger_words_ui_test.mjs` | 靜態檢查；無瀏覽器、無服務 |
| `lora_trigger_position_test.mjs` | LoRA 觸發詞排序與位置設定：預設「前面」順序（品質詞→觸發詞→標籤→自由文字）、切「最後」完全回到舊版順序、兩模式詞集合相同、`loraGroups` 與 `entry.lora` 來源旗標、觸發詞區段連續、同名標籤仍勝出、`autoTrigger=false` 不注入；附 `app.js`／`index.html` 靜態契約（預設 front、只認 end、設定控件存在） | `node devtools/lora_trigger_position_test.mjs` | 純 `vm` 載入 `prompt_core.js`；無瀏覽器、無服務、無 GPU |
| `lora_download_ui_test.mjs` | 探索中心下載按鈕與作者建議保存的契約：下載按鈕只帶 versionId、下載中／成功／失敗狀態與 aria-live、下載後刷新本機 LoRA 清單、保存只碰 `authorSuggestions.civitai`、回收筒入口仍呼叫既有 API、保存作者建議不清個人詞也不開 autoTrigger | `node devtools/lora_download_ui_test.mjs` | 靜態檢查 `app.js`／`index.html` + `vm` 跑保存函式；無瀏覽器、無服務 |
| `lora_recycle_bin_ui_test.mjs` | LoRA 回收筒的原始碼契約：每個本機 LoRA 都有回收筒按鈕、刪除前二次確認並說明可還原、使用者確認後才 POST（帶 `X-SimpleUI`）、API 失敗不改變原本選取 | `node devtools/lora_recycle_bin_ui_test.mjs` | 只讀 `app.js`／`app.css`／`server.py`；無瀏覽器、無服務 |
| `lora_author_persistence_test.mjs` | 作者建議觸發詞持久化回歸：貼上不同版本但抓取失敗、取消版本連結、歷史還原「以歷史取代」三種情況下建議詞不消失；`loraSave` 後伺服器端有存檔可取回；伺服器端 Civitai 快取可在清掉 localStorage 後還原 | `node devtools/lora_author_persistence_test.mjs` | 暫存 `LOCALAPPDATA` + 隨機 Port 的 server.py + 本機 mock；不連正式 7860/8188、不連真實 Civitai、不開瀏覽器、無 GPU |
| `lora_author_persistence_e2e_test.mjs` | 同上的瀏覽器端到端版本（驗收 a–e），操作真實頁面 | `node devtools/lora_author_persistence_e2e_test.mjs` | 獨立 headless Chrome profile + 自己的 server.py（隨機 Port + 暫存 `LOCALAPPDATA`）+ 本機 mock Civitai；`COMFY_URL` 故意不可達（不生圖）；不連正式 7860/8188、不碰使用者 Chrome、無 GPU |

## 5. Civitai Explorer／Personal API Key 測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `lora_explorer_core_test.mjs` | 探索中心純資料：Checkpoint 辨識、排序、圖片安全分類、版本 URL | `node devtools/lora_explorer_core_test.mjs` | 直接載入 `civitai_core.js`；不連 Civitai |
| `lora_explorer_api_test.py` | 探索中心後端路由（status/search/version），驗證 nsfw/cursor/錯誤分類 | `python devtools/lora_explorer_api_test.py` | 自起 mock Civitai + mock ComfyUI + 臨時 server（隨機 port）+ 暫存 `DATA_DIR`；**不連真實 Civitai／正式 7860/8188** |
| `lora_personal_key_test.py` | 個人 API Key：DPAPI 保存、status/set/test/remove、Bearer 與 redirect 安全；用假金鑰 | `python devtools/lora_personal_key_test.py` | 臨時 `DATA_DIR` + mock Civitai + 隨機 port；**不呼叫真實 Civitai、不用真實 Key** |
| `lora_personal_key_ui_test.mjs` | Key UI 靜態檢查：輸入框型態、清除、同源 header、不得寫 localStorage/URL | `node devtools/lora_personal_key_ui_test.mjs` | 只讀原始碼；無瀏覽器、無服務 |
| `lora_download_test.py` | 探索中心「下載並安裝」一鍵下載的隔離 mock 測試（金鑰用假值，並驗證金鑰絕不送到 CDN） | `python devtools/lora_download_test.py` | 全部走 127.0.0.1 隨機 Port：mock Civitai metadata + mock CDN + mock Comfy bridge + 臨時 LoRA 資料夾 + 臨時 server；覆寫 `server.DATA_DIR`／`_KEY_PATH`；不連真實 Civitai／CDN／正式 7860/8188、不下載真實模型、不碰正式模型資料夾 |

> 以上都不需要使用者提供 Civitai API Key；任何真實憑證都不得進入測試、fixture 或報告。

## 6. Python API／Mock 測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `lora_api_test.py` | `/api/loras`、`/api/lora-meta` 的名稱安全、metadata 解析與錯誤分類 | `python devtools/lora_api_test.py` | 自起 mock ComfyUI + 臨時 server（隨機 port）+ 暫存 `DATA_DIR`；不碰正式服務、模型與使用者資料 |
| `lora_recycle_bin_test.py` | LoRA 回收筒 API：同源守衛、不讓瀏覽器經 `/comfy` 代理讀到 bridge 絕對路徑、路徑跳脫／不在即時清單／bridge 不可用／同名歧義／reparse point 一律拒絕、成功回應不洩漏絕對路徑、Shell 失敗保留原檔 | `python devtools/lora_recycle_bin_test.py` | 在行程內 `import server` 並 stub 掉 bridge／Shell，只在 `TemporaryDirectory` 內建檔；覆寫 `server.DATA_DIR`／`_KEY_PATH` 指到暫存目錄；不碰正式服務、模型與使用者資料 |
| `test_output_dir_config.py` | 輸出資料夾設定 B1/B2/B3 與並行保存競態 | `python devtools/test_output_dir_config.py` | 模組隔載入 + 暫存目錄；不連服務、不讀正式輸出 |
| `static_serving_test.py` | 靜態檔服務契約：gzip 壓縮、ETag／304、`Cache-Control`（文字 `no-store`、資產可快取）、`Vary` | `python devtools/static_serving_test.py` | 自起隔離 server（隨機 Port + 暫存 `LOCALAPPDATA`）；不碰正式 7860／使用者資料 |
| `lora_mock_comfy.py` | **測試用 helper**：假 ComfyUI（`/models/loras`、`/prompt`、`/history` 等） | `python devtools/lora_mock_comfy.py --port 18188` | 只監聽 127.0.0.1；無 GPU；供 E2E 搭配 |
| `lora_mock_civitai.py` | **測試用 helper**：假 Civitai 公開 API（`/api/v1/models`） | `python devtools/lora_mock_civitai.py --port 18189` | 只監聽 127.0.0.1；不下載、無 GPU；供 E2E 搭配 |

## 7. ComfyUI LoRA 路徑測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `comfy_lora_paths_test.py` | `comfy_lora_paths.py` 的路徑解析器：mock process/WMI/PEB/子程序輸出 | `python devtools/comfy_lora_paths_test.py` | 不啟動服務、不碰 GPU、不連 Civitai、不建模型目錄；唯一接近真實的子程序只唯讀 import ComfyUI `folder_paths` |
| `lora_live_path_bridge_test.py` | ComfyUI 自訂節點 bridge（`sid_simple_ui_lora_bridge`）：不新增可見 Workflow 節點、只註冊 loopback 的 path／roots API、拒絕不安全名稱、live resolver 回傳唯一檔案與 root、找不到與同名歧義的錯誤回報 | `python devtools/lora_live_path_bridge_test.py` | stub `PromptServer`／`aiohttp`／`folder_paths`，不啟動服務；**需要本機 ComfyUI 已安裝該 bridge**（公開 Repo 不含） |

## 8. PowerShell 程序控制測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `test_ui_control_process.ps1` | `ui_control.ps1` 的停止／重複清理／狀態查詢（完整路徑比對） | `powershell -NoProfile -File devtools/test_ui_control_process.ps1` | temp 中副本 + 全覆寫 Port／程序查詢／Start/Stop-Process；**不連接、不停止正式服務** |
| `test_ui_control_wd14.ps1` | WD14 環境變數注入與啟動參數隔離測試 | `powershell -NoProfile -File devtools/test_ui_control_wd14.ps1` | temp 副本 + mock server；不碰正式服務；會還原環境變數 |

## 9. WD14 啟動環境測試

這些需要本機另架的 WD14 Worker／venv（公開 Repo 不含）；依需求挑選，不要在一般驗收一次全跑。

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `wd14_api_test.py` | 後端 API：格式/大小、Worker 啟動與崩潰重啟、併發、暫存清理 | `& 'C:\ComfyUI\tools\wd14-venv\Scripts\python.exe' devtools/wd14_api_test.py` | 需本機 WD14 venv + 正式或自建 7860；會真實反推（CPU） |
| `wd14_race_test.py` | Worker 跨行程 pending 競態、slot 綁定 process、崩潰後恢復 | `& 'C:\ComfyUI\ComfyUI_windows_portable\python_embeded\python.exe' devtools/wd14_race_test.py` | 需本機 WD14 Worker；CPU 推論，無 GPU |
| `wd14_tmpfile_test.py` | 暫存圖生命週期：成功即刪／逾時保留／崩潰保留／TTL 清理 | `& 'C:\ComfyUI\ComfyUI_windows_portable\python_embeded\python.exe' devtools/wd14_tmpfile_test.py` | 需本機 WD14 Worker；CPU 推論 |
| `wd14_perf_test.py` | **效能量測，非回歸測試**：執行緒上限、延遲、Worker RSS | `& 'C:\ComfyUI\tools\wd14-venv\Scripts\python.exe' devtools/wd14_perf_test.py` | 需本機 WD14 venv；會量測「生圖中反推」，可能伴隨 GPU 生圖，收取前先確認 |
| `wd14_ui_test.mjs` | 前端：反推 Modal、加入標籤不覆蓋 `sel`/`#pos`、去重、Rating 不入提示詞 | `node devtools/wd14_ui_test.mjs` | 獨立 headless Chrome profile + 7860 + 本機 WD14；需測試圖 `C:\ComfyUI\tmp\wd14_test\general_512.png` |
| `wd14_ui_429_test.mjs` | 429 忙碌提示與其他錯誤分類 | `node devtools/wd14_ui_429_test.mjs` | 同上；獨立 profile，不碰使用者 localStorage |
| `wd14_gen_test.mjs` | 成人向圖片呈現、生圖流程不受影響、生圖中反推延遲 | `node devtools/wd14_gen_test.mjs` | 同上；**會真實 GPU 生成**，屬特殊測試 |

## 10. UI Panel 測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `test_ui_panel_reporting.py` | `ui_panel.pyw` 解析 PowerShell JSON 與失敗標示 | `python devtools/test_ui_panel_reporting.py` | 不開 tkinter 視窗、不呼叫 `ui_control.ps1`、不碰正式服務 |

## 11. 瀏覽器 E2E 測試

`cdp_lib.mjs` 是共用 helper（最小 CDP 客戶端 + 版面量測），Node 24 內建 WebSocket，不需 npm。CDP 腳本多半用**獨立 headless Chrome profile**，不寫使用者正式 localStorage。

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `lora_ui_test.mjs` | LoRA／Prompt／Workflow／歷史／Civitai UI 的完整隔離 E2E | `node devtools/lora_ui_test.mjs --ui http://127.0.0.1:7861 --mock http://127.0.0.1:18188 --mockcv http://127.0.0.1:18189 --capture <temp>\cap.jsonl` | 先起 mock ComfyUI(18188)、mock Civitai(18189)，再以 `COMFY_URL=http://127.0.0.1:18188 SIMPLE_UI_PORT=7861 python server.py` 起隔離 UI；**不連正式 7860/8188、不碰使用者 Chrome、無 GPU**。第 18 項自設暫存 output root 並走 `/api/history/ingest` 注入合成歷史（不再寫 `ui.gallery`）；第 20 項 Checkpoint 精確辨識需本機 ComfyUI 的實際 checkpoint 檔案大小，否則 `/api/civitai/status` 回 `LOCAL_SIZE_UNAVAILABLE` |
| `tag_stats_runner.mjs` | 統計／收藏／正規化／跨分頁的自動化驗收 | `node devtools/tag_stats_runner.mjs` | 獨立 profile（CDP port 9777）+ 7860；生成流程用 mock fetch，**無 GPU、不碰使用者 localStorage** |
| `phase1_capture.mjs` | 1920×1080 截圖與三欄版面量測 | `node devtools/phase1_capture.mjs` | **連正式 7860** + 獨立 profile（CDP 9555）；只量版面 |
| `phase1_generate.mjs` | 生成中／結果／燈箱的版面驗證 | `node devtools/phase1_generate.mjs` | **連正式 7860** + 獨立 profile（CDP 9444）；**會真實生成（GPU）** |
| `phase11_tagname_test.mjs` | 已選標籤中文名稱一致性：一般／成人／已學習標籤與「已學習·正向」分類在生成前後、重新載入後都顯示中文，中文與英文搜尋正常，冷啟動的舊污染資料不會讓中文名變英文；結果寫回 `phase1_final_review/_phase11_test_report.json` | `node devtools/phase11_tagname_test.mjs` | 獨立 profile（CDP 9666）；**預設連正式 7860，T2／T9 會真實生成 2 張圖（GPU）**；可用 `SIMPLE_UI_URL=http://127.0.0.1:7861` 指向隔離實例＋mock ComfyUI（無 GPU） |
| `phase1_ui_polish_test.mjs` | 介面修補驗收：①分類首字徽章與名稱不黏字、②底列權重調解收合（點晶片本體或「⋯」都可展開／收起、同一時間只展開一顆、展開中看得出來、不會誤刪標籤、Enter／Space 可操作、拖曳排序仍可用）、③分類／群組／底列計數口徑分明、長標籤有省略號與 tooltip、④LoRA 作者建議觸發詞逐詞勾選（含服裝／配件標示、adoption 記錄與存檔來回相容） | `node devtools/phase1_ui_polish_test.mjs` | **連正式 7860** + 獨立 headless Chrome profile（自己的 localStorage）；不碰使用者資料、不生成圖片 |
| `tag_stats_test.js` | **頁面內測試**：統計/收藏/正規化/跨分頁，生成用 mock fetch | 在頁面 main world 載入後呼叫 `window.__tagStatsTests.unit()`（或由 `tag_stats_runner.mjs` 驅動） | 需頁面；結束會還原所有 key 與 `#pos`；無 GPU |
| `cross_tab_sync_test.js` | **頁面內測試**：storage event 跨分頁同步、避免寫入迴圈 | 在頁面 main world 載入後呼叫 `window.__syncTests.unit()` 等 | 需頁面；結束還原 localStorage；無 GPU |
| `history_search_e2e_test.mjs` | 歷史庫搜尋 UI 端對端：搜尋／Enter／清除／無結果提示／點擊開燈箱／一般與搜尋的「載入更多」／一屏不捲動 | `node devtools/history_search_e2e_test.mjs` | **自起隔離環境**：隨機 Port 的 server.py + 暫存 SQLite + 暫存輸出資料夾 + 暫存 `LOCALAPPDATA` + 合成 PNG + 獨立 headless Chrome profile；不碰正式 7860/8188、不碰使用者 Chrome、無 GPU |
| `lora_sug_scroll_test.mjs` | 作者建議觸發詞清單的操作手感：勾選／取消勾選後捲動位置不跳、焦點留在同一顆詞且勾選狀態正確、personalTriggers／adoptionRecords 同步增刪、「顯示全部／收起」展開後不限制高度且狀態只放 sessionStorage（不改 LoRA 資料、不新增 localStorage 鍵） | `node devtools/lora_sug_scroll_test.mjs` | **連正式 7860** + 獨立 headless Chrome profile（走 `cdp_lib.mjs` 臨時 profile）；不碰使用者 Chrome、不生成圖片、無 GPU |
| `lora_trigger_pos_browser_test.mjs` | LoRA 觸發詞位置設定的瀏覽器實測：seed `ui.loras`／`sel`／`ui.extra` 後 reload，驗證位置控件存在且預設 front、完整提示詞實際順序、觸發詞在 effective 的索引與連續區段、逐詞 `.ptok-src` 標示屬哪支 LoRA、切「最後」後觸發詞移到尾端、設定寫入 `ui.settings`、Console 0 錯誤、頁面不垂直／水平捲動；輸出截圖 `reports/lora_trigger_pos_front.png` | `node devtools/lora_trigger_pos_browser_test.mjs` | **連正式 7860** + 獨立 headless Chrome profile（自己的 localStorage，走 `cdp_lib.mjs` 臨時 profile）；不碰使用者 Chrome、不生成圖片、無 GPU |

> `?v=N` 網址參數只是快取保險；`server.py` 對 `.html/.css/.js/.json` 送 `Cache-Control: no-store`，重新載入就會拿到最新檔案。

## 12. Smart Character Swap 測試

智慧換角（Smart Swap）的 planner 與 UI 分開測：planner 是純函式，UI 測試從 `app.js` 抽出 `SMART_SWAP_UI` 區段於 `vm` 執行。

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `smart_swap_core_test.mjs` | 換角 planner 純邏輯：替換／新增／保留／待確認分類、角色數量與身分錨點的安全閘門、套用視圖、個人 LoRA 觸發詞只做互斥替換（無衝突不得自動新增） | `node devtools/smart_swap_core_test.mjs` | 只需 Node；無瀏覽器、無服務、無 GPU |
| `smart_swap_ui_test.mjs` | 智慧換角 UI：安全套用交易（準備→寫入→讀回驗證→失敗則回復）、讀取失敗必須在寫入前中止、回復後四個 key 都要讀回驗證、指紋以 planner 實際有效輸入為基準、白話版面與自動帶入角色名 | `node devtools/smart_swap_ui_test.mjs` | 從 `app.js` 抽區段 + stub DOM／localStorage（含讀取故障注入）；無瀏覽器、無服務 |
| `tags_selection_api_test.mjs` | 真實 `tags.js` 的最小範圍選取 API：`selectionRaw`（可分辨讀取失敗與 key 不存在）／`replaceSelection`／`restoreSelectionRaw` 只動 `sel`、不碰其他偏好、寫入失敗不動記憶體 | `node devtools/tags_selection_api_test.mjs` | 載入真實 `tags.js` + stub DOM／storage；無瀏覽器、無服務 |
| `tag_semantics_test.mjs` | 標籤語意基礎：canonical／alias 對應、同 slot 互斥、不同 slot 不互斥、未知詞回 unknown、來源權限（含 `sourcePolicy()` 回傳值不可修改）、不修改輸入、與 `TagCategories` 並存不改既有行為 | `node devtools/tag_semantics_test.mjs` | 純 `vm` 載入 `tag_semantics.js` + `tag_categories.js`；無瀏覽器、無服務 |
| `smart_swap_stale_test.mjs` | 智慧換角「預覽被誤判為過期」：資料沒變時重複按「產生預覽」不會變 stale、確認套用鈕一直可按；**只是重畫畫面（`tags:change`）不得讓預覽失效**；資料真的變了（已選標籤／補充描述／目標 LoRA）時舊預覽必須失效；端到端「產生預覽 → 確認套用 → 套用成功」且寫入結果符合預覽 | `node devtools/smart_swap_stale_test.mjs` | 隔離 headless Chrome（tmpdir 隨機 profile）+ mock `/api/loras`、`/api/history`；只寫自己的 profile，不碰使用者資料、不生圖、不碰 GPU |
| `sw_stale_realdata_check.mjs` | 用**真實** `/api/loras` 與真實歷史資料跑一次智慧換角端到端（產生預覽 → 純重畫不失效 → 確認套用 → 套用成功），作為人工驗收前的現況紀錄 | `node devtools/sw_stale_realdata_check.mjs` | 隔離 headless profile；讀真實 API（唯讀），寫入只落在自己的 profile |

> 這四支都不寫正式 localStorage、不連 7860／8188、不碰 GPU。實際「確認套用」的真實瀏覽器驗收請見 `reports/smart-character-swap-browser-acceptance-*.md`。
> `smart_swap_stale_test.mjs` 與 `sw_stale_realdata_check.mjs` 需要本機 7860 服務在跑（唯讀），但資料完全隔離。

## 13. 衝突提示卡（Conflict Notice）測試

生成前的衝突提示卡分三層測：偵測在 `prompt_core.js`、處理邏輯在 `conflict_action_core.js`、呈現在 `conflict_notice.js`；`app.js` 的面板函式由測試以原文切片進 `vm` 執行。

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `conflict_detect_test.mjs` | 第一階段衝突偵測：同 slot 眼色與角色人數的硬衝突、髮長與髮色並存不算衝突、內容分級互斥、同服裝槽多件的軟提醒、角色設定混用、LoRA 觸發詞的分類標示、正式歷史乾淨樣本零誤報、既有組裝結果完全不變 | `node devtools/conflict_detect_test.mjs` | `vm` 載入；無瀏覽器、無服務、不碰 localStorage／GPU |
| `conflict_action_test.mjs` | 一鍵處理的純邏輯：移除自選標籤後 `sel` 的長度／順序／權重正確、寫入失敗或讀不到 `sel` 時不動記憶體、只有自選標籤有「移除」、LoRA 觸發詞只有「本次不帶入」、抑制表只影響當次組裝 | `node devtools/conflict_action_test.mjs` | `vm` 載入；無瀏覽器、無服務、不碰 localStorage／GPU |
| `conflict_notice_test.mjs` | 提示卡呈現層與誤報修正：衝突物件欄位保留、thigh strap 與 jewelry 不再判成同一槽、角色設定混用只列互斥屬性、hard／soft／info 分級、每個標籤與來源在每一列只出現一次、沒有衝突時不產生卡片 | `node devtools/conflict_notice_test.mjs` | `vm` 載入；無瀏覽器、無服務、不碰 localStorage／GPU |
| `conflict_collapse_test.mjs` | 摺疊狀態不得因重畫而失憶：collapsed 與 soft 區塊的展開狀態進到模型、同一狀態重畫 HTML 完全相同、`sideKey` 不含索引、`app.js` 重畫不得強制展開；最後一個衝突解除後卡片收成一列復原列而非消失 | `node devtools/conflict_collapse_test.mjs` | `vm`；第 ⑤ 節把 `app.js` 的 `renderConflictPanel()`／`paintConflictPanel()` 原文切片執行（改這兩個函式名稱要同步改測試）；無瀏覽器、無服務 |
| `conflict_collapse_ui_test.mjs` | 同上的實機版本：無頭 Chrome 操作真實頁面，驗證收合／展開不被重畫翻掉、最後一個衝突解除後仍可復原 | `SIMPLE_UI_URL=http://127.0.0.1:7861 node devtools/conflict_collapse_ui_test.mjs` | 獨立 headless Chrome profile；預設連 7860，可用 `SIMPLE_UI_URL` 指向隔離實例；沒有 Chrome 或沒有服務時 SKIP（不當失敗）；不生成圖片 |

## 紀錄與產物

- `phase1_final_review/_*.json`、`wd14_review/*.json`、`reports/_tag_stats_test_report.json`：進版控的量測原始資料（純文字）。
- `phase1_final_review/*.png`、`wd14_review/*.png`、`phase1_ui_review.pdf`、`reports/lora_trigger_pos_front.png`、`reports/lora_sug_expanded.png`：驗收截圖／PDF，規則寫在根目錄 `.gitignore`，不進版控，可由腳本重新產生。
- `reports/`：歷史報告，見 [`reports/README.md`](reports/README.md)。報告內的 HEAD、Git status、測試數字都是**當時快照**，不是目前狀態。

## 不進版控的本機資料

- `C:\ComfyUI\tmp\wd14_test\`：WD14 測試圖片與輸出。
- `reports/lora-ab-20261126/`、`reports/amora-lora-ab-20261126/`：A/B 原始生圖資料（未追蹤）。**不讀取、不移動、不刪除、不加入 Git**。
