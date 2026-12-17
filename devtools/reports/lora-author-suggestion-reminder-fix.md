# LoRA 作者建議詞已加入仍提醒 — 修正報告

日期：2026-11-29
任務性質：小範圍修正（提醒判斷）+ 測試更新

## 1. 任務目標與實際修改範圍

目標：修正「作者建議詞已加入個人 triggers，生圖前仍提示尚未加入」的問題，並清楚區分「已加入但未自動注入（autoTrigger:false）」。

實際修改檔案：

- `app.js`：新增未加入建議詞純函式、提醒狀態改用未加入數量、autoOff 文案、右欄建議數量顯示。
- `devtools/lora_core_test.mjs`：匯出新函式、改寫錯誤的測試 23、新增測試 26–28。
- `devtools/prompt_core_test.mjs`：新增一則 Prompt 注入測試。
- 本報告（新增）。

未修改：`prompt_core.js`、`index.html`、`app.css`、`server.py`、LoRA 資料模型、Civitai API、正式服務或使用者資料。

## 2. 開始時 Repo／Branch／HEAD／Remote／Git 狀態

shell 工具故障，以下由唯讀 `.git` 檔案取得：

- Repo：`C:\ComfyUI\simple_ui`；Branch：`main`（`.git/HEAD` = `ref: refs/heads/main`）。
- HEAD（`.git/refs/heads/main`）：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`。
- Remote（`.git/config`）：`origin` → `https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`branch.main` 追蹤 `origin/main`。
- 完整 `git status --short` 與 staged 狀態：**未能重新執行**。依任務交接與既有記錄，工作區已有大量使用者修改與未追蹤檔案（含 `app.js`、`AGENTS.md`、`README.md`、`server.py` 等）；本次未覆蓋、還原或清理任何既有內容。
- `devtools/LESSONS.md`：**不存在**（唯讀搜尋確認）。
- `codegraph status` CLI：因 shell 故障無法執行。CodeGraph MCP 可用，但索引有 pending changes／過期跡象；本次以實際程式碼為準。

## 3. 修改前測試基準與結果

**未能執行。** shell 工具始終以相同錯誤失敗：

```
Command failed: <任意指令>: failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317) (os error -1073283067)
```

因此修改前基準 `node devtools/lora_core_test.mjs`、`node --check app.js`、`node devtools/prompt_core_test.mjs` 都沒有實際結果。既有報告的通過數字是歷史快照，不當作本次基準；也沒有把任何原本失敗算成新造成。

## 4. 根因與修正方式

`loraSuggestionCount()` 只計算 `authorSuggestions.local.groups` 與 `civitai.groups` 的總詞數，不扣除已加入個人 `triggers` 的詞。`loraRemindBeforeGenerate()` 把它傳給 `loraReminderState()`，後者只要 `suggestionCount > 0` 就回 `hasSuggestions`，因此全部加入後仍持續提醒。既有測試 23 還把這個錯誤行為固定成預期。

修正：

1. 新增 `loraUnaddedSuggestions(item)`／`loraUnaddedSuggestionCount(item)`（`app.js` LORA_CORE 內）：
   - 用 `loraParseAuthor()` 合併 local 與 Civitai 建議來源。
   - 展平所有群組，逐詞用既有 `loraNorm()` 正規化（大小寫、底線、空白、NFKC）並去重。
   - 以個人 `triggers`（經 `loraCleanTriggerList()` + `loraNorm()`）建立 set，逐詞扣除。
   - 回傳新陣列，不修改原始建議資料，也不改變個人詞順序；不是「建議總數 − 個人詞數」的相減。
2. `loraReminderState(item, unaddedCount)`：第二參數省略時由 item 即時計算未加入數量；仍以 `unaddedCount > 0` 決定 `hasSuggestions`。既有優先順序保留（`disabled`／`noTriggerNeeded` → `none`；已有個人詞且 `autoTrigger:false` → `autoOff`；其餘依未加入數／是否已有詞）。
3. `loraRemindBeforeGenerate()` 改傳 `loraUnaddedSuggestionCount(it)`；`autoOff` 文案改為「觸發詞已加入，但目前不會自動加入 Prompt」，與「尚未加入」明確區分。
4. 右欄 `renderLoraSelected()` 的建議提示改用未加入數量，部分加入時顯示「還有 N 個作者建議觸發詞未加入」，避免與生圖提醒不一致。
5. `loraAddAuthorWords()` 未改：仍不碰 `autoTrigger`；作者建議 metadata 仍不進 `loraSnapshot()`／Prompt。

## 5. 修改檔案與關鍵位置

- `app.js`
  - `loraSuggestionCount()` 後新增 `loraUnaddedSuggestions()`／`loraUnaddedSuggestionCount()`（約 605 行後）。
  - `loraReminderState()`（約 628 行）改用未加入數量。
  - `loraRemindBeforeGenerate()`（約 994／1002 行）改傳新數量並更新 autoOff 文案。
  - `renderLoraSelected()`（約 2648 行）改用未加入數量。
- `devtools/lora_core_test.mjs`
  - 匯出新函式（第 22–24 行附近）。
  - 測試 23 改寫；新增測試 26（跨來源去重／大小寫／空白）、27（不修改原始資料與個人詞順序）、28（autoTrigger 保留與注入行為）。
- `devtools/prompt_core_test.mjs`
  - 新增「LoRA author suggestions never enter Prompt; personal triggers follow autoTrigger」測試。

## 6. 新增與修改的測試案例

