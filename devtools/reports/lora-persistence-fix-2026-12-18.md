# LoRA 作者建議觸發詞持久化修正 — 實作與驗收報告

日期：2026-12-18
範圍：第一階段（前端 A/B/C＋後端 E/F＋探索中心空值不覆蓋）
依據診斷：`devtools/reports/lora-author-suggestions-persistence-diagnosis-2026-12-18.md`

---

## 1. 改了哪些檔案

| 檔案 | 改動內容 |
|---|---|
| `server.py` | 新增 `/api/lora-settings`（GET/PUT）、Civitai 建議詞磁碟快取、`/api/civitai/suggestions`、`/api/civitai/version` 的 `offline=1` 快取回退 |
| `app.js` | 新增純函式區段（`LORA_PERSIST_CORE`）、歷史還原合併、LoRA 設定同步伺服器、啟動自我檢查與還原提示、空值不覆蓋 |
| `index.html` | 新增 `#loraRestoreNotice` 容器（LoRA 視窗內的還原提示） |
| `devtools/lora_author_persistence_test.mjs` | **新增**：19 項純邏輯＋靜態契約＋隔離後端測試 |
| `devtools/lora_author_persistence_e2e_test.mjs` | **新增**：9 項隔離瀏覽器（headless Chrome＋隔離 server.py＋本機 mock Civitai）端到端測試 |
| `devtools/history_reuse_adjust_test.mjs` | 斷言更新（依新合併語意） |
| `devtools/lora_trigger_words_ui_test.mjs` | 斷言更新（依新文案與新函式） |
| `devtools/prompt_integration_contract_test.mjs` | 標記更新（`commitReuse(` 簽章） |

未新增任何 `ui.*` localStorage key；備份沿用既有 `ui.loras.migrationBackup`。
未 commit、未 push；未動作者真實瀏覽器的 localStorage；未重啟或中斷正式服務。

---

## 2. 每項行為的前後差異

### 前端 A：`loraLinkCv` — 貼版本後抓取失敗不再清空建議詞

- **改前**：貼上不同版本的網址 → 立刻把 `authorSuggestions.civitai.groups` 設成空陣列、`versionId` 換成新值；若之後抓取失敗，作者建議詞就這樣消失。
- **改後**：
  - `loraLinkCv()` 改用純函式 `loraLinkCivState(prev, id)`：**只換 `versionId`，保留原本的 `groups`／`fetchedAt`／`fingerprint`**。
  - 只有抓取**成功**時才覆寫建議詞：`loraApplyCivFetched(prev, fetched)` 依伺服器回應的 `versionId` 為準寫回。
  - 抓取失敗時完全**不動**既有建議詞，並跳白話提示：「這次沒抓到新的建議詞，已保留原本的建議詞。」
  - 成功但來自本機快取時另跳提示：「目前連不上 Civitai，這是先前的建議詞（存在本機伺服器）。」

### 前端 B：`cv-unlink` — 取消版本連結不再刪作者建議詞

- **改前**：按「取消版本連結」→ `versionId` 與 `groups` 一起清掉，作者建議詞整批消失。
- **改後**：
  - 改用 `loraUnlinkCivState(prev)`：**只把 `versionId` 清成 `null`，`groups` 原封不動**。
  - toast 改為：「已取消版本連結；作者建議觸發詞仍保留在本機，你自己的觸發詞也都還在。」
  - Civitai 面板新增「已取消版本連結」的狀態：建議詞群組與「全部加入我的觸發詞」按鈕**仍然顯示、仍然可用**。
  - 面板說明文字改為：「取消版本連結只會移除『版本連結』；作者建議觸發詞與你自己的觸發詞都會保留，也不影響生圖。」

### 前端 C：歷史還原 — replace 模式不再讓目前不在歷史中的 LoRA 條目與建議詞消失

