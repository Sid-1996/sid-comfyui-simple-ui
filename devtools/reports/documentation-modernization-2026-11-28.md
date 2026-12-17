# 文件現代化整理報告（2026-11-28）

## 1. 任務目標

依目前 Repository 實際程式碼與產品功能，全面更新專案入口文件，淘汰過時描述與錯誤導航：

1. 讓一般使用者透過 `README.md` 理解目前產品功能及使用方式。
2. 讓 Coding Agent 透過 `AGENTS.md` 正確理解架構、資料契約、安全邊界與測試方式。
3. 讓開發者透過 `devtools/README.md` 找到正確測試工具與執行方式。
4. 讓 `devtools/reports/README.md` 成為可靠的歷史報告導航，不再把已完成事項列為待辦。
5. 將未採用的 OAuth 設計從現行方案導航分離，但保留歷史原始報告。

授權範圍：**僅文件整理**。未修改任何 `.js`／`.py`／`.ps1`／`.html`／`.css` 程式碼、未動正式服務或使用者的資料、未操作 Git 寫入、未執行 GPU 生圖或真實外部 API 呼叫。

## 2. 開始前 Repository 狀態

| 項目 | 值 |
|---|---|
| Repository | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main`，無 ahead/behind 標記） |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`（fetch/push） |
| CodeGraph | 47 files、1,631 nodes、7,201 edges；`✓ Index is up to date`（未執行 sync/index） |
| Git status | `?? devtools/reports/amora-lora-ab-20261126/`、`?? devtools/reports/documentation-deprecation-audit-2026-11-28.md`、`?? devtools/reports/lora-ab-20261126/`；無 staged、無 tracked modified |

兩個 A/B 原始資料目錄從頭到尾**未讀取、未移動、未刪除、未加入 Git**。

## 3. 修改文件清單與主要修改內容

| 檔案 | 主要修改 |
|---|---|
| `README.md` | 新增「主要功能一覽」表，涵蓋 Prompt/Tag 組裝、品質詞、歷史提示詞重複使用與分類套用、本機 LoRA（多 LoRA／權重／Trigger Words）、Civitai Explorer、版本與作者建議詞、Personal API Key、WD14、自訂輸出目錄；明確區分本機 LoRA 與線上探索，且強調基本生圖不需要 API Key。補充 LoRA／Civitai／API Key 操作段落、Workflow 動態擴充說明、相對應 FAQ 與金鑰移除提醒。保留原有安裝、啟動、環境變數、輸出目錄、WD14、故障排除與授權說明。 |
| `AGENTS.md` | 依程式碼重寫：Rearrange 檔案結構並補上 `prompt_core.js`、`lora_migration.js`、`comfy_lora_paths.py`、`SECURITY.md`、`LICENSE`；修正 script 載入順序並補模組相依表與全域 API；補完整後端路由（含 method／參數／行為／錯誤碼）；新增 §6.2 Workflow 基礎節點 + 動態 LoRA chain（0/1/多、權重、Trigger Words、歷史快照）；重寫 §8 持久化資料契約（舊 key、`ui.loras`、migration backup/corrupt、`ui.tagStats` 家族、history/gallery、API Key 非 localStorage）；新增 §10.2 Civitai／API Key 安全（DPAPI、同源守衛、host/port 白名單、redirect 阻斷、圖片 URL 白名單、不回顯憑證、不呼叫真實 API、不擅自改設定）；更新語法檢查清單與 devtools 導向。 |
| `devtools/README.md` | 全面重整為 11 類測試導航（Node 純資料、Prompt 整合契約、History/分類套用、LoRA Migration/核心/Trigger Words、Civitai Explorer/Personal Key、Python API/Mock、LoRA 路徑、PowerShell 程序控制、WD14、UI Panel、瀏覽器 E2E）。逐項列出目的、執行命令、前置、是否需正式服務、是否用 mock、是否起獨立 port/profile、是否可能产生外部 API 或 GPU 負載。明確修正舊文件「全部用 CDP／都用獨立 profile／都需要正式 7860 與 8188」的錯誤說法；移除固定測試數字。 |
| `devtools/reports/README.md` | 改為 11 分區導航並補上所有歷史報告連結。新增「目前狀態摘要」：A2/A3/LoRA/Trigger Words/Explorer/分類套用/API Key 已完成、Civitai timeout 已由後續隔離 E2E 解決（79 UI tests passed，見 `git-cleanup-2026-11-28.md`）、早期 A3 Phase 1 測試數字是歷史快照、模型下載與 OAuth 非現行功能。Personal API Key 與 OAuth 分流，OAuth 移入「歷史決策與未採用方案」。 |
| `devtools/reports/lora-oauth-s1-design.md` | 在標題後、原文之前插入醒目 blockquote「歷史狀態說明」：本文件為歷史設計、OAuth 未採用、現行採 Personal API Key，並連結已核對存在的實作與審查報告。原 OAuth 設計內容完全保留。 |

