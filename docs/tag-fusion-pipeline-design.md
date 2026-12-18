# 標籤與融合流程：現況診斷與基礎設計

> 狀態：**診斷完成，設計提案待作者決策**。
> 本文件只做診斷與基礎設計，**未修改任何產品程式碼**，未變更任何 localStorage／資料格式契約，未刪改任何使用者歷史資料。
> 對應產品代辦：`代辦項目.md` 第 2.2／2.3／2.4 節、第 7 節執行順序、第 8 節驗收方式、第 11 節創作任務矩陣、第 12 節開發邊界、第 13 節真實產圖驗收腳本。

---

## 0. 一句話結論

目前的工具**只有「標籤清單」與「分類」兩個維度，沒有「這個標籤從哪來、屬於誰、能不能同時存在」的資料模型**。
所有路徑（手選、WD14 反推、LoRA 觸發詞、分類套用、跨圖增量組合、智慧換角）最後都把標籤壓成同一個 `{t, w}` 陣列，再由 `PromptComposer.compose()` **只做去重、不做任何衝突偵測**地拼成提示詞。
於是：

- 融合出錯＝多來源標籤直接相加，沒有收斂點；
- 角色標籤沒被刪＝換角 planner 遇到「不確定」就一律保留；
- 多出額外服裝＝服裝類沒有互斥規則，且 LoRA 觸發詞會直接注入服裝詞；
- 智慧換角不智慧＝規則保守 + 資訊不足 + 決策不透明；
- 歷史圖片標籤＝後端已能存標註，前端完全沒接，且每個標籤沒有來源標記；
- LoRA 觸發詞＝唯一會「自己動手加標籤」的來源，卻不受任何規則約束。

**要鋪的路**：不是再補一個功能，而是補一個**共用的標籤來源模型 + 唯一的收斂（conflict resolution）層**。

---

## 1. 驗證方法與證據層級（請先讀這段）

| 證據層級 | 本次是否取得 | 說明 |
|---|---|---|
| 真實產圖（ComfyUI 實際生成並回讀 prompt） | ❌ **無法取得** | 本機 ComfyUI **未啟動**：`http://127.0.0.1:8188/system_stats` 回「目標電腦拒絕連線」；simple_ui 伺服器 `http://127.0.0.1:7860/api/status` 同樣拒絕連線。依專案規範（不得擅自啟動／停止正式服務、不得佔用 GPU 產圖），本次**未啟動 ComfyUI**，故所有產圖結論均改以程式碼 + 測試 + 真實歷史資料為證，**沒有任何編造的產圖結果**。 |
| 真實歷史資料庫（正式 `history.sqlite3`） | ✅ 取得（唯讀複製） | 從 `%LOCALAPPDATA%\SidSimpleUI\history.sqlite3` 複製一份到 `C:\ComfyUI\tmp\diag\history_copy.sqlite3` 後唯讀查詢，**未寫入、未修改正式 DB**。264 筆 generation 紀錄，其中 88 筆帶完整 `sel` 快照。 |
| 既有單元測試 | ✅ 全綠 | `smart_swap_core_test.mjs` 47/47、`prompt_core_test.mjs` 6/6、`tag_semantics_test.mjs` 23/23（皆為純資料層測試，不開瀏覽器、不連服務）。 |
| 以真實程式碼重現管線行為 | ✅ | 用 `devtools/history_compose_planner_test.mjs` 同一套 vm 抽取法，把**真實的** `tag_categories.js`／`tag_semantics.js`／`smart_swap_core.js`／`prompt_core.js` 載入，餵入**真實歷史紀錄的 sel**，跑出真正的候選清單與最終 prompt。腳本在 repo 之外（`C:\ComfyUI\tmp\diag\analyze.mjs`），未污染專案。 |

> 產圖驗收腳本（`代辦項目.md` 第 13 節的 G1–G10）必須留到 ComfyUI 可用時執行；本文件第 5 節的每個階段都附帶對應的 G 編號與驗收命令。

---

## 2. 現況診斷（六項痛點逐條）

### 2.1 「錯誤的融合圖片」——融合沒有定義，只有一條加法

**現況**：程式裡根本沒有名為「融合」的資料模型。三條相近的路徑各自為政：

| 路徑 | 實作位置 | 語意 | 對既有標籤的影響 |
|---|---|---|---|
| 分類替換（Model B） | `app.js:2315 caPlanApply()` | 以歷史圖為基底，未勾選分類保留，目前 Prompt 是替換來源 | 只在「被勾選的分類」內替換 |
| 跨圖增量組合 | `app.js:2709 cpPlan()`（UI：`index.html:285`「加入素材…」） | 以目前 Prompt 為基底，歷史圖只是增量來源 | **只新增，永不刪除** |
| 整組還原 | `tags.js` 的 `restore()` 系列 | 用歷史 sel 整組替換 | 全部替換 |
| 智慧換角 | `smart_swap_core.js:322 planCharacterSwap()` | 以歷史 sel 為來源，換角色 | 只在規則判定處替換 |

**根因一：三者沒有共同的規則層。**
`cpPlan()` 的衝突判斷只有一句中性提示（`app.js:2665`）：

```js
const CP_SAME_CAT_NOTE = "同分類已有其他標籤，請確認是否適合一起使用。";
```

它只判斷「同分類」，而且**同分類不等於衝突**（專案自己在 `tag_semantics.js:7` 註明「同分類不等於互斥」）。所以「制服 + 洋裝 + 水手服 + 黑裙 + 長襪 + 樂福鞋」這種組合，UI 只會淡淡地說「請確認是否適合一起使用」，然後**照樣全部加入、照樣送進 ComfyUI**。

