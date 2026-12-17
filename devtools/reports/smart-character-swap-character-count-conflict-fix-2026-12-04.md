# Smart Swap P1：角色數量矛盾標記修正報告

- 日期：2026-12-04
- 專案：`C:\ComfyUI\simple_ui`（Sid-simple-ui）
- 對象：Smart Character Swap 的角色數量推估錯誤（`1girl` + `1boy` 被判為單一角色）
- 授權範圍：僅角色數量判斷與相關回歸測試、本報告。未執行任何 Git 寫入，未操作正式服務或正式資料。

---

## 1. 任務目標與修改範圍

### 目標

修正 Smart Swap 的角色數量推估：來源標籤同時包含 `1boy` 與 `1girl` 時，舊邏輯仍回傳 `single`，導致 Smart Swap 自動判定為單一角色、錯誤放行套用。修正後這類互相矛盾的人數線索必須判為 `unknown`（不確定），由使用者明確回答後才能繼續。

### 修改範圍

| 檔案 | 動作 |
|---|---|
| `app.js` | 修改 `swEstimateCharacterCount()` 的人數判斷規則 |
| `devtools/smart_swap_ui_test.mjs` | 新增 6 項回歸測試（72／72b／73／74／75／76） |
| `devtools/reports/smart-character-swap-character-count-conflict-fix-2026-12-04.md` | 新增本報告 |

**明確未觸碰**：`tag_semantics.js`、`smart_swap_core.js`、`tags.js`、`tag_categories.js`、`prompt_core.js`、`server.py`、`index.html`、`app.css`、任何 `sel` 持久化格式、一般 Prompt Composer 的行為。

---

## 2. 開始前環境確認

| 項目 | 值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui`（本專案唯一 git 庫） |
| Branch | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| 與遠端 | `## main...origin/main [ahead 4]` |
| CodeGraph | 74 files / 2,743 nodes / 11,889 edges / 15.54 MB，`[OK] Index is up to date` |

開始前 tracked 修改（全部保留，未還原、未覆蓋）：`AGENTS.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`、`tags.js`。
untracked 檔案（`smart_swap_core.js`、`tag_semantics.js`、三支 swap／semantics 測試、各既有報告等）全部保留，未清理。

`devtools/LESSONS.md`：**不存在**（依指示只記錄，不自行建立）。

---

## 3. 測試基準（修改前）

ChatGPT 於本次任務開始前獨立執行 `node devtools/smart_swap_ui_test.mjs`，結果為 **71 / 71 PASS**。本次動工前再次於本機確認亦為 71 / 71 PASS，基準一致。

---

## 4. 原始錯誤根因

### 4.1 問題程式碼

`app.js` 的 `swEstimateCharacterCount()` 原本把「單人標記」合成一份清單，只要命中任何一個就回傳 `single`：

```js
const SW_SINGLE_COUNT_TAGS = ["1girl", "1boy", "1other", "solo", "solo_focus"];
function swEstimateCharacterCount(sel) {
  const list = (Array.isArray(sel) ? sel : []).map(e => String(e && e.t || "").toLowerCase().trim());
  if (!list.length) return "unknown";
  for (const t of list) if (SW_MULTI_COUNT_TAGS.indexOf(t) >= 0) return "multi";
  for (const t of list) if (SW_SINGLE_COUNT_TAGS.indexOf(t) >= 0) return "single";   // ← 缺陷
  return "unknown";
}
```

### 4.2 缺陷性質

該迴圈只問「有沒有任何一個單人標記」，**從未問「這些單人標記彼此是否自相矛盾」**。因此 `1girl` 與 `1boy` 同時出現時，先命中 `1girl` 就直接回傳 `single`，另一個 `1boy` 被完全忽略。

用修改前的原始邏輯（逐字重現）實測確認缺陷存在：

```
舊邏輯 1girl+1boy    => single     ← 錯誤
舊邏輯 1girl+1other  => single     ← 錯誤
舊邏輯 1girl         => single     ← 正確
```

### 4.3 為什麼這會「錯誤放行」

呼叫鏈（CodeGraph 確認）：

```
swPlan (app.js:3506)
  ↓ calls
swEffectiveInput (app.js:3411)
  ↓ calls
swEffectiveCharacterCount (app.js:3402)
  ↓ calls
swEstimateCharacterCount (app.js:3394)
```

`swEffectiveCharacterCount()` 的行為是：

