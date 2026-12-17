# 文件淘汰與過時內容盤點（2026-11-28）

## 1. 結論

本輪完成唯讀文件盤點。**目前不建議直接刪除任何已追蹤的歷史開發報告**；主要問題是入口文件與測試說明落後於實際功能，以及少數已被產品決策取代的方案仍出現在主要文件導航中。

建議處理順序：

1. 更新根目錄 `README.md`、`AGENTS.md`、`devtools/README.md`。
2. 更新 `devtools/reports/README.md` 的現況、驗收狀態與文件導航。
3. 將未採用的 OAuth 設計明確標為「歷史方案／未採用」，從現行方案入口分流；保留原始報告。
4. 歷史任務報告保留，不因 HEAD、Git 數量或測試數字已過時而刪除。

本輪未修改或刪除任何既有文件，沒有 Git 寫入，沒有執行 CodeGraph sync/index，也沒有操作正式服務或使用者資料。本報告是本輪唯一新增檔案。

## 2. 開始前 Repository 狀態

- Repository：`C:\\ComfyUI\\simple_ui`
- Branch：`main`
- HEAD：`b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`
- Remote tracking：`HEAD == origin/main`，Ahead / Behind `0 / 0`
- Staged：0
- Tracked modified：0
- Untracked：既有兩個 A/B 原始資料目錄
  - `devtools/reports/lora-ab-20261126/`
  - `devtools/reports/amora-lora-ab-20261126/`
- CodeGraph：47 files、1,631 nodes、7,201 edges；狀態顯示索引最新。
- Remote Desktop Commander 設備：`DESKTOP-ADPHHAP`，本輪確認 Online。

## 3. 應優先更新的入口文件

### P0 — `README.md`（一般使用者文件）

**判斷：保留，應更新功能介紹與使用者流程；不是淘汰文件。**

目前文件的功能摘要主要描述標籤選取、生成、歷史與 WD14，幾乎沒有呈現目前已存在的主要能力。對照目前程式與路由，至少缺少：

- Prompt／Tag 編輯與組裝流程（Prompt Composer）。
- 本機 LoRA 選取、多 LoRA、權重及 Trigger Words 管理。
- Civitai LoRA Explorer、版本資訊與作者建議詞。
- 個人 Civitai API Key 的本機設定與保護相關功能。
- 歷史提示詞的套用、完整還原與分類套用等操作。

建議把「主要功能」更新為使用者看得懂的功能清單，並補上 LoRA/Civitai 的必要操作說明與安全界線。不要把開發者專用路徑、內部 API 或私人環境資訊放進公開 README。

目前仍合理、可保留的內容：ComfyUI 由使用者自行安裝管理、原生前端／Python 標準庫、環境變數、輸出目錄安全、WD14 選用功能與基本故障排除。這些內容不應因文件整體需要更新而整段刪除。

### P0 — `AGENTS.md`（開發者／Coding Agent 規範）

**判斷：保留，必須同步目前程式結構與安全契約。**

已確認的具體落差：

1. **HTML script 載入順序寫錯／不完整。** 實際 `index.html` 載入順序為：
   `dict.js` → `prompt_core.js` → `tags.js` → `tag_categories.js` → `lora_migration.js` → `app.js`。
   文件目前只列出 dict、tags、tag_categories、app，漏掉 Prompt Core 與 LoRA Migration。
2. **Repository 檔案職責漏列。** 根目錄已有 `comfy_lora_paths.py`，但文件結構表未列出。
3. **後端 API 清單落後。** 文件未列出目前已存在的 `GET /api/loras`、`GET /api/lora-meta`，以及 Civitai status/search/version、Personal API Key status/set/test/remove 等端點。
4. **前端模組契約不完整。** 仍以 `window.Tags`／`window.Dict` 為主，沒有清楚交代 Prompt Core 與 LoRA Migration 的模組責任。
5. **localStorage 契約落後。** 表格僅列舊標籤 key；目前實際還有 `ui.loras` 與 Migration backup/quarantine key、`ui.tagStats` 及其 event/favorite/broken key 家族等。應補上真正需要維持相容性的資料模型，不宜只列零散 UI 狀態。
6. **Workflow 描述過度簡化。** 文件稱目前固定 Workflow 使用標準節點，但目前已支援動態 LoRA Loader chain；應描述基礎 Workflow 與 LoRA 動態擴展，而不是讓 Agent 誤以為整條 Workflow 永遠固定。
7. **安全與 API Key 邊界應補充。** 現有文件已有通用安全規則，但沒有明確說明 Personal API Key 的本機保護、不得讀取／輸出憑證、Civitai 請求與 Redirect 的安全要求。

