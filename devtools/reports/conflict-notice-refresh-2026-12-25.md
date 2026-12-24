# 生成前衝突提示卡片改版報告（2026-12-25）

> 範圍：把「生成前衝突提示」這張卡改得看得懂、讀得完、且不再誤報。
> 行為不變：**只是提醒，不擋生成、不自動刪標籤、不動任何 localStorage 資料格式**。
> 本次只在工作樹開發，未做任何 Git 寫入（無 stage／commit／push／reset／restore／stash／checkout／clean）。

## 0. 交付位置

| 項目 | 路徑 |
|---|---|
| 工作樹 | `C:/ComfyUI/simple_ui/.worktrees/conflict-notice-refresh` |
| 分支 | `feature/conflict-notice-refresh`（由 `main` @ `63766e3` 建立） |
| 新增呈現層模組 | `conflict_notice.js`（純資料層，掛 `window.ConflictNotice`） |
| 新增測試 | `devtools/conflict_notice_test.mjs`（呈現改版）、`devtools/conflict_action_test.mjs`（一鍵處理） |
| 新增純邏輯模組 | `conflict_action_core.js`（動作判定／指紋／抑制表／復原堆疊）、`conflict_notice.js`（呈現層） |
| 本報告 | `devtools/reports/conflict-notice-refresh-2026-12-25.md` |
| 視覺驗證截圖（mock 資料，`.gitignore` 已排除 `devtools/reports/*.png`，不進版控） | `devtools/reports/conflict-notice-mock-2026-12-25.png`、`devtools/reports/conflict-notice-mock-expanded-2026-12-25.png` |

改動統計（工作樹內 `git diff --stat`）：

```
app.css          |  59 ++++++++++++++++++++++++++
app.js           |  65 ++++++++++++++--------------
index.html       |   4 ++
prompt_core.js   | 127 ++++++++++++++++++++++++++++++++-------------
tag_semantics.js |  21 +++++++-
conflict_notice.js              （新增，約 190 行）
devtools/conflict_notice_test.mjs（新增，11 項測試）
```

---

## 1. 改動前後對照（同一組衝突，mock 資料）

使用的 mock 是作者畫面那一組真實標籤：

- 自己選的標籤：`purple eyes`、`black hair`、`thigh strap`、`jewelry`
- LoRA 觸發詞（Amora.safetensors）：`cleavage`、`black dress`、`flower`、`bare shoulders`、`detached sleeves`、`high heels`、`thigh strap`、`jewelry`、`gloves`、`hair ornament`、`no panties`、`purple rose`、`black gloves`、`long sleeves`、`purple dress`、`choker`、`blue eyes`

舊輸出（`main` 目錄，commit `63766e3` 的 `prompt_core.js` ＋ 舊 toast 模板）＝作者截圖裡的那 8 列：

```
生成前提醒：這次的標籤有 1 處直接打架（只是提醒，不會擋生成）
  <b>直接打架</b>：同時出現兩種眼睛顏色：purple eyes、blue eyes，只能選一個。 （purple eyes、blue eyes）　來源：你選的標籤、LoRA 觸發詞（Amora.safetensors）
  <b>可能重複</b>：有 2 件其他配件同時出現：thigh strap（你選的標籤）、jewelry（你選的標籤），可能不是你想要的。 （thigh strap、jewelry）　來源：你選的標籤
  <b>可能重複</b>：有 2 件整套服裝同時出現：black dress（LoRA 觸發詞（Amora.safetensors））、purple dress（LoRA 觸發詞（Amora.safetensors）），可能不是你想要的。 （black dress、purple dress）　來源：LoRA 觸發詞（Amora.safetensors）
  <b>可能重複</b>：有 3 件髮飾同時出現：flower（LoRA 觸發詞（Amora.safetensors））、hair ornament（LoRA 觸發詞（Amora.safetensors））、purple rose（LoRA 觸發詞（Amora.safetensors）），可能不是你想要的。 （flower、hair ornament、purple rose）　來源：LoRA 觸發詞（Amora.safetensors）
  <b>可能重複</b>：有 2 件袖子同時出現：detached sleeves（LoRA 觸發詞（Amora.safetensors））、long sleeves（LoRA 觸發詞（Amora.safetensors）），可能不是你想要的。 （detached sleeves、long sleeves）　來源：LoRA 觸發詞（Amora.safetensors）
  <b>小提醒</b>：「gloves」跟「black gloves」是同一件手部配件的不同說法，會一起送出。 （gloves、black gloves）　來源：LoRA 觸發詞（Amora.safetensors）
  <b>可能重複</b>：這次融合會同時帶入兩套角色設定：眼睛顏色、配件都重複了，可能不是你想要的。 （purple eyes、blue eyes、thigh strap、jewelry、gloves、hair ornament、black gloves、choker）　來源：你選的標籤、LoRA 觸發詞（Amora.safetensors）
```

新輸出（同一組 mock，工作樹版本）：

```
生成前提醒
1 處直接打架・2 項可能重複・2 則小提醒；只是提醒，不會擋生成，也不會自動刪標籤
收合　✕
有 1 處直接打架
  眼睛顏色
  同一個角色不可能同時有兩種眼睛顏色，只能選一個。
  你選的標籤 → purple eyes
  LoRA 觸發詞（Amora.safetensors） → blue eyes
還有 2 項可能重複，可能不是你想要的            ← 摺疊區塊（點開才展開）
  整套服裝：同一個位置同時出現 2 件整套服裝。
    LoRA 觸發詞（Amora.safetensors） → black dress、purple dress
  袖子：同一個位置同時出現 2 件袖子。
    LoRA 觸發詞（Amora.safetensors） → detached sleeves、long sleeves
小提醒：這些標籤會一起送出，不影響生成          ← 收成一行
  髮飾　LoRA 觸發詞（Amora.safetensors） → flower、hair ornament、purple rose
  手部配件　LoRA 觸發詞（Amora.safetensors） → gloves、black gloves
```

