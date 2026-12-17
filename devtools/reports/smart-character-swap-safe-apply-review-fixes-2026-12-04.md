# Smart Character Swap：獨立審查修正（快照讀取與完整回復驗證）

日期：2026-12-04
Repo：`C:\ComfyUI\simple_ui`
Branch：`main`
前一輪報告：`devtools/reports/smart-character-swap-safe-apply-ux-redesign-2026-12-04.md`

---

## 1. 任務目標與範圍

修正 ChatGPT 獨立審查提出的三項問題，**不擴大** Smart Swap 的 UX 或 planner 範圍：

| 項目 | 問題 | 狀態 |
|---|---|---|
| P1 | `localStorage` 讀取失敗被當成 `null` | 完成 |
| P2 | 快照準備階段（`swPrepare()`）在 try/catch 外，失敗時 `SW.applying` 會卡在 true | 完成 |
| P2 | rollback 的讀回驗證只檢查 3 個 key，漏了 `ui.loras.migrationBackup` | 完成 |

**限制遵守情況**：未修改 `smart_swap_core.js`（planner 一行未動）、未動 Negative、未擴大 UX、未整合 Qwen Vision、未操作正式瀏覽器／服務／模型／圖片／使用者資料、未覆蓋既有修改或報告、未做任何 Git 寫入。

---

## 2. 開工前狀態

```
branch  : main
HEAD    : 17ab0d04a41c98cf58400dafa88c6ad852350798
remote  : origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git
status  : ## main...origin/main [ahead 4]
服務     : ComfyUI 8188 PID 13516、Simple UI 7860 PID 2444
CodeGraph: index up to date（上一輪已 sync）
```

### 修改前基準測試

| 測試 | 結果 |
|---|---|
| `node devtools/smart_swap_ui_test.mjs` | 57/57 pass（exit 0） |
| `node devtools/tags_selection_api_test.mjs` | 10/10 pass（exit 0） |
| `node devtools/smart_swap_core_test.mjs` | 27/27 pass（exit 0） |
| `node devtools/category_apply_test.mjs` | 28/28 pass（exit 0） |
| `node devtools/category_apply_compat_test.mjs` | 10/10 pass（exit 0） |
| `node devtools/prompt_core_test.mjs` | 6/6 pass（exit 0） |
| `node devtools/lora_core_test.mjs` | 37/37 pass（exit 0） |

---

## 3. P1：讀取失敗不可當成 null

### 3.1 修改前行為

```js
function swRawGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
```

讀取例外被吞掉並回傳 `null`，與「key 真的不存在」完全無法區分。後果：

- 快照會把「讀不到」記成「不存在」。
- 回復時 `swRawSet(key, null)` 會呼叫 `removeItem`，**把原本存在但讀不到的值刪掉**。
- `swVerify()` 讀不到時，`ui.extra` 會被當成空字串比對，可能在讀不到的情況下誤判驗證通過。
- `swRollback()` 的讀回比對讀不到時，`null !== snap.raw[k]` 的結果取決於快照本身是否也被讀壞，可能誤判回復成功。

### 3.2 修改後行為

```js
// app.js:3754
function swRawRead(key) {
  try {
    const v = localStorage.getItem(key);
    return { ok: true, value: (v === undefined) ? null : v };
  } catch (e) {
    return { ok: false, value: null, error: String((e && e.message) || e) };
  }
}
```

三種情形分開處理：

| 情形 | `ok` | `value` |
|---|---|---|
| 讀到值 | `true` | 原始字串 |
| key 不存在 | `true` | `null` |
| 讀取例外 | `false` | `null`（且帶 `error`） |

**舊的 `swRawGet()` 已移除**，避免日後又被當成「讀不到就當不存在」使用。所有呼叫點都改用 `swRawRead()`：

