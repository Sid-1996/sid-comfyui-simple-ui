# Smart Swap S2 獨立審查修正報告（P1／P2）

- 日期：2026-12-04
- 專案：`C:\ComfyUI\simple_ui`（Sid-simple-ui）
- 對象：ChatGPT 獨立審查提出的 P1（個人觸發詞自動新增）與 P2（來源權限物件可變）
- 授權範圍：僅 P1、P2 修正與必要測試、文件同步、本報告。未執行任何 Git 寫入。

---

## 1. 結論摘要

兩項問題都已修正，且都補上可重現的自動化測試。

| 項目 | 修正前 | 修正後 |
|---|---|---|
| P1 個人觸發詞自動新增 | 來源 `smile` + 觸發詞 `purple eyes` 會產生 `action:add`、`selected:true` 的項目並寫入 `sel` | 完全不建立新增項目；只有同 slot 且明確互斥時才提出替換候選，且預設不勾選 |
| P2 來源權限可被外部改寫 | `sourcePolicy()` 直接回傳內部 `SOURCES[key]`，呼叫端可改掉 `rank`／`canProposeReplace`／`canAutoApply` | 每筆權限與 `SOURCES` 本身皆 `Object.freeze`，回傳值不可修改，`canResolveConflict()` 不受外部影響 |

本輪新增測試：TagSemantics +3、Smart Swap Core +7、Smart Swap UI +2（另更新既有測試 46 的文案斷言）。
全部 9 支測試套件綠燈，語法檢查與 `git diff --check` 皆通過。

---

## 2. 開始前環境確認

| 項目 | 值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui`（本專案唯一 git 庫） |
| Branch | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| 與遠端 | `## main...origin/main [ahead 4]`（本輪未 push） |
| CodeGraph | 74 files / 2,741 nodes / 11,821 edges / 15.51 MB，`[OK] Index is up to date` |

開始前 `git status -sb` 的 tracked 修改：`AGENTS.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`、`tags.js`；untracked 包含 `smart_swap_core.js`、`tag_semantics.js`、三支 swap／semantics 測試與既有報告等。本輪在此基礎上繼續，**未覆蓋任何既有修改或 untracked 檔案**。

### 測試基準（修正前）

| 測試 | 基準 |
|---|---|
| `devtools/tag_semantics_test.mjs` | 20 / 20 |
| `devtools/smart_swap_core_test.mjs` | 40 / 40 |
| `devtools/smart_swap_ui_test.mjs` | 69 / 69 |
| `devtools/tags_selection_api_test.mjs` | 11 / 11 |
| `devtools/category_apply_test.mjs` | 28 / 28 |
| `devtools/category_apply_compat_test.mjs` | 10 / 10 |
| `devtools/prompt_core_test.mjs` | 6 / 6 |
| `devtools/lora_core_test.mjs` | 37 / 37 |
| `devtools/prompt_integration_contract_test.mjs` | PASS |

---

## 3. 問題原因

### 3.1 P1：個人 LoRA 觸發詞被當成一般新增項目

根因在 `smart_swap_core.js` 的 planner 有**兩條**會用到觸發詞的路徑：

1. **互斥替換路徑（正確）**：`findTraitConflict()` 依可信度順序找同 slot 且明確互斥的候選：使用者確認的 `anchor.traits` > 個人觸發詞 `anchor.triggerTraits` > 作者詞。觸發詞命中時回傳 `traitSource:"lora-trigger"`、`defaultSelected:false`，由 `selectionFor()` 讓它預設不勾選。
2. **自動新增路徑（問題根源）**：planner 第 2 段「身份錨點帶入的必要詞」原本還有一個 `anchor.triggerTraits.forEach()` 區塊，會把**每一個**個人觸發詞建成 `action:"add"` 的項目，且 `canAuto` 為真時 `selected:true`、`change:{kind:"add"}`。`buildSel()` 會把 `side:"anchor"` 且 `change.kind==="add"` 且已勾選的項目直接寫進 `nextSel`。

因此觸發詞即使**沒有**任何互斥衝突，也會被自動加進來源標籤清單。實際重現（審查者提供的案例）：

