# P0 實作報告：Sid-simple-ui 歷史圖片完整資料庫

- 任務代號：`history-library-p0-implementation`
- 日期：2026-11-28
- 性質：**正式程式實作 + 隔離測試**。未對正式 DB 執行 migration、未建立或修改正式 DB 檔案、未做正式服務驗收、未做 Git 收尾。
- 依據：`history-library-architecture-slim-design.md`（§1–§13 + 四項補正，衝突時以補正為準）、`history-creative-workflow-audit.md`、`history-library-architecture-design.md`（保留為歷史設計，未修改）。

---

## 1. 目標與範圍

把受 `localStorage.ui.gallery` 最近 24 筆限制的歷史，改為 **SQLite 單一真相 + 檔案系統圖片本體** 的完整歷史庫。P0 範圍：schema/migration、generation ingest/pending、輸出 root 確認、安全讀圖、PNG prompt graph 解析與 rescan、soft remove/delete 生命週期、前端分頁與舊 gallery 一次性遷移。

明確不包含：正式 DB migration、正式服務驗收、Git 收尾、大量生圖／GPU 測試、新依賴、JSONL 第二真相、queue framework／writer thread／global mutex／supervisor／PID identity。

## 2. 開始前 Repo／Branch／HEAD／Remote／Git／CodeGraph

