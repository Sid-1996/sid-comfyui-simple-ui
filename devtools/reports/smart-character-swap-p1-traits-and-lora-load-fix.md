# Smart Character Swap — P1 特徵狀態修正與 P2 LoRA 首次載入修正

- 日期：2026-12-04（Asia/Taipei）
- 依據：`devtools/reports/smart-character-swap-browser-acceptance-live2.md` 的真實瀏覽器驗收結果。
- 授權：修改 Smart Swap P1／P2 所需程式碼、新增與修改相關單元測試、執行測試與靜態檢查、新增本報告。
- **禁止項目皆未執行**：未啟動／停止／重啟正式 ComfyUI 或 Simple UI、未操作真實 Chrome、未生圖、未寫入正式 Prompt／Negative／LoRA 設定／localStorage、未動歷史 DB／圖片／模型、未做任何 Git 索引／提交操作（stage／commit／push／reset／restore／stash／checkout／clean）、未覆蓋任何既有報告。

---

## 1. 任務目標與實際修改範圍

### 目標
1. **P1**：使用者輸入的自由文字外觀特徵，在 Modal 重新渲染時遺失，並連帶造成其他替換項目被靜默撤銷。
2. **P2**：首次開啟智慧換角時 LoRA 清單尚未載入，造成錯誤的空清單提示。

### 實際修改範圍（僅此兩項）
| 檔案 | 改動 |
|---|---|
| `app.js` | 只在 `/* ==== SMART_SWAP_UI_START/END ====` 區段（3259–3627）內修改：P1 特徵狀態與回填、P2 LoRA 清單載入與四狀態呈現 |
| `devtools/smart_swap_ui_test.mjs` | 測試架構擴充（async 測試、`refreshLoraList` 替身、`<select>` 選中值模型）+ 新增 13 項回歸測試（17–29） |
| `devtools/reports/smart-character-swap-p1-traits-and-lora-load-fix.md` | 本報告（新增） |

**明確未處理**（依指示）：reconstructed／推定來源的逐項確認 UX、F5／F6 歷史 extra 變動的瀏覽器實測、G6 實際套用與非原子寫入、Vision／Qwen、多角色支援、任何新功能或架構重構、新增外部依賴。

## 2. 開始前 Repo／Branch／HEAD／Remote／Git 狀態

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` (fetch/push) |
| `git status --short --branch` | `## main...origin/main [ahead 4]` |
| 既有 tracked 修改（**本任務前既有，非本次造成**） | `app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html` |
| 既有未追蹤 | 大量 `devtools/` 測試與報告、`smart_swap_core.js`、`代辦項目.md` 等，全部保留未刪 |

## 3. CodeGraph 狀態及 LESSONS.md 是否存在

- `codegraph status`（開始時）：70 files／2,609 nodes／10,790 edges，**Pending Changes：Added 1 files、Modified 3 files（索引落後）**。
  依專案規則，改完索引涵蓋的原始碼後已執行 `codegraph sync`：`Synced 4 changed files`（Added 1、Modified 3，383 nodes），同步後 **71 files／2,669 nodes／11,229 edges，Index is up to date**。
  `.codegraph/` 為衍生索引且已被 `.gitignore:10` 忽略，**不進版控、不影響 Git 狀態**。
- `devtools/LESSONS.md`：**不存在**，依指示未建立。
- 理解 Smart Swap 函式關係時以 CodeGraph 與實際原始碼並行確認；因索引落後，函式呼叫關係以 `app.js` 實際內容為準。

## 4. 修改前基準測試結果

全部六組皆通過（exit=0）：

| 測試 | 修改前 |
|---|---|
| `node devtools/smart_swap_ui_test.mjs` | **16 / 16 PASS**（exit 0） |
| `node devtools/smart_swap_core_test.mjs` | **27 / 27 PASS**（exit 0） |
| `node devtools/category_apply_test.mjs` | **28 / 28 PASS**（exit 0） |
| `node devtools/category_apply_compat_test.mjs` | **10 / 10 PASS**（exit 0） |
| `node devtools/prompt_core_test.mjs` | **6 / 6 PASS**（exit 0） |
| `node devtools/lora_core_test.mjs` | **37 / 37 PASS**（exit 0） |

