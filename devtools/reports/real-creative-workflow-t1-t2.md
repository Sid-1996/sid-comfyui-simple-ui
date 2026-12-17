# T1／T2 真實創作工作流驗收報告

- 日期：2026-11-28（Asia/Taipei）
- 性質：延續 `devtools/reports/local-creative-workflow-scripts.md` 的真實 UI 驗收；本報告原先不存在，本次新增（未覆蓋任何既有紀錄）。
- 結果：**T1、T2 皆在「分類替換預覽」之前阻塞；實際生成 0 張。**

## 1. 本次授權與遵守情況

沿用原授權：T1 最多 1 張、T2 最多 1 張、總計最多 2 張；使用目前运行中的 Simple UI／ComfyUI／GPU；
使用指定歷史圖片與操作當下 UI 的目前 Prompt；不重啟服務、不改模型、不搬移或刪除圖片、不做 Git 寫入。

本次遵守：未生成任何圖片、未呼叫生成／Rescan／WD14 API、未改 localStorage 或正式資料、未停止或重啟任何服務、未做 Git 寫入。
唯一寫入是本機報告檔。

## 2. 開始前環境重新確認（未沿用先前 PID）

| 項目 | 實際結果 |
|---|---|
| Simple UI 7860 | 監聽中，PID **16512**，執行檔 `C:\ComfyUI\ComfyUI_windows_portable\python_embeded\python.exe`，命令列 `...python.exe C:\ComfyUI\simple_ui\server.py` |
| ComfyUI 8188 | 監聽中，PID **12708**，同一 embedded python，命令列 `-s ComfyUI\main.py --windows-standalone-build --output-directory D:\ComfyUI_output` |
| 桌面控制台 | PID **14492**，系統 Python 3.13 `pythonw.exe` 執行 `ui_panel.pyw`（修復前啟動的舊版本；本次未停止或重啟） |
| Simple UI 首頁 | `GET http://127.0.0.1:7860/` → **200**（27222 bytes） |
| History API | `GET /api/history/status` → `ok:true`、`schemaVersion:1`、images **182**、history_roots **1**、`integrity:"ok"` |
| ComfyUI API | `GET /system_stats` 正常，devices=1 |
| UI 可操作性 | `browse status` 先回 `paired-offline`，稍後重查為 `connected:true`（Chrome on this computer）；已實際開啟並操作頁面 |
| Repo | `C:\ComfyUI\simple_ui`，Branch `main`，HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`，Remote `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Git status | 既有 modified：`AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`devtools/test_ui_panel_reporting.py`、`index.html`、`server.py`、`ui_panel.pyw`；大量既有 untracked（含 `history_db.py`、兩份 A/B 原始資料目錄、多份報告）。本次除本報告外未增減任何條目。 |

## 3. 操作當下的目前 Prompt（只讀記錄，未修改）

由頁面 DOM／localStorage 讀取：

- `sel = []`（**沒有任何已選標籤**）
- `ui.extra = null`（補充描述空白）
- `ui.loras = {"v":2,"items":[]}`（無 LoRA）
- Negative 為自訂值：`low quality, worst quality, bad anatomy, bad hands, deformed hands, mutated hands, extra fingers, fused fingers, blurry, \nlarge pussy, dark pussy, rough pussy, mature pussy, large breasts, tall body, mature face, clothing, censored, monochrome hair`
- 生成設定：`1024x1024`、張數 `n=2`、steps `25`、CFG `6`、`ckpt=WAI-Nsfw-Illustrious-17.safetensors`、seed `-1`（隨機）、`adult=1`、`showEn=0`
- Model B 預期以歷史 Prompt 為基底；目前 Prompt 是替換來源。但實際上目前 Prompt 的正向標籤為空，這點在兩個任務中都可能造成角色替換無內容可用；本次因更早的阻塞點而未走到這一步，**未自行補充或修改目前 Prompt**。

## 4. T1：只替換角色 — 阻塞

- 來源圖：`stage-loading_00001_.png`（使用者指定）。
- 操作：點「歷史庫」→ 重複按 UI 的「載入更多」（30→60→90→120→150→180）→ 找到並點開該圖燈箱。
- 燈箱實際狀態：
  - `分類替換` 按鈕 **disabled**，title：`這筆舊紀錄缺少標籤資料，無法安全分類替換。`
  - `套用正向提示詞`、`還原已保存的提示詞狀態` 亦 disabled，title：`這筆舊紀錄缺少完整提示詞資料，無法安全套用／還原。`
- 因此**無法進入分類替換、無法勾選 character、無法取得分類預覽**，也無法檢查「角色專屬服裝是否被歸入 clothing」。
- 依「若預覽不符合預期，停止，不自行調整分類」與停止條件，於此停止 T1；**未生成**。

## 5. T2：保留角色，替換服裝／姿勢／背景 — 阻塞

- 來源圖：`ui_5bab4312-479e-4b11-b785-fda1b70ae6be_00001_.png`（使用者指定）。
- 操作：重新開啟歷史庫 → 點開該圖燈箱；`#lbMeta` 顯示 `null×null · 種子 1021000810 · ui_5bab4312-479e-4b11-b785-fda1b70ae6be_00001_.png`（計數 103/180），確認為正確圖片。
- 燈箱實際狀態與 T1 相同：`分類替換` disabled（同「缺少標籤資料」提示），另外兩個提示詞按鈕也 disabled。
- 因此**無法勾選 clothing／pose／background、無法確認 character 保留、無法取得預覽**；停止 T2；**未生成**。

