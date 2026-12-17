# LoRA 探索下載、自動載入作者建議詞與本機管理：唯讀調查

日期：2026-12-04  
任務性質：唯讀調查；僅新增本報告，未修改程式、測試、設定或使用者資料。

## 1. 結論

**三項需求可整合成同一條流程，不需要讓使用者下載後再手動輸入 Civitai 網址抓觸發詞。**

目前專案已具備：
- Civitai 公開 LoRA 搜尋、版本級適配分類、檔案資訊與作者 trainedWords 中繼資料。
- `ui.loras` 的作者建議資料結構，可保存 Civitai versionId、觸發詞群組、取得時間與 fingerprint。
- 本機 LoRA 移至 Windows 資源回收筒的 API、UI 按鈕與 ComfyUI live-path bridge。

目前缺少：
- 探索結果中的直接下載按鈕。
- 從 Civitai 安全下載檔案到 ComfyUI 當下有效 LoRA 資料夾的後端流程。
- 下載完成時，將同一個版本的作者建議詞直接保存到該 LoRA 設定，不再要求使用者貼版本網址。
- 將既有資源回收筒入口放到使用者容易找到的本機 LoRA 管理位置／探索安裝完成後的操作流程。

## 2. 開始時 Repo 與環境狀態

- Repo：`C:\ComfyUI\simple_ui`
- Branch：`main`，HEAD：`17ab0d04a41c98cf58400dafa88c6ad852350798`
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- Git：`main...origin/main [ahead 4]`；工作區原有大量 tracked 修改與 untracked 檔案／報告。本次未覆蓋、清理或還原。
- CodeGraph：74 files / 2,744 nodes / 11,929 edges，索引最新。
- `devtools/LESSONS.md`：不存在。
- 正式服務唯讀探測：Simple UI 7860 HTTP 200；ComfyUI 8188 HTTP 200；未啟停服務。
- ComfyUI bridge 唯讀探測：對 `/simpleui/lora-path` 傳入刻意無效的路徑穿越名稱，回 HTTP 400，證明目前 live ComfyUI 已載入 bridge route 並執行輸入驗證；未取得或記錄任何模型絕對路徑。
- 本次未操作真實 Civitai API、未下載檔案、未碰模型、未生圖、未執行測試、未做 Git 寫入。

## 3. 現有 Civitai 探索功能

### 3.1 已有資料

`server.py::_normalize_civitai_item()` 已將搜尋結果版本的下列欄位正規化：
- `id`、`name`、`baseModel`、`baseModelType`
- `trainedWords`
- `files[]`：`name`、`sizeKB`、`format`、`primary`、`sha256`、`downloadUrl`

前端 `app.js::cvRenderCard()` 會顯示版本、適配狀態、部分作者觸發詞、主要檔案名稱／格式／大小，以及「在 Civitai 開啟這個版本」連結。

### 3.2 缺少的功能

- 搜尋結果版本卡片沒有下載按鈕。
- `server.py` 沒有 `/api/civitai/download/*` 路由或下載 Worker。
- 搜尋結果雖包含 `downloadUrl`，目前只當中繼資料傳給前端，沒有下載流程使用它。
- 現有 `GET /api/civitai/version?id=...` 主要回傳 `trainedWords` 解析後的 groups、versionId、fingerprint、fetchedAt；沒有把下載所需 primary file metadata 與授權條件整合進同一個下載交易。

因此不能只在前端把現有 Civitai URL 改成下載連結：下載必須由本機後端執行，並自行驗證版本、檔案與目的地。

## 4. 作者建議詞可直接整合到下載流程

現有資料模型已經支援，不必新增第二套格式：

`ui.loras` 每個 LoRA 的 `authorSuggestions.civitai` 可保存：
- `versionId`
- `groups`（保留作者原始群組）
- `fetchedAt`
- `fingerprint`