**根因二：最終組裝完全沒有收斂點。**
`prompt_core.js:129 compose()` 是唯一的提示詞組裝入口，但它只做三件事：過濾 disabled、去重（`prompt_core.js:139` 的 `seen`）、依 weight 加括號。**沒有任何互斥、數量、旗標檢查**，也沒有回傳任何衝突資訊。

**根因三：來源資訊在進入組裝前就被抹掉了。**
`prompt_core.js:52`：

```js
positive.push(entry("tag", "user", "tag-db", promptText(item.t), item.w, order++));
```

所有 `sel` 標籤——不管它是手選、WD14 反推、LoRA 作者詞還是分類套用塞進來的——一律被標成 `origin: "tag-db"`。模型裡雖然有 `origin` 欄位（`prompt_core.js:16` 的 `ORIGINS` 集合含 `wd14`／`author-local`／`author-civitai`），但**沒有任何一條路徑會填它**。所以到了收斂層，已經無法知道「這個 dress 是使用者自己選的，還是某個 LoRA 硬塞的」。

**真實案例（正式歷史資料 + 真實程式碼重現）**

取正式歷史兩張圖，用真正的 `cpPlan()` 做一次「A 圖當基底 + B 圖的服裝增量加入」：

```
A圖 acf6ac67ad6b65bdb15f61d5 sel:
  solo, 1girl, flat chest, stomach, collarbone, short hair, black hair, blush, closed mouth,
  half-closed eyes, shirt, white shirt, long sleeves, off shoulder, necktie, on back, lying,
  cowboy shot, mosaic censoring, on bed, bed sheet, bed, indoors, navel, naked shirt, nipples,
  pussy/vaginal, censored, open clothes, open shirt, loli

B圖 e7d08882c90d292892951563 sel:
  solo, simple background, 1girl, school uniform, pleated skirt, black serafuku,
  white sailor collar, black skirt, black thighhighs, loafers, necktie, standing, full body
```

B 圖的 clothing 候選（`cpPlan` 實際輸出）**全部 `checked: true`**、`sameCat: true`、`ambiguous: false`，也就是「同分類已有其他標籤，請確認是否適合一起使用」就放行：

```
加入的標籤: ["school uniform","pleated skirt","black_serafuku","white_sailor_collar","black skirt","black thighhighs","loafers"]
```

最終送進 ComfyUI 的正向 prompt（用真正的 `PromptComposer.compose()` 組出）：

```
masterpiece, best quality, amazing quality, solo, 1girl, flat chest, stomach, collarbone,
short hair, black hair, blush, closed mouth, half-closed eyes, shirt, white shirt, long sleeves,
off shoulder, necktie, on back, lying, cowboy shot, mosaic censoring, on bed, bed sheet, bed,
indoors, navel, naked shirt, nipples, pussy/vaginal, censored, open clothes, open shirt, loli,
school uniform, pleated skirt, black serafuku, white sailor collar, black skirt, black thighhighs,
loafers, pillow, looking to the side, dress shirt, cleft of venus, averting eyes
```

一次「加入素材」就把服裝從 10 個變成 **14 個不同服裝／配件詞**，而提示詞裡沒有任何一處標示「這些東西會打架」。這就是「常常產出錯誤的融合圖片」的機制層根因。

**同一份真實歷史資料的整體衝突率**（264 筆 prompt 全掃）：

| 衝突型態 | 筆數 |
|---|---|
| 同時含 `purple eyes` 與 `blue eyes` | **32** |
| 同時含 `blonde hair` 與 `long hair` | **36** |
| 同時含 `censored` 與 `uncensored` | **24** |
| 同時含 `1girl` 與 `1boy` | **35** |
| prompt 尾端出現 `, dress`（LoRA 觸發詞注入） | **11** |
| 含 ≥2 個 clothing 類標籤 | **27 / 88**（有 sel 的紀錄） |

**結論**：融合不是「不夠智慧」，而是**融合這件事在資料層根本不存在**，只有「把別張圖的標籤加進來」這個動作。

---

### 2.2 「少刪角色標籤」——planner 的預設值就是「保留」

**現況**：`smart_swap_core.js` 的 planner **確實被 UI 完整採用**（`app.js:3492 swOpen()` → `app.js:3533` 呼叫 `planCharacterSwap()` → `app.js:3747` 與 `app.js:3963` 用 `buildApplyView()` 預覽與套用）。不是「只做到一半就退回人工勾選」的問題，**問題在規則本身**。

**根因一：分類是「粗粒度」的，角色特徵全落在 `character` 類。**
`tag_categories.js` 的 `CATEGORIES` 只有 9 類（character／clothing／body／pose／expression／composition／background／style／adult）。`long hair`、`blue eyes`、`black hair`、`1girl` 全部是 `character`（實測 `tag_categories.js:5676`、`1210`、`1081`、`35`）。
所以「角色」在分類層是混雜的：角色專名、髮型、髮色、眼睛、人數、年齡、身材全在同一格。

**根因二：planner 遇到不確定就保留。**
`smart_swap_core.js:391`:

```js
} else if (PRESERVE_CATS.indexOf(inf.cat) >= 0 || (inf.group && inf.group.indexOf("cross-") === 0)) {
  action = "keep";
```

而 `smart_swap_core.js:56`：

```js
var PRESERVE_CATS = Object.freeze(["clothing","pose","expression","composition","background","style","adult"]);
```

**`clothing` 被列為「永遠保留」**。角色專屬服裝（Cosplay、角色制服）因為在分類層是 clothing，**換角時一定會留下**——即使它是舊角色的衣服。

**根因三：只有兩個 slot 有互斥規則。**
`tag_semantics.js:45` 的 `SLOT_DEFS` 只有 `eye_color` 與 `hair_color`。所以：

