# Smart Character Swap：標籤基礎盤點與特徵衝突調查

- 日期：2026-12-04（Asia/Taipei）
- 任務性質：**唯讀調查 + 設計分析**。本輪只新增本報告一份檔案，未修改任何既有程式碼、測試、文件、標籤資料或使用者資料。
- Repo：`C:\ComfyUI\simple_ui`
- 產出：本報告（`devtools/reports/smart-character-swap-tag-foundation-investigation-2026-12-04.md`）
- 未執行：Git 寫入、正式服務啟停、生圖、瀏覽器操作、localStorage／Prompt／LoRA／歷史資料修改、模型或圖片異動、外部 AI 服務整合。

---

## 1. 任務目標與範圍

### 1.1 目標

為 Sid-simple-ui 建立一套**可共用的標籤語意基礎**，並釐清 Smart Swap 為何會同時保留互斥的角色特徵。

具體案例（任務書指定）：

- 原圖標籤：`blue eyes`
- 目標 LoRA 觸發詞：`purple eyes`
- 預期結果：移除 `blue eyes`、加入 `purple eyes`，其他不衝突的原圖標籤保留。

### 1.2 範圍

| 段落 | 內容 | 本報告章節 |
|---|---|---|
| A | 現有標籤分類、來源、正規化、套用與衝突處理盤點 | §5、§6 |
| B | 屬性／值／互斥關係的表達能力 | §6.3、§9 |
| C | 標籤來源與可信度 | §7 |
| D | Smart Swap 完整資料流與根因 | §8 |
| E | 建議的最小可行基礎設計 | §9 |
| F | 測試規劃 | §10 |

### 1.3 方法

- 讀取 `C:\ComfyUI\AGENTS.md`、`simple_ui\AGENTS.md`、`smart_swap_core.js`、`app.js`（Smart Swap 與 LoRA 區段）、`tags.js`、`tag_categories.js`、`dict.js`、`prompt_core.js`、`history_db.py`（僅讀取相關欄位）。
- 讀取 Smart Swap 相關既有報告：`smart-character-swap-safety-ux-diagnosis-2026-12-04.md`、`smart-character-swap-safe-apply-ux-redesign-2026-12-04.md`、`smart-character-swap-safe-apply-review-fixes-2026-12-04.md`（檔名與任務書一致，無需替換）。
- 以 `vm` 載入真實 `tag_categories.js` + `smart_swap_core.js`，對四種輸入組合跑出**實測** planner 輸出（§8.4）。
- 執行既有低風險測試建立基準（§4）。

### 1.4 文件與程式碼不一致處（以程式碼為準）

| 主題 | 文件說法 | 實際程式碼 |
|---|---|---|
| 腳本載入順序 | `simple_ui\AGENTS.md` §2 列 `dict.js → prompt_core.js → tags.js → tag_categories.js → lora_migration.js → app.js`，未列 `smart_swap_core.js` | `index.html:462-468` 實際有 `<script src="/smart_swap_core.js">`（在 `lora_migration.js` 之後、`app.js` 之前）。**文件漏列一個正式載入的模組** |
| Smart Swap 模組 | 同上 §4 表格未列 `smart_swap_core.js` 的職責與 `window.SmartSwapCore` API | 實際存在且已被 `app.js` 依賴 |
| `devtools/LESSONS.md` | 任務書列為必讀 | **檔案不存在**（`devtools/**/LESSONS.md` glob 無命中）。依指示未建立 |
| 來源標籤的類別 | `tag_categories.js` 把 `blue eyes` 歸 `character` | `tags.js` 的前端 CATS 把 `blue eyes` 歸「臉&表情」。兩套分類對同一標籤給出不同類別（詳見 §6.1） |

---

## 2. 開始時 Repo／Branch／HEAD／Remote／Git status

> 依指示重新確認，未假設任何先前狀態仍然有效。

`
Repo   : C:\ComfyUI\simple_ui
Branch : main   （追蹤 origin/main）
HEAD   : 17ab0d04a41c98cf58400dafa88c6ad852350798
Remote : origin  https://github.com/Sid-1996/sid-comfyui-simple-ui.git (fetch & push 同址)
Status : ## main...origin/main [ahead 4]
`

最近 5 筆 commit：

`
17ab0d0 feat(history): add incremental multi-image composition
afbd60d docs: modernize project and developer guides
1a93279 fix: improve control panel status reporting
01f6e77 feat: add history library and LoRA recovery flows
b9c25d0 docs: record git cleanup push verification
`

**已存在的 tracked 修改（7 個，本輪未動）**

`
 M app.css
 M app.js
 M devtools/README.md
 M devtools/reports/README.md
 M history_db.py
 M index.html
 M tags.js
`

**已存在的 untracked（60 個，本輪未動）** — 節錄與本任務相關者：

`
?? smart_swap_core.js                      ← Smart Swap 核心模組，尚未進版控
?? devtools/smart_swap_core_test.mjs        ← 核心測試，尚未進版控
?? devtools/smart_swap_ui_test.mjs          ← UI 測試，尚未進版控
?? devtools/tags_selection_api_test.mjs
?? devtools/category_apply_test.mjs
?? devtools/category_apply_compat_test.mjs
?? devtools/category_apply_ui_test.mjs
?? devtools/reports/smart-character-swap-*.md   （15 份既有報告）
?? 代辦項目.md
`

> **風險觀察**：整個 Smart Swap 功能（`smart_swap_core.js` 與兩支測試）目前是 **untracked**。這代表它們不在 git 的保護之下，任何一次 `git clean`／`checkout`／`stash -u` 都可能直接消失。此點與本任務無關，但值得在實作前先決定是否納管。

---

## 3. CodeGraph 狀態

`
Project: C:\ComfyUI\simple_ui
Files: 72   Nodes: 2,706   Edges: 11,594   DB: 15.02 MB
Backend: node:sqlite (full WAL)   Journal: wal

Nodes by Kind:  function 998 | constant 458 | import 398 | method 383 | variable 320 | class 80 | file 69
Files by Language: javascript 42 | python 27 | yaml 3

[OK] Index is up to date
`

索引涵蓋 `smart_swap_core.js`（本次查詢結果準確，可信）。本輪為唯讀任務，未執行 `codegraph sync`（`index` 會整份重建，屬寫入衍生索引；任務明令唯讀）。

> 對照：`smart-character-swap-safety-ux-diagnosis-2026-12-04.md` 記錄的是 71 files / 2,669 nodes / 11,229 edges。本次數字略高，與其後新增的 history 與 swap 相關檔案一致。

---

## 4. 測試基準與結果

調查前基準（全部為低風險：不開瀏覽器、不連正式服務、不佔 GPU）：

| 測試 | 結果 |
|---|---|
| `devtools/smart_swap_core_test.mjs` | **27/27 pass**（exit 0） |
| `devtools/smart_swap_ui_test.mjs` | **64/64 pass**（exit 0） |
| `devtools/category_apply_test.mjs` | **28/28 pass**（exit 0） |
| `devtools/category_apply_compat_test.mjs` | **10/10 pass**（exit 0） |
| `devtools/tags_selection_api_test.mjs` | **11/11 pass**（exit 0） |
| `devtools/prompt_core_test.mjs` | **6/6 pass**（exit 0） |
| `devtools/lora_core_test.mjs` | **37/37 pass**（exit 0） |
| `devtools/prompt_integration_contract_test.mjs` | pass（exit 0） |

語法檢查（全部 exit 0）：`app.js`、`tags.js`、`dict.js`、`tag_categories.js`、`prompt_core.js`、`lora_migration.js`、`smart_swap_core.js`。

**基準結論**：現有測試全綠，沒有「本來就紅」的既有問題。本報告提出的改動可在乾淨基準上做前後對照。

> 未執行（刻意）：`wd14_*_test.*`（需本機 WD14 venv、部分會真實反推或 GPU 生圖）、`lora_ui_test.mjs` / `phase1_*.mjs`（需起 mock 服務或連正式 7860）、`history_*_test.*` 中會起臨時 server 的項目。本輪不需要。

---

## 5. 現有標籤系統實際架構

### 5.1 全景：目前有 **四套** 分類／分桶機制，彼此不共用資料

