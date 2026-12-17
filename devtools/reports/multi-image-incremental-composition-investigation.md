# 跨圖片素材增量組合 — 唯讀調查與 UX 設計

日期：2026-12-03
性質：**唯讀調查與設計**（本任務未修改任何應用程式或測試程式；只新增本報告）

---

## 1. Repo、Branch、HEAD、Remote、Git 狀態

```
Repo   : C:\ComfyUI\simple_ui   （Sid-1996/sid-comfyui-simple-ui）
Branch : main
HEAD   : afbd60d84173fc72e70a49e06910f3d3d69748c2  "docs: modernize project and developer guides"
Remote : origin  https://github.com/Sid-1996/sid-comfyui-simple-ui.git (fetch/push)
Status : ## main...origin/main [ahead 3]
```

工作區在本次調查開始前即為未乾淨狀態（既有未提交修改，**與本次調查無關，全部原樣保留、未觸碰**）：

```
 M app.css
 M app.js
 M devtools/README.md
 M devtools/reports/README.md
 M history_db.py
?? （多個既有 devtools 測試／報告檔、`代辦項目.md` 等未追蹤檔）
```

本次調查**未**執行任何 Git 寫入（stage／commit／push／reset／restore／stash／checkout／clean）。

## 2. CodeGraph 狀態

`codegraph status`（於 `C:\ComfyUI\simple_ui`）：

```
Project: C:\ComfyUI\simple_ui
Files: 60   Nodes: 2,235   Edges: 9,276   DB: 11.87 MB (node:sqlite, WAL)
Pending Changes: Added 5 files, Modified 2 files
```

**Pending changes 未處理**：依任務指示不執行 `codegraph sync`／`index`，索引維持現狀。因此本次以 **CodeGraph 探索 + 直接讀取原始碼** 雙軌確認；引用行號皆以磁碟上的現行原始碼為準（CodeGraph 回傳的片段有跳段，已另行核對）。

## 3. 必讀文件與調查範圍

| 文件 | 狀態 |
|---|---|
| `C:\ComfyUI\AGENTS.md` | 已讀（工作區層級規範） |
| `C:\ComfyUI\simple_ui\AGENTS.md` | 已讀（公開版開發規範） |
| `devtools/LESSONS.md` | **不存在**（依指示只記錄，未自行建立） |
| `代辦項目.md` §2.2、§2.3 | 已讀（見 §3.1） |

### 3.1 §2.2／§2.3 原文重點

**§2.2 歷史 Prompt 重用與分類替換（Model B）**——必須保留的語意：

> 以歷史圖片 Prompt 為基底；使用者目前 Prompt 是替換來源；未勾選的歷史分類保留。未勾選不等於刪除。這不是 Model A，不可擅自改成以目前 Prompt 為基底。

**§2.3 跨圖片素材組合**（四項皆為待開發，本次調查對象）：

1. 待開發：從歷史圖片增量加入標籤／素材（A 圖角色、B 圖服裝、C 圖姿勢，逐次加入且保留既有內容）。
2. 待開發：多來源素材組合預覽（顯示來源圖片、來源分類與即將加入／重複／衝突的標籤，可取消個別項目）。
3. 待驗收：重複與衝突處理（相同標籤去重；互斥衝突交由使用者判斷）。
4. 待決策：跨圖組合是否要保存為可重用組合（先驗證單次增量加入）。

### 3.2 文件與程式碼的實際差異（記錄，不自行擴大任務）

- `simple_ui/AGENTS.md` §5.1 的「已確認的現行路由」表**完全沒有列 `/api/history*` 系列**，但 `server.py` 實際已有 13 條 history 路由（`server.py:2006-2117`）。該表是過時快照。
- `simple_ui/AGENTS.md` §8.2 的 localStorage 契約表列有 `ui.gallery` 等 key，但**未列** `ui.historyPending`、`ui.historyMigration`（程式碼實際使用中，見 `app.js` `hpLoad`／`historyBootstrap`）。本次設計不新增任何 localStorage key，故不影響此契約。

---

## 4. 調查範圍 A：歷史素材來源的實際欄位

### 4.1 資料流

```
PNG metadata / UI ingest / 舊 Gallery 遷移
   → generation 表（prompt / neg / extra_raw / sel_json / prompt_model_json + presence flags）
   → images 表（filename / root / width / height / status …）
   → history_db._row_item()  → API item
   → 前端燈箱／歷史庫卡片
```

### 4.2 API item 實際欄位（`history_db.py:1065-1101` `_row_item()`）

```python
image_id, url, filename, w, h, seed, at, indexed_at, status, meta_level, meta_source,
prompt, prompt_present, neg, neg_present,
extra, extra_present,          # extra = generation.extra_raw（補充描述原文）
sel, sel_present,              # sel = generation.sel_json（原始選取快照）
loras, loras_present,
ckpt, steps, cfg, sampler, favorite,
category_apply_source, category_apply_sel
```

### 4.3 關鍵結構與「完整性」的三個判定層

