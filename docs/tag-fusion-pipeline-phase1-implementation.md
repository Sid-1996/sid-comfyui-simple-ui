# 標籤與融合流程：第一階段實作（衝突偵測 + 提示）

> 狀態：**第一階段完成**。本文件記錄實際改動、規則、測試輸出與離線重算數字。
> 前一份文件：`docs/tag-fusion-pipeline-design.md`（診斷與基礎設計）。
> 本階段**只偵測與提示**：不刪標籤、不改提示詞、不改任何資料格式契約、不改後端。

---

## 0. 一句話結論

`PromptComposer.compose()` 現在多回傳一個 `conflicts` 陣列；`app.js` 在生成前把這些衝突用白話中文講清楚（**不擋生成**），LoRA 清單會標示每個觸發詞屬於哪個分類。
以正式歷史 264 筆唯讀重算：**110 筆（42%）會被提示**，其中 **88 筆有「直接打架」的硬衝突**（設計文件估計至少 91 筆為相加值，去重後實際 80 筆，本階段多涵蓋 8 筆）。

---

## ① 實作摘要（每個檔案改了什麼、為什麼）

| 檔案 | 改動 | 為什麼 |
|---|---|---|
| `prompt_core.js` | 新增純函式 `PromptComposer.detectConflicts(entries, options)`；`compose()` 的回傳值**多帶** `conflicts` 陣列 | 專案只有 `compose()` 這一個提示詞組裝出口，衝突偵測放這裡就不必新增第二條管線；`conflicts` 是附加欄位，既有 `pos`／`neg`／`entries`／`effective`／`posHash` 一字不改（測試證明） |
| `tag_semantics.js` | 新增四張資料表：`APPAREL_SLOTS`（服裝軟互斥槽）、`FLAG_GROUPS`（角色旗標互斥）、`ATTRIBUTE_KIND_DEFS`（角色設定的屬性種類）、`CATEGORY_GROUP_DEFS`（分類群組）；新增查詢 API | 語意資料本來就在這個模組；**刻意不動 `SLOT_DEFS`**，所以 `slotOf`／`isExclusive`／`conflict`／`version()`／Smart Swap fingerprint 全部不變（見下方「為什麼不放進 SLOT_DEFS」） |
| `app.js` | ① `snapshotNow()` 多帶 `conflicts`；② 新增 `showConflictNotice()`，在生成前把衝突用白話中文顯示成卡片（沿用既有 `.toast` 樣式，**不動 `app.css`、不改主流程版面、不用 confirm 擋生成**）；③ 新增 `triggerCategory()`／`triggerCategoryTag()`／`triggerCategorySummary()`，LoRA 清單標出每個觸發詞屬於哪個分類與語意屬性 | 讓「融合會打架」在送出前就看得見；LoRA 觸發詞是唯一會自己加標籤的來源，讓使用者看得到它帶了什麼進來 |
| `devtools/conflict_detect_test.mjs`（新增） | 11 項測試：指定的八種情境 ＋ 既有組裝結果不變 ＋ 語意資料表不影響既有 slot ＋ app.js 靜態契約 | 純資料層測試，不開瀏覽器、不連服務、不碰正式資料 |
| `devtools/conflict_history_recompute.mjs`（新增） | 以唯讀副本離線重算全部歷史，輸出被提示筆數與依類型統計 | 讓「今天會產生幾筆提示」有可重現的基準值 |

### 為什麼服裝槽不寫進 `SLOT_DEFS`（硬互斥 slot）

作者指示「不要新增硬互斥 slot（會影響既有互斥邏輯與 Smart Swap 的 fingerprint）」，因此：