```js
function swEffectiveCharacterCount(sel) {
  if (SW.countDenied) return 2;
  const est = swEstimateCharacterCount(sel);
  if (est === "multi") return 2;
  if (est === "single") return 1;      // ← 缺陷在此傳導
  if (SW.countConfirmed) return 1;
  return "unknown";
}
```

因此 `1girl` + `1boy` 的來源會得到 `characterCount = 1`，`planner` 的安全閘門 `if (src.characterCount !== 1) blockReasons.push("角色數量不是一位…")` 就不會被觸發，`autoApplicable` 為 `true`，Smart Swap 會把這張**可能其實是兩位角色**的圖當成單一角色處理並允許套用。

後果：換角套用後，來源裡的另一位角色（`1boy` 或 `1girl` 那一類）會被角色名替換邏輯當成「單一角色的標籤」處理，等於在未知角色數的情況下改寫了別人的圖。

---

## 5. 修正後判斷規則

修正只動 `swEstimateCharacterCount()` 一個函式，**沒有動 `swEffectiveCharacterCount()` 與 planner 的安全閘門**。

### 5.1 標記分成兩類

| 集合 | 成員 | 語意 |
|---|---|---|
| `SW_MULTI_COUNT_TAGS` | `2girls`、`2boys`、`3girls`、`3boys`、`4girls`、`4boys`、`5girls`、`5boys`、`2others`、`3others`、`multiple girls`、`multiple boys`、`group`、`couple`、`twins`、`everyone` | 明確多人 |
| `SW_SINGLE_CATEGORY_TAGS` | `1girl`、`1boy`、`1other` | 單人**且指定角色類別** |
| `SW_GENERIC_SINGLE_TAGS` | `solo`、`solo_focus` | 單人但**不指定角色類別** |

### 5.2 判斷順序

1. **多人優先**：來源出現任何 `SW_MULTI_COUNT_TAGS` → 一律 `multi`，不再看其他線索（保留原有優先級）。
2. **類別矛盾**：收集出現過的 `SW_SINGLE_CATEGORY_TAGS`；若出現**兩種以上**（例如 `1girl` + `1boy`、`1girl` + `1other`、`1boy` + `1other`）→ `unknown`。標籤互相矛盾，既不能認定只有一位，也**不得自行猜測性別或推導特殊角色情境**，一律交由使用者回答。
3. **單一類別**：只出現一種 `SW_SINGLE_CATEGORY_TAGS`（含同一個標籤重複出現）→ `single`。
4. **通用單人**：沒有任何類別標記，但有 `solo`／`solo_focus` → `single`。通用標記不指定角色類別，因此**不與**性別類別標記互相構成衝突。
5. **證據不足**：以上皆不成立（含沒有任何人數標記）→ `unknown`。

### 5.3 安全閘門維持不變

`swEffectiveCharacterCount()` 與 `planner` 一行未改，既有安全行為完整保留：

| 情況 | 有效角色數量 | 結果 |
|---|---|---|
| `multi` | `2` | 阻擋套用 |
| `single` | `1` | 依原流程繼續 |
| `unknown`（未回答） | `"unknown"` | 阻擋，畫面改問使用者 |
| 使用者回答「不，不只一位」 | `2` | 阻擋套用 |
| 使用者回答「是，只有一位」 | `1` | 依原流程繼續 |

本次修正只讓**更多**情況落到 `unknown`（要求使用者回答），沒有任何一條路徑變得更容易放行——安全門檻只會更嚴、不會更鬆。

---

## 6. 新增測試案例及結果

全部新增於 `devtools/smart_swap_ui_test.mjs`。

### 6.1 推估規則表（測試 72、72b）

直接呼叫 `f.api.swEstimateCharacterCount()`，涵蓋任務書指定的 14 個情境：

| 測試輸入 | 預期 | 結果 |
|---|---|---|
| `1girl` | single | PASS |
| `1boy` | single | PASS |
| `1other` | single | PASS |
| `solo` | single | PASS |
| `solo_focus` | single | PASS |
| `1girl` + `solo` | single | PASS |
| `1boy` + `solo_focus` | single | PASS |
| `1girl` + `1boy` | unknown | PASS |
| `1girl` + `1other` | unknown | PASS |
| `1boy` + `1other` | unknown | PASS |
| `2girls` | multi | PASS |
| `2boys` | multi | PASS |
| `1girl` + `2girls` | multi | PASS |
| 沒有明確人數標記 | unknown | PASS |

補充的必要邊界（測試 72b，未擴張成新的角色分類系統，只是把既有規則的交界處釘死）：

