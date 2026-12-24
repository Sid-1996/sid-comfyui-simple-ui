# 生成前衝突提示・一鍵處理：設計說明（互動原型階段）

日期：2026-12-25
狀態：**設計提案（未落地）**。本文件只描述「如果作者決定做，要怎麼改」；本次僅新增原型與本文件，
**未修改任何正式來源碼**（`app.js`／`prompt_core.js`／`tag_semantics.js`／`tags.js` 全部零改動）。

配套原型：`devtools/conflict_oneclick_prototype.html`（單一 HTML 檔，雙擊即開，不需建置、不需網路、不需相依套件）。
原型內的標籤／LoRA／衝突全部是示意資料（mock），欄位刻意貼近真實衝突物件。

---

## 0. 一句話結論

現行的衝突提示已經把「哪兩個東西打架」講清楚了，缺的是「使用者看完要點哪裡才能真的改掉」。
一鍵處理要成立，只需要兩件事：

1. 把提示卡從「純文字」升級成「可點的衝突卡」（晶片 → 三個動作：保留／移除／查看來源）；
2. 「移除」只對**使用者自選標籤**生效；LoRA 觸發詞沒有「移除」語意，只能「本次生成暫不帶入」。

其餘（寫回 sel、可復原、跨分頁、LoRA 副作用）都是這兩件事的工程細節，見第 4～7 節。

---

## 1. 現況（已由程式碼核實）

### 1.1 偵測端：`prompt_core.js`

- `detectConflicts(entries, options)`（`prompt_core.js:188`）輸入是「提示詞條目」陣列，輸出衝突物件陣列。
- 每筆衝突的欄位（真實契約，本設計不改它）：

  | 欄位 | 型別 | 說明 | 範例 |
  |---|---|---|---|
  | `kind` | string | `exclusive_slot` / `flag_exclusive` / `apparel_slot` / `character_settings_mix` | `exclusive_slot` |
  | `level` | string | `hard` / `soft` / `info` | `hard` |
  | `tags` | string[] | 衝突涉及的標籤（canonical 值） | `["blue eyes","purple eyes"]` |
  | `sides` | object[] | 每個爭議面：`{ tag, source, sourceLabel }` | `{ tag:"blue eyes", source:"lora:Amora.safetensors", sourceLabel:"LoRA 觸發詞（Amora.safetensors）" }` |
  | `slot` | string/null | 互斥槽或服裝槽 | `"eye_color"` / `"apparel_top"` |
  | `group` | string | 衝突群組 | `"eye_color"` |
  | `categories` | string[] | 分類 | `["character"]` |
  | `why` | string | 白話說明（已含中文） | 「同時出現兩種眼睛顏色：…」 |
  | `kinds` | object[] | 僅 `character_settings_mix`：`{kind,label,a[],b[]}` | 頭髮顏色重複 |

- 來源判定在 `entrySource()`（`prompt_core.js:159` 附近）：
  - `kind === "lora-trigger"` → `source = "lora:" + lora 名稱`，`sourceLabel = "LoRA 觸發詞（X.safetensors）"`
  - `origin === "tag-db"` → `source = "sel"`，`sourceLabel = "你選的標籤"`
  - 其他 → `wd14`／`author-local`／`author-civitai`／`freetext`／`manual`／`unknown`
- **重要事實**：同一個「值」來自兩個來源**不算衝突**。`exclusive_slot` 是依 canonical 分組、
  只有同一 slot 出現 **兩個不同 canonical** 才會產生衝突（例如 LoRA 的 `blue eyes` 與使用者自選的 `purple eyes`）。
  所以「移除某個標籤」時不會遇到「同一個詞兩個來源」的重複對應問題。

### 1.2 呈現端：`app.js`

- `showConflictNotice(conflicts)`（`app.js:1253`）把衝突陣列接成一個 `.toast warn` 元素，
  內含每筆的 `why`、`tags`、來源標籤，外加一顆「知道了」。