- 來源標籤：`smile`
- 個人 LoRA 觸發詞：`purple eyes`
- 無眼色衝突
- 修正前結果：`purple eyes` 建成 `action:add`、`selected:true`，進入 `nextSel`。

為什麼這是問題（兩層）：

- **重複注入**：觸發詞本來就由 LoRA 機制單獨併入提示詞（`loraTokensFromSnapshot()` 取 `personalTriggers`），planner 再加一次等於寫兩份。
- **污染標籤清單**：觸發詞是「這個 LoRA 認得的詞」，不等於「這張圖應該有的外觀特徵」。沒有互斥衝突時把 `purple eyes` 加進 `sel`，等於憑空替使用者決定了眼色，違反專案「不確定時保留來源」的一貫原則。

補充：S2 設計時已把 `anchor.traits`（使用者親手輸入）與 `anchor.triggerTraits`（LoRA 觸發詞推導）分成兩個可信度通道，但當時只把差異做在**替換候選的預設勾選**上，漏掉了**新增路徑**本身不該存在。

### 3.2 P2：`sourcePolicy()` 回傳可被外部修改的內部物件

`tag_semantics.js` 的 `SOURCES` 是一般物件字面值，`sourcePolicy(source)` 直接 `return SOURCES[key]`。

後果：

- 任何呼叫端拿到回傳值後，可以直接改 `rank`、`canProposeReplace`、`canAutoApply`。
- `canResolveConflict()` 內部讀的是 `sourcePolicy(source)` 的結果，因此**外部改一次權限，後續所有互斥判定就跟著被改掉**，而且改動會留在模組內部、持續影響後續呼叫。
- 這直接違反「不得因為某個來源較可信，就無條件刪除其他來源的所有標籤」這條安全前提：來源權限必須是模組自己決定的事實，不能由呼叫端改寫。

---

## 4. 修正方式

### 4.1 P1：移除個人觸發詞的自動新增路徑

**`smart_swap_core.js`**：刪除 planner 第 2 段的 `anchor.triggerTraits.forEach()` 整段（原本約 11 行），改為一段說明性註解，把規則寫在程式碼裡：

```js
// LoRA 個人觸發詞（anchor.triggerTraits）刻意不在這裡新增：
//   它只用來「找明確 slot 互斥的替換候選」（見 findTraitConflict），沒有互斥衝突時一律不新增。
//   觸發詞本來就由 LoRA 機制單獨注入提示詞，planner 再加一次會重複、也會污染標籤清單。
//   觸發詞也不得被升格成「使用者親手確認的特徵」（那是 anchor.traits 的專屬路徑）。
```

刪除後觸發詞的**唯一**用途就是 `findTraitConflict()` 提出的互斥替換候選，逐條對應審查要求的 1–10 條規則：

| 規則 | 實作位置 | 狀態 |
|---|---|---|
| 1. 觸發詞只用於尋找明確 slot 互斥的替換候選 | `findTraitConflict()` 的 `anchor.triggerTraits` 分支 | 已滿足 |
| 2. 沒有互斥衝突時不得自動新增 | 新增路徑已移除 | 已滿足 |
| 3. 不得把觸發詞轉成使用者確認特徵 | 觸發詞與 `anchor.traits` 是兩個獨立欄位與兩條獨立路徑 | 已滿足 |
| 4. 有互斥衝突時替換候選預設不勾選 | `findTraitConflict()` 回傳 `defaultSelected:false` | 已滿足 |
| 5. 使用者勾選才替換來源詞 | `selectionFor()` + `buildSel()` | 已滿足 |
| 6. 取消時來源詞保留、目標詞不得經其他 add 路徑加入 | 新增路徑已移除，沒有第二條路徑 | 已滿足 |
| 7. 觸發詞與來源同 canonical 不得重複加入 | 來源迴圈的 `sameCanonical()` 判定為 `keep`；觸發詞也不再另立新增項目 | 已滿足 |
| 8. 使用者確認的 `anchor.traits` 行為不變 | `anchor.traits.forEach()` 原封不動 | 已滿足 |
| 9. 作者詞 review／add 規則不變 | `authorGroups` 區塊原封不動 | 已滿足 |
| 10. 一般 Prompt Composer 的個人觸發詞處理不動 | 未碰 `prompt_core.js`／`app.js` 的 `loraTokensFromSnapshot()` 路徑 | 已滿足 |