| # | 機制 | 位置 | 粒度 | 用途 |
|---|---|---|---|---|
| **S1** | 前端標籤庫 `CATS` | `tags.js:9-23` | 中文分類 14 個 | UI 分頁顯示、使用者選取、隨機配對的基礎 |
| **S2** | WD14 分類表 `MAP` | `tag_categories.js:10998` 起 | 10 個英文分類 | `TagCategories.of()`／`has()`；Category Apply 與 Smart Swap 的分類依據 |
| **S3** | 隨機配對的 slot／family | `tags.js:638-646`、`buildPools()` `tags.js:659-682` | 14 個互斥 pool + 2 組排除對 | 只服務 `applyRandomCombo()` |
| **S4** | Smart Swap 互斥 slot | `smart_swap_core.js:59-80` | 3 個 slot（hair_color / eye_color / hair_length） | 只服務 `planCharacterSwap()` |

另有兩個輔助資料源：

- `dict.js`：中文 → 英文對照（`window.Dict.tr()`），**不帶屬性資訊**。
- `prompt_core.js`：`ORIGINS = new Set(["tag-db","author-local","author-civitai","wd14","freetext","manual","default"])` —— **專案裡唯一既有的「來源」列舉值**，目前只用在 PromptModel 的 entry 上，Smart Swap 未採用。

### 5.2 S1：前端標籤庫 `CATS`（`tags.js:9-23`）

結構是 `["中文分類名", "tag:中文|tag:中文|…"]` 的二維陣列，共 14 個靜態分類：

`
常用 / 人物 / 頭髮 / 臉&表情 / 服裝 / 配件 / 動作 / 構圖&光影 / 場景 / 風格
成人向 / 成人·身體服裝 / 成人·動作 / 成人·R18
`

執行期另有 3 個動態分類由 `ensureLearnedCategory()`（`tags.js:711+`）加入：`已學習·一般 / 已學習·正向 / 已學習·負面`。

幾個結構性事實：

- 同一分類內混裝**多種屬性**。例如「頭髮」同時裝：髮長（`long hair`、`short hair`、`medium hair`、`very long hair`）、髮型（`twintails`、`bob cut`）、髮色（`black hair`…`purple hair`）、髮飾（`hair ribbon`、`hairband`、`hair flower`）。
- 「臉&表情」同時裝表情（`smile`、`blush`）、眼色（`blue eyes`、`purple eyes`）、瞳孔（`red pupils`）、睫毛、嘴唇、眉毛。
- 「人物」同時裝角色身份（`maid`、`witch`、`virtual youtuber`）、種族／年齡（`elf`、`petite`）、身體部位（`collarbone`、`soles`、`toes`）、身材（`flat_chest`）、以及具名角色（`usada pekora (1st costume)`）。
- 命名風格混雜：`long hair`（空格）與 `cat_girl`、`grey_hair`、`mole_under_eye`、`black_hairband`、`v-shaped_eyebrows`、`hair_between_eyes`（底線）並存；另有 `low_leg_panties`、`oral/fellatio`、`pussy/vaginal` 這類**斜線同義別名**寫法。
- 中文譯名有缺漏與重複：`collarbone:collarbone`、`mole:mole`、`soles:soles`、`jewelry:jewelry`、`shirt:襯衫` 與 `white shirt:白襯衫` 並存；「動作」分類的譯名混用繁體與簡體（`navel:肚臍`、`thighs:大腿`）。

### 5.3 S2：WD14 分類表（`tag_categories.js`）

`js
const CATEGORIES = Object.freeze({
  character: "角色特徵", clothing: "服裝配件", body: "人物設計",
  pose: "姿勢動作", expression: "表情視線", composition: "畫面構圖",
  background: "背景場景", style: "畫風品質", adult: "成人內容", other: "其他",
});
`

實際筆數（以 grep 計數同一檔案內的分類賦值）：

| 分類 | 筆數 | 佔比 |
|---|---:|---:|
| character | 3,216 | 29.3% |
| clothing | 2,472 | 22.6% |
| **other** | **2,554** | **23.3%** |
| body | 737 | 6.7% |
| background | 644 | 5.9% |
| pose | 516 | 4.7% |
| adult | 425 | 3.9% |
| expression | 164 | 1.5% |
| style | 141 | 1.3% |
| composition | 90 | 0.8% |
| **合計** | **10,959** | |

關鍵 API（`tag_categories.js:10988-11008`）：

`js
function norm(value) { return String(value||"").toLowerCase().replace(/[_\s]+/g," ").trim(); }
function of(tag) { return MAP[norm(tag)] || "other"; }
function has(tag) { return Object.prototype.hasOwnProperty.call(MAP, norm(tag)); }
window.TagCategories = Object.freeze({ categories: CATEGORIES, of, has });
`

- `of()` 對**不在表內**的詞回 `"other"`；`has()` 才分辨「在表內」與「不在表內」。
- Smart Swap 用 `has()` 區分 `unknown`（原樣保留）與 `other`（已知但非角色分類，保留）—— 語意上是對的。

### 5.4 S3：`tags.js` 的隨機配對 slot（`tags.js:638-682`）

這是**專案裡最早的「互斥概念實作**，但只服務隨機配對，且完全沒被 Smart Swap 沿用：

`js
const HAIR_COLORS = ["black","brown","blonde","silver","white","pink","blue","red","purple","green","gradient","multicolored"];
const HAIR_ORNAMENT = ["hair ribbon","hairband","hair flower","hair ornament","black hairband","one side up","single side bun"];
const EYE_COLORS  = ["blue eyes","red eyes","green eyes","purple eyes","yellow eyes","brown eyes","pink eyes","heterochromia"];
const NOT_EYE    = ["closed eyes","half-closed eyes","glowing eyes","sparkling eyes","long eyelashes","delicate eyelashes"];
const FOOTWEAR   = ["thighhighs","pantyhose","stockings","kneehighs","loafers","boots","high heels","sneakers","sandals","barefoot"];
const COMPOSITION= ["full body","upper body","cowboy shot","portrait","close-up","from above","from below","from side","from behind","dutch angle","wide shot"];
const LIGHTING   = ["depth of field","bokeh","lens flare","backlighting","rim light","cinematic lighting","soft lighting","sunlight","dramatic lighting","motion blur", …];
const SCENE_EXCL = [["outdoors","indoors"], ["day","night","sunset","sunrise","dusk"]];
`

`buildPools()`（`tags.js:659-682`）把標籤切成 14 個 pool：`char / hairColor / hairStyle / hairOrna / eyes / face / outfit / acc / foot / pose / comp / light / scene / style`。

特徵：

- **顏色用「關鍵字包含」比對**（`HAIR_COLORS.some(k => n.includes(k))`），不是完整標籤比對。
- `SCENE_EXCL` 是**成對排除表**，與 pool 機制不同型。
- 註解寫得很清楚：「把標籤庫切成互不衝突的 family（一個 family 就是一個 slot）」——這正是本任務 §B 需要的概念，但**沒有被抽成共用資料層**。

### 5.5 S4：Smart Swap 的互斥 slot（`smart_swap_core.js:56-80`）

`js
var PRESERVE_CATS = Object.freeze(["clothing","pose","expression","composition","background","style","adult"]);

var SLOTS = Object.freeze({
  hair_color: Object.freeze([
    "black hair","blonde hair","brown hair","red hair","blue hair","pink hair",
    "silver hair","white hair","green hair","purple hair","orange hair","grey hair",
    "gray hair","auburn hair","light brown hair","dark brown hair"
  ]),
  eye_color: Object.freeze([
    "blue eyes","purple eyes","red eyes","green eyes","brown eyes","yellow eyes",
    "orange eyes","pink eyes","black eyes","white eyes"
  ]),
  hair_length: Object.freeze(["long hair","short hair"])
});

function slotOf(key) { /* 完整字串比對 */ }
function conflictSlot(aKey, bKey) {
  if (!aKey || !bKey || aKey === bKey) return null;
  var slot = slotOf(aKey);
  return slot && slotOf(bKey) === slot ? slot : null;
}
`

- 用**完整標籤字串**比對（不是關鍵字包含）。
- 只有 3 個 slot，且**全部集中在視覺外觀**。
- 互斥判定是「同 slot 即互斥」的**二值模型**——沒有第三種「同分類但可共存」。

### 5.6 套用機制現況（三種，都存在）

