# Smart Character Swap：安全套用交易與白話化改版

日期：2026-12-04
Repo：`C:\ComfyUI\simple_ui`
Branch：`main`

---

## 1. 任務目標與實際完成範圍

第三輪 Smart Character Swap 修正，分三個部分：

| 階段 | 目標 | 狀態 |
|---|---|---|
| P1 | 修正 `app.js::swApply()` 的部分提交風險，改成「準備 → 寫入 → 讀回驗證 → 失敗則回復」的補償式交易 | 完成 |
| P2 | 指紋（fingerprint）改以 planner 實際收到的正規化輸入為基準，planner 與指紋讀同一份有效來源 | 完成 |
| UX | 主要流程改成「原圖／目標 LoRA／差異預覽」三段，角色名稱自動帶入、作者詞免逐詞勾選、自由文字特徵移入選填的「進階修正」、補充描述來源改白話、預覽分類改白話 | 完成 |

**沒有做的事（明確排除）**

- 沒有放寬 `smart_swap_core.js` 的任何替換規則或安全閘門；planner 一行未改。
- 沒有引入 Vision／Qwen 影像辨識，也沒有宣稱能自動辨識角色數量或身分。
- 沒有改動 Negative 的任何處理。
- 沒有新增外部相依套件、框架或 build step。
- 沒有啟停正式服務、沒有生圖、沒有動真實瀏覽器、沒有寫入正式 Prompt／LoRA／localStorage／歷史 DB。

---

## 2. 開工前狀態

### 2.1 Git

```
branch  : main
HEAD    : 17ab0d04a41c98cf58400dafa88c6ad852350798
remote  : origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git
status  : ## main...origin/main [ahead 4]
```

開工前工作區已有未提交的修改（**本輪保留、未覆蓋**）：
`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`，以及大量未追蹤檔案。

### 2.2 服務

```
ComfyUI  127.0.0.1:8188  PID 13516
SimpleUI 127.0.0.1:7860  PID 2444
ui_control.ps1 -Action status → {"Comfy":true,"UI":true,"ServerCount":1,"ComfyCount":1,"ForeignText":""}
```

### 2.3 CodeGraph

開工前：`71 files / 2,669 nodes / 11,229 edges`，index up to date（上一輪已 sync）。
結束前：已 `codegraph sync`，本次 `Synced 4 changed files (Added: 1, Modified: 3)`，結束後 `[OK] Index is up to date`。
`.codegraph/` 由 `.gitignore` 忽略，不進版控。

### 2.4 必讀文件

`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`、`devtools/reports/smart-character-swap-safety-ux-diagnosis-2026-12-04.md`、`devtools/reports/smart-character-swap-browser-acceptance-live3.md`、`devtools/reports/smart-character-swap-p1-traits-and-lora-load-fix.md`、`smart_swap_core.js`、`tags.js`、`devtools/README.md`。
`devtools/LESSONS.md` **不存在**（依指示只記錄，不建立）。

---

## 3. 修改前基準測試

| 測試 | 結果 |
|---|---|
| `node devtools/smart_swap_ui_test.mjs` | 29/29 pass（exit 0） |
| `node devtools/smart_swap_core_test.mjs` | 27/27 pass（exit 0） |
| `node devtools/category_apply_test.mjs` | 28/28 pass（exit 0） |
| `node devtools/category_apply_compat_test.mjs` | 10/10 pass（exit 0） |
| `node devtools/prompt_core_test.mjs` | 6/6 pass（exit 0） |
| `node devtools/lora_core_test.mjs` | 37/37 pass（exit 0） |

基準全部通過；本輪沒有把既有失敗誤算成新問題。

---

## 4. 修改檔案

