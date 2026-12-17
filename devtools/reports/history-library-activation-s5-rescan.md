# History Library 正式啟用 S5 — 首次完整 Rescan 結果

- 任務：對正式 History Root `D:\ComfyUI_output` 執行一次完整遞迴 Rescan，包含 `ui_assets`。
- 執行時間：2026-11-28 17:18:52 +08:00 開始，17:18:56 +08:00 完成。
- 結果：**Rescan API 成功，182/182 張圖片完成索引；核心資料驗收通過。**
- 限制：`history_roots.last_scan_at` 執行後仍為 `NULL`。已確認目前 `history_db.rescan()` 沒有更新此欄位的程式碼；本次依授權未修改程式，列為既有實作缺口。

## 1. 目標與授權範圍

使用者明確授權：
- 對 `D:\ComfyUI_output` 執行一次完整 Rescan，包含 `ui_assets`。
- 允許 SQLite 索引寫入、必要驗證及新增本機報告。
- 不刪除／搬移／修改圖片，不修改 History Root，不清除 `ui.gallery`。
- 不修改程式碼／設定，不做 Git Stage／Commit／Push。
- 不啟停 ComfyUI、WD14 或 Simple UI。

本次只呼叫一次 `POST /api/history/rescan`；等待期間只輪詢同一個遠端程序 PID，沒有重送 API。

## 2. 開始前必讀與環境核對

### 2.1 文件與工具

- `C:\ComfyUI\AGENTS.md`：已讀。
- `C:\ComfyUI\simple_ui\AGENTS.md`：已讀。
- `devtools/LESSONS.md`：不存在（讀取回報 ENOENT）。
- `devtools/reports/history-library-activation-runbook.md`：已讀（含 R1/R2）。
- `devtools/reports/history-library-activation-s4-migration.md`：已讀。
- `devtools/reports/history-library-activation-s3-db-backup.md`：已讀。
- `codegraph status`：47 files / 1,631 nodes / 7,201 edges；Pending Changes Added 4 / Modified 2。依唯讀限制未執行 `codegraph sync`。
- 以 Remote Desktop Commander 直接執行本次正式操作及驗收；未透過 OpenCode Desktop Agent 執行。

### 2.2 Repo / Git（執行前）

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Branch | `main` |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Ahead / Behind（本機 tracking ref） | 0 / 0 |
| Staged | 0 |
| 工作區 | 有既存 modified / untracked，完整保留；清單見本報告 §7 |

未執行 fetch、stage、commit、push、reset、restore、stash、checkout 或 clean。

### 2.3 正式服務與資料

- Simple UI：PID 16912，命令列為系統 Python 3.13 執行 `C:\ComfyUI\simple_ui\server.py`。
- `127.0.0.1:7860`：Listen，OwningProcess=16912。
- `8188`：無監聽；ComfyUI 未啟動，本次未啟動。
- WD14：未啟動；本次未操作。
- `%LOCALAPPDATA%\SidSimpleUI\output_dir.txt`：`D:\ComfyUI_output`。
- History DB：`%LOCALAPPDATA%\SidSimpleUI\history.sqlite3`，執行前存在，未覆蓋或搬移。
- History Root 唯一一筆：root_id `a4db430016161ab9c5f0`，path `D:\ComfyUI_output`，authorized/readable/writable=true，status=active。

### 2.4 掃描前檔案盤點

以檔案系統遞迴盤點副檔名 `.png/.jpg/.jpeg/.webp/.gif`：

| 項目 | 數量 |
|---|---:|
| Root 全部圖片 | 182 |
| Root 直接子層圖片 | 165 |
| `ui_assets` 圖片 | 17 |

與 Runbook 預估一致。此盤點只讀取目錄／檔案 metadata，未讀取或修改圖片內容。

### 2.5 掃描前 DB 基線（唯讀）

由 `GET /api/history/status` 與 SQLite URI `mode=ro` 交叉確認：

