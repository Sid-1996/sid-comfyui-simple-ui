# LoRA 探索一鍵下載、自動安裝與作者建議詞整合：實作報告

日期：2026-12-04  
任務原稿：`C:\Temp\lora-explorer-download-implementation-task-2026-12-04.md`  
先讀調查：`devtools/reports/lora-explorer-download-auto-install-triggerwords-investigation-2026-12-04.md`

## 1. 目標與實際完成範圍

### 已完成
1. Civitai 探索卡片每個「唯一 primary `.safetensors`」版本增加「下載並安裝」按鈕。
2. 後端 `POST /api/civitai/download/start` 只收 `{versionId}`；自行重新向 Civitai 取得版本 metadata，
   重新驗證 primary 檔名／大小／SHA256／trainedWords，使用 live bridge 回報的 LoRA roots 安裝，
   串流到專屬 `.part`、驗證大小與 SHA256，才以不覆蓋的方式 `os.rename()` 安裝。
3. 同一個版本的 `trainedWords` 轉成 groups，與 versionId／fetchedAt／fingerprint 一起由後端回傳；
   前端寫入既有 `ui.loras[].authorSuggestions.civitai`，不需使用者再貼 Civitai 網址。
4. 安裝完成後呼叫 `refreshLoraList(true)`，並以白話提示到「角色 LoRA → 觸發詞」審核。
5. 本機 LoRA 管理列的回收筒按鈕由「只有圖示」改成「圖示＋可見文字『移至回收筒』」，
   仍走既有 `recycleLora()` → `POST /api/lora-recycle`，沒有新增刪除 API、沒有永久刪除 fallback。
6. ComfyUI bridge 增加唯讀 `/simpleui/lora-roots`，回傳 live `folder_paths.get_folder_paths("loras")` 順序。

### 刻意不做（依原稿「最小可維護方案」）
- 沒有背景下載 worker、進度百分比輪詢、取消端點、下載歷史、斷點續傳、多工。
  「下載中／成功／失敗」由同一個 POST 的等待與回傳狀態呈現；按鈕在等待期間禁用。
- 沒有讀取或使用 Civitai API Key；需要授權的版本（401/403）回明确白話指示，請使用者手動下載。
- 沒有 DNS pinning。對外連線只使用固定官方 host allowlist 與後端自行構造的 URL，
  前端不能傳入任意 URL；Authorization 從未附加，因此也不會跟著 redirect 外洩。
- 沒有開機 `.part` TTL 清理。所有可預期的失敗／中斷都在同一個請求內清掉自己建立的 `.part`。

## 2. 開始前 Repo、Branch、HEAD、Remote、Git 狀態