- 呼叫點：`generate()` 內 `showConflictNotice(snap.conflicts)`（`app.js:1320`），來源是
  `compose()` 的結果（`app.js:420`、`app.js:4866`）。
- 現況：**只提示、不阻擋、不改資料**（第一階段的既定邊界）。

### 1.3 選取狀態端：`tags.js`

- 真實資料契約：`localStorage["sel"]` = `[{ t: "blue eyes", w: 1 }, ...]`（**不得改格式**）。
- 既有可用 API：

  | API | 作用 | 備註 |
  |---|---|---|
  | `Tags.selected()` | 取得記憶體中的 sel | 回傳內部陣列（勿直接改） |
  | `Tags.snapshot()` | 深拷貝 sel | 給歷史還原用 |
  | `Tags.restore(sel)` | 整組還原 | **會把排序切成 manual**，不適合單純「移除一顆」 |
  | `Tags.addTags(tags)` | 增量加入 | 不覆蓋既有選取 |
  | `Tags.replaceSelection(sel)` | **只寫 `sel` 這一個 key**，不動排序模式／combos／adult／showEn 等 | 回傳 `{ok, raw}`；失敗時不動記憶體 |
  | `Tags.selectionRaw()` | 讀 `sel` 原始字串，回 `{ok, value}` | `ok=false` = 讀不到（呼叫端要能分辨） |
  | `Tags.restoreSelectionRaw(raw, memSel)` | 回復 `sel` 原始字串（`raw=null` 表示移除 key） | 回 `{ok, raw}`；失敗時不動記憶體 |
  | `Tags.commit()` | 內部：自動排序 → `save()` → `renderAll("selection")` | 手動排序模式下不重排 |

- 移除單顆標籤的既有路徑：底列晶片的 `×`（`tags.js:1023` 的 `els.selBar.onclick`，`data-a="d"` → `state.sel.splice(i,1)` → `commit()`）。
  `commit()` 在自動排序模式下會重排，所以「移除一顆」若走 `commit()` 可能改變其他標籤的順序。

---

## 2. 要改哪些函式（正式實作提案）

新增一個純邏輯模組 + 一個 UI 模組，**不動既有資料契約**：

| 檔案 | 動作 | 內容 |
|---|---|---|
| `conflict_action_core.js`（**新增**） | 新增 | 純資料層：把「衝突物件 + 來源分類」轉成「可執行的動作」與「動作的預期效果」，不含 DOM、不碰 localStorage。可單獨測試。 |
| `app.js` | 改 | `showConflictNotice()` 升級成可互動面板；新增 `applyConflictAction()`、`renderConflictCards()`；新增還原堆疊與「復原上一步」按鈕。 |
| `app.js`（LoRA 側） | 改 | 新增 `loraSuppressForThisRun(loraName)`：只影響**本次 compose 的快照**，不改 `ui.loras` 持久設定。 |
| `tags.js` | 小改 | 新增 `Tags.removeTags(tags)`（增量移除，只寫 `sel`）；語意＝「移除使用者自選標籤」。 |
| `prompt_core.js` | **不改** | `detectConflicts()` 契約保持不變；如需穩定識別，可在衝突物件加一個唯讀 `id`（可選，見風險 R3）。 |
| `tag_semantics.js` | **不改** | 本設計不新增 slot、不改互斥規則。 |

### 2.1 為什麼不動 `prompt_core.js`

衝突偵測的輸出已經足夠驅動 UI：`sides[]` 帶了 `source`（`"sel"` / `"lora:<name>"`）與 `sourceLabel`，
足以判斷「這顆能不能被移除」。若之後要加 `id`，建議由 `app.js` 端在渲染時用
`kind + slot + group + sides.map(s=>s.tag).join()` 產生（純前端、不改後端契約）。

---

## 3. 互動流程

