# 歷史圖片資料庫架構瘦身設計 — SQLite 單一真相

- 任務代號：`history-library-architecture-slim-design`
- 日期：2026-11-28
- 性質：**唯讀調查 + 架構設計**。本報告是唯一新增檔案；未修改程式碼、測試、設定、既有報告或使用者資料；未建立 DB、未讀寫 localStorage、未掃描圖片、未呼叫正式 API、未執行 Git 寫入。
- 定位：本報告是 `history-library-architecture-design.md`（§1–§21.17，3,186 行）的**精簡替代方案**，供後續 P0 直接實作參考。舊報告保留為歷史設計與審查紀錄，**不必逐條重寫**；與本報告衝突時，以本報告為準。
- **補正版本：2026-11-28（四項設計缺口）**：依 ChatGPT 後續審查，新增「ChatGPT 獨立審查補正（四項設計缺口）」章節，處理 pending ingestion、輸出根確認、舊圖 PNG metadata 重新索引、索引移除與 user_meta 生命週期。原有 §1–§13 完整保留；衝突時以補正章節為準。

> 標記：`[F]` 已由目前程式碼／官方 API 契約確認；`[I]` 依現況提出的設計建議；`[U]` 需後續實作、測試或使用者確認。

---

## 1. 現況：實際生成與歷史流程

### 1.1 生成流程 `[F]`

`app.js::generate()`（`:952–1110`）：

1. `Tags.syncFromStorage()` → 檢查 ckpt → `snapshotNow()`；
2. `snap.seed = readSeed()`（`app.js:354`），空白／非數字在 `readSeed()`（`:3397–3402`）回 `-1`；
3. `app.js:1001–1003` 把 `-1` 或無效值正規化為實際 seed，`S.seedUsed = seed`，之後 `o.seed` 用正規化值；
4. `fileTag = crypto.randomUUID()`，失敗時 fallback 為時間＋亂數（`:987–989`）；
5. `wf(o)`（`:801–815`）建立固定 workflow：`1` CheckpointLoaderSimple、`2/3` CLIPTextEncode、`4` EmptyLatentImage、`5` KSampler（`dpmpp_2m`/`karras`）、`6` VAEDecode、`7` SaveImage，prefix 為 `"ui_" + o.fileTag`；
6. `POST /comfy/prompt` → `waitFor(pid)` 輪詢 `/comfy/history/<pid>` → 讀 `hist.outputs["7"].images`（`:1063`）；
7. 每張輸出轉成 gallery item（`:1067–1079`）：`{url, filename, seed, w, h, sel, extra, neg, prompt, loras, at}`。

`snapshotNow()`（`:328–357`）還包含 `posHash / promptModel / entries / snapshotEntries / effective / negativeEntries / effectiveNegative / negativeParse / ckpt / steps / cfg / n`，但 gallery 只保存其中一部分；**後端完全不知道這些內容**。

### 1.2 歷史保存現況 `[F]`

- `ui.gallery` 存 localStorage（`loadJSON/saveJSON`，`:20–26`）；載入 `slice(0,24)`（`:49`），生成後 `[...items, ...S.gallery].slice(0,24)`（`:1082`）。第 25 張起的舊紀錄靜默消失。
- `subfolder`/`type` 只藏在 `url` query；`itemQuery()`/`fileKey()`（`:75–84`）解析。
- 沒有 `/api/history`；後端只有 `/api/check`（`server.py:2106–2146`，只查前 60 筆）與 `/api/delete`（`:2179–2293`，路徑邊界 + `/view` SHA-256 + 回收筒）。
- `syncGallery()`（`:1213–1269`）遇 `comfy:false` 不刪任何紀錄；圖片載入失敗先隱藏再同步。
- ComfyUI `SaveImage` 預設寫 PNG `prompt`/`workflow` metadata（上游 `nodes.py:1702–1720`），但本專案前端從不讀取；使用者是否停用 metadata 為 `[U]`。

### 1.3 輸出目錄與讀圖 `[F]`

- Simple UI `OUTPUT_DIR` 由 `COMFY_OUTPUT_DIR` 或 `%LOCALAPPDATA%\SidSimpleUI\output_dir.txt` 而來（`:342–372`、`:464–545`），驗證絕對路徑、存在、可讀寫、非根目錄、不在 Repo、不與 WD14_TMP 重疊。
- `/comfy/view` 是純代理（`:1731–1750`），ComfyUI 自己從 `folder_paths.get_directory_by_type(type)` 決定目錄（上游 `server.py:630–644`）；**與 Simple UI `OUTPUT_DIR` 不保證一致**。
- `start_comfy()`（`:1339–1396`）會在 Popen 前附加 `--output-directory OUTPUT_DIR`；Popen 回傳值未保存，`_start_lock` 是 process-local；成功與否以 `comfy_up()`（`port_open`）判斷。
- AGENTS 已記錄 Windows 可能同時存在多個 server.py（`C:\ComfyUI\AGENTS.md:227–248`），這是維運問題，不是歷史DB的架构問題。

