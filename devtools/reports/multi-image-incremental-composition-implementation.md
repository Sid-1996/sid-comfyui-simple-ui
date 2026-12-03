# 跨圖片素材增量組合 — 第一階段實作報告

日期：2026-12-03
Repo：`C:\ComfyUI\simple_ui`（`Sid-1996/sid-comfyui-simple-ui`）
性質：第一階段實作（依據 `devtools/reports/multi-image-incremental-composition-investigation.md` 的調查與設計）

---

## 1. 目標與實作範圍

在 Sid-simple-ui 加入「加入素材（增量）」功能：從多張歷史圖片分別選取角色、服裝、姿勢等標籤，**逐次增量加入**目前 Prompt。

- A 圖：選角色素材 → 加入目前 Prompt。
- B 圖：選服裝素材 → 保留 A 已加入的內容。
- C 圖：選姿勢素材 → 保留 A、B 已加入的內容。
- 每次加入前可預覽、可取消個別候選。
- 重複標籤不重複加入。
- **不自動刪除或替換任何現有標籤**（唯一寫入入口是 `Tags.addTags()`）。

本次**未**修改 Model B、WD14、History API 或 localStorage 既有契約；未動 `history_db.py`、`tags.js`、`tag_categories.js`、`prompt_core.js`、`devtools/README.md`、`devtools/reports/README.md`。

實作範圍（實際修改）：

| 檔案 | 改動 |
|---|---|
| `app.js` | 新增 `COMPOSE_PLANNER`（純資料）與 `COMPOSE_UI`（UI 與狀態）兩個區段；燈箱新增按鈕與接線；`paintLightbox()` 加入按鈕可用性判斷；`init()` 加入事件委派 |
| `index.html` | 燈箱動作列新增 `#lbCompose`（文案「加入素材…」） |
| `app.css` | 新增 `.cp-*` 樣式與 `.rev-tag.dim` |

## 2. 開始前 Repo、Branch、HEAD、Remote、Git status

```
Repo   : C:\ComfyUI\simple_ui
Branch : main
HEAD   : afbd60d84173fc72e70a49e06910f3d3d69748c2  "docs: modernize project and developer guides"
Remote : origin  https://github.com/Sid-1996/sid-comfyui-simple-ui.git (fetch/push)
Status : ## main...origin/main [ahead 3]
         M app.css
         M app.js
         M devtools/README.md
         M devtools/reports/README.md
         M history_db.py
         ?? （多個既有 devtools 測試／報告與 `代辦項目.md` 等未追蹤檔）
```

**工作區在本次任務開始前就已不是乾淨狀態**，上列 `M` 與 `??` 全部是使用者既有修改（其中 `app.js`／`app.css` 含先前「歷史搜尋 UI」成果）。本次只在其上**增量修改**，沒有還原、覆蓋或刪除任何既有修改；`git diff --check` 為 exit 0（僅既有 CRLF 提示）。

## 3. CodeGraph status 與索引是否過期

`codegraph status`（任務開始時）：

```
Project: C:\ComfyUI\simple_ui
Files: 60   Nodes: 2,235   Edges: 9,276
Pending Changes: Added 5 files, Modified 2 files
```

索引**仍是過期狀態**（pending changes 未處理）。依任務指示**未**執行 `codegraph sync`／`index`。本次理解程式碼以 CodeGraph 探索加上直接讀取磁碟原始碼雙軌確認，所有引用行號皆以現行原始碼為準。

## 4. 修改前測試基準