目前手動流程是：
1. 使用者在本機 LoRA 觸發詞面板貼 Civitai 版本網址／ID。
2. `loraLinkCv()` 解析 versionId。
3. `loadCivMeta()` 呼叫 `GET /api/civitai/version`。
4. 成功後寫入 `S.loras` 並保存 localStorage。

這條流程可以改成下載完成時自動執行同樣的資料保存，不再要求使用者重新輸入網址。下載任務應以 `versionId` 為唯一入口，由後端取得並驗證檔案 metadata，同時取得同一版本的 `trainedWords`；下載成功後前端將回傳的作者 groups 寫入新 LoRA 的 `authorSuggestions.civitai`，再保存並刷新本機清單。

**重要語意：自動取得／保存作者建議詞，不等於自動把作者詞注入 Prompt。** 現行設計明確區分作者建議與個人觸發詞；作者詞應先出現在觸發詞管理面板，使用者選擇加入「我的觸發詞」後才依既有 `autoTrigger` 設定進入 Prompt。這能保留原本的使用者控制權。

## 5. 下載目的地：現有 bridge 可延伸，不應猜路徑

### 已有能力

- ComfyUI custom node：`custom_nodes/sid_simple_ui_lora_bridge/__init__.py`
- `GET /simpleui/lora-path` 在 live ComfyUI process 內使用 `folder_paths.get_full_path_or_raise("loras", name)`，並回報實際解析路徑與 root。
- Simple UI 的 `server.py::_lora_bridge_lookup()` 已能安全呼叫此 bridge；現有回收筒功能使用它確認實際模型位置。
- 本次 live 唯讀探測確認 bridge route 已載入。

### 尚缺能力

現有 bridge 只解析「已存在的 LoRA 檔案」，不能列出新下載應寫入的有效目的地 roots。因此不能把現有檔案解析路由直接拿來猜新檔案路徑，也不能硬編碼 `ComfyUI/models/loras`。

### 建議最小補足

在同一個 ComfyUI bridge 增加只供 Simple UI 後端呼叫的唯讀 roots 查詢：
1. 從 live ComfyUI 的 `folder_paths.get_folder_paths("loras")` 取得當下實際註冊的路徑與順序。
2. Simple UI 只選擇已存在、可寫、通過路徑邊界／reparse point 驗證的目錄；不擅自建立資料夾。
3. 依 ComfyUI 搜尋順序選第一個可用目錄。
4. 對所有有效 roots 做同名檔檢查；任一目錄已有同名檔就拒絕，避免遮蔽或下載覆蓋。
5. bridge 不可用、路徑資訊不完整或驗證失敗，一律停止下載，不猜測 fallback。

這比舊的 `comfy_lora_paths.py` 子程序重建路徑更直接：現在已有 live ComfyUI bridge，下載目的地應以 live process 回報為準。舊 B1 路徑重建報告中的 A/B/C 規則不能被當成已接入下載功能。

## 6. 下載流程建議

探索卡片每個版本提供「下載」按鈕；第一版只處理該版本唯一的 primary `.safetensors` 檔案。

建議流程：
1. 前端只送 `versionId`，不接受使用者貼任意 URL，也不把 Civitai 的原始 `downloadUrl` 當可信目的地。
2. 後端向官方版本 API 重新取得 primary file、檔名、大小、SHA256、授權／可用性資訊與 trainedWords；primary 不唯一或 metadata 不完整即停止。
3. 取得 live ComfyUI LoRA roots，驗證目的地與檔名；拒絕路徑分隔符、非法 Windows 檔名、非 `.safetensors`、同名檔及不可寫目錄。
4. 由後端串流下載至本次任務專屬 `.part` 檔，驗證大小與 SHA256，成功後以不覆蓋既有檔案的原子改名完成安裝。
5. 失敗／取消只清理由本次任務建立的暫存檔，不碰其他使用者檔案。
6. 完成後把同版本作者建議詞寫入 `ui.loras`，刷新 ComfyUI LoRA 清單，讓使用者可以直接選用。