```mermaid
sequenceDiagram
  participant U as 使用者
  participant G as generate()
  participant D as detectConflicts()
  participant P as 衝突面板（app.js）
  participant C as conflict_action_core.js
  participant T as tags.js（sel）
  participant L as app.js（LoRA 快照）

  G->>D: compose(entries)
  D-->>G: conflicts[]
  G->>P: showConflictNotice(conflicts[])
  P->>P: 依 side.source 分色／標「可移除」或「只能本次不帶入」
  U->>P: 點標籤晶片
  P->>C: actionsFor(conflict, side)
  C-->>P: [保留這個, 移除這個, 查看來源]（LoRA 側額外：本次不再帶入）
  U->>P: 選一個動作
  alt 移除（source = sel）
    P->>T: 存下動作前的 sel 原始字串（selectionRaw）
    P->>T: replaceSelection(sel 去掉該顆)
    T-->>P: { ok, raw }
    P->>G: 重新 compose → 重算衝突 → 重畫卡片
  else 保留
    P->>P: 記錄「保留此側」，把對面標成待處理（不動 sel）
  else 查看來源
    P->>P: 顯示來源說明（哪個檔案／哪個分類／怎麼改）
  else LoRA 側「本次不再帶入」
    P->>L: 本次快照該 LoRA 的 autoTrigger 視為 false
    P->>G: 重新 compose → 重算衝突 → 重畫卡片
  end
  U->>P: 按「復原上一步」
  P->>T: restoreSelectionRaw(動作前 raw, 動作前記憶體選取)
  P->>L: 還原 autoTrigger 原值
  P->>G: 重新 compose → 重畫
```

### 3.1 三個動作的語意（與真實程式接點對照）

| 動作 | 對「你選的標籤」 | 對「LoRA 觸發詞」 |
|---|---|---|
| **保留這個** | 不動 sel；卡片上把對面標成「待處理」，使用者可再點對面選「移除這個」 | 不動 LoRA 設定；同樣把對面標成待處理 |
| **移除這個** | 真的移除：`sel` 少一筆 `{t,w}`（保留原本的 `w` 與順序） | **不做**。觸發詞不在 `sel` 裡，移除它＝改 LoRA 的個人觸發詞設定，會影響這個 LoRA 未來所有生成。改以「本次生成不再帶入」代替 |
| **查看來源** | 純資訊：說明它來自標籤庫哪個分類、資料存在 `sel`、怎麼改 | 純資訊：說明它來自哪個 `.safetensors` 的個人觸發詞、要到 LoRA 面板哪裡改 |

---

## 4. 「移除某個標籤」怎麼寫回 sel

### 4.1 資料流接點

```
使用者點「移除這個」
  └─ app.js applyConflictAction(conflict, side, "drop")
       ├─ 1) 來源判定：side.source === "sel"  → 可直接移除（tag-db 同理）
       │      side.source.startsWith("lora:") → 不可直接移除，走「本次不帶入」
       │      其他來源（wd14／author-local／freetext／manual）→ 不在 sel 裡，不可移除
       ├─ 2) 存備份：const raw = Tags.selectionRaw()   // { ok, value }
       ├─ 3) 組新選取：next = Tags.selected().filter(s => s.t !== side.tag)
       ├─ 4) 寫回：const r = Tags.replaceSelection(next)   // 只寫 sel 這個 key
       │      r.ok === false → 整個動作中止（不動記憶體），並提示「瀏覽器無法儲存，沒有改動」
       └─ 5) 重算：compose() → conflicts → 重畫衝突卡與底列
```

### 4.2 為什麼用 `replaceSelection()` 而不是 `restore()`／`commit()`

- `restore(sel)` 會把排序模式切成 `manual`（副作用大，且會跳出「已還原原本順序」提示）。
- `commit()` 內部在自動排序模式下會 `sortSel()` 重排，等於移除一顆標籤可能改動其他標籤的順序。
- `replaceSelection()` 的既有註解明寫「最小範圍取代選取：只寫 sel 這個 key，不動排序模式與其他 key」，
  正是這個用途；而且失敗時**不動記憶體**，符合 fail-closed。

