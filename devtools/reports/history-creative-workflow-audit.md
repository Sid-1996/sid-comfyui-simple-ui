# 歷史圖片與創作工作流 UX 全面唯讀調查

- 任務代號：`history-creative-workflow-audit`
- 日期：2026-11-28（Asia/Taipei）
- 性質：**唯讀調查 + 產品 UX 分析**。除本報告外，未修改任何程式、文件、測試、設定、使用者資料；未執行 Git 寫入；未重點索引；未連線／啟停正式服務；未生圖、未跑 WD14、未使用 GPU。
- 授權：產品負責人授權之唯讀調查及分析。本報告**不推翻 Model B**，僅提出最小安全改善方向。

> 標記約定：`[事實]`＝直接由目前磁碟原始碼／Git／CodeGraph 查證；`[推論]`＝依事實推導的 UX 判斷；`[未驗證]`＝需實機但本任務不得操作。

---

## 1. 任務摘要

本次全面追蹤「歷史圖片 → 生成 → 保存 → 讀取 → UI 顯示 → 重用／分類套用／反推」的資料流，並逐一驗證八種創作情境（A–H）、A3 標籤系統與 Model B 分類套用、WD14 工作流、LoRA 與生成設定完整性。核心結論：

1. `[事實]` **沒有後端歷史 API**。歷史是瀏覽器 `localStorage` 的 `ui.gallery`（最多 24 筆）；後端只負責圖片存在性（`POST /api/check`）與刪圖（`POST /api/delete`）。`/comfy/*` 代理才碰到 ComfyUI 的 `/history/<pid>` 與 `/view`。
2. `[事實]` **24 筆上限是前端硬性截斷**（`app.js:49`、`app.js:1082`），且 `POST /api/check` 後端只檢查前 60 筆（`server.py:2125`）。要把「最近 N 張」改成「完整歷史」，第一步是前端分頁／展開，**不需要新資料庫**。
3. `[事實]` 三種重用語意並存：`正向套用`（整組替換正向標籤＋補充描述）、`狀態還原`（再含 Negative／LoRA）、`分類替換`（Model B：**歷史為基底、目前為替換來源，未勾分類保留歷史**）。「未選取 ≠ 刪除」在分類替換與 WD14 增量加入成立，但**不被描述成通用規則**，因為前兩者是明確的整組還原操作。
4. `[事實]` **缺少「從歷史增量加入素材」**：`Tags.addTags()` 是增量 API，但只有 WD14 路徑使用它；歷史路徑只會 `Tags.restore()` 整組替換。跨三張圖片組合角色／服裝／姿勢目前**做不到**，除非手動copy。
5. `[事實]` **目前圖片／結果圖／燈箱圖片沒有「送進 WD14」的入口**。WD14 modal 只接受本機檔案挑選、拖曳、貼上；使用者必須先下載圖片再選檔。
6. `[事實]` 歷史圖片每筆只保存 `seed/w/h/sel/extra/neg/prompt/loras/at`，**沒有保存 checkpoint、steps、CFG、sampler、張數**。因此「完整還原」名實不符（只還原文字／Negative／LoRA，生成設定保留目前值）。
7. `[事實]` ComfyUI `SaveImage` 預設會把 prompt/workflow 寫進 PNG metadata（`nodes.py:1702-1720`，除非 `--disable-metadata`），但**本專案前端完全不讀 PNG metadata**，歷史可逆性完全依賴 `ui.gallery` 的 `sel`/`extra`。使用者環境是否停用 metadata 屬 `[未驗證]`。

---

## 2. Repository、Branch、HEAD、Remote

| 項目 | 實測值（任務開始） |
|---|---|
| Repository | `C:/ComfyUI/simple_ui`（唯一本專案 repo；未碰 `ComfyUI_windows_portable\ComfyUI\.git`） |
| Branch | `main` |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin  https://github.com/Sid-1996/sid-comfyui-simple-ui.git`（fetch/push 同一個） |
| 與遠端差異 | `git rev-list --left-right --count HEAD...origin/main` → `0  0`（同步） |
| Staged | `git diff --cached --stat` → 空 |

---

## 3. 開始前 Git 狀態

`git -C C:\ComfyUI\simple_ui status --porcelain=v1 -uall` 共 **41 筆**：

**Tracked modified（5）**

| 檔案 | 狀態 |
|---|---|
| `AGENTS.md` | M |
| `README.md` | M |
| `devtools/README.md` | M |
| `devtools/reports/README.md` | M |
| `devtools/reports/lora-oauth-s1-design.md` | M |

**Untracked（既有使用者工作，全部保留）**

- `devtools/reports/amora-lora-ab-20261126/`（含 compare/history/image/summary/verification/workflow 等檔）
- `devtools/reports/lora-ab-20261126/`（含 compare/history/image/run_summary/workflow 等檔）
- `devtools/reports/documentation-deprecation-audit-2026-11-28.md`
- `devtools/reports/documentation-modernization-2026-11-28.md`

`git status -sb` 顯示 `## main...origin/main`，無 ahead/behind。上述皆為**任務前既存**修改，本任務未覆蓋、未整理、未清理。依 AGENTS 禁止事項，未讀取 A/B 原始資料目錄內容（只列路徑）。

---

## 4. AGENTS.md 閱讀及遵循情況

| 檔案 | 行數 | 處理 |
|---|---|---|
| `C:\ComfyUI\AGENTS.md` | 303 | 完整讀取並遵循（Git 導覽、設計約束、browser 路由、WD14 限制、server.py 多開陷阱、Token 節省規則） |
| `C:\ComfyUI\simple_ui\AGENTS.md` | 293 | 完整讀取並遵循（模組職責、API 路由表、持久化契約、Model B、禁止事項） |
| `C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\AGENTS.md` | — | 存在但属**上游 ComfyUI**，依根 AGENTS 明確忽略，未讀取其內容 |

遵循重點：只認 `C:\ComfyUI\simple_ui\.git`；未搜尋 `.git` 遞迴；未做 Git 寫入；未 sync/index CodeGraph；未 Touch localStorage；未連正式 7860／8188；未操作 WD14 Worker。

---

## 5. CodeGraph 索引狀態

`codegraph status`（在 `C:\ComfyUI\simple_ui` 執行）：

```
Files: 47 / Nodes: 1,631 / Edges: 7,201 / DB Size: 9.68 MB
Backend: node:sqlite (full WAL)
✓ Index is up to date
```

- `[事實]` 索引**不過期**，高於相關舊報告的快照（例如 `prompt-source-ux-research.md` 記錄當時 35 files、pending 11 Added / 8 Modified）。本次所有 `codegraph explore` 結果可直接採用，並再用 직접讀檔交叉核對。
- `[事實]` 索引涵蓋 JS／Python／yaml，不含 `assets/`；`devtools/reports/*.md` 非索引標的，故以 Read 直接查閱。
- 本任務**未**執行 `codegraph sync` / `index`（唯讀約束）。

---

## 6. 現有歷史圖片資料流（生成 → 保存 → 讀取 → 顯示）

### 6.1 生成與快照 `[事實]`

- `app.js::generate()`（952–1110）流程：`Tags.syncFromStorage()` → 防呆自動配一組 → `ensureComfy()` → `verifySelectedLoras()` → `snapshotNow()` → `wf(o)` 送 `/comfy/prompt` → `waitFor(pid)` 輪詢 `/comfy/history/<pid>` → 讀 `hist.outputs["7"].images`。
- `app.js::snapshotNow()`（328–357）一次取齊：`Tags.snapshot()`（`[{t,w}]` 深拷貝）、`composeCurrentPrompt()` 的 `pos/neg/posHash/promptModel/entries`、ExtraRaw、ckpt、w/h/n、steps、cfg、seed、`loraSnapshot()`。`payload` 與歷史記錄同一快照，不在流程中混用不同時間點。
- 每次生成產生 `genId`（診斷用）與 `fileTag = crypto.randomUUID()`（檔名身份用，避免刪最新圖後 ComfyUI 重用同名檔 causing 身份碰撞，984–989）。

