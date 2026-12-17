# Smart Character Swap — 第二輪真實瀏覽器實機驗收報告（Live 2）

- 日期：2026-12-04（Asia/Taipei）
- 任務：以真實 Chrome（browse MCP，`chrome-this-computer`）完成上一輪被 ComfyUI 關閉阻塞的 C～G 項目。
- 授權：唯讀檢查、真實瀏覽器操作、Modal 內暫存測試文字與選項、新增本報告與截圖。
  **禁止項目皆未執行**：未生圖、未點擊最終「確認套用」、未寫入 Prompt／Negative／LoRA 設定／localStorage／歷史 DB、未修改或刪除模型與圖片、未停止或重啟服務、未修改任何程式碼或既有報告、未做任何 Git 寫入（stage／commit／push／reset／restore／stash／checkout／clean）。

---

## 1. 任務目標、範圍與授權

上一輪（`smart-character-swap-browser-acceptance.md`）因 ComfyUI 關閉，`/api/loras` 回 503，導致選 LoRA → 身份確認 → 預覽 → 逐項勾選 → 補充描述來源 → stale 防護 → 套用前檢查等主流程全部 BLOCKED。本輪在 ComfyUI 與 Simple UI 皆由正式控制台啟動的狀態下重跑，範圍為 **A～G 全項實機驗收**，且**只驗收到套用前**。

本輪定位為「實機驗收」，非功能開發。除記錄缺陷外未修改任何程式碼。

## 2. 開始時 Repo／Branch／HEAD／Remote／Git 狀態

| 項目 | 結果 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui`（本專案唯一 repo；上游 ComfyUI 未碰） |
| Branch | `main` |
| HEAD | `17ab0d04a41c98cf58400dafa88c6ad852350798`（與前輪一致） |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` (fetch/push) |
| `git status --short --branch` | `## main...origin/main [ahead 4]` |
| `git rev-list --left-right --count HEAD...origin/main` | `4  0`（本輪全程未變） |
| 既有 tracked 修改 | `app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`（**本輪之前既有**，非本輪造成） |
| 既有未追蹤 | 大量 `devtools/` 測試與報告、`smart_swap_core.js`、`代辦項目.md` 等，全部保留 |

> 起始 `git status` 已存在未追蹤的 `devtools/reports/screenshots/`（本輪前即有截圖資料夾）；本輪只在其中新增 `smart-character-swap-live2/` 子資料夾，未碰其他內容。

## 3. 服務 PID、連接埠與控制台狀態

| 項目 | 開工時 | 結束時 |
|---|---|---|
| ComfyUI 8188 | LISTEN，PID **13516** | LISTEN，PID **13516**（未變） |
| Simple UI 7860 | LISTEN，PID **2444** | LISTEN，PID **2444**（未變） |
| `ui_control.ps1 -Action status` | `{"Comfy":true,"UI":true,"ServerCount":1,"ComfyCount":1,"ForeignText":""}` | 同左，未變 |
| 頁面狀態列 | `ComfyUI 已連線` | `ComfyUI 已連線` |

未啟動、未停止、未重啟任何服務；未觸發任何生成工作。

## 4. CodeGraph 狀態及必讀文件結果

- `codegraph status`（開工時）：70 files／2,609 nodes／10,790 edges，**Pending Changes: Added 1 files、Modified 3 files（索引落後）**。
  依本輪唯讀授權**未執行 `codegraph sync`**，改以 `grep`／`read` 直接讀原始碼；結束時 pending 數量與開工時相同（1 added／3 modified），索引未被本輪改動。
- `devtools/LESSONS.md`：**不存在**，依指示未建立。
- 必讀（皆已讀取）：
  - `C:\ComfyUI\AGENTS.md`、`simple_ui/AGENTS.md`
  - `devtools/reports/smart-character-swap-browser-acceptance.md`（上一輪，**未覆蓋**）
  - `devtools/reports/smart-character-swap-ui-prototype.md`
  - `devtools/reports/smart-character-swap-ui-safety-fix.md`
  - `app.js` 的 `SMART_SWAP_UI_START/END` 區段（3259–3571）、`smart_swap_core.js` 全檔、`cpSourceKind`／`cpHasExtra`／`cpSourceSel`、`swRender`／`swReadForm`／`swOnChange`／`swOnInput`／`swApply`／`swFingerprint`、`refreshLoraList`／`openLoraModal`、`openDialog`／`closeDialog`