差異摘要：

| | 舊 | 新 |
|---|---|---|
| 列數 | 7 列（作者看到 8 列） | 5 列（硬 1、軟 2、小提醒 2） |
| 標籤清單 | 每列列一次、句中再列一次 | 每個標籤只出現一次（晶片） |
| 來源 | 句中標一次、句尾再列一次 | 每個來源只出現一次（來源群組） |
| 「可能不是你想要的」 | 出現 6 次 | 只在摺疊區塊標題出現 1 次 |
| 呈現方式 | toast（承載不住，會蓋住畫面） | 獨立可摺疊、可關閉的卡片 |
| thigh strap＋jewelry | 誤報為「2 件其他配件」 | 不再提示（不同槽） |
| 角色設定混用那一列 | 說「眼睛顏色、配件都重複了」（配件重複 ≠ 角色設定混用） | 不再出現（眼色已由硬衝突講清楚；配件不算互斥） |

---

## 2. 四項修正的依據與實作

### 2.1 消除重複陳述（標籤一次、來源一次）

- `prompt_core.js`：**`why` 改成結論句**，不再列舉標籤、不再寫來源。
  - 硬衝突：`同一個角色不可能同時有兩種眼睛顏色，只能選一個。`
  - 旗標互斥：`角色人數只能選一個，現在同時出現兩種寫法。`
  - 服裝軟互斥：`同一個位置同時出現 2 件整套服裝。`
  - 角色設定混用：`兩個來源各帶一套角色設定，其中服裝互相衝突，只能選一個。`
- 新增 `conflict_notice.js`（純資料層呈現模組）：
  - 標籤以晶片（`.cn-chip`）呈現，**同一列內每個標籤只出現一次**；
  - 來源以「來源群組」呈現（來源名稱 ＋ 該來源帶來的標籤晶片），**同一個來源在一列只出現一次**；
  - `character_settings_mix` 那一列**不再重列標籤**，只列互相衝突的屬性名稱（晶片）＋一行來源。

### 2.2 分級呈現 ＋ 卡片化

- `hard` 置頂且用紅框醒目（`.cn-row-hard`）；`soft` 摺疊成 `<details>`（標題「還有 N 項可能重複，可能不是你想要的」）；`info` 收成一行（`.cn-info`）。
- 每列使用各自的屬性名稱當標題（眼睛顏色／角色人數／整套服裝／袖子／兩套角色設定），**同一句結論只出現一次**。
- 呈現容器從 `#toasts` 改成獨立面板 `#conflictPanel`（`index.html` 新增節點、`app.css` 新增 `.cn-panel` 樣式）：
  - 固定在畫面右上角，寬 `min(430px, 100vw-28px)`、`max-height: min(58vh, 560px)`，內部可捲動 → **整頁仍不捲動**（實測 `scrollHeight <= innerHeight` 為 true）；
  - 右上角有「收合／展開」與「✕ 關閉」；
  - `app.js::showConflictNotice()` 只負責把 `window.ConflictNotice.buildModel()` 的結果塞進面板，**不 return false、不 throw、不呼叫 confirm/alert**，因此**只提示、不擋生成**的既有行為完整保留。

### 2.3 apparel_slot 誤報修正（thigh strap ≠ jewelry）

根因：`tag_semantics.js` 的 `APPAREL_SLOTS` 把 `earrings / anklet / badge / jewelry / thigh strap` 全部塞在 `misc_accessory`（其他配件）一個槽裡，任何兩個都會被判成同槽。

修法：把這個 catch-all 槽依語意拆細（**未動 `SLOT_DEFS`，未動 `version()`**，Smart Swap fingerprint 不受影響）：

| 新槽 | 標籤 |
|---|---|
| `ear_ornament`（耳飾） | earrings、earring、ear cuff |
| `leg_ornament`（腿部飾物） | thigh strap、thigh ribbon、garter、garter belt、leg ribbon |
| `ankle_ornament`（腳踝飾物） | anklet、ankle bracelet、ankle ribbon |
| `jewelry`（珠寶） | jewelry、jewelries、gemstone、brooch |
| `misc_accessory`（其他配件，保留 id） | badge、keychain |

另外在 `prompt_core.js` 加入「泛稱降級」：同一槽裡若出現泛稱（`jewelry`、`hair ornament`、`accessories` 等），該列從 `soft` 降為 `info`（同一類的不同寫法），避免把「hair ornament＋flower＋purple rose」講成「3 件打架」。

結果（實測）：

- `TagSemantics.apparelSlotOf("thigh strap").slot = "leg_ornament"`、`apparelSlotOf("jewelry").slot = "jewelry"` → **thigh strap 與 jewelry 不再被判成同槽**；
- 舊的 apparel 提醒組合 `[["thigh strap","jewelry"],["black dress","purple dress"],["flower","hair ornament","purple rose"],["detached sleeves","long sleeves"],["gloves","black gloves"]]`
  → 新的 `[["black dress","purple dress"],["flower","hair ornament","purple rose"],["detached sleeves","long sleeves"],["gloves","black gloves"]]`（誤報列消失，泛稱列降級為小提醒）。

**保留的合理同槽提醒**（實測仍在）：