### 6.2 歷史記錄格式 `[事實]`

`app.js:1067–1079`：

```js
{
  url: "/comfy/view?filename=...&subfolder=...&type=output",
  filename, seed, w, h,
  sel: selSnap,          // [{t,w}] 完整深拷貝
  extra: extraSnap,      // extraRaw：原始輸入（可能中文）
  neg: negSnap,          // trim 過的負面
  prompt: o.pos,         // 已組裝完成的完整正向字串（僅供顯示）
  loras: snap.loras,     // loraSnapshot() 結果
  at: Date.now()
}
```

- `[事實]` **未保存**：`ckpt`、`steps`、`cfg`、`sampler`、`scheduler`、`n`、`promptId`（`promptId` 只進 `ui.genLog` 50 筆環形緩衝，AGENTS 明示可丟棄）。`subfolder`/`type` 只藏在 `url` query 中，由 `itemQuery()`（`app.js:75–77`）解析；`fileKey()`（78–84）相容舊版只有 url/filename 的紀錄。
- `[事實]` 無 sidecar JSON、無檔案系統掃描、無後端歷史表。可逆性完全依賴 `sel`/`extra`/`neg`。
- `[事實]` ComfyUI `SaveImage` 預設把 `prompt` 與 `workflow` 寫入 PNG `pnginfo`（上游 `nodes.py:1702–1720`），但前端**從未讀取**；是否停用 metadata `[未驗證]`。

### 6.3 保存與 24 筆上限 `[事實]`

- `ui.gallery` 存於 `localStorage`（`loadJSON/saveJSON`，`app.js:20–26`）。
- 載入：`S.gallery = Array.isArray(...) ? S.gallery.slice(0, 24) : []`（`app.js:49`）。
- 生成後：`S.gallery = [...items, ...S.gallery].slice(0, 24)`（`app.js:1082`），新舊寫入 `saveJSON("ui.gallery", ...)`。超出 24 的舊紀錄**靜默丟失**，無備份、無提示。
- 同步刪除後也存回（`app.js:1240`）。

### 6.4 存在性同步與錯誤處理 `[事實]`

- `app.js::syncGallery()`（1213–1269）：把每筆轉成 `{filename, subfolder, type}` 送 `POST /api/check`；`j.comfy === false` 時**完全不刪**（1233）；只移除 `missing` 中的 `fileKey`；同步更新舞台、歷史列、燈箱。
- 觸發時機：開頁、window focus、每 45 秒（AGENTS §設計約束 8；CodeGraph 顯示 3 個 caller）。
- 後端 `server.py::_check_files()`（2106–2146）：`HEAD /view`；ComfyUI 沒開或連續 3 次網路錯 → `{missing:[], comfy:false}`；**只檢查 `files[:60]`**（2125）；回 `{missing, comfy, total}`。
- 錯誤圖片：結果卡與縮圖的 `img.onerror` 先 `visibility:hidden` 再 `syncGallery()`（`app.js:1174–1181`、`1199–1205`），不顯示破圖或錯誤訊息。
- 刪圖 `server.py::_delete_file()`（2179+）：路徑邊界、類型 `output`、`/view` 串流 SHA-256 比對；`OUTPUT_DIR` 未設定回 409，圖片與紀錄都保留。

### 6.5 UI 顯示 `[事實]`

- `renderHistory()`（1185–1206）：把所有 `S.gallery`（≤24）渲染到 `#histBar` 水平條（`index.html:155`），每筆含縮圖 `<img loading="lazy">` 與 `×` 刪除鈕；**沒有「查看更多」按鈕、沒有日期分組、沒有搜尋框**。
- `renderResults()`（1154–1183）：只顯示本次生成批次（1 或 4 張）；每張有「放大／下載／同種子／正向套用／狀態還原／刪除」。
- `openLightbox(list, index)`（1274–1279）以 `S.lbList = list` 承載；`paintLightbox()`（1281–1300）只顯示 `w×h · seed · filename`、`1 / N` 計數；`lbStep()`（1302+）與 `←/→` 切圖；**燈箱內不顯示 Prompt 內容**。
- 燈箱按鈕（`index.html:274–282`）：`lbDownload / lbSeed / lbPrompt / lbRestore / lbApply / lbDel / lbClose`。**沒有 WD14 入口**。
- 差異按鈕在 `app.js:4214–4243`（結果卡）與 `4256–4266`（燈箱）綁定；`#lbApply` → `caOpen(S.lbList[S.lbIndex])`。

---

## 7. 歷史圖片 API 與前端實作分析

### 7.1 後端路由清單 `[事實]`（`server.py::do_GET` 1792–1836、`do_POST` 1837–1870）

| Method | 路徑 | 用途 |
|---|---|---|
| GET | `/`、`/comfy/*`、`/ws`、`/open-output` | 靜態頁、ComfyUI 代理、WS 隧道、開輸出資料夾 |
| GET | `/api/status` `/api/loras` `/api/lora-meta` `/api/civitai/status|search|version|key/status` | 狀態、LoRA、Civitai |
| POST | `/api/check` `/api/delete` `/api/reverse` `/api/output-dir` `/api/civitai/key|key/test|key/remove` `/start-comfy` | 存在性、刪圖、WD14、輸出目錄、金鑰、啟動 |

**關鍵：`沒有 /api/history`。** `[事實]` 後端完全不列舉輸出圖片，也不知道 `ui.gallery` 內容。Civitai 搜尋雖有 `cursor` 分頁，但那是模型搜尋，與歷史無關。

### 7.2 限制與分頁現況 `[事實]`

| 項目 | 現況 |
|---|---|
| 排序 | `ui.gallery` 陣列順序＝新→舊（`[...items, ...gallery]`） |
| 筆數限制 | 前端 24（`app.js:49/1082`）；後端 `/api/check` 60（`server.py:2125`） |
| 分頁／游標 | 無 |
| 日期篩選 | 無（虽有 `at` 欄位） |
| Prompt 搜尋 | 無（`#search` 是**標籤庫**搜尋，`index.html:52`） |
| 檔名搜尋 | 無 |
| 圖片與 metadata 分離 | 圖片存在性走 `/api/check`，metadata 在 localStorage——**已分離** |
| 快取 | 無 |
| 大量圖片效能 | 目前受 24 限制而安全；直接放大會同時撞 DOM 與 `/api/check` 60 上限 |

### 7.3 從「最近 N 張」到「完整歷史」的最小安全改動 `[推論]`

**方案 0（推薦第一步，後端零改動）**：在前端把 24 上限改成「初始顯示 N（例如 24）＋『展開全部』」，資料源仍是 `ui.gallery`。需要同步處理：`/api/check` 只查 60 → 展開後把請求切成每批 ≤60，或先只展開 UI 而圖片存在性維持現況（舊圖本就不會被誤刪，只是不驗證）。这是「完整歷史」在 **localStorage 容量內**的完整呈現，不需新 API、不需遷移。

**方案 1（資料超出 localStorage 時）**：新增 `GET /api/history?cursor=&limit=`，由後端唯讀列舉 `OUTPUT_DIR` 並以 `{filename, subfolder, type, at?, metadata?}` 回傳。需注意：ComfyUI 沒有可靠目录列表 API，需 filesystem 扫描 + 路徑邊界 + 白名單，安全成本明顯；且無法自動取得每張圖的 `sel/extra`（那些只在 localStorage），除非同時把 `ui.gallery` 的 metadata 搬到後端——那就是新資料契約，應視為 P2。

**Offset vs Cursor** `[推論]`：Offset 在「生成會把新資料 prepend」的場景下會因插入而重複／漏項；Cursor（以 `at` 降冪 + `filename` tie-break）穩定，且與現有陣列順序相容。**結論：先做方案 0；真需要伺服器分頁時選 cursor，不要一開始就上資料庫。**

---

## 8. 八種使用情境逐一分析

### A. 角色創作（從歷史取角色設定，保留角色，換服裝／姿勢／場景）

