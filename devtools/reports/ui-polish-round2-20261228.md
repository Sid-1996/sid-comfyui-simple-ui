# UI 第二輪優化：改動與隔離環境驗證記錄

> 對象：`app.css`、`app.js`、`index.html`、`tags.js`（2026-12-28 第二輪，接續 `1ddc176` 之後）。
> 所有數字為當次隔離環境快照，不是長期狀態。

## 1. 改動清單

| # | 項目 | 檔案 | 內容 |
|---|---|---|---|
| 1 | `.cv-nsfw` 類名衝突 | `app.css`、`app.js` | 卡片「成熟內容」badge 改名 `.cv-badge-nsfw`；探索中心兩個 checkbox label 不再變成粉紅膠囊 |
| 2 | LoRA 選擇器載入文案 | `app.js` | `loraListState === "loading"` 時 footer 顯示「本機清單讀取中…」，不再同時顯示「本機 0 個可用」 |
| 3 | 分類列語意與鍵盤 | `index.html`、`tags.js`、`app.js` | 主分類列與反推分類列由 `role="tablist"`／`role="tab"` 改為 `role="group"` + `aria-pressed`；roving tabindex（整排只一顆 `tabindex=0`）；左右鍵／Home／End 移動並選取，焦點跟著走 |
| 4 | 1080p 右欄捲動 | `app.css`、`index.html`、`app.js` | 修正 `input.lora-num[type="number"]` 權重（原被全域 `input[type="number"]` 蓋過：權重數字框變 40px 高、寬 100%，把權重滑桿擠成 0 寬）；`.lora-sub` 併入標題列；尺寸鈕改「圖示在左、文字在右」；張數與模型欄改標籤同行；`set-body` 間距／`switch-row`／`adv-open` 收緊；LoRA 列間距收緊 |
| 5 | 遷移備份提示過高 | `app.css`、`app.js` | `#loraBackupNotice` 明細收進 `<details>`，平常只佔一行摘要「LoRA 遷移備份：N 筆待確認」 |
| 6 | `switch-row` 隱藏 checkbox 漏出 | `app.css` | `.switch-row` 補 `position: relative`：原本 `position:absolute` 的 checkbox 以 `.app` 為定位基準，設定欄捲動時會跑出捲動容器、把 1366／1280 的 `documentElement.scrollHeight` 撐到 893 |
| 7 | 探索中心資訊密度 | `index.html`、`app.css`、`app.js` | API Key 權限說明收進 `<details class="cv-key-help">`；空狀態加 5 個可點範例關鍵字（anime／watercolor／lineart／chibi／photorealistic），點了直接搜 |
| 8 | 歷史庫空狀態 | `app.css`、`app.js` | 0 筆且無待處理時：先顯示引導卡（含「設定輸出資料夾」），「維護與來源設定」收進 `<details>`，隱藏搜尋列；有資料時維持原版面（維護區 open）；一般模式空清單不再重複一行字（卡片格線會把短句擠成窄欄） |
| 9 | 觸控目標 | `app.css` | `@media (hover: none)`：`.cats-arrow` 40×44、分類鈕高 44、`.tag` min-height 38、`.lora-x` 30×30；淡出條位置跟著箭頭寬調整 |

## 2. 量測（隔離 `server.py` + headless Chrome，2 個 LoRA、無作者建議）

| 視窗 | document scrollW/H | `.set-body`（scrollH / clientH） | `.lora-row` 高 | 權重滑桿寬 | 權重數字框 |
|---|---|---|---|---|---|
| 1920×1080 | 1920 / 1080 | 789 / 789（不捲動） | 201 / 146 | 216 | 62×26 |
| 1366×768 | 1366 / 768 | 843 / 482（可捲） | 249 / 249 | 168 | 62×26 |
| 1280×720 | 1280 / 720 | 843 / 434（可捲） | 249 / 249 | 168 | 62×26 |

- 改動前 1920×1080 同狀態：`set-body` 925 / 789（捲動 136px），權重滑桿 0px、數字框 288×40。
- 觸控模擬（`Emulation.setTouchEmulationEnabled` + mobile）：`(hover: none)` 生效，`.cats-arrow` 40×44、`.cat` 142×44、`.tag` 70×38。
- 分類列鍵盤：初始只有「常用」`tabIndex=0`；ArrowRight → 焦點與 `aria-pressed` 移到「人物」；ArrowLeft 回「常用」；End → 「風格」；Home → 「__fav__」。
- 探索中心：label `backgroundColor` 透明（修正前為 `rgba(248,113,113,.15)`）；`details.cv-key-help` 預設關閉；點範例 `anime` → 搜尋框值 `anime`、結果 2 張卡。
- 歷史庫（0 筆）：視窗 760×385；`.hist-empty-state` 存在、`details.hist-maint` 預設關閉、無 `#histSearchInput`、`#histSetOutput` 存在；展開後 `#histRescan`／`#histAddRoot` 都在。
- Console 0 錯誤、0 頁面例外（各次量測）。

## 3. 測試

- `python devtools/review_gate.py --strict` → `PASS 6 · WARN 0 · INFO 2 · FAIL 0`
- `python devtools/doctor.py --no-network` → 正常 7、需要注意 0
- CI 純 Node 測試（與本次相關者全數通過）：`prompt_integration_contract_test`、`lora_trigger_words_ui_test`、`lora_personal_key_ui_test`、`lora_explorer_core_test`、`history_live_refresh_test`、`history_lightbox_test`、`history_search_ui_test`、`history_pending_ui_test`、`conflict_detect_test`、`conflict_notice_test`、`lora_download_ui_test`、`lora_recycle_bin_ui_test`、`history_compose_ui_test`、`lora_trigger_position_test`、`history_detail_core_test`、`tags_selection_api_test`
- `node devtools/history_search_e2e_test.mjs` → 13/13 PASS
- `node devtools/lora_sug_scroll_test.mjs`（7860 隔離實例）→ 30/30 PASS
- `PHASE1_UI=http://127.0.0.1:7861 node devtools/phase1_ui_polish_test.mjs` → 27/27 PASS
- `node devtools/lora_ui_test.mjs`（7861 + mock ComfyUI 18188 + mock Civitai 18189）→ 30 PASS；**版面斷言「右欄與整頁都不捲動」本次起 PASS**（改動前 FAIL：setH 921 / 789，權重滑桿 0 寬）。唯一 FAIL 為基線既有：「等待逾時：合成歷史載入」——測試仍寫 `localStorage.ui.gallery`，與現行 SQLite 歷史架構脫節，非本次引入。

## 4. 未做／已知

- 1080p 以上、2 個含完整作者建議的 LoRA 仍會讓右欄內部捲動（屬內容量，非版面缺陷）；`phase1_ui_polish_test` 也要求設定欄在內容多時「自己捲動」。
- 遷移備份明細改為預設收合：摘要行仍顯示待確認筆數，展開即可操作；確認流程與 `lora_ui_test` 的備份斷言皆通過。