---

## 2. 舊架構的複雜度問題與本次移除的機制

前幾輪設計（舊報告 §21.4–§21.17）逐步加入：JSONL append-only journal、跨 session `Global\` mutex、writer fence、writer thread supervisor、durable spawn intent、launch mutex、process identity tuple、無限擴充的 crash matrix。

逐項以四個問題檢視 `[I]`：

| 機制 | 解決什麼真實問題 | 不採用的後果 | 更簡單替代 | 值得嗎？ |
|---|---|---|---|---|
| JSONL journal | SQLite COMMIT 崩潰後補回事件 | 單機個人 DB，最壞少一筆索引，下次掃描可補 | SQLite transaction + 下一次重新索引 | 否 |
| Global mutex / fence | 多行程同時 append JSONL | 改由 SQLite `BEGIN IMMEDIATE` 序列化，本來就跨行程 | `busy_timeout` + 單一 transaction | 否 |
| writer thread supervisor | thread 死亡後接手 | 沒有獨立 writer thread，就沒有這個問題 | 無 | 否 |
| durable spawn intent / launch mutex | 誰 spawn 了 ComfyUI | 歷史DB不需要知道；輸出根用「已設定且可讀」判斷，其餘提示使用者 | 不碰啟動器 | 否 |
| process identity / PID reuse | 證明 listener 是本次 child | 不自動確認 root，讓使用者選即可 | 使用者確認 | 否 |
| 無限 crash matrix | 理論性崩潰窗口 | 真實使用者場景是單機、少數行程 | 備份 + 重新索引 + 明確錯誤訊息 | 否 |

**明確不再採用**：JSONL 第二真相、SQLite 外 event log、writer fence／Global mutex／writer thread supervisor、durable spawn intent／launch mutex／PID identity supervisor、Native handle-relative traversal 作為 P0 前置條件、無限 crash matrix。

保留但簡化：SQLite WAL、交易、約束、備份、欄位級 user_meta 遷移概念、讀圖路徑邊界。

---

## 3. 精簡架構總覽

```mermaid
flowchart LR
  A[app.js generate] --> B[ComfyUI SaveImage]
  B --> C[hist.outputs 7 images]
  C --> D[POST /api/history/ingest]
  D --> E[(SQLite history.sqlite3)]
  E --> F[GET /api/history 分頁]
  F --> G[歷史列表 / 燈箱]
  E --> H[GET /api/history/image/id]
  H --> I[/comfy/view 或授權 root 讀圖]
  J[使用者手動重新掃描] --> E
  K[ui.gallery 一次性遷移] --> E
  L[SQLite Backup API] --> M[(backup/*.sqlite3)]
```

**四條原則 `[I]`**

1. SQLite 是索引／metadata／使用者資料的唯一真相；圖片本體留在檔案系統，不進 BLOB。
2. 一次生成 = 一個 SQLite transaction；失敗就回報並可重試，不另建 journal。
3. 前端只傳 `image_id`；後端自己查 DB 決定檔案位置。
4. 輸出根不確定時停下自動索引並提示使用者，不猜、不改 ComfyUI 啟動器。

---

## 4. SQLite 設定與 schema 草案

### 4.1 必要設定 `[F/I]`

```sql
PRAGMA journal_mode = WAL;        -- 讀寫並發；本機單檔即可
PRAGMA synchronous = NORMAL;      -- 兼顧安全與速度；備份仍独立
PRAGMA foreign_keys = ON;         -- 每條連線都要設，SQLite 不持久化
PRAGMA busy_timeout = 5000;       -- 短暫多行程競爭時等待，不自建 mutex
```

理由：SQLite 的寫鎖本身跨行程，`BEGIN IMMEDIATE` + `busy_timeout` 已足以處理本專案「少數 server.py／短時間寫入」的實際競爭；WAL 讓歷史列表讀取不擋 ingest。

### 4.2 表格 `[I]`

```sql
CREATE TABLE IF NOT EXISTS schema_meta (
  version INTEGER PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS history_roots (
  root_id       TEXT PRIMARY KEY,
  display_name  TEXT NOT NULL,
  path_real     TEXT NOT NULL UNIQUE,
  source_type   TEXT NOT NULL CHECK (source_type IN ('ui_output','user_added')),
  authorized    INTEGER NOT NULL CHECK (authorized IN (0,1)),
  readable      INTEGER NOT NULL CHECK (readable IN (0,1)),
  writable      INTEGER NOT NULL CHECK (writable IN (0,1)),
  delete_allowed INTEGER NOT NULL CHECK (delete_allowed IN (0,1)),
  status        TEXT NOT NULL CHECK (status IN ('active','offline','invalid')),
  last_scan_at  INTEGER,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
  image_id      TEXT PRIMARY KEY,
  root_id       TEXT NOT NULL REFERENCES history_roots(root_id) ON DELETE RESTRICT,
  rel_path      TEXT NOT NULL,
  location_key  TEXT NOT NULL UNIQUE,
  filename      TEXT NOT NULL,
  file_size     INTEGER,
  mtime_ns      INTEGER,
  width         INTEGER,
  height        INTEGER,
  format        TEXT,
  created_at    INTEGER,
  indexed_at    INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'ok'
                  CHECK (status IN ('ok','missing','duplicate','offline')),
  content_sha256 TEXT,
  meta_level    TEXT NOT NULL DEFAULT 'none'
                  CHECK (meta_level IN ('none','partial','full'))
);
CREATE INDEX IF NOT EXISTS idx_images_order
  ON images(created_at DESC, image_id);

CREATE TABLE IF NOT EXISTS generation (
  image_id      TEXT PRIMARY KEY REFERENCES images(image_id) ON DELETE CASCADE,
  generation_id TEXT NOT NULL,
  prompt        TEXT,
  prompt_present INTEGER NOT NULL CHECK (prompt_present IN (0,1)),
  neg           TEXT,
  neg_present   INTEGER NOT NULL CHECK (neg_present IN (0,1)),
  extra_raw     TEXT,
  extra_present INTEGER NOT NULL CHECK (extra_present IN (0,1)),
  sel_json      TEXT,
  sel_present   INTEGER NOT NULL CHECK (sel_present IN (0,1)),
  prompt_model_json TEXT,
  seed          INTEGER,
  steps         INTEGER,
  cfg           REAL,
  sampler       TEXT,
  scheduler     TEXT,
  ckpt          TEXT,
  width         INTEGER,
  height        INTEGER,
  batch_size    INTEGER,
  loras_json    TEXT,
  loras_present INTEGER NOT NULL CHECK (loras_present IN (0,1)),
  meta_source   TEXT NOT NULL,
  raw_graph_json TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_generation_job
  ON generation(generation_id);

CREATE TABLE IF NOT EXISTS user_meta (
  image_id      TEXT PRIMARY KEY REFERENCES images(image_id) ON DELETE CASCADE,
  favorite      INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0,1)),
  hidden        INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1)),
  tags_json     TEXT NOT NULL DEFAULT '[]',
  note          TEXT NOT NULL DEFAULT '',
  source_label  TEXT,
  version       INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL
);
```

**欄位說明 `[I]`**

- `location_key = root_id + "\u241F" + normalize_rel_path(rel_path) + "\u241F" + 'output'`，Windows 大小寫不敏感比較用 `casefold`，分隔符統一 `/`。
- `*_present` 三個值語意：`0`＝欄位不存在，`1` 且值 `NULL/''`＝明確空值，`1` 且有值＝有內容。**缺欄位不可轉成空值**。
- `meta_source`：`ui_ingest` / `png_prompt_graph` / `legacy_localstorage` / `scan_basic` / `manual`。`meta_level` 只是給 UI 的粗略標記，能力判斷以欄位是否存在為準。
- `loras_json` 保存 `loraSnapshot()` 完整陣列（含 `personalTriggers`/`autoTrigger`/`noTriggerNeeded`）；`loras_present=0` 代表舊資料缺欄位，重用時「保留目前 LoRA」；`1` 且 `[]` 代表可明確清空。
- `content_sha256` 可為 NULL，只在去重／刪除驗證時惰性計算；不要求首次索引就讀完整檔案。
- 不建立 `meta_field_values` 多版本表；重新掃描只更新技術欄位，不覆寫 `user_meta`，不把推導值蓋回原始 snapshot。

---

## 5. 生成完成到寫入歷史

```mermaid
sequenceDiagram
  participant U as 使用者
  participant A as app.js
  participant C as ComfyUI
  participant S as server.py
  participant D as SQLite

  U->>A: 按生成
  A->>A: snapshotNow + seed 正規化 + fileTag
  A->>S: POST /comfy/prompt
  S->>C: 代理
  C-->>A: 進度 + history outputs 7 images
  A->>A: 顯示結果（不受 DB 影響）
  A->>S: POST /api/history/ingest (images[] + snapshot + actual params)
  S->>S: 解析 root_id、驗證檔案存在
  S->>D: BEGIN IMMEDIATE：images + generation + user_meta 初始化
  D-->>S: COMMIT
  S-->>A: image_ids
  A->>A: 更新歷史列表
```

**寫入契約 `[I]`**

1. `images[]` 逐張一筆；共用 `generation_id`（`genId`）與 `actual_generation.seed`。
2. 前端提交的 `seed/steps/cfg/ckpt/w/h/n/loras` 必須取自實際送進 `wf()` 的 `o`，不是原始 `snap.seed`。
3. 後端解析 `root_id`：只用已授權且可讀的 `history_roots`；無法解析 → 回 `200 {status:"pending_root", warnings}`，snapshot 原文保存在DB的 pending 欄或前端 `ui.historyPending`，**不猜路徑**。
4. 單筆 ingest 在一個 SQLite transaction；成功才算已索引。

**失敗處理 `[I]`**

| 情況 | 處理 |
|---|---|
| 圖片已生成、DB 寫入失敗 | 結果照常顯示；前端保留小量 `ui.historyPending`（最多 50 筆）重試；仍失敗則下次「重新整理歷史」補基本紀錄（無 metadata） |
| DB 有紀錄、檔案不存在 | 標 `status='missing'`，UI 隱藏卡片；不刪紀錄、不刪圖 |
| 重複索引 | `location_key` UNIQUE → upsert 技術欄位，不新增列，`user_meta` 不動 |
| 輸出目錄變更 | 舊 root 標 `offline`；新 root 需使用者授權後才掃描；舊紀錄保留 |
| 非正常關閉 | 下次啟動只做溫和檢查（DB integrity + 最近 ingest 狀態），不自動全掃；需要時手動重新掃描 |
| 使用者重新載入 | 直接從 SQLite 分頁讀取，不再受 24 筆限制 |

**吊詭但重要的區分 `[I]`**：「圖片成功生成」≠「已索引」；「有索引」≠「有完整 metadata」。UI 應分別標示 `meta_level`，不讓使用者誤以為舊圖一定有 Prompt。

---

## 6. 重新索引與遷移

### 6.1 手動重新掃描 `[I]`

`POST /api/history/rescan` 只掃 `authorized=1` 且 `status=active` 的 roots，批次處理（例如每批 100–200 檔），可中斷、可續扫。對每個檔案：

- 計算 `location_key`，已存在 → 更新 size/mtime/status，不碰 metadata 與 user_meta；
- 不存在 → 插入基本紀錄（`meta_level='none'`），不讀整圖、不強制算 hash；
- 遇到 symlink／junction 逃逸 → 跳過並記錄，不讀取；
- 不刪除任何圖片或紀錄。

### 6.2 `ui.gallery` 遷移 `[I]`

- 新 API `POST /api/history/migrate` 接受前端傳来的 gallery 陣列（後端不讀 localStorage）；
- 以 `legacy_fingerprint = filename|subfolder|type|seed|at` 做 UNIQUE upsert，可重複執行；
- 保留 `ui.gallery` 原樣、繼續寫入（舊 UI 相容），不清空、不改格式；
- `neg`/`loras`/`sel`/`extra` 的缺欄位用 `*_present=0`，不轉空值；
- 遷移前先備份 SQLite（`Backup API`），失敗就 rollback，重跑幂等。

### 6.3 user_meta 欄位級遷移 `[I]`

保留 R2/R3 的正確部分，但**不再需要 JSONL migration event**：直接在同一個 DB transaction 內，對每個 `(image_id, field_name)` 檢查是否已有值；有則略過，無則寫入並設 `version=0`。`updated_at` 較新者勝，不覆蓋較新的使用者修改。多欄位同一 transaction，失敗全 rollback。

---

## 7. 圖片讀取安全邊界

**前端只傳 `image_id`；後端自行解析 `[I]`**

1. 由 `images.image_id` 查 `root_id + rel_path`；查不到回 404。
2. 重新讀取 `history_roots.path_real` 與 `status`；`offline/invalid/authorized=0` → 拒絕。
3. 拒絕 `..`、絕對路徑、磁碟機前綴、UNC、ADS(`:`)、控制字元；分隔符正規化為 `/`。
4. `full = realpath(join(root_real, rel_path))`，`commonpath([root_real, full]) == root_real` 才繼續；逃逸回 403。
5. 限制副檔名與 magic bytes（png/jpg/webp/gif），`isfile()` 才開；MIME 白名單 + `X-Content-Type-Options: nosniff`。
6. 沒有 Pillow 時不產縮圖，直接回原圖並由前端 CSS 限制尺寸；不影響基本讀圖。

**威脅模型說明 `[I]`**：這是本機個人應用，攻擊面是「前端被操縱傳入任意路徑」與「索引內容被竄改」。上述檢查直接封閉這兩類。Windows symlink/junction 在 check 與 open 之間的理論 TOCTOU 仍存在 `[U]`，但不需要因此停用整個歷史功能；若某 root 含 reparse point 或無法驗證，拒絕該 root 即可，其餘 root 正常運作。不 fallback 到未驗證的 `open(path)`。

---

## 8. API 草案

所有寫入沿用 `X-SimpleUI: 1` + Origin 同 host 守衛（`server.py:1873–1884`）；回應沿用 `_json()` 的 `{ok, code, error}` 格式。

| Method | Path | 說明 |
|---|---|---|
| GET | `/api/history?cursor=&limit=&q=&from=&to=&favorite=` | 分頁列表；cursor 用 `(created_at, image_id)` |
| GET | `/api/history/status` | DB 版本、筆數、roots 狀態、是否需要重新掃描 |
| GET | `/api/history/<id>` | 詳情 + 各欄位存在狀態 |
| GET | `/api/history/image/<id>?thumb=256` | 安全讀圖／縮圖 |
| POST | `/api/history/ingest` | 生成完成寫入 |
| POST | `/api/history/rescan` | 手動重新索引 |
| GET / POST | `/api/history/roots` | 列出／新增授權來源（只要求可讀） |
| POST | `/api/history/user-meta` | 收藏／隱藏／標籤／備註（樂觀 version） |
| POST | `/api/history/<id>/remove` | 只移除索引，不碰圖片 |
| POST | `/api/history/<id>/delete` | 需確認 + 既有 `/api/delete` 全部檢查 |
| POST | `/api/history/migrate` | 舊 gallery 遷移 |

`server.py` 只有 `do_GET`/`do_POST`（`:1792/1837`），因此全部寫入都用 POST，不引入 PATCH/DELETE。

---

## 9. 與現有功能的相容性

| 項目 | 做法 |
|---|---|
| 單屏、單一生成主動作 | 歷史庫放抽屜／modal，不改變主畫面 |
| `ui.gallery` 格式 | 不改、不清空；舊 UI 仍可讀 |
| `ui.extra` / `sel` / `combos` / `adult` | 完全不改；不回讀舊 `pos` |
| Model B 分類套用 | `caPlanApply`（`app.js:1636–1689`）不變；新增「增量加入」用 `Tags.addTags()`，不改 Model B |
| 重用語意 | `loras:[]` 清空、缺欄位保留、`neg` 缺欄保留，沿用 `buildReusePlan()`（`:1330–1360`） |
| `/api/check` 60 上限 | 新歷史列表改走 DB，不再依賴前端批次 check |
| 刪除 | 沿用路徑邊界 + `/view` SHA-256 + 回收筒（`server.py:2179–2293`） |
| WD14 | 選用功能，本設計不依賴它 |

---

## 10. 分階段實作

| 階段 | 範圍 | 修改檔案 | 驗收 |
|---|---|---|---|
| P0 | SQLite schema + WAL/backup + roots + ingest + 安全讀圖 + gallery 遷移 + 分頁列表 | 新增 `history_db.py`；`server.py` 加路由；`app.js` 接 ingest／列表；`index.html`/`app.css` 抽屜 | 生成後 DB 有紀錄；超過 24 筆可瀏覽；缺 metadata 圖可見；舊 gallery 可遷移；0 console error |
| P1 | 搜尋／日期篩選、WD14 從歷史圖發起、增量加入、完整還原 | `app.js`、`history_db.py` | 搜尋正確；增量加入不覆蓋 sel；Model B 回歸通過 |
| P2 | 收藏／備註 UI、來源管理、版本關聯、 backup/export | `app.js`、`server.py` | user_meta 不被重掃覆蓋；來源可停用；刪除需確認 |

**測試重點 `[I]`**：`node --check` / `python -m py_compile`；mock ComfyUI 的 API 測試；SQLite schema 與約束測試；缺欄位／空值／`loras:[]` 資料契約測試；大量合成歷史圖的分頁與 lazy loading；真實瀏覽器的版面不捲動與 console 0 錯誤。不需要停止正式服務或真實 GPU。

---

## 11. 仍存在的實際 blocker 與未確認事項

**架構 blocker `[I]`：無。** 本次移除的機制原本就是為了解決被過度放大的理論風險；SQLite 單一真相可直接進入 P0。

**仍需確認 `[U]`**

1. 正式環境的 ComfyUI 實際輸出根與 Simple UI `OUTPUT_DIR` 是否一致（影響第一次授權提示）。
2. 真實 `ui.gallery` 的舊資料形狀（缺欄位比例、損壞 JSON）。
3. 使用者是否接受「第一次需要按一下確認輸出根」的授權流程。
4. 公開使用者的 SQLite 是否含 FTS5（搜尋可降級 `LIKE`）；Pillow 是否可用（縮圖可降級）。
5. 大量圖片（例如 >5,000 張）的分頁與手動掃描效能，需以合成資料實測。

**最小原型需求 `[U]`**：若要驗證 symlink/junction 逃逸拒絕，做一個僅針對單一 root 的唯讀讀圖測試即可；不需 handle-relative traversal 原型。

---

## 12. 與舊報告的差異總表

| 舊設計 | 本設計 | 原因 |
|---|---|---|
| JSONL event journal + 雙向對帳 | 無 | 單機 DB transaction 已足夠 |
| Global mutex + fence + writer thread | SQLite `BEGIN IMMEDIATE` + `busy_timeout` | SQLite 寫鎖本來跨行程 |
| durable spawn intent + launch mutex + PID identity | 不碰啟動器；root 不確定就提示使用者 | 歷史DB不需證明 process ownership |
| Native handle-relative traversal 作為 P0 前置 | 路徑邊界 + realpath/commonpath + 拒絕可疑 root | 本機個人威脅模型下已足夠 |
| `meta_field_values` 多版本 + trigger | 單一 `generation` 表 + `*_present` | 重新掃描只更新技術欄位 |
| 無限 crash matrix | 交易 + 備份 + 重新索引 | 可恢復且成本遠低 |
| 24 筆 gallery | SQLite 分頁 | 真正突破上限 |

---

## 13. 前置檢查與 Git 狀態

| 項目 | 值 |
|---|---|
| Repository | `C:/ComfyUI/simple_ui`（未查上游 `ComfyUI_windows_portable\ComfyUI\.git`） |
| Branch | `main` |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Ahead/Behind | `0 / 0` |
| Staged | 空 |
| Modified（5，既有） | `AGENTS.md`、`README.md`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md` |
| Untracked（既有） | A/B 報告目錄、兩份 documentation 報告、`history-creative-workflow-audit.md`、`history-library-architecture-design.md` |
| CodeGraph | `up to date`（47 files / 1,631 nodes / 7,201 edges，node:sqlite WAL）；未 sync/index |

本報告是唯一新增檔案；原 `history-library-architecture-design.md` 未修改。正式服務未受影響；未讀寫任何使用者資料。

---

# ChatGPT 獨立審查補正（四項設計缺口）

> 本節補正四項缺口。§1–§13 保留；與前文衝突時以本節為準。**仍為唯讀設計，未建立 DB、未修改 localStorage、未操作正式服務。**

## 依據的實際程式碼差異 `[F]`

1. `app.js:1067–1079` 的 gallery item 只有 `url/filename/seed/w/h/sel/extra/neg/prompt/loras/at`，沒有 steps/cfg/ckpt/sampler；`snapshotNow()` 有但沒進 gallery。
2. `app.js:1001–1003` 才把 `readSeed()` 的 `-1` 正規化為實際 seed；提交給 workflow 的是 `o.seed`。
3. `server.py:1731–1750` 的 `/comfy/view` 是純代理，ComfyUI 以自己的 `folder_paths` 決定目錄；Simple UI `OUTPUT_DIR`（`:342–372`、`:464–545`）是另一份設定。
4. `start_comfy()`（`:1339–1396`）會附加 `--output-directory OUTPUT_DIR`，但 Popen 回傳未保存、`_start_lock` 是 process-local；已運行的外部 ComfyUI 不受此設定影響。
5. **目前專案完全不解析任何圖片 metadata**（無 PNG chunk reader、無 EXIF 解析）；上游 `SaveImage`（`nodes.py:1702–1720`）預設寫 PNG tEXt `prompt`（Simple UI 不送 `extra_pnginfo`，通常無 `workflow`），是否停用為 `[U]`。

---

## A. Pending ingestion 的持久化與恢復

### 原問題 `[I]`

§5 提到 `ui.historyPending`，但沒有區分「SQLite 已正式保存」與「前端暫存」；暫存中的紀錄可能被誤以為已入庫。

### 新設計 `[I]`

**SQLite 內新增一張極簡 pending 表（不是 queue framework）：**

```sql
CREATE TABLE IF NOT EXISTS pending_ingest (
  generation_id TEXT PRIMARY KEY,
  payload_json  TEXT NOT NULL,
  reason        TEXT NOT NULL CHECK (reason IN ('root_unknown','db_write_failed')),
  status        TEXT NOT NULL CHECK (status IN ('pending','indexed','failed')),
  attempts      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
```

**前端 `ui.historyPending` 只作为 SQLite 不可用時的盡力暫存**（server 未啟動、DB lock/integrity error）。兩者界線：

| 層 | 存放位置 | 何時算正式保存 | 上限 |
|---|---|---|---|
| SQLite 正式索引 | `images` + `generation` 列 | transaction COMMIT 成功才算 indexed | 無 |
| SQLite pending | `pending_ingest` | 仍 **未入庫**，只是保存了可重播的 snapshot | 無 |
| 前端暫存 | `ui.historyPending`（新增 key，最多 50） | 永遠不算正式保存 | 50 |

**狀態語意 `[I]`**

- `pending_ingest.status='pending'`：snapshot 已保留，但沒有 images 列 → UI 顯示「尚未存入歷史庫」，不得顯示為已保存。
- `status='indexed'`：images/generation 已 COMMIT；保留列供稽核，下次可清理（P2）。
- `status='failed'`：重試達上限（例如 5 次）→ 保留 payload，等使用者介入；不自動丟棄。

**重試與去重 `[I]`**

- idempotency key = `generation_id`（pending 表 PK）+ `location_key`（images UNIQUE）。
- 重試時先查 `images.location_key` 是否已有列；有 → 只補缺失的 generation 欄位並把 pending 標 indexed，不新增列；`user_meta` 不動。
- 前端暫存重送時帶同一 `generation_id`，與 SQLite pending 用同一把鍵收斂。

**失敗情境與恢復 `[I]`**

| 情境 | 處理 |
|---|---|
| SQLite 可寫、root 未確認 | 寫 `pending_ingest(reason='root_unknown')`，結果照常顯示；UI 提示確認輸出根 |
| SQLite 不可寫 | 前端寫 `ui.historyPending`；下次啟動／手動「重新整理歷史」重送 |
| 前端暫存達 50 | 丟最舊並明確提示「有 N 筆生成紀錄尚未存入歷史庫，可能遺失 metadata；圖片仍在輸出資料夾」 |
| 瀏覽器資料遺失 | 明確告知只能靠重新索引找回基本紀錄，Prompt/LoRA 可能無法復原 |
| 重試重複 | PK/UNIQUE 擋住，不重複建立紀錄 |

**為何不需要更複雜機制 `[I]`**：只有一張 table、一個 PK；沒有第二真相、沒有 fence。SQLite 可寫時 pending 也在同一 DB，崩潰後重啟直接查表重試即可。

---

## B. ComfyUI 實際輸出根確認契約

### 原問題 `[I]`

`OUTPUT_DIR` 不一定等於已運行 ComfyUI 的實際輸出根；`/comfy/view` 代理不能證明圖片在哪；start_comfy 的 argv 只對本次自行啟動有效。

### 三者定義 `[I]`

| 層 | 來源 | 可信度 |
|---|---|---|
| 圖片來源 | `hist.outputs["7"].images` 的 `filename/subfolder/type` | `[F]` 只是 ComfyUI 回傳的相對識別 |
| 已授權 root | `history_roots` 中 `authorized=1` 且 `readable=1` | 使用者確認過的本機資料夾 |
| 實際檔案位置 | `realpath(join(root.path_real, rel_path))` 且 commonpath 在 root 內、`isfile()` | 唯一可讀圖的依據 |

### 契約 `[I]`

1. **不自動把 `OUTPUT_DIR` 當實際 root**；它只是「供參考」的候選，設定頁顯示為只讀提示。
2. 若 Simple UI 自己 Popen 過 ComfyUI 且成功，可把 `--output-directory` 解析值當**候選**，仍需使用者在設定頁按「確認為歷史圖片來源」後才寫 `authorized=1`。
3. 外部 ComfyUI 已運行時，`COMFY_EXTERNAL` 或 `comfy_up()` 早退都不代表使用目前設定 → 一律要求使用者確認。
4. `/comfy/view` 只用来顯示本次生成結果（既有 session URL），**不作为 root 證明**；歷史讀圖一律走 `GET /api/history/image/<id>`。
5. 多候選不同值 → 全部列出由使用者選；不高興猜「最後一個」。

### 無法證明時 `[I]`

- ingest 回 `200 {status:"pending_root"}` 並寫 `pending_ingest(reason='root_unknown')`；
- 暫停自動索引，UI 白話提示：「無法確認輸出資料夾，結果仍可見但尚未存入歷史庫。請到輸出設定確認資料夾後按『重新整理歷史』。」
- **不重啟 ComfyUI、不建立 launch gate、不建立 PID identity**；使用者確認後背景重播 pending。

---

## C. 舊圖片 metadata 重新索引

### 原問題 `[I]`

§6.1 說「不讀整圖、不強制算 hash」，但沒有交代舊 PNG 的 `prompt` tEXt 該不該解析，也沒說解析失敗怎麼辦。

### 實際能力 `[F]`

- 本專案目前**沒有任何 metadata 解析器**；前端不讀 PNG metadata。
- 上游 `SaveImage` 在 `--disable-metadata` 未啟用時寫 PNG tEXt `prompt`（JSON API graph）與 `extra_pnginfo` 各 key（Simple UI 不送後者，故通常只有 `prompt`）。
- WebP EXIF／JPEG／AVIF 格式雖在上游存在，但本專案未解析；Pillow 非標準庫，不能當基本依賴。

### 新設計 `[I]`

`POST /api/history/rescan` 對**尚無 generation 列**或 `meta_level='none'` 的檔案，做一次可選的純標準庫 PNG 解析：

1. 逐 chunk 讀到 IEND，取 `tEXt`/`iTXt` 的 `prompt` 值；不做像素解碼、不依賴 Pillow。
2. 解析 JSON graph：node `2`→正向文字、`3`→負面、`4`→w/h/n、`5`→seed/steps/cfg/sampler/scheduler、`1`→ckpt、LoraLoader→LoRA 名稱與權重。
3. 寫入 `generation`，`meta_source='png_prompt_graph'`、`meta_level='partial'`（**推導值 ≠ 原始 Simple UI snapshot**）。
4. 沒有 metadata → `meta_level='none'`、各 `*_present=0`；**「沒有 metadata」不是「空 Prompt」**。
5. 解析失敗／CRC 錯誤／格式不支援 → 保留基本索引，`meta_source='unparsed'`，不顯示錯誤給使用者，不中斷批次。
6. 已有可信 generation（`meta_source` 為 `ui_ingest`／`legacy_localstorage`）→ **不覆蓋**；只可填補其缺欄位，且保留原 `raw_graph_json`／原始值。
7. `user_meta` 完全不碰。

`meta_source` 枚舉更新：`ui_ingest` / `legacy_localstorage` / `png_prompt_graph` / `unparsed` / `scan_basic` / `manual`。

`loras` 語意：`png_prompt_graph` 得到的 LoRA 是推導值，`loras_present=1` 且內容為推導陣列；舊 gallery 缺 `loras` 欄位仍 `loras_present=0`（重用時保留目前 LoRA），不可混為一談。

**為何不需要更複雜機制 `[I]`**：一個可選 parser + 一次 rescan，不需要 event log、不需要多版本表；解析失敗就維持基本紀錄即可。

---

## D. 索引移除與 user_meta 生命週期

### 原問題 `[I]`

原 schema 的 `user_meta.image_id ... ON DELETE CASCADE` 與「移除索引不刪圖、保留使用者標記」矛盾。

### 新設計 `[I]：軟移除，不做硬刪除`

**`images.status` 擴充枚舉**：`ok` / `missing` / `duplicate` / `offline` / **`removed`** / **`deleted`**。

| 操作 | 行為 | user_meta |
|---|---|---|
| `POST /api/history/<id>/remove` | 設 `status='removed'`；列表與讀圖看不到 | **保留** |
| `POST /api/history/<id>/delete` | 實際圖檔走既有 `/api/delete` 檢查後回收；DB 設 `status='deleted'` | **保留** |
| 檔案暫時不存在 | 設 `status='missing'` | **保留** |
| 重新索引相同 `location_key` | 同一 `image_id`，`status` 改回 `ok` | **沿用原有列**（沒有就建預設） |
| 清除使用者標記（P2） | 明確独立的 `POST /api/history/user-meta/reset` | 才清除 |

**FK 調整 `[I]`**

```sql
-- 原本：user_meta.image_id REFERENCES images(image_id) ON DELETE CASCADE
-- 改為：
user_meta.image_id TEXT PRIMARY KEY REFERENCES images(image_id) ON DELETE RESTRICT;
```

理由：正常操作永不硬刪 `images` 列，CASCADE 永遠不該被 remove/delete 觸發；改用 RESTRICT 讓誤刪列直接失敗。日後若真要 purge（P2），在同一交易內先明確刪 `user_meta` 再刪 `images`，並要求使用者確認。

**相容性 `[I]`**：`generation` 仍用 `ON DELETE CASCADE`（依附於 images）；既有 DB 若已建表， migration 走「建新表 → 複製 → 換名」，不外掛trigger。

**為何不需要更複雜機制 `[I]`**：一個 status 值就同時表達「不在清單」與「資料還在」，不需要第二張歸檔表或事件日誌。

---

## 最終 schema / API 差異

| 項目 | 變更 |
|---|---|
| 新表 | `pending_ingest(generation_id PK, payload_json, reason, status, attempts, created_at, updated_at)` |
| `images.status` | CHECK 增加 `removed`、`deleted` |
| `user_meta.image_id` | FK 從 `ON DELETE CASCADE` 改 `ON DELETE RESTRICT` |
| `meta_source` | 增加 `png_prompt_graph`、`unparsed` |
| `POST /api/history/ingest` | 回應增加 `status: indexed / pending_root / pending` |
| 新 API | `POST /api/history/retry`（重播 pending；可用 `generation_id` 限定） |
| `GET /api/history/status` | 增加 pending 筆數、failed 筆數 |
| `/api/history/<id>/remove` | 改為軟移除（status `removed`） |
| `/api/history/<id>/delete` | 只標 `deleted` + 既有檔案刪除檢查 |
| `/api/history/roots` | 增加 `confirmed_at`（何時被使用者確認為歷史來源） |

---

## 尚未解決問題與 P0 最小實作建議

**待確認 `[U]`**：授權 UI 的文案與候選呈現、前端暫存上限是否接受 50、PNG parser 是否只在 P0 解析 `prompt` 一種 key、正式環境 metadata 是否停用、大量圖片效能。

**P0 最小範圍 `[I]`**：SQLite schema（含 pending 表與软移除 status）→ WAL/backup → roots 確認流程 → ingest → 安全讀圖 → PNG `prompt` 解析（rescan 可選）→ gallery 遷移 → 分頁列表。不需要 spinner 以外的 queue UI；不需要 JSONL／mutex／launcher 狀態機。

---

## 本輪狀態

- Git：branch `main`、HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、remote 不變、staged 空；5 個既有 modified 與全部既有 untracked 原樣保留。唯一變更為本報告。未執行 Git 寫入；`git diff --check` 通過（僅既有 LF→CRLF 警告）。
- 唯讀檢查：AGENTS、`codegraph status`（up to date）、Git 狀態、兩份既有報告與必要程式碼位置核對。未建立 DB、未寫 JSONL、未修改 localStorage／圖片／正式服務。
- 正式服務與使用者資料：**無影響**。本補正不代表 P0 授權，交 ChatGPT 獨立審查。