## 5. P1：根因、修正方式與回歸測試

### 5.1 根因

1. `swRender()` 重建 Modal 時，「其他你確認的外觀特徵」input **沒有回填 value**，使用者輸入的文字在重繪後消失。
2. `swReadForm()` 每次都從 DOM 重算 `SW.anchor.traits`，且把「作者提供詞勾選」與「使用者自由文字」混在同一個陣列裡：
   - 重繪後 DOM 欄位是空的 → traits 被清空 → 計畫遺失特徵；
   - 逐項勾選會呼叫 `swReadForm()` + `swPlan()` → 一次重算就把其他已確認的替換**靜默撤銷**，且該項目從計畫中消失後無法再勾回。
3. 觸發點包含**該欄位自己失焦**（`change` → `swOnChange` → `swRender`），所以真實滑鼠流程下，輸入的特徵幾乎不可能進入計畫。

### 5.2 修正方式（`app.js` SMART_SWAP_UI 區段）

| 位置 | 修正 |
|---|---|
| `app.js:3264` | `SW.anchor` 新增 `traitsText`（使用者自由文字）與 `authorTraits`（使用者勾選的作者提供詞）兩個**分開管理**的欄位 |
| `app.js:3306-3313`（`swReadForm`） | 只從 DOM 讀取作者提供詞的勾選狀態 → `SW.anchor.authorTraits`；**不再從 DOM 讀自由文字**，避免重繪或空欄位誤清狀態 |
| `app.js:3315-3331` | 新增 `swParseTraitsText()` 與 `swSyncAnchorTraits()`：有效特徵＝作者提供詞（勾選）＋自由文字特徵，合併去重後寫入 `SW.anchor.traits` |
| `app.js:3333`（`swBuildInput`） | 進入規劃前先 `swSyncAnchorTraits()`，確保計畫與狀態一致 |
| `app.js:3395`（`swOpen`）、`app.js:3551`（切換目標 LoRA） | 兩處重置 `SW.anchor` 時一併清空 `traitsText` 與 `authorTraits`，不得沿用舊角色資料 |
| `app.js:3490` 附近（`swRender`） | 自由文字 input 以 `value="` + `esc(SW.anchor.traitsText)` 回填；作者提供詞勾選狀態改以 `SW.anchor.authorTraits` 判斷，兩者互不覆蓋 |
| `app.js:3561`（`swOnChange`） | 使用者確實動過自由文字欄位（失焦後的最終值）才更新 `traitsText` |
| `app.js:3572-3574`（`swOnInput`） | 輸入事件直接更新 `traitsText` 並同步特徵；**不重繪**（重繪會打斷輸入） |

**未改動**：fingerprint、stale、安全閘門（`swApply` 的 autoApplicable／stale／fingerprint／目標 LoRA 存在性／`loraMigrationBlocked` 檢查）與 `smart_swap_core.js` 的規則邏輯，全部保持原設計。

### 5.3 回歸測試（新增 6 項，測試 17–23）

皆使用**真實 DOM 互動**（設定 input 值 → 觸發 `input`／`change` 事件 → 讀取重繪後的 DOM），不是直接改內部狀態。

| 測試 | 內容 | 結果 |
|---|---|---|
| 17 | 輸入自由文字 → 失焦 change → Modal 重繪 → input 文字仍完整保留，且解析後特徵仍在 | PASS |
| 18 | 輸入自由文字 → 產生預覽 → 特徵正確進入替換計畫（`black hair → red hair` 互斥替換、`aqua eyes` 新增） | PASS |
| 19 | 多個計畫項目 → 取消其中一項 → **其他項目仍保持原狀**（替換項目不消失、`aqua eyes` 仍套用） | PASS |
| 20 | 多個計畫項目 → 取消後再勾回 → 替換重新生效、其他項目不受影響 | PASS |
| 21 | 使用者主動清空自由文字 → 重繪後仍為空，解析後特徵也確實清空 | PASS |
| 22 | 切換目標 LoRA → 舊自由文字、解析特徵、作者詞與舊計畫全部清空、未重新確認不可產生預覽 | PASS |
| 23 | 作者提供詞勾選與使用者自由文字**分開管理**：輸入自由文字不覆蓋作者詞勾選，重繪後兩者都保留 | PASS |