**(a) `sel` 結構**：`[{ t: "<英文標籤>", w: <權重> }, ...]`

- 權重正規化：`caWeight()`（`app.js:2149`）與 `positiveTagWeight()`（`app.js:2027`）一致 —— 非有限數或 ≤0 一律視為 1。
- 呈現格式：`Tags.buildPrompt()`（`tags.js:1008-1013`）以 `(tag:1.2)` 輸出非 1 權重。
- presence flag `sel_present` 是原始快照是否存在的唯一依據；`sel_present=0` 但 `sel_json` 有殘留內容代表資料不一致，**不可重建或啟用完整還原**（`history_db.py:1067-1069`）。

**(b) `hasPositiveSnapshot(item)`**（`app.js:2135-2140)）——「可做正向套用／整組還原」的門檻：

```js
item 有 sel 陣列 且 每筆是 {t: string} 且 item 有 extra 字串
```

**(c) `caHistoryData(item)`**（`app.js:2164-2174`）——分類套用的三態來源判定：

| source | 條件 | 意義 |
|---|---|---|
| `original` | `category_apply_source === "original"` 且 `sel` 是陣列 | 原始快照，可信 |
| `reconstructed` | `category_apply_source === "reconstructed"` 且有 `category_apply_sel` | 由 PNG prompt graph 切分推定，**不可信** |
| `unavailable` | 其餘 | 不可用 |

推定資料另有既有警語 `CA_RECON_WARNING`（`app.js:2162`）：「無法分辨原始標籤、自由文字、LoRA trigger 或品質詞。分類僅供參考；請逐項確認後再套用。」

### 4.4 重要發現：`prompt_model` **沒有**出現在 API item

- DB 有 `generation.prompt_model_json`（`history_db.py:158`），ingest 時以 `_presence(payload, "prompt_model", "dict")` 寫入並帶 presence flag（`history_db.py:825,834`）。
- 但 `_row_item()` **沒有輸出** `prompt_model`／`prompt_model_present`（`history_db.py:1065-1101`）。
- 前端寫入時有送出（`app.js:1655` `prompt_model: snap.promptModel`），但讀回時看不到。

**影響**：本功能在設計上**不能**用「有 prompt_model」判斷資料完整，只能用 `sel_present` / `extra_present` / `prompt_present` / `category_apply_source`。這是既有 API 的限制，不是本次要修的問題（記錄為風險與可選後續）。

### 4.5 完整資料 vs 不完整資料（對照）

| 資料來源 | `meta_source` | `sel_present` | `category_apply_source` | 可否作為素材來源 |
|---|---|---|---|---|
| UI 生成後 ingest | `ui_ingest` | 1 | `original` | ✅ 可，標籤完整 |
| 舊 PNG（prompt graph） | `png_prompt_graph` | 0 | `reconstructed` 或 `unavailable` | ⚠️ 只能用推定資料，需逐項確認 |
| 舊 Gallery 遷移 | `ui_ingest`／缺 | 視遷移內容 | `original` 或 `unavailable` | ⚠️ 視實際欄位 |
| 缺 prompt 的 PNG | `png_prompt_graph` | 0 | `unavailable` | ❌ 不可用 |

---

## 5. 調查範圍 B：現有標籤操作能力

### 5.1 `tags.js` 對外 API（增量 vs 整組）

| API | 位置 | 行為 | 本次可否使用 |
|---|---|---|---|
| `Tags.addTags(tags)` | `tags.js:1039-1052` | **增量加入**：不清空、不覆蓋；回傳實際加入數 | ✅ 這就是增量加入的正確入口 |
| `Tags.restore(sel)` | `tags.js:1030-1037` | **整組還原**：覆蓋 `state.sel` 並切到 `manual` 排序 | ❌ 禁止用於本功能 |
| `Tags.selected()` / `snapshot()` | `tags.js:1027-1028` | 讀目前選取 | ✅ |
| `Tags.matchTag(tag)` | `tags.js:1054-1060` | 反推標籤 → 標籤庫正名（含別名） | ✅ 判斷「已知標籤」 |
| `Tags.canonicalTag(raw)` | `tags.js:92` | 正規化標籤名 | ✅ |
| `Tags.tagZh(tag)` / `Tags.isAdult(tag)` | `tags.js:1062-1070` | 中文名 / 成人分類 | ✅ 顯示用 |
| `Tags.buildPrompt()` | `tags.js:1008-1013` | 標籤 + `#pos` 合成最終提示詞 | ✅ 預覽用 |
| `Tags.commit()`（內部） | `tags.js:607-618` | `auto` 模式會 `sortSel()` 重排整組；`manual` 模式只往尾端追加 | ⚠️ 見風險 |

### 5.2 `addTags` 的三個關鍵限制（實作證據）

```js
addTags(tags) {
  const list = Array.isArray(tags) ? tags : (tags ? [tags] : []);
  let added = 0;
  list.forEach(raw => {
    const t = String(raw || "").trim();
    if (!t || t.includes(",")) return;          // ① 含逗號直接丟棄
    if (state.sel.some(s => s.t === t)) return;  // ② 去重是「字面完全相同」
    state.sel.push({ t, w: 1 });                 // ③ 權重一律 1
    added++;
  });
  if (added) commit();
  return added;
}
```

