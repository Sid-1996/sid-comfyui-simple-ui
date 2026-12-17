# Smart Character Swap — 套用安全與 UX 診斷

- 日期：2026-12-04（Asia/Taipei）
- 任務性質：唯讀程式審查、UX 診斷與設計建議；未修改程式碼或使用者資料。
- Repo：`C:\ComfyUI\simple_ui`
- Branch／HEAD：`main`／`17ab0d04a41c98cf58400dafa88c6ad852350798`
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- 起始 Git：`main...origin/main [ahead 4]`；tracked 修改與既有 untracked 檔案均保留。
- CodeGraph：71 files、2,669 nodes、11,229 edges；index up to date。
- 必讀：兩份 AGENTS.md、Smart Swap rule design、prototype A、UI integration design、UI safety fix、P1/P2 修正報告、live3 Chrome acceptance，以及實際 `app.js`、`tags.js`、`lora_migration.js`。
- `devtools/LESSONS.md` 不存在；未建立。
- 未操作真實瀏覽器、未啟停服務、未生圖、未改 localStorage／DB／模型／圖片；未執行 Git 寫入。

---

## 1. 結論

本輪有兩個明確結論：

1. **正式套用目前仍有 P1 部分提交風險，修正前不應進行真正套用驗收。**
2. **現有 UX 把系統缺少的角色辨識資料要求使用者手動輸入，責任分配不符合「一般使用者容易上手」的產品目標。** 這不是單純文案問題，應調整整個流程。

建議先修正提交安全，再依新的 UX 方案調整 UI；不要只把現有欄位換成更長的說明文字。

## 2. P1：正式套用不是原子操作，失敗可能留下半套狀態

### 2.1 實際程式路徑

`app.js::swApply()` 目前依序執行：

1. 若目標 LoRA 尚未啟用，修改 `S.loras` 並呼叫 `loraSave()`，持久化 `ui.loras`。
2. 先修改 DOM 的 `#pos.value`，再寫入 `localStorage["ui.extra"]`。
3. 若標籤不同，呼叫 `Tags.restore(view.sel)`。
4. 更新警告並關閉 Modal／燈箱。

### 2.2 可確認的失敗情境

| 失敗位置 | 可能殘留狀態 |
|---|---|
| `loraSave()` 失敗 | `S.loras` 已先在記憶體被改成 enabled；沒有恢復舊陣列 |
| `ui.extra` 寫入失敗 | LoRA 可能已持久化啟用；`#pos` DOM 已改值；標籤尚未提交 |
| `Tags.restore()` 儲存失敗 | Tags 內部 state 已更新，但 `tags.js::save()` 會 catch storage exception，呼叫端無法得知持久化失敗 |
| 後續更新或渲染拋出例外 | 前面已成功的持久化寫入沒有統一 rollback |

因此目前錯誤訊息不能保證「沒有寫入任何內容」或「失敗後回到原狀」。

### 2.3 額外副作用：Tags.restore 不適合直接當 Smart Swap 的提交 API

`tags.js::restore(sel)` 會：

- 替換標籤選取。
- 將排序模式改為 `manual`。
- 呼叫 `commit()`。
- `commit()` 透過 `save()` 寫入 `sel`、`combos`、`adult`、`showEn`、`ui.moreCats`、`ui.selSortMode`、`ui.learnedTags` 等多個 keys。
- `save()` 對 localStorage 例外採 catch，不回報持久化成功與否。

Smart Swap 的預期提交範圍只有 `sel`、`ui.extra`，以及在必要時啟用目標 LoRA 的 `ui.loras`。不應藉由 restore 改動其他標籤偏好，也不應把排序模式切成手動。

### 2.4 建議修正方式（不引入大型交易框架）

採用最小範圍的 prepare → commit → verify → rollback：

**Prepare**
- 在任何正式寫入前計算新 `sel`、`ui.extra`、`ui.loras`。
- 保存三個 key 的原始 raw string（包含原本不存在的 null 狀態）。
- 保存 `S.loras` 與 Tags 當前記憶體狀態；確認目標 LoRA、migration 狀態、plan fingerprint 都仍有效。

**Commit**
- 只寫入必要 keys；不呼叫會額外寫入多個偏好 key 的 `Tags.restore()`。
- 不要先更新 DOM；以持久化值為提交依據。
- 若需透過 Tags 模組更新內部 state，應提供最小範圍且可回報成功／失敗的 API；不要從 app.js 直接操作 Tags 私有 state。

**Verify**
- 逐項讀回 raw value，與準備的新值逐字比對。
- 全部成功後才同步 DOM／LoRA UI／Tags UI，並關閉 Modal。

