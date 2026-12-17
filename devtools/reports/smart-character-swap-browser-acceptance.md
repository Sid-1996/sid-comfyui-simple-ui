# Smart Character Swap — 真實瀏覽器實機驗收報告

- 日期：2026-12-04（Asia/Taipei）
- 任務：以真實 Chrome（browse MCP，非 App 內建 `browser`、非 HTTP 靜態檢查）驗收 Smart Character Swap UI 原型。
- 授權：真實瀏覽器操作、低風險唯讀檢查、新增本報告；禁止生圖、正式服務啟停（Simple UI 例外授權）、ComfyUI 啟停、寫入正式 Prompt／LoRA／localStorage／歷史／圖片、修改程式或 Git 寫入。本輪未按下最終「確認套用」。

## 1. 開始時環境與 Git

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch／HEAD／Remote | `main`／`17ab0d04a41c98cf58400dafa88c6ad852350798`／`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| `git status --short --branch` | `## main...origin/main [ahead 4]`；起始 tracked 修改：`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`；既有未追蹤測試／報告（含前幾輪 Smart Swap 檔案）全部保留。 |
| CodeGraph | 70 files／2,609 nodes／10,790 edges，**有 pending changes：1 added、3 modified**；本輪未 sync（唯讀驗收）。 |
| `devtools/LESSONS.md` | 不存在，未建立。 |
| 7860 | LISTEN `127.0.0.1:7860`，PID 7984，`python.exe` with `-X utf8 server.py`；系統中只有這一個 python/pythonw 行程，無其他同名程序。依頁面內容確認為本專案 Simple UI。 |
| 8188 | 無 LISTENER（ComfyUI 關閉），本輪未啟動。 |
| 瀏覽器 | `browse status`：`connected:true`，`chrome-this-computer` 已連線，tabs 0、無使用者借出分頁；未發現其他使用者正在操作 Simple UI。 |
| 必讀 | `C:\ComfyUI\AGENTS.md`、`simple_ui/AGENTS.md`、rule-design、prototype-a、ui-integration-design、ui-prototype、ui-safety-fix 均已讀取。 |

> 注意：`browse.eval` 預設隔離世界讀不到頁面 JS 全域；涉及 `window.SmartSwapCore` 的檢查皆以 `world:"main"` 重新驗證，避免誤判「模組未載入」。

## 2. 真實操作證據（摘要）

