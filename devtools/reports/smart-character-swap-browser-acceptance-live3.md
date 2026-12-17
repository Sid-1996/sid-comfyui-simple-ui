# Smart Character Swap — 第二輪真實 Chrome 驗收（P1／P2 修正後）

- 日期：2026-12-04（Asia/Taipei）
- 任務：驗收 P1 自由文字特徵保存、逐項選擇；P2 首次開啟 LoRA 清單；Prompt 補充描述來源切換；檢查套用前安全狀態。
- 執行環境：DESKTOP-ADPHHAP；真實 Chrome（Browse 0.3.0 relay／extension）；Simple UI 127.0.0.1:7860；ComfyUI 127.0.0.1:8188。
- 授權：第二輪真實 Chrome 驗收、Modal 內暫存測試文字與選項、必要的本機服務啟動（服務原已運作，未啟動）。
- 禁止項目皆未執行：未生圖、未按最終「確認套用」、未寫入正式 Prompt／Negative／LoRA 設定／localStorage／歷史 DB、未修改模型或圖片、未修改程式碼、未做 Git 寫入。

---

## 1. 開工前狀態

| 項目 | 結果 |
|---|---|
| 設備 | Remote Desktop Commander Online |
| Repo | `C:\ComfyUI\simple_ui` |
| Branch／HEAD | `main`／`17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Git | `main...origin/main [ahead 4]`；tracked 修改為 `app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`；原有未追蹤檔案完整保留 |
| Simple UI | PID 2444，7860 LISTEN |
| ComfyUI | PID 13516，8188 LISTEN |
| `/api/loras` | HTTP 200，`ok=true`，共 2 個 LoRA：Amora、Star Savior - Serpang (Morpholi) |
| Browse | relay running、Chrome extension connected；初始 tabs 0 |

兩個正式服務在驗收開始前已經運作，故未啟動、停止或重啟任何服務。

## 2. 真實 Chrome 操作與結果

### A. 首次開啟 LoRA 清單（P2）

**PASS（成功載入路徑）**

- 以新開啟的真實 Chrome 分頁載入 Simple UI，HTTP 200，頁面標題「簡易生圖」。
- 從歷史圖片開啟燈箱，再首次開啟「智慧換角」。
- Modal 顯示兩個實際 LoRA 選項：Amora、Star Savior - Serpang (Morpholi)。
- 瀏覽器 Performance Resource Timing 可見本頁對 `/api/loras` 的一次請求，HTTP 端點另以本機 Node fetch 確認回應 200、count=2。
- 沒有顯示錯誤空清單訊息。

**未在真實瀏覽器模擬的分支：** API 失敗與成功空清單。為避免以攔截／偽造 API 回應冒充正式服務結果，本輪只驗證真實成功路徑；錯誤與空清單分支仍以既有隔離測試為依據（本報告不重複宣稱為 Chrome PASS）。

### B. 自由文字特徵保存（P1）

**PASS**

- 選擇 Amora LoRA，輸入角色名稱 `Amora` 與自由文字特徵 `red hair, aqua eyes`。
- 文字欄位失焦（Tab）後，Modal 重新渲染，文字仍完整保留。
- 勾選身份確認後再勾選單一主要角色確認，兩次重新渲染後自由文字仍為 `red hair, aqua eyes`，兩項確認狀態均保留。
- 點擊「產生預覽」後，輸入文字仍保留；預覽顯示 1 項替換、2 項新增、36 項保留、0 項待確認、0 項無法辨識。
- 預覽中新增項目確實包含 `red hair`、`aqua eyes`，套用後 Positive 預覽也包含兩項。

### C. 逐項取消／重新勾選（P1）

**PASS**

- 以真實 UI 標籤點擊取消 `red hair`。
- 取消後，該項目核取方塊變為未勾選，套用後 Positive 預覽移除 `red hair`；`aqua eyes` 與其他替換項目仍維持勾選及原狀。
- 再次點擊同一項目，`red hair` 恢復勾選，套用後 Positive 預覽同時恢復 `red hair` 與 `aqua eyes`。
- 自由文字欄位在取消／重新勾選過程中仍保持原值。
- 備註：Playwright 的 checkbox `uncheck()` helper 在此 rerender 場景回報狀態未改變；改以使用者實際點擊 checkbox 所在 label 驗證，確認 UI 事件與重新渲染後的狀態正確。沒有因此修改程式。

### D. Prompt 補充描述來源切換

**PASS**

- Modal 預覽顯示「目前的補充描述（預設）」為空字串。
- 選擇「歷史圖片的補充描述」後，選取狀態變為 `history`，最後寫入預覽同步顯示該歷史圖片的 extra：
  `male pubic hair, pov, genderswap, genderswap (mtf), imminent penetration, pov crotch, erection, green necktie, dark-skinned male, dark skin, messy hair, imminent vaginal`
- 再切回「目前的補充描述」後，選取狀態回到 `current`，最後寫入預覽回到「（空的）」。
- 以上僅改變 Modal 內的暫存選項，沒有寫入 Prompt 或 localStorage。

### E. 切換目標 LoRA 後清除舊身份狀態

**PASS**

- 已建立 Amora 的預覽後，切換目標 LoRA 為 Star Savior - Serpang。
- 重新渲染後角色名稱清空、自由文字特徵清空、舊預覽消失、最終套用按鈕 disabled、身份確認取消。
- 「單一主要角色」確認仍保持勾選；此確認描述的是來源圖片角色數量，非目標 LoRA 身份，因此與身份錨點分開。
- 未重新確認身份及重新產生預覽前，不能套用。

## 3. Fingerprint／stale 與最終套用安全閘門

**程式路徑檢查 PASS；動態 stale 觸發未執行。**

直接檢查目前 `app.js`：

- `swFingerprint()` 將圖片／來源、歷史 extra 可用狀態、目標 LoRA 是否存在與啟用狀態、Triggers、AutoTrigger、Strength、身份錨點、單一角色確認、逐項 overrides、Prompt 來源、目前 Prompt、`ui.extra`、生成執行狀態納入指紋。
- `swApply()` 在任何正式寫入之前比對 `SW.stale` 與即時 `swFingerprint()`；不一致時設為 stale、顯示警告並停止。
- `swRender()` 在沒有 plan、plan 不可自動套用或 stale 時停用最終套用按鈕。
- 本輪觀察到有效預覽時套用按鈕可用；切換 LoRA 後 plan 被清除，套用按鈕 disabled。
- **沒有按下「確認套用」**，因此沒有用真實寫入操作觸發最終 fingerprint mismatch 分支。為避免修改正式 Prompt／標籤／localStorage，本輪不透過正式欄位輸入事件製造 stale 狀態。此項不得標記為完整動態實機 PASS。

## 4. 資料安全與收尾驗證

| 項目 | 驗收前／後結果 |
|---|---|
| Positive `#pos` | 前後均為空字串 |
| Negative `#neg` | 前後逐字相同（原有自訂內容） |
| localStorage key 數 | 前後均為 247 |
| `sel` | 前後均為 `[]` |
| `ui.extra` | 前後均為 `null` |
| `ui.loras` | 前後逐字相同（Amora 原有設定與 enabled 狀態保留） |
| `ui.settings` | 前後逐字相同 |
| 生圖／GPU | 未執行 |
| 歷史 DB／圖片／模型 | 未讀寫或變更 |
| 最終「確認套用」 | 未點擊 |
| Modal／燈箱 | 已關閉（DOM hidden=true、display:none） |
| Browse 分頁 | 本輪建立的 tab 539271161 已關閉；收尾 tabs 0 |
| 暫存測試腳本 | `C:\Temp\scs_second_round_*.js` 已刪除 |

