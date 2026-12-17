# Smart Character Swap 原型 A — 純規則 Planner 實作報告

- 日期：2026-12-04（Asia/Taipei）
- 任務性質：Prototype A，純規則換角的 planner、plan 與白話 preview。
- 授權：使用者授權修改原型所需程式碼、執行相關測試、新增本報告；未授權正式服務操作、模型／使用者資料修改、任何 Git 寫入。
- 依據：`devtools/reports/smart-character-swap-rule-design.md`（原型 A 建議）。

## 1. 修改檔案與功能

| 檔案 | 狀態 | 功能 |
|---|---|---|
| `smart_swap_core.js` | 新增（405 行） | `window.SmartSwapCore`：純函式 `planCharacterSwap()`、`buildApplyView()`、`norm()`。不碰 DOM、localStorage、網路、模型、服務。 |
| `devtools/smart_swap_core_test.mjs` | 新增（267 行） | 16 項自動測試，涵蓋指令要求的 13 個情境，另加 2 項 fail-closed 拆分與 1 項純函式檢查。 |
| `devtools/reports/smart-character-swap-prototype-a.md` | 新增 | 本報告。 |

未修改 `app.js`、`index.html`、`app.css`、`server.py`、`tags.js`、`prompt_core.js`、`tag_categories.js`、`lora_migration.js`、任何既有報告或使用者資料。原型模組尚未掛進 UI（見 §5）。

## 2. 實際採用的規則與資料契約

### 2.1 輸入

```js
SmartSwapCore.planCharacterSwap({
  source: {
    sel: [{ t: "black hair", w: 1 }, ...],   // 來源 Positive 標籤（原順序）
    posText: "補充描述原文",                   // #pos 自由文字
    negRaw: "lowres, bad anatomy",           // 只原樣回傳，不解析
    sourceType: "original" | "reconstructed" | "unavailable",
    complete: true,                          // 來源資料完整性
    characterCount: 1                        // 只接受嚴格等於 1
  },
  target: {
    name: "amora.safetensors", display: "Amora", enabled: false,
    identityAnchor: { confirmed: true, name: "Amora", traits: ["blonde hair", "purple eyes"] },
    authorGroups: [
      { source: "metadata", group: ["amora", "blonde hair"] },
      { source: "civitai-trainedWords", group: ["single hair bun, side ponytail", "school uniform"] }
    ],
    triggerWords: [...], personalTriggers: [...]   // 保留欄位，但不升格為身份錨點
  }
}, { TagCategories: window.TagCategories });
```

### 2.2 輸出

`plan` 為 frozen 物件：`items[]`（每項有 `action`、`side`、`t`、`key`、`cat`、`group`、`source`、`reason`、`from/to/candidate`）、`counts`、`nextSel`、`nextPosText`、`negativeRaw`、`negativeAction`、`targetLora`、`authorGroups`、`sideEffects`、`sourceLabel`、`inferred`、`autoApplicable`、`blockReasons[]`、`preview.{summary,lines,text}`。`buildApplyView()` 只是把 plan 投影成正向內容的純讀取視圖，不是提交流程。

### 2.3 規則摘要

- 動作只允許 `keep` / `add` / `replace` / `review` / `unknown`；所有 item 都附白話 `reason`。
- **`replace` 的三個必要條件**：來源詞與錨點詞落在同一個明確互斥 slot、`identityAnchor.confirmed === true`、整體 `autoApplicable === true`。互斥表只有 `hair_color`、`eye_color`、`hair_length`（long/short）三類；髮型相似（如 `single hair bun`）永不據此認定身份。
- 只有作者 trigger／metadata／Civitai trainedWords 而沒有使用者確認錨點時，所有外觀候選只列 `review`，不可 `replace`。
- `clothing`、`pose`、`expression`、`composition`、`background`、`style`、`adult` 一律 `keep`；跨分類候選（`cross-*`）也 `keep`。作者詞中的制服／裙子等服裝詞列 `review`，不加入 `nextSel`。
- 角色專名／可能角色名（`name-certain`、`name-possible`）才可能換掉；`character` 內的通用外觀詞（沿用 `app.js` 的 `CA_GENERIC_CHAR`／括號判斷式）不被整桶清除；未知分類與未知自由文字逐字保留。
- `characterCount !== 1`、來源缺欄／型別錯誤／不足、無可信錨點、或 `sourceType === "reconstructed"` → `autoApplicable: false`，且不產生任何 `replace`／`add`。WD14 來源標為 `reconstructed（WD14 推測／inferred）`，`historyWrite: "none"`。
- Negative 只以 `negativeRaw` 原樣回傳，`negativeAction: "untouched"`，沒有任何 item 指向它。
- 重複以 `norm()`（小寫、底線／空白互通）判定；先出現的原始顯示文字與順序保留。`#pos` 完全不解析。
- 未啟用目標 LoRA 時，preview 寫「確認套用時才會啟用」；`sideEffects` 全為 `none`，規劃過程不寫 `ui.loras`、不寫任何 localStorage、不碰歷史或生圖。
- 模組內沒有 `target_match`／`confidence`，沒有 `localStorage.` 存取（測試以原始碼比對確認）。

### 2.4 與既有模組的關係

