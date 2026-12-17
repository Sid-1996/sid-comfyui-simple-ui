# Smart Character Swap UI 原型 — 實作報告

- 日期：2026-12-04（Asia/Taipei）
- 任務：把原型 A 的 `smart_swap_core.js` 接入現有 Simple UI，實作可操作但不生圖、不接 Qwen 的 UI 原型。
- 授權：修改原型所需程式碼、執行相關測試、新增本報告；未授權正式服務操作、模型／使用者資料修改、任何 Git 寫入。

## 1. 目標與實作範圍

使用者流程：歷史燈箱按「智慧換角」→ 選目標 LoRA → 明確確認身份錨點與「只有一位主要角色」→ 產生白話預覽 → 逐項勾選／取消 → 選補充描述來源（預設目前 `#pos`）→ 確認後才寫入 Positive、`#pos`／`ui.extra` 與必要的 LoRA 啟用。

完成範圍：
- 純函式核心補足穩定 item id、逐項選擇、補充描述雙來源、`fingerprint()`。
- 燈箱入口、共用 Modal 預覽、事件與狀態生命週期、stale plan 防護、確認寫入與失敗處理。
- 新增兩組測試（核心 27 項、UI 隔離 14 項），既有五組測試全數無回歸。

未做（依授權禁止）：不接 Qwen／Vision、不生圖、不操作正式服務或瀏覽器、不改 API／`server.py`／workflow／DB／模型／圖片／使用者資料、不新增 localStorage key 或 per-LoRA profile、不引入依賴、不做 Git 寫入。

## 2. 開始時環境（重新確認，未沿用舊摘要）

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| Git 起始狀態 | `main...origin/main [ahead 4]`；tracked 修改：`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`；既有大量未追蹤測試／報告與 `代辦項目.md`，含上一輪新增的 `smart_swap_core.js`、`devtools/smart_swap_core_test.mjs`、`devtools/reports/smart-character-swap-prototype-a.md`、`...ui-integration-design.md`。全部保留。 |
| CodeGraph | `codegraph status`：70 files、2,609 nodes、10,790 edges，`✓ Index is up to date`。未 sync。 |
| `devtools/LESSONS.md` | 不存在，未建立。 |
| 必讀 | `C:\ComfyUI\AGENTS.md`、`simple_ui/AGENTS.md`、rule-design、prototype-a、ui-integration-design、`smart_swap_core.js`、`smart_swap_core_test.mjs` 均已讀取。 |

## 3. 測試基準與事後結果

修改前基準（本輪重新執行）：`smart_swap_core_test` 16/16、`category_apply_test` 28/28、`category_apply_compat_test` 10/10、`prompt_core_test` 6/6、`lora_core_test` 37/37。

修改後：

| 測試 | 結果 |
|---|---|
| `node devtools/smart_swap_core_test.mjs` | 27 / 27 PASS（原 16 項 + 新增 11 項） |
| `node devtools/smart_swap_ui_test.mjs` | 14 / 14 PASS（新增） |
| `node devtools/category_apply_test.mjs` | 28 / 28 PASS |
| `node devtools/category_apply_compat_test.mjs` | 10 / 10 PASS |
| `node devtools/prompt_core_test.mjs` | 6 / 6 PASS |
| `node devtools/lora_core_test.mjs` | 37 / 37 PASS |

`node --check app.js`、`node --check smart_swap_core.js`、兩個新測試檔均通過。`git diff --check` 無 whitespace error；只剩既有 `devtools/README.md`、`devtools/reports/README.md`、`history_db.py` 的 LF→CRLF 提醒（本輪未修改其內容）。`app.js` 曾因 relocate 程序產生 4 行裸 LF，已正規化回 CRLF，不再出現該提醒。

## 4. 修改檔案與關鍵程式碼位置

