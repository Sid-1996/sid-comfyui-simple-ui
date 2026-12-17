# 歷史 Prompt `sel`／`prompt_model` 相容性唯讀調查報告

- 日期：2026-11-28（Asia/Taipei）
- 性質：唯讀調查 + 隔離測試；**未實作正式修正**，未修改正式 DB、程式、測試、設定、圖片或服務。
- 動機：T1/T2 真實驗收時，兩張指定歷史圖的燈箱「分類替換」按鈕停用，提示「這筆舊紀錄缺少標籤資料」。

## 1. 目標與範圍

找出讓既有歷史圖片安全使用 Model B 分類套用的最小可行方案，同時：

- 不修改正式歷史資料。
- 不猜測使用者標籤並冒充原始資料。
- 不破壞原始紀錄可追溯性。

授權僅含：唯讀 Repo／程式／測試／正式 SQLite、統計與抽樣、隔離測試、建立本報告。
禁止項目（皆遵守）：修改正式 DB／使用者資料／程式／測試／設定／模型／圖片；啟停服務；GPU、生圖、WD14；API 繞過 UI 執行正式操作；Git 寫入；覆蓋或刪除既有報告。
正式 DB 一律以 SQLite URI `mode=ro` 開啟（見 §5）。

## 2. Repo、Branch、HEAD、Remote、Git 狀態

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main`） |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| staged | 無 |
| modified | `AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`devtools/test_ui_panel_reporting.py`、`index.html`、`server.py`、`ui_panel.pyw` |
| untracked | `history_db.py`、`devtools/history_*_test.py`、`devtools/reports/` 下多份既有報告、兩個 A/B 原始資料目錄等 |

所有既有修改與未追蹤檔案均保留；本次未增減任何 Git 條目（本報告除外，為新增 untracked）。
`devtools/LESSONS.md`：**不存在**（讀取回 `File not found`）。

## 3. CodeGraph 狀態

`codegraph status`（`projectPath: C:\ComfyUI\simple_ui`）：51 files / 1,941 nodes / 8,324 edges，
但顯示 **Pending Changes: Modified 3 files**（先前任務對 `server.py`、`ui_panel.pyw`、`devtools/test_ui_panel_reporting.py` 的修改尚未同步）。
依授權未執行 `codegraph sync`。因此 CodeGraph 呼叫關係僅作導覽，所有結論另以 Grep/Read 的現行原始碼與實際DB／測試佐證。

必讀完成：`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`、
`history_db.py`、`server.py`、`app.js`、`tag_categories.js`、`devtools/category_apply_test.mjs`、
`devtools/category_apply_ui_test.mjs`（既有測試）、`devtools/reports/local-creative-workflow-scripts.md`。

## 4. 關鍵程式碼位置及呼叫關係

### 4.1 前端寫入 `sel`

- `app.js:387–415 snapshotNow()`：生成前一次取 `window.Tags.snapshot()`（ `{t,w}[]` ）、`pos`、`neg`、LoRA 與設定，組成 `promptModel`。
- `app.js:1414 ingestHistory()`：payload 送 `sel: snap.sel`、`prompt_model: snap.promptModel`。
- `prompt_core.js:46 derivePromptModel()`：由 `s.sel` 轉成 `entry("tag","user","tag-db",...)`，另把 `extra` 轉成 `freetext`、LoRA triggers 轉成 `lora-trigger`、品質詞轉成 `quality`。**這是單向：由 sel → prompt_model，沒有反向解析函式。**

### 4.2 後端寫入

- `history_db.py:762–789 _payload_values()`：`sel` 為 list 才寫 `sel_json` 並設 `sel_present=1`；`prompt_model` 為 dict 才寫 `prompt_model_json`。
- `history_db.py:823–890 ingest()`：生成完成寫入；可信 source 為 `ui_ingest`。
- `history_db.py:716–757 _fill_generation()`：只補 presence=0／NULL 欄位，從不覆寫可信資料；PNG graph 解析結果寫入時 `sel_json` 缺席 → `sel_present=0`。
- `history_db.py:693–713 parse_png_metadata()` → `608–690 parse_prompt_graph()`：從 KSampler 的 positive/negative `CLIPTextEncode.text` 取出**扁平字串**，另取 ckpt／尺寸／seed／steps／cfg／sampler／scheduler 與沿 model 鏈的 LoRA 順序；**不產生 `sel`、不產生 `prompt_model`**。
- `history_db.py:1349–1424 migrate_legacy()`：由舊 `ui.gallery` item 的 `sel` 欄位寫入（若舊資料有）；缺欄位保留 `*_present=0`，不補空值冒充完整。

