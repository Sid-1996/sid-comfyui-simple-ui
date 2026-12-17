# G1 同角色不同動作 — 真實創作驗收準備報告

- 日期：2026-12-03（Asia/Taipei）
- 任務性質：**唯讀調查 + 驗收規劃**。本輪未生圖、未修改程式碼／設定／使用者資料、未啟動或停止任何服務、未做任何 Git 寫入操作。
- 唯一新增檔案：本報告（`devtools/reports/g1-same-character-different-actions-readiness.md`，寫入前確認不存在，未覆蓋任何既有報告）。
- 對應需求來源：`代辦項目.md` §11.1（同一角色，產生不同動作／姿勢）、§12（同角色不同動作列為「Model B 可作基礎；需真實驗收角色一致性與分類精度」）、§13（G1 驗收腳本）。

---

## 1. 任務目標與範圍

### 目標

準備第一項真實創作工作流驗收：**同一個角色，在保留角色辨識特徵的前提下，生成不同動作、姿勢與構圖的圖片**（G1）。

### 本輪範圍

| 納入 | 排除 |
|---|---|
| 現有角色素材、模型、LoRA 的盤點 | 實際生圖、GPU 負載測試 |
| UI 是否能走完「同一角色 → 換動作 → 生成 → 找回 → 延伸」全流程的**程式與資料流**查核 | 任何程式碼、設定、localStorage、資料庫寫入 |
| G1 測試案例與驗收標準設計 | 服務啟動／停止／重啟 |
| 缺口、風險與需產品決策事項 | 模型下載／搬移／刪除／覆蓋 |

### 授權邊界自檢

- 未讀取或使用任何 API Key、Cookie、登入憑證。
- 未執行任何 Git 寫入（stage／commit／push／reset／restore／stash／checkout／clean）。
- 唯讀讀取本機 SQLite（`mode=ro`）、safetensors 標頭 JSON、`ui_control.ps1 -Action status`、CodeGraph 查詢。
- 暫存分析腳本只寫在 `%TEMP%`（`g1_probe*.py`、`g1_lora_meta.py`），不在專案內、未觸碰使用者資料。

---

## 2. Repo、Branch、HEAD、Remote、Git 狀態

### 2.1 Repo 與分支

| 項目 | 值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui`（本專案唯一 repo） |
| Branch | `main` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`（fetch／push 同址） |
| HEAD | `afbd60d84173fc72e70a49e06910f3d3d69748c2` |
| HEAD 說明 | `afbd60d docs: modernize project and developer guides`（2026-12-02 18:50:20 +0800） |
| 上游狀態 | `## main...origin/main [ahead 3]`（本地比遠端多 3 個 commit，**未 push**） |

> 註：`C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\.git` 是上游 ComfyUI 官方庫，本輪完全未觸碰。

### 2.2 `git status`（唯讀）

- **tracked modified：1 個** → `devtools/reports/README.md`
- **untracked：41 個**
  - `devtools/history_created_at_migrate.py`、`devtools/history_created_at_test.py`、`devtools/history_production_migration_test.py`
  - 37 份 `devtools/reports/*.md`（含 `real-creative-workflow-t1-t2*.md`、`history-creative-workflow-audit.md`、`amora-lora-real-generation-ab-test.md` 等）
  - **`代辦項目.md` 本身是 untracked**（本輪的驗收基準文件尚未進版控）
- staged：無
- 本輪結束時與開始時的差異：**只多出本報告這 1 個 untracked 檔**，其餘 1 modified + 40 untracked 全數原樣保留。

### 2.3 CodeGraph 索引狀態

```
codegraph status → [OK] Index is up to date
Files: 60 | Nodes: 2,235 | Edges: 9,276 | DB 11.87 MB
javascript 32 / python 25 / yaml 3
```

索引為最新，本輪查詢結果可信。唯讀任務未執行 `codegraph sync`（索引無變更，無需）。

---

## 3. 現有角色素材與可用模型／LoRA

### 3.1 服務運行狀態（重新確認，未沿用舊紀錄）

```
powershell -NoProfile -File C:\ComfyUI\simple_ui\ui_control.ps1 -Action status
→ {"Comfy":false,"UI":false,"ServerCount":0,"ComfyCount":0,"ForeignText":""}
```

| 服務 | 狀態 |
|---|---|
| ComfyUI（8188） | **未啟動**（無監聽、無 python 行程） |
| Simple UI（7860） | **未啟動**（無監聽；`ServerCount=0`，也沒有殘留的舊 `server.py` 行程） |
| `netstat` 7860/8188 | 無監聽 |
| `Get-Process python*` | 無任何 python 行程 |

→ 環境乾淨，**但 G1 真實生圖前必須由使用者啟動正式服務**（本輪授權禁止啟動）。
→ 瀏覽器 relay 已就緒：`browse status` = `connected:true`、`chrome-this-computer`（extension 0.1.5、目前 0 個分頁），驗收時可直接在使用者自己的 Chrome 實測。

### 3.2 Checkpoint

| 檔案 | 大小 | 說明 |
|---|---|---|
| `models/checkpoints/WAI-Nsfw-Illustrious-17.safetensors` | 6,616.6 MB | 唯一可選 checkpoint（SDXL 系，與兩個角色 LoRA 相容） |

### 3.3 本機 LoRA（2 支，皆為角色 LoRA）