- **①** 來源標籤若含逗號（例如自然語句）會被靜默丟棄 → 前端必須自己分流（這正是 WD14 的做法）。
- **②** 去重是**字面**比對，`long hair` 與 `long_hair` 視為不同 → 本功能必須在呼叫 `addTags` 前先用正規化鍵去重。
- **③** 權重一律 1 → 來源 sel 的權重不會帶入（見待決策 D2）。

### 5.3 既有「正規化鍵」定義（共三套，需統一）

| 函式 | 位置 | 規則 |
|---|---|---|
| `normKey(s)` | `app.js:4262-4264` | 小寫、trim、底線/空白互通 |
| `caNorm(s)` | `app.js:2146-2148` | 同上（分類套用） |
| `norm(s)`（tags.js 內部） | `tags.js:622` | 同上（標籤庫比對） |

→ 本功能沿用 `caNorm`／`normKey` 的規則即可，不新增第四套。

### 5.4 WD14 現有增量流程（**可直接沿用，不另造機制**）

```
rvSplitPicked(picked, selected, posText, resolve)   app.js:4313-4337
  ├─ 已知標籤（Tags.matchTag 命中）→ toBottom（底部標籤列）
  ├─ 未知詞                        → toExtra（補充描述 #pos）
  ├─ 已存在於目前選取或 #pos       → skipped / skippedTags
  └─ 同一批內重複的正規化標籤只處理一次
rvMergePrompt(promptText, picked, existing)          app.js:4286-4306
  └─ 增量合併補充描述，回傳 { text, added, skipped }，不碰 negative、不重寫原文字
rvBuildApplyPlan(...)                              app.js:4339-4343
rvUpdateApply()  → 即時預覽三區                     app.js:4359-4391
  ├─ 準備新增至標籤列 · N
  ├─ 準備新增至補充描述 · N
  └─ 已存在、將略過 · N
rvApply()                                          app.js:4708-4741
  ├─ window.Tags.addTags(split.toBottom)
  ├─ $("pos").value = split.extraText; localStorage["ui.extra"] = split.extraText
  └─ toast 回報（底部 N、補充描述 N、略過 N）
```

**結論**：WD14 的「反推 → 分流 → 預覽 → 增量加入」流程與本需求**同構**，只是來源從「WD14 反推結果」換成「歷史圖片的 sel」。因此本功能應**重用同一套 planner 概念與預覽版面**，只換來源與候選產生器。

### 5.5 分類資料（`tag_categories.js`）

```
window.TagCategories = Object.freeze({ categories: CATEGORIES, of(tag), has(tag), … })
                                                          tag_categories.js:10990-10999
```

- `of(tag)` → 分類名；`has(tag)` → 是否在分類表。
- `app.js` 的 `CA_CATS`（`app.js:2144-2145`）是前端使用的 10 類：`character / clothing / body / pose / expression / composition / background / style / adult / other`。
- `app.js:4255` `RV.catsReady` 已有「分類資料沒載入就安全退回 other」的防禦先例，可照抄。

---

## 6. 調查範圍 C：現有 UI 可整合位置

### 6.1 燈箱動作列（`index.html:278-286`）

```html
<button id="lbDownload">下載</button>
<button id="lbSeed">用同種子</button>
<button id="lbPrompt">套用正向提示詞</button>      → app.js:5056  reuseTextPrompt()   （整組覆蓋）
<button id="lbRestore">還原已保存的提示詞狀態</button> → app.js:5057  reusePrompt()       （整組還原）
<button id="lbApply">分類替換</button>                → app.js:5058  caOpen()             （Model B）
<button id="lbRemove">移出歷史</button>
<button id="lbDel">刪除</button>
…
<button id="lbReverse">用這張圖反推標籤</button>
```

→ **本功能的入口自然位置是燈箱再加一個 `#lbCompose`「加入素材…」**，與「分類替換（Model B）」並排但語意不同（見 §7.3）。

### 6.2 分類替換 modal（Model B）— 最接近的現成預覽 UI

`caOpen(it)`（`app.js:2421`）→ `openModal("按分類替換提示詞", …)` → `caRender()`（`app.js:2452+`）已具備：

- **快速替換鈕**（`CA_QUICK`，`app.js:2392-2401`）：只換角色／服裝／人物設計／姿勢／表情／構圖／背景／畫風。
- **分類多選**（10 類）+ 每類顯示「歷史 N / 現在 N」計數。
- **左右兩欄候選**：左「歷史圖片中將被替換的標籤」、右「將從目前提示詞帶入的標籤」。
- **逐項 chip 勾選**（`.rev-tag`，`aria-pressed`）+ `⚠` 前綴標示需確認者 + tooltip 說明（`caGroupNote`）。
- **「套用後 Positive」預覽**（`.prompt-diff.ca-final` + `#caFinalTags` / `#caFinalExtra`）。
- **補充描述三選一**（保留／取代／合併，`caExtraResult`）。
- **確認鈕帶統計**（移除 N · 加入 N），無變更時 disabled。