- `black hair`（舊角色）遇到目標角色沒有明確 hair_color 錨點 → 無互斥資訊 → `smart_swap_core.js:426` 判定「通用外觀特徵，不一概而論；保留來源」。
- `school uniform`（舊角色專屬服裝）→ clothing → 永遠保留。

**真實案例**（對正式歷史紀錄 `ac9247d6e509caf7aad79459` 跑真正的 planner，目標角色 `target char`、錨點特徵 `red eyes`）：

```
autoApplicable: true   （沒有阻擋原因）
counts: { keep: 34, add: 1, replace: 0, review: 0, unknown: 0 }
```

**替換 0 項、保留 34 項**，其中包含：

| 標籤 | 分類 | planner 理由 |
|---|---|---|
| `black hair` | character | 通用外觀特徵，不一概而論；保留來源。 |
| `short hair` | character | 通用外觀特徵，不一概而論；保留來源。 |
| `boots` | clothing | 預設保留來源的服裝，換角色不覆蓋。 |
| `hood` | clothing | 預設保留來源的服裝，換角色不覆蓋。 |
| `red eyes` | character | 來源已支援的目標特徵，保留且不重複加入。 |
| `target char` | — | 你確認的目標角色啟動詞，加入提示詞。 |

結果：換完之後提示詞裡同時有 **`target char`（新角色）＋ `black hair`＋`short hair`（舊角色外觀）＋ 舊角色服裝**。
這正是「少刪角色標籤」的精確機制。

**另一個硬閘門**：`characterCount !== 1` 直接 block（`smart_swap_core.js` 的 `validateSource`／`planCharacterSwap` 的 blockReasons）。真實歷史中 **35 筆 prompt 同時含 `1girl` 與 `1boy`**，19 筆 sel 同時含兩者 → 這些圖根本無法使用智慧換角。

---

### 2.3 「多了額外的服裝」——服裝沒有 slot，而且觸發詞會自己動手

**現況**：服裝在 `tag_categories.js` 有分類（`clothing`），但**沒有 slot、沒有互斥規則**。`tag_semantics.js:38-41` 的註解明載：

> 目前只支援 eye_color 與 hair_color；hair_length／hairstyle／skin／body／clothing／pose／expression／composition／background／quality 一律不建互斥規則，交給呼叫端保守處理（保留來源）。

**所以「多了額外服裝」有兩個獨立成因**：

#### 成因 A：來源之間沒有衝突偵測（沒有收斂點）

把「哪個來源把服裝標籤塞進來」的路徑逐一列出：

| 來源 | 程式路徑 | 是否有衝突檢查 |
|---|---|---|
| 手選 | `tags.js:1093 addTags()` | 無 |
| WD14 反推 | `app.js:6224 rvApply()` → `Tags.addTags()`；規劃在 `app.js:5855 rvBuildApplyPlan()` | 無（只跳過重複） |
| **LoRA 個人觸發詞** | `app.js:852 loraTokensFromSnapshot()` → `prompt_core.js:65` 的 `lora-trigger` entry → `compose()` | 無（而且**完全繞過 sel**） |
| LoRA 作者建議詞 | `app.js:5395 loraAddAuthorWords()` → 寫回 `triggers` → 同上 | 無 |
| 分類套用（Model B） | `app.js:2315 caPlanApply()` | 只在分類內替換，跨分類無檢查 |
| 跨圖增量組合 | `app.js:2709 cpPlan()` | 只給「同分類」中性提醒 |
| 隨機組合 | `tags.js:1187 applyRandomCombo()` | 無 |

#### 成因 B：LoRA 觸發詞會直接注入服裝詞（真實資料）

正式歷史的 `loras_json` 裡，兩個 LoRA 的觸發詞集合本身就是問題：

**`Amora.safetensors`（32 筆紀錄使用）**
`amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye, single hair bun, mole under eye, mature_female`

- `purple eyes` 與 `blue eyes` **同時存在** → 這就是 32 筆 prompt 同時含兩種眼色的來源；
- `blonde hair` 與 `long hair` 同時存在 → 36 筆；
- `hair ornament` 在 `tag_categories.js` 被歸為 **clothing** → 一個「髮飾」觸發詞等於每次生成都多塞一件服裝。

**`KosekiBijouIL.safetensors`（15 筆）**
`biboo, biboodef, dress, white dress, kimono, japanese clothes, sash, obi, wide sleeves`

- `dress`、`white dress`、`kimono`、`japanese clothes`、`sash`、`obi`、`wide sleeves` **全是 clothing**；
- 真實 prompt 尾端直接出現 `..., biboo, biboodef, dress`，這是觸發詞注入（`prompt_core.js:65` 建立的 `lora-trigger` entry）。

**關鍵程式路徑**：觸發詞繞過了所有「標籤選擇」的流程，直接進入提示詞：

```js
// prompt_core.js:63-71
(Array.isArray(s.loras) ? s.loras : []).forEach(lora => {
  if (!lora || lora.enabled === false) return;
  const words = Array.isArray(lora.personalTriggers) ? lora.personalTriggers : [];
  words.forEach(word => {
    positive.push(entry("lora-trigger", "user", "manual", text, null, order++, {
      lora: String(lora.name || ""), disabled: lora.autoTrigger === false
    }));
  });
});
```

**而且 `noTriggerNeeded` 對提示詞完全無效。**
UI 上的「這個模型不需要觸發詞」只是**提醒開關**：`app.js:648` 的 `loraReminderState()` 用它決定要不要跳提醒，`app.js:4344` 與 `app.js:5220` 用它顯示文字。但 `compose()` 判斷是否注入只看 `autoTrigger === false`。實測 `prompt_core.js:65` 的條件就是 `disabled: lora.autoTrigger === false`。
→ 使用者明明按了「不需要觸發詞」，只要 `autoTrigger` 仍是 true，`dress` 照樣每一張都注入。