| 檔案 | 大小 | 角色 | 觸發詞來源 |
|---|---|---|---|
| `models/loras/Amora.safetensors` | 217.9 MB | Amora（Star Savior／星之救援者） | **檔案 metadata 無觸發詞**；需從 Civitai 版本頁取得 |
| `models/loras/Star Savior - Serpang (Morpholi).safetensors` | 94.6 MB | Serpang | **檔案 metadata 無觸發詞**；歷史紀錄中使用者手動設為 `SerpangSS` |

**safetensors metadata 實測**（唯讀讀檔頭 JSON）：

- `Amora.safetensors`：有 `modelspec.*`、`ss_*`（含 `ss_output_name=Amora`、`modelspec.architecture=stable-diffusion-xl-v1-base/lora`），**沒有** `modelspec.trigger_phrase`／`ss_trigger_words`／`trigger_words` 等任何觸發詞欄位。
- `Star Savior - Serpang (Morpholi).safetensors`：只有 `modelspec.*`、`ot_branch`、`ss_revision`、`ss_base_model_version` 等，**沒有任何觸發詞欄位**。
- `server.py` 的 `LORA_TRIGGER_KEYS` 只認 `modelspec.trigger_phrase`、`modelspec.trigger_words`、`ss_trigger_words`、`trigger_words`、`trigger_phrase`（server.py:578-581）→ 這兩支 LoRA 的 `/api/lora-meta` 都會回 `triggerWords: []`。

> **G1 關鍵前提**：角色 LoRA 必須「手動設定觸發詞」或「從 Civitai 作者建議載入」，否則只掛 LoRA 不會喚起角色（見下方 3.4 的 A/B 實證）。

### 3.4 既有真實生圖證據（Amora A/B，可直接沿用為 G1 基線）

來源：`devtools/reports/amora-lora-real-generation-ab-test.md`（2026-11-26，7 張限額真實生圖）、`amora-star-savior-official-crosscheck.md`。

| 組 | LoRA | weight | trainedWords | 觀察 |
|---|---|---|---|---|
| A | 無 | — | 無 | 泛用黑長髮女孩，**不是 Amora** |
| B | Amora | 0.8 | 無 | **角色未被喚起**，只有配件滲出 → **LoRA 需要 trigger words** |
| C | Amora | 0.8 | Group 1 | **清楚呈現角色**：金髮、紫眼、單側遮眼髮束、單丸子頭、眼下痣、菱形耳飾 |
| D | Amora | 0.8 | Group 1+2 | 臉部同 C，服裝／姿態改變（Group 2 是服裝描述，**非** negative） |
| W06 / W08 / W10 | Amora | 0.6 / 0.8 / 1.0 | Group 1 | 0.6 偏弱不穩；**0.8 最穩定且逐像素可重現**；1.0 未見崩壞但單 seed 未推廣 |

**Civitai 對應**（可走 UI 的「作者建議觸發詞」路徑載入）：

- Model ID `2898222` / Version ID `3276795`（版本名 `Illustrious`、baseModel `Illustrious`、檔名 `Amora.safetensors`、SHA-256 `C46B816C…4F708F5`，與本機檔案一致）。
- Group 1（角色喚起，11 詞）：
  `amora,  blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye,single hair bun, mole under eye,,mature_female`
- Group 2（服裝／配件 18 詞，含敏感描述，**不建議預設載入**）：
  `cleavage,  black dress,  flower,  bare shoulders,  detached sleeves,  high heels,  thigh strap,  jewelry,  gloves,  hair ornament,  no panties,  purple rose,  black gloves,  long sleeves,  purple dress,  choker,`

### 3.5 沒有參考圖／Image-to-Image 路徑

- 本機 `models/clip_vision`、`models/photomaker` **只有 placeholder 檔**，無任何可用模型。
- 全 repo 搜尋 `IPAdapter / ipadapter / PhotoMaker / photomaker / 參考圖 / reference image`：除 `代辦項目.md` 的文字描述外，**程式碼中零命中**；基礎 workflow（`app.js::wf()`）節點固定為 CheckpointLoaderSimple / CLIPTextEncode / EmptyLatentImage / KSampler / VAEDecode / SaveImage（+ 動態 LoraLoader），**沒有任何影像輸入節點**。

→ **G1 的一致性槓桿只有三個：角色 LoRA + 觸發詞 + 固定角色特徵描述**。這是產品現況，不是本輪可修的東西。

### 3.6 可作為 G1 來源基準的歷史圖片

歷史庫（SQLite）：`%LOCALAPPDATA%\SidSimpleUI\history.sqlite3`（2.0 MB，mtime 2026-12-02），root = `D:\ComfyUI_output`（active、已確認）。

| 統計 | 值 |
|---|---|
| images / generation / user_meta | 227 / 227 / 227 |
| `meta_source` | `png_prompt_graph` **176**、`ui_ingest` **51** |
| `sel_present=1`（有完整原始標籤快照） | **51**（＝全部 `ui_ingest` 紀錄） |
| `prompt_model_json` 非空 | 45 / 51 |
| 記錄了 LoRA 快照（名稱／權重／觸發詞／autoTrigger） | **15 筆**（Amora 11、Star Savior 4） |
| pending_ingest | 34 筆，全部 `reason=root_unknown` 且 `status=indexed`（已補入庫，非遺失） |

**推薦的 G1 來源基準圖**（有完整 sel + prompt_model + LoRA 快照）：