- **改前**：「以歷史取代」＝整份 LoRA 清單換成歷史那份，**目前存在但歷史沒提到的 LoRA 條目連同它的作者建議詞整個消失**。
- **改後**：
  - 新增純函式 `loraMergeHistoryLoras(historyItems, currentItems)`：**以歷史為底，保留目前未被歷史提到的 LoRA 條目（含其 `authorSuggestions`）**，回傳 `{items, kept}`。
  - `buildReusePlan()` 產生 `plan.loraMerged`；`reuseApply()` 在 replace 模式回傳合併後清單。
  - 套用**前**的摘要會說明：「會保留 N 個目前不在歷史裡的 LoRA 設定（含作者建議詞）」。
  - **clear 模式（清空目前 LoRA）新增二次確認**：`window.confirm` 問「確定要清空目前的 LoRA 設定嗎？…會一併移除所有 LoRA 的權重、我的觸發詞與作者建議觸發詞。」；按取消 → 提示「沒有清空任何東西。」且**完全不動資料**。
  - 清空模式摘要也標示「套用前會再問一次」。

### 後端 E：`/api/lora-settings` — LoRA 設定落地本機伺服器

- **改前**：`ui.loras` 只存在瀏覽器 localStorage；清掉瀏覽器資料 → 作者建議觸發詞整份消失（本次問題的根因）。
- **改後**：
  - `GET /api/lora-settings`：回傳伺服器端存檔（`found`／`items`／`savedAt`／`hasPrevious`）。
  - `PUT /api/lora-settings`：前端 `loraSave()` 成功後 **fire-and-forget** 同步一份到 `DATA_DIR/lora_settings.json`（原子寫入 tmp→`os.replace`）；壞請求（items 非 list／body 過大／非同源）一律不覆寫既有存檔。
  - 寫入路由沿用既有同源守衛：需 `X-SimpleUI: 1`，`Origin` 存在時必須是 `http://127.0.0.1:<port>` 或 `http://localhost:<port>`。
  - **啟動自我檢查**：若 localStorage 的 `ui.loras` 不存在或為空、而伺服器端有存檔 → LoRA 視窗顯示可忽略的提示「LoRA 設定似乎不見了」＋「還原 LoRA 設定」／「先不用」按鈕。**不阻擋任何操作**，按「先不用」即隱藏。
  - 還原前會先把目前 localStorage 原始內容備份進既有備份鍵（`ui.loras.migrationBackup`），再寫回 v2 資料。

### 後端 F：伺服器端 Civitai 建議詞快取

- **改前**：作者建議詞只存在瀏覽器；換瀏覽器或網路不通 → 建議詞拿不回來，只能自己重新找網址匯入。
- **改後**：
  - 每次成功取得版本建議詞（手動讀取或探索中心下載安裝）都落地到 `DATA_DIR/civitai_suggestions.json`（versionId → groups／fingerprint／fetchedAt，空建議詞不寫入，上限 500 筆）。
  - 新增 `GET /api/civitai/suggestions?ids=`：查詢伺服器端快取。
  - `GET /api/civitai/version?id=..&offline=1`：**上游連不上時**（UNREACHABLE／TIMEOUT）改用伺服器端快取，回 200 並標 `fromCache: true` ＋白話說明「目前連不上 Civitai，這是本機先前保存的建議詞。」
    （只對帶 `offline=1` 的請求生效，一般請求維持原本錯誤語意，避免改變既有行為。）
  - 前端 `loraAdoptServerSuggestion()`：瀏覽器沒有建議詞但伺服器端有快取時優先採用。

### 額外低風險項：探索中心下載安裝不再用空建議詞覆蓋既有非空建議詞

- **改前**：下載安裝回傳空 `trainedWords` 時，會把既有非空的作者建議詞覆蓋成空。
- **改後**：`loraDownloadedAuthorState(prev, vid, author)` — 空值不覆蓋既有非空 `groups`；但 `versionId`／`fetchedAt`／`fingerprint` 仍會更新。

---

## 3. 驗收 a–e 實測結果與證據

### 3.1 語法檢查