- `detached sleeves` / `long sleeves` → 袖子（soft）
- `lingerie` / `black dress` / `purple dress` → 整套服裝（soft，三件一起列出）
- `gloves` / `black gloves` → 手部配件（info：同一件的不同說法）
- 疊穿（`white shirt`＋`jacket`＋`thighhighs`＋`shoes`）→ **零誤報**

取捨：無法安全判定語意相近時一律不提示（寧可少提示也不誤報）。例如 `jewelry`（泛稱）與 `necklace`（頸部配件）不同槽 → 不提示；`hair ornament` 與 `purple rose` 同槽但因泛稱降級只算小提醒。

### 2.4 character_settings_mix 誤導修正

原本這一列把「配件重複」也算成「兩套角色設定」，但配件可以並存，並不是互斥。

修法（`prompt_core.js`）：

1. 新增 `isExclusivePair(a, b, sem)`：**只有**下列情況算「真的互斥」——互斥 slot（`eye_color`／`hair_color`）、旗標互斥（`flagConflict()`，如髮長階級）、整套服裝同槽（`apparelSlotOf().level === "set"`）；配件、單件服裝、髮型一律不算。
2. 「角色設定混用」這一列**只列真正互斥的屬性組合**（`kinds` 欄位），其餘重複回到各自的軟提醒（`apparel_slot`）。
3. 若互斥屬性**全部**已被硬衝突（`exclusive_slot`／`flag_exclusive`）講清楚，這一列就不再生出（避免同一件事講兩次）；`repeatedKinds` 欄位保留完整清單供日後查核。
4. 這一列**不再重列全部標籤**，只列衝突屬性名稱 ＋ 一行來源。

實測（作者那一組）：舊的 `kinds = [眼睛顏色, 配件]` → 新的 `kinds = []`（該列整列消失，眼色由硬衝突負責）；另測「自己選 `school uniform` ＋ LoRA 帶 `kimono`」→ 只列 `outfit`（整套服裝互相衝突），**配件不在其中**。

---

## 3. 資料契約與行為保證

- 衝突物件的既有欄位（`kind`／`level`／`slot`／`group`／`tags`／`categories`／`sides`／`why`）**全部保留、語意不變**；新增欄位只有：`title`（列標題）、`variant`（`same_garment`／`umbrella`／`multiple`）、`repeatedKinds`（角色設定混用的完整重複清單）。
- 已確認 `history_db.py` 與其他消費端**沒有**讀取衝突物件欄位（`grep conflicts` 只命中 server.py 的同名函式 `_output_dir_conflicts`，與本功能無關）。
- `tag_semantics.js`：**未改 `SLOT_DEFS`、未改 `version()`**（`VERSION` 仍是 `tag-semantics/1`）→ Smart Swap fingerprint 不變、未套用的換角預覽不會失效。改動只在既有的 `APPAREL_SLOTS` 軟互斥表與 `ATTRIBUTE_KIND_DEFS` 的配件槽清單（兩者本來就不在 `SLOT_DEFS` 裡）。
- `ui.*`、`sel`、`combos`、`adult`、`showEn` 的格式**完全未動**；本次沒有讀寫任何 localStorage，也沒有刪除任何標籤或使用者資料。
- **只提示不擋生成**：
  - `app.js` 的 `generate()` 仍是在送出前呼叫 `showConflictNotice(snap.conflicts)`，之後照常送 `/prompt`；
  - `showConflictNotice()` 沒有 `return false`／`throw`／`confirm`／`alert`；
  - 新測試 ⑥ 以靜態契約檢查上述三點（`devtools/conflict_notice_test.mjs`）。
- 未做任何 Git 寫入；未改動 ComfyUI 安裝、模型、執行中的 7860／8188、本機設定或使用者資料。

---

## 4. 驗收

### 4.1 語法檢查（全部通過）

```
node --check app.js                      → OK
node --check prompt_core.js              → OK
node --check tag_semantics.js            → OK
node --check conflict_notice.js          → OK
node --check devtools/conflict_notice_test.mjs → OK
```

### 4.2 新增測試 `devtools/conflict_notice_test.mjs`（11/11 通過）

1. 衝突物件仍帶既有欄位（tags／sides／level／slot／group）
2. thigh strap 與 jewelry 不再被判成同一個槽
3. 同槽的合理提醒仍要抓到（detached sleeves／long sleeves、lingerie／black dress／purple dress、疊穿零誤報）
4. 角色設定混用只列互斥屬性，配件重複不算在內
5. 只有配件重複時，不得產生角色設定混用那一列
6. why 不再重複列標籤與來源
7. 呈現模型分級正確（hard／soft／info、hard 置頂、soft 摺疊、info 一行、可摺疊可關閉）
8. 每個標籤只出現一次、每個來源在每一列只出現一次、「可能不是你想要的」只出現一次
9. 沒有衝突時不產生卡片
10. 只提示不擋生成（app.js 靜態契約）
11. 卡片是獨立面板，不是 toast

### 4.3 既有 devtools 測試（工作樹 vs `main` 基準，逐檔比對）

| 測試 | 工作樹 | `main` 基準 | 說明 |
|---|---|---|---|
| `conflict_detect_test.mjs` | 11/11 通過 | 11/11 通過 | 一致 |
| `category_apply_test.mjs` | 通過 | 通過 | 一致 |
| `category_apply_compat_test.mjs` / `category_apply_ui_test.mjs` | 通過 | 通過 | 一致 |
| `tag_semantics_test.mjs` | 通過 | 通過 | 一致 |
| `tags_selection_api_test.mjs` | 通過 | 通過 | 一致 |
| `prompt_core_test.mjs` / `prompt_integration_contract_test.mjs` | 通過 | 通過 | 一致 |
| `smart_swap_core_test.mjs` / `smart_swap_stale_test.mjs` | 通過 | 通過 | 一致 |
| `phase1_ui_polish_test.mjs`、`history_*_test.mjs`、多數 `lora_*_test.mjs` | 通過 | 通過 | 一致 |
| `lora_download_ui_test.mjs` | 失敗 | 失敗 | **基準線同樣失敗**，與本次改動無關 |
| `phase11_tagname_test.mjs` | 診斷時跑過一次（打到 `main` 的 7860） | 同一情形 | 它測的是 `main` 的程式碼，反映的是改動前的行為；詳見 §5 |