## 5. 使用的真實瀏覽器與驗收方式

- 工具：`browse` MCP（`mcp__browse__status` / `mcp__browse__execute` / `mcp__browse__tabs`）。**未**使用 OpenCode 內建 `browser` 工具。
- `browse status`：`connected: true`，`pairingState: connected`，瀏覽器 `chrome-this-computer`（version 0.1.5）已連線，`tabs: 0`，**無使用者借出分頁**，全程未動使用者分頁。
- 本輪自行開啟分頁 `http://127.0.0.1:7860/?v=live2`（tab id 539271152），驗收完畢以 `tabs close` 關閉（`closed: [539271152]`）。
- 視窗尺寸 1685×825；`document.documentElement.scrollHeight = 825 = innerHeight`（首頁不捲動）。
- 操作方式：真實 DOM 互動（`selectOption`、真實滑鼠點擊、逐字輸入）、DOM 讀取、`fetch` 唯讀查詢、`pageConsole`／`network` 擷取、`page.screenshot`。
- 截圖先寫入 relay 允許的暫存根，再複製到本專案資料夾（relay 檔案根限制，`screenshot path is outside the file roots` 錯誤已記錄，改以複製落地）。
- **隔離世界限制**：`browse.eval` 與 `page.evaluate` 皆在隔離世界，讀不到頁面 `window.SmartSwapCore`／`window.S`／`window.Tags`（實測 `typeof` 皆 `undefined`）。因此本輪所有判定改以 **DOM 呈現內容** 與 **後端 API 唯讀回應** 為證據，不以 JS 全域值為證據。

## 6. A～G 驗收結果

### A. 入口與 Modal — **PASS**

| 項 | 結果 | 證據 |
|---|---|---|
| A1 真實 Chrome 開 7860 並載入 | PASS | `/?v=live2` 載入完成，`title=簡易生圖`，`readyState=complete`，script 順序 `dict → prompt_core → tags → tag_categories → lora_migration → smart_swap_core → app.js` |
| A2 燈箱「智慧換角」入口 | PASS | 由歷史庫卡片開啟燈箱（`ui_2a912125…`，燈箱計數 `2 / 30`），`#lbSwap` 存在、`disabled=false`、文字「智慧換角」、title「只換角色特徵；服裝、動作、背景與補充描述預設保留，確認後才寫入。」 |
| A3 推定來源有明確區隔 | PASS | 推定來源 `ui_9894797f…_00002_` 的燈箱按鈕文字為「智慧換角（推定）」，title 為「標籤是從圖片重新推測的，不是原始 Prompt；只提供預覽，需你逐項確認。」 |
| A4 Modal 開啟 | PASS | 點擊後 `#modalTitle=智慧換角`；original 來源顯示「來源：這張歷史圖片的原始 Prompt。」；推定來源顯示「來源：依圖片重新推測（WD14），不是原始 Prompt。」＋黃色警示「推定資料：標籤是從圖片重新推測的，不能當成原始 Prompt；只提供預覽，不會自動套用。」 |
| A5 Console 無新增 JS 例外 | PASS | 整場（重載後至收尾）`pageConsole.read()` 回傳 **0 筆**紀錄，無任何例外或警告 |
| A6 unavailable 來源的入口 disabled 狀態 | **NOT APPLICABLE** | 本機歷史 208 筆（32 original／176 reconstructed／0 unavailable）沒有此類資料，不偽造 |

### B. LoRA 清單 — **PASS（含 1 項 P2 使用流程發現）**