```
node --check app.js / tags.js / dict.js / tag_categories.js / prompt_core.js /
         lora_migration.js / tag_semantics.js / smart_swap_core.js /
         devtools/lora_author_persistence_e2e_test.mjs   → 全部 OK
python -m py_compile server.py                            → OK
```

### 3.2 既有四支必跑測試（不得變紅）

| 測試 | 結果 |
|---|---|
| `devtools/conflict_detect_test.mjs` | **11 項全過** |
| `devtools/prompt_core_test.mjs` | **6 項全過** |
| `devtools/tag_semantics_test.mjs` | **23 項全過** |
| `devtools/smart_swap_core_test.mjs` | **47 項全過** |

### 3.3 新增測試

**`devtools/lora_author_persistence_test.mjs` — 19 項全過**（純邏輯＋靜態契約＋隔離後端 HTTP）

涵蓋：a 貼不同版本只換 versionId／抓取成功才覆寫／抓取失敗完全不動既有建議詞、b 取消連結只清 versionId、c 歷史還原保留目前未提到的 LoRA 與建議詞、6 空建議詞不覆蓋既有非空、d PUT／GET `/api/lora-settings` 與同源守衛、e 快取寫入／查詢／上游不可達時回退。
另有 6 項「靜態契約」斷言，確認 `app.js` 真的接上這些規則（不再出現舊的 `groups: same ? prev.groups : []` 寫法）。

**`devtools/lora_author_persistence_e2e_test.mjs` — 9 項全過**（隔離 headless Chrome＋隔離 server.py＋本機 mock Civitai；不碰作者 Chrome、不連正式 7860/8188、不寫正式 localStorage）

| 用例 | 測試名稱 | 結果 |
|---|---|---|
| 前置 | ui.loras 讀得到，Amora 有 2 組作者建議詞、Koseki 也有本機＋作者建議 | PASS |
| 前置 | 開啟 LoRA 視窗後，伺服器端已落地 Civitai 建議詞快取 | PASS |
| **a** | 貼上不同版本但抓取失敗 → 既有建議詞仍在、versionId 更新、有白話提示 | PASS |
| **b** | 按「取消版本連結」→ 只清 versionId，建議詞與我的觸發詞都保留 | PASS |
| **d** | loraSave 後伺服器端 /api/lora-settings 有存檔（含作者建議詞） | PASS |
| **e** | 上游掛掉時，伺服器端快取仍可還原作者建議詞（`fromCache: true`） | PASS |
| **e** | 清掉 localStorage 的 ui.loras 後重開頁面 → 出現可忽略的還原提示並可一鍵還原 | PASS |
| **c** | 歷史還原「以歷史取代」→ 不在歷史裡的 LoRA 與建議詞不消失，且套用前有提示 | PASS |
| — | 全程沒有未捕捉的 JS 例外 | PASS |

a–e 各自的關鍵斷言：

- **a**：mock Civitai 行程被 `kill()`（模擬連不到）→ 貼上 `modelVersionId=9999999` → `versionId` 變成 9999999，但 `civitai.groups` 仍是原本 2 組且內容不變（`["amora","star savior"]`、`["blue hair","long hair"]`），`personalTriggers` 仍是 `["amora"]`；toast 含「沒抓到新的建議詞／保留原本的建議詞」。
- **b**：按「取消版本連結」→ `versionId` 為 `null`，`groups` 仍 2 組，`personalTriggers` 不變；toast 含「作者建議觸發詞仍保留在本機」；面板文字含「作者建議觸發詞與你自己的觸發詞都會保留」。
- **c**：真實介面路徑（`#stageResults [data-act="restore"]` → 還原視窗）。摘要文字含「會保留」；先選 clear → 跳出**1 次**確認框（訊息含「清空」）→ 按取消後 LoRA 筆數仍是 2、Koseki 建議詞仍在；再選 replace 套用 → **筆數 2**（歷史 1 筆＋目前未提到的 1 筆）、Koseki 的本機建議詞 `[["koseki local word"]]` 與 Civitai 建議詞 `[["koseki word"]]` 都在、Amora 的 2 組建議詞也在。
- **d**：`GET /api/lora-settings` → `found: true`，`items` 含 Amora，且其 `authorSuggestions.civitai.groups` 長度 2（存檔含作者建議詞）。
- **e**：上游掛掉 + **重啟隔離 server（清掉行程內記憶體快取，只剩 DATA_DIR 落地檔）** → `GET /api/civitai/version?id=3484585&offline=1` 回 200、`fromCache: true`、`groups` 兩組；另一支：`localStorage.removeItem("ui.loras")` 後重開頁面 → `#loraRestoreNotice` 顯示「LoRA 設定似乎不見了」、按「先不用」可忽略（提示隱藏）、再重開按「還原 LoRA 設定」→ `ui.loras` 回來且 2 個 LoRA、Amora 2 組建議詞、Koseki 本機建議詞都在。