1. **使用者目的**：把舊圖的角色拿來，換衣服、換動作、換背景。
2. **現有操作路徑**：燈箱 → `正向套用`（`reuseTextPrompt`）或 `狀態還原`（`reusePrompt`）→ 手動刪改；或 `分類替換`（`caOpen`）勾 `character`。
3. **程式碼依據**：`reuseTextPrompt` app.js:1477–1500；`reusePrompt`/`commitReuse` 1456/1427；`caPlanApply` 1636；`caInfo` 1522；`TagCategories` `character` 分類。
4. **已能完成**：完整取回 `sel`/`extra`/`neg`/LoRA；分類替換提供「移除／加入」預覽與逐項取消；Model B 下未勾分類保留歷史。
5. **無法完成**：**沒有一鍵「只取出角色」**。`character` 分類混有髮型、髮色、眼睛、人數、獸耳、年齡（`history-prompt-category-apply-investigation.md` §3.2 實證）；角色專名服裝在 `clothing`（cosplay、角色專屬服裝），只換 character 會留下衝突。
6. **操作風險**：一鍵全換 character 會連髮色／眼色一起毀掉；完整還原若歷史 `loras:[]` 會清空目前角色。
7. **建議方向**：把「保留角色」做成**預覽中的分層勾選**（專名預勾、通用特徵預設不勾），沿用既有 `caRoleGroup()` / `caBuildCandidates()`，不要新增頂層分類。
8. **是否需新欄位／API**：不需要新 API；若要精準角色專名，未來可加標籤 metadata（不是本階段）。

### B. 構圖迭代（找到滿意構圖，只換角色）

1. **目的**：保留歷史的姿勢／構圖／背景／服裝，把角色換成目前的。
2. **路徑**：燈箱 → `分類替換` → 只勾 `character` → 預覽 → 確認。
3. **依據**：`caPlanApply()`（1636–1689）從 `hist` 建立 `result`，只移除被勾選的 history key；`caCurrentPlan()`（1737）= `caPlanApply(CA.it.sel, Tags.snapshot(), ...)`；`caCommit()`（1911）單次 `Tags.restore(plan.nextSel)`。
4. **已能完成**：**「未選取分類確實保留歷史內容」成立**——`result` 以 hist 為基底，`removeSet` 只含被勾的候選。這是 Model B 的核心，必須保留。
5. **無法完成**：Model B 語意下，結果会保留歷史服裝；若使用者心裡想的是「保留目前服裝、只換角色」，那是 Model A，現行**不支援且不應改**。另外 `composition` 只有 90 個標籤，光影詞在 `style`／前端「構圖&光影」，所以「只換構圖」不等于換光影。
6. **風險**：把 Model B 誤當 Model A 理解；角色專屬服裝殘留造成「角色 B + 角色 A 的衣服」。
7. **建議**：在分類替換視窗固定一句「以這張舊圖為底；沒勾的保留這張圖的內容」，並在角色相關服裝旁顯示警示（既有 `caGroupNote` 可沿用）。
8. **新欄位／API**：不需要。

### C. 圖片反推（選當前圖片，WD14 取候選標籤）

1. **目的**：對目前／剛生成的圖做 WD14，挑標籤加入 Prompt。
2. **路徑**：按 `btnReverse` → revModal → 選檔／拖曳／貼上 → `反推標籤` → 勾候選 → `加入目前提示詞`。
3. **依據**：`rvRun()`（3785–3827）送 `POST /api/reverse`（dataUrl, threshold 0.35, character_threshold 0.85, model）；`server.py::_reverse/_reverse_inner()`（2310/2339）；`rvSplitPicked()`（3529）、`rvMergePrompt()`（3502）、`rvBuildApplyPlan()`（3555）、`rvUpdateApply()`（3575）、`rvApply()`（3924）；`rvCatOf()`（3614）用 `TagCategories.of()`，缺失退回 `other`；`rvExplain()`（3691–3713）處理 503 `WD14_NOT_CONFIGURED`、429 `BUSY`、`WORKER_ERROR`、逾時、格式／大小錯誤；`rvDownscale()`（3715）最長邊 1024 自動縮。
4. **已能完成**：候選分類顯示、多選／全選／清空、known/unknown/duplicate 預覽、**增量加入**（`Tags.addTags()` 不清空）、未知詞附加 `#pos` 不去重複覆蓋、Rating 只顯示不入提示詞、離線時白話提示且基本生圖不受影響。
5. **無法完成**：**沒有「反推目前圖片／結果圖／燈箱圖」按鈕**。圖片只能從本機檔案挑選或貼上；使用者必須先把圖下載。候選只存在 `RV` 記憶體，不持久化。
6. **風險**：`RV.picked` 故意不清空（`rvApply` 3948），再按加入會因去重而略過、不會重複；跨分頁改 `#pos` 時 commit 按最新狀態計算，初始預覽可能漂移（`prompt-visual-diff-preview.md` §7 已記錄）。
7. **建議**：在結果卡與燈箱加一顆「反推這張」，用既有 `/comfy/view` 取得 bytes → dataURL → 帶入 `RV.dataUrl` 並開 revModal，**純前端、不需新 API**。
8. **新欄位／API**：不需要；WD14 本身是選用功能，退化路徑已完整。

### D. 跨圖片素材組合（分別從三張歷史圖拿角色／服裝／姿勢）

1. **目的**：A 圖的角色 + B 圖的服裝 + C 圖的姿勢。
2. **路徑**：目前只能手動：逐張開燈箱 → 正向套用 → 手動copy標籤；或把圖下載後跑 WD14 再逐批加入。
3. **依據**：`Tags.addTags()`（`tags.js` 增量 API，WD14 用）vs `Tags.restore()`（`tags.js` 整組替換，歷史用）；`caPlanApply()`（1636）每次都從**所選歷史圖的完整 `sel`** 重建。
4. **已能完成**：單張內多分類混合；`caNorm`／`normKey` 去重；預覽列出衝突項供人工判斷。
5. **無法完成**：**不支援多來源增量組合**。第二次對 B 圖做分類替換時，基底會變成 B 圖的完整 `sel`，A 圖的角色會被換掉——這是 Model B 的設計語意（「以這張舊圖為底」），不是 bug，但無法達成此情境。
6. **風險**：誤以為「未勾分類保留目前」；其實分類替換保留的是**歷史**。
7. **建議**：新增一個**與 Model B 明確不同的操作**「加入這張圖的素材（角色／服裝／姿勢）」，內部用 `Tags.addTags(historySel.filter(...))`，Preview 顯示新增／略過／可能衝突。不要改 `caPlanApply`，不要推翻 Model B。
8. **新欄位／API**：不需要新 API；不需新欄位。

### E. 歷史回收（找回幾天／幾週前的成功作品）

1. **目的**：瀏覽完整歷史、依日期或 Prompt 找舊圖。
2. **路徑**：目前只有 `#histBar` 最多 24 張水平縮圖；沒有「全部歷史」、日期、搜尋、檔名搜尋。
3. **依據**：`renderHistory()`（1185–1206）；`app.js:49/1082` 24 截斷；`server.py` 無 `/api/history`；`#search`（`index.html:52`）是標籤搜尋，不是歷史搜尋。
4. **已能完成**：最近 24 張瀏覽、燈箱切圖、完整還原／正向套用、用同種子（`reuseSeed` 1322）。
5. **無法完成**：第 25 張以前的紀錄在 UI 中不可及且已被 localStorage 覆蓋；ComfyUI `/history/<pid>` 只保存啟動以來的記憶體紀錄，而 simple_ui 沒把 `promptId` 存進 gallery（只在 `ui.genLog` 50 筆環形緩衝），**無法靠 ComfyUI 重建舊歷史**。
6. **風險**：使用者誤以為歷史永久保存；`/api/check` 60 上限在展開後會讓第 61 筆之後不驗證。
7. **建議**：P0 先做「展開全部」（只讀 `ui.gallery`，零後端）；P1 用既有 `at/prompt/sel/extra/filename` 做日期分組與搜尋；唯有超出 localStorage 才評估 P2 後端列表 API。
8. **新欄位／API**：日期與搜尋**不需要**新欄位（`at`、`prompt`、`extra`、`sel`、`filename` 已在）；後端完整歷史才需要新 API 與資料遷移。