### 4.3 邊界與注意事項

- 移除時**保留該筆原本的 `w`（權重）與順序**；只刪那一筆，其餘原樣。
- **寫回前先 `Tags.syncFromStorage()`**：本分頁記憶體可能是舊的（其他分頁剛改過 sel），
  直接用記憶體寫回會蓋掉別人的變更（既有教訓：`generate()` 開頭就有這類防護）。
- `sel` 的元素形狀 `{ t, w }` **不變**；`combos`／`adult`／`showEn`／`ui.*` 一律不碰。
- 手動排序模式下，移除後剩餘標籤順序不變（`replaceSelection` 保持傳入順序）→ 不會打亂使用者排好的順序。
- 若同一顆標籤同時存在多筆（例如不同權重），先決定「全刪」或「刪第一筆」；建議全刪並在回報中說明。

---

## 5. LoRA 觸發詞 vs 使用者自選標籤：「保留」語意的差別

兩者在資料上根本不同源：

| | 使用者自選標籤 | LoRA 觸發詞 |
|---|---|---|
| 存在哪 | `localStorage["sel"]` | `localStorage["ui.loras"]` → `items[].personalTriggers` |
| 誰決定 | 使用者點選 | 使用者在 LoRA 面板輸入／確認的觸發詞 |
| 進提示詞的方式 | 直接進 `sel` | 由 `loraTokensFromSnapshot()` 併入（只看 `autoTrigger !== false`） |
| 「移除」的後果 | 只少一顆標籤 | 改 LoRA 觸發詞＝影響這個 LoRA **未來所有**生成；關 `autoTrigger` 也是持久設定 |

因此建議的語意：

- **「保留這個」**（兩邊同義）：保留這個標籤、把對面標成待處理。對 LoRA 側而言，「保留」＝這個 LoRA 的觸發詞照樣帶入本次生成。
- **「移除這個」**（兩邊不同義）：
  - 自選標籤 → 真的移除（見第 4 節）。
  - LoRA 觸發詞 → **不直接改 LoRA**。可行做法與限制：

    | 做法 | 影響範圍 | 是否建議 |
    |---|---|---|
    | (a) 本次生成暫不帶入（把該 LoRA 這次的快照 `autoTrigger` 視為 false） | 只影響這一次生成 | ✅ 建議。衝突處理器不應該改使用者的持久設定 |
    | (b) 從 `personalTriggers` 刪掉那顆觸發詞 | 這個 LoRA 未來所有生成 | ❌ 不建議自動做；只在面板上提供「到 LoRA 設定去改」的說明文字 |
    | (c) 停用整個 LoRA（`enabled=false`） | 整個 LoRA | ❌ 副作用太大 |
    | (d) 降低 LoRA 權重 | 整個 LoRA | ❌ 與衝突無關 |

  - 額外限制（要寫進介面文案）：有些 LoRA **沒有觸發詞就會出錯角色**；所以「移除」在 LoRA 側
    應該被明確標示為「本次不帶入這個觸發詞（可能改變畫面）」，而不是「移除這個標籤」。
  - 對 `noTriggerNeeded`（使用者已確認這個 LoRA 不需要觸發詞）的 LoRA，本來就不會帶觸發詞，不會出現在衝突裡。

### 5.1 建議的介面文案（白話）

- 自選標籤側的「移除這個」→ 「移除這個標籤（只影響你選的標籤）」
- LoRA 側的動作→ 「本次生成不再帶入這個觸發詞」（副標：「只影響這一次；之後要到 LoRA 設定才能改回來」）

---

## 6. 可回復性

### 6.1 設計