## 4. 重要技術事實與程式碼依據

| 事實 | 依據 |
|---|---|
| Script 順序為 `dict.js → prompt_core.js → tags.js → tag_categories.js → lora_migration.js → app.js` | `index.html:454-459` |
| `tags.js` 依賴 `Dict.esc()`、`PromptComposer.isQualityWord()`，對 `TagCategories` 為防衛式讀取 | `tags.js:7`、`tags.js:322`、`tags.js:386` |
| 全域 API | `dict.js:43`、`prompt_core.js:160-161`、`tags.js:1199`、`tag_categories.js:10998`、`lora_migration.js:210` |
| 路由分派與方法 | `server.py:1792-1870`（GET/POST/HEAD、405/404） |
| `/api/loras`、`/api/lora-meta` 走 ComfyUI 原生 `/models/loras` 與 safetensors metadata | `server.py:1915-1955`、`server.py:610`、`server.py:666` |
| Civitai status/search/version、key status/set/test/remove 全部存在且參數如文件所述 | `server.py:1978-2026`、`server.py:2059-2103` |
| Key 以 DPAPI 加密、原子寫入 `DATA_DIR`；`read_api_key()` 明文只在區域變數 | `server.py:191-293`（`_validate_key_text`、`save_api_key`、`read_api_key`、`remove_api_key`） |
| `key/status` 只回 `configured`/`error`；`key/test` 只回 `username`/`tier` 白名單 | `server.py:2059-2062`、`server.py:2092-2095` |
| Bearer 僅限 HTTPS `civitai.com`、port 443、無 URL 帳密；帶 Bearer 遇到 redirect 一律 `REDIRECT_BLOCKED` | `server.py:118`、`server.py:285-312`、`server.py:759-776`、`server.py:802-806` |
| 目前公開搜尋／status／version 都是匿名，`auth=True` 沒有任何呼叫端 | `server.py:1056`、`server.py:1102`、`server.py:1218`（皆未帶 auth） |
| Explorer 圖片僅信任 `https://image.civitai.com`、port 443、擋 `..`，不下載不代理 | `server.py:850-880` |
| `ui.loras` v2 與 backup/corrupt key 格式 | `lora_migration.js:4-7`、`lora_migration.js:211`、`app.js:819-824` |
| `ui.tagStats` 快照 + `evt.`/`fav.`/`broken.` 家族 | `tags.js:47-51`、`tags.js:126-247`、`tags.js:1025` |
| `sel`/`combos`/`adult`/`showEn` 舊格式、`ui.extra` 不得讀舊 `pos` | `tags.js:262-302`、`app.js:383`、`app.js:111` |
| 歷史 gallery 每筆含 sel/extra/neg/prompt/loras，最多 24 筆；genLog 最多 50 筆 | `app.js:1067-1083`、`app.js:362-368` |
| 基礎 Workflow 節點 `"1"`～`"7"`，輸出從 `"7"`；LoRA chain 從最大 id+1 串接，0 個時原樣回傳 | `app.js:773-815` |
| Trigger Words 不進 Workflow，由快照 + `loraTokensFromSnapshot()` 併入提示詞；作者建議不進快照 | `app.js:744-769` |
| Key 前端只走同源 `X-SimpleUI: 1`，不進 localStorage/URL | `app.js:2546-2562`、`app.js:2585-2619` |
| `comfy_lora_paths.py` 是 Windows 唯讀路徑重建，不下載、不碰 GPU | `comfy_lora_paths.py:1-8` |
| 隔離 E2E 79 UI tests passed（不是 A3 Phase 1 早期 39 PASS timeout 的結果） | `devtools/reports/git-cleanup-2026-11-28.md:91` |

