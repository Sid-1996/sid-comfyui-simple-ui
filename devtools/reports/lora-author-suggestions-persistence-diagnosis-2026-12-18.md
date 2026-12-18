# LoRA 作者建議觸發詞「不見了」：持久化診斷報告

- 日期：2026-12-18
- 範圍：唯讀診斷（未修改任何程式碼、未動任何使用者資料、未 commit／push）
- 產出對象：simple_ui 標籤與融合流程（第一階段）

---

## 0. 摘要（三句話）

1. **LoRA 的所有個人設定與作者建議觸發詞，全部只存在瀏覽器 localStorage 的單一鍵 `ui.loras`**；伺服器端沒有任何副本，程式也沒有匯出／備份功能。
2. **程式中至少有 4 條路徑會把 `ui.loras` 整份或局部覆寫成「建議詞為空」**，其中「取消版本連結（cv-unlink）」按鈕與「貼上不同版本的 Civitai 網址」兩條最符合「原本有、後來不見、只好自己重找網址匯入」的症狀。
3. **建議修正**：先把「連結版本」改成「成功取得才覆寫」（前端、低風險），再加上「作者建議詞伺服器端落地／匯出備份」（後端），並把「歷史還原以歷史取代」改成合併。

---

## 1. 三類資料各自存在哪裡

| 資料 | 存放位置 | 鍵名／路徑 | 程式位置 |
|---|---|---|---|
| **LoRA 本體**（.safetensors 模型檔） | **伺服器端檔案系統**（ComfyUI 的 models/loras），simple_ui 不落地 | `/api/loras` → ComfyUI 原生 `/models/loras` | server.py:658 `fetch_lora_list()`、server.py:2734 `_loras()` |
| **LoRA 觸發詞（我自己的）** + 啟用狀態 + 權重 + 採用紀錄 | **瀏覽器 localStorage**（單一鍵） | `ui.loras`（v2：`{v:2, items:[{name, display, strength, personalTriggers, adoptionRecords, autoTrigger, enabled, authorSuggestions, noTriggerNeeded}]}`） | 讀：app.js:987-994（`LoraMigration.readAndMigrate`）／序列化：app.js:846-861 `loraSerialize()`／寫：app.js:4808 `loraSave()` → lora_migration.js `saveState()` → `localStorage.setItem("ui.loras")` |
| **作者建議觸發詞** | 同上，**在 `ui.loras` 的每一筆 item 裡** | `item.authorSuggestions = { local:{groups}, civitai:{versionId, groups, fetchedAt, fingerprint} }` | 結構：app.js:592 `loraAuthorDefault()`、app.js:600 `loraParseAuthor()`；寫入點見 §2 |
| 遷移／隔離備份 | localStorage | `ui.loras.migrationBackup`、`ui.loras.migrationBackup.corrupt` | lora_migration.js（全檔） |
| LoRA 建議詞「顯示全部／收起」展開狀態 | **sessionStorage**（關分頁即消失，**不含任何資料**） | `loraSugExpanded` | app.js:4908-4919 |
| LoRA 觸發詞的「本機來源」 | 從**模型檔 metadata** 現讀 | `/api/lora-meta?name=` → ComfyUI `/view_metadata/loras` | server.py:714 `fetch_lora_meta()`、server.py:678 `_lora_meta_extract()`；前端寫入 app.js:6053 → `loraSetLocalGroups()`（app.js:5905） |
| LoRA 觸發詞的「Civitai 來源」 | **只能從 Civitai 網路查回** | `/api/civitai/version?id=`（匿名、免 API Key） | server.py:2875 `_civitai_version()`、server.py:1202-1233（trainedWords→groups） |

### 1.1 重要的兩個「沒有」

- **沒有 JSON 匯出／匯入 LoRA 設定的功能。** app.js 內沒有任何匯出 `ui.loras` 的程式碼。使用者口語的「匯入」＝在「角色 LoRA」視窗貼上 Civitai 網址（`#loraCvId` → `loraLinkCv()`，app.js:6188），不是檔案匯入。
- **歷史（`ui.gallery`）裡的 LoRA 快照不含作者建議詞。** `loraSnapshot()`（app.js:911-921）刻意只存 name/display/strength/personalTriggers/autoTrigger/noTriggerNeeded，程式註解明寫「作者建議是『目前 LoRA 的最新 metadata』，不進快照／歷史，避免舊歷史讓它回退」。→ **歷史無法用來還原作者建議詞**，而且用歷史還原反而會把它們弄丟（見 §2.3）。