- 服裝軟互斥另立 `APPAREL_SLOTS`：**每個詞只歸一個槽**，槽內多件＝提醒（soft），不是錯誤。
- 角色旗標互斥（`1girl`／`1boy`、`censored`／`uncensored`、髮長階梯）另立 `FLAG_GROUPS`，是「旗標表」不是互斥 slot。
- 結果：`S.slotOf("long hair") === null`、`S.slotOf("school uniform") === null`、`S.isExclusive("long hair","short hair") === false` 全部維持原樣，`version()` 也不必 bump（舊的換角預覽不會因此失效）。既有測試 `tag_semantics_test.mjs` 23 項全綠即為證。

### 分類群組放在哪裡

**放在 `tag_semantics.js`，沒有動 `tag_categories.js`。**
理由：`tag_categories.js` 是一個 1.1 萬行的分類字典加上 `Object.freeze` 的 API，`categories` 只是 9 個粗分類名；「角色設定群組」是**語意層**的概念（外觀類：髮型／髮色／眼色／服裝／配件），而且 `tag_categories.js` 的 API 與凍結語意必須保持相容。
把群組放進 `tag_semantics.js` 的改動面最小（`tag_categories.js` 一行未動），語意層也能同時提供更細的「屬性種類」供衝突偵測使用。

---

## ② 衝突偵測規則清單（類型 → 判定條件 → 白話說明範例）

| 類型 kind | 等級 level | 判定條件 | 白話說明範例 |
|---|---|---|---|
| `exclusive_slot` | hard | 同一個互斥 slot 內有兩個以上**不同標準值**（`eye_color`／`hair_color`；別名會先正規化，`gray eyes`＝`grey eyes` 不算） | 「同時出現兩種眼睛顏色：blue eyes、purple eyes，只能選一個。」 |
| `flag_exclusive` | hard | 角色旗標互斥表命中：`1girl`↔`1boy`／`1girl`↔`1other`／`1boy`↔`1other`、`censored`↔`uncensored`、髮長階梯差異 ≥2 階且非包含關係（`long hair` vs `very long hair` **不**算） | 「『1girl』跟『1boy』同時出現（角色人數），只能選一個。」 |
| `apparel_slot` | soft / info | 同一個服裝槽有兩件以上；服裝可疊穿所以只提醒。兩件是**同一件衣服的不同描述**（`white dress` ⊃ `dress`）時降為 info | 「有 3 件整套服裝同時出現：school uniform（你選的標籤）、black serafuku（LoRA 觸發詞（Amora）），可能不是你想要的。」 |
| `character_settings_mix` | soft | 兩個不同來源各帶角色設定的外觀屬性：**同一種屬性重複且內容不同**（細項，會點名是哪種屬性），或**兩邊的屬性種類完全不交集**（粗項） | 「這次融合會同時帶入兩套角色設定：髮長、服裝都重複了，可能不是你想要的。」 |

### 服裝槽（軟互斥）的切法

| 槽 | 標籤 |
|---|---|
| `outfit_set`（整套服裝） | school uniform、serafuku、black serafuku、dress、white dress、black dress、purple dress、kimono、japanese clothes、summer／winter／military uniform、suit、bikini、swimsuit、leotard、lingerie… |
| `top`（上衣） | shirt、white shirt、t-shirt、blouse、sweater、tank top、crop top… |
| `bottom`（下身） | skirt、pleated skirt、black skirt、miniskirt、shorts、pants、jeans、hakama… |
| `outer`（外套） | jacket、coat、blazer、cardigan、cape、hoodie… |
| `sleeves`（袖子） | long sleeves、wide sleeves、detached sleeves、short sleeves |
| `legwear`（腿部襪品） | thighhighs、socks、stockings、pantyhose、knee highs… |
| `footwear`（鞋子） | shoes、sneakers、boots、loafers、high heels、sandals、mary janes… |
| `headwear`／`hair_accessory`／`neckwear`／`wristwear`／`facewear`／`waistwear`／`misc_accessory`（配件細分） | hat／hair ornament、hair ribbon、hair flower、ribbon、bow／necklace、choker、necktie、tie、collar、scarf／bracelet、gloves、wristwatch／glasses／belt、sash、obi、apron／earrings、jewelry、thigh strap |