## 5. Markdown 連結檢查結果

- 以 UTF-8 解析本次修改的 5 份文件全部相對連結並逐一驗證目標是否存在。
- 首次檢查：93 個連結，2 個失敗，皆為即將建立的本報告 `./documentation-modernization-2026-11-28.md`（預期）。
- 建立本報告後重新檢查：**0 個失效連結**（詳見本報告 §10 的驗收紀錄）。
- 外部網址列（如 `http://127.0.0.1:7860`）不列入相對連結檢查。

## 6. API／Script 順序核對結果

- **API：** 文件中提到的所有 route base 都能在 `server.py` 的 `do_GET`／`do_POST` 分派找到；query 參數與方法（status `ckpt`、lora-meta `name`、search `q/sort/period/nsfw/cursor`、version `id`、key 系列 POST）均與 handler 實作一致。文件中未列出不存在的路由。
- **Script 順序：** `index.html` 實際順序與 `AGENTS.md` §2／§4 完全一致；模組相依（prompt_core 在 tags 前、app 最後）已在文件說明。
- **測試命令：** 逐一比對 `devtools/README.md` 所列 29 個命令所引用的腳本檔案，**全部存在**；命令選用的 Python 直譯器（wd14-venv／embedded／系統 Python）依各腳本原始碼與舊有正確用法書寫。

## 7. `git diff --check` 結果

```
exit 0
```

僅有 5 個 `LF will be replaced by CRLF` 的工作複本警告（本專案一貫現象，歷史報告亦有相同警告），**無 whitespace error**。

## 8. 未執行的測試與原因

依授權「不需要重跑 GPU、正式服務或完整 E2E 測試」，本輪**未執行**任何測試腳本，包含：

- 所有 Node 純資料／契約測試與 Python 隔離測試：文件任務不改程式碼，無需回歸。
- `lora_ui_test.mjs` 等隔離／正式 E2E、WD14 反推與效能量測：需起服務／mock／瀏覽器或佔用 CPU/GPU，且本輪禁止操作正式服務與大量測試。
- 真實 Civitai API 呼叫：禁止且不需要；文件所述安全性以讀碼核對。

已執行的唯讀核對：CodeGraph status、Git 狀態指令、原始碼 grep/read、Markdown 連結檢查、路由／腳本名稱比對、`git diff --check`。

## 9. 是否有任何文件未完成

**無。** 授權範圍內的 5 份文件全部完成。未發現「需要改程式碼才能讓文件符合現況」的項目；若未来文件與程式再不一致，依 `AGENTS.md` §11 以程式碼為準並記錄差異。

## 10. 驗收紀錄（建立本報告後）

| 驗收項目 | 結果 |
|---|---|
| 全部 Markdown 相對連結 | 通過（0 失效） |
| 文件所述 API route 與程式碼一致 | 通過 |
| HTML script 順序與文件一致 | 通過 |
| 測試命令與實際腳本名稱一致 | 通過（29/29） |
| README 未暴露開發者資訊 | 通過（僅保留使用者需要的 `server.py` 啟動方式與 AI Agent 導引註記；無內部 API、devtools、測試路徑或憑證細節） |
| OAuth 歷史標記 | 通過（醒目 blockquote 置於標題後、原文前；連結指向現行 Personal API Key 報告） |
| `git diff --check` | exit 0（僅 LF→CRLF 警告） |
| Git 狀態 | 僅 5 份授權 Markdown 為 tracked modified；兩個 A/B 目錄與既有 audit 報告維持 untracked 未動 |