### 5.4 回歸測試的有效性驗證（不是假通過）

在暫存目錄重建「修改前」的 `app.js`（把本次 12 處修改反向還原），用**同一份測試檔**執行：

- 修改前：**11 項新測試失敗**（17、19、20、21、22、23、24、25、26、28、29），18 與 27 通過。
  - 18（特徵進入計畫）在修改前也會過，因為它沒有夾帶重繪；真正的回歸點由 19／20 覆蓋。
  - 27（成功但清單為空）在修改前文案相同即通過；錯誤與空清單的區分由 26 覆蓋。
- 修改後：29／29 全過。

> 額外發現並釐清：修改前舊碼「看起來會保留特徵」，其實只在使用者輸入的字**恰好等同作者提供詞**時成立（舊碼把作者詞勾選狀態與自由文字混在同一陣列，勾選框會把字撐住）。因此測試 17–21 刻意使用**不在作者詞清單內**的特徵（`red hair`、`aqua eyes`），才能真正抓到 bug。

## 6. P2：根因、修正方式與回歸測試

### 6.1 根因

- `S.loraList` 只由 `refreshLoraList()` 填入，而該函式僅在**開啟「角色 LoRA」面板**（`openLoraModal()`）或**生成前驗證**（`verifySelectedLoras()`）時才被呼叫；頁面載入與智慧換角開啟都不會預載。
- `swRender()` 只看 `S.loraList` 的長度，因此首次開啟智慧換角時一律顯示「目前沒有本機 LoRA 可選，請先到「角色 LoRA」加入。」——把「尚未載入」「讀取失敗」「真的沒有 LoRA」三種狀態混為一談。

### 6.2 修正方式（沿用既有 `refreshLoraList()`，未另建 API 流程）

| 位置 | 修正 |
|---|---|
| `app.js:3401`（`swOpen`） | 開啟 Modal 時先呼叫 `swEnsureLoraList()` 再 `swRender()`，讓畫面立即進入「載入中」而不是空清單 |
| `app.js:3405-3409`（`swLoraListSignature`） | 以 `loraListState + 清單長度` 作為簽章，只在內容真的變了才重畫 Modal，避免無謂重繪打斷使用者輸入 |
| `app.js:3411-3425`（`swEnsureLoraList`） | 沿用 `refreshLoraList()`（不帶 force）：已載入時直接沿用不重複請求；載入完成後只在簽章改變時 `swRender()`；失敗原因沿用既有 `S.loraListError` |
| `app.js:3463`、`3480-3494`（`swRender`） | LoRA 區塊改為**四種狀態**：<br>• `loading`／`idle` → 「正在讀取本機 LoRA 清單…」<br>• `error` → 顯示 `S.loraListError`（白話連線／讀取錯誤）＋「請到右欄「角色 LoRA」按「重新整理」」<br>• `ready` 且有項目 → 顯示下拉選單<br>• `ready` 但清單為空 → 才顯示「目前沒有本機 LoRA 可選，請先到「角色 LoRA」加入。」 |

**未改動**：LoRA 的啟用／停用／安裝／刪除行為、`refreshLoraList()` 本體、`S.loraListState`／`S.loraListError` 的既有語意、API 端點與 `server.py`；未新增任何依賴。

### 6.3 回歸測試（新增 6 項，測試 24–29）

| 測試 | 內容 | 結果 |
|---|---|---|
| 24 | 首次開啟智慧換角會觸發一次 LoRA 清單載入（不強制重取），且畫面顯示載入中、不顯示空的下拉選單 | PASS |
| 25 | 載入完成後 Modal 顯示可選 LoRA（實測列出 Amora），載入中提示消失 | PASS |
| 26 | API 失敗時顯示連線／讀取錯誤（「ComfyUI 沒有連線…」），**不得**顯示「目前沒有本機 LoRA 可選」 | PASS |
| 27 | API 成功且清單確實為空時，才顯示真正的空清單提示 | PASS |
| 28 | 重複開啟 Modal 不造成重複請求（已載入時走快取，請求數維持 0） | PASS |
| 29 | 載入失敗後重新開啟會再嘗試一次（請求數 1 → 2） | PASS |