`caCommit()`（`app.js:2601-2623`）的提交方式：`window.Tags.restore(plan.nextSel)` → **這是整組替換路徑，本功能不可使用**。

### 6.3 WD14 modal

`#revModal`：`#revTags`（反推結果）、`#revSelList`（已選）、`#rvApplyPreviewBody`（預覽）、`#revApply`（加入目前提示詞（N））、`#revClear`、模式／分類切換（`RV_MODE_CATS`）、`#revFootMeta`。

→ 本功能的「候選 chip + 預覽 + 加入鈕」版面可直接沿用 `.rev-tags` / `.rev-tag` / `.rev-grid` / `.prompt-diff` 等既有 class。

### 6.4 歷史庫卡片

- `.hist-card`（縮圖 + 檔名 + 尺寸），點擊開燈箱（`app.js` `renderHistoryModalCards()`）。
- 完整歷史庫視窗已由上一階段加入搜尋（`/api/history?q=`，見 `devtools/reports/history-search-ui-implementation.md`）→ **來源選擇器可以直接重用這條搜尋路徑**。

### 6.5 版面限制

- `openModal()` 寫入 `#modalBody`（單一模態框），`#modalBody` 可捲動；分類替換 modal 已在同一容器內塞入大量內容 → 本功能沿用同一容器與同一 class，**不新增模態層級**。
- 一屏原則：主畫面不變；新增操作都在 modal 內。

---

## 7. 調查範圍 D：衝突與不完整資料

### 7.1 現有能力盤點

| 情境 | 既有可用工具 | 位置 |
|---|---|---|
| 相同標籤重複加入 | `rvSplitPicked` 的 `have` 集合（正規化鍵）＋ `skipped/skippedTags` | `app.js:4313-4337` |
| 補充描述去重 | `rvMergePrompt`、`caMergeExtra`（token 去重合併） | `app.js:4286`、`app.js:2364` |
| 角色專名 vs 一般特徵混在同一分類 | `caRoleGroup` + `CA_GENERIC_CHAR`（多條 regex）→ `name-certain / name-possible / generic / cross-clothing / cross-body / cross-expression` | `app.js:2176-2213` |
| 跨分類（角色專屬服裝落在 clothing） | `caIsCrossClothing` / `caIsCrossBody`（含作品名括號判斷） | `app.js:2185-2196` |
| 舊資料不可用 | `caHistoryData` → `unavailable`；`CA_RECON_WARNING` | `app.js:2164`、`app.js:2162` |
| 不完整補充描述 | `caOpen` 對缺 `extra` 的紀錄停用取代／合併選項 | `app.js:2483-2487` |
| 預覽期間來源改變 | `caCommit()` 比對 `caHistoryData(CA.it).source !== CA.source` → 拒絕套用 | `app.js:2603-2607` |

### 7.2 缺口：**互斥衝突目前沒有任何偵測機制**

既有 CA 的「同分類取代」是**取代**（歷史分類被目前同分類內容取代），不是**並存衝突**。程式碼中沒有任何「兩個互斥值同時存在」的判斷（例如兩件不同服裝、兩種髮色、兩種姿勢）。

**設計原則（依任務要求）**：只做**保守標示**，不自動選邊、不自動刪除、不推測使用者意圖。

建議的保守判定（僅用既有分類資訊，不猜測）：

> 同一個 `caInfo().cat` 分類下，出現**兩個以上不同的標籤值**，且它們來自不同來源（或其中一個已存在於目前提示詞）→ 標示「可能衝突：同一分類有多個不同值，請取消不要的那個」。

分類粒度足夠保守：分類表本來就是「同一分類內的標籤多半互斥或高度相關」的分群（clothing / pose / background / expression…），比逐標籤比對更不容易誤判。

### 7.3 與 Model B 的語意邊界（必須寫清楚）

| | Model B（分類替換） | 本次新功能（增量加入） |
|---|---|---|
| 基底 | **歷史圖片** Prompt | **目前** Prompt |
| 歷史圖片的角色 | 替換來源（會被移除） | **增量來源**（只加不刪） |
| 會不會移除既有標籤 | 會（被勾選的歷史分類） | **絕不** |
| 提交方式 | `Tags.restore(plan.nextSel)` | `Tags.addTags(...)` |
| 對應既有按鈕 | `#lbApply` 分類替換 | 新增 `#lbCompose` 加入素材 |
| modal 標題 | 「按分類替換提示詞」 | 「加入素材（增量）」 |

→ 兩者必須是**不同按鈕、不同 modal、不同文案**，不可共用「套用」語意，避免使用者誤以為增量加入會覆蓋既有標籤。

### 7.4 預覽期間使用者改動目前 Prompt

既有先例：`caCommit()` 會重新計算 plan 並比對來源；`rvUpdateApply()` 每次都重算。

