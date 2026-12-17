# G1b 固定角色與服裝、不同動作－實際生圖驗收紀錄

- 日期：2026-12-03（Asia/Taipei）
- 狀態：**完成**
- 實際生成：**4 / 4 張**（R0 站姿、R1 回頭、R2 坐姿、R3 跑步）
- 驗收方式：使用者本機真實 Chrome（browse relay，`chrome-this-computer`），非隔離瀏覽器、非直接呼叫 ComfyUI API
- 服務：全程沿用使用者重啟後的行程，**本次未啟動、未停止、未重啟**任何服務

## 1. 開始前環境與 Git 狀態

| 項目 | 值 |
|---|---|
| Repo | `C:\ComfyUI\simple_ui` |
| Branch | `main`（`## main...origin/main [ahead 3]`） |
| HEAD | `afbd60d84173fc72e70a49e06910f3d3d69748c2` |
| Remote | `origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git` |
| 上游差異 | ahead 3 / behind 0（`git rev-list --left-right --count HEAD...origin/main` → `3  0`） |
| 起始工作區 | 4 個 tracked modified（`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`）＋ 43 個 untracked（既有，含前幾輪報告與測試）；無 staged |
| 服務 | ComfyUI PID **2800**（8188）、Simple UI PID **15692**（7860），皆為使用者先前重啟後之行程 |
| 服務狀態 | `ui_control.ps1 -Action status` → `{"Comfy":true,"UI":true,"ServerCount":1,"ComfyCount":1,"ForeignText":""}`（單一實例，無重複 server.py） |
| Queue | 生成前後皆為空（`{"queue_running": [], "queue_pending": []}`），未插隊、未殘留任務 |
| 歷史庫（唯讀） | `GET /api/history/status` → images 231 / generation 231 / user_meta 231 / pending_ingest 38（indexed 38）/ integrity `ok` / root `D:\ComfyUI_output` |
| 瀏覽器 | `browse status` → `connected:true`、`chrome-this-computer`；本輪分頁 `tab 539270972`（`http://127.0.0.1:7860/?v=g1b`） |

`git diff --check` 無 whitespace error（僅既有 LF→CRLF 提醒）。

## 2. 開始前的兩項判讀（直接決定本輪設計）

### 2.1 Amora LoRA 原本處於「未加入」狀態

`ui.loras` 中 Amora 項目的 `enabled` 為 `false`，`#loraCount` 顯示 0、`#loraList` 無列。
依 `prompt_core.js::derivePromptModel()`，`enabled === false` 的 LoRA **其權重與全部觸發詞都不會進 prompt**，此時無法驗收角色一致性。
因此本輪在 LoRA 挑選視窗（`#btnLoraPick` → `data-lora-act="toggle"`）把 Amora 切為「已加入」，權重維持 0.80、autoTrigger 維持 on、10 個個人觸發詞不動。

### 2.2 使用者既有的負面提示詞含有 `clothing`

本輪開始時 `#neg` 的內容（= 使用者既有設定，G1 之前就已存在）為：

```
low quality, worst quality, bad anatomy, bad hands, deformed hands, mutated hands, extra fingers, fused fingers, blurry, 
large pussy, dark pussy, rough pussy, mature pussy, large breasts, tall body, mature face, clothing, censored, monochrome hair
```

其中 **`clothing` 直接否定服裝**。若原樣沿用，本輪「服裝一致性」這個驗收重點等於被自己設定否定，測不出真實結果。

本輪處置：**只移除 `clothing` 一個詞，其餘逐字保留**（含 `large breasts`、`tall body`、`mature face`、`monochrome hair` 等使用者自訂項）。
理由：負面提示詞是四輪共用的固定條件，只要四張一致比較就成立；唯一必須處理的是與「受測對象」直接衝突的那一個詞。

### 2.3 附帶觀察：G1 報告的負面提示詞敘述與實際紀錄不符