（`smart_swap_stale_test.mjs` 會重寫 `devtools/reports/smart_swap_stale_test.json`；重寫後內容與 HEAD 的 blob hash 完全相同 `b4c2c338…`，未造成實質變更。）

### 4.4 視覺驗證（mock 資料，不含任何使用者畫面）

- 以同一組 mock 衝突資料產生獨立頁面（`conflict_notice.js` ＋ `app.css`），在本機 Chrome 以 `http://127.0.0.1:7899`（臨時靜態伺服器，僅綁 127.0.0.1，驗證後已停止、埠已釋放）開啟量測：
  - 卡片尺寸 430 × 384 px（展開軟提醒後 430 × 479 px），`document.documentElement.scrollHeight <= innerHeight` → **整頁不捲動**；
  - `<details class="cn-details">` 存在（軟提醒預設收合）；晶片 11 個；
  - 截圖：`devtools/reports/conflict-notice-mock-2026-12-25.png`、`devtools/reports/conflict-notice-mock-expanded-2026-12-25.png`（`.gitignore` 已排除 `devtools/reports/*.png`，不會進版控）。

---

## 5. 被略過的項目與原因

| 項目 | 狀態 | 原因 |
|---|---|---|
| 選取標籤當下就提示同義詞（例如已選 gloves 時提示已包含 black gloves） | **略過** | 屬低優先選配；本輪改動集中在生成前卡片。資料層已備好 `variant`／`same_garment` 判斷（`gloves`＋`black gloves` 已判為 info），之後要改成即時提示，只需在 `tags.js` 的選取事件重用同一判斷，不需動本次的卡片程式。 |
| `phase11_tagname_test.mjs` | **診斷時跑過一次，之後不再重跑** | 這支測試需要「使用者的正式 7860 服務＋Chrome＋真實出圖」（測試內 `generate()` 最長等 200 秒，跑一次約 3 分鐘）。它打的是 `127.0.0.1:7860`，也就是 **`main` 目錄的程式碼**（工作樹的改動並未部署到該服務），所以它**無法驗證本次改動**；診斷時跑的那一次觀察到 `T1/T2/T4/T5/T6a/T7/T8/T9/T10` 通過、`T9b` 失敗，而該失敗發生在**未改動的 main 程式碼**上，屬既有現象，與本次改動無關。該測試會把報告寫進 `main` 的 `devtools/phase1_final_review/_phase11_test_report.json`（已還原成 HEAD 的位元組完全相同版本，blob hash `d8f7c065…`）；再重跑只會在作者環境持續產生真實圖片與歷史紀錄，違反本任務的隔離約束，故不再執行。 |
| `playwright` 內建瀏覽器截圖 | **略過** | 環境未安裝 `chrome-for-testing`，而本任務禁止安裝／升級任何相依套件；改以本機 Chrome（browse relay）開啟 mock 頁驗證。 |
| 更細的 fallback 語意分類（例如把 `flower` 與 `purple rose` 視為不同概念） | **部分略過** | 目前以「泛稱降級為小提醒」處理（`hair ornament` 那一列降為 info）。要再細分需要 `TagCategories` 的更細分類資料，屬另一階段；本輪選擇寧可少提示也不誤報。 |

---

## 6. 風險與後續

1. **新檔案 `conflict_notice.js` 需要 `index.html` 載入**：若日後有人改動 `<script>` 順序，必須保留 `conflict_notice.js` 在 `app.js` 之前（`app.js` 只在執行時讀 `window.ConflictNotice`，缺它時 `showConflictNotice()` 會直接略過、不影響生圖）。
2. **`APPAREL_SLOTS` 拆分會改變 `apparelSlotOf()` 的回傳值**：既有呼叫端只有 `prompt_core.js` 的服裝軟互斥偵測與屬性種類索引，兩者都已同步更新；但若有外部工具查 `apparelSlotOf("jewelry")`，會得到新槽 id `jewelry`（舊為 `misc_accessory`）。`VERSION` 未 bump（不影響 slot／alias／互斥判定），Smart Swap fingerprint 不變。
3. **`character_settings_mix` 現在可能整列不出現**（當互斥屬性都已被硬衝突講過）。這是刻意的取捨：寧可少一列，也不要同一件事講兩次；若作者希望「兩套角色設定」這個訊息固定存在，可在後續把「兩來源都帶角色設定」獨立成一列更軟的提示。
4. **卡片位置**：固定在右上角，會暫時蓋住右欄設定的上方；可摺疊、可關閉，且不影響「一屏不捲動」。若作者偏好別的位置（例如底部中央），只改 `.cn-panel` 的定位即可。
5. 本次**未部署**到作者正在執行的 7860 服務；要實際看到新卡片，需作者自行把工作樹的改動合併／部署後重新載入頁面（`?v=N` 強制換檔）。
---

## 7. 一鍵處理（本輪追加，2026-12-25）