**`app.js`（兩處配套調整）**：

1. 畫面文案。舊文案「會一起帶上的外觀特徵：…」在 P1 之後已不精確（觸發詞不再進 `sel`），改為：

   > LoRA 觸發詞裡的外觀特徵：…（不會直接加進標籤；只有跟原圖標籤互斥時，才會在下面問你要不要換）

2. 移除死碼。`swItemNote()` 原本對 `action === "add"` 有一個 `traitSource === "lora-trigger"` 的分支（「LoRA 觸發詞帶出的特徵，會加進提示詞。」）。P1 之後不會再有任何 `traitSource:"lora-trigger"` 的 add 項目，該分支已不可達且文字與事實相反，故移除，只保留一般文案。

### 4.2 P2：來源權限物件凍結

**`tag_semantics.js`**：`SOURCES` 改成 `Object.freeze({...})`，每一筆權限也各自 `Object.freeze({...})`，並加上說明註解。

```js
// 每筆權限與 SOURCES 本身都凍結：sourcePolicy() 回傳的就是內部物件，
// 外部呼叫端若能改到它，canResolveConflict() 的判斷會被一起改掉。
var SOURCES = Object.freeze({
  "user-confirmed": Object.freeze({ rank: 3, canProposeReplace: true,  canAutoApply: true,  label: "你確認的特徵" }),
  ...
});
```

`sourcePolicy()` 本身不需要改：它回傳的就是被凍結的內部物件，外部無法改寫。`canResolveConflict()` 也不需要改：它只讀內部表，外部沒有任何可改的把手。

對既有 API 的相容性影響：`api.sources` 以 `Object.assign({ id: k }, SOURCES[k])` 複製出新的凍結物件，欄位與順序完全不變；`sourcePolicy()` 回傳物件多了「不可變」這個性質，欄位值與排序不變。

### 4.3 文件同步

- `simple_ui/AGENTS.md`（相容性注意）：新增兩條規則——Smart Swap 個人觸發詞只做互斥替換的行為準則；`sourcePolicy()` 回傳凍結物件、外部不得修改來源權限。
- `devtools/README.md`：三支測試的描述補上本輪新增的保證（觸發詞不自動新增、來源權限不可修改）。

---

## 5. 測試

### 5.1 新增測試

**`devtools/tag_semantics_test.mjs`（20 → 23）**

| 編號 | 名稱 | 驗證內容 |
|---|---|---|
| 8c | `sourcePolicy` 回傳的物件不可修改（凍結） | `Object.isFrozen` 為真；strict mode 下賦值 `rank`／`canProposeReplace`／`canAutoApply` 皆拋 `TypeError`；修改後再查權限值不變 |
| 8d | 修改回傳值不得改變 `canResolveConflict` 的判斷 | 改 `reverse-tag` 的 `canProposeReplace` 仍無法讓它提出替換；改 `user-confirmed` 的 `canAutoApply` 也不影響既有權限 |
| 8e | 來源權限與可信度排序完全不變 | 五種來源的 `rank`／`canProposeReplace`／`canAutoApply` 逐一比對；`sources` 清單順序不變 |

**`devtools/smart_swap_core_test.mjs`（40 → 47）**