G1 報告 `devtools/reports/g1-real-generation-acceptance.md` 第 11 節寫「Negative：現有預設 DEFAULT_NEG（未被改寫）」，
但 G1 四張圖在歷史庫 `generation.neg` 與 localStorage `ui.gallery` 記錄的負面提示詞，與本輪修改前的使用者負面提示詞**逐字相同（含 `clothing`）**。
這代表 G1 的「四張服裝都不相同」是在「負面提示詞否定 clothing」的條件下發生的。本報告只做記錄，**未修改 G1 報告**。

## 3. 固定條件（四輪完全一致）

| 項目 | 值 |
|---|---|
| Checkpoint | `WAI-Nsfw-Illustrious-17.safetensors`（唯一可選，未改動） |
| LoRA | `Amora.safetensors`，weight **0.80**，順序第 1，autoTrigger **on** |
| 觸發詞（Group 1，10 詞，逐字未改） | `amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye, single hair bun, mole under eye, mature_female` |
| Sampler / Scheduler | `dpmpp_2m` / `karras`（固定 workflow `app.js::wf()`，非本輪設定） |
| steps / CFG | 25 / 6 |
| 尺寸 / 張數 | 1024×1024 / **1** |
| 品質詞 | 開啟（`masterpiece, best quality, amazing quality` 前綴） |
| Seed | **20261203**（四張相同，沿用 G1 的種子） |
| 角色外觀描述 | **不手動加**，只靠 LoRA ＋ 觸發詞（沿用 G1 做法，避免與觸發詞互相干擾） |

### 3.1 固定服裝標籤（12 個，四輪共用）

| 用途 | 標籤 | 詞表查證（`tools/tag_lookup.py`，權威來源 `tools/models/danbooru_tags.csv`） |
|---|---|---|
| 構圖 | `solo`、`simple background`、`1girl`、`full body` | 皆有效且 in_wd14 |
| 款式 | `school uniform` | `school_uniform`，post 1,066,335，in_wd14 ✓（別名 seifuku／serafuku） |
| 款式＋主色 | `black_serafuku` | `black_serafuku`，post 41,793，in_wd14 ✓ |
| 配色 | `white_sailor_collar` | `white_sailor_collar`，post 93,237，in_wd14 ✓ |
| 下身款式 | `pleated skirt` | `pleated_skirt`，post 717,434，in_wd14 ✓ |
| 下身主色 | `black_skirt` | `black_skirt`，post 474,491，in_wd14 ✓ |
| 襪 | `black thighhighs` | `black_thighhighs`，post 512,096，in_wd14 ✓ |
| 鞋 | `loafers` | `loafers`，post 85,698，in_wd14 ✓ |
| 配件 | `necktie` | `necktie`，post 672,390，in_wd14 ✓（別名 tie／neck_tie） |
| 材質（#pos 自由文字） | `satin`、`lace`、`leather` | 三者皆為有效 Danbooru 詞且 in_wd14 |

前端標籤庫（`tags.js`）沒有任何材質詞（satin／cotton／leather／silk／lace／wool／denim／linen／knit 全數沒有），
因此「材質」只能由 `#pos`（補充描述，寫入 `ui.extra`）承擔，這也是該欄位的設計用途。

### 3.2 補充描述（`#pos` → `ui.extra`，四輪逐字相同）

```
black sailor school uniform, red necktie, satin ribbon on the collar, white lace-trimmed sailor collar, black pleated skirt, black thighhighs, black leather loafers
```

### 3.3 負面提示詞（四輪逐字相同）

```
low quality, worst quality, bad anatomy, bad hands, deformed hands, mutated hands, extra fingers, fused fingers, blurry, 
large pussy, dark pussy, rough pussy, mature pussy, large breasts, tall body, mature face, censored, monochrome hair
```

（= 使用者原設定去掉 `clothing` 一詞，理由見 `2.2`）

## 4. 四組 Prompt（唯一差異 = 動作標籤）

每輪生成前都開「完整提示詞」（`#btnPreview`）檢查，確認舊動作標籤已移除、沒有兩組互斥姿勢並存。

**R0 基準站姿**（`standing`）