設計依據：`devtools/reports/conflict-oneclick-design-2026-12-25.md`（互動稿線）與 `devtools/conflict_oneclick_prototype.html`；
作者的四項決定全部照做：① 硬衝突可一鍵解決但**逐顆確認**、不做批次全自動；② LoRA 側只做「本次生成不再帶入」、**不改 `ui.loras`**；
③ 復原**不跨重新整理**、**不新增 localStorage key**；④ 併入本線一起做（同一分支 `feature/conflict-notice-refresh`）。

### 7.1 新增／修改的檔案

| 檔案 | 動作 | 內容 |
|---|---|---|
| `conflict_action_core.js`（新增） | 純邏輯 | 指紋、每個標籤可做的動作、來源說明文案、移除計畫、LoRA 觸發詞抑制表、記憶體復原堆疊。不碰 DOM／localStorage／網路，可單獨測試 |
| `conflict_notice.js`（改寫） | 呈現層 | 晶片改成可點的按鈕（`data-ci`／`data-si`）、展開動作列、已保留／待處理標記、來源說明區、處理紀錄、復原按鈕 |
| `tags.js` | 小改 | 新增 `Tags.removeTags(tags)`：以 localStorage 的 `sel` 原始內容為基準，只寫 `sel` 這一個 key，保留其他標籤的順序與權重 |
| `app.js` | 改 | 衝突卡互動（事件委派）、四個動作的執行、復原上一步、LoRA 觸發詞抑制（只在組裝時生效）、選取改變後即時重算 |
| `index.html` | 小改 | 載入 `conflict_action_core.js`（在 `conflict_notice.js` 之前） |
| `app.css` | 小改 | 可點晶片、動作鈕、已保留／待處理標記、說明區、處理紀錄的樣式 |
| `devtools/conflict_action_test.mjs`（新增） | 測試 | 14 項：移除語意、fail-closed、動作可用性、純計算、復原、指紋、呈現 |

### 7.2 資料流

```
使用者點晶片（晶片 = 一個 side：標籤 + 來源）
  └─ app.js 事件委派 → ConflictActionCore.sideActions(conflict, side) 決定這一顆能做什麼
       ├─ 保留這個      → 只記住「這顆保留」，對面標成「待處理」（不改任何資料）
       ├─ 查看來源      → 純資訊，顯示來源說明（自選／LoRA 觸發詞／反推標籤…）與怎麼改
       ├─ 移除這個標籤  → 只給 source=sel 的自選標籤
       │     1) Tags.selectionRaw() 取 sel 原始字串（讀不到就中止）
       │     2) Tags.removeTags([tag]) → 以儲存的 sel 為基準去掉那一筆（只寫 sel）
       │        寫入失敗 → fail-closed：不動記憶體，提示「沒有改動」
       │     3) 動作前存 { raw, memSel, after } 進記憶體復原堆疊
       │     4) 重算衝突（compose）→ 重畫卡片與底列
       └─ 本次生成不再帶入這個觸發詞 → 只給 source=lora:<name> 的 LoRA 觸發詞
             1) 記憶體抑制表 CNF.suppress[ lora名 ][ 觸發詞 ] = true（不寫 ui.loras）
             2) 之後的 composeCurrentPrompt() 組裝時用 ConflictActionCore.filterLoras() 把該觸發詞濾掉
             3) 重算衝突 → 重畫卡片（該衝突消失）

「復原上一步」：
  - sel 類 → 先比對目前 sel 是否仍等於動作後的值；不等（其他分頁改過）就拒絕復原，避免蓋掉別人的變更；
            相等才走 Tags.restoreSelectionRaw(動作前 raw, 動作前 memSel)，失敗同樣 fail-closed。
  - LoRA 類 → 把記憶體抑制表復原（不改 ui.loras）。
  - 復原資料只存在記憶體（重新整理頁面即消失），**沒有新增任何 localStorage key**。
```

### 7.3 每個標籤可做的動作（依來源判定）

| 來源 | 可做 | 不可做 |
|---|---|---|
| `sel`（你選的標籤） | 保留這個、**移除這個標籤**、查看來源 | — |
| `lora:<name>`（LoRA 觸發詞） | 保留這個、**本次生成不再帶入這個觸發詞**、查看來源 | 移除（觸發詞不在 `sel` 裡，改它會影響該 LoRA 未來所有生成） |
| `wd14`／`author-*`／`freetext`／`manual`／未標記 | 保留這個、查看來源 | 移除、本次不帶入（不在 `sel` 裡，也不是本機觸發詞） |

### 7.4 動作對應鍵（指紋）

衝突物件沒有穩定 id，重算後索引會變，因此用
`kind ＋ slot ＋ group ＋ sides（每個 side 的 tag@source）` 產生指紋：

- 同一件事在重算前後指紋不變 → 「已保留／待處理」的標記不會跑掉；
- 復原堆疊不依賴索引，只依賴指紋與動作本身。

取捨：不同來源的同一個詞（例如自己選的 `purple eyes` 與 LoRA 的 `purple eyes`）會得到不同指紋，
因此「保留哪一顆」可以分開表達；但同一個 side 的兩次移除動作若內容完全相同，指紋會相同（實務上不影響，因為復原堆疊是堆疊而非集合）。

### 7.5 驗收

**新增測試 `devtools/conflict_action_test.mjs`（14/14 通過）**