| 項目 | 掃描前 |
|---|---:|
| `PRAGMA integrity_check` | `ok` |
| images | 6 |
| generation | 6 |
| user_meta | 6 |
| pending_ingest | 6（全部 indexed） |
| pending | 0 |
| failed | 0 |
| history_roots | 1 |
| Root `last_scan_at` | `NULL` |
| Legacy generation IDs | 6 |
| 原 Legacy image IDs + user_meta 關聯 | 6/6 |

Root 路徑、授權、可讀寫與 active 狀態均符合執行條件。

## 3. Rescan 執行

唯一一次請求：

- Method / Path：`POST /api/history/rescan`
- root_id：`a4db430016161ab9c5f0`
- `parseMetadata=true`
- HTTP：200
- 開始：2026-11-28 17:18:52.864 +08:00
- 完成：2026-11-28 17:18:56.773 +08:00
- 遠端程序 exit code：0

API 回應：

```json
{
  "ok": true,
  "rescan": {
    "roots": 1,
    "scanned": 182,
    "added": 176,
    "updated": 6,
    "missing": 0,
    "parsed": 176,
    "unparsed": 0,
    "skipped": 0
  }
}
```

沒有因等待時間重複呼叫；沒有啟動其他掃描程序。

## 4. 掃描後驗收

### 4.1 API / DB 結果

掃描後重新 GET `/api/history/status`，並以唯讀 SQLite 查詢驗證：

| 項目 | 掃描後 | 判定 |
|---|---:|---|
| `integrity_check` | `ok` | 通過 |
| images | 182 | 通過 |
| generation | 182 | 通過 |
| user_meta | 182 | 通過 |
| images status=ok | 182 | 通過 |
| images missing | 0 | 通過 |
| pending_ingest | 6（全部 indexed） | 通過 |
| pending | 0 | 通過 |
| failed | 0 | 通過 |
| history_roots | 1 | 通過 |
| Rescan roots | 1 | 通過 |
| scanned | 182 | 通過 |
| added / updated | 176 / 6 | 通過 |
| parsed / unparsed | 176 / 0 | 通過 |
| skipped | 0 | 通過 |

Generation metadata source：
- `png_prompt_graph`：176。
- `ui_ingest`：6（原 Legacy Gallery 6 筆）。

`generation=182` 與 `images=182` 在本次結果中相同，但兩者仍是不同資料表與不同語意，不應視為普遍必然相等。

### 4.2 完整檔案覆蓋與 ui_assets

掃描後重新遞迴盤點檔案系統，與該 Root 的 DB `rel_path` 集合比對（Windows 路徑以 case-insensitive 正規化）：

| 項目 | 數量 |
|---|---:|
| 檔案系統圖片 | 182 |
| DB Root images | 182 |
| 檔案存在但 DB 缺列 | 0 |
| DB 有列但檔案不存在 | 0 |
| `ui_assets` 檔案系統 | 17 |
| `ui_assets` DB 索引 | 17 |

182 張圖片逐路徑集合比對完全一致；`ui_assets` 17/17 全數索引。

### 4.3 Legacy Gallery 保留

掃描前的 6 個 image_id 在掃描後全部仍存在：
- 6/6 仍有對應 generation，generation_id 保持 `legacy:` 前綴。
- 6/6 仍有 user_meta 關聯。
- 6/6 image status 均為 `ok`。
- Rescan 回報 `updated=6`，未新增重複 Legacy image。

本輪未匯出／比較 user_meta 每個欄位的前後原始值；但已確認 6 個原 image_id 的 user_meta 列均保留。依目前 `history_db.rescan()` 實作，既有 location 命中時只更新 images 的 file_size/mtime/status，不更新 user_meta。

### 4.4 Root 與 last_scan_at

- Root path 仍為 `D:\ComfyUI_output`。
- authorized/readable/writable=true。
- status=active。
- `confirmed_at` 保留。
- **`last_scan_at` 掃描後仍為 NULL，未符合預期的掃描時間戳驗收。**