| 機制 | 入口 | 粒度 | 衝突處理 |
|---|---|---|---|
| **Category Apply（Model B）** | `app.js:2251 caBuildCandidates()` / `app.js:2302 caPlanApply()` | **整個分類** | 無屬性互斥；勾選分類 → 移除該分類來源標籤、加入同分類新標籤。預設有 `CP_SAME_CAT_NOTE = "同分類已有其他標籤，請確認是否適合一起使用。"`（`app.js:2652`）明確聲明「同分類 ≠ 互斥」 |
| **Compose Planner（Model A′）** | `app.js:2696 cpPlan()` | 只新增 | 純增量，永不刪除；同分類只提醒 |
| **Smart Swap** | `smart_swap_core.js:225 planCharacterSwap()` | **單一屬性 slot** | 有 `SLOTS` 互斥替換，但**只在「使用者確認的錨點特徵」之間生效** |

### 5.7 已知的分類粒度問題（實例）

**問題 1：同分類過度粗略 → 互不相關的標籤被一起換掉。**
Category Apply 的「只換角色」快捷（`CA_QUICK` `app.js:2386`）勾選 `character` 分類，等於把 `blue eyes`、`purple hair`、`1girl`、`solo`、`usada pekora` 全部視為同一群。若目標角色是「紫眼金髮」，Category Apply 會把 `blue eyes` 一起移除——但它並不知道 `blue eyes` 與目標的 `purple eyes` 是互斥值，只知道「兩個都在 character 類」。

**問題 2：同分類過度細碎／缺漏 → 應互斥的標籤無法互相辨識。**

- `hair_length` 只有 `long hair` / `short hair`。CATS 裡另有 `medium hair`（`tags.js:12`）與 `very long hair`（`tag_categories.js:10339`）。結果：`long hair` + `medium hair` 不會被判衝突，`short hair` + `medium hair` 也不會。
- `HAIR_COLORS`（S3）沒有 `grey`／`gray`，所以 `grey hair` 在隨機配對裡落進 `hairStyle` pool，而 S4 的 `hair_color` slot 卻有 `grey hair` 與 `gray hair`。
- `EYE_COLORS`（S3）沒有 `orange eyes`、`black eyes`、`white eyes`（S4 有），卻有 `heterochromia`（S4 沒有）。而 `heterochromia` 與單一眼色**不是互斥關係**（異色瞳本來就包含兩種顏色），把它放進眼色 slot 是語意錯誤。

**問題 3：同一標籤在不同檔案被歸入不同類別。**
`blue eyes`：`tags.js:13`（CATS「臉&表情」）vs `tag_categories.js:1210`（`character`）。而 Smart Swap 的 `PRESERVE_CATS` 裡有 `expression`、沒有 `character`。若哪天有人改用 CATS 的分類當 Smart Swap 的依據，`blue eyes` 就會從「可被替換」變成「保留」——本案就會靜默失效。兩套分類目前**沒有任何一致性檢查**。

**問題 4：分類資料散落多檔、規則不一致。**
S1（tags.js CATS）、S2（tag_categories.js）、S3（tags.js 常數）、S4（smart_swap_core.js）、S5（dict.js DICT）共五處。範例：`dict.js` 有 `"藍眼":"blue eyes"`、`"紫眼":"purple eyes"`，說明「眼色是一個屬性」的概念早被使用，但 `dict.js` 只做字對字翻譯，不保留屬性資訊。

---

## 6. 標籤分類與語意問題

### 6.1 逐項回答任務書的六個檢查點

| # | 問題 | 結論 | 證據 |
|---|---|---|---|
| 1 | 同一標籤被不同地方分類成不同類別？ | **是** | `blue eyes`：`tags.js:13`（CATS「臉&表情」）vs `tag_categories.js:1210`（`character`）。另 `grey hair` vs `grey_hair`（S1 底線 / S2 空格，兩邊各有一份） |
| 2 | 分類過度粗略，互不相關的標籤被一起替換？ | **是** | Category Apply `character` 分類整組替換（`app.js:2302 caPlanApply`、`CA_QUICK` `app.js:2386`），涵蓋眼色／髮色／人數／角色名 |
| 3 | 分類過度細碎，應互斥的標籤無法互斥？ | **是** | `hair_length` 缺 `medium hair`／`very long hair`（`smart_swap_core.js:69`）；S3 與 S4 眼色／髮色成員不一致（§5.5） |
| 4 | 沒有分類／分類錯誤／無法判斷？ | **是** | `tag_categories.js` 中 **2,554 筆（23.3%）** 歸 `other`；此外任何不在表內的詞 `of()` 也回 `other`，只能靠 `has()` 區分 |
| 5 | 重複／同義詞／大小寫／單複數正規化問題？ | **是** | 見 §6.2 |
| 6 | 分類資料散落多檔造成規則不一致？ | **是** | S1–S5 五處；無跨檔一致性測試（§6.2） |

### 6.2 正規化與同義詞的現況

**已有一致、可用來比較的正規化**（三份實作，規則相同）：

`js
// tags.js:623 / smart_swap_core.js:17 / tag_categories.js:10979
String(s||"").toLowerCase().replace(/[_\s]+/g," ").trim()
`

`prompt_core.js:12` 另加 NFKC：`String(v||"").normalize("NFKC").toLowerCase().trim().replace(/[_\s]+/g," ")`。**四份實作中只有一份做 NFKC**，這是實質差異（全形英文字母、NBSP、U+3000 的處理不一致）。

**已知不一致點：**

1. **底線 vs 空格**：`cat_girl`（CATS）與 `cat girl`（Danbooru 正名）是同一概念但字面不同。`norm()` 會把兩者都變成 `cat girl`，所以比對時可互通；但**顯示與輸出仍保留原字面**。這代表「同一屬性」在資料庫裡可能有多種拼法。
2. **斜線同義別名**：CATS 裡有 `low_leg_panties/low_leg_panties`、`oral/fellatio`、`pussy/vaginal`、`breast_sucking/nipple_suck`。斜線左邊是別名、右邊是正名。**這個別名資訊只存在於 CATS 字串裡，沒有被抽成資料**——S2 的 `MAP` 只收錄正名。結果是：
   - `Tags.matchTag()` 對斜線別名有處理（AGENTS.md 提到含 `/` 同義別名），但 **Smart Swap 完全不認得斜線別名**。
   - 若來源是 `oral/fellatio`、目標是 `fellatio`，Smart Swap 的 `norm()` 會把兩者視為不同標籤 → 產生重複。
3. **大小寫與單複數**：`grey hair` vs `gray hair` 是**同義不同拼**而非大小寫差異，兩邊都收在 `SLOTS.hair_color`（`smart_swap_core.js:63`）✓。但 `hair` 的單複數無規則處理；`boots`／`boot` 由 Danbooru 詞表本身決定，非本專案規則。
4. **CJK 與 emoji**：CATS 的中文譯名有缺漏（`collarbone:collarbone`、`mole:mole`、`soles:soles`、`jewelry:jewelry`、`bow:bow`、`ring:ring`、`veil:veil` 等直接用英文填中文欄位）。
5. **缺少跨檔一致性測試**：目前**沒有任何測試**檢查「S1 的每個標籤在 S2 是否存在且分類合理」或「S3/S4 的 slot 成員是否一致」。`tools/tag_lookup.py --check-cats` 有類似能力，但它在 repo 外、且不是 CI。

### 6.3 屬性／值／互斥關係的表達能力

**結論：目前無法表達「同一屬性有不同值」這件事，只有「同 slot 即互斥」的二值近似。**

現況對照（任務書的表）：

| 屬性 | 值 | 任務書預期 | 現況 | 差距 |
|---|---|---|---|---|
| 眼睛顏色 | blue / purple eyes | 互斥 | ✅ `SLOTS.eye_color` 有，且實測可替換（§8.4 案例 C） | 只在「使用者確認的錨點特徵」之間生效 |
| 頭髮顏色 | black / blonde hair | 通常互斥 | ✅ `SLOTS.hair_color`（16 值） | 同上；且與 S3 的 `HAIR_COLORS` 不一致 |
| 髮長 | short / long hair | 互斥或依語境 | ⚠️ 只收 `long hair`／`short hair` | 缺 `medium hair`、`very long hair` |
| 服裝 | school uniform / casual clothes | 可能互斥，**不應一律視為互斥** | ✅ 設計正確：`clothing` 在 `PRESERVE_CATS`，一律保留 | **但** Category Apply 的分類套用會整組換掉，不看互斥性 |
| 姿勢 | standing / sitting | 通常互斥 | ✅ `pose` 在 `PRESERVE_CATS`，一律保留 | 同上 |
| 畫質 | masterpiece / high quality | **不應**當角色特徵互斥 | ✅ 有白名單 `QUALITY_WORDS`（`prompt_core.js:6-9`，11 筆），`swAutoTraits()` 會用 `isQualityWord()` 濾掉 | 但白名單只認 11 個精確字串；`masterpiece` 在 CATS「常用」分類，S2 也標 `style` |