---

### 2.4 「歷史圖片標籤」——後端已經能標註，前端完全沒接

**現況**：歷史有兩套，SQLite 是唯一真相：

- `app.js:35` `S.gallery = loadJSON("ui.gallery", [])`；`app.js:36` 註明「完整歷史：SQLite 是唯一真相；ui.gallery 只作為一次性遷移來源保留，不再當歷史顯示來源」。`ui.gallery` 每筆含 `url/filename/seed/w/h/sel/extra/neg/prompt/loras/at`（`app.js:1180-1190`）。
- `history_db.py:146` 的 `generation` 表：`image_id / prompt / neg / extra_raw / sel_json / prompt_model_json / seed / steps / cfg / sampler / ckpt / width / height / loras_json / meta_source / created_at`。本次實測 264 筆。

**後端早就準備好標註能力，前端卻沒有任何一條呼叫**：

- `history_db.py:177` `CREATE TABLE user_meta (image_id, favorite, hidden, tags_json, note, source_label, version, updated_at)`；
- `server.py:2502` `POST /api/history/user-meta`、`server.py:2510` `/api/history/user-meta/reset`；
- `history_db.py:1135 list_images()` 的 SELECT 已 `LEFT JOIN user_meta` 並回傳 `favorite`；
- `history_db.py:1156` 支援 `favorite=True` 篩選。

但 `app.js` 與 `index.html` **完全沒有 `user-meta`、`favorite`、`tags_json` 的任何呼叫**（grep 結果為零）。→ 後端能力＝前端 0 使用。

**缺的三段**：

1. **「標註」缺 UI**：使用者無法對歷史圖加自己的標籤／備註／收藏；後端 API 已在，但沒接。
2. **「搜尋」只搜 prompt 文字，不搜標籤**：`history_db.py:1152` 的 WHERE 只有 `i.filename`、`g.prompt`、`g.extra_raw`。`sel_json`（真正的標籤清單）與 `user_meta.tags_json`／`note` **都不在搜尋範圍**。
3. **「反推結果不回寫歷史」**：`app.js:6224 rvApply()` 把 WD14 候選加進「目前提示詞」就結束，**沒有把反推結果寫回任何歷史紀錄**。所以「我當初是怎麼做出這張圖的」永遠查不到反推來源；歷史裡只留下最終 prompt，來源（手選／反推／LoRA 作者詞）全部不可考（見 2.1 根因三：`origin` 永遠是 `tag-db`）。

**可以做的部分（已存在）**：用歷史標籤再生成是有的（`ui.gallery` 快照含 `sel`／`prompt`；`devtools/history_reuse_test.mjs` 覆蓋），跨圖增量組合與 Model B 也都吃歷史 `sel`。**缺的是「來源可視」與「可標註」**，不是「不能重用」。

---

### 2.5 「智慧換角」——不是沒接上，是資訊不足 + 決策不透明

planner 的輸出分類（`keep / add / replace / review / unknown`）在 UI 上都有呈現（`app.js:3700-3760` 的 `swGroup()`、`swFriendlySummary()`），`.mjs` 測試 47 項全綠。**問題在落差**：

| 落差 | 證據 | 使用者感受 |
|---|---|---|
| **資訊不足**：planner 只知道「分類」與「兩個 slot」，不知道「這張圖的角色是誰」 | `smart_swap_core.js:391-430`：換角色時 character 類只有 `hair_color`／`eye_color` 兩個 slot 有互斥資訊，其餘一律 keep | 「換完角色，舊角色的黑髮短髮還在」 |
| **規則太保守**：`PRESERVE_CATS` 包含 clothing | `smart_swap_core.js:56`、`391` | 「舊角色專屬服裝還在」 |
| **決策不透明**：planner 的 `reason` 是內部字串，UI 再翻譯一次 | `app.js:3556-3580 swItemNote()` 逐條硬編中文說明 | 「它為什麼保留這個？我要不要自己刪？」 |
| **門檻高**：必須人工確認「目標角色身份錨點」＋角色數量必須為 1 | `app.js:3492 swOpen()`、planner blockReasons | 「35 筆含 1girl+1boy 的圖根本不能用」 |
| **待確認項目預設不勾** | `smart_swap_core.js:270-277 selectionFor()`：`defaultSelected === false` 一律不勾 | 「每次都要我逐項重勾」 |

**planner 本身的品質是好的**（有 fingerprint、stale 檢查、四 key 快照＋讀回驗證＋補償式回復，`app.js:3880-3990`）。問題是它**沒有足夠的語意資訊可依**。

---

### 2.6 「LoRA 觸發詞」——與融合／換角會互相打架

**觸發詞的現況機制**：

| 機制 | 位置 | 行為 |
|---|---|---|
| 快照保存 | `app.js:839 loraSnapshot()` | 保存 `personalTriggers`、`autoTrigger`、`noTriggerNeeded`（即使 autoTrigger 關閉也保存，以便還原） |
| 注入判斷 | `app.js:852 loraTokensFromSnapshot()` | 只看 `autoTrigger === false` 就跳過；跨 LoRA 以正規化文字去重（`seen` Set），保持第一次出現順序 |
| 實際進入 prompt | `prompt_core.js:63-71` | 每個 `autoTrigger !== false` 的 LoRA 的每個觸發詞都成為 `lora-trigger` entry |
| 去重 | `prompt_core.js:139-146` | compose 層再以正規化文字去重（tag 先、freetext 次、lora trigger 最後）→ 觸發詞與同名標籤重複時**標籤版本勝出**，觸發詞被丟掉 |
| `noTriggerNeeded` | `app.js:648/4344/5220/5600` | **只影響提醒顯示，不影響注入** |
| `adoptionRecords` | `app.js:721-723`、`761` | 記錄「哪些作者建議詞已被採用」的稽核軌跡，供遷移與審核用；不影響 prompt |
| 作者建議詞 | `app.js:5395 loraAddAuthorWords()` | 使用者按下「加入」才寫進 `triggers`（=個人觸發詞）→ **從此會被自動注入** |