| 項目 | 值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui`（唯一本專案 git 庫） |
| Branch | `main...origin/main [ahead 4]` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| tracked modified（開始前） | 8：`AGENTS.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`、`tags.js`。`devtools/lora_live_path_bridge_test.py` 與 `devtools/lora_recycle_bin_ui_test.mjs` 開始時是乾淨的 tracked 檔，本次才修改。 |
| CodeGraph | 74 files / 2,744 nodes / 11,929 edges，`Index is up to date` |
| `devtools/LESSONS.md` | 不存在（已記錄，未建立） |
| 正式服務 | 未探測、未啟動、未停止、未修改 |

備註：開始前 `git status` 已有大量使用者既有修改與 untracked 檔案／報告；本次全部保留，
沒有 clean／restore／reset／stash／stage／commit／push。

## 3. 測試基準及結果

所有基準都在修改前執行，命令均為 `node ...` / `python ...`，工作目錄 `C:\ComfyUI\simple_ui`：

| 命令 | 結果 |
|---|---|
| `node devtools/lora_explorer_core_test.mjs` | 21 PASS，exit 0 |
| `python devtools/lora_explorer_api_test.py` | 35 PASS，exit 0 |
| `python devtools/lora_live_path_bridge_test.py` | 18 PASS，exit 0 |
| `python devtools/lora_recycle_bin_test.py` | 13 PASS，exit 0 |
| `node devtools/lora_recycle_bin_ui_test.mjs` | 7 PASS，exit 0 |
| `node devtools/lora_trigger_words_ui_test.mjs` | 10 PASS，exit 0 |
| `node devtools/lora_core_test.mjs` | 37 PASS，exit 0 |
| `python devtools/lora_personal_key_test.py` | 12 PASS，exit 0 |
| `node devtools/lora_personal_key_ui_test.mjs` | 13 PASS，exit 0 |
| `node devtools/lora_migration_test.mjs` | 17 PASS，exit 0 |
| 語法檢查（`node --check` ×8、`python -m py_compile` ×4） | 全部 exit 0 |

基準沒有任何失敗。修改後其中一項 `lora_recycle_bin_ui_test.mjs` 因按鈕文案／CSS 契约改变而失敗，
原因是測試寫死舊 `aria-label="刪除 …"` 與 `width: 30px`；已同步更新該測試契約後通過（見第 7 節）。
這是本次造成的預期契約更新，不是基準既有的失敗。

文件與程式差異：
- 歷史規格 `lora-personal-api-key-phase-b-implementation-spec.md` 仍寫「模型下載尚未實作」、
  並以 PEB 重建路徑為 A/B/C 分級。本次以既有 live ComfyUI bridge 的 roots 為唯一來源，
  未使用 `comfy_lora_paths.py` 的重建路徑；以目前程式碼為準。
- 該規格要求輪詢／取消 worker；本次依原稿授權採同步單一交易，詳見第 1 節。
- `AGENTS.md` 亦寫「Civitai 模型下載不在現行產品中」；這在本次之後已過時，但依禁止事項未改文件。

## 4. 修改檔案與關鍵程式碼位置

### Simple UI repo（`C:\ComfyUI\simple_ui`）
| 檔案 | 位置 | 內容 |
|---|---|---|
| `server.py` | 11–33 | 新增 `ipaddress` / `unicodedata` / `uuid` |
| `server.py` | 858–864 | `CIVITAI_DOWNLOAD_BASE`、`CIVITAI_DOWNLOAD_HOSTS`、`DOWNLOAD_MAX_REDIRECTS`（測試可用環境變數指向 mock） |
| `server.py` | 733–751 | `_lora_roots_lookup()`：向 live bridge 取 roots |
| `server.py` | 1206–1209 | `_civitai_version_fingerprint()`；`civitai_version_meta()` 也改用它，確保手動／下載 fingerprint 一致 |
| `server.py` | 1265–1499 | 下載核心：`_safe_lora_filename()`、`civitai_download_meta()`、`_download_url_ok()`、`_DownloadRedirect`、`_root_has_model()`、`_prepare_lora_install()`、`_download_and_install()` |
| `server.py` | 2531、2576 | `do_POST`／`do_GET` 路由（`do_GET` 回 405 `use POST`） |
| `server.py` | 2786–2870 | `H._download_error()`、`H._civitai_download_start()` |
| `app.js` | 58 | `S.civitai.download` 暫時狀態 |
| `app.js` | 4593–4643 | `cvSetDownload()`、`cvSaveDownloadedAuthor()`、`cvDownload()` |
| `app.js` | 4827、4835 | 版本卡片下載按鈕與按列 |
| `app.js` | 5076 | 回收筒可見文字 |
| `app.js` | 6255 | `cvResults` 事件委派 |
| `index.html` | 419 | `#cvDlStatus`（`aria-live="polite"`） |
| `app.css` | 1052–1060、1203 | `.cv-ver-acts` / `.cv-dl-status` / 回收筒按鈕文字樣式 |
| `devtools/lora_download_test.py` | 新增 | 17 項 Python 隔離 mock 測試 |
| `devtools/lora_download_ui_test.mjs` | 新增 | 6 項前端契約＋`vm` 行為測試 |
| `devtools/lora_live_path_bridge_test.py` | +4 項 | roots route 註冊／loopback／格式失敗 |
| `devtools/lora_recycle_bin_ui_test.mjs` | 契約更新 | 新 aria-label、可見文字、弹性按鈕 CSS |

### ComfyUI bridge（repo 外，僅此一檔）
`C:\ComfyUI\ComfyUI_windows_portable\ComfyUI\custom_nodes\sid_simple_ui_lora_bridge\__init__.py`
- 77–100：`_bridge_allowed()` 抽出原本的 loopback＋自訂 Header／UA 守衛
- 102–114：`_lora_roots()` 回傳 live `folder_paths.get_folder_paths("loras")`
- 116–129：`_lora_roots_route()` 與 `@PromptServer.instance.routes.get("/simpleui/lora-roots")`

## 5. 下載安全流程及安裝目錄來源

### 安裝目錄來源
唯一來源是 live ComfyUI bridge 的 `/simpleui/lora-roots`（custom node 內呼叫
`folder_paths.get_folder_paths("loras")`，保留 ComfyUI 註冊順序）。沒有硬編碼 `models/loras`、
沒有 `comfy_lora_paths.py` 重建、沒有任何 fallback。bridge 離線／回傳格式錯誤 → 503
`LORA_BRIDGE_UNAVAILABLE`，不下載、不安裝。