1. 移除一顆自選標籤：sel 長度／順序／權重正確，`combos`／`adult`／`showEn`／`ui.*` 全部不動，且只寫 `sel` 一個 key
2. 同一個詞有兩筆時全部移除（同一顆 tag 不留殘影）
3. 移除不在選取裡的標籤：不寫任何 key
4. 寫入失敗（配額／無痕）時回報失敗、記憶體不動、不留半套資料
5. 讀不到 `sel` 時同樣失敗且不動記憶體
6. 自選標籤有「移除」、LoRA 觸發詞只有「本次不帶入」；反推標籤兩者都沒有
7. `planRemove()` 是純計算（輸入不被改動，順序與權重保留）
8. 抑制表只影響這次組裝：原本的 LoRA 物件不被改（不改 `ui.loras` 持久設定）
9. 移除後可完整復原（`sel` 與記憶體都回到原狀）
10. 其他分頁改過選取時拒絕復原（避免蓋掉別人的變更）
11. 指紋：同一件事重算後不變、不同側不同
12. 晶片可點，動作依來源給對（LoRA 側不出現「移除」、自選側不出現「本次不帶入」）
13. 卡片內標籤與來源各只出現一次

**既有測試**：conflict_detect 11/11、conflict_notice 11/11、tags_selection_api 11/11、tag_semantics 23/23、
category_apply 28/28、category_apply_compat 10/10、prompt_core 6/6、prompt_integration_contract 通過、
smart_swap_core 47/47、smart_swap_stale 19/19、phase1_ui_polish 27/27；`node --check` 六個檔全過。

**視覺驗證（mock 資料）**：在本機 Chrome 以臨時靜態伺服器（127.0.0.1:7899，驗證後已停止）開啟 mock 頁量測——
卡片 430 × 479 px、整頁不捲動（水平與垂直皆 true）、hover 前後晶片寬度不變（hover 只換顏色）、
LoRA 側動作列＝「保留這個／本次生成不再帶入這個觸發詞／查看來源」、自選側＝「保留這個／移除這個標籤／查看來源」、
復原鈕可按、來源說明區與處理紀錄正常。截圖：`devtools/reports/conflict-oneclick-mock-lora-2026-12-25.png`、
`conflict-oneclick-mock-sel-2026-12-25.png`（mock 資料，`.gitignore` 已排除 `devtools/reports/*.png`）。

### 7.6 取捨與風險

1. **「本次生成」的實際範圍**：「本次生成不再帶入這個觸發詞」實作為**記憶體抑制**，從點下去之後開始，
   在這次開著頁面期間的後續生成都不再帶入，直到按「復原上一步」或重新整理頁面。
   沒有做到「只影響下一次生成、之後自動失效」，因為那會讓抑制狀態與生成流程耦合、復原語意變模糊；
   取捨是「寧可多影響幾次，也不留下看不見的狀態」。介面文案已寫明範圍（toast 與動作說明都提到）。
2. **卡片會在選取改變時即時跳出**：為了讓使用者在按生成前就能處理衝突，卡片由 `tags:change` 事件觸發重算（150ms 去抖）。
   使用者按 ✕ 關閉後，本輪衝突集不再自動跳出，直到下一次按生成。
3. **LoRA 觸發詞被排除會改變角色外觀**：文案已寫「少了觸發詞，這個 LoRA 的角色可能會走樣」，且動作名稱不叫「移除」。
4. **跨分頁**：`sel` 以儲存內容為基準讀寫（跨分頁安全）；復原前比對值，不一致就拒絕復原。
5. **復原堆疊只存在記憶體**：重新整理頁面就沒有可復原的動作（按鈕會顯示「沒有可復原的動作」）。
6. **未新增 localStorage key**：`ui.*`、`sel`、`combos`、`adult`、`showEn` 的格式與內容都沒有變動。
7. **效能**：每次選取變動都會重組一次提示詞（純記憶體運算，與生成時同樣的成本量級）；若日後覺得重，
   可改成只在開卡片時或生成前重算。
8. **本次同步到主工作目錄**（見 §8），但**未 commit／未 push**（本次任務禁止 Git 寫入）。

---

## 8. 同步回主工作目錄

本輪結束時，把工作樹的改動**複製**回 `C:\ComfyUI\simple_ui`（主工作目錄），讓作者直接看到：

- 複製的檔案：`app.js`、`app.css`、`index.html`、`prompt_core.js`、`tag_semantics.js`、`tags.js`、
  `conflict_notice.js`、`conflict_action_core.js`、`devtools/conflict_notice_test.mjs`、`devtools/conflict_action_test.mjs`、
  `devtools/reports/conflict-notice-refresh-2026-12-25.md`。
- **排除**：測試產生的雜訊變更（`devtools/reports/smart_swap_stale_test.json` 內容與 HEAD 相同，只是 mtime 變動）。
- 未動主目錄既有的未追蹤檔（`devtools/conflict_oneclick_prototype.html`、`devtools/reports/conflict-oneclick-design-2026-12-25.md`）與其他工作樹。
- 未做任何 Git 寫入；主目錄仍停在 `main` @ `63766e3`，工作樹停在 `feature/conflict-notice-refresh`。

---

## 9. 「生成前提醒」卡片一直自己縮起來（2026-12-25 追加修正）

> 作者回報：「生成前提醒 的卡片 有一直縮起來的bug 你實測操作可以發現」。
> 本節記錄實測到的現象、真實根因、修法與驗證方式。
> 本次**未做任何 Git 寫入**，也**沒有動任何資料格式契約**（`sel`／`combos`／`adult`／`showEn`／`ui.*`／`SLOT_DEFS`／`version()`）。

### 9.1 重現方式（隔離環境，不碰作者的真實 profile）

作者的 Chrome 沒有 MiniMax Code 擴充功能、內建 playwright 也缺 chromium 執行檔，因此改用
**本機既有 Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）＋ 無頭模式 ＋ 獨立 `--user-data-dir`**，
用 CDP（`.codegraph` 之外的 `devtools/cdp_lib.mjs` 同款做法）操作：

