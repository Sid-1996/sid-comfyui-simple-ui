# 歷史庫搜尋 UI 第一階段實作報告

日期：2026-12-03
Repo：`C:\ComfyUI\simple_ui`（`Sid-1996/sid-comfyui-simple-ui`）

## 1. 目標與範圍

在既有「完整歷史庫」視窗加入關鍵字搜尋，讓使用者能透過**檔名、Positive Prompt、補充描述**尋找歷史圖片。

本次授權與實際執行範圍：

- 修改 HTML／CSS／JavaScript（必要部分）、修改隔離測試、執行測試與語法檢查、新增本報告。
- **未**執行任何 Git 寫入（stage／commit／push／reset／restore／stash／checkout／clean）。
- **未**停止、重啟或修改正式 ComfyUI／Simple UI／WD14 Worker。
- **未**修改正式 History DB、圖片、localStorage 或使用者設定。
- 未大量生圖、未佔用 GPU；未引入外部依賴、框架或新的搜尋服務。

後端搜尋能力（`/api/history?q=`）沿用既有架構，只做了一處必要的字面搜尋修正（LIKE 萬用字元 escaping，見 §4.2）。

## 2. 任務開始時的 Repo／Branch／HEAD／Remote／Git 狀態

```
Branch : main
HEAD   : afbd60d84173fc72e70a49e06910f3d3d69748c2  "docs: modernize project and developer guides"
Remote : origin  https://github.com/Sid-1996/sid-comfyui-simple-ui.git (fetch/push)
Status : ## main...origin/main [ahead 3]
```

工作區在任務開始前**已經**是未乾淨狀態（既有未提交修改，與本次任務無關，全部保留未動）：

```
 M app.js
 M devtools/README.md
 M devtools/reports/README.md
 M history_db.py
?? （多個既有 devtools 測試與報告檔、`代辦項目.md` 等）
```

CodeGraph 索引狀態（`codegraph status`，於 `C:\ComfyUI\simple_ui`）：

```
Project: C:\ComfyUI\simple_ui
Files: 60   Nodes: 2,235   Edges: 9,276
Pending Changes: Added 2 files, Modified 2 files
```

依任務指示**未**執行 `codegraph sync`／`index`；索引仍維持任務開始時的 pending 狀態。本次理解程式碼以直接讀取原始碼為準。

`devtools/LESSONS.md` **不存在**（依指示只記錄，未自行建立）。

## 3. 修改前測試基準（任務開始時已執行且通過）

| 指令 | 結果 |
|---|---|
| `python devtools/history_api_test.py` | 14 tests OK |
| `python devtools/history_db_test.py` | 36 tests OK |
| `node devtools/history_live_refresh_test.mjs` | 17 checks passed |
| `node devtools/history_pending_ui_test.mjs` | 57 checks passed |
| `node --check app.js` | OK |
| `python -m py_compile server.py history_db.py` | OK |

## 4. 修改檔案與關鍵程式碼位置

### 4.1 前端（`app.js`、`app.css`）

> `index.html` **未修改**：完整歷史庫視窗的內容是由 JS 的 `openHistoryModal()` 組出來的（`index.html` 只有 `#btnHistoryLib` 這個開啟鈕），搜尋介面因此直接加在該視窗的「全部紀錄」標題下方。

| 位置 | 內容 |
|---|---|
| `app.js:39`（`S` 狀態） | 新增獨立狀態：`histModalItems`、`histModalCursor`、`histModalQuery`、`histModalLoading`、`histModalError`、`histModalSeq` |
| `app.js:1411` `renderHistoryModalCards()` | 改為「搜尋模式顯示搜尋結果、一般模式顯示 `S.hist`」；同步「載入更多」按鈕顯示狀態、狀態列文字、搜尋中／空結果／錯誤三種畫面；點卡片時依當前模式開對應清單的燈箱 |
| `app.js:1495-1599` `HISTORY_SEARCH` 區段 | 新增：`HISTORY_SEARCH_MAX`（200）、`histSearchQuery()`、`histModalList()`、`histModalNextCursor()`、`runHistorySearch()`、`clearHistorySearch()`、`loadHistoryModalMore()` |
| `app.js:1813-1819`（`openHistoryModal()` 的 HTML） | 新增搜尋輸入框（`#histSearchInput`，`maxlength=200`，placeholder「搜尋檔名或提示詞（含補充描述）」）、搜尋鍵（`#histSearchBtn`）、清除鍵（`#histSearchClear`）、狀態列（`#histSearchStatus`）；「載入更多」改為固定存在、由狀態控制 `hidden` |
| `app.js:1841-1864`（事件接線） | Enter 鍵搜尋、輸入長度再保險、搜尋鍵、清除鍵、「載入更多」統一改走 `loadHistoryModalMore()`；開啟視窗時一般模式重載第一頁、搜尋模式重查目前關鍵字 |
| `app.css` `.hist-search` / `.hist-search-status` | 搜尋列樣式（沿用既有 `.hist-add-root input` 的輸入框外觀）；狀態列固定一行高度，避免載入中／錯誤造成版面跳動 |

