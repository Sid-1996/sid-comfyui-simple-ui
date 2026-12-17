# 舊 Gallery 歷史資料價值盤點（唯讀調查）

- 任務性質：**唯讀調查**。只新增本報告；未啟動／停止服務、未建立 DB、未執行 migration/retry/rescan、未讀寫 localStorage、未讀取圖片內容、未修改任何既有檔案。
- 標記：`[已驗證]`＝本次直接查證程式碼／本機狀態；`[能力]`＝程式具備但實際資料是否存在未查證；`[未確認]`＝需授權或使用者提供；`[推論]`＝依程式碼推導。

## 1. 目標與範圍

在正式啟用 History Library 前，判斷舊版瀏覽器 `localStorage.ui.gallery` 是否保存了 PNG metadata 無法還原的 Prompt、Negative、LoRA、標籤與生成資訊，以決定「全部遷移／僅遷移部分／不遷移」。本報告不包含任何完整 Prompt、負面詞、圖片內容或個人資料。

## 2. 開始前 Repo／Branch／HEAD／Remote／Git 狀態

| 項目 | `[已驗證]` 值 |
|---|---|
| Repo | `C:/ComfyUI/simple_ui`（唯一本專案 repo） |
| Branch / HEAD | `main` / `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`，Ahead/Behind `0/0` |
| Staged / `git diff --check` | 空 / exit 0 |
| modified/untracked | 與 `activation-readiness.md` §2 相同，全部保留 |
| CodeGraph | `✓ Index is up to date`，但 `Pending Changes: Added 4 / Modified 2`；依指示**未 sync** |
| 正式服務 | 7860、8188 皆 free；無 ComfyUI／Simple UI 行程 |
| 正式 DB | `%LOCALAPPDATA%\SidSimpleUI` 無任何 `history*` 檔案 |

## 3. 調查方法與資料來源

### 3.1 目標 Origin 確認（未猜測）`[已驗證]`

- `server.py:2895`：`port = int(os.environ.get("SIMPLE_UI_PORT", "7860") or 7860)`，綁定位址 `("127.0.0.1", port)`（2898 行）。
- `server.py:3` 文件字串：`python server.py -> http://127.0.0.1:7860`。
- 根 AGENTS.md 亦載明「開 `http://127.0.0.1:7860`」。
- 因此目標 Origin 為 `http://127.0.0.1:7860`（若使用者曾自設 `SIMPLE_UI_PORT`，實際 Origin 可能不同；本機該環境變數未設定）。

### 3.2 唯讀瀏覽器途徑檢查（阻礙）`[已驗證]`

- `tools.browse.status()`：`connected: true`、`chrome-this-computer` 已連線，但 browsable tabs = **0**。
- `tools.browse.tabs({action:"list"})`：回傳空陣列，沒有任何已借出的分頁。
- 7860 無服務監聽，因此不能在不啟動正式 Simple UI 的前提下，開啟一個定位於 `http://127.0.0.1:7860` 的頁面來讀取該 Origin 的 localStorage。
- 直接讀取 Chrome 正在使用的 LevelDB、以 SendKeys 操作 Chrome、關閉／重啟 Chrome、啟動正式服務、或開啟會觸發 `historyBootstrap()` 的新版 UI，全部被任務禁止。

**結論：本次未能取得實際 Gallery 資料。** 未建立任何臨時工具或服務；依任務「若必須新增臨時工具或啟動臨時服務才能取得資料，先停止並回報」的規定，在此停止實際資料讀取部分（見第 11 節所需授權）。

### 3.3 可安全取得的既有間接資訊

- `activation-readiness.md` §3.2 的 `D:\ComfyUI_output` **檔案名稱／大小／時間 metadata**（182 張 PNG、165 根層 + 17 `ui_assets`、約 210.5 MiB）。本輪**未重新讀取圖片內容**，只引用既有報告的 metadata 結論。
- 原始碼契約（第 4 節）。

## 4. 程式碼結構與關鍵位置

### 4.1 `ui.gallery` 寫入／讀取／截斷／排序 `[已驗證]`

