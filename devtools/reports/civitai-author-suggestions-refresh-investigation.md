# Civitai 作者建議詞載入後 UI 未即時更新：唯讀診斷

日期：2026-11-29
任務性質：唯讀調查；未修改程式、測試資料、服務或 Git。

## 1. 結論

**確認存在 UI 更新不完整的缺陷，但目前證據不足以判定「Civitai 建議詞區塊本身沒有熱更新」。**

loadCivMeta() 成功取得資料後會更新 S.loras，並在請求結束時呼叫 renderLoraTriggers(true)。因此目前程式已具備重新繪製「觸發詞管理面板」的路徑，並非完全沒有刷新。

但成功回應後沒有同步呼叫 renderLoraSelected() 與 renderLoraPick()。這兩個區域也會顯示作者建議詞數量／狀態，因此會保留舊畫面，直到其他操作重新繪製它們。若使用者所說的「重新選一次」是指右側 LoRA 清單或選擇清單的摘要更新，根因已定位。

若使用者指的是觸發詞面板中 Civitai 的建議群組本身直到重新選取才出現，則單靠目前程式碼無法解釋：該面板理應在請求 finally 中自動重繪。這個分支需要真實瀏覽器觀察 LORA.active、loraModal.hidden、請求回應與 DOM 更新時序，才能確認是否為舊版 JS、狀態條件未成立或其他執行期問題。

## 2. 關鍵程式證據

- app.js:3504-3559：loadCivMeta(name) 取得回應後驗證請求序號與目前版本 ID，將 groups / fetchedAt / fingerprint 寫入 S.loras 並 loraSave()，更新暫時狀態 S.loraCiv[name]。finally 清除自己的 pending；若請求仍是最新且 LoRA 仍為目前選取、視窗仍開啟，只呼叫 renderLoraTriggers(true)。
- app.js:3376-3483：renderLoraTriggers() 會從 loraItem(LORA.active) 讀取最新的 authorSuggestions.civitai，並產生 Civitai 建議群組 DOM。因此這個面板有明確的自動刷新路徑。
- app.js:2636-2668：renderLoraSelected() 會依 loraSuggestionCount(it) 顯示「有待加入的作者建議 N」等摘要。
- app.js:3299-3343：renderLoraPick() 也顯示 LoRA 的觸發詞數量。
- app.js:3596-3627：貼上網址後更新版本連結、保存，先重繪兩個區域，再呼叫 loadCivMeta()；請求成功後並未再重繪這兩個摘要區域。
- app.js:3645-3654：重新切換 LoRA 時會呼叫 renderLoraSelected()、renderLoraPick()、renderLoraTriggers()，因此會讓先前已更新的資料重新顯示。這與使用者描述的「重新選一次才刷新」吻合。

## 3. 現有測試覆蓋

devtools/lora_ui_test.mjs：
- 約 971-975 行測試輸入版本網址後，等待 Civitai 群組出現在 #loraTrigPanel。
- 約 1192-1224 行測試首次連結、同版本重讀與讀取中防重複。
- 這些測試證明觸發詞面板的非同步刷新路徑有被測試，但沒有驗證成功後 #loraList 與 #loraPickList 的摘要同步更新。
- 測試目前沒有覆蓋本次定位出的摘要區域刷新缺口。

## 4. 建議修正方向（尚未實作）

在 loadCivMeta() 的 finally 區塊，當請求序號仍有效時，若目前選取 LoRA 就同步更新受影響的畫面：
- renderLoraSelected()
- renderLoraPick()
- 目前已有的 renderLoraTriggers(true)（僅在觸發詞視窗仍開啟且 active name 相同時）

需要保留現有請求世代檢查、版本比對、舊資料保留與輸入框內容保留行為。不要改 API、快取或作者建議資料模型。

新增 UI 測試：模擬 Civitai 回應成功後，不經由重新選取 LoRA，確認右側 LoRA 摘要與選擇清單摘要即時更新；另確認目前觸發詞面板仍保留網址輸入與個人觸發詞欄位內容。

若實機症狀是 Civitai 群組本身不出現，應先加一個針對 active/hidden 條件的回歸測試或用真實瀏覽器確認，不應直接只補摘要重繪就宣稱根因完全解決。

## 5. 範圍與驗證限制

- 已讀取專案根目錄 AGENTS.md、simple_ui/AGENTS.md、app.js、server.py 相關內容。
- devtools/LESSONS.md 不存在。
- 已執行 codegraph status；索引有 6 個新增、5 個修改 pending changes，CodeGraph 結果僅作輔助，結論以實際程式碼為準。
- 本次未執行測試、未操作瀏覽器、未呼叫 Civitai API、未啟停正式服務、未操作正式資料。
- 初始 Git 狀態：branch main，HEAD b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b，origin/main；工作區原本已有多項修改與未追蹤檔案。本次未做任何 Git 寫入。