> 配件一開始只分「隨身配件」一槽，離線重算時發現 `jewelry`＋`bracelet` 這種會被誤報，因此拆成「依身體部位」七個槽。**這是為了壓低誤報，不是為了更嚴格。**

### 角色設定的「屬性種類」（供混用判定用）

`hair_length`（髮長）、`hair_style`（髮型）、`hair_color`（髮色）、`eye_color`（眼睛顏色）、`outfit`（服裝）、`accessory`（配件）。
分類群組：`character`／`clothing`／`body` → `character_settings`；`adult` → `content_flags`；`expression`／`pose`／`composition`／`background` → `scene`；`style` → `style`；其餘 → `other`。

### 每個衝突項目的欄位（給 UI 用）

```js
{
  kind: "exclusive_slot" | "flag_exclusive" | "apparel_slot" | "character_settings_mix",
  level: "hard" | "soft" | "info",
  slot: "eye_color" | "apparel_outfit_set" | null,   // 涉及的 slot
  group: "character_count" | "character_settings" | …, // 涉及的群組
  tags: ["purple eyes", "blue eyes"],                   // 涉及的英文標籤
  categories: ["character"],                           // 涉及的分類
  sides: [{ tag, source, sourceLabel }],               // 兩造分別來自哪個來源
  kinds: [{ kind, label, a, b }],                      // 混用時點名重複的屬性
  why: "同時出現兩種眼睛顏色：blue eyes、purple eyes，只能選一個。"
}
```

來源判定：`sel`（你選的標籤）／`lora:<name>`（LoRA 觸發詞）／`wd14`（圖片反推）／`author-local`／`author-civitai`／`freetext`／`manual`／`default`；
**來源不明時標「來源未標記」，不猜。**

---

## ③ 測試輸出（既有 ＋ 新增，全部實際執行）

### 3.1 新增：`devtools/conflict_detect_test.mjs`

```
  PASS ① 兩種眼色同時出現 → 硬衝突（eye_color）
  PASS ② blonde hair + long hair：長度與髮色並存不算衝突
  PASS ③ 1girl 與 1boy 同時出現 → 硬衝突（角色人數）
  PASS ④ censored 與 uncensored 同時出現 → 硬衝突（內容分級）
  PASS ⑤ 同一服裝槽多件 → 軟互斥提醒（不阻擋、可疊穿不誤報）
  PASS ⑥ 兩來源各帶一套角色設定 → 角色設定混用
  PASS ⑦ LoRA 觸發詞可標出所屬分類與語意屬性
  PASS ⑧ 正式歷史的乾淨樣本零誤報
  PASS 既有組裝結果完全不變：conflicts 純新增，正負面文字與順序照舊
  PASS 語意資料表不得影響既有 slot／互斥／版本
  PASS app.js：生成前呈現衝突（只提示不阻擋）、LoRA 清單標示觸發詞分類

11 conflict detect tests passed
```

其中 ⑧ 使用的是**正式歷史裡真實的三筆乾淨提示詞**（`df89703d…`、`9907723d…`、`9095ca30…`），不是自己編的樣本；它們在重算中被判定為零衝突。

### 3.2 指定必須全綠的既有測試（逐一執行）

```
$ node devtools/smart_swap_core_test.mjs      → 47 core tests passed
$ node devtools/prompt_core_test.mjs          → 6 prompt core tests passed
$ node devtools/tag_semantics_test.mjs        → 23 tag semantics tests passed
$ python devtools/history_db_test.py          → OK
$ node devtools/prompt_integration_contract_test.mjs
                                            → PASS generation composer count, shared prompt strings,
                                              quality flow and history side-effect boundaries
```

### 3.3 全 devtools 掃描（工作樹 vs 未改動的基準線）

Node（`devtools/*_test.mjs` / `*_test.js`，共 34 個檔案）：

```
工作樹：25 通過 / 9 失敗
基準線：24 通過 / 9 失敗      （同一批 9 個檔案失敗）
```