| 測試輸入 | 預期 | 結果 |
|---|---|---|
| `1girl` + `1girl` | single | PASS |
| `solo` + `solo_focus` | single | PASS |
| `1girl` + `solo` + `solo_focus` | single | PASS |
| `1girl` + `1boy` + `solo` | unknown | PASS |
| `2girls` + `1girl` | multi | PASS |
| `2boys` + `1girl` + `1boy` | multi | PASS |
| `1girl` + `2boys` | multi | PASS |

### 6.2 實際 UI 閘門（測試 73、74、75、76）

使用來源標籤 `1boy` + `1girl` + `black hair` + `school uniform` 的歷史項目，走真實 DOM 流程（選 LoRA → 勾確認 → 回答角色數量 → 產生預覽）：

| 編號 | 驗證內容 | 結果 |
|---|---|---|
| 73 | `1boy` + `1girl` 判為 `unknown`；未回答時 `autoApplicable === false`；阻擋理由含「角色數量不是一位」；畫面用白話提問；套用鈕停用；`swApply()` 後 `replaceSelection`／`storageWrites`／`loraSave` 皆為 0（不得產生任何正式資料寫入） | PASS |
| 74 | 使用者回答「不，不只一位」→ `autoApplicable === false`、`characterCount === 2`、畫面說明「你說這張圖不只一位角色」、套用鈕停用、無任何正式寫入 | PASS |
| 75 | 使用者回答「是，只有一位」→ `autoApplicable === true`、`characterCount === 1`、畫面顯示「你已確認：這張圖只有一位主要角色。」 | PASS |
| 76 | 明確多人標記（`2girls`）仍然阻擋、`characterCount === 2`、畫面說明只支援單一角色、套用鈕停用（回歸保護：本次修正不得放寬多人判斷） | PASS |

---

## 7. 修改檔案清單

| 檔案 | 狀態 | 內容 |
|---|---|---|
| `app.js` | tracked（已修改） | `swEstimateCharacterCount()`：拆分 `SW_SINGLE_CATEGORY_TAGS` 與 `SW_GENERIC_SINGLE_TAGS`，類別矛盾時回傳 `unknown` |
| `devtools/smart_swap_ui_test.mjs` | untracked（已修改） | 新增測試 72／72b／73／74／75／76 |
| `devtools/reports/smart-character-swap-character-count-conflict-fix-2026-12-04.md` | 新增（本報告） | — |

未修改 `tag_semantics.js`、`smart_swap_core.js`，因此**不需要停止回報依賴衝突**：角色數量判斷完全在前端 `app.js` 內完成，`planner` 端只消費既有的 `characterCount` 欄位（值為 `1`／`2`／`"unknown"`），契約未變。

依授權範圍（預期只改兩個檔案加本報告），**未**更新 `devtools/reports/README.md` 的報告索引鏈。若要納入索引，需另行授權。

---

## 8. 所有測試結果

| 測試 | 修改前 | 修改後 |
|---|---|---|
| `devtools/smart_swap_ui_test.mjs` | 71 / 71 | **77 / 77**（既有 71 項全數維持通過，新增 6 項） |
| `devtools/smart_swap_core_test.mjs` | 47 / 47 | **47 / 47** |

其他驗收命令：

- `node --check app.js` → exit 0
- `node --check devtools/smart_swap_ui_test.mjs` → exit 0
- `git diff --check` → exit 0（僅有工作區既存檔案的 LF/CRLF 提示，非本任務引入）
- `codegraph sync` → 74 files / 2,744 nodes / 11,929 edges / 15.63 MB，`[OK] Index is up to date`

本次沒有任何測試失敗；沒有刪除或弱化任何既有測試來取得綠燈。

---

## 9. 未執行項目及原因

| 項目 | 原因 |
|---|---|
| 真實瀏覽器驗收（`browse` / Playwright 開正式頁面） | 授權明確禁止操作正式服務與正式 localStorage；本次驗證限於隔離測試（stub DOM／localStorage） |
| 實際套用 Smart Swap 到正式標籤選取 | 授權禁止執行正式套用 |
| 生圖 / GPU 測試 | 授權禁止 |
| 停止、重啟或修改正式服務 | 授權禁止 |
| 修改正式 localStorage、歷史圖片或資料庫 | 授權禁止 |
| `smart_swap_core_test.mjs` 以外的其他回歸套件（tags_selection／category_apply／prompt_core／lora_core 等） | 本次只動 `app.js` 的角色數量推估，與標籤選取、分類套用、Prompt 組裝、LoRA 設定無關；驗收命令僅指定 UI 與 core 兩支 |
| 更新 `devtools/reports/README.md` 報告索引 | 授權預期只改兩個檔案加本報告 |

