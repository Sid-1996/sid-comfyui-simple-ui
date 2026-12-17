# History Library — `last_scan_at` 更新遺漏修正報告

> 本機任務報告；`devtools/reports/` 不納入版控。僅供內部追蹤，不影響正式服務。

## 1. 任務目標及授權範圍

**目標：**修正 `history_db.rescan()`，讓每個「成功完整完成掃描」的已確認 Root 都更新
`history_roots.last_scan_at`，時間戳使用既有 `now_ms()`（Unix epoch milliseconds）。
語意為該 Root 最近一次完整完成「檔案遍歷 → 檔案處理 → missing reconciliation」的時間，
不是掃描開始時間，也不是整個 API 請求開始時間。

**授權範圍（依任務指示）：**僅調查程式碼、修改本任務必要程式碼與測試、執行本任務測試與語法檢查、
建立本機任務報告。明確禁止 Git 寫入、清理使用者修改、停止或重啟正式服務、
重新執行正式 Rescan、讀寫正式 DB／localStorage／History Root／使用者資料、
安裝依賴、修改 schema 或執行 migration。

## 2. 開始時 Repo / Branch / HEAD / Remote / Git 狀態

重新確認（未沿用舊狀態）：

| 項目 | 實際值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main`） |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |

開始時 Git 狀態（完整保留，未清理或覆蓋）：

- 已修改（tracked）：`AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、
  `devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`index.html`、`server.py`
- 未追蹤：`devtools/history_api_test.py`、`devtools/history_db_test.py`、
  `devtools/history_pending_ui_test.mjs`、`history_db.py`、
  `devtools/reports/` 下多份既有報告、`amora-lora-ab-20261126/`、`lora-ab-20261126/`

CodeGraph：`codegraph status` 回報 **Index is up to date**（51 files / 1,927 nodes / 8,266 edges），
查詢時明確指定 `projectPath: C:\ComfyUI\simple_ui`。修改後未執行索引同步（避免改動 `.codegraph/`）。

必讀檔案：

- `C:\ComfyUI\AGENTS.md` — 已讀（工作區全域規範）。
- `C:\ComfyUI\simple_ui\AGENTS.md` — 已讀（293 行，公開版開發規範）。
- `C:\ComfyUI\simple_ui\devtools\LESSONS.md` — **不存在**（讀取回傳 `File not found`），已記錄。
- 相關程式碼與測試：`history_db.py`、`server.py`（rescan route）、
  `devtools/history_db_test.py`、`devtools/history_api_test.py` 皆已讀取；
  呼叫關係以 CodeGraph 查詢（`rescan` 被 `server.py` 7 處呼叫；`confirmed_roots` 篩選邏輯已確認）。

## 3. 修改前測試基線

實際重新執行結果與已知基線一致：

- `python devtools\history_db_test.py` → **Ran 29 tests … OK**
- `python devtools\history_api_test.py` → **Ran 14 tests … OK**
- 修改前 `git diff --check` → 通過（僅有既有追蹤檔的 CRLF 警告，無 whitespace error）

## 4. 原始問題與根因

`history_roots` schema 已有 `last_scan_at INTEGER`（`history_db.py:86`），
`_root_public()` 也會序列化回傳（`history_db.py:334`），但 `history_db.rescan()` 從頭到尾
沒有任何寫入該欄位的 SQL。既有報告 `history-library-activation-s5-rescan.md` 亦已記錄
「Rescan 後 `last_scan_at` 仍為 `NULL`，為既有實作缺口」。

根因：rescan 處理每個 Root 時，檔案索引、metadata 解析、missing reconciliation 都有各自
`BEGIN IMMEDIATE` / `commit` / `rollback` 的短交易，但缺少「Root 層級完成」的收尾更新。
遍歷失敗時則以 `except OSError: ... continue` 跳過該 Root（此行為正確，需保留）。

## 5. timestamp 更新時機及失敗語意

**更新位置：**`history_db.py:1322–1331`，位於該 Root 的 missing reconciliation 迴圈全部結束後、
`return result` 之前。

```python
        # 只有在該 root 完整走過遍歷、檔案處理與 missing reconciliation 後才標記掃描時間。
        # 用 now_ms() 記錄完成當下；每個 root 各自獨立短交易，不把整個 rescan 包成一個長交易。
        # 遍歷失敗在上面的 continue 已跳過，因此失败 root 保留舊值，也不影響其他成功 root。
        try:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                "UPDATE history_roots SET last_scan_at=? WHERE root_id=?",
                (now_ms(), root["root_id"]))
            conn.commit()
        except Exception:
            conn.rollback()