| 檔案 | 改動 |
|---|---|
| `smart_swap_core.js` | 重寫為 `prototype-ui/1`。新增：穩定 id（`idFactory()`，`s:`／`s-…dup`／`a:name:`／`a:trait:`／`w:<source>:<group>:<word>:`／`f:pos`）、`item.change`／`selected`／`applied`、`opts.overrides`（Map 或物件）、`opts.posSource`、`buildSel()` 共用重建、`posSources`、`fingerprint()`（key 排序序列化）。匯出 `planCharacterSwap`、`buildApplyView`、`fingerprint`、`norm`、`version`。仍不碰 DOM／storage／服務。 |
| `app.js` | `SMART_SWAP_UI_START/END` 區段（3259 起）：`SW` 暫存狀態（3259）、`swSourceInfo/swTargetItem/swTargetDisplay/swAuthorGroups/swReadForm/swBuildInput`（3262－3341）、`swFingerprint`（3343）、`swOpen`（3366）、`swClose/swPlan/swMarkStale/swItemLabel/swGroup/swRender`（3380－3508）、`swOnClick/swOnChange/swOnInput`、`swApply`（3512）。`paintLightbox()`（1877）新增 `#lbSwap` 禁用／標題／「（推定）」文字；`closeModal()`（3668）呼叫 `swClose()`；事件綁定（5997 起）加入 `#lbSwap`、`modalBody` 的 `data-sw` 委派、`tags:change` 與 `#pos` input 的 stale 監聽。 |
| `index.html` | 284 行新增 `#lbSwap` 按鈕；467 行在 `lora_migration.js` 之後、`app.js` 之前載入 `smart_swap_core.js`（沿用既有順序，核心不依賴 DOM，app.js 最後載入）。 |
| `app.css` | 1677 起新增 `.sw-list/.sw-item/.sw-readonly/.sw-field/.sw-trait/.sw-check/.sw-preview`，只用既有設計變數；hover 只改 border 不改尺寸。 |
| `devtools/smart_swap_core_test.mjs` | 新增 11 項核心測試（15－25）與 `DEPS`/`withOpts` helpers。 |
| `devtools/smart_swap_ui_test.mjs` | 新增；抽出 `SMART_SWAP_UI` 區段於 vm 執行，stub DOM／localStorage／Tags／LoRA，14 項 UI 隔離測試。 |

`server.py`、API、workflow、`tags.js`、`prompt_core.js`、`tag_categories.js`、`lora_migration.js`、history DB、既有報告均未修改。`smart_swap_core.js` 是 `.js`，已在既有靜態白名單內，不需要改白名單。

## 5. UI 操作流程與狀態生命週期

1. `paintLightbox()` 以 `cpSourceKind(it)` 決定 `#lbSwap`：`unavailable` 禁用；`reconstructed` 顯示「智慧換角（推定）」與固定警告；`original` 正常。
2. `swOpen(it)`：`swSourceInfo()` 用既有 `cpSourceKind/cpSourceSel/cpHasExtra` 讀來源；建立暫存 `SW`（`active/it/sourceType/sourceSel/targetName/anchor/countConfirmed/posSource/overrides/plan/input/fingerprint/stale/currentPos`）；`openModal()` 後 `swRender()`。**不寫入**。
3. 表單：目標 LoRA `<select>` 只取自 `S.loraList`，**不呼叫** `loraOnPickClick`；身份欄位（名稱、作者詞候選預設全不勾、自由輸入）、「我確認以上是目標角色的身份」、「我確認這張圖只有一位主要角色」全部預設未勾。三者皆確認後 「產生預覽」才可用。
4. `swPlan()`：`swBuildInput()` 組 input（`sourceType`、來源 sel、目前 `#pos`、歷史 extra 與 `historyExtraPresent`、neg、`characterCount:1/unknown`；target 的 `identityAnchor` 只在確認時成立、`authorGroups` 由 `loraParseAuthor()` 保留 local／civitai 群組邊界），呼叫 `SmartSwapCore.planCharacterSwap(input, {TagCategories}, {overrides, posSource})`，記錄 `fingerprint`。
5. `swRender()`：用 `swGroup()` 分「會替換／會新增／需要你確認／無法辨識／保留，不改」五區，每項显示白話 `reason`；可行變更附核取方塊，`keep/unknown` 只讀；另列套用後 Positive、兩種補充描述原文、最後寫入內容、Negative 不處理說明、LoRA 啟用提示、block reasons。
6. 取消／X／Esc／點遮罩：既有 `closeModal()` → `swClose()` 清空暫存；**不寫入**。
7. 確認：見 §8。