**與融合／換角打架的具體路徑**：

1. **觸發詞不受換角控制**：智慧換角只改 `sel` 與 `ui.extra`（`app.js:3932-3939` 的四 key 快照：`sel`、`ui.extra`、`ui.loras`、`ui.loras.migrationBackup`）。舊角色的 LoRA 與其觸發詞**原封不動留在 `ui.loras`** → 換成新角色後，舊角色的 `biboo`／`amora` 觸發詞照樣注入提示詞。
2. **觸發詞製造的服裝，換角也不會清掉**：`dress`、`kimono` 是觸發詞（不在 `sel` 內），所以 `buildSel()` 重建 `sel` 時根本看不到它們 → 舊角色帶來的服裝永遠留在最終 prompt。
3. **觸發詞的內部矛盾無人處理**：`Amora` 同時帶 `purple eyes` 與 `blue eyes`，這組矛盾在觸發詞集合內部，`compose()` 只會把兩個都送出。
4. **歷史重用會把觸發詞一起帶回來**：`app.js:2001-2003` 歷史還原時寫回 `triggers`／`autoTrigger`／`noTriggerNeeded`，所以重用一張舊圖會把當時的觸發詞一起帶回來；且當時 `autoTrigger=false` 的 LoRA 現在也是 false（`loraSnapshot()` 保留原值）→ 重用後提示詞與原圖不一致。

---

## 3. 基礎設計：路要怎麼鋪

### 3.0 現況的分層（問題出在這張圖的斷裂處）

```mermaid
flowchart LR
  A1[手選標籤] --> B[sel: {t,w}]
  A2[WD14 反推] --> B
  A3[分類套用 Model B] --> B
  A4[跨圖增量組合] --> B
  A5[LoRA 觸發詞] --> C[prompt model lora-trigger entry]
  A6[LoRA 作者建議詞] --> C
  B --> D[derivePromptModel<br/>origin 一律 tag-db]
  C --> D
  D --> E[PromptComposer.compose<br/>只有去重，沒有衝突偵測]
  E --> F[送進 ComfyUI 的 prompt]
  G[History sel_json] -.只存 t,w，來源不可考.-> B
```

**斷裂點有三處**：① `sel` 沒有來源；② `compose()` 不做收斂；③ 觸發詞繞過 `sel` 直接進 prompt。

### 3.1 主張一：每個標籤都要帶「來源與歸屬」，但**不改** localStorage 契約

現在的標籤只有 `{t, w}`（`tags.js` 的 snapshot／restore 格式）。**在記憶體與提示詞模型層**擴充成：

```js
// 記憶體／PromptEntry 層（不落地到 sel key）
TagEntry = {
  t: "school uniform",        // 英文標籤（不變）
  w: 1,                       // 權重（不變）
  src: "user" | "wd14" | "lora-trigger" | "lora-author" | "history" | "combo",
                            // 來源：誰把這個標籤放進來的
  owner: null | "char1" | "char2",  // 歸屬角色（多角色／融合時）
  slot: null | "hair_color" | "eye_color" | "apparel_top",
                            // 語意槽位（可為 null＝尚未建模）
  conf: 1.0,                  // 置信度 0–1（觸發詞／反推低，手選高）
  state: "active" | "shadowed" // 是否已套用（shadowed＝被衝突壓下但保留）
}
```

**落地策略（重要）**：
- **`sel` key 的格式完全不變**（`{t,w}` 陣列）。這是硬性契約。
- 來源資訊放在**兩個已經存在的落點**：
  1. **`ui.tagmeta`（新 key，附加式）**：`{ "<normalized tag>": {src, owner, conf, at} }`，可隨時丟棄，不影響任何既有功能；
  2. **`prompt_model_json`（既有欄位，`history_db.py:158`）**：`prompt_core.js` 已經有 `origin` 欄位，只是從沒被填過。修正後歷史裡就能分辨「這是反推來的」。
- `sel` 還原時若找不到對應 `ui.tagmeta`，來源視為 `user`（相容既有資料）。

**為什麼值得做**：沒有 `src`，收斂層就無法做「LoRA 觸發詞 vs 我自己選的服裝」這種判斷；沒有 `owner`，多角色融合就無法知道標籤屬於誰。這兩件事是「智慧」的最低門檻。

### 3.2 主張二：**唯一的收斂點**放在 `PromptComposer.compose()`，但**不自動刪東西**

`compose()` 已經是全專案唯一的提示詞組裝入口（`app.js:384 composeCurrentPrompt()` → `app.js:391`）。這是極好的位置——**不需要新增第二條管線**。

升級方式：

```js
compose(model, options) => {
  pos, neg, posHash, entries, snapshotEntries, effective, ...
  + conflicts: [ { kind, level, tags:[...], why, suggestion } ],  // 新增欄位
  + effective 順序不變（相容）
}
```

**關鍵設計決定：conflicts 只「回報」不「刪除」。**
理由：目前所有規則的保守程度都不夠高（見 2.2、2.3），自動刪標籤會製造新的「東西不見了」驚嚇，反而更不可預測。**第一階段只提示，第二階段才允許使用者一鍵採納建議**。

衝突分級：