| 檔案 | seed | 角色／LoRA | 用途建議 |
|---|---|---|---|
| `ui_93f50fc0-e50d-41c5-8642-6b64d4dc5569_00001_.png` | 3094040797 | Amora + Group1+Group2 觸發詞、strength 0.8 | 角色一致性最完整，但 sel 含 Group 2 的服裝描述 |
| `ui_2358be59-8874-4292-846a-54028eee7bfb_00001_.png` | 1343787733 | Amora + **只有 Group 1** 觸發詞、strength 0.8 | **最乾淨的 G1 基準**（角色特徵齊全、無 Group 2 干擾） |
| `ui_741f9c06-601c-4f6d-813c-db2dd44dadc0_00001_.png` | 3560170583 | Star Savior（觸發詞 `SerpangSS`） | 姿勢基底極乾淨（sel 只有 `solo / white background / looking at viewer`），適合作為「乾淨基準 + 手動加角色特徵」的對照組 |

> ⚠️ 這三張的 sel 都含 **成人姿勢詞** `straddling`、`cowgirl position`、`spread legs`（Amora 那兩張）或 `looking at viewer`（Star Savior）。在 `TagCategories` 分類表裡這三個詞屬 **`adult`** 而非 `pose` → 「只換姿勢」不會移除它們（見 §5.4）。

### 3.7 素材 metadata 完整度評估

| G1 需要還原的條件 | 歷史是否保存 |
|---|---|
| 正向 Prompt（逐字） | ✅ `prompt` |
| 原始標籤快照 `sel`（含權重） | ✅ 51 筆有；176 筆為推定 |
| PromptModel v2（含分類／來源／順序） | ✅ 45 筆 |
| 補充描述 `ui.extra` | ✅ `extra_raw` |
| Negative | ✅ `neg` |
| Checkpoint / seed / steps / CFG / sampler / scheduler / 張數 | ✅ |
| **尺寸 width / height** | ❌ **全部 51 筆為 NULL**（見 §7 缺口 D1） |
| LoRA 名稱／權重／個人觸發詞／autoTrigger | ✅ 15 筆有 |

---

## 4. 相關 UI 功能與程式碼位置

### 4.1 G1 需要的 7 個環節，逐項追蹤實際資料流

| # | G1 需求 | 能否完成 | 實際資料流（檔案:行號） |
|---|---|---|---|
| 1 | 選擇角色素材或參考圖 | **部分** | 沒有參考圖路徑（§3.5）。角色＝LoRA 選擇：`#btnLoraPick` → `openLoraModal` → `GET /api/loras`（server.py）→ 本機 LoRA 清單；權重、觸發詞、autoTrigger 在 LoRA 面板編輯（app.js:4588-4609） |
| 2 | 載入角色相關 Prompt | ✅ | 歷史庫 → 燈箱 → `#lbPrompt`「套用正向提示詞」（app.js:1876-1899，`Tags.restore(sel)` + `ui.extra`，Negative／LoRA／設定不動）或 `#lbRestore`「還原已保存的提示詞狀態」（app.js:1729-1853，同時還原 sel／extra／neg／**LoRA 清單與觸發詞**） |
| 3 | 選擇／載入 LoRA 與觸發詞 | ✅ | LoRA 面板：`loraSnapshot`（app.js:830-839）→ 觸發詞由 `prompt_core.js:60-71` 併入正向 Prompt（`kind:"lora-trigger"`，排在品質詞→標籤→自由文字之後）；作者建議觸發詞走 `/api/civitai/version?id=3276795`（server.py:2452） |
| 4 | 修改動作／姿勢／構圖 | ✅ | 前端標籤庫 `tags.js` CATS：「動作」分類約 50 詞（standing／sitting／running／walking／jumping／arms up／arms behind back／looking back…）、「構圖&光影」（full body／upper body／from behind／cowboy shot／from above…）；「分類替換」視窗另有快捷預設 **「只換姿勢」**（app.js:2153-2164 `CA_QUICK`） |
| 5 | 保留角色特徵、只改動作 | ✅ | Model B 分類替換（app.js:1907-2124 純資料層 + 2152-2390 UI）：基底＝歷史圖片、替換來源＝目前提示詞、**未勾選分類保留歷史內容**；角色 LoRA 與觸發詞存在 `ui.loras`（不屬 `sel`），分類替換完全不碰它們 |
| 6 | 生成後保存並在 History Library 找回 | ✅ | 生成結束 → `ingestHistory`（app.js:1428-1467）→ `POST /api/history/ingest` → SQLite `generation`／`images` 表；歷史庫視窗分頁讀取（`list_images`，history_db.py:1088），另有主畫面「最近」條（index.html:157-160） |
| 7 | 從滿意結果繼續下一輪 | ✅ | 燈箱：`#lbSeed`「用同種子」（app.js:1721-1727）、`#lbPrompt`、`#lbRestore`、`#lbApply`「分類替換」、`#lbReverse`「用這張圖反推標籤」（index.html:279-292、app.js:4821-4824）；結果卡另有「用同種子」 |

### 4.2 關鍵實作位置索引

**前端（`C:\ComfyUI\simple_ui`）**