**設計**：本功能的預覽一律**即時重算**（每次勾選變化都重跑 planner），確認時再重算一次；若使用者在預覽期間改了目前標籤列，預覽的「即將加入／已存在」判定會立即反映（因為 planner 每次都讀 `Tags.snapshot()` 與 `#pos` 現值），不需要額外「資料已變更」提示——但仍保留與 `caCommit()` 相同的最後一次重算，以確保預覽與寫入一致。

---

## 8. 最小 UX 流程設計

### 8.1 名稱與入口

- 功能名稱：**「加入素材（增量）」**（白話：把別張圖的東西加到現在的提示詞，不會蓋掉你已選的）。
- 入口：燈箱動作列新增 `#lbCompose`「加入素材…」（`index.html:278-286` 那一列）。
- 歷史庫卡片不新增按鈕（最少新增操作）：點卡片 → 燈箱 → 加入素材。

### 8.2 狀態（新增最少狀態，全部在記憶體，不新增 localStorage key）

```js
const COMPOSE = {
  sources: [],      // [{ id, item, label, addedCount }]  來源佇列（A、B、C）
  activeId: null,   // 目前正在挑選的來源
  cats: new Set(),  // 選取的來源分類
  checked: new Set(),   // 勾選要加入的候選 id
  overrides: new Map(), // 使用者手動勾選覆寫預設值
  extraMode: "off"     // 補充描述：off=不帶入 / merge=合併
};
```

不動 `S.hist`、不動 `CA`（Model B 狀態）、不動 localStorage 契約。

### 8.3 流程（5 步）

**步驟 1 — 選來源圖片**

- 從燈箱進入時，該圖自動成為來源 1（標籤「來源 A」）。
- modal 頂端顯示「來源圖片」列：每個來源一張縮圖 + 檔名 + 「已加入 N 個」+ 移除鈕。
- 「＋新增來源」按鈕開啟來源選擇器：**重用上一階段的 `/api/history?q=` 搜尋**（輸入關鍵字 → 縮圖結果 → 點選加入來源佇列）。不另建歷史瀏覽器、不另建收藏系統。
- 來源資料不可用（`caHistoryData().source === "unavailable"`）→ 該來源在列表中顯示「這筆紀錄缺少可用標籤資料，不能作為素材來源」且不可選。

**步驟 2 — 選來源分類**

- 沿用 `CA_CATS` 10 類的多選按鈕（character / clothing / body / pose / expression / composition / background / style / adult / other），外觀沿用 `.rev-cat`。
- 另加三顆「快速鍵」：**只要角色**（character）、**只要服裝**（clothing）、**只要姿勢**（pose）——對應使用者最常見的三次操作。
- 分類資料沒載入時（`TagCategories` 缺失）→ 照 `app.js:4255` 的既有防禦，退回 `other` 並提示。

**步驟 3 — 挑素材 + 看預覽（三態）**

候選產生器沿用 `caInfo()` / `caRoleGroup()` / `caBuildCandidates()` 的分組邏輯，但**只取 history 側**（本功能沒有「從目前提示詞帶入」的概念）。

每個候選標籤顯示三態之一：

| 狀態 | 判定 | 呈現 | 預設 |
|---|---|---|---|
| **即將加入** | 正規化鍵不在目前選取、也不在 `#pos` | 正常 chip | 勾選 |
| **已存在** | 正規化鍵已在目前選取或 `#pos` | 灰字 chip，列於「已存在 · 將略過」 | 不勾 |
| **可能衝突** | 同分類下有另一個不同值的標籤（來自別的來源或已在目前提示詞） | `⚠` chip + 說明「同一分類有多個不同值，請取消不要的那個」 | **不勾**，交由使用者判斷 |
| **需確認** | `caRoleGroup` 判定為 `name-possible / generic / cross-*` | `⚠` chip + tooltip（沿用 `caGroupNote`） | 沿用 CA 的預設（`name-certain` 勾、其餘不勾） |

預覽區（沿用 `.prompt-diff` 版面）顯示四段：

```
目前 Positive           套用後 Positive（= 目前 + 本次勾選）
即將加入 · N            已存在 · N
可能衝突 · N（附說明）   已加入來源統計（來源 A 3 個、來源 B 2 個）
```

**步驟 4 — 取消個別項目**

- 點 chip 切換勾選（沿用 `CA.overrides` / `CA.checked` 的「手動覆寫 + 重算」機制）。
- 取消後即時重算預覽（「加入後 Positive」立刻更新）。
- 全部取消 → 確認鈕 disabled（沿用 `rvUpdateApply()` 的 `disabled = n === 0`）。

**步驟 5 — 確認加入**

```js
// 只加不刪
const added = window.Tags.addTags(addList);          // 增量，不覆蓋
// 補充描述：只有使用者明確要求才合併
if (extraMode === "merge") {
  const m = rvMergePrompt($("pos").value, extraList, []);
  $("pos").value = m.text;
  localStorage.setItem("ui.extra", m.text);
}
```