| 指令 | 修改前 | 修改後 |
|---|---|---|
| `node --check app.js` | OK | OK |
| `node devtools/category_apply_test.mjs` | 28 / 28 | 28 / 28 |
| `node devtools/category_apply_ui_test.mjs` | 23 UI tests | 23 UI tests |
| `node devtools/wd14_preview_test.mjs` | 3 | 3 |
| `node devtools/prompt_integration_contract_test.mjs` | PASS | PASS |
| `node devtools/history_live_refresh_test.mjs` | 17 | 17 |
| `node devtools/history_pending_ui_test.mjs` | 57 | 57 |
| `node devtools/history_search_ui_test.mjs` | 21 | 21 |
| `python devtools/history_search_test.py` | 19 tests OK | 19 tests OK |
| `python devtools/history_api_test.py` | 14 tests OK | 14 tests OK |
| `python devtools/history_db_test.py` | 36 tests OK | 36 tests OK |
| `node devtools/history_search_e2e_test.mjs` | 13 checks | 13 checks |
| `git diff --check` | exit 0 | exit 0 |

新增測試（修改前不存在）：

| 指令 | 修改後 |
|---|---|
| `node devtools/history_compose_planner_test.mjs` | **29 checks passed**（含 §16 補正新增 3 項） |
| `node devtools/history_compose_ui_test.mjs` | **18 checks passed** |
| `node devtools/history_compose_e2e_test.mjs` | **15 checks passed** |

## 5. 修改檔案與關鍵函式位置

### 5.1 `app.js` — 純資料 planner（`COMPOSE_PLANNER_START/END`，app.js:2630-2790）

| 函式 | 行 | 職責 |
|---|---|---|
| `cpSourceKind(item)` | 2642 | 來源資料三態判定：`original`／`reconstructed`／`unavailable` |
| `cpSourceSel(item)` | 2661 | 依種類取出可用標籤（原始 `sel` 或推定 `category_apply_sel`） |
| `cpHasExtra(item)` | 2673 | 補充描述是否可供選擇（`extra_present===1` 且有字串） |
| `cpPlan(source, cats, current, opts)` | 2683 | 產生候選與三態判定（新增／已存在／需確認／同分類提醒） |
| `cpSubmitList(plan)` | 2744 | 篩出「確定會寫入」的標籤 |
| `cpMergeExtra(posText, extraText)` | 2755 | 補充描述增量合併（沿用 `rvMergePrompt`） |
| `cpExtraPlan(posText, extraText, enabled)` | 2762 | 補充描述計畫；**預設關閉時完全不動目前內容** |
| `cpCommitTags(addList, tags)` | 2771 | 唯一寫入入口 `Tags.addTags()`；刻意不提供任何整組替換介面 |
| `cpStats(plan)` | 2778 | 統計：即將加入／已存在／無法加入／需確認／同分類 |

### 5.2 `app.js` — UI 與狀態（`COMPOSE_UI_START/END`，app.js:2792-3232）

| 位置 | 內容 |
|---|---|
| `COMPOSE` 狀態（2795） | 來源佇列、目前來源、來源搜尋（`q/items/cursor/loading/seq/error`）、分類集合、`overrides`、`extraInclude` |
| `cpAddSource()`（2829） | 加入來源；擋下不可用資料與重複圖片 |
| `cpRemoveSource()`（2853） | 只移除該來源自己的狀態與 overrides |
| `cpSearch()`（2871）／`cpSearchMore()`（2900） | 來源搜尋；自帶 seq 競態保護與 cursor 分頁 |
| `cpOpen()`（2945） | 開啟「加入素材（增量）」modal 骨架與事件接線 |
| `cpSubmit()`（3000） | 提交：讀最新狀態 → 重算 → `addTags` → 合併補充描述 → 回報 |
| `cpRender()`（3036） | 重繪來源列、搜尋結果、分類、候選、預覽、統計、補充描述 |
| `cpOnClick/cpOnChange/cpOnKeydown`（3195-3232） | 事件委派（與 Model B 的 `caOnClick` 共用 `#modalBody`） |
| `app.js:1895-1898` | `paintLightbox()`：`#lbCompose` 的可用性與說明文字 |
| `app.js:5668` | `$("lbCompose").onclick = () => cpOpen(S.lbList[S.lbIndex]);` |
| `app.js:5681-5683`（init） | `#modalBody` 的 click／change／keydown 委派 |

### 5.3 `index.html`

