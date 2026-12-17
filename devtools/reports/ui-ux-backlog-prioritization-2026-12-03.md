# UI／UX 與創作工作流代辦整理紀錄

- 日期：2026-12-03（Asia/Taipei）
- 類型：文件整理／產品代辦去重與優先級調整
- 狀態：完成
- 唯一產品代辦基準：`代辦項目.md`

## 1. 目標與範圍

依使用者同意，對照既有 `代辦項目.md`、近期完成報告及目前程式碼，整理 UI／UX 與實際創作工作流改善方向。

本次只修改既有 `代辦項目.md`，沒有建立第二份產品需求清單；不修改應用程式、不操作正式服務、不修改 localStorage／History DB／模型，也不執行 Git 寫入。

## 2. 查核依據

- `代辦項目.md`（原始 568 行；更新後 577 行，依 UTF-8 文字行拆分計）
- `C:\ComfyUI\AGENTS.md`
- `C:\ComfyUI\simple_ui\AGENTS.md`
- `devtools/reports/g1-real-generation-acceptance.md`
- `devtools/reports/g1b-fixed-outfit-different-actions.md`
- `devtools/reports/history-live-refresh-and-dimensions-fix.md`
- `devtools/reports/g1b-localstorage-restore.md`
- 實際程式碼：`app.js`、`index.html`、`server.py`、`history_db.py`

指定的 `devtools/LESSONS.md` 不存在；根目錄亦未找到 LESSONS.md。本次沒有建立該文件。

## 3. 代辦更新內容

### 3.1 已完成狀態同步

- G1 同角色不同動作：真實 Chrome／ComfyUI 4 張生成通過。
- G1b 固定角色與服裝、不同動作：4 張生成；角色一致性 4/4、服裝主體 6 項一致。校徽／頸飾與襪口蕾絲仍有細節漂移，保留為已知模型限制。
- History 新圖入庫與最近列即時更新：G1b 實際生成確認每輪不需重整即更新，重載後排序正確。
- History 圖片開啟基本路徑：結果卡、歷史卡、燈箱與歷史找回已由 G1b 覆蓋。
- 新生成圖片尺寸保存：G1b 實際生成 4 張均保存及顯示 1024×1024；隔離測試與獨立程式碼審查亦通過。
- 新生成紀錄核心設定：G1b 四筆紀錄核對 checkpoint、steps、CFG、sampler、scheduler、尺寸、張數、seed、LoRA／觸發詞、Positive／Negative Prompt 與 Prompt model 完整。

以上不代表舊歷史資料已回填，也不代表取消、多張 batch、刪除安全等未覆蓋情境已通過。

### 3.2 確認 History 搜尋的真實缺口

- `history_db.list_images()` 已支援 `q`，搜尋 filename、generation.prompt、generation.extra_raw。
- `server.py` 的 `/api/history?q=` 已把查詢參數傳入上述搜尋。
- `openHistoryModal()` 目前只有歷史來源資料夾工具與歷史卡片，沒有搜尋輸入框。
- 因此待辦從「後端是否支援仍需確認」修正為「後端已有能力，前端搜尋 UI 待開發」；第一版沿用既有 API 與分頁，不另建搜尋服務。

### 3.3 避免重複列需求

- 多圖片素材增量組合已存在於既有 §2.3，本次沒有再建立一條重複需求；只將它提升至第二階段優先改善項目。
- WD14 歷史燈箱已有 `lbReverse`／`reverseLightboxImage()` 入口；結果卡 `renderResults()` 操作列目前沒有 WD14 入口。代辦拆成「燈箱已實作」與「結果卡入口待開發／驗收」。
- 結果卡目前已有放大、下載、同種子、正向套用、狀態還原、刪除六種操作。本次新增的是操作分層與文案整理評估，不是直接要求增加更多按鈕。
- 歷史卡片 Prompt 摘要列為搜尋完成後再評估，避免卡片資訊過載。
- 日期篩選、收藏、版本關聯等仍維持依實際使用頻率決定，不升格為立即開發承諾。

### 3.4 執行順序更新

- 第一階段改為補齊尚未驗收的創作情境：確認 shell 狀態只作為測試環境前置；G1b 四筆完整歷史紀錄已列為 T1／T2 候選，仍須核對後再實測；接續驗收 G2、G4。
- 第二階段優先：History 搜尋 UI、多圖素材增量組合、結果卡操作整理／直接 WD14、Prompt／Model B 理解、LoRA UI 閉環。
- 第三階段才依使用頻率評估收藏、日期瀏覽、Prompt 摘要、比較與版本來源關聯。

## 4. 驗證

- UTF-8 讀取成功。
- 更新後文件 578 行。
- Python 檢查文件所有行，無 trailing whitespace。
- 確認必要項目字串存在：G1b、History 搜尋 UI、多圖片素材增量組合、結果卡操作分層、歷史燈箱直接反推。
- `git diff --check` 通過；輸出只有既有檔案的 LF→CRLF 提醒。
- 本次只修改 Markdown 文件，未執行應用程式測試；CodeGraph 無需 sync。任務開始時 CodeGraph 已有 2 個 Added、2 個 Modified pending changes，本次沒有修改其索引涵蓋的原始碼。

## 5. Git 與資料安全

任務開始及結束時：

- Branch：`main`
- HEAD：`afbd60d84173fc72e70a49e06910f3d3d69748c2`
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- 上游差異：ahead 3 / behind 0
- 原有 tracked modified：`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`
- 原有大量 untracked 測試、報告與 `代辦項目.md` 均保留。

新增本報告亦為 untracked。沒有 stage、commit、push、reset、restore、stash、checkout 或 clean；沒有清理或覆蓋其他使用者檔案。

## 6. 尚未完成與風險

- 本次是產品代辦整理，不代表任何新 UI 功能已實作。
- History 搜尋雖已有後端能力，仍需另行規劃搜尋輸入、清除、分頁重設與無結果狀態。
- 多圖素材增量組合仍需先定義最小互動、素材來源與衝突預覽，不得改變 Model B 語意。
- 結果卡 WD14 入口與操作分層尚未實作。
- Shell 故障是否已修復仍未知；下一次需要測試時再確認。