roots 過濾：絕對路徑、無 `..` 元件、目錄存在、可寫、普通目錄（非 symlink／junction／reparse point）。
選註冊順序中第一個可用者；**所有**可用 root 都做同名檔檢查（Windows 大小寫不敏感、NFC 比對），
任一有同名檔即 409 `NAME_CONFLICT`。最後以 `realpath()` + `commonpath()` 確認目的地仍在 root 內，
完整路徑 ≤259 字元。bridge 與 roots 只留在後端，不回傳瀏覽器。

### 下載流程
1. 前端只送 `{versionId}`（`/^\d{1,10}$/`）；URL、檔名、本機路徑都不接受。
2. 後端 `civitai_download_meta()` 重新匿名取得 `/model-versions/{id}`（不使用既有 cache），
   要求恰好一筆 `primary===true`；驗證 `file.id`、`name`、`sizeKB`、`hashes.SHA256`（64 hex），
   API `downloadUrl` 只做 path/fileId 交叉核對，實際 URL 由後端自行構造。
3. 驗證 roots 與目的地（見上）。
4. 以自訂 redirect handler 串流下載：每一跳檢查 https／host allowlist（正式
   `civitai.com`、`b2.civitai.com`、既有 Cloudflare R2 delivery host）／port 443／無 userinfo／
   非 IP literal／無 `..` 路徑段；上限 5 跳、重複 URL 停止；重新構造 Request，**完全不帶
   原本 header（沒有 Authorization／Cookie）**。測試用 `CIVITAI_DOWNLOAD_BASE` 指向本機 mock 時，
   只額外允許該 mock 的 host/port/scheme。
5. 串流寫入 `<root>/.<name>.<uuid>.part`（`open(..., "xb")` 獨佔建立）；
   `Content-Type: text/html` 拒絕；`Content-Length` 與 metadata 大小以紅線容忍比較，
   實際位元組與宣告長度不符視為中斷，超出 byte cap 停止。
6. 完成後比對實際 `.part` 位元組大小的 SHA256；任一不符即停止。
7. 成功前再次確認所有有效 root 沒有同名檔，才 `os.rename(part, dest)`（Windows 不用 `os.replace()`，
   目的檔存在會失敗）；失敗只清自己建立的那一份 `.part`，不動既有模型。

Error code：`BAD_VERSION_ID`、`MODEL_NOT_FOUND`、`METADATA_AMBIGUOUS`、`METADATA_INVALID`、
`METADATA_MISMATCH`、`FILENAME_INVALID`、`NO_SHA256`、`SIZE_MISMATCH`、`SHA_MISMATCH`、
`BAD_CONTENT_TYPE`、`UNSAFE_REDIRECT`、`TOO_MANY_REDIRECTS`、`NAME_CONFLICT`、
`NO_WRITABLE_LORA_DIR`、`LORA_BRIDGE_UNAVAILABLE`、`KEY_REQUIRED`、`NO_PERMISSION`、
`CIVITAI_RATE_LIMITED`、`CIVITAI_SERVER_ERROR`、`CIVITAI_OFFLINE`、`DOWNLOAD_FAILED`、`FORBIDDEN`。

## 6. 作者建議詞保存方式與資料結構

後端成功回傳：
```json
{"ok":true,"file":{"name":"...","size":123},
 "author":{"versionId":2211883,"groups":[["miku"],["blue eyes","smile"]],
           "fetchedAt":1796372837319,"fingerprint":"4117d78760e59f99"}}
```
groups 由**同一個版本回應**的 `trainedWords` 經 `_civitai_version_groups()` 拆分（逗號／換行、去重、
每組最多 40 詞、最多 20 組）；fingerprint 與既有 `civitai_version_meta()` 共用
`_civitai_version_fingerprint(version_id, groups)`，語意完全一致。

前端 `cvSaveDownloadedAuthor()` 只呼叫 `loraSet(S.loras, name, { authorSuggestions: { local, civitai } })`：
保留既有 `local.groups`，寫入 `civitai.{versionId, groups, fetchedAt, fingerprint}`，
再 `loraSave()` 走既有 `LoraMigration.saveState()`（讀回驗證）。不碰 `triggers`／`personalTriggers`、
`autoTrigger`、`enabled`、`noTriggerNeeded`、`#pos`、PromptComposer；新項目由 `loraSet` 預設
`enabled:false`，不自動加入生成。後續「整組加入／逐詞加入／全部加入」仍由既有 review 流程決定。

## 7. 所有測試案例及實際結果