**Rollback**
- 任一持久化寫入或讀回驗證失敗，恢復三個 key 的原始 raw value（原本不存在就 removeItem）。
- 同時恢復 `S.loras`、Tags 內部 state、`#pos` DOM 與相關 UI。
- rollback 也必須讀回驗證；若 rollback 本身失敗，明確顯示「資料回復未能確認」，保留診斷資訊，不宣稱已復原。

注意：localStorage 沒有多 key 原子交易。這個方案是以快照、最小寫入、讀回驗證與補償式回復達到本機應用可接受的可靠性；不要把它描述成真正 ACID transaction。

**風險等級：P1，正式套用前必須修正。**

## 3. Stale／fingerprint 審查

### 3.1 已存在的保護

目前 `swFingerprint()` 已包含：

- 來源 image id／URL、來源類型、來源標籤快照欄位。
- 歷史 extra 內容與可用狀態。
- 目標 LoRA 是否存在、enabled、triggers、autoTrigger、strength。
- 身份錨點、角色數確認、逐項 overrides。
- Prompt 來源、目前 `#pos`、`ui.extra`、生圖執行狀態。

`swApply()` 在寫入前重新計算 fingerprint；不一致會拒絕提交。另有 `tags:change` 與 `#pos input` 事件將預覽標為 stale。live3 已驗證切換 LoRA 會清除舊身份與 plan。

### 3.2 仍有的覆蓋缺口

- `swBuildInput()` 會把目標 LoRA 的 `authorGroups` 納入 plan，但 `swFingerprint()` 沒有納入 `authorGroups`／`authorSuggestions`。若作者建議詞在預覽期間更新，現有 fingerprint 不一定識別這個 plan 依賴的資料已變。
- `SW.sourceSel` 是開啟 Modal 時保存的來源標籤快照；fingerprint 使用這個快照，而 `swBuildInput()` 會重新呼叫 `swSourceInfo(SW.it)` 讀來源資料。若同一 history item 在預覽期間被更新，fingerprint 可能沒有比較到 planner 實際使用的新來源標籤。
- 動態 stale mismatch 尚未在真實 Chrome 觸發驗證。live3 僅完成程式路徑檢查與正常流程驗收，沒有按下正式套用來觸發 mismatch。

建議：
- fingerprint 必須涵蓋 planner 的完整有效輸入；最簡單可靠的方式是對 `swBuildInput()` 的正規化結果計算 fingerprint，而非維護一份容易漏欄位的平行清單。
- 來源標籤需與 plan 實際使用的來源一致；若採用 immutable snapshot，就明確驗證 history item identity/version 未變。
- 在正式套用修正後，以可回復的隔離測試或受控瀏覽器測試驗證 stale：預覽後改變來源、Prompt、目標 LoRA 資料，應立即 disabled 或至少在提交前拒絕，且沒有任何寫入。
- stale 觸發測試不應透過正式寫入使用者資料製造；可用測試替身或隔離分頁／fixture。

這些屬 P2 覆蓋完整性改善；P1 的部分提交問題優先處理。

## 4. UX 診斷：目前為什麼要使用者輸入這些資訊

### 4.1 現有流程（程式碼證實）

`app.js::swRender()` 要求使用者：

1. 選目標 LoRA。
2. 手動輸入角色名稱（placeholder 例如 Amora）。
3. 自己勾選作者提供詞，這些詞旁標註「作者提供，需你確認」。
4. 手動輸入「其他你確認的外觀特徵」，placeholder 例如 `blonde hair, purple eyes`。
5. 勾選「我確認以上是目標角色的身份」。
6. 勾選「我確認這張圖只有一位主要角色」。
7. 才能產生預覽。

這不是猜測：`canPlan` 明確要求 `targetName`、`anchor.confirmed`、非空 `anchor.name` 與 `countConfirmed`。

### 4.2 為什麼程式目前會這樣設計

- 原型 A 的純規則 planner 不會只憑 LoRA 名稱判斷角色身份。
- 作者 metadata／Civitai trainedWords 來源不一，可能混有啟動詞、服裝、通用標籤，不能直接當成角色外觀事實。
- 沒有可靠身份錨點時，核心規則把候選降為 review，不自動 replace。
- 歷史 API 沒有可信的角色數量欄位；目前又未把 Vision 分析接進正式 Smart Swap UI。
- 為了 fail closed，UI 把缺少的身份與角色數證據改成要求使用者手動提供。

這是安全保守的工程補丁，但不是好的產品體驗。使用者不是角色標籤專家，也不知道該如何從作者詞判斷角色特徵。

### 4.3 應移除或降級的使用者輸入

