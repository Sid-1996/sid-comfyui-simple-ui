# G1b 驗收前 Simple UI localStorage 還原紀錄

- 日期：2026-12-03（Asia/Taipei）
- 狀態：**完成**
- 還原範圍：`sel`、`ui.extra`、`ui.settings`、`ui.loras` 四個 key（其餘 localStorage 一律未動）
- 操作方式：使用者本機真實 Chrome（browse relay，`chrome-this-computer`），直接以 `localStorage` API 寫回
- **未執行** reload、**未關閉** Chrome、**未動**任何服務、**未動** Repo 程式碼

## 1. 備份檔確認

| 項目 | 結果 |
|---|---|
| 檔案 | `%TEMP%\g1b_ls_backup.json` |
| 存在 | 是（1,194 bytes） |
| JSON 是否有效 | 有效，`json.load` 成功，無例外 |
| 頂層結構 | `note`、`capturedAt`、`keys`（三個欄位） |

`keys` 內四個目標 key 的實際型別與保存格式（**只記錄型別／長度，不輸出完整內容**）：

| key | 備份中的型別 | 原始保存格式 | 解析後的結構 |
|---|---|---|---|
| `sel` | string | JSON 字串 | 陣列（長度 2，即 `[]`） |
| `ui.extra` | null | **key 原本不存在**（`getItem` 回傳 null，非字串 `"null"`） | — |
| `ui.settings` | string | JSON 字串 | 物件，欄位：`size`、`n`、`quality`、`neg`、`steps`、`cfg`、`ckpt`、`seed` |
| `ui.loras` | string | JSON 字串 | 物件，欄位：`v`、`items` |

因 `ui.extra` 在備份中是 null（＝當時沒有這個 key），還原語意是**移除該 key**，而不是寫入字串 `"null"`。

## 2. Chrome Profile／分頁識別方式

| 項目 | 值（不含敏感資訊） |
|---|---|
| relay 狀態 | `connected:true`、pairing `connected`、extension 0.1.5 |
| 瀏覽器 | `chrome-this-computer`（使用者本機這台電腦的 Chrome，預設連線對象） |
| 還原前分頁狀態 | `tabs: []`——G1b 期間開啟的分頁已結束，relay 當下沒有可用的 Simple UI 分頁 |
| 實際做法 | 在**同一個瀏覽器、同一個 origin** 重新開啟 `http://127.0.0.1:7860/?v=g1b`（`?v=` 參數只避免命中舊快取，不影響 localStorage 的 origin 範圍） |
| origin 驗證 | 頁面 `location.origin` = `http://127.0.0.1:7860`（**不是** `localhost:7860`，避免落到另一個 origin 的儲存空間） |
| 同一份儲存空間的證據 | 新分頁讀到的內容正是 G1b 驗收結束時的現場：`sel` 13 個標籤且末項為 `running`、`ui.settings.seed` = 20261203、負面提示詞長度 238 且**不含** `clothing`、`ui.loras` 的 Amora `enabled=true`、`ui.extra` 存在（164 字元）、localStorage 總 key 數 246 |

以上五項特徵全部命中 G1b 留下的現場，確認操作的是**同一個 Chrome Profile、同一個 origin 的同一份 localStorage**，未誤觸其他網站、其他 Profile 或測試分頁。
全程沒有讀寫 Cookie、IndexedDB、Chrome Profile 檔案，也沒有碰 LevelDB。

## 3. 還原前保護（回滾資料）

執行寫入前，先讀出四個 key 的現況並存成回滾資料：

| 項目 | 內容 |
|---|---|
| 回滾檔 | `%TEMP%\g1b_ls_rollback.json`（1,643 bytes） |
| 內容 | 還原前四個 key 的原始值（`sel` 339 字元、`ui.extra` 164 字元、`ui.settings` 369 字元、`ui.loras` 447 字元） |
| 使用方式 | 若還原失敗，把該檔 `keys` 寫回即可回到 G1b 現場 |

## 4. 四個 key 的還原與驗證

寫回方式：**直接以備份檔中的字串原樣 `setItem`**，不重新 `JSON.stringify`、不二次包裝、不改變原始表示方式（`ui.extra` 因原本不存在而 `removeItem`）。

| key | 還原前 | 還原後 | 與備份逐字比對 |
|---|---|---|---|
| `sel` | 存在，339 字元（13 個標籤） | 存在，2 字元（`[]`） | ✅ 完全一致 |
| `ui.extra` | 存在，164 字元 | **不存在**（key 已移除） | ✅ 完全一致 |
| `ui.settings` | 存在，369 字元（seed 20261203、負面含 `clothing` 已移除） | 存在，373 字元（seed -1、負面含 `clothing`） | ✅ 完全一致 |
| `ui.loras` | 存在，447 字元（Amora `enabled=true`） | 存在，448 字元（Amora `enabled=false`） | ✅ 完全一致 |