| 行為 | 位置與說明 |
|---|---|
| 讀取 | `app.js:35` `gallery: loadJSON("ui.gallery", [])`；`app.js:57` 只檢查是否為 Array，**不再截 24 筆**（新版為了遷移保留全部） |
| 寫入 | 生成完成後 `app.js:1141` `S.gallery = [...items, ...S.gallery].slice(0, 24)`，`1142` `saveJSON("ui.gallery", S.gallery)`；同步刪除／其他流程另於 `1306`、`2295` 寫回 |
| 排序 | 新項目 prepend，故陣列順序為新→舊；`fileKey()`（`app.js:137-143`）以 `filename\0subfolder\0type` 組成圖片 identity，相容只存 url 的舊紀錄 |
| 覆蓋條件 | 每次生成後保留最新 24 筆，第 25 筆（含）以上的舊紀錄靜默被截斷；這是舊版主要的資料流失路徑 |

### 4.2 Gallery 每筆欄位 `[已驗證]`

`app.js:1126-1138` 組成的每筆項目包含：

- `url`（`/comfy/view?filename=...&subfolder=...&type=output`）
- `filename`
- `seed`、`w`、`h`
- `sel`：`selSnap` = `Tags.snapshot()` 的完整深拷貝，`[{t,w}]`
- `extra`：`extraSnap` = 原始補充描述（可能為中文）
- `neg`：trim 後的負面提示詞
- `prompt`：`o.pos`，已組裝完成的完整正向字串
- `loras`：`snap.loras`，`loraSnapshot()` 結果（含 name/display/strength/personalTriggers/autoTrigger/noTriggerNeeded）
- `at`：`Date.now()`

### 4.3 `ui.historyPending` `[已驗證]／[能力]`

- 用途：SQLite 不可用時的盡力暫存，最多 50 筆（`app.js:29`、76-88），每筆為 `{generation_id, at, why, payload}`；`payload` 保留原 generation_id、images、prompt/neg/sel/extra/loras 與生成參數。
- 生命週期：初始化由 `loadJSON("ui.historyPending", [])` 恢復；重試成功（`indexed`/`pending_root`）才移除，失敗保留；詳情見 `activation-runbook.md` R1/R2。
- `[能力]` 若 DB 可用時寫入 pending_ingest，則前端暫存不是主要資料來源。

### 4.4 `ui.historyMigration` `[已驗證]`

- 後端在 `/api/history/migrate` 成功回應前寫 `app_state.history_migration={status:"done",...}` 並 commit（`server.py:1974-1985`）。
- 前端收到 200 後另寫 `ui.historyMigration`（`app.js:1365-1389`）。
- `done` marker 即使 `skipped>0` 仍會寫入，不代表全部舊資料成功遷移（見 `activation-runbook.md` R1-2、R2-1）。

### 4.5 Legacy migration 與 pending `[已驗證]`

- `history_db.legacy_fingerprint()`（1327-1335）：由 filename、subfolder、type、seed、at 組成指纹。
- `history_db.migrate_legacy()`（1338-1419）：只接受 `confirmed_roots`；找不到實體檔案或多 root ambiguous 時寫 `pending_ingest(reason='root_unknown')`，`generation_id='legacy:'+fingerprint`，payload 保留原 text/選取/LoRA；缺欄位以 `*_present=0` 保留，不補空值。
- 因此 migration 的文字資料即使沒有對應圖片，也不會直接丟棄，會留在 DB pending 中等待 root 確認與 retry。

## 5. 實際資料統計（未取得）

**未執行／未取得**，原因見 3.2。下列項目全部為 `[未確認]`，不得視為統計結果：

- Gallery 總筆數、每筆欄位存在率。
- Prompt／Negative 字元數或 token 分布。
- LoRA 數量與設定完整度、sel 標籤數量與完整度。
- 圖片路徑是否存在、重複紀錄數。
- `historyPending` 筆數與狀態、migration 狀態。
- 可辨識的紀錄錯誤或缺漏。

本報告沒有輸出任何完整 Prompt 或個人資料；因為從頭到尾沒有讀取實際 localStorage 值。

## 6. PNG metadata 比較（程式能力 vs 實際資料）

### 6.1 PNG parser 可取得的欄位 `[已驗證]`

`history_db.parse_prompt_graph()`（608-689 行）從 ComfyUI API graph 解析：`prompt`（正向 CLIPTextEncode text）、`neg`、`ckpt`、`width`、`height`、`batch_size`、`seed`、`steps`、`cfg`、`sampler`、`scheduler`、`loras[{name,strength_model,strength_clip}]`（依 model 鏈順序）。`parse_png_metadata()`（693-713 行）只讀 tEXt/iTXt 的 `prompt` JSON，CRC／格式錯誤一律降級 `unparsed`。