`closeModal()` 是共用函式，加入的 `if (SW.active) swClose()` 對分類替換／素材組合／歷史庫無影響（那些流程此時 `SW.active` 為 false）。

## 6. Item ID 與逐項選擇

- ID 由語意組成，不含陣列 index：`s:<norm key>`（來源首見）、`s:<key>-dup#n`（重複詞）、`a:name:<key>`、`a:trait:<key>`、`w:<source>:<groupIndex>:<wordIndex>:<key>`、`f:pos`；`idFactory()` 對同名 base 以 `#n` 保證唯一。相同輸入重複規劃得到完全相同 id（核心測試 15）。
- 每個 item 多了 `change`（`{kind:"replace"|"add", to}` 或 `null`）、`selected`、`applied`。預設：`replace`/`add` 勾選；`review`（含作者詞、未確認錨點 candidate）與 `unknown` 不勾。只有 `plan.autoApplicable === true` 且 `selected === true` 且 `change` 存在時 `applied` 才為 true。
- UI 勾選走 `swOnChange`：更新 `SW.overrides` → 重新 `swPlan()`（純函式，便宜）→ `swRender()`；**不直接改 plan 物件**（plan 全部 frozen）。
- `buildSel()` 是 `plan.nextSel` 與 `buildApplyView().sel` 的唯一來源；取消 replace 時保留來源原詞（含原顯示文字與權重），取消 add 時不加入，未勾的 review/unknown 永不寫入。核心測試 16－18 與 UI 測試 4 驗證一致性。
- 補充：作者詞雖可手動勾選加入，但這不是自動身份錨點；`review` 預設不勾，plan 仍標示其 `source`（local／civitai-trainedWords）。

## 7. `#pos` 兩種來源（決策 C）

- `source.posText` = 目前 `#pos`（`SW.currentPos`），**預設**；`source.historyExtra` = 歷史 item 的 `extra`，`historyExtraPresent` 由 `cpHasExtra()`（`extra_present === 1` 且非空字串）決定。
- `opts.posSource = "current"`（預設）或 `"history"`。`posTextFor()` 只在 `history` 且 `historyExtraPresent` 為真時改用歷史文字；否則退回目前文字，`plan.posSource` 回報 `"current"`，`posSources.history = null`。
- 預覽同時呈現兩段原文；歷史來源缺資料時該 radio disabled 並顯示「這筆紀錄沒有可用的補充描述」，不會被當成空字串覆蓋（核心測試 19－21、UI 測試 5－6）。
- 切換 radio 走 `swOnChange` → `swPlan()`，只更新預覽與 `view.posText`，**不寫入 `#pos` 或 `ui.extra`**。確認時只寫入使用者選定的那一份。

## 8. Stale plan 防護與確認寫入

### 8.1 Fingerprint

`SmartSwapCore.fingerprint(state)` 以 key 排序序列化，UI 的 `swFingerprint()` 收集：`image_id/url`、`sourceType`、`sourceSel`、目前 `#pos`、`ui.extra`、`targetName`、`loraExists`、`enabled`、`triggers`、`autoTrigger`、`strength`、`anchor`（含 traits 與 confirmed）、`countConfirmed`、`overrides`、`posSource`、`running`。建立 plan 時記入 `SW.fingerprint`；`swApply()` 先重算比對，不符即拒絕、提示「資料已變更，請重新產生預覽」、不寫入（UI 測試 10－11；核心測試 24 驗證各欄位變化都會讓 fingerprint 不同）。

另外即時防護：`tags:change` 與 `#pos` 的 `input` 事件在預覽期間把 `SW.stale = true`、重繪並停用「確認套用」；`SW.applying` 旗標避免自身提交寫入被誤判為 stale。取消／關閉時清掉狀態。

### 8.2 寫入順序（不是原子交易）

`swApply()` 先完成所有前置驗證：`active`、`autoApplicable`、fingerprint、`view.applyable`、目標 LoRA 仍存在、`S.loraMigrationBlocked === false`、是否有任何正向變更（沒有就 toast 後返回）。通過後：