### 1.2 本機實測現況（唯讀，2026-12-18）

在使用者真實 Chrome、`http://127.0.0.1:7860` 讀取 localStorage（未寫入、未清除）：

- `ui.loras` 存在，`v:2`，共 **2 筆**：
  - `Amora.safetensors`：`authorSuggestions.civitai.versionId=3484585`、建議詞 **26** 個、個人觸發詞 10 個、`local.groups=0`、enabled=true
  - `KosekiBijouIL.safetensors`：**完全空白**（無 versionId、無 civitai 建議詞、無 local 建議詞、無個人觸發詞）、enabled=true
- **`ui.loras.migrationBackup` 與 `.corrupt` 都不存在** → 本次遺失**不是**由 v1→v2 遷移隔離造成。
- localStorage 用量：278 個鍵、合計 **262,755 bytes**（最大：`ui.gallery` 56,889、`ui.genLog` 20,226、`ui.learnedTags` 17,699、`ui.loras` 4,007；`ui.tagStats.evt.*` 有 253 筆共 162,553 bytes）。
- 實測寫入 1 KB 探針成功 → **目前離容量上限很遠，容量不是當下的主因**（但 §2.7 是未來風險）。

---

## 2. 所有會讓這三類資料被清空／遺失的程式路徑

以下每一條都是實際會把 `ui.loras` 寫成「建議詞為空」或「條目不見」的程式碼。

### 2.1 ⭐「取消版本連結」按鈕（最符合症狀）

- 程式：app.js:6378-6392，動作 `act === "cv-unlink"`
- 行為：`loraSet(S.loras, it.name, { authorSuggestions: { local: 保留, civitai: { versionId: null, groups: [], fetchedAt: null, fingerprint: null } } })` → `loraSave()`
- 後果：**作者建議觸發詞與版本連結被完全刪除**，且沒有任何備份。之後唯一能回來的方式就是「自己再找一次 Civitai 網址貼回去」——與使用者描述完全一致。
- 畫面提示只有「已取消版本連結；你自己的觸發詞都還在」，**沒有提到作者建議詞也一起沒了**。

### 2.2 ⭐貼上「不同版本」的 Civitai 網址 → 舊建議先清空、之後才抓

- 程式：app.js:6188-6207 `loraLinkCv()`
- 行為：先比對 `same = prev.versionId === id`；**若不同版本 → `groups: [], fetchedAt: null, fingerprint: null` 並立刻 `loraSave()`**，之後才呼叫 `loadCivMeta()` 去抓。
- 失敗時：`loadCivMeta` 的 `catch`（app.js:6104-6111）**只更新錯誤狀態、不回填 groups** → 舊建議永久消失，且畫面只會顯示錯誤。
- 同一版本重貼則會保留舊 groups（`same ? prev.groups : []`）→ 不會遺失。

### 2.3 歷史還原「以歷史取代」→ 整份 LoRA 清單被換掉

- 程式：app.js:2135-2190（`buildReusePlan`）＋ app.js:2330-2345（`commitReuse`）
- 行為：`loraMode === "replace"` 時，`S.loras` 被 `loraParseItems({v:2, items: r.loraList})` **整份取代**，然後 `LoraMigration.saveState()` 寫入 `ui.loras`。
- 後果：
  - 不在該筆歷史裡的 LoRA **條目整筆消失**（連帶它的 authorSuggestions）。
  - 歷史快照本來就沒有 authorSuggestions（§1.1），所以就算該 LoRA 在歷史裡，也拿不回作者建議（此時 `authorSuggestions: prev ? prev.authorSuggestions : null`，舊值有就保留、沒有就空）。
  - `loraMode === "clear"` 更直接：寫入空 items。

### 2.4 智慧換角交易回滾 → 用「交易前快照」覆寫整份 ui.loras

- 程式：app.js:4388（`SW_SNAPSHOT_KEYS` 含 `ui.loras`）、app.js:4455-4476（`swPrepare` / `swRollback`）
- 行為：`swPrepare()` 會把當下 `ui.loras` 的**原始字串**快照下來；一旦 `swRollback()` 執行，`swRawSet("ui.loras", snap.raw["ui.loras"])` 會把整份資料寫回**快照當下的舊內容**。
- 後果：**快照之後才取得的作者建議詞（例如下載安裝後、或貼網址後）會被回滾一併蓋掉。**