Civitai Personal API Key 目前是選用設定；匿名搜尋維持匿名。Key 目前只實際用於 `/me` 測試，並沒有下載功能。未來下載只在版本明確要求授權時使用 Key；未設定時提示需要 Key，401 與 403 分開呈現。Authorization 不得跟隨 redirect 傳到 CDN。

既有歷史規格 `lora-personal-api-key-phase-b-implementation-spec.md` 已記錄 primary file、SHA256、redirect allowlist、同名保護、`.part`、取消與進度輪詢等安全要求；但該規格的路徑重建方案需要依目前 live bridge 現況調整，不能照搬成另一套路徑來源。

## 7. 刪除按鈕現況：功能存在，但位置可能不符合使用者預期

已確認目前程式碼與正式服務提供的前端檔案：
- `app.js::renderLoraPick()`：本機 LoRA 選擇清單每一列右側已產生資源回收筒按鈕（`data-lora-act="recycle"`）。
- `app.js::recycleLora()`：二次確認後呼叫 `POST /api/lora-recycle`；成功才清除該模型的個人設定並刷新清單。
- `server.py::_lora_recycle()`：透過 live bridge 驗證實際路徑，再呼叫 Windows Shell `FOF_ALLOWUNDO` 移入資源回收筒；不以永久刪除作 fallback。
- 本次對目前 7860 的 `/app.js` 做唯讀 GET，確認實際提供的 JS 已包含該資源回收筒按鈕。

因此「刪除功能完全不存在」並不符合目前磁碟程式碼與服務所提供 JS 的狀態。更精確的問題是：按鈕目前位於「角色 LoRA」的本機選擇清單，不在 Civitai 探索結果卡片；本次沒有操作使用者 Chrome，因此尚未確認目前開啟中的頁面是否已載入這版 UI、或按鈕在實際版面中的可見性。

建議不再重做第二套刪除 API；保留既有資源回收筒功能，並讓下載完成的 LoRA 出現在同一個本機管理清單。若要改善可發現性，可在本機 LoRA 管理區明確呈現「移至資源回收筒」操作，而不是在 Civitai 搜尋結果放一顆會永久刪除的按鈕。

## 8. 建議的整合實作範圍

建議將下一個正式任務命名為「LoRA 探索一鍵下載與安裝整合」，涵蓋：
- Civitai 版本 primary file metadata 與下載授權驗證。
- live ComfyUI LoRA roots bridge（沿用既有 custom node）。
- 單一下載任務、進度／取消、暫存檔、SHA256、同名保護。
- 完成後自動保存同版本作者建議詞，刷新本機 LoRA 清單。
- 本機 LoRA 清單的回收筒按鈕可發現性確認；沿用現有回收筒 API，不重造刪除機制。

第一版不做多工下載、下載歷史、斷點續傳、OAuth、任意 URL／路徑輸入，也不自動啟用 LoRA 或把作者建議詞直接注入 Prompt。

## 9. 未執行項目與風險

- 本次未執行測試；沒有修改程式，因此未建立測試基準。
- 未下載模型、未寫入任何 LoRA 目錄、未觸碰使用者模型。
- 未呼叫真實 Civitai API；下載端點、授權與 CDN redirect allowlist 必須在正式實作階段依最新官方行為重新驗證。
- 未執行真實瀏覽器 UI 驗收；只確認 7860 提供的 `app.js` 含有回收筒按鈕。
- 未驗證下載完成後 ComfyUI `/models/loras` 是否即時刷新；需在隔離環境以 mock ComfyUI／mock Civitai 測試，再做受控 live 驗收。
- 未操作正式服務、模型、localStorage、History DB、API Key 或 Windows 資源回收筒。
- 未做任何 Git 寫入。

## 10. 結論

**可進入技術規劃與實作任務拆解。** 核心資料結構與回收筒機制已存在；真正缺口是安全下載流程、live LoRA 目的地 roots、下載與作者建議詞的一次性整合，以及 UI 入口的可發現性。應沿用既有架構，避免再要求使用者手動連結同一個 Civitai 版本。