| 編號 | 情境 | 驗證內容 |
|---|---|---|
| 39 | 來源 `smile`、觸發詞 `purple eyes` | 不建立 `purple eyes` 任何項目、沒有 `traitSource:lora-trigger` 的 add 項目、結果不含 `purple eyes`、來源 `smile` 保留 |
| 40 | 來源 `blue eyes`、觸發詞 `purple eyes` | 建立 replace 候選（`from:blue eyes`／`to:purple eyes`／`slot:eye_color`／`traitSource:lora-trigger`）、`selected:false`、`applied:false` |
| 41 | 取消該 replace 候選 | 保留 `blue eyes`、不含 `purple eyes`、沒有另一條 add 路徑、`nextSel` 也不含目標詞 |
| 42 | 勾選該 replace 候選 | 移除 `blue eyes`、加入 `purple eyes`；`nextSel` 與 `buildApplyView()` 投影一致 |
| 43 | 來源已有 `purple eyes` | 沒有重複新增、沒有 replace（同一個值不是互斥）、項目與結果各只出現一次 |
| 44 | 使用者明確確認的 `traits` | 維持原行為：提出替換、`traitSource:user-confirmed`、`selected:true`、預設套用 |
| 45 | 作者詞規則 | 互斥時仍提出 `traitSource:author-word` 的替換候選且預設不勾選；非互斥時仍是 `review` 候選 |

**`devtools/smart_swap_ui_test.mjs`（69 → 71，另更新既有測試 46）**

| 編號 | 情境 | 驗證內容 |
|---|---|---|
| 46（更新） | 角色名稱由觸發詞自動帶入 | 舊斷言字串改為「LoRA 觸發詞裡的外觀特徵」，並新增「不會直接加進標籤」字串斷言 |
| 70 | 個人觸發詞無互斥衝突 | 預覽不建立 `purple eyes` 項目、沒有 lora-trigger add 項目、`nextSel` 不含它；**套用後寫入的標籤也不含它** |
| 71 | 個人觸發詞與原圖眼色互斥 | 提出 `blue eyes → purple eyes` 替換候選、`traitSource:lora-trigger`、預設未勾選；畫面用白話說明來源，且舊的錯誤文案不得再出現 |

### 5.2 測試前後結果

| 測試 | 修正前 | 修正後 |
|---|---|---|
| `devtools/tag_semantics_test.mjs` | 20 / 20 | **23 / 23** |
| `devtools/smart_swap_core_test.mjs` | 40 / 40 | **47 / 47** |
| `devtools/smart_swap_ui_test.mjs` | 69 / 69 | **71 / 71** |
| `devtools/tags_selection_api_test.mjs` | 11 / 11 | 11 / 11 |
| `devtools/category_apply_test.mjs` | 28 / 28 | 28 / 28 |
| `devtools/category_apply_compat_test.mjs` | 10 / 10 | 10 / 10 |
| `devtools/prompt_core_test.mjs` | 6 / 6 | 6 / 6 |
| `devtools/lora_core_test.mjs` | 37 / 37 | 37 / 37 |
| `devtools/prompt_integration_contract_test.mjs` | PASS | PASS |

語法檢查：`node --check` 對 `app.js`、`smart_swap_core.js`、`tag_semantics.js` 與三支 `.mjs` 測試全部 exit 0。
其他檢查：`git diff --check` exit 0；六個本輪異動檔案掃描無 U+FFFD 壞字元、無行尾空白；`app.js` 維持全檔 CRLF、其餘檔案維持 LF，未出現混用。
CodeGraph：`codegraph sync` 後為 74 files / 2,743 nodes / 11,889 edges / 15.54 MB，`[OK] Index is up to date`。

---

## 6. 修改檔案

| 檔案 | 狀態 | 內容 |
|---|---|---|
| `smart_swap_core.js` | untracked（已修改） | 移除個人觸發詞的自動新增區塊，改為規則註解 |
| `tag_semantics.js` | untracked（已修改） | `SOURCES` 與每筆權限 `Object.freeze` |
| `app.js` | tracked（已修改） | 觸發詞文案改寫；移除不可達的 lora-trigger add 分支 |
| `devtools/tag_semantics_test.mjs` | untracked（已修改） | 新增 8c／8d／8e |
| `devtools/smart_swap_core_test.mjs` | untracked（已修改） | 新增 39–45 |
| `devtools/smart_swap_ui_test.mjs` | untracked（已修改） | 更新 46；新增 70／71 |
| `AGENTS.md` | tracked（已修改） | 相容性注意新增兩條規則 |
| `devtools/README.md` | tracked（已修改） | 三支測試描述補上本輪保證 |
| `devtools/reports/tag-semantics-s2-review-fix-2026-12-04.md` | 新增（本報告） | — |