| 檔案 | 改動 |
|---|---|
| `app.js` | 只改 `SMART_SWAP_UI` 區段（`app.js:3259`–`app.js:3901`），區段外一行未動 |
| `tags.js` | 新增三個最小範圍選取 API（`tags.js:1040`、`1049`、`1065`） |
| `app.css` | 新增 `.sw-advanced` 樣式（`app.css:1709`–`1716`） |
| `devtools/smart_swap_ui_test.mjs` | 擴充測試架構 + 更新受新設計影響的斷言 + 新增測試 30–57 |
| `devtools/tags_selection_api_test.mjs` | **新增**：直接載入真實 `tags.js` 驗證新 API |
| `devtools/README.md` | 新增第 12 節「Smart Character Swap 測試」登錄三支測試 |

`smart_swap_core.js`（planner）**完全未修改**。

---

## 5. P1：安全套用交易

### 5.1 問題

原 `swApply()` 的寫入順序是「LoRA → `ui.extra` → `Tags.restore()`」。三個風險：

1. 前一步成功、後一步失敗時，資料停在半套狀態，沒有回復機制。
2. `Tags.restore()` 會把排序模式切成 `manual`、並寫入 `combos`／`adult`／`showEn`／`ui.moreCats`／`ui.selSortMode`／`ui.learnedTags` 等多個偏好 key——智慧換角只需要換掉標籤選取，副作用遠超出範圍。
3. 寫完沒有讀回驗證，寫入被靜默截斷或被其他程式改寫時無法察覺。

### 5.2 實作（`app.js`）

| 函式 | 位置 | 行為 |
|---|---|---|
| `swRawGet(key)` | 3750 | 安全讀 raw；讀不到回 `null` |
| `swRawSet(key, raw)` | 3753 | 最小寫入；`raw === null` 時 `removeItem`；失敗回 `false` |
| `swPrepare()` | 3763 | 快照四個 key 的原始字串（`sel`／`ui.extra`／`ui.loras`／`ui.loras.migrationBackup`）、記憶體選取、記憶體 LoRA 清單、畫面上的 `#pos` 文字 |
| `swCommit(view, enableNeeded)` | 3778 | 提交順序：**LoRA → `ui.extra` → 標籤選取**。LoRA 最容易失敗所以先做。標籤選取只呼叫新的 `Tags.replaceSelection()` |
| `swVerify(view, enableNeeded, written)` | 3796 | 讀回驗證：標籤逐項比對 `[t, w]`、補充描述字串比對、LoRA 解析後 `v === 2` 且目標 `enabled === true` |
| `swRollback(snap)` | 3824 | 回復四個 key + 記憶體 + 畫面，並**再讀回一次**確認回復結果 |
| `swApply()` | 3848 | 交易主流程；失敗時回復並回報 |

### 5.3 最小範圍寫入 API（`tags.js`）

新增三個 API，**都不碰其他偏好**：

```js
selectionRaw()            // 回傳 localStorage.getItem("sel")；null = key 還沒建立
replaceSelection(sel)     // 只寫 "sel" 一個 key；回傳 { ok, raw }；失敗 ok=false 且不動記憶體
restoreSelectionRaw(raw, memSel)  // raw===null → removeItem；否則 setItem 原字串
```

兩者都**不動** `ui.selSortMode`／`combos`／`adult`／`showEn`／`ui.moreCats`／`ui.learnedTags`，也不會把排序模式切成手動；寫入順序原樣保留。

### 5.4 修掉的一個真實 bug

第一版 `swPrepare()` 的快照欄位名是 `sel`／`extra`／`loras`／`loraBackup`，但 `swRollback()` 的讀回比對是拿 `swRawGet("ui.extra")` 去比 `snap.raw["ui.extra"]`——**key 名不一致，比對永遠拿到 `undefined`**，導致任何一次回復都被誤判成「回復失敗」。已改成快照直接用 localStorage 的 key 名（`app.js:3763`）。這是本輪靠測試才抓到的缺陷。

另外修掉：角色數量的回答選項在重繪後消失，導致使用者的回答被清掉、計畫突然被擋住。改成只要有可能就保留選項（`app.js:3572`）。

### 5.5 失敗時的使用者回饋