### F. 作品延伸（從成功作品延伸多版本）

1. **目的**：辨識來源圖、找回上一版、追蹤版本關係。
2. **路徑**：目前靠記憶＋「用同種子」＋重新還原。
3. **依據**：gallery item 有 `at/filename/seed/prompt/sel`（`app.js:1067–1079`）；`reuseSeed()`（1322）；`fileTag` UUID（984–989）避免檔名碰撞。
4. **已能完成**：用同種子重現、還原當時文字狀態。
5. **無法完成**：**沒有 `parent`／版本欄位**，沒有版本樹，無法知道新圖是從哪張延伸。
6. **風險**：`fileTag` 解決碰撞但不解决血緣；`genLog` 會被覆蓋，不能當長期關聯來源。
7. **建議**：新增可選 `parent`（記録來源 `filename`+`at` 或 `fileTag`），在「從歷史重用後生成」時寫入；缺欄位視為獨立作品。**這是本報告少數真正需要新資料欄位的项目**，但可向後相容、無需遷移。
8. **新欄位／API**：需要 1 個可選欄位；不需要 API。

### G. 風格探索（保留角色，只換畫風／光影／色調／品質詞）

1. **目的**：保留角色，換 style、lighting、color、quality。
2. **路徑**：`分類替換` 勾 `style`；或手動切 `#q` 品質開關。
3. **依據**：`TagCategories` `style`（141，混品質詞與光影詞，`tag_categories.js:8-19` + 調查報告 §3.2）；`QUALITY_WORDS`（`prompt_core.js:5-9`，10 個）；`derivePromptModel()` 只在 `qualityTags===true` 時加**前 3 個**（72–76）；`isQualityWord()`（125）；`tags.js:431` 在非進階模式隱藏品質詞；`caBuildCandidates()`（1589）對明確勾選的分類預設全勾（1625）。
4. **已能完成**：品質詞是 Composer 獨立 entry（不進 `sel`），開關可用；Model B 下未勾 `style` 時歷史品質／光影都保留。
5. **無法完成**：**`style` 分類無法乾淨分離品質／光影／色調**；「色調」沒有分類。品質開關只控制 3 個系統詞，**不會移除已明確選進 `sel` 的品質詞**（但那些詞在非進階模式被隱藏，使用者可能找不到來取消）。
6. **風險**：勾 `style` 會把該分類內品質詞與光影詞一起換掉；關掉品質開關後外觀可能看似不變（sel 內品質詞還在），造成誤解。
7. **建議**：在分類替換預覽中，把 `QUALITY_WORDS` 從 `style` 候選分出「品質詞」子群，提供 keep/replace；光影用既有 `tags.js` 的 `LIGHTING` 集合分群。不新增頂層分類、不改 Model B。
8. **新欄位／API**：不需要。

### H. Prompt 比較（比較歷史 Prompt 與目前 Prompt）

1. **目的**：看共同內容、歷史獨有、目前獨有、套用後結果。
2. **路徑**：目前**只能在確認 modal 裡被動看到**：`正向套用`／`狀態還原`／`分類替換` 的預覽。
3. **依據**：`buildPositiveReusePlan()`（1362–1386）算出 `added/removed/retained/weightChanges`；`positiveReusePreview()`（1410–1425）輸出「目前 Positive / 套用後 Positive / 新增 / 移除 / 保留 / 權重變更 / 補充描述」；分類替換有「分類套用後 Positive」結果區（`prompt-visual-diff-preview.md` §4）；`showPromptModal()`（2073–2096）只顯示目前完整Prompt，無並排比較。
4. **已能完成**：在完整還原／正向套用 modal 中，**共同（retained）／歷史獨有（added）／目前獨有（removed）／套用後結果**都已可見；這是「分類 Diff + 文字 Diff」的混合，比純文字 diff 更符合標籤語意。
5. **無法完成**：**沒有「不進入套用流程的純比較」入口**；沒有跨全部分類的總覽；沒有字級 highlight。
6. **風險**：`positiveReusePreview` 讀的是開視窗時的 plan；分類替換 commit 會重新算 `caCurrentPlan()`，跨分頁改動可能讓預覽與結果不同。
7. **建議**：在燈箱加唯讀「比較」按鈕，直接重用 `buildPositiveReusePlan()` + `positiveReusePreview()`（**不接 commit**）；補充分類層級摘要（用 `caInfo`）。文字 Diff 只用於 freetext，分類 Diff 用於標籤。不需新 API。
8. **新欄位／API**：不需要。

---

## 9. A3 標籤系統審查

### 9.1 模組與職責 `[事實]`

| 檔案 | 職責 | 關鍵位置 |
|---|---|---|
| `tag_categories.js` | 10 類 `CATEGORIES`（`character/clothing/body/pose/expression/composition/background/style/adult/other`，8–19）；`MAP` 約 10,959 筆；`of()`（10990–10992，未知→`other`）；`has()`（10994–10996，區別「詞表內 other」與「未知」）；`Object.freeze`（10998） | 全文 |
| `tags.js` | CATS（10 行「常用」含品質詞）、`state`（260）、`tagAlts()`（286–292，含 `/` 同義）、`save()`（294–304）、`renderCats()`（351）、`renderTags()`（422–439）、`commit()`（607–618）、`addTags()`（增量）、`restore()`（整組＋切 manual）、`clear()`（1074–1081）、`learn()`（1107–1112） | 全文 |
| `prompt_core.js` | `QUALITY_WORDS`（5–9）、`normalizeText`（12）、`translateWithFragments`（26–44）、`derivePromptModel`（46–88）、`parseNegative`（90–115）、`compose`（129–157）、`isQualityWord`（125） | 全文 |
| `app.js` | `composeCurrentPrompt()`（316–324）、`snapshotNow()`（328–357）、`showPromptModal()`（2073–2096）、CA／RV／history planner 與 commit | 全文 |

### 9.2 搜尋、顯示、選取、分類切換 `[事實]`

- `#search`（`index.html:52`）只搜尋標籤庫：`renderTags()` 以 `x.e/z/c` 比對（`tags.js:435`），與歷史搜尋無關。
- 分類按鈕 `renderCats()` 顯示「可選 N／全部 N」，由 `availableCount()`（324）計算；品質詞在進階模式關閉時不計入可選數。
- 品質詞在進階模式關閉時**完全不顯示**（`tags.js:431`）；18+ 關閉時成人標籤完全不顯示（433）。
- `commit()`（607–618）：auto 模式 `sortSel()` 排序；manual 模式保留順序；`addTags()` 追加尾端。
- `save()`（294–303）寫 `sel/combos/adult/showEn/ui.moreCats/ui.selSortMode/ui.learnedTags`——**舊 key 格式未變**。

### 9.3 目前 Prompt 與標籤狀態同步 `[事實]`

- `composeCurrentPrompt()`（316–324）= `Tags.snapshot()` + `#pos`（`ui.extra` freetext）+ `S.settings` + LoRA → `derivePromptModel()` → `compose()`。`#pos` **不是**完整 Prompt，而是補充描述；完整結果只在「完整提示詞」modal 顯示。
- `syncSharedState()` / `SHARED_KEYS`（374+）做跨分頁唯讀同步（只讀 localStorage → 更新 UI，不寫回），避免寫入迴圈；`#pos` 編輯中有保護（`syncExtraFromStorage()` 376–389，focus 時不覆蓋）。

### 9.4 分類套用 planner / preview / commit `[事實]`