## 6. 交叉檢查：是否為特定圖片或全站問題

- 另抽查歷史庫第一張近期圖 `ui_9894797f-7991-4802-8083-5825b5d02e83_00002_.png`：`分類替換` 同樣 disabled、相同提示。
- 唯讀 API 查詢（僅讀取，未執行任何生成或寫入）：
  - `stage-loading_00001_.png`：`sel=null`、`sel_present=0`、`prompt_model=null`、`meta_source=png_prompt_graph`、seed 424251。
  - `ui_5bab4312-..._00001_.png`：`sel=null`、`sel_present=0`、`prompt_model=null`、`meta_source=png_prompt_graph`、seed 1021000810。
- 程式碼對應（`app.js:1631`）：`$("lbApply").disabled = !Array.isArray(it.sel);` —  need `sel` 為陣列才啟用。
- 結論：這兩張圖是從 PNG prompt graph 建立索引的歷史紀錄，缺少 `sel`／`prompt_model`，因此 UI 安全地停用分類替換。這不是分類器誤判，也不是分類預覽不符，而是**來源紀錄缺少分类套用所需的資料**；抽查顯示同批紀錄普遍如此。

## 7. ComfyUI 證據與歷史保存狀態

- ComfyUI PID 12708、8188 監聽狀態與開始前一致；本次未送出任何生成請求（`/prompt` 未被呼叫）。
- 實際生成張數：**0 / 上限 2**。
- historic DB 未被寫入：images 仍 182、history_roots 1（無新圖入庫）；兩張來源圖檔案未被移動、覆蓋或刪除。
- 目前 Prompt／localStorage 未被修改：`sel` 仍 `[]`、`ui.extra` 仍 null、LoRA 仍空、Negative 與生成設定不變。
- 瀏覽器分頁：本次操作中開啟的 agent 分頁已關閉。

## 8. 卡點分類與結論

- 卡點分類：**功能／資料缺口**（歷史紀錄缺少 `sel`／`prompt_model`，導致 UI 停用分類替換）；非結果品質、非分類預view 不符、非服務異常。
- T1結論：**阻塞**（未進入預覽、未生成）。
- T2結論：**阻塞**（未進入預覽、未生成）。
- 需要使用者決策：
  1. 改指定兩張「具有 `sel`／`prompt_model` 資料」的歷史圖（例如由 UI 正向套用流程建立過完整 prompt 狀態的紀錄），再重新執行 T1/T2；或
  2. 授權另外的資料修復／重建方式（不在本次授權內，本次未執行）。
- 本次未自行挑選替代圖片、未修改 Prompt、未走 API 捷徑。

## 9. 未執行項目與原因

- 未生成任何圖片：兩個任務都在分類替換入口阻塞，且授權上限不容許無效尝试。
- 未執行 WD14：授權明確禁止。
- 未執行 Rescan、未改 DB／模型／輸出資料夾：授權禁止，且與本任務無關。
- 未停止或重啟 Simple UI／ComfyUI／桌面控制台：授權禁止；桌面控制台仍是舊版 `open_ui()`，本次未使用該按鈕。

## 10. 未解決問題與風險

- 歷史庫中大量紀錄缺少 `sel`／`prompt_model`（`meta_source=png_prompt_graph`），使 Model B 分類替換在這些圖上完全不可用；這是既有資料特性，不是本次操作造成。
- 目前 Prompt 正向為空（`sel=[]`、`ui.extra=null`）；即使日後換成有 `sel` 的歷史圖，「以目前 Prompt 替換角色」仍可能沒有角色內容可用，需先確認目前 Prompt 是否為使用者預期。
- 本次沒有得到任何真實生成結果，因此 T1/T2 的「通過條件」（未勾分類保留、角色成功替換／保留、結果可再次開啟）**全部尚未驗證**。
- 報告為本機檔案，不納入版控；未刪除或覆蓋任何既有報告。

## 11. Git 狀態

HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Branch `main` 不變；未做任何 Git 寫入。
本次唯一新增條目為本報告 `?? devtools/reports/real-creative-workflow-t1-t2.md`；其餘 modified／untracked 條目與開始前相同。