| 呼叫點 | 位置 | 失敗時的行為 |
|---|---|---|
| `swPrepare()` | `app.js:3774` | **讀取失敗就拋出例外、立刻中止交易**（不再寫入任何資料） |
| `swVerify()` | `app.js:3815` | 三個 key 各自讀取失敗就拋出 `sel/extra/loras-readback-failed` |
| `swRollback()` | `app.js:3846` | 讀不到就記為 `<key>-read-failed`，**不得宣稱回復成功** |
| `swFingerprint()` | `app.js:3442` | 寫入目標加上 `uiExtraReadFailed` 旗標，讀取失敗時指紋必然不同 → 舊預覽自動失效（fail-closed） |

### 3.3 `Tags.selectionRaw()` 的契約

`tags.js:1044` 原本也是「讀取失敗回 null」，同樣無法分辨。已改為回傳 `{ ok, value }`：

```js
selectionRaw() {
  try {
    const v = localStorage.getItem("sel");
    return { ok: true, value: (v === undefined) ? null : v };
  } catch (e) {
    return { ok: false, value: null, error: String((e && e.message) || e) };
  }
}
```

呼叫端（目前只有測試）可以明確區分「讀不到」與「key 不存在」。

---

## 4. P2：準備階段納入錯誤處理

### 4.1 修改前行為

```js
SW.applying = true;
const snap = swPrepare();   // ← 在 try/catch 外
let written = [];
try {
  written = swCommit(view, enableNeeded);
  swVerify(view, enableNeeded, written);
} catch (e) {
  const rb = swRollback(snap);
  ...
}
```

快照準備階段若丟出例外：

1. 例外直接往上炸，`SW.applying` **永遠停在 true** → `swOnChange()`／`swOnInput()` 都會因為 `SW.applying` 而直接 return，整個 Modal 變成不可操作。
2. 使用者看不到任何錯誤訊息。
3. 若未來快照已部分建立，還可能對一份不完整的快照做回復。

### 4.2 修改後行為

```js
SW.applying = true;
try {
  SW.anchor.name = swEffectiveAnchorName();
  let snap = null;
  try {
    snap = swPrepare();            // ← 快照在 try 內
  } catch (e) {
    SW.stale = true;
    toast("讀不到目前的資料，已中止套用，沒有寫入任何東西。請重新整理頁面後再試", "err", 9000);
    try { swRender(); } catch (e2) { /* ignore */ }
    return;                         // ← 沒有任何資料被寫入，也不做回復
  }
  let written = [];
  try {
    written = swCommit(view, enableNeeded);
    swVerify(view, enableNeeded, written);
  } catch (e) {
    const rb = swRollback(snap);    // ← 只有快照成功建立才會走到這裡
    ...
  }
  ...
} finally {
  SW.applying = false;              // ← 無論成功或失敗都確實恢復
}
```

保證：

- 快照失敗 → **不寫入任何正式資料**、**不執行回復**、顯示明確錯誤、畫面保持可操作（`SW.active` 不變、`SW.applying` 恢復 false）。
- 成功、失敗、例外三種路徑都會經過 `finally`，`SW.applying` 一定回到 false。

---

## 5. P2：回復驗證必須涵蓋四個 key

### 5.1 修改前行為

```js
["sel", "ui.extra", "ui.loras"].forEach(k => {
  if (swRawGet(k) !== snap.raw[k]) issues.push(k + "-verify");
});
```

兩個問題：

1. **漏掉 `ui.loras.migrationBackup`**。rollback 會寫回這個 key，卻不驗證它有沒有被正確寫回。
2. 讀取失敗時 `swRawGet` 回傳 `null`，比對結果取決於快照本身，可能誤判回復成功。

### 5.2 修改後行為

```js
// app.js:3846
const SW_SNAPSHOT_KEYS = ["sel", "ui.extra", "ui.loras", "ui.loras.migrationBackup"];
...
SW_SNAPSHOT_KEYS.forEach(k => {
  const rd = swRawRead(k);
  if (!rd.ok) { issues.push(k + "-read-failed"); return; }   // 讀不到＝失敗
  if (rd.value !== snap.raw[k]) issues.push(k + "-verify");  // 讀得到但不一致＝失敗
});
```

四個 key 全部都要「成功讀到」且「值一致」才會回報回復成功。任何一項讀不到或不一致 → `rb.ok === false` → 使用者看到「資料回復狀態無法確認」。