**缺少的最小資料結構**：要正確表達這張表，至少需要「**屬性（slot）× 值（tag）× 互斥策略**」三段，而現況只有第三段的布爾結果。§9 提出最小設計。

---

## 7. 標籤來源與可信度

### 7.1 專案裡實際存在的七種來源

| # | 來源 | 產生位置 | 目前保存在哪 | 可信度 | 會進提示詞嗎 |
|---|---|---|---|---|---|
| 1 | 使用者手動選取／新增 | `tags.js` `toggle`／`addTags` | `localStorage.sel`（`{t,w}` 陣列） | 高（使用者主動） | 是 |
| 2 | 原圖反推標籤（WD14） | `/api/reverse` → `Tags.addTags()` | **混入 `sel`，與手動標籤同一格式** | 中（機器推測） | 是 |
| 3 | 歷史紀錄還原 | `history_db.py` `sel_json` | `sel_json` + `sel_present` | 視來源而定 | 是 |
| 4 | LoRA 使用者自訂觸發詞 | LoRA 面板「個人 Trigger Words」 | `ui.loras` item `triggers`（v2 欄位 `personalTriggers`） | 高（使用者手動） | 是（唯一會注入 Prompt 的 LoRA 來源） |
| 5 | Civitai `trainedWords` | `/api/civitai/version` → `loadCivMeta()` | `ui.loras` item `authorSuggestions.civitai.groups` | 中（作者提供，混雜） | **否**（只進建議區） |
| 6 | safetensors metadata `triggerWords` | `/api/lora-meta` → `loadLoraMeta()` → `loraSetLocalGroups()` | `ui.loras` item `authorSuggestions.local.groups` | 中（同上） | **否** |
| 7 | 系統自動分類／推測 | `TagCategories.of()`、`caRoleGroup()` | 每次計算，**不持久化** | 依分類品質 | 否（只影響分類） |

補充：第 8 種「推定資料」——Category Apply 的 `category_apply_sel`（`history_db.py:1040` 註解：**推定資料永不寫回 `sel`**）。這是本專案少數做對「來源分離」的地方，值得沿用。

### 7.2 結構性缺口

**缺口 1：`sel` 裡沒有來源欄位，手動與反推不可分。**
`sel` 格式固定為 `{ t, w }`（AGENTS.md §8.1 契約，不可改）。WD14 反推透過 `Tags.addTags()` 增量加入後，**來源資訊就永久消失**。結果：

- Smart Swap 無法區分「原圖本來就有 purple eyes（WD14 猜的）」與「目標角色確定是 purple eyes」。
- 分類套用（Model B）與歷史還原同樣無法區分。
- 上一輪診斷報告 §4.2 提到的「使用者手動提供角色辨識資料」負擔，本質上就是這個缺口的症狀：系統手上沒有「哪些是事實、哪些是猜測」的資訊。

**缺口 2：LoRA 觸發詞被拆成三份，語意沒有統一。**
同一個「purple eyes」可能同時是：

- 使用者手寫的個人觸發詞（`it.triggers`）→ 進提示詞 → **Smart Swap 當成身份特徵**（`swAutoTraits()`）
- metadata 觸發詞（`authorSuggestions.local.groups`）→ 不進提示詞 → **Smart Swap 當成「作者詞」候選，只會加不會換**
- Civitai trainedWords（`authorSuggestions.civitai.groups`）→ 同上

三者在 UI 上是三塊不同的地方，語意上卻都是「LoRA 作者說這個角色是這樣」。把它們分成「會替換」與「不會替換」兩種命運，是 §8 根因的直接來源。

**缺口 3：作者詞內部沒有子分類。**
`authorSuggestions` 的每個 group 只是一串詞（`loraNormGroups` 去重後的陣列）。沒有記錄這個詞是眼色、髮色、服裝、姿勢還是畫質。planner 只能靠 `TagCategories.of()` 現場分類，一旦落在 `other`（23.3% 的標籤）或不在表內，就只能當 `review` 候選。

**缺口 4：可信度沒有被納入決策。**
planner 的 `readAnchor()` 只看 `confirmed === true`（`smart_swap_core.js:107`），把所有「使用者確認的特徵」視為同一等級。而 `swAutoTraits()` 自動從 LoRA 個人觸發詞推導出的特徵（使用者可能只是隨手加了一個觸發詞）也**混在同一個 `traits` 陣列裡**（`app.js:3370-3388`），沒有標記來源。任務書要求的「使用者明確確認某個特徵：其優先級與一般作者建議詞不同」目前無法表達。

**缺口 5：`prompt_core.js` 的 `ORIGINS` 已有雛形但沒被接起來。**
`ORIGINS = {tag-db, author-local, author-civitai, wd14, freetext, manual, default}` 幾乎就是 §7.1 的來源列舉值。但：

- `derivePromptModel()` 把所有 `s.sel` 標成 `"tag-db"`，**丟掉了 wd14／manual 的區別**。
- LoRA 觸發詞一律標 `"manual"`（即使來自 metadata）。
- Smart Swap 完全沒讀 `origin`。

---

## 8. Smart Swap 資料流與具體根因

### 8.1 完整資料流（輸入 → 寫入）

`
① 原圖標籤取得
   燈箱 → swOpen(it) → swSourceInfo(it)
     → cpSourceKind(it)  (app.js:2655) → "original" | "reconstructed" | "unavailable"
     → cpSourceSel(it)   (app.js:2671) → it.sel 或 it.category_apply_sel
   ※ reconstructed（WD14 推定）會讓 canAuto = false（只能預覽）

② 目標 LoRA 觸發詞取得
   app.js:3290 swAuthorGroups(item)
     → authorSuggestions.local.groups    → { source:"local",              group:[…] }
     → authorSuggestions.civitai.groups  → { source:"civitai-trainedWords", group:[…] }
   ※ 使用者個人觸發詞走另一條路：it.triggers

③ 使用者確認的角色特徵取得
   app.js:3303 swAutoAnchorName()  → item.triggers[0]（第一個個人觸發詞）
   app.js:3314 swAutoTraits()      → item.triggers 中「標籤庫認得 && cat==="character"
                                      && !isQualityWord()」的詞
   app.js:3370 swSyncAnchorTraits()= swAutoTraits() ＋ swParseTraitsText(SW.anchor.traitsText)
                                      （traitsText 來自 Modal「進階修正」的自由文字欄）
   ※ SW.anchor.authorTraits 從未被讀取（見 §8.3）

④ 作者建議詞進入 planner
   app.js:3405 swEffectiveInput() → target.authorGroups = swAuthorGroups(item)

⑤ anchorTraits 產生
   ＝ ③的 swAutoTraits() ＋ 使用者自由文字
   ※ 僅當 SW.anchor.confirmed 為 true 時才會建立 identityAnchor（app.js:3425-3427）

⑥ planner 決定 replace / add / keep / unknown
   smart_swap_core.js:225 planCharacterSwap()
     §「來源 Positive」迴圈 (line 258-330)：
       !has || cat==="unknown"        → unknown
       PRESERVE_CATS 或 cross-*      → keep
       group ∈ {name-certain,name-possible} → 身分名替換
       cat === "character"           → ★ 只有在這裡做 anchorTraitKeys 的 conflictSlot 比對
       其他                          → keep
     §「身份錨點帶入」 (line 332-357)
     §「作者詞」 (line 359-387) → 全部 action="review"，change={kind:"add"} ★ 永不 replace

⑦ fingerprint
   app.js:3442 swFingerprint(input)
     = SmartSwapCore.fingerprint({ request:{ input, overrides, posSource },
                                   writeTarget:{ uiExtra, uiExtraReadFailed } })
     ※ input = swEffectiveInput() 完整結果，含 authorGroups / personalTriggers / identityAnchor

⑧ preview
   app.js:3599 swRender() → swGroup("replace"/"add"/"keep"/["review","unknown"]) 四段清單
     + buildApplyView(plan, SW.input) 的「套用後的正向標籤」

⑨ apply
   app.js:3875 swApply()
     → 重新算 fingerprint，不符 → 拒絕
     → buildApplyView(plan, SW.input)
     → swPrepare() 快照 4 個 key → swCommit() → swVerify() → 失敗則 swRollback()
     → 寫入 key：sel、ui.extra、ui.loras、ui.loras.migrationBackup
`