### 修改後測試（全部 exit 0）
| 命令 | 結果 |
|---|---|
| `python devtools/lora_download_test.py` | **17 PASS / 0 FAIL** |
| `node devtools/lora_download_ui_test.mjs` | 6 PASS |
| `python devtools/lora_live_path_bridge_test.py` | 22 PASS（原 18 + 新增 4） |
| `node devtools/lora_recycle_bin_ui_test.mjs` | 7 PASS（契約更新後） |
| `python devtools/lora_explorer_api_test.py` | 35 PASS |
| `python devtools/lora_api_test.py` | 27 PASS |
| `python devtools/lora_personal_key_test.py` | 12 PASS |
| `node devtools/lora_core_test.mjs` | 37 PASS |
| `node devtools/lora_trigger_words_ui_test.mjs` | 10 PASS |
| `node devtools/lora_explorer_core_test.mjs` | 21 PASS |
| `node devtools/lora_personal_key_ui_test.mjs` | 13 PASS |
| `node devtools/lora_migration_test.mjs` | 17 PASS |
| `node devtools/lora_recycle_bin_test.py` | 13 PASS |
| 語法檢查 | `node --check` ×8、`python -m py_compile` ×5 全數 exit 0 |

`lora_download_test.py` 的 17 項（全 mock，無真實外部呼叫）：
1. 正常下載／驗證／安裝／作者建議回傳（並確認沒有 Authorization 送到 CDN、沒有殘留 `.part`）
2. 非法檔名（`../`、`folder/`、`C:\`、`CON.`、`LPT9.`、`x .`）逐一拒絕
3. primary 缺失／不唯一 → `METADATA_AMBIGUOUS`
4. 缺少 SHA256 → `NO_SHA256`
5. SHA256 不符 → `SHA_MISMATCH`、不安裝、清暫存
6. 大小不符 → `SIZE_MISMATCH`、清暫存
7. 同名檔衝突 → `NAME_CONFLICT`，既有檔內容不變
8. bridge 離線 → `LORA_BRIDGE_UNAVAILABLE`，不安裝
9. roots 無效／相對／不存在 → `NO_WRITABLE_LORA_DIR`，不安裝
10. 不安全 redirect → `UNSAFE_REDIRECT`，不留檔
11. allowlist 內 redirect（mock host）→ 正常安裝
12. host allowlist 單元：官方 host 與 b2 CDN 接受；`evil.civitai.com`、`evil.example`、userinfo 拒絕
13. 401 → `KEY_REQUIRED`（文案不要求設 Key）、403 → `NO_PERMISSION`、404 → `MODEL_NOT_FOUND`
14. 下載中斷 → `DOWNLOAD_FAILED`，暫存清除、不安裝
15. `text/html` → `BAD_CONTENT_TYPE`
16. 任意 URL／缺少 `X-SimpleUI`／跨站 `Origin` → 400／403
17. 同一下載版本的 fingerprint 與既有手動取得流程一致

`lora_download_ui_test.mjs` 6 項：按鈕只帶 versionId、狀態顯示、清單刷新、
只寫 authorSuggestions、回收筒入口可見且仍呼叫既有 API、`vm` 行為驗證個人詞／autoTrigger／Prompt 不變。
bridge 測試新增：roots route 註冊、loopback 守衛、格式異常 fail closed。

### 隔離瀏覽器實測（browse MCP，使用者本機 Chrome，連到臨時 27860，非正式 7860）
- 頁面載入：初始 console error 0；`document.scrollHeight - innerHeight = 0`、
  `scrollWidth - innerWidth = 0`。
- 探索modal搜尋「illustrious」：2 張卡片、2 個 `[data-cv-download]`，第一個 versionId `10605510`。
- 按下載：狀態列顯示「找不到這個 Civitai 版本…」（mock Civitai 沒有該版本的 metadata），
  樣式 `cv-dl-status bad`，符合失敗狀態設計；沒有 JS 例外。
- 本機 LoRA 清單：每列回收筒按鈕可見文字「移至回收筒」，title 說明可還原且不永久刪除；
  `#loraPickList` 沒有裁切（`scrollHeight - clientHeight = 0`）。
- 後續 console 出現多筆 `ws://127.0.0.1:27860/ws` 失敗：臨時 mock ComfyUI 不支援 WebSocket，
  屬測試環境限制，不是本次程式造成的錯誤；已把此點如實記錄，不宣稱「整場 0 錯誤」。
- 瀏覽器分頁與三個臨時行程（PID 16428 / 1756 / 10180 及其子行程）已關閉，port 27860/28188/28189 已無監聽。

