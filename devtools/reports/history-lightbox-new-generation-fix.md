# 新生成圖片放大顯示舊圖 — 修正報告

日期：2026-11-29
任務性質：小任務（前端點擊選取邏輯修正 + 隔離 Node 測試）

## 1. 根因與修正方式

`app.js` 的 `$("stageResults").onclick`（原約 4638 行）在計算燈箱來源時：

```js
const gIdx = it.image_id ? S.hist.findIndex(x => x.image_id === it.image_id)
                         : S.hist.findIndex(x => x.url === it.url);
const lbList = gIdx >= 0 ? S.hist : (S.hist.length ? S.hist : [it]);
const lbI = gIdx < 0 ? 0 : gIdx;
```

`ingestHistory()` 只更新 `S.results` 內項目的 `image_id`／`url`（約 1427 行），沒有同步 `S.hist`。因此新圖在 `S.hist` 找不到時，若 `S.hist` 非空就退回整包 `S.hist` 且索引固定 0 → 縮圖是新的，燈箱卻顯示第一張舊歷史圖；多張生成時點第 N 張也一律顯示第一張。

修正（約 4644–4651 行）：保留原本「找得到 image_id／url 就用 `S.hist` 與該索引」的行為；找不到時改用**目前 `S.results` 與卡片索引 `+card.dataset.i`**，不再退回 `S.hist` 或單元素 `[it]`。這樣：

- 已入庫且 `S.hist` 已同步 → 用 `S.hist` 與正確索引。
- 已入庫但 `S.hist` 尚未同步 → 用 `S.results` 與卡片索引。
- 尚未入庫／沒有 `image_id` → 用 `S.results` 與卡片索引，且保留整包 results 供上一張／下一張使用。
- 歷史列與歷史庫的點擊處理器未改，仍用 `S.hist` 與其原始索引。

未修改燈箱本體（`openLightbox`／`paintLightbox`／`lbStep`／`download` 等）或入庫流程。

## 2. 修改檔案

- `app.js`：僅修改舞台點擊選取的 4 行邏輯（改為 7 行含註解）。
- `devtools/history_lightbox_test.mjs`（新增）：從 `app.js` 抽取 `$("stageResults").onclick` 與 `$("histBar").onclick` 兩段原始碼，在 `node:vm` 中以最小 stub 執行，驗證 `openLightbox(list, index)` 收到的 list 與 index。
- 本報告（新增）。

未修改後端、History DB schema、migration、正式資料或其他功能。

## 3. 測試基準及完成後測試結果

### 基準

**未能執行修改前基準。** shell 工具仍故障：

```
Command failed: <任意指令>: failed to spawn C:\Program Files\WindowsApps\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\pwsh.EXE: OS Error -1073283067 (FormatMessageW() returned error 317) (os error -1073283067)
```

因此 `node devtools/history_*test.mjs` 等修改前基準沒有實際結果；既有報告的通過數字是歷史快照，不當作本次基準。

### 完成後

**未能執行。** `node devtools/history_lightbox_test.mjs` 與 `node --check app.js` 因同一 shell 故障都沒有實際結果。本報告不提供任何通過數字，也不以「測試案例存在」取代執行結果。

新增測試預期覆蓋（9 個案例）：

1. `S.hist` 有舊圖、`S.results` 有新圖 → 點新圖開啟新圖（舊實作會開第一張舊圖，預期失敗）。
2. `S.results` 多張新圖 → 點第二張放大第二張（舊實作固定第 0 張，預期失敗）。
3. `S.hist` 已有相同 `image_id` → 仍用 `S.hist` 與正確索引。
4. 新圖沒有 `image_id` 且 `S.hist` 有舊圖 → 用 `S.results` 與卡片索引。
5. 新圖沒有 `image_id` 且 `S.hist` 為空 → 用整包 `S.results`（可上一張／下一張，舊實作只給 `[it]`）。
6. 縮圖與 zoom 按鈕行為一致。
7. 下載動作仍作用於點到的那張圖、不開燈箱。
8. 歷史列點擊仍用 `S.hist` 與原始索引。
9. 歷史列刪除仍呼叫 `removeHistoryItem`、不開燈箱。

案例 1、2、5 在原始錯誤實作上會失敗，修正後應通過，符合「測試必須能在原本錯誤實作上失敗」的要求。

## 4. 環境與前置記錄

- Repo：`C:\ComfyUI\simple_ui`；Branch：`main`；`.git/refs/heads/main` = `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`。
- Remote（`.git/config`）：`origin` → `https://github.com/Sid-1996/sid-comfyui-simple-ui.git`。
- 完整 `git status --short`／staged 狀態：因 shell 故障無法重新取得；已知工作區既有多項使用者修改與未追蹤檔案，本次未覆蓋或清理。
- `codegraph status` CLI：因 shell 故障無法執行。CodeGraph MCP 可用，但其索引有 pending changes／過期跡象（先前任務已發現行號與實際不符），本次以實際 `app.js` 原始碼為準。
- 必讀：`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`、`devtools/README.md`、`devtools/LESSONS.md`（**不存在**，已確認）、`history_db.py` 等相關檔案。
- 未啟動／停止服務、未真實生圖、未用 GPU、未連正式 DB、未改 localStorage 或使用者資料。

## 5. Git 最終狀態

無任何 Git 寫入（未 stage／commit／push／reset／restore／stash／checkout／clean）。實際變動：`app.js`（修改）、`devtools/history_lightbox_test.mjs`（新增）、本報告（新增）。`git status` 與 `git diff --check` 因 shell 故障未能執行。

## 6. 未完成事項與風險

1. **最高優先**：`node devtools/history_lightbox_test.mjs` 與 `node --check app.js` 未執行；請恢復 shell 後先跑這兩項，確認新測試在舊實作會失敗、修正後全數通過。
2. 新測試以抽取原始碼 + vm stub 方式驗證選取邏輯，不能取代真實瀏覽器 E2E；若要完整確認燈箱上一張／下一張、下載、刪除索引、刪除圖片等互動，仍需隔離 browser E2E（本次禁止連正式服務，故未做）。
3. `ingestHistory()` 仍沒有同步 `S.hist`；本次只修「舞台點新圖」的選取來源。若後續有其他功能依賴「入庫後 `S.hist` 立即包含新圖」，需另行評估（不屬本次範圍）。
4. 正式 7860 服務仍載入舊 `app.js`；需依正常流程重新載入／重啟才會生效，本次未操作服務。