### 8.2 關鍵觀察：preview 與 apply 使用同一份資料

`buildApplyView(plan, SW.input)` 與 planner 共用同一份 `SW.input` 與同一個 `buildSel()`（`smart_swap_core.js:186`）。**preview 與 apply 一致**，這部分沒有問題。fingerprint 也涵蓋 `swEffectiveInput()` 全量（比上一輪診斷報告的版本更完整——舊版只列欄位，現版直接 hash 整份 input）。

### 8.3 死碼：`SW.anchor.authorTraits`

`
app.js:3359-3361  讀取 [data-sw="anchorTrait"] 的勾選 → SW.anchor.authorTraits
app.js:3463, 3715  初始化
`

全檔案搜尋 `authorTraits` **只有這三處**：寫入後從未被任何程式讀取，`[data-sw="anchorTrait"]` 這個 checkbox 在 `swRender()` 裡**從未被渲染**。上一輪 `safe-apply-review-fixes` 報告 §12 第 6 點已標記此為「殘留讀取（無害）」。

**實質影響**：規劃層曾經設計過「讓使用者把某個作者詞提升為身份特徵」的機制，但 UI 與資料流都沒接上。使用者在 Smart Swap Modal 裡**沒有任何方式**表達「這個作者詞就是這個角色的眼色」。

### 8.4 具體根因（實測驗證）

以真實 `tag_categories.js` + `smart_swap_core.js` 載入 `vm`，來源固定為 `{sel:[{t:"blue eyes",w:1}]}`、`characterCount:1`、`sourceType:"original"`、`identityAnchor.confirmed=true, name="Amora"`：

| 案例 | 「purple eyes」來源 | 實測 items（t / action / to / slot） | nextSel |
|---|---|---|---|
| **A** | 不在系統裡 | `blue eyes` **keep**、`Amora` add | `["blue eyes","Amora"]` |
| **B** | **作者詞**（civitai-trainedWords / local metadata） | `blue eyes` **keep**、`Amora` add、`purple eyes` **review**（只能加） | `["blue eyes","Amora"]` |
| **C** | **使用者確認的錨點特徵** | `blue eyes` **replace → purple eyes**（slot=`eye_color`）、`Amora` add | `["purple eyes","Amora"]` |
| **D** | 兩者都有 | `blue eyes` **replace → purple eyes**、`purple eyes` keep（重複） | `["purple eyes","Amora"]` |

**結論：案例 B 精準重現了任務書描述的症狀。**

### 8.5 根因判定

逐一排除任務書列出的候選原因：

| 候選原因 | 是否為本次根因 | 說明 |
|---|---|---|
| 沒有標籤屬性分類 | **部分** | 有 `SLOTS`（hair_color/eye_color/hair_length），但只覆蓋 3 個屬性；缺口是**覆蓋率**與**分檔不一致**（§5.5、§6.1），不是「完全沒有」 |
| 沒有互斥關係 | **部分** | `conflictSlot()` 存在且實測有效（案例 C）。但**互斥關係只存在於「使用者確認的錨點特徵」之間** |
| LoRA 詞沒有被識別成角色特徵 | ✅ **是（主要根因）** | `authorGroups` 進 planner 後一律 `action:"review"`、`change:{kind:"add"}`（`smart_swap_core.js:359-387`）。**作者詞結構上只能「新增」，永遠不能「替換」**。因此即使 `purple eyes` 被 `TagCategories.of()` 判為 `character`、即使 `SLOTS.eye_color` 明確包含它，作者詞也走不到互斥比對那段程式碼 |
| 特徵來源可信度沒有被納入 | ✅ **是（次要根因）** | `swAutoTraits()` 與使用者自由文字被合併成同一個 `traits` 陣列（`app.js:3370-3388`），不記來源；planner 無法區分「使用者親手確認」與「從 LoRA 觸發詞自動推導」 |
| planner 只有新增沒有衝突替換 | ❌ **否** | 案例 C 證明 replace 路徑存在且正確 |
| preview 與 apply 使用不同資料 | ❌ **否** | 兩者共用 `SW.input` + `buildSel()` |
| 其他 | ✅ **是（第三根因）** | **UI 缺少「把作者詞提升為身份特徵」的入口**：`[data-sw="anchorTrait"]` checkbox 是死碼（§8.3）。使用者即使看到作者詞清單，也無法表達「這個是眼色」 |

### 8.6 為什麼「作者詞只能新增」是刻意設計，以及它為什麼在這個案例裡不對

設計初衷（合理）：作者詞可能是「服裝 / 姿勢 / 畫質 / 通用詞」，不能全部視為角色外觀事實。`prompt_core.js` 也明確禁止作者建議詞進 Prompt（只有個人觸發詞可以）。**這個防線是對的**，不該拆掉。

問題在於**缺少中間層**：目前只有兩級——「使用者親手確認的特徵」（可替換）與「作者詞」（只能新增）。但作者詞裡確實混有真正的角色外觀事實（眼色、髮色就是最典型的）。**正確做法不是把作者詞升格為身份特徵，而是把「作者詞 + 分類 + 互斥 slot」三者結合，讓它在「與原圖同 slot 的舊值互斥」這一種情況下提出**替換**候選**，其餘仍維持 review。

### 8.7 分層可信度與本案最小可行修正（概念）

`
使用者確認（最高）    ──┐
LoRA 個人觸發詞        ──┼─→ 特徵候選 ──→ 與原圖同 slot 舊值互斥？ ──→ 是：提出替換
作者詞（metadata/Civitai）──┘                    └─→ 否：只提出新增／保留
`

本案 `blue eyes` + `purple eyes` 需要的正是「作者詞 → 眼色 slot → 與 `blue eyes` 互斥 → 提出替換」這一條路。

---

## 9. 建議的最小可行基礎設計

> 設計原則（對齊 AGENTS.md §3／§11）：原生 JS、無框架、無 build step、無外部 AI 服務、無大型 ontology、無複雜規則引擎。目標是**一張小表 + 幾個純函式**。

### 9.1 新增單一模組 `tag_semantics.js`（建議）

放在 repo 根目錄，與 `tag_categories.js` 同級，IIFE，暴露 `window.TagSemantics`。**不修改既有檔案**（先 additive，後續再逐步遷移）。載入順序：`tag_categories.js` 之後、`smart_swap_core.js` 之前。

#### 9.1.1 資料結構（最小三段式）

`js
// 屬性（slot）：同一 slot 的不同值通常是互斥的
const SLOTS = {
  eye_color: {
    label: "眼睛顏色",
    exclusive: true,                 // 同 slot 的不同值互斥
    values: ["blue eyes","purple eyes","red eyes","green eyes","brown eyes",
             "yellow eyes","orange eyes","pink eyes","black eyes","white eyes"],
    aliases: { "gray eyes":"grey eyes" }   // 正規化別名（選填）
  },
  hair_color: { label:"髮色", exclusive:true, values:[…] },
  hair_length: {
    label:"頭髮長度",
    exclusive: "contextual",          // ← 不是絕對互斥
    values: ["short hair","medium hair","long hair","very long hair"],
    compatible: [["long hair","very long hair"]]   // 明確允許共存
  }
};
`

#### 9.1.2 三種互斥策略（對應任務書 §B 的四種情形）

| 策略 | 意義 | 例子 |
|---|---|---|
| `exclusive: true` | 同 slot 不同值互斥，可自動提出替換 | 眼色、髮色 |
| `exclusive: "contextual"` | 需語境判斷，**只能提示、不可自動刪** | 短髮 vs 長髮、制服 vs 休閒 |
| （不在任何 slot） | 同分類但可同時成立 | 多件服裝、兩個配件、`masterpiece` + `detailed` |