```html
<button id="lbCompose" class="btn btn-ghost btn-sm" type="button"
  title="從這張歷史圖片挑素材，逐次加入目前提示詞。只會新增，不會移除你已選的標籤。">加入素材…</button>
```

放在 `#lbApply`（分類替換）之後。

### 5.4 `app.css`

新增 `.cp-sources`、`.cp-source(-pick/-meta/-name/-state/-x)`、`.cp-search`、`.cp-note`、`.cp-results`、`.cp-result(-off)`、`.cp-more`、`.cp-extra`、`.rev-tag.dim`；全部沿用既有 CSS 變數（`--border`、`--surface-2`、`--accent-weak`、`--fs-xs`、`--r-sm`…），沒有引入外部字型或新色票。

## 6. COMPOSE 狀態與資料流

```
燈箱 #lbCompose ──► cpOpen(item)
                      ├─ COMPOSE.sources = [{ image_id, filename, url, item, kind, added[] }]
                      ├─ COMPOSE.activeId / cats / role / presetKey / overrides / extraInclude
                      └─ modal 骨架（一次建立，之後只更新局部容器）

候選產生：source.item ──cpSourceKind()──► cpSourceSel()
           ──caBuildCandidates(sourceSel, [], cats, {role, reconstructed})──► 候選
           ──cpPlan(..., current={sel, posText})──► 每個候選帶三態與同分類提醒

預覽：cpRender() ──► #cpCurrentTags / #cpAfterTags / #cpStats / #cpCandidates

提交：cpSubmit()
  1) 讀最新 Tags.snapshot() 與 #pos
  2) cpPlan() 重算（使用者可能在預覽期間改過提示詞）
  3) cpCommitTags() → window.Tags.addTags()（唯一寫入入口）
  4) cpExtraPlan() → rvMergePrompt()（只有使用者明確勾選才合併）
  5) 更新該來源的已加入數量、toast 回報、modal 保持開啟
```

**狀態隔離**：

- `COMPOSE` 是全新物件，**不寫入 `S.hist`／`S.histModal*`／`CA`**，也不新增任何 localStorage key。
- 來源搜尋用自己的 `q/items/cursor/loading/seq/error`，並以 `COMPOSE.seq` 做競態保護（舊查詢晚到直接丟棄）。
- 候選 ID 為 `"<image_id>::<caNorm 鍵>"`，因此 A、B 兩張圖的同名標籤勾選狀態互不污染。
- 使用者手動勾選記在 `COMPOSE.overrides`（Map），來源切換或分類變動後仍保留。

## 7. 原始／推定／不可用資料處理

| 情形 | 判定（`cpSourceKind`） | 行為 |
|---|---|---|
| 原始快照 | 有 `sel_present` 且 `=== 1` 且 `sel` 是陣列 | 可作來源；候選預設依 CA 規則勾選 |
| 推定資料 | `category_apply_source === "reconstructed"` 且 `category_apply_sel` 有效 | 可作來源；顯示既有 `CA_RECON_WARNING`；**候選預設全部不勾**；不改寫來源 item |
| 不可用 | 其餘 | **不可加入來源佇列**；搜尋結果顯示「這筆紀錄缺少可用標籤資料，不能作為素材來源」且按鈕停用 |
| `sel_present=0` 但 `sel` 有殘留 | 有 `sel_present` 時以 flag 為準 → `unavailable`／`reconstructed` | **不可**因為 `sel` 恰好是陣列就當成原始快照 |
| 舊 API（無 `sel_present`） | 沿用 `caHistoryData()` 相容規則 | 與既有 Model B 行為一致 |
| 補充描述 | `extra_present === 1` 且有字串 | 只有此情形才提供「也加入這張圖的補充描述」開關；否則停用並說明「這張圖沒有可用的補充描述」 |

沒有任何一條路徑會補造缺失的 Prompt、標籤或描述。

## 8. 去重、同分類提醒、補充描述、增量提交的實際行為

### 8.1 去重

