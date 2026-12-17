# Smart Swap 唯讀瀏覽器驗收報告

- 日期：2026-12-04
- Repo：`C:\ComfyUI\simple_ui`
- 任務：Smart Swap 真實瀏覽器非破壞性驗收
- 授權：唯讀檢查與新增本報告；禁止正式套用、生圖、修改正式 localStorage、程式碼修改及 Git 寫入
- 結論：**UI 互動項目大致通過，但發現一項 P1 角色數量誤判；不建議進入正式套用驗收，應先修正並回歸。**

## 1. 環境與工作區基準

| 項目 | 開始／結束確認 |
|---|---|
| RDC | DESKTOP-ADPHHAP，Online |
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Git | `main...origin/main [ahead 4]` |
| CodeGraph | 74 files、2,743 nodes、11,889 edges；索引 up to date |
| Simple UI | PID 2444，`server.py`，127.0.0.1:7860，HTTP 200 |
| ComfyUI | PID 13516，`ComfyUI\main.py`，127.0.0.1:8188，HTTP 200 |

兩項服務在任務開始前已經運行；本輪未啟動、停止或重啟任何正式服務。

開工前 Git 工作區已有 8 個 tracked 修改及大量 untracked 檔案。結束時狀態與開始前一致（僅本報告為新建檔案）；未覆蓋、清理或移動任何既有修改與報告。未執行 Stage、Commit、Push、Reset、Restore、Stash、Checkout 或 Clean。

已讀取 `C:\ComfyUI\AGENTS.md` 與 Repo 的 `AGENTS.md`。指定的 `devtools/LESSONS.md` 不存在（ENOENT），未能讀取。

## 2. 驗收方法與資料安全

1. 使用 Browse 連接使用者本機 Chrome，開啟 `http://127.0.0.1:7860/` 的唯讀分頁（readOnly=true），確認頁面標題「簡易生圖」、ComfyUI 連線狀態與主要 UI 控制項；完成後關閉本輪建立的分頁。
2. 為了不觸碰正式 Chrome profile 的 localStorage，詳細互動改在獨立臨時 Chrome profile 執行。使用現有 `devtools/cdp_lib.mjs` 啟動隔離 Chrome，僅在該 profile 寫入合成的 `ui.loras` 測試 fixture。
3. 隔離瀏覽器只對正式服務執行必要 GET：`/api/loras`、`/api/history` 及歷史圖片讀取。沒有 POST、PUT、DELETE。
4. 選取既有歷史資料作為來源，不新增或修改歷史紀錄；操作只進行到差異預覽，沒有按「確認套用」。

## 3. 驗收結果

| 驗收項目 | 結果 | 證據 |
|---|---|---|
| Smart Swap 所在頁面正常載入 | PASS | 真實 Chrome 顯示「簡易生圖」；首頁主要控制項與「ComfyUI 已連線」可見 |
| LoRA 角色名稱自動帶入 | PASS | 隔離 profile 選取本機 `Amora.safetensors` 後，畫面自動顯示角色名稱「Amora」 |
| 作者詞互斥替換候選預設不勾選 | PASS | 來源含 `blue eyes`，作者建議 `purple eyes`；顯示 `blue eyes → purple eyes`，checkbox 初始為 unchecked |
| 勾選／取消後摘要更新 | PASS | 勾選後摘要由「會換掉 1 個」更新為「會換掉 2 個」；取消後回復「會換掉 1 個」，候選恢復未勾選 |
| 未知作者詞不被誤判為可替換 | PASS | 合成未知詞 `mystery foo` 出現在「目前無法安全判斷」，沒有出現在「會替換」 |
| Console／頁面例外／失敗請求 | PASS | 隔離 Chrome 本輪 `consoleErrors=[]`、`pageErrors=[]`、`failedRequests=[]` |

上述詳細互動使用合成 LoRA 設定及既有歷史來源，**不是正式套用驗收**。正式 Chrome profile 的 localStorage 沒有被本輪操作修改。

## 4. P1 發現：混合單人標記被自動判為單一角色

**嚴重度：P1（建議先修正，再進入正式套用驗收）**

在本輪選取的既有歷史來源中，原始 `sel` 同時含有 `1boy` 與 `1girl`。Smart Swap 畫面卻顯示：

> 從原始標籤看起來只有一位主要角色。

預覽的「確認套用」按鈕也處於可用狀態（`disabled=false`）。

程式位置：`app.js::swEstimateCharacterCount()`（約 app.js:3394）。

目前邏輯先檢查多人標記，接著只要找到任一 `SW_SINGLE_COUNT_TAGS`（包含 `1girl`、`1boy`、`solo`、`solo_focus`）就回傳 `single`。因此 `1boy + 1girl` 的衝突訊號沒有被辨識為不確定，第一個命中的單人標記就讓來源通過單人閘門。

這不代表每一筆同時含 `1boy` 與 `1girl` 的資料必然是兩位角色（例如性別轉換情境可能有特殊標記），但系統目前沒有足夠依據自動斷定只有一位。安全作法應是把互相矛盾的單人標記視為 `unknown`，要求使用者明確確認，而不是自動放行。

**建議修正方向（本輪未修改程式碼）：**
- 在回傳 `single` 前，先檢查不同單人類別標記是否同時存在。
- `1boy + 1girl` 等衝突組合預設回傳 `unknown`，要求使用者回答角色數量。
- 新增回歸測試：單一 `1girl`、單一 `1boy`、`solo` 維持既有行為；`1boy + 1girl` 不得自動通過；明確多人標記仍回傳 `multi`。
- 驗證使用者回答「不只一位」時，套用仍被阻擋；回答「只有一位」才依既有流程繼續。

在此問題釐清前，不應以目前預覽可套用作為正式套用安全性的證明。

## 5. 未執行項目與限制

- 未按「確認套用」，未寫入 `sel`、`ui.extra`、`ui.loras` 或其他正式使用者資料。
- 未生圖、未送出 ComfyUI generation workflow。
- 未重啟正式服務。
- 未修改任何程式碼；未重跑 S0/S1/S2 自動化測試（本輪是瀏覽器驗收，交接已記錄先前獨立重跑結果）。
- 詳細互動使用隔離 Chrome profile 與合成 LoRA fixture；真實 Chrome profile 僅做唯讀載入檢查。
- 本輪未做正式套用與真實生成結果驗收。

## 6. Git 與收尾

- 結束時 Branch、HEAD、Remote 與開始前相同。
- `git diff --check` exit 0，沒有 whitespace error；Git 僅顯示既有 CRLF/LF autocrlf 警告。
- CodeGraph 索引仍為 up to date。
- 唯一新增 Repo 檔案：本報告。
- 沒有任何 Git 寫入。

## 7. 最終判斷

**UI 載入、LoRA 名稱帶入、作者詞預設未勾選、預覽勾選狀態與摘要更新、未知詞分類，均已在隔離瀏覽器驗證通過。**

但角色數量閘門存在 P1 誤判案例。建議下一個任務只修正 `swEstimateCharacterCount()` 的矛盾單人標記處理並補回歸測試；修正與獨立審查通過後，再重跑本次瀏覽器驗收，暫時仍不做正式套用。