| 檔案:行號 | 內容 |
|---|---|
| `app.js:387-415` | `snapshotNow()`：一次取 `sel / pos / neg / promptModel / ckpt / w / h / n / steps / cfg / seed / loras` |
| `app.js:830-858` | `loraSnapshot()`、`loraTokensFromSnapshot()`（後者目前未被呼叫，實際併入點在 `prompt_core.js`） |
| `app.js:860-900` | `loraApplyToWorkflow()`、`wf()`：基礎 workflow 固定，LoRA 動態串接 |
| `app.js:1038-1180` | `generate()`：快照 → workflow → `/prompt` → WS 進度 → 結果 → 歷史入庫 |
| `app.js:1428-1467` | `ingestHistory()`：送出的 payload 欄位為 `w / h / batch_size`（**注意命名**，見 §7 D1） |
| `app.js:1644-1666` | `paintLightbox()`：依 `hasPositiveSnapshot`／`caHistoryData` 決定三顆按鈕的可用性與標題 |
| `app.js:1729-1853` | `buildReusePlan()` / `commitReuse()`：完整還原（含 LoRA 與觸發詞） |
| `app.js:1907-2124` | `CATEGORY_APPLY_PLANNER`：`caBuildCandidates` / `caPlanApply` 純資料層 |
| `app.js:2152-2164` | `CA_QUICK` 快捷預設（只換角色／只換服裝／**只換姿勢**／只換表情／只換構圖／只換背景／只換畫風） |
| `app.js:2366-2391` | `caCommit()`：單次 `Tags.restore(plan.nextSel)` 寫回目前提示詞 |
| `prompt_core.js:60-85` | LoRA 觸發詞併入正向 Prompt 的順序（品質 → 標籤 → 自由文字 → 觸發詞） |
| `tags.js:16` | CATS「動作」分類（約 50 個姿勢詞） |
| `tags.js:20` | CATS「構圖&光影」分類 |
| `tags.js:643` | `COMPOSITION` 陣列 |
| `tag_categories.js` | 標籤→分類映射（character／clothing／body／pose／expression／composition／background／style／adult／other） |
| `index.html:279-292` | 燈箱按鈕列（用同種子／套用正向提示詞／還原／分類替換／移出歷史／刪除／反推） |
| `index.html:157-160, 38-41` | 「最近」條與「歷史庫」入口 |

**後端（`C:\ComfyUI\simple_ui\server.py`、`history_db.py`）**

| 檔案:行號 | 內容 |
|---|---|
| `server.py:574-581` | `LORA_TRIGGER_KEYS`（只認 5 種 metadata 鍵） |
| `server.py:645-678` | `_lora_meta_extract()`：從 safetensors metadata 取觸發詞／base model |
| `server.py:2368-2390` | `GET /api/lora-meta` |
| `server.py:2452-2465` | `GET /api/civitai/version`（作者建議觸發詞來源） |
| `history_db.py:794-821` | `_payload_values()`：讀 `seed/steps/cfg/width/height/batch_size`、`ckpt/sampler/scheduler` |
| `history_db.py:1006-1029` | `_category_apply_data()`：`original` / `reconstructed` / `unavailable` 三種來源判定 |
| `history_db.py:1032-1060` | `_row_item()`：回傳 `sel / loras / w / h / seed / category_apply_source` |
| `history_db.py:1088-1123` | `list_images()`：分頁 + `q` 搜尋 + created_at DESC 排序 |

### 4.3 文件與程式碼不一致（以程式碼為準）

| # | 文件寫法 | 程式碼實況 |
|---|---|---|
| D-a | `代辦項目.md` §3.1「直接反推目前圖片／結果圖片／歷史燈箱圖片」列為**待開發** | **已實作**：`index.html:292` 有 `#lbReverse`「用這張圖反推標籤」，`app.js:4824` 綁到 `reverseLightboxImage()`（app.js:1679-1709） |
| D-b | `代辦項目.md` §1.2「歷史搜尋 UI」列為**待開發／需重新確認** | **確認仍缺**：後端 `list_images(q=...)` 已支援（history_db.py:1104-1107），但前端 `loadHistory()` 只送 `limit`／`cursor`（app.js:1371-1373），**沒有** `q` 參數，也沒有搜尋框 |
| D-c | `AGENTS.md` §6.2 說「Trigger Words 不進 Workflow 節點，由 `loraTokensFromSnapshot()` 併入提示詞」 | 實際併入點是 `prompt_core.js:60-71`（讀 `s.loras`）；`app.js:843` 的 `loraTokensFromSnapshot()` **已無呼叫點**，屬死碼 |
| D-d | `AGENTS.md` §6.2 說基礎 workflow 固定、LoRA 動態擴展 | 與程式碼一致（app.js:860-900），此項無差異 |

---

## 5. 實際工作流及已知限制

### 5.1 G1 建議路徑（已按程式碼推導，本輪未實測）

**前置（一次性，使用者設定）**
1. 啟動 ComfyUI + Simple UI（控制台或 `ui_control.ps1`）。
2. LoRA 面板 → 選擇 `Amora` → 權重 `0.8` → 觸發詞設為 Group 1 全部 11 詞（可從 Civitai 版本 3276795 載入作者建議後逐項挑選）、autoTrigger 開啟。

**每輪（來源圖 → 換姿勢 → 生成）**
1. 歷史庫 → 選來源圖（建議 `ui_2358be59-…_00001_.png`）→ 燈箱 → **「還原已保存的提示詞狀態」**（一次帶回 sel、extra、Negative、LoRA 名稱／權重／觸發詞）。
2. 開啟 **「分類替換」** → 快捷預設 **「只換姿勢」** → 預覽視窗確認「最終標籤」→ 需要時再額外勾選 **「成人」**（清掉殘留的 `straddling / cowgirl position / spread legs`）→ 套用。
3. 目標姿勢標籤在**目前提示詞**裡（Model B 語意：替換來源＝目前提示詞），因此需先在左側標籤庫「動作」分類加入 `sitting`（或 `running`），再進行分類替換。
4. 設定：1024×1024、張數 1、steps 25、CFG 6、**固定同一 seed**（用燈箱「用同種子」）。
5. 按生成 → 結果卡／歷史庫自動入庫 → 挑最滿意的一張作為下一輪來源。