| 項 | 結果 | 證據 |
|---|---|---|
| B1 `/api/loras` 正常回應 | PASS | 瀏覽器內 `fetch('/api/loras')` → **200**，body `{"ok":true,"comfy":true,"count":2,"loras":[…]}` |
| B2 UI 能取得已安裝 LoRA 清單 | PASS（需先開 LoRA 面板） | 清單為 `Amora.safetensors`（display `Amora`）與 `Star Savior - Serpang (Morpholi).safetensors`；智慧換角的下拉選單實測列出「請選擇…／Amora／Star Savior - Serpang (Morpholi)」 |
| B3 能選擇實際安裝的 Amora | PASS | 以真實下拉選單選擇 `Amora.safetensors`；「角色 LoRA」面板實測顯示「Amora 根目錄 · 觸發詞 10 已加入」與「Star Savior - Serpang (Morpholi) 根目錄 · 觸發詞 0」，footMeta「已加入 1 個 · 本機 2 個可用」 |
| B4 首次進入智慧換角時清單為空 | **P2 發現（FAIL 體驗）** | 第一次開啟智慧換角 Modal，畫面是「**目前沒有本機 LoRA 可選，請先到「角色 LoRA」加入。**」，下拉選單不存在。原因：`S.loraList` 只在 `refreshLoraList()` 後才填入，而 `refreshLoraList()` 僅由 `openLoraModal()`（開「角色 LoRA」面板）或生成前的 `verifySelectedLoras()` 觸發，**頁面載入不會預載**。使用者必須先開一次 LoRA 面板才能選換角目標。 |

> 本輪未偽造任何 LoRA 清單，也未新增／修改／啟用任何 LoRA（`ui.loras` hash 全程不變）。

### C. 身份確認與 LoRA 切換安全 — **PASS（含 1 項觀察）**

| 項 | 結果 | 證據 |
|---|---|---|
| C1 身份欄位與確認預設狀態 | PASS | 「角色名稱」placeholder「例如：Amora」、「其他你確認的外觀特徵」placeholder「例如：blonde hair, purple eyes」；兩個核取方塊（`我確認以上是目標角色的身份`、`我確認這張圖只有一位主要角色`）**預設皆未勾**；`產生預覽` disabled、`確認套用` disabled |
| C2 必須由使用者明確確認才可產生計畫 | PASS | 未勾任一確認時 `產生預覽` 為 disabled；勾選「只有一位主要角色」以外的項目也不會開啟按鈕（實測：角色名稱為空時按鈕仍 disabled） |
| C3 產生可套用計畫的前置 | PASS | 勾選兩項確認 + 填角色名稱 + 選 LoRA 後 `產生預覽` 才 enabled；計畫產生後 `確認套用` 才 enabled |
| C4 切換 LoRA B 清空舊身份／特徵／確認／覆寫／計畫 | PASS | 由 `Amora.safetensors` 切到 `Star Savior - Serpang (Morpholi).safetensors` 實測：角色名稱 `""`、特徵 `""`、`我確認以上是目標角色的身份` → unchecked、計畫區塊消失（plan item 數 0）、`產生預覽` disabled、`確認套用` disabled |
| C5 未重新確認前不得產生可套用計畫 | PASS | 切換後即使直接觸發計畫路徑，按鈕仍 disabled、`確認套用` disabled（無 plan 存在） |
| C6 「只有一位主要角色」在切換 LoRA 後未重置 | **觀察（P3）** | `SW.countConfirmed` 不在切換重置範圍內，切換後該核取方塊仍為勾選。此為「來源圖片」性質（來源未變），設計上合理，且 `產生預覽` 仍 disabled，不會因此產生可套用計畫；僅記錄不判 FAIL |
| C7 身份特徵不會被靜默沿用 | **FAIL（見 D 的 P1）** | 「其他你確認的外觀特徵」是自由文字欄，只要 Modal 重新渲染就會被清空（詳見 D） |

### D. 替換預覽 — **PARTIAL（分組與白話說明 PASS；逐項勾選 FAIL）**

來源 `ui_57d4a8ec-c45f-4c14-a92f-06c1aa50ca02_00001_.png`（original，44 個 Positive 標籤，`extra_present=1`），目標 LoRA `Amora`，角色名稱 `Amora`，特徵 `blonde hair, purple eyes`：

