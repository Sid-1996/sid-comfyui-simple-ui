# Smart Character Swap UI 原型 — 身份切換安全修正

- 日期：2026-12-04（Asia/Taipei）
- 任務：修正獨立審查發現的「切換 LoRA 後沿用舊身份確認」問題，並補足歷史 extra 的 fingerprint 覆蓋。
- 授權：僅修改本修正所需程式碼、執行相關測試、新增本報告；未授權正式服務操作、瀏覽器／生圖、使用者資料修改或 Git 寫入。
- 必讀均已讀取：`C:\ComfyUI\AGENTS.md`、`simple_ui/AGENTS.md`、`smart_swap_core.js`、`app.js` 的 `SMART_SWAP_UI_START/END`、`devtools/smart_swap_ui_test.mjs`、`devtools/reports/smart-character-swap-ui-prototype.md`。

## 1. 修改內容

| 檔案 | 位置 | 修正 |
|---|---|---|
| `app.js` | `swOnChange()`，`kind === "target"` 分支 | 切換目標 LoRA 時，除更新 `SW.targetName` 外，完整重置舊目標綁定狀態：`SW.anchor = {name:"", traits:[], confirmed:false}`、`SW.overrides = new Map()`、`SW.plan = null`、`SW.input = null`、`SW.fingerprint = ""`、`SW.stale = false`。因此切換後必須重新輸入角色名稱並重新勾選身份確認與特徵，才可產生可套用計畫。`posSource`（補充描述來源）不屬身份綁定狀態，予以保留。 |
| `app.js` | `swFingerprint()` | 以 `swSourceInfo(SW.it)` 取得 `hist.extra`／`hist.extraAvailable`，加入 fingerprint 欄位 `historyExtra` 與 `historyExtraAvailable`。規劃與確認之間若歷史補充描述內容或其可用狀態（`extra_present`／字串有效性）改變，fingerprint 即不同，`swApply()` 會阻止套用。 |
| `devtools/smart_swap_ui_test.mjs` | 新增測試 15、16 | 覆蓋 LoRA A→B 切換後的身份清空／不可套用，以及歷史 extra 內容與可用狀態變化會改變 fingerprint。 |

`smart_swap_core.js` 未修改；核心規則與 `buildApplyView()` 行為不變。`index.html`、`app.css`、既有報告與其他功能檔案未修改。

## 2. 新增回歸測試

- **測試 15**：選 LoRA A → 填角色名稱與特徵並確認身份 → 產生可套用預覽 → 切換 LoRA B。驗證 `SW.anchor.name === ""`、`traits` 清空、`confirmed === false`、`overrides.size === 0`、`plan/input/fingerprint` 清空、`stale === false`；「產生預覽」按鈕 disabled；即使直接呼叫 `swPlan()`，新 plan 的 `autoApplicable === false` 且 `buildApplyView().applyable === false`；同時沒有任何 `Tags.restore`／`localStorage`／LoRA 寫入。
- **測試 16**：相同輸入的 fingerprint 可重現，且包含 `historyExtra`；修改歷史 `extra` 內容後 fingerprint 不同；把 `extra_present` 由 1 改為 0（可用狀態變化）後 fingerprint 不同；改回原值可還原。

## 3. 測試結果

| 測試 | 結果 |
|---|---|
| `node devtools/smart_swap_core_test.mjs` | 27 / 27 PASS |
| `node devtools/smart_swap_ui_test.mjs` | 16 / 16 PASS（原 14 + 新增 2） |
| `node devtools/category_apply_test.mjs` | 28 / 28 PASS |
| `node devtools/category_apply_compat_test.mjs` | 10 / 10 PASS |
| `node devtools/prompt_core_test.mjs` | 6 / 6 PASS |
| `node devtools/lora_core_test.mjs` | 37 / 37 PASS |

`node --check app.js`、`node --check smart_swap_core.js`、`node --check devtools/smart_swap_ui_test.mjs` 均通過。`git diff --check` 無 whitespace error，僅剩既有 `devtools/README.md`、`devtools/reports/README.md`、`history_db.py` 的 LF→CRLF 提醒（本輪未修改其內容）。`app.js` 維持原本 CRLF 換行，未被修正流程改變。

未執行：正式服務啟停、真實瀏覽器、生圖／GPU／WD14／Vision／Qwen、正式 localStorage／DB 讀寫——本任務禁止，且修正可由 vm 隔離測試完整驗證。不宣稱 UI 實機驗收。

## 4. Git 與影響

- Branch `main`、HEAD `17ab0d04a41c98cf58400dafa88c6ad852350798`、Remote `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`、`main...origin/main [ahead 4]` 均未變。
- 起始既有 tracked 修改與所有未追蹤檔案全部保留；本輪只追加修改 `app.js` 與 `devtools/smart_swap_ui_test.mjs`，並新增本報告。
- 無 stage／commit／push／reset／restore／stash／checkout／clean。
- 正式 Simple UI／ComfyUI／WD14 Worker、模型、圖片、歷史 DB、使用者資料與個人設定均未受影響。

## 5. 風險與殘留限制

- 切換 LoRA 會丟失已填的身份與逐項勾選，這是刻意的安全取捨；使用者需重新確認，可能增加操作步驟。
- `swFingerprint()` 現在依賴 `SW.it` 上的 `extra`／`extra_present`；若上游歷史 item 在預覽期間被就地替換成另一筆但 `image_id` 相同，fingerprint 仍會因 `historyExtra`／`historyExtraAvailable` 變化而攔截；現有欄位已足夠，未新增 localStorage key。
- 仍無真實瀏覽器實機驗收；身份錨點不跨工作階段保存；寫入仍非原子交易（既有風險，本輪未擴大）。

---

**結論：** 切換 LoRA 不再沿用舊身份確認，歷史補充描述已納入 stale 防護；新增 2 項回歸測試通過，既有全部測試無回歸，Git 與正式服務狀態未變。