- 純資料區塊從 `app.js:1509` `CATEGORY_APPLY_PLANNER_START` 開始。
- `caNorm`（1515）、`caWeight`（1518）、`caInfo`（1522，`has` 判斷未知）、`caRoleGroup`（1566）、`caGroupNote`（1576）、`caBuildCandidates`（1589–1635）、`caPlanApply`（1636–1689）、`CA` state（1722）、`caCurrentPlan`（1737）、`caExtraResult`（1741，keep/replace/merge）、`caOpen`（1750，重設 `extraMode:"keep"`／`role:false`）、`caOnClick`（1862）、`caOnChange`（1892）、`caCommit`（1911–1928）。
- `caCommit`：**只有標籤真的變動才 `Tags.restore(plan.nextSel)`**（單次提交，避免只改補充描述時連排序模式被改）；`extraMode !== keep` 才寫 `#pos`/`ui.extra`；最後關 modal 與燈箱。
- Model B 方向由 `caCurrentPlan()` = `caPlanApply(CA.it.sel, Tags.snapshot(), ...)` 固定；與 A3-R2 §1.4 D4 一致。歷史分類套用調查報告曾建議 Model A，但已被 A3 決策覆蓋（A3-R2 §1.4 明確「不得改回 Model A」）。**本報告不推翻該決策。**

### 9.5 歷史／WD14／Quality／LoRA 的資料來源關係 `[事實]`

- 歷史 Prompt 來源：`ui.gallery[].sel/extra/neg/prompt`；WD14 來源：`RV.general/character`（不持久化）；兩者都經 Composer 前的操作寫回目前 `sel`/`#pos`。
- WD14 known tag → `Tags.addTags()`（增量）；unknown → `#pos`（`rvSplitPicked`/`rvApply`）；Rating 只顯示。
- Quality：`S.settings.quality` → `derivePromptModel` 加入前 3 個 `QUALITY_WORDS`；`isQualityWord()` 用完整 10 個集合；兩者**不同集合但同源**，這是刻意設計（`prompt-tag-system-a3-r2-ux-design.md` §1.4 R1 修正）。
- LoRA／Trigger：`loraSnapshot`（744–752）保存 `personalTriggers/autoTrigger/noTriggerNeeded`；`loraTokensFromSnapshot`（757–771）跳過 `autoTrigger:false`；Composer 把 trigger 轉成 `lora-trigger` entry 並以 `disabled:true` 標記（60–71），`compose` 過濾 disabled（141）。作者建議不進快照／歷史。

### 9.6 五種操作是否應成為共通創作操作模型 `[推論]`

| 操作 | 現況 | 評價 |
|---|---|---|
| 1. 選取（加入標籤） | 標籤點選 `commit()`；WD14 `addTags()` | ✓ 已存在，語意一致 |
| 2. 取消（移除標籤） | 標籤再點；分類替換 plan 的 remove | ✓ 存在，但「移除」只在分類替換流程中可預覽 |
| 3. 新增（從其他來源增量加入） | WD14 ✓；**歷史 ✗**（只有 restore／replace） | ✗ 缺口：應補「歷史增量加入」，重用 `addTags()` |
| 4. 替換（替換指定分類） | 分類替換 ✓ Model B | ✓ 已存在，須維持方向 |
| 5. 保留（不修改既有內容） | 分類替換未勾分類保留**歷史**；WD14 保留既有；正向／完整還原保留 LoRA／Neg／設定；`extraMode:keep` | ✓ 存在，但**語意隨操作不同**，必須在 UI 明說「保留的是誰的內容」 |

**「未選取 ≠ 刪除」確認** `[事實+推論]`：在**分類替換**與 **WD14 加入**成立（未勾分類／已存在標籤都不動）；在**正向套用／完整還原**不成立，但那是明確的「整組還原」操作而非逐分類選擇，且確認視窗已列出範圍。因此不應把「保留」當成全域隱含規則，而應把它做成**每種操作各自的明示選項**。`prompt-source-ux-research.md` 的「方向 A：共用來源／目標／結果摘要」正符合此原則——共用的是視覺語法，不是套用語意。

### 9.7 分類不足的具體案例與建議（不直接擴增分類）`[推論]`

| 案例 | 問題 | 建議（用既有資料） |
|---|---|---|
| 角色 | `character` 含髮／眼／人數；角色專名服裝在 `clothing` | 在預覽用 `caRoleGroup()` 分「專名（預勾）／通用特徵（不勾）／跨分類服裝（警示）」 |
| 構圖 | `composition` 90 個；光影在 `style`；前端「構圖&光影」拆 comp/light | 在同一分類預覽內分「構圖／光影」子群，用 `tags.js` 既有 `LIGHTING` 集合 |
| 成人 | `adult` 不包辦；`large breasts` 在 `body`、`lingerie` 在 `clothing` | 提示「只換成人不等於換掉全部成人內容」，提供連動勾選（進階） |
| 品質 | 品質詞與光影同在 `style`；`#q` 只控制 3 個系統詞 | 把 `QUALITY_WORDS` 從 `style` 候選分出為獨立「品質詞」子群 |
| other | `of()` 對未知回 `other`，2,554 個 MAP other + 6 個前端 alias 未知 | 維持現況：`caBuildCandidates` 的 `needsOther` 需明確勾 `other` 才出現，且預設不勾——这是正確保護，不要改成自動 |

---

## 10. Model B 分類套用審查

- `[事實]` 方向：`caCurrentPlan()` 的 `historySel = CA.it.sel`（基底）、`currentSel = window.Tags.snapshot()`（替換來源），與 A3-R2 §1.4 D4「Model B 固定」一致。
- `[事實]` 未勾分類：`caPlanApply()` 的 `result` 從 `hist` 逐一 push，只有 `removeSet` 中的 key 被排除；**未勾分類保留歷史內容**。
- `[事實]` 候選分層：`caBuildCandidates()` 的角色模式（`roleActive` 需 `character` 被勾）中，專名 `name-certain` 預勾、通用特徵不勾、跨分類 `cross-*` 不勾、`unknown`/`other` 不勾（1612–1626）。
- `[事實]` 權重：以 `caWeight()`（有限正數否则 1）比較，`weightChanges` 只在預覽顯示，commit 仍送原始 `{t,w}`。
- `[事實]` 補充描述：`CA.extraMode` 預設 `keep`；`replace/merge` 才寫入；與 tag planner 分開（`caExtraResult` 1741、1899–1901）。
- `[事實]` 不碰 Negative／LoRA／生成設定（相關測試 `category_apply_test.mjs` / `category_apply_ui_test.mjs` 明確鎖定）。
- `[推論]` 與 D 情境的張力：Model B 的基底是「單張歷史圖的完整 sel」，因此**天然不適合跨圖片增量組合**。正確解法是新增一個獨立操作，不是修改 Model B。

---

## 11. WD14 工作流審查

- `[事實]` 資料流：revModal 選檔／拖曳／貼上 → `rvPick()`（3737，格式／容量／縮圖）→ `rvDownscale()`（3715，最長邊 1024）→ `rvRun()`（3785）送 base64 → `server.py::_reverse()`（2310）→ Worker → `RV.general/character/rating/timing` → `rvRender()` → 勾選 → `rvUpdateApply()` 預覽 → `rvApply()`（3924）用 `rvBuildApplyPlan()` 的同一份 plan 提交。
- `[Fact]` Preview 與 Commit 共用純資料 planner（`rvBuildApplyPlan` 3555），`rvApply` 不再重算 merge（`prompt_integration_contract_test.mjs` 鎖定）。
- `[事實]` 退化：`rvExplain()`（3691–3713）把 `WD14_NOT_CONFIGURED` 轉成「尚未安裝…基本生圖不受影響」；429 顯示忙碌；`WORKER_ERROR` 分資源不存在／暫時故障；逾時、格式、大小各有白話訊息。後端 503 `WD14_NOT_CONFIGURED`（`server.py:2398`）與 429 `BUSY`（2330） separating 故意區分。
- `[推論]` 最大 UX 缺口不是 WD14 本身，而是**入口**：目前圖片／結果圖／燈箱圖都無法直接送進去（見 C 情境）。

---

## 12. LoRA 與生成設定完整性審查