- 四項比對結果：**4 / 4 與備份逐字一致**（`ui.extra` 的「一致」定義為兩邊皆不存在）。
- localStorage 總 key 數 246 → 245，差額恰為被移除的 `ui.extra`，其餘 key 未被清除或覆寫。
- 寫入過程無例外（`error` 為 null）。

## 5. 回滾

**未觸發回滾。** 比對階段四項全部相符，因此沒有啟動回滾路徑；回滾資料（§3）在比對失敗時會自動套用，本次沒有用到。

## 6. 還原後驗證（持久性與全新載入）

| 檢查 | 結果 |
|---|---|
| 還原後 6 秒再讀 storage | 四個 key 長度與內容不變（`sel` 2、`ui.extra` 不存在、`ui.settings` 373、`ui.loras` 448、總 key 245）→ 應用程式**沒有**把記憶體中的舊狀態寫回，資料具持久性 |
| 全新分頁載入同一 origin | 儲存內容與還原後完全相同 |
| 全新載入後的介面呈現 | 選取列顯示「還沒選標籤 — 從左邊點一個開始」（0 個標籤）、種子欄 `-1`、`#loraCount` = 0 且 Amora `enabled=false`、負面提示詞**含** `clothing`、`#pos` 空白 → **介面已回到驗收前樣貌** |

## 7. 是否 reload

**未 reload，也未關閉 Chrome。**

- 還原前開著的分頁（承載 G1b 的記憶體狀態）在還原後**沒有**被重新載入，因此它畫面上仍顯示舊值（種子 20261203、LoRA 計數 1、負面不含 `clothing`）；這是「頁面記憶體」與「localStorage」不同步的正常現象，儲存層資料本身已是還原後的正確值。
- 需要 reload 的原因：讓頁面記憶體重新讀取還原後的 localStorage，介面才會與儲存層一致，同時避免該分頁之後因任何寫入動作（例如調整設定、調整 LoRA 權重）把舊的 G1b 狀態寫回去。
- 全新開啟的同源分頁已驗證：載入後介面直接就是還原前的樣貌，代表還原對「重新載入的頁面」完全有效。
- 本次執行結束時已把本次開啟的分頁關閉（relay `tabs` 回到空），避免留下持有舊記憶體狀態的分頁。

## 8. 未完成事項與風險

1. **使用者自己原本開著的 Simple UI 分頁（若仍存在）仍持有 G1b 的記憶體狀態**：需要自行按一次重新整理（F5），介面才會顯示還原後的設定。若在重新整理前於該分頁調整任何設定，舊狀態可能被寫回 localStorage，覆蓋本次還原。
2. 本次只還原指定的四個 key；G1b 期間由應用程式自身寫入的其它 key（例如 `ui.gallery`、`ui.genLog`、`ui.tagStats.*` 統計）**不在範圍內、未被還原**，因為它們不是驗收前狀態的偏差，而是正常使用痕跡。
3. `ui.gallery` 中仍會看到 G1b 的四張圖片（那屬於歷史資料，本任務未經授權修改）。
4. 本地備份檔 `%TEMP%\g1b_ls_backup.json` 與回滾檔 `%TEMP%\g1b_ls_rollback.json` **刻意保留**，未刪除。
5. 本次沒有對 Chrome LevelDB 或 Profile 資料做任何寫入；所有變更都經由瀏覽器的 `localStorage` API 完成。
6. 服務端未受影響：ComfyUI 與 Simple UI 的行程、設定、歷史資料庫皆未啟動、未停止、未修改（本任務也未執行生圖或 GPU 測試）。

## 9. Git 狀態

| 項目 | 值 |
|---|---|
| Branch / HEAD | `main` / `afbd60d84173fc72e70a49e06910f3d3d69748c2`（與還原前相同） |
| 上游差異 | `## main...origin/main [ahead 3]`（`3  0`） |
| tracked modified | 仍為既有的 `app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py` 四個，本次未觸碰 |
| 本次新增檔案 | `devtools/reports/g1b-localstorage-restore.md`（本報告，唯一新增） |
| Git 寫入 | **無**：未 stage／commit／push／reset／restore／stash／checkout／clean |

（本報告為新增檔案，未覆蓋任何既有報告。）