- 鍵使用既有 `caNorm()`（小寫、trim、底線↔空白互通），**沒有新增第四套正規化**。
- 同時比對：目前標籤列（`Tags.snapshot()`）、`#pos`（`rvPromptTokens` 切逗號／換行並拆掉 `(tag:1.2)` 外框）、本次來源內重複、以及其他來源已加入的標籤。
- `long hair` 與 `long_hair` 視為同一個；命中即標示「已存在」、不勾選、不加入，但**仍顯示出來**讓使用者知道素材已存在。
- 跨來源：A 加入後切到 B，B 的候選會依**最新** Prompt 重算，同名標籤自動變成「已存在」。

### 8.2 同分類提醒（D3，中性）

- 條件：目前 Prompt 或其他已加入來源中，存在**相同分類**的其他標籤。
- 文案：「同分類已有其他標籤，請確認是否適合一起使用。」
- **不建立互斥表、不宣稱互斥、不自動取消勾選、不自動刪除舊標籤、不阻止使用者加入。**
- 提醒出現在候選 chip 的 tooltip 與統計列；統計列另列「同分類提醒 N」。

### 8.3 補充描述（D4）

- **預設關閉**：`cpExtraPlan(..., enabled=false)` 直接回傳目前原文，`added=0`。
- 明確開啟後才用 `rvMergePrompt()` 增量合併，保留目前 `#pos` 原文並去重（重複的補充描述不會再加一次）。
- 寫入 `#pos` 與 `localStorage["ui.extra"]`；**自然語句不會傳給 `Tags.addTags()`**（含逗號的候選另外標示「無法加入」，不進入標籤列）。
- 預覽會顯示合併後結果。

### 8.4 增量提交

- 標籤：唯一入口 `window.Tags.addTags(addList)`。
- **不使用** `Tags.restore()`、不整組取代、不自動移除舊標籤、不切換排序模式（沿用使用者目前 auto/manual）。
- 不動 Negative、LoRA、模型、尺寸、步數、CFG、種子。
- 提交前一定重算一次，避免使用過期 plan。
- 回報實際加入數量與略過數量；modal 保持開啟方便切下一個來源；來源「已加入 N 個」只計實際新增。
- 關閉／取消／移除來源都不會修改目前 Prompt。

## 9. A→B→C E2E 結果（`devtools/history_compose_e2e_test.mjs`，15 checks 全過）

隔離環境：隨機 Port 的獨立 `server.py` + 暫存 SQLite + 暫存輸出資料夾 + 合成 PNG + 獨立 headless Chrome profile；`COMFY_URL` 指向不存在的 Port（不碰真 ComfyUI）。無 GPU、無 WD14。

驗收結果：

1. 隔離 UI 開啟，歷史條顯示 3 筆。
2. 燈箱有「加入素材…」按鈕。
3. 燈箱動作列在 1920×1080 不擠壓（9 顆按鈕，無水平溢出）。
4. 「加入素材（增量）」modal 開啟，自動建立來源 A。
5. 來源 A（角色）加入 2 個標籤，既有內容保留。
6. 來源 B 預覽：重複標籤略過、同分類中性提醒。
7. 來源 B（服裝）加入 1 個新標籤，A 的內容與重複標籤都正確（`black dress` 仍只有 1 筆）。
8. 來源 C（姿勢）加入 2 個標籤，A／B 的內容全部保留（最終 6 個標籤齊全）。
9. 補充描述維持原狀（預設不加入）。
10. Negative、種子、步數都沒有被改動。
11. 移除來源不會移除已加入的標籤。
12. 「完成」關閉 modal，流程結束。
13. Model B（分類替換）仍可正常開啟，語意未變（「以這張歷史圖片為基底」「未選分類保留歷史內容」仍在）。
14. 主頁維持一屏，不產生整頁捲動。
15. Console 0 錯誤、0 頁面例外。

## 10. 修改後全部測試結果