1. 若需啟用：`S.loras = loraSet(S.loras, name, {enabled:true})` → `loraSave()`；失敗就停止，不寫 Prompt。成功後重繪 LoRA UI。只改 `enabled`，`strength`、`triggers`、`autoTrigger` 與其他 LoRA 由既有 `loraSet` 保留。
2. 寫 `$("pos").value = view.posText` 與 `localStorage.setItem("ui.extra", view.posText)`；以 try/catch 處理，失敗即停止且不寫 Tags（此時 LoRA 可能已啟用，會明確 toast 告知）。
3. 若 sel 與目前 `Tags.snapshot()` 不同，才呼叫一次 `window.Tags.restore(view.sel)`（避免無变更時切到 manual 排序）。
4. `updateWarn()` → `closeModal()`／`closeLightbox()` → toast 摘要。

不寫：Negative 原始字串、`S.settings`（seed／尺寸／步數／CFG／ckpt）、其他 LoRA、歷史 item／DB、模型或圖片。核心與 UI 測試驗證 neg 逐字不變、其他 LoRA 欄位不變、取消與 stale 完全不寫入。失敗採「先驗證、可觀察失敗就停止並白話提示」，未引入交易框架或通用回滾；已如實標註三個寫入位置不構成原子交易。

## 9. 未執行的測試及原因

- 未啟動正式 7860／8188、未操作真實瀏覽器（含 `browse`）、未生圖、未跑 GPU／WD14／Vision／Qwen：任務明確禁止；UI 驗收只做到 vm stub DOM 的隔離測試。
- 未讀寫正式 localStorage、DB、使用者資料、模型或圖片：禁止；UI 測試使用 stub storage。
- 未執行 codegraph sync：索引顯示 up to date，且本輪以既有索引＋磁碟原始碼為準。
- 未做 UI 實機版面量測（捲動／裁切／Console 0 錯誤）：需真實瀏覽器，授權禁止；**不宣稱 UI 實機驗收通過**。

## 10. 正式服務與使用者資料影響

正式 Simple UI／ComfyUI／WD14 Worker 未啟動、停止或重啟；API、`server.py`、workflow、歷史 DB、模型、圖片、既有 localStorage 值與個人設定均未修改。所有測試在 Node vm 隔離環境執行。

## 11. 未解決問題與風險

- 尚未實機驗收：燈箱按鈕是否擠壓 `.lb-actions`、Modal 在 900/640px 的排版、Console 是否有錯，需後續授權用 `browse` 驗證（本輪禁止）。
- 身份錨點不跨工作階段保存：未授權新增 localStorage key／per-LoRA profile，重新整理後需重新確認。
- 作者詞可手動勾選加入，若使用者勾到服裝詞，產生的 Positive 會「同時保留來源服裝並新增作者服裝」；非自動覆蓋，但文案需 UX 覆核。
- 互斥配對仍僅髮色／眼色／髮長；其他外觀衝突只列 `review`。
- 來源標籤若本身標錯，原型 A 不接 Vision，只能靠預覽人工覆核。
- `swApply()` 的 LoRA 啟用先於 Prompt 寫入；若 `#pos` 儲存失敗，會留下「LoRA 已啟用但 Prompt 未更新」的可觀察部分狀態（已 toast 告知），未做自動回滾。

## 12. 最終 Git 狀態

| 項目 | 結果 |
|---|---|
| Branch／HEAD／Remote | `main`／`17ab0d04a41c98cf58400dafa88c6ad852350798`／`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`（未變） |
| 與遠端 | `main...origin/main [ahead 4]`（未變） |
| Tracked 修改 | 起始 5 個檔案全數保留；本輪追加修改 `app.js`、`app.css`、`index.html` |
| 新增未追蹤 | `devtools/smart_swap_ui_test.mjs`、本報告；上一輪三檔保留 |
| Git 寫入 | 無 stage／commit／push／reset／restore／stash／checkout／clean |

---

**一句話結論：** 智慧換角 UI 原型已接上燈箱與共用 Modal， Pure 核心 27 項、UI 隔離 14 項與既有 81 項測試全綠，寫入邊界與 stale 防護皆有測試證據；尚不宣稱真實瀏覽器實機驗收，正式服務與使用者資料未受影響。