- 分類只使用注入的既有 `window.TagCategories`（`has()`／`of()`），**沒有**建立第二套 TagCategories；未知詞以 `has === false` 判斷，不把 `of() === "other"` 當已知。
- `app.js` 的 `ca*` 函式未 export，故在純模組中移植同型角色分組判斷式（`CA_GENERIC_CHAR`、`CA_GENERIC_PARENS`、作品括號／cosplay 判斷）；**沒有**第二個 LoRA manager 或 Prompt composer，也未改 Prompt 組裝入口。
- 作者詞以 `authorGroups[]` 承載，`source` 與 `group`（含逗號整組字串）逐項原樣保留，不攤平成無來源字串清單。

## 3. 測試基準與事後結果

| 測試 | 修改前基準 | 修改後 |
|---|---|---|
| `node devtools/category_apply_test.mjs` | 28 / 28 PASS | 28 / 28 PASS |
| `node devtools/category_apply_compat_test.mjs` | 10 / 10 PASS | 10 / 10 PASS |
| `node devtools/prompt_core_test.mjs` | 6 / 6 PASS | 6 / 6 PASS |
| `node devtools/lora_core_test.mjs` | 37 / 37 PASS | 37 / 37 PASS |
| `node devtools/smart_swap_core_test.mjs` | 不存在 | 16 / 16 PASS |

語法檢查：`node --check smart_swap_core.js`、`node --check devtools/smart_swap_core_test.mjs` 均通過。`git diff --check` 無 whitespace error；只有既有 `devtools/README.md`、`devtools/reports/README.md`、`history_db.py` 的 LF→CRLF 提醒（本輪未修改這些檔案）。兩個新檔以 Python UTF-8 讀回：無尾端空白、以換行結尾。

新增測試對應情境：1 Amora／黑髮非目標；2a/2b 金髮錨點與作者 trigger 猜身份；3 Amora 近景；4 G1b 跑步全身；5 作者制服／裙子；6 `#pos` 逐字保留；7 WD14 reconstructed；8 多角色／unknown；9/9b 缺欄錯型別與缺少錨點；10 Negative 逐字不變；11 未啟用 LoRA 無副作用；12 重複標籤與順序；13 作者詞來源／群組邊界；14 純函式不修改輸入且可重現。

## 4. 未執行的測試及原因

- UI 實機驗收：未修改 `index.html`／`app.js`，原型未接 UI，故不宣稱任何 UI 實機結果。
- 生圖、GPU、WD14、Vision、Qwen 測試：本階段明確禁止，且原型不呼叫模型。
- 正式 7860／8188 服務連線與 localStorage 讀寫：本階段禁止，測試全在 vm 隔離環境。
- Git 寫入（stage／commit／push／reset／restore／stash／checkout／clean）：未授權，未執行。
- `codegraph sync`：起始 `codegraph status` 顯示索引 up to date（68 files、2,571 nodes、10,605 edges）；新增的兩個檔案未進索引，依指示不擅自 sync。本輪所有既有符號查询都以 CodeGraph 回讀的磁碟原始碼為準。

## 5. Git 起始與最終狀態

| 項目 | 起始 | 最終 |
|---|---|---|
| Repo | `C:\ComfyUI\simple_ui` | 同左 |
| Branch | `main` | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` | 同左 |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` | 同左 |
| 與遠端 | `main...origin/main [ahead 4]` | 同左 |
| Tracked 修改 | `app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py` | 全數保留，未動 |
| 未追蹤檔案 | 既有多份測試／報告與 `代辦項目.md` | 全數保留；另新增 3 個檔案（§1） |

沒有 stage、commit、push、reset、restore、stash、checkout 或 clean。正式 Simple UI、ComfyUI、WD14 Worker 完全未啟動、停止或重啟；**正式服務未受影響**。

## 6. 已知限制、風險與下一步

- 原型 A 只產出可審查 plan，不提供 UI 流程、不提交任何狀態；白話 preview 是必要的人工關卡。
- 身份只認 `identityAnchor.confirmed === true`；`personalTriggers` 即使由使用者設定，也不自動升格為身份錨點，避免把作者／觸發詞當角色特徵。
- 互斥配對僅三類 slot；其餘外觀衝突只列 `review`，不會自動替換。
- WD14 推定來源一律降級為 `review` 且禁止自動套用，正確但尚不能一鍵套用。
- 角色分組判斷式是從 `app.js` 同型移植；日後 `app.js` 的 `ca*` 規則若改，需同步更新本模組。
- 尚未接 Vision（原型 B），來源標籤若本身標錯，plan 只能反映來源，需靠 preview 人工覆核。
- 下一步（需另行授權）：原型 B 只讓 Qwen 提供可觀察特徵、維持 `target_match`／`confidence` 不參與決策；設計安全的 preview → commit 路徑（沿用 `Tags.addTags()` 與 `PromptComposer`，Negative 與生成設定不動）；以至少 5 張代表圖做人工覆核。

---

**一句話結論：** 原型 A 已交付可獨立測試的純規則 planner 與白話 preview，16 項測試與四組基準全綠，正式服務與 Git 狀態未受影響；尚不宣稱 UI 實機驗收。