---

## 10. 正式服務是否受影響

**否。**

- 沒有啟動、停止或重啟任何服務；沒有連線 7860／8188；沒有寫入任何 `localStorage` key。
- 變更只發生在 `app.js` 的 `swEstimateCharacterCount()` 純函式：同一份輸入現在可能回傳 `unknown` 而非 `single`。這是「更保守」的方向——原本會自動放行的案例，現在改成提問使用者。
- 正式介面的行為差異：當來源標籤同時出現兩種以上角色類別標記（`1girl`+`1boy`、`1girl`+`1other`、`1boy`+`1other`）時，Smart Swap 會改顯示「看不出這張圖有幾位角色。**這張圖只有一位主要角色嗎？**」並停用套用鈕，等使用者回答；其他所有情境的行為與修正前完全相同。
- 一般 Prompt Composer 的提示詞組裝、標籤選取、LoRA 觸發詞處理完全未受影響（本次未觸碰 `prompt_core.js`／`tags.js`）。

---

## 11. Git 最終狀態

- Branch：`main`，HEAD `17ab0d04a41c98cf58400dafa88c6ad852350798`，`## main...origin/main [ahead 4]`（與開始前相同）。
- **未執行任何 Git 寫入**：沒有 stage、commit、push、reset、restore、stash、checkout、clean。
- tracked 修改（與開始前同一組，未還原、未覆蓋）：`AGENTS.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`、`tags.js`。其中本任務只異動 `app.js`。
- untracked：與開始前同一組，另新增本報告。`devtools/smart_swap_ui_test.mjs` 仍是 untracked（既有狀態），本次只在其上加測試，未刪除任何既有測試。
- 未清理任何既有 untracked 檔案。

---

## 12. 尚存風險

1. **`1girl` + `1boy` 在 Danbooru 慣例中也可能只是標註不一致**（例如同一角色被兩種性別標籤描述）。本次一律判為 `unknown` 並提問，是刻意保守：寧可多問一次，也不要在角色數量不明的情況下改寫別人的圖。使用者回答「只有一位」即可照常進行。
2. **未建立新的角色分類系統**：`1other`、`solo_focus` 等標記仍只是字串比對，未查 Danbooru 詞表驗證別名（例如是否存在其他寫法的單人標記）。本次範圍限定在修正既有判斷，不擴張。
3. **`solo_focus` 等標記的語意**：`solo_focus` 強調主體構圖而非人數，與 `1girl` 同時出現時判定為 `single` 屬沿用既有行為，未重新評估。
4. **planner 端的 `characterCount` 契約未變**：`smart_swap_core.js` 的 `validateSource()` 仍把 `characterCount !== 1` 同時視為「角色數量不是一位」與「欄位格式錯誤」。當角色數量為 `unknown` 時會同時產生兩條阻擋理由（其中一條的字面是格式錯誤），屬既有行為，本次未修改 `smart_swap_core.js`，故維持原樣。畫面上該條會被轉為白話說明，不會露出內部術語（既有測試 57 已鎖定）。
5. **未做真實瀏覽器驗收**：正式頁面的提問流程仍待使用者實測確認。
6. **工作區累積未提交**：整份工作區仍有大量 tracked 修改與 untracked 檔案（含 `smart_swap_core.js`、`tag_semantics.js` 與三支新測試），全部不在 Git 保護之下。本次未擅自處理納管與否。

---

## 13. 重現與驗收命令

```powershell
cd C:\ComfyUI\simple_ui
node devtools\smart_swap_ui_test.mjs      # 77
node devtools\smart_swap_core_test.mjs     # 47
node --check app.js
node --check devtools\smart_swap_ui_test.mjs
git diff --check
codegraph sync ; codegraph status
```

審查案例的直接驗證（測試 72／73 已固化）：

- 來源 `1boy` + `1girl` → 推估為 `unknown`（修正前為 `single`）；未回答角色數量時不得產生可套用預覽，套用鈕停用，且不會有任何正式資料寫入。
- 使用者回答「不，不只一位」→ 阻擋套用並說明原因。
- 使用者回答「是，只有一位」→ 依原流程產生可套用預覽。
- 來源 `2girls` → 仍為 `multi`、仍阻擋（本次修正未放寬多人判斷）。