1. 無頭 Chrome 開 `http://127.0.0.1:7860/?v=37`（獨立 profile，不碰作者的真實 profile 與 localStorage）；
2. 在該 profile 的 localStorage 寫入 `sel=[{"t":"purple eyes","w":1},{"t":"blue eyes","w":1}]`（眼色硬衝突）後重整；
3. 按「收合」，接著觸發一次重算（`tags:change` → 150ms 去抖 → `renderConflictPanel()`），觀察卡片。

重現工具：`devtools/conflict_collapse_ui_test.mjs`（本節的驗收測試，本身就是可重複執行的重現腳本）。

### 9.2 實測到的現象（三種，全部是「重畫即失憶」）

| # | 操作 | 實測結果（修正前） |
|---|---|---|
| ① | 按「收合」 | 面板 430×94、body `display:none`、按鈕文字變「展開」——**正確** |
| ② | 任一次重算（`tags:change` 150ms 後、或點晶片、或執行動作） | `panel.classList.remove("cn-collapsed")` 把收合狀態**強制翻回展開**：面板 430×94 → 430×367、按鈕文字跳回「收合」、按鈕的 `aria-expanded` 也失效 |
| ③ | 展開 soft 摺疊區塊（`<details class="cn-details">`）後再重算 | `panel.innerHTML = …` 把整張卡換掉，`<details>` 被重建 → `open` 屬性回到未展開 → **使用者展開的「還有 N 項可能重複」自己縮回去**（這正是作者說的「一直縮起來」） |
| ④ | 內容沒變的重算 | 每次都整張卡換掉 DOM → 捲動位置回到 0、內容高度變化時看起來像卡片在縮放／閃爍 |

實測數據（無頭 Chrome，隔離 profile，sel＝purple eyes＋blue eyes）：收合 78px → 重算後 210px（自行彈開）；
soft 區塊 `open:true` → 重算後 `open:false`（自行縮回）。

### 9.3 真正的根因

**不是 CSS 動畫、也不是 `.cn-panel` 的 `max-height` 裁切。** 根因是這張卡「重畫＝整張卡重建」，
而**摺疊狀態只存在 DOM 上、沒有任何狀態變數撐著**：

- `app.js` 的 `renderConflictPanel()` 每次重畫都做 `panel.classList.remove("cn-collapsed")`（強制展開）
  與 `panel.innerHTML = CN.renderHTML(model)`（把 `<details>`、按鈕文字一併重建）；
- `bindConflictPanel()` 的切換鈕只做 `panel.classList.toggle("cn-collapsed")` 並改按鈕文字——**狀態沒有存到任何地方**，
  所以下一次重畫就失憶；
- `scheduleConflictRefresh()` 在 `tags:change` 後 150ms 就重畫一次，於是「每次選取一變，卡片就把使用者的摺疊狀態洗掉」，
  看起來就像卡片自己在收／放（作者的操作節奏＝點標籤→卡片縮放，症狀＝「一直縮起來」）。

補充：按鈕文字原本有「收起／收合／展開」三種說法不一致（程式碼寫「收合」，切換後寫「展開」），也是同一個
「狀態沒有單一來源」的徵兆。

### 9.4 修法（摺疊狀態改由狀態變數單一來源）

| 檔案 | 改動 |
|---|---|
| `app.js` | ① `CNF` 新增 `collapsed`（整張卡收合）與 `softOpen`（soft 區塊展開）；② `renderConflictPanel()` 改為 `panel.classList.toggle("cn-collapsed", !!CNF.collapsed)`，**不再 remove**；收合狀態與 soft 展開狀態一起傳給呈現層；③ 新增 `cnLastHtml` 快取：**內容沒變就不重畫 DOM**（避免捲動位置歸零與無謂的高度跳動），重畫時保留 `.cn-body` 的捲動位置；④ 切換鈕改為更新 `CNF.collapsed` 再套 class／文字；⑤ 新增 `toggle` 事件（capture 階段）監聽 `<details>`，把展開狀態記到 `CNF.softOpen`；狀態沒變時不重畫（重畫後重建的 `<details>` 也會再發一次 toggle，不能因此反覆重畫）；⑥ 動作列改用**穩定指紋**（`sideKey` 不含索引）找回，重算後順序變了也不會跳列；⑦ 關閉（✕）時把摺疊狀態歸零 |
| `conflict_notice.js` | 呈現層接受 `collapsed`／`softOpen`：收合時按鈕文字是「展開」、`aria-expanded="false"`；soft 區塊依 `softOpen` 決定是否帶 `open` 屬性；同一狀態重畫出來的 HTML 完全相同 |
| `conflict_action_core.js` | `sideKey()` 不再把衝突索引 `ci` 算進去（指紋＋側序號），讓「已保留／動作列」在重算後仍指向同一件事 |

設計不變的部分：只提示不擋生成、不自動批次刪標籤、`sel` 形狀與 `ui.*` 契約不動、復原仍只存記憶體。

### 9.5 其他「重畫即失憶」的介面狀態（同一張卡逐項檢查）