### 2.5 探索中心下載安裝 → 以伺服器回傳值覆寫（可能是空值）

- 程式：app.js:5365-5378 `cvSaveDownloadedAuthor()`
- 行為：下載成功後以伺服器回傳的 `j.author.groups` 覆寫 `authorSuggestions.civitai`。
- 風險：伺服器端 `_civitai_version_groups()`（server.py:1220-1233）在該版本沒有 trainedWords、或抓取失敗時會回 `[]`（附 warning）→ 前端就把**原本已有的建議詞覆蓋成空**。

### 2.6 移至資源回收筒 → 條目與建議詞一起移除

- 程式：app.js:6221-6246 `recycleLora()`：`S.loras = S.loras.filter(...)` → `loraSave()`。模型與建議詞一起沒了（預期行為）。

### 2.7 儲存失敗 → 資料只活在記憶體，重新整理就沒了

- 程式：lora_migration.js `saveState()` → `replaceJSON()` → `safeSetJSON()`
- 行為：`QuotaExceededError` / `SecurityError` → 回傳失敗，**不會覆寫舊資料**（這點是好的）；但 app.js 的 `loraSave()` 只是 `toast` 錯誤，**S.loras 記憶體已經是新的** → 使用者當下畫面看得到，重新整理後舊資料回來、新資料消失。
- 現況：用量 262 KB / 278 鍵，探針寫入成功 → **現在不是主因**；但 `ui.tagStats.evt.*` 已 253 筆且持續累積（每筆約 640 bytes），是未來的容量風險。

### 2.8 舊資料解析（v1→v2 遷移）造成欄位被丟棄

- 程式：app.js:744-840 `loraParseState()`
- 觸發條件：
  - `authorSuggestions` 形狀不合法（`authorShapeOk` false）→ `loraParseAuthor()` 直接丟棄壞的部分，該筆被標記 `type-error` 並隔離備份。
  - v2 的 `personalTriggers` 是有效空陣列、而 v1 的 `triggers` 有值 → 觸發 M6 規則，`triggers = []`（舊詞只進備份）。
  - `ui.loras` 無法解析 → 整份隔離、清單變空並 blocked（app.js:994 `S.loraMigrationBlocked`）。
- **實測：本機沒有 `ui.loras.migrationBackup` 與 `.corrupt` → 這條路徑本次沒有發生。**

### 2.9 環境層：localStorage 是「同 origin」儲存

- 目前 origin：`http://127.0.0.1:7860`（實測）。
- 下列任一情況都會讓 `ui.loras` **整份不存在**，而程式不會報錯（`loraParseState(null)` → 空清單）：
  - 改用 `http://localhost:7860`（**與 127.0.0.1 是兩個不同的 origin，各存一份**）
  - 伺服器換了埠號（`server.py` 的 PORT 設定被改）
  - 換瀏覽器／換 Chrome 使用者設定檔／無痕模式
  - 清除網站資料（Chrome「清除 cookies 與其他網站資料」）
- 特徵：`ui.loras` 整個 key 不存在，且其他 `ui.*` 鍵的「感覺」也不太對。

### 2.10 根因排序（依「症狀吻合度」）

| 順位 | 路徑 | 吻合度 | 說明 |
|---|---|---|---|
| 1 | §2.1 取消版本連結（cv-unlink） | **最高** | 效果就是「建議詞不見 + 版本連結消失 → 必須自己重找網址貼回去」，與原話完全一致 |
| 2 | §2.2 貼上不同版本網址 | 高 | 先清空再抓，抓不到就永久空白 |
| 3 | §2.3 歷史還原「以歷史取代」 | 中 | 會讓不在歷史裡的 LoRA 條目整筆消失 |
| 4 | §2.9 origin／埠號／瀏覽器改變 | 中 | 會是「整份 ui.loras 不見」，但使用者其他資料（標籤、歷史）也會一起不見 |
| 5 | §2.4 智慧換角回滾 | 低 | 只在換角失敗回滾時發生 |
| 6 | §2.5 下載安裝覆寫成空 | 低 | 發生在安裝當下，使用者當下就會發現 |
| 7 | §2.7 容量不足 | 目前極低 | 實測用量僅 262 KB |
| 8 | §2.8 遷移隔離 | 已排除 | 實測無備份紀錄 |