```

- **時機：**`now_ms()` 在該 Root 所有處理完成後才呼叫；不是函式進入時，也不是 API 請求開始時。
- **SQL：**以 `root_id=?` 限定更新對象。
- **交易：**每個 Root 各自一筆獨立 `BEGIN IMMEDIATE` → `commit`；例外時 `rollback`，
  不留下未提交交易，也沒有跨所有 Root 的長交易。
- **個別檔案失敗：**既有 skipped / continue 語意不變；只要 Root traversal 與 reconciliation
  走到結尾，仍會更新時間戳。
- **Root 列舉失敗（OSError）：**原有的 `continue` 直接跳過，不進入本更新區塊 →
  保留舊值、不誤標 missing、不進行部分索引，也不阻礙其他成功 Root 更新。
- **Root 範圍：**`confirmed_roots()` 已篩選 `authorized`、`readable`、`status == "active"`、
  `confirmed_at`；指定 `root_id` 時只留下該 Root。未確認／未選取的 Root 完全不進入迴圈。
- **Schema：**未變更，無 migration。

## 6. 修改檔案、重要程式碼位置

| 檔案 | 位置 | 變更 |
|---|---|---|
| `history_db.py` | `rescan()` 約 1322–1331 行（於 missing reconciliation 後） | 新增每 Root 獨立交易的 `last_scan_at` 更新 |
| `devtools/history_db_test.py` | 新增 `LastScanAtTests`（574 行起） | 新增 7 個隔離測試 |
| `devtools/reports/history-library-last-scan-at-fix.md` | 本檔 | 本機任務報告（新增） |

未修改 `server.py`、`history_api_test.py` 或任何既有報告／使用者檔案。
rescan API response contract（`{"ok": True, "rescan": out}`）與 `result` 欄位皆未變動。

## 7. 新增測試案例及實際結果

全部使用 `tempfile` 臨時目錄、獨立 SQLite DB、合成 PNG 與函式 mock；未連接正式 DB／服務。
測試以實際 DB 查詢驗證，不是只檢查 mock 呼叫次數。

| # | 測試 | 驗證內容 | 結果 |
|---|---|---|---|
| 1 | `test_successful_scan_sets_positive_last_scan_at` | 成功掃描後 `last_scan_at` 為正整數且確實更新（原本 NULL） | PASS |
| 2 | `test_last_scan_at_is_completion_time_from_now_ms` | mock `now_ms()`，確認時間戳來自 `now_ms()` 且大於掃描開始時的值（完成當下，非開始） | PASS |
| 3 | `test_traversal_failure_keeps_old_ts_and_no_missing_or_partial_index` | mock `_iter_root_files` 拋 OSError：舊時間戳保留、既有檔案仍為 `ok`、無部分索引 | PASS |
| 4 | `test_multi_root_success_and_failure_are_independent` | 兩已確認 Root：成功者時間戳更新並索引檔案；失敗者保留舊值且不索引 | PASS |
| 5 | `test_explicit_root_id_updates_only_that_root` | 指定 `root_id` 時 `roots == 1`，只更新該 Root；其他 Root 時間戳與索引皆不變 | PASS |
| 6 | `test_unconfirmed_root_is_not_updated` | 未確認候選 Root 不納入掃描、時間戳不變、不索引 | PASS |
| 7 | `test_no_open_transaction_after_rescan` | rescan 結束後 `conn.in_transaction` 為 False | PASS |

既有 `test_walk_error_aborts_root_without_missing_or_partial_index` 仍 PASS，行為未回退。

修改後 `python devtools\history_db_test.py` → **Ran 36 tests … OK**（原 29 + 新增 7）。
修改後 `python devtools\history_api_test.py` → **Ran 14 tests … OK**（未修改該檔）。

## 8. 修改後測試、py_compile、diff-check 結果

| 檢查 | 結果 |
|---|---|
| `python devtools\history_db_test.py` | 36 tests OK（1.377s） |
| `python devtools\history_api_test.py` | 14 tests OK（1.498s） |
| `python -m py_compile history_db.py` | 通過（無輸出，exit 0） |
| `git diff --check` | 通過；僅列出既有追蹤檔的 `LF will be replaced by CRLF` 警告，無 whitespace error |
| 額外：兩份修改檔 trailing whitespace 檢查 | `none` |

## 9. 未執行的測試與原因

- **未在正式 Simple UI（7860）或正式 Rescan 上驗證**：任務明確禁止重新執行正式 Rescan、
  讀寫正式 SQLite DB／History Root／使用者資料。所有驗證都在隔離臨時環境完成。
- **未執行其他 devtools 測試**（如 `history_pending_ui_test.mjs` 等）：與本次 `last_scan_at`
  修改無直接關聯，且指令僅要求上述兩份 Python 測試。
- **未執行瀏覽器 UI 實測**：本次為純後端 DB 邏輯修改，無 UI／版面變更；且正式服務不可改動。
- **未執行 `codegraph sync`**：避免改動 `.codegraph/` 索引檔；索引在修改前已確認 up to date，
  修改後可能略微過期，但本次結論以原始碼與實際測試為準。

## 10. 是否影響正式服務、正式 DB、圖片及使用者資料

**否。** 本次僅修改 `history_db.py` 與新增測試／報告；所有測試使用 `tempfile` 與独立 SQLite DB。
未讀寫正式 `history.sqlite3`、未連 7860／8188、未停止或重啟任何服務、
未更動圖片／輸出資料夾／Root 設定／localStorage／個人 API Key。
正式服務上既有 Root 的 `last_scan_at` 仍維持原值，直到下一次有人正式執行 Rescan 才會更新。

## 11. 最終 Git 狀態，清楚區分本次修改與原有修改

HEAD 仍為 `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`，Branch `main`，
Git 寫入（add/commit/push/reset/restore/stash/checkout/clean）**完全未執行**。

與開始時相比，**沒有新增或減少的 Git 條目**：

- 原有 tracked 修改（9 個檔案）完全未動。
- 原有 untracked 項目（`history_db.py`、`history_db_test.py`、`history_api_test.py`、
  各既有報告與 A/B 資料目錄）全部保留。
- 本次修改落在兩個**既有 untracked** 檔案：`history_db.py`、`devtools/history_db_test.py`；
  因其原本即未追蹤，`git status` 條目不變。
- 本次新增 untracked 報告：`devtools/reports/history-library-last-scan-at-fix.md`
  （報告目錄本來就有大量 untracked 檔案，為既有狀態）。

## 12. 未解決問題與風險

- **正式資料仍未更新：**正式 DB 中 Root 的 `last_scan_at` 不會因本次程式修改自動回填；
  需使用者下次執行 Rescan 才會寫入。本次依授權未執行正式 Rescan。
- **CodeGraph 索引：**修改後未同步，索引可能略過期；如需以 CodeGraph 查此次新行程式，
  請由使用者決定是否執行 `codegraph sync`。
- **時間戳更新失敗的處理：**若 `UPDATE history_roots` 本身拋例外，目前 `rollback()` 後
  靜默跳過（保留舊值、不影響其他 Root），未計入 `skipped`，也不中斷整體 rescan。
  此選擇是為了不改變 response contract 與不讓單一 Root 的 DB 失敗拖垮其他 Root；
  代價是這類罕見 DB 失敗不會在主動回應中顯現。
- **無 schema migration：**確認現有 `last_scan_at` 欄位已存在，無需改 schema。
- 兩個修改檔仍為 untracked，未被 Git 記錄；是否納入版控由使用者決定。