- **不呼叫** `Tags.restore()`、不改排序模式、不動 Negative、LoRA、尺寸／步數／CFG／種子／模型。
- 加入後 **modal 不關閉**：來源佇列保留，可立刻切到下一張來源（B 圖、C 圖）繼續加；每個來源顯示「已加入 N 個」。
- toast 回報沿用 WD14 語氣：「已加入目前提示詞：底部 N、補充描述 M，略過 K 個重複」。
- 「完成」鈕才關閉 modal。

### 8.4 完整操作範例（A 圖角色 / B 圖服裝 / C 圖姿勢）

情境：使用者目前提示詞已有 `1girl, long hair`（底部標籤列）與補充描述 `soft lighting`。

**第 1 步 — 從 A 圖取角色**

1. 在歷史庫（用搜尋框輸入 `amora`）點開 A 圖 → 燈箱 → 按「加入素材…」。
2. modal 開啟，來源列出現「來源 A · amora_smile.png」，分類未選。
3. 選分類 **角色**（或按快速鍵「只要角色」）。
4. 候選出現（來自 A 圖的 `sel`）：

   | chip | 狀態 | 原因 |
   |---|---|---|
   | `amora (Amora)` | 即將加入 · 已勾 | `caRoleGroup` → name-certain |
   | `long hair` | 已存在 · 略過 | 目前提示詞已有（正規化鍵相同） |
   | `blue eyes` | 需確認 · 未勾 | `CA_GENERIC_CHAR` 命中 eye → generic |
   | `cat ears` | 需確認 · 未勾 | animal ears → generic |
   | `school uniform` | 需確認 · 未勾 | 分類是 clothing，不在「角色」分類內；若勾「角色＋服裝」才出現 |

5. 預覽顯示：「即將加入 1（amora (Amora)）／已存在 1（long hair）／需確認 3」。
6. 按「加入」→ 底部標籤列變成 `1girl, long hair, amora (Amora)`；來源 A 標「已加入 1 個」；modal 保持開啟。

**第 2 步 — 從 B 圖加服裝（保留 A 的結果）**

7. 來源列按「＋新增來源」→ 來源選擇器輸入 `sailor` → 點 B 圖 `sailor_uniform.png` → 加入來源佇列（來源 B）。
8. 切到來源 B，選分類 **服裝**（或快速鍵「只要服裝」）。
9. 候選：

   | chip | 狀態 | 原因 |
   |---|---|---|
   | `sailor uniform` | 即將加入 · 已勾 | — |
   | `shirt` | 即將加入 · 已勾 | clothing |
   | `short skirt` | 即將加入 · 已勾 | clothing |
   | `thighhighs` | 需確認 · 未勾 | cross-clothing（角色專屬服裝）需確認 |
   | `long hair` | 已存在 · 略過 | 目前已有 |

10. **衝突檢查**：目前 clothing 分類下若來源 B 還有 `black dress`（與 A 圖的 `school uniform` 同分類）→ 標成「可能衝突：同一分類（服裝）有多個不同值，請取消不要的那個」，**預設不勾、不自動刪除任何一邊**。使用者自己決定只留 `sailor uniform`。
11. 按「加入」→ 底部變成 `1girl, long hair, amora (Amora), sailor uniform, shirt, short skirt`；**A 圖已加入的內容完好保留**；來源 B 標「已加入 3 個」。

**第 3 步 — 從 C 圖加姿勢**

12. 新增來源 C（`pose_ref.png`）→ 選分類 **姿勢**。
13. 候選：`sitting`（即將加入）、`from above`（即將加入）、`bent over`（即將加入）。
14. **跨來源衝突檢查**：若 C 圖的 pose 分類同時有 `standing` 且目前提示詞或已加入來源有 `sitting` → 標「可能衝突（姿勢）」，不自動選。
15. 按「加入」→ 底部加入 3 個姿勢標籤；來源 C「已加入 3 個」。

**第 4 步 — 收尾**

16. 預覽「套用後 Positive」＝ `1girl, long hair, amora (Amora), sailor uniform, shirt, short skirt, sitting, from above, bent over`；補充描述 `soft lighting` **原封不動**（預設 `extraMode=off`）。
17. 按「完成」關閉 modal → 底部標籤列更新，`#pos` 未變，Negative／LoRA／生成設定未變。

### 8.5 「已存在」的判定規則（明確寫死）

- 鍵 = `caNorm(tag)`（小寫、trim、底線↔空白互通），與目前選取的 `s.t` 以及 `#pos` 的 token（`rvPromptTokens` 切逗號／換行、拆掉 `(tag:1.2)` 外框）比對。
- 命中即視為「已存在 · 將略過」，**不重複加入**，但仍顯示出來讓使用者知道它已經在目前提示詞裡。
- 這比 `addTags` 內部的字面比對更嚴格；因此本功能必須**先自行去重**再呼叫 `addTags`，避免 `long hair` / `long_hair` 同時進入。

### 8.6 不完整資料的處理