| 項目 | 現況 `[ fact ]` |
|---|---|
| LoRA 名稱／權重 | `loraSnapshot()`（744–752）保存 `name/display/strength/personalTriggers/autoTrigger/noTriggerNeeded`；`loraApplyToWorkflow()`（774–799）依 `loraEnabled` 順序串接，共用 CLIP 鏈 |
| Trigger Words | 快照保留**所有** personalTriggers；`autoTrigger:false` 由 Composer 標 `disabled:true`（`prompt_core.js:68`）過濾，不從資料刪除；`loraTokensFromSnapshot()` 只是生成時的過濾 |
| autoTrigger | 缺欄位視為 `true`（`it.autoTrigger !== false`，750） |
| 多 LoRA 順序 | 依 `S.loras` 順序，快照保留順序 |
| 缺 `loras` vs `loras: []` | `buildReusePlan()` 用 `Array.isArray(item.loras)` 區分（1334）；缺欄位 → `keep`（保留目前）；空陣列 → `replace` 且清空（`buildReusePlan` 1356–1358、`commitReuse` 1444–1450） |
| 清空目前 LoRA 風險 | 完整還原遇到歷史 `loras:[]` **確實會清空目前 LoRA**，但確認 modal 明列「將清空」並逐筆顯示的名稱／權重（`reusePrompt` 1466–1470） |
| 原子性 | `commitReuse()`（1427–1454）先 `LoraMigration.saveState()` 成功才改 Tags/Pos/Neg/LoRA；失敗即中止 |
| Negative | `negAction` 由 `hasOwnProperty("neg") && typeof === "string"` 判斷（1352）；空字串 → clear；缺欄 → keep。`reuseTextPrompt` 只在同一非空 neg 時覆蓋 |
| Seed／生成參數 | gallery 只存 `seed/w/h`；**steps/cfg/ckpt/sampler/n 都沒存**。`reuseSeed()`（1322）只還原 seed |
| 責任分離 | `reuseTextPrompt`（正向）不碰 LoRA/Neg/設定；分類替換不碰 LoRA；完整還原才碰 LoRA/Neg——分離清楚，`prompt-source-ux-research.md` §4 有相同結論 |

`[推論]` 主要風險是**名稱**：「還原已保存的提示詞狀態」與「生成設定保留」並列，但使用者可能預期Steps/CFG/模型也還原。建議文案改為「還原文字、Negative 與角色（生成設定保留目前值）」，或未來把設定也存進 gallery（新欄位，需相容性評估）。本任務不改任何行為。

---

## 13. 建議整體 UX 工作流

### 13.1 三個入口匯入一致的 Prompt 編輯流程 `[推論]`

共同結尾都是：`sel`（標籤列）＋ `#pos`（補充描述）＋ `neg` ＋ `loras` → `composeCurrentPrompt()` → 唯一 `PromptComposer.compose()` → 生成。差異只在**寫入方式**：選取／取消（直接）、增量新增（`addTags`）、替換分類（Model B plan）、保留（明確不寫）。

### 13.2 完整使用者操作流程圖（Mermaid）

```mermaid
flowchart TD
    Start([開始：目前 Prompt = sel + #pos + neg + LoRA]) --> Entry{選擇入口}

    Entry -->|入口 A 歷史圖片| Hist[histBar 最近24張／展開全部]
    Hist --> Pick[點縮圖 → 燈箱<br/>看 w×h・seed・檔名]
    Pick --> OpA{想怎麼用?}
    OpA -->|正向套用| Pos[buildPositiveReusePlan<br/> preview: 新增/移除/保留/權重]
    OpA -->|狀態還原| Full[buildReusePlan<br/> + Negative + LoRA replace/keep/clear]
    OpA -->|分類替換 Model B| CA[caOpen → 勾分類/候選<br/>歷史為底・目前替換・未勾保留歷史]
    OpA -->|新增：歷史素材| Inc[Tags.addTags 增量<br/>去重・衝突預覽]
    OpA -->|比較（唯讀）| Cmp[positiveReusePreview<br/>不 commit]
    OpA -->|反推這張| ToRV[取得 /comfy/view bytes<br/>→ dataURL]

    Entry -->|入口 B 目前圖片| Cur[結果卡 / 燈箱 / 本機選檔]
    Cur --> ToRV
    ToRV --> RV[rvRun → /api/reverse → WD14]
    RV --> PickCand[勾候選 → rvBuildApplyPlan preview]
    PickCand --> AddCand[rvApply → addTags / #pos 增量]

    Entry -->|入口 C 目前 Prompt| Now["#search 標籤庫 + 點選/取消<br/>分類管理 + #q 品質開關"]
    Now --> CmpNow[與歷史比較 / 指定分類替換]

    Pos --> Preview[確認前預覽：寫入目標・移除/加入・覆蓋欄位]
    Full --> Preview
    CA --> Preview
    Inc --> Preview
    AddCand --> Preview
    Cmp --> Preview
    CmpNow --> Preview
    Preview --> Commit{使用者確認}
    Commit -->|取消| Start
    Commit -->|確認| Edit[Tags.restore / addTags + 寫 #pos/neg/loras]
    Edit --> Compose[composeCurrentPrompt → PromptComposer.compose 唯一入口]
    Compose --> Gen([唯一的「生成」主動作])
    Gen --> NewHist[gallery 新增（≤24）+ 可選 parent]
    NewHist --> Start
```

### 13.3 文字線框圖（沿用既有 modal，不開新頁面）

```text
┌ 一屏主畫面 ─────────────────────────────────────────────┐
│ 頂列：狀態 Pill（檢查/啟動）                             │
│ 左：標籤庫 [#search] [分類列] [標籤格]   ← 入口 C        │
│ 中：舞台  空 / 進度 / 結果（結果卡含「反推這張」）       │
│ 右：設定  #pos(補充描述) #neg #q ckpt w/h steps cfg seed │
│ 底：histBar 最近 24 張縮圖 [展開全部]   ← 入口 A         │
│     主動作只有 [生成]                                    │
└──────────────────────────────────────────────────────────┘

燈箱（既有 #lightbox，只加一顆「比較」與一顆「反推這張」）
┌──────────────────────────────────────────────────────────┐
│ 1 / 24   w×h · seed · filename                           │
│ [下載][同種子][比較][正向套用][狀態還原][分類替換][反推][刪除][✕] │
│                    ‹        [大圖]        ›              │
└──────────────────────────────────────────────────────────┘

共用確認 modal（#modal，z-index 101，浮在燈箱上）
┌──────────────────────────────────────────────────────────┐
│ 標題：來源 → 寫入目標：目前提示詞                        │
│ 作業：正向套用／狀態還原／分類替換(Model B)／增量加入     │
│ 摘要：移除 N · 加入 M · 保留誰的內容 · LoRA/Neg 是否動    │
│ ┌ 目前 Positive ──────┐ ┌ 套用後 Positive ────┐         │
│ │ ...                 │ │ ...                 │         │
│ └─────────────────────┘ └─────────────────────┘         │
│ 新增 / 移除 / 保留 / 權重變更 / 補充描述(keep|replace|merge)│
│ [取消]  [確認（移除 N · 加入 M）]                        │
└──────────────────────────────────────────────────────────┘
```

A3 原則維持：單屏為主、只有一個「生成」主動作、進階功能收在既有 modal／折疊區（`advBox`）、不干擾一般生圖；Prompt／LoRA／Negative／生成設定責任分離。

---

## 14. 方案比較

| 方案 | 核心 | 優點 | 缺點 | 適合 |
|---|---|---|---|---|
| 現況（24 張 + 三種獨立重用） | 不改 | 零風險 | 找不到舊圖；無增量；無比較入口 | 維持 |
| 前端展開全部 + 日期/搜尋 | 只讀 `ui.gallery` | 零後端、零遷移、立即可用 | 受限 localStorage 配額（約數十～數百筆） | **P0/P1 首選** |
| 後端 `/api/history` + cursor | filesystem 列舉 + metadata 持久化 | 真正完整歷史 | 新 API、安全邊界、metadata 搬遷、quota 轉移到磁碟 | P2 |
| 新增「歷史增量加入」操作 | 重用 `Tags.addTags` | 達成 D 情境、不碰 Model B | 需新 UI 與衝突預覽 | P1 |
| 新增 `parent` 版本欄位 | gallery schema +1 可選欄 | 達成 F 情境、可向後相容 | 需要「重用後生成」時寫入 | P2 |
| 全資料庫／版本樹 | 新 DB | 完整創作管理 | 過度工程，違反「猴子也能上手」 | 不建議 |