| 現有欄位 | 建議 |
|---|---|
| 角色名稱 | 由選取 LoRA 的 display/name 自動帶入；只有名稱模糊或辨識不到時才讓使用者修正 |
| 作者提供詞勾選 | 不要求使用者逐詞挑選；系統內部依來源、類型與可信度分類，預覽時只顯示真正影響結果的候選 |
| 自由文字外觀特徵 | 從主要流程移除，收進「進階修正（選填）」；不填也能走正常流程 |
| 身份確認 checkbox | 改成系統辨識結果卡，使用者確認「目標角色是 X」；不要求輸入內部錨點 |
| 單一角色 checkbox | 系統先估計角色數量；確定單角色不詢問，多角色則要求選擇目標人物或提示目前版本不支援，不確定才提出白話確認 |
| Prompt extra 來源 radio | 改成白話的「保留目前補充描述／改用原圖的補充描述」，提供簡短差異；預設保留目前內容，不把來源選擇當技術設定 |

### 4.4 目前文案還有一個語意問題

目前 UI 說：

> 只更換角色特徵；不會複製這張圖的姿勢、構圖或背景。

但規則設計與 planner 的預設是保留來源的姿勢、構圖、背景與服裝。這句話容易讓使用者誤以為這些資訊不會保留。

建議改為：

> 只更換角色，原圖的服裝、姿勢、表情、構圖與背景都會保留。

若實際 planner 不能保證某一類保留，則必須以預覽結果為準，不能在固定說明中過度承諾。

## 5. 建議的新使用者流程

### 主要流程只保留三件事

1. **選擇原圖**：直接使用燈箱目前的歷史圖片。
2. **選擇目標角色**：選本機 LoRA；顯示友善名稱與縮圖（有可靠素材時）。
3. **檢查換角預覽並確認**：系統列出「會替換／會新增／會保留／需要確認」，使用者只需檢查差異。

### 系統內部自動處理

- 從 LoRA display、metadata、Civitai trainedWords 與使用者已保存的個人資料建立候選角色描述。
- 以圖片分析取得角色數量與可觀察特徵；Vision 只提供觀察，不決定身份或刪除標籤。
- 以既有規則 planner 判斷哪些項目可安全替換。
- 服裝、姿勢、表情、構圖、背景預設保留。
- 未知／自由文字原樣保留。
- Negative 不改寫。

### 不確定時才詢問

例如：
- 「圖片中有兩位人物，要替換哪一位？」（若有可靠的區域／人物選擇能力）
- 「無法確認目標角色的髮色，是否保留原本髮色？」
- 「這張圖片的標籤是系統重新推測的，無法保證和原始提示詞一致。」

不要再顯示「identity anchor」「trainedWords」「character_count」等內部術語。

### 必須正視的能力前提

完全移除手動外觀特徵輸入，必須有可信的系統資料來源。單靠目前 LoRA 作者詞不能保證角色外觀；單靠 WD14 標籤也無法可靠判斷角色身份。

因此需要把「Vision 自動觀察」列為 UX 自動化的技術前提，但不能讓 Vision 的 target_match／confidence 自行決定身份。若 Vision 尚未整合，系統應清楚顯示「目前只能產生有限預覽」，不能假裝已能全自動辨識，也不應把所有缺口塞回一般使用者身上。

## 6. 建議執行順序與停止條件

1. **先修 P1 提交安全**：最小範圍寫入、讀回驗證、rollback、避免 `Tags.restore()` 的旁支副作用。
2. **補齊 fingerprint**：涵蓋 planner 完整有效輸入，尤其 authorGroups 與來源標籤。
3. **重新整理 UX**：移除必填角色名稱與必填自由文字特徵；把人工確認改成結果確認；只在不確定時詢問。
4. **評估 Vision 整合的最小必要範圍**：只做角色數量與可觀察特徵，不輸出身份決策。
5. **再進行真實套用驗收**：使用隔離資料與明確 rollback 測試，先證明成功／失敗兩條路徑，再讓使用者正式使用。

停止條件：若 rollback 無法驗證、來源資料不完整、角色數量不確定或 planner 產生未解決的高風險替換，必須 fail closed，不可提交。

## 7. 本輪狀態

- 唯讀檢查已完成；無程式碼修改。
- 沒有執行測試（本輪是程式審查與 UX 診斷）。
- 沒有操作真實瀏覽器或正式服務。
- 沒有 localStorage、歷史 DB、圖片、模型或設定寫入。
- 沒有 Git 寫入。
- 本報告為本輪唯一新增檔案。

**結論：先修正正式套用的 P1 部分提交風險，再將 UI 從「使用者手動提供角色辨識資料」改成「系統分析、使用者確認結果」。不要只改善欄位文案，也不要在沒有可信自動辨識資料來源前宣稱全自動換角。**