- 每個會改資料的動作，在執行**前**先把「可回復所需的最少狀態」壓進一個記憶體堆疊：

  | 動作類型 | 需保存 | 回復方式 |
  |---|---|---|
  | 移除自選標籤 | `Tags.selectionRaw()` → `{ok, value}`（`sel` 原始字串）＋ 當下記憶體選取 | `Tags.restoreSelectionRaw(raw, memSel)` |
  | LoRA 本次不帶入 | 該 LoRA 名稱＋原本的 `autoTrigger` 值 | 還原該值（只影響本次快照） |
  | 保留這個 | `{ci, si, tag}` | 清除卡片上的「已保留」標記 |

- 回復動作同樣走「先寫入、成功才更新畫面」：`restoreSelectionRaw()` 回 `{ok:false}` 時**不動記憶體**，
  並提示「回復失敗，選取維持原狀」。
- UI：卡片列上方一個「↺ 復原上一步」按鈕（停用時顯示「沒有可復原的動作」）；
  處理紀錄逐條列出「做了什麼」。

### 6.2 限制（要明講）

- 復原資料**只存在記憶體**：重新整理頁面就消失（避免擴充 localStorage 資料契約，也避免把使用者的選取狀態寫進新 key）。
- 復原範圍只涵蓋「衝突處理器自己做的動作」；使用者自己在底列按 `×` 移除的標籤不在堆疊裡。
- 跨分頁：另一個分頁若同時改 sel，本分頁的堆疊會過期；回復前要 `syncFromStorage()` 並比對 raw 是否仍相同
  （不一致就拒絕回復並提示，避免蓋掉別人的變更）。
- `ui.loras` 的持久設定**不在**可回復範圍（因為方案 (a) 根本不寫入持久設定）。

---

## 7. 風險與不確定處

| # | 風險 | 影響 | 建議做法 |
|---|---|---|---|
| R1 | 處理完要重算衝突才能讓卡片數字一致 | 若只移除卡片不重算，會出現「已處理但仍被提示」 | 每次動作後 `compose()` 重算並重畫；重算成本目前可接受（純記憶體運算） |
| R2 | 跨分頁 sel 競態 | 可能覆蓋別的分頁剛做的選擇 | 寫回前 `syncFromStorage()`；寫回後比對 raw |
| R3 | 衝突物件沒有穩定 id | 復原時要靠索引對應到「同一筆衝突」；重算後索引會變 | 用 `kind + slot + group + sides(tags+source)` 產生指紋，不改後端契約；或日後在 `prompt_core.js` 加唯讀 `id` |
| R4 | 「一鍵處理」會不會變成「自動刪標籤」 | 違反第一階段既定邊界（只提示、不自動刪） | 一鍵＝**使用者逐個確認後**才移除；不做「全部自動清乾淨」的批次按鈕 |
| R5 | LoRA 觸發詞被移除會改變角色外觀 | 使用者預期落差 | 只做「本次不帶入」；文案寫清楚可能改變畫面 |
| R6 | localStorage 寫入失敗（無痕／配額） | 使用者以為改成功 | 一律 fail-closed：寫入失敗就不動記憶體，並回報「沒有改動」 |
| R7 | 同一標籤多筆（不同權重） | 移除哪一筆不明 | 建議全刪並在回報中寫明 |
| R8 | 與「呈現與判準修正」那條線並行 | 兩邊同時改 `app.js:1255-1270` 會互相覆蓋 | 落地前先合併到同一分支；本任務刻意零改正式碼，就是為了不打架 |
| R9 | `compose()` 同時算提示詞與衝突 | 衝突偵測失敗可能影響生成 | 保持 `detectConflicts()` 內部 try/catch 風格；偵測失敗時照常生成（只少提示） |
| R10 | 手動排序模式下的移除 | 順序變化可能讓使用者困惑 | `replaceSelection` 保持順序；回復可完全還原 |
| R11 | 歷史／還原的 sel 相容 | 新增的「移除」若寫壞 `sel`，歷史還原會壞 | 寫回後必須能被 `Tags.snapshot()`／`restore()` 讀回；建議加一條 devtools 回歸測試 |
| R12 | 「查看來源」文案會不會寫太多 | 面板太吵 | 純資訊、預設收合；不做成另一個視窗 |