| 項目 | 實測值（任務開始時重新查詢，未沿用舊摘要） |
|---|---|
| Repository | `C:/ComfyUI/simple_ui`（唯一本專案 repo；未碰上游 `ComfyUI_windows_portable/ComfyUI/.git`） |
| Branch | `main` |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin  https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Ahead / Behind | `0 / 0` |
| Staged | 空 |
| Modified（5，既有） | `AGENTS.md`、`README.md`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md` |
| Untracked（既有） | `amora-lora-ab-20261126/`、`lora-ab-20261126/`、兩份 documentation 報告、三份 history 報告 |
| CodeGraph | `up to date`；47 files / 1,631 nodes / 7,201 edges / 9.68 MB / node:sqlite WAL；未 sync/index |

必讀文件全部完整讀取；`codegraph status` 與 `codegraph explore "generate snapshotNow gallery ingest history"`、`"_delete_file _check_files _set_output_dir _proxy routes"`、`"output dir OUTPUT_DIR start_comfy comfy_up"` 已執行，並以 Read 交叉核對 `server.py` / `app.js` / `index.html` 的實際片段。

## 3. 實際修改檔案與用途

| 檔案 | 用途 |
|---|---|
| `history_db.py`（新增） | 核心：純標準庫 SQLite 模組。schema/migration/backup/WAL、roots、ingest/pending/retry、安全讀圖、PNG parser、rescan、user_meta、soft remove/delete、legacy 遷移、分頁。所有函式收 `db_path`/`conn`，import 時不建立任何 DB。 |
| `server.py`（修改） | 新增 `HISTORY_DB_PATH`／`HISTORY_BACKUP_DIR`（可用環境變數覆寫）；`main()` 才呼叫 `ensure_schema`；`do_GET`/`do_POST` 新增完整 `/api/history/*` 路由；`_delete_file` 重構出 `_delete_file_core(data)`，`/api/history/<id>/delete` 复用完全相同的檢查後才標 `deleted`。 |
| `app.js`（修改） | 生成後以 `fileTag` 為 `generation_id` 呼叫 `/api/history/ingest`；歷史改由 `/api/history` 分頁；`ui.historyPending` 前端暫存（50 筆上限＋白話遺失提示）；舊 gallery 一次性遷移（DB marker 為準）；歷史庫 modal（來源確認／重試／重掃／分頁）；讀圖只組 `image_id` URL；`remove` 軟移除按鈕。 |
| `index.html`（修改） | 頂列「歷史庫」入口、燈箱「移出歷史」按鈕。 |
| `app.css`（修改） | 新增 `.hist-*` 樣式，沿用既有 CSS 變數，hover 不改變尺寸。 |
| `devtools/history_db_test.py`（新增） | 21 個隔離 DB／migration／ingest／安全／metadata／生命週期測試。 |
| `devtools/history_api_test.py`（新增） | 9 個隔離 HTTP API 測試（臨時 server + 臨時 DB + 合成 PNG）。 |
| `devtools/history_pending_ui_test.mjs`（新增） | 33 項前端純函式與原始碼契約檢查。 |

既有報告與既有 modified/untracked 使用者工作全部原樣保留，未覆寫、未整理。

## 4. SQLite schema 與 migration 行為

表格：`schema_meta`、`history_roots`、`images`、`generation`、`user_meta`、`pending_ingest`、`app_state`。

- `journal_mode=WAL`、`synchronous=NORMAL`、`foreign_keys=ON`、`busy_timeout=5000`（每條連線皆設）。
- `images.location_key` UNIQUE；`images.root_id → history_roots ON DELETE RESTRICT`。
- `generation.image_id → images ON DELETE CASCADE`；`generation.generation_id` 有 index；`legacy_fingerprint` UNIQUE 供舊資料幂等 upsert。
- `user_meta.image_id → images ON DELETE RESTRICT`（移除圖片索引不會連帶刪除標記）。
- `images.status` CHECK：`ok/missing/duplicate/offline/removed/deleted`。
- `meta_source`：`ui_ingest/legacy_localstorage/png_prompt_graph/unparsed/scan_basic/manual`；`meta_level`：`none/partial/full`；`*_present` 三值語意（0＝欄位不存在；1 且空＝明確空值；1 且有值＝有內容）完整保留。
- `pending_ingest` 以 `generation_id` 為 PK，`reason/status/attempts` 符合補正章節；`ui.historyPending` 只是 DB 不可用時的盡力暫存，永遠不算正式保存。
- `ensure_schema()` 可重複啟動：版本相同回 `current`；版本較新拒絕降級；版本較舊先備份（Backup API）再於單一 `BEGIN IMMEDIATE` 內補表並寫版本；任何例外 rollback，並在建立過備份時還原備份，避免半套 schema 或原資料受損。`main()` 才呼叫，import 不碰正式 DB。

## 5. API 與前端資料流

| Method | Path | 行為 |
|---|---|---|
| GET | `/api/history?limit=&cursor=&q=&favorite=` | 分頁列表（cursor = `created_at|image_id`，limit ≤100） |
| GET | `/api/history/status` | 版本、筆數、狀態、pending/failed、roots、migration marker、integrity |
| GET | `/api/history/<id>` | 詳情 + user_meta + 各欄位 present |
| GET | `/api/history/image/<id>` | 只收 image_id；查 DB → 授權 root → realpath/commonpath → isfile → magic bytes → 原圖 + `nosniff` |
| GET | `/api/history/roots` | 列出候選（OUTPUT_DIR 與啟動參數 `--output-directory` 只當候選，不自動授權） |
| POST | `/api/history/ingest` | 生成寫入；`indexed/pending_root`；images+generation+user_meta 同一 transaction |
| POST | `/api/history/retry` | 以原 generation_id 重播 pending；location_key 去重；最多重試 5 次 |
| POST | `/api/history/rescan` | 只掃已確認 roots；不碰 user_meta；不覆蓋可信 metadata |
| POST | `/api/history/roots`、`/roots/confirm` | 新增候選／使用者確認（`confirmed_at`） |
| POST | `/api/history/user-meta`、`/user-meta/reset` | 樂觀 version 更新／明確独立清除 |
| POST | `/api/history/<id>/remove`、`/<id>/delete` | soft remove／通過既有 `/api/delete` 檢查後標 deleted |
| POST | `/api/history/migrate` | 舊 gallery 遷移，成功才寫 SQLite marker |

寫入路由沿用 `X-SimpleUI: 1` + Origin 同 host 守衛。前端：`generate()` → ingest →（`indexed` 才把結果圖改為 `/api/history/image/<id>`；`pending_root`／失敗寫 `ui.historyPending`）→ `/api/history` 分頁渲染 → 燈箱重用既有 `sel/extra/neg/loras`（保留 `loras:[]` 與缺欄位語意）→ remove/delete 分流。歷史顯示不再依賴 `ui.gallery` 24 筆；`ui.gallery` 只作一次性遷移來源保留，不再當顯示真相。

## 6. localStorage 遷移方式

前端開頁先問 `/api/history/status`；若 SQLite 內 `history_migration` marker 不是 `done`，把目前 `ui.gallery` 陣列 POST 到 `/api/history/migrate`。後端以 `legacy_fingerprint`（filename|subfolder|type|seed|at 的 hash）幂等 upsert；缺 `neg`/`loras`/`sel`/`extra` 一律 `*_present=0`，不補空值；`meta_source='legacy_localstorage'`。成功後才寫 DB marker 與前端 `ui.historyMigration`；例外不寫 marker，下次可重試。前端不清空、不改格式 `ui.gallery`（G8）。root 未確認的舊紀錄寫 `pending_ingest`，確認後由 retry 補入。

## 7. metadata parser 支援範圍

純 Python 標準庫（無 Pillow）：逐 chunk 讀到 IEND，驗證 PNG 簽章、長度、CRC；只取 `tEXt`/`iTXt` 的 `prompt`，不解碼像素。JSON graph 依 `class_type` 與 node 連線辨識：KSampler（seed/steps/cfg/sampler/scheduler）、CLIPTextEncode（依 KSampler 的 positive/negative 連線決定正負）、CheckpointLoaderSimple（ckpt）、EmptyLatentImage（w/h/batch）、LoraLoader（沿 model 鏈判定順序與 strength_model/strength_clip），支援任意動態 node id 與多 LoRA。成功寫 `meta_source='png_prompt_graph'`、`meta_level='partial'`；無 metadata／CRC 錯誤／截斷／無效 JSON／不支援格式一律降級 `unparsed`、基本圖片紀錄保留、不中斷整批 rescan；可信 `ui_ingest`/`legacy_localstorage` 不被覆蓋；`user_meta` 完全不碰。解析結果屬推導資料，不宣稱等同原始 Simple UI snapshot。P0 只支援 `prompt` 一種 key。

## 8. 測試項目、實際執行命令與結果

所有測試使用隔離暫存目錄、獨立 SQLite DB、合成 PNG，未連正式 7860/8188。

| 命令 | 結果 |
|---|---|
| `python -m py_compile server.py history_db.py comfy_lora_paths.py` | 通過 |
| `node --check app.js tags.js dict.js prompt_core.js tag_categories.js lora_migration.js` | 通過 |
| `python devtools/history_db_test.py` | **21 tests OK**（含全新 schema／重複初始化／migration 失敗備份還原／transaction rollback／WAL+backup／FK RESTRICT／UNIQUE 去重／正常 ingest／root 未確認 pending／相同 generation_id 重試／30 筆分頁／遍歷拒絕／junction 逃逸拒絕／missing 保留標記／多 root ambiguous／有效 graph+多 LoRA+動態 id／缺 metadata／缺 prompt key／CRC／截斷／無效 JSON／不支援格式／可信 metadata 不覆蓋／rescan 沿用 image_id／legacy present 語意） |
| `python devtools/history_api_test.py` | **9 tests OK**（status／候選 root 不自動授權／pending→確認→重試／30 筆分頁＋唯一 generation_id／只收 image_id 讀圖＋任意絕對路徑 404／remove+user_meta／rescan+migration+DB marker／同源守衛／delete 需 ComfyUI 確認且 DB 不變） |
| `node devtools/history_pending_ui_test.mjs` | **33 checks passed**（50 筆上限與遺失提示純函式實測、API 資料流、image_id 讀圖、24 筆上限移除、loras 語意、marker、UI 元素與後端路由） |
| `node devtools/prompt_integration_contract_test.mjs` | 通過（既有生成 snapshot 契約回歸） |
| `node devtools/history_reuse_test.mjs` | 15 tests passed（既有重用流程回歸） |

`codegraph status` 開始時 `up to date`；本任務未 sync/index（`.codegraph/` 視為衍生索引）。

## 9. 未執行測試及原因

- 真實生成（1 張 1024）與取消：禁止大量生圖／GPU 測試，且屬正式服務驗收範圍。
- 正式 DB 首次建立／migration：明確禁止；只在隔離 temp DB 實測。
- 正式 `localStorage.ui.gallery` 遷移：明確禁止讀寫正式 localStorage；用合成舊資料實測。
- 成功實體刪檔（含回收筒）：只在隔離合成檔上測試「ComfyUI 未確認時拒絕且 DB 不變」；成功路徑需正式 ComfyUI 與 shell 回收筒，不在 P0 隔離範圍。
- 真實瀏覽器版面／console 0 錯誤：正式服務驗收被排除，且未啟動隔離 UI 實例；已完成原始碼契約與版面 CSS 檢查，建議 ChatGPT 審查時於隔離 port 補做。
- 大量圖片（>5,000）效能、FTS5 搜尋 UI、user_meta 編輯 UI：屬 P1/P2，非 P0 範圍。

## 10. 正式服務、正式 DB、使用者圖片及 localStorage 是否受影響

**無影響。** 未啟動／停止／重啟或修改正式 ComfyUI、Simple UI server、WD14 Worker；未呼叫正式 7860/8188 API；未讀寫／搬移／刪除任何使用者圖片；未讀寫正式 localStorage；未建立或修改正式 `history.sqlite3`（已核對 `%LOCALAPPDATA%\SidSimpleUI` 內無 `history.sqlite3`／`history_backups`，logs 目錄時間未變）。所有寫入只發生在 temp 目錄。_(API 測試行程曾在 import 時短暫把模組全域指向 temp 路徑，未touch正式路徑。)_

## 11. Git 最終狀態

```
## main...origin/main
 M AGENTS.md                (既有)
 M README.md                (既有)
 M app.css                  (本任務)
 M app.js                   (本任務)
 M devtools/README.md       (既有)
 M devtools/reports/README.md (既有)
 M devtools/reports/lora-oauth-s1-design.md (既有)
 M index.html               (本任務)
 M server.py                (本任務)
?? history_db.py            (本任務)
?? devtools/history_db_test.py       (本任務)
?? devtools/history_api_test.py      (本任務)
?? devtools/history_pending_ui_test.mjs (本任務)
?? devtools/reports/amora-lora-ab-20261126/  (既有)
?? devtools/reports/documentation-deprecation-audit-2026-11-28.md (既有)
?? devtools/reports/documentation-modernization-2026-11-28.md (既有)
?? devtools/reports/history-creative-workflow-audit.md (既有)
?? devtools/reports/history-library-architecture-design.md (既有)
?? devtools/reports/history-library-architecture-slim-design.md (既有)
?? devtools/reports/lora-ab-20261126/ (既有)
?? devtools/reports/history-library-p0-implementation.md (本報告)
```

Staged 空；Ahead/Behind `0/0`；HEAD、Remote 不變。**未執行任何 Git stage/commit/push/reset/restore/stash/checkout/clean。**

## 12. 未解決問題、風險及需特別審查的項目

1. **部署風險（既有 alert）**：`server.py` 的 `allow_reuse_address=True` 在 Windows 可能同時存在多隻 server 綁 7860；正式部署前仍須依根 AGENTS 的完整路徑比對流程清乾淨。本任務未操作正式服務。
2. **root 確認 UX**：第一次使用需使用者在「歷史庫」按「確認為來源」；候選呈現與文案需 ChatGPT／使用者確認。未自動猜測 OUTPUT_DIR 或 `--output-directory`。
3. **delete 路徑限制**：`/api/history/<id>/delete` 复用既有 `/api/delete`，因此只在使用者確認 root 等於 Simple UI `OUTPUT_DIR` 時才會通過內容比對；其他已確認 root 的實體刪除會被安全檢查擋下（DB 維持原狀態），需後續 P2 評估。
4. **PNG metadata 推導值**：`png_prompt_graph` 與原始 `ui_ingest` 語意不同，UI 目前只以 `meta_level` 粗略標示；逐欄位能力矩陣屬 P1。
5. **搜尋／日期篩選 UI**：API 已支援 `q`/`favorite`，但前端尚未提供搜尋框（P1）。
6. **user_meta 編輯 UI**：API 與「不被 rescan 覆蓋」已測，收藏／標籤／備註的編輯介面屬 P2。
7. **SQLite 版本相容**：目前只定義 schema v1；未來 schema 變更需新增 migration step（現有架構已預留 `schema_meta` 版本號與 backup 流程）。
8. **前端暫存 50 筆**：上限沿用設計建議；超出時已明確提示可能遺失的紀錄數量，但是否接受需使用者確認。

交付後等待 ChatGPT 獨立審查；不自行 Git 收尾或正式資料遷移。

---

# ChatGPT 獨立審查補正（R1）

> 本節是 P0 修正任務的新增內容。§1–§12 原樣保留；與原報告衝突時以本節為準。
> 開始前重新確認：Repo `C:/ComfyUI/simple_ui`、Branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、
> Remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`、Ahead/Behind `0/0`、Staged 空、Git modified/untracked 同 §11。
> CodeGraph：`up to date`（47 files / 1,631 nodes / 7,201 edges），但顯示 `Pending Changes: Added 4 / Modified 2`（上一輪 P0 新增檔案尚未 sync）；本任務未 sync/index（`.codegraph/` 為衍生索引）。

## R1.1 五項審查發現與修正方式

| 項 | 發現 | 修正 |
|---|---|---|
| A（P0） | `_history_delete()` 只把 DB 的 `rel_path` 轉成 filename/subfolder 交給 `_delete_file_core()`，而後者只認全域 `OUTPUT_DIR`；DB 紀錄若來自另一個已確認 root，同相對路徑會指向另一個資料夾，有刪錯風險。 | `_history_delete()` 先 `JOIN history_roots` 取得 `path_real`/`authorized`/`readable`/`status`，確認 `OUTPUT_DIR` 已設定且 root 已授權可用，再用 `os.path.normcase(os.path.realpath(...))` 做 Windows 大小寫不敏感的完整路徑比較；不同／未設定／未授權／無法確認時在呼叫 `_delete_file_core()` 前回 409/403/400 拒絕，不改檔案也不改 DB。相同時才沿用既有 `/api/delete` 全部檢查，邏輯未複製或削弱。 |
| B（P1） | `S.histPending` 初始化為空陣列，重開頁面後前端暫存消失；`retryHistoryPending()` 只呼叫 DB retry，沒有把前端暫存重送 ingest。 | 改用 `loadJSON("ui.historyPending", [])` 初始化，並新增 `hpLoad()` 驗證 Array、保留最新 50 筆與原 `generation_id`/`payload`。`retryHistoryPending()` 逐筆以原 payload／原 generation_id POST `/api/history/ingest`；只有 `indexed`（正式入庫）或 `pending_root`（DB 已持久化）才移除前端副本，其他結果或 API 失敗一律保留並寫回 localStorage；前端暫存處理完才呼叫 `/api/history/retry` 處理 DB pending。 |
| C（P1） | `rescan()` 用 `os.listdir()` 且 `names[:batch]`（UI 固定 200），只掃第一層前 200 個，後面的圖片永遠掃不到。 | 改為完整遞迴 `_iter_root_files()`（`os.walk(followlinks=False)` + 對每個目錄 realpath/commonpath 過濾，junction/symlink 逃逸不 descend、不索引），所有支援格式的檔案都做既有 `_safe_join()` 檢查；`batch` 保留參數相容性但不再截斷。先完整列舉並收集 `found_keys`，missing 只套用在完整清單中找不到的既有紀錄，避免誤標尚未掃到的檔案。 |
| D（P1） | `_create_schema()` 用 `conn.executescript()`，會隱式 COMMIT，使 `ensure_schema()` 外層 `BEGIN IMMEDIATE` 失效。 | DDL 改為模組常數 `_SCHEMA_DDL`（逐條 `sql.split(";")`），`_create_schema()` 逐條 `conn.execute()`，完全參與呼叫端 transaction；`schema_meta` 版本更新與 DDL 在同一 transaction；Backup API 與失敗還原機制保留。 |
| E（P2） | 後端 GET `/api/history/roots` 會建立候選，但前端从未呼叫，第一次開歷史庫看不到自動發現的候選。 | 新增 `loadHistoryRoots()`（GET `/api/history/roots` → 存 `S.histRoots` → 再 `refreshHistoryStatus()`），`historyBootstrap()` 與 `openHistoryModal()` 都會呼叫；候選仍 `authorized=false`、不自動確認、不自動掃描；API 失敗保留 `S.histRootError` 白話訊息，手動新增 root 仍可用。 |

## R1.2 修改檔案與關鍵位置

| 檔案 | 位置 |
|---|---|
| `server.py` | `_history_delete()`：root 身份與授權檢查後才呼叫 `_delete_file_core()`；新增 `ROOT_MISMATCH`/`OUTPUT_DIR_UNSET`/`ROOT_UNAUTHORIZED`/`ROOT_UNVERIFIED` 拒絕碼。 |
| `history_db.py` | `_SCHEMA_SQL` / `_SCHEMA_DDL` / `_create_schema()`（DDL 逐條執行）；`_iter_root_files()` / `rescan()`（完整遞迴與 missing 判斷）。 |
| `app.js` | `S.histPending` 初始化與 `hpLoad()`（HISTORY_PENDING 標記區）；`retryHistoryPending()`（HISTORY_RETRY 標記區）；`loadHistoryRoots()`（HISTORY_ROOTS 標記區）；`historyBootstrap()`、`openHistoryModal()`、`S.histRoots`/`S.histRootError`。 |

既有 `index.html`、`app.css`、三份舊報告與所有既有使用者修改未改動。

## R1.3 新增測試與實際執行結果

所有測試仍使用隔離暫存目錄、獨立 DB、合成 PNG；刪除測試以 spy 取代真正刪檔，未連正式 ComfyUI。

| 命令 | 結果 |
|---|---|
| `python devtools/history_db_test.py` | **28 tests OK**（原 21 + 新增 7：DDL 參與 transaction／部分 DDL rollback／新 DB 初始化失敗不留半套 schema／既有 migration 失敗保留資料版本與 integrity／230+ 張完整掃描與子資料夾 rel_path／junction 逃逸不索引／可信 metadata 與 user_meta 不被完整重掃覆蓋） |
| `python devtools/history_api_test.py` | **13 tests OK**（原 9 + 新增 4：外部 root 刪除在 `_delete_file_core` 前被拒且 spy 0 呼叫、兩邊檔案與 DB status 不變；同 root 才進入既有流程且以 mock 取代刪檔；OUTPUT_DIR 未設定拒絕；未授權 root 拒絕） |
| `node devtools/history_pending_ui_test.mjs` | **51 checks passed**（原 33 + 新增 18：以真實函式執行驗證 localStorage 恢復 50 筆上限與原 generation_id/payload、SQLite 不可用保留、`indexed` 才移除、`pending_root` 由 DB 接手、失敗保留、重複重試不重複送入；候選 API 載入／不自動授權／失敗保留錯誤）
| `node devtools/prompt_integration_contract_test.mjs` | 通過 |
| `node devtools/history_reuse_test.mjs` | 15 tests passed |
| `python -m py_compile server.py history_db.py comfy_lora_paths.py` | 通過 |
| `node --check app.js` | 通過 |
| `git diff --check` | 通過（exit 0；僅既有 LF→CRLF 警告） |

前端 Pending 與 root 候選測試是**實際執行抽取出的函式並代入 mock 狀態轉換**，不是只做原始碼字串比對。

## R1.4 未執行的測試與原因

- 真實生圖、GPU 長測、正式 7860/8188 呼叫、正式服務驗收：任務禁止／不在範圍。
- 正式 DB migration、正式 localStorage 讀寫、正式圖片實體刪除：明確禁止；全部使用 tempDir 與合成檔，刪除以 spy/mock 取代。
- 真實瀏覽器版面與 console 檢查：本任務為定向修正，未啟動隔離 UI 實例；已做可執行函式測試與 `node --check`。

## R1.5 正式服務、正式 DB、使用者圖片、localStorage 是否受影響

**無影響。** 未啟動／停止／重啟或修改正式 Simple UI、ComfyUI、WD14 Worker；未呼叫正式 API；未建立／修改正式 `history.sqlite3`（再次核對 `%LOCALAPPDATA%\SidSimpleUI` 無任何 `history*` 檔案）；未讀寫正式 localStorage；未讀寫或刪除正式使用者圖片。所有寫入只在 temp 目錄。

## R1.6 Git 最終狀態

與 §11 相同，`main` / HEAD `b9c25d0` / Remote 不變 / Staged 空 / Ahead-Behind `0 0`。本輪只修改 `server.py`、`history_db.py`、`app.js` 與三支既有 devtools 測試，並新增本節報告內容；**未執行任何 stage/commit/push/reset/restore/stash/checkout/clean**。

## R1.7 尚未解決的風險

1. `_history_delete()` 現在要求 DB root 與 OUTPUT_DIR 完全相同；使用者若在外接 hard disk 或不同磁碟機大小寫不同的路徑，可能因 `normcase` 正規化而通過或拒絕，需實機確認預期。
2. 完整 rescan 對 Very large libraries（>5,000 張）尚未做效能實測；目前是一次性完整列舉，無背景工作框架（符合本機輕量工具規模）。
3. 前端 Pending 的 `pending_root` 移除後由 SQLite `pending_ingest` 接手；若 DB 隨後損毀，前端副本已不在，需靠重新索引找回基本紀錄（Prompt/LoRA 可能丢失）——此為既有設計取捨，非本輪新增。
4. CodeGraph 索引仍過期（Pending Changes 4 Added / 2 Modified）；未 sync，查詢新符號時以原始碼為準。

交付後等待 ChatGPT 再次獨立審查；不自行 Git 收尾或正式資料遷移。

---

# ChatGPT 獨立審查補正（R2）

> 本節為定向修正的新增內容。§1–§12 與 R1 全部原樣保留，不刪除、不改寫歷史紀錄。
> 開始前重新確認：Repo `C:/ComfyUI/simple_ui`、Branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、
> Remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`、Ahead/Behind `0/0`、Staged 空；
> modified/untracked 與 R1.6 相同，既有使用者修改全部保留。
> CodeGraph：`up to date`（47 files / 1,631 nodes / 7,201 edges），仍有 `Pending Changes: Added 4 / Modified 2`；本任務未 sync/index。

## R2.1 兩項問題的根因與修正

### A（P0）歷史刪除 root 競態

**根因**：R1 的 root 比對在 `_history_delete()` 完成，但 `_delete_file_core()` 又重新讀取全域 `OUTPUT_DIR`。
Simple UI 使用 `socketserver.ThreadingMixIn`，另一個 HTTP 請求可在兩次讀取之間呼叫 `set_output_dir()` 改變輸出資料夾，
使初始比對通過、實際刪除卻使用不同的 root。

**修正**（程式位置：`server.py` `_delete_file_core()`、`_history_delete()`）：

1. `_delete_file_core(data, expected_root=None)` 在函式開頭快照 `OUTPUT_DIR` 後，
   立即以 `os.path.normcase(os.path.realpath(...))` 比對 `expected_root`；不一致／未設定／無法確認時
   回 `409 ROOT_MISMATCH`，**在 `_view_status()`、`/view`、SHA-256、recycle 之前**結束。
2. `_history_delete()` 把 DB 紀錄的 `path_real` 正規化後以 `expected_root=` 傳入 core；
   原本的授權／狀態／初始 root 比對保留，作為早期明確拒絕，最終以 core 的快照比對為準。
3. 一般 `/api/delete` 不傳 `expected_root`，既有行為完全不變。
4. 不長時間持有 `_OUTPUT_LOCK`；只在函式開頭做一次快照比對，不阻塞使用者修改輸出資料夾。
5. 既有路徑 containment、`type=output`、ComfyUI `/view` SHA-256、驗證前後 stat、回收筒檢查全部保留，未複製或削弱。
6. **補充確認 delete_allowed 語意**：`history_roots.delete_allowed` 由 `add_root()`/`confirm_root()` 依可寫性設定，
   是實體刪除的授權條件；`_history_delete()` 現在納入 `delete_allowed` 檢查，不只檢查 `authorized/readable/status`。

### B（P1）rescan 遍歷錯誤不得靜默成功

**根因**：`_iter_root_files()` 用 `os.walk(root_real, followlinks=False)` 但沒有 `onerror`。
Python `os.walk()` 預設忽略 `scandir` 錯誤，因此子目錄無法列舉時 `list(...)` 仍會回傳部分結果，
外層 `try/except OSError` 無法發現，rescan 會把部分掃描當成完整掃描（並可能對未掃到的檔案做 missing 判斷）。

**修正**（程式位置：`history_db.py` `_raise_walk_error()`、`_iter_root_files()`、`rescan()`）：

1. 新增 `_raise_walk_error(err)` 並設定 `os.walk(..., onerror=_raise_walk_error)`，任何列舉錯誤向外拋出。
2. 保留「先 `list()` 完整列舉、再處理檔案」的設計；列舉失敗時 `rescan()` 的既有 `except OSError`
   把 `skipped` 加一並 `continue` 該 root，**不索引部分結果、不執行 missing 判斷**。
3. 其他正常 root 仍各自獨立繼續掃描；symlink/junction containment 檢查不變。
4. 未引入背景工作、queue、writer thread 或其他架構。

## R2.2 修改檔案與關鍵位置

| 檔案 | 位置 |
|---|---|
| `server.py` | `_delete_file_core(data, expected_root=None)`：新增 snapshot root 再比對與 `ROOT_MISMATCH` 早退；`_history_delete()`：`SELECT ... r.delete_allowed`、納入授權檢查、傳入 `expected_root=record_root`。 |
| `history_db.py` | `_raise_walk_error()`（新）、`_iter_root_files()` 加 `onerror`；`rescan()` 既有錯誤分支不變即可覆蓋。 |
| `devtools/history_api_test.py` | `_spy_delete_core()` 接受 `**kw`；新增競態測試。 |
| `devtools/history_db_test.py` | 新增 `os.scandir` mock 遍歷錯誤測試。 |

`app.js`、`index.html`、`app.css` 與三份舊報告本輪未改動。

## R2.3 新增測試與實際執行結果

所有測試使用 tempDir、mock 與合成 PNG；競態測試以 wrapper 在 core 入口改變 `OUTPUT_DIR` 後呼叫真實 core，
再 spy `_view_status` 確認完全沒進入 ComfyUI 檢查；沒有任何實體刪檔。

| 命令 | 結果 |
|---|---|
| `python devtools/history_db_test.py` | **29 tests OK**（原 28 + 新增：mock `os.scandir` 拋 `PermissionError` → `skipped` 增加、既有紀錄仍 `ok`、圖片存在、該 root 無部分索引、其他 root 正常掃描） |
| `python devtools/history_api_test.py` | **14 tests OK**（原 13 + 新增競態：core 被進入且收到 `expected_root`、`OUTPUT_DIR` 在初始比對後被改到 root B → `409 ROOT_MISMATCH`、`_view_status` 0 呼叫、A/B 同名檔都在、DB status 仍 `ok`、沒有實體刪檔） |
| `node devtools/history_pending_ui_test.mjs` | 51 checks passed（R1 既有，回歸） |
| `node devtools/prompt_integration_contract_test.mjs` | 通過 |
| `node devtools/history_reuse_test.mjs` | 15 tests passed |
| `python -m py_compile server.py history_db.py comfy_lora_paths.py` | 通過 |
| `node --check app.js` | 通過 |
| `git diff --check` | 通過（exit 0；僅既有 LF→CRLF 警告） |

R1 的四項 delete 測試（外部 root 拒絕／同 root 正常進入流程／OUTPUT_DIR 未設定／未授權 root）全部繼續通過。

## R2.4 未執行的測試與原因

- 真實生圖、GPU 長測、正式 7860/8188 呼叫、正式服務驗收：任務禁止／不在範圍。
- 正式 DB migration、正式 localStorage 讀寫、正式圖片實體刪除：明確禁止；全部隔離在 tempDir，刪除以 spy/mock 取代。
- 真實瀏覽器版面／console 檢查：本輪為後端定向修正，`app.js` 未改動，未啟動隔離 UI 實例。

## R2.5 正式服務、DB、圖片、localStorage 是否受影響

**無影響。** 未啟動／停止／重啟或修改正式 Simple UI、ComfyUI、WD14 Worker；未呼叫正式 API；
未建立或修改正式 `history.sqlite3`（再次核對 `%LOCALAPPDATA%\SidSimpleUI` 無任何 `history*` 檔案）；
未讀寫正式 localStorage；未讀寫／搬移／刪除正式使用者圖片。所有寫入只在 temp 目錄。

## R2.6 Git 最終狀態

與 R1.6 相同：`main` / HEAD `b9c25d0` / Remote 不變 / Staged 空 / Ahead-Behind `0 0`。
本輪只修改 `server.py`、`history_db.py`、兩支既有 devtools Python 測試，並新增本節報告內容；
**未執行任何 stage/commit/push/reset/restore/stash/checkout/clean**，未覆蓋既有修改或報告。

## R2.7 尚未解決的風險

1. `expected_root` 比對使用 `normcase(realpath())`；若使用者在刪除驗證期間合法地把輸出資料夾改成另一個等價路徑
   （例如 replaced by junction 指向同一目錄），會被保守拒絕，需重新整理歷史後再試——刻意選擇安全側。
2. `os.walk(onerror)` 讓任何子目錄列舉失敗放棄整個 root；若使用者有少量不可讀子目錄，該 root 本輪完全不更新。
   這是為了避免部分掃描誤標 missing 的取捨，未引入逐目錄降級邏輯。
3. CodeGraph 索引仍過期（Pending Changes 4 Added / 2 Modified）；未 sync，查詢新符號時以原始碼為準。
4. 完整 rescan 對超大歷史庫（>5,000 張）的效能仍未實測（R1.7 既有風險）。

交付後等待 ChatGPT 再次獨立審查；不自行 Git 收尾或正式資料遷移。

---

# ChatGPT 獨立審查補正（R3：隔離瀏覽器 E2E）

> 本節為隔離瀏覽器 E2E 驗收紀錄。§1–§12、R1、R2 全部原樣保留，不刪除、不改寫歷史紀錄。
> 本輪**沒有修改任何產品程式碼**；只建立 temp 資源、啟動隔離服務與 headless Chrome、執行 CDP 操作並保存證據。

## R3.1 目標與範圍

對已通過程式碼與隔離單元測試的歷史圖片資料庫做一次真正瀏覽器環境的隔離 E2E：初始載入、root 確認、35+ 張分頁與 `image_id` 讀圖、Rescan、Pending 恢復重試、軟移除與收尾隔離檢查。不連正式 7860／8188，不生圖、不用 GPU、不碰使用者 Chrome／localStorage／圖片。

## R3.2 開始前狀態（重新查詢，未沿用舊回報）

| 項目 | 實測值 |
|---|---|
| Repo | `C:/ComfyUI/simple_ui` |
| Branch / HEAD | `main` / `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`，Ahead/Behind `0 0` |
| `git status --short` | modified：`AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`index.html`、`server.py`；untracked：`history_db.py`、三支 devtools 測試、四份既有 history 報告、兩份既有 documentation 報告、兩個既有 A/B 目錄、`history-library-p0-implementation.md` |
| Staged / `git diff --check` | 空 / exit 0（僅既有 LF→CRLF 警告） |
| CodeGraph | `up to date`，47 files / 1,631 nodes / 7,201 edges；`Pending Changes: Added 4 / Modified 2`；依指示**未執行 sync** |
| 連接埠 | 7860、8188、7861、18188、18189、9788 全部 free；正式服務未運行 |
| 設備 | Online；Chrome `C:\Program Files\Google\Chrome\Application\chrome.exe`；Node 24.22.1；Python 3.13.15 |

文件與程式碼差異：無影響本輪驗收的差異；以實際程式碼為準。

## R3.3 隔離目錄、連接埠與啟動方式

最終有效 temp 根目錄：`C:\Users\user\AppData\Local\Temp\sid-history-e2e-c3c167b7`（前三次為修正測試腳本/環境而重建，均已停止並保留供比對）。

| 子目錄 | 用途 |
|---|---|
| `appdata` | 隔離 `LOCALAPPDATA`（Simple UI 只在此寫入） |
| `output` | 32 張 root-level + 3 張 `nested/deep/` 合成 PNG（共 35），另有 `e2e-new.png`、`pending-e2e.png` |
| `db` | `history.sqlite3`（唯一測試 DB） |
| `backups` | DB backup |
| `artifacts` | 截圖、`config.json`、`pids.json`、`results.json`、`focus_g.json`、service log |
| `scripts` | mock ComfyUI、DB 唯讀查詢、launcher、E2E driver（均在 temp，不在 repo） |

環境變數：`LOCALAPPDATA=<temp>\appdata`、`SIMPLE_UI_HISTORY_DB=<temp>\db\history.sqlite3`、`SIMPLE_UI_HISTORY_BACKUP_DIR=<temp>\backups`、`SIMPLE_UI_PORT=7861`、`COMFY_OUTPUT_DIR=<temp>\output`、`COMFY_URL=http://127.0.0.1:18188`。

- Mock ComfyUI：temp 內最小 `http.server.ThreadingHTTPServer(("127.0.0.1", 18188))`，提供 `/system_stats`、`/models/loras`、`/object_info/CheckpointLoaderSimple`、`/view`（只讀 temp output 且做 containment）、`/history/*`、`/prompt`；**只監聽 loopback，不連真實 ComfyUI**。
- 隔離 Simple UI：`python C:\ComfyUI\simple_ui\server.py` 以上述 env 啟動於 7861（`-WindowStyle` 由 Python subprocess 控制，PID 記於 `pids.json`）。
- Headless Chrome：`devtools/cdp_lib.mjs::launch()`，獨立 `--user-data-dir`（temp profile）+ `--remote-debugging-port=9788/9789` + `--headless=new`，**不是使用者日常 Chrome profile**；E2E 結束 `chrome.kill()`。
- DB 查證：temp `scripts/e2e_db.py` 以 `file:...?mode=ro` 唯讀查詢，不靠 UI 顯示判斷。

## R3.4 驗收結果（A–H）

| 項目 | 結果 | 證據 |
|---|---|---|
| A 初始載入 | **通過** | 頁面標題正確、歷史庫入口可見、`document.scrollHeight===innerHeight`（900/900）、無橫向捲動；`/api/history/status` 回 200；截圖 `01-initial.png` |
| B Root 確認 | **通過** | UI 顯示 temp output 為「候選（尚未確認）」；DB 查得 `authorized=0, confirmed_at=null`；由 UI 點確認後 DB `authorized=1, readable=1, confirmed_at` 有值；截圖 `02-root-confirmed.png` |
| C 列表與分頁 | **部分通過** | 首頁 30 張、載入更多後 35 張、35 個 image_id 無重複；`nested/deep/e2e_n1.png` 正确索引；所有卡片 src 皆 `/api/history/image/<id>`；reload 後回到相同第一筆。**「上一頁」控制未提供**（UI 只有「載入更多」），改以 reload 重置驗證，列為 UX 落差而非資料錯誤；截圖 `03-list-page1.png`、`04-list-all.png` |
| D 圖片讀取 | **通過** | 燈箱圖片 `naturalWidth=8`，src 為 `http://127.0.0.1:7861/api/history/image/<id>`；Network 中 3 個 image 請求皆 200 `image/png`；沒有任何 response URL 含 `C:\` 或 `file://`；截圖 `05-lightbox.png` |
| E Rescan | **通過** | 初始 35 → UI Rescan 後 36；`nested/deep/e2e-new.png` 正确索引；status 全 `ok`、無 `missing`；既有用《user_meta》（favorite/note/tags）與 generation metadata 前後完全一致；截圖 `06-after-rescan.png` |
| F Pending 恢復與重試 | **失敗（產品缺陷）** | localStorage 確實恢復 1 筆（F1 通過），但 UI 沒有「尚未正式存入歷史庫」提示（F2 失敗）；點重試後 DB `generation_id=e2e-pending-1` 仍 0 筆（逾時），且前端副本被清空為 `[]`。詳見 R3.6 |
| G 軟移除 | **通過（含 2 項檢驗腳本誤判已澄清）** | UI 點 `×` 後 DB status=`removed`、檔案仍在、user_meta 不變；histBar 即時 30→29；已開啟的 modal 仍顯示舊卡片，重新開啟變 29（`focus_g.json`）。`e2e-new.png` 實際存在於 `nested/deep/`（G3 原先查錯目錄）；截圖 `08-soft-remove.png` |
| H 收尾檢查 | **通過** | 最終 DB：total 36、ok 35、removed 1、generation 36、pending 0；正式 `%LOCALAPPDATA%\SidSimpleUI` 無任何 `history*`；所有測試程序已關閉（見 R3.8） |

彙總：33 項檢查中 27 通過、6 不通過；其中 4 項屬 F（同一產品缺陷）、1 項 C8（未實作的上一頁）、1 項 G5（modal 更新落差，資料正確）。Console errors **0**、page exceptions **0**、failed requests **0**、HTTP >=400 的 API response **0**（共 157 筆 API response）。

## R3.5 Console／Network／截圖 artifacts 路徑

所有產物保留在 `C:\Users\user\AppData\Local\Temp\sid-history-e2e-c3c167b7\artifacts\`：

- `results.json`：33 項檢查、console/page/failed requests、157 筆 API response、最終 DB counts
- `focus_g.json`：G3/G5 追查結果
- `config.json`、`pids.json`、`logs/ui.out`、`logs/mock.out`
- 截圖：`01-initial.png`、`02-root-confirmed.png`、`03-list-page1.png`、`04-list-all.png`、`05-lightbox.png`、`06-after-rescan.png`、`07-pending-retry-failed.png`、`08-soft-remove.png`

## R3.6 產品缺陷與證據（未修程式碼）

**缺陷：`ui.historyPending` 在真實頁面初始化時必定被清空，Pending 恢復與重試完全失效。**

- 位置：`app.js` 第 55–59 行在 `try` 內呼叫 `hpLoad(S.histPending)`，但 `HISTORY_PENDING_CAP` 於第 64 行才以 `const` 宣告；`hpLoad()` 在第 68 行讀取它。函式在常數初始化前被呼叫，落入暫時死區（TDZ）拋 `ReferenceError`，被 `catch (e) { S.histPending = []; }` 吞掉。
- 瀏覽器證據：F1 localStorage 有 1 筆合法 pending；F2 `#histBar .hist-note` 為空字串（UI 不知道有待保存紀錄）；點 `#histRetry` 後 DB `generation_id=e2e-pending-1` 仍 0 筆（F-step timeout），F4 顯示 localStorage 被寫成 `[]`（前端副本被靜默丟棄）。
- 與既有測試的差異：`history_pending_ui_test.mjs` 是抽取 `HISTORY_PENDING_START…END` 區段單獨執行，在那個區段裡常數已定義，因此沒有覆蓋「IIFE 真正初始化順序」。這是測試盲點。
- 依任務指示**沒有修改 `app.js`**，只記錄證據，交 ChatGPT 審查。

## R3.7 正式服務、DB、圖片、localStorage 是否受影響

**無影響。** 正式 7860／8188 開始前即為 free，全程未連線、未啟動／停止／重啟正式 Simple UI、ComfyUI 或 WD14 Worker；未建立或修改正式 `history.sqlite3`（收尾再次核對 `%LOCALAPPDATA%\SidSimpleUI` 無 `history*`）；未讀寫正式 localStorage（Chrome 使用獨立 temp profile）；未讀取、複製、移動或刪除任何正式圖片（所有合成檔只在 temp output）。專案程式碼與既有報告未修改。

## R3.8 程序是否已關閉

是。Mock ComfyUI PID 9348、隔離 Simple UI PID 8336 已 `Stop-Process`；headless Chrome 由各 CDP 腳本 `chrome.kill()` 關閉。收尾確認 7860、8188、7861、18188、9788、9789 六個 port 全部 free。

## R3.9 Git 最終狀態

與 R2.6 相同：`main` / HEAD `b9c25d0` / Remote 不變 / Staged 空 / Ahead-Behind `0 0`；modified/untracked 清單同 R3.2。**未執行任何 Git stage/commit/push/reset/restore/stash/checkout/clean**，未覆蓋既有修改或報告。

## R3.10 未解決風險與需 ChatGPT 特別審查

1. **R3.6 的 TDZ 缺陷**需修正 `app.js` 初始化順序（把常數定義移到使用之前，或讓 `hpLoad` 用固定字面值 50）；修正後應補一個「真實 IIFE 初始化順序」的 E2E／unit 測試，而不是只抽區段。
2. C8：歷史庫 UI 沒有「上一頁」控制，只能 reload 重置；是否需要補上一頁按鈕屬 UX 決策。
3. G5：已開啟的歷史 modal 在軟移除後不會即時重繪，需重新開啟才更新；資料與 histBar 正確。
4. 本輪只做單一解析度（1440×900）與 mock ComfyUI；未做窄視窗量測、真實 ComfyUI metadata 或大量圖片效能。
5. CodeGraph 仍有 `Pending Changes: Added 4 / Modified 2`；依指示未 sync。

交付後等待 ChatGPT 直接審查報告、截圖、測試證據與實際程式碼；不自行宣告正式啟用或結案。

---

# ChatGPT 獨立審查補正（R4：Pending 初始化與隔離驗收）

> 本節為 R4 修正紀錄。§1–§12、R1、R2、R3 全部原樣保留，不刪除、不改寫歷史紀錄。

## R4.1 修正前問題與根因

R3 E2E（報告 R3.6）發現：`app.js` 在 IIFE 初始化時，第 55–59 行的 `try` 內呼叫 `hpLoad(S.histPending)`，但 `HISTORY_PENDING_CAP` 原本在第 64 行才以 `const` 宣告，`hpLoad()` 在第 68 行讀取它。函式在常數初始化前執行，落入 TDZ 拋 `ReferenceError`，被 `catch (e) { S.histPending = []; }` 吞掉。結果：

- localStorage 的 `ui.historyPending` 還在，但記憶體中的 `S.histPending` 被改成空陣列；
- UI 不顯示「尚未正式存入歷史庫」提示；
- 按重試時沒有任何前端暫存被送入 ingest；
- `retryHistoryPending()` 最後 `saveJSON("ui.historyPending", [])` 把原始持久化資料覆蓋成空陣列，尚未入庫的紀錄靜默遺失。

既有 `history_pending_ui_test.mjs` 只抽取 `HISTORY_PENDING_START…END` 區段單獨執行，在那個區段裡常數已定義，因而漏掉完整 IIFE 的初始化順序（測試盲點）。

## R4.2 修改檔案與具體位置

| 檔案 | 位置與變更 |
|---|---|
| `app.js` | 在 `const S = {` **之前**新增 `const HISTORY_PENDING_CAP = 50;`（含註解：必須在任何讀取它的函式呼叫前完成初始化）；從原 `HISTORY_PENDING_START` 區段移除舊的常數宣告。把原本單一 `try/catch` 拆成兩段：`hpLoad` 的 catch **保留原始讀取內容、不指派 `[]`、不寫回 localStorage**；migration marker 的 catch 只處理 marker，不碰 pending。其餘 `hpLoad`/`hpPush`/`hpWarn`、`retryHistoryPending`、`indexed`/`pending_root`/失敗語意、50 筆上限與 generation_id/payload 排序完全不變。 |
| `devtools/history_pending_ui_test.mjs` | 舊的兩處抽區段建立函式改為在前面補上從原始碼抓到的 `const HISTORY_PENDING_CAP = 50;`；新增「完整 IIFE 初始化順序」的可執行測試（R4-A/B 共 6 項）。 |

`server.py`、`history_db.py`、`index.html`、`app.css` 與三份舊報告本輪未改動。

## R4.3 修正後初始化順序

1. `loadJSON`/`saveJSON` 定義。
2. `const HISTORY_PENDING_CAP = 50;`（已初始化）。
3. `const S = {...}`，其中 `histPending: loadJSON("ui.historyPending", [])` 從 localStorage 讀取原始內容。
4. `try { S.histPending = hpLoad(S.histPending); } catch { /* 保留原值 */ }`。
5. `try { marker → S.histMigrateDone } catch { /* 不碰 pending */ }`。
6. `HISTORY_PENDING_START` 區段的 `hpLoad`/`hpPush`/`hpWarn` 定義（不再重複宣告常數）。
7. 之後才是 API/UI 函式與 `init()`。

關鍵資料保護：任何初始化例外都不再把 `S.histPending` 改成空陣列，也不會 `saveJSON` 覆寫原始 localStorage；無效資料只在記憶體安全降級。

## R4.4 新增測試與實際執行結果

新測試直接把 `app.js` 從 `(function () {` 到 `/* ── 小工具` 的原始碼放進 `new Function`，注入 document/window/localStorage/fetch/JSON stub，並 `return { S, hpLoad, HISTORY_PENDING_CAP }`，**真正執行完整 IIFE 初始化路徑**，不是只做字串比對。

| 命令 | 結果 |
|---|---|
| `node devtools/history_pending_ui_test.mjs` | **57 checks passed**（原 51 + R4 六項：完整初始化無 TDZ 且 2 筆原本 Pending 正確載入；初始化不改寫 localStorage 原始字串；60 筆仍留最新 50；非 Array 安全降級但不覆寫原始資料；以 Proxy 模擬 `hpLoad` 例外時保留原始讀取內容而非 `[]`；marker 損壞不影響 Pending 恢復） |
| `python devtools/history_db_test.py` | 29 tests OK |
| `python devtools/history_api_test.py` | 14 tests OK |
| `node devtools/prompt_integration_contract_test.mjs` | 通過 |
| `node devtools/history_reuse_test.mjs` | 15 tests passed |
| `python -m py_compile server.py history_db.py comfy_lora_paths.py` | 通過 |
| `node --check app.js` | 通過 |
| `git diff --check` | exit 0（僅既有 LF→CRLF 警告） |

## R4.5 E1–E4 隔離瀏覽器驗收結果

最終有效 temp 根目錄：`C:\Users\user\AppData\Local\Temp\sid-history-r4-e2e-a7b71a4e`（前兩次因測試腳本未重新載入頁面而重建，均已關閉並保留供比對）。

環境隔離（每次啟動前重新確認）：`LOCALAPPDATA`、`SIMPLE_UI_HISTORY_DB`、`SIMPLE_UI_HISTORY_BACKUP_DIR`、`COMFY_OUTPUT_DIR` 全部指向 temp；`SIMPLE_UI_PORT=7861`、`COMFY_URL=http://127.0.0.1:18188`；Mock ComfyUI 只監聽 `127.0.0.1:18188`；Chrome 使用 temp 內固定 `--user-data-dir=<temp>\chrome-profile` + `--remote-debugging-port=9790` + `--headless=new`，**不是使用者日常 profile**。正式 7860/8188 全程 free。

| 項目 | 結果 | 證據 |
|---|---|---|
| E1 Pending 恢復 | **通過** | 在隔離 Chrome 寫入 1 筆 `e2e-r4-ok`；`chrome.kill()` 後以同一 profile 重啟、重新載入 UI；localStorage 原字串完全不變，`S.histPending` 恢復 1 筆且 generation_id/payload(seed=21) 正確；UI 顯示「1 筆生成紀錄尚未正式存入歷史庫」。截圖 `e1-01-before-restart.png`、`e1-02-after-restart.png` |
| E2 重試成功 | **通過** | 由 UI 按重試；`/api/history/ingest` 200；SQLite `generation_id=e2e-r4-ok` 有 1 列（`6b17a247bb0fbc07e74475a2`）；前端副本移除為 `[]`。截圖 `e2-retry-success.png` |
| E3 重試失敗 | **通過** | 以頁面內 fetch mock 讓 ingest 回 503（模擬 API 失敗）；重試後前端 Pending 原資料完整保留、DB 查無 `e2e-r4-fail`、UI 仍顯示尚未保存；還原 fetch 並重新載入後 Pending 再度恢復。之後讓該筆正常入庫（DB 1 列）。截圖 `e3-retry-failed.png` |
| E4 重複重試 | **通過** | 對同一 `e2e-r4-ok` 再寫入前端暫存、重新載入、連續按兩次重試；DB 仍只有 1 列，前端暫存為空，兩邊一致。截圖 `e4-duplicate-retry.png` |

彙總：**12/12 通過，0 失敗**；Console errors 0、page exceptions 0、failed requests 0、HTTP >=400 的 API response 0。

## R4.6 截圖與 artifacts 路徑

`C:\Users\user\AppData\Local\Temp\sid-history-r4-e2e-a7b71a4e\artifacts\`：

- `r4_results.json`：12 項檢查、localStorage 前後、DB 查詢、console/page/failed requests、API responses
- 截圖：`e1-01-before-restart.png`、`e1-02-after-restart.png`、`e2-retry-success.png`、`e3-retry-failed.png`、`e4-duplicate-retry.png`
- `config.json`、`pids.json`、`logs/ui.out`、`logs/mock.out`
- temp `scripts/`：`r4_e2e.mjs`、`mock_comfy.py`、`e2e_db.py`、`launch.py`

## R4.7 localStorage 與 SQLite 實際查證

- E1：`ui.historyPending` 原始 JSON 字串在瀏覽器重啟前後完全相同（未覆寫、未清空）。
- E2：`generation_id=e2e-r4-ok` → DB `{"count":1,"images":["6b17a247…"]}`；前端 `[]`。
- E3：失敗時 `ui.historyPending` 仍為 `[{"generation_id":"e2e-r4-fail",…}]`，DB count 0；重載後仍恢復。
- E4：重複重試後 `e2e-r4-ok` DB count 仍 1；前端 `[]`。
- 最終 DB：`total 2 / ok 2 / generation 2 / pending(indexed)=2 / missing 0`。

## R4.8 測試程序關閉結果

已 `Stop-Process` 隔離 Mock ComfyUI PID 6368、隔離 Simple UI PID 11392；headless Chrome（固定 profile / port 9790）已 kill。收尾確認 7860、8188、7861、18188、9790 全部 free。

## R4.9 正式服務及資料是否受影響

**無影響。** 未啟動／停止／重啟或修改正式 Simple UI、ComfyUI、WD14 Worker；未連正式 7860/8188；未建立或修改正式 `history.sqlite3`（收尾再次核對 `%LOCALAPPDATA%\SidSimpleUI` 無任何 `history*`）；未讀寫正式 localStorage（所有瀏覽器操作都在 temp profile）；未讀取／搬移／刪除正式使用者圖片。

## R4.10 Git 最終狀態

`main` / HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` / Remote 不變 / Staged 空 / Ahead-Behind `0 0`；modified/untracked 清單與 R3.2 相同（本輪只修改 `app.js`、`history_pending_ui_test.mjs` 並更新本報告）。**未執行任何 Git stage/commit/push/reset/restore/stash/checkout/clean**。

## R4.11 未解決問題與風險

1. R3 遗留的 C8（無上一頁按鈕）與 G5（已開啟 modal 不即時重繪）不在本任務範圍，仍未處理。
2. 初始化例外現在保留原始資料於記憶體，但若原始 localStorage 是有效性不佳的 JSON 結構，`hpLoad` 會回 `[]`（安全降級），此設計刻意不覆寫持久化字串；若需提示使用者資料異常，屬未來 UX 決策。
3. CodeGraph 仍有 `Pending Changes: Added 4 / Modified 2`；依指示未 sync。
4. 本輪 E2E 只做單一解析度與 mock ComfyUI；未做窄視窗量測或真實 ComfyUI metadata。

交付後等待 ChatGPT 直接獨立審查；不自行 Git 收尾。