| 項 | 結果 | 證據 |
|---|---|---|
| D1 五種分組與白話說明 | PASS | 摘要「1 項替換、2 項新增、0 項待確認、42 項保留、1 項無法辨識。」；分組標題「會替換（1）／會新增（2）／需要你確認／無法辨識（原樣保留）（1）／保留，不改（42）」，每項都有白話理由，例如「black hair → blonde hair｜與你確認的目標特徵明確互斥（hair_color），可替換。」「Amora｜你確認的目標角色啟動詞，加入提示詞。」「pussy/vaginal → pussy/vaginal｜無法辨識的來源詞，原樣保留，不拆解也不刪除。」「shirt → shirt｜預設保留來源的服裝，換角色不覆蓋。」 |
| D2 未知標籤保留 | PASS | 「pussy/vaginal」列於「無法辨識（原樣保留）」且仍存在於「套用後 Positive」 |
| D3 未配對標籤不會被刪除 | PASS | 「套用後 Positive」仍含全部 42 個保留標籤（含 `solo / 1girl / short hair / shirt / necktie / on back / lying / indoors / semi-realistic anime …`） |
| D4 不會清空整個 character 類別 | PASS | `1girl`、`short hair`、`solo` 等 character 類標籤全數保留，只換掉明確互斥的 `black hair` |
| D5 Negative 顯示不會被修改 | PASS | Modal 固定顯示「Negative Prompt 完全不處理，逐字不變。」；`#neg` 實測前後逐字相同（開頭 `low quality, worst quality, bad anatomy, bad hands, deformed hands, mutated hand…`，長度 238） |
| D6 多角色／角色數不確定時必須停止 | PASS | 取消「我確認這張圖只有一位主要角色」→ `產生預覽` disabled、`確認套用` disabled、畫面無任何計畫項目；不猜測 |
| D7 「需要你確認」分組 | PASS（推定來源） | 推定來源 `ui_9894797f…_00002_` 產生「3 項待確認」（`hetero → Amora`、`blonde hair`、`purple eyes`），摘要附「**本次不自動套用，需人工確認。**」 |
| D8 逐項勾選與取消能正確更新預覽 | **FAIL（P1）** | 見下方「P1 缺陷」 |

**P1 缺陷（實測證據鏈）**

1. 症狀：在「其他你確認的外觀特徵」輸入 `blonde hair, purple eyes`，以**真實滑鼠**點擊「產生預覽」→ 欄位文字消失，計畫變成「**0 項替換**」，`black hair` 留在原樣、`purple eyes` 完全沒被加入。
2. 觸發條件：`swRender()` 重建 Modal 時，「其他你確認的外觀特徵」input **沒有回填 value**；而 `swReadForm()` 每次都從 DOM 重算 `SW.anchor.traits`。任何一次重新渲染都會清空這些特徵。
3. 重新渲染的觸發點包含**該欄位自己失焦**（`change` → `swOnChange` → `swRender`）——實測：輸入完特徵後點到別處，欄位當場變空；`traits` 欄位由「blonde hair, purple eyes」變成「」（`swReadForm` 狀態同步被清空）。
4. 連帶後果（最嚴重）：任一逐項勾選都會呼叫 `swReadForm()` + `swPlan()` 重算，於是
   - 取消「purple eyes」→ 「會替換（1）」整組消失、`black hair` 退回保留（`0 項替換`），`保留` 由 42 變 43；使用者取消一個項目，**另一項已確認的替換被無聲撤销**。
   - 再把「purple eyes」勾回來 → **無法復原**：該項目已不存在於計畫中（`SW.anchor.traits` 已被清空），介面上也沒有可勾選的復原點。
   - 切換 `#pos` 來源（current ↔ history）同樣觸發重算，同樣丟失特徵。
5. 影響層級：**P1**。這是此功能的核心價值（「換角色特徵」）的主要輸入路徑；使用者照正常滑鼠流程操作時，輸入的特徵不會進入計畫，且逐項勾選會靜默改動其他項目。

**P2 發現（推定來源）**：推定來源下「需要你確認」的項目被渲染為**唯讀**（`input[data-sw="item"]` 數量 = 0，理由文字寫「需你確認」），但燈箱入口的說明是「只提供預覽，需你逐項確認」——入口承諾的「逐項確認」在推定模式下無法執行，整個流程只能停在預覽（`確認套用` disabled）。

### E. `#pos` 雙來源 — **PASS**