---

## 3. 「重新匯入網址」為什麼能救回來

- **作者建議詞沒有離線副本。** 唯一來源是 Civitai 的 `trainedWords`（server.py:1202-1233），而 `trainedWords` 綁在「模型版本 ID」上，所以必須知道 versionId 才能取回。
- 使用者貼網址 → `loraLinkCv()`（app.js:6188）解析出 `modelVersionId`（`loraParseCvId`，app.js:6125）→ 存進 `authorSuggestions.civitai.versionId` → `loadCivMeta()` 打 `/api/civitai/version?id=` → 伺服器回 groups/fingerprint → 前端 `loraSave()` 寫回 `ui.loras`。
- **所以「重新匯入網址」＝重新從 Civitai 抓一次並重新落地**，是把丟掉的資料重新生回來，而不是從某個備份還原（因為根本沒有備份）。

### 3.1 匯入失敗或只匯入 LoRA 本體時，會不會清掉既有建議詞？

| 情境 | 既有建議詞會不會被清掉 | 程式位置 |
|---|---|---|
| 貼上**同一版本**網址 | **不會**（保留舊 groups，只更新內容） | app.js:6199-6206（`same ? prev.groups : []`） |
| 貼上**不同版本**網址 | **會**（立刻清空並存檔；若之後抓取失敗就永久空白） | app.js:6199-6206 ＋ `loadCivMeta` catch app.js:6104 |
| 貼上**錯誤格式**的網址 | 不會（直接提示，return 在寫入之前） | app.js:6194-6197 |
| `/api/civitai/version` 抓取失敗 | **不會**（catch 只更新狀態） | app.js:6104-6111 |
| 按「取消版本連結」 | **會**（明確刪掉 versionId + groups） | app.js:6378-6392 |
| **只匯入 LoRA 本體**（把 .safetensors 放進 models/loras，不碰網址） | **不會清掉**——但也**不會新增**任何 Civitai 建議；只有模型檔 metadata 內寫了 trigger words 時，`/api/lora-meta` 才會填 `authorSuggestions.local` | app.js:6043-6056、server.py:714 |
| 探索中心下載安裝 | 會以伺服器回傳值覆寫（可能是空） | app.js:5365-5378 |

**一句話**：作者建議詞「必須靠網址（或探索中心下載）才有」；純匯入 LoRA 本體不會清掉它，但也不會補上它——這就是「只能自己重找網址匯入一次才回來」的機制。

---

## 4. 修正建議（分階段；標明動到的檔案與相容性影響）

> 本輪只診斷，未實作。下列任何一項實作前都需作者點頭（尤其涉及新增 `ui.*` 鍵）。

### 階段一：前端修正，零後端改動、相容性風險最低（建議先做）

**A. 「連結版本」改成成功才覆寫**（動到 `app.js:6188-6207`）
- 做法：`loraLinkCv()` 不再預先把 `groups` 清空；改成先保留舊建議、只更新 `versionId`，等 `loadCivMeta()` 成功後才覆寫 groups；失敗則保留舊建議並提示。
- 資料相容性：**不變**。`ui.loras` 格式完全不動，舊資料可直接沿用。

**B. 「取消版本連結」不要刪建議詞，或改成可復原**（動到 `app.js:6378-6392`）
- 做法：取消連結時只清 `versionId`，把 `groups` 留在本機；或改成二次確認並說明「作者建議詞也會一起清掉」。
- 資料相容性：**不變**（欄位仍在 `authorSuggestions.civitai.groups`）。

**C. 加「匯出／匯入 LoRA 設定 JSON」，匯入採合併語意**（動到 `app.js` 新增函式 + `index.html` 加按鈕 + `app.css`）
- 做法：匯出 `ui.loras` 整份 JSON；匯入時**同名以「現有為空才補上」為原則合併**，不覆蓋既有非空的建議詞與個人詞；匯入前自動把目前 `ui.loras` 寫進 `ui.loras.migrationBackup`。
- 資料相容性：**不新增 `ui.*` 鍵**（匯出檔是使用者自己保管的檔案）；沿用既有備份鍵做安全網。