Python（`devtools/*_test.py`，共 19 個檔案）：

```
工作樹：14 通過 / 5 失敗
基準線：15 通過 / 4 失敗
```

**9 個 Node 失敗全部與本階段無關**（在未改動的基準線上一模一樣地失敗）：`cross_tab_sync_test.js`、`history_compose_e2e_test.mjs`、`history_search_e2e_test.mjs`、`lora_ui_test.mjs`、`phase11_tagname_test.mjs`、`tag_stats_test.js`、`wd14_gen_test.mjs`、`wd14_ui_429_test.mjs`、`wd14_ui_test.mjs`（需要真實瀏覽器／本機服務／onnxruntime）。
Python 的 4 個共同失敗同樣是環境需求（`wd14_api_test.py` 缺圖檔、`wd14_perf_test.py` 缺 onnxruntime、`wd14_race_test.py` 資料形狀、`wd14_tmpfile_test.py` 連不到服務）。

> `lora_live_path_bridge_test.py` 在工作樹多失敗 1 個：它用「repo 根目錄 + 相對路徑」去找 `ComfyUI_windows_portable`，工作樹放在 `.worktrees\phase1-conflict\` 下所以相對路徑錯開，
> **這是工作樹位置造成的路徑假設，不是程式碼問題**（同一份程式碼在基準線 22 PASS）。

### 3.4 語法檢查

```
$ node --check prompt_core.js     → OK
$ node --check tag_semantics.js   → OK
$ node --check app.js             → OK
```

---

## ④ 離線重算報告與數字

### 4.1 方法與安全性

- 正式 `history.sqlite3`（`%LOCALAPPDATA%\SidSimpleUI\history.sqlite3`）**先複製**到 `C:\ComfyUI\tmp\diag\history_copy.sqlite3`，之後所有查詢都對這份**副本**以 `mode=ro` 唯讀開啟。
- **正式 DB 未被寫入、未被修改**（`sqlite3.connect("file:...?mode=ro")`）。
- 重算工具：`devtools/conflict_history_recompute.mjs`（可重跑），資料來源：`C:\ComfyUI\tmp\diag\history_rows.json`（由副本唯讀轉出）。
- 共 **264 筆** generation 紀錄，其中 88 筆帶 `sel_json`（有 LoRA 的也正好 88 筆）。

### 4.2 三種算法並列

| 算法 | 做法 | 結果 |
|---|---|---|
| A｜提示詞文字掃描 | 與設計文件**同口徑**（整串包含） | eyes 32、nsfw 24、1girl+1boy 35、blonde+long hair 36、black+blonde hair 1；**三類聯集 = 80 筆** |
| B｜真實程式碼重算（全部 264 筆） | 提示詞切成標籤後餵進真正的 `PromptComposer.compose()` → `detectConflicts()` | **110 筆被提示（42%）**：88 筆有硬衝突、22 筆只有軟／小提醒、154 筆乾淨 |
| C｜真實程式碼重算（88 筆有 sel 的） | 用 `sel_json` + `loras_json` 還原來源（觸發詞、LoRA 名稱都在），衝突可標出來源 | **76 筆被提示**：硬衝突 44+33 個項目、服裝軟互斥 61+14 個項目、**角色設定混用 13 筆** |

### 4.3 依類型統計（算法 B，全部 264 筆）

| 衝突類型 | 項目數 | 涉及紀錄數 |
|---|---|---|
| `flag_exclusive`／hard（角色旗標互斥） | 60 | 58 |
| `exclusive_slot`／hard（眼色／髮色互斥） | 41 | 40 |
| `apparel_slot`／soft（服裝同槽多件） | 84 | 49 |
| `apparel_slot`／info（同一件衣服的不同描述） | 20 | 20 |
| **合計被提示** | — | **110 / 264** |

硬衝突的組成（演算法 B 的項目明細）：

```
exclusive_slot：32  blue eyes + purple eyes
                3  blue eyes + yellow eyes
                3  blue hair + white hair
                2  blue hair + green hair
                1  black hair + blonde hair