### 6.2 Gallery 相較 PNG 的獨特資訊 `[能力／推論]`

| 資訊 | Gallery | PNG graph | 是否可被 PNG 取代 |
|---|---|---|---|
| 正向完整字串 `prompt` | 有（`o.pos`） | 有（CLIPTextEncode text，通常同源） | 多半重複 |
| 負面 `neg` | 有 | 有 | 多半重複 |
| `seed`/`w`/`h` | 有 | 有 | 重複 |
| LoRA 名稱／權重 | 有 | 有 | 重複 |
| **結構化 `sel`：`[{t,w}]`** | **有** | **無**（PNG 只有最終組裝字串） | **不可直接取代**；可從字串反推但會丟失「哪些是使用者明確選取／權重」語意 |
| **原始 `extra`（中文補充描述）** | **有** | **無**（已組裝進 prompt） | **不可直接取代**；需從成品字串分離，易失真 |
| **LoRA snapshot 完整欄位**（personalTriggers、autoTrigger、noTriggerNeeded） | **有** | 僅名稱與兩個 weight | **不可取代** |
| `at` 時間戳 | 有 | 無 | 不可取代 |
| `url`／subfolder／type 關聯 | 有 | 由檔案位置提供 | 可互補 |
| PNG metadata 不存在／CRC 錯誤時 | Gallery 仍有文字 | parser 回 unparsed | Gallery 有獨立價值 |

### 6.3 圖片不存在時的价值 `[能力]`

`migrate_legacy()` 在找不到實體檔案時仍會保留 payload 到 `pending_ingest`（4.5 節），所以即使圖片已消失，文字資料仍可留在 DB 中；但實際是否有這種紀錄 `[未確認]`。

### 6.4 實際比較結果

**未取得實際 PNG 抽樣統計**（任務禁止讀取圖片內容，且本輪無安全途徑取得資料）。既有 `activation-readiness.md` 只提供檔名／大小／時間 metadata，不足以判斷 PNG 是否含 `prompt` tEXt、是否能解析 LoRA。因此第 6.2 節是「程式能力推論」，不是「實際重複程度」的實測。

## 7. 遷移價值判斷及理由

### 7.1 結論：**尚無法判斷**（不得用程式能力推論實際資料存在）

依任務要求，若實際資料無法讀取，結論必須標示「尚無法判斷」。本輪沒有 Gallery 筆數、欄位存在率、LoRA/sel 完整度，也沒有 PNG metadata 抽樣，因此不能在「全部遷移／部分遷移／不遷移」中選定任何一個。

### 7.2 可事先確定的判斷依據（供授權後套用）

1. **PNG 無法取代的資訊**（程式層面）：
   - 結構化 `sel` 與權重、原始 `extra` 中文補充描述、LoRA snapshot 的 personalTriggers/autoTrigger/noTriggerNeeded、`at` 時間戳、以及 PNG metadata 損壞／不存在時的純文字備份。
2. **缺乏圖片關聯或不完整的紀錄**：
   - 只有 `url`、`filename` 而沒有 `sel/extra/neg/loras` 的舊紀錄，其文字價值低；若實體圖仍存在，rescan 可由 PNG metadata 取得生成參數，遷移收益更小。
   - 反向：若 `sel`/`extra` 完整但 PNG 無 metadata 或檔案已不存在，舊紀錄是唯一文字來源，價值高。
3. **成本／收益**：
   - 舊 Gallery 上限 24 筆，遷移與驗證成本低；但若實際筆數很少或欄位幾乎全缺，收益也低。
   - `activation-runbook.md` R1/R2 已定義 migration 與 retry 的停止條件與筆數核對，可在授權後按程序執行，不需要額外架構。
4. **不遷移的潛在損失**：
   - 若實際存在「有完整 sel/extra/LoRA trigger 但 PNG metadata 不存在」的紀錄，不遷移會永久失去這些文字狀態；反之若 Gallery 實際為空或皆為殘缺欄位，則不會失去有意義資料。

### 7.3 最小風險建議（待授權後驗證再決定）

1. 先授權取得實際 Gallery 統計（第 11 節），不要先遷移。
2. 若有效紀錄（具 `sel` 或 `extra` 或完整 `loras`）>0，**傾向僅遷移有價值的紀錄**，並保留原始 localStorage 備份。
3. 若實際 Gallery 為空、或全部欄位缺失且 PNG metadata 普遍可解析，**可不遷移**，直接以 rescan 建立索引。
4. 任何選擇都必須在正式啟用前由產品負責人確認，因為 `done` marker 寫入後無法自動重跑 migration（見 R1-2.4）。