缺口調查：
- `history_db.py` 的 `history_roots` schema 有 `last_scan_at` 欄位，Root serializer 也會回傳它。
- 在 `history_db.py` 與 `server.py` 搜尋相關欄位引用，只找到欄位定義與讀取／序列化；`history_db.rescan()` 與 `server.py` rescan route 沒有更新 `last_scan_at` 的 SQL。
- Rescan route 直接呼叫 `history_db.rescan()` 並回傳結果，未在外層補寫時間戳。
- 因此此欄位為既有程式缺口，不是本次掃描失敗。
- 本次未修改程式碼或 DB 欄位，不手動偽造掃描時間。建議另立小型修正任務，加入成功掃描後更新 timestamp 並測試；不影響本次 182 張索引結果。

## 5. 服務與資料安全

- Simple UI PID 16912 持續運行，7860 仍由該 PID 監聽。
- 8188 無監聽；未啟動 ComfyUI。
- WD14 未啟動。
- 未停止／重啟任何服務。
- 未刪除、搬移或修改任何輸出圖片。
- 未修改 History Root、`output_dir.txt`、localStorage 或 `ui.gallery`。
- 未清除 Migration marker。
- SQLite 寫入僅限本次 Rescan 的索引資料。

## 6. 未執行／限制

- 未執行第二次 Rescan。
- 未修改程式碼以補上 `last_scan_at`。
- 未修改設定、Root、localStorage 或圖片。
- 未建立額外 DB 備份（不在本次授權範圍）。
- 未執行 Git 寫入。
- `devtools/LESSONS.md` 不存在。
- S2 實際輸出位置證據沿用 S4 報告記錄；本輪 ComfyUI 未啟動，沒有重新查其 process command line。

## 7. Git 最終狀態

- Branch：`main`。
- HEAD：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`。
- Remote：`https://github.com/Sid-1996/sid-comfyui-simple-ui.git`。
- Ahead / Behind：0 / 0（以本機 tracking ref 計）。
- Staged：0。
- `git diff --check`：exit 0；只有既有 LF→CRLF 提示。
- 未執行 Stage／Commit／Push／Reset／Restore／Stash／Checkout／Clean。

開始前既有 modified：
`AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`index.html`、`server.py`。

開始前既有 untracked：
`devtools/history_api_test.py`、`devtools/history_db_test.py`、`devtools/history_pending_ui_test.mjs`、`devtools/reports/amora-lora-ab-20261126/`、`devtools/reports/documentation-deprecation-audit-2026-11-28.md`、`devtools/reports/documentation-modernization-2026-11-28.md`、`devtools/reports/history-creative-workflow-audit.md`、`devtools/reports/history-gallery-value-audit-results.md`、`devtools/reports/history-gallery-value-audit.md`、`devtools/reports/history-library-activation-readiness.md`、`devtools/reports/history-library-activation-runbook.md`、`devtools/reports/history-library-activation-s1-backup.md`、`devtools/reports/history-library-activation-s3-db-backup.md`、`devtools/reports/history-library-activation-s4-migration.md`、`devtools/reports/history-library-architecture-design.md`、`devtools/reports/history-library-architecture-slim-design.md`、`devtools/reports/history-library-p0-implementation.md`、`devtools/reports/lora-ab-20261126/`、`history_db.py`。

本報告為本次唯一新增檔案；其餘既有修改與未追蹤檔案均保留。新增報告不納入 Git 版控。

## 8. 結論

**S5 完整 Rescan 已執行一次，圖片索引資料驗收通過：182/182，包含 ui_assets 17/17；Legacy 6 筆保留，Pending/Failed=0，SQLite integrity=ok，無 missing / skipped。**

唯一未通過項目是 `history_roots.last_scan_at` 未更新，已確認為現有程式缺口。本次不擴大修改範圍，應另行授權修正。