| level | 類型 | 判斷來源 | 例 |
|---|---|---|---|
| `hard` | 同 slot 互斥 | `TagSemantics` slot（eye_color／hair_color） | `purple eyes` + `blue eyes` |
| `hard` | 角色旗標互斥 | 新增規則 | `censored` + `uncensored`、`1girl` + `1boy` |
| `soft` | 同服裝槽 | 新增 apparel group 規則 | `school uniform` + `black dress` |
| `soft` | 觸發詞與手選衝突 | `src` 比較（LoRA 觸發詞 vs user） | LoRA 的 `dress` vs 我選的 `kimono` |
| `info` | 同分類並存 | 分類 | 既有 `CP_SAME_CAT_NOTE` |

### 3.3 主張三：互斥規則**分兩層**，不要用同一種機制處理角色特徵與服裝

- **角色特徵（髮色、眼色、髮長）→ 硬互斥 slot**。理由：同一角色不可能同時有藍眼與紫眼，錯了就是錯的。現有 `tag_semantics.js` 的 slot 機制已經對，只需擴充 `hair_length` 等 slot（**新增 slot 屬語意資料變更，必須 bump `version()`**，舊預覽自動失效，這條防護已經存在：`app.js:3471`、`smart_swap_core.js:625`）。
- **服裝 → 軟互斥「服裝槽（apparel group）」**，不是硬互斥。理由：服裝可以疊穿（襪子＋鞋＋外套＋圍巾），但「一套制服」與「另一套制服」不該同時出現。做法：**不逐詞定義互斥**，而是把 clothing 分成幾個「組（top / bottom / outer / legwear / footwear / headwear / accessory…）」，同一組內有多個「套裝級」標籤時提示。
- **角色專屬服裝（如 `2b (nier:automata) (cosplay)`）→ 需要角色歸屬旗標**。`tag_categories.js:986` 把這類詞歸為 clothing，所以「換角色時保留服裝」與「不要留下舊角色專屬服裝」直接衝突——這是**分類粒度不足**，不是規則錯。解法：新增「角色專屬（character-exclusive）」旗標，優先於 PRESERVE_CATS。

> 這一條需要作者決策（見第 6 節 Q2／Q3）。

### 3.4 主張四：換角／融合／歷史重用**共用同一套「來源標記 ＋ 決策紀錄」**

現況有**三套並行的候選／決策模型**：

| 模型 | 位置 | 決策欄位 |
|---|---|---|
| Model B（分類替換） | `app.js:2264 caBuildCandidates()` / `app.js:2315 caPlanApply()` | `side / group / checked` |
| 增量組合 | `app.js:2709 cpPlan()` | `group / ambiguous / sameCat / checked` |
| 智慧換角 | `smart_swap_core.js:322 planCharacterSwap()` | `action / side / traitSource / authorSource / change / selected` |

三套都只輸出「最終要寫什麼」，**沒有留下「為什麼這樣決定」的紀錄**。使用者看到的是結果，不是決策。

統一模型（純資料層，可放在新檔 `decision_core.js`）：

```js
DecisionItem = {
  id: "stable-hash",
  action: "replace" | "add" | "remove" | "keep" | "review" | "unknown",
  t: "school uniform",            // 涉及的標籤
  from: {t, w} | null,            // 來源側
  to: {t, w} | null,              // 目標側
  source: "user" | "history" | "wd14" | "lora-trigger" | "lora-author" | "combo",
  reason: "與你選的制服同屬一套服裝",   // 白話，直接顯示
  slot: "apparel_top" | null,
  conflict: {kind, level, with:[...]} | null,
  confidence: 1.0,
  defaultApplied: true|false
}
```

三個 planner 都輸出這個形狀，UI 也只需要**一套呈現元件**（目前三個 modal 的勾選邏輯重複度很高）。這同時解決 2.5 的「決策不透明」。

### 3.5 主張五：LoRA 觸發詞**降級成「來源標記的一種」**，不再繞過標籤池

- 觸發詞進入同一個標籤池，標 `src: "lora-trigger"`、`conf: 0.6`、`owner: 目標角色`。
- 注入與否由**收斂層**決定，而不是無條件附加：
  - 若觸發詞與使用者已選的標籤**硬互斥** → 提示並讓使用者選；
  - 若觸發詞是服裝類且與已選服裝同組 → 提示（「這個 LoRA 的觸發詞 `dress` 會蓋掉你的服裝」）；
  - 若觸發詞是角色識別詞（`amora`）→ 照常注入，但帶上來源標記，換角時可以被納入決策。
- `noTriggerNeeded` **真正生效**：設為 true 時，即使 `autoTrigger` 為 true 也不注入（這是行為變更，需要作者同意，見第 6 節 Q4）。
- 換角時，**舊角色 LoRA 的觸發詞也要進入決策清單**（現在完全不在 `sel` 裡，所以 planner 看不到）。

### 3.6 管線分層（目標態）

```mermaid
flowchart LR
  subgraph S1[來源層 · 只記錄，不決定]
    U[手選] ; R[WD14 反推] ; LT[LoRA 觸發詞] ; LA[LoRA 作者詞] ; H[歷史 sel] ; C[隨機組合]
  end
  S1 --> P[TagEntry 池<br/>t,w,src,owner,slot,conf]
  subgraph S2[決策層 · 產生 DecisionItem，不直接寫入]
    SW[智慧換角 planner] ; CP[增量組合 planner] ; CA[分類套換 planner]
  end
  P --> SW & CP & CA
  SW & CP & CA --> D[DecisionItem 清單<br/>統一格式 + 白話理由]
  D --> V[預覽 UI（單一元件）<br/>接受 / 取消 / 改選]
  V --> W[套用：只寫 sel / ui.extra / ui.loras]
  subgraph S3[收斂層 · 唯一出口]
    M[derivePromptModel<br/>填入真正的 origin] --> X[compose + conflict 偵測]
  end
  W --> M
  X --> G[送 ComfyUI 的 prompt + conflicts 清單]
  X --> HIST[歷史：sel_json + prompt_model_json<br/>source 標記一併保存]
```

