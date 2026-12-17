# Smart Character Swap — LoRA 特徵辨識與標籤替換規則設計

- 日期：2026-12-04（Asia/Taipei）
- 任務性質：唯讀調查與設計；僅新增本報告
- 設備：DESKTOP-ADPHHAP
- 授權範圍：使用者同意進入規則設計階段。本輪未修改程式碼、設定、模型或使用者資料；未啟動／停止正式服務；未執行 Git 寫入。

## 1. 設計目標

讓一般使用者只需：

1. 從歷史圖片選一張參考圖。
2. 選擇想換成的目標 LoRA。
3. 確認一份白話的替換預覽。
4. 按「套用」，沿用目前 Simple UI 的生成流程。

內部才處理標籤分類、LoRA 觸發詞、視覺分析、衝突與不確定性。

本功能第一階段是「看圖理解並重組 Prompt」，**不是** img2img、IPAdapter 或其他像素級參考圖條件控制。現有工作流沒有證據顯示已具備這些影像條件節點；不得讓 UI 暗示生成結果會複製參考圖的構圖或姿勢。

## 2. 調查基準與範圍

- Repo：`C:\ComfyUI\simple_ui`
- Branch：`main`
- HEAD：`17ab0d04a41c98cf58400dafa88c6ad852350798`
- Remote：`https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- Git 起始狀態：`main...origin/main [ahead 4]`
- 起始 tracked modifications：`app.css`、`app.js`、`devtools/README.md`、`devtools/reports/README.md`、`history_db.py`。
- 起始已有多個 untracked 測試、報告與 `代辦項目.md`；本輪沒有碰觸。
- CodeGraph status：60 files、2,235 nodes、9,276 edges；pending changes 5 added、2 modified。未執行 sync，所有引用均以 CodeGraph 回讀磁碟原始碼為準。
- 已讀取 `C:\ComfyUI\AGENTS.md`、Repo `AGENTS.md`、Smart Character Swap readiness / benchmark / semantic acceptance、G1 與 G1b 驗收報告。
- `devtools/LESSONS.md` 不存在；未建立。
- 本輪只讀取程式碼與報告，沒有跑正式服務、沒有執行生圖或 GPU 測試。

## 3. 現有能力盤點（可沿用，不需重建）

### 3.1 標籤分類

`tag_categories.js` 已提供 `TagCategories.has/of/categories`，目前分類：

- character：角色特徵
- clothing：服裝配件
- body：人物設計
- pose：姿勢動作
- expression：表情視線
- composition：畫面構圖
- background：背景場景
- style：畫風品質
- adult：成人內容
- other：其他

分類資料涵蓋大量 Danbooru 標籤。未知標籤會回傳 other；要判斷是否真的存在分類，必須搭配 `has()`，不可把 `of() === other` 當成已知。

### 3.2 現有角色替換分類規則

`app.js` 的 Category Apply planner 已有：

- `caInfo()`：標籤正規化與分類。
- `caIsGenericChar()`：辨識人數、髮型、眼睛、年齡、種族／物種、身體等通用詞。
- `caRoleGroup()`：把 character 分成角色專名（含作品名）、可能角色名、通用外觀特徵；也會標示跨角色服裝、人物設計、表情。
- `caBuildCandidates()`、`caPlanApply()`：產生候選與替換計畫，保留未選分類、阻止缺少替換來源時的隱含刪除。
- `caCommit()`：預覽確認後才套用。

這套分類不是完美的角色識別器，但已經有避免「把所有 character 分類標籤都當成角色名」的安全基礎。Smart Swap 應擴充／重用它，不應再造另一套標籤分類字典。

### 3.3 現有素材加入流程

`app.js` 的 Compose planner 已有：

- 從歷史圖片加入一或多個素材來源。
- `cpPlan()` 對來源圖片產生候選，檢查目前 Prompt、其他素材已加入標籤及 `#pos` 自由文字是否已有相同內容。
- `cpSubmitList()`、`cpCommitTags()` 透過 `Tags.addTags()` 增量加入。
- 素材來源以 image_id 區分，避免不同來源同名標籤的勾選狀態互相污染。

Compose 目前是「加入素材」而非完整換角：只增量新增，不會安全地移除目前角色特徵。Smart Swap 可以沿用來源選擇、圖片資料與預覽 UI，但必須另有明確的替換計畫；不能把「加入素材」誤當成已完成換角。

### 3.4 LoRA 與 Prompt