**「同分類 ≠ 互斥」必須寫進程式碼結構**，而不是靠註解提醒。做法：**slot 是獨立於 `TagCategories` 分類的一層**。分類回答「這是什麼類的詞」，slot 回答「這是什麼屬性、同一屬性有哪些互斥值」。兩者正交。

#### 9.1.3 來源與可信度（最小三級）

`js
const SOURCES = {
  user_confirmed: { rank: 3, canReplace: true,  canAdd: true },  // 使用者明確確認
  lora_trigger:   { rank: 2, canReplace: true,  canAdd: true },  // LoRA 個人觸發詞
  author_word:    { rank: 1, canReplace: "same-slot-only", canAdd: true }, // metadata / Civitai
  reverse_tag:    { rank: 0, canReplace: false, canAdd: false }, // WD14 推測
  freetext:       { rank: 0, canReplace: false, canAdd: false }
};
`

對應 §7 的七種來源，映射如下：

| §7 來源 | 對應 SOURCES 值 | 存放位置 | 可信度 |
|---|---|---|---|
| 1 使用者手動選取 | `user_confirmed`（在 `sel` 裡） | `sel` | 3 |
| 2 WD14 反推 | `reverse_tag` | **目前與 1 混在 `sel`，需標記** | 0 |
| 3 歷史還原 | 沿用原 `sel` 的標記 | `sel_json` | 沿用 |
| 4 LoRA 個人觸發詞 | `lora_trigger` | `ui.loras.triggers` | 2 |
| 5 Civitai trainedWords | `author_word` | `authorSuggestions.civitai.groups` | 1 |
| 6 metadata triggerWords | `author_word` | `authorSuggestions.local.groups` | 1 |
| 7 系統自動分類 | （不產生標籤，只做分類） | — | — |

**關鍵規則**：`author_word` 的 `canReplace: "same-slot-only"` 正是本案的解法 —— 作者詞可以**針對同 slot 的舊值提出替換**，但不可對其它任何東西動手。

#### 9.1.4 對外 API（建議）

`js
window.TagSemantics = Object.freeze({
  version,
  norm,                       // 統一正規化（建議採用 prompt_core 的 NFKC 版）
  slotOf(tag),                // → { slot, value, exclusive } | null
  slotMembers(slot),
  conflict(aTag, bTag),       // → { slot, kind:"exclusive"|"contextual" } | null
  classify(tag, source),      // → { cat, slot, value, source, rank, canReplace }
  planConflict(sourceTags, candidate),  // → 具體的 replace / keep / review 建議
  sourceRank(source)
});
`

#### 9.1.5 與既有 `TagCategories` 的關係

- `TagCategories` 保留現狀（10 個分類、10,959 筆），**不動**。
- `TagSemantics` 只補「屬性／值／互斥／來源」這一層，兩者正交。
- `SLOTS` 的成員以 **Danbooru 正名**為準，並可引用別名（`aliases`）處理斜線與異拼。

### 9.2 七條規則案例（任務書指定，逐條對應）

| # | 規則 | 期望行為 | 實作落點 |
|---|---|---|---|
| **1** | `blue eyes` → `purple eyes` | 移除舊值、加入新值 | `conflict("blue eyes","purple eyes")` → `{slot:"eye_color",kind:"exclusive"}` → 候選來源 `author_word` 允許 `same-slot-only` replace → **replace** ✅ |
| **2** | 目標 LoRA 沒有眼睛顏色 | **保留**原圖眼睛顏色 | 目標特徵集合不含任何 `eye_color` slot 值 → 無衝突候選 → 原 `blue eyes` **keep** ✅ |
| **3** | 目標 LoRA 只有服裝詞 | **不得誤刪**原圖眼睛顏色 | 服裝詞的 slot 是 `clothing`（或不屬任何 slot），與 `eye_color` 不同 slot → `conflict()` 回 null → **keep** ✅（此條在現況下也成立，因 `clothing` 屬 `PRESERVE_CATS`；新設計必須維持） |
| **4** | 目標同時含畫質詞與角色特徵 | 只把**真正的角色特徵**納入身份衝突 | 畫質詞先過 `isQualityWord()`（`prompt_core.js:6-9` 白名單）+ `cat==="style"` 判斷 → 不進 slot 表 → 不參與衝突；角色特徵（眼色）→ 進 slot ✅ |
| **5** | 目標特徵分類不確定 | **不得擅自刪除**原圖標籤 | `classify()` 回 `slot:null` → 不產生衝突 → 原標籤 **keep**；該特徵本身仍以 `review` 呈現 ✅ |
| **6** | 使用者明確確認某特徵 | 優先級高於一般作者建議詞 | `SOURCES.user_confirmed.rank=3 > author_word.rank=1`；使用者確認值優先佔位，同 slot 只保留一個 ✅ |
| **7** | 同分類但可共存 | 不得誤判互斥 | 互斥**只由 slot 決定**，不由 `TagCategories` 分類決定；同分類無 slot → 一律不互斥 ✅ |

### 9.3 Smart Swap 衝突消解（建議流程）

`
for each 來源標籤 s:
    if s 屬 PRESERVE_CATS 分類（clothing/pose/expression/composition/background/style/adult）
        and 無同 slot 的高可信目標值           → keep
    for each 目標特徵 t（含使用者確認 / LoRA 觸發詞 / 作者詞）:
        c = conflict(s, t)
        if c 存在 and c.kind == "exclusive" and 來源可信度允許替換
                                                 → replace(s → t)，記 slot
        else if 同分類                           → keep（不刪）
        else                                     → keep
未知詞（不在 TagCategories 或不在任何 slot）     → unknown，原樣保留
`

**保守優先序**（衝突時）：`使用者確認 > LoRA 個人觸發詞 > 作者詞`；任何一級都不能刪除使用者明確保留的內容。當同一 slot 有**兩個**互斥的目標值時 → 降級為 `review`（不自動選），與現有 `usedTo` 邏輯一致（`smart_swap_core.js:322-328`）。

### 9.4 unknown 的處理

沿用現況並明確化：

- `TagCategories.has() === false` → `unknown`：**原樣保留，不拆解、不刪除**（現有 `smart_swap_core.js:266-269` 已如此）。
- `has() === true` 但 `cat === "other"` → `known-other`：同樣保留，但**不得**宣稱「已分類」。
- `slot === null` → 語意不明：**不得**因為「看起來像眼色」就假設互斥。
- 自由文字 `#pos`：**逐字保留**，永不解析、永不改寫（現有行為正確，應維持）。

### 9.5 preview 的原因說明

現有 `swItemNote()`（`app.js:3504-3524`）的白話說明已不錯，但需要補上「**為什麼是這個**」：

| 情況 | 建議白話 |
|---|---|
| 同 slot 互斥替換 | 「這是眼睛顏色，跟目標角色的『紫色眼』不一樣，會換掉。」 |
| 同 slot 但來源不可信 | 「這是眼睛顏色，但目標角色沒有明確指定，先保留。」 |
| 分類不同 | 「這是服裝，換角色時先保留原樣。」 |
| 語意不明 | 「看不出是什麼，先原樣保留。」 |
| 目標值來源為作者詞 | 「LoRA 作者建議的詞，剛好跟你原本的眼睛顏色不一樣，**要不要換由你決定**。」 |

關鍵：作者詞觸發的替換必須**預設不勾選**（`selected=false`），讓使用者逐項決定，而不是靜默替換。這符合「猴子也能上手」與 fail-closed 原則。

### 9.6 一般標籤功能能否共用這套基礎

**可以，而且應該。** 三個立即可共用的點：

1. **`tags.js::buildPools()` 的 S3 slot 表**：改用 `TagSemantics.slotOf()` 取值，消滅 `HAIR_COLORS`／`EYE_COLORS` 與 `SLOTS` 的不一致（§6.1 問題 3）。隨機配對也會變正確（現在 `grey hair` 落在 hairStyle pool）。
2. **Category Apply（Model B）**：可把「只換角色」從**整個 character 分類**細分為**逐 slot**（只換眼色、只換髮色），並在 slot 內做互斥值替換。這會直接消除「互不相關的標籤被一起換掉」的問題。
3. **WD14 反推的來源標記**：`Tags.addTags()` 增加選填的 `origin` 參數，寫入 `sel` 的可選欄位（**不破壞既有 `{t,w}` 契約**：讀取時忽略未知欄位、寫回時保留原樣）。這讓「手動 vs 推測」在 §7 缺口 1 上一併解決。