建議由目前程式碼逐項核對後更新，不要直接複製報告內容取代 AGENTS。尤其 localStorage 欄位應描述穩定契約與禁止事項，不必把每個暫時性 UI key 全列成永久 API。

### P0 — `devtools/README.md`（測試工具說明）

**判斷：保留，但應重寫測試目錄與環境說明。**

目前內容仍是早期 Phase 1／WD14 測試清單，且有以下問題：

- 宣稱「全部用 CDP 驅動本機 Chrome」及「每支腳本都用獨立臨時 Chrome profile」，不符合目前測試集合；目前包含 Node 純資料測試、Python API/Mock 測試、PowerShell 程序控制測試與瀏覽器 E2E。
- 只列早期 Phase 1、WD14 腳本，漏掉 Prompt Core／整合契約、History、分類套用、LoRA Migration、LoRA 核心、Civitai Explorer、Personal API Key、ComfyUI LoRA 路徑、程序控制及 UI Panel 測試。
- 「前置條件：正式 server.py（7860）與 ComfyUI（8188）都要開著」不能作為所有測試的通用前置條件；近期 E2E 以隔離 Simple UI、Mock ComfyUI、Mock Civitai、獨立 Port/profile 執行，部分測試完全不需服務。
- 舊測試數量與報告位置可能已變動，不能作為目前驗收基準。

建議按測試類型分組，逐項列出必要前置條件、是否使用正式服務、隔離方式與執行命令；把需要真實生成或特定本機 WD14 環境的腳本明確標示為特殊測試，避免一般測試誤連正式環境。

## 4. 開發報告索引需要更新，但不應刪除

### P0 — `devtools/reports/README.md`

**判斷：保留，更新現況與導航。**

已確認過時的內容：

- 「工作區目前有尚未提交的既有修改」已不符合目前狀態：追蹤檔案乾淨，main 與 origin/main 同步。
- A3 Phase 1 的測試數字仍停留在較早報告（例如 LoRA UI E2E 的早期 timeout），而本次 Git 整理前已完成的隔離 E2E 為 79 tests passed；舊報告當時的結果仍可保留，但索引不應把已解決問題繼續列為未解決。
- 「Civitai Checkpoint UI 等待逾時尚未解決」已被後續完整 UI E2E 驗收取代，應補上已解決的依據或移出目前待辦。
- 「若啟動 A3 Phase 2」及「後續可獨立調查」的敘述需要依最新產品狀態重寫，避免把已完成的 LoRA／Prompt UX 工作再次列為待做。
- API Key/OAuth 文件目前被放在同一個查找入口，容易讓讀者誤以為 OAuth 是現行實作方案；應區分已採用的 Personal API Key 路線與未採用的 OAuth 設計。

建議索引以「現行權威文件／已完成實作／歷史決策與調查／本機測試資料」分區，並在每個狀態旁標示最後核對日期。不要在索引複製完整技術細節。

## 5. 可從現行方案導航淘汰，但應保留歷史原件的文件

### `devtools/reports/lora-oauth-s1-design.md`

**判斷：從「現行方案」入口淘汰；保留為未採用方案的決策紀錄。**

該文件描述 Civitai OAuth Authorization Code + PKCE / Device Flow 設計。後續產品路線已改為個人自架使用者自行提供 Personal API Key，並已完成 Phase A、B/B1 相關實作與安全驗收。兩者不是同一個現行方案。