### 4.3 API 輸出

- `history_db.py:965–992 _row_item()`：`sel = _decode(sel_json, None)`，`extra = extra_raw`，`sel_present` 一併輸出；**完全沒有輸出 `prompt_model`**（欄位不存在於 API 回應）。
- `history_db.py:995–1034 list_images()`：JOIN generation 後交給 `_row_item()`。

### 4.4 前端讀取與守衛

- `app.js:1837–1842 hasPositiveSnapshot(item)`：要求 `sel` 為陣列且每項有字串 `t`，且 `extra` 為字串。**不看 `prompt_model`。**
- `app.js:1626–1632`：
  - `lbPrompt` / `lbRestore` 的 disabled 取決於 `hasPositiveSnapshot`（需 sel + extra）。
  - `lbApply.disabled = !Array.isArray(it.sel)` — 分類替換**只檢查 sel 是否為陣列**。
- `app.js:2085–2102 caOpen(it)`：再次檢查 `Array.isArray(it.sel)`，否則 toast「缺少完整標籤資料」。
- `app.js:1844–2054 CATEGORY_APPLY_PLANNER`（純資料層）：
  - `caInfo(entry)` 用 `window.TagCategories.has/of` 分類；未知詞 `cat="unknown"`。
  - `caBuildCandidates(historySel, currentSel, cats, opts)`：候選來自 `it.sel` 與 `window.Tags.snapshot()`；角色模式另有 `cross-clothing` / `cross-body` / `cross-expression` 分層。
  - `caPlanApply(historySel, currentSel, checkedIds, candidates)`：**只使用上述四個參數，沒有 prompt_model、negative、lora、settings**。
  - `caExtraResult()` 只用 current/history extra 字串；null 轉空字串。
- `app.js:2246–2263 caCommit()`：只呼叫一次 `Tags.restore(plan.nextSel)`，選擇性寫 `#pos` 與 `ui.extra`；**不碰 Negative、LoRA、生成設定**（既有測試 15 亦驗證）。

### 4.5 分類表

`tag_categories.js`：`MAP` 為「英文標籤 → 單一分類 ID」；`norm()` 轉小寫、`_`／空白轉單一空格；`of()` 找不到回 `other`，`has()` 精確判斷是否存在。`caInfo()` 以 `has=false → cat="unknown"` 保留未知詞，不偽造分類。

## 5. 正式 DB 唯讀統計

DB：`C:\Users\user\AppData\Local\SidSimpleUI\history.sqlite3`（由 `server.py:89–120 _user_data_dir()` 推出）。
以 `sqlite3.connect(Path.as_uri() + "?mode=ro", uri=True)` 及 Node `new DatabaseSync(path, {readOnly:true})` 開啟；**從未以可寫模式開啟**。

| 統計 | 結果 |
|---|---|
| images / generation | 182 / 182 |
| `sel_present=0` / `=1` | 176 / 6 |
| `sel_json` NULL | 176 |
| `sel_json` 有效 JSON list | 6（無無效值） |
| `prompt_model_json` non-null | **0**（6 筆完整紀錄也全為 NULL） |
| `raw_graph_json` non-null | 176 |
| `meta_source` | `png_prompt_graph` 176；`ui_ingest` 6 |
| 交叉 | 176 筆 sel 缺失且 pm 缺失；6 筆 sel 完整且 pm 缺失；無「sel 缺失但 pm 存在」 |
| 可驗收完整紀錄 | **6 筆**（`ui_e075809f..._00001_/_00002_`、`ui_cb1197fc..._00001_`、`ui_484164eb..._00001_/_00002_`、`ui_9894797f..._00001_`）；API 回傳 `sel` 為 40 筆陣列、`extra` 為字串 |
| T1 來源 `stage-loading_00001_.png` | `png_prompt_graph`、`sel_present=0`、`prompt_present=1`、`extra_present=0`、`neg_present=1`、`pm=null`、有 raw graph |
| T2 來源 `ui_5bab4312-..._00001_.png` | 同上，缺失模式與整體一致 |

其他觀察：