## 7. 修改後全部測試結果

| 測試 | 修改前 | 修改後 |
|---|---|---|
| `devtools/smart_swap_ui_test.mjs` | 16 / 16 | **29 / 29 PASS**（exit 0；原 16 項全數維持，新增 13 項） |
| `devtools/smart_swap_core_test.mjs` | 27 / 27 | **27 / 27 PASS**（exit 0） |
| `devtools/category_apply_test.mjs` | 28 / 28 | **28 / 28 PASS**（exit 0） |
| `devtools/category_apply_compat_test.mjs` | 10 / 10 | **10 / 10 PASS**（exit 0） |
| `devtools/prompt_core_test.mjs` | 6 / 6 | **6 / 6 PASS**（exit 0） |
| `devtools/lora_core_test.mjs` | 37 / 37 | **37 / 37 PASS**（exit 0） |

**無任何退步**；既有 16 項 UI 測試的斷言未被刪除或放寬。

### 測試架構的忠實度修正（需揭露）

原測試的 stub DOM 不解析 `<option>`，導致 `<select>` 的 `value` 永遠是空字串——重繪後 `swReadForm()` 會把目標 LoRA 名稱讀成空，模擬不出真實瀏覽器行為（真實瀏覽器的 `select.value` 會回傳被選中的 option）。本輪在 `parseControls()` 補上「取 `selected` 的 option 值，沒有就取第一個 option」的模型，讓重繪後的目標 LoRA 不會被誤清空。
- 這是**修正測試替身的錯誤**，不是放寬斷言：既有 16 項測試在補上模型後仍全數通過。
- 同時因新增欄位，既有測試中直接指定 `SW.anchor` 的 5 處（`ready()` helper 與測試 6／7／15／16）補上 `traitsText`／`authorTraits`，語意與原本一致。

## 8. `node --check` 與 `git diff --check` 結果

| 檢查 | 結果 |
|---|---|
| `node --check app.js` | exit **0** |
| `node --check smart_swap_core.js` | exit **0** |
| `node --check devtools/smart_swap_ui_test.mjs` | exit **0** |
| `git diff --check` | exit **0**，僅有 `devtools/README.md`、`devtools/reports/README.md`、`history_db.py` 的既有 LF→CRLF 提醒（這三個檔本輪未修改） |

## 9. 修改檔案清單

| 檔案 | 狀態 | 說明 |
|---|---|---|
| `app.js` | 修改（既有未追蹤變更之上再修改） | 只改 `SMART_SWAP_UI` 區段 3259–3627 內；與「修改前版本」比對共 88 行差異，全部落在該區段 |
| `devtools/smart_swap_ui_test.mjs` | 修改（既有未追蹤測試檔） | 擴充 harness + 新增測試 17–29 |
| `devtools/reports/smart-character-swap-p1-traits-and-lora-load-fix.md` | **新增** | 本報告 |

未修改：`smart_swap_core.js`、`index.html`、`app.css`、`server.py`、`history_db.py`、既有測試（除上述一個測試檔）、任何既有報告。

## 10. 正式服務、Prompt、localStorage、歷史 DB、圖片、模型是否受影響

| 對象 | 結論 |
|---|---|
| ComfyUI / Simple UI 服務 | **未受影響**。未啟動／停止／重啟。收尾狀態：8188 LISTEN PID **13516**、7860 LISTEN PID **2444**，與本任務開始時相同；`ui_control.ps1 -Action status` = `{"Comfy":true,"UI":true,"ServerCount":1,"ComfyCount":1,"ForeignText":""}` |
| Prompt（`#pos`／`#neg`） | **未受影響**。本輪未開啟任何瀏覽器頁面，未觸碰頁面 DOM |
| localStorage | **未受影響**。所有測試在 `node:vm` 的隔離 context 中執行，`localStorage` 為記憶體 stub；正式瀏覽器未被操作 |
| 歷史 DB | **未受影響**。未讀寫、未 rescan、未 migrate |
| 圖片 / 模型 | **未受影響**。未生成、未移動、未刪除任何圖片或模型 |
| GPU / 生圖 | **未執行**。無任何生成工作 |