**D. 歷史還原「以歷史取代」改為合併**（動到 `app.js:2135-2190`、`app.js:2330-2345`）
- 做法：`loraMode="replace"` 改成「以歷史為底、保留現在 `authorSuggestions` 與未被歷史提到的 LoRA 條目」，或至少在套用前提示「會移除 N 個 LoRA 設定」。
- 資料相容性：**不變**（`ui.gallery` 格式不動）；但會改變既有互動行為，需作者拍板。

### 階段二：伺服器端落地（最可靠，根治「只有一份、又會被覆寫」）

**E. 新增 `/api/lora-settings`（GET/PUT），把 `ui.loras` 落地到 DATA_DIR**
- 動到：`server.py`（新增路由 + 一個 JSON 檔案，位置沿用既有 DATA_DIR 慣例）。
- 做法：前端在每次 `loraSave()` 成功後，以 fire-and-forget 呼叫 PUT 同步一份到伺服器；啟動時若 localStorage 的 `ui.loras` 不存在或 items 為空、但伺服器有 → 提示可還原。
- 資料相容性：**不動 `ui.loras` 格式**；新增的是伺服器端檔案，與既有 `ui.*` 契約無關。server.py 維持只用標準庫。

**F. Civitai 建議詞伺服器端快取**
- 動到：`server.py`（沿用既有 `_civitai_cache` 概念，server.py:1380 註解處），把 `versionId → groups/fingerprint` 寫到 DATA_DIR。
- 好處：即使瀏覽器資料不見、即使當下網路不通，仍能還原作者建議詞；也讓「貼網址」變成離線可用。
- 資料相容性：純新增，不影響既有格式。

### 階段三：環境與自癒

**G. 固定開啟網址**（操作面，非程式碼）
- 一律用 `http://127.0.0.1:7860`（桌面捷徑／書籤），避免 `localhost` 與 `127.0.0.1` 兩套 localStorage 並存。

**H. 啟動自我檢查**（動到 `app.js` 初始化段 app.js:987-1000 附近）
- 若 `ui.loras` 不存在／為空但 `/api/loras` 有模型 → 在 LoRA 視窗顯示「LoRA 設定似乎不見了」＋從伺服器／匯出檔還原的按鈕（搭配 E、C）。

### 不建議做的事

- 不要為了保留建議詞去改 `ui.gallery` 快照格式（會影響既有歷史相容性，且原本刻意不存）。
- 不要在第一階段就動 `sel` / `combos` / `adult` / `showEn`。
- 不要用「新增 `ui.lorasSuggestionCache` 這類新 `ui.*` 鍵」除非作者同意（AGENTS.md 既定約束：避免新增 `ui.*` 鍵）；若要做，建議以「擴充 `ui.loras` 既有 item 欄位並放寬 `loraParseAuthor` 白名單」的方式，或走階段二的伺服器落地。

---

## 5. 本輪的驗證方式與限制

- 唯讀讀碼：`app.js`（LoRA 區段、歷史還原、智慧換角交易）、`lora_migration.js`、`server.py`（LoRA / Civitai 路由）、`index.html`。
- 唯讀實機驗證：用 `browse` MCP 在**使用者真實 Chrome** 開啟 `http://127.0.0.1:7860`，讀取 localStorage 現況（`ui.loras` 內容、鍵數、總容量、寫入探針）。**只讀，未清除、未寫入、未重新整理既有分頁。**
- 未做：未實際點擊「取消版本連結」重現（那會真的刪掉使用者資料，違反本輪限制）；未改任何程式碼；未 commit、未 push。
- 限制：§2.1／§2.2 的「實際是使用者按下哪一顆」無法從現有資料回溯判定，需使用者回憶當時操作，或在作者同意後於隔離環境（mock localStorage）重現。§2.9 需要確認使用者的書籤／桌面捷徑是否用 `localhost`。

## 6. 建議的下一步（請作者點頭）

1. 先做階段一的 A + B（純前端、不動格式、直接消除「貼錯版本／按取消連結就永久消失」兩個最可能根因）。
2. 再做階段二的 E（伺服器端落地 + 啟動自癒），這是唯一能真正「不再消失」的解法。
3. 階段一的 C（匯出／備份）作為保險；D（歷史還原改合併）需先確認產品行為要不要調整。
