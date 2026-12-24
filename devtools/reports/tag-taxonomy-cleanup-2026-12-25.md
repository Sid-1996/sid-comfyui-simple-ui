# 標籤分類體系整理報告（tag taxonomy cleanup）

- 日期：2026-12-25
- 範圍：`C:\ComfyUI\simple_ui`（改動先做在工作樹 `.worktrees/tag-taxonomy`，分支 `feature/tag-taxonomy-cleanup`，再同步回主工作目錄，**全程未 commit**）
- 動到的檔案：`tag_categories.js`、`tags.js`、新增 `devtools/tag_taxonomy_test.mjs`、新增 `docs/tag-taxonomy-alignment.md`
- 未動：`tag_semantics.js`（`VERSION` 仍為 `tag-semantics/1`）、`server.py`、`app.js`、任何 `ui.*` / `sel` / `combos` / `adult` / `showEn` 資料契約、ComfyUI 與模型
- Git：**未做任何寫入操作**（沒有 stage／commit／push／reset／restore／stash／checkout／clean）

## 1. 現況基線（改動前）

`tag_categories.js` 的 `MAP` 共 10,959 筆：

| 粗分類 | 筆數 | 佔比 |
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

同時兩個問題：

1. **`other` 是第二大桶**（2,554 筆，23%）。`TagCategories.of()` 對查不到的標籤一律回 `other`，所以「沒被逐筆分類」＝「跟其他雜訊混在一起」。
2. **`tags.js` 的 CATS 有 208 個標籤在 `MAP` 裡查不到**（正規化後比對）。其中像是 `black_serafuku`、`long_sleeves`、`one_eye_closed` 這類，其實 `MAP` 裡有對應的空白形式 key（`black serafuku`），但因為 key 命名不一致、加上 14 個真的缺漏，結果 UI 端一律落到 `other`。
3. **`tags.js` 的 CATS 有 189 筆中文名其實是英文佔位**（`collarbone:collarbone`、`flat_chest:flat_chest`、`sparkle:sparkles`…），CATS 共 715 筆標籤、14 個 UI 分類。

## 2. 方法

1. **先把資料層拆開讀**：`tags.js` 的 CATS（UI 可見分類＋中文名）、`tag_categories.js` 的 MAP（粗分類）、`tag_semantics.js`（語意層）各自是獨立的一層，消費端 `app.js` 的 `CA_CATS`（第 2691 行）與 `RV_MODE_CATS`（第 6953 行）是硬編碼的粗分類清單。
2. **確認 key 正規化規則**：`TagCategories.of()` 會把標籤轉小線、把底線與空白都視為空白。**MAP 的 key 一律要用空白形式**，這是「新增標籤掉進其他」的真正根因之一。
3. **規則式重分類**：只搬「確實能落在既有 10 個粗分類之一」的標籤，其餘留在 `other` 並記錄保留理由（見 §5）。
4. **逐筆複核**：每一筆搬移都列出來人工檢查；發現誤判（例如 `butter` 因為字串包含 `butt` 被當身體特徵、`chinese` 因為包含 `chin` 被當臉部特徵）就修規則，最後再掃一次殘留。
5. **中文名**：把 189 筆英文佔位逐筆翻成繁體中文。

## 3. 改動統計

### 3.1 粗分類數量（改動後）

| 粗分類 | 改動前 | 改動後 | 差異 |
|---|---:|---:|---:|
| character | 3,216 | 3,281 | +65 |
| clothing | 2,472 | 2,523 | +51 |
| **other** | **2,554** | **2,028** | **−526** |
| body | 737 | 776 | +39 |
| background | 644 | 675 | +31 |
| pose | 516 | 721 | +205 |
| adult | 425 | 480 | +55 |
| expression | 164 | 174 | +10 |
| style | 141 | 188 | +47 |
| composition | 90 | 127 | +37 |
| 合計 | 10,959 | 10,973 | +14 |

**`other` 從 2,554 降到 2,028（−526，−20.6%）**，其他九個粗分類全部只增不減，沒有任何標籤被搬出原本正確的分類。

### 3.2 搬移明細（523 筆 `other` → 正確粗分類）

| 目標粗分類 | 筆數 | 典型家族 |
|---|---:|---|
| pose | 208 | `holding X`（144 筆）、衣物拉扯／穿脫（`*_lift` `*_peek` `*_pull` `*_tug`）、`grab` 系列、`hands on own …` |
| character | 61 | 種族／職業／角色造型（`cat girl`、`magical girl`、`knight`、`furry with furry`） |
| clothing | 49 | 彩色衣物（10 種顏色 apron）、泳裝、制服、護具、鞋襪 |
| style | 47 | 媒體標記（`(medium)` 家族 18 筆）、花紋（`plaid` `gingham` `houndstooth` `seigaiha`）、`theme` 家族、生肖年 |
| body | 40 | 傷痕／繃帶／血跡、`between thighs`、耳／手／腳的細節 |
| adult | 40 | `you gonna get raped`、`tape on nipples`、束縛與性相關詞 |
| composition | 37 | 邊框（12 種顏色）、`cutout`、`inset`、分鏡（`multiple views` `split screen`） |
| background | 31 | 節慶（`christmas` `tanabata` `setsubun`）、`night sky`、家具（`swivel chair` `tatami`） |
| expression | 10 | 臉部動作（`cheek bulge/press/pull/squash`） |