**分層原則**：

1. **來源層只負責「記錄你是誰」**，不決定去留（觸發詞例外，它目前越權了 → 主張五修正）。
2. **決策層只產生建議**，一律經過預覽；不直接寫 localStorage（維持現有「預覽 → 確認 → 交易寫入 → 讀回驗證」的安全慣例）。
3. **收斂層是唯一出口**，所有路徑（手動、換角、融合、歷史重用）最終都經過它，因此衝突偵測只需要實作一次。
4. **歷史保存時保存來源**，未來才能做「這張圖是怎麼組出來的」。

---

## 4. 分階段落地

對齊 `代辦項目.md` 第 7 節（先補真實驗收、再改善日常 UI/UX、最後才做便利管理）與第 8 節（每個功能九項驗收）。**第一階段刻意小**，不重寫架構。

### 第一階段：立刻降低錯誤率的最小改動（不改資料格式、不改 UI 主流程）

**要改的檔案**

| 檔案 | 改動 |
|---|---|
| `prompt_core.js` | `compose()` 新增 `conflicts` 回傳欄位（純新增，不改既有欄位語意）；新增純函式 `detectConflicts(entries)` |
| `tag_semantics.js` | 新增 `conflictGroups` 資料表：**不**新增互斥 slot；新增 apparel 組的「軟互斥」規則（可先只做「同時存在兩套以上制服級服裝」的最小規則） |
| `app.js` | `generate()` 在送出前呼叫 `detectConflicts()`；若有 hard 衝突 → **在生成前顯示白話警告並要求使用者確認**（沿用既有 confirm 模式）；LoRA 清單的觸發詞依 `TagCategories` 標示「此觸發詞屬服裝／角色類」；把 `noTriggerNeeded` 與 `autoTrigger` 的語意對齊（需作者同意才改行為） |
| `devtools/prompt_core_test.mjs` 等 | 新增純資料層測試：眼色互斥、censored/uncensored、1girl+1boy、服裝組、觸發詞 vs 手選 |

**預期解決**：2.1（融合時提示衝突）、2.3（額外服裝看得見）、2.6（觸發詞的服裝影響看得見）。
**不解決**：2.2（角色標籤沒刪掉，需要決策層改規則）、2.4（歷史標註 UI）。

**驗收方式（對齊第 8 節與第 13 節）**

1. 純資料層：`node devtools/prompt_core_test.mjs`、`node devtools/tag_semantics_test.mjs`、`node devtools/smart_swap_core_test.mjs` 全綠。
2. **離線回歸（本次已建立的方法）**：用正式歷史 DB 的 264 筆 prompt 離線重算，產出「今天會產生幾筆 hard 衝突」的基準值 → 目標：**生成前警告覆蓋率 100%**（32＋24＋35＝至少 91 筆在送出前被提示）。
3. 真實產圖（待 ComfyUI 可用）：跑 **G4「同角色不同服裝」** 與 **G8「三張圖混合素材」**，記錄「生成前的 Prompt、Negative、Checkpoint、LoRA／權重、seed」與「生成後是否達成保留項目」（第 13 節要求）。**G8 目前沒有可用功能，必須等第二階段**；第一階段以 G4 為準。
4. 失敗退化：WD14／Civitai 不可用時基本生圖不受影響（本次新增的只是「生成前提示」）。

### 第二階段：來源標記 ＋ 決策紀錄（統一 planner）

**要改的檔案**：新增 `decision_core.js`（純資料層）、`tag_semantics.js`（擴充 slot：`hair_length` 等）、`smart_swap_core.js`、`app.js`（`caBuildCandidates`／`cpPlan` 改輸出 DecisionItem）、`tags.js`（記憶體層 `TagEntry`，**不動 localStorage 的 `sel` 格式**）、`server.py`／`history_db.py`（`prompt_model_json` 填入真正的 origin；`ui.tagmeta` 新 key 由前端管理）。

**預期解決**：2.2（角色標籤正確增刪）、2.5（決策透明）、2.1（融合有真正模型）。
**驗收**：**G1／G2／G4**（第 13 節建議順序的前三項）+ `devtools/smart_swap_ui_test.mjs`、`devtools/history_compose_*_test.mjs` 全綠；重跑真實歷史離線基準，hard 衝突提示必須在第二階段後**由使用者採納而收斂**（筆數下降），而不只是被提示。

### 第三階段：歷史標註 ＋ 便利管理

**要改的檔案**：`app.js`／`index.html`（接 `/api/history/user-meta`：收藏／自訂標籤／備註）、`history_db.py`（搜尋加入 `sel_json` 與 `user_meta.tags_json`／`note`）、`server.py`（反推結果可回寫歷史）。
**預期解決**：2.4。
**驗收**：`devtools/history_api_test.py`、`devtools/history_search_test.py`、`devtools/history_reuse_test.mjs`；真實歷史「用標籤再生成」往返一次。
**前置**：第 5 節「不採用」清單裡的「歷史圖片收藏／標記」原本是「待決策」，此階段需作者點頭（見 Q6）。

---

## 5. 不做什麼（暫緩與理由）