### 7.1 需要作者拍板的點

1. **硬衝突要不要能一鍵解決**（例如「保留 LoRA 的藍眼、移除我選的紫眼」）？
   本文件的方向是：可以，但必須逐顆確認，不做批次全自動。
2. **LoRA 側的動作要做成「本次不帶入」還是「直接改 LoRA 設定」**？
   本文件建議前者（不改使用者持久設定）。
3. **復原要不要跨重新整理保留**（需要新增 localStorage key，會擴充資料契約）？
   本文件建議不保留。
4. **這條線要不要併入「衝突提示呈現修正」那條線一起做**，避免兩邊同時動 `app.js`。

---

## 8. 若要落地：實作順序與驗收

1. 新增 `conflict_action_core.js`（純邏輯，可單測）＋ `node --check`。
2. `tags.js` 加 `removeTags()`；單元測試：移除一顆後 `sel` 長度、順序、`w` 值、`combos` 不變。
3. `app.js` 把 `showConflictNotice()` 換成卡片渲染；手動驗收：晶片可點、三個動作可按、卡片與底列即時更新。
4. 接上重算與復原；手動驗收：移除→復原→狀態回到原樣。
5. 資料契約回歸：`sel`／`combos`／`adult`／`showEn`／`ui.*` 全部不變（`git diff` + localStorage 快照比對）。
6. 版面回歸：一屏不捲動（`document.documentElement.scrollHeight <= innerHeight`）、hover 不改尺寸。
7. 互動原型（本次交付）可當作 UI 與語意的參考實作，不直接併入產品。

### 8.1 本次原型的驗收結果（實測）

用本機 Chrome（headless、獨立暫存設定檔，未動使用者的瀏覽器設定與資料）實測：

- 開啟即看到 5 張示意衝突卡、10 個標籤晶片、9 顆已選標籤；
- 點晶片 → 出現「保留這個／移除這個／查看來源／關閉」四顆按鈕（LoRA 側多一顆「本次生成不再帶入這個觸發詞」）；
- 「查看來源」→ 顯示來源說明文字；
- 「保留這個」→ 寫入處理紀錄；
- 「移除這個」（purple eyes）→ 已選標籤 9 → 8，衝突 5 → 4，提示詞預覽同步更新；
- LoRA 側「本次不再帶入」→ 該 LoRA 顯示「不自動帶入」，提示詞預覽同步少掉該觸發詞；
- 「復原上一步」→ LoRA 自動觸發詞回到開啟、已選標籤數回到原值；
- Console 錯誤 0；頁面無水平／垂直捲動溢出。

---

## 9. 附錄：現成可用的接點索引（實作時照抄即可）

- 偵測：`prompt_core.js` → `detectConflicts(entries, options)`、`entrySource()`、`sem.slotOf/apparelSlotOf/flagGroups/attributeKindOf/categoryGroupOf`。
- 呈現：`app.js` → `showConflictNotice()`（`app.js:1253`）、`generate()` 內的呼叫點（`app.js:1320`）、`compose()` 結果的 `conflicts`（`app.js:420`、`app.js:4866`）。
- 選取：`tags.js` → `selected()`、`snapshot()`、`restore()`、`addTags()`、`replaceSelection()`、`selectionRaw()`、`restoreSelectionRaw()`、`commit()`、`save()`、底列 `×` 移除路徑（`tags.js:1023`）。
- LoRA：`app.js` → `loraSnapshot()`、`loraTokensFromSnapshot()`、`loraSet()`、`ui.loras` v2 結構、`autoTrigger`／`personalTriggers`／`noTriggerNeeded` 欄位。