- 最新 8 筆皆為 `png_prompt_graph`、`sel_present=0`，說明這是既有批量索引造成的普遍狀態，不是兩張圖的個別意外。
- 沒有其他 metadata source 帶有 `sel`；唯一有 `sel` 的來源是 `ui_ingest`（6 筆）與舊 localStorage 遷移（本 DB 無 `legacy_localstorage`）。
- 兩張 T1/T2 圖的 graph 結構：各 7 個 node、2 個 `CLIPTextEncode`（正／負）；正向字串無 `BREAK`、無 `(word:1.2)` 權重、無換行，只有 26／40 個逗號分隔 token。
- 另外，176 筆 graph 共 6,858 個正向 token：6,021 個可由 `tag_categories.has()` 分類，837 個無法（12.2%）；90 筆全部 token 可分類，86 筆至少含一個不可分類 token。
- 6 筆完整 sel 共 237 個 entry，237／237 皆可被分類表分類（100%）；代表**真實 sel 的分類是可依賴的，問題在於從扁平 prompt 反推 sel**。

報告不複製使用者 Prompt 內容，只記錄欄位狀態、檔名與統計。

## 6. `sel` 重建可行性

### 6.1 可確定重建（由 Graph 直接取得）

- 正向／負向 prompt 的**最終字串**、ckpt、尺寸、seed、steps、cfg、sampler、scheduler、LoRA 順序與權重（節點值）。
- 依逗號／換行切出的 token 文字與其出現順序。

### 6.2 可依規則推定（必須標記為推定）

- 用 `tag_categories.js` 對已知 token 給分類：`long_hair` 與 `long hair` 等價；`2b (nier:automata)` → `character`，`2b (nier:automata) (cosplay)` → `clothing`（同一表面詞的不同修飾會落到不同分類）。
- 以 `(word:1.2)` 解析權重（此邏輯目前只存在 `caPromptTokens()`，用於 extra 合併，不是 sel 重建）。
- 無法分類的 token 可以原樣保留為 `{t: 原文, w: 1}`，不丟字。

### 6.3 無法可靠判定

- **来源／種類**：graph 只有组裝後的字串，無法區分「使用者選的 tag」「`ui.extra` 自由文字」「LoRA trigger」「系統品質詞」。例：`hatsune miku`、`best quality` 都在分類表內，會被當成一般 tag；`derivePromptModel()` 的 `kind/owner/origin` 欄位在字串化後全部消失。
- **原始權重物件 `{t,w}`**：這兩張圖沒有加權 token，但一般情況 `(x:1.2)` 的括號也可能是標籤本身的一部分（如作品名括號），解析會與分類混淆。
- **原始順序與邊界**：組裝順序是「品質 → tags → 自由文字 → LoRA trigger」，但反推時无法還原哪些屬於哪一段（`BREAK` 不存在於這兩張圖，其他圖也不保證有）。
- **語意等價**：12.2% token 不在分類表；86/176 筆至少含一個未知 token，沒有可靠規則可把它们判成某分類。

結論：`sel` **不能「可靠重建為原始資料」**，只能做「有明確標記的規則推定」。把推定結果冒充 `sel_present=1` 會破壞可追溯性，不符合任務要求。

## 7. `prompt_model` 依賴性

- 前端：**沒有任何 `prompt_model` 讀取**。全檔僅兩處出現：`app.js:399`（寫入 snapshot）與 `app.js:1414`（放進 ingest payload）。
- API：`_row_item()` 不輸出 `prompt_model`，前端根本拿不到。
- 分類套用 planner 與 `caCommit()` 的參數／寫入範圍如 §4.4，完全不碰 `prompt_model`、Negative、LoRA、設定。
- 實證：本 DB 中 6 筆 `sel` 完整紀錄的 `prompt_model_json` 全為 NULL，API 仍回傳有效 `sel`，UI 的 `lbApply` 條件成立；隔離測試「sel 完整、pm 缺失」通過。
- 反向情境「sel 缺失、pm 存在」：目前 DB 沒有這種紀錄，但即使人為提供，`caOpen()` 的 `Array.isArray(it.sel)` 守衛仍會擋下（隔離測試通過）。
- 隱性依賴：分類套用仍依賴 (a) `window.TagCategories` 已載入；(b) `it.extra` 為字串才能使用「取代／合併補充描述」（null 時只能 keep，UI 有明確提示）；(c) 目前 Prompt 的 `window.Tags.snapshot()` — 目前為空陣列，因此即使歷史 sel 還原，角色替換也沒有「目前角色」可供加入。後者是目前 T1/T2 的另一個現實阻礙，與 `prompt_model` 無關。

**回答：`prompt_model` 不是分類套用的必要條件；`sel` 才是。**

## 8. 隔離測試案例與結果

全部在 `C:\Users\user\AppData\Local\Temp\opencode` 建立暫存腳本，執行後刪除；未新增或修改 Repo 測試檔，未碰正式 DB 寫入。