- 首頁：`GET /?v=scs1` → 200，標題「簡易生圖」，`document.readyState=complete`；script 順序實測為 `dict → prompt_core → tags → tag_categories → lora_migration → smart_swap_core → app.js`。`world:"main"` 讀到 `window.SmartSwapCore.version = "prototype-ui/1"`，API 含 `planCharacterSwap/buildApplyView/fingerprint/norm`；`window.Tags`、`window.TagCategories` 皆存在。
- 桌面尺寸 1685×825：`scrollHeight=825=innerHeight`、`scrollWidth=1685=innerWidth`（首頁不捲動）。
- 燈箱：點結果圖卡開啟，`#lbSwap` 存在、enabled、文字「智慧換角」，title 為「只換角色特徵；服裝、動作、背景與補充描述預設保留，確認後才寫入。」；30 張最近圖全部為此狀態。燈箱計數「1 / 30」。
- 歷史庫搜尋 reconstructed 圖 `ui_9894797f-..._00002_.png`：搜尋狀態「找到 1 筆」，點卡片開燈箱後 `#lbSwap` 文字變為「智慧換角（推定）」，title 為「標籤是從圖片重新推測的，不是原始 Prompt；只提供預覽，需你逐項確認。」→ 推定來源有明確區隔。
- 歷史資料分布（瀏覽器內唯讀分頁查询，208 筆／3 頁）：`original 32`、`reconstructed 176`、`unavailable 0`。
- LoRA API：瀏覽器內 `fetch('/api/loras')` → **503**，body `{"ok":false,"comfy":false,"code":"COMFY_OFFLINE","error":"ComfyUI 沒有連線，讀不到 LoRA 清單…"}`；UI 未崩潰，Modal 顯示「目前沒有本機 LoRA 可選，請先到「角色 LoRA」加入。」
- Modal 初始：`#modalTitle=智慧換角`，有「不會複製…」說明、角色名稱欄、「我確認以上是目標角色的身份」與「我確認這張圖只有一位主要角色」兩核取方塊皆 **未勾**、「產生預覽」disabled；在 reconstructed 來源另有 `.ca-recon-warning` 含「推定資料／WD14」。
- 取消：點 `.modal-foot [data-close]` 或 Esc，Modal 與燈箱皆關閉；前後比對 `#pos`、`#neg`、`localStorage['sel']`、`ui.extra`、`ui.loras`、`ui.settings` 完全一致（含已存在的 Amora LoRA 與自訂 Negative）。
- 窄視窗 900×700：Modal card 在視窗內（top 56 / bottom 644、left 65 / right 825），「產生預覽」按鈕可見；`#modalBody` `overflow:auto`、`scrollHeight 528 > clientHeight 519`（可捲）；`scrollWidth 890 <= innerWidth 900`。另測得整頁 `scrollHeight=1624 > innerHeight=700` **在 Modal 關閉時亦相同**，屬既有響應式版面行為，非本功能造成。
- Console：第一個分頁共 8 條，皆為資源錯誤——7×`/comfy/system_stats` 502、1×`/api/loras` 503；第二個分頁 1 條 502。無 JavaScript exception、無 Smart Swap 相關錯誤。
- 截圖（工具回傳的 server-local 路徑）：
  - `\\?\C:\Users\user\AppData\Local\Temp\opencode\scs_lightbox.png`
  - `\\?\C:\Users\user\AppData\Local\Temp\opencode\scs_modal_initial.png`
  - `\\?\C:\Users\user\AppData\Local\Temp\opencode\scs_reconstructed_lightbox.png`
  - `\\?\C:\Users\user\AppData\Local\Temp\opencode\scs_modal_narrow.png`
  - `\\?\C:\Users\user\AppData\Local\Temp\opencode\scs_narrow_check.png`

## 3. A～G 驗收結果

### A. 初始畫面與入口

| 項 | 結果 | 說明 |
|---|---|---|
| A1 真實 Chrome 開 7860、載入完成 | **PASS** | 200、標題正確、模組與全域皆載入，見上。 |
| A2 Console／Network 錯誤記錄 | **PASS** | 僅 502 `/comfy/system_stats` 與 503 `/api/loras`，皆因 ComfyUI 關閉；無 JS 錯誤。 |
| A3 燈箱「智慧換角」入口存在 | **PASS** | `#lbSwap` 存在且可用於 original 與 reconstructed 來源。 |
| A4 入口不出現在不適用狀態 | **PASS（reconstructed）／BLOCKED（unavailable）** | reconstructed 實測显示「（推定）」與警告；本機歷史 208 筆中 unavailable 為 0，無法驗證 disabled 狀態，不偽造。 |
| A5 Modal 開啟／關閉／返回 | **PASS** | 開關正常、Esc 可關、無錯誤殘留。 |

### B. 目標 LoRA 選擇

| 項 | 結果 | 說明 |
|---|---|---|
| B1 ComfyUI 關閉時錯誤處理 | **PASS** | `/api/loras` 503 `COMFY_OFFLINE`，白話提示出現。 |
| B2 503 不致 UI 崩潰 | **PASS** | 頁面、燈箱、Modal、其他功能皆正常。 |
| B3 無可用 LoRA 記錄為環境限制 | **BLOCKED** | `S.loraList` 為空，Modal 無 LoRA 選項；依授權未啟動 ComfyUI。 |
| B4 使用安全測試狀態選 LoRA | **NOT APPLICABLE** | 不偽造正式資料；未使用任何模擬 LoRA 清單當作真實驗收結果。 |

### C. 身份確認與安全條件