本輪沒有計算全體 localStorage keys 的聚合 hash，因此只對上表列出的 Prompt 與指定 keys 作逐值比對，不擴大聲稱全體 storage 完全一致。

## 5. Git 與正式服務最終狀態

- HEAD 仍為 `17ab0d04a41c98cf58400dafa88c6ad852350798`。
- Branch 仍為 `main`，Remote 仍為原 origin，ahead 仍為 4。
- 原有 tracked 修改集合與開工前相同；原有未追蹤檔案仍在。
- 本輪未執行 stage／commit／push／reset／restore／stash／checkout／clean。
- 7860 仍由 PID 2444 LISTEN；8188 仍由 PID 13516 LISTEN。
- 本報告為本輪唯一新增檔案。

## 6. 結論

**P1／P2 核心互動驗收通過，可進入下一階段設計／授權討論；但不代表已驗收實際套用。**

已由真實 Chrome 驗證自由文字跨 Modal rerender 保留、逐項取消不影響其他項目、重新勾選可恢復、首次開啟取得真實 LoRA 清單、Prompt 來源切換正確，以及切換 LoRA 後清除舊身份／特徵／計畫。

Fingerprint／stale 保護已檢查程式路徑與套用前 UI 狀態，但未觸發真實 mismatch；API 失敗／空清單分支未在 Chrome 偽造環境測試；最終套用完全未執行。沒有發現本輪範圍內的 P0／P1 新缺陷。

**正式 Prompt、Negative、LoRA 設定、localStorage 指定 keys、歷史 DB、圖片、模型與 Git 均未被本輪驗收寫入或修改。**