---

## 15. P0／P1／P2 優先級

### P0：基本工作流（找不到舊圖 + 安全重用）

| 功能 | 使用者價值 | 技術範圍／相關檔案 | API 變更 | 資料遷移 | 相容風險 | 效能風險 | 測試需求 | 優先 |
|---|---|---|---|---|---|---|---|---|
| 「展開全部歷史」（前端） | 找回第 25 張以前的圖 | `app.js::renderHistory`、`index.html:155`、`app.css` | 無 | 無 | 低（沿用 gallery 格式） | 中（DOM 增加；需分批 render） | 24→N 筆 DOM、燈箱索引、刪除同步 | 最高 |
| 重用前明確「保留誰的內容」文案 | 降低 Model B 誤解 | `app.js` 各 modal 文案／title | 無 | 無 | 低 | 無 | 抓既有 modal 字串回歸 | 高 |
| 結果圖／燈箱「反推這張」 | C 情境可直接分析 | `app.js`（取 `/comfy/view` → dataURL → `RV.dataUrl`） | 無（用既有代理） | 無 | 低 | 低（圖片 bytes） | WD14 known/unknown/去重回歸 | 高 |
| `/api/check` 分批（展開後） | 避免第 61 筆後不驗證 | `server.py::_check_files` 60 上限／前端分批 | 小（可只改前端分批） | 無 | 低 | 中 | mock 60+/批測試 | 高 |

### P1：創作效率

| 功能 | 使用者價值 | 技術範圍 | API | 遷移 | 相容風險 | 效能風險 | 測試需求 | 優先 |
|---|---|---|---|---|---|---|---|---|
| 日期分組 + Prompt/檔名搜尋 | E 情境 | `app.js`（用 `at/prompt/extra/sel/filename`） | 無 | 無 | 低 | 低（本地 filter） | filter 邊界、空結果 | 高 |
| 「加入這張圖的素材」增量操作 | D 情境 | `app.js` 新 planner → `Tags.addTags` | 無 | 無 | 中（須與 Model B 明確分開） | 低 | 去重、衝突、不覆蓋 sel | 高 |
| 燈箱「比較（唯讀）」 | H 情境 | 重用 `buildPositiveReusePlan`/`positiveReusePreview` | 無 | 無 | 低（不接 commit） | 低 | preview 不寫入、commit 不受影響 | 中 |
| 品質／光影在 `style` 內分群 | G 情境 | `app.js` CA candidates + `prompt_core.isQualityWord` | 無 | 無 | 中（預覽密度） | 低 | 分群預設勾選、單次提交 | 中 |
| 動作語意統一（選取/取消/新增/替換/保留） | 降低跨視窗學習成本 | `app.js` 文案 + 既有 modal | 無 | 無 | 中 | 無 | 三流程回歸 | 中 |

### P2：進階創作管理

| 功能 | 使用者價值 | 技術範圍 | API | 遷移 | 相容風險 | 效能風險 | 測試需求 | 優先 |
|---|---|---|---|---|---|---|---|---|
| `parent`／版本關聯 | F 情境 | gallery item +1 可選欄；生成後寫入 | 無 | 無（缺欄位視為獨立） | 低 | 低 | 舊資料缺欄位、重用後寫入 | 中 |
| 收藏／作品集 | 分類Tags收藏已有，可延伸到图片 | 新 localStorage key | 無 | 無 | 中（新 key 需隔離損壞） | 低 | 與 `ui.tagStats.fav.*` 模式一致 | 中低 |
| 後端完整歷史 + cursor | 突破 localStorage 配額 | `server.py` 新路由 + metadata 持久化 | **需要** | **需要** | 高（路徑安全、metadata 對應） | 中（磁碟掃描） | mock ComfyUI + 大量檔、cursor 穩定性 | 低（先評估） |
| 版本分支／樹 | 進階創作管理 | 新結構 | 需要 | 需要 | 高 | 中 | — | 低（過度工程風險） |

**可用現有資料直接完成**：日期（`at`）、搜尋（`prompt/extra/sel/filename`）、完整歷史（在 24～quota 內）、WD14 from current（`/comfy/view`）、增量加入（`addTags`）、比較（`buildPositiveReusePlan`）、品質分群（`isQualityWord`）。
**真正需要新資料**：跨重啟的完整歷史（後端 + metadata 持久化）、版本血緣（`parent`）、圖片收藏（新 key）。

---

## 16. 相關程式碼位置及檔案清單

| 主題 | 檔案 | 關鍵函式／行號 |
|---|---|---|
| 生成快照 | `app.js` | `generate()` 952–1110、`snapshotNow()` 328–357、`composeCurrentPrompt()` 316–324、`wf()` |
| 歷史保存 | `app.js` | gallery item 1067–1079、`slice(0,24)` 49/1082、`loadJSON/saveJSON` 20–26、`itemQuery/fileKey` 74–84 |
| 歷史 UI | `app.js` / `index.html` | `renderHistory()` 1185–1206、`renderResults()` 1154–1183、`openLightbox/paintLightbox/lbStep` 1274–1302、`#histBar` index.html:155、燈箱 270–287 |
| 同步／刪除 | `app.js` / `server.py` | `syncGallery()` 1213–1269、`_check_files()` 2106–2146、`_delete_file()` 2179+ |
| 重用 | `app.js` | `buildReusePlan()` 1330、`buildPositiveReusePlan()` 1362、`positiveReusePreview()` 1410、`commitReuse()` 1427、`reusePrompt()` 1456、`reuseTextPrompt()` 1477、`hasPositiveSnapshot()` 1502、`reuseSeed()` 1322 |
| 分類套用 | `app.js` | planner 1509+、`caInfo` 1522、`caBuildCandidates` 1589、`caPlanApply` 1636、`CA` 1722、`caCurrentPlan` 1737、`caExtraResult` 1741、`caOpen` 1750、`caCommit` 1911 |
| WD14 | `app.js` / `server.py` | `RV` 3466、`rvMergePrompt` 3502、`rvSplitPicked` 3529、`rvBuildApplyPlan` 3555、`rvUpdateApply` 3575、`rvCatOf` 3614、`rvExplain` 3691、`rvPick` 3737、`rvRun` 3785、`rvApply` 3924；`_reverse` 2310／`_reverse_inner` 2339 |
| LoRA | `app.js` / `prompt_core.js` | `loraWeight` 418、`loraSnapshot` 744、`loraTokensFromSnapshot` 757、`loraApplyToWorkflow` 774、`loraSave` 2119；Composer trigger 60–71 |
| 標籤分類 | `tag_categories.js` / `tags.js` | `CATEGORIES` 8–19、`of/has` 10990–10996；`tagAlts` 286–292、`save` 294–304、`renderTags` 422–439、`commit` 607–618 |
| Prompt 核心 | `prompt_core.js` | `QUALITY_WORDS` 5–9、`derivePromptModel` 46–88、`parseNegative` 90–115、`compose` 129–157、`isQualityWord` 125 |
| 設計依據 | `devtools/reports/` | `prompt-tag-system-a3-r2-ux-design.md` §1.4（最新權威）、`history-prompt-category-apply-investigation.md`、`history-prompt-category-apply-implementation.md`、`prompt-source-ux-research.md`、`prompt-source-ux-implementation.md`、`prompt-visual-diff-preview.md`、`a3-phase1-implementation.md`、`a3-phase1-closeout-inventory.md` |

---

## 17. 既有測試覆蓋及缺口