### 8.1 既有測試（原样執行）

`node devtools/category_apply_test.mjs` → **28 / 28 PASS**（含 Model B 方向、未選分類順序保留、角色通用特徵不誤刪、Extra 處理、LoRA／Negative 不受影響等）。

### 8.2 planner 隔離測試（8/8 PASS）

1. `sel` 完整、`prompt_model` 缺失 → 守衛與 planner 皆可用，結果 `[hatsune miku, classroom]`。PASS
2. `sel` 缺失、`prompt_model` 存在 → `applyGuard=false`，阻擋。PASS
3. 兩者皆缺失 → 阻擋。PASS
4. `long_hair` 與 `long hair` 分類等價。PASS
5. `2b (nier:automata)` 與其 `(cosplay)` 變體分到不同分類。PASS
6. 非 Tag 文字原樣保留且順序不變（Model B 未勾分類）。PASS
7. 多分類一次規劃：未選 clothing／pose／background 的內容與順序完全不變。PASS
8. 同一字串無法區分 LoRA trigger 與一般 tag，重建結果沒有 `owner`／`kind` 欄位。PASS

### 8.3 Graph 解析隔離測試（7/7 PASS，Python + `history_db.py`，合成資料）

完整 Graph 可解析；結果只有 flat prompt、沒有 sel 結構；缺 KSampler 的 partial graph 解析失敗；空白文字解析成功但無內容；`(b:1.2)`／`BREAK`／LoRA 鏈仍只有原字串；有 prompt chunk 的 PNG 解析為 `png_prompt_graph`；無 prompt chunk 回 `unparsed`。

## 9. 方案比較

| 方案 | 資料安全 | 可追溯性 | 分類準確性 | 前端相容 | 影響現有資料 | 複雜度 | 測試需求 | 副作用 |
|---|---|---|---|---|---|---|---|---|
| 1. 只改 API 輸出層提供相容資料 | 高（DB 不改） | 需新增來源欄位才保住 | 僅規則推定 | 需小改 frontend 讀 marker | 無 | 低～中 | API + UI gate + 既有 28 項 | 若未標記會把推定當原始 |
| 2. 讀取時由 Graph 動態重建可確定分類 | 高 | 高（可標 `reconstructed_from`） | 已知 token 可用、12.2% 未知 | 同方案 1 | 無 | 中 | Graph 解析 + 分類 + 未知保留 | 無法區分 tag/free text/LoRA trigger |
| 3. 明確標記重建資料與原始分離 | 高 | **最高** | 同上，但不冒充 | 前端需顯示 badge／tooltip | 無 | 中 | marker 契約測試 | UI 文案增加 |
| 4. 保留缺失狀態、提供有限功能 | 最高 | 最高 | 不推定 | 前端幾乎不用改 | 無 | 低 | 守衛測試即可 | 大多數舊圖仍不能用，T1/T2 持續阻塞 |
| 5. 未來新增資料確保完整保存 sel | 高 | 高 | 高 | 無 | 無 | 低 | ingest 契約測試 | 不解決既有 176 筆 |

不建議：批次修復正式 DB、回填 `sel_json`、或把推定結果寫成 `sel_present=1` — 會破壞原始紀錄且超出授權。

## 10. 推薦方案及理由

推薦 **方案 1 + 3 的組合（API 讀取時重建 + 明確來源標記），先經產品決策再實作**：

- 完全不寫正式 DB；原始 `sel_json`／`sel_present`／`raw_graph_json` 保持原樣。
- API 在回傳歷史 item 時，若 `sel` 缺失但 `raw_graph_json` 可解析，額外回傳「推定用」`sel` 陣列，並同時給 `sel_source: "reconstructed"`、`reconstructed_from: "png_prompt_graph"`；原始紀錄給 `sel_source: "original"`。
- 未知 token 原樣保留 `{t: 原文, w: 1}`，不硬套分類。
- UI 沿用 `Array.isArray(it.sel)` 讓 `lbApply` 可用，但對 `reconstructed` 顯示警示；`lbPrompt`／`lbRestore` 仍依 `hasPositiveSnapshot` 保持停用（因為 extra 缺失且推定的 sel 不是原始狀態）。
- 回填／批次修正 DB 不在方案內。

理由：這是唯一同時满足「不修改正式資料」「不冒充原始資料」「讓既有圖能用 Model B」的最小路徑；複雜度集中在 API 與前端 marker，風險可控。

## 11. 未解決問題與風險