| 狀態 | 修正前 | 現在 | 處置 |
|---|---|---|---|
| 整張卡收合／展開 | ❌ 每次重畫被強制展開 | ✅ 由 `CNF.collapsed` 撐住 | 已修 |
| soft 摺疊區塊（`<details>`）展開 | ❌ 每次重畫縮回 | ✅ 由 `CNF.softOpen` 撐住 | 已修 |
| 動作列展開（點晶片） | ⚠️ 記在記憶體但用**索引**，重算後順序變了會跳列 | ✅ 改用穩定指紋 | 已修 |
| 處理紀錄（`CNF.log`） | ✅ 記憶體，重畫後仍在 | ✅ 不變 | 不需處理 |
| 來源說明（`CNF.note`） | ✅ 記憶體，重畫後仍在 | ✅ 不變 | 不需處理 |
| 復原堆疊 | ✅ 記憶體堆疊，重畫後仍在 | ✅ 不變 | 不需處理 |
| 面板捲動位置 | ❌ 每次重畫回到頂端 | ✅ 重畫時保留捲動位置 | 已修 |

### 9.6 驗證方式（測試名稱 ＋ 實測紀錄）

**新增 `devtools/conflict_collapse_test.mjs`（純邏輯，7/7 通過）**

1. 收合狀態進到模型：`collapsed=true` 時按鈕是「展開」、`aria-expanded="false"`
2. 展開狀態：按鈕是「收合」、`aria-expanded="true"`
3. 同一狀態重畫多次：HTML 完全相同（收合狀態不會翻轉）
4. soft 摺疊區塊的展開狀態也要跟著重畫保留
5. `sideKey` 不含索引：衝突順序改變後仍指得到同一側
6. app.js 靜態契約：`renderConflictPanel()` 不得 `classList.remove("cn-collapsed")`、必須 `toggle`
7. app.js 靜態契約：切換鈕與 soft 區塊的狀態都要存起來、內容沒變時不得反覆重畫

**新增 `devtools/conflict_collapse_ui_test.mjs`（無頭 Chrome 實機，10/10 通過；隔離 profile，沒有 Chrome 或沒有 7860 時會 SKIP）**

| 測試名稱 | 驗的是什麼 | 實測結果 |
|---|---|---|
| ① 卡片有衝突、有收合鈕 | 基本呈現 | rows>0、初始按鈕「收合」、soft 預設收合 |
| ② 按收合後：body 隱藏、按鈕變「展開」、標題列按鈕仍可見 | 收合生效且復原／收合／✕ 仍可見 | bodyH=0、按鈕「展開」、三顆標題列按鈕皆 visible |
| ③ 收合狀態下按復原鈕（沒有可復原動作）：不動、也不展開卡片 | 收合狀態下的按鈕仍可操作 | undo `disabled=true`、高度不變、仍收合 |
| ④ 收合狀態下重算（150ms 去抖那條路徑）：卡片不得自己展開 | **本次主要 bug** | 重算兩次後仍 `cn-collapsed`、bodyH=0、按鈕仍「展開」、高度不變 |
| ⑤ 點晶片開動作列 → 再收合 → 執行「保留／查看來源」的重畫：仍維持收合 | 動作觸發的重畫也不得翻掉收合 | keep／source／再重算後仍收合、高度不變 |
| ⑥ 展開回來：動作列仍對應同一列（不得跳列） | 動作列狀態 | `actRowTitle` 仍是「眼睛顏色」、數量不變 |
| ⑦ soft 摺疊區塊展開後，重算不得自己縮回去 | **作者說的「一直縮起來」** | `softOpen` 重算前後都是 `true`、高度不跳動 |
| ⑧ 內容沒變的重算不再換掉 DOM（不閃爍） | `cnLastHtml` 快取 | 一次重算的 `childList` 變動數 = **0** |
| ⑨ 一鍵處理仍可用：移除自選標籤 → 復原 | 一鍵處理沒被改壞 | 移除後 sel 3 筆、復原鈕不再 disabled、復原後回到 4 筆 |
| ⑩ 收合後再重算：收合狀態穩定 | 收尾確認 | 仍收合、bodyH=0、按鈕「展開」 |

**既有測試（主目錄重跑，全部通過）**：`conflict_action_test` 14/14、`conflict_notice_test` 11/11、
`conflict_detect_test` 11/11、`category_apply_test` 28/28、`tag_semantics_test` 23/23、
`tags_selection_api_test` 11/11、`prompt_core_test`、`tag_taxonomy_test`、`smart_swap_core_test`、
`phase11_tagname_test`、`lora_migration_test`、`lora_core_test` 全部通過；
`node --check` 對 `app.js`／`conflict_notice.js`／`conflict_action_core.js` 全部通過。
`lora_download_ui_test.mjs` 仍失敗（Civitai 下載流程的 `cvSaveDownloadedAuthor` 靜態契約）——**與本次改動無關**
（本次 diff 完全沒碰 `authorSuggestions`／`autoTrigger` 與那段程式），屬既有基準線失敗。

### 9.7 作者驗收指引

- 目前 7860 供應的就是**修正後的版本**（靜態檔 `.js` 在 `server.py` 是 `Cache-Control: no-store`，重整就會換新版）。
- 請在 <http://127.0.0.1:7860/?v=37> 重新載入後操作：按「收合」→ 隨便點幾個標籤 → 卡片應**維持收起**；
  按「展開」→ 點開 soft 摺疊區塊 → 再點標籤，soft 區塊應**維持展開**、面板高度不跳動。
- 沒有可復原的動作時，復原鈕會是**灰色 disabled**，滑過有提示「沒有可復原的動作」；因為它是 disabled，
  按下去本來就不會有任何回饋（有可復原動作時按下會跳 toast「已復原：…」）。這句文案偏囉嗦但功能正確，
  本次**未改文案**（避免動到作者已看過的介面），若要縮短可再另行決定。

### 9.8 本次新增檔案

- `devtools/conflict_collapse_test.mjs`（純邏輯測試，7 項）
- `devtools/conflict_collapse_ui_test.mjs`（無頭 Chrome 實機測試，10 項；隔離 profile）