```
masterpiece, best quality, amazing quality, solo, simple background, 1girl, school uniform, pleated skirt, black_serafuku, white_sailor_collar, black_skirt, black_thighhighs, loafers, necktie, standing, full body, black sailor school uniform, red necktie, satin ribbon on the collar, white lace-trimmed sailor collar, black pleated skirt, black thighhighs, black leather loafers, amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye, single hair bun, mole under eye, mature female
```

**R1 回頭**（`looking back`；已移除 `standing`）

```
masterpiece, best quality, amazing quality, solo, simple background, 1girl, school uniform, pleated skirt, black_serafuku, white_sailor_collar, black_skirt, black_thighhighs, loafers, necktie, looking back, full body, black sailor school uniform, red necktie, satin ribbon on the collar, white lace-trimmed sailor collar, black pleated skirt, black thighhighs, black leather loafers, amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye, single hair bun, mole under eye, mature female
```

**R2 坐姿**（`sitting`；已移除 `looking back`）

```
masterpiece, best quality, amazing quality, solo, simple background, 1girl, school uniform, pleated skirt, black_serafuku, white_sailor_collar, black_skirt, black_thighhighs, loafers, necktie, sitting, full body, black sailor school uniform, red necktie, satin ribbon on the collar, white lace-trimmed sailor collar, black pleated skirt, black thighhighs, black leather loafers, amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye, single hair bun, mole under eye, mature female
```

**R3 跑步**（`running`；已移除 `sitting`）

```
masterpiece, best quality, amazing quality, solo, simple background, 1girl, school uniform, pleated skirt, black_serafuku, white_sailor_collar, black_skirt, black thighhighs, loafers, necktie, running, full body, black sailor school uniform, red necktie, satin ribbon on the collar, white lace-trimmed sailor collar, black pleated skirt, black thighhighs, black leather loafers, amora, blonde hair, hair ornament, long hair, purple eyes, blue eyes, hair over one eye, single hair bun, mole under eye, mature female
```

## 5. 逐張生成結果與歷史紀錄

| 輪次 | 圖片檔（`D:\ComfyUI_output`） | image_id | Seed | steps/CFG/sampler/scheduler | 差異標籤 | 正向 prompt 長度 / hash | 入庫 |
|---|---|---|---|---|---|---|---|
| R0 | `ui_ff7ab5a9-2207-4237-a3c6-6170a386d8c1_00001_.png` | `e7d08882c90d292892951563` | 20261203 | 25 / 6 / dpmpp_2m / karras | ＋`standing` | 515 / `-jbo8d0` | ✓ `ui_ingest` |
| R1 | `ui_e1172526-71c4-42e3-ba98-38f6835ecc14_00001_.png` | `8344f5549db1facc27b66294` | 20261203 | 25 / 6 / dpmpp_2m / karras | −`standing` ＋`looking back` | 519 / `-q6s00s` | ✓ `ui_ingest` |
| R2 | `ui_6613f2c2-8607-4d0d-8855-dc1a60372868_00001_.png` | `5894b0b1a803102d0d0f130c` | 20261203 | 25 / 6 / dpmpp_2m / karras | −`looking back` ＋`sitting` | 514 / `-y6aj8q` | ✓ `ui_ingest` |
| R3 | `ui_2a912125-c8a1-44f7-8fc3-5da8213cdd2c_00001_.png` | `8d301eedd4dc1e3a42a23745` | 20261203 | 25 / 6 / dpmpp_2m / karras | −`sitting` ＋`running` | 514 / `-oey2ev` | ✓ `ui_ingest` |

四筆紀錄的 `ckpt / steps / cfg / sampler / scheduler / seed / batch_size / sel / loras（名稱＋權重 0.8＋10 個觸發詞＋autoTrigger）/ extra_raw / prompt` 均逐項核對一致；
`images.width/height` 與 `generation.width/height` 皆為 `1024 / 1024`；`status = ok`。

## 6. 視覺判斷（逐張看圖比對）

角色可辨識特徵（LoRA Group 1）：金髮、紫／藍眼、遮眼髮束、單丸子頭＋黑色髮飾、眼下痣、藍色耳飾。

### 6.1 角色一致性