## 11. Git 最終狀態

```
## main...origin/main
 M AGENTS.md
 M README.md
 M devtools/README.md
 M devtools/reports/README.md
 M devtools/reports/lora-oauth-s1-design.md
?? devtools/reports/amora-lora-ab-20261126/
?? devtools/reports/documentation-deprecation-audit-2026-11-28.md
?? devtools/reports/lora-ab-20261126/
?? devtools/reports/documentation-modernization-2026-11-28.md   ← 本報告
```

未 stage、未 commit、未 push、未 reset/restore/stash/checkout/clean；未執行 CodeGraph sync/index。

## 12. 正式服務是否受到影響

**沒有。** 本輪未啟動、停止或重啟 Simple UI（7860）、ComfyUI（8188）或 WD14 Worker；未修改正式環境設定、模型、圖片、Workflow 或使用者的 localStorage／API Key。

## 13. 尚未解決的問題與風險

- **歷史報告的過時數字仍存在**：依任務要求保留原始內容，未回寫 HEAD／Git status／測試數字；讀者須依靠本索引的「目前狀態摘要」判讀，風險是單獨讀舊報告仍可能誤解為現況。
- **`documentation-deprecation-audit-2026-11-28.md` 仍為 untracked**：本輪未新增／刪除／改寫它；是否納入版控需另行授權。
- **兩個 A/B 原始資料目錄仍為 untracked 且未讀取**：內容可能含個人 Prompt／Workflow／History／圖片，請持續保留於本機、不要加入 Git。
- **本報告為 untracked**：與既有 audit 報告情況相同，需由使用者決定是否納入版控。
- **Civitai 模型下載／OAuth 未實作**：文件已明確標記為未採用或未實作；若未来產品路線改變，需同步更新 `AGENTS.md`、README 與本索引。
- **用語一致性**：部分歷史報告混用簡體字；本輪只確保本次修改的文件用語一致，未改寫歷史報告原文。

## 14. ChatGPT 獨立審查補正（2026-11-28）

### 14.1 發現

ChatGPT 獨立審查發現 `AGENTS.md` §8.3 的 Personal API Key 資料保護說明有一項技術錯誤：原本寫成 `CryptProtectMemory` / `CryptUnprotectMemory`。這是兩組不同的 Windows API，不可混用，文件必須以實際程式碼為準。

### 14.2 修正

- 只修改 `AGENTS.md` §8.3 該行，改為 `CryptProtectData` / `CryptUnprotectData`。
- 全文搜尋 `AGENTS.md` 及本次文件現代化涉及的文件：錯誤名稱原本只出現 1 處（已修正），其餘檔案（`devtools/reports/lora-personal-api-key-audit.md`、`lora-personal-api-key-and-application-audit.md`、`lora-personal-api-key-phase-a.md`）本來就使用正確名稱，無須改動。

### 14.3 依據（`server.py` 實際位置）

| 位置 | 內容 |
|---|---|
| `server.py:112` | 註記：Civitai Personal API Key 使用 Windows DPAPI（CurrentUser） |
| `server.py:146-149` | `dll.CryptProtectData` / `dll.CryptUnprotectData` 的 `argtypes`／`restype` 設定 |
| `server.py:163-170` | `_dpapi_protect()` 呼叫 `dll.CryptProtectData(...)` |
| `server.py:177-181` | `_dpapi_unprotect()` 呼叫 `dll.CryptUnprotectData(...)` |
| `server.py:227` / `server.py:250` | `save_api_key()` / `read_api_key()` 分別呼叫上述兩個包裝函式 |

### 14.4 本輪範圍

僅修改 `AGENTS.md` 與本報告；未改其他文件或程式碼，未操作正式服務、GPU、外部 API 或兩個 A/B 原始資料目錄，未執行任何 Git 寫入操作。
