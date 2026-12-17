# T1／T2 舊歷史 Prompt 真實創作工作流驗收報告

- 日期：2026-11-29（Asia/Taipei）
- 性質：真實 UI 驗收，非程式修改任務。
- 結果：**T1、T2 的 UI 相容功能驗收通過，但兩案都在「目前 Prompt 沒有可帶入的分類來源」處停止；未取得使用者預覽確認，未執行分類套用，實際生成 0 / 上限 2 張。**

## 1. 任務開始時 Repo / Branch / HEAD / Remote / Git 状态

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main`） |
| HEAD | `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b` |
| Remote | `https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| staged | 無 |
| modified（11 個，全部保留） | `AGENTS.md`、`README.md`、`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`devtools/reports/lora-oauth-s1-design.md`、`devtools/test_ui_panel_reporting.py`、`index.html`、`server.py`、`ui_panel.pyw` |
| untracked（全部保留） | `history_db.py`、兩份 history 測試、兩份相容性測試、多份既有報告、兩個 A/B 原始資料目錄等 |

必讀完成：`C:\ComfyUI\AGENTS.md`、`C:\ComfyUI\simple_ui\AGENTS.md`、
`devtools/LESSONS.md`（**不存在**，讀取回 File not found）、
`history-prompt-sel-compatibility-design.md`、`history-prompt-sel-compatibility-implementation.md`、
`real-creative-workflow-t1-t2.md`。

CodeGraph：`51 files / 1,941 nodes / 8,324 edges`，**Pending Changes: Added 2 / Modified 5**；
依指示未執行 `codegraph sync`。

## 2. 服務狀態與 PID（重新確認，未沿用舊紀錄）

| 項目 | 結果 |
|---|---|
| Simple UI 7860 | 監聽中，PID **4628**， embedded Python `C:\ComfyUI\simple_ui\server.py`；Process CreationDate 2026-11-29 12:29:58。與先前交接的 PID 16512 不同，表示期間已被重啟（不是本次操作）。 |
| ComfyUI 8188 | 監聽中，PID **12708**， embedded Python `-s ComfyUI\main.py --windows-standalone-build --output-directory D:\ComfyUI_output` |
| 新程式已生效 | 唯讀 `GET /api/history?limit=1` 回 `category_apply_source: "reconstructed"`，且 `category_apply_sel` 存在 → 新後端已在記憶體中。 |
| 瀏覽器 | `browse status` = `connected:true`、`chrome-this-computer`（default）、extension 版本 0.1.5。是使用者平常操作的本機 Chrome；**未使用 headless、新 profile 或模擬 DOM**。 |
| 服務異常觀察 | `C:\ComfyUI\logs\server.err.log` 有一筆 WebSocket `ConnectionResetError [WinError 10054]`（mtime 2026-11-29 00:38:49），發生在 `_ws_tunnel` 的 `recv`；屬用戶端中斷連線的常見錯誤，不是啟動錯誤，服務仍正常回應。 |

## 3. 目前 Prompt 狀態（只讀，未修改）

- `sel = []`（沒有任何已選標籤）
- `ui.extra = null`（補充描述空白）
- `ui.loras = {"v":2,"items":[]}`
- `ui.settings`：1024×1024、n=2、steps 25、CFG 6、seed -1、`ckpt=WAI-Nsfw-Illustrious-17.safetensors`
- 正向目前 Prompt 完全空白 → 兩個案例都沒有「目前分類來源」可帶入。

## 4. T1 UI 驗收結果（`stage-loading_00001_.png`）

途徑：歷史庫 →「載入更多」（30→60→90→120→150→180）→ 點開該圖燈箱 →「分類替換（推定）」。

| 檢查項 | 結果 |
|---|---|
| 歷史資料來源 | **reconstructed**（燈箱按鈕顯示「分類替換（推定）」、API marker 已生效） |
| 推定資料警告 | 存在，逐字包含「這張圖片沒有保存原始標籤…分類僅供參考；請逐項確認後再套用。」 |
| 完整還原入口 | `lbRestore` disabled（「這筆舊紀錄缺少完整提示詞資料，無法安全還原。」）；分類視窗內沒有「還原已保存的提示詞狀態…」按鈕，並顯示「推定資料不能完整還原歷史提示詞」 |
| 正向 Prompt 套用 | `lbPrompt` disabled（「這筆舊紀錄缺少完整提示詞資料，無法安全套用。」） |
| 只勾選 character | 已選分類：character；clothing／pose／background 未選 |
| 歷史候選 | 6 項：`1girl`、`solo`、`cat ears`、`purple hair`、`twintails`、`purple eyes`，**全部未勾選** |
| 目前 Prompt 候選 | 0 項 |
| 未知 token | 「未判定、將原樣保留（4）」：`purple oversized hoodie, drawing, focused, clean lineart`，明確標示原樣保留 |
| 未選分類保留 | 套用後 Positive 與歷史原文完全一致：`1girl, solo, cat ears, cat tail, purple hair, twintails, purple eyes, purple oversized hoodie, drawing, focused, holding pencil, sketchbook, motion lines, sparkles, sideways glance, masterpiece, best quality, amazing quality, clean lineart, simple background, black background` |
| 缺少目前來源 | 勾選 `history:1girl`（僅預覽）後出現：「目前提示詞沒有可帶入的該分類內容（角色特徵）；這些歷史分類不會被移除。」最終 Positive 完全不變，「套用」按鈕仍停用 |
| 是否按套用／生成 | **否** |

**T1 判定：UI 相容功能符合設計，但因目前 Prompt 無角色來源，無法形成有效的角色替換預覽；依停止條件停止，未請求確認、未生成。**

## 5. T2 UI 驗收結果（`ui_5bab4312-479e-4b11-b785-fda1b70ae6be_00001_.png`）

| 檢查項 | 結果 |
|---|---|
| 燈箱 Ident | `null×null · 種子 1021000810 · ui_5bab4312-479e-4b11-b785-fda1b70ae6be_00001_.png` |
| 歷史資料來源 | **reconstructed**，同上推定標記 |
| 推定資料警告 | 存在；完整還原與正向套用皆停用；分類視窗無完整還原入口並顯示「推定資料不能完整還原歷史提示詞」 |
| 勾選分類 | clothing、pose、background；**character 未選** |
| 歷史候選 | 4 項：`puffy short sleeves`（服裝）、`standing`（姿勢）、`moon`、`outdoors`（場景），**全部未勾選** |
| 目前 Prompt 候選 | 0 項 |
| 未知 token | 此圖沒有 unknown 區塊（所有 token 皆命中分類表） |
| character 保留 | 最終 Positive 仍含 `virtual youtuber, twin braids, blue hair, pout`，未被列入可替換候選 |
| 未選分類保留 | 最終 Positive 與歷史原文一致：`masterpiece, best quality, amazing quality, virtual youtuber, twin braids, blue hair, pout, puffy short sleeves, tail, standing, cowboy shot, cinematic lighting, moon, outdoors, steampunk` |
| 缺少目前來源 | 勾選 `history:standing`（僅預覽）後出現：「目前提示詞沒有可帶入的該分類內容（姿勢動作）；這些歷史分類不會被移除。」最終 Positive 不變，「套用」按鈕仍停用 |
| 是否按套用／生成 | **否** |

**T2 判定：UI 相容功能符合設計，但因目前 Prompt 無服裝／姿勢／背景來源，無法形成有效替換預覽；依停止條件停止，未請求確認、未生成。**

## 6. 使用者確認紀錄與實際生成張數

- 使用者確認：**未取得**。依任務要求，必須先將「實際分類候選、勾選狀態、完整替換預覽」提供使用者確認，未確認前不得按套用或生成。
- 因為兩案的預覽都無法達成指定替換目標（目前 Prompt 空白、套用按鈕停用），本次**不將此預覽作為可確認的替換方案送交確認**，避免把「沒有變更」誤當成「已確認替換」。
- 分類套用：未執行。
- 實際生成：**T1 0 張、T2 0 張、總計 0 / 上限 2**。
- 生成圖片路徑：無。

## 7. 未執行項目與原因

- 未執行 T1／T2 生成：目前 Prompt 不足以完成替換；未取得使用者對各案例預覽的明確確認。
- 未執行 API 繞徑操作：Task 明確禁止；所有操作都在真實 UI 完成。
- 未執行 WD14、其他 GPU 測試或重試：授權禁止。
- 未修改 Prompt／創作方向：授權禁止，且目前 Prompt 空是阻礙本身，不應由代理補寫。
- 未重啟任何服務：授權禁止。

## 8. 是否修改任何正式資料或服務

**否。** 未修改正式 SQLite、localStorage、設定、模型、圖片或歷史紀錄；未停止／重啟 Simple UI（4628）、ComfyUI（12708）或 WD14。操作僅為：開啟頁面、歷史庫捲動、點開燈箱、進入分類替換預覽、勾選／取消候選（只影響記憶體中的 UI 狀態，未提交）、關閉視窗與分頁。

## 9. 最終 Git 狀態

HEAD `b9c25d0ff2b93dd6e8341a69b27c8d16715fac3b`、Branch `main` 不變，**未做任何 Git 寫入**。
與開始時相比唯一新增條目為本報告 `?? devtools/reports/real-creative-workflow-t1-t2-agent-acceptance.md`；其餘 modified／untracked 全數保留。

## 10. 未解決問題與風險

- **目前 Prompt 完全空白**是本次兩個案例的共同阻礙。需由使用者自行在 UI 設定想帶入的角色（T1）及服裝／姿勢／背景（T2），且不得由代理代填。
- 即便填入目前 Prompt，推定分類仍可能把品質詞／LoRA trigger 當成一般 tag；需逐項人工確認。
- T1 有 4 個未知 token、T2 沒有；未知詞永不參與替換，可能限制角色或服裝詞的可替換範圍。
- 正式 UI 已被他人重啟載入新程式（PID 4628）；本次未變更服務。若之後又重啟，PID 可能再變。
- `server.err.log` 的 WS ConnectionResetError 非啟動錯誤，但仍建議日後留意是否反覆出現。
- 本報告只新增，不覆蓋先前 `real-creative-workflow-t1-t2.md`。

## 11. 後續建議（需使用者決定）

1. 使用者先在目前 Prompt 設定想使用的角色／服裝／姿勢／背景標籤。
2. 重新進入這兩張圖的分類替換預覽，把實際候選與最終 Positive 提供使用者逐案確認。
3. 取得 T1 與 T2 各自明確確認後，另行授權每次 1 張的生成；本任務的舊授權不沿用。