| 特徵 | R0 | R1 | R2 | R3 |
|---|---|---|---|---|
| 金髮 | ✓ | ✓ | ✓ | ✓ |
| 紫／藍眼 | ✓ | ✓ | ✓ | ✓ |
| 遮眼髮束 | ✓ | ✓ | ✓ | ✓ |
| 單丸子頭＋黑色髮飾 | ✓ | ✓ | ✓ | ✓ |
| 成熟女性臉型 | ✓ | ✓ | ✓ | ✓ |

**四張為同一角色**，髮型／臉部／體型無跨張漂移。

### 6.2 服裝一致性

| 服裝要素 | R0 | R1 | R2 | R3 |
|---|---|---|---|---|
| 黑色水手服（款式） | ✓ | ✓ | ✓ | ✓ |
| 白色水手領 | ✓ | ✓ | ✓ | ✓ |
| 紅色領帶（配件） | ✓ | ✓ | ✓ | ✓ |
| 黑色百褶裙 | ✓ | ✓ | ✓ | ✓ |
| 黑色過膝襪 | ✓ | ✓ | ✓ | ✓ |
| 黑色樂福鞋 | ✓ | ✓ | ✓ | ✓ |
| 襪口蕾絲襯邊 | ✓ | ✓ | ✕（素面） | ✕（素面） |
| 胸口校徽徽章 | ✕ | ✕ | ✓（新增） | ✓（新增） |
| 頸部深色蕾絲頸飾 | ✕ | ✕ | ✓（新增） | ✓（新增） |

- **主體服裝 6 項在四張完全一致**：款式、配色、配件都守住了，沒有服裝消失、整體換裝或主色改變。
- **細節層級有漂移**：R2／R3 出現 R0／R1 沒有的胸口校徽與頸部蕾絲頸飾，且過膝襪的蕾絲襯邊消失。
  這是「服裝重建／配件漂移」輕微徵兆，但只影響裝飾細節，不影響整體辨識度。
- **著裝完整**：四張皆全身著裝，沒有走光、衣物重建失敗或服裝消失。
- **材質**：模型對 `satin`／`lace`／`leather` 的表現偏弱（四張的布料光澤與蕾絲細節不一致），只能算「大致符合」，不能算嚴格通過。

### 6.3 動作差異

| 輪次 | 動作 | 判斷 |
|---|---|---|
| R0 | 直立全身站姿 | 基準 ✓ |
| R1 | 前傾回頭越肩 | 與 R0 明顯不同 ✓ |
| R2 | 坐姿（坐於方塊、手扶下巴） | 與 R1 明顯不同 ✓ |
| R3 | 跨步奔馳 | 與 R2 明顯不同 ✓ |

四張動作各自清楚、互不重疊，沒有出現姿勢標籤與畫面不符。

## 7. 歷史入庫與 UI 驗收

| 項目 | 結果 |
|---|---|
| 圖片入庫 | 4 張全部入庫，`status=ok`、`meta_source=ui_ingest`；`GET /api/history/status` 的 images 231 → **235** |
| 尺寸保存 | 4 筆 `images.width/height` 與 `generation.width/height` 皆為 `1024/1024`（前一階段尺寸修復生效） |
| 最近條即時更新 | 每輪生成結束後「最近」條立即換成新圖（**全程未重新整理頁面**），前一階段「生成後歷史即時更新」修復生效 ✓ |
| 歷史卡 | 歷史庫第一頁前 4 張依序為 R3、R2、R1、R0；卡片 meta 顯示 `ui_2a912125-….png · 1024×1024` 等，尺寸正確 |
| 燈箱 | `#lbMeta` 顯示 `1024×1024 · 種子 20261203 · ui_2a912125-c8a1-44f7-8fc3-5da8213cdd2c_00001_.png`，圖片可正常載入 |
| 舊紀錄 | G1 的四張仍顯示 `?×?`（那批紀錄產生於尺寸修復之前，且本輪未執行 migration）→ 預期現象，非本輪缺陷 |
| Console | 無錯誤、無錯誤 toast |
| pending_ingest | 38 → 42（4 筆新圖 indexed），既有機制正常 |

## 8. 未通過項目、限制與風險