### 3.3 既有關鍵字語意修正（15 筆，非 `other` 桶）

| 標籤 | 改動前 | 改動後 | 理由 |
|---|---|---|---|
| `couple` | pose | character | 人物關係詞屬角色特徵 |
| `nurse` | clothing | character | 職業角色 |
| `halo` | background | clothing | CATS 把它放在配件分類 |
| `victorian` | style | clothing | 實際指「褶邊文胸」 |
| `dog` / `animal` | other | character | 角色特徵 |
| `virgin` | other | character | 角色設定 |
| `transformation` | other | adult | 成人場景的變身 |
| `lantern` | other | background | 場景道具 |
| `adjusting legwear` | clothing | adult | 與既有 `adjusting thighhigh` 一致 |
| `grabbing another's breast` | pose | adult | 成人內容不該停在姿勢分類 |
| `sitting on face` | pose | adult | 同上 |
| `public indecency` | body | adult | 同上 |
| `faceless male` | character | body | 身體特徵 |
| `reverse suspended congress` | body | adult | 成人動作 |

### 3.4 補登錄缺漏（14 筆，`MAP` 原本查不到）

`computer keyboard`、`computer mouse`（→ other）、`oil painting (medium)`（→ style）、`see-through clothes`（→ clothing）、`lowleg panties/low leg panties`（→ clothing）、`oral/fellatio`、`breast sucking/nipple suck`、`ball busting`、`pussy/vaginal`、`x-ray/cross-section/internal cumshot`、`group sex/orgy/teamwork`、`penis in thighhigh`、`leg lock/upright straddle`、`pillory/stocks`（→ adult）。

### 3.5 中文名補齊（189 筆）

CATS 共 715 筆標籤，**英文佔位中文名 189 → 0**。分布：

| UI 分類 | 補齊筆數 |
|---|---:|
| 配件 | 46 |
| 人物 | 31 |
| 服裝 | 30 |
| 場景 | 25 |
| 動作 | 14 |
| 頭髮 | 12 |
| 臉&表情 | 7 |
| 常用 | 6 |
| 構圖&光影 | 5 |
| 風格 | 5 |
| 成人·身體服裝 | 3 |
| 成人·動作 | 3 |
| 成人·R18 | 2 |

例子：`collarbone:鎖骨`、`flat_chest:平胸`、`thigh_gap:大腿間隙`、`drill hair:螺旋捲髮`、`dakimakura_(medium):等身抱枕海報`、`mosaic_censoring:馬賽克遮罩`、`wariza:和服跪坐姿`。

## 4. 兩套分類的對齊

新增 `docs/tag-taxonomy-alignment.md`，內容為「UI 可見分類 → 允許的粗分類集合」對照表、例外清單與 `other` 保留規則；並新增 `devtools/tag_taxonomy_test.mjs`（純資料測試，11 項）自動驗證：

1. 粗分類 id 集合固定 10 個（消費端有硬編碼清單，不得新增）
2. MAP 每個值都是合法粗分類 id
3. CATS 每個標籤都被 MAP 收錄（不得掉進未定義的 other）
4. CATS 標籤的粗分類落在其 UI 分類的允許集合內
5. 例外清單每一筆都真的存在且值一致（防例外表腐爛）
6. CATS 中文名不得再用英文佔位
7. 成人向 UI 分類不外流到 style／background／composition；`pose` 只允許出現在「成人·動作」
8. `other` 桶不得殘留明顯成人／身體／表情／服裝／姿勢詞（回歸防護）
9. 各粗分類非空、`other` 已收斂
10. `tag_semantics.js` 的 `VERSION` 未被更動（避免既有換角預覽一次失效）
11. `TagCategories.of()` 對 CATS 標籤回傳與 MAP 一致的值

### 例外清單（5 筆，明確列出）

| UI 分類 | 標籤 | 粗分類 | 理由 |
|---|---|---|---|
| 配件 | `holding bottle` | pose | 配件分類裡的「拿著瓶子」是動作性標籤 |
| 場景 | `detached collar` | clothing | 本質是服裝配件，收在場景分類是 UI 分類本身的歸屬問題 |
| 成人·R18 | `ganguro` | character | 角色造型風格，不是成人內容 |
| 成人·R18 | `asian` | character | 角色特徵，不是成人內容 |
| 成人·R18 | `virgin` | character | 角色設定，不是成人內容 |

## 5. `other` 桶的保留理由（2,028 筆）

| 保留理由 | 筆數 | 例子 |
|---|---:|---|
| 序號與年份 | 21 | `39`、`2007`–`2024`、`1koma`–`5koma` |
| 標點與顏文字／符號裝飾 | 7 | `!`、`??`、`<|> <|>`、`:>=`、`| |` |
| 媒介／文字／帳號等無分類位 | 38 | `patreon username`、`credits`、`chinese text`、`artist logo` |
| 純物件（道具無對應粗分類） | 1,962 | `apple`、`guitar`、`microphone`、`dice`、`ak-47` |