| 項 | 結果 | 證據 |
|---|---|---|
| E1 預設使用目前正在編輯的 `#pos` | PASS | `目前的補充描述（預設）` radio 預設 checked；`最後會寫入的補充描述` = 目前 `#pos` 實際內容 |
| E2 可切換為歷史圖片的 `extra` | PASS | 勾選 `歷史圖片的補充描述` 後，`最後會寫入的補充描述` 變成 `pillow, looking to the side, dress shirt, cleft of venus, averting eyes`（該筆歷史的 `extra` 原文）；切回 `current` 又變回 `（空的）` |
| E3 畫面顯示兩份實際文字 | PASS | 兩個 `pre.sw-preview` 同時顯示：「（空的）」與「pillow, looking to the side, dress shirt, cleft of venus, averting eyes」 |
| E4 切換來源後預覽與套用視圖同步更新 | PASS | 切換後「套用後 Positive」與「最後會寫入的補充描述」同步重算（Positive 本身不變，因 `extra` 不影響標籤） |
| E5 歷史 `extra` 缺失時選項停用／明確標示 | PASS | 對 `ui_29268c29…_00001_`（`extra_present=1` 但 `extra` 為空字串，`cpHasExtra()` 判定不可用）：`歷史圖片的補充描述` radio **disabled=true**，預覽顯示「（這筆紀錄沒有可用的補充描述）」 |
| E6 不得將缺失值當空字串覆蓋目前內容 | PASS | 同一筆紀錄下，`最後會寫入的補充描述` 仍等於目前 `#pos` 的實際內容（探針文字 `acceptance-probe temp text`），**沒有**被空字串覆蓋；`posSource` 維持 `current` |

> 探針說明：為驗證 E6 需要一個非空的目前 `#pos`，而使用者的 `#pos` 原本是空的、`ui.extra` key 原本不存在。探針以**程式化設定 `.value`（不觸發 `input` 事件）** 方式放入，故 `localStorage["ui.extra"]` 全程仍為 `null`（實測確認）；驗收結束前已把 `#pos` 還原為空字串。代價是 E 的「切換來源」本身會觸發重算、因而丟失特徵（見 D 的 P1）。

### F. Fingerprint／Stale 防護 — **PARTIAL**

| 項 | 結果 | 證據 |
|---|---|---|
| F1 改變 LoRA 使舊計畫失效 | PASS | 切換目標 LoRA 後計畫區塊消失、plan item 0、`確認套用` disabled |
| F2 stale 狀態下不得確認套用 | PASS | 觸發 stale 後畫面出現黃色警示「資料在預覽期間改變了，請按「產生預覽」重新看一次。」，且 `確認套用` 變為 **disabled**；重新按「產生預覽」後警示消失、按鈕恢復 enabled |
| F3 stale 的觸發路徑 | PASS（以合成事件代替真實改動） | App 的 stale 監聽是 `window` 的 `tags:change` 事件與 `#pos` 的 `input` 事件；兩者都會寫入正式資料（`sel`／`ui.learnedTags`／`ui.extra`），本輪授權禁止寫入，故以 `window.dispatchEvent(new Event('tags:change'))` 觸發**同一個監聽**，未改動任何資料（localStorage 聚合 hash 全程不變）。真實「勾選標籤」路徑未在正式資料上執行 |
| F4 改變來源使舊計畫失效 | PASS | 換一筆歷史圖片（`ui_29268c29…` → `ui_9894797f…`）重新開啟，舊計畫不保留，新計畫需重新確認 |
| F5 歷史 `extra` 內容改變會使舊計畫失效 | **BLOCKED** | 需改寫歷史 DB（禁止）。程式層面 `swFingerprint()` 確實把 `historyExtra`／`historyExtraAvailable` 納入指紋（`app.js:3343-3360`），且上一輪 `ui-safety-fix` 報告的 vm 測試 16 有覆蓋；本輪未在瀏覽器實測，不冒充 PASS |
| F6 歷史 `extra` 可用狀態改變會使舊計畫失效 | **BLOCKED** | 同上，需改寫歷史 DB |

### G. 套用前安全檢查 — **PASS**