| 情況 | 訊息 | 行為 |
|---|---|---|
| 回復成功 | 「套用沒有完成，資料已回復原狀，請重新預覽後再試」 | **不**關閉 Modal、**不**宣稱已套用、標記預覽已過期 |
| 回復也失敗 | 「套用失敗，而且資料回復狀態無法確認。請重新整理頁面確認標籤與 LoRA 設定後再操作」 | 同樣不關閉視窗、不宣稱已復原 |

兩種情況都會把 `SW.stale` 設為 `true`，使用者必須重新產生預覽。

> 本機 `localStorage` 沒有跨 key 的原子交易。這套是「快照 + 最小寫入 + 讀回驗證 + 補償式回復」，**不是** ACID／真正原子交易，報告與程式碼註解都如此描述。

### 5.6 明確的 fail-closed guard

- 來源不安全（`plan.autoApplicable === false`）→ 不套用。
- 正在生圖（`S.running || S.starting`）→ 不套用。
- 指紋與預覽時不符 → 標記過期，要求重新預覽。
- 目標 LoRA 已不存在 → 標記過期。
- LoRA 資料尚未完成安全遷移（`S.loraMigrationBlocked`）→ 不寫入任何東西。
- 沒有任何正向變更 → 不套用（避免「只開了一條 LoRA」的半套狀態）。

---

## 6. P2：指紋以 planner 的實際有效輸入為基準

### 6.1 問題

舊的指紋是一組平行欄位清單，容易漏掉 planner 真正吃到的欄位（例如作者建議詞、來源標籤）。漏掉的欄位變動時舊預覽仍可套用。

### 6.2 實作

`swEffectiveInput()`（`app.js:3405`）組出**唯一一份**有效輸入，planner 與指紋都讀它：

```
input.source = { sel, posText, historyExtra, historyExtraPresent, negRaw,
                 sourceType, complete, characterCount }
input.target = { name, display, enabled, identityAnchor, authorGroups,
                 triggerWords, personalTriggers }
```

`swFingerprint(input)`（`app.js:3442`）＝ `SmartSwapCore.fingerprint({ request: { input, overrides, posSource }, writeTarget: { uiExtra } })`：

- `input`：planner 實際收到的那份，包含來源標籤、作者建議詞、目標 LoRA、逐項選擇、角色數量判定。
- `overrides`：逐項勾選（排序穩定）。
- `posSource`：補充描述來源。
- `writeTarget.uiExtra`：即將寫入的補充描述內容。

`running` 欄位已從指紋移出，改成 `swApply()` 裡明確的 guard（生圖中直接拒絕）。

### 6.3 證據（測試）

| 測試 | 證明 |
|---|---|
| 40 | 目標 LoRA 的作者建議詞改變 → 指紋改變 |
| 41 | 來源標籤改變 → 指紋改變 |
| 42 | 逐項勾選、補充描述來源改變 → 指紋改變 |
| 43 | 輸入未變時指紋穩定可重現；重繪不改變指紋 |
| 44 | 展開進階修正、stale 狀態等無關 UI 狀態**不**改變指紋 |
| 45 | `swEffectiveInput()` 與 `SW.input` 深度相等；兩種指紋算法一致；planner 輸入改變時指紋同步改變 |

---

## 7. UX 改版

### 7.1 版面：改成三段

| 區段 | 內容 |
|---|---|
| **1. 原圖** | 來源說明（原始 Prompt／從圖片重新推測）、「只更換角色，服裝姿勢表情構圖背景都保留」、角色數量判定 |
| **2. 目標 LoRA** | LoRA 下拉、**自動帶入的角色名稱**、**自動帶入的外觀特徵**、「確認要把原圖的角色換成 X」、進階修正（選填） |
| **3. 差異預覽** | 白話摘要、四個分組、套用後的正向標籤、補充描述來源、最後會寫入的內容、Negative 不動的說明 |

### 7.2 前後差異