- `prompt_core.js::derivePromptModel()` 是目前 Prompt 組裝入口。
- LoRA 的 `personalTriggers` 優先於 `triggers`，並由 `autoTrigger` 控制觸發詞是否啟用；LoRA disabled 時不加入。
- `server.py::_lora_meta_extract()` 從 safetensors metadata 讀取 `modelspec.trigger_phrase`、`modelspec.trigger_words`、`ss_trigger_words` 等欄位，回傳 `triggerWords`。這些是模型作者提供的詞，不代表每個詞都是角色視覺特徵。
- Civitai `trainedWords` 以 `groups: string[][]` 保存；一個元素可能是一整組逗號分隔的詞。這些群組應保留來源與群組邊界，不應一開始就攤平成無來源的字串清單。
- 不新增第二套 LoRA 管理器，不自行拼接另一份 Prompt；預覽與提交均應沿用 `PromptComposer`。

### 3.5 WD14 與 Vision AI

- WD14 是現有 CPU Worker，輸出一般標籤與角色標籤；維持 CPU，不改 GPU provider。
- Qwen3-VL-2B Q4_K_M + Q8 mmproj 已在 RTX 3060 12GB 完成單張 Benchmark，暖機後精簡輸出約 1.34–1.41 秒。
- 五張語意驗收顯示：模型能描述髮色、眼睛、服裝、姿勢、構圖等大方向，但 A、B 兩張黑髮非目標角色都被誤判為 Amora，甚至在模型自己判定 blonde hair contradicted 的同一份輸出中仍給 target=yes、confidence=0.95。
- 因此 Qwen 的 `target_match`、`confidence` 不得作為自動換角決策；模型只提供「可觀察特徵候選」，由規則引擎產生可審查計畫。

## 4. 核心規則設計

### 4.1 先把 LoRA 詞分成不同用途

不要把所有 trigger words 當成一組「角色特徵」。每個詞／群組應在內部歸入以下用途：

| 用途 | 例子 | 換角處理 |
|---|---|---|
| 啟動詞／角色名 | `amora`、`2b (nier:automata)` | 目標 LoRA 啟用時加入；來源角色名可列為候選移除 |
| 角色外觀錨點 | `blonde hair`、`single hair bun`、`mole under eye` | 只有在來源特徵明確衝突、目標詞可信且使用者選擇「跟隨角色外觀」時，才建議替換 |
| 角色專屬配件 | 特定髮飾、耳飾、徽章 | 預設保留或提醒；只有明確屬於目標角色、且非原圖服裝保留需求時才加入 |
| 角色服裝 | 制服、禮服、特定制服配件 | 與一般換角分開；預設保留原圖服裝 |
| 姿勢／表情／構圖／背景 | running、smile、full body、classroom | 預設沿用來源，不隨角色替換 |
| 風格／品質 | masterpiece、anime coloring 等 | 保留目前設定，不由角色 LoRA 自動覆蓋 |
| 未知／混合描述 | 不在標籤庫、長句、自由文字 | 原樣保留並提示，不自動拆解或刪除 |

來源優先順序（只是證據可信度，不等於自動分類正確）：

1. 使用者已手動確認的 LoRA 個人觸發詞／角色特徵。
2. 本機 safetensors metadata 的 triggerWords。
3. 使用者已連結版本後取得的 Civitai trainedWords 群組。
4. Vision AI 對圖片的觀察。
5. 單純依文字猜測的項目一律最低信任。

特別注意：metadata／Civitai 作者詞有可能同時包含啟動詞、訓練描述、服裝與通用標籤；不得把「作者提供」等同「角色專屬」。

### 4.2 角色身份與視覺特徵分離

規則引擎不要問 Vision「這是不是 Amora？」；改問：

- 圖中可見幾個角色？
- 髮色／眼睛／髮型／明顯配件分別是什麼？
- 每項是 supported、contradicted 還是 uncertain？
- 服裝、姿勢、表情、構圖、背景各是什麼？

角色身份只依明確來源詞與使用者確認的身份錨點處理。髮色等視覺特徵可協助發現衝突，但不能單獨作為角色身份結論。Vision 回報與候選特徵互相矛盾時，該項標為 uncertain，不能靠模型自報的 0.95 confidence 強行通過。

### 4.3 衝突與替換決策

每一個候選標籤的內部動作只允許：

- `keep`：保留。
- `add`：加入目標角色詞。
- `replace`：移除明確衝突的來源詞，再加入目標詞。
- `review`：使用者確認。
- `unknown`：無法安全判斷，原樣保留。

規則：