既有回歸（全部與修改前一致）：`category_apply_test.mjs` 28/28、`category_apply_ui_test.mjs` 23、`wd14_preview_test.mjs` 3、`prompt_integration_contract_test.mjs` PASS、`history_live_refresh_test.mjs` 17、`history_pending_ui_test.mjs` 57、`history_search_ui_test.mjs` 21、`history_search_test.py` 19 OK、`history_api_test.py` 14 OK、`history_db_test.py` 36 OK、`history_search_e2e_test.mjs` 13 checks。

新增：`history_compose_planner_test.mjs` **29**、`history_compose_ui_test.mjs` **18**、`history_compose_e2e_test.mjs` **15**。

語法與格式：`node --check app.js` OK；`node --check` 三支新測試 OK；`git diff --check` exit 0。

## 11. 未執行的測試與原因

| 未執行 | 原因 |
|---|---|
| `devtools/lora_ui_test.mjs`、`phase1_*.mjs`、`phase11_tagname_test.mjs`、`tag_stats_runner.mjs` | 需連正式 7860，部分還會真實生成佔用 GPU；本次授權禁止 |
| `devtools/wd14_*.mjs/.py` | 需要本機 WD14 venv／Worker；且與本次改動無關 |
| `devtools/lora_*_test.py/.mjs`、`civitai` 相關 | 與本次改動無關（未觸及 LoRA／Civitai 程式路徑） |
| `python devtools/history_created_at_test.py`、`history_dimensions_test.py`、`history_prompt_sel_compat_test.py`、`history_production_migration_test.py` | 本次未改動 `history_db.py`（後端完全未動），這些測試與本次差異無關；且部分針對正式 DB 遷移 |
| 真實 GPU 生圖、WD14 推論 | 授權範圍禁止 |
| 正式服務上的實測 | 授權範圍禁止（不得啟動或操作正式 ComfyUI／Simple UI） |
| CodeGraph `sync`／`index` | 任務指示不得擅自重建索引 |

## 12. 正式服務、使用者資料、localStorage 是否受影響

**沒有。**

- 正式 ComfyUI（8188）、正式 Simple UI（7860）、WD14 Worker：未啟動、未停止、未重啟、未改設定。
- 正式 History DB：未連線、未寫入（後端未改，測試全用暫存 SQLite）。
- 正式圖片／輸出資料夾：未讀、未寫、未刪（E2E 的 PNG 為腳本合成且位於暫存資料夾）。
- 使用者 localStorage：本次功能**沒有新增任何 key**；E2E 使用 headless Chrome 的全新暫存 profile。
- 使用者設定檔、API Key、模型、憑證：未讀、未寫。
- 未刪除或覆蓋任何既有報告、測試或使用者檔案；`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`tags.js`、`tag_categories.js`、`prompt_core.js` 本次**完全未修改**。

## 13. Git 最終狀態

**本次沒有任何 Git 寫入**（未 stage／commit／push／reset／restore／stash／checkout／clean）。分支、HEAD、遠端與任務開始時相同。

```
## main...origin/main [ahead 3]
 M app.css      ← 本次新增 .cp-* 樣式（其餘為任務前既有修改）
 M app.js       ← 本次新增 COMPOSE_PLANNER / COMPOSE_UI / 燈箱接線（其餘為任務前既有修改）
 M index.html   ← 本次新增 #lbCompose（本次唯一新修改的既有檔案）
 M devtools/README.md        ← 任務前既有修改，本次未觸碰
 M devtools/reports/README.md← 任務前既有修改，本次未觸碰
 M history_db.py             ← 任務前既有修改，本次未觸碰