| 項 | 結果 | 說明 |
|---|---|---|
| 身份錨點需明確確認 | **BLOCKED（Partial observed）** | 實測確認核取方塊預設未勾；因無 LoRA 無法走到「確認後產生可套用計畫」。 |
| 單一角色需明確確認 | **BLOCKED（Partial observed）** | 同上，核取方塊預設未勾、預覽按鈕 disabled。 |
| 未確認前不得產生可套用計畫 | **PASS** | 「產生預覽」disabled，Modal 初始沒有 plan 區塊。 |
| 切換 LoRA 清空舊身份／特徵／勾選／plan／fingerprint | **BLOCKED** | 需兩個可選 LoRA 才能在真實 UI 切換；本輪由 vm 隔離測試（safety-fix 測試 15）覆蓋，不冒充瀏覽器 PASS。 |
| 不靠 Vision／confidence 自動判定 | **NOT APPLICABLE** | 原型未接 Vision／confidence，UI 也無相關控制項。 |

### D. 替換預覽與逐項選擇

| 項 | 結果 | 說明 |
|---|---|---|
| 白話分類與原因可讀 | **BLOCKED（部分可見）** | 只觀察到「只換角色；不會複製…」等固定說明；實際五區需 plan。 |
| 逐項勾選／取消並同步更新 | **BLOCKED** | 無 plan，無項目可勾。 |
| 未知標籤保留／不整類清空／Negative 分離 | **BLOCKED** | 需 plan 才能驗證；取消流程已實測 Negative 與所有 localStorage 值不變。 |
| 多角色或角色數不明停止 | **BLOCKED** | 需 plan 與角色數輸入；本輪僅確認單角色核取方塊存在且預設未勾。 |

### E. `posText` 雙來源

全部 **BLOCKED**：兩種補充描述選項與「最後會寫入的補充描述」只在 plan 產生後渲染；本輪因無 LoRA 無法產生 plan，故未在真實瀏覽器驗證預設目前 `#pos`、切換歷史 `extra`、缺漏停用等行為。既有 vm 測試（UI 測試 5、6）覆蓋，但不列為瀏覽器 PASS。

### F. 指紋與過期狀態

全部 **BLOCKED**：fingerprint 的 UI 整合需在 plan 存在時才可觸發（也就是 `swApply()` 前置檢查）；本輪未按下最終確認，亦無法產生 plan。核心／UI 隔離測試（core 24、UI 10、11、16）有證據，但不冒充實機結果。

### G. 確認套用安全性

| 項 | 結果 | 說明 |
|---|---|---|
| 不按最終確認 | **PASS** | 全程未點 `[data-sw="apply"]`，無正式寫入。 |
| 套用前再次驗證來源／LoRA／fingerprint | **NOT APPLICABLE／BLOCKED** | 未執行確認；僅能由程式碼與隔離測試確認，非瀏覽器 PASS。 |
| Negative／Seed／尺寸／步數／CFG／Checkpoint／其他 LoRA 不變 | **PASS（觀察範圍）** | 開 Modal、切來源（reconstructed／original）、取消、Esc 前後，`#neg`、`ui.settings`、`ui.loras`、`sel`、`ui.extra` 逐字相同。 |
| 未啟用 LoRA 預覽說明 | **BLOCKED** | 無法選到 LoRA；`ui.loras` 中既有 Amora 已是 enabled，不能用它冒充「未啟用」情境。 |
| 非原子寫入不說成原子交易 | **PASS（文件／程式一致性）** | ui-prototype 報告已明確標註非原子與部分失敗風險；本輪無寫入可驗。 |

### 六、畫面與操作體驗

