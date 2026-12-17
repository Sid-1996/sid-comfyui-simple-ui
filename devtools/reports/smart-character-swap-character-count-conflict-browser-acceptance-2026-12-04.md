# Smart Swap P1 角色數量矛盾標記：真實瀏覽器驗收

- 日期：2026-12-04
- Repo：`C:\ComfyUI\simple_ui`
- 驗收方式：獨立 Chrome 設定檔，透過真實頁面 DOM／使用者事件執行
- 範圍：只驗證角色數量提問與套用閘門；不正式套用、不生圖、不修改正式資料

## 1. 開始前狀態

- RDC 設備：DESKTOP-ADPHHAP，Online。
- Branch：`main`
- HEAD：`17ab0d04a41c98cf58400dafa88c6ad852350798`
- Git：`main...origin/main [ahead 4]`
- Simple UI：`http://127.0.0.1:7860/`，開始前 HTTP 200。
- ComfyUI：`http://127.0.0.1:8188/`，開始前 HTTP 200。
- 兩項正式服務在驗收前已經運行；本次沒有啟動、停止或重啟。

## 2. 測試環境隔離

- 使用 Chrome 158，獨立設定檔：`%TEMP%\sid-smart-swap-acceptance-20261204`。
- 使用獨立遠端除錯連接埠 9227；未使用使用者既有 Chrome 設定檔。
- 隔離設定檔初始 localStorage 只有 `ui.settings`，沒有預先建立或寫入 `ui.loras`。
- 驗收期間攔截並記錄 Storage `setItem`／`removeItem` 呼叫，若有呼叫則不執行寫入。
- 完成後關閉隔離 Chrome；9227 已無回應。正式 Chrome 未被關閉。

## 3. 測試來源

從正式 History API 以 GET 讀取歷史項目，選用：
- image_id：`0d3a016e41fb669d28a13981`
- 來源標籤包含：`1girl`、`1boy`、`solo_focus`
- `sel_present=1`，使用原始歷史 Prompt 標籤。
- 以頁面「最近」區第一張圖片開啟燈箱，再按「智慧換角」；不是直接呼叫內部函式。

本機 LoRA API 以 GET 確認 `Amora.safetensors` 存在。此 LoRA 沒有可用的角色觸發詞，因此依 UI 指示在隔離頁面的「進階修正」手動輸入角色名稱 `Amora`，並勾選身份確認。沒有修改正式 LoRA 設定或模型檔。

## 4. 實際瀏覽器驗收結果

| 步驟 | 操作 | 結果 |
|---|---|---|
| 1 | 從真實歷史圖片開啟智慧換角 | PASS，來源圖片與歷史項目一致 |
| 2 | 檢查角色數量提示 | PASS，顯示「看不出這張圖有幾位角色」及「這張圖只有一位主要角色嗎？」 |
| 3 | 選擇 Amora、手動填入角色名稱並確認身份錨點 | PASS，身份確認控制項啟用且標示 Amora |
| 4 | 不回答角色數量，按「產生預覽」 | PASS，角色數量提問仍在，確認套用按鈕保持停用 |
| 5 | 回答「不，不只一位」 | PASS，顯示「你說這張圖不只一位角色」，確認套用按鈕保持停用 |
| 6 | 改回答「是，只有一位」 | PASS，顯示「你已確認：這張圖只有一位主要角色」，差異預覽正常顯示，確認套用按鈕啟用 |

注意：未回答時畫面可顯示受阻擋的差異內容，但確認套用按鈕維持停用；沒有形成可正式套用的狀態。

## 5. 資料安全檢查

- 沒有點擊「確認套用」。
- 沒有呼叫正式套用流程。
- 隔離頁面 Storage 寫入記錄：0 次。
- 隔離頁面 localStorage key 清單仍只有 `ui.settings`。
- 瀏覽器網路請求只觀察到 GET（頁面資源、History 圖片、LoRA 清單）；沒有 POST、PUT、DELETE。
- 沒有生圖、GPU 測試、歷史資料庫寫入或正式 localStorage 寫入。
- 本輪沒有觀察到瀏覽器 console error 或未捕捉例外。

## 6. 結束後狀態

- Simple UI：驗收後 HTTP 200。
- ComfyUI：驗收後 HTTP 200。
- 隔離 Chrome 除錯連接埠 9227：已關閉，HTTP 無回應。
- Branch／HEAD 未變：`main`／`17ab0d04a41c98cf58400dafa88c6ad852350798`。
- Git 仍為 `main...origin/main [ahead 4]`。
- `git diff --check` exit 0；只有既有 LF／CRLF 提示，沒有 whitespace error。
- 沒有修改程式碼、Stage、Commit、Push 或其他 Git 寫入。
- 原有 tracked 修改與 untracked 檔案全部保留。

## 7. 結論

**真實瀏覽器非破壞性驗收通過。** 角色數量矛盾來源會要求使用者回答；未回答與回答「不只一位」都不能套用；只有使用者明確回答「只有一位」後，才會啟用確認套用按鈕並顯示差異預覽。

本輪沒有正式套用，因此驗證範圍止於 UI 與套用閘門，不代表已驗證正式資料寫入交易或實際生圖結果。