### 3.4 其他既有測試回歸（同樣全過）

`lora_core_test.mjs` 37、`lora_migration_test.mjs` 17、`history_reuse_test.mjs` 15、`history_reuse_adjust_test.mjs` 10、`lora_trigger_words_ui_test.mjs` 10、`lora_explorer_core_test.mjs` 22、`prompt_integration_contract_test.mjs` 1、`lora_trigger_position_test.mjs` 8、`python devtools/lora_api_test.py` 27 — 全部通過。

### 3.5 既有測試斷言更新（3 處）

三處既有斷言編碼的正是本次要修掉的舊行為，依作者拍板的新語意更新：

1. `lora_trigger_words_ui_test.mjs`：舊斷言要求 `groups: same ? prev.groups : []` 這段舊寫法存在 → 改為要求 `loraLinkCivState(prev, id)` 存在、舊寫法不得再出現；面板文案斷言改為新字串。
2. `history_reuse_adjust_test.mjs`：replace 模式斷言改為「歷史 1 筆＋目前未提到的 1 筆＝2」。
3. `prompt_integration_contract_test.mjs`：`"function commitReuse(plan)"` 標記改為 `"function commitReuse("`（該測試在本次改動前就已因更早階段的簽章變動而失敗）。

---

## 4. 作者需要自己做的後續動作

1. **重啟 `http://127.0.0.1:7860/` 的服務**（`server.py` 有改動：新路由與快取都在後端）。本次**沒有**重啟或中斷作者正在執行的服務。
2. **重新整理瀏覽器頁面**（建議 `http://127.0.0.1:7860/?v=19` 強制換一份文件，避免看到舊的 app.js／index.html）。
3. 開一次「角色 LoRA」視窗 → 任何設定變動會自動在 `%LOCALAPPDATA%\SidSimpleUI\lora_settings.json` 留一份副本；之後就算清掉瀏覽器資料，重開頁面也會出現可忽略的還原提示。
4. 既有 `ui.loras`（KosekiBijouIL 空白狀態、Amora 的 26 個建議詞）**格式未變**，會正常讀取顯示，不會被清空或改寫。

## 5. 未完成／限制

- `/api/civitai/version` 的離線快取回退做成**選擇性**（只對帶 `offline=1` 的請求）。前端已一律帶此參數；一般請求維持原本錯誤語意。
- `/api/lora-settings` 只存「目前一份」＋「上一份」；不做版本歷史。
- Civitai 建議詞快取上限 500 筆，超過以最舊的淘汰。
- 未新增任何 `ui.*` localStorage key（資料契約未變動）；伺服器端落地檔在 `%LOCALAPPDATA%\SidSimpleUI\` 下。
- 探索中心「下載安裝」的完整流程（含實際寫入 LoRA 資料夾）本次只驗到「空建議詞不覆蓋既有非空建議詞」的規則層，沒有在隔離環境做真實下載（需要 ComfyUI 橋接）。
- 未 commit、未 push。