### 4.2 後端（`history_db.py`）

`list_images()` 原本直接用 `"%q%"` 交給 SQL LIKE，`%` 與 `_` 會變成萬用字元（搜尋 `50%` 會命中 `500.png`）。本次以最小幅度改成**字面關鍵字搜尋**：

- 新增 `_history_search_term()`：去頭尾空白、上限 200 字；空白等同不搜尋（與前端契約一致）。
- 新增 `_escape_like()`：轉義 `\`、`%`、`_`。
- SQL 改為 `LIKE ? ESCAPE '\'`（三個欄位皆套用）。

搜尋範圍不變：`images.filename`、`generation.prompt`、`generation.extra_raw`；排序、分頁 cursor、`favorite` 過濾、`status` 可見性規則全部沿用既有實作，沒有擴張成通用搜尋引擎。

## 5. 搜尋狀態隔離設計與即時更新相容處理

### 5.1 狀態隔離

- `S.hist` 維持原義：一般歷史列表，同時供主畫面「最近」圖片列、歷史卡片、燈箱使用。**搜尋流程完全不寫入 `S.hist`**（靜態契約檢查見 `history_search_ui_test.mjs`）。
- 搜尋結果只存在 `S.histModalItems`／`S.histModalCursor`／`S.histModalQuery`。
- `renderHistoryModalCards()` 依 `S.histModalQuery` 決定資料來源：搜尋中 → `S.histModalItems`；一般模式 → `S.hist`。
- 點卡片開燈箱時傳入的清單與索引跟當前模式一致，因此搜尋結果點擊一定開到**同一張**圖（`openLightbox(target, idx)`）。

### 5.2 即時更新相容

- `refreshHistoryTop()` 的行為保留：仍把新圖合併進 `S.hist`（「最近」圖片列即時更新）。
- 搜尋模式下 `renderHistoryModalCards()` 仍只畫搜尋結果，**背景刷新不會把搜尋結果替換成一般歷史列表**。
- 搜尋結果本身不會因新生成而自動插入（刻意保守，避免搜尋結果順序被新圖打亂）；使用者可重新搜尋或按「清除」回到最新的一般列表。
- 查詢改變時 cursor 一律重設：新查詢的請求**不帶**舊 cursor；「載入更多」才沿用目前關鍵字與 cursor。

### 5.3 競態處理

`S.histModalSeq` 為查詢序號：每次搜尋／清除都會遞增，舊回應晚到時直接丟棄，避免「先輸入的慢查詢蓋掉後輸入的結果」。

## 6. 修改後測試結果

全部在隔離環境執行（暫存目錄 + 獨立 SQLite + 臨時 server / stub），不連正式 7860／8188，不碰正式 DB、圖片、localStorage。

| 指令 | 修改後結果 |
|---|---|
| `python devtools/history_api_test.py` | 14 tests OK（既有，回歸通過） |
| `python devtools/history_db_test.py` | 36 tests OK（既有，回歸通過） |
| `node devtools/history_live_refresh_test.mjs` | 17 checks passed（既有，回歸通過） |
| `node devtools/history_pending_ui_test.mjs` | 57 checks passed（既有，回歸通過） |
| `python devtools/history_search_test.py`（新增） | **19 tests OK** |
| `node devtools/history_search_ui_test.mjs`（新增） | **21 checks passed** |
| `node devtools/history_search_e2e_test.mjs`（新增，UI 驗收） | **13 checks passed** |
| `node --check app.js` 及 app.js／tags.js／dict.js／tag_categories.js／prompt_core.js／lora_migration.js | 全部 OK |
| `python -m py_compile server.py history_db.py` | OK |

### 6.1 新增測試涵蓋範圍

`devtools/history_search_test.py`（19 tests，API + DB 層）