`SW_SNAPSHOT_KEYS` 同時是快照、回復、回復後驗證的唯一來源，避免三處各寫一份清單而漏 key。

---

## 6. 新增測試

### 6.1 `devtools/smart_swap_ui_test.mjs`（57 → 64）

測試架構新增**讀取故障注入**（`options.getItemFaults`）：

```js
{ key, afterWrites, mode: "throw" | "value", value }
```

- `mode: "throw"` → 該次讀取丟出例外。
- `mode: "value"` → 讀到另一個值，模擬「寫入成功但讀回不一致」。
- `afterWrites` → 該 key 已被寫入幾次之後才生效（`0` = 從第一次讀就故障）。

另加 `options.tagsSnapshotThrowsOn`（第 N 次 `Tags.snapshot()` 拋例外）與 `options.getItemFaults` 的動態追加（`f.faults.push(...)`）。

| 測試 | 驗收項目 | 結果 |
|---|---|---|
| **58** | `getItem("ui.extra")` 讀取例外但原始值存在 → 交易在寫入前中止、不得刪除原值 | PASS |
| **59** | `getItem("sel")` 讀取例外 → 交易在寫入前中止 | PASS |
| **60** | 原始 key 不存在且讀取成功 → 仍正確識別為 null | PASS |
| **61** | rollback readback 讀取例外 → 不可回報回復成功 | PASS |
| **62** | 原始 `ui.loras.migrationBackup` 存在、回復後讀回不一致 → 回報回復狀態無法確認 | PASS |
| **63** | `swPrepare()` 發生例外 → `SW.applying` 恢復 false、沒有任何正式寫入 | PASS |
| **64** | 讀取失敗會讓指紋改變，舊預覽自然失效 | PASS |

測試 58／59 同時斷言：`storageWrites` 為 0、`replaceSelection` 為 0、`loraSave` 為 0、`restoreRaw` 為 0（沒有成功建立的快照就不得執行回復）、原本的值仍在、`SW.applying === false`、有明確錯誤訊息、沒有「已套用」字樣。

### 6.2 `devtools/tags_selection_api_test.mjs`（10 → 11）

| 測試 | 結果 |
|---|---|
| **1** `selectionRaw` 回傳 `{ ok, value }`；不存在時 value 是 null | PASS |
| **1b** `selectionRaw` 讀取失敗時回報 `ok=false` 且附錯誤訊息 | PASS |

### 6.3 原有測試保持通過

原有 57 項 UI 測試與 10 項 tags 測試**全部維持通過**，沒有刪除或降低任何斷言；受新契約影響的只有 `selectionRaw()` 的回傳形狀（測試 1 改為檢查 `{ ok, value }`）。

---

## 7. 反向驗證（確認新測試不是假通過）

在暫存副本上故意弄壞實作，確認對應測試會失敗：

| 弄壞的地方 | 失敗的測試 |
|---|---|
| `swRawRead()` 在讀取例外時回傳 `{ ok: true, value: null }`（回到舊行為） | 58、59、61、64 |
| 快照階段的 catch 不處理、直接往外丟 | 58、59、63 |
| 回復驗證只檢查 3 個 key | 61、62 |
| 回復驗證忽略讀取失敗 | 61 |

四組 mutation 都讓對應測試紅燈，代表新測試確實在保護實作。暫存副本已刪除。

---

## 8. 完整測試結果

| 測試 | 修改前 | 修改後 |
|---|---|---|
| `devtools/smart_swap_ui_test.mjs` | 57/57 | **64/64** pass（exit 0） |
| `devtools/tags_selection_api_test.mjs` | 10/10 | **11/11** pass（exit 0） |
| `devtools/smart_swap_core_test.mjs` | 27/27 | 27/27 pass（exit 0） |
| `devtools/category_apply_test.mjs` | 28/28 | 28/28 pass（exit 0） |
| `devtools/category_apply_compat_test.mjs` | 10/10 | 10/10 pass（exit 0） |
| `devtools/prompt_core_test.mjs` | 6/6 | 6/6 pass（exit 0） |
| `devtools/lora_core_test.mjs` | 37/37 | 37/37 pass（exit 0） |