- 測試 23：全部未加入 → `hasSuggestions`；全部已加入 → `none`；部分加入 → `hasSuggestions`；`autoTrigger:false` 且已加入 → `autoOff`；`noTriggerNeeded`／停用 → `none`；完全沒有 → `missing`。
- 測試 26：local 與 Civitai 重複詞只算一次；大小寫／底線／前後空白正規化後相同只算一次；個人詞（大小写不同）扣除後只提醒剩餘。
- 測試 27：`loraUnaddedSuggestionCount()` 不修改建議物件與個人詞順序。
- 測試 28：加入建議不自動打開 `autoTrigger`；快照保留個人詞；`autoTrigger:false` 不注入、`true` 依既有規則注入。
- Prompt 測試：作者建議 metadata 永遠不進有效 Prompt；`autoTrigger:false` 的個人詞不進有效 Prompt；`true` 時個人詞注入；多 LoRA 去重並保留第一次出現順序；停用 LoRA 略過。

## 7. 修改後測試命令與完整結果

**未能執行。** shell 仍故障（錯誤同第 3 節）。以下命令都沒有實際結果，本報告不提供任何通過數字：

- `node devtools/lora_core_test.mjs`
- `node devtools/prompt_core_test.mjs`
- `node devtools/prompt_integration_contract_test.mjs`（若適用）
- `node --check app.js`
- `git diff --check`

已做靜態逐行重讀；未以「測試案例存在」或「函式名稱正確」取代實際執行結果。

## 8. 未執行的測試與原因

全部未執行，原因皆為 shell 無法啟動 pwsh。沒有其他替代執行管道（先前已驗證 automation shell 與 Playwright 路線皆不可用）。

## 9. 是否影響正式服務、模型或使用者資料

**不影響。** 未啟動／停止／重啟任何服務；未操作正式 DB、模型、圖片、localStorage 或使用者資料；未呼叫 Civitai API 或任何外部 API；未生圖、未用 GPU。修改只在本機原始碼與測試檔。

## 10. 未解決問題與風險

1. **最高優先**：`lora_core_test.mjs`、`prompt_core_test.mjs`、`node --check app.js`、`git diff --check` 未執行；請恢復 shell 後補跑，並確認修改前的測試 23 舊預期已移除、新案例全數通過。
2. 提醒通知使用 `loraReminded` Set 做「同一狀態只提醒一次」；若使用者在本次工作階段先把词加入、又移除，可能不會再次收到同狀態提醒（既有行為，未改）。
3. UI 提示改為「還有 N 個作者建議觸發詞未加入」；若審查希望維持原文案，可只還原文案不改判斷邏輯。
4. 正式 7860 服務仍載入舊 `app.js`，需依正常流程重新載入才生效；本次未操作服務。
5. 未做真實瀏覽器 E2E；提醒 toast 的時機與可讀性建議在恢復環境後以隔離 E2E 覆核。

## 11. 最終 Git 狀態

無任何 Git 寫入（未 stage／commit／push／reset／restore／stash／checkout／clean）。實際變動：`app.js`（修改）、`devtools/lora_core_test.mjs`（修改）、`devtools/prompt_core_test.mjs`（修改）、本報告（新增）。`git status`／`git diff --check` 因 shell 故障未能執行。

---

## 12. 補正紀錄：autoTrigger 邊界優先順序（ChatGPT 審查後）

### 12.1 問題

ChatGPT 獨立審查發現 `loraReminderState()` 原本把 `autoOff` 放在「尚未加入建議詞」之前：當個人已有部分觸發詞、`autoTrigger=false`，但作者建議仍有未加入詞時，只會顯示 autoOff，掩蓋尚未加入的建議詞。

### 12.2 修正

`app.js::loraReminderState()` 的判斷順序改為：

1. `disabled`／`noTriggerNeeded` → `"none"`（保留原優先）
2. 尚未加入建議詞 > 0 → `"hasSuggestions"`
3. 個人詞存在且 `autoTrigger === false` → `"autoOff"`
4. 其餘維持既有：`has ? "none" : "missing"`

`autoTrigger` 仍完全由使用者設定決定，本次沒有任何自動切換。

### 12.3 測試更新

`devtools/lora_core_test.mjs` 的測試 23 新增／調整：

- `autoTrigger=false`、已有部分個人詞、仍有未加入建議 → `hasSuggestions`（原本錯為 `autoOff`）。
- `autoTrigger=false`、全部建議已加入 → `autoOff`。
- `autoTrigger=true`、全部建議已加入 → `none`。
- `noTriggerNeeded=true`（含 `autoTrigger=false`）→ `none`，優先於 autoOff。
- 其餘原有的停用、完全沒有建議等案例保留。

測試 28（`autoTrigger` 保留與注入）在這個順序下仍成立：全部建議加入 + autoOff。

### 12.4 測試執行結果

**未執行。** 依指示改以外層 shell 明確呼叫 `cmd.exe`：

```
cmd.exe /c "cd /d C:\ComfyUI\simple_ui && node devtools\lora_core_test.mjs"
```

仍得到同一錯誤：

```
Command failed: ...: failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317)
```

也就是 shell 工具在執行任何命令前就無法啟動 pwsh，`cmd.exe` 前綴無法繞過；已搜尋完整 tool catalog，沒有可直接呼叫的 cmd／shell 工具。因此下列命令**全部沒有實際結果**：

- `node devtools/lora_core_test.mjs`
- `node devtools/prompt_core_test.mjs`
- `node --check app.js`
- `git diff --check`

不做重試，也不以測試案例存在或靜態節選冒充通過。

### 12.5 補正後的 Git 與安全狀態

無 Git 寫入；未操作正式服務、模型或資料；未覆蓋既有調查報告或其它既有檔案。變動限於 `app.js`、`devtools/lora_core_test.mjs` 與本報告（新增第 12 節）。