| 情形 | 處理 |
|---|---|
| `category_apply_source === "unavailable"` | 來源不可選；列表顯示「這筆紀錄缺少可用標籤資料，不能作為素材來源」 |
| `"reconstructed"`（舊 PNG） | 可選但顯示 `CA_RECON_WARNING` 原文；候選**預設不勾**（沿用 `caBuildCandidates` 的 `reconstructed` 規則），使用者逐項勾選 |
| `sel_present=0` 但 `sel_json` 有殘留 | 依 `category_apply_source` 判定為 unavailable／reconstructed；**不重建、不猜測** |
| 缺 `extra` | 不提供「把歷史補充描述帶進來」的選項（該功能本來預設關閉） |
| 有 `sel` 但無 `prompt_model` | **照常可用**（prompt_model 不在 API item 中，本功能不依賴它） |

### 8.7 明確不做（本階段邊界）

- 不做可重用組合／收藏（`代辦項目.md` §2.3 待決策項）。
- 不做日期、模型、LoRA 篩選器。
- 不新增素材資料庫、素材標籤庫、通用工作流引擎。
- 不改 Model B 的任何語意與程式路徑。
- 不改 localStorage 契約（不新增 key）。
- 不新增後端 API（欄位已足夠）。

---

## 9. 預計修改檔案與可能影響（下一階段實作時）

| 檔案 | 預計改動 | 影響 |
|---|---|---|
| `app.js` | 新增 `COMPOSE` 純資料 planner 區段（可獨立抽取測試）＋ modal 渲染 ＋ 燈箱按鈕接線 | 新增區塊；不動既有 CA／rv／reuse 函式；不動 `S.hist`；不動 localStorage 契約 |
| `index.html` | 燈箱動作列新增 `#lbCompose` 一顆按鈕 | 一列多一顆鍵，需確認不擠（目前 7 顆） |
| `app.css` | 沿用 `.rev-*`／`.prompt-diff`／`.ca-final`；預計只新增少量（來源縮圖列） | 一屏原則不受影響（都在 modal 內） |
| `devtools/history_compose_planner_test.mjs`（新） | 純資料 planner 測試 | 無 |
| `devtools/history_compose_ui_test.mjs`（新，選配） | stub DOM 的 UI 層測試 | 無 |
| `devtools/README.md` | 新增測試條目 | 文件 |
| `devtools/reports/multi-image-incremental-composition-implementation.md`（新） | 實作報告 | 文件 |

**不需修改**：`history_db.py`（欄位足夠）、`tags.js`（`addTags` 足夠）、`tag_categories.js`、`prompt_core.js`、`index.html` 以外的版面、任何後端路由。

---

## 10. 測試策略（下一階段）

### 10.1 純資料 planner 測試（無瀏覽器、無服務）

沿用 `category_apply_test.mjs`／`wd14_preview_test.mjs` 的 `vm` 抽取模式，抽出新的 `COMPOSE` 區段，覆蓋：

1. 三態分類正確：即將加入／已存在／可能衝突／需確認。
2. 去重：`long hair` 與 `long_hair` 視為同一個；已在 `#pos` 的 token 也算已存在。
3. 來源佇列累加：A 加入後，B 的候選仍以「目前提示詞（已含 A 的結果）」為基準計算。
4. 衝突標示：同分類兩來源不同值 → 標 ⚠ 且預設不勾；不自動刪除任何一邊。
5. 確認只呼叫 `addTags`，**絕不**呼叫 `restore`。
6. 補充描述預設 `off`；`merge` 時用 `rvMergePrompt` 增量合併且不覆蓋原文字。
7. 不完整來源（unavailable／reconstructed）→ 不可選／預設不勾。
8. 預覽期間目前提示詞改變 → 重算後結果與預覽一致。

### 10.2 UI 層測試（stub DOM）

沿用 `category_apply_ui_test.mjs` 風格：來源切換、分類多選、chip 勾選、確認後 `addTags` 呼叫次數與內容、`#pos` 寫入、toast 數量、XSS 轉義。

### 10.3 端對端（隔離環境）

沿用上一階段建立的 `devtools/history_search_e2e_test.mjs` 做法：自起隨機 Port 的 `server.py` + 暫存 SQLite + 暫存輸出資料夾 + 合成 PNG + 獨立 headless Chrome profile。驗收項目：從歷史庫開圖 → 燈箱 → 加入素材 → 挑分類 → 預覽三態 → 取消個別項 → 確認 → 底部標籤列與 `#pos` 內容正確 → 「最近」圖片列與 Model B 按鈕不受影響 → 無 Console 錯誤 → 不產生整頁捲動。

**不需要** GPU 生圖、不需要 WD14、不需要真實 ComfyUI。

---

## 11. 風險、未解決問題與需使用者決策的事項

### 11.1 需使用者決策

