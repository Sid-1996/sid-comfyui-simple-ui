# devtools/ — 驗收工具與紀錄

開發者工具區，不影響正式應用（根目錄的檔案才是產品程式碼）。歷史報告索引見 [`reports/README.md`](reports/README.md)；技術規範見根目錄 [`AGENTS.md`](../AGENTS.md)。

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

## 4. LoRA Migration／核心／Trigger Words 測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `lora_migration_test.mjs` | v1→v2 交易、backup/quarantine/retry、M1–M8 非物件列原始 JSON 保全 | `node devtools/lora_migration_test.mjs` | `vm` + 假 storage/crypto；無服務 |
| `lora_core_test.mjs` | LoRA 正規化、權重、Trigger Words 清理、snapshot、Workflow 串接（含 0/1/多 LoRA） | `node devtools/lora_core_test.mjs` | 直接載入 `lora_core.js`；無瀏覽器、無 ComfyUI |
| `lora_trigger_words_ui_test.mjs` | Trigger Words／作者建議 UX 的原始碼契約檢查（`app.js`、`lora_core.js`、`app.css`、`server.py`） | `node devtools/lora_trigger_words_ui_test.mjs` | 靜態檢查；無瀏覽器、無服務 |
| `lora_trigger_position_test.mjs` | LoRA 觸發詞排序與位置設定：預設「前面」順序（品質詞→觸發詞→標籤→自由文字）、切「最後」完全回到舊版順序、兩模式詞集合相同、`loraGroups` 與 `entry.lora` 來源旗標、觸發詞區段連續、同名標籤仍勝出、`autoTrigger=false` 不注入；附 `app.js`／`index.html` 靜態契約（預設 front、只認 end、設定控件存在） | `node devtools/lora_trigger_position_test.mjs` | 純 `vm` 載入 `prompt_core.js`；無瀏覽器、無服務、無 GPU |

## 5. Civitai Explorer／Personal API Key 測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `lora_explorer_core_test.mjs` | 探索中心純資料：Checkpoint 辨識、排序、圖片安全分類、版本 URL | `node devtools/lora_explorer_core_test.mjs` | 直接載入 `civitai_core.js`；不連 Civitai |
| `lora_explorer_api_test.py` | 探索中心後端路由（status/search/version），驗證 nsfw/cursor/錯誤分類 | `python devtools/lora_explorer_api_test.py` | 自起 mock Civitai + mock ComfyUI + 臨時 server（隨機 port）+ 暫存 `DATA_DIR`；**不連真實 Civitai／正式 7860/8188** |
| `lora_personal_key_test.py` | 個人 API Key：DPAPI 保存、status/set/test/remove、Bearer 與 redirect 安全；用假金鑰 | `python devtools/lora_personal_key_test.py` | 臨時 `DATA_DIR` + mock Civitai + 隨機 port；**不呼叫真實 Civitai、不用真實 Key** |
| `lora_personal_key_ui_test.mjs` | Key UI 靜態檢查：輸入框型態、清除、同源 header、不得寫 localStorage/URL | `node devtools/lora_personal_key_ui_test.mjs` | 只讀原始碼；無瀏覽器、無服務 |

> 以上都不需要使用者提供 Civitai API Key；任何真實憑證都不得進入測試、fixture 或報告。

