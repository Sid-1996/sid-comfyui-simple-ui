# 智慧換角「資料在預覽期間改變了」— 根因、修正與驗證

日期：2026-12-18
範圍：`C:\ComfyUI\simple_ui`（主目錄，未建工作樹；全程未做任何 Git 寫入）

---

## 1. 使用者症狀

1. 開啟智慧換角視窗 → 選 LoRA → 確認角色 → 按「產生預覽」。
2. 畫面出現紅字「資料在預覽期間改變了，請按「產生預覽」重新看一次。」，「確認套用」鈕被停用。
3. 再按一次「產生預覽」，症狀一模一樣，套不了。

## 2. 真正的觸發點（證據）

### 2.1 紅字只可能來自 `SW.stale`

- app.js 的 `swRender()`：只有 `SW.stale` 為真才輸出這句紅字。
- `SW.stale = true` 只有三個地方：`swMarkStale()`、`swApply()` 的指紋不符分支、`swApply()` 的錯誤分支。

### 2.2 舊的 stale 判定是「事件驅動」，而事件本身不帶任何「變了什麼」的資訊

修前程式：

```js
window.addEventListener("tags:change", () => { if (SW.active && !SW.applying) swMarkStale(); });
$("pos").addEventListener("input",  () => { if (SW.active && !SW.applying) swMarkStale(); });
```

而 tags.js 的 `notify()` 是由 `renderAll()` **無條件**派送的：

```js
function renderAll(keepScroll) { ...; notify(); }   // tags.js:650-658（修前）
function notify() { window.dispatchEvent(new CustomEvent("tags:change")); }
```

也就是說：**只要標籤庫被重畫一次（不論資料有沒有變），有效的預覽就會被判成過期。**
重畫的來源很多，而且全都是「與這次預覽無關」的東西：

| 重畫來源 | 程式位置 | 資料有沒有變 |
|---|---|---|
| `Tags.refresh()` | tags.js `refresh()` | 沒有 |
| 切換分類 / 展開更多分類 | tags.js `els.cats.onclick` | 沒有 |
| 收藏 ★ | tags.js `toggleFavorite()` | 只有收藏狀態 |
| 學習標籤 | tags.js `learn()` / `clearLearned()` | 只有學習清單 |
| 跨分頁同步 / 視窗 focus 同步 | tags.js `syncFromStorage()` | 可能只有統計或順序 |
| 個人統計更新 | `ui.tagStats.*` | 只有統計 |

### 2.3 隔離環境實測（修前）：純重畫就會讓預覽失效，而且會反覆發生

證據檔：`devtools/reports/sw_stale_before.json`（隔離 headless profile，真實 `/api/loras` 與真實歷史）

| 步驟 | 動作 | stale 紅字 | 確認套用鈕 |
|---|---|---|---|
| A | 按「產生預覽」 | 無 | 可按 |
| B | `window.Tags.refresh()`（**只重畫、零資料變更**） | **有** | **停用** |
| C | 再按「產生預覽」 | 無 | 可按 |
| D | 再 `window.Tags.refresh()` | **有** | **停用** |
| E | 真的改 `#pos` 文字 | 有 | 停用（這個才合理） |

B/D 就是「重繪被誤判成使用者改資料」；D 證明**只要又發生一次重畫，預覽就再次失效** ——
這正是使用者說的「重新使用產生預覽也是（還是不能套用）」：只要預覽與套用之間發生任何一次
重畫（跨分頁同步、視窗 focus、收藏、學習標籤、統計更新），按幾次「產生預覽」都一樣。

### 2.4 指紋本身是穩定的（不是指紋不穩造成的）

同一份隔離環境、同一份資料，重複呼叫 `swFingerprint()` 結果一致（修前即如此；
`devtools/smart_swap_ui_test.mjs` 測試 44／45／64 已涵蓋）。
所以「按一次就好不了」不是指紋每次都不同，而是 **stale 這個旗標被無關事件反覆蓋成 true**。

### 2.5 為什麼「再按一次產生預覽」也不會好（完整鏈）