## 11. Git 最終狀態及未追蹤檔案是否完整保留

```
## main...origin/main [ahead 4]
 HEAD: 17ab0d04a41c98cf58400dafa88c6ad852350798
 remote: origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git
```

- Branch、HEAD、Remote、`ahead 4` 與開始時完全相同。
- tracked 修改集合與開始時相同（`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`）；其中 `app.js` 是本輪**在既有修改之上**再修改，未覆蓋使用者既有內容。
- 所有既有未追蹤檔案（`devtools/` 測試與報告、`smart_swap_core.js`、`代辦項目.md`、`devtools/reports/screenshots/` 等）**完整保留**，未刪除、未改名。
- 本輪**未執行** stage／commit／push／reset／restore／stash／checkout／clean；未新增或修改任何 Git 索引／提交紀錄。
- 暫存用的除錯檔（`devtools/_scs_dbg.mjs`、`%TEMP%` 下的腳本與暫存樹）已於收尾清掉；其中位於 repo 內的除錯檔以可還原方式移除。

## 12. 未解決問題與風險

1. **未做真實瀏覽器實測**（本輪明確禁止操作真實 Chrome）。本次修正的驗證全部來自 vm 隔離測試。建議下一輪在真實 Chrome 重跑 `smart-character-swap-browser-acceptance-live2.md` 的 D／E 項，確認：輸入特徵後點「產生預覽」時特徵確實進入計畫、逐項取消不會撤銷其他項目、首次開啟智慧換角會顯示 LoRA 清單而不是空清單。
2. **LoRA 清單可能是舊的**：`swEnsureLoraList()` 沿用既有 `refreshLoraList()` 的「已載入就不重取」行為。若 ComfyUI 重啟後新增／刪除 LoRA，智慧換角仍會顯示舊清單，需到「角色 LoRA」按「重新整理」。這是既有設計的延續（避免每次開啟都發請求），未在本輪擴大改動。
3. **推定來源仍是唯讀**：reconstructed 來源下「需要你確認」的項目仍不可勾選（`autoApplicable=false`），本輪依範圍限制未處理。
4. **F5／F6 仍未實測**：歷史 `extra` 內容或可用狀態改變導致舊計畫失效，仍需改寫歷史 DB 才能在瀏覽器實測。
5. **非原子寫入風險未變**：`swApply()` 仍是「啟用 LoRA → 寫 `ui.extra` → `Tags.restore()`」的序列，非交易；本輪未觸及。
6. **fingerprint 覆蓋面擴大**：`SW.anchor` 新增 `traitsText`／`authorTraits`，因此 `swFingerprint()` 的 `anchor` 欄位內容改變（比對設計不變）。好處是使用者改動特徵文字後套用會被擋下；副作用是既有 plan 的指紋值與舊版不同，但只影響同一工作階段內的前後比對，無跨版本相容需求。
7. **`<select>` 忠實度模型為近似**：測試替身以「有 `selected` 的 option，否則第一個」模擬瀏覽器行為，未涵蓋多選、disabled option 等情境；本功能只用到單選。

---

## 13. 結論

P1（自由文字特徵在重繪時遺失、連帶靜默撤銷其他替換）與 P2（首次開啟時 LoRA 清單空白且狀態混淆）皆已修正，兩者都沿用既有設計（純函式核心不動、既有 `refreshLoraList()` 不動、fingerprint／stale／安全閘門不動）。

新增 13 項回歸測試全部通過，並已用「修改前版本」反向驗證：11 項在修正前確實失敗，證明測試會真的抓到 bug 而非假通過。既有 16 項 UI 測試與另外五組測試全數維持通過，`node --check` 與 `git diff --check` 皆為 0。

**本輪未動正式服務、未動使用者資料、未做任何 Git 寫入，既有報告與未追蹤檔案完整保留。**