| 項 | 結果 | 證據 |
|---|---|---|
| G1 確認套用按鈕的啟用／停用條件 | PASS | 實測三種停用狀態：① 無計畫 → disabled；② `autoApplicable=false`（推定來源）→ disabled；③ stale → disabled；僅在「有可套用計畫且非 stale 且來源安全」時 enabled |
| G2 目標 LoRA／來源／fingerprint 驗證 | PASS（程式層面＋按鈕層面） | `swApply()` 內含 `plan.autoApplicable`、`SW.stale`、`swFingerprint() !== SW.fingerprint`、`buildApplyView().applyable`、目標 LoRA 是否仍存在、`S.loraMigrationBlocked` 等多道閘門；瀏覽器層面觀察到按鈕狀態與警示一致。**未實際點擊** |
| G3 取消／關閉 Modal 不產生正式寫入 | PASS | 按「取消」後：`#modal.hidden=true`、`#lightbox.hidden=true`、`display:none`、`app.inert=false`、無殘留 toast；`localStorage` 聚合 hash **98dbf245 / 247 keys 與基線完全相同**，`ui.extra` 仍為 `null`，`ui.loras`=`52fb4bf9`、`sel`=`59769d`、`ui.settings`=`94110ae5` 皆與基線相同；`#neg` 未變、`#selCount` = 「還沒選標籤」 |
| G4 歷史資料不在修改範圍 | PASS | 全程只對 `/api/history*` 做 GET；收尾 `/api/history/status` = `images 237 / generation 237 / user_meta 237 / pending_ingest 44 / history_roots 1`、`statuses {deleted 25, ok 208, removed 4}`，與開工時（237 筆索引）一致 |
| G5 其他 LoRA、生成設定不在修改範圍 | PASS | 未新增／啟用／停用任何 LoRA；`ui.loras` hash 未變；`ui.settings` hash 未變；未觸碰種子、尺寸、步數、CFG、Checkpoint |
| G6 非原子寫入風險 | BLOCKED（程式層面已標註） | `swApply()` 是「先啟用 LoRA → 再寫 `ui.extra` → 再 `Tags.restore()`」的序列，非交易；本輪禁止實際套用，無法實測失敗回復原 |

## 7. Console／Network 異常及判斷

| 項目 | 觀察 |
|---|---|
| Console | 全場 **0 筆**紀錄（`pageConsole.read()` 於重載後與收尾各讀一次）。無 JavaScript exception、無 Smart Swap 相關錯誤。與上一輪的 7×502 `/comfy/system_stats` + 1×503 `/api/loras` 明顯不同（本次 ComfyUI 在線） |
| Network | 重載後至收尾共 147 個回應、**0 失敗**、`failureCount=0`、`droppedEntryCount=0`；`/api/loras` 200、`/api/history` 200、`/api/history/status` 200 |
| 工具層雜訊 | `page.screenshot` 直接寫入 repo 路徑被 relay 阻擋（`screenshot path ... is outside the file roots`），改為先寫暫存根再複製；非產品缺陷 |
| 評估限制 | `browse.eval` / `page.evaluate` 在隔離世界，讀不到 `window.SmartSwapCore`／`window.S`／`window.Tags`（`typeof` 皆 `undefined`）。因此不以此判定「模組未載入」，改以 DOM 呈現與 API 回應為證據 |

## 8. 截圖相對路徑與說明

目錄：`devtools/reports/screenshots/smart-character-swap-live2/`

| 檔案 | 內容 |
|---|---|
| `A1-lightbox-entry-original.png` | 燈箱「智慧換角」入口（original 來源，燈箱計數 2/30） |
| `A2-modal-initial.png` | 智慧換角 Modal 初始狀態（未選 LoRA 前顯示「目前沒有本機 LoRA 可選」） |
| `A3-lightbox-entry-reconstructed.png` | 推定來源燈箱入口，文字「智慧換角（推定）」 |
| `B1-lora-list.png` | Modal 內 LoRA 下拉清單（Amora／Star Savior - Serpang (Morpholi)） |
| `C1-identity-filled.png` | 角色名稱與外觀特徵已填、兩個確認未勾、產生預覽 disabled |
| `C2-identity-confirmed.png` | 兩項確認已勾、產生預覽 enabled |
| `C3-lora-switch-cleared.png` | 切換 LoRA B 後：名稱／特徵／確認全清空、舊計畫消失、兩顆按鈕 disabled |
| `D1-preview-plan-groups.png` | 計畫分組與白話理由（1 項替換／2 項新增／42 項保留／1 項無法辨識），可見特徵欄已被清空 |
| `D2-item-toggle-traits-lost.png` | 取消一個項目後，另一項已確認的替換被靜默撤销（會替換整組消失） |
| `D3-real-click-plan.png` | 真實滑鼠點「產生預覽」後的結果：特徵未進計畫（0 項替換） |
| `D4-reconstructed-plan-not-applicable.png` | 推定來源計畫：「本次不自動套用，需人工確認。」，確認套用 disabled |
| `E1-pos-dual-source-history.png` | 切到歷史 `extra` 後，「最後會寫入的補充描述」同步更新 |
| `E2-pos-history-extra-disabled.png` | 歷史 `extra` 不可用：該選項 disabled、顯示「（這筆紀錄沒有可用的補充描述）」 |
| `F1-stale-guard.png` | stale 警示橫幅 + 「確認套用」disabled（畫面已捲到按鈕處） |
| `G1-single-role-gate.png` | 取消「只有一位主要角色」→ 產生預覽 disabled、流程停止 |
| `G2-final-page-clean.png` | 收尾畫面：Modal 與燈箱皆已關閉、狀態列正常 |
| `G3-apply-state-before-confirm.png` | 套用前狀態：兩份補充描述來源與 enabled 的「確認套用」（未點擊） |