### 5.2 Model B 語意（必須讓使用者／驗收者理解）

- 基底＝**歷史圖片**；替換來源＝**目前提示詞**；寫入目標＝**目前提示詞**。
- **未勾選＝保留歷史內容**，不是刪除。
- 這與「增量加入」（`Tags.addTags()`）與「整組還原」（`Tags.restore()`）是三種不同操作，不可混稱（AGENTS.md §4）。
- 分類替換**不修改** Negative、LoRA、觸發詞、seed、尺寸、steps、CFG、checkpoint。

### 5.3 已知限制（影響 G1 的實質障礙）

| # | 限制 | 影響 | 性質 |
|---|---|---|---|
| L1 | 觸發詞不會自動帶入（兩支 LoRA 的 metadata 都沒有觸發詞欄位） | 只掛 LoRA → 角色不會被喚起（A/B 組 B 已證實）→ G1 會直接判定「角色不一致」 | **使用者操作前置**，可解；UI 可改善（見 §10 D2） |
| L2 | 姿勢詞跨分類不一致 | `straddling`／`cowgirl position`／`spread legs` → `adult`；`looking at viewer` → `composition`；`lying`／`on back` → `pose`。「只換姿勢」會殘留成人姿勢 → 新舊姿勢衝突 | **UI 分類缺陷**，需產品決策 |
| L3 | `original` 來源下，勾選「目前提示詞沒有來源」的分類 → 直接移除該分類且**沒有警告**（`blockedCurrentMissing` 只在 `reconstructed` 生效，app.js:2075-2090、2265-2268） | 可能把角色特徵整組刪掉而不提示 | **UI 缺陷**，建議修 |
| L4 | 歷史不記錄 width／height | 歷史卡顯示 `?×?`、燈箱顯示 `null×null`（T1/T2 報告已觀察到）；G1 無法從歷史還原來源圖解析度 | **資料缺陷**（欄位名不一致，見 §7 D1） |
| L5 | 176/227 筆歷史為 `png_prompt_graph` 推定資料 | 該批紀錄 `#lbRestore`／`#lbPrompt` 停用、推定分類不預勾、且移除受 `blockedCurrentMissing` 保護 → G1 來源必須從 51 筆 `ui_ingest` 紀錄挑 | 已知限制，設計如此 |
| L6 | 沒有參考圖／Image-to-Image | 角色一致性只有 LoRA+觸發詞+固定描述三個槓桿，無法用「參考圖鎖角色」 | 產品現況（§3.5） |
| L7 | 歷史前端沒有搜尋框 | 227 筆要靠分頁捲（30→60→…）找來源圖，G1 找圖效率低 | 待開發（§4.3 D-b） |
| L8 | 基礎 workflow 固定，無 img2img／ControlNet／IPAdapter | 「只改姿勢」只能靠 Prompt 文字改變，構圖與姿勢的變化幅度受模型控制 | 產品現況 |
| L9 | 觸發詞被排在正向 Prompt 最末（品質→標籤→自由文字→觸發詞） | 角色喚起詞在最後，理論上影響較弱；A/B 實測在舊順序下已能喚起 | 觀察項，非缺陷 |

### 5.4 分類替換在 G1 的實際行為（以基準圖 `ui_2358be59…_00001_.png` 演算）

該圖 `sel`（43 項）分類後：

- **character**：`1girl`、`hetero`、`stomach`（LoRA 觸發詞不在 `sel` 內，屬 `ui.loras`）
- **pose**：`straddling`(adult)、`cowgirl position`(adult)、`spread legs`(adult)、`girl_on_top`(adult) → 實際上 **沒有任何 `pose` 分類的標籤**
- **adult**：`straddling`、`cowgirl position`、`spread legs`、`girl_on_top`、`sex`、`nude` 等
- **composition**：`solo_focus`、`looking at viewer`(composition)

→ 對這張基準圖按「只換姿勢」會得到 **「移除 0 項」**，因為它的姿勢詞全部落在 `adult` 分類；結果是舊姿勢殘留、新姿勢疊加。**G1 必須同時勾選「姿勢」＋「成人」兩個分類，或先手動清掉舊姿勢詞。** 這是 §5.3 L2 的具體後果。

---

## 6. 建議的 G1 測試案例與驗收標準

### 6.1 測試前提（進入生圖前必須齊備）

1. ComfyUI + Simple UI 已啟動，`http://127.0.0.1:7860` 可開。
2. LoRA `Amora` 已選、權重 0.8、Group 1 觸發詞 11 詞齊備、autoTrigger 開啟。
3. 基準圖已選定且 `sel` 完整（51 筆 `ui_ingest` 之一）。
4. 記錄用空白表已備妥（見 §6.5 欄位）。
5. 已取得使用者對「來源圖 / 保留元素 / 變更元素 / 姿勢清單」的明確確認。

### 6.2 測試案例

**固定條件（每輪完全一致）**

| 項目 | 值 |
|---|---|
| Checkpoint | `WAI-Nsfw-Illustrious-17.safetensors` |
| LoRA | `Amora.safetensors`，strength 0.8，順序第 1 |
| 觸發詞 | Group 1 全 11 詞，autoTrigger = on |
| Sampler / Scheduler | dpmpp_2m / karras |
| steps / CFG | 25 / 6 |
| 尺寸 / 張數 | 1024×1024 / 1 |
| Negative | 現有預設 DEFAULT_NEG |
| Seed | 固定同一顆（例如 20261126），**每輪不可變** |
| 角色特徵描述 | 只靠 LoRA + 觸發詞，**不額外手動加角色標籤**（避免與 LoRA 觸發詞打架） |