1. **只有明確配對才可 replace**：例如來源髮色標籤與目標髮色標籤互斥，且目標髮色是使用者確認的角色錨點。
2. **不可只因同分類就互斥**：`character` 分類含人數、髮型、眼睛、年齡等大量通用描述；不得清空整個 character 類。
3. **未知與自由文字永遠不自動刪除**：包含 `#pos` 中不能確定分類的內容。
4. **同時存在兩個候選、無法確定是否同一角色時，標為 review**，不猜。
5. **Negative 永遠不由 Smart Swap 改寫**；保留使用者完整 raw string。
6. **不確定、看不清、模型 JSON 解析失敗、欄位不符 schema 時，整份分析不得提交**；保留原 Prompt。
7. 不要把目標 LoRA 的所有觸發詞都自動加入。只加入必要啟動詞與使用者確認的目標特徵；其餘作者詞可供預覽選擇。

### 4.4 服裝政策

第一版預設：**換角色，保留原圖服裝、姿勢、表情、構圖與背景。**

- 目標 LoRA 的角色髮型／髮色／眼睛等外觀錨點可以列為候選。
- 目標 LoRA 作者詞中的服裝詞不得自動覆蓋來源服裝。
- 若使用者希望連服裝也換成目標角色的招牌服裝，另提供一個清楚的選項「連角色服裝一起換」；只有已明確辨識為服裝的詞才加入替換計畫。
- 髮飾、耳環、項鍊等配件需逐項判斷；不能一律當成服裝，也不能一律當成身份特徵。
- G1b 已證明同一角色 LoRA 可以在固定服裝下更換動作；這支持把服裝與姿勢獨立保留，而不是把整組外觀一次清空。

## 5. 第一版 MVP 範圍

### 使用者流程

1. 從歷史圖片燈箱按「智慧換角」。
2. 選擇一個目標 LoRA（沿用現有 LoRA 清單；不建立第二個 LoRA 管理 UI）。
3. 系統依序執行 WD14 標籤讀取與 Vision 特徵分析；Vision 按需啟動，WD14 維持 CPU。
4. 規則引擎產生替換預覽。
5. 使用者看到白話摘要，例如：
   - 角色：來源角色名稱 → Amora
   - 外觀：黑髮 → 金髮；藍眼 → 紫眼（若證據不足則列為需確認）
   - 服裝：保留來源服裝
   - 姿勢／背景：保留
6. 使用者按「套用」，再沿用目前 Prompt 預覽與生成按鈕。

### 第一版限制

- 只支援單一主要角色。
- 偵測到 2 個以上角色或角色數量不確定時，停止自動替換，提示目前版本只支援單角色；不猜測要替換哪一位。
- 只處理有可讀圖片來源的歷史圖片。
- 優先支援具有完整歷史 Prompt／標籤資料的圖片；沒有原始 Prompt 的歷史圖片需先走 WD14 重新分析，並明確標示為「依圖片重新推測」，不能假裝是原始 Prompt。
- 第一版不做批次分析、不做多圖角色追蹤、不做專用模型訓練、不做 img2img／IPAdapter。
- 不自動下載或安裝模型，不修改正式 ComfyUI workflow。

## 6. Prompt 提交與資料安全

- 所有分析與替換都先在暫存 plan 中完成；未按「套用」不改動目前狀態。
- Preview 顯示「保留／新增／移除／需確認」差異。
- 提交只更新 Positive 標籤列與使用者明確選擇更新的補充描述；Negative raw string、Seed、尺寸、步數、CFG、Checkpoint 及其他 LoRA 設定維持不變。
- 目標 LoRA 若目前未啟用，預覽需明確顯示「套用時會啟用此 LoRA」；未確認前不得靜默修改 `ui.loras`。
- 透過既有 `Tags.snapshot/restore` 或既有安全提交入口更新標籤；LoRA 觸發詞由 `PromptComposer` 統一組裝，不手動把觸發詞再塞進 `#pos` 造成重複。
- `#pos` 未知文字預設保留；第一版不做自然語言自由文字重寫。
- 不新增 localStorage key，直到原型證明需要保存 per-LoRA 特徵設定。若之後需要持久化，優先評估在現有 `ui.loras` 項目中增加明確版本化的 `characterProfile`，並提供備份／遷移與舊版相容測試；本輪不授權此變更。

## 7. 最小內部資料契約（設計草案）

Vision adapter 的輸出應只描述可見事實，不提供最終刪除決策。欄位固定、短輸出、嚴格驗證：

```json
{
  "character_count": 1,
  "observations": {
    "hair_color": {"value": "black", "status": "supported"},
    "eye_color": {"value": "blue", "status": "supported"},
    "hairstyle": {"value": "long hair", "status": "supported"},
    "clothing": [{"value": "school uniform", "status": "supported"}],
    "accessories": [],
    "pose": {"value": "running", "status": "supported"},
    "expression": {"value": "smiling", "status": "uncertain"},
    "composition": {"value": "full body", "status": "supported"},
    "background": {"value": "simple background", "status": "supported"}
  },
  "uncertain_fields": []
}
```