| 項目 | 改版前 | 改版後 |
|---|---|---|
| 角色名稱 | 使用者必填文字欄 | 由 LoRA 的個人觸發詞自動帶入（`swAutoAnchorName()`，`app.js:3303`）；可在進階修正覆寫 |
| 外觀特徵 | 使用者必填 | 觸發詞推導（只留標籤庫認得且屬角色特徵分類的詞，`swAutoTraits()`）＋ 進階修正自由文字（選填） |
| 作者詞 | 逐詞勾選，勾完才能繼續 | 不再逐詞勾選；改列在預覽的「目前無法安全判斷」分組，勾不勾都不影響能否套用 |
| 身分確認 | 「只有一位主要角色」必填勾選 | 改為「確認要把原圖的角色換成 X」 |
| 角色數量 | 使用者斷言 | 由來源標籤推估；推估不出來就用白話提問（是／不是）；推估為多人或使用者說不只一位 → 明確擋下 |
| 自由文字特徵 | 主流程必填 | 移入「進階修正（選填）」，預設收起 |
| 預覽分類 | 會替換／會新增／需要確認／未知／保留 | **會替換／會新增／會保留／目前無法安全判斷** |
| 補充描述來源 | 技術用語選項 | 「保留目前的補充描述」（預設）／「改用原圖的補充描述」 |
| 內部術語 | planner 原始字串會外洩 | 全部轉白話；`swFriendlyBlock()`（`app.js:3555`）、`swItemNote()`（`app.js:3511`） |

### 7.3 角色數量的處理（重要且必須揭露）

本輪**沒有**影像辨識能力，角色數量改由**來源標籤推估**：

- 推得「單人」（`1girl`／`1boy`／`1other`／`solo`／`solo_focus`）→ 直接視為單一角色。
- 推得「多人」（`2girls`…`5boys`／`2others`／`multiple girls`…／`group`／`couple`／`twins`／`everyone`）→ **明確擋下**，說明一次只能換一位。
- 推不出來 → **不猜**，用白話提問「這張圖只有一位主要角色嗎？」，使用者回答前不可套用。
- 使用者回答「不，只有一位以外」→ 同樣擋下。

這是安全閘門的**實質變更**（原本由使用者斷言，改為系統推估＋必要時提問），必須如實揭露：系統**並不能**真正辨識角色數量，只是從標籤推估，推不出來時一律 fail-closed。

### 7.4 可自動取得 vs 不可靠取得的資訊

| 資訊 | 來源 | 可靠度 |
|---|---|---|
| 原始標籤 | 歷史紀錄的 `sel` | 高（原始 Prompt） |
| 推測標籤 | 歷史紀錄的 `category_apply_sel` | 低——一律視為推測，不自動套用 |
| 目標角色名 | LoRA 個人觸發詞 | 中——模型實際吃的提示詞，但可能不是使用者想要的名字（可在進階修正覆寫） |
| 外觀特徵 | 觸發詞 ＋ 標籤分類 | 中——只取標籤庫認得且屬角色特徵分類的詞 |
| 作者建議詞 | LoRA 的 local／Civitai 建議 | 低——一律列為「目前無法安全判斷」，不自動加入 |
| 角色數量 | 來源標籤推估 | **低**——只能推估，推不出就問 |
| 身分 | 無法自動取得 | 無——一律要求使用者勾選確認 |
| 補充描述 | 目前 `#pos` 或歷史 `extra` | 高 |

### 7.5 白話化規則

- 不顯示 slot 代號（`hair_color` → 髮色）、分類代號、作者來源代號。
- planner 的 `reason`／`blockReasons` 原始字串一律不直接輸出，改由 `swFriendlyBlock()` 對應白話。
- 角色數量「不確定」時**不能**說成「不只一位角色」——這是本輪修掉的一個事實錯誤（`app.js:3566` 的 `swCountBlockText()`）。
- 推測來源不寫「WD14」，改說「標籤是從圖片重新推測的，不是原本的設定」。
- 測試 57 在四種情境（正常預覽／推測來源／角色數量未知／目標 LoRA 不存在）下掃描畫面文字，確認不出現 `identityAnchor`、`trainedWords`、`character_count`、`hair_color`、`slot`、`身份錨點`、`WD14` 等字串。

---

## 8. 測試結果

### 8.1 全部測試