flag_exclusive：35  1girl + 1boy
                24  censored + uncensored
                 1  long hair + short hair
```

### 4.4 與設計文件「至少 91 筆」的對照

| | 數字 | 說明 |
|---|---|---|
| 設計文件的估算 | **91** | 32（眼色）＋24（censored）＋35（1girl/1boy），是**相加**值 |
| 這三類的實際聯集 | **80** | 有 11 筆同時踩到兩類以上，相加會重複計算 |
| 本階段偵測出的硬衝突紀錄 | **88** | 完整涵蓋那 80 筆，**另外多 8 筆**是設計文件沒掃到的組合（3 筆 `blue eyes + yellow eyes`、3 筆 `blue hair + white hair`、2 筆 `blue hair + green hair`） |
| 加上服裝軟互斥後的總提示數 | **110** | 設計文件預估的「至少 91 筆」是硬衝突下限；實際因為多算了服裝槽、角色設定混用，總提示數是 110 筆（42%） |

> **差異原因總結**：① 設計文件的 91 是相加值，去重後只有 80；② 本階段多認得三種髮色／眼色組合（+8）；
> ③ 新增的服裝軟互斥與角色設定混用是設計文件沒有計入的（+22 筆只有軟提醒的紀錄）。
> 換句話說：**硬衝突涵蓋率是設計文件的聯集（80）的 110%，沒有一筆該提示的漏掉。**

### 4.5 角色設定混用（演算法 C，帶來源）

88 筆有 `sel_json` 的紀錄裡，**13 筆**判定為「兩來源各帶一套角色設定」，全部是**細項命中**（會點名重複的是哪種屬性），粗項（只知來源不同）為 0 筆——
也就是說先前把「LoRA 觸發詞單獨帶來整套外觀」誤判成混用的情況已排除。

真實案例（紀錄 `f8e678b39f8dddc5f67d0c0b`）：
```
sel  ：1girl, hetero, blush, smile, indoors, completely nude, … （沒有任何外觀設定）
觸發詞：Amora → amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, …
→ 不算混用（只有一個來源帶角色設定），但觸發詞本身 purple eyes + blue eyes 是硬衝突
```

### 4.6 沒有 ComfyUI，所以沒有產圖驗收

本機 ComfyUI **未啟動**（`8188` 與 `7860` 皆拒絕連線）。依專案規範與本次指示，**未啟動服務、未佔用 GPU**。
因此本階段**沒有任何真實產圖結果**；所有結論的證據是：真實歷史資料的離線重算、真實程式碼的單元測試、以及既有測試的回歸。
第 13 節的 G4／G8 產圖驗收仍待 ComfyUI 可用時補做。

---

## ⑤ 第二階段的相容性陷阱（來源標記 ui.tagmeta／統一 DecisionItem／觸發詞降級）

### 陷阱 1：來源標記的鍵正規化必須跟偵測層一致

現階段「來源」是從 `entry.kind`／`entry.origin` 推來的（`sel`、`lora:<name>`），第二階段若真的開 `ui.tagmeta`，鍵的正規化會變成新的相依：
`tag_semantics.normalize()`（NFKC → 小寫 → 底線換空白 → 收斂空白）與 `prompt_core.normalizeText()`（NFKC → 小寫 → trim → `[_\s]+`→空白）**是兩份各自實作**。
兩者目前結果幾乎相同，但只要有一邊漏掉 NFKC（全形英文字母、NBSP），`ui.tagmeta` 的來源就會對不上偵測層，結果是**衝突兩造被誤判成同一來源 → 角色設定混用整個失效**。
建議：第二階段把正規化收斂成單一實作（放 `prompt_core` 或 `tag_semantics` 其中一個，另一個轉呼叫）。

### 陷阱 2：同一個標籤可能同時有多個來源，但 compose 會去重

`compose()` 的去重順序是 tag → freetext → lora-trigger，**保留第一次出現**。
所以「同一個標籤同時來自你手選與 WD14 反推」在提示層**已經看不見**了。
第二階段若要如實呈現「這個標籤有兩個來源」，必須在**去重之前**保留來源資訊（或在 entry 上保留 `sources[]` 陣列），否則來源模型會在下游被壓扁。

### 陷阱 3：觸發詞「降級為來源標記」與「還要注入提示詞」是兩件事

現在觸發詞是 `kind: "lora-trigger"` 的 entry，直接進 `pos`。
若第二階段把觸發詞改成「來源標記的一種」，要明確回答：**觸發詞還在不在 `pos` 裡？** 在的話，它必須仍然是一種 entry（否則角色 LoRA 會整個失效）；不在的話就是行為變更。
作者已決定 **`noTriggerNeeded` 真正停止注入留到第二階段另行點頭**——本階段完全沒動這個語意，維持 `autoTrigger === false` 才跳過。

### 陷阱 4：把硬互斥 slot 擴充（例如 `hair_length` 進 `SLOT_DEFS`）會讓舊預覽全部失效

本階段刻意把髮長／人數／分級放在 `FLAG_GROUPS`（旗標表），所以 `version()` 沒動、既有換角預覽沒失效。
第二階段若改用 `SLOT_DEFS`，就**必須 bump `version()`**，使用者手上所有未套用的換角預覽會一次全部失效（這是既有防護的設計行為，不是 bug，但要在發布說明裡寫清楚）。

### 陷阱 5：統一 DecisionItem 時要帶回語意 id，而不是只帶文字

三套 planner（Model B 替換、增量組合、智慧換角）現在欄位名稱各不相同。
統一成 DecisionItem 時，`conflict` 欄位應該帶 `slot`／`group`／`kind` 這些**語意 id**（如 `apparel_outfit_set`），不要只帶中文說明；
否則 UI 只能靠字串比對，之後新增槽或改名就會對不上。

### 陷阱 6：歷史與 localStorage 契約

本階段 `snapshotNow()` 多帶的 `conflicts` **不會寫進任何持久化位置**：
`ingestHistory()` 只挑 `prompt / neg / extra / sel / prompt_model / seed / …` 送出，`ui.gallery` 的每筆紀錄也是用 `items`（不含 snapshot）組的。
所以 `sel`／`combos`／`adult`／`showEn` 與所有 `ui.*` key 的格式**完全沒變**。
第二階段若要把衝突或來源標記寫進歷史，只能用既有欄位（`prompt_model_json` 的 `origin`）或新 key（`ui.tagmeta`），**不得改 `history.sqlite3` 的 schema**。

### 陷阱 7：服裝槽是「列舉式」資料，會隨時間過期

`APPAREL_SLOTS` 只收明確列出的詞；新進的 tag 庫詞不會自動進槽（這是刻意的保守選擇：寧可漏報，不可誤報）。
第二階段擴充槽資料時，務必維持「**每個詞只歸一個槽**」這個不變量（否則 `black gloves` 同時算手部配件又算別的槽，衝突數會灌水）。
另外 `apparel_slot` 的 `info` 判定依賴「同件衣服」的後綴關係（`white dress` ⊃ `dress`），若之後加入更多修飾詞（`long black dress`），這個啟發式要一併檢視。

---

## ⑥ 殘餘風險

| 風險 | 影響 | 目前緩解 |
|---|---|---|
| **只提示、不收斂** | 錯的標籤還是會送進模型，錯誤率下降幅度有限 | 以真實歷史離線基準量化（110/264 被提示）；第二階段才做採納式收斂 |
| 提示只是一張生成前的卡片 | 使用者可能直接忽略 | 卡片寫明「只是提醒，不會擋生成」；第二階段可加「本設定不再詢問」 |
| **UI 未在真實瀏覽器驗證** | 卡片位置、LoRA 標籤樣式未經真人眼 | 本階段未啟動服務（ComfyUI 未開）；已有靜態契約測試守住接線 |
| 配件槽仍可能誤報 | 例如 `hair ornament` ＋ `hair flower` 仍算同槽多件 | 等級是 soft／info，只提示不阻擋 |
| 服裝槽是列舉的 | 新服裝詞不會被偵測（漏報） | 保守取捨；第二階段隨 tag 庫維護 |
| 角色設定混用的粗項判定是啟發式 | 可能把「兩邊各帶不同外觀屬性」也說成混用 | 已要求兩邊屬性種類完全不交集才命中；混用實測 13 筆全是細項 |
| 觸發詞本身的矛盾仍在 | `Amora` 的 `purple eyes`＋`blue eyes` 依舊會一起注入 | 本階段只提示；`noTriggerNeeded` 真正停止注入留待第二階段點頭 |
| `version()` 未 bump | 未來若改了 APPAREL／FLAG 資料，既有換角預覽不會失效 | 那些資料不影響 planner 判斷；若第二階段改到就要一併 bump |
| 離線重算的 B 法以提示詞切標籤 | 品質詞等也被當成標籤 | 對衝突判定無影響（不在任何槽／旗標表），但要知道口徑 |

---

## 附錄 A：改了哪些檔案（工作樹 `feature/phase1-conflict-detect`）

```
prompt_core.js                 +213 / -1     新增 detectConflicts()；compose() 多回傳 conflicts
tag_semantics.js               +294 / -0     新增 APPAREL_SLOTS／FLAG_GROUPS／ATTRIBUTE_KIND_DEFS／CATEGORY_GROUP_DEFS 與查詢 API
app.js                         +93 / -0      衝突卡片、觸發詞分類標示、快照多帶 conflicts
devtools/conflict_detect_test.mjs           新增（11 項測試）
devtools/conflict_history_recompute.mjs    新增（離線重算工具）
docs/tag-fusion-pipeline-phase1-implementation.md   本文件
```

**沒有動**：`smart_swap_core.js`、`tags.js`、`history_db.py`、`server.py`、`app.css`、`index.html`、任何 localStorage key 格式、正式 `history.sqlite3`。
**沒有 commit、沒有 push**（依指示）。

工作樹路徑：`C:\ComfyUI\simple_ui\.worktrees\phase1-conflict`，分支：`feature/phase1-conflict-detect`（從 `main` 切出，未 commit）。

## 附錄 B：怎麼重跑這次驗收

```powershell
# 1) 單元測試（純資料層，不連服務）
node devtools/conflict_detect_test.mjs
node devtools/prompt_core_test.mjs
node devtools/tag_semantics_test.mjs
node devtools/smart_swap_core_test.mjs
python devtools/history_db_test.py

# 2) 離線重算（唯讀副本；正式 DB 不動）
Copy-Item "$env:LOCALAPPDATA\SidSimpleUI\history.sqlite3" "C:\ComfyUI\tmp\diag\history_copy.sqlite3" -Force
python C:\ComfyUI\tmp\diag\dump_history.py     # 轉成 history_rows.json
node devtools/conflict_history_recompute.mjs     # 輸出統計
```

## 附錄 C：本次動手前確認過的既有行為（都維持不變）

- `compose()` 仍為唯一提示詞組裝入口；`generate()` 沒有再組裝一次（`prompt_integration_contract_test.mjs` 守住）。
- `snapshotNow()` 仍只呼叫一次 `composeCurrentPrompt(sel)`。
- `TagSemantics.slots` 仍只有 `eye_color`、`hair_color`；`TagSemantics.sources` 權限表一字未動。
- `S.version()` 未變 → 既有智慧換角預覽不失效。
- `sel`／`combos`／`adult`／`showEn` 與所有 `ui.*` key 的格式未變；歷史 DB 未寫入。