### 17.1 既有測試（`devtools/README.md` 為權威清單）`[事實]`

| 類別 | 測試 | 覆蓋 |
|---|---|---|
| 歷史重用 | `history_reuse_test.mjs` | 正向／完整還原分流、Negative/LoRA 欄位語意、LoRA save 失敗原子性、XSS、preview 與 commit 同源 |
| 分類套用 | `category_apply_test.mjs`、`category_apply_ui_test.mjs` | Model B、權重、去重、排序、extra keep/replace/merge、XSS、單次提交、不碰 neg／設定 |
| WD14 | `wd14_preview_test.mjs`、`wd14_ui_test.mjs`、`wd14_api_test.py`、`wd14_race_test.py`、`wd14_tmpfile_test.py`、`wd14_perf_test.py`、`wd14_ui_429_test.mjs`、`wd14_gen_test.mjs` | known/unknown/duplicate、不覆蓋 sel/#pos、Rating 不入提示詞、Worker 崩潰／競態、暫存 TTL、忙碌提示 |
| Prompt | `prompt_core_test.mjs`、`prompt_integration_contract_test.mjs` | PromptEntry、Composer 單一入口、generate snapshot、history/WD14 共用 plan |
| LoRA | `lora_core_test.mjs`、`lora_migration_test.mjs`、`lora_api_test.py`、`lora_ui_test.mjs` | 0/1/多 LoRA workflow、v1→v2 遷移 M1–M8、snapshot、UI |
| UI／統計 | `tag_stats_test.js`、`cross_tab_sync_test.js`、`lora_ui_test.mjs` | 統計、收藏、跨分頁同步、歷史縮圖與 UI 隔離 E2E |

### 17.2 尚未覆蓋的情境 `[推論]`

- 歷史 >24 筆的展開／分批／日期／搜尋（功能尚未實作）。
- 「從歷史增量加入素材」（功能尚未實作）與跨三張圖片的去重／衝突。
- 「反推目前圖片／燈箱圖」（入口尚未實作）。
- 「唯讀比較」不進入 commit 的回歸。
- `/api/check` 60 筆上限在大量歷史下的行為。
- 舊歷史缺 `sel`/`extra`/`neg`/`loras` 的**真實使用者樣本**（隔離測試用假資料覆蓋，但真實舊格式未取樣——遵守不讀使用者資料）。
- modal 在長列表／窄 viewport 的真實瀏覽器視覺驗收（`prompt-visual-diff-preview.md` §7 亦列為未解）。
- PNG metadata 是否存在／是否被前端使用（前端不使用，已由程式碼確認；使用者環境設定 `[未驗證]`）。

### 17.3 需要補充的回歸測試（僅建議，本任務不新增）

展開全部後燈箱索引邊界；`/api/check` 分批；增量加入不觸發 `restore()`；比較 preview 不寫 localStorage；Model B 未勾分類保留歷史；`loras:[]` vs 缺欄位的清空／保留；品質開關與 sel 內品質詞並存。

### 17.4 本任務測試執行情況 `[事實]`

**未執行任何測試**。理由：任務為唯讀且禁止連正式服務／GPU／WD14；既有測試結果是不同 HEAD 的歷史快照，不可冒充目前驗證。本報告的「已能完成」全部以**目前磁碟原始碼**為依據，非以舊測試通過數為依據。

---

## 18. 尚未驗證事項

1. `[未驗證]` 使用者實際 `ui.gallery` 內容（舊格式、是否真的有缺欄位）；依禁止事項未讀寫 localStorage。
2. `[未驗證]` 使用者 ComfyUI 是否以 `--disable-metadata` 啟動；PNG metadata 存在與否（前端不讀，故不影響本結論）。
3. `[未驗證]` 正式 7860／8188 目前是否運作、是否有多個 server.py 綁住 7860；未查詢、未連線。
4. `[未驗證]` 真實瀏覽器視覺／版面（modal 高度、24→N 展開後的可用性）；未用 `browse`（需使用者連線且本任務不應操作正式頁面）。
5. `[未驗證]` WD14 Worker／venv 目前是否可用；未呼叫 `/api/reverse`。
6. `[未驗證]` localStorage 配額上限與大量 gallery 寫入的真實行為。

---

## 19. 風險與限制

- **資料遺失風險（高）**：gallery >24 時舊紀錄被靜默覆蓋；ComfyUI 重啟後 `/history/<pid>` 不在，無法重建。
- **語意誤解（高）**：Model B「未勾保留歷史」與「增量加入保留目前」方向相反；若共用入口必須標明來源／基底。
- **名稱風險（中高）**：「完整還原」不還原 steps/cfg/ckpt/sampler；「只帶文字」實際會整組替換正向標籤。
- **清空風險（中）**：歷史 `loras:[]` 會清空目前 LoRA；空 `neg` 會清空目前 Negative（皆有確認視窗，但仍需文案強化）。
- **品質詞風險（中）**：`#q` 只控制 3 個系統詞，`sel` 內品質詞仍存在但進階關閉時被隱藏。
- **效能風險（中）**：直接放大歷史筆數會撞 DOM 量與 `/api/check` 60 上限。
- **方法限制**：本報告以唯讀程式分析為主；CodeGraph 索引已更新且交叉核對原始碼，但未以實機行為驗證；舊報告的測試數字僅作歷史證據。

---

## 20. Git 最終狀態

本報告寫入後再次查證：branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變；`git diff --cached --stat` 空；既有 5 個 tracked modified 與既有 untracked 全部保留。

| 項目 | 結果 |
|---|---|
| Tracked 修改 | 5（與開始前相同，未變動內容） |
| Staged | 0 |
| 新增（本任務） | `devtools/reports/history-creative-workflow-audit.md`（唯一新增） |
| 其他既有 untracked | 全數保留，未移動／刪除／讀取內容 |
| Git 寫入操作 | 無（無 stage／commit／push／reset／restore／stash／checkout／clean） |

---

## 21. 正式服務是否受到影響

**沒有。** 未啟動、停止、重啟或連線正式 Simple UI（7860）、ComfyUI（8188）或 WD14 Worker；未讀寫正式 localStorage 或輸出圖片；未執行生圖／GPU／反推；未下載或移動模型與圖片。所有查證皆為本機原始碼／Git／唯讀 shell 指令。

---

## 22. 給 ChatGPT 的特別審查建議

1. **確認 P0「展開全部」是否該同步改 `/api/check` 的 60 上限**：本報告建議先前端分批（零後端）；請審查是否反而應直接把後端上限改成可設定，避免兩套限制。
2. **Payload「增量加入歷史素材」是否會與 Model B 混淆**：兩者方向相反（增量保留目前、Model B 保留歷史）。請審查 UI 是否應強制不同按鈕名稱、不同 modal 標題，並禁止共用同一「來源→套用」元件。
3. **「完整還原」不還原 steps/cfg/ckpt/sampler 是否應列為缺陷而非單純文案問題**：目前是設計取捨；若要補，需在 gallery 新增設定欄位並做向後相容。
4. **品質詞雙重來源（`#q` 前 3 個 vs `isQualityWord` 10 個 vs `sel` 內品質詞）是否應統一**：現行 A3-R2 明確保留此設計；請確認 G 情境的分群建議是否會踩到 A3 契約。
5. **Model B 的「未勾分類保留歷史」是否就是產品真正想要的方向**：本報告依 A3-R2 D4 固定 Model B 不推翻；但 D／B 情境顯示使用者口語常以為是「保留目前」。這是**產品文案與心智模型**問題，不是 planner bug，建議由產品負責人裁決。
6. **PNG metadata 是否應成為歷史還原的第二真相來源**：目前完全不用；若要啟用需處理 `--disable-metadata` 與「只讀 metadata 重建 sel」的可靠性（`extra` 自然語言無法精確還原）。本報告建議**不要**。

---

> 結案立場：本報告僅提出分析與最小安全方向，**沒有開始任何功能實作或重構**。等待 ChatGPT 獨立審查與產品負責人下一步決策。