---

## 10. 測試規劃

### 10.1 可重用的既有測試架構（**不要重建**）

| 現有測試 | 可重用之處 |
|---|---|
| `devtools/smart_swap_core_test.mjs` | **最佳模板**。已建立 `vm` 載入 `tag_categories.js` + `smart_swap_core.js`、`source()`／`target()` factory、`plan()` 助手、`item(p,t)`／`actions(p)`／`hasKey(p,t)` 斷言助手。新增 slot 測試直接加在這個檔案即可，**沿用同一份 harness** |
| `devtools/smart_swap_ui_test.mjs` | 已具備 localStorage stub、讀取故障注入（`getItemFaults`）、DOM stub。可加「作者詞觸發替換候選」的 UI 層測試 |
| `devtools/category_apply_test.mjs` | 已載入真實 `tag_categories.js`、已有 `grouped["history:blue eyes"] === "generic"` 這類斷言（第 60 行）。slot 化後此檔的預設值會變，**必須同步更新** |
| `devtools/tags_selection_api_test.mjs` | `selectionRaw()` 契約測試；若 `sel` 加欄位需在此補 |
| `devtools/prompt_core_test.mjs` | 品質詞白名單與 origin 的既有斷言（`LoRA author suggestions never enter Prompt`）—— 新設計**不得**違反 |
| `devtools/lora_core_test.mjs` | LoRA trigger 清理、snapshot；作者詞與個人觸發詞的邊界測試 |

> **關鍵相容性檢查**：`prompt_core_test.mjs` 有一條斷言「LoRA author suggestions never enter Prompt」。新設計若讓作者詞在同 slot 衝突時可提出替換，**必須確認不會讓作者詞直接進 Prompt**（仍需使用者勾選），否則這條既有測試會紅。

### 10.2 新增／補強測試案例

#### A. 標籤分類與 slot 正確性（新增 `tag_semantics_test.mjs` 或併入 core 測試）

1. `blue eyes` → slot `eye_color`、value `blue eyes`。
2. `purple eyes` → slot `eye_color`。
3. `grey hair` / `gray hair` → 同一 slot、同一正規化值（別名處理）。
4. `medium hair` / `very long hair` → slot `hair_length`（目前會漏，屬新覆蓋）。
5. `school uniform` / `casual clothes` → **不屬任何互斥 slot**（規則 3、7）。
6. `masterpiece` / `best quality` → 不屬任何 slot（規則 4）。
7. `blue_eyes`（底線）→ 與 `blue eyes` 同 slot（正規化）。
8. `blue eyes` **不在** `TagCategories` → slot 查詢結果為 null（不猜）。

#### B. 正規化與同義詞

9. `"  BLUE   Eyes  "` → `blue eyes`。
10. `blue_eyes` → `blue eyes`（底線）。
11. 全形英文字母 → 與 `blue eyes` 同（NFKC 一致性；若採 NFKC 版則應同）。
12. 斜線別名 `oral/fellatio` → 正名 `fellatio`（若納入 aliases）。
13. `grey hair` vs `gray hair` 互相衝突（互斥值）。
14. `Tags.canonicalTag()` 與 `TagSemantics.norm()` 對同一輸入產生相同 key（**跨層一致性**）。

#### C. 互斥特徵替換（規則 1）

15. `blue eyes` + 作者詞 `purple eyes` → 產生 `replace` 候選（slot=`eye_color`），且 **預設未勾選**。
16. 同上 + 使用者確認 `purple eyes` → `replace` 且預設勾選（可信度優先）。
17. `black hair` + `blonde hair` → `replace`（既有行為迴歸，不得破壞）。
18. 替換後 `nextSel` **不含** `blue eyes`、**含** `purple eyes`，且不重複。
19. 同 slot 出現**兩個**互斥目標值（`purple eyes` 與 `red eyes`）→ 降級 `review`，不自動選。

#### D. 非互斥特徵保留（規則 2、3、7）

20. 目標只有服裝詞 → 原圖 `blue eyes` **保留**。
21. 目標沒有眼色 → 原圖 `blue eyes` **保留**。
22. 同分類但不同 slot（兩個配件）→ 兩者**都保留**。
23. `pose` 分類的 `sitting` 與目標的 `standing` → 原圖保留（既有 `PRESERVE_CATS` 行為）。
24. `masterpiece` 不因目標角色不同而被替換。

#### E. 來源可信度

25. `author_word` 來源不能刪除**非同 slot** 的原圖標籤。
26. `user_confirmed` 優先於 `author_word`（同一 slot 只留使用者確認的值）。
27. `reverse_tag`（WD14）來源的目標值不得觸發 replace。
28. `lora_trigger` 與 `author_word` 同時給出同 slot 值 → 以較高可信度為準。

#### F. 不確定時保守處理（規則 5）

29. 目標值不在 `TagCategories` → 該值 `review`，原圖標籤 **keep**。
30. 目標值 `cat === "other"` → **keep**，不刪。
31. `#pos` 自由文字逐字保留，含看似互斥的詞也不動。
32. `sourceType === "reconstructed"` → 一律不可自動套用（現有行為迴歸）。

#### G. preview 與 apply 一致

33. 同一組 input 下 `buildApplyView(plan, input).sel` 與 plan 預覽顯示的標籤**逐字相同**。
34. 使用者取消勾選某個 replace 後，apply 結果**不含**該替換。
35. apply 後 `sel` 內每個標籤的出現次數 ≤ 1。

#### H. fingerprint 對輸入變化的失效處理

36. 改變來源 `sel` → 指紋改變 → apply 拒絕。
37. 改變目標 LoRA 的 `authorGroups` → 指紋改變（現況已涵蓋，需加測試鎖定）。
38. 改變目標 LoRA 的 `personalTriggers` → 指紋改變。
39. `ui.extra` 讀取失敗 → 指紋改變 → 舊預覽失效（既有測試 64 已覆蓋）。
40. 改變 `SW.anchor.traits`（使用者自由文字）→ 指紋改變。

#### I. 一般標籤功能不受影響

41. `category_apply_test.mjs` 全數維持通過（slot 化後預設值變更需同步更新並註明）。
42. `prompt_core_test.mjs` 的「author suggestions never enter Prompt」維持通過。
43. `tags_selection_api_test.mjs` 的 `selectionRaw()` 契約維持通過。
44. `Tags.buildPrompt()` 輸出與改動前**逐字相同**（一般生圖流程不受影響）。
45. `Tags.applyRandomCombo()` 產生的標籤集合仍互斥（且 `grey hair` 改進 hairColor pool）。

### 10.3 建議的測試落點

| 測試檔 | 動作 |
|---|---|
| `devtools/smart_swap_core_test.mjs` | 新增 C、D、F 類案例（既有 harness 直接用） |
| `devtools/smart_swap_ui_test.mjs` | 新增 G、H 類案例 |
| `devtools/tag_semantics_test.mjs`（新檔） | A、B、E 類案例（純 `vm`，無依賴） |
| `devtools/category_apply_test.mjs` | 更新預設值斷言 + 新增 I 類案例 |
| `devtools/prompt_core_test.mjs` | 只新增 origin 相關斷言，不改既有 |

---

## 11. 影響範圍與相容性風險

### 11.1 若採用 §9 的 additive 方案（新增 `tag_semantics.js`，不改既有檔案）

| 風險 | 等級 | 說明與緩解 |
|---|---|---|
| 新增 `<script>` 標籤 | 低 | 需同步更新 `index.html` 與 `simple_ui\AGENTS.md` §2／§4（文件目前已漏列 `smart_swap_core.js`） |
| 新模組與既有 `norm()` 不一致 | **中** | 四處 `norm()` 只差 NFKC。**必須統一**，否則 `blue_eyes` 與 `blue eyes` 在不同層認不出來。建議 `TagSemantics.norm()` 採 NFKC 版，並讓既有層逐步改用它 |
| `SLOTS` 與 `tags.js` 的 S3 pool 表並存 | 中 | 短期內兩份定義會漂移。緩解：`tags.js` 的 pool 改由 `TagSemantics` 供值；或至少加一條測試鎖定兩者一致 |
| `category_apply_test.mjs` 預設值變更 | 中 | slot 化會改變「只換角色」的預設勾選行為。**必須在報告中記錄行為變更**，並讓 `category_apply_compat_test.mjs` 一併更新 |
| `sel` 加來源欄位 | **中** | AGENTS.md §8.1 契約明定 `sel` 元素為 `{t,w}`。加欄位需：**讀取容忍、寫回保留、不改既有 key 名**；且要處理舊資料無欄位情況（視為 `user_confirmed`） |
| `ui.loras` 加欄位 | 中 | 同上，v2 schema 不可破壞；需走既有 `LoraMigration` 的備份／驗證機制 |
| planner 行為變更導致既有使用者的預期不同 | **高（產品面）** | 作者詞開始提出「替換」候選 = 使用者會看到新的替換選項。必須**預設不勾選**且文案說清楚來源，否則會被當成系統擅自改圖 |
| 新增 AI／外部服務 | — | 本設計**不使用**任何外部 AI。Vision 整合明確排除 |