| 測試 | 修改前 | 修改後 |
|---|---|---|
| `devtools/smart_swap_ui_test.mjs` | 29/29 | **57/57** pass（exit 0） |
| `devtools/smart_swap_core_test.mjs` | 27/27 | 27/27 pass（exit 0） |
| `devtools/category_apply_test.mjs` | 28/28 | 28/28 pass（exit 0） |
| `devtools/category_apply_compat_test.mjs` | 10/10 | 10/10 pass（exit 0） |
| `devtools/prompt_core_test.mjs` | 6/6 | 6/6 pass（exit 0） |
| `devtools/lora_core_test.mjs` | 37/37 | 37/37 pass（exit 0） |
| `devtools/tags_selection_api_test.mjs`（新增） | — | 10/10 pass（exit 0） |

### 8.2 語法與 diff 檢查

```
node --check app.js                        exit 0
node --check tags.js                       exit 0
node --check smart_swap_core.js            exit 0
node --check devtools/smart_swap_ui_test.mjs        exit 0
node --check devtools/tags_selection_api_test.mjs   exit 0
git diff --check                           exit 0（僅有改版前就存在的 LF/CRLF 提示，非本輪造成）
```

### 8.3 新增測試清單

**交易（30–39）**：全部成功／LoRA 寫入失敗／補充描述寫入失敗／標籤選取寫入失敗／讀回不符／回復成功的文案與不宣稱已套用／回復失敗的文案／原始 key 為 null、空字串、正常內容三種回復／失敗後記憶體、畫面、localStorage 三者一致／生圖中不得套用。

**指紋（40–45）**：作者建議詞／來源標籤／逐項勾選與補充描述來源／穩定性／無關 UI 狀態不影響／planner 與指紋同源。

**UX（46–57）**：角色名稱自動帶入／沒有觸發詞時留空並提示／不填自由文字仍可預覽並套用／作者詞免逐詞勾選／進階修正預設收起可展開／角色數量未回答只可預覽不可套用／推估為多人明確擋下／使用者回答不只一位明確擋下／切換 LoRA 不殘留舊預覽／補充描述選項白話且預設保留目前／Negative 不受影響／四種情境下無內部術語。

### 8.4 反向驗證（確認新測試不是假通過）

在暫存副本上故意弄壞實作，確認對應測試會失敗：

| 弄壞的地方 | 失敗的測試 |
|---|---|
| 拿掉讀回驗證 + 拿掉回復 | 14、31、32、34、36、38 |
| 指紋不再包含 planner 的有效輸入 | 10、11、16、40、41、45 |
| 角色名稱不再自動帶入 | 26 項（含 3、12、18、30、46、48、49、54 等） |
| 阻擋理由直接顯示 planner 原始字串 | 57 |
| 角色數量選項不再保留 | 23 項（含 30–33、35、37、39、42、48、49、53 等） |

每項 mutation 都讓對應測試紅燈，代表新測試確實在保護實作。

### 8.5 測試架構限制

- `smart_swap_ui_test.mjs` 用 `vm` + stub DOM／localStorage 執行 SMART_SWAP_UI 區段，`Tags` 是 stub。因此新增了 `devtools/tags_selection_api_test.mjs`，**直接載入真實 `tags.js`** 驗證新 API（只動 `sel`、寫入失敗不動記憶體、null／空字串／正常內容都能回復、不改排序模式）。
- 測試可模擬 DOM 互動與重繪、localStorage 寫入失敗（全部失敗／只失敗一次）、讀回被改寫、回復失敗；**不能**涵蓋真實瀏覽器的版面量測。

---

## 9. 未執行／無法驗證的項目

| 項目 | 原因 |
|---|---|
| 真實 Chrome 的實際版面驗收（`?v=N` 導航、捲動量測、截圖） | 本輪禁止操作真實瀏覽器 |
| 真實套用路徑（實際寫入正式 `sel`／`ui.extra`／`ui.loras`） | 本輪禁止寫入正式 localStorage；僅以隔離測試覆蓋 |
| 正式服務的端對端行為 | 本輪禁止啟停服務；服務 PID 與狀態全程未變 |
| 生圖驗證 | 本輪禁止 GPU 負載 |
| 「Remote Desktop Commander 設備 Online」 | 本環境沒有對應的裝置工具，無法驗證 |
| Vision／Qwen 自動辨識角色數量與身分 | 不在本次範圍；目前一律 fail-closed |