- `status` 僅允許 `supported`、`contradicted`、`uncertain`。
- 這份 JSON 是結構示例，不是本輪模型已通過的 schema。
- adapter 必須驗證型別、必填欄位、列舉值、長度及角色數量；解析失敗即 fail closed。
- 規則引擎再將觀察與目標 LoRA 的候選特徵比對，輸出 `keep/add/replace/review/unknown`。此決策不由 Vision 模型生成。

## 8. 原型驗收標準

開始寫程式前先以純函式測試規則，不呼叫模型、不連正式服務。至少涵蓋：

1. Amora 對黑髮非目標圖：不可因髮型相似就判定為 Amora；若黑髮與目標髮色錨點衝突，需提出外觀衝突提醒。
2. Amora 對 Amora 近景：不移除已支持的角色特徵。
3. Amora 對 Amora 全身跑步圖：保留 running、full body、背景與來源服裝。
4. 目標 LoRA 作者詞含制服／裙子：預設不覆蓋來源服裝。
5. 來源含未知自由文字：原樣保留。
6. 來源沒有原始 Prompt：明確標記 WD14 推測來源，不把推測寫回原始歷史資料。
7. 兩個以上角色或角色數量 uncertain：阻止自動套用。
8. JSON 欄位缺漏、錯型別、截斷或多餘文字：拒絕整份分析。
9. Negative 有自訂內容：逐字不變。
10. 目標 LoRA 未啟用：只有使用者確認套用時才啟用，取消則完全不動。

驗收門檻：規則測試全通過；既有 Prompt／LoRA／歷史測試不回歸；至少 5 張代表圖人工覆核；使用者可清楚理解預覽；未確認前沒有任何正式 Prompt／localStorage 寫入。

## 9. 主要風險與控制

| 風險 | 等級 | 控制 |
|---|---|---|
| Vision 對相似角色 false positive | P1 | 不使用 target_match；以特徵觀察＋規則＋預覽處理 |
| 把作者 trigger 當成角色專屬特徵 | P1 | 保留來源／群組；不自動套用所有詞 |
| 把服裝／姿勢誤當角色身份 | P1 | 分離類別；預設保留來源服裝與動作 |
| 多角色替錯對象 | P1 | MVP 單角色；count > 1 或 uncertain 時停止 |
| 舊歷史缺 Prompt | P2 | WD14 重推並標示推測，不偽裝成原始資料 |
| JSON 格式錯誤 | P1 | 嚴格 schema；fail closed |
| Vision 與 ComfyUI VRAM 共存未驗證 | P2 | 按需執行；整合前另行受控驗收，不假設可共存 |

## 10. 結論與實作建議

**設計結論：可進入純規則原型實作，不應直接整合 Vision 自動決策。**

建議分兩個小階段：

- **原型 A（先做）**：不啟動 Qwen，使用既有 LoRA 詞、WD14 標籤、`TagCategories`、`caRoleGroup` 與純函式規則，建立「來源角色 → 目標 LoRA」的替換 plan 和預覽。先證明分類／替換不會誤刪服裝、姿勢、背景、自由文字。
- **原型 B（後做）**：再接 Qwen，只補充圖片可見特徵與不確定提示。Qwen 失敗或離線時，基本規則流程仍可用；Vision 不可用不應阻斷基本生圖。

不引入新的分類系統、第二套 Prompt 管理、長駐多使用者服務或模型訓練。第一版只支援單角色與既有 LoRA。

## 11. Git 與報告狀態

- 本輪只新增本報告：`devtools/reports/smart-character-swap-rule-design.md`。
- 沒有修改既有程式碼、設定、模型或使用者資料。
- 沒有 stage、commit、push、reset、restore、stash、checkout 或 clean。
- 起始工作區所有 tracked modifications 與 untracked files 均保留。
- 本輪未執行程式測試（唯讀設計任務，無程式碼修改）。
- 報告建立後已執行 `git diff --check`：沒有 whitespace error，只有既有檔案 LF→CRLF 提醒；另以 Python UTF-8 讀回確認報告 271 行、無尾端空白並以換行結尾。

---

**一句話結論：** 把 Qwen 限定為「看圖描述」，用既有 TagCategories／角色分類規則與 LoRA 來源詞建立替換計畫，預設保留服裝、姿勢、背景及未知文字，使用者只需確認白話預覽；先驗證純規則原型，再接 Vision AI。