## 6. Python API／Mock 測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `lora_api_test.py` | `/api/loras`、`/api/lora-meta` 的名稱安全、metadata 解析與錯誤分類 | `python devtools/lora_api_test.py` | 自起 mock ComfyUI + 臨時 server（隨機 port）+ 暫存 `DATA_DIR`；不碰正式服務、模型與使用者資料 |
| `test_output_dir_config.py` | 輸出資料夾設定 B1/B2/B3 與並行保存競態 | `python devtools/test_output_dir_config.py` | 模組隔載入 + 暫存目錄；不連服務、不讀正式輸出 |
| `static_serving_test.py` | 靜態檔服務契約：gzip 壓縮、ETag／304、`Cache-Control`（文字 `no-store`、資產可快取）、`Vary` | `python devtools/static_serving_test.py` | 自起隔離 server（隨機 Port + 暫存 `LOCALAPPDATA`）；不碰正式 7860／使用者資料 |
| `lora_mock_comfy.py` | **測試用 helper**：假 ComfyUI（`/models/loras`、`/prompt`、`/history` 等） | `python devtools/lora_mock_comfy.py --port 18188` | 只監聽 127.0.0.1；無 GPU；供 E2E 搭配 |
| `lora_mock_civitai.py` | **測試用 helper**：假 Civitai 公開 API（`/api/v1/models`） | `python devtools/lora_mock_civitai.py --port 18189` | 只監聽 127.0.0.1；不下載、無 GPU；供 E2E 搭配 |

## 7. ComfyUI LoRA 路徑測試

| 檔案 | 目的 | 執行命令 | 前置／隔離 |
|---|---|---|---|
| `comfy_lora_paths_test.py` | `comfy_lora_paths.py` 的路徑解析器：mock process/WMI/PEB/子程序輸出 | `python devtools/comfy_lora_paths_test.py` | 不啟動服務、不碰 GPU、不連 Civitai、不建模型目錄；唯一接近真實的子程序只唯讀 import ComfyUI `folder_paths` |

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
| `lora_ui_test.mjs` | LoRA／Prompt／Workflow／歷史／Civitai UI 的完整隔離 E2E | `node devtools/lora_ui_test.mjs --ui http://127.0.0.1:7861 --mock http://127.0.0.1:18188 --mockcv http://127.0.0.1:18189 --capture <temp>\cap.jsonl` | 先起 mock ComfyUI(18188)、mock Civitai(18189)，再以 `COMFY_URL=http://127.0.0.1:18188 SIMPLE_UI_PORT=7861 python server.py` 起隔離 UI；**不連正式 7860/8188、不碰使用者 Chrome、無 GPU** |
| `tag_stats_runner.mjs` | 統計／收藏／正規化／跨分頁的自動化驗收 | `node devtools/tag_stats_runner.mjs` | 獨立 profile（CDP port 9777）+ 7860；生成流程用 mock fetch，**無 GPU、不碰使用者 localStorage** |
| `phase1_capture.mjs` | 1920×1080 截圖與三欄版面量測 | `node devtools/phase1_capture.mjs` | **連正式 7860** + 獨立 profile（CDP 9555）；只量版面 |
| `phase1_generate.mjs` | 生成中／結果／燈箱的版面驗證 | `node devtools/phase1_generate.mjs` | **連正式 7860** + 獨立 profile（CDP 9444）；**會真實生成（GPU）** |
| `phase11_tagname_test.mjs` | 已選標籤中文名稱一致性 | `node devtools/phase11_tagname_test.mjs` | **連正式 7860** + 獨立 profile；不生成 |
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

## 紀錄與產物

- `phase1_final_review/_*.json`、`wd14_review/*.json`、`reports/_tag_stats_test_report.json`：進版控的量測原始資料（純文字）。
- `phase1_final_review/*.png`、`wd14_review/*.png`、`phase1_ui_review.pdf`、`reports/lora_trigger_pos_front.png`、`reports/lora_sug_expanded.png`：驗收截圖／PDF，規則寫在根目錄 `.gitignore`，不進版控，可由腳本重新產生。
- `reports/`：歷史報告，見 [`reports/README.md`](reports/README.md)。報告內的 HEAD、Git status、測試數字都是**當時快照**，不是目前狀態。

## 不進版控的本機資料

- `C:\ComfyUI\tmp\wd14_test\`：WD14 測試圖片與輸出。
- `reports/lora-ab-20261126/`、`reports/amora-lora-ab-20261126/`：A/B 原始生圖資料（未追蹤）。**不讀取、不移動、不刪除、不加入 Git**。