**未異動**：`tags.js`、`tag_categories.js`、`prompt_core.js`、`lora_migration.js`、`index.html`、`app.css`、`server.py`、`history_db.py`，以及任何 `sel` 持久化格式、一般 Prompt Composer 的觸發詞處理、正式服務與正式資料。

---

## 7. 最終 Git 狀態

- Branch：`main`，HEAD `17ab0d0`，`## main...origin/main [ahead 4]`（與本輪開始時相同）。
- **本輪未執行任何 Git 寫入**：沒有 stage、commit、push、reset、restore、stash、checkout、clean。
- tracked 修改（與本輪開始時相同，另 `AGENTS.md`／`app.js`／`devtools/README.md` 內容有更新）：`AGENTS.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`、`tags.js`。
- untracked：`smart_swap_core.js`、`tag_semantics.js`、`devtools/smart_swap_core_test.mjs`、`devtools/smart_swap_ui_test.mjs`、`devtools/tag_semantics_test.mjs`、`devtools/tags_selection_api_test.mjs`、本報告，以及其餘既有報告與工具檔。
- 提醒：`smart_swap_core.js`、`tag_semantics.js` 與三支新測試**至今仍是 untracked**，不在 Git 保護之下。是否納管版控屬產品決策，本次未擅自處理。

---

## 8. 未完成項目與風險

1. **未做真實瀏覽器驗收**：本次授權不操作正式服務與正式瀏覽器，因此修正僅以純邏輯測試與 UI 隔離測試（stub DOM／localStorage）驗證。真實頁面上的「智慧換角」流程仍待使用者在正式介面實測。
2. **`smart_swap_core.js`／`tag_semantics.js` 仍是 untracked**：所有本輪修改都沒有 Git 保護，誤刪即永久遺失。
3. **P1 是行為變更**：修正前，帶有個人觸發詞的 LoRA 在換角時會把觸發詞自動寫進 `sel`；修正後不會。若使用者過去依賴這個副作用，套用後的標籤清單會比過去少掉那些觸發詞（觸發詞仍會由 LoRA 機制單獨注入提示詞，實際提示詞幾乎不變）。這是刻意收緊，屬預期行為。
4. **畫面文案已改**：舊的「會一起帶上的外觀特徵：…」不再出現，改為說明觸發詞只在互斥時才會被詢問。若有使用者教學或截圖提到舊文案，需要一併更新。
5. **語意層的覆蓋率有限**：目前只有 `eye_color` 與 `hair_color` 兩個 slot。觸發詞若落在其他屬性（例如髮長、服裝），依設計仍不做互斥判定、不自動新增——行為正確，但使用者不會看到「可以換」的提示。
6. **未涵蓋 S3／S4**：依授權範圍，本輪不擴大到下一階段。

---

## 9. 重現與驗收方式

```powershell
cd C:\ComfyUI\simple_ui
node devtools\tag_semantics_test.mjs      # 23
node devtools\smart_swap_core_test.mjs     # 47
node devtools\smart_swap_ui_test.mjs       # 71
node devtools\tags_selection_api_test.mjs
node devtools\category_apply_test.mjs
node devtools\category_apply_compat_test.mjs
node devtools\prompt_core_test.mjs
node devtools\lora_core_test.mjs
node devtools\prompt_integration_contract_test.mjs
node --check app.js smart_swap_core.js tag_semantics.js
git diff --check
codegraph sync ; codegraph status
```

審查案例的直接驗證（測試 39 與 40 已固化此情境）：

- 來源 `smile` ＋ 個人觸發詞 `purple eyes` → 預覽與套用結果都不含 `purple eyes`，`smile` 保留。
- 來源 `blue eyes` ＋ 個人觸發詞 `purple eyes` → 預覽出現「`blue eyes` → `purple eyes`」的可勾選替換候選（預設未勾選）；勾選後才移除 `blue eyes`、加入 `purple eyes`；取消後保留 `blue eyes`。