保留原則：**只有在確實能落在既有 10 個粗分類之一時才搬走**，其餘留在 `other`；把「蘋果」硬塞進 `clothing` 只會污染語意層。

## 6. 測試結果

環境隔離方式：mock ComfyUI（`devtools/lora_mock_comfy.py`，port 18188，不產生 GPU 工作）＋ 獨立 `server.py`（port 7860，`LOCALAPPDATA` 指到工作樹內的臨時資料夾，歷史 DB／日誌／LoRA 設定全部隔離），瀏覽器測試使用各自的臨時 Chrome profile。**沒有啟動作者的 ComfyUI（8188），沒有碰正式 localStorage、正式歷史庫或使用者資料夾。**

| 測試 | 結果 |
|---|---|
| `node devtools/tag_taxonomy_test.mjs`（新增） | **11 / 0** |
| `node devtools/category_apply_test.mjs` | 28 / 28（測試 10 的 fixture 已同步更新，見 §7） |
| `node devtools/category_apply_compat_test.mjs` | 10 / 10 |
| `node devtools/category_apply_ui_test.mjs` | 23 / 23 |
| `node devtools/tag_semantics_test.mjs` | 23 / 23 |
| `node devtools/tags_selection_api_test.mjs` | 11 / 11 |
| `node devtools/prompt_core_test.mjs` | 6 / 6 |
| `node devtools/prompt_integration_contract_test.mjs` | PASS |
| `node devtools/smart_swap_core_test.mjs` | 47 / 47 |
| `node devtools/conflict_detect_test.mjs` | 11 / 11 |
| `node devtools/smart_swap_stale_test.mjs`（隔離 mock 環境） | 19 / 0 |
| `node devtools/phase11_tagname_test.mjs`（隔離 mock 環境） | 9 / 10（T9b 失敗，**基準線同樣失敗**，見 §7） |
| `python devtools/doctor.py --no-network` | **exit 0** |
| `node --check tags.js` / `node --check tag_categories.js` | 通過 |

## 7. 放棄與未處理的項目

1. **`category_apply_test.mjs` 的 fixture 更新**：測試 10「已知 other 分類不得整桶替換」原本拿 `dog` 當「落在 other 桶的標籤」；`dog` 現在判為 `character`（CATS 把它放在「人物」分類），因此 fixture 改用同樣在 `other` 桶的純物件標籤 `apple`。測試語意（other 桶不得整桶替換）不變，更新後 **28 / 28 通過**。
2. **`phase11_tagname_test.mjs` 的 T9b**：已用未改動的基準線程式碼在相同隔離環境重跑，**同樣失敗**。原因是測試自身把「更多分類 ▾」當成展開按鈕點了兩次（第二次是收合），屬測試順序問題，與本次分類／中文名改動無關。
3. **成人分類的簡體中文名**：`成人·身體服裝`／`成人·R18` 兩個分類的中文名仍是簡體（例如「透过大腿可见屁股」），本次只處理英文佔位，未做簡繁轉換（轉換會牽涉 200+ 條既有譯名，風險高於收益）。建議另開一輪處理。
4. **`other` 桶的純物件（1,962 筆）**：沒有對應粗分類可放，維持原狀。若日後要更細的分類（例如新增 `prop` 粗分類），必須先改消費端 `app.js` 的 `CA_CATS`／`RV_MODE_CATS` 硬編碼清單，本次不動。
5. **`tag_semantics.js`**：`VERSION` 維持 `tag-semantics/1`。本次沒有改動任何 slot／互斥／服裝槽定義，因此不需要 bump（bump 會讓所有尚未套用的換角預覽一次失效）。

## 8. 風險與後續建議

- **風險（低）**：`MAP` 有 523 筆值變更，會影響「分類套用」與「分類瀏覽」的呈現。語意層（slot／互斥）沒有變動，因此換角與衝突偵測的行為不變；`category_apply_test`／`smart_swap_core_test`／`conflict_detect_test` 全數通過可佐證。
- **風險（低）**：CATS 的 189 筆中文名變更只影響顯示；`sel`／`combos`／`ui.learnedTags` 等資料格式未變。`phase11_tagname_test` 的中英文搜尋與生成前後一致性檢查通過，可佐證。
- **後續建議**：
  1. 新增標籤的流程固定成「先決定 UI 分類 → 再確認 MAP 值落在允許集合 → 跑 `node devtools/tag_taxonomy_test.mjs`」，並把這支測試加進 CI。
  2. 把 `docs/tag-taxonomy-alignment.md` 當成唯一對照依據，例外表要改就一起改測試。
  3. 若要讓 `other` 再收斂，先評估是否值得新增 `prop`（道具）粗分類；那需要同步改 `app.js` 的兩份硬編碼清單與 `smart_swap_core.js` 的分組假設。
  4. 下一輪處理成人分類的簡體中文名統一為繁體。
  5. `tags.js` 檔頭註解建議補一句：新增標籤時中文名必須是中文、`MAP` key 必須用空白形式。
