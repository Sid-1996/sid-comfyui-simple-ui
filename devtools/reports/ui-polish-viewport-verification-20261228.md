# UI 可讀性／可發現性打磨：隔離環境視窗量測與驗證記錄

> 本檔是 UI 打磨改動（`app.css`、`index.html`、`tags.js`、`app.js`）的 S2-1 補證：在隔離環境以三種視窗尺寸量測版面、鍵盤操作、Console 與自動化測試。所有數字均為 **2026-12-28 當次快照**，不是長期狀態。

- 量測日期：2026-12-28
- 基準 HEAD：`2ca6bc0`（審查流程／門禁提交）＋工作區 UI 改動（本 commit）
- 關聯審查：`devtools/reports/code-review-ui-polish-20261228.md`（試審）

## 1. 環境與方法

- **隔離 UI**：`server.py` 以 `SIMPLE_UI_PORT=7862`、`LOCALAPPDATA` 指向暫存目錄（獨立資料庫與設定）、`COMFY_URL=http://127.0.0.1:18188`（刻意不可達）啟動；不碰正式 7860／8188／使用者資料。
- **瀏覽器**：headless Chrome（`devtools/cdp_lib.mjs`，獨立臨時 profile，1920×1080 起測，再以 `Emulation.setDeviceMetricsOverride` 切 1366×768、1280×720）。
- **量測對象**：初始畫面（無選取標籤、無 LoRA、`常用` 分類 5 個標籤）、分類箭頭操作、使用說明視窗、選取 3 個標籤後的生成按鈕。
- **量測機**：`navigator.hardwareConcurrency <= 4`，因此 `html[data-perf="lite"]` 生效（毛玻璃與背景漂移關閉）；功能與版面不受影響。

## 2. 視窗量測結果

| 視窗 | `documentElement` scrollW/H | 整頁捲動 | 三欄寬度（lib / stage / settings） | 設定欄 `.set-body`（scrollH / clientH） | 分類導航 | `.lora-head` |
|---|---|---|---|---|---|---|
| 1920×1080 | 1920 / 1080 | 無（= viewport） | 480 / 1016 / 340 | 789 / 789（不需捲動） | `can-right`、prev disabled | 30px 單列，linkH = btnH = 30，scrollW = clientW = 306 |
| 1366×768 | 1366 / 768 | 無 | 369 / 641 / 292 | 536 / 482（可捲，陰影提示） | 切換後 `can-right can-left`、prev 啟用 | 折兩列 55px（label 列＋actions 列右對齊），linkH = btnH = 30，無橫向溢出 |
| 1280×720 | 1280 / 720 | 無 | 346 / 582 / 292 | 536 / 434（可捲，陰影提示） | `can-right can-left` | 折兩列 55px，無橫向溢出 |

- 1920×1080 左欄 `.lib-foot` 高度 146 / 146（不裁切）；1366×768 亦為 146 / 146。
- 字級實測：`.tag` 13px、`.meta` 12.5px、`#modalBody` 14px / 行高 24.5px。

### 生成按鈕與快捷鍵提示

| 視窗 | 狀態 | `#go` 尺寸 | `.go-kbd` |
|---|---|---|---|
| 1920×1080 | 空狀態（引導） | 184×50 | `display: none` |
| 1920×1080 | 已選 3 個標籤 | 216×50 | `display: block`（文字「生成」） |
| 1280×720 | 已選 3 個標籤 | 106×50 | `display: none`（≤1320px 收合） |

### 分類導航

- `#catsPrev` / `#catsNext`：`tabIndex = 0`，`.focus()` 後 `document.activeElement` 為箭頭本身（可鍵盤操作）。
- 點 `#catsNext`：`#cats.scrollLeft` 0 → 323；`.cats-wrap` class 由 `cats-wrap can-right` 變為 `cats-wrap can-right can-left`；`#catsPrev.disabled` 由 `true` 變 `false`。

### 分類提示框（`.tags-hint`）