## 8. 未執行測試與原因

1. **真實 Civitai API／真實 CDN／真實模型下載**：明確禁止，且會下載真實檔案；全部用 mock 取代。
2. **正式 7860／8188 上的 live 驗收**：明確禁止重啟／修改正式服務；改用隨機 port 隔離服務。
3. **live bridge `/simpleui/lora-roots` 實測**：bridge 檔案已修改，但正式 ComfyUI 未重啟（禁止），
   新 route 尚未載入 live process；只以 stub `folder_paths` 的隔離測試驗證。
   **這是正式環境要實際使用前唯一必須補做的一步（需使用者授權重啟 ComfyUI）。**
4. **既有回收筒的正式模型刪除測試**：禁止碰正式模型；既有 `lora_recycle_bin_test.py` 只用暫存假檔。
5. **API Key 相關 live 測試**：禁止讀取／測試使用者 Key；本次流程完全匿名，mock 亦未放入 Key。
6. **生圖／GPU／WD14 測試**：禁止，且與本次無關。
7. **CodeGraph sync**：改完原始碼後索引已過期，但 `.codegraph/` 視為衍生索引且本次授權限定原始碼，
   故未 sync；下次使用前應先 `codegraph status`，必要時由使用者自行 sync。

## 9. 正式服務、正式模型、使用者資料是否受到影響

**沒有。** 未啟動／停止／重啟正式 Simple UI、ComfyUI 或 WD14 Worker；未呼叫正式 7860／8188；
未讀寫正式 LoRA 資料夾、localStorage、History DB、API Key、模型或圖片；未生圖、未用 GPU；
未呼叫真實 Civitai／CDN；未做 Git 寫入。所有檔案安裝都發生在 `tempfile.TemporaryDirectory()` 底下，
測試結束即刪除。

## 10. 未解決問題與風險

1. live ComfyUI 尚未載入新的 `/simpleui/lora-roots` route；在授權重啟前，正式介面按下載會回
   `LORA_BRIDGE_UNAVAILABLE`（安全 fail closed）。
2. 同步下載會佔用一個 handler thread 直到完成；單人本機使用可接受，但没有進度百分比與取消按鈕。
3. 若 server 程序在寫 `.part` 過程中被強制終止，該 `.part` 會殘留在 LoRA root（本次沒有 TTL 清理）。
   它不會被當成模型（副檔名 `.part`），但會佔空間。
4. CDN allowlist 是固定清單；Civitai 若更換 delivery host 必須更新程式（fail closed）。
5. 未做 DNS pinning；風險由固定 host allowlist、後端自行構造 URL、匿名（無 Authorization）三層降低，
   但仍依赖 DNS/CA 正確性。
6. `sizeKB` 是 Civitai 的四捨五入值，大小比對用 0.1% 容忍（下限 64 bytes）；SHA256 才是最終完整性依據。
7. `.part` 命名使用了 UUID，與歷史規格 `<safe_name>.<task_id>.part` 不同；沒有背景 task，
   衝突由 `open(..., "xb")` 保證。
8. `AGENTS.md` 仍寫「模型下載不在現行產品中」，文件落後程式，依禁止事項未改。

## 11. 最終 Git 狀態、`git diff --check`

```
## main...origin/main [ahead 4]
 M AGENTS.md                       （任務前既有）
 M app.css                         （本次）
 M app.js                          （本次）
 M devtools/README.md              （任務前既有）
 M devtools/lora_live_path_bridge_test.py   （本次）
 M devtools/lora_recycle_bin_ui_test.mjs    （本次）
 M devtools/reports/README.md       （任務前既有）
 M history_db.py                   （任務前既有）
 M index.html                      （本次）
 M server.py                       （本次）
 M tags.js                         （任務前既有）
?? devtools/lora_download_test.py         （本次新增）
?? devtools/lora_download_ui_test.mjs     （本次新增）
?? devtools/reports/lora-explorer-download-auto-install-triggerwords-implementation-2026-12-04.md （本報告，本次新增）
（其餘大量 untracked 報告／測試為任務前既有，完整保留）
```

`git diff --check`：exit 0，無 whitespace 錯誤（只有既有 LF→CRLF 的 warning）。  
HEAD 仍為 `17ab0d04a41c98cf58400dafa88c6ad852350798`；`main...origin/main [ahead 4]` 不變；
**沒有任何 stage／commit／push／reset／restore／stash／checkout／clean**。  
ComfyUI bridge 檔案在另一個 repo 外路徑，git status 不會顯示，但已修改並在上方列出。