## 8. 已執行與未執行的檢查

**已執行**：必讀文件與相關程式碼唯讀追蹤；`codegraph status`；Git 狀態與 `git diff --check`；`tools.browse.status()`／`tools.browse.tabs({action:"list"})` 唯讀檢查；7860/8188 port 與正式 DATA_DIR `history*` 檢查。

**未執行**：讀取 localStorage 實際值、讀取或Copy LevelDB、SendKeys、關閉／重啟 Chrome、啟動正式 Simple UI／ComfyUI、建立 DB、呼叫 `/api/history/*`、migration/retry/rescan、讀取或解碼任何圖片內容、外部 API 呼叫、Git 寫入、CodeGraph sync。

## 9. Git 最終狀態

與開始前完全相同：Branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Remote 不變、Ahead/Behind `0/0`、Staged 空、modified/untracked 清單不變。**只新增本報告**，未執行任何 Git 寫入；`git diff --check` exit 0。

## 10. 正式服務是否受影響

**無影響。** 未啟動／停止／重啟正式服務；7860/8188 仍 free；正式 `%LOCALAPPDATA%\SidSimpleUI` 無 `history*`；未讀寫正式 localStorage、Cookie、API Key 或使用者圖片。

## 11. 未解決問題、風險與需授權事項

### 11.1 阻礙

1. Chrome relay 已連線但沒有任何可用分頁；目標 Origin `http://127.0.0.1:7860` 無服務監聽，無法在不啟動服務的情況下取得該 Origin 的 localStorage。
2. 直接讀取 LevelDB、SendKeys、重啟 Chrome、啟動正式服務、建立臨時服務，全都被本任務禁止。

### 11.2 最小必要後續方案（需使用者明確授權，本輪未執行）

由使用者選擇其一：

- **方案 A（推薦，最低風險）**：使用者自行啟動正式 Simple UI，並在其 Chrome 中開啟 `http://127.0.0.1:7860`，透過 browse 工具把該分頁借出；授予 Agent **唯讀**讀取 `ui.gallery`、`ui.historyPending`、`ui.historyMigration` 三個 key 的權限。Agent 只在本機計算統計（筆數、欄位存在率、長度分布、LoRA/sel 完整度、重複數），報告不輸出完整 Prompt。結束後不關閉使用者的分頁或服務。
- **方案 B**：使用者自行在瀏覽器開發者工具中匯出三個 key 的原始字串到本機檔案，交給 Agent 只在本機計算統計；Agent 不 contact 瀏覽器、不啟動服務。
- **方案 C**：若明確授權 Agent 啟動正式 Simple UI 並開啟暫時分頁，需同時接受「啟動正式服務」與「可能觸發新版 UI `historyBootstrap()`」的風險；本 Runbook 不建議。

未取得上述授權前，不得自行執行任何一項。

### 11.3 其他風險

- `ui.gallery` 上限 24 筆，舊資料可能早已被覆蓋，實際殘留量可能很少（未確認）。
- `ui.historyMigration` 的 `done` marker 不可可靠代表完整遷移（R1/R2），一旦寫入就沒有內建重跑路徑。
- 即使取得統計，PNG metadata 是否存在仍取決於 ComfyUI 啟動參數（`--disable-metadata`）與檔案是否被外部工具改寫；本輪未檢查。

## 12. 需 ChatGPT 特別審查的項目

1. 3.2 的「無可用分頁」是否足以構成停止讀取 actual data 的正當理由，或是否有更安全、已授權的 CDP 途徑被遺漏。
2. 6.2 的「Gallery 獨特資訊」是否應直接視為值得遷移，還是需以實際欄位存在率佐證後才決定。
3. 7.1 的「尚無法判斷」是否符合「不得用程式支援欄位推論實際資料存在」的要求。
4. 11.2 方案 A 是否應由使用者先備份 localStorage 再由 Agent 唯讀統計，以避免任何寫入風險。
5. 本報告是否完全沒有洩漏完整 Prompt／個人資料／圖片內容。

本報告僅供 ChatGPT 與產品負責人審查；不代表正式啟用授權，也未執行任何遷移或讀取使用者資料的動作。