**變動條件（每輪只改 pose 一項）**

| 輪次 | 目標姿勢（TagCategories = pose） | 備註 |
|---|---|---|
| R0（基準） | 沿用來源圖姿勢 | 基準線，不改任何東西，確認可重現 |
| R1 | `standing`（站著） | |
| R2 | `sitting`（坐著） | |
| R3 | `running`（奔跑） | |
| R4（選做，構圖） | `upper body` + `from side`（composition 分類） | 驗證鏡頭維度可獨立於姿勢調整 |

**每輪的固定清理動作（不可省略）**

- 手動移除來源圖殘留的成人姿勢詞（`straddling`／`cowgirl position`／`spread legs`／`girl_on_top`），或在同一個「分類替換」視窗內**同時勾選「姿勢」與「成人」**兩個分類。
- 確認「最終標籤」預覽中**沒有**同時出現兩組互斥姿勢。

### 6.3 評分標準（每項 0–2 分，總分 8 分）

| 面向 | 0 分 | 1 分 | 2 分 |
|---|---|---|---|
| **角色一致性** | 明顯不是同一角色（髮色／眼色／丸子頭／眼下痣／耳飾全不對） | 大致可認是同一角色，1–2 項特徵偏移 | 金髮、紫眼、單側遮眼髮束、單丸子頭、眼下痣、菱形耳飾**同時成立** |
| **動作差異** | 與基準圖姿勢幾乎相同 | 姿勢有變化但不明顯／可能與殘留成人姿勢混淆 | 站／坐／跑**明確可辨**為三種不同姿勢，且不與其他姿勢詞衝突 |
| **構圖差異** | 與其他輪幾乎相同 | 僅景別略有差 | 景別或視角明顯不同且不影響角色辨識 |
| **操作便利性** | 需重打整段 Prompt、或誤刪角色特徵、或是靠猜 | 2–3 次點擊可完成一輪 | 從上一輪結果到下一輪生成 ≤ 3 步、預覽清楚、且不需手動記憶任何設定 |

**通過門檻建議**：角色一致性與動作差異**每輪皆 ≥ 1 分**（不可有 0 分），整體總分 ≥ 6/8，且「操作便利性」≥ 1 分（否則即使畫面好看也算未通過，因為 G1 驗的是工作流不是畫質）。

### 6.4 失敗歸因判準（必須能分辨三種成因）

| 觀察到的現象 | 歸因 | 判別方法 |
|---|---|---|
| 分類替換預覽的「最終標籤」與實際送進模型的 Positive 不一致；或角色特徵／LoRA 觸發詞被誤刪 | **UI 操作問題** | 對照分類替換預覽、燈箱「完整提示詞」視窗、歷史 DB 的 `prompt` 三方文字 |
| 送進模型的 Positive 正確，但**缺少** Group 1 觸發詞（LoRA 觸發詞沒被併入） | **Prompt 組合問題** | 看完整提示詞視窗末段有沒有 `amora, blonde hair, …`；查 `ui.loras` 的 `personalTriggers`／`autoTrigger` |
| 送進模型的 Positive 完全符合預期（LoRA 0.8 + Group 1 + 單一 pose 詞），角色特徵仍漂移 | **模型／LoRA 能力限制**（**不是 UI 缺陷**） | 交叉驗證：同 seed 換 weight（0.8→1.0）、增刪觸發詞組、或換 Star Savior 對照；若漂移一致存在則歸模型限制 |
| 結果圖沒出現在歷史庫／排序錯亂／燈箱開到舊圖 | **歷史／UI 缺陷** | 查 `generation` 表是否有 `ui_ingest` 紀錄、`created_at` 是否最新 |

> **判定原則**：模型無法保證角色絕對一致性，這是已知邊界（`代辦項目.md` §12 規則 8）。G1 不可把「角色不完全一致」直接算成 UI 缺陷；必須先排除 Prompt 組合與操作路徑問題。

### 6.5 每輪必須記錄的欄位

| 欄位 | 內容 |
|---|---|
| 來源圖 | 檔名、image_id、seed、LoRA 與觸發詞快照 |
| 使用者目標 | 想看到的畫面（一句白話），不只是 Prompt |
| 固定元素 | 角色特徵、服裝、畫風、背景（逐項） |
| 變更元素 | 本輪要改的姿勢（逐項） |
| 實際操作 | 增量加入／分類替換（勾了哪些分類）／整組還原／手動編輯（不可混稱） |
| 生成前狀態 | Positive、Negative、Checkpoint、LoRA＋權重＋觸發詞、seed、steps、CFG、尺寸、張數 |
| 生成結果 | 圖片檔名、是否入庫、是否可再找到 |
| 達成度 | 保留項目逐項是否保留、變更項目是否確實改變 |
| 失敗歸因 | UI／Prompt 組合／模型限制（附判別依據） |
| 操作體驗 | 步驟數、卡關點、使用者是否滿意 |

---

## 7. 尚缺少的素材或必要條件

### 7.1 必要條件（缺一不可）