1. 使用者按「產生預覽」→ `swPlan()` → `SW.stale = false` → 畫面正常。
2. 緊接著應用程式發生一次標籤庫重畫（跨分頁同步／focus／收藏／學習／統計）。
3. `tags:change` → `swMarkStale()` → `SW.stale = true` → 重畫畫面 → 紅字 + 按鈕停用。
4. 使用者再按「產生預覽」→ `stale = false`；但只要又重畫一次就回到第 3 步 → 死路。

## 3. 修正

### 3.1 stale 判定改由「指紋」驅動（不是放寬檢查）

- app.js 新增 `swExtraState()`／`swCurrentSel()`／`swSnapshotOf()`；
  `swFingerprint(input, extra)` 的 payload 加上「目前已選標籤（原始字串）」與
  `currentSelReadFailed`（讀不到與讀到空值必須分得開）。
- `swMarkStale()` 改寫成 `swCheckStale(source)`：
  **事件只當「可能變了」的提醒，真正的判定是指紋比對**。
  指紋一致 → 預覽仍然有效（重畫不得讓它失效）；指紋不一致 → 才標 stale。
  指紋算不出來（讀取失敗）→ 維持 fail-closed，直接擋下。
- `swApply()` 原本就有的「重算指紋比對」閘門保留不動，仍是最後一道防線。

### 3.2 事件改帶來源，讓「什麼變了」看得見

- tags.js：`notify(reason)` / `renderAll(keepScroll, reason)` 帶上原因
  （selection／favorites／learned／settings／sync／render）。
- app.js：`loraSave()` 成功後派送 `lora:change`；智慧換角一併監聽
  → 目標 LoRA 的觸發詞／權重／啟用狀態改變時會即時失效（舊版只有套用時才擋）。
- app.js：`swStaleReason()` 比對預覽當時的快照與現在的資料，
  紅字改成白話且指出是哪一塊變了（例：「補充描述在預覽期間變了，請按「產生預覽」重新看一次。」）。

### 3.3 消除兩份來源不一致的風險

- 補充描述的兩份來源（畫面上的 `#pos`、儲存的 `ui.extra`）現在**只讀一次**，
  planner、指紋、快照三者共用同一份 → 不會再出現「指紋讀 ui.extra、計畫讀 #pos」而對不上。
- `swPlan()` 加了例外保護：planner 真的出錯時保留原本預覽並用白話提示，
  不會變成「按了沒反應」的死路。

### 3.4 沒有動到的東西

- `sel`／`combos`／`adult`／`showEn` 與所有 `ui.*` 的資料格式契約未變。
- 沒有刪改歷史資料；第一階段衝突偵測仍是「只提示、不自動刪標籤」。
- 沒有新增任何 localStorage key；沒有改 `prompt_core.js`／`tag_semantics.js`／`smart_swap_core.js`。

## 4. 驗證

### 4.1 語法檢查

```
node --check app.js / tags.js / prompt_core.js / tag_semantics.js / smart_swap_core.js   → 全部通過
```

### 4.2 四支既有測試 + 既有智慧換角 UI 測試

| 測試 | 結果 |
|---|---|
| `devtools/conflict_detect_test.mjs` | 11 passed |
| `devtools/prompt_core_test.mjs` | 6 passed |
| `devtools/tag_semantics_test.mjs` | 23 passed |
| `devtools/smart_swap_core_test.mjs` | 47 passed |
| `devtools/smart_swap_ui_test.mjs`（既有，未修改） | 77 passed |
| `devtools/tags_selection_api_test.mjs` | 11 passed |
| `devtools/category_apply_compat_test.mjs` | 10 passed |
| `devtools/category_apply_ui_test.mjs` | 23 passed |

> `devtools/category_apply_test.mjs` 有 1 項失敗（測試 18 用正則檢查原始碼必須含
> `function commitReuse(plan)`，但本工作區早前已改成 `commitReuse(plan, st)`），
> 屬本輪之前就存在的失敗，與本次修正無關；`devtools/cross_tab_sync_test.js` 是瀏覽器測試，
> 直接用 node 跑會報 `window is not defined`，也不是本輪造成的。