> 註：`A1-lightbox-entry-original.png` 使用較乾淨的歷史圖片；帶成人內容的燈箱截圖未保留於報告資料夾（改以 modal 文字截圖涵蓋同一入口的驗證）。

## 9. 未驗收項目及原因

| 項目 | 原因 |
|---|---|
| F5／F6：歷史 `extra` 內容或可用狀態改變導致舊計畫失效 | 需改寫歷史 DB，屬明令禁止 |
| G6：套用寫入的原子性／失敗回復 | 禁止點擊「確認套用」與寫入正式資料 |
| 真實「勾選標籤」觸發 stale | 會寫入 `sel` 與 `ui.learnedTags`（新增標籤會永久改變使用者資料），改用合成事件 |
| 真實在 `#pos` 輸入觸發 stale | 每次 `input` 都會寫入 `ui.extra`，改用程式化 `.value` 且不觸發事件 |
| unavailable 來源的入口 disabled 狀態 | 本機無 unavailable 歷史資料（0 筆） |
| 窄視窗／其他解析度版面 | 本輪聚焦功能項，未安排 |
| Vision／Qwen 參與判定 | 原型未接，屬其他範圍 |

## 10. 正式服務、Prompt、localStorage、歷史 DB、模型與圖片是否受影響

| 對象 | 結論 |
|---|---|
| ComfyUI / Simple UI 服務 | **未受影響**。8188 PID 13516、7860 PID 2444 與開工時相同；`ui_control.ps1 -Action status` 前後一致；未生圖、未重啟 |
| Prompt（`#pos`／`#neg`） | **未受影響**。`#neg` 全程逐字未變（長度 238）；`#pos` 驗收期間曾以程式化方式放入探針文字，結束前已還原為空字串，且全程未觸發 `input` 事件，`localStorage["ui.extra"]` 始終為 `null` |
| localStorage | **未受影響**。全鍵聚合 hash `98dbf245`、鍵數 247 與基線完全相同；`ui.loras` `52fb4bf9`、`sel` `59769d`、`ui.settings` `94110ae5` 均未變 |
| 歷史 DB | **未受影響**。只做 GET；收尾 `/api/history/status` 為 237 筆索引、`statuses {deleted 25, ok 208, removed 4}`，與開工時一致 |
| 模型與圖片 | **未受影響**。未新增、移動、刪除任何 LoRA／checkpoint／輸出圖片 |
| 既有報告與程式碼 | **未修改**。僅新增本報告與 `devtools/reports/screenshots/smart-character-swap-live2/`（新資料夾） |

## 11. 結束時 Git 狀態與 `git diff --check`

```
## main...origin/main [ahead 4]
 HEAD: 17ab0d04a41c98cf58400dafa88c6ad852350798
 remote: origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git
 rev-list --left-right --count HEAD...origin/main → 4  0
```

- 結束時 tracked 修改集合與開工時**完全相同**（`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`、`index.html`），皆為本輪之前既有。
- 新增（未追蹤）：本報告 `devtools/reports/smart-character-swap-browser-acceptance-live2.md` 與 `devtools/reports/screenshots/smart-character-swap-live2/`（17 張 PNG）。
- `git diff --check` → exit **0**，僅有 `devtools/README.md`、`devtools/reports/README.md`、`history_db.py` 的既有 LF→CRLF 提醒（這三個檔本輪未修改）。
- 本輪未執行 stage／commit／push／reset／restore／stash／checkout／clean。