---

## 10. 正式服務與資料是否受影響

**全部未受影響。**

- 服務：ComfyUI PID 13516（8188）、Simple UI PID 2444（7860），開工前後一致；`ui_control.ps1 -Action status` 全程 `Comfy:true, UI:true, ServerCount:1`。
- 沒有生圖、沒有觸發任何生成工作。
- 沒有寫入正式 Prompt、Negative、LoRA 設定、localStorage、歷史 DB、圖片。
- 沒有修改、下載、刪除或搬移模型與使用者資料。
- 所有測試都在 `vm` + 暫存目錄中執行；暫存副本已刪除。

---

## 11. Git 最終狀態

```
## main...origin/main [ahead 4]
 M app.css
 M app.js
 M devtools/README.md
 M devtools/reports/README.md
 M history_db.py
 M index.html
 M tags.js
?? devtools/tags_selection_api_test.mjs
?? devtools/reports/smart-character-swap-safe-apply-ux-redesign-2026-12-04.md
（其餘未追蹤檔案維持原樣）
```

- **沒有任何 Git 寫入**：未 stage、未 commit、未 push、未 reset／restore／stash／checkout／clean。
- branch、HEAD、`ahead 4` 與開工前完全相同。
- 開工前已存在的未提交修改（`history_db.py`、`index.html`、`devtools/reports/README.md` 等）**未被覆蓋**，仍原樣保留。
- 所有未追蹤檔案保留；新增的只有本輪的兩個檔案（測試與本報告）。

---

## 12. 未解決問題與風險

1. **角色數量只能推估**。來源標籤沒有 `1girl`／`solo` 這類線索時，系統會問使用者；使用者不回答就不能套用。若來源標籤本身就缺資訊，使用者會被反覆詢問。
2. **自動帶入的角色名稱是 LoRA 的觸發詞**，對部分 LoRA 可能是機械式名稱；使用者要在「進階修正」覆寫，覆寫後才會寫入提示詞。
3. **回復是補償式的，不是原子的**。若在回復期間瀏覽器或分頁被強制關閉，仍可能留下半套狀態。已用「回復失敗就明說無法確認」降低誤導，但無法根除。
4. **沒有真實瀏覽器的版面驗收**。新的三段式版面只有隔離測試覆蓋，實際視覺密度、捲動行為、「進階修正」展開後的高度都還沒在真實 Chrome 量過。
5. **真實套用路徑未驗證**。隔離測試涵蓋了各種寫入失敗情境，但真實瀏覽器的 `localStorage` 配額行為、與其他分頁同步的互動，仍待正式驗收。
6. `swReadForm()` 仍會讀取已不存在的 `[data-sw="anchorTrait"]` 勾選框（永遠讀不到，結果為空陣列）。這是無害的殘留，但可再清理。
7. 智慧換角的歷史報告先前都沒被索引；本輪已在 `devtools/reports/README.md` 新增第 12 節，把整條鏈（規則設計 → UI 原型 → 安全修正 → 數輪瀏覽器驗收 → P1 修正 → 本輪）一次補齊。這是純新增段落，既有章節一字未動。

---

## 13. 建議下一步

1. 用真實 Chrome 做一輪版面驗收（導航 `?v=N`、量 `document.documentElement.scrollHeight <= innerHeight`、截圖三段式版面與進階修正展開狀態）。
2. 在隔離環境（暫存 port + 獨立 profile）跑一次**真的套用**，確認 `sel`／`ui.extra`／`ui.loras` 的實際落地結果與回復路徑。
3. 考慮把「角色數量」的推估規則搬到 `smart_swap_core.js` 之外的獨立小模組，讓 planner 與 UI 共用同一份規則（目前規則在 UI 層）。
4. 清理 `swReadForm()` 裡 `anchorTrait` 的殘留讀取。