### 11.2 相容性紅線（實作時不可破壞）

1. `sel` / `combos` / `adult` / `showEn` / `ui.extra` 的 key 名與格式**不可改**（AGENTS.md §8.1）。
2. `Tags.restore()` 與 `Tags.addTags()` 用途不可互換。
3. Negative **完全不參與**任何衝突判斷。
4. `#pos` 自由文字逐字保留。
5. `prompt_core.js` 的「作者建議詞不進 Prompt」紅線維持。
6. 未知詞必須原樣保留，不可因為「看起來像」就刪除。
7. 不新增框架、build step、CDN、外部字型、第三方套件。

---

## 12. 未解決問題

1. **作者詞到底該不該被當成角色外觀事實**，沒有產品層的明確答案。技術上可解（§9 的 `same-slot-only`），但「作者說 purple eyes、但模型實際渲染是別的顏色」這種情形仍會誤替換。**需要產品負責人決定**是否要在替換前先向使用者展示原圖與目標的並排對照。
2. **「髮長」要不要升級為互斥**。`short hair` vs `long hair` 幾乎互斥，但 `long hair` + `very long hair` 可以共存，`medium hair` 與 `short hair` 在實務上也常混用。需決定要用 `exclusive: true`、`"contextual"` 還是明確的 `compatible` 對。
3. **屬性覆蓋範圍**。目前只有眼色／髮色／髮長三個 slot。要涵蓋「膚色、瞳色（`red pupils` vs `purple pupils`）、身高、體型」需要再定義。本專案規模下建議**先只做三～四個 slot**，其餘保持 `keep`。
4. **`TagCategories` 的 23.3% `other`** 是否要重新分類。影響很大但工程量大，且 `tag_categories.js` 是工具產生的（builder 在 repo 外的工具流程中）。
5. **WD14 來源標記要不要進 `sel`**。這會改變持久化契約（§11.1）。若不進，§7 缺口 1 永遠存在，planner 只能靠當下來源推斷。
6. **通用外觀詞的 `GENERIC_CHAR` 正則**（`smart_swap_core.js:25-40`）與 `caIsGenericChar()`（`app.js:2205`）是**兩份複製**。新設計應抽成單一來源，否則兩邊會漂移（例如 `gray hair` 目前不在 `GENERIC_CHAR` 關鍵字清單內，行為不一致）。
7. **本輪未驗證**：真實瀏覽器中的實際互斥表現、正式 7860/8188 服務狀態、任何真實套用。本報告的結論全部來自靜態程式碼閱讀 + `vm` 實測 planner。

---

## 13. 是否可進入實作

### 結論：**可進入實作**（但需產品負責人就 §12.1 做一個決定）

理由：

1. **根因已明確且可重現**。§8.4 的四個實測案例用真實 `tag_categories.js` + `smart_swap_core.js` 精準重現了症狀，並排除了「preview/apply 資料不一致」「planner 只有新增」等其它假設。修復點明確：讓作者詞在**同 slot 互斥**時可以提出替換候選。
2. **既有基礎夠用**。`SLOTS`、`conflictSlot()`、`PRESERVE_CATS`、`TagCategories`、`QUALITY_WORDS`、`prompt_core.ORIGINS` 全部已存在且都有測試保護；要做的是**抽出共用層 + 補一個資料結構**，不是重建。
3. **可 additive 落地**。新增 `tag_semantics.js` 即可先不動任何既有檔案，之後再逐步遷移 `tags.js` 的 pool 表與 Category Apply。
4. **測試基準乾淨**（§4 全綠），可做嚴格的前後對照。
5. **沒有 P1 級阻擋**。套用交易安全（prepare → commit → verify → rollback）已在上一輪修正並有 64 項測試保護，本輪的標籤語意工作不觸碰那條路徑。

### 實作應分 **4 個階段**

| 階段 | 內容 | 產出 | 停止條件 |
|---|---|---|---|
| **S1：語意基礎層** | 新增 `tag_semantics.js`：slot 表、互斥策略、來源可信度、`slotOf()`／`conflict()`／`classify()`；統一 `norm()`（NFKC）；新增 `devtools/tag_semantics_test.mjs`（A、B、E 類） | 新模組 + 測試；**不動任何既有檔案** | 測試全綠且不影響既有 8 支測試 |
| **S2：Smart Swap 接入** | planner 用 `TagSemantics` 取代內嵌 `SLOTS`；作者詞改為「同 slot 互斥 → 提出 replace 候選（預設不勾選）」；補上 UI 讓使用者把作者詞提升為身份特徵（啟用既有的 `[data-sw="anchorTrait"]` 死碼，或改為更白話的呈現）；preview 白話文案說明「為什麼是這個」 | `smart_swap_core.js` + `app.js` + core/ui 測試 | 案例 1（blue→purple）可在 preview 看到 replace 候選且預設未勾選；案例 2／3／5／7 維持保守行為 |
| **S3：一般標籤功能共用** | `tags.js::buildPools()` 改用 `TagSemantics` 取 slot 值（消除 S3／S4 不一致）；Category Apply 支援「只換眼色／只換髮色」逐 slot 替換 | `tags.js` + `app.js` + `category_apply_test.mjs` 同步更新 | 隨機配對不再把 `grey hair` 誤放 hairStyle；Category Apply 的行為變更有報告記錄 |
| **S4：來源標記與一致性守門** | `sel` 加選填 origin（讀取容忍／寫回保留）；把 `GENERIC_CHAR`／`caIsGenericChar` 抽成單一來源；新增跨層一致性測試（slot 表 vs TagCategories vs CATS） | `tags.js` / `history_db.py`（若需） + 新測試 | 既有持久化契約未破（§11.2 紅線全守）；`prompt_core_test.mjs` 仍全綠 |

### 實作前的唯一待決事項

**§12.1**：作者詞觸發的替換候選，預設勾選還是不勾選？本報告建議**不勾選**（保持 fail-closed 與「猴子也能上手」），但這屬產品決策。

### 明確不做的事

- 不整合 Qwen Vision 或任何外部 AI 分類服務。
- 不建大型 ontology、不做規則引擎、不引入依賴或 build step。
- 不修改 `sel` / `combos` / `adult` / `showEn` / `ui.extra` 的 key 名與既有格式。
- 不動 Negative、`.codegraph/`、正式服務、模型、圖片與使用者資料。

---

## 附錄 A：本輪執行紀錄

**讀取**（唯讀）：`AGENTS.md`×2、`smart_swap_core.js`（514 行全文）、`app.js`（Smart Swap 區段 3259-3950、LoRA 區段 555-635／4960-5005／5090-5185、分類套用 2180-2430、Compose 2643-2811）、`tags.js`（CATS 9-23、正規化 86-98、slot 638-682、學習 700+）、`tag_categories.js`（頭尾 + 分類計數）、`dict.js`（全文）、`prompt_core.js`（全文）、`index.html:462-468`、`history_db.py`（欄位與推定資料註解）、既有報告 3 份。

**執行**：8 支低風險測試 + 7 支語法檢查（§4）；1 次 `vm` 實測 planner 四案例（§8.4）。

**未執行**：Git 寫入、服務啟停、生圖、瀏覽器操作、localStorage／Prompt／LoRA／歷史資料修改、模型或圖片異動、CodeGraph sync、`wd14_*`／E2E 測試。

**新增檔案**：僅本報告。

**Git 狀態變動**：**無**。分支、HEAD、`ahead 4`、7 個 tracked 修改、60 個 untracked 檔案與開工前完全一致。