| # | 議題 | 建議 | 影響 |
|---|---|---|---|
| D1 | **來源選擇的入口**：modal 內可搜尋切換多張來源圖，還是只能從燈箱一張張進？ | 建議 modal 內可搜尋（重用既有 `/api/history?q=`），因為 A→B→C 需要在來源間來回 | 影響 modal 版面與是否需要歷史 API 分頁 |
| D2 | **權重是否帶入**：來源 `sel` 有權重（如 1.2），但 `addTags` 一律 w=1 | 建議**不帶入**（保持 w=1），避免來源權重意外放大；需要時可再加 | 影響是否要擴充 `addTags` 簽章 |
| D3 | **衝突判定粒度**：分類級（保守、可能誤報）vs 標籤級（精準、需維護互斥表） | 建議分類級 + 明確文案，標為「可能衝突」而非斷言 | 影響誤報率與文案 |
| D4 | **補充描述是否可作為素材**：歷史 `extra_raw` 是自然語句，不是標籤 | 建議**預設不納入**，另給一顆明確按鈕「把這張圖的補充描述也加進來」 | 影響是否需要 `extraMode` 與 token 去重 |
| D5 | **跨來源一次批次加入 vs 逐次加入** | 建議逐次（每個來源一次加入，來源列顯示累計數），可中途改分類再繼續 | 影響狀態結構 |
| D6 | **排序模式**：`addTags` 在 `auto` 模式會 `sortSel()` 重排整組標籤列（`tags.js:607-618`）；手動模式才只往尾端加 | 建議**沿用目前排序模式**（不偷偷切 manual），與 WD14 反推加入行為一致 | 影響使用者的既有排序期待 |
| D7 | 是否順帶把 §2.2「角色分類候選的分層選擇」一起做 | 建議**不合併**：本功能只沿用 `caRoleGroup` 的既有分層，角色分層改進另案處理 | 避免範圍膨脹 |

### 11.2 未解決問題與風險

1. **`prompt_model` 未由 API 暴露**（§4.4）：本功能不依賴它，但「資料是否完整」的判斷因此只能用 presence flags；未來若要做「完整還原」型功能需要先補 API。
2. **`addTags` 的字面去重**（§5.2 ②）：若忘了在呼叫前用 `caNorm` 去重，`long hair`／`long_hair` 會同時進列表。必須在 planner 層擋掉，並加測試。
3. **`addTags` 丟棄含逗號的字串**（§5.2 ①）：自然語句會被靜默丟棄 → 必須自行分流到補充描述，並在預覽中讓使用者看得出寫入位置。
4. **`auto` 排序會重排整組標籤列**：使用者原本的標籤順序在 auto 模式下本來就會被重排（D6）；若使用者在意順序，需手動排序模式。
5. **來源 `sel` 可能含 LoRA trigger 或品質詞**：`CA_RECON_WARNING` 已說明推定資料無法分辨；原始資料（ui_ingest）則是使用者當時實際選的標籤，語意較可信但仍可能含 trigger。建議在來源卡片顯示「來源標籤：原始選取快照」。
6. **`.sel` 與分類表不同步**：分類表是靜態資料（`tag_categories.js`），新詞會落到 `other`／`unknown` → 沿用既有處理：`other` 需逐項確認、`unknown` 在推定資料中不列入候選。
7. **UI 擁擠**：燈箱動作列已有 7 顆按鈕，再加一顆要確認不擠（`#lbCompose` 文案「加入素材…」較短）。若太擠，可改放在 `#lbReverse` 旁或合併進一個「從這張圖…」的選單——但那是較大改動，暫不建議。
8. **歷史來源的分類套用（Model B）與本功能的語意混淆風險**：兩者都是「從歷史圖片拿東西到目前提示詞」，但一個會移除、一個只會加。必須在文案上明確區隔（Model B 保留「以這張舊圖為底」的既有說明；本功能明確寫「只會新增，不會移除你已選的標籤」）。
9. **本階段未做任何實作驗證**：所有行為描述皆來自程式碼與既有測試的閱讀；實際互動手感、版面擠壓程度、跨來源衝突誤報率，必須在實作後用隔離 E2E 與真實使用驗收。

---

## 12. Git 與正式服務／使用者資料影響確認

- **Git**：本次調查**未**執行任何 Git 寫入（未 stage／commit／push／reset／restore／stash／checkout／clean）。分支、HEAD、遠端與調查開始時完全相同（`main` / `afbd60d` / `## main...origin/main [ahead 3]`）。工作區既有的未提交修改與未追蹤檔案全部原樣保留。
- **本次唯一新增檔案**：`devtools/reports/multi-image-incremental-composition-investigation.md`（本報告）。沒有修改任何應用程式、測試程式或既有報告。
- **正式服務**：未啟動、未停止、未重啟正式 ComfyUI（8188）／Simple UI（7860）／WD14 Worker；未執行任何 GPU 生圖或 WD14 推論。
- **使用者資料**：未讀取或修改正式 History DB、使用者圖片、localStorage、模型或憑證。調查全程只讀原始碼與既有測試／報告文件。
- **CodeGraph**：僅讀取 `codegraph status` 與 `codegraph_explore`，未執行 `sync`／`index`，索引 pending changes 維持原狀。
