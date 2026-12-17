# 歷史圖片資料層與完整歷史庫架構設計

> Task ID：`history-library-architecture-design`　日期：2026-11-28
>
> **性質：唯讀調查 + 架構設計。本報告是唯一新增檔案；未改程式碼、未讀寫 localStorage、未掃描使用者圖片、未建立資料庫、未連正式服務。**
>
> 標記慣例：`[F]` = 從目前磁碟原始碼／實際執行環境驗證的事實；`[I]` = 本報告提出的設計推論與建議；`[U]` = 需實機或使用者資料才能確認，本任務不驗證。

> **R1 補正版本說明（2026-11-28）**：本報告已依 ChatGPT 獨立審查補正 R1～R7。原有 §1–§20 的歷史調查結果**完整保留**，新版判斷集中在新增的 **§21 ChatGPT 獨立審查補正（R1）**；凡新章節與舊章節衝突，**以 §21 為準**，舊段落已就地加上可追溯的「R1 修正」註記。補正後仍為唯讀設計文件，未建立資料庫、未讀寫 localStorage、未掃描圖片、未修改程式碼或正式服務。

---

## 1. 任務摘要

產品負責人已確認採用 **方案 B：建立真正完整的歷史圖片庫**，整合五類來源：

1. 未來由 Simple UI 生成的圖片；
2. ComfyUI 輸出資料夾既有圖片；
3. 使用者自訂輸出資料夾圖片；
4. 有完整生成 metadata 的圖片；
5. 沒有 metadata、但仍值得保留的普通圖片。

資料分兩層：`[I]`

- **一般圖片紀錄**：至少可瀏覽、搜尋、WD14 反推；不要求有任何生成參數。
- **完整生成紀錄**：另存 Prompt / Negative / LoRA / 生成參數，支援還原與重用。

核心結論（`[F]` + `[I]`）：目前系統**沒有後端歷史 API、沒有索引、沒有 metadata 解析**，歷史只是 `localStorage.ui.gallery` 最多 24 筆的 URL 清單（`app.js:49`、`app.js:1082`）。完整歷史庫需要新增後端索引層，但**不能把「有沒有 metadata」當作「能不能進歷史庫」的條件**；也**不能把重新掃描當成覆寫使用者收藏／備註的機會**。

---

## 2. Repository 與 Git 狀態

