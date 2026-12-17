# LoRA 作者建議詞已挑選但仍提醒／未注入 Prompt：唯讀診斷

日期：2026-11-29
任務性質：唯讀調查；未修改程式、測試資料、服務或 Git。

## 1. 結論

**已確認生圖提醒判斷有明確 Bug；另有一個獨立的自動注入條件，可能造成使用者感覺「已挑選但沒有套用」。**

### A. 提醒錯誤（已由程式碼與既有測試確認）

使用者按作者建議詞旁的 +／整組加入時，loraAddAuthorWords() 會把詞寫入該 LoRA 的個人 triggers、清除 noTriggerNeeded，並呼叫 loraSave()。但生圖提醒 loraReminderState() 只看 suggestionCount 是否大於 0，沒有比較作者建議詞是否已經存在於個人 triggers。

因此只要作者建議資料仍有詞，即使所有建議詞都已加入，loraReminderState() 仍回傳 hasSuggestions，生圖時仍顯示「有作者建議的觸發詞尚未加入」。這與使用者描述的現象吻合，且不是資料未保存。

### B. Prompt 未注入（條件式，需檢查自動加入開關）

加入建議詞只更新個人 triggers，不會更改 autoTrigger。loraSnapshot() 保留 autoTrigger；prompt_core.js 的 derivePromptModel() 將個人觸發詞標成 disabled: true 當 autoTrigger === false；loraTokensFromSnapshot() 也會略過 autoTrigger === false。

所以若該 LoRA 的「自動加入提示詞」開關是關閉狀態，建議詞雖已保存為個人觸發詞，仍不會注入正面 Prompt。這是目前明確的產品設定語意，不是加入動作失敗；但 UI 必須清楚區分「已加入個人觸發詞」與「會自動注入 Prompt」。

## 2. 關鍵程式證據

- app.js:3571-3594：loraAddAuthorWords() 用 loraAddPlan(it.triggers, words) 合併；成功時將 plan.next 寫入 triggers、noTriggerNeeded 設為 false、呼叫 loraSave()，並刷新相關 UI。
- app.js:605-608：loraSuggestionCount() 只計算 local 與 Civitai 作者建議資料中的總詞數，不扣除已存在於個人 triggers 的詞。
- app.js:610-618：loraReminderState() 在有個人 triggers 且 autoTrigger 開啟時，只要 suggestionCount > 0 就回傳 hasSuggestions；未比較作者詞與個人詞。
- app.js:987-1008：loraRemindBeforeGenerate() 將 hasSuggestions 映射成「作者建議的觸發詞尚未加入」提醒。
- app.js:803-811：loraSnapshot() 保存 personalTriggers 與 autoTrigger 狀態。
- app.js:814-829：loraTokensFromSnapshot() 只在 autoTrigger 未關閉時取個人觸發詞；autoTrigger === false 會略過。
- prompt_core.js:60-69：derivePromptModel() 從 personalTriggers／triggers 建立 lora-trigger entries，autoTrigger === false 時標記 disabled。

## 3. 現有測試缺口

devtools/lora_core_test.mjs:344-351 的測試 23 明確斷言：即使 item.triggers 已有個人詞、autoTrigger 為 true，只要 suggestionCount > 0，就應回傳 hasSuggestions。這正好把目前錯誤的提醒行為固定成測試預期。

目前測試沒有驗證：
- 作者建議詞全部已加入個人 triggers 後，提醒應消失。
- 只加入部分作者建議詞時，提醒應只代表仍有未加入詞。
- 作者建議詞與個人詞大小寫／空白正規化後的重複判斷。
- autoTrigger 關閉時，個人詞雖已保存但不進 Prompt；開啟後則進 Prompt。

## 4. 建議修正方向（尚未實作）

1. 新增純函式計算「尚未加入的作者建議詞數量」：將 local 與 Civitai 建議群組展平、依現有 loraNorm 正規化去重，再扣除個人 triggers 已包含的詞。提醒使用這個未加入數量，不再使用原始 suggestionCount。
2. 保持 loraAddAuthorWords() 不自動打開 autoTrigger，避免使用者曾明確關閉自動注入的設定被意外改動。
3. 若 autoTrigger 關閉，維持獨立的 autoOff 提醒；UI 說明應清楚指出詞已加入但目前不會自動進 Prompt。
4. 更新測試 23：覆蓋全部已加入、部分已加入、完全未加入、跨來源重複、正規化相同、autoTrigger 關閉、noTriggerNeeded 與停用 LoRA。
5. 增加 Prompt 組裝測試，確認已加入的個人詞只在 autoTrigger 開啟時出現在有效 Prompt；作者建議 metadata 本身永遠不直接注入。

## 5. 範圍與驗證限制

- 已檢視 app.js、prompt_core.js、devtools/lora_core_test.mjs 的相關實際程式碼。
- 本次未執行測試、未操作瀏覽器、未呼叫 Civitai API、未啟停正式服務、未操作正式資料。
- 初始 Git 狀態：branch main，HEAD b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b，工作區已有多項既存修改與未追蹤檔案；本次未做任何 Git 寫入。