| 不做 | 理由 |
|---|---|
| 不改 Model B 語意（歷史基底、未勾選保留） | 已確認的產品決策（`代辦項目.md` 第 2.2、6 節） |
| 不改 `sel`／`combos`／`adult`／`showEn`／`ui.*` 的 key 與格式 | 資料格式契約硬約束；使用者已存資料不可失效 |
| 不刪、不改寫既有歷史資料 | 舊紀錄缺 `sel`／`prompt_model` 時應誠實提示，不可猜測補造（第 6 節） |
| 不自動刪除衝突標籤（第一階段只提示） | 現有規則的保守度不足以支持自動刪除；先讓使用者看見，再談採納 |
| 不建角色資料庫／角色關係編輯器／分鏡編輯器 | 未證明必要；會把本機輕量工具推向重型工作流系統（第 6 節） |
| 不做多角色同時換角的完整 UI | 現有 `characterCount !== 1` 的閘門先維持；多人場景先用「手動指定保留哪一組」處理 |
| 不引入框架、build step、外部 CDN、外部字型 | 專案硬性規範 |
| 不做 Civitai 模型下載／OAuth／雲端／遠端 ComfyUI | 代辦第 6 節已列為不採用 |
| 不動 `noTriggerNeeded` 的既有資料欄位格式 | 只可能改變它的**語意**，不改格式；語意變更需作者同意（Q4） |
| 不在本階段做批次標註／收藏瀏覽 | 待第三階段且需真實使用頻率佐證 |

---

## 6. 殘餘風險與需要作者決定的點

**需要作者決策（會改變設計方向）**

- **Q1｜要不要強制「目標角色錨點」？** 目前換角必須人工確認目標角色名與特徵（`smart_swap_core.js` 的 `readAnchor`）。若強制，流程更安全但更煩；若不強制，planner 只能保守保留（現在的行為）。
- **Q2｜角色專屬服裝在換角時要不要移除？** `PRESERVE_CATS` 現在一律保留 clothing。若要移除，需要新增「角色專屬（character-exclusive）」旗標（例如 `xxx (cosplay)`、角色制服），而 `tag_categories.js` 目前只分到 clothing，旗標要另建。
- **Q3｜服裝要不要「一組只能一套」的軟互斥？** 若要，必須決定 apparel 組的切法（top／bottom／outer／legwear／footwear／headwear／accessory）與哪些詞算「套裝級」。作者不點頭就不做，避免誤擋疊穿。
- **Q4｜LoRA 觸發詞的注入策略**：①維持現狀（無條件注入）；②服裝類觸發詞改為提示不注入；③`noTriggerNeeded` 真正停止注入。②③會改變生成結果，屬行為變更。
- **Q5｜角色錨點要不要變成硬性要求？** 例如「同一張圖只能有一個角色錨點」；以及多角色圖（1girl+1boy）是否要支援「替換其中一位」。
- **Q6｜歷史標註要不要做 UI？** 後端 `user_meta`（收藏／標籤／備註）已存在但前端未接；代辦第 5 節原列為「待決策」。

**殘餘風險**

| 風險 | 影響 | 緩解 |
|---|---|---|
| 新增 `ui.tagmeta` 這條 localStorage key | 使用者資料增加、可能被清 | 附加式設計，缺失時退回 `src=user`；不影響任何既有功能 |
| 擴充 `tag_semantics` 的 slot | 舊的換角預覽失效 | `version()` 必須 bump，既有 stale／fingerprint 防護會自動作廢舊預覽（`app.js:3471`） |
| 生成前警告造成「煩」 | 使用者忽略警告 | 只顯示 hard 衝突；soft 只在預覽面板顯示；可選「本設定不再詢問」 |
| 第一階段只是提示，不會自動修正 | 錯誤率下降幅度有限 | 以真實歷史離線基準量化效果，若不足再進第二階段的採納式收斂 |
| 未來若改變觸發詞注入語意 | 既有歷史的 prompt 與新 prompt 不可比 | 觸發詞來源標記化後，歷史裡可分辨；不回寫既有紀錄 |
| 真實產圖尚未驗收 | 上述所有結論僅有程式碼與歷史資料證據 | ComfyUI 恢復後，依第 13 節 G1／G2／G4／G8 補驗收並更新本文件 |

---

## 附錄 A：本次實際執行的證據

**執行的測試（純資料層，不連服務、不碰正式資料）**

```
node devtools/smart_swap_core_test.mjs   → 47 core tests passed
node devtools/prompt_core_test.mjs       → 6 prompt core tests passed
node devtools/tag_semantics_test.mjs     → 23 tag semantics tests passed
```

**真實歷史資料唯讀分析**（`%LOCALAPPDATA%\SidSimpleUI\history.sqlite3` 的副本，264 筆）

- 同時含 `purple eyes`＋`blue eyes`：32 筆
- 同時含 `blonde hair`＋`long hair`：36 筆
- 同時含 `censored`＋`uncensored`：24 筆
- 同時含 `1girl`＋`1boy`：35 筆
- 含 `, dress`（KosekiBijouIL 觸發詞注入）：11 筆
- 含 ≥2 個 clothing 類標籤：27 / 88 筆（有 sel 的紀錄）
- LoRA 觸發詞集合本身即含互斥詞：Amora（purple eyes＋blue eyes）、KosekiBijouIL（dress＋white dress＋kimono＋japanese clothes＋sash＋obi＋wide sleeves）

**以真實程式碼重現的三段行為**

1. 跨圖增量組合：7 個服裝標籤全部預設勾選、只有「同分類」中性提示、最終 prompt 含 14 個服裝詞。
2. 智慧換角 planner：真實紀錄 `ac9247d6e509caf7aad79459` → replace 0／add 1／keep 34，舊角色 `black hair`、`short hair`、`boots`、`hood` 全數保留。
3. `compose()` 的回傳欄位：`pos,neg,posHash,entries,snapshotEntries,effective,negativeEntries,effectiveNegative,negativeParse` — **沒有任何衝突相關欄位**。

**未能取得的證據**：真實產圖（ComfyUI 未啟動，8188／7860 拒絕連線）。本文件沒有任何編造的生成結果。

**本次未修改的東西**：所有產品程式碼、`sel`／`combos`／`adult`／`showEn`／`ui.*` 的 key 與格式、正式 `history.sqlite3`、正式服務程序。分析腳本位於 repo 之外的 `C:\ComfyUI\tmp\diag\`。