- 檔名命中、Positive Prompt 命中、補充描述命中、多欄位同時命中。
- 無結果（`items` 空、`count=0`、`nextCursor=None`）。
- cursor 分頁與搜尋條件一致：兩頁不重疊、合併結果等於全部命中筆數、最後一頁 `nextCursor=None`。
- 帶一般列表 cursor + 關鍵字查詢時，結果仍必須符合關鍵字（cursor 不可洩漏其他列）。
- 特殊字元保持字面意義：`50%` 只命中 `50%_off.png`、`a_b` 只命中 `a_b.png`、反斜線不誤中。
- 空白關鍵字等同不搜尋；超過 200 字的查詢不讓後端出錯。
- **搜尋確實查完整 SQLite**：灌入 40 筆後，搜尋可命中「前端第一頁（30 筆）看不到」的資料。

`devtools/history_search_ui_test.mjs`（21 checks，純資料 + vm + stub）

- 搜尋結果不寫入 `S.hist`；最近圖片列不受影響。
- 搜尋請求帶 `q` 與 `limit`；結果來自 API 回應而非前端陣列。
- 空白關鍵字不送請求；清除搜尋清空關鍵字、輸入框並回到一般列表。
- 關鍵字去空白 + 200 字上限。
- 搜尋的「載入更多」沿用關鍵字與 cursor；查詢改變時 cursor 重設；一般模式沿用既有分頁流程。
- 點擊搜尋結果卡片開啟正確索引的燈箱；一般模式卡片開啟一般歷史的燈箱。
- 搜尋中狀態、空結果提示、搜尋失敗保留錯誤狀態且不影響一般歷史、失敗後仍可清除。
- 搜尋模式下生成後的即時更新不會覆蓋搜尋結果；背景刷新仍會更新 `S.hist`。
- 靜態契約：搜尋框／搜尋鍵／清除鍵、placeholder、`maxlength`、Enter 鍵、搜尋區段不得賦值 `S.hist`。

### 6.2 未執行測試與原因

| 未執行 | 原因 |
|---|---|
| `devtools/lora_ui_test.mjs`、`phase1_capture.mjs`、`phase1_generate.mjs`、`phase11_tagname_test.mjs` | 需連正式 7860（部分還會真實生成佔用 GPU）；本次授權禁止 |
| `devtools/tag_stats_runner.mjs`、`cross_tab_sync_test.js` | 需正式 7860；且與本次改動無關 |
| WD14 相關測試（`wd14_*.mjs/.py`） | 需要本機 WD14 venv／Worker，且與本次改動無關 |
| Civitai／LoRA API 測試 | 與本次改動無關（後端搜尋面未觸及） |
| 真實生圖與 GPU 驗收 | 授權範圍禁止（本次不需要生圖即可驗收搜尋） |
| `codegraph sync` / `codegraph index` | 任務指示不得擅自重建索引；索引維持原狀（仍顯示 pending changes） |

## 7. UI 驗收結果

**已完成**，在完全隔離的環境執行 `devtools/history_search_e2e_test.mjs`：

- 自起 `server.py`：隨機 Port、`SIMPLE_UI_HISTORY_DB` 指向暫存 SQLite、`COMFY_OUTPUT_DIR` 指向暫存資料夾、`COMFY_URL` 指向不存在的 Port（刻意連不上，不碰真 ComfyUI）、`SIMPLE_UI_LOG_DIR` 指向暫存目錄。
- 測試資料：腳本自行合成 PNG（不碰任何正式圖片）與自行建立／確認的 history root。
- 瀏覽器：`devtools/cdp_lib.mjs` 的 headless Chrome + 全新暫存 profile（**不碰使用者 Chrome**、不寫使用者 localStorage）。

13 項驗收全部通過：

1. 隔離 UI 開啟，歷史條顯示 3 筆。
2. 完整歷史庫視窗開啟，顯示 3 筆。
3. 搜尋輸入框、搜尋鍵、清除鍵與提示文字正確（placeholder、`maxlength=200`）。
4. Enter 可搜尋，結果只剩檔名命中的那一筆。
5. 補充描述可搜尋（命中 `mountain.png` 的 `fog`）。
6. 搜尋結果不影響「最近」圖片列（前後 src 清單完全相同）。
7. 點擊搜尋結果可開啟正確圖片的燈箱（`#lbMeta` 含 `cat.png`、`#lbImg` 指向 `/api/history/image/...`）。
8. 清除搜尋可回到全部紀錄並清空輸入框。
9. 沒有結果時有清楚的空結果提示。
10. 一般列表的「載入更多」可續取下一頁（30 → 38 筆）。
11. 搜尋結果的「載入更多」沿用查詢條件與 cursor（30 → 35 筆）。
12. 版面維持一屏：`documentElement.scrollHeight <= innerHeight`、無水平捲動、`body` 未被裁切。
13. Console 0 錯誤、0 頁面例外。