## 12. 未解決問題、風險及建議下一步

### 12.1 P1 — 「其他你確認的外觀特徵」在 Modal 重新渲染時被清空，且會靜默撤销其他變更

- 影響：使用者正常用滑鼠操作時，輸入的特徵不會進入計畫；逐項勾選會連帶撤掉另一項已確認的替換，且撤掉後無法復原。
- 程式位置：`app.js` 的 `swRender()`（特徵 input 未回填 `value`）、`swReadForm()`（每次從 DOM 重算 `SW.anchor.traits`）。
- 建議下一步（需另一次授權）：讓 `swRender()` 回填自由文字特徵（保存一份 `SW.anchor.traitsText` 並輸出到 `value=`），並讓 `swReadForm()` 在自由文字為空時**保留**既有 `SW.anchor.traits`（而非清空）。補一條 UI 回歸測試覆蓋「輸入特徵 → 點別處 → 仍保留」與「勾選任一項目 → 其他項目不變」。
- 註：`smart_swap_ui_test.mjs` 目前 16 項全過，說明這類「DOM 重渲染回填」情境沒有被既有測試涵蓋。

### 12.2 P2 — 智慧換角首次開啟時 LoRA 清單是空的

- `S.loraList` 只在開啟「角色 LoRA」面板或生成前才載入，導致第一次使用時出現「目前沒有本機 LoRA 可選，請先到「角色 LoRA」加入。」的誤導訊息。
- 建議下一步：`swOpen()` 內主動 `refreshLoraList()`，或在 `/api/loras` 失敗時顯示「ComfyUI 沒連線」而非「沒有本機 LoRA 可選」（現有訊息把兩種狀態混為一談）。

### 12.3 P2 — 推定來源下「需要你確認」是唯讀，無法逐項確認

- 燈箱說明明寫「需你逐項確認」，但 `checkable = !!it.change && SW.plan.autoApplicable`，推定來源 `autoApplicable=false` → 全部唯讀，整個流程只能停在預覽。
- 建議下一步：要麼在推定來源下仍允許勾選（但保留「不自動套用」），要麼把入口文案改成「只提供預覽，不會套用」。

### 12.4 P3 — 切換 LoRA 後「只有一位主要角色」仍維持勾選

- 屬來源圖片性質，設計上可辯護；建議補一行說明或在切換時也重置，避免使用者誤以為已重新確認。

### 12.5 其他

- 上一輪列出的 900×700 窄視窗整頁捲動（既有版面行為）本輪未複驗，仍待獨立版面審查。
- 非原子寫入（LoRA 啟用 → `ui.extra` → `Tags.restore()`）的失敗回復風險仍在，需在允許實際套用的受控環境驗收。

---

## 13. 結論

**A～G 結論：A PASS／B PASS（含 P2）／C PASS（含 P3 觀察）／D PARTIAL（分組與安全規則 PASS，逐項勾選 FAIL＝P1）／E PASS／F PARTIAL（F1、F2、F4 PASS，F5、F6 BLOCKED）／G PASS。**

上一輪因 ComfyUI 關閉而 BLOCKED 的主流程，本輪已在真實 Chrome 上完整跑通：真實 LoRA 清單可用、身份與單一角色必須明確確認、產生白話預覽、逐項選擇、`#pos` 雙來源、stale 防護與套用前安全閘門皆可觀察，且全程沒有任何正式寫入（localStorage 聚合 hash、Prompt、歷史 DB、LoRA 設定、模型與圖片皆與開工時相同）。

**同時發現 1 個 P1 缺陷**：使用者輸入的「其他你確認的外觀特徵」會在 Modal 重新渲染時被清空，導致計畫遺失特徵、逐項勾選時靜默撤销其他變更且無法復原。建議優先修正後再進行「實際套用」的下一輪驗收。

**本輪未點擊「確認套用」，未寫入任何正式資料，未修改任何程式碼，既有報告未被覆蓋，Git 無任何寫入操作。**