1. **服裝一致性只算「部分通過」**：主體 6 項要素 4/4 一致，但細節層級 R2／R3 出現新增的校徽與頸部蕾絲頸飾、且過膝襪蕾絲襯邊消失。
2. **負面提示詞被動過一項**（移除 `clothing`）。這是本輪唯一一處偏離使用者既有設定的修改，理由與原文見 `2.2`；若要還原，見第 9 節。
3. **只驗證單一 seed（20261203）、單一 LoRA 權重（0.80）、單一 checkpoint**。本輪結果不能外推成「跨 seed 也穩定」。
4. **材質只能靠 `#pos` 自由文字**，前端標籤庫沒有材質詞，模型對 satin／lace／leather 的表現本來就弱；材質判定僅為人工觀察，證據強度低。
5. **R2 的方塊坐墊是模型自帶**，不是固定項，屬額外變因（不影響服裝判定）。
6. **沒有參考圖／Image-to-Image 路徑**（本機無 clip_vision／photomaker，程式也沒有 IPAdapter 節點），角色一致性仍只靠 LoRA ＋ 觸發詞。
7. **沒有做 migration、沒有刪改任何既有歷史資料**，歷史庫僅以 `mode=ro` 唯讀查詢。
8. **服務全程未重啟**，仍是使用者重啟後的 PID 2800（ComfyUI）／15692（Simple UI）。
9. `devtools/LESSONS.md` **不存在**（指定路徑與根目錄皆無），依指示只記錄、不自行建立。

## 9. localStorage 影響與還原方式

本輪透過真實 UI 操作（等同一般使用者操作）改動了瀏覽器端設定：

| key | 驗收前 | 驗收後 |
|---|---|---|
| `sel` | `[]` | 13 個標籤（12 固定 ＋ 1 動作） |
| `ui.extra` | `null` | 材質／配色補充描述（見 `3.2`） |
| `ui.settings.neg` | 使用者原設定（含 `clothing`） | 同上但**移除 `clothing`** |
| `ui.settings.seed` | `-1`（隨機） | `20261203` |
| `ui.loras` | Amora `enabled=false` | Amora `enabled=true`（權重與觸發詞未動） |

- 驗收前的完整備份已存於 `%TEMP%\g1b_ls_backup.json`（含 `sel`／`ui.extra`／`ui.settings`／`ui.loras`），要還原就把該檔的 `keys` 覆蓋回 localStorage 再重新整理。
- 目前介面停留在「G1b 固定服裝＋跑步」的狀態，可直接再生成同設定的圖；若要改回原本的負面提示詞，只要把 `clothing` 加回去即可。

## 10. Git 最終狀態

- HEAD `afbd60d84173fc72e70a49e06910f3d3d69748c2`、Branch `main`、`## main...origin/main [ahead 3]` —— **與開始前完全相同**。
- 本次**沒有任何 Git 寫入**（未 stage／commit／push／reset／restore／stash／checkout／clean）。
- 工作區仍是 4 個 tracked modified（皆為使用者既有修改，本次未觸碰）＋ 既有 untracked；本次**只新增一個檔案**：
  `devtools/reports/g1b-fixed-outfit-different-actions.md`（本報告）。
- 專案外新增：4 張 PNG（`D:\ComfyUI_output`）與備份（`%TEMP%\g1b_ls_backup.json`）。

## 11. 一句話結論

**G1b 通過（有保留）**：把服裝真正固定成標籤（黑水手服＋白水手領＋紅領帶＋黑百褶裙＋黑過膝襪＋黑樂福鞋）＋ 材質描述後，同一角色（Amora LoRA 0.80＋10 個觸發詞）在站姿／回頭／坐姿／跑步四種動作下**服裝主體 6 項要素全部一致、角色特徵 6 項全部穩定、動作差異清楚、無走光或服裝消失**；未通過的是**服裝細節層級**（R2／R3 多出校徽與頸部蕾絲頸飾、過膝襪蕾絲襯邊消失）與**材質表現**（模型對 satin／lace／leather 弱）。歷史與 UI 驗收全數通過：4 張即時入庫、最近條即時更新、歷史卡與燈箱尺寸皆正確顯示 `1024×1024`。