| 項目 | 值（本次任務開工時驗證） |
|---|---|
| Repo | `C:/ComfyUI/simple_ui`（唯一本專案 repo） |
| Branch | `main` |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Ahead / Behind | `0 / 0` |
| Staged | 空 |
| Tracked modified（5） | `AGENTS.md`、`README.md`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md` |
| Untracked | `devtools/reports/amora-lora-ab-20261126/*`、`devtools/reports/lora-ab-20261126/*`、`documentation-deprecation-audit-2026-11-28.md`、`documentation-modernization-2026-11-28.md`、`history-creative-workflow-audit.md` |

上游 `C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\.git` 依規範忽略，未視為本專案、未寫入。`[F]`

**收尾狀態**：同上；唯一新增檔案為本報告；HEAD／Remote／staged／既有 modified 與 untracked 全部原樣保留。`[F]`

---

## 3. AGENTS 遵循情況

| 規範來源 | 遵循情形 |
|---|---|
| `C:\ComfyUI\AGENTS.md`（303 行） | 完整閱讀。遵守：只查 `simple_ui` repo、不遞迴搜尋 `.git`、不直連 8188 WS、靜態白名單、`ui.extra` 不回讀舊 `pos`、`sel`/`combos`/`adult` 格式不變、一屏不捲動、hover 不變尺寸、系統字、inline SVG、歷史存在性問 `/api/check`、`comfy:false` 不刪紀錄。 |
| `C:\ComfyUI\simple_ui\AGENTS.md`（293 行） | 完整閱讀。遵守：原生 HTML/CSS/JS + IIFE、無框架無 build、後端只用標準庫、`server.py` 路由集中 `do_GET`/`do_POST`、持久化 key 契約、不得洩漏 API Key、不讀取 A/B 原始資料目錄、不停止正式服務。 |
| 上游 ComfyUI `AGENTS.md` | 依本專案規範視為上游檔案，**不當作本專案規範**；僅把它的 `nodes.py`／`folder_paths.py`／`server.py` 當作唯讀資料來源。 |
| `devtools/README.md`、`devtools/reports/README.md` | 已讀。報告定位為設計紀錄，測試數字屬早期快照，不冒充現況。 |

唯讀限制落實：未掃描 `D:\ComfyUI_output`、未讀取任何圖片檔、未讀寫瀏覽器 localStorage、未建立 SQLite、未呼叫 `/api/reverse`、未執行 Git 寫入。`[F]`

---

## 4. CodeGraph 狀態

```
Project: C:\ComfyUI\simple_ui
Files: 47   Nodes: 1,631   Edges: 7,201
DB Size: 9.68 MB   Backend: node:sqlite — built-in (full WAL)   Journal: wal
✓ Index is up to date
```

- 先用 `codegraph_explore` 取得符號原始碼與呼叫路徑，再以 `read` 驗證關鍵行號。`[F]`
- 本任務唯讀，未執行 `codegraph sync` / `index`；`.codegraph/` 視為衍生索引。`[F]`

本機能力檢查（唯讀執行 import，非使用者資料）：`[F]`

| 能力 | 結果 | 設計含義 |
|---|---|---|
| Python | `3.13.14`（ComfyUI embedded） | 符合專案 Python 3.10+ 要求 |
| `sqlite3.sqlite_version` | `3.50.4` | SQLite 可用且為標準庫 |
| `CREATE VIRTUAL TABLE ... USING fts5` | `ok` | 本機可做全文搜尋 |
| `PIL.__version__` | `13.0.0` | 本機可讀 metadata／產縮圖 |

> **重要限制 `[F]`**：`simple_ui/AGENTS.md:50,242` 要求 `server.py` **只用標準庫**、不引入第三方套件。Pillow 雖在本機 embedded Python 存在，**公開 Repo 不得假設使用者環境也有**。FTS5 是 SQLite 編譯選項，本機可用不代表所有發行版皆有。設計必須提供降級路徑（§5.4、§12.2）。

---

## 5. ComfyUI metadata 調查

### 5.1 輸出檔案命名與路徑 `[F]`

`folder_paths.get_save_image_path()`（上游 `folder_paths.py:529–575`）：

- `filename_prefix` 可含 `%year%` / `%month%` / `%day%` / `%hour%` / `%minute%` / `%second%` / `%width%` / `%height%`（`:541–554`）。
- `subfolder = os.path.dirname(normpath(prefix))`，`filename = basename(...)`（`:556–557`）。
- 實際路徑 `os.path.join(output_dir, subfolder)`，並用 `is_within_directory()` 阻擋寫出輸出資料夾（`:559–566`）。
- counter 由**目錄內現存檔名最大數字 + 1** 決定（`:568–574`）：`{filename}_{counter:05}_.png`。
  - `[I]` 含義：刪除最大編號檔或改名後重新生成，可能重用同名 counter；**檔名不是全球唯一識別碼**。

Simple UI 的 `wf()`（`app.js:801–815`）使用 `filename_prefix: "ui_" + o.fileTag`，其中 `fileTag = crypto.randomUUID()`（`generate()` 附近，`app.js:984–989`，前次審計已驗證）。`[F]`

- `[I]` 因此 Simple UI 新圖的 prefix 幾乎不會與舊圖／其他工作流程碰撞；這是「新生成可直接 ingest、不必全掃」的關鍵。

### 5.2 PNG：目前唯一可靠、可預期的 metadata 載體 `[F]`

`SaveImage.save_images()`（上游 `nodes.py:1702–1728`）：

```python
if not args.disable_metadata:
    metadata = PngInfo()
    if prompt is not None:
        metadata.add_text("prompt", json.dumps(prompt))
    if extra_pnginfo is not None:
        for x in extra_pnginfo:
            metadata.add_text(x, json.dumps(extra_pnginfo[x]))
...
img.save(..., pnginfo=metadata, compress_level=self.compress_level)
```

- `prompt` 是 **API prompt graph（node id → class_type + inputs）**，不是自然語言提示詞。
- `extra_pnginfo` 常見 key 是 `workflow`（UI 工作流 graph），由上游 `comfy_api/latest/_ui.py:80–91` 的 `_create_png_metadata()` 寫入。
- 兩者都可被 `--disable_metadata` 關掉（`nodes.py:1710`、`_ui.py:83`）。

**Simple UI 目前的行為 `[F]`**：`app.js::wf()` 的 POST body 只含 `{prompt, client_id}`，**沒有 `extra_pnginfo`**；全 repo grep `extra_pnginfo|pnginfo|disable_metadata` 只有前次審計報告一處命中。因此：

- Simple UI 生成的 PNG 若 metadata 未停用，會含 `prompt` graph，但**不會有 `workflow` graph**。
- 該 `prompt` graph 已足以還原：`ckpt_name`（node 1）、正負面文字（node 2/3）、`width/height/batch_size`（node 4）、`seed/steps/cfg`、固定 `sampler_name="dpmpp_2m"`、`scheduler="karras"`（node 5）、LoRA 鏈與 `strength_model/strength_clip`（`loraApplyToWorkflow`，`app.js:774–799`）。
- `[I]` 這是完整的生成參數來源；但**需要解析 PNG tEXt 並把 graph 映射回欄位**，Simple UI 目前完全沒做。

### 5.3 WebP / JPEG / AVIF / EXR `[F]`

| 格式 | metadata 寫法（上游程式碼） | 可用程度 |
|---|---|---|
| PNG（一般） | `PngInfo` tEXt：`prompt` + `extra_pnginfo` 各 key（`nodes.py:1709–1720`） | 最可靠 |
| PNG（APNG） | `comf` chunk，`key\0json`，`after_idat=True`（`_ui.py:94–116`） | 可解析但不同機制 |
| WebP（動畫） | EXIF：`0x0110`(Model) = `"prompt:" + json`，`0x010F`(Make) 起遞減放 `extra_pnginfo`（`_ui.py:119–131, 203–230`） | `[I]` 可解析但 key 多時會互撞；非標準 tEXt |
| AVIF | `metadata` dict 直接帶 `prompt` 與 `extra_pnginfo`（`comfy_extras/nodes_images.py:2210–2235`） | 容器支援度不一 |
| EXR | `inject_exr_metadata()`（同檔 `:2252`） | 少見 |
| JPEG | `SaveImageAdvanced` 的 metadata 注入分支只處理 `png` / `exr` / `avif`（`:2249–2253`）；**沒有 jpeg 分支** | `[I]` 標準 SaveImageAdvanced 輸出的 JPEG 大概率沒有 prompt/workflow |
| 通用 | `--disable_metadata` 時全部不寫 | 完全無 metadata |

> `[U]` 使用者實際 ComfyUI 的啟動參數是否含 `--disable_metadata`、實際輸出有哪些格式、圖檔是否被外部工具移除 metadata — 本任務未檢查任何圖片／設定，全部列為待驗證。

### 5.4 metadata 解析的實作限制 `[F] + [I]`

- `[F]` 前端（`browse.eval` 隔離世界亦同）從不讀 PNG metadata；browser 端要解析需自己寫 PNG chunk reader，成本高且無必要。
- `[I]` 建議解析放在後端：PNG 用**純標準庫** `struct` + `zlib` 讀 tEXt/iTXt chunk 即可拿到 `prompt`；不需要 Pillow。
- `[I]` WebP/JPEG/AVIF/EXIF 可選：啟動時 `try: import PIL`，有就解析，沒有就標記 `metadata_level=none` 並照樣入庫（不可因此拒絕圖片）。
- `[I]` 解析失敗一律降級為「一般圖片紀錄」，不得讓整筆入庫失敗，也不得把解析失敗當成空 Prompt。

---

## 6. 輸出資料夾調查

### 6.1 來源與優先順序 `[F]`

`server.py:342–372, 489–545`：

1. `COMFY_OUTPUT_DIR`（明確設定但無效 → **保持錯誤，不回退**，`server.py:530–532`）；
2. 未設定才讀 `DATA_DIR/output_dir.txt`（`server.py:533–545`）；
3. 都沒有 → `OUTPUT_DIR = None`。

- `OUTPUT_DIR` 是**目前行程的記憶體狀態**，`set_output_dir()` 在同一把 `_OUTPUT_LOCK` 內更新記憶體並寫保存檔（`server.py:501–521`），避免交叉覆蓋。
- `DATA_DIR = %LOCALAPPDATA%\SidSimpleUI`（`server.py:80–90`）。
- 驗證：`_parse_output_dir()`（`:342–359`）要求絕對路徑、存在、是資料夾、可列出、可寫；`_output_dir_conflicts()`（`:464–478`）擋磁碟根、程式資料夾內、與 WD14 暫存重疊；最後 `realpath()` 正規化。

### 6.2 與 ComfyUI 自己輸出目錄的關係 `[F]`

- ComfyUI 預設輸出：`folder_paths.py:69` `os.path.join(base_path, "output")`；`main.py:155–159` 用 `--output-directory` 呼叫 `set_output_directory()`；CLI 定義在 `comfy/cli_args.py:72`。
- `[I]` Simple UI 的 `OUTPUT_DIR` 是**另設的一份設定**，不自動讀取 ComfyUI 的 argv。前次審計已知使用者環境用 `--output-directory D:\ComfyUI_output`，但 simple_ui 仍需自己設定同一路徑才能刪圖／開資料夾。
- `[U]` 兩者是否一致的實際設定未檢查；設計應把「Simple UI 已知輸出根」與「ComfyUI 實際輸出根」視為可能不同，並提供明確設定入口。

### 6.3 圖片讀取與刪除路徑 `[F]`

| 項目 | 現況 |
|---|---|
| `/comfy/view` | `_proxy()` 直接把 `/comfy/*` 轉送 `COMFY + path`（`server.py:1731–1750`）。前端歷史 URL 是 `/comfy/view?filename=...&subfolder=...&type=output`（`app.js:1067–1070`）。 |
| `/api/check` | POST，`_check_files()`（`server.py:2106–2146`）對前 **60** 筆發 `HEAD /view`；`comfy_up()`  false → 全部當還在（`:2119–2121`）；網路錯誤 3 次也回 `comfy:false`（`:2139–2143`）。 |
| `/api/delete` | `_delete_file()`（`server.py:2179–2250+`）：`OUTPUT_DIR` 未設 → 409；擋 `..`、`:`、`\`、`/`；只准 `type=output`；`realpath` + `commonpath` 邊界；再向 ComfyUI `/view` 做 HEAD 與 GET 串流 SHA-256 內容比對。 |
| 靜態檔 | `_static()`（`server.py:2545–2580`）用 `realpath`/`commonpath` 擋 symlink 逃逸，副檔名白名單 `ALLOWED`（`:378`）。 |
| 上游 `/view` | `server.py:599–749`：擋 `..`／開頭 `/`、`subfolder` commonpath 檢查、`os.path.basename(filename)`、危險 content-type 轉附件。 |

**設計含義 `[I]`**：新歷史 API **不得直接接受使用者提供的檔案路徑**。所有讀圖／縮圖／刪除都必須先由 ID 查索引得到已驗證的相對路徑，再走既有 `/comfy/view` 或沿用 `_delete_file()` 的雙重確認。

### 6.4 來源涵蓋策略 `[I]`

| 來源 | 是否可在不侵犯隱私下自動涵蓋 | 做法 |
|---|---|---|
| ComfyUI 預設輸出 | 僅當 `OUTPUT_DIR` 明確指向它 | 只掃已設定根，不猜 `base_path/output` |
| Simple UI 自訂輸出 | 是 | 用 `OUTPUT_DIR`／`output_dir.txt` |
| 其他使用者指定資料夾 | 是，但需明確授權 | 新增「加入資料夾」入口，沿用 `X-SimpleUI` + Origin 同源守衛與 `_validate_output_dir()` 驗證；不可遞迴到上層或 Repo |
| 使用者手動移動過的圖片 | 部分 | 在新根下可重新被發現；舊記錄標 `missing`，**不自動刪** |
| 沒有 metadata 的圖片 | 是 | 一律可入庫，只是 `metadata_level=none` |

---

## 7. 歷史圖片識別方案

### 7.1 方案比較 `[I]`

| 識別方式 | 優點 | 缺點 | 適用 |
|---|---|---|---|
| 絕對路徑 | 最直观；可直接開檔 | 改名／移動即失效；在不同機器／磁碟機失效；可能外洩本機路徑 | 快取用，不可當主 ID |
| 相對於已設定根的路徑 | 更動根設定後仍可用；不外洩絕對路徑 | 根本身改變就失效；同名檔案在不同 subfolder 需一起比較 | **主索引鍵的一部分** |
| 檔案大小 + mtime | 便宜，增量掃描必備 | 改內容但大小/mtime 不變會漏；被工具 touch 會誤判更新 | **變更偵測** |
| SHA-256 內容雜湊 | 改名／移動仍可認；可抓重複；刪除前内容比對已有先例 | 大檔成本高；首次要讀完整檔案 | **去重／刪除驗證／可選** |
| UUID（index 產生） | 穩定、不依赖檔案；可作為 API ID 與使用者資料鍵 | 重新建索引會變，需靠指紋重新對應 | **主鍵 `id`** |

### 7.2 建議的層級識別 `[I]`

```
id             = uuid4，索引主鍵，API 只認它（不認使用者路徑）
file_key       = normalize(subfolder) + "\0" + filename + "\0" + type
                 （沿用 app.js:78–84 fileKey 的概念，但改成相對路徑语义）
stat_sig       = size + mtime_ns + inode/file_id(Windows 可用 os.stat().st_ino)
content_sha256 = 惰性計算；用於去重、內容比對、遷移指紋
```

- 增量掃描先比 `stat_sig`，只有「新檔」或「stat 改變」才讀 metadata／算 hash。
- 同一內容不同路徑 → 保留兩筆**索引紀錄**，但共用 `content_sha256` 並在 UI 標「重複」；**不自動刪任何一張**（產品要求不得擅自清理使用者圖片）。
- 檔案消失 → 記錄 `status=missing`，保留使用者收藏／備註；`[F]` 這與目前 `syncGallery` 只移除 `ui.gallery` 紀錄的行為不同，新設計**不移除、只標記**（`app.js:1237–1240` 是舊行為）。
- metadata 與索引不一致 → 以**檔案系統為真相**，但保留 `metadata_conflict` 旗標與舊值快照供人工判斷；重新掃描不得覆寫 `user_meta`。

> **R1 修正（見 §21.2）**：上面的 `file_key = subfolder + filename + type` **不足以作為完整識別鍵**。正式設計改為 `root_id + normalized_relative_path + type`（位置識別），並把內容、紀錄、使用者資料三種識別拆成不同欄位；本段保留作為歷史脈絡。

### 7.3 常見邊界情境 `[I]`

| 情境 | 處理 |
|---|---|
| 改名 | `file_key` 變；靠 `content_sha256` 合併為同一 `asset`，保留新路徑 |
| 移動到新根 | 新根納入來源後重新發現；舊根紀錄標 `moved` |
| 同名不同內容 | `file_key` 同但 hash/stat 不同 → 兩筆紀錄，UI 明示 |
| 重複圖片 | hash 相同 → 群組標記，不自動刪 |
| 圖片刪除 | `status=missing`；只從瀏覽清單隱藏，紀錄保留 |
| metadata 不存在 | `metadata_level=none`，照樣入庫 |
| metadata 與索引不一致 | 以檔案為準更新技術欄位；保留 `metadata_conflict` 與使用者欄位 |

---

## 8. 索引及同步方案

### 8.1 索引載體比較 `[I]`

| 方案 | 開發成本 | 維護成本 | 效能 | 安全性／完整性 | 遷移風險 | 擴充性 |
|---|---|---|---|---|---|---|
| JSON 單檔 | 低 | 低～中 | O(N) 搜尋；整檔重寫有競態 | 無交易；中斷易損 | 低 | 低 |
| SQLite（`sqlite3` 標準庫） | 中 | 中 | 索引 + FTS5；增量快 | 交易／WAL／並發成熟 | 中（schema 版本） | 高 |
| SQLite + 事件日誌混合 | 中高 | 中高 | 同 SQLite；重建較慢 | 最強（可重建、可稽核） | 中 | 高 |

本機已驗證 `sqlite3` + FTS5 可用（§4）；SQLite 是標準庫，不違反「只用標準庫」。`[F]`

### 8.2 同步操作設計 `[I]`

| 操作 | 觸發 | 行為 |
|---|---|---|
| 初次建立索引 | 首次開啟新版本／手動 | 只掃已設定根；分批（例如每批 200 檔）且批間短暫讓出；不讀整張圖內容 |
| 新圖片加入 | 生成完成時前端 `POST /api/history/ingest`（帶 `fileTag` + 完整 snapshot） | **直接 upsert，不掃資料夾**；這是避免生圖時 I/O 的關鍵 |
| 增量同步 | 背景低優先輪巡（例如 5–10 分鐘）或視窗 focus | 只比 `stat_sig`；新檔才解析 metadata |
| 手動重新掃描 | 使用者按「重新整理歷史」 | 明確進度與完成提示；可選「完整重新計算 hash」 |
| 檔案不存在 | 任何同步 | 標 `missing`；不刪紀錄、不刪圖、不覆寫使用者欄位 |
| 去重 | 完整掃描或 ingest | hash 相同 → 標 duplicate group |
| 中斷恢復 | 下次啟動 | `scan_state` 記錄已處理的 `file_key` + cursor；重跑幂等 |
| 索引損壞 | 啟動時 PRAGMA integrity_check | 先備份損檔到 `DATA_DIR`，再從事件日誌／檔案系統重建；不碰圖片 |

### 8.3 不干擾生圖的具體做法 `[I]`

- **不要用檔案系統事件監控**（需第三方套件／平台相依，違反無新依賴）；用低頻輪巡 + `stat`。
- 背景掃描設「預算」：單次最多 N 個檔案、每次最多 M ms，超過就下次續；生成中（`S.running`）自動降頻或暫停。
- metadata 解析只讀檔頭（PNG chunk 逐個讀到 IEND 為止），不解碼像素。
- 縮圖按需產生並快取，不在掃描時產。

```mermaid
flowchart LR
  A[generate 完成] --> B[snapshotNow 完整資料]
  B --> C[POST /api/history/ingest]
  C --> D[(SQLite 索引)]
  E[背景增量掃描] -->|stat_sig 比對| D
  F[使用者手動重掃] --> D
  D --> G[GET /api/history 分頁]
  G --> H[縮圖 /api/history/id/thumb]
  H --> I[燈箱 / WD14 / 重用]
```

---

## 9. 圖片 metadata 資料模型

### 9.1 三層資料分離（不可混淆）`[I]`

| 層 | 來源 | 重新掃描可否覆寫 | 說明 |
|---|---|---|---|
| 原始圖片 metadata | PNG tEXt／EXIF／AVIF 等 | 可（以檔案為真相） | 只讀，不包含使用者意見 |
| Simple UI 生成紀錄 | ingest 傳入的 snapshot／從 `prompt` graph 解析 | 可，但需保留 `source` 與舊值快照 | 技術事實 |
| 使用者管理資料 | 收藏／標籤／備註／來源標記 | **絕對不可覆寫** | 獨立表，只按 `id` 更新 |

### 9.2 建議表格（SQLite）`[I]`

**`images`（基本資料，所有圖片都有一筆）**

| 欄位 | 型別 | 來源 | 備註 |
|---|---|---|---|
| `id` | TEXT PK | 索引產生 | UUID，API 只認它 |
| `source_root` | TEXT | 設定 | 相對化標記，不對外曝絕對路徑 |
| `subfolder` | TEXT | 路徑 | 正規化 `/` |
| `filename` | TEXT | 路徑 | |
| `type` | TEXT | 路徑 | 目前只有 `output` |
| `file_key` | TEXT UNIQUE | 衍生 | 相同根內唯一 |
| `size` / `mtime_ns` / `inode` | INT | `os.stat` | 變更偵測 |
| `width` / `height` | INT | 讀檔頭 | 失敗可為 NULL |
| `format` | TEXT | magic/副檔名 | png/webp/jpeg/... |
| `content_sha256` | TEXT | 惰性 | 去重／刪除驗證 |
| `created_at` / `modified_at` | INT | 檔案時間 | |
| `indexed_at` / `status` | INT / TEXT | 索引 | status: ok/missing/duplicate |
| `metadata_level` | TEXT | 解析 | `none` / `partial` / `full` |

**`gen_meta`（完整生成紀錄；可為 0 列）**

| 欄位 | 來源 |
|---|---|
| `image_id` FK | images |
| `source` | `ui_ingest` / `png_prompt` / `png_workflow` / `manual` |
| `prompt` / `neg` | snapshot 或 graph node 2/3 |
| `prompt_present` / `neg_present` / `extra_present` | **布林，區分「缺欄位」與「空字串」** |
| `sel_json` / `extra_raw` | `Tags.snapshot()` 的 `[{t,w}]`／`ui.extra` |
| `seed` / `steps` / `cfg` / `w` / `h` / `n` | graph node 4/5 或 snapshot |
| `ckpt` / `sampler` / `scheduler` | graph node 1/5 |
| `loras_json` | `loraSnapshot()` 完整陣列 |
| `loras_present` | **布林；`loras:[]` = 1，缺欄位 = 0** |
| `raw_prompt_graph` | 解析出的原始 graph（可選，除錯用） |

**`lora_rows`**：`image_id`、`name`、`display`、`strength`、`personal_triggers_json`、`auto_trigger`、`no_trigger_needed`、`order`。

**`user_meta`（只按 id 寫，重掃不碰）**：`favorite`、`tags_json`、`note`、`source_label`、`hidden`、`updated_at`。

**`scan_state` / `migration_state` / `events`**：分別記錄掃描 cursor、遷移版本與狀態、append-only 事件日誌（ingest/discover/delete/index_remove）。

**`fts`**：FTS5 virtual table 索引 `prompt / neg / extra / note / filename`；無 FTS5 時降級為 `LIKE` + 記憶體過濾。`[I]`

### 9.3 完整程度的呈現 `[I]`

- `metadata_level=full`：可還原 Prompt/Negative/LoRA/參數 → 顯示「正向套用／狀態還原／分類套用」。
- `metadata_level=partial`：只有部分欄位 → 只開啟可用的按鈕，其餘 disabled 並附白話原因。
- `metadata_level=none`：一般圖片 → 可瀏覽、搜尋檔名／標籤、WD14 反推；**不顯示「套用」按鈕**，但不隱藏圖片。

> **R3 修正（見 §21.4）**：單一 `metadata_level` 會把「PNG prompt graph 推導出的文字」誤當成「Simple UI snapshot 完整」。正式設計改為逐欄位能力表 `meta_fields`（存在／可解析／來源／是否推導／可否還原），並以操作能力矩陣決定按鈕是否啟用；本段的三值分級保留作為粗略摘要。

---

## 10. localStorage 遷移方案

### 10.1 舊資料結構 `[F]`

`app.js:1067–1079` 每筆 gallery item：

```
{ url, filename, seed, w, h, sel, extra, neg, prompt, loras, at }
```

- `loadJSON("ui.gallery", [])` 後 `slice(0,24)`（`app.js:20–26, 49`）。
- 生成時 `[...items, ...S.gallery].slice(0,24)` 再 `saveJSON`（`app.js:1082–1083`）；同步刪除時 save（`app.js:1237–1240`）。
- **沒有** `ckpt / steps / cfg / sampler / scheduler / n / promptId`；`promptId` 只在 `ui.genLog` 50 筆環形緩衝。
- `fileKey = filename + "\0" + subfolder + "\0" + type`（`app.js:75–84`）。

### 10.2 必須保留的語意 `[F]`

| 欄位 | 舊行為 | 遷移規則 |
|---|---|---|
| `neg` | `buildReusePlan`：`hasOwnProperty('neg') && typeof string` 才 replace，否則 keep（`app.js:1352`） | 缺欄位 → `neg_present=0`；空字串 → `neg_present=1` 且值為 `""`。**不可把缺欄位當成空 Negative** |
| `loras` | `Array.isArray(item.loras)` 才 replace；`[]` 會清空，缺欄位保留（`app.js:1334, 1354–1358`） | `loras_present = Array.isArray`；`[]` = 1 且空，缺欄位 = 0。**不可把缺欄位誤判成 `[]`** |
| `sel` / `extra` | `hasPositiveSnapshot()` 要求 sel 是 `{t}` 陣列 + extra 是字串（`app.js:1502–1507`） | 兩者皆知足標 `full`，否則標 `partial`；不得補空值冒充完整 |
| `prompt` | 純文字 o.pos（`app.js:1076`） | 存為 `prompt` 但 `source=legacy_localstorage`，標 `partial`（因為缺生成參數） |

### 10.3 遷移程序 `[I]`

```mermaid
stateDiagram-v2
  [*] --> Idle: ui.historyMigration 不存在
  Idle --> Running: 新版本首次啟動
  Running --> Running: 逐筆 upsert（交易）
  Running --> Done: COMMIT 成功後寫 marker
  Running --> Idle: 中斷／例外 → ROLLBACK，marker 不寫
  Done --> Done: 重跑跳過（幂等）
```

1. 讀 `ui.gallery`（**唯讀，不刪不改**），逐筆算 `legacy_fingerprint = fileKey + "|" + seed + "|" + at`。
2. 以 `legacy_fingerprint` 做 UNIQUE upsert 到 `gen_meta`；重跑只更新技術欄位，不重複建 `images`。
3. 全部在同一 SQLite 交易內完成；`ui.historyMigration = {v, status, count, at}` 只在 commit 後寫。
4. 中斷 → rollback → 下次從頭重跑，結果相同。
5. 舊 UI 相容：**繼續寫 `ui.gallery`**（格式不變、上限 24 不變），新 DB 是加法；未知 key 舊 UI 會忽略。
6. 不得回讀舊 `pos` key（`C:\ComfyUI\AGENTS.md:54`）。

> `[U]` 本任務未讀取使用者 localStorage；真實舊資料是否有非預期欄位／損壞 JSON，需實機遷移測試確認。

---

## 11. 完整歷史 API 設計（草案）`[I]`

所有路線走同源 `/api/*`；寫入類比照 `_set_output_dir()` 要求 `X-SimpleUI: 1` + Origin 白名單。

| Method | Path | 說明 | 重要參數 |
|---|---|---|---|
| GET | `/api/history` | 分頁列表 | `limit`(≤100)、`cursor`、`q`、`from`、`to`、`source`、`meta`(none/partial/full)、`favorite` |
| GET | `/api/history/status` | 索引健康 | 版本、筆數、最後掃描、錯誤、`comfy` |
| GET | `/api/history/<id>` | 單筆完整詳情 | 只接受 UUID |
| GET | `/api/history/<id>/thumb?size=256` | 縮圖 | 由後端快取；失敗回佔位圖，**不回錯誤頁** |
| POST | `/api/history/ingest` | 生成完成即寫入 | `fileKey` + snapshot；同源守衛 |
| POST | `/api/history/rescan` | 手動重掃 | `{incremental:true, computeHash:false}` |
| GET | `/api/history/sources` | 已設定根清單 | 只回標記，不回敏感絕對路徑（除設定頁明確需要） |
| POST | `/api/history/sources` | 新增根 | 需明確授權；沿用 `_validate_output_dir()` |
| ~~PATCH~~ → **POST** | ~~`/api/history/<id>`~~ → **`/api/history/user-meta`** | 收藏／標籤／備註 | 只寫 `user_meta`；**R7 修正：`server.py` 沒有 `do_PATCH`** |
| POST | `/api/history/<id>/remove` | **從索引移除** | 只刪紀錄，**不碰圖片** |
| POST | `/api/history/<id>/delete` | **刪除實際圖片** | `confirm:true` + 醒目文案；沿用 `/api/delete` 的路徑邊界 + `/view` + SHA-256 比對；`comfy:false` 直接拒絕 |

回應格式沿用 `_json(code, obj)`：穩定 `code` + 白話中文 `error`（`server.py:1728–1729`）。

**不可混淆的三種操作**：

- `remove`（索引）→ 可見性操作，隨時可做。
- `delete`（檔案）→ 破壞性，需雙重確認與內容比對。
- `PATCH user_meta` → 只動個人資料，重掃不覆寫。**R7 修正：改走 `POST /api/history/user-meta`，不用 PATCH（見 §21.7）。**

**`/api/history/<id>/thumb` 的實作提醒 `[F]+[I]`**：上游 `/view?preview=webp;80` 只**重新編碼不縮小尺寸**（`server.py:647–665`），且 `quality` 取最後一段數字；它不是真正的縮圖。若需固定尺寸，後端要用 Pillow `thumbnail()`（可選）或前端 `<img>` + CSS 限制顯示尺寸 + `loading="lazy"`。無 Pillow 時降級為 `/comfy/view` 原圖 + CSS 縮放。

---

## 12. UI 與效能方案

### 12.1 版面 `[I]`

維持 A3 原則：單屏、單一主要生成動作、歷史不干擾生圖。

```
┌──────────────────────────────────────────────┐
│ 頂列：狀態 / 輸出設定 / [歷史庫]            │
├────────────┬──────────────────────┬──────────┤
│ 標籤庫      │ 舞台（結果）          │ 右設定    │
│（可捲）     │（可捲）              │          │
├────────────┴──────────────────────┴──────────┤
│ 歷史列（縮圖 + 標籤 + 分頁／游標載入）       │
└──────────────────────────────────────────────┘
              [ 生成 ]  ← 唯一主動作
```

- 歷史以**獨立 modal／抽屜**開啟完整庫，避免壓縮主舞台；`#histBar` 仍保留最近幾張快速存取。
- 分頁／游標載入，初始 30–60 筆；捲到底再載。
- 每張卡顯示：`尺寸 · 種子 · 日期 · 完整度標籤`；完整度用文字或固定空間 tooltip，**hover 不改變尺寸**（`C:\ComfyUI\AGENTS.md:57`）。
- 燈箱：左右切圖、詳細資訊「依需要展開」；新增「送進 WD14」與「從這張加入標籤」入口（增量 `Tags.addTags()`，**不是** `Tags.restore()`）。
- 窄視窗：用同源 iframe 指定寬高實測（不目測）；檢查 `documentElement.scrollHeight <= innerHeight`、各面板 `scrollHeight === clientHeight`。`[F]` 方法論來自 `C:\ComfyUI\AGENTS.md:103`。

### 12.2 效能與降級 `[I]`

| 議題 | 做法 |
|---|---|
| 大量圖片 | 索引 + 游標分頁；DOM 只渲染可見區塊（必要時簡單 virtual list） |
| 搜尋 | FTS5；無 FTS5 降級 `LIKE` + 限制結果數 |
| 縮圖 | 後端快取 + CSS  sizing；無 Pillow 用 `/comfy/view` + lazy |
| 生圖中 | ingest 走已知資料，不掃磁碟；背景掃描暫停／降頻 |
| 圖片載入失敗 | 沿用「先隱藏卡片再同步」；不顯示破圖或錯誤（`app.js:1174–1181`） |
| `comfy:false` | 不刪任何紀錄，照舊（`server.py:2119–2121`、`app.js:1232–1233`） |

---

## 13. 安全及資料完整性分析

| 風險 | 現有防護 `[F]` | 新設計要求 `[I]` |
|---|---|---|
| 路徑遍歷 | `_delete_file()` 擋 `..`/`:`/斜線 + realpath/commonpath；`_static()` 同理 | API 只收 ID；不接受任意 path 參數 |
| 任意檔案讀取 | `/view` 上游擋 `..`、basename、content-type | 縮圖／詳情先查 DB 已驗證 relative path，再轉 `/view` |
| 符號連結 | `_is_within()` / `_static()` 用 realpath | 掃描時對每個根 `realpath` 比對；跳過逃逸連結 |
| 未授權刪除 | `OUTPUT_DIR` 未設 409、`type=output`、內容 SHA-256 | 保留全部；另加 `remove` vs `delete` 明確分流 + confirm |
| 惡意／損壞圖片 | — | metadata 解析限制大小／深度；解析失敗降級，不中斷服務 |
| SQLite 寫入中斷 | — | WAL + 單寫者鎖 + 交易；損檔先備份再重建；事件日誌可稽核 |
| 索引與檔案不一致 | `/api/check` 問 ComfyUI | 檔案系統為真相；`missing` 只標記不刪；`comfy:false` 全部保留 |
| 使用者資料被覆寫 | — | `user_meta` 独立表；重掃只寫技術欄位與 `metadata_level` |
| Cross-site 寫入 | `X-SimpleUI:1` + Origin 白名單（`server.py:1873–1884`） | 所有新寫入路由沿用 |
| API Key 外洩 | DPAPI + 白名單回應 | 新 API 不回任何 Key／密文／原始 body |

---

## 14. 三種架構比較 `[I]`

| 維度 | A 最小改動 | B SQLite 完整庫 | C SQLite + 事件日誌混合 |
|---|---|---|---|
| 開發成本 | 低（1 JSON + 少量路由） | 中（DB 模組 + 路由 + UI） | 中高（再多日誌與重建邏輯） |
| 維護成本 | 低～中（整檔重寫、無交易） | 中（schema 版本、遷移） | 中高（兩份真相要對帳） |
| 效能 | O(N)，10k+ 明顯慢 | 索引 + FTS5，增量快 | 同 B；重建較慢 |
| 安全性 | 中（無交易、競態） | 高（交易、WAL） | 最高（可稽核、可重建） |
| 資料完整性 | 低（中斷易損） | 高 | 最高 |
| 遷移風險 | 低 | 中 | 中 |
| 未來擴充 | 低 | 高 | 高 |
| 符合「只用標準庫」 | 是 | 是（`sqlite3`） | 是 |

**A Summary**：在 `DATA_DIR/history-index.json` 存陣列，`GET /api/history` 即時讀檔 + 分頁，metadata 只靠舊 `ui.gallery` 補。適合當過渡，但無法承載「完整歷史庫」目標。

**B Summary**：`history_db.py` 封裝 `sqlite3`，`images` / `gen_meta` / `lora_rows` / `user_meta` / `scan_state` / `fts`，WAL + 交易；縮圖快取於 `DATA_DIR/thumbs`。

**C Summary**：以 append-only `events.jsonl` 為真相，SQLite 只是可重建的投影；使用者資料另存 `user_meta.json`。最強災難復原，但复杂度最高。

---

## 15. 最終推薦

**推薦 B（SQLite 完整歷史庫），並吸收 C 的兩項保護。** `[I]`

理由：

1. `[F]` `sqlite3` 是標準庫，本機 FTS5 可用；不需要新依賴，符合 `simple_ui/AGENTS.md:50,242`。
2. `[F]` 遷移要求「可重複、中斷可恢復、不重複建紀錄」——這正是交易 + UNIQUE upsert 的強項，JSON 單檔很難可靠達成。
3. `[F]` 目前已有 24 筆靜默截斷與 `/api/check` 60 筆上限；完整庫需要真正的 indexing/paging，不是放大常數。
4. `[I]` 兩層資料（一般 vs 完整）與三層來源（原始／生成／使用者）用關聯表最清楚，也最不容易讓重掃覆寫個人資料。
5. `[I]` 吸收 C：`user_meta` 完全分離；每次 ingest/scan 寫 append-only 事件（或至少 WAL + 啟動前備份），讓索引損壞可重建。

**不選 A**：無法安全承擔遷移與完整性。**不選完整 C**：事件溯源（event sourcing）的對帳成本對這個單機小工具過高；用 B + 事件日誌已足夠。

> **R5 修正（見 §21.5）**：「SQLite 裡的 events 表」不是獨立備份。正式推薦改為 **SQLite Backup API 獨立備份 + 獨立 JSONL 事件檔兩者並用**，且 `user_meta` 另存獨立 JSON 備份；WAL 絕不可當成備份。

---

## 16. P0 / P1 / P2 實作計畫 `[I]`

### P0：歷史資料保存及完整圖片瀏覽

| 項目 | 內容 |
|---|---|
| 修改檔案 | 新增 `history_db.py`；改 `server.py`（路由集中於 `do_GET`/`do_POST`）；改 `app.js`（ingest hook + 歷史列表）；改 `index.html` / `app.css`（歷史抽屜）；新增 devtools 測試 |
| API | `/api/history`、`/api/history/status`、`/api/history/<id>`、`/api/history/<id>/thumb`、`POST /api/history/ingest`、`POST /api/history/rescan` |
| 資料遷移 | 唯讀 `ui.gallery` → upsert；繼續寫 `ui.gallery`；`ui.historyMigration` marker |
| 測試 | `history_db_test.py`、`history_migration_test.mjs`、`history_api_test.py`（mock ComfyUI + 隨機 port）、`history_ui_test.mjs`、版面量測 |
| 風險 | 多個 `server.py` 同時綁 7860（`C:\ComfyUI\AGENTS.md:227–248`）：部署前须完整清理；首次掃描 I/O |
| 驗收 | Console 0 錯誤；不捲動；舊 24 筆全數可見且 `neg`/`loras` 語意正確；重掃不覆寫收藏；0 張圖片被刪 |

### P1：搜尋、篩選、WD14 及歷史素材重用

| 項目 | 內容 |
|---|---|
| 修改檔案 | `history_db.py`（FTS5 + 降級）；`server.py`（q/date/source/meta 篩選）；`app.js`（WD14 入口 + 增量加入 + 比較）；`app.css` |
| API | `GET /api/history?q=&from=&to=&source=&meta=`；沿用 `/api/reverse` |
| 資料遷移 | 無 schema 破壞性變更；補建 FTS |
| 測試 | FTS 正確性、`loras:[]` vs 缺欄位、`hasPositiveSnapshot`、`Tags.addTags` 增量、WD14 apply plan、UI 靜態檢查 |
| 風險 | Model B 不得被推翻（`caPlanApply`，`app.js:1636–1689`）；WD14 併發上限 3（`server.py:459`） |
| 驗收 | 可依日期／來源／完整度篩；WD14 反推可直接從歷史圖發起；「加入標籤」是增量而非整組替換 |

### P2：收藏、版本關聯及進階管理

| 項目 | 內容 |
|---|---|
| 修改檔案 | `history_db.py`（`user_meta`、parent/version）；`server.py`（PATCH/remove/delete/sources）；`app.js`（收藏 UI、確認視窗） |
| API | `POST /api/history/user-meta`（原 PATCH，見 R7）、`POST /api/history/<id>/remove`、`POST /api/history/<id>/delete`、`GET/POST /api/history/roots`（原 sources，見 R6） |
| 資料遷移 | Backup/export；索引損毀重建 |
| 測試 | 路徑遍歷、symlink、`type!=output`、`comfy:false`、內容 hash 比對、中斷重建 |
| 風險 | 破壞性操作誤觸；使用者資料遺失 |
| 驗收 | `remove` 不刪圖；`delete` 需明確 confirm 且通過雙重比對；重掃後收藏／備註 100% 保留 |

---

## 17. 測試策略

**既有可重用（不需正式服務）`[F]`**：

- `node devtools/history_reuse_test.mjs`（假 localStorage）
- `node devtools/category_apply_test.mjs`、`category_apply_ui_test.mjs`
- `node devtools/prompt_core_test.mjs`、`prompt_integration_contract_test.mjs`
- `node devtools/lora_core_test.mjs`、`lora_migration_test.mjs`
- `python devtools/test_output_dir_config.py`（模組隔載 + 暫存目錄，不讀正式輸出）
- `python devtools/lora_mock_comfy.py`（mock ComfyUI）
- `python -m py_compile server.py`、`node --check app.js`（基本檢查）

**建議新增（皆用 temp fixture，禁止掃描真實輸出資料夾）`[I]`**：

| 檔案 | 目的 |
|---|---|
| `devtools/history_db_test.py` | schema、upsert 幂等、交易 rollback、WAL、integrity_check |
| `devtools/history_metadata_test.py` | 合成 PNG tEXt / 無 metadata / 損壞 chunk，驗證降級 |
| `devtools/history_migration_test.mjs` | 假 localStorage；缺 `neg`／缺 `loras`／`loras:[]`／空 `sel` 的語意 |
| `devtools/history_api_test.py` | mock ComfyUI + 臨時 server（隨機 port）；分頁、篩選、remove/delete 分流 |
| `devtools/history_security_test.py` | 路徑遍歷、symlink 逃逸、`type!=output`、Origin 守衛、`comfy:false` |
| `devtools/history_perf_test.py` | temp 目錄合成大量檔，量測增量掃描預算 |
| `devtools/history_recovery_test.py` | 中斷掃描、損毀 DB、重建後使用者資料保留 |
| `devtools/history_ui_test.mjs` | DOM stub / 隔離 CDP；版面不捲動、按鈕 disabled 語意 |

---

## 18. 未驗證事項 `[U]`

1. 使用者 ComfyUI 是否以 `--disable_metadata` 啟動；實際輸出圖是否含 PNG `prompt`／`workflow`。
2. 使用者瀏覽器 `ui.gallery` 的實際內容、是否有損壞 JSON／非預期欄位（本任務未讀 localStorage）。
3. `D:\ComfyUI_output` 與其他自訂根的實際檔案數、大小分布、格式比例、重複與損壞情況（本任務未掃描）。
4. 圖片是否被手動改名／移動；是否存在 symlink／junction；資料夾權限是否不足。
5. Simple UI 的 `OUTPUT_DIR` 與 ComfyUI `--output-directory` 在正式環境是否一致。
6. 公開使用者的 Python 是否有 FTS5／Pillow（本機可用不代表通用）；降級路徑需實測。
7. 上游不同版本對 WebP/JPEG/AVIF metadata 的實際寫入行為；本報告只讀本機原始碼。

---

## 19. 風險

| 風險 | 等級 | 緩解 |
|---|---|---|
| 部署新 `server.py` 時舊行程仍綁 7860 | 高 | 依 `C:\ComfyUI\AGENTS.md:227–248` 完整路径比對列出的清理流程；控制台已有自動化 |
| 首次全掃造成磁碟 I/O／CPU 尖峰 | 中 | 分批 + 預算 + 生成中暫停；不讀整圖像素 |
| 遷移把缺欄位誤判為空值 | 高 | `*_present` 布林；對照 `app.js:1330–1360` 既有語意；測試覆蓋 |
| 重掃覆寫收藏／備註 | 高 | `user_meta` 独立表；重掃只寫技術欄位 |
| 破壞性刪除誤觸 | 高 | `remove`／`delete` 分流 + confirm + 內容 hash + `comfy:false` 拒絕 |
| SQLite 損毀 | 中 | WAL + 交易 + 啟動 integrity_check + 備份 + 事件重建 |
| 公開環境無 Pillow／FTS5 | 中 | 純標準庫 PNG tEXt 解析；`LIKE` 降級；可選 Pillow |
| 索引暴露本機絕對路徑 | 中 | API 只回相對標記／UUID；絕對路徑只留在本機 DB |
| 歷史功能干擾單屏生圖 | 中 | 抽屜式 UI；歷程不佔主舞台；hover 不變尺寸 |

---

## 20. 給 ChatGPT 的審查重點

1. **資料模型是否真的涵蓋兩層（一般／完整）與三層來源（原始／生成／使用者）？** 特別是 `metadata_level=none` 的圖片是否仍能進庫、搜尋、WD14。
2. **迁移語意是否完全對齊 `app.js:1330–1360` 與 `hasPositiveSnapshot()`（`:1502–1507`）？** 缺 `neg`、缺 `loras`、`loras:[]`、缺 `sel`/`extra` 四種情況都要能舉出對應欄位。
3. **索引與同步是否真的不干擾生圖？** 新圖走 ingest 而非掃描的假設是否成立（`fileTag = crypto.randomUUID()`，能否保證檔名唯一？）。
4. **`remove` / `delete` / `PATCH user_meta` 三種操作是否完全隔離？** 有沒有任何路徑可以從瀏覽或重掃意外刪到實體圖片。
5. **Model B（分類套用，`caPlanApply` `app.js:1636–1689`）是否被无意推翻？** 本設計主張「新增增量加入」而非改 Model B，請確認。
6. **安全性是否沿用既有防護？** `X-SimpleUI` + Origin、realpath/commonpath、`type=output`、`comfy:false` 不刪、內容 SHA-256、靜態白名單。
7. **「只用標準庫」是否真的成立？** Pillow／FTS5 都只列為可選增強，降級路徑是否完整。
8. **三方案比較是否公平？** A/B/C 的成本與完整性取捨是否合理；推薦 B + C 保護是否過度或不足。
9. **P0/P1/P2 界線是否清楚？** P0 是否已經能交付「完整瀏覽」而不必等 P2 的收藏功能。
10. **本報告有沒有把 `[U]` 寫成 `[F]`？** 特别检查 metadata 实际内容、使用者资料格式、正式环境设定三类。

---

## 21. ChatGPT 獨立審查補正（R1）

> 本節是 R1 任務的新增內容。§1–§20 保持原樣；以下若有與前文不同的判斷，以本節為準。

### 21.0 補正執行範圍、前置檢查與調查依據

**執行範圍 `[F]`**

| 項目 | 內容 |
|---|---|
| 允許修改 | 僅本報告 `devtools/reports/history-library-architecture-design.md` |
| 實際動作 | 唯讀程式碼／Git／CodeGraph 調查 + 本報告文字更新 |
| 未執行 | 不建 DB、不掃圖片、不讀寫 localStorage、不呼叫任何 API、不重啟服務、不生圖、不裝依賴、不 Git 寫入 |

**開始前狀態（與前一輪報告比對）`[F]`**

| 項目 | 本輪開始前 | 與前輪差異 |
|---|---|---|
| Repo | `C:/ComfyUI/simple_ui` | 無 |
| Branch | `main` | 無 |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` | 無 |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` | 無 |
| Ahead/Behind | `0 / 0` | 無 |
| Staged | 空 | 無 |
| Modified | 同前輪 5 檔：`AGENTS.md`、`README.md`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md` | 無 |
| Untracked | 同前輪：`amora-lora-ab-20261126/*`、`lora-ab-20261126/*`、兩份 documentation 報告、`history-creative-workflow-audit.md`、本報告 | 無 |

若發現差異，本任務只會記錄、不清理、不覆蓋；本輪**沒有差異**。`[F]`

**CodeGraph 狀態 `[F]`**

```
Files: 47   Nodes: 1,631   Edges: 7,201
DB Size: 9.68 MB   Backend: node:sqlite — built-in (full WAL)   Journal: wal
✓ Index is up to date
```

索引未過期，作為完整依據；本輪唯讀，未執行 `codegraph sync` / `index`。`[F]`

**主要調查依據（程式碼位置）`[F]`**

| 主題 | 位置 |
|---|---|
| `snapshotNow()` 完整欄位 | `app.js:328–357` |
| `fileTag` / `genId` 建立 | `app.js:983–990` |
| `wf()` 與 `filename_prefix` | `app.js:801–815` |
| 生成結果／gallery 寫入 | `app.js:1063–1083` |
| `waitFor(pid)` | `app.js:1122–1136` |
| `buildReusePlan` / `hasPositiveSnapshot` | `app.js:1330–1360`、`1502–1507` |
| 輸出目錄驗證與保存 | `server.py:342–372`、`464–545` |
| `do_GET` / `do_HEAD` / `do_POST`（**無 `do_PATCH`、無 `do_DELETE`**） | `server.py:1792`、`1833`、`1837` |
| `_proxy()` | `server.py:1731–1750` |
| `_set_output_dir()` 同源守衛 | `server.py:1873–1912` |
| `_check_files()` / `_delete_file()` | `server.py:2106–2146`、`2179–2293` |
| `_static()` realpath/commonpath | `server.py:2545–2580` |
| 上游 `/view` 目錄來源 | 上游 `server.py:599–749`（`get_directory_by_type` 於 `:630–644`） |
| ComfyUI `SaveImage` 與 metadata | 上游 `nodes.py:1669–1728`、`folder_paths.py:529–575` |

**R1～R7 修正摘要**

| 項 | 原問題 | 修正結果 |
|---|---|---|
| R1 | 只用 `subfolder+filename+type` 識別，多來源會碰撞 | 拆成四類識別；`root_id + normalized_relative_path + type` 為位置鍵（§21.1） |
| R2 | 假設 `/comfy/view` 能讀所有來源 | 證明不能；新增 `GET /api/history/image/<image_id>`（§21.2） |
| R3 | 單一 `metadata_level=full` 混淆來源 | 改逐欄位 `meta_fields` + 操作能力矩陣（§21.3） |
| R4 | `fileTag`/`fileKey` 名詞混用、ingest 契約不明 | 統一名詞、完整 request JSON、時序圖、交易邊界（§21.4） |
| R5 | 把 SQLite 內 events 表當備份 | Backup API + 獨立 JSONL + user_meta JSON 三者並用（§21.5） |
| R6 | 歷史來源沿用「可寫」驗證，排斥唯讀目錄 | 新增 `history_roots` 與唯讀驗證器（§21.6） |
| R7 | 使用未實作的 `PATCH` | 改 `POST /api/history/user-meta`（§21.7） |

**P0 規格變更**：新增首次掃描控制、來源權限矩陣、縮圖降級、P0 驗收矩陣（28 案例）、明確不包含項目（§21.8–21.9）。

**未執行測試及原因 `[F]`**：依任務禁止事項，未執行任何功能測試、生圖、metadata 讀取、localStorage 讀寫、DB 建立或服務呼叫；僅做 `codegraph status` 與唯讀原始碼檢查。語法／格式建議於 §21.9 列為下一階段工作。

**正式服務影響 `[F]`**：無。未啟動、停止、重啟或呼叫 7860／8188／WD14 Worker；未 touching 任何輸出圖片或資料夾。

---

### 21.1 R1 — 圖片識別鍵與多資料夾來源

**原問題**：原 §7.2 的 `file_key = subfolder + filename + type` 在不同來源根目錄有相同相對路徑時會碰撞，也無法區分「同名不同內容」與「同內容不同路徑」。

**調查依據 `[F]`**：`app.js:75–84` 的 `fileKey()` 只用 `filename\0subfolder\0type`；`folder_paths.py:568–574` 的 counter 由目錄現存檔名推算，檔名不是全球唯一；`app.js:987–989` 的 `fileTag` 只作 prefix。

**設計決策 `[I]`：四類識別不可混用**

| 識別類別 | 欄位 | 用途 | 何時可變 |
|---|---|---|---|
| ① 檔案位置 | `location_key = root_id + "\u241F" + normalized_relative_path + "\u241F" + type` | 唯一定位一個路徑；UNIQUE 約束 | 檔案改名／移動時更新 |
| ② 檔案內容 | `content_sha256`（可 NULL）+ `file_size` + `stat_sig` | 內容比對、去重、刪除前驗證 | 內容變時更新；hash 惰性計算 |
| ③ 歷史紀錄 | `image_id`（UUID，PK） | API handle、與其他表 FK | **不變**；同一張圖的爬行歷程沿用同一列 |
| ④ 使用者資料所屬 | `user_meta.image_id`（FK 到 ③） | 收藏／備註／標籤的歸屬 | 只在明確是同一張圖時隨 ③ 移動 |

> `stat_sig = file_size + "|" + mtime_ns + "|" + inode + "|" + device`，只用於快速變更偵測，**不是內容證明**。

**Windows 正規化規則 `[I]`**

1. 分隔符號：`\` → `/`。
2. 摺疊重複 `/`、去掉前後 `/`。
3. 拒絕任何 `.` / `..` 路徑段、磁碟機前綴（`X:`）、UNC（`\\server\share`）、ADS（`:`）、控制字元。
4.比較鍵用 `casefold()`（Windows 大小寫不敏感）；另存 `display_relative_path` 保留原大小寫供呈現。
5. root 以 `os.path.realpath()` 正規化；每個檔案 `realpath` 後用 `commonpath` 確認仍在 root 內，阻擋 symlink／junction 逃逸。

**八項問題的明確結論 `[I]`**

| # | 問題 | 結論 |
|---|---|---|
| 1 | 同一來源同名檔案 | 靠 `normalized_relative_path` 含 subfolder 區分；不同 subfolder 同名 → 不同 `location_key`，兩列 |
| 2 | 不同根相同相對路徑 | `root_id` 是位置鍵第一部分，绝不碰撞 |
| 3 | 大小寫不敏感 | 比較用 `casefold`；`UNIQUE(root_id, normalized_relative_path, type)` 用正規化後值 |
| 4 | 分隔符號 | 一律轉 `/` 後比較與儲存 |
| 5 | 多根涵蓋同一圖片 | `content_sha256` 相同 → 標 `duplicate_group_id`；保留多列、不自動刪；`user_meta` 各自獨立 |
| 6 | 改名／移動／複製／同內容 | 複製 → 新列 + 同 duplicate group；**改名／移動只有在 hash 完全相同且舊位置已不存在、且候選唯一時才原位更新 `image_id` 的位置欄位**；否則新建列並標 `relink_conflict` |
| 7 | 無 sha256 時 | 可用 `location_key + stat_sig` 做暫時位置識別與瀏覽，但**禁止**用於跨路徑合併、去重删除或轉移 `user_meta` |
| 8 | 移動後誤轉移使用者資料 | 保守策略：任何不明確的合併都不轉移 `user_meta`；`user_meta.image_id` 只在 ③ 確認同一列時才隨之保留；同名不同內容一律新 `image_id`，收藏留在原列 |

**新增資料模型（`images` 欄位修正）`[I]`**

| 欄位 | 說明 |
|---|---|
| `image_id` | TEXT PK，UUID |
| `root_id` | FK → `history_roots` |
| `display_relative_path` | 原始大小寫、`/` 分隔 |
| `normalized_relative_path` | `casefold` 比較鍵 |
| `location_key` | `root_id + \u241F + normalized_relative_path + \u241F + type`，UNIQUE |
| `file_size` / `mtime_ns` / `inode` / `device` | stat 資料 |
| `stat_sig` | 衍生快速比對值 |
| `content_sha256` | NULL 表示尚未計算 |
| `duplicate_group_id` | NULL 或群組 UUID |
| `relink_conflict` | 0/1， conservative 合併失敗標記 |
| `status` | `ok` / `missing` / `offline` / `duplicate` / `conflict` |

---

### 21.2 R2 — 圖片讀取 API 與 `/comfy/view` 的來源一致性

**原問題**：原設計讓歷史縮圖沿用 `/comfy/view?filename=...`，但該路由由 ComfyUI 提供，只認 ComfyUI 自己的目錄。

**調查依據 `[F]`**

- Simple UI `_proxy()` 把 `/comfy/*` 原封轉送（`server.py:1731–1750`）；前端歷史 URL 組裝在 `app.js:1067–1070`。
- 上游 `/view` 以 `folder_paths.get_directory_by_type(type)` 決定目錄（上游 `server.py:630–644`），再做 `..`／subfolder commonpath／basename 檢查（`:626–644`）。
- Simple UI `OUTPUT_DIR` 由 `COMFY_OUTPUT_DIR` 或 `output_dir.txt` 而來（`server.py:524–545`），與 ComfyUI 的 `--output-directory`（上游 `main.py:155–159`）是**兩份獨立設定**。

**五題結論**

1. **`/comfy/view` 實際讀哪裡？** `[F]` ComfyUI 自己 `folder_paths` 的輸出／輸入／temp 目錄，依 `type` 參數決定；**不是** Simple UI 的 `OUTPUT_DIR`。
2. **兩者必然一致嗎？** `[F]` **不必然**。Simple UI 需自行設定同一路徑才會一致；`[U]` 正式環境是否一致未檢查。
3. **自訂輸出目錄會造成 A/B 不一致嗎？** `[I]` **會**。若 Simple UI 指向 A、ComfyUI 指向 B：索引 A 的圖無法由 `/comfy/view` 讀出；更糟的是 A/B 有同名檔時，`/comfy/view` 會回 B 的圖，造成「縮圖與紀錄不符」。
4. **外部歷史來源能靠 `/comfy/view` 讀嗎？** `[I]` **不能**。ComfyUI 只認它註冊的 folder type，不接受任意根目錄。
5. **應新增什麼 API？** `[I]` `GET /api/history/image/<image_id>`（原圖）與 `GET /api/history/image/<image_id>?thumb=256`（縮圖）。前端**只傳已索引的 `image_id`**。

**`/comfy/view` 可用條件（不明確假設）`[I]`**

- 可用：仅當 `root_id` 所屬根 **且** 與 ComfyUI 實際輸出根相符且 Simple UI OUTPUT_DIR 也相符，且 `filename/subfolder/type` 完全由索引提供（不接受前端改寫）。
- 不可用：外部 `user_added` 根、離線根、`type != output`、有任何路徑不一致嫌疑時。
- P0 建立新 API 後，歷史 UI 一律走新 API；`/comfy/view` 只保留給舊 UI 相容與即時生成結果。

**安全圖片讀取流程圖 `[I]`**

```mermaid
flowchart TD
  A[歷史 UI 顯示卡片] --> B[送出 image_id]
  B --> C[GET /api/history/image/id]
  C --> D[SQLite 查 images JOIN history_roots]
  D -->|查無| E[404 IMAGE_NOT_FOUND]
  D --> F[取得 root_id 與 relative_path]
  F --> G{root 狀態 active 且可讀?}
  G -->|否| H[503 ROOT_OFFLINE]
  G -->|是| I[拒絕絕對路徑/磁碟機/UNC/ADS/..]
  I -->|不合格| J[403 FORBIDDEN_PATH]
  I -->|合格| K[join root_real 與 relative_path]
  K --> L[realpath + commonpath 在 root 內?]
  L -->|否| J
  L -->|是| M{os.path.isfile?}
  M -->|否| N[410 IMAGE_MISSING 並標 status=missing]
  M -->|是| O[開檔讀取並限制大小]
  O --> P{magic/副檔名在白名單?}
  P -->|否| Q[415 UNSUPPORTED_FORMAT]
  P -->|是| R[回傳 MIME + nosniff + no-store]
  R --> S[瀏覽器顯示 / 縮圖 cache]
```

**不得暴露**：絕對路徑、root_real、另一位使用者的資料夾名稱；回應只含 `image_id`、`display_name`、狀態碼與白話錯誤。`[I]`

> **S4 補正（§21.11.4）**：上面的 `realpath/commonpath` 檢查仍有 TOCTOU 視窗；正式設計必須以「開啟後的檔案 handle」驗證（`os.open` + `fstat` + Windows `GetFinalPathNameByHandle`），不能只再次呼叫 `realpath`。

---

### 21.3 R3 — Metadata 完整程度與操作能力矩陣

**原問題**：`metadata_level=full` 把「PNG graph 推導文字」與「Simple UI 原始 snapshot」混為一談；遺失欄位會被當成空值，造成錯誤清除目前狀態。

**五種來源必須分開記錄 `[I]`**

| 代碼 | 來源 | 說明 |
|---|---|---|
| `ui_snapshot` | `snapshotNow()` 原始輸出 | 唯一能代表「完整 UI 狀態還原」的來源 |
| `png_prompt_graph` | PNG `prompt` tEXt 解析 | API graph，可推導文字／參數，但**是推導值** |
| `png_workflow_graph` | PNG `workflow` tEXt | UI graph；Simple UI 目前不寫入（§5.2） |
| `image_metadata` | WebP EXIF／AVIF／JPEG 等 | 格式相依、可選解析 |
| `backend_derived` | 後端由上述資料再推導 | 必須標 `derived=1` |
| `user_edit` | 使用者後續修改 | 只寫 `user_meta` |
| `legacy_localstorage` | 舊 `ui.gallery` 遷移 | 缺欄位語意必須保留 |

**逐欄位能力表 `meta_fields`（權威）`[I]`**

```text
meta_fields(image_id, field_name, presence, parseable, source, derived, restorable, raw_json)
  presence   : absent | present_empty | present_nonempty
  parseable  : yes | no | error
  source     : ui_snapshot | png_prompt_graph | png_workflow_graph
               | image_metadata | backend_derived | user_edit | legacy_localstorage
  derived    : 0 | 1
  restorable : 0 | 1   （是否可安全用於還原目前狀態）
  raw_json   : 原始值（保留原文，不被推導值覆蓋）
```

**必須存在的逐項能力欄位（以 `field_name` 列舉）`[I]`**

`has_prompt_text`、`has_negative_text`、`has_prompt_graph`、`has_workflow_graph`、`has_simple_ui_snapshot`、`has_lora_data`、`has_lora_weights`、`has_trigger_words`、`has_seed`、`has_steps`、`has_cfg`、`has_sampler`、`has_checkpoint`、`has_dimensions`、`has_tag_selection`、`has_tag_weights`、`has_extra_raw`。

> 每項都必須能回答：是否存在（`presence`）、是否可解析（`parseable`）、資料來源（`source`）、是否推導（`derived`）、可否安全還原（`restorable`）。`gen_meta` 只放實際值，能力判斷一律查 `meta_fields`。

> **S5 補正（§21.11.5）**：`raw_json 只增不減` 還需要多來源／多版本的唯一鍵與有效版本選擇規則；正式 schema 改為 `meta_field_values` 版本表 + `meta_fields` 有效值視圖，並把 `user_edit` 從 `source` 移除（避免與 `user_meta` 混淆）。

**操作能力矩陣 `[I]`**

| 操作 | 所需資料（全部滿足才啟用） | 不可啟用的情況 |
|---|---|---|
| 瀏覽圖片 | 檔案可讀、`status != offline` | 路徑逃逸、檔案損毀 |
| 日期排序 | `created_at` 或 `mtime_ns` 存在 | 兩者皆無 → 排在最後並標「日期未知」 |
| WD14 反推 | 圖片可讀、格式在白名單 | 外部來源唯讀不影響反推（只讀圖） |
| 正向 Prompt 重用 | `has_prompt_text` 且 `restorable=1` | 只從 graph 推導且標 `derived=1` 時可重用，但 UI 必須標「由 PNG graph 推導」；不可標為原始 snapshot |
| Negative 還原 | `has_negative_text` 且 `presence != absent` | 缺欄位 → 保留目前 Negative，不清空 |
| LoRA 還原 | `has_lora_data` + `has_lora_weights` | 缺 `loras` 欄位 → 保留目前 LoRA；`loras:[]` → 可明確清空 |
| Trigger Words 還原 | `has_trigger_words` 原始資料存在 | 由 graph 推導者不可聲稱「原始 Trigger Words」 |
| 分類套用 Model B | 可用的歷史正向文字或 `sel[]`（來源可為 graph 推導但須標記） | 兩者皆無 → 按鈕 disabled；**Model B 的「未勾選分類保留歷史」語意不變**（`caPlanApply`，`app.js:1636–1689`） |
| 完整 UI 狀態還原 | `has_simple_ui_snapshot` 且 `sel/extra/neg/loras/参数` 逐項 `presence != absent` | 任一缺欄位 → 只提供部分操作，不可整組 `Tags.restore()` |
| 生成參數還原 | 對應欄位 `present + parseable` | 缺 `steps/cfg/ckpt/sampler` → 保留目前設定 |

**七種「缺」的區別 `[I]`**

| 情況 | `presence` | 值 | 行為 |
|---|---|---|---|
| metadata 不存在 | 全部 `absent` | 無 | 一般圖片，可瀏覽／WD14 |
| metadata 存在但不完整 | 部分 `absent` | 有值的不動 | 只啟用可用操作 |
| metadata 格式損壞 | `parseable=error` | 保留原始文字 | 標「格式損壞」，不當空 Prompt |
| Prompt 確實是空字串 | `present_empty` | `""` | 可重用空 Prompt（明確） |
| Prompt 欄位不存在 | `absent` | 無 | 不可啟用正向重用 |
| `loras` 欄位不存在 | `absent` | 無 | 保留目前 LoRA |
| `loras: []` | `present_empty` | `[]` | 可明確清空目前 LoRA |

**重新掃描規則 `[I]`**：不可覆蓋 `user_meta`；不可把 `backend_derived` 寫回 `ui_snapshot` 原始值；不可把 `absent` 轉成 `present_empty`；`raw_json` 一經寫入只增不減（更新走新版本列）。

---

### 21.4 R4 — 新圖片 Ingest API 契約

**原問題**：原設計同時使用 `fileTag`／`fileKey` 且未定義 ingest 交易平台，無法保證多張輸出、重試與失敗補償的正確性。

**名詞統一 `[F/I]`**

| 名詞 | 定義 | 是否識別 |
|---|---|---|
| `fileTag` | `app.js:987–989` 每次生成建立的 **per-generation filename token**（可能是 UUID，也可能是時間＋亂數 fallback），只用作 `filename_prefix = "ui_" + fileTag`（`app.js:812`） | **不是**圖片 ID；**不保證是 UUID**（S6，§21.11.6） |
| `generation_id` | `genId`（`app.js:983`，`G<n>-<base36>`），診斷追蹤用 | 同一生成共享 |
| `location_key` | `root_id + normalized_relative_path + type`（§21.1） | 位置識別 |
| `image_id` | SQLite 主鍵 UUID | 紀錄識別／API handle |

**關鍵事實 `[F]`**

- `snapshotNow()` 回傳 20 個欄位（`app.js:328–357`）：`sel, pos, neg, posHash, promptModel, entries, snapshotEntries, effective, negativeEntries, effectiveNegative, negativeParse, extraRaw, ckpt, w, h, n, steps, cfg, seed, loras`。
- `n > 1` 時 `hist.outputs["7"].images` 可能有多筆（`app.js:1057–1063`）。
- ComfyUI 最終回傳的 `filename / subfolder / type` 才是實際位置（`app.js:1067–1070`），**不等於 `fileTag`**。

**`POST /api/history/ingest` request 範例（完整 JSON）`[I]`**

```json
{
  "generation_id": "G3-lx9ab",
  "file_tag": "9f8c2d41-7b3e-4a10-9c22-6d5e8f0a1b34",
  "created_at": 1764283200000,
  "images": [
    {
      "filename": "ui_9f8c2d41-7b3e-4a10-9c22-6d5e8f0a1b34_00001_.png",
      "subfolder": "",
      "type": "output",
      "width": 1024,
      "height": 1024,
      "presence": {
        "neg": "present_nonempty",
        "loras": "present_empty",
        "extra": "present_empty",
        "sel": "present_nonempty"
      },
      "snapshot": {
        "sel": [{ "t": "long hair", "w": 1 }],
        "pos": "1girl, long hair",
        "neg": "worst quality",
        "posHash": "a1b2c3d4e5f6",
        "promptModel": {},
        "entries": [],
        "snapshotEntries": [],
        "effective": [],
        "negativeEntries": [],
        "effectiveNegative": [],
        "negativeParse": {},
        "extraRaw": "",
        "ckpt": "WAI-Nsfw-Illustrious-17.safetensors",
        "w": 1024,
        "h": 1024,
        "n": 1,
        "steps": 25,
        "cfg": 6,
        "seed": 123456789,
        "loras": []
      }
    }
  ]
}
```

> `presence` 枚舉：`absent` / `present_empty` / `present_nonempty`。`loras: []` 必須是 `present_empty`，缺欄位必須是 `absent`。

> **S1/S2 修正（§21.11.1–21.11.2）**：request 還必須包含后端解析出的 `root_id`（不可由前端 filename 推導），且 `snapshot.seed` 必須以實際送進 workflow 的 `o.seed` / `S.seedUsed` 為準；`readSeed()` 的 `-1` 是隨機 sentinel，不可直接保存。此處範例保留歷史脈絡，正式契約以 §21.11 為準。

**十項規則 `[I]`**

1. **多張圖**：`images[]` 逐張處理，每張一個 `image_id` 與 `location_key`；共用 `generation_id` 與 `file_tag`。
2. **冪等**：UNIQUE(`generation_id`, `filename`, `subfolder`, `type`)；重試 `INSERT ... ON CONFLICT DO UPDATE`，只更新技術欄位，`user_meta` 不動。
3. **重複送入**：同一 `location_key` 更新 stat 與 metadata，不新增列。
4. **圖片不存在**：仍建立列，`status=missing`，回 `200 {ok:true, images:[{image_id,status:"missing"}], warnings:[...]}`；**不讓 ingest 失敗影響生圖**。
5. **metadata 寫入失敗**：T1 先提交 `images` + `ingest_events.payload_json`（原始 snapshot 全文）；T2 再解析進 `gen_meta/meta_fields`。T2 失敗 → `meta_deferred=1` 背景重試，snapshot 绝不丟。
6. **交易邊界**：每張圖一個交易（T1）；T2 另一交易；批次內單張失敗不回滾其他張。
7. **生成成功但 ingest 失敗**：前端 `try/catch` 非阻塞；寫入 `ui.historyPending`（新增 key，舊 UI 忽略，最多 50 筆）並指數退避重試；後端 `ingest_events.status=pending` 供補償。
8. **不影響生圖結果**：ingest 完全在結果渲染之後的非關鍵路徑；失敗只顯示溫和提示，不擋結果、不擋下一次生成。
9. **舊 UI 相容**：舊 UI 不呼叫 ingest → 繼續寫 `ui.gallery`（格式與 24 上限不變）；新 UI 由 ingest + 遷移／掃描補齊，API 是加法。
10. **待重試紀錄**：需要。`ui.historyPending`（前端）+ `ingest_events`（後端），兩者都用 `generation_id` 去重。

**時序圖 `[I]`**

```mermaid
sequenceDiagram
  participant U as 使用者
  participant A as app.js
  participant C as ComfyUI
  participant S as server.py
  participant D as SQLite

  U->>A: 按生成
  A->>A: snapshotNow / genId / fileTag
  A->>S: POST /comfy/prompt (ui_ + fileTag)
  S->>C: 轉送 prompt
  C-->>A: WebSocket 進度
  A->>S: GET /comfy/history/<pid>
  S->>C: 轉送 history
  C-->>A: outputs node 7 images 陣列
  A->>A: renderResults + 寫 ui.gallery
  A->>S: POST /api/history/ingest (images[] + snapshot)
  S->>D: T1 交易: images + ingest_events.payload_json
  D-->>S: commit (每張一筆)
  S->>D: T2 交易: gen_meta + meta_fields
  alt T2 成功
    D-->>S: ok
  else T2 失敗
    S->>S: meta_deferred=1, 背景重試
  end
  S-->>A: 200 ok:true + image_ids + warnings
  A->>A: 更新歷史列；失敗時寫 ui.historyPending
```

---

### 21.5 R5 — SQLite 損毀及復原策略

**原問題**：原報告把 SQLite 內的 `events` 表當成復原來源；資料庫整體損毀時它一起消失，且 WAL 不是備份。

**三方案比較 `[I]`**

| 方案 | 成本 | 優點 | 限制 |
|---|---|---|---|
| A. SQLite Backup API 獨立備份 | 低 | 完整快照、還原快；`sqlite3.Connection.backup()` 標準庫 | 需週期觸發；佔空間；備份本身也可能損毀 |
| B. 獨立 JSONL append-only 事件檔 | 低～中 | 與 DB 完全分離；可稽核；可重建技術資料 | 回放成本；檔案成長；半行損毀需處理 |
| C. 兩者並用 | 中 | 快照快還原 + 事件補齊 + 稽核 | 兩套檔案要對帳；程式較多 |

**明確推薦：C `[I]`**

- **Backup API**：`DATA_DIR/history/backups/history-<timestamp>.sqlite3`，保留最近 5 份，每次成功 ingest 批次後或每日（取先到者）建立；`PRAGMA journal_mode=WAL` + `synchronous=FULL`。
- **獨立 JSONL**：`DATA_DIR/history/events/history-<date>.jsonl`，每行 `{seq, event_id, type, payload, crc32}` + `\n`；事件型別 `ingest / discover / user_meta / remove / index_delete`。DB 內的 `events` 表只是**查詢快取**，不可稱作復原來源。
- **user_meta 獨立備份**：`DATA_DIR/history/user_meta.json`，每次變更以 tmp + `os.replace()` 原子寫入，並隨備份輪轉保留 5 份。重建時以 `image_id` 合併、`updated_at` 較新者勝。

**損毀／復原流程圖 `[I]`**

```mermaid
flowchart TD
  A[啟動 history_db] --> B[PRAGMA integrity_check]
  B -->|ok| C[檢查 WAL checkpoint]
  B -->|error| D[隔離損檔到 corrupt/ 時間戳]
  C -->|checkpoint 失敗| D
  C -->|ok| Z[正常啟動]
  D --> E[找最近一份有效 backup]
  E -->|無| F[從 JSONL + 檔案系統完整重建]
  E -->|有| G[還原 backup 並驗證 integrity_check]
  G --> H2[讀取 backup 的 last_event_seq]
  H2 --> I["回放 JSONL 中 seq 大於 last_event_seq"]
  I --> J{同行 CRC 正確?}
  J -->|否| K[隔離半行到 quarantine/ 並計數]
  J -->|是| L[套用事件；applied_events 去重]
  K --> L
  L --> M[合併 user_meta.json 備份]
  M --> N[PRAGMA foreign_key_check + 筆數比對]
  N -->|失敗| F
  N -->|成功| O[設 scan_state.needs_full_scan=1 並啟動]
```

**八題結論 `[I]`**

1. **如何發現損毀？** 啟動 `PRAGMA integrity_check`、週期 `quick_check`、查詢時捕獲 `sqlite3.DatabaseError`；三者任一觸發即進入復原流程。
2. **WAL 與主 DB 不一致？** 先嘗試 `wal_checkpoint(TRUNCATE)`；失敗則**放棄 WAL**（改名保留供人工檢查），以主 DB + JSONL 回放為準。WAL 絕不當備份。
3. **事件寫到一半？** 每行有 `\n` 結尾 + `crc32`；最後一行不完整或 CRC 不符即跳過並隔離，不中斷其餘回放。
4. **JSONL 某行損毀？** 跳過 + 移到 `quarantine-<ts>.jsonl` + 回報 `replay_skipped` 计数；`user_meta` 因獨立備份不受影響。
5. **備份本身損毀？** 試下一份較舊 backup；全壞則走完整重建（JSONL + 檔案系統），並明確警告使用者「可能有事件遺失」。
6. **user_meta 如何不遺失？** 獨立 JSON + 原子寫入 + 合併時以 `updated_at` 取新；重建流程**只讀** user_meta 備份，绝不覆寫它。
7. **如何避免重複匯入？** 每個事件有 `event_id`(uuid) + 單調 `seq`；`applied_events(event_id PK)` + `ON CONFLICT IGNORE`；回放以 `seq > last_event_seq` 為起點。
8. **如何驗證？** `PRAGMA foreign_key_check`、各表筆數與事件預期比對、抽樣 N 筆欄位完整性、寫 `verification-<ts>.json`；通過才清 `needs_full_scan`。

**不承諾零資料遺失 `[I]`**：最壞情況是「最後一次有效備份之後、最後一行有效 JSONL 之前」的事件，以及從未進入兩者的檔案系統變更；這類損失必須如實回報，不得宣稱保證不遺失。`[U]` 實際損毀情境需隔離測試驗證。

> **S3 補正（§21.11.3）**：上述流程缺少可實作的「寫入順序」與並行序列化規則。正式設計以單一 writer + seq 配置設定 + JSONL 先 fsync 再 SQLite commit + backup 讀 `last_event_seq` 的方式封閉 crash window，並提供 crash-point 矩陣。

---

### 21.6 R6 — 歷史來源目錄與唯讀權限

**原問題**：原設計讓歷史來源沿用輸出目錄驗證（要求可寫），會拒絕合法的唯讀歷史目錄，也可能誤改 ComfyUI 正式輸出設定。

**調查依據 `[F]`**

- `_parse_output_dir()` 要求 `os.access(text, os.W_OK)`（`server.py:357–358`）；`_validate_output_dir()` 再加衝突檢查（`:464–486`）。這是**輸出目錄**語意，不適合歷史來源。
- `/api/delete` 依賴 `OUTPUT_DIR`（`server.py:2188–2193`）且只准 `type=output`（`:2203–2205`），最後用 `recycle()` 移到資源回收筒（`:2287`）。
- `set_output_dir()` 會寫 `output_dir.txt`（`:489–521`）；加入歷史來源**絕不可呼叫它**。

**設計決策 `[I]`：獨立驗證器**

`_validate_history_root(raw)` 只要求：絕對路徑、存在、是資料夾、有 `R_OK|X_OK`、可列出、`realpath` 後非磁碟根、不在 Repo 內、**不與 WD14_TMP 重疊**；**不要求 W_OK**，且不寫任何設定檔。

**`history_roots` 資料模型 `[I]`**

| 欄位 | 說明 |
|---|---|
| `root_id` | TEXT PK，UUID |
| `display_name` | 使用者看的名稱 |
| `path_real` | 本機 realpath，只留在 DB／設定頁 |
| `path_fingerprint` | hash(path_real)，供一般 API 間接辨識 |
| `source_type` | `ui_output` / `comfy_default_output` / `user_added` |
| `readable` / `writable` / `delete_allowed` | 布林；外部來源 `delete_allowed=0` |
| `authorized_by_user` | 布林；`user_added` 必須為 1 |
| `status` | `active` / `offline` / `unauthorized` / `invalid` |
| `last_scan_at` / `error_code` / `created_at` / `updated_at` | 狀態與審計 |

**來源權限矩陣 `[I]`**

| 類型 | 讀取 | 掃描 | 索引移除 | 實體刪除 | 需明確授權 |
|---|---|---|---|---|---|
| A. Simple UI 正式輸出 | 是 | 是（首次掃描仍需使用者觸發） | 是 | 是，且須通過 `/api/delete` 全部檢查 | 沿用既有輸出設定，但首次掃描須確認 |
| B. ComfyUI 預設輸出 | 若與 A 相同則同 A；否則須另外加入 | 加入後可 | 是 | 僅當等於 A 且通過雙重確認 | 是 |
| C. 使用者另設歷史來源 | 是 | 是 | 是 | **預設否**（`delete_allowed=0`） | 是，加入時明確勾選 |
| D. 失效／離線來源 | 否 | 否 | 保留既有紀錄 | 否 | 不適用 |

**API `[I]`**（全部 POST 寫入，見 R7）

| Method | Path | 說明 |
|---|---|---|
| GET | `/api/history/roots` | 回 `display_name / source_type / readable / writable / delete_allowed / status / last_scan_at / path_fingerprint`，**不回 path_real** |
| POST | `/api/history/roots` | 新增來源（同源守衛）；`{path, display_name, mode:"readonly"}`；回 `root_id` |
| POST | `/api/history/roots/<root_id>/toggle` | 啟用／停用 |
| POST | `/api/history/roots/<root_id>/scan` | 針對單一來源手動掃描 |
| POST | `/api/history/roots/<root_id>/remove` | 只移除來源設定；已索引圖片標 `offline`，**不刪圖** |

**三種操作隔離 `[I]`**

- `POST /api/history/<id>/remove`：只刪索引列，`user_meta` 可保留在稽核表中。
- `POST /api/history/<id>/delete`：只有 `delete_allowed=1` 的根才可能通過；沿用路徑邊界、`type=output`、ComfyUI `/view` + SHA-256、前後 stat 比對、`recycle()`；`comfy:false` 直接拒絕。
- `POST /api/history/user-meta`：只寫收藏／備註；與前兩者完全無關。

**禁止 `[I]`**：普通瀏覽或重掃觸發實體刪除；前端傳任意絕對路徑給刪除 API；把 `user_added` 根寫入 `output_dir.txt` 或呼叫 `set_output_dir()`。

---

### 21.7 R7 — HTTP API 方法與既有 Server 架構相容性

**原問題**：原設計使用 `PATCH /api/history/<id>`，但 `server.py` 沒有 `do_PATCH`，該路由會回 501。

**調查依據 `[F]`**：`server.py` 只有 `do_GET`（`:1792`）、`do_HEAD`（`:1833`）、`do_POST`（`:1837`）。**沒有 `do_PATCH`，也沒有 `do_DELETE`**。`BaseHTTPRequestHandler` 對未定義方法會回 501。`simple_ui/AGENTS.md:85` 要求路由集中在 `do_GET`/`do_POST`。

**決策 `[I]`：選 B — 使用既有 POST 路由**

推薦 `POST /api/history/user-meta`（body 帶 `image_id` 與要改的欄位）。理由：不需新增 method handler、與 `/api/output-dir`、`/api/civitai/key` 一致、不引入額外 CORS/preflight 差異、回歸風險最低。方案 A（新增 `do_PATCH`）保留為未來可選，但 P0 不採。同理，來源移除用 `POST .../remove` 而非 `DELETE`。

**完整 API 契約 `[I]`**

慣例：所有 `/api/history/*` GET 唯讀；所有寫入要求 `X-SimpleUI: 1` 且 `Origin` 為 `http://127.0.0.1:<port>` 或 `http://localhost:<port>`（`server.py:1873–1884`）；JSON body 上限 **2 MB**（ingest snapshot 可能較大）；錯誤格式 `{"ok":false,"code":"...","error":"白話中文"}`（`server.py:1728–1729`）。

| Method | Path | 成功回應 | 主要錯誤 |
|---|---|---|---|
| GET | `/api/history` | `{ok:true, items, nextCursor, count}` | 400 `CURSOR_INVALID` |
| GET | `/api/history/status` | `{ok:true, schema, counts, lastScan, needsFullScan, comfy}` | — |
| GET | `/api/history/<image_id>` | `{ok:true, item, capabilities}` | 404 `IMAGE_NOT_FOUND` |
| GET | `/api/history/image/<image_id>` | 原始圖片 bytes + `Content-Type`、`X-Content-Type-Options: nosniff`、`Cache-Control: no-store` | 403 / 404 / 410 / 415 / 503 |
| GET | `/api/history/image/<image_id>?thumb=256` | 縮圖或 fallback 原圖 + `X-Thumb-Fallback: original` | 同上（縮圖失敗可回佔位 PNG） |
| POST | `/api/history/ingest` | `{ok:true, images:[{image_id,status}], meta_deferred}` | 400 `BAD_JSON` / 413 `TOO_LARGE` / 403 `FORBIDDEN` / 500 `DB_BUSY` |
| POST | `/api/history/rescan` | `{ok:true, scan_id, started}` | 409 `SCAN_RUNNING` / 403 `FORBIDDEN` |
| GET | `/api/history/roots` | `{ok:true, roots:[...]}` | — |
| POST | `/api/history/roots` | `{ok:true, root_id}` | 400 `ROOT_INVALID` / 403 / 409 `ROOT_DUPLICATE` |
| POST | `/api/history/roots/<root_id>/scan` | `{ok:true, scan_id}` | 404 `ROOT_NOT_FOUND` / 503 `ROOT_OFFLINE` |
| POST | `/api/history/roots/<root_id>/toggle` | `{ok:true, enabled}` | 404 `ROOT_NOT_FOUND` |
| POST | `/api/history/roots/<root_id>/remove` | `{ok:true, removed:true}` | 404 `ROOT_NOT_FOUND` |
| POST | `/api/history/user-meta` | `{ok:true, image_id, updated_at}` | 404 / 403 / 400 `FIELD_INVALID` |
| POST | `/api/history/<image_id>/remove` | `{ok:true, status:"index_removed"}` | 404 / 403 |
| POST | `/api/history/<image_id>/delete` | `{ok:true, status:"deleted", recycled:true}` | 403 `ROOT_READ_ONLY` / 409 `PATH_MISMATCH` / 502 `COMFY_UNREACHABLE` |

> **不可混淆**：`remove` 永遠不碰實體檔；`delete` 必須 confirm + root 可寫 + 雙重驗證；`user-meta` 只動個人資料。`GET` 永不產生刪除副作用。

---

### 21.8 P0 規格補強

#### 21.8.1 首次掃描控制 `[I]`

- **不無條件啟動掃描**。新版本首次開啟顯示「歷史庫尚未建立 → [掃描已設定資料夾]」，由使用者明確觸發。
- 只掃 `history_roots` 中 `status=active` 且 `authorized_by_user=1` 的根；**不猜 ComfyUI `base_path/output`**，不掃其他磁碟。
- UI 顯示：來源清單、狀態、`已處理/總數`、目前相對路徑、可取消；取消設 `scan_state.cancel=1`，在批次交界檢查。
- 中斷恢復：`scan_state` 存 `root_id`、最後 `normalized_relative_path` cursor、batch 數；重啟從 cursor 續。
- 不阻塞生圖：背景掃描每批最多 200 檔、每批最多 100 ms；若最近 60 秒有 ingest 或前端明確 `pause`，自動讓出。

#### 21.8.2 縮圖與瀏覽效能 `[I]`

- 原圖 `/api/history/image/<id>` 與縮圖 `?thumb=256` 分流；縮圖優先用可選 Pillow `thumbnail()`，快取 `DATA_DIR/thumbs/<content_sha256或location_key hash>.png`。
- **無 Pillow 降級**：回原圖 bytes + `X-Thumb-Fallback: original`，前端用 `loading="lazy"` + `object-fit:contain` + IntersectionObserver 只掛載可見卡片，離屏释放 `src`。
- 同時最多 6 個圖片請求；初始載入 30–60 筆，捲到底再載；分頁游標用 `(created_at, image_id)` 複合鍵。
- 禁止一次把大量原圖塞進 DOM 或 data URL；FTS5 缺失時降級 `LIKE` + 限筆數（P1）。

#### 21.8.3 metadata 欄位來源 `[I]`

- 每個生成欄位在 `meta_fields` 記錄 `source`（§21.3）；`gen_meta` 值旁保留 `raw_json`。
- 重新掃描：不可覆蓋 `user_meta`、不可把 `backend_derived` 蓋回 `ui_snapshot`、不可把 `absent` 轉成 `present_empty`、不可清空未知欄位。

#### 21.8.4 P0 驗收矩陣 `[I]`

| ID | 前提 | 操作 | 預期結果 | 不可發生 |
|---|---|---|---|---|
| P0-01 | 兩個 `user_added` 根都有 `a/b.png` | 掃描兩根 | 兩列不同 `image_id`，`location_key` 含不同 `root_id` | 合併成一列或互相覆蓋 |
| P0-02 | 同一根有 `A/B.png` 與 `a\b.png` | 掃描 | 正規化後同一 `location_key`，一列 | 建立兩列或大小寫誤判 |
| P0-03 | 同名不同內容（兩根） | 掃描 | 兩列、`content_sha256` 不同、無 duplicate group | 誤標重複或合併 user_meta |
| P0-04 | 同內容不同路徑 | 完整掃描（算 hash） | 兩列 + 同 `duplicate_group_id` | 自動刪任一張 |
| P0-05 | 檔案改名 | 重掃 | 保守策略：新列 + `relink_conflict`，或 hash 完全相同時原位更新 | 把收藏轉到不確定的同名檔 |
| P0-06 | 檔案移動到已授權根 | 重掃 | 同上保守處理，舊列標 `missing` | 未授權根被自動掃入 |
| P0-07 | 檔案刪除 | 同步 | 列保留、`status=missing`、 UI 隱藏卡片 | 刪紀錄、刪圖、顯示破圖 |
| P0-08 | 來源離線 | 讀取詳情／圖 | `503 ROOT_OFFLINE`，既有紀錄保留 | 標為不存在或清空 user_meta |
| P0-09 | 來源內有 symlink 指向外部 | 掃描 | realpath/commonpath 擋下，跳過並記錄 | 讀到根外檔案 |
| P0-10 | 請求 `filename=..\..\x.png` | 呼叫讀圖 API | `403 FORBIDDEN_PATH` | 任意檔讀取 |
| P0-11 | `user_added` 根 `delete_allowed=0` | 呼叫 delete | `403 ROOT_READ_ONLY` | 實體刪除 |
| P0-12 | OUTPUT_DIR=A、歷史來源=B | 讀 B 的圖 | 新 API 正確回 B 的圖 | 走 `/comfy/view` 讀到 A 的同名圖 |
| P0-13 | A/B 有同名檔、`/comfy/view` 存在 | 歷史 UI 顯示 | 一律用 `image_id` API | 显示錯誤來源的圖片 |
| P0-14 | PNG 無 metadata | 入庫 | 一般圖片紀錄，可瀏覽／排序／WD14 | 拒絕入庫、當作空 Prompt |
| P0-15 | 有 `prompt` graph、無 `workflow` | 入庫 | `has_prompt_graph=1`、`has_workflow_graph=0`，推導值標 derived | 標為「原始 snapshot 完整」 |
| P0-16a | Prompt 為 `""` | 重用 | `present_empty`，可明確重用空字串 | 與缺欄位混淆 |
| P0-16b | Prompt 欄位不存在 | 重用 | `absent`，按鈕 disabled | 補空字串並啟用 |
| P0-17a | 缺 `loras` | 還原 | 保留目前 LoRA | 誤清空 |
| P0-17b | `loras: []` | 還原 | 可明確清空目前 LoRA | 誤判為缺欄位 |
| P0-18 | snapshot 缺 `sel`／`extra` | 完整 UI 還原 | 只提供部分操作 | 整組 `Tags.restore()` |
| P0-19 | `n=4` 生成 | ingest | `images[]` 四列、共用 `generation_id` | 只存一張或共用 `image_id` |
| P0-20 | 同一 ingest 重送 | ingest | 冪等更新、不新增列 | 重複紀錄 |
| P0-21 | `images[1]` 寫 DB 失敗 | ingest | 該張失敗、其他張成功、snapshot 進 pending | 整批回滾遺失 snapshot |
| P0-22 | SQLite 寫入中斷 | 重啟 | 備份 + JSONL 回放 + 驗證報告 | 靜默使用損檔 |
| P0-23 | JSONL 最後一行半行 | 回放 | 跳過＋隔離、其餘事件照常 | 整份日報廢 |
| P0-24 | 使用者備註與重掃同時 | 重掃 | `user_meta` 保留（updated_at 較新者勝） | 備註被技術欄位覆蓋 |
| P0-25 | 10,000 張合成圖 | 瀏覽 | 分頁 + lazy，DOM 只含可見卡片 | 一次載入全部原圖 |
| P0-26 | 無 Pillow 環境 | 縮圖 | fallback 原圖 + CSS 限制 | 啟動失敗或 500 |
| P0-27 | 遷移執行兩次 | 遷移 |  migration marker 跳過、不重複列 | 重複建立紀錄 |
| P0-28 | 遷移中途 crash | 重跑 | rollback + 從頭重跑結果相同 | 部分寫入殘留或清掉 `ui.gallery` |

---

### 21.9 P0 / P1 / P2 更新與下一階段 P0 任務

**更新後的階段順序 `[I]`**

| 階段 | 範圍 | 明確不包含 |
|---|---|---|
| **P0** | DB schema + backup/JSONL + `history_roots` + 四類識別 + ingest + 安全讀圖 + 首次手動掃描 + 遷移 + 瀏覽／日期排序 + 縮圖降級 + status | FTS 搜尋、WD14 入口、素材重用、收藏 UI、版本關聯、實體刪除、來源移除 UI |
| **P1** | `q/date/source/meta` 搜尋（FTS5 + 降級）、WD14 從歷史圖發起、增量加入標籤（`Tags.addTags`）、生成參數還原 | 收藏 UI、版本關聯 |
| **P2** | 收藏／標籤／備註 UI、parent/version 關聯、進階來源管理、`delete` 確認流程、backup/export UI、復原演練 | 任何未經授權的破壞性操作 |

**下一階段 P0 應修改檔案 `[I]`**

| 檔案 | 變更 |
|---|---|
| 新增 `history_db.py` | schema、SQLite 交易、backup、JSONL event、incremental scan、recovery |
| `server.py` | 在 `do_GET`／`do_POST` 加 §21.7 路由；沿用 `_json`/`_send`、同源守衛、Limit |
| `app.js` | ingest hook（非阻塞）、歷史列表／燈箱改走 `image_id` API、首次掃描入口、pending 重試 |
| `index.html` / `app.css` | 歷史抽屜、來源狀態、進度、佔位圖 |
| `devtools/*`（新增） | `history_db_test.py`、`history_metadata_test.py`、`history_identity_test.py`、`history_read_api_test.py`、`history_ingest_test.py`、`history_recovery_test.py`、`history_migration_test.mjs`、`history_ui_test.mjs` |

**停止條件（P0 不得超标）`[I]`**

1. 不准新增 Python 第三方依賴；Pillow／FTS5 只能可選。
2. 不准在啟動時自動全掃；不准掃未授權根；不准呼叫 `set_output_dir()`。
3. 不准讓 ingest 失敗擋住已完成的生成結果。
4. 不准把 `/comfy/view` 當作所有歷史來源的讀取路徑。
5. 不准用 PATCH／DELETE method。
6. 不准在 P0 做實體刪除或收藏 UI。
7. 不准修改 `ui.gallery` 既有格式／24 上限；不准回讀舊 `pos`。
8. 不准在未隔離環境連正式 7860／8188 執行破壞性測試。

---

### 21.10 最終技術判斷（明確推薦）

| 項目 | 推薦 |
|---|---|
| 資料庫架構 | **SQLite（標準庫 `sqlite3`）完整歷史庫**，WAL + `synchronous=FULL`；FTS5 可選、缺失降級 `LIKE` |
| 圖片識別 | 四類分離：`location_key`（`root_id + normalized_relative_path + type`）／`content_sha256`（惰性）／`image_id`（UUID PK）／`user_meta.image_id`（所屬）；Windows `casefold` + `/` 正規化 + realpath/commonpath |
| 圖片安全讀取 | **`GET /api/history/image/<image_id>`**，前端只傳 ID；後端查 DB → root → 路徑安全驗證 → 讀檔 → MIME + nosniff；`/comfy/view` 只限同源舊相容 |
| Metadata 模型 | `meta_fields` 逐欄位（presence / parseable / source / derived / restorable / raw_json）+ 操作能力矩陣；**绝不把 graph 推導值標成原始 snapshot** |
| Ingest 契約 | `POST /api/history/ingest`；`generation_id + file_tag + images[] + snapshot + presence`；逐張交易、T1 保 snapshot、T2 解析 metadata、幂等的重試 |

| 項目 | 推薦 |
|---|---|
| SQLite 備份與復原 | **Backup API 獨立備份 + 獨立 JSONL 事件檔並用**；`user_meta.json` 獨立原子備份；WAL 不是備份；DB 內 events 表不是復原來源；不承諾零遺失 |
| 歷史來源權限 | 獨立 `history_roots` + `_validate_history_root()`（只要求可讀）；外部來源預設唯讀；`remove`/`delete`/`user-meta` 三操作隔離 |
| API 路由方式 | 僅用既有 `do_GET`／`do_POST`；使用者資料走 `POST /api/history/user-meta`；所有寫入同源守衛 |
| P0 範圍 | 可靠保存、索引、完整瀏覽／排序、安全讀圖、首次手動掃描、遷移、縮圖降級；**不含**搜尋／WD14／重用／收藏／版本／實體刪除 |

**尚需使用者決策 `[U]`**

1. 首次掃描的預設授權範圍：是否把目前 `OUTPUT_DIR` 自動列為 `ui_output` 候選（仍須使用者按下去掃描）？
2. ComfyUI 預設輸出目錄是否要另外加入為歷史來源，還是要求使用者手動指定？
3. 外部來源是否允許選擇性開啟 `delete_allowed`（目前推薦一律否）？
4. 備份輪轉數量（推薦 5）與保留天數是否接受？

**尚需實機驗證 `[U]`**

1. 真實 `ui.gallery` 的欄位形狀與損壞情況。
2. 正式 `--disable_metadata` 設定與實際圖檔 metadata 內容。
3. `OUTPUT_DIR` 與 ComfyUI `--output-directory` 是否一致。
4. 公開使用者的 Python 是否具 FTS5／Pillow。
5. 大量圖片的掃描／分頁／縮圖效能與 sqlite 損毀回放。

**尚未解決風險**：詳 §19 與 §21.5；最大風險仍是「首次掃描 I/O」與「遷移／重掃把缺欄位變成空值」，兩者皆已用保守策略與 P0 驗收矩陣約束，但尚未實機驗證。`[U]`

**需要 ChatGPT 特別審查**：
1. §21.1 的「保守 relink」是否過度保守（把搬家當成新列）？
2. §21.2 是否應完全淘汰 `/comfy/view` 於歷史路徑？
3. §21.3 的 `meta_fields` 是否足以表達「空字串 vs 缺欄位 vs 推導值」？
4. §21.4 的 T1/T2 交易切分是否真的不會丟 snapshot？
5. §21.5 的 user_meta 合併策略（updated_at 較新者勝）是否可能反向覆蓋較新技術狀態？
6. §21.6 對 `user_added` 一律唯讀是否影響產品需求？
7. §21.7 全用 POST 是否與既有命名規範一致？

**最終 Git 狀態 `[F]`**：Branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Remote 不變、staged 空；5 個既有 modified 與所有既有 untracked 原樣保留；本輪唯一變更仍是本報告（原報告內新增 §21 與 R1 註記）。未執行 Git 寫入；`git -C C:\ComfyUI\simple_ui diff --check` 通過（僅有既有 LF→CRLF 警告）。因本報告為 untracked，`git diff` 不檢查其內容，另以 Python 檢查：0 行 trailing whitespace、程式碼圍欄成對（32 個）、1 個 JSON 範例可解析、5 個 Mermaid 圖。

**正式服務影響 `[F]`**：無。未啟動／停止／重啟任何服務，未呼叫任何 API，未讀寫任何圖片或資料夾。

---

### 21.11 ChatGPT 獨立審查補正（R2）

> 本小節補齊 P0 前仍未封閉的 S1～S6 契約。§1–§21.10 保留；衝突時以本小節為準。

#### 21.11.0 前置檢查與本輪範圍

| 檢查 | 結果 |
|---|---|
| Remote Desktop Commander 設備 Online | `[U]` **無法確認**：本環境未暴露任何 RDC 工具或 CLI（工具搜尋與 `Get-Command *rdc*` 皆無結果）；`browse status` 為 `paired-offline`，但那是瀏覽器 relay，不是 RDC，**不可冒充**。需由使用者或使用環境另行確認。 |
| `C:\ComfyUI\AGENTS.md` / `C:\ComfyUI\simple_ui\AGENTS.md` | 已重新完整讀取；遵從唯讀、repo 導覽、靜態白名單、`ui.extra`、一屏不捲動、標準庫限制。 |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges；未 sync/index。 |
| Git | branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、`## main...origin/main`、staged 空、5 modified 與既有 untracked 全數原樣；與 R1 回合無差異。 |
| 程式碼與舊報告差異 | `[F]` **Seed 不一致**：`app.js:354` `snapshotNow()` 存 `readSeed()`；`app.js:3397–3402` 空白/非數字回 `-1`（隨機 sentinel）；`app.js:1001–1003` 才正規化為實際 seed 並存 `S.seedUsed`；`wf()` node 5 用正規化後 `o.seed`（`:809`）。**fileTag 非必然 UUID**：`app.js:987–989` 有時間＋亂數 fallback。這兩點修正 §21.4 的舊描述。 |

**本輪限制**：未修改程式碼／測試／設定／使用者資料；未建立 DB；未讀寫 localStorage；未掃描或讀寫圖片；未呼叫正式 API；未啟動／停止服務；未生圖；未安裝依賴；未 Git 寫入；未開始 P0 實作。

---

#### 21.11.1 S1 — 新生成圖片的 `root_id` 解析契約

**問題 `[F]`**：ComfyUI 回傳的 `filename/subfolder/type` 是相對於**它自己的輸出 type 目錄**（上游 `server.py:630–644`），不是本機絕對路徑；Simple UI 的 `OUTPUT_DIR`（`server.py:524–545`）與 ComfyUI `--output-directory`（上游 `main.py:155–159`）是兩份獨立設定，可能不同。前端只把這些值組進 `/comfy/view` URL（`app.js:1067–1070`）。

**決策 `[I]`：由後端解析，前端绝不參與**

1. **實際輸出根來源優先順序**（後端 `history_db.py`／`server.py`）：
   - ① Simple UI 自己啟動 ComfyUI 時，解析 `COMFY_LAUNCH_CMD` 的 `--output-directory`（可重用 `comfy_lora_paths.py::parse_windows_command_line()` / `path_args_from_argv()`，唯讀、標準庫）；上游 `main.py:156–159` 會 `os.path.abspath()` 後 `set_output_directory()`。
   - ② 外部 ComfyUI 模式（`COMFY_EXTERNAL`）：**無法從 argv 推導**，必須由使用者在 history roots 設定頁明確指定並確認。
   - ③ 以上都無法取得 → `root_id = NULL`、`ingest_status = pending_root`；**绝不回退到 Simple UI `OUTPUT_DIR`**，也绝不從前端 filename 推導路徑。
2. **`history_roots` 對應**：後端把解析出的 realpath 與既有 roots 比對；相同 → 重用 `root_id`；不同 → 建立／更新 `source_type = ui_output`（或 `comfy_default_output`）的 root，並記錄 `matches_ui_output`（是否等於 Simple UI OUTPUT_DIR）供顯示。**`ui_output` 與 `comfy_default_output` 不一致時，ingest 一律使用 ComfyUI 實際輸出根**，Simple UI OUTPUT_DIR 仍只管 `/open-output` 與舊 `/api/delete`。
3. **首次授權流程**：設定頁顯示候選（啟動參數推導／手動輸入，Simple UI OUTPUT_DIR 只作為「供參考」唯讀提示，不自動採用）→ 使用者按「確認為生成輸出根」→ 後端 `_validate_history_root()`（可讀即可）→ 寫入 `history_roots` 且 `authorized_by_user = 1` → 回 `root_id`。未確認前 ingest 保持 pending。
4. **pending 不影響生成**：`generation_id + file_tag + images[] + snapshot` 原文寫入 `ingest_events.payload_json`（status `pending_root`），前端照常顯示結果；日後確認 root 後背景補解析。

**資料流程圖 `[I]`**

```mermaid
flowchart TD
  A[app.js generate 完成] --> B[POST /api/history/ingest]
  B --> C[後端解析實際輸出根]
  C --> D{COMFY_LAUNCH_CMD 有 output-directory?}
  D -->|有| E[剖析 argv 並 realpath]
  D -->|無/外部模式| F{使用者已確認 root?}
  F -->|是| G[讀 history_roots.root_id]
  F -->|否| H[root_id=NULL, status=pending_root]
  E --> I{與既有 root 相同?}
  I -->|是| G
  I -->|否| J[建立 ui_output root 並待確認]
  J --> G
  G --> K[location_key = root_id + relative_path + type]
  H --> L[保存 snapshot 原文與 pending 事件]
  K --> M[寫入 images 與 gen_meta]
  L --> N[不影響已完成的生成結果]
  M --> N
```

**四情境預期行為 `[I]`**

| 情境 | 預期 | 不可發生 |
|---|---|---|
| 成功解析且已授權 | 用 ComfyUI 實際 root 建立 `location_key`，正常入庫 | 把 Simple UI OUTPUT_DIR 當成實際 root |
| `ui_output` 與 `comfy_default_output` 不一致 | 兩 root 都存在；ingest 用 ComfyUI root；UI 提示「兩者不同」 | 自動合併、自動改 `output_dir.txt` |
| 根目錄離線／不可讀 | 事件 `pending_root`，snapshot 保留，狀態 `ROOT_OFFLINE` | 誤登錄到其他 root、丟 snapshot |
| 根目錄未知 | `root_id=NULL`、`pending_root`，等使用者確認後補解析 | 猜路徑、用前端 filename 拼絕對路徑、擋住生成結果 |

---

#### 21.11.2 S2 — 生成快照與實際 Seed 一致性

**問題 `[F]`**：`snapshotNow()` 在生成前執行，`snap.seed = readSeed()`；`readSeed()` 把空白/非數字轉成 `-1`（隨機 sentinel）；隨後 `generate()` 在 `app.js:1001–1003` 才做正規化（`!Number.isFinite || < 0` → 隨機整數），存入 `S.seedUsed`，並把正規化值放進 `o.seed` 交給 `wf()`。若直接保存 `snap.seed`，歷史會記 `-1` 或無效值，與實際圖片不符。

**資料契約 `[I]`**

- ingest payload 必須有兩個叢集：
  - `snapshot`：`snapshotNow()` 原始輸出，其中 `seed_raw` = `snap.seed`（可能是 `-1`），`source = ui_snapshot`。
  - `actual_generation`：直接由**實際送進 `wf()` 的 `o` 物件**組成：`seed`（=`S.seedUsed`）、`w`、`h`、`n`、`steps`、`cfg`、`ckpt`、`loras`、`file_tag`、`sampler = "dpmpp_2m"`、`scheduler = "karras"`。來源標為新增列舉 `ui_runtime_actual`。
- 權威值：`meta_fields` 中 `seed/steps/cfg/w/h/n/ckpt/sampler/scheduler/loras` 以 `ui_runtime_actual` 為有效值；`sel/extra/pos/neg/promptModel/entries` 以 `ui_snapshot` 為有效值。`seed_raw` 只作原始輸入留存，不可當有效 seed。
- 多張圖：同一 `generation_id` 的所有 `images[]` 共用同一個 `actual_generation.seed`（`o` 只有一個 seed）。
- 建立時間點：`snapshotNow()` 於生成前（送出前）；`actual_generation` 於正規化後、送出前。**失敗或取消不建立歷史紀錄**（沒有輸出圖片）；只保留既有 `ui.genLog` 診斷。若 ComfyUI 已寫出部分圖才失敗，日後由掃描發現為「無 snapshot 的一般圖片」。
- 原始與實際皆有產品價值：UI 應顯示「實際種子 123456789（原始輸入：隨機）」；`meta_fields` 兩列並存，不可互相覆蓋。

**驗收案例 `[I]`**

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| 使用者 seed 欄位空白 | 生成 1 張並 ingest | 歷史 seed = 實際正整數；`seed_raw = -1` | 歷史記 `-1` 或 0 |
| 使用者輸入 `-5` | 同上 | 同上 | 保存負值 |
| 使用者輸入 `123` | 同上 | 實際與歷史皆 123 | 被隨機覆蓋 |
| `n=4` | 生成並 ingest | 4 列共用 generation_id 與同一 seed | 每張不同 seed |
| 生成中取消 | 檢查 DB | 無 ingest 紀錄 | 建立空歷史列 |
| 其它欄位 | 比對 `o` 與 `actual_generation` | 逐欄一致 | 用生成後被改動的 DOM 值 |

---

#### 21.11.3 S3 — SQLite + JSONL 崩潰一致性

**寫入順序（單一 writer）`[I]`**

1. 取得 `history_db` 行程內的 `WRITE_LOCK`（所有 ingest／scan／user_meta 寫入都序列化；P0 單一 server 行程）。
2. `BEGIN IMMEDIATE`，在同一交易內取 `seq = COALESCE(MAX(seq),0)+1`、`event_id = uuid4()`，插入 DB 的 `events` 快取列（未提交）。
3. 以 `O_APPEND` 寫一行 JSONL：`{"seq":n,"event_id":"...","type":"...","payload":{...},"crc32":"..."}\n`；`flush()` + `os.fsync()`。
4. 提交 SQLite 交易（images / gen_meta / meta_field_values / events）。
5. 釋放鎖；背景再寫 `user_meta.json`（tmp + `os.replace()` + 目錄 fsync）。

**時序圖 `[I]`**

```mermaid
sequenceDiagram
  participant C as 用戶端
  participant S as server.py
  participant L as WRITE_LOCK
  participant D as SQLite
  participant J as JSONL 檔案
  participant U as user_meta.json

  C->>S: POST ingest
  S->>L: acquire
  S->>D: BEGIN IMMEDIATE, 配置 seq/event_id
  S->>J: append 單行 + fsync
  S->>D: COMMIT
  S->>L: release
  S-->>C: 200 ok + image_ids
  S->>U: 原子寫入 backup
  Note over D,J: 崩潰在 fsync 後、COMMIT 前 → 重啟時回放補上
```

**Crash-point 矩陣 `[I]`**

| 崩潰點 | 狀態 | 復原 | 是否保證 |
|---|---|---|---|
| seq 配置後、JSONL 寫入前 | DB 未提交、JSONL 無此事件 | 交易 rollback；客戶端 `ui.historyPending` 重送 | 由重試保證 |
| JSONL append 一半（無換行） | 最後一行不完整 | 啟動回放忽略末行並隔離到 quarantine | 是 |
| JSONL 換行後、CRC 不符 | 該行損毀 | 跳過＋隔離＋計數 `replay_skipped` | 是（該事件可能遺失，如實回報） |
| JSONL fsync 後、DB COMMIT 前 | JSONL 有、DB 無 | 回放依 `seq` 補寫；`applied_events(event_id)` 去重 | 是 |
| DB COMMIT 後、立即 crash | 兩邊皆有 | 回放因 `applied_events` 跳過，無重複 | 是 |
| DB COMMIT 後、user_meta.json 寫入前 | DB/JSONL 有，JSON 檔舊 | 以 JSONL 的 user_meta 事件重建，再與 JSON 檔按 `updated_at` 取新 | 是 |
| Backup API 執行中新增事件 | backup 快照可能含較新事件 | `last_event_seq` 取讀取快照時的值；回放用 `seq 大於 last_event_seq` 且 `applied_events` 去重，重疊安全 | 是 |
| Backup 建立失敗 | 無新備份 | 記錄警告、下一輪重試；**不阻擋 ingest 或生成** | 是 |
| 兩執行緒同時 ingest | 無 lock 會重複 seq | `WRITE_LOCK` 序列化；seq 在 `BEGIN IMMEDIATE` 內配置 | 是 |

**明確揭露的不可保證視窗 `[U]`**：若事件已 append 但 CRC 損毀、且該事件未進入任何有效備份，則該事件無法復原；若檔案系統變更從未觸發 ingest／discover 事件，也不在 JSONL 中。這類損失只能如實回報，不能宣稱零資料遺失。WAL 不是備份；DB 內 events 表只是快取。

---

#### 21.11.4 S4 — 安全讀圖的 TOCTOU 防護

**問題**：`realpath` + `commonpath` 檢查與 `open()` 之間，檔案或 pathway 可能被換成 symlink／junction；再次呼叫 `realpath` 仍不是完整防護，因為檢查與開檔不是同一物件。

**決策 `[I]`：以開啟後的 handle 為準**

1. **root 重新驗證**：每次讀圖重新從 `history_roots` 讀 `path_real` 與 `status`；`realpath` 後確認仍 active／可讀，且未與 DB 快照衝突。
2. **relative path 安全解析**：只接受 DB 中的 `display_relative_path`；拒絕絕對路徑、`..`、磁碟機、UNC、ADS；用 `/` 正規化後 join。
3. **避免檢查後被替換**：Windows 以 `ctypes` 呼叫 `CreateFileW`（`FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS`）取得 handle，再 `GetFinalPathNameByHandleW` 得到**實際最終路徑**，確認它在 root realpath 內；用 `GetFileInformationByHandle` 檢查 `FILE_ATTRIBUTE_REPARSE_POINT`，若是則拒絕。POSIX 用 `os.open(..., O_NOFOLLOW)` + `fstat`。
4. **開檔後身份比對**：`fstat(fd)` 得 `(st_dev, st_ino, st_size, st_mtime_ns)`，必須等於索引記錄的 `stat_sig`；不等 → 關閉並回 `409 PATH_MISMATCH`。
5. **讀取中變更**：從 fd 讀取（不是重新開路徑）；讀完再 `fstat` 一次，若與開檔時不同 → 丟棄內容並回錯，不回舊圖。
6. **拒絕 reparse point**：最終路徑逃逸或檔案本身是 reparse point 一律 `403 FORBIDDEN_PATH`。
7. **保守降級 `[U]`**：若目標 Windows 環境無法使用上述 handle API（例如受限 Python／平台），P0 **不得**對 `user_added` 來源提供讀圖；降級為只讀「掃描時已確認 `realpath == path` 且無 reparse point」的 root，其餘回 403，並提示使用者改用 Simple UI 輸出根。這必須實機驗證，不能假設可用。

**安全讀圖時序圖 `[I]`**

```mermaid
sequenceDiagram
  participant UI as 歷史 UI
  participant S as server.py
  participant D as SQLite
  participant W as Win32 Handle API
  participant F as 檔案

  UI->>S: GET /api/history/image/image_id
  S->>D: 查 root_id 與 relative_path
  D-->>S: root_real, relative_path, stat_sig
  S->>S: root realpath 與狀態再驗證
  S->>W: CreateFileW + GetFinalPathNameByHandle
  W-->>S: final_path, attributes
  S->>S: final_path 在 root 內且非 reparse point
  S->>F: os.fstat 取得身份
  F-->>S: dev, ino, size, mtime_ns
  S->>S: 與 stat_sig 比對
  S->>F: 由 fd 讀取內容
  S->>F: 再 fstat 一次
  F-->>S: 不變
  S-->>UI: 200 圖片 + MIME + nosniff
```

**攻擊情境與驗收 `[I]`**

| 情境 | 預期 | 不可發生 |
|---|---|---|
| 檢查後把檔案換成指向外部的 symlink | handle 最終路徑在 root 外 → 403 | 讀到外部檔案 |
| 中間目錄換成 junction | `GetFinalPathNameByHandle` 逃逸 → 403 | 讀到 root 外內容 |
| 檢查後原名換成不同內容 | `fstat` 與索引不符 → 409 | 回傳新內容並標為舊圖 |
| 讀取中檔案被移動 | fd 仍可讀但結尾 `fstat` 變化 → 拋棄 | 回傳不完整或錯誤內容 |
| hardlink 到 root 內 | final path 仍在 root 且身份相符 → 允许 | — |
| ADS／UNC／大小寫技巧 | 路徑解析器拒絕 | 繞過 root |
| Win32 handle API 不可用 | 保守降級、外部 root 回 403 | 宣稱安全並繼續讀 |

---

#### 21.11.5 S5 — `meta_fields` 多來源、多版本資料模型

**可直接建立的 schema `[I]`**

```sql
CREATE TABLE metadata_sources (
  source TEXT PRIMARY KEY,
  priority INTEGER NOT NULL,
  note TEXT
);

CREATE TABLE meta_field_values (
  value_id TEXT PRIMARY KEY,              -- uuid
  image_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  source TEXT NOT NULL,                   -- 註冊於 metadata_sources
  parser_version TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  presence TEXT NOT NULL,                 -- absent | present_empty | present_nonempty
  parseable TEXT NOT NULL,                -- yes | no | error
  derived INTEGER NOT NULL,
  restorable INTEGER NOT NULL,
  raw_json TEXT NOT NULL,
  raw_sha256 TEXT NOT NULL,
  UNIQUE(image_id, field_name, source, parser_version, raw_sha256),
  FOREIGN KEY(image_id) REFERENCES images(image_id)
);
CREATE INDEX idx_mfv_active ON meta_field_values(image_id, field_name);
CREATE INDEX idx_mfv_source ON meta_field_values(source, parser_version);

CREATE TABLE meta_fields (
  image_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  active_value_id TEXT NOT NULL,
  pinned_value_id TEXT,                   -- 非 NULL 時固定版本，重新解析不自動切換
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(image_id, field_name),
  FOREIGN KEY(active_value_id) REFERENCES meta_field_values(value_id)
);
```

**來源列舉與優先順序 `[I]`**

`ui_snapshot`、`ui_runtime_actual`、`legacy_localstorage`、`png_prompt_graph`、`png_workflow_graph`、`image_metadata`、`backend_derived`。**`user_edit` 從 `meta_fields.source` 移除**；使用者修改放 `user_meta.overrides_json`，由 `effective_*` 解析層合併，責任邊界清楚。未來新來源只需在 `metadata_sources` 註冊，不需改 CHECK constraint。

有效版本選擇：

1. 依欄位群組 priority：種子／參數／尺寸／LoRA → `ui_runtime_actual > ui_snapshot > legacy_localstorage > png_prompt_graph > backend_derived`；正向文字／標籤／extra → `ui_snapshot > legacy_localstorage > png_prompt_graph > backend_derived`。
2. `pinned_value_id` 存在時一律用 pinned，重新解析只新增版本、不改有效值。
3. `backend_derived` 不可覆蓋 `ui_snapshot`／`ui_runtime_actual`（即使新解析成功）；只能填補沒有高優先來源的欄位，且 `derived=1`。
4. `present_empty` 不可被 `absent` 或 `parseable=error` 覆蓋；`absent` 版本可保存但永不選為 active（除非沒有任何 present 版本）。
5. 同一來源重新解析：若 `raw_sha256` 相同 → no-op；若解析器版本或內容不同 → 新增一列，依規則 1–2 決定是否切換 active。

---

#### 21.11.6 S6 — `fileTag` 的識別語意

**修正 `[F/I]`**：`fileTag` 定義為**不透明的 per-generation filename token**。`app.js:987–989` 首選 `crypto.randomUUID()`，失敗時 fallback 為 `Date.now().toString(36) + "-" + Math.floor(Math.random()*4294967295).toString(36)`；因此**不能宣稱它永遠是 UUID**，也不保證長度固定 36。

| 項目 | 契約 |
|---|---|
| 字元白名單 | `[A-Za-z0-9-]`，不含路徑分隔符、不含 `.`、不含空白 |
| 長度 | 消耗端接受 1–64 字元；不可假設 36 |
| 身份語意 | **不是** `image_id`、**不是** `location_key`、**不是**唯一鍵；只出現在 `filename_prefix = "ui_" + fileTag` |
| 與其他 ID | `generation_id` = 診斷用 `genId`；`image_id` = DB 主鍵；`location_key` = `root_id + normalized_relative_path + type` |
| 碰撞風險 | UUID 路徑極低；fallback 路徑有碰撞可能，且 ComfyUI counter 由現存檔名推算（上游 `folder_paths.py:568–574`） |
| 碰撞處理 | backend 依 `location_key` 與 `content_sha256` 去重；同位置不同內容 → 新 `image_id` + `relink_conflict`，绝不覆蓋既有 user_meta |
| 重試語意 | ingest 幂等鍵用 `generation_id + filename + subfolder + type`，不用 `fileTag` |
| 未來強制 UUID | 需修改 `app.js` 移除 fallback（實作變更）；**目前程式不符合**，本報告不得假設已符合 `[U]` |

---

#### 21.11.7 P0 驗收矩陣新增案例 `[I]`

| 前提 | 操作 | 預期結果 | 不可發生 |
|---|---|---|---|
| ComfyUI 輸出根 A、Simple UI OUTPUT_DIR B | 生成並 ingest | 用 A 建 root 與 location_key；UI 提示兩者不同 | 登錄到 B、改 `output_dir.txt` |
| 外部 ComfyUI、無 argv 可解析、使用者未確認 | 生成並 ingest | snapshot 存 `pending_root`，結果正常顯示 | 猜路徑、丟 snapshot、擋生成 |
| seed 欄位空白（`readSeed()=-1`） | 生成並 ingest | 歷史 seed = 實際正整數，`seed_raw=-1` | 記 `-1` |
| JSONL append 成功、DB commit 失敗 | 模擬崩潰後重啟 | 回放補寫，`applied_events` 去重 | 重複列、丟事件 |
| DB commit 成功後立即崩潰 | 重啟 | 回放跳過，資料完整 | 重複套用 |
| JSONL 半行／CRC 錯誤 | 回放 | 隔離並計數，其餘事件照常 | 整份日誌報廢 |
| 兩 ingest 同時分配 seq | 併發呼叫 | `WRITE_LOCK` + `BEGIN IMMEDIATE` 分配唯一 seq | 重複 seq |
| Backup 與新事件併發 | 背景備份 + ingest | `last_event_seq` 取讀快照值，重疊靠去重 | 漏事件或阻斷 ingest |
| 檢查後 symlink/junction 被替換 | 讀圖 API | handle 最終路徑逃逸 → 403 | 讀到外部檔案 |
| 開檔後檔案被移動／替換 | 讀圖 API | fstat 不符 → 409／拋棄內容 | 回傳錯誤內容 |
| 同一欄位多來源與多解析器版本 | 重新解析 | 多列版本 + active 選擇 + pinned | 原始 snapshot 被 derived 覆蓋 |
| `crypto.randomUUID()` 失敗 | 生成 | fallback token 正常入庫，依 location_key 去重 | 假設 36 字 UUID、碰撞時覆蓋舊列 |

---

#### 21.11.8 P0 是否可進入實作的判斷 `[I]`

| 項目 | 判定 | 理由 |
|---|---|---|
| S1 root_id 解析 | **可實作，非 blocker** | 已有後端解析 + 明確授權 + `pending_root` 降級；但授權 UI 文案與預設候選需使用者決定 |
| S2 seed 一致性 | **可直接實作** | `actual_generation` 契約明確，驗收案例完整 |
| S3 崩潰一致性 | **可實作，非 blocker** | 寫入順序、並行序列化、crash matrix 已定義；不可保證視窗已揭露，需隔離測試 |
| S4 TOCTOU | **仍是 P0 blocker（有條件）** | 若要讓 P0 讀取 `user_added` 外部來源，必須先完成 Win32 handle-based 驗證原型並實機驗證；若 P0 僅讀 `ui_output` 且保守降級，可暫緩 |
| S5 meta_fields 版本 | **可直接實作** | schema、唯一鍵、優先順序明確 |
| S6 fileTag | **可直接實作** | 語意已修正，不需改程式碼即可遵守 |

**尚需使用者決策 `[U]`**：S1 首次授權候選是否自動帶入 `COMFY_LAUNCH_CMD` 解析結果；S4 是否接受「P0 不讀外部來源」以解除 blocker；R2 既有四項決策（見 §21.10）仍未回覆。

**尚需實機驗證 `[U]`**：Win32 handle API 可用性、ComfyUI 實際輸出根解析、真實 seed sentinel 情境、JSONL/SQLite crash 回放、大量圖片效能。

**不得視為已解決**：RDC 設備 Online 狀態（本輪無法確認）、上述 crash window、外部來源 TOCTOU 保證。

---

#### 21.11.9 本輪 Git、驗證與服務影響

- **Git `[F]`**：與 R1 回合完全相同；branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空、5 modified 與既有 untracked 原樣；唯一變更為本報告（untracked）。未執行 Git 寫入。`git -C C:\ComfyUI\simple_ui diff --check` 通過（僅既有 LF→CRLF 警告）。
- **驗證 `[F]`**：本輪只做唯讀程式碼檢查、CodeGraph status、Git 檢查；未執行任何功能測試／生圖／WD14／DB 建立／API 呼叫，原因為任務禁止與 P0 尚未開始。文件格式檢查（圍欄成對、JSON 可解析、無 trailing whitespace）於完成前執行。
- **服務影響 `[F]`**：無。未啟動、停止、重啟或呼叫任何正式服務；未讀寫任何圖片、資料夾或 localStorage。
- **尚未解決風險**：S4 blocker、RDC 未確認、多項 `[U]` 實機驗證，以及 §19／§21.10 既有風險。等待 ChatGPT 第三輪審查與使用者決策，**不得自行開始 P0**。

---

### 21.12 ChatGPT 獨立審查補正（R3）

> 本小節處理第三輪審查的 S1／S3／S4／S5／S6。§1–§21.11 完整保留；衝突時以本小節為準。**本輪仍為唯讀設計，未實作、未實機驗證、未放行 P0。**

#### 21.12.0 執行前狀態與任務範圍

| 檢查項 | 結果（本輪開始前） |
|---|---|
| `C:\ComfyUI\AGENTS.md` / `C:\ComfyUI\simple_ui\AGENTS.md` | 已重新完整讀取；上游 ComfyUI AGENTS.md 仍依規範忽略。 |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges，node:sqlite WAL；未 sync/index。 |
| Repository | `C:/ComfyUI/simple_ui`；branch `main`；HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`## main...origin/main`。 |
| Git | staged 空；modified 5 檔（`AGENTS.md`、`README.md`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`）；untracked 含本報告與既有 A/B／documentation 報告。**與 R2 回合相同，但本輪重新確認，不假設。** |
| 報告現況 | 1,605 行；SHA256 `B2BF14E9CCA66ABF85FAA339E070AAC0D30E1C05C2E17F5C40A7E13759B9229B`；109,146 bytes；§21.11 已重新完整閱讀。 |
| 範圍 | 僅修改本報告；不碰程式碼／測試／設定／使用者資料／DB／localStorage／圖片／服務／Git 寫入。 |

**與 R2 設計不一致的實際程式碼 `[F]`**

1. `server.py::start_comfy()`（`:1339–1396`）：`args = list(COMFY_LAUNCH)`，若 `OUTPUT_DIR` 且 `"--output-directory" not in args` 就 `args += ["--output-directory", OUTPUT_DIR]`，再 `subprocess.Popen(args, ...)`（`:1376–1379`）。**R2 只解析 `COMFY_LAUNCH_CMD`，漏掉這個動态附加參數。**
2. `app.js:1101–1105`：`Tags.recordGeneration({ jobId: fileTag, at, pos, neg })`；`tags.js:215–236` 以 `ui.tagStats.evt.<jobId>` 為 key 去重。**R2 把 fileTag 定義成純檔名 token 不完整。**
3. `app.js:1099` 註解仍寫「fileTag 是 UUID」，與 `:987–989` 的 fallback 矛盾。

---

#### 21.12.1 S1 — ComfyUI 真實輸出根目錄（修正 R2 §21.11.1）

**原問題 `[F]`**：實際交給 `Popen()` 的 argv 才決定 ComfyUI 的輸出根；R2 解析的是原始 `COMFY_LAUNCH_CMD`，少見 `start_comfy()` 附加的 `--output-directory OUTPUT_DIR`。

**補正契約 `[I]`**

1. **以最終 argv 為唯一依據**：在 `subprocess.Popen(args, ...)` 之前把 `args` 的副本存為 `launch_argv_effective`（本機 DB 欄位，不回傳前端）；解析器只吃這份 argv，不再吃環境變數原始字串。
2. **區分啟動來源**：
   - `start_comfy()` 在 `:1341` 與 `:1350` 兩次 `comfy_up()` 檢查；若已連線就**直接回傳、不 Popen**，此時 argv 不可視為現行程序的參數 → `launch_source = external_existing`。
   - 只有真正執行 `Popen()` 且成功（`START_TIMEOUT` 仍屬「已送出但未驗證」）才可標 `launch_source = self_spawned`。
   - `COMFY_EXTERNAL` 模式一律 `external_existing`。
3. **外部 ComfyUI 確認契約**：`external_existing` 時，R2 的「使用者明確指定並確認」維持；**不得把目前 `OUTPUT_DIR`、`COMFY_OUTPUT_DIR` 或上一次 argv 當成現行 root**。可選的唯讀 WMI 重新查詢進程命令列作為提示，但在實機驗證前不可當作依據 `[U]`。
4. **兩種參數形式都要解析**：
   - `--output-directory <PATH>`（相鄰兩 token）；
   - `--output-directory=<PATH>`（單一 token，必須用 `startswith("--output-directory=")` 解析）。
   - `start_comfy()` 只檢查精確 token `"--output-directory"`，因此 `--output-directory=X` 形式不會被重複附加；解析器仍需支援。
5. **重複參數**：依序收集所有值；與 ComfyUI argparse 一致採**最後一個有效值**；若出現兩個以上不同值 → 標 `argv_conflict=1`，root 僅為候選，必須使用者確認，不可靜默選用。
6. **失敗處理**：`START_CONFIG_INVALID` / `START_NOT_CONFIGURED` / `START_FAILED` / `START_TIMEOUT` → 無確認 root，`root_id=NULL`、`ingest_status=pending_root`，保留 snapshot；不猜、不擋生成結果。
7. **執行期間設定改變**：跑中的 ComfyUI 輸出根**不會**因 `/api/output-dir` 改變；ingest 沿用已確認的 `root_id`。新 `OUTPUT_DIR` 只影響下次 Popen 與 `/open-output`、舊 `/api/delete`。若 ComfyUI 被外部重啟，Simple UI 無法得知 → 必須重新確認。

**資料流程圖 `[I]`**

```mermaid
flowchart TD
  A[POST /start-comfy] --> B{comfy_up 已連線?}
  B -->|是| C[launch_source=external_existing]
  B -->|否| D{COMFY_LAUNCH 可用?}
  D -->|否| E[START_NOT_CONFIGURED, pending_root]
  D -->|是| F[args = COMFY_LAUNCH 複本]
  F --> G{OUTPUT_DIR 且無精確 flag?}
  G -->|是| H[附加 --output-directory OUTPUT_DIR]
  G -->|否| I[保留原 args]
  H --> J[Popen args 並存 launch_argv_effective]
  I --> J
  J --> K{Popen 成功?}
  K -->|否| L[START_FAILED, pending_root]
  K -->|是| M[解析兩種 flag 形式]
  M --> N{重複且值不同?}
  N -->|是| O[argv_conflict, 待使用者確認]
  N -->|否| P{啟動已驗證?}
  P -->|是| Q[候選 root 可自動採用]
  P -->|否, TIMEOUT| O
  C --> R[使用者確認 root]
  O --> R
  R --> S[root_id 寫入 history_roots]
  Q --> S
  S --> T[ingest 用 root_id 建 location_key]
```

**四情境行為 `[I]`**

| 情境 | 預期 | 不可發生 |
|---|---|---|
| Simple UI 自行 Popen 且成功 | 用 `launch_argv_effective` 解析，root 自動確認 | 只用 `COMFY_LAUNCH_CMD` 原始字串 |
| `--output-directory=X` | 正確解析 X，不重複附加 | 漏解析或附加第二個 flag |
| 已連線的外部 ComfyUI | `external_existing`，要求使用者確認 | 誤以為新 OUTPUT_DIR 就是現行 root |
| 起始失敗／衝突／離線 | `pending_root` + snapshot 保留 | 猜 root、丟 snapshot、擋生成 |

---

#### 21.12.2 S3 — SQLite + JSONL 崩潰一致性（P0 blocker，三項補正）

##### A. JSONL 半截尾端修復 `[I]`

1. **辨識最後完整有效事件**：逐行讀取；只有以 `\n` 結尾、JSON 可解析、`crc32` 相符的行才算有效；記錄 `last_valid_offset` = 最後有效行換行後的 byte offset。
2. **處理不完整末行**：把 `last_valid_offset` 之後的所有殘留 byte 複製到 `events/quarantine-<ts>.bin` 保留診斷，再 `os.ftruncate(fd, last_valid_offset)`、`flush()`、`fsync()`。
3. **截斷是否必要**：**必要**。若不截斷，`O_APPEND` 會從檔案尾（殘留 byte 之後）寫入，新事件與舊半行黏成一行，CRC 永遠不符。
4. **修復中再崩潰**：truncate 只刪除「最後有效換行之後」的 byte，重複執行幂等；下次啟動再次掃描並截斷即可。不得以「先寫暫存再 replace」替代，除非同時 fsync 目錄，否則引入新視窗 `[U]`。
5. **保證不黏接**：修復後以 `O_APPEND` 重新開啟，`os.lseek(fd, 0, SEEK_END)` 必須等於 `last_valid_offset`；每次事件用**單次 `os.write()`** 寫入完整 `[json + \n]`；`WRITE_LOCK` 序列化所有 append。Windows 上 `O_APPEND` 的跨執行緒原子性需實機驗證 `[U]`。
6. **可測試案例**：見下表。

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| JSONL 末行缺換行 | 重啟 recovery | 隔離殘留、截斷到最後有效換行 | 新事件附在半行後 |
| 末行有換行但 CRC 錯 | 重啟 recovery | 隔離該行、截斷 | 整份日誌丟棄 |
| 截斷後再崩潰 | 再重啟一次 | 結果相同（幂等） | 截斷到有效資料內 |
| 修復後 append | 新 ingest | 新事件是獨立完整行 | 與舊 byte 黏接 |

##### B. SQLite COMMIT 失敗後的服務行為 `[I]`

- **writer 狀態**：COMMIT 失敗立即設 `db_state = NEEDS_RECOVERY`；在恢復完成前**拒絕所有寫入**（回 `503 DB_RECOVERY`），**不再分配 seq**，避免與已 fsync 的 JSONL 事件衝突。
- **立即恢復（不只重啟）**：rollback → `PRAGMA integrity_check` → 從 JSONL 回放 `seq` 大於 DB 現有 max 的事件 → `applied_events(event_id)` 去重 → 成功才清除旗標。
- **恢復失敗降級**：設 `db_state = READ_ONLY_DB`；生成與結果顯示照常，ingest 改排入 `ui.historyPending`（不寫 DB），UI 顯示「歷史暫存中，稍後補存」；**不得阻擋生成**。
- **COMMIT 成功但客戶端沒收到**：idempotency key = `generation_id + filename + subfolder + type`（UNIQUE）。重試時查到既有列 → 回 `200` + 既有 `image_ids`，不新建。
- **seq 配置**：只從 DB `event_seq` 在 `BEGIN IMMEDIATE` 內取；恢復回放時保留 JSONL 原 seq，不重新編號。

##### C. `user_meta.json` 事件一致性 `[I]`

- **是否進 JSONL**：**是**。`type=user_meta` 事件，`payload = {v:2, image_id, changes, expected_version, client_mutation_id, updated_at}`；多欄位在同一事件內一次套用，DB 同一交易更新。
- **樂觀並行**：`user_meta.version` 整數；`expected_version` 不符回 `409 STALE_VERSION`；`client_mutation_id` 用 `applied_mutations` 去重，避免「更新成功但回應遺失」造成重複。
- **失敗重試**：寫入失敗不影響已顯示的圖片；用戶端保留 mutation 排隊重試；同一 `client_mutation_id` 永遠只套用一次。
- **replay**：依 seq 順序套用 user_meta 事件；version 檢查失敗的事件標 `stale_skipped` 並記錄，不中斷其他事件；最後與 `user_meta.json` 按 `updated_at` 取新。
- **Backup 一致性快照**：在同一 backup 連接上 `BEGIN`（讀快照）→ 同快照讀 `MAX(seq)` 與 `user_meta_snapshot_seq` → 用**該連接**執行 `Connection.backup()` → 把兩個 seq 一起寫入備份 manifest。**不得在備份前後分别讀 live DB。**

**完整 crash-point 表 `[I]`**

| 崩潰點 | 狀態 | 復原 | 保證 |
|---|---|---|---|
| JSONL append 前 | 無事件、DB 未寫 | rollback，客戶端重送 | 是 |
| JSONL append 中（無換行） | 半行 | 隔離 + 截斷 | 是 |
| JSONL fsync 後 | 事件完整、DB 無 | 回放補寫 | 是 |
| SQLite BEGIN 後 | 交易未提交 | rollback | 是 |
| SQLite 寫入後、COMMIT 前 | 未提交 | rollback + 回放 | 是 |
| COMMIT 失敗（未崩潰） | JSONL 有、DB 無 | 立即復原；失敗降級 READ_ONLY_DB | 是 |
| COMMIT 後 | 兩邊皆有 | applied_events 跳過 | 是 |
| user_meta 更新中 | JSONL 有、DB 部分 | 回放 + version 檢查 + mutation 去重 | 是 |
| Backup 建立中 | 舊備份仍在 | manifest 的 seq 来自同快照；重疊去重 | 是 |
| Backup 建立失敗 | 無新備份 | 警告、下輪重試，不擋 ingest | 是 |

**不可保證 `[U]`**：CRC 損毀且未進任何有效備份的事件；O_APPEND 跨平台原子性；修復中極端崩潰組合。不得宣稱零遺失。

---

#### 21.12.3 S4 — Windows Handle-based 安全讀圖（P0 blocker）

##### A. HANDLE 與 Python fd `[I]`

1. `CreateFileW()` 回傳 Win32 `HANDLE`（`void*`）。
2. 用 `msvcrt.open_osfhandle(handle, os.O_RDONLY)` 轉成 CRT fd；**成功後 HANDLE ownership 移交給 CRT**，不得再對原 HANDLE 呼叫 `CloseHandle()`。
3. 若 `open_osfhandle()` 失敗，必須明確 `CloseHandle(handle)`。
4. 統一用 `os.close(fd)` 關閉；以 `transferred` 旗標 + `try/finally` 避免 double-close 與 handle leak。
5. 驗證與讀取都用**同一個 fd**：`os.fstat(fd)` 身份比對、`os.read(fd, ...)` 讀內容、`msvcrt.get_osfhandle(fd)` 取回 HANDLE 做 Win32 檢查。绝不「檢查一個 handle、讀另一個 path」。

##### B. Root directory handle 錨定 `[I]`

- 以 `CreateFileW(root, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ|WRITE|DELETE, OPEN_EXISTING)` 開啟根目錄 handle，並保持到讀取結束。
- 用 `GetFileInformationByHandle` 確認 `FILE_ATTRIBUTE_DIRECTORY`，取得 volume serial + file index 作為 root 身份，與索引時記錄比對。
- 用 `GetFinalPathNameByHandleW` 取得正規化根路徑；檔案 handle 的最終路徑必須在此根內（大小寫不敏感比較，含 `\\?\` 前綴正常化）。
- 根在讀取期間被重新命名時，handle 仍錨定同一目錄；若 root 身份不符 → 拒絕。

##### C. 中間目錄 Reparse Point `[I]`

`FILE_FLAG_OPEN_REPARSE_POINT` **只影響最終 component**，不是整條路徑的保護。設計：

- 從 root 開始逐層開啟每個中間目錄 handle，檢查 `FILE_ATTRIBUTE_REPARSE_POINT`；P0 採保守策略：**任何中間 reparse point 一律拒絕**。
- 最終檔案 handle 用 `GetFinalPathNameByHandleW` 解析整條路徑；若解析後超出 root → 拒絕。
- volume serial 必須與 root 相同（防止跨磁碟區 junction）。
- 大小寫、分隔符號、`\\?\` 前綴先正規化再比較；ADS（`:`）與 UNC 直接拒絕。

##### D. 降級 `[I]`

任何驗證失敗、Win32 API 不可用、身份不一致 → `403 FORBIDDEN_PATH` 或 `409 PATH_MISMATCH`；**不得 fallback 到一般 `open()`**；前端只能給 `image_id`。

##### E. 原型驗收設計（本輪只設計，不執行）`[I]`

| # | 案例 | 預期 |
|---|---|---|
| 1 | 正常檔案 | 200，身份比對通過 |
| 2 | root 外檔案 | 403 |
| 3 | 最終檔案是 junction/symlink | 403 |
| 4 | 中間目錄是 junction | 逐層檢查拒絕 403 |
| 5 | 檢查後中間目錄被替換 | handle final path 逃逸 → 403 |
| 6 | 檢查後最終檔案被替換 | fstat 不符 → 409，內容不回傳 |
| 7 | HANDLE ownership | open_osfhandle 成功後不 CloseHandle 原 handle；無 double-close |
| 8 | fd 關閉 | 所有早退路徑皆 os.close；無 handle leak |
| 9 | 大檔案 | 串流讀取，記憶體上限，讀後 fstat 不變 |
| 10 | 驗證失敗 | 不回傳任何檔案內容 |

**分類 `[F]/[I]/[U]`**：Win32 API 的 handle 語義屬 API 文件可確認 `[F]`；逐層驗證與身份比對是設計推論 `[I]`；在本機 Python/Windows 上的實際行為、O_APPEND 與 handle API 可用性全部 `[U]`，**尚未實機驗證，不得宣稱安全**。

---

#### 21.12.4 S5 — Metadata SQL 完整性（完整 schema）`[I]`

```sql
PRAGMA foreign_keys = ON;   -- 每條連線都要設，SQLite 不持久化此設定

CREATE TABLE IF NOT EXISTS metadata_sources (
  source   TEXT PRIMARY KEY CHECK (source <> ''),
  priority INTEGER NOT NULL CHECK (priority >= 0),
  note     TEXT
);

CREATE TABLE IF NOT EXISTS meta_field_values (
  value_id      TEXT PRIMARY KEY,
  image_id      TEXT NOT NULL,
  field_name    TEXT NOT NULL CHECK (field_name <> ''),
  source        TEXT NOT NULL REFERENCES metadata_sources(source)
                  ON UPDATE CASCADE ON DELETE RESTRICT,
  parser_version TEXT NOT NULL CHECK (parser_version <> ''),
  observed_at   INTEGER NOT NULL CHECK (observed_at > 0),
  presence      TEXT NOT NULL CHECK (presence IN
                  ('absent','present_empty','present_nonempty')),
  parseable     TEXT NOT NULL CHECK (parseable IN ('yes','no','error')),
  derived       INTEGER NOT NULL CHECK (derived IN (0,1)),
  restorable    INTEGER NOT NULL CHECK (restorable IN (0,1)),
  raw_json      TEXT NOT NULL,
  raw_sha256    TEXT NOT NULL CHECK (length(raw_sha256) = 64),
  UNIQUE (image_id, field_name, source, parser_version, raw_sha256),
  UNIQUE (value_id, image_id, field_name),
  FOREIGN KEY (image_id) REFERENCES images(image_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mfv_lookup
  ON meta_field_values(image_id, field_name, observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_mfv_source
  ON meta_field_values(source, parser_version);

CREATE TABLE IF NOT EXISTS meta_fields (
  image_id        TEXT NOT NULL,
  field_name      TEXT NOT NULL CHECK (field_name <> ''),
  active_value_id TEXT NOT NULL,
  pinned_value_id TEXT,
  updated_at      INTEGER NOT NULL CHECK (updated_at > 0),
  PRIMARY KEY (image_id, field_name),
  FOREIGN KEY (image_id) REFERENCES images(image_id) ON DELETE CASCADE,
  FOREIGN KEY (active_value_id, image_id, field_name)
    REFERENCES meta_field_values(value_id, image_id, field_name)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  FOREIGN KEY (pinned_value_id, image_id, field_name)
    REFERENCES meta_field_values(value_id, image_id, field_name)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CHECK (pinned_value_id IS NULL OR pinned_value_id <> '')
);

CREATE TRIGGER IF NOT EXISTS trg_meta_fields_active_present
BEFORE INSERT ON meta_fields
WHEN EXISTS (SELECT 1 FROM meta_field_values v
             WHERE v.value_id = NEW.active_value_id
               AND v.presence = 'absent')
BEGIN
  SELECT RAISE(ABORT, 'active value must not be absent');
END;

CREATE TRIGGER IF NOT EXISTS trg_meta_fields_active_present_upd
BEFORE UPDATE OF active_value_id ON meta_fields
WHEN EXISTS (SELECT 1 FROM meta_field_values v
             WHERE v.value_id = NEW.active_value_id
               AND v.presence = 'absent')
BEGIN
  SELECT RAISE(ABORT, 'active value must not be absent');
END;
```

**限制與替代 `[I]`**：SQLite 的 `CHECK` 不能跨資料表查詢，因此「active 不可為 absent」用 trigger 表達；「priority 優先順序」仍由程式在寫入 active 時決定，DB 只保证引用完整。複合 FK 靠 `UNIQUE(value_id, image_id, field_name)` 提供被參照鍵，這正是 R2 schema 缺少的。`ON DELETE CASCADE`（image 刪除時清Value）、`ON DELETE RESTRICT`（active/pinned 被引用時不可刪）避免懸空。

**Migration 順序 `[I]`**：① 建 `metadata_sources` 並註冊來源 → ② 建 `meta_field_values` → ③ 建 `meta_fields` + trigger → ④ 從舊 `gen_meta`／`ui.gallery` 轉入版本列（source 標 `legacy_localstorage`／`ui_snapshot`）→ ⑤ 計算並寫入 active → ⑥ `PRAGMA foreign_key_check` 驗證。既有表加 FK 在 SQLite 需「建新表 → 複製 → 換名」，不可直接 ALTER。

**錯誤資料處理 `[I]`**：`presence`／`parseable` 不在枚舉、無效 JSON、`raw_sha256` 長度不符 → 移到 `meta_field_values_invalid` 保留原文，不丟棄、不轉成空值。

---

#### 21.12.5 S6 — `fileTag` 與 `jobId` 分離 `[I]`

**實際證據 `[F]`**：`app.js:1101–1105` 把 `fileTag` 當 `jobId` 傳給 `Tags.recordGeneration()`；`tags.js:215–236` 用 `ui.tagStats.evt.<jobId>` 當 key，已存在就略過（`:230`）；`app.js:1099` 註解說「fileTag 是 UUID」但 `app.js:987–989` 有 fallback。

**決策**

- `genId`（`app.js:983`，`G<n>-<base36>`）＝**生成工作唯一識別**，對應 DB `generation_id`。
- `fileTag` ＝不透明檔名 token，只決定 `filename_prefix`；R2 的定義維持，但補上「它也暫時充當統計事件 key」。
- **P0 不改 `app.js`／`tags.js`／localStorage key**（AGENTS §8 禁止改.format）。現行 `ui.tagStats.evt.<fileTag>` 必須继续可讀、不遷移、不刪除。

**五項契約**

1. **新舊 jobId 相容**：DB 建 `generation_jobs(generation_id TEXT PK, file_tag TEXT NOT NULL, legacy_stats_key TEXT, legacy INTEGER, created_at)`；新记录 `jobId = genId` 存 `generation_id`，`file_tag` 另存；舊統計 key 保留原值於 `legacy_stats_key`。
2. **統計事件去重**：沿用 `tags.js` 的「key 已存在即略過」；若 future v2 payload 加入 `genId`，去重改看 `genId`（需使用者同意後才可改 `tags.js`，P0 不做）。fileTag 碰撞時可能漏計一筆統計，但**不影響歷史 DB 正確性**，並寫 `stats_key_collision` 警告。
3. **fileTag 碰撞**：fallback 風險由 `location_key + content_sha256` 在 DB 端處理；绝不把 fileTag 當 UNIQUE 或幂等鍵。
4. **多張輸出**：一個 `generation_jobs` 列對應多個 `images` 列（皆指同一 `generation_id`），共用同一 seed 與 `actual_generation`。
5. **歷史遷移**：唯讀舊 key → v1 事件沒有 `genId`，以 `generation_id = "legacy:" + file_tag` 建立列並標 `legacy=1`；不重寫、不刪除舊 key；日後有 v2 `genId` 再補映射。

**驗收案例 `[I]`**

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| `n=4` 生成 | ingest | 1 個 generation_jobs + 4 個 images | 4 個 job |
| `recordGeneration` 舊 key 已存在 | 再次呼叫 | 略過（現行行為） | 覆蓋舊統計 |
| fileTag fallback 碰撞 | 兩次生成 | DB 兩列不同 generation_id，警告 stats collision | 合併成一筆 |
| 遷移舊 evt key | 執行遷移 | legacy 映射建立，舊 key 原樣 | 改 key 格式或刪除 |
| 新 v2 payload 含 genId | 未來支援 | 以 genId 去重 | 與 fileTag 混淆 |

---

#### 21.12.6 P0 放行條件與未解決問題 `[I]`

| 項目 | 判定 |
|---|---|
| S1 真實輸出根 | **設計已封閉**，需使用者確認外部 ComfyUI 的授權候選；仍有 `[U]` 啟動情境 |
| S3 崩潰一致性 | **仍是 P0 blocker**：tail 修復、COMMIT 失敗即時 recovery、user_meta 事件三者需隔離 crash 測試 |
| S4 Windows handle | **仍是 P0 blocker**：handle 生命週期與逐層 reparse 驗證需原型實機驗證；未驗證前不得宣稱安全 |
| S5 SQL 完整性 | **設計已封閉**，可進入實作（仍需 migration 演練） |
| S6 fileTag/jobId | **設計已封閉**，P0 不改程式碼即可遵守 |

**明確放行條件**：S3 與 S4 的原型／crash 測試通過 + 使用者確認外部來源是否納入 P0 + ChatGPT 第四輪審查。**本輪完成不代表 P0 獲得授權。**

**尚未解決 `[U]`**：RDC Online（R2 起無法確認）、Win32 handle API 行為、O_APPEND 原子性、JSONL 修復再崩潰、Backup 併發、真實外部 ComfyUI .argv、大量圖片效能。

#### 21.12.7 本輪 Git、驗證與服務影響

- **Git `[F]`**：與 R2 相同；branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空、5 modified 與既有 untracked 原樣；唯一變更為本報告。未執行任何 Git 寫入；`git diff --check` 通過（僅既有 LF→CRLF 警告）。
- **驗證 `[F]`**：本輪僅唯讀程式碼／Git／CodeGraph 檢查與本報告更新；**未**建 DB、未掃圖片、未讀寫 localStorage、未呼叫 API、未生圖、未執行 Win32 原型或 crash 測試，原因為任務禁止且 P0 未放行。文件格式檢查於完成時執行。
- **服務影響 `[F]`**：無。ComfyUI／Simple UI／WD14 Worker 未啟動、停止或重啟；未讀寫任何使用者圖片或資料。

---

### 21.13 ChatGPT 獨立審查補正（R4）

> 本小節處理第四輪審查的 R1～R5。§1–§21.12 完整保留；衝突時以本小節為準。**本輪仍為唯讀設計補正，未實作、未建立 DB、未執行 Win32 原型、未放行 P0。**

#### 21.13.0 執行前狀態與事實核對

| 檢查項 | 結果 |
|---|---|
| `C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md` | 已重新完整讀取；上游 ComfyUI AGENTS.md 依規範忽略。 |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges，node:sqlite WAL；唯讀任務未 sync/index。 |
| Repository | `C:/ComfyUI/simple_ui`；branch `main`；HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`## main...origin/main`。 |
| Git | staged 空；modified 5 檔（`AGENTS.md`、`README.md`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`）；untracked 含本報告與既有 A/B／documentation 報告。與 R3 相同，但已重新確認。 |
| §21.12 | 已重新完整閱讀（1,921 行版本）。 |
| `server.py::start_comfy()` | 重新核對 `:1352–1354`，見 R1。 |
| 文件與程式差異 | `[F]` ① R3 §21.12.1 第 4 點「`--output-directory=X` 不會被重複附加」**錯誤**；② 報告 §9.2 的 `images.id` 與 §21.1 的 `images.image_id` 不一致，且報告沒有可執行的 canonical images schema。 |

**標記**：`[F]` = 程式碼／SQLite API 文件可確認；`[I]` = 設計推論；`[U]` = 未實機驗證或未執行原型。

---

#### 21.13.1 R1 — 修正 `--output-directory=PATH` 的實際行為

**原問題 `[F]`**：`server.py:1352–1354` 原文：

```python
args = list(COMFY_LAUNCH)
if OUTPUT_DIR and "--output-directory" not in args:
    args += ["--output-directory", OUTPUT_DIR]
```

`"--output-directory" not in args` 是**精確 token 比對**。若原始 argv 含單一 token `--output-directory=X`，則精確 token 不存在，只要 `OUTPUT_DIR` 有值，就會再附加一組 `--output-directory OUTPUT_DIR`。R3 §21.12.1 第 4 點與其四情境表第二列寫「不會重複附加」，與程式不符，**在此修正**。

**補正契約 `[I]`**

1. **以最終 argv 為唯一依據**：在 `Popen(args, ...)` 前保存 `launch_argv_effective = args.copy()`；解析器只吃這份，不吃 `COMFY_LAUNCH_CMD` 原始字串或環境變數。
2. **同時解析兩種形式**：
   - token 精等於 `--output-directory` → 取下一個 token 作為值；
   - token 以 `--output-directory=` 開頭 → 取 `=` 後字串作為值。
3. **保留順序、列出所有值**：解析器回傳 `[{index, form, value}]`，不論重複與否都完整保留，寫入 `launch_output_dir_candidates`（本機，不回前端）。
4. **衝突判定**：若不同 `value` 出現兩次以上 → `argv_conflict=1`，**全部候選都只是候選**，必須使用者明確選一個並確認；不得因「最後一個」就直接當成已確認 root。若所有值相同 → 可視為單一候選，但仍受啟動來源規則約束。
5. **最終 argv ≠ 使用者原始設定**：必須在文件中明確區分 `COMFY_LAUNCH_CMD`（使用者設定）與 `launch_argv_effective`（程式可能已附加第二組 flag）。R3 .flowchart 的 `G{OUTPUT_DIR 且無精確 flag?}` 描述的是程式的精確比對，不是「有沒有任何 output-directory 設定」。
6. **失敗／逾時／外部既有程序／無法確認**：維持 `root_id=NULL`、`ingest_status=pending_root`；snapshot 原文保留；不猜路徑、不阻擋已完成的生成結果。

**四情境修正表 `[I]`**

| 情境 | 最終 argv | 預期 | 不可發生 |
|---|---|---|---|
| 原始含 `--output-directory X`，OUTPUT_DIR 有值 | 兩組：X 與 OUTPUT_DIR | 兩候選 → `argv_conflict`，使用者確認 | 自動選 X 或 OUTPUT_DIR |
| 原始含 `--output-directory=X`，OUTPUT_DIR 有值 | `--output-directory=X` + `--output-directory OUTPUT_DIR`（程式會附加） | 同上，兩候選 | 宣稱「不會附加」 |
| 原始無 flag，OUTPUT_DIR 有值 | 一組 OUTPUT_DIR | 候選；成功 Popen 後可自動確認 | 用環境變數字串替代 |
| 已連線的外部 ComfyUI | 無 Popen | `external_existing`，使用者確認 | 假設目前 OUTPUT_DIR 即現行 root |

**時序圖 `[I]`**

```mermaid
sequenceDiagram
  participant C as 用戶端
  participant S as server.py
  participant P as subprocess.Popen
  participant D as SQLite

  C->>S: POST /start-comfy
  S->>S: args = COMFY_LAUNCH 複本
  S->>S: 若 OUTPUT_DIR 且精確 token 不存在則附加
  S->>P: Popen(args)
  S->>D: 存 launch_argv_effective 與所有候選值
  P-->>S: 啟動結果
  alt 成功且唯一候選
    S->>D: 候選 root 可自動確認
  else 多候選或外部或失敗
    S->>D: argv_conflict 或 pending_root
  end
  S-->>C: 結果（不影響 ingest 顯示）
```

---

#### 21.13.2 R2 — seq allocator 的 crash recovery

**問題 `[I]`**：JSONL 已有完整事件與 seq，但 DB COMMIT 前崩潰 → 交易 rollback → DB allocator 較小；若直接續用會重用已在 journal 的 seq。

**補正契約 `[I]`**

1. **取 journal 最大有效 seq**：recovery 掃描每行，只有「完整換行 + JSON 可解析 + `crc32` 正確 + `event_id` 為合法 uuid」才算有效；取最大 `seq` 為 `journal_max_valid_seq`。同時記錄 `journal_max_seen_seq`（含損壞行）供診斷。
2. **保留原始 seq**：replay 直接使用事件的原 `seq`，**不重新編號**；`applied_events(event_id)` 去重。
3. **同一交易推進 allocator**：replay 的最後一個 SQLite 交易內執行：

```sql
UPDATE event_seq SET last_seq = MAX(last_seq, :journal_max_valid_seq) WHERE singleton = 1;
```

   並在同一交易寫入 replay 結果與 `recovery_state=done`。Promote 與 replay 不可拆成兩個交易。
4. **避免重用 seq**：新事件配置一律 `SELECT last_seq + 1 FROM event_seq`，且 `WRITE_LOCK` 序列化；恢復完成前禁止寫入。
5. **異常處理**：

| 異常 | 處理 |
|---|---|
| seq gap | 允許（可能是 crashed transaction），不補號；記錄 `seq_gap` |
| 相同 seq + 相同 event_id + 相同內容 | 視為同一事件，`applied_events` 跳過 |
| 相同 seq + 不同 event_id | 後者視為衝突，移到 `journal_anomalies`，不套用；設 `journal_conflict=1` |
| 不同 seq + 相同 event_id | 視為 retry；只套用一次，allocator 推进到較大 seq |
| CRC 錯誤或半行 | 隔離，不計入 `journal_max_valid_seq` |

6. **recovery 再崩潰**：每一步都在交易內；`applied_events` 唯一鍵 + `event_seq` 單調 + quarantine 幂等，重跑結果相同。
7. **COMMIT 結果不明**：**不得假設 rollback 成功**。先查 DB `events` 是否已有該 `event_id`；有 → 視為已提交，跳過 replay；無 → 依 journal 補寫。若 DB 處於 `NEEDS_RECOVERY` 或 `integrity_check` 失敗 → 禁止所有寫入並執行完整 recovery。

**crash-point 驗收案例 `[I]`**

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| DB seq=10，journal 有 seq=11 完整事件，COMMIT 前 crash | 重啟 recovery | 重播 11 並把 allocator 設為 11 | 新事件再用 11 |
| 同上有 seq gap 12 缺失、13 存在 | recovery | 允许 gap，allocator=13 | 補號或拒絕啟動 |
| journal 兩行同 seq 不同 event_id | recovery | 後者隔離 + `journal_conflict` | 兩筆都套用 |
| 同 event_id 不同 seq | recovery | 只套用一次，allocator 取大值 | 重複建立紀錄 |
| recovery 中途再 crash | 再 recovery | 幂等完成 | allocator 倒退 |
| COMMIT 回傳失敗但實際已提交 | recovery | 查 event_id 判斷已提交，不重複 | 假設 rollback 並重播 |

**不可保證 `[U]`**：CRC 損毀事件、未進任何 journal 的 fs 變更、極端硬體掉電下的 fsync 語意。不得宣稱零遺失。

---

#### 21.13.3 R3 — `user_meta` 唯一真相來源

**問題 `[I]`**：R3 同時說「JSONL 是事件真相」與「replay 後與 `user_meta.json` 比 `updated_at` 取新」，形成兩個真相來源。

**唯一模型 `[I]`：JSONL 事件日誌是唯一真相；SQLite 是投影；`user_meta.json` 只是 backup snapshot。**

| 層 | 角色 | 可否覆寫其他層 |
|---|---|---|
| JSONL `user_meta` 事件 | **唯一權威事件來源** | 是 |
| SQLite `user_meta` 表 | journal 的投影（供查詢） | 否，只能由 replay／已提交事件更新 |
| `user_meta.json` | backup snapshot + 舊版遷移輸入 | **否**，不得因 `updated_at` 較新就覆寫已重播事件 |
| Backup DB + manifest | 一致性快照，搭配 journal watermark | 否 |

**契約**

1. 每個 mutation 寫一個 `user_meta` 事件：`{v:2, image_id, changes, expected_version, client_mutation_id, updated_at}`；多欄位在同一事件內原子套用。
2. `user_meta.version` 整數；`expected_version` 不符 → `409 STALE_VERSION`，用戶端重讀後重試。
3. `client_mutation_id` 搭配 `applied_mutations` 唯一鍵去重；「更新成功但回應遺失」時重試同 id → 回既有結果，不重複套用。
4. **replay 不得用 sidecar 覆寫 journal**：`user_meta.json` 只在「該 image 沒有任何 user_meta 事件」時，透過明確的 `user_meta_migrate` 事件寫入 journal 後才生效。遷移事件帶 `provenance: legacy_sidecar`，只執行一次。
5. Backup manifest 必須同一讀快照取得 `journal_seq` 與 `user_meta_snapshot_seq`（R3 已定義），兩者一起寫入；restore 時先用 backup DB，再 replay journal 中 `seq > manifest.journal_seq` 的事件；**不比較 sidecar 的 `updated_at`**。
6. 舊版未進 journal 的 sidecar：一次性 migrate event；若同時有 journal 事件，捨棄 sidecar，記錄 `sidecar_ignored`。

**時序圖 `[I]`**

```mermaid
sequenceDiagram
  participant C as 用戶端
  participant S as server.py
  participant J as JSONL journal
  participant D as SQLite 投影
  participant B as user_meta.json backup

  C->>S: POST user-meta expected_version + client_mutation_id
  S->>D: 檢查 version 與 mutation 去重
  alt 版本不符
    S-->>C: 409 STALE_VERSION
  else 可接受
    S->>J: append user_meta 事件 + fsync
    S->>D: 同交易更新投影
    S-->>C: 200 version+1
    S->>B: 背景快照（非真相）
  end
```

---

#### 21.13.4 R4 — handle-relative traversal 與 reparse point

**問題 `[I]`**：R3 的「先檢查父目錄，再用完整路徑開啟子項」仍有 TOCTOU；兩者不是同一檔案物件。

**A. 兩種方式差異 `[I]`**

- 「檢查父 → 用完整路徑 opening」：父路徑字串在檢查後可被換成 junction，子項跟著落到 root 外；**不可宣稱安全**。
- 「handle-relative」：每次以已持有的 parent directory HANDLE 為基準開啟下一層，不能只靠路徑字串。

**B. Windows／Python 可行性 `[F]/[U]`**

- `[F]` `CreateFileW()` **沒有 `RootDirectory` 參數**；R3 不可暗示它有。
- `[F]` handle-relative 開啟需 `NtCreateFile`／`ZwCreateFile`（ntdll Native API）搭配 `OBJECT_ATTRIBUTES.RootDirectory`。這不是 Win32 SDK 的穩定公開 API，透過 `ctypes` 需自訂 `UNICODE_STRING`／`IO_STATUS_BLOCK` 結構，呼叫契約與 maintenance risk 高 `[I]`。
- `[F]` Python `os.open(..., dir_fd=...)` 的 `dir_fd` **在 Windows 不可用**（Unix-only）。因此標準庫無法提供此能力。
- `[U]` 本輪未執行原型，不能宣稱 `ctypes + NtCreateFile` 在本機 Python/Windows 组合上可用。

**C. 設計與 P0 降級 `[I]`**

1. 若無法建立可證明的 handle-relative traversal → **S4 判定尚不可實作**，P0 不得讀取 `user_added` 外部來源（一律 `403 ROOT_UNVERIFIED`）。
2. P0 降級僅限：`ui_output` root + 索引時已用 handle 逐層驗證且無任何 reparse point；讀取時仍用 R3 的 root handle 錨定 + 最終 fd 身份比對。這是**風險降低，不是證明安全**，需原型驗證。
3. **不得** fallback 到一般 `open(path)`；前端只給 `image_id`。

**D. HANDLE 生命週期 `[I]`**

- root handle → 各層 directory handle → 最終 file handle，由上而下持有；关闭順序相反（final → 中間 → root）。
- `msvcrt.open_osfhandle()` 成功後 ownership 移交 CRT；只 `os.close(fd)`，不再 `CloseHandle` 原 handle；失敗時才 `CloseHandle`。
- `transferred` 旗標 + `try/finally` 包住所有早退路徑；驗證與讀取都用同一最終 fd；`msvcrt.get_osfhandle(fd)` 取回 HANDLE 做 Win32 查詢。
- 每層開啟後檢查 `FILE_ATTRIBUTE_REPARSE_POINT`；P0 任何中間 reparse point 一律拒絕。最終檔案也必須以不跟隨 reparse point 的方式開啟並檢查；symlink／junction／其他 reparse point 一律拒絕。volume serial 必須與 root 相同。

**E. 擴充原型驗收案例（本輪只設計，未執行）`[I]`**

| # | 案例 | 預期 |
|---|---|---|
| 1 | 中間目錄在檢查後被換成 junction | 拒絕，不回內容 |
| 2 | root 目錄本身被替換 | root handle 身份不符 → 拒絕 |
| 3 | 最終檔案是 reparse point | 拒絕 |
| 4 | handle-relative 開啟成功 | 每層皆相對 parent handle |
| 5 | 讀取期間最終檔案被替換 | fd 身份再驗失敗 → 拋棄 |
| 6 | volume identity 不符 | 拒絕 |
| 7 | ownership 轉移 | 無 double-close |
| 8 | handle leak | 所有路徑皆關閉 fd，無洩漏 |
| 9 | 大檔案 | 串流讀取且有上限 |
| 10 | 驗證失敗 | 不回傳任何內容 |

**判定 `[I]/[U]`**：S4 **仍是 P0 blocker**；本輪未執行原型，不得標為通過。

---

#### 21.13.5 R5 — metadata SQL 約束補足

**事實差異 `[F]`**：報告 §9.2 的 `images` 表主鍵寫成 `id`（第 303 行），§21.1 與 R3 SQL 用 `image_id`；報告內沒有可執行的 canonical `images` schema。以下以 **`image_id` 為唯一正確主鍵**，§9.2 的 `id` 視為歷史描述、R4 覆蓋。

**完整可解析 SQL `[I]`**（前置：sqlite3；`PRAGMA foreign_keys=ON` 每條連線都要設，SQLite 不持久化）

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS images (
  image_id      TEXT PRIMARY KEY,
  root_id       TEXT NOT NULL,
  location_key  TEXT NOT NULL UNIQUE,
  file_size     INTEGER NOT NULL CHECK (file_size >= 0),
  mtime_ns      INTEGER NOT NULL CHECK (mtime_ns >= 0),
  status        TEXT NOT NULL CHECK (status IN
                 ('ok','missing','offline','duplicate','conflict'))
);

CREATE TABLE IF NOT EXISTS metadata_sources (
  source   TEXT PRIMARY KEY CHECK (source <> ''),
  priority INTEGER NOT NULL CHECK (priority >= 0),
  note     TEXT
);

CREATE TABLE IF NOT EXISTS meta_field_values (
  value_id      TEXT PRIMARY KEY,
  image_id      TEXT NOT NULL,
  field_name    TEXT NOT NULL CHECK (field_name <> ''),
  source        TEXT NOT NULL REFERENCES metadata_sources(source)
                  ON UPDATE CASCADE ON DELETE RESTRICT,
  parser_version TEXT NOT NULL CHECK (parser_version <> ''),
  observed_at   INTEGER NOT NULL CHECK (observed_at > 0),
  presence      TEXT NOT NULL CHECK (presence IN
                  ('absent','present_empty','present_nonempty')),
  parseable     TEXT NOT NULL CHECK (parseable IN ('yes','no','error')),
  derived       INTEGER NOT NULL CHECK (derived IN (0,1)),
  restorable    INTEGER NOT NULL CHECK (restorable IN (0,1)),
  raw_json      TEXT NOT NULL,
  raw_sha256    TEXT NOT NULL CHECK (length(raw_sha256) = 64),
  UNIQUE (image_id, field_name, source, parser_version, raw_sha256),
  UNIQUE (value_id, image_id, field_name),
  FOREIGN KEY (image_id) REFERENCES images(image_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mfv_lookup
  ON meta_field_values(image_id, field_name, observed_at DESC);

CREATE TABLE IF NOT EXISTS meta_fields (
  image_id        TEXT NOT NULL,
  field_name      TEXT NOT NULL CHECK (field_name <> ''),
  active_value_id TEXT NOT NULL,
  pinned_value_id TEXT,
  updated_at      INTEGER NOT NULL CHECK (updated_at > 0),
  PRIMARY KEY (image_id, field_name),
  FOREIGN KEY (image_id) REFERENCES images(image_id) ON DELETE CASCADE,
  FOREIGN KEY (active_value_id, image_id, field_name)
    REFERENCES meta_field_values(value_id, image_id, field_name)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  FOREIGN KEY (pinned_value_id, image_id, field_name)
    REFERENCES meta_field_values(value_id, image_id, field_name)
    ON UPDATE CASCADE ON DELETE RESTRICT,
  CHECK (pinned_value_id IS NULL OR pinned_value_id <> '')
);

CREATE TRIGGER IF NOT EXISTS trg_mf_active_not_absent_ins
BEFORE INSERT ON meta_fields
WHEN EXISTS (SELECT 1 FROM meta_field_values v
             WHERE v.value_id = NEW.active_value_id AND v.presence = 'absent')
BEGIN SELECT RAISE(ABORT, 'active value must not be absent'); END;

CREATE TRIGGER IF NOT EXISTS trg_mf_active_not_absent_upd
BEFORE UPDATE OF active_value_id ON meta_fields
WHEN EXISTS (SELECT 1 FROM meta_field_values v
             WHERE v.value_id = NEW.active_value_id AND v.presence = 'absent')
BEGIN SELECT RAISE(ABORT, 'active value must not be absent'); END;

CREATE TRIGGER IF NOT EXISTS trg_mf_pinned_not_absent_ins
BEFORE INSERT ON meta_fields
WHEN NEW.pinned_value_id IS NOT NULL AND
     EXISTS (SELECT 1 FROM meta_field_values v
             WHERE v.value_id = NEW.pinned_value_id AND v.presence = 'absent')
BEGIN SELECT RAISE(ABORT, 'pinned value must not be absent'); END;

CREATE TRIGGER IF NOT EXISTS trg_mf_pinned_not_absent_upd
BEFORE UPDATE OF pinned_value_id ON meta_fields
WHEN NEW.pinned_value_id IS NOT NULL AND
     EXISTS (SELECT 1 FROM meta_field_values v
             WHERE v.value_id = NEW.pinned_value_id AND v.presence = 'absent')
BEGIN SELECT RAISE(ABORT, 'pinned value must not be absent'); END;

CREATE TRIGGER IF NOT EXISTS trg_mfv_presence_no_unset
BEFORE UPDATE OF presence ON meta_field_values
WHEN NEW.presence = 'absent' AND
     (EXISTS (SELECT 1 FROM meta_fields f WHERE f.active_value_id = OLD.value_id)
      OR EXISTS (SELECT 1 FROM meta_fields f WHERE f.pinned_value_id = OLD.value_id))
BEGIN SELECT RAISE(ABORT, 'referenced value cannot become absent'); END;
```

**約束摘要 `[I]`**

| 要求 | 機制 |
|---|---|
| active/pinned 必屬同圖同欄位 | 複合 FK + `UNIQUE(value_id, image_id, field_name)` |
| 不可引用 absent | 4 個 trigger（active/pinned × insert/update） |
| 已引用值不可改成 absent | `trg_mfv_presence_no_unset` |
| pinned 是否可 absent | **不可**，與 active 一致 |
| 枚舉與長度 | CHECK |
| ON DELETE | image → CASCADE；被引用 value → RESTRICT；source → RESTRICT |

**Migration／驗證順序 `[I]`**：① 確認或建立 canonical `images(image_id)`（若舊表是 `id`，先建新表 + 映射複製 + 換名，所有 FK 改指 `image_id`）→ ② `metadata_sources` 註冊 → ③ `meta_field_values` → ④ `meta_fields` → ⑤ triggers → ⑥ 舊資料轉入（無效值進 `meta_field_values_invalid`）→ ⑦ `PRAGMA foreign_key_check` → ⑧ 計算 active/pinned。SQLite 無法直接 ALTER 加 FK，必須換表。`CHECK` 不能跨表，故用 trigger；這已明確揭露。

**解析器驗證 `[F]`**：本輪以 `sqlite3.complete_statement()` 對上述 SQL 做解析Check（不使用正式 DB、不執行 DDL）；結果於完成時記錄。

---

#### 21.13.6 P0 放行與未解決問題 `[I]`

| 項目 | 判定 |
|---|---|
| R1 S1 argv 解析 | 設計已修正，可實作；仍需使用者確認外部 ComfyUI |
| R2 S3 seq allocator | 設計已補足，但需 crash 隔離測試；**仍屬 S3 blocker 一部分** |
| R3 S3 user_meta 真相 | 設計已收斂為單一來源，可實作；需 replay 測試 |
| R4 S4 handle-relative | **尚不可實作**：Win32 無公開 handle-relative API、Python `dir_fd` 不可用；P0 需安全降級 |
| R5 S5 SQL | 設計已補足，可實作（需 migration 演練） |

**P0 仍被阻擋**，原因：S3 crash 測試未執行、S4 handle-relative 原型不可證明安全。本輪完成**不代表 P0 獲得授權**；最終放行由 ChatGPT 下一輪審查與使用者明確決策共同決定。

**尚未執行／未驗證 `[U]`**：Win32 `NtCreateFile` 原型、`os.open(dir_fd)` 在 Windows 的行動、O_APPEND 原子性、JSONL crash 回放、Backup 併發、真實外部 ComfyUI argv、RDC Online（R2 起）。

#### 21.13.7 本輪 Git、驗證與影響

- **Git `[F]`**：與 R3 相同；branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空、5 modified 與既有 untracked 原樣；唯一變更為本報告。未執行 Git 寫入；`git diff --check` 通過（僅既有 LF→CRLF 警告）。
- **驗證 `[F]`**：僅唯讀程式碼／CodeGraph／Git 檢查與本報告更新；**未**建立 DB、未寫 JSONL、未操作 user_meta.json、未讀寫 localStorage、未掃描圖片、未呼叫 API、未執行原型／生圖。Markdown 格式與 SQL parser 檢查於完成時執行。
- **正式服務與使用者資料 `[F]`**：無影響。ComfyUI／Simple UI／WD14 Worker 未啟動、停止或重啟；未讀寫任何使用者圖片、輸出資料或個人資料。

---

### 21.14 ChatGPT 獨立審查補正（R5）

> 本小節處理第五輪審查的 R1～R4。§1–§21.13 完整保留；衝突時以本小節為準。**本輪仍為唯讀設計補正，未建立 DB、未寫 JSONL、未執行原型、未放行 P0。**

#### 21.14.0 執行前狀態與事實核對

| 檢查項 | 結果 |
|---|---|
| AGENTS | `C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md` 已重新讀取；上游 ComfyUI AGENTS.md 依規範忽略。 |
| 多行程警告 `[F]` | `C:\ComfyUI\AGENTS.md:227–248` 明確記載：`server.py` 用 `allow_reuse_address = True`，Windows 上可有多個 server.py 同時綁 7860，實測曾同時 8 個存活，請求隨機分配。因此**不能假設只有一個 writer 行程**。 |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges，node:sqlite WAL；唯讀任務未 sync/index。 |
| Repository | `C:/ComfyUI/simple_ui`；branch `main`；HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`## main...origin/main`。 |
| Git | staged 空；modified 5 檔（`AGENTS.md`、`README.md`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`）；untracked 含本報告與既有 A/B／documentation 報告。與 R4 相同但已重新確認。 |
| §21.13 | 已重新完整閱讀（2,273 行版本）。 |
| `start_comfy()` `[F]` | `:1341`/`:1350` 兩次 `comfy_up()` 早退；`:1376–1379` `Popen`；`:1390–1396` 輪詢 `comfy_up()`，成功才回 `True`，否則 `START_TIMEOUT`。R4 部分文字把 Popen 成功與 root 確認連在一起，需修正。 |

**標記**：`[F]` 程式碼／AGENTS／API 文件可確認；`[I]` 設計推論；`[U]` 未實機驗證或未執行原型。

---

#### 21.14.1 R1 — S3 跨行程 recovery gate

**問題 `[I]`**：R4 的 `WRITE_LOCK`（`threading.Lock`）只保護單一行程；`NEEDS_RECOVERY` 若只存在記憶體，另一個 server.py 仍可配置 seq 與 append JSONL。專案 AGENTS 已記錄多行程同時運作的真實風險 `[F]`。

**四種鎖的區分 `[I]`**

| 機制 | 範圍 | 能解決 | 不能解決 |
|---|---|---|---|
| Python `threading.Lock` | 單一行程內執行緒 | 同行程併發 | 跨 server.py |
| SQLite `BEGIN IMMEDIATE` | 跨行程的 DB 寫入 | DB 交易序列化 | JSONL append、recovery 狀態 |
| 跨行程 recovery gate | 所有 server.py（持久） | 阻止 COMMIT 失敗後繼續分配 seq | 本身不序列化 JSONL 寫 syscall |
| JSONL append 序列化 | 所有行程 | 避免半行／黏接 | 不保證 DB commit 成功 |

**推薦設計 `[I]`：SQLite 持久 gate + Windows named mutex 雙層**

1. **持久 gate 表**（在同一 DB）：

```sql
CREATE TABLE IF NOT EXISTS writer_gate (
  singleton       INTEGER PRIMARY KEY CHECK (singleton = 1),
  state           TEXT NOT NULL CHECK (state IN ('idle','active','recovery')),
  owner_instance  TEXT,
  owner_pid       INTEGER,
  lease_expires   INTEGER,
  heartbeat_at    INTEGER,
  last_seq        INTEGER NOT NULL DEFAULT 0
);
```

   `[F]` SQLite 的寫鎖跨行程；把 `state`、`owner`、`last_seq` 放在 DB，所有行程都讀同一份，**不可只用 process-local boolean**。
2. **Windows named mutex**：`Local\SidSimpleUI_HistoryWriter`，保護「JSONL append + fsync + DB transaction + gate release」整段 critical section。`[F]` Windows mutex 在 owning process 終止時會被 kernel 釋放並進入 abandoned/signaled 狀態，因此**不會永久卡死**；`WAIT_ABANDONED` 必須視為「前一個 owner 可能崩潰」，先走 recovery。
3. **取得／持有／釋放**：
   - `WaitForSingleObject(mutex)` → 若 `WAIT_ABANDONED` → 標 `needs_recovery`。
   - `BEGIN IMMEDIATE`，條件式更新 gate：`WHERE singleton=1 AND (state='idle' OR lease_expires < now)`；`changes()==1` 才取得。`owner_instance` 用 uuid，`owner_pid` 僅供診斷（PID 可重用，不作身份依據）。
   - 心跳更新 `heartbeat_at` / `lease_expires`；lease 過期才可被接管。
   - 同一交易內釋放 gate（`state='idle'`, owner=NULL）並 COMMIT；`finally` -release mutex。
4. **COMMIT 失敗後其他行程如何得知**：失敗行程 best-effort 寫 `state='recovery'`；若連寫入都失敗，其他行程在每次取得 gate 前比較 `journal_max_valid_seq > writer_gate.last_seq` → 判定有未投影事件，先 recovery。**不依賴失敗行程的記憶體旗標**。
5. **阻止繼續分配 seq/append**：gate 非 `idle` 或 `needs_recovery` 時，所有 `/api/history/*` 寫入回 `503 DB_RECOVERY`；不配置 seq、不 append。
6. **stale lock**：lease 過期 + mutex abandoned → 另一行程可接管，但接管前必須完成 recovery；不直接沿用前 owner 的工作。
7. **兩個行程同時 recovery**：named mutex 串行化 + gate 條件更新，只有一個取得；另一個等待或回 503，不可平行回放。
8. **recovery 到一半某行程退出**：DB 交易 rollback 使 gate 回到先前狀態或保留 `state='recovery'`；mutex 自動釋放；下一行程重跑 recovery，因 `applied_events`/`event_seq`/quarantine 幂等而安全。
9. **event_id 相同不同 seq**：只有 `payload_sha256` 完全相同才算 retry；不同則視為 `journal_conflict`，隔離，不套用。
10. **同 seq 不同 event_id**：穩定規則 — 以 `(seq, event_id)` 字典序最小者為 canonical，其餘移到 `journal_anomalies` 並設 `journal_conflict=1`；規則固定可重現，不依檔案順序或時間。
11. **DB event table 約束與對帳**：

```sql
CREATE TABLE IF NOT EXISTS events (
  seq            INTEGER PRIMARY KEY,
  event_id       TEXT NOT NULL UNIQUE,
  payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
  applied_at     INTEGER NOT NULL
);
```

    `seq` 主鍵保證 DB 內唯一；`event_id` 唯一保證幂等。Recovery 完成後對帳：journal 有效 event_id 集合應等於 DB `events` 集合（或記錄在 `applied_events`），且 `MAX(seq)` 相等；寫入 `reconciliation-<ts>.json`。

**流程圖 `[I]`**

```mermaid
flowchart TD
  A[寫入請求] --> B[WaitForSingleObject named mutex]
  B -->|ABANDONED| C[標 needs_recovery]
  B -->|取得| D[BEGIN IMMEDIATE 讀 writer_gate]
  C --> D
  D --> E{state idle 且 lease 有效?}
  E -->|否| F[503 DB_RECOVERY 或接管 recovery]
  E -->|是| G{journal_max_valid_seq 大於 last_seq?}
  G -->|是| F
  G -->|否| H[配置 seq 並 append JSONL + fsync]
  H --> I[DB 交易寫入並釋放 gate]
  I --> J[COMMIT]
  J -->|失敗| K[標 state=recovery, 禁止寫入]
  J -->|成功| L[release mutex]
  F --> M[單一行程 recovery 後重試]
```

**驗收案例 `[I]`**

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| 行程 A COMMIT 失敗 | 行程 B 發 ingest | B 讀到 gate recovery → 503 | B 繼續分配 seq |
| 行程 A crash 持有 mutex | 行程 B 發 ingest | mutex abandoned → recovery → 接手 | 永久卡死 |
| 兩行程同時 recovery | 同時啟動 | 只有一個取得 gate，另一個等待/503 | 平行回放 |
| recovery 中行程退出 | 重啟另一行程 | 幂等完成對帳 | 重複套用 |
| 同 event_id 不同 payload | recovery | journal_conflict 隔離 | 當 retry 跳過 |
| 同 seq 不同 event_id | recovery | 字典序最小者為 canonical | 隨機挑選 |
| DB seq 唯一 | 重複 seq 寫入 | PK 約束拒絕 | 兩列同 seq |

---

#### 21.14.2 R2 — S3 `user_meta` 欄位級遷移

**問題 `[I]`**：R4 說「該 image 已有任何 user_meta 事件就忽略整份 sidecar」，會遺漏尚未進 journal 的其他欄位。

**補正契約 `[I]`**

1. **單位改為 `image_id + field_name`**：逐一欄位判斷，不再整份忽略。允許欄位白名單：`favorite`、`tags`、`note`、`source_label`、`hidden`、`overrides`。
2. 對每個 `(image_id, field_name)` _scan journal_：若已有該欄位的權威 `user_meta` 事件 → 略過 sidecar 該欄位；否則產生 `user_meta_migrate` 事件寫入 journal。
3. **穩定 idempotency key**：`migration_key = sha256("user_meta_migrate|" + image_id + "|" + batch_field_names + "|" + canonical_json(values))`；`applied_migrations(migration_key TEXT PK, applied_at)` 去重，重啟/restore 後重跑不重複。
4. **版本與順序**：無事件欄位初版 `version=0`，migration event 的 `expected_version=0`；若期間已有使用者 mutation（`version>=1`）→ 回 `409`，放棄該欄位遷移，journal 為準。Migration 與一般 mutation 共用 seq allocator 與 writer gate。
5. **同圖多欄位原子性**：一個 image 的所有待遷移欄位放在**同一個事件／同一個交易**，`migration_batch` 記錄 `pending/applied/quarantined`；任一欄位驗證失敗 → 整批 quarantined，不 partial import，不標完成。
6. **sidecar 異常**：JSON 格式錯誤 → 原始檔移到 `user_meta_invalid/<ts>.json` 保留，不刪除、不導出任何欄位；欄位缺失 → 跳過該欄位；未知欄位 → 隔離該欄位並記錄，不進 journal。
7. **backup/restore 幂等**：restore 後 `applied_migrations` 隨 DB 回來，且 journal event 帶 `migration_key`；重跑 migration 兩邊都比對，跳過；若 backup 較舊但 journal 較新 → journal 為準。

**完整驗收案例 `[I]`**

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| sidecar 有 favorite/note/tags，journal 只有 favorite | migration | 只 migrate note+tags；favorite 不變 | 整份忽略或覆寫 favorite |
| migration 執行兩次 | 重跑 | migration_key 去重，無新事件 | 重複事件 |
| 遷移中並發 mutation 使 version=1 | migration | 409，sidecar 該欄位放棄 | 覆蓋較新事件 |
| sidecar JSON 損壞 | migration | 隔離原文，0 欄位導入 | 刪除檔案或猜值 |
| sidecar 含未知欄位 | migration | 未知欄位隔離，其他照常 | 寫入未知欄位 |
| 多欄位其中一欄驗證失敗 | migration | 整批 quarantined | 部分匯入卻標完成 |
| backup 還原後重跑 | migration | 跳過已完成 migration | 重複建立事件 |
| restore 的 backup 較舊、journal 較新 | migration | journal 為準 | sidecar 覆寫 journal |

---

#### 21.14.3 R3 — S4 安全降級重新判定

**明確承認 `[I]`**

1. 先驗證目錄、再用完整路徑開啟子項 → **不安全**。
2. root handle 錨定 + 完整路徑開啟 + 最終 fd 身份比對 → **不足以證明中間路徑未被替換**；root handle 不代表子項相對它開啟。
3. 因此 **ui_output 不因來源身份而自動安全**。

**P0 功能降級 `[I]`**

| 能力 | P0 在原型通過前 |
|---|---|
| 歷史 metadata snapshot／生成參數保存 | 保留，正常寫入 |
| 歷史列表／分頁／日期排序／狀態 | 保留 |
| 顯示生成結果 | 保留：使用該次生成 `hist.outputs["7"].images` 已回傳的 `/comfy/view` URL（session 內結果），**不是**證明任意歷史圖可安全讀 |
| `GET /api/history/image/<id>`、縮圖、燈箱讀取已索引圖 | **停用**（回 `501 HISTORY_IMAGE_READ_DISABLED`） |
| 從歷史圖發起 WD14（P1） | 停用 |
| ComfyUI `/view` 作為安全依據 | 不接受，除非另證其路徑邊界與 symlink/junction 行為符合 `[U]` |
| fallback 到一般 `open(path)` | **禁止** |

- 生成結果顯示不受影響； histories 在原型前是「metadata 庫 + 結果 URL」而非完整圖片瀏覽器。
- 解除 blocker 條件：Windows handle-relative 原型驗收通過（每層相對 parent handle 開啟、逐層 reparse 檢查、最終 handle 與讀取同一物件、volume identity 比對、所有 fd 正確關閉、攻擊案例全部拒絕）。**本輪未執行，不宣稱安全**。

---

#### 21.14.4 R4 — S1 ComfyUI 啟動確認

**事實 `[F]`**：`start_comfy()` 在 `Popen()`（`:1376–1379`）後於 `:1390–1396` 輪詢 `comfy_up()`；只有 `comfy_up()` 為真才回 `True`（`:1391–1393`），否則回 `START_TIMEOUT`（`:1395–1396`）。Popen 成功 ≠ ComfyUI 啟動成功。

**四階段區分 `[I]`**

| 階段 | 證據 | 可否確認 root |
|---|---|---|
| Popen 建立子行程 | `Popen()` 未拋 `OSError` | 否 |
| ComfyUI 實際啟動 | 子行程仍存活且監聽 port | 否（外部程序可能搶先） |
| `comfy_up()` 確認服務可用 | `comfy_up()` 真 | 需再排除競態 |
| 此次啟動採用該 argv | `spawn_pid` 與監聽者一致且無外部競態證據 | **是，才可自動確認** |

**補正契約 `[I]`**

1. 只有同時滿足：`launch_source=self_spawned`、Popen 成功、`comfy_up()` 真、且可證明監聽者就是本次 spawned child → 候選 root 才可自動確認；記錄 `launch_verified=1`、`spawn_pid`。
2. `START_TIMEOUT`、Popen 後子行程立即退出、`START_FAILED`、`START_CONFIG_INVALID`/`START_NOT_CONFIGURED`、外部程序在等待期間搶先監聽 → 一律 `pending_root`，snapshot 保留，不擋生成。
3. 若無法在本機 Windows 上可靠比對「監聽 socket ↔ spawn_pid」→ 保守視為競態，`pending_root` `[U]`。
4. `OUTPUT_DIR` **不得**作為實際輸出根的 fallback；它只是候選來源之一。
5. 保留 `--output-directory PATH` 與 `--output-directory=PATH` 解析；不同候選仍需使用者確認。

**流程與競態圖 `[I]`**

```mermaid
sequenceDiagram
  participant S as server.py
  participant P as Popen child
  participant X as 外部 ComfyUI
  participant D as SQLite

  S->>D: 存 launch_argv_effective 與候選
  S->>P: Popen(args)
  P-->>S: 建立成功
  loop comfy_up 輪詢
    S->>P: 檢查 port
    X-->>S: 可能搶先監聽
  end
  alt comfy_up 真且可證明是本次 child
    S->>D: launch_verified=1, root 自動確認
  else TIMEOUT 或競態無法排除
    S->>D: pending_root, 保留 snapshot
  end
```

**驗收案例 `[I]`**

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| Popen 成功但 ComfyUI 未監聽 | 等待至 TIMEOUT | pending_root | 自動確認 |
| Popen 後子行程立即退出 | 檢查 | pending_root | 用 argv 猜 root |
| 外部程序在等待期搶先監聽 | 比對 spawn_pid 失敗 | pending_root | 自動確認外部 root |
| 唯一候選且可證明本次 child 監聽 | 檢查 | 自動確認 | 要求使用者多餘確認（可接受但非必要） |
| 兩個不同候選 | 檢查 | 使用者確認 | 選最後一個 |
| OUTPUT_DIR 有值但解析失敗 | ingest | pending_root，snapshot 保留 | 用 OUTPUT_DIR fallback |

---

#### 21.14.5 P0 放行與本輪狀態

**P0 仍被阻擋 `[I]`**：① S3 跨行程 gate 與 crash/併發測試未執行；② S4 handle-relative 原型未通過。R5 完成不代表 P0 授權，仍須 ChatGPT 獨立審查與使用者明確決策。

**尚未驗證 `[U]`**：Windows named mutex 的 `WAIT_ABANDONED` 行為、O_APPEND 跨行程原子性、spawn_pid↔監聽者比對可行性、handle-relative prototype、backup 併發。

**Git `[F]`**：與 R4 相同；branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空、5 modified 與既有 untracked 原樣；唯一變更為本報告。未執行 Git 寫入；`git diff --check` 通過（僅既有 LF→CRLF 警告）。

**驗證與影響 `[F]`**：本輪僅唯讀檢查與本報告更新；未建立 DB、未寫 JSONL、未操作 user_meta.json、未讀寫 localStorage、未掃描圖片、未呼叫正式 API、未執行原型／生圖。Markdown 格式於完成時檢查。ComfyUI／Simple UI／WD14 Worker 未啟動／停止／重啟；未影響正式服務與使用者資料。

---

### 21.15 ChatGPT 獨立審查補正（R6）

> 本小節處理第六輪審查的 R1（writer gate 交易邊界）與 R4（ComfyUI 啟動 process ownership），並回歸確認 R2／R3。§1–§21.14 完整保留；衝突時以本小節為準。**本輪仍為唯讀設計補正，未建立 DB、未寫 JSONL、未執行 mutex／原型、未放行 P0。**

#### 21.15.0 執行前狀態與新核對的程式事實

| 檢查項 | 結果 |
|---|---|
| AGENTS | 兩份 AGENTS 已讀；上游 ComfyUI AGENTS.md 依規範忽略。 |
| 多行程警告 `[F]` | `C:\ComfyUI\AGENTS.md:227–248`：`allow_reuse_address=True`，Windows 可有多個 server.py，實測 8 個存活但只列出 2 個 listener。 |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges，node:sqlite WAL；唯讀任務未 sync/index。 |
| Repository / Git | `C:/ComfyUI/simple_ui`；branch `main`；HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`## main...origin/main`；staged 空；5 modified 與既有 untracked 原樣。 |
| 報告 | §21.14 已重新閱讀（2,506 行版本）。 |

**新核對的 `server.py` 事實 `[F]`**

1. `_split_command()`（`:315–331`）用 `shlex.split(raw, posix=False)`，去掉成對引號；`COMFY_LAUNCH` 在 `:334–339` 初始化，錯誤存於 `_COMFY_LAUNCH_ERROR`。
2. `comfy_up()`（`:554–556`）只是 `port_open(COMFY_PORT, COMFY_HOST)`，**不能證明 listener 是本次啟動的子行程**。
3. `start_comfy()`：`:1341`/`:1350` 兩次 `comfy_up()` 早退；`_start_lock` 是 process-local `threading.Lock`；`:1352–1354` 複本 argv 並可能附加 flag；`:1376–1379` `subprocess.Popen(...)` **回傳值沒有保存**；`:1390–1396` 輪詢 `comfy_up()`，成功才回 `True`，逾時回 `START_TIMEOUT`。
4. `/start-comfy` 路由（`:1840–1855`）：`COMFY_EXTERNAL` 回 409；否則呼叫 `start_comfy()` 並回傳結果。

**R5 的錯誤 `[I]`**：把 `writer_gate.state='active'` 放在尚未 COMMIT 的事務中，其他行程看不到；若行程在 JSONL append 中途崩潰，SQLite rollback 讓 gate 回到 idle，而 JSONL 留下不完整尾行。`journal_max_valid_seq > writer_gate.last_seq` 無法發現不完整尾行。R6 以下重新定義。

---

#### 21.15.1 R1 — writer gate 狀態機與交易邊界

##### A. 可持久觀察的狀態機 `[I]`

| 狀態 | 何時寫入並 COMMIT | 其他行程何時可見 | crash 後 DB 實際留下 |
|---|---|---|---|
| `idle` | 初始／正常的 gate 釋放 T2 | 立即 | `idle` |
| `claiming→active` | **T1：在 JSONL append 之前**，條件更新 + COMMIT | 立即 | `active` + owner/fence/lease；下一步 recovery |
| `writing` | 與 `active` 合併；append 期間 gate 已持久為 `active` | 立即 | 同上 |
| `recovery` | T_rec：決定 recovery 時先 COMMIT | 立即 | `recovery`，所有寫入被拒 |
| `recovery done` | T_rec2：投影 + 推進 last_seq + gate 回 idle + 對帳紀錄，同一 COMMIT | 立即 | `idle` + 新 last_seq |
| `quarantine / conflict` | T_q：發現衝突時 COMMIT | 立即 | `conflict`，寫入永久拒絕直到人工處理 |

**關鍵**：`active` 必須在**獨立的 T1 交易**中 COMMIT 後才開始 append R5 把 active 留在同一個未提交交易中，不能稱為持久 gate。

##### B. 可恢復交易階段 `[I]`

1. 取得 named mutex（`（R1.C）`，`WAIT_ABANDONED` → 先 recovery）。
2. **T1 claim（COMMIT）**：`BEGIN IMMEDIATE`，條件式更新 `writer_gate`：`state='idle' OR lease_expires < now`；寫入 `owner_instance=uuid4`、`fence=fence+1`、`lease_expires`、`last_seq_snapshot`；COMMIT。失敗/未取得 → 回 503 或等待。
3. 再次比對 `journal_tail` 與 `last_seq_snapshot`；若發現不完整尾行或 seq 落差 → 轉 recovery，**不 append**。
4. **JSONL append（無 DB transaction 開啟）**：單次 `os.write()` 完整行 + `flush` + `fsync`；事件 payload 含 `fence` 與 `payload_sha256`。
5. **T2 projection（COMMIT）**：`BEGIN IMMEDIATE`，`WHERE fence = my_fence` 檢查；插入 `events`、更新 `event_seq.last_seq`、gate 回 `idle`、寫 `applied_at`；COMMIT。`changes()==0`（fence 已變）→ rollback 並放棄本次寫入。
6. 釋放 mutex（`finally`）。

**固定鎖順序 `[I]`**：`named mutex → SQLite T1 → (release DB) → JSONL append/fsync → SQLite T2 → (release DB) → release mutex`。**SQLite write transaction 不跨越 JSONL append**；append 期間的跨行程序列化由 named mutex 提供。不允許反向順序（先 DB 再 mutex），讀取用 WAL 不取寫鎖，因此 deadlock 風險低；mutex 逾時時拒絕寫入而非無 mutex append。

**禁止狀態證明 `[I]`**

| 不允許 | 防線 |
|---|---|
| JSONL 有效但 DB 永久漏投影 | gate 仍 `active` → 下一行程 recovery 投影 |
| 不完整尾行被當正常 journal | recovery 先掃描尾行，隔離+截斷後才投影 |
| gate 已解除但 event 未持久化 | gate 釋放與 projection 在**同一 T2 COMMIT** |
| DB 已投影卻重複套用 | `events.seq` PK + `event_id` UNIQUE + `applied_events` |
| 兩行程同時取得 ownership | mutex + T1 條件更新 + fence |

**process crash 時序表 `[I]`**

| Crash 點 | DB 狀態 | JSONL 狀態 | 下一行程 |
|---|---|---|---|
| T1 前 | idle | 無 | 直接重試 |
| T1 後、append 前 | active（持久） | 無 | lease 過期 → recovery → idle |
| append 一半 | active | 不完整尾行 | 隔離+截斷 → recovery |
| append+fsync 後、T2 前 | active | 完整事件 | recovery 投影後 idle |
| T2 COMMIT 中 | active 或 idle（取決於 COMMIT） | 完整事件 | 查 event_id 判斷；必要時投影 |
| T2 後、release mutex 前 | idle | 完整事件 | mutex 自動釋放；applied_events 跳過 |

##### C. Windows named mutex 範圍 `[I]/[U]`

- `[F]` `Local\SidSimpleUI_HistoryWriter` 只涵蓋**同一 Windows session**（本機登入工作階段）。不同 session（例如服務帳號、不同使用者登入）**不會共用**。
- `[I]` 跨 session 的正確性由 **SQLite 持久 gate（磁碟上的 DB）** 負責，與 session 無關；mutex 只是同 session 內降低競爭的優化。
- `[I]` 若需要跨 session mutex，可改 `Global\SidSimpleUI_HistoryWriter`，但建立需要 `SeCreateGlobalPrivilege`，受限帳號可能失敗；失敗時降級為「SQLite gate-only」序列化（較慢但正確）。`[U]` 需實機驗證。
- `[F]` owner process 崩潰或 owner thread 終止時，Windows kernel 釋放 mutex，等待者收到 `WAIT_ABANDONED`；一律視為「可能崩潰」→ 先 recovery，不直接接手舊工作。

##### D. Lease 與 fencing `[I]`

- `owner_instance = uuid4()` 每次嘗試均新產生；`owner_pid` 僅診斷（PID 可重用，不作身份）。
- `fence` 為單調整數，每次成功 claim +1 並持久化。T2 必須 `WHERE fence = my_fence`；舊 owner 若因 lease 到期被新 owner 接手，`changes()==0` → rollback、丟棄本次事件、回 503，**不得 append 舊 seq**。
- JSONL 事件帶 `fence`；recovery 遇到 `fence < gate.fence` 的事件：若 `event_id` 已投影 → 跳過；未投影 → 標 `stale_owner_event` 隔離，不套用。
- lease 過期但原 owner 仍存活/暫停：它持有 mutex，其他行程等 mutex 逾時 → 將 gate 標 `recovery` 並拒絕寫入；原 owner 恢復後 T2 發現 fence 改變 → 放棄。**不依靠 PID 判斷**。

##### E. 雙向對帳與 recovery 觸發 `[I]`

| 情況 | 規則 |
|---|---|
| journal 有、DB 無 | 投影（保留原 seq） |
| DB 有、journal 無 | `db_orphan` 衝突，隔離並停止寫入（不靜默刪） |
| journal max seq < DB last_seq | 檢查 DB 事件是否皆能在 journal 找到；否 → `db_orphan` |
| 不完整尾行 | 隔離+截斷（見 F） |
| 重複 seq | `(seq, event_id)` 字典序最小者為 canonical；其餘 quarantine + `journal_conflict=1`，**寫入停止直到人工處理**，內容保留 |
| 同 event_id 不同 seq、payload 相同 | retry，只套用一次，allocator 取較大 seq |
| 同 event_id 不同 payload | `journal_conflict`，quarantine，停止寫入 |
| COMMIT 結果不明 | 以 `event_id` 查 DB；有 → 已提交；無 → 依 journal 投影 |
| recovery 中再 crash | 所有步驟交易日誌化；重跑幂等 |

**解除 recovery gate 的條件 `[I]`**：`journal/DB` event_id 集合一致、Max seq 一致、`applied_events` 無漏、`PRAGMA foreign_key_check` 通過、無未處理 conflict；寫入 `reconciliation-<ts>.json` 後才能回 `idle`。

##### F. JSONL 尾行 recovery `[I]`

- **完整有效行**：以 `\n` 結尾、JSON 可解析、schema 欄位齊全、`crc32` 相符、`event_id` 合法 uuid。
- **不完整尾行**：無 `\n` 結尾或位元組不足 → 先寫入 `quarantine/<ts>.tail.bin` 並 fsync，再 `ftruncate` 到最後有效換行，fsync；重跑幂等。
- **中間損壞行**：不可直接截斷（會丟後面有效事件）。做法：跳過並隔離該行，把其餘有效行寫入 temp 檔 + fsync + 原子 `os.replace()` + 目錄 fsync；崩潰发生前原檔不變，重跑安全。
- **schema 無效 JSON**：隔離該行、計數、繼續。
- **fsync 失敗**：事件不算持久；T2 不執行，gate 保持 `active`，下一行程 recovery。
- 不得假設不完整尾行可安全丟棄；所有隔離內容保留供診斷。

##### G. R2/R3 回歸確認 `[I]`

| 項目 | 狀態 |
|---|---|
| user_meta 遷移單位 `image_id + field_name` | 保持（§21.14.2） |
| 部分欄位有 journal 時其餘仍可遷移 | 保持 |
| `migration_key` 穩定且幂等 | 保持 |
| 多欄位原子性 | 保持 |
| backup/restore 後可恢復 migration 狀態 | 保持 |
| 不覆蓋較新 user mutation | 保持（expected_version + 409） |
| handle-relative 原型前不讀任何未證明安全路徑 | 保持（§21.14.3） |
| ui_output 不自動安全 | 保持 |
| 不 fallback `open(path)` | 保持 |
| metadata/session URL 與讀圖邊界 | 保持 |
| `/view` 不作任意歷史讀圖安全證明 | 保持 |
| 歷史讀圖／縮圖／燈箱／WD14 停用 | 保持 |

---

#### 21.15.2 R4 — ComfyUI 啟動 process ownership

**六階段不得混為一談 `[I]`**

| 階段 | 證據 | 可否確認 root |
|---|---|---|
| ① Popen 建立成功 | `Popen()` 回傳 process object（目前程式**未保存**） | 否 |
| ② child 仍存活 | `proc.poll() is None` | 否 |
| ③ ComfyUI 開始監聽 | listener 出現 | 否（外部可搶先） |
| ④ `comfy_up()` 成功 | `port_open` 為真 | 否 |
| ⑤ listener ownership 已證明 | listener PID/command line 與 spawned child 相符 | 仍不足（見下） |
| ⑥ argv 對應輸出根已確認 | ⑤ + 候選唯一且(argv 可解析) | **是** |

**補正契約 `[I]`**

1. **保存 process object**：`proc = subprocess.Popen(...)`，記錄 `proc.pid`、`spawn_instance`、啟動時間；以 `proc.poll()` 檢查是否立即退出。目前 `:1376–1379` 無此保存，需未來修改 `server.py`（本輪不改）。
2. **listener ownership**：Windows 可查 port→PID（`Get-NetTCPConnection` / `GetExtendedTcpTable` / `netstat -ano`），再以 WMI 查該 PID 的 `CommandLine` 是否含預期 `main.py` 與輸出根旗標。但 `[F]` AGENTS 已記錄 listener 查詢不完整（8 個 server.py 只列 2 個），因此**單一 listener 比對不是完整證據**；若不能可靠證明 → ⑤ 不成立 → `pending_root` `[U]`。
3. **跨行程啟動協調**：`_start_lock` 是 process-local；需在 SQLite 建持久 `launch_gate`（`owner_instance`、`fence`、`lease`、`state=idle/starting/started/timeout`），在 Popen 前 claim，成功/逾時後釋放；其他 server.py 收到 `/start-comfy` 時回 `409 START_IN_PROGRESS` 或等待。啟動行程 crash → lease 過期 + fence++ 接手；接手前先 `comfy_up()`，若已連線但 ownership 無法證明 → `pending_root`，不得再 spawn。
4. **競態與失敗**：外部程序在等待期搶先監聽、child 立即退出、Popen 成功但服務未啟動、`START_TIMEOUT`、`START_FAILED` → 一律 `pending_root`，snapshot 保留，不擋生成結果。
5. 保留 `--output-directory PATH` 與 `--output-directory=PATH` 解析；不同候選仍需使用者確認；`OUTPUT_DIR` 不可當 fallback（`output_dir.txt` 的語意維持）。
6. `/start-comfy` 回應（`:1854–1855`）仍只表示「start_comfy 回傳 ok」，**不代表 root 已確認**，前端不得據此自動寫入 root_id。

**流程圖 `[I]`**

```mermaid
flowchart TD
  A[POST /start-comfy] --> B[SQLite launch_gate claim]
  B -->|他人持有| C[409 START_IN_PROGRESS]
  B -->|取得| D{comfy_up 已連線?}
  D -->|是| E[ownership 無法證明 → pending_root]
  D -->|否| F[保存 Popen process object]
  F --> G{proc 仍存活?}
  G -->|否| H[pending_root]
  G -->|是| I[輪詢 comfy_up 並查 listener PID]
  I --> J{listener ownership 可證明?}
  J -->|否| K[pending_root]
  J -->|是| L{候選唯一且 argv 可解析?}
  L -->|否| M[使用者確認]
  L -->|是| N[確認 root 並寫 launch_verified]
  E --> O[釋放 launch_gate]
  H --> O
  K --> O
  M --> O
  N --> O
```

**驗收案例 `[I]`**

| 前提 | 操作 | 預期 | 不可發生 |
|---|---|---|---|
| 兩個 server.py 同時收 /start-comfy | 併發 | 只有一個取得 launch_gate；另一個 409 | 各自 spawn ComfyUI |
| 啟動行程 crash | 重試 | lease 過期 + fence 接手 | 永久鎖死 |
| Popen 成功但 child 立即退出 | 檢查 poll | pending_root | 確認 root |
| 外部程序搶先監聽 | 比對 PID 失敗 | pending_root | 當成本次 child |
| listener 查詢不完整 | 比對不確定 | pending_root | 因查到一個就當完整證據 |
| 多候選不同值 | 檢查 | 使用者確認 | 自動選一個 |
| OUTPUT_DIR 有值但 argv 解析失敗 | ingest | pending_root | 用 OUTPUT_DIR fallback |

---

#### 21.15.3 P0 放行與本輪狀態

**P0 仍被阻擋 `[I]`**：① R1 的 writer gate 狀態機／fencing／雙向對帳尚未以 crash 與多行程測試驗證；② R4 的 listener ownership 證明與跨行程 launch gate 尚未原型驗證；③ S4 handle-relative 原型仍未通過。R6 完成**不代表 P0 授權**。

**尚未驗證 `[U]`**：`Local\` vs `Global\` mutex 的跨 session 行為、mutex abandoned、O_APPEND 跨行程原子性、`GetExtendedTcpTable`/WMI command line 比對可靠性、handle-relative prototype、backup 併發、RDC Online。

**Git `[F]`**：與 R5 相同；branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空、5 modified 與既有 untracked 原樣；唯一變更為本報告。未執行 Git 寫入；`git diff --check` 通過（僅既有 LF→CRLF 警告）。

**唯讀檢查與未執行項目 `[F]`**：本輪執行 AGENTS 讀取、`codegraph status`、Git 狀態、必要函式原始碼核對；**未**建立 DB、寫 JSONL、操作 mutex、修改 server.py、操作 user_meta.json、讀寫 localStorage、掃描圖片、呼叫正式 API、執行原型／生圖。Markdown 格式於完成時檢查。

**正式服務與使用者資料 `[F]`**：無影響。ComfyUI／Simple UI／WD14 Worker 未啟動／停止／重啟；未讀寫任何使用者圖片、輸出資料或個人資料。

---

### 21.16 ChatGPT 獨立審查補正（R7）

> 本小節處理第七輪審查：S3（跨 session writer serialization、fencing、JSONL 完整性、fail-closed 對帳）與 S1（跨行程 ComfyUI launch gate 與 Popen crash window），並回歸確認 R2／R3。§1–§21.15 完整保留；衝突時以本小節為準。**本輪仍為唯讀設計補正，未建立 DB、未寫 JSONL、未實作 mutex/broker、未放行 P0。**

#### 21.16.0 執行前狀態

| 檢查項 | 結果 |
|---|---|
| AGENTS | 兩份 AGENTS 已重新讀取；上游 ComfyUI AGENTS.md 依規範忽略。 |
| 多行程警告 `[F]` | `C:\ComfyUI\AGENTS.md:227–248`：`allow_reuse_address=True`，Windows 可有多個 server.py，實測 8 個存活但只列 2 個 listener。 |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges，node:sqlite WAL；唯讀任務未 sync/index。 |
| Repository / Git | `C:/ComfyUI/simple_ui`；branch `main`；HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`## main...origin/main`；staged 空；5 modified 與既有 untracked 原樣。 |
| 報告 | §21.15 已重新閱讀（2,710 行版本）。 |

**重核對的 `server.py` 事實 `[F]`**：`_split_command()`（`:315–331`）用 `shlex.split(posix=False)`；`COMFY_LAUNCH` 初始化於 `:334–339`；`comfy_up()`（`:554–556`）只是 `port_open()`；`start_comfy()` 的 `Popen()`（`:1376–1379`）未保存回傳值，`_start_lock` 為 process-local；`/start-comfy`（`:1840–1855`）僅回傳 `start_comfy()` 結果。

**標記**：`[F]` 程式碼／Windows API 文件可確認；`[I]` 設計推論；`[U]` 未實機驗證。

---

#### 21.16.1 R1 — S3 writer serialization 最終方案（fail-closed）

##### A. 方案選擇 `[I]`

**選 A：`Global\SidSimpleUI_HistoryWriter` 是所有 writer 的必要條件；建立失敗即拒絕寫入，不准 gate-only append。**

理由：

- 方案 B（其他跨 session OS-level append serialization）在沒有原型前無法證明 lease/舊 owner/process crash 安全 `[U]`。
- 方案 C（單一 writer broker）需要新行程與接手設計，且 broker crash 本身要解決，超出 P0 範圍 `[I]`。
- 單靠 SQLite lease + fence **不能**證明 append 安全：`WHERE fence=10` 只能阻止 DB commit，無法撤回已寫入的 JSONL byte；append 前讀一次 fence 仍有 race；事後 quarantine 只是補救，不是主要防線。

**mutex 使用契約 `[I]/[F]`**

| 情境 | 行為 |
|---|---|
| `Global\` 建立成功 | 正常使用 mutex + SQLite gate |
| 建立失敗（權限不足，如缺 `SeCreateGlobalPrivilege`）`[U]` | 回 `503 HISTORY_WRITER_UNAVAILABLE`；**不 append、不配置 seq**；狀態保持 `recovery/pending`，生成結果不受影響 |
| `WAIT_ABANDONED` | 視為前 owner 可能崩潰 → 先 recovery，完成後才可寫 |
| mutex timeout | **不無 mutex append**；只回 503；不修改 fence/gate（見 C） |
| owner thread 終止但 process 存活 | mutex 被 kernel 釋放；該 process 內**只有專用 writer thread** 可 append，該 thread 終止即標自身 `DB_RECOVERY`，其他 thread 不得接手 append |
| 同 session | `Global\` 亦涵盖（Windows 全局命名空間對所有 session 可見 `[F]`） |
| 跨 session | `Global\` 提供互斥；SQLite gate 為第二層持久狀態 |

##### B. 舊 owner 恢復時序（證明不會 stale append）`[I]`

| 步驟 | 狀態 | 防線 |
|---|---|---|
| 1. A 取得 Global mutex + fence=10 | gate `active`, owner=A, fence=10（T1 已 COMMIT） | — |
| 2. A 暫停/卡住 | A **仍持有 mutex** | B 無法取得 mutex |
| 3. lease 到期 | 僅診斷；**不自動改 fence** | 避免 B 在 A 持有 mutex 時改 gate |
| 4. B 想接手 | `WaitForSingleObject` 超時 → B 回 503，**不 append、不改 fence** | 無第二個 append writer |
| 5. B 進行 recovery | 只有當 A crash/mutex 被釋放後 B 才取得 mutex；此時 fence++→11 | A 已死，無法恢復 |
| 6. A 恢復 | 若 A 仍持有 mutex：重新驗證 fence 仍為 10 → 可完成；若 fence 已變（A 曾釋放 mutex 後暫停）→ T2 `changes()==0` → rollback，且 **append 前 re-check 已攔截** | 不可能以 fence 10 append |

**append 前 re-check `[I]`**：在 `os.write()` 之前，仍持有 mutex 的情況下讀 `writer_gate.fence` 與 `owner_instance`；任一不符即中止，**不寫任何 byte**。因為唯一能改 fence 的路徑也必須先持有同一 Global mutex，所以 re-check 與 append 之間沒有可接手的窗口。`[U]` 此推論依賴 Global mutex 在目標 Windows 版本上的正確 mutex 語意，需原型驗證。

##### C. mutex timeout 不得改 gate `[I]`

B 超時時只回 503 並記錄診斷；**不得**寫 `state='recovery'` 或 `fence++`。理由：該寫入未經 mutex serial，可能與 A 的 append 交錯。若 A 真的崩潰，kernel 會釋放 mutex，B 以正常路徑取得後再做 recovery。代價是 A 暫停時寫入阻塞（fail-closed），但生成結果與已完成的歷史不受影響。

##### D. JSONL append 完整性 `[I]`

1. **Partial write**：`os.write(fd, data)` 回傳 `< len(data)` 時，以 `offset += written` 迴圈續寫；**整個迴圈期間 mutex 不得釋放**、writer ownership 不得交接。
2. **寫入中 OSError**：立即中止，不執行 T2；gate 保持 `active`；不完整尾行交 recovery。
3. **fsync 失敗**：事件不算持久；不執行 T2；gate 保持 `active`。
4. **process crash 於部分 bytes 後**：留下不完整尾行；下一行程 recovery 隔離+截斷。
5. **T2 時機**：只有在「完整行 + `\n` + fsync 成功 + fence re-check 通過」後才執行；`T2 絕對不可在完整事件持久化前執行`。
6. **Append atomicity `[F]/[I]`**：**不假設** Windows `O_APPEND` 或單次 `os.write()` 提供跨行程完整行原子性；真正序列化者是 Global mutex。沒有 mutex（建立失敗或逾時）→ 拒絕寫入，無例外。

##### E. 修復/隔離失敗處理 `[I]`

| 失敗點 | 處理 | crash 後重跑 |
|---|---|---|
| 尾行不完整 | 先寫 `quarantine/<ts>.tail.bin` + fsync，再 `ftruncate` + fsync | 隔離檔存在即跳過重寫；截斷幂等 |
| quarantine 寫入/fsync 失敗 | **不放棄原始內容**；不截斷，設 `conflict`，停止寫入 | 重試隔離；原始 journal 保持不變 |
| truncate 失敗 | 保留原檔，設 `conflict` | 重跑，不遺失 |
| 中間損壞行 | 跳過並隔離；有效行寫 temp + fsync + `os.replace()` + 目錄 fsync | replace 前原檔不變；replace 後重跑看到乾淨 journal |
| temp journal 寫入失敗 | 丟 temp，原檔不動，`conflict` | 重跑 |
| `os.replace` 失敗 | 原檔不動，`conflict` | 重跑 |
| 目錄 fsync 失敗 | 視為未完成，重跑 | 不宣稱修復完成 |
| 完整 JSON 但 schema 無效 | 隔離該行、計數、繼續 | 幂等 |
| CRC 不符 | 隔離、不投影 | 幂等 |

**原則 `[I]`**：任何 destructive repair 前，原始損壞內容必須已可靠保存（隔離檔 + fsync），否則不修復、只 fail closed。

##### F. Journal/DB 雙向對帳（fail-closed）`[I]`

| 情況 | 分類 | 行為 |
|---|---|---|
| journal 有、DB 無 | 自動 | 投影，保留原 seq |
| DB 有、journal 無 | quarantine | `db_orphan`，停止寫入，保留兩邊 |
| journal 中間行 schema 無效但 DB 有對應 event | 自動（需比對 event_id） | 以 DB 為已投影證據，隔離該行但**不刪除 DB 事件**；若內容不一致 → 轉 conflict |
| 重複 seq | conflict | 字典序最小者 canonical，其餘隔離；停止寫入 |
| 同 event_id 不同 seq、payload 相同 | 自動 | retry，只套用一次，allocator 取大值 |
| 同 event_id 不同 payload | conflict | 隔離，停止寫入 |
| 同 seq 不同 event_id | conflict | 隔離非 canonical，停止寫入 |
| 修復後 event_id 集合仍不一致 | conflict | 不解除 gate，保留 `reconciliation` 報告 |
| quarantine 中有未解決的有效使用者事件 | conflict | 停止寫入，等待人工處理 |

**gate 解除條件 `[I]`**：event_id 集合一致、Max seq 一致、`applied_events` 無漏、`foreign_key_check` 通過、無 conflict、隔離區無未解決有效事件。**人工處理前**：生成與結果顯示照常；新的 metadata ingest／user_meta 寫入回 `503 DB_RECOVERY`，snapshot 排入 `ui.historyPending`。不可為讓 gate 回 idle 而犧牲事件。

**時序圖 `[I]`**

```mermaid
sequenceDiagram
  participant A as Owner A
  participant M as Global mutex
  participant J as JSONL
  participant D as SQLite
  participant B as Owner B

  A->>M: WaitForSingleObject 成功
  A->>D: T1 claim fence=10 COMMIT
  Note over A,B: A 暫停，仍持有 mutex
  B->>M: 超時 → 回 503，不改 fence
  A->>D: append 前 re-check fence
  A->>J: 迴圈寫入 + fsync
  A->>D: T2 fence=10 投影 + 釋放 gate
  A->>M: release
  alt A 崩潰
    M-->>B: WAIT_ABANDONED
    B->>D: recovery fence=11
  end
```

##### G. R2/R3 回歸確認 `[I]`

| 項目 | 狀態 |
|---|---|
| `image_id + field_name` 欄位級 migration | 保持（§21.14.2／§21.15.1.G） |
| 部分欄位 migration | 保持 |
| `migration_key` 幂等 | 保持 |
| 多欄位原子性 | 保持 |
| backup/restore 後恢復 migration | 保持 |
| 不覆蓋較新 user mutation | 保持 |
| handle-relative prototype 前不讀未證明安全路徑 | 保持（§21.14.3） |
| ui_output 不自動安全／不 fallback `open(path)` | 保持 |
| 歷史讀圖／縮圖／燈箱／WD14 停用 | 保持 |
| `/view` 不作任意歷史讀圖安全證明 | 保持 |

---

#### 21.16.2 R4 — S1 launch durable intent 與 Popen crash window

##### A. Durable spawn intent `[I]`

Popen 前必須在 SQLite 提交一筆 intent（新增 future table `launch_intents`，欄位）：

| 欄位 | 說明 |
|---|---|
| `launch_id` | uuid，唯一 |
| `owner_instance` | 啟動行程实例 uuid（非 PID） |
| `fence` | 單調，由 `launch_gate` 配置 |
| `spawn_state` | `intent` / `pid_saved` / `alive` / `listening` / `ownership_proven` / `verified` / `spawn_unknown` / `timeout` |
| `argv_sha256` | 最終 argv 的摘要；**不含憑證或原始敏感值** |
| `created_at` / `updated_at` | 時間 |
| `process_identity_recorded` | 0/1，PID 是否已保存 |

##### B. 狀態機與階段 `[I]`

| 階段 | 持久狀態 | 可否證明 |
|---|---|---|
| intent 已 COMMIT | `intent` | 只證明「打算 spawn」 |
| Popen 尚未呼叫 | `intent` | 否 |
| Popen 成功、PID 未保存 | `intent`（崩潰即無法事後得知） | 否 |
| PID 已保存 | `pid_saved` | child 身份已知 |
| child 仍存活 | `alive`（`proc.poll() is None`） | 否 |
| listener 出現 | `listening` | 否（外部可抢先） |
| listener ownership 證明 | `ownership_proven` | 需 PID/command line 比對可靠 `[U]` |
| argv root 確認 | `verified` | 需候選唯一且可解析 |

##### C. Popen crash window 時序表 `[I]`

| 崩潰點 | 遺留狀態 | 下一 launcher 行為 |
|---|---|---|
| intent 後、Popen 前 | `intent`, 無 PID | **無法證明未 spawn** → `spawn_unknown`，不自動再 Popen |
| Popen 後、保存 PID 前 | `intent`, 無 PID，可能已有 child | `spawn_unknown`，不自動再 Popen |
| PID 保存後、child 未監聽 | `pid_saved` | 查 process enumeration；仍找不到 → `pending_root` |
| child 已監聽但 parent crash | `pid_saved`/`listening` | 比對 listener PID；不可靠 → `pending_root` |
| child 立即退出 | `alive` 檢查失敗 | `pending_root` |
| 外部 ComfyUI 搶先 | listener PID 不符 | `pending_root` |
| listener 查詢不完整 `[F]`（AGENTS 已記錄） | 比對不確定 | `pending_root` |
| 舊 launcher 在 lease 接手後恢復 | fence 已變 | 舊 launcher 的 T2/狀態更新 `WHERE fence=old` 失敗 → 放棄副作用 |

**關鍵 fail-closed `[I]`**：`comfy_up()==false` **不能**證明前一次 intent 沒有建立仍在啟動中的 child；因此接手後若前次 intent 處於 `intent`/`pid_saved` 且結果不明 → `spawn_unknown`，**不自動再次 Popen**，等待可靠 process enumeration 或使用者明確確認。不得用「等幾秒再看 port」當完整 recovery 證明。

##### D. 跨行程／跨 session 啟動互斥 `[I]`

- `_start_lock` 僅 process-local `[F]`；需 SQLite `launch_gate`（owner_instance、fence、lease、state）＋ `Global\SidSimpleUI_HistoryLaunch` mutex（與 writer 不同的 mutex 名稱）。
- 同 session 多 server.py：mutex 串行；不同 session：`Global\` 涵盖。
- **mutex 建立失敗** → 拒絕自動啟動，回 `409 LAUNCH_MUTEX_UNAVAILABLE`；不降級為 DB-only spawn，因為 fence 無法撤回已發生的 Popen 副作用。
- 舊 launcher lease 到期後恢復：fence 檢查使其所有後續狀態寫入失敗，且新的 Popen 已被 mutex 阻擋。
- 啟動行程 crash：kernel 釋放 mutex → 新行程以 `WAIT_ABANDONED` 接手 → 依 C 表 fail-closed。
- `/start-comfy` 回應（`:1854–1855`）不代表 root 已確認；前端不得據此寫 root_id。
- 保留 `--output-directory PATH` 與 `--output-directory=PATH` 解析；不同候選仍需使用者確認；`OUTPUT_DIR` 不可當 fallback。

**狀態圖 `[I]`**

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> intent: claim launch_gate + commit intent
  intent --> pid_saved: Popen 成功並保存 PID
  intent --> spawn_unknown: launcher crash 或 lease 接手
  pid_saved --> alive: proc.poll 為 None
  pid_saved --> pending_root: child 退出或查不到
  alive --> listening: port 出現
  alive --> pending_root: TIMEOUT
  listening --> ownership_proven: PID 與 command line 比對
  listening --> pending_root: 比對不可靠
  ownership_proven --> verified: 候選唯一且 argv 可解析
  ownership_proven --> pending_root: 多候選待確認
  spawn_unknown --> pending_root: 使用者確認或可靠列舉
```

---

#### 21.16.3 P0 放行與本輪狀態

**P0 仍被阻擋 `[I]`**：① Global mutex 建立與 `WAIT_ABANDONED` 行為未原型驗證（R1 選 A，建立失敗即 fail-closed）；② JSONL crash／並行 append／對帳未測試；③ launch durable intent 與 listener ownership 未原型驗證；④ S4 handle-relative 原型未通過。R7 完成**不代表 P0 授權**。

**尚未驗證 `[U]`**：`Global\...` 在受限帳號的建立權限、mutex 跨 session 語意、partial write 與 fsync 行為、process enumeration 可靠性、handle-relative prototype、backup 併發、RDC Online。

**Git `[F]`**：與 R6 相同；branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空、5 modified 與既有 untracked 原樣；唯一變更為本報告。未執行 Git 寫入；`git diff --check` 通過（僅既有 LF→CRLF 警告）。

**唯讀檢查與未執行項目 `[F]`**：本輪執行 AGENTS 讀取、`codegraph status`、Git 狀態與必要函式原始碼核對；未建立 DB、未寫 JSONL、未操作 mutex、未修改程式碼／測試、未操作 user_meta.json、未讀寫 localStorage、未掃描圖片、未呼叫正式 API、未執行原型／生圖。Markdown 格式於完成時檢查。

**正式服務與使用者資料 `[F]`**：無影響。ComfyUI／Simple UI／WD14 Worker 未啟動／停止／重啟；未讀寫任何使用者圖片、輸出資料或個人資料。

---

### 21.17 ChatGPT 獨立審查補正（R8）

> 本小節處理第八輪審查的四項缺口：schema-invalid journal event 對帳、partial write 零進度、Global mutex 安全建立與 ownership、durable spawn intent 的 process identity／PID reuse。§1–§21.16 完整保留；衝突時以本小節為準。**本輪仍為唯讀設計補正，未建立 DB、未寫 JSONL、未建立 mutex、未放行 P0。**

#### 21.17.0 執行前狀態與實際證據

| 檢查項 | 結果 |
|---|---|
| AGENTS | 兩份 AGENTS 已重新讀取；上游 ComfyUI AGENTS.md 依規範忽略。 |
| 多行程警告 `[F]` | `C:\ComfyUI\AGENTS.md:227–248`：`allow_reuse_address=True`，Windows 可有多個 server.py，實測 8 個存活但只列 2 個 listener。 |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges，node:sqlite WAL；唯讀任務未 sync/index。 |
| Repository / Git | `C:/ComfyUI/simple_ui`；branch `main`；HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`；remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`；`## main...origin/main`；staged 空；5 modified 與既有 untracked 原樣。 |
| 報告 | §21.16 已重新閱讀（2,942 行版本）。 |

**重核對的 `server.py` 事實 `[F]`**：`_split_command()`（`:315–331`）用 `shlex.split(raw, posix=False)` 並去除成對引號；`COMFY_LAUNCH` 初始化於 `:334–339`（錯誤存 `_COMFY_LAUNCH_ERROR`）；`comfy_up()`（`:554–556`）只是 `port_open()`；`start_comfy()` 的 `Popen()`（`:1376–1379`）**未保存回傳值**，`_start_lock` 為 process-local；`/start-comfy`（`:1840–1855`）只回傳 `start_comfy()` 結果。目前程式**沒有**任何 journal／mutex／launch_gate／process identity 實作，以下皆為 future design `[I]`。

**標記**：`[F]` 程式碼／官方 Win32 API 契約可確認；`[I]` 設計推論；`[U]` 需原型或實測。

---

#### 21.17.1 R1 — schema-invalid journal event 對帳安全

##### A. 問題 `[I]`

R7 §21.16.1.F 以「event_id 相同」即可自動隔離 journal 行並保留 DB 事件，**不足**。event_id 相同不能證明 payload 相同；被竄改或替換的使用者事件可能被當成一致。

##### B. 可證明一致的證據要求 `[I]`

DB `events` 表必須保存可比對資料（future schema）：

| 欄位 | 用途 |
|---|---|
| `event_id` | 幂等鍵（必要但不充分） |
| `seq` | 順序與 allocator |
| `canonical_payload_sha256` | 對 DB 正規化 payload 計算的 hash |
| `canonical_payload_json` | 正規化 payload 原文（可重建 journal 行比對） |
| `raw_line_sha256` | 寫入時該 journal 行原始 byte 的 hash（若有保存） |

**可證明同一事件條件（全部滿足）`[I]`**

1. journal 行**完整有效**（換行、JSON 可解析、schema 有效、CRC 正確）；
2. `event_id`、`seq` 與 DB 相同；
3. 由 journal payload 重新計算的 `canonical_payload_sha256` 與 DB 相同；
4. 若保存了 `raw_line_sha256`，亦須相符。

只有 1–2（僅 event_id）→ **不可證明**，列 conflict。

##### C. 六情境 `[I]`

| 情境 | 分類 | 行為 |
|---|---|---|
| 1. JSON 可解析但 schema 無效 | conflict（除非能比對原始 byte hash 與 DB raw_line_sha256 且 event_id/seq 相符） | 隔離原文，保留 DB，停止寫入 |
| 2. event_id 存在但 payload 缺欄位 | conflict | 無法算可靠 canonical hash → 停止寫入 |
| 3. event_id 存在但 payload 被修改 | conflict（canonical hash 不符） | 隔離，停止寫入 |
| 4. 只有部分 bytes，無法解析 event_id | 不完整尾行（非 event set） | 隔離 + 截斷，不計入 event set |
| 5. DB 有 event_id 但 journal 原始 bytes 與 DB canonical payload 不一致 | conflict | 保留兩邊，停止寫入 |
| 6. DB 有事件但 journal schema 無效、無法算 canonical hash | conflict | 保留兩邊，停止寫入 |

**schema-invalid 是否計入 journal event set**：**否**。它不可信，不能拿來讓 `event_id` 集合「看似一致」。隔離後仍須把其 `event_id`（若可解析）加入 `unresolved_event_ids` 集合，對帳時該集合必須為空才能解除 gate。

##### D. 完整對帳矩陣 `[I]`

| journal | DB | 分類 | 行為 |
|---|---|---|---|
| 完整有效 | 無 | 自動 | 投影，保留原 seq |
| 完整有效 | 有且四項證據全符 | 自動 | 跳過（已投影） |
| 完整有效 | 有但 canonical hash 不符 | conflict | 隔離，停止寫入 |
| schema 無效 | 有 | conflict | 隔離＋保留 DB，停寫 |
| 部分 bytes | 無／有 | 尾行修復 | 隔離＋截斷；不計入 event set |
| 重複 seq | — | conflict | 字典序最小 canonical，其餘隔離，停寫 |
| 同 event_id 不同 seq、payload 相同 | — | 自動 | retry 只套用一次，allocator 取大值 |
| 同 event_id 不同 seq、payload 不同 | — | conflict | 隔離，停寫 |
| 同 seq 不同 event_id | — | conflict | 隔離非 canonical，停寫 |
| 無 | 有（db_orphan） | conflict | 保留兩邊，停寫 |
| 修復後集合仍不一致／unresolved 非空 | — | conflict | 不解除 gate |
| quarantine 有未解決有效使用者事件 | — | conflict | 停寫等人工 |

**gate 解除條件 `[I]`**：完整有效 journal event set == DB event set、Max seq 一致、`unresolved_event_ids` 空、`applied_events` 無漏、`foreign_key_check` 通過、**無任何 conflict**。人工處理前生成照常、metadata 寫入回 `503 DB_RECOVERY`。不可為讓 gate 回 idle 而犧牲事件。

---

#### 21.17.2 R2 — JSONL partial write 零進度

**寫入迴圈契約 `[I]`**

```text
offset = 0
while offset < len(line):
    written = os.write(fd, line[offset:])
    if written > 0:
        offset += written
        continue
    if written == 0:
        中止寫入；不執行 T2；gate 保持 active；交 recovery
    if written < 0:
        視為異常；同上 fail-closed
```

| 情況 | 處理 |
|---|---|
| `written > 0` | offset 前進，續寫 |
| `written == 0` | 立即視為寫入失敗；**不重試無限迴圈**；不執行 T2 |
| `written < 0` | 異常，fail-closed |
| `OSError`（任何一點） | 停止，不執行 T2，gate 保持 active |
| process crash 於部分 bytes 後 | 留下不完整尾行，由 recovery 隔離+截斷 |
| `fsync` 失敗 | 事件不算持久，不執行 T2，gate 保持 active |

**mutex 持有範圍 `[I]`**：從 append 前 fence re-check、**整個 write loop、`flush()`、`fsync()` 到 T2 COMMIT 與 gate 釋放**都持有 Global mutex；中途不得釋放。

**下一 writer 判斷完整性 `[I]`**：掃描每行，只有「完整換行 + JSON 可解析 + schema 有效 + CRC 正確 + event_id 合法 + canonical hash 可比對」才算完整；不完整一律隔離+截斷，不投影。

**避免重試重複 append `[I]`**：append 前掃描 journal，若 `event_id` 已存在（不論完整與否）→ 不重複 append；幂等鍵 `event_id + payload_sha256`；`applied_events` 最終去重。重試永遠先 recovery 再重新走 T1/T2。

---

#### 21.17.3 R3 — Global mutex 安全建立與 ownership

##### A. 狀態不可混為一談 `[F]/[I]`

| 狀態 | 證據 | 含義 |
|---|---|---|
| 建立新 mutex | `CreateMutexW` 回 handle 且 `GetLastError() != ERROR_ALREADY_EXISTS` | 只是建立/開啟物件，**不是 ownership** |
| 開啟既有 mutex | `ERROR_ALREADY_EXISTS` | 需驗證既有物件 DACL |
| 取得 ownership | `WaitForSingleObject` 回 `WAIT_OBJECT_0` | 可進入 critical section |
| `WAIT_ABANDONED` | 等待返回值 | 前 owner 可能崩潰 → 先 recovery |
| timeout | `WAIT_TIMEOUT` | 回 503，**不改 fence/gate**、不 append |
| API 失敗 | handle 為 NULL／`ERROR_ACCESS_DENIED` | 拒絕 writer 操作 |

**安全底線 `[I]`**：`CreateMutexW` 回傳非 NULL **不得**直接視為已取得 ownership；必須等待成功。不得因 `Global\` 名稱存在就假設 DACL 正確。

##### B. SECURITY_ATTRIBUTES 與 DACL `[I]/[U]`

- 以 `SECURITY_DESCRIPTOR` 明確設定 DACL：授權**目前使用者 SID**與 `SYSTEM`（必要時 `Administrators`）；**不可**使用 `lpSecurityAttributes = NULL`（會給予預設 DACL，可能過寬）。
- 可用 `ConvertStringSecurityDescriptorToSecurityDescriptorW` 由 SDDL 建立，SID 由 `GetTokenInformation(TokenUser)` 取得，不硬編碼。`[F]` 這些是官方 Win32 API；`[U]` ctypes 組裝與權限需原型驗證。
- `ERROR_ALREADY_EXISTS` 時，用 `GetNamedSecurityInfoW` / `GetSecurityInfo` 讀取既有物件 DACL 並與預期比較；不符 → 拒絕（防同名物件預先建立造成拒絕服務或錯誤物件）。
- `ERROR_ACCESS_DENIED`、handle 無效、名稱衝突、DACL 查詢失敗 → 一律 `503 HISTORY_WRITER_UNAVAILABLE`，**不降級 SQLite gate-only**。
- 同使用者跨 Windows Session：`Global\` 命名空間可見 `[F]`；不同使用者若不在 DACL → `ERROR_ACCESS_DENIED` → 拒絕 `[I]`。
- handle 生命週期：取得後由 dedicated writer thread 持有；`ReleaseMutex` + `CloseHandle` 在 `finally`；重複使用時重新驗證 DACL。

##### C. Dedicated writer thread `[I]`

- 只有 designated writer thread 可呼叫 append；一般 thread 沒有 append 能力（模組函式檢查 thread identity token + mutex ownership + gate fence）。
- **誰偵測 terminated**：server 主迴圈的 supervisor heartbeat 檢查 writer thread 是否存活；不可要求已終止的 thread 自己標 recovery。
- **誰接手 `WAIT_ABANDONED`**：supervisor 先嘗試取得同一 Global mutex（通過 DACL 驗證）；成功後才建立新的 designated writer thread。
- **新 thread 必須先**：驗證 DACL → 取得 mutex → 執行完整 journal/DB recovery → 才 T1 claim。未完成前不得 append。
- supervisor 若無法取得 mutex → 標本地 `DB_RECOVERY`，拒絕寫入，重試；不改 fence/gate（與 R7 timeout 規則一致）。

---

#### 21.17.4 R4 — process identity 與 PID reuse

##### A. 欄位與可靠性 `[F]/[I]`

| 欄位 | 能證明 | 不能證明／可靠性 |
|---|---|---|
| `pid` | 某時刻的程序編號 | 可重用；單獨無效 |
| `creation_time`（`GetProcessTimes` FILETIME）`[F]` | 區分 PID 重用 | 需 handle 可開啟；可靠度較高 |
| `image_path_sha256`（`QueryFullProcessImageNameW`）`[F]` | 是哪個執行檔 | 相同 exe 不代表同一次啟動 |
| `command_line_sha256`（WMI `Win32_Process.CommandLine`）`[F]` | 參數內容 | 可被程序自身修改；僅輔助 |
| `argv_sha256`（我們預期 argv） | 我們打算用的參數 | 不證明實際 process 使用它 |
| `parent_pid` | 親子關係提示 | 可重用，不可單獨作身份 |
| `launch_id` / `owner_instance` / `fence` | 本次 launch 的邏輯身份 | 需與 OS process identity 綁定 |

**身份 tuple `[I]`**：`(pid, creation_time, image_path_sha256, command_line_sha256)`，加上 `launch_id`。**必須**比對 `pid + creation_time + image_path_sha256` 全部相同；command line 差異視為 conflict，不可自動接受。

##### B. 十情境 `[I]`

| 情境 | 判定 |
|---|---|
| 1. Popen 成功並保存 PID | 僅 `pid_saved`，未驗證 |
| 2. parent crash、child 仍存活 | 用 identity tuple 查 process enumeration |
| 3. child 退出、PID 被重用 | `creation_time` 不符 → 拒絕 |
| 4. listener PID 相同但已非原 child | `creation_time`／`image_path` 不符 → `spawn_unknown` |
| 5. PID 相同、command line 不同 | conflict → `pending_root` |
| 6. command line 相同、PID 不同 | 非同一 process → `pending_root` |
| 7. exe 相同但建立時間不同 | 不同 process → `spawn_unknown` |
| 8. 多 server.py 同時啟動 | launch_gate + mutex 串行；失敗方 409 |
| 9. listener 查詢不完整／延遲 `[F]`（AGENTS 已記錄） | 比對不確定 → `pending_root` |
| 10. Popen 後、完整 identity 保存前 crash | `spawn_unknown`，不自動再 Popen |

##### C. 更新後的 spawn intent 狀態機 `[I]`

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> intent: launch_gate claim + intent COMMIT
  intent --> pid_saved: Popen 成功後保存 PID
  pid_saved --> identity_saved: 保存 creation_time + image_path + cmd hash
  identity_saved --> alive: proc.poll 為 None
  identity_saved --> spawn_unknown: 保存前 crash
  alive --> listening: port 出現
  alive --> pending_root: TIMEOUT 或 child 退出
  listening --> ownership_proven: identity tuple 全部比對成功
  listening --> pending_root: 比對失敗或不完整
  ownership_proven --> verified: 候選唯一且 argv 可解析
  ownership_proven --> pending_root: 多候選
  intent --> spawn_unknown: launcher crash 或 lease 接手
  spawn_unknown --> pending_root: 使用者確認或可靠列舉
```

**Crash matrix `[I]`**

| 崩潰點 | 遺留 | 行為 |
|---|---|---|
| intent COMMIT 前 | 無 | 可重試 |
| intent 後、Popen 前 | `intent` | `spawn_unknown`，不自動 Popen |
| Popen 後、PID 保存前 | `intent` | `spawn_unknown` |
| PID 保存後、identity 保存前 | `pid_saved` | `spawn_unknown` |
| identity 保存後、child 未監聽 | `identity_saved` | 查 enumeration；仍不明 → `pending_root` |
| child 已監聽、parent crash | `listening`+identity | 比對 tuple；失敗 → `pending_root` |
| listener 查詢不完整 | 任何 | `pending_root` |
| 舊 launcher lease 接手後恢復 | fence 已變 | 舊 launcher 所有寫入 `WHERE fence=old` 失敗 |
| 外部 ComfyUI 搶先 | listener identity 不符 | `pending_root` |

**安全底線 `[I]`**：只要無法證明 listener 是該 `launch_id` 所啟動的原始 child → `spawn_unknown`／`pending_root`；不得因 PID 相同、command line 看似相同、port 已開啟或等待幾秒就自動確認；結果不明時不得再次 Popen。

---

#### 21.17.5 回歸確認、P0 與本輪狀態

| 項目 | 狀態 |
|---|---|
| `image_id + field_name` migration／migration_key 幂等／多欄位原子／backup 恢復／不覆蓋較新 mutation | 保持（§21.14.2／§21.15.1.G／§21.16.1.G） |
| handle-relative prototype 前不讀未證明安全路徑／ui_output 不自動安全／不 fallback `open(path)`／讀圖縮圖燈箱 WD14 停用／`/view` 不作安全證明 | 保持（§21.14.3） |
| R7 writer mutex 失敗 fail-closed | 保持，且 R8 更嚴格：DACL 不明也拒絕 |
| R7 launch mutex 失敗不得 DB-only spawn | 保持 |
| R7 Popen 結果不明不得自動再啟動 | 保持，並加入 identity tuple |

**P0 仍被阻擋 `[I]`**，最小原型需求 `[U]`（本輪未執行）：

1. Global mutex 建立／DACL 驗證／`WAIT_ABANDONED`／timeout 原型（含不同 session 與受限帳號）。
2. JSONL partial write（含 0 進度）＋ crash＋schema-invalid 對帳測試。
3. writer thread terminated／supervisor 接手測試。
4. process identity tuple 與 PID reuse／listener 不完整查詢測試。
5. S4 handle-relative traversal 原型。

**Git `[F]`**：與 R7 相同；branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空、5 modified 與既有 untracked 原樣；唯一變更為本報告。未執行 Git 寫入；`git diff --check` 通過（僅既有 LF→CRLF 警告）。

**唯讀檢查 `[F]`**：AGENTS 讀取、`codegraph status`、Git 狀態、`server.py` 必要函式核對；**未**建立 DB、寫 JSONL、建立 mutex、修改程式碼／測試、操作 user_meta.json、讀寫 localStorage、掃描圖片、呼叫正式 API、執行原型／生圖。Markdown／Mermaid／SQL／JSON 格式於完成時檢查。

**正式服務與使用者資料 `[F]`**：無影響。ComfyUI／Simple UI／WD14 Worker 未啟動／停止／重啟；未讀寫任何使用者圖片、輸出資料或個人資料。R8 完成不代表 P0 授權，仍須 ChatGPT 獨立審查與使用者明確決策。