- 推定的 `sel` 無法區分 tag／自由文字／LoRA trigger／品質詞；使用者可能在預覽中看到被當成角色的品質詞或觸發詞。需靠警示與人工勾選把關。
- 837／6,858（12.2%）token 不在分類表；86／176 筆至少含一個。這些只能原樣保留，不能被當成可靠分類證據。
- 目前 Prompt 正向為空（`sel=[]`、`ui.extra=null`）；即使啟用分類替換，角色替換側仍沒有內容。這不是 `prompt_model` 問題，需使用者先確認目前 Prompt 是否為預期。
- 6 筆完整紀錄可作验收，但它們不是原指定的兩張圖；更換來源圖需使用者決定。
- CodeGraph 索引有 3 個 pending changes，查新符號時可能落後；本次已用原始碼與測試交叉驗證。
- 本報告為本機檔案，不進版控；未覆蓋任何既有報告。

## 12. 未執行的測試及原因

- 未執行任何正式 Rescan、生成、WD14、GPU 測試：授權禁止。
- 未在正式 DB 進行寫入或 schema 變更：授權禁止。
- 未修改正式程式／測試後再跑回歸：本次不 implements 修正。
- 未用 API 執行正式操作：僅做唯讀 GET 與 URI `mode=ro` 查詢，且已如實揭露。
- 未執行 `codegraph sync`：避免改動索引檔。

## 13. 正式服務是否受到影響

**沒有。** 未停止／重啟／修改 ComfyUI（PID 12708）、Simple UI（PID 16512）或桌面控制台（PID 14492）；未改 localStorage、設定、圖片、模型或正式 DB。唯讀查詢與隔離測試使用的暫存檔皆已刪除。

## 14. 需要 ChatGPT 特別審查的項目

1. 是否接受「推定 sel」進入 `caPlanApply()`（Model B 語意：歷史為基底、只換勾選分類、未勾保留順序）——特別是品質詞／LoRA trigger 被當成一般 tag 的風險。
2. `sel_source`／`reconstructed_from` 的 API 契約欄位命名與前端守衛（`lbApply` 可啟用、`lbPrompt`／`lbRestore` 保持停用）是否恰當。
3. 未知 token 是否應以 `{t: 原文, w: 1}` 原樣保留，還是應完全排除在候選之外。
4. 是否接受以 6 筆完整紀錄中的一張作為 T1/T2 替代验收來源，或需先請使用者提供新的指定圖片／目前 Prompt。
5. 「目前 Prompt 正向為空」是否應在启用分類替換前先要求使用者填寫，避免只移除不加入。
6. 是否有更安全做法能在不寫 DB、不猜標籤的前提下，讓原指定的兩張圖直接可用；若沒有，應維持缺失狀態。

## 15. 六個提問的直接回答

1. **`sel` 能否從 PNG Graph 可靠重建？** 不能可靠重建為「原始資料」。只能規則推定：已知 token 可分類、未知 token 原樣保留，但無法區分 tag／自由文字／LoRA trigger／品質詞與原始權重。
2. **`prompt_model` 是否為分類套用必要條件？** 不是。planner 與 commit 都不讀它，API 也不輸出它；6 筆完整 sel 且 pm 為 NULL 的紀錄可正常使用。
3. **有沒有不修改正式 DB 的補救方式？** 有：API 讀取時重建 + 明確來源標記（方案 1+3）。
4. **如何區分原始分類與重建分類？** 以 API 欄位 `sel_source`（`original`/`reconstructed`）、`reconstructed_from` 明確標記，UI 顯示警示，並保留原始 `sel_present`／`sel_json` 不動。
5. **目前有多少筆完整歷史資料可以验收？** 6 筆（全部 `prompt_model_json` 仍為 NULL）；共 237 個 sel entry 皆可被分類表分類。
6. **原定兩張 T1/T2 圖片是否有安全替代验收途徑？** 有條件地有：可改用 6 筆完整紀錄之一做「僅預覽」的 Model B 验收（不生成），或在使用者明確授權後以其為來源生成；但不得由調查者自行換圖。原兩張圖在目前資料狀態下沒有安全的直接验收途徑。

## 16. 最終結論

**B：只能部分相容，需要產品決策。**

理由：技術上可在不寫正式 DB 的前提下讓舊圖「有限度可用」（規則推定 + 明確標記），但 `sel` 無法可靠還原為原始資料，且存在品質詞／LoRA trigger 誤分類、12.2% 未知 token、目前 Prompt 正向為空等問題；是否接受這種部分相容、如何標記、以及是否更換 T1/T2 验收來源，都屬於產品決策，應由使用者／ChatGPT 確認後再進入設計與實作。