建議：
- 在報告開頭補上「歷史設計／未採用；現行實作請看 Personal API Key 報告」。
- 從現行 API Key 實作導航中移出，改放在「未採用方案／歷史決策」。
- 不直接刪除整份報告，因為其中的 OAuth callback、PKCE、scope 與本機安全分析仍是當時決策證據。

## 6. 應保留的歷史文件，不建議以「過時」為由刪除

以下是有明確歷史脈絡或不同任務用途的報告群：

- **A2 契約修正鏈**：`prompt-tag-system-a2-*`。各輪記錄資料模型與契約如何收斂，不是多份重複終稿。
- **A3 UX／實作**：`prompt-tag-system-a3-r1-ux-design.md`、`prompt-tag-system-a3-r2-ux-design.md`、`a3-phase1-implementation.md`、`a3-phase1-closeout-inventory.md`。設計、實作、收尾盤點用途不同。
- **LoRA Trigger Words**：audit、phase2、review-fixes-r2/r3 等文件形成調查與修正鏈，保留可追溯性。
- **LoRA Personal API Key**：Phase A、Phase B audit、implementation spec、B1 implementation、review r1/r2 等是設計、實作與審查的不同證據；不能只按檔名相似就刪除。
- **Civitai Explorer／圖片預覽**：research、S0、phase1/phase2、real-world audit 各有不同調查或驗收目的。
- **Open-source readiness**：Phase 1、2、3 與 R1/R1V/R1VR 等後綴是逐輪安全修正歷史。
- **History/category**：investigation 與 implementation 分別記錄調查及實作。
- **WD14／輸出目錄、標籤學習、指定模型核對與 A/B 實測**：均保留原始驗收與使用者決策依據。

歷史報告中的 HEAD、Git status、測試數字、當時未完成項目，應視為「當時快照」，不是目前狀態。這些內容不需要回頭改寫成今天的數字。

## 7. 不列入淘汰範圍

- `devtools/reports/lora-ab-20261126/` 與 `amora-lora-ab-20261126/`：本機 A/B JSON/PNG 原始證據，未追蹤且可能含個人 Prompt、Workflow、History 與生成圖片；本輪不讀取、不移動、不刪除。
- `.pytest_cache/README.md`、Python cache 等：工具產生的快取／執行產物，不屬於正式文件整理範圍。
- `SECURITY.md`、`.github/PULL_REQUEST_TEMPLATE.md`：目前沒有足夠證據認定需要淘汰；應另依安全政策與協作方式檢查。

## 8. 建議的文件整理執行順序

1. 先更新 `AGENTS.md`，以目前程式碼建立正確的技術事實。
2. 依更新後的功能與安全邊界修訂公開 `README.md`。
3. 重建 `devtools/README.md` 的測試分類與隔離執行說明。
4. 更新 `devtools/reports/README.md`，校正狀態與文件導航。
5. 對 `lora-oauth-s1-design.md` 加上未採用標記，並調整索引位置。
6. 完成後跑 Markdown 相對連結檢查、文件內 API／路徑核對、`git diff --check`；不需要為純文件工作重跑 GPU 或正式服務測試。

本輪只提出整理方案，未取得文件更新／淘汰授權前，不應刪除或改寫上述文件。

## 9. 結束狀態

- 盤點範圍：根目錄 `README.md`、`AGENTS.md`、`devtools/README.md`、`devtools/reports/README.md)，以及主要 A2/A3、LoRA、Civitai、WD14、Open-source readiness 歷史報告。
- 已對照目前 `index.html` script 載入順序、`server.py` 路由、目前測試檔案清單與實際 localStorage key 使用。
- 沒有刪除、搬移、重新命名或修改既有文件。
- 沒有修改程式碼、設定、模型、圖片或使用者資料。
- 沒有 Stage、Commit、Push、Reset、Restore、Stash、Checkout、Clean。
- 本報告建立後預期只增加一個未追蹤 Markdown 報告；原有兩個 A/B 原始資料目錄保持不變。