語法與 diff 檢查：

```
node --check app.js                              exit 0
node --check tags.js                             exit 0
node --check smart_swap_core.js                  exit 0
node --check devtools/smart_swap_ui_test.mjs        exit 0
node --check devtools/tags_selection_api_test.mjs   exit 0
git diff --check                                 exit 0
```

CodeGraph：已 `codegraph sync`（Modified: 4），結束後 `[OK] Index is up to date`。

---

## 9. 修改檔案

| 檔案 | 改動 |
|---|---|
| `app.js` | 只改 `SMART_SWAP_UI` 區段：`swRawRead`／`SW_SNAPSHOT_KEYS`／`swPrepare`／`swVerify`／`swRollback`／`swApply`／`swFingerprint` |
| `tags.js` | `Tags.selectionRaw()` 契約改為 `{ ok, value }`（`tags.js:1044`） |
| `devtools/smart_swap_ui_test.mjs` | 讀取故障注入機制 + 新增測試 58–64 |
| `devtools/tags_selection_api_test.mjs` | 更新測試 1、新增測試 1b、加入讀取失敗注入 |
| `devtools/README.md` | 更新兩支測試的說明（涵蓋新的讀取失敗覆蓋） |

`smart_swap_core.js` **完全未修改**。

---

## 10. 正式服務與資料是否受影響

**全部未受影響。**

- 服務：ComfyUI PID 13516（8188）、Simple UI PID 2444（7860），開工前後一致；本輪沒有啟停服務。
- 沒有生圖、沒有觸發任何生成工作。
- 沒有寫入正式 Prompt、Negative、LoRA 設定、localStorage、歷史 DB、圖片。
- 沒有修改、下載、刪除或搬移模型與使用者資料。
- 所有測試都在 `vm` + 暫存目錄中執行；暫存副本已刪除。

---

## 11. Git 狀態

```
## main...origin/main [ahead 4]
 M app.css
 M app.js
 M devtools/README.md
 M devtools/reports/README.md
 M history_db.py
 M index.html
 M tags.js
?? devtools/tags_selection_api_test.mjs
?? devtools/reports/smart-character-swap-safe-apply-ux-redesign-2026-12-04.md
?? devtools/reports/smart-character-swap-safe-apply-review-fixes-2026-12-04.md
（其餘未追蹤檔案維持原樣）
```

- **沒有任何 Git 寫入**：未 stage、未 commit、未 push、未 reset／restore／stash／checkout／clean。
- branch、HEAD（`17ab0d04a41c98cf58400dafa88c6ad852350798`）、`ahead 4` 與開工前完全相同。
- 開工前已存在的未提交修改（`history_db.py`、`index.html`、`app.css` 等）未被覆蓋。
- 所有未追蹤檔案保留。

---

## 12. 未解決風險

1. **回復仍是補償式的，不是原子的**。四個 key 之間沒有跨 key 交易；回復期間瀏覽器被強制關閉仍可能留下半套狀態。已用「回復失敗就明說無法確認」降低誤導，但無法根除。
2. **真實瀏覽器未驗收**。本輪禁止操作真實瀏覽器與寫入正式 localStorage；讀取故障（無痕模式、磁碟配額、擴充套件介入）是用 stub 模擬的，真實瀏覽器的 `localStorage.getItem` 例外行為未實測。
3. **讀取失敗時中止交易的代價**。若某個 key 持續讀不到，整個套用流程會完全停擺（這是刻意的 fail-closed），使用者只能重新整理頁面。
4. **`swVerify()` 的 LoRA 檢查只比對 `v === 2` 與目標 `enabled === true`**，不比對位元組；這是刻意的（遷移後序列化格式可能變動），但代表「其他 LoRA 被誤改」仍要靠 `swRollback()` 的整份 raw 比對才抓得到。
5. **角色數量仍只靠來源標籤推估**（上一輪的限制不變）：推不出來一律提問並擋下；系統並不能真正辨識角色數量。
6. `swReadForm()` 內 `[data-sw="anchorTrait"]` 的殘留讀取仍未清理（無害，讀不到任何元素）。