| # | 條件 | 現況 |
|---|---|---|
| N1 | ComfyUI + Simple UI 啟動中 | ❌ 兩者皆未啟動（本輪授權禁止啟動） |
| N2 | LoRA 觸發詞已設定（Amora Group 1 11 詞） | ⚠️ 本機 LoRA metadata 無觸發詞，需手動設定或從 Civitai 版本 3276795 載入 |
| N3 | 一張 `sel` 完整（`ui_ingest`）的 G1 來源基準圖 | ✅ 有 51 筆可選；推薦 `ui_2358be59-8874-4292-846a-54028eee7bfb_00001_.png` |
| N4 | 使用者確認來源圖與保留／變更元素 | ❌ 尚未取得（本輪不代填創作意圖） |
| N5 | 記錄表與評分規則 | ✅ 本報告 §6 已提供 |

### 7.2 素材缺口（不阻擋 G1，但會限制驗收深度）

| # | 缺口 | 影響 |
|---|---|---|
| M1 | 沒有**乾淨姿勢**的 Amora 基準圖（既有 11 張 Amora 圖全部含成人姿勢詞） | 每輪都必須做「清殘留姿勢」的前置動作，掩蓋了 G1 本身的易用性 |
| M2 | 沒有「參考圖／img2img」能力（無 clip_vision、photomaker、IPAdapter 節點） | 角色一致性無法用參考圖補強，失敗時少一條診斷路徑 |
| M3 | 歷史不記錄 width／height | 來源圖解析度無法從歷史還原（§7 D1） |
| M4 | 角色特徵描述詞不完整 | CATS 沒有 `single hair bun`、`mature_female`（有 `mature female` 空格版）、`mature_female` 與 `mature female` 命名不一致；G1 若想手動加角色特徵需靠觸發詞欄位或補充描述 |
| M5 | 只有 1 個 checkpoint | 無法做 checkpoint 對照（角色漂移歸因少一條路徑） |

### 7.3 已確認的具體資料缺陷（可直接修，本輪未動）

**D1 — 歷史不記錄尺寸（欄位名不一致）**

- 前端送出：`app.js:1443` `w: o.w, h: o.h, batch_size: o.n`
- 後端讀取：`history_db.py:815` `for key in ("seed", "steps", "cfg", "width", "height", "batch_size")`
- 結果：`generation.width`／`generation.height` 對**全部 51 筆 ui_ingest 紀錄皆為 NULL**（實測），而 `seed/steps/cfg/sampler/scheduler/batch_size/ckpt/loras` 都正常。
- 可見後果：`_row_item()` 回傳 `w: null, h: null` → 歷史卡顯示 `?×?`、燈箱顯示 `null×null`（T1/T2 驗收報告已記錄此現象）、G1 無法從歷史取得來源圖尺寸。
- 修法（1 行級別，**本輪未修改**）：前端改送 `width`／`height`，或後端同時接受 `w`／`h`。建議後端兼容兩者，既有資料不受影響。

---

## 8. 是否已具備進入實際生圖驗收的條件

### 結論：**尚未具備，但只差「啟動服務 + 一次性前置設定 + 使用者確認來源圖」三件事，素材與程式能力已足夠。**

| 判準 | 結果 |
|---|---|
| 有可用角色 LoRA 且已有真實 A/B 證明能喚起角色 | ✅ Amora 0.8 + Group 1（A/B 組 C 已證實） |
| 有可還原的來源圖（完整 sel + LoRA 快照 + prompt_model） | ✅ 51 筆 `ui_ingest`；推薦 `ui_2358be59…_00001_.png` |
| UI 能走完「載入角色 Prompt → 改姿勢 → 生成 → 找回 → 延伸」 | ✅ 逐段追蹤程式碼確認（§4.1） |
| 分類替換能只換姿勢、保留角色 | ✅ 已有「只換姿勢」快捷預設；但成人姿勢詞跨分類殘留需人工處理（L2） |
| 生成結果會入庫並可找回 | ✅ `ui_ingest` 路徑 51/51 全數入庫 |
| 服務在跑 | ❌ ComfyUI 與 Simple UI **皆未啟動** |
| 觸發詞已就緒 | ❌ 需一次性設定（LoRA metadata 無觸發詞） |
| 使用者已確認來源圖與保留／變更元素 | ❌ 尚未確認 |

### 進入實際生圖驗收的最小啟動清單（依序）

1. 使用者啟動 ComfyUI 與 Simple UI（控制台），確認 `http://127.0.0.1:7860` 可開。
2. LoRA 面板：選 `Amora` → 權重 0.8 → 觸發詞填入 Group 1 11 詞 → autoTrigger 開。
3. 使用者指定來源圖（建議 `ui_2358be59…_00001_.png`）並確認固定／變更元素。
4. 依 §6.2 跑 R0–R3（4 張）＋ 記錄 §6.5 欄位，每輪生成前確認「最終標籤」預覽。
5. 每輪結束確認：新圖入庫、來源圖仍在、可用同種子延伸。

---

## 9. 未執行項目及原因

| 未執行 | 原因 |
|---|---|
| 實際生圖、GPU 測試 | 本輪明確禁止 |
| 啟動／停止／重啟 ComfyUI 與 Simple UI | 本輪明確禁止（故 G1 未能做真實 UI 實測） |
| 修改任何程式碼／設定／localStorage／資料庫 | 本輪只授權唯讀調查＋新增一份報告 |
| 修正 D1（w/h 欄位名）、L2（姿勢跨分類）、L3（缺少警告） | 屬程式修改，超出本輪授權；已記錄為缺口 |
| 在使用者 Chrome 實測 UI | 服務未啟動，無頁面可測；browse relay 已確認連線可用，待服務啟動後即可實測 |
| 下載／搬移／刪除模型或素材、讀取 API Key／Cookie／憑證 | 本輪明確禁止 |
| 讀取 `devtools/reports/amora-lora-ab-20261126/` 原始產物目錄 | `devtools/reports/README.md` 明載該類 A/B 產物目錄「禁止讀取／移動／刪除」；本輪只讀該次驗收報告文字，未動原始資料 |
| Git stage／commit／push／reset／restore／stash／checkout／clean | 本輪明確禁止 |
| 更新 `devtools/reports/README.md` 索引 | 本輪授權僅新增一份報告；索引條目待下次文件維護時補（見 §10 D6） |
| 刪除暫存分析腳本 `%TEMP%\g1_probe*.py`、`g1_lora_meta.py` | 僅存於 `%TEMP%`，不影響專案或使用者資料（可隨系統清理） |