| 項 | 結果 | 說明 |
|---|---|---|
| Modal 完整顯示 | **PASS** | 1685×825 與 900×700 皆完整可見。 |
| 內容過長可捲 | **PASS** | 900×700 下 `.modal-body` overflow auto、scrollHeight 528 > clientHeight 519。 |
| 按鈕／文字未被遮擋 | **PASS** | Modal card 與「產生預覽」按鈕皆在視窗內。 |
| 操作步驟易理解 | **PASS** | 編號 1／2／3、白話警示與「不會複製構圖姿勢」說明。 |
| 錯誤與不可用白話說明 | **PASS** | 「目前沒有本機 LoRA 可選…」、reconstructed 警告、503 `COMFY_OFFLINE` 提示。 |
| 關閉再開無殘留 | **PASS** | 關閉後 `#modal.hidden`、`#lightbox.hidden` 皆 true，資料比對不變。 |
| 較窄視窗 | **PASS（含備註）** | 元件配置正常；整頁可捲 1624>700 在 Modal 關閉時亦存在，為既有版面行為。 |

## 4. 严重程度分級

- **P0**：無。
- **P1（環境／設計限制）**：ComfyUI 關閉時 `/api/loras` 回 503，`S.loraList` 為空，即使 `ui.loras` 已存有 Amora（enabled、含 personalTriggers），UI 仍完全無法選擇目標 LoRA，整體換角流程 BLOCKED。原型目前過度依賴 ComfyUI 在線；是否改为允许从已保存 LoRA 选取须产品决策，且不得在本轮扩大授权。
- **P2**：900×700 窄視窗下整頁 `scrollHeight=1624 > innerHeight=700`（Modal 關閉時亦然），與「一屏不捲動」的桌面原則在窄視窗有落差；非本功能引入。
- **P2**：208 筆歷史中 176 筆為 reconstructed；入口虽明确标注「（推定）」且核心禁止自动套用，但大量舊圖只能預覽不能一鍵套用，使用者需預期此限制。
- **P2**：本輪 unavailable 來源為 0 筆，disabled 入口狀態未被真實資料覆蓋。

## 5. 未驗證項目與原因

- 所有需「先有可選 LoRA → 產生 plan」的 D／E／F 與 C 的切換 LoRA 項目：ComfyUI 關閉、503，且禁止啟動 ComfyUI 或偽造清單。
- 最終確認套用（G 的寫入路徑）：明確禁止寫入正式 Prompt／LoRA／localStorage；未按下按鈕。
- unavailable 來源的入口 disabled：本機無此類歷史資料。
- Vision／Qwen：不屬原型 A 授權範圍。

## 6. 修改與 Git

本輪**未修改**任何程式、HTML、CSS、測試、設定、localStorage、歷史資料、圖片或模型；未啟動／停止任何服務；未操作生圖；未做 Git stage／commit／push／reset／restore／stash／checkout／clean。唯一新增檔案為本報告。Git 起始與最終 branch／HEAD／ahead 4 相同，既有修改與未追蹤檔案全部保留。

## 7. 結論與下一步

**結論：部分通過。** 真實瀏覽器已證實首頁／模組載入、燈箱入口（含 reconstructed 明確標示）、Modal 初始安全狀態、取消不寫入、Console 僅預期外部 502/503 錯誤，以及窄視窗元件配置正常。核心換角操作流程（選 LoRA → 身份確認 → 預覽 → 逐項勾選 → 補充描述來源 → stale 防護 → 確認套用）因 ComfyUI 關閉造成 LoRA 清單 503 而**全部 BLOCKED**，非 FAIL。

下一步建議（需另行授權）：
1. 在 ComfyUI 開啟的隔離／受控環境重跑 C～G，並用真實 LoRA 清單驗證切換清空與逐項選擇。
2. 產品決策：是否讓原型在 ComfyUI 離線時仍可從 `ui.loras` 已保存 LoRA 選擇目標，以降低 P1。
3. 就 900×700 整頁捲動做獨立版面審查（既有行為，不建議在本功能內順手改）。

---

**一句話結論：** 真實 Chrome 可正常操作且安全欄位未被寫入，但 LoRA 清單因 ComfyUI 關閉回 503，導致換角主流程無法在實機驗證；本輪判定為「部分通過」，未發現 P0 問題。