?? devtools/history_compose_planner_test.mjs   （本次新增）
?? devtools/history_compose_ui_test.mjs        （本次新增）
?? devtools/history_compose_e2e_test.mjs       （本次新增）
?? devtools/reports/multi-image-incremental-composition-implementation.md（本次新增，本報告）
?? （其餘未追蹤檔為任務前既有，本次未觸碰）
```

> `app.js`／`app.css` 的 diff 同時包含「任務前既有修改」與「本次修改」；本次只做增量編輯，未還原或覆蓋既有內容。

## 14. 特別列出：是否有任何地方呼叫 `Tags.restore()`

**本功能路徑 = 0 次。**

- `COMPOSE_PLANNER` 區段：`cpCommitTags()` 只呼叫 `tags.addTags()`；區段內沒有任何 `restore` 呼叫（區段註解提到「不呼叫 Tags.restore」是說明文字）。
- `COMPOSE_UI` 區段：**沒有** `restore` 呼叫（由 `history_compose_ui_test.mjs` 的靜態契約測試把關：`/Tags\.restore/` 與 `/restore\(/` 皆不得出現）。
- 全檔 `Tags.restore` 的實際呼叫點只有 3 處，**全部是既有路徑，本次未動**：`app.js:2077`（整組還原 reusePrompt）、`app.js:2129`（正向套用 reuseTextPrompt）、`app.js:2617`（Model B 分類替換 caCommit）。

## 15. 已知限制、風險與待驗收事項

### 15.1 已知限制

1. **來源搜尋只查 SQLite 歷史**（`/api/history?q=`），不含尚未入庫的 `ui.gallery` 舊資料。
2. **候選只涵蓋有分類的標籤**：不在分類表的標籤需選「其他」分類才會出現（沿用 CA 既有行為）。
3. **推定資料只能逐項確認**：舊 PNG 的來源必須逐項勾選，體驗比原始快照慢。
4. **`.sel` 含逗號的項目不可加入標籤列**（會標示「無法加入」），避免把整句當標籤。
5. **排序沿用目前模式**：auto 模式下 `addTags` 會觸發既有的分類排序重排（與 WD14 反推加入行為一致）；手動模式則往尾端追加。
6. **同分類提醒是分類級**：同一分類內的不同標籤都會被提醒，可能有誤報（保守可接受，依 D3 不建立互斥表）。
7. **本功能沒有「來源角色專名 vs 通用特徵」的新分層**：沿用 CA 現有 `caRoleGroup()`；§2.2 的分層改善仍待另案處理（D7）。

### 15.2 風險

1. **與 Model B 的語意混淆**：兩者都是「從歷史圖片拿東西到目前提示詞」，但一個會移除、一個只會加。本功能已用「只會新增素材，不會移除你已選的標籤」與獨立 modal 標題區隔，仍建議實際使用時再確認一次文案是否夠清楚。
2. **燈箱動作列多一顆按鈕**：1920×1080 已量測不擠壓（9 顆），較窄寬度只做了 flex 換行處理，未逐一量測。
3. **未在真實資料上驗收**：E2E 使用合成資料；真實歷史（含舊 PNG 的推定資料）的手感仍待人工確認。
4. **CodeGraph 索引仍過期**：本次未 sync，下次 sync 前符號查詢可能找不到新增的 `cp*` 函式。

### 15.3 待驗收事項（建議下一步）

- [ ] 真實歷史資料的 A→B→C 手感（尤其「只要角色」快速鍵的預設勾選是否合用）。
- [ ] 舊 PNG（推定資料）作為來源的逐項確認流程是否太慢或太容易誤勾。
- [ ] 較窄視窗（1280×720 / 1366×768）的燈箱動作列與 modal 版面。
- [ ] 「同分類提醒」的誤報率是否可接受。
- [ ] 是否需要把「加入素材…」也放到歷史庫卡片（本次刻意不做，避免卡片過度擁擠）。

## 16. 補正：同分類提醒涵蓋 `#pos` 自由文字（2026-12-03 追加）

### 16.1 問題

`cpPlan()` 建立 `byCat` 時原本只讀取 `currentSel`（目前標籤列）與 `addedTags`（其他來源已加入的標籤），**沒有從 `#pos` 解析既有標籤**。

結果：`#pos` 已經有 `black dress`、候選是 `white shirt`（同為 clothing）時，不會出現同分類提醒，漏掉了 D3 應涵蓋的範圍。

### 16.2 修改位置

`app.js` `cpPlan()`（同分類既有內容的建立處，現位於 app.js:2695-2710）：

```js
currentSel.forEach(e => { const i = caInfo(e); pushCat(i.cat, i.t); });
addedTags.forEach(t => { const i = caInfo({ t: t }); pushCat(i.cat, t); });
// #pos 的自由文字也要納入同分類判斷：只有分類表認得的 token 才算，
// 未知文字不可憑空推定分類（caInfo 的 has=false → cat=unknown）。
posKeys.forEach(k => {
  const i = caInfo({ t: k });
  if (!i.has) return;
  pushCat(i.cat, k);
});
```

### 16.3 實際行為

| 情形 | 行為 |
|---|---|
| `#pos` 有 `black dress`，候選 `white shirt` | 產生同分類提醒（中性文案），候選**維持勾選**，不刪、不替換任何既有內容 |
| `#pos` 有未知自由文字（如「柔和的晨光」） | `caInfo().has === false` → 不納入 `byCat`，**不憑空推定分類**、不產生誤報提醒 |
| `#pos` 已有與候選相同的標籤 | 維持既有「已存在」判斷（`exists=true`、不勾選、不進入提交清單）；同一標籤不自我提醒 |
| `currentSel`／其他來源標籤 | 提醒行為**完全保留**（未修改既有兩行的邏輯） |

- 未新增正規化函式（沿用既有 `caNorm`／`rvPromptTokens`／`caInfo`）。
- 未建立互斥表，文案仍為「同分類已有其他標籤，請確認是否適合一起使用。」，沒有「互斥／確定衝突」等斷言字眼。
- 補正只影響 `sameCat`／`sameCatWith`，不影響 `exists`、`checked`、`add` 與提交路徑。

### 16.4 新增測試（`devtools/history_compose_planner_test.mjs`，+3）

| 測試 | 驗證內容 |
|---|---|
| `#pos 的自由文字也納入同分類判斷` | `#pos="black dress"`、候選 `sailor uniform` → `sameCat=true`、`sameCatWith` 含該標籤、候選仍勾選、目前標籤列長度不變 |
| `#pos 的未知自由文字不得憑空推定分類` | `#pos="柔和的晨光"` → 候選 `sameCat=false`、`sameCatWith` 為空、仍勾選 |
| `#pos 已有與候選相同的標籤時仍維持已存在判斷` | `#pos="sailor uniform"` → `exists=true`、不勾選、`sameCat=false`、提交清單只有 `shirt` |

planner 檢查數由 26 增至 **29**，全部通過。

### 16.5 補正後驗收結果

| 指令 | 結果 |
|---|---|
| `node devtools/history_compose_planner_test.mjs` | **29 checks passed** |
| `node devtools/history_compose_ui_test.mjs` | 18 checks passed |
| `node devtools/history_compose_e2e_test.mjs` | 15 checks passed |
| `node devtools/history_search_e2e_test.mjs` | 13 checks passed |
| `node devtools/category_apply_test.mjs` | 28 / 28 |
| `node devtools/category_apply_ui_test.mjs` | 23 UI tests |
| `node devtools/wd14_preview_test.mjs` | 3 |
| `node --check app.js` | OK |
| `git diff --check` | exit 0 |

本次補正只改動 `app.js`、`devtools/history_compose_planner_test.mjs` 與本報告；後端、`tags.js`、Model B、WD14、正式服務與使用者資料皆未觸碰。

## 17. 附帶說明：與調查報告的差異

- 調查報告建議的 modal 標題「加入素材（增量）」、按鈕 `#lbCompose`、文案「加入素材…」與本次實作一致。
- 調查報告的 D1–D7 決策已全部落實：D1（modal 內搜尋多來源）、D2（權重一律 1）、D3（分類級中性提醒）、D4（補充描述預設關閉且可明確開啟）、D5（逐來源確認加入）、D6（沿用目前排序模式）、D7（沿用 `caRoleGroup()` 不另改 §2.2）。
- 調查報告提到「候選 ID 必須含來源 image_id」——實作為 `"<image_id>::<caNorm 鍵>"`。