### 4.3 新增測試 `devtools/smart_swap_stale_test.mjs`（19 項全過）

隔離 headless Chrome + mock `/api/loras`／`/api/history`：

| # | 情境 | 期望 | 結果 |
|---|---|---|---|
| ① | 產生預覽 | 鈕可按、無紅字 | PASS |
| ② | 資料沒變連按 3 次「產生預覽」 | 不變 stale、鈕仍可按 | PASS |
| ③ | **純重畫** `Tags.refresh()` | **不得失效**、鈕仍可按 | PASS |
| ④ | 真的改 `#pos` | 必須失效、鈕停用 | PASS |
| ⑤ | 重新產生預覽 | 紅字消失、鈕恢復可按 | PASS |
| ⑥ | 真的改已選標籤 | 必須失效 | PASS |
| ⑦ | 目標 LoRA 觸發詞改變（視窗內「加入作者建議詞」） | 必須失效 | PASS |
| ⑧ | 端到端：產生預覽 → 確認套用 | 套用成功、sel／ui.extra／LoRA 寫入正確、視窗關閉、有成功訊息 | PASS |
| ⑨ | 全程 JS 例外 | 0 | PASS |

### 4.4 真實資料的端到端驗收（`devtools/sw_stale_realdata_check.mjs`）

真實 `/api/loras`（ComfyUI）+ 真實歷史資料，隔離 headless profile：

| 步驟 | stale 紅字 | 確認套用鈕 |
|---|---|---|
| A 產生預覽 | 無 | 可按 |
| B 純重畫後 | 無 | 可按 |
| C 再產生預覽 | 無 | 可按 |
| D 再純重畫後 | 無 | 可按 |
| E 確認套用 | — | 套用成功：sel 寫入預覽結果、ui.extra 寫入、LoRA 已啟用、視窗關閉、toast「已套用換角：替換 1、新增 0；補充描述已按你選的來源寫入」 |

證據：`devtools/reports/sw_stale_realdata_check.json`、`devtools/reports/sw_stale_realdata_check.png`、
`devtools/reports/smart_swap_stale_test.json`、`devtools/reports/smart_swap_stale_test.png`。

## 5. 動到的檔案

| 檔案 | 改動 |
|---|---|
| `app.js` | SW 區段：`swExtraState()`、`swCurrentSel()`、`swSnapshotOf()`、指紋 payload、`swPlan()`（共用讀取＋例外保護）、`swCheckStale()`／`swSetStale()`／`swStaleReason()`、stale 白話訊息、`swApply()` 閘門、兩個事件監聽＋新增 `lora:change` 監聽、`loraSave()` 派送 `lora:change` |
| `tags.js` | `notify(reason)`／`renderAll(keepScroll, reason)` 帶來源；各呼叫點補上原因 |
| `devtools/smart_swap_stale_test.mjs` | 新增：預覽失效回歸測試（19 項） |
| `devtools/sw_stale_realdata_check.mjs` | 新增：真實資料端到端現況紀錄腳本 |
| `devtools/README.md` | 新增兩支測試的說明與執行方式 |
| `devtools/reports/sw-stale-fix-2026-12-18.md` | 本報告 |

未改：`server.py`、`prompt_core.js`、`tag_semantics.js`、`smart_swap_core.js`、`tag_categories.js`、`dict.js`、`index.html`、`app.css`。

## 6. 未驗證／超出範圍

- 使用者瀏覽器端「到底是哪一次重畫造成失效」無法在隔離環境重現（乾淨 profile 連
  `tags:change` 都不會觸發）；本報告定位的是**機制**（事件驅動的 stale 判定），
  該機制在舊碼上已用 B/D 兩步證實會誤判並反覆發生。修正後不論是哪一種重畫來源，
  只要資料沒變就不會再失效。
- 本輪未在真實 ComfyUI 生成圖片（避免佔用 GPU），套用行為以讀回驗證與既有測試確認。