---

## 10. 風險與需要產品負責人決策的事項

| # | 事項 | 說明 | 建議決策 |
|---|---|---|---|
| D1 | **修不修歷史尺寸缺失** | 前端送 `w/h`、後端讀 `width/height` → 227 筆中 51 筆 UI 生成紀錄的尺寸全空；歷史卡顯示 `?×?`、燈箱 `null×null` | 建議修（後端兼容 `w/h`，1 行級別、不動既有資料）。G1 期間可先記錄尺寸於手動表格 |
| D2 | **觸發詞取得途徑要不要產品化** | 兩支本機 LoRA 的 metadata 都沒有觸發詞；使用者必須手動貼 11 個詞，或走 Civitai「作者建議」再逐項挑 | 選項：(a) 維持手動 + 既有作者建議路徑；(b) 讓 `_lora_meta_extract` 另認 Kohya 慣用鍵 `trained_words`（仍不會有，因為這兩支檔案真的沒有）；(c) 為「已驗證的角色 LoRA」建立本機手冊。**建議 (a)+(c)，不建議為了這件事改 workflow** |
| D3 | **姿勢與成人姿勢跨分類怎麼處理** | `straddling`／`cowgirl position`／`spread legs` 屬 `adult`，「只換姿勢」不會移除 → 新舊姿勢衝突（§5.4 已用基準圖演算） | 選項：(a) 在「只換姿勢」預設同時帶出 posture 候選並提示衝突；(b) 在 CATS 端把純姿勢詞統一歸 pose；(c) 保持現狀，改由文件教學。**建議 (a)，最不動分類表** |
| D4 | **`original` 來源缺目前來源時要不要警告** | 目前只有 `reconstructed` 會擋（L3），`original` 直接移除該分類不提示 → 可能整組刪掉角色特徵 | 建議補上與推定資料相同的「目前提示詞沒有可帶入的該分類內容」提示（只提示、不阻擋） |
| D5 | **G1 的通過門檻要產品定調** | 模型不保證角色絕對一致；§6.3 建議門檻是「角色一致性／動作差異每輪 ≥1、總分 ≥6/8、操作便利性 ≥1」 | 請產品負責人確認門檻，尤其是「操作便利性 ≥1」是否為必要條件 |
| D6 | **報告索引是否補登** | `devtools/reports/README.md` 未列本報告；該檔目前已是 modified 狀態（本輪未動） | 建議在下次文件維護時統一補登，本輪不動 |
| D7 | **是否接受 G1 只有三個一致性槓桿** | 無參考圖／img2img／ControlNet（§3.5、§5.3 L6/L8） | 產品需明確：G1 驗收時角色漂移的責任邊界是「LoRA+觸發詞+固定描述」，UI 只需保證這三者可穩定重現與追溯 |
| D8 | **G1 是否納入「每次生成前必須看預覽」強制流程** | 分類替換有預覽，但使用者可略過 | 建議在 G1 驗收腳本中要求每輪先看預覽再生成，並記錄預覽與實際 Prompt 是否一致（同時回饋 §2.4「預覽與實際套用一致」待驗收項） |

### 主要風險

1. **把模型限制誤判成 UI 缺陷**（§6.4 已給判別方法；驗收時必須先看「實際送進模型的 Positive」再下結論）。
2. **觸發詞前置沒做好就開跑** → 第 1 輪就會得到「角色沒出來」的假失敗（A/B 組 B 已示範）。
3. **基準圖姿勢殘留**（§5.4）→ 每輪結果都會混入舊姿勢，動作差異評分失真。
4. **本輪無實機驗證**：所有 UI 能力判定都來自程式碼與資料流追蹤，**未經真實瀏覽器點擊**。服務啟動後必須先做一次「分頁載入 → 歷史庫 → 燈箱 → 還原 → 分類替換 → 生成」的端到端煙霧測試再開始評分。

---

## 11. 一句話結論

**程式與素材面已具備 G1 條件**：有已被真實 A/B 證明能喚起角色的 Amora LoRA（0.8 + Group 1 觸發詞）、有 51 筆可完整還原的 UI 生成歷史紀錄（推薦 `ui_2358be59…_00001_.png` 為基準）、UI 的「還原已保存的提示詞狀態 → 分類替換（只換姿勢）→ 生成 → 歷史庫找回 → 同種子延伸」全鏈路在程式碼上完整存在；但 **ComfyUI 與 Simple UI 目前都沒啟動、觸發詞尚未設定、使用者尚未確認來源圖與保留／變更元素**，因此尚不能開始實際生圖。另實測發現兩個可修的具體缺陷：歷史不記錄尺寸（前端送 `w/h`、後端讀 `width/height`）與成人姿勢詞跨分類殘留（「只換姿勢」不會移除 `straddling` 等），兩者都在下一輪動工前處理最省事。