- 1920×1080：`hidden = false`（顯示），標籤區不需捲動。
- 1366×768：`hidden = true`（自動收起，不遮標籤、不被底部輸入區切一半）。
- 縮回 1366 時 resize 重新判定，仍為 `hidden = true`；放大回 1920 再顯示。

### 使用說明視窗

- 1920×1080：卡片 760×863，內文不需捲動；`.help-body` 第一個 `h3` 的 `border-top-width = 0px`（緊接 mascot 提示框，不再多畫分隔線），mascot 底部 285 → h3 頂部 299（14px 間距）。
- 1366×768：卡片 760×645、內文可捲動、字級 14px。

### Console 與網路

- `consoleErrors = []`、`pageErrors = []`。
- 唯一非 2xx：`/comfy/system_stats 502`（隔離環境刻意連不到的 ComfyUI）。

## 3. 自動化測試

| 測試 | 結果 | 備註 |
|---|---|---|
| `prompt_integration_contract_test.mjs` | PASS | |
| `lora_trigger_words_ui_test.mjs` | PASS | |
| `lora_personal_key_ui_test.mjs` | PASS | |
| `lora_recycle_bin_ui_test.mjs` | PASS | |
| `conflict_notice_test.mjs` | PASS | |
| `lora_trigger_position_test.mjs` | PASS | |
| `lora_download_ui_test.mjs` | PASS | |
| `history_pending_ui_test.mjs` | PASS | |
| `tag_taxonomy_test.mjs` | PASS | |
| `history_detail_e2e_test.mjs` | **15 / 15 PASS** | 自帶隔離環境（隨機 Port + 暫存 DB + 合成 PNG）；含「設定面板一屏放下、不重疊不捲動、Console 0 錯誤、整頁不捲動」 |
| `lora_ui_test.mjs`（隔離 mock 18188／18189＋隔離 UI 7861） | 30 PASS，2 個**基線已存在**失敗 | 見下節 |
| `python devtools/review_gate.py --strict` | PASS 6 · WARN 0 · INFO 2 · FAIL 0（退出碼 0） | |

### `lora_ui_test.mjs` 的兩個基線失敗（非本次回歸）

1. **「右欄出現不必要捲動」**：`setH > setClientH + 1`
   - 以基線 `app.css`（`git checkout` 還原後同一隔離狀態）量測：`921 > 789`，基線即 FAIL。
   - 本次改動後：`949–1000 > 789`（字級放大約 +30～80px）。
   - 成因：2 個 LoRA 的 `.lora-field` 本身高 526px（含 v1→v2 遷移備份提示、觸發詞與作者建議區），非字級單一因素；解法需把 LoRA 觸發詞／作者建議做成可折疊，屬功能調整，不在本次範圍。
2. **「合成歷史載入」**：測試仍寫 `localStorage.ui.gallery`，現行 SQLite `/api/history` 架構下 `#histBar` 不從 localStorage 渲染，基線即 FAIL（測試與現行架構脫節）。

其餘 30 項在到該步驟前全 PASS，含標題列單列不溢出、高度 30、`sameRow`、`inside`。

## 4. 重現方式

```powershell
# 隔離 UI（暫存資料目錄，不碰正式 7860）
$env:LOCALAPPDATA = "<temp>\ui-eval\appdataFinal"; $env:SIMPLE_UI_PORT = "7862"; $env:COMFY_URL = "http://127.0.0.1:18188"
python server.py

# 靜態契約測試（repo 根目錄）
node devtools/prompt_integration_contract_test.mjs
node devtools/lora_trigger_words_ui_test.mjs
node devtools/lora_personal_key_ui_test.mjs
node devtools/lora_recycle_bin_ui_test.mjs
node devtools/conflict_notice_test.mjs
node devtools/lora_trigger_position_test.mjs
node devtools/lora_download_ui_test.mjs
node devtools/history_pending_ui_test.mjs
node devtools/tag_taxonomy_test.mjs

# 自帶隔離環境的 E2E 與門禁
node devtools/history_detail_e2e_test.mjs
python devtools/review_gate.py --strict
```