驗收結束後已確認：隔離 server 與 headless Chrome 都已結束、暫存目錄已刪除；本機仍在監聽的只有**任務開始前就存在的正式 server**（7860／PID 2796），全程未被停止或重啟。

## 8. 正式服務與使用者資料是否受影響

**沒有。** 逐項說明：

- 正式 ComfyUI（8188）、正式 Simple UI（7860）、WD14 Worker：全程未停止、未重啟、未修改設定。
- 正式 History DB：未連線、未寫入。搜尋測試全部使用暫存 SQLite；E2E 使用暫存 DB（`SIMPLE_UI_HISTORY_DB`）。
- 正式圖片／輸出資料夾：未讀、未寫、未刪。E2E 的 PNG 為腳本合成，且位於暫存資料夾。
- 使用者 localStorage／`ui.*` 設定：未修改（隔離測試使用 headless Chrome 的全新暫存 profile；純資料測試使用假 storage）。
- 使用者設定檔（`output_dir.txt`、個人 API Key、`DATA_DIR`）：本次沒有任何寫入路徑；E2E 以 `COMFY_OUTPUT_DIR` 明確指定輸出資料夾，server 不會讀寫使用者保存的輸出設定。
- 未刪除或覆蓋任何既有報告；`devtools/reports/README.md` 的既有未提交修改未被觸碰。

## 9. Git 最終狀態

**沒有任何 Git 寫入**（未 stage／commit／push／reset／restore／stash／checkout／clean）。

```
## main...origin/main [ahead 3]
 M app.css                      （本次：.hist-search 樣式）
 M app.js                       （本次：搜尋狀態／流程／視窗 UI；另有任務前既有修改）
 M devtools/README.md           （本次：新增 3 筆測試說明；另有任務前既有修改）
 M devtools/reports/README.md   （任務前既有修改，本次未觸碰）
 M history_db.py                （本次：LIKE escaping；另有任務前既有修改）
?? devtools/history_search_test.py        （新增）
?? devtools/history_search_ui_test.mjs    （新增）
?? devtools/history_search_e2e_test.mjs   （新增）
?? devtools/reports/history-search-ui-implementation.md（新增，本報告）
?? 代辦項目.md                              （任務前既有未追蹤檔；本次只更新 §1.2 與 §第二階段的狀態標記）
?? （其餘既有未追蹤檔案，數量與內容未變）
```

Branch 與 HEAD 與任務開始時相同，仍為 `ahead 3`（未推送任何東西）。

## 10. 尚未解決問題與風險

1. **搜尋語意**：後端是 SQLite `LIKE` 的字面子字串比對，ASCII 大小寫不敏感、中文逐字比對；不是分詞／模糊搜尋，關鍵字必須是原文片段（例如搜尋 `sunset` 命中 `sunset beach`）。這是既有後端契約，未擴張。
2. **每頁 30 筆**：搜尋結果沿用既有分頁（`limit=30`），要看到更多命中項需按「載入更多」。
3. **開啟歷史庫會重置一般列表到第一頁**：因為「開啟時取最新列表」採 `loadHistory(true)`，使用者先前載入的第 2 頁會被重設；清除搜尋後也是回到第一頁。若偏好保留已載入頁數，需另案調整（本次以「最新列表」優先）。
4. **搜尋模式不會自動插入新生成的圖**：刻意避免覆蓋使用者正在檢視的結果；要看到新圖請重新搜尋或按「清除」。
5. **關鍵字會跨視窗保留**：關閉歷史庫視窗後 `S.histModalQuery` 仍留在記憶體，下次開啟會沿用同一關鍵字重查；若希望關閉即清空，需另加設定。
6. **其他解析度未逐一驗收**：E2E 只量測 1600×900 與 headless 預設視窗；未用同源 iframe 逐一量測其他視窗尺寸的捲動情況（CSS 沿用既有 `.hist-cards`／modal 樣式，風險低）。
7. **CodeGraph 索引仍為 pending**：本次未更新索引（依指示）；下次 `codegraph sync` 前，符號查詢可能找不到本次新增的 `runHistorySearch` 等函式。
8. **本次仍未做「日期瀏覽／篩選」「Prompt 摘要」**：依授權範圍排除，仍列在 `代辦項目.md` §1.2 與第三階段待確認。

## 11. 附錄：本次產出檔案

- `devtools/history_search_test.py` — 後端搜尋隔離測試（19 tests）。
- `devtools/history_search_ui_test.mjs` — 前端搜尋狀態隔離測試（21 checks）。
- `devtools/history_search_e2e_test.mjs` — 隔離 UI 端對端驗收（13 checks）。
- `devtools/reports/history-search-ui-implementation.md` — 本報告。
