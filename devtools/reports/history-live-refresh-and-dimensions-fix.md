# 生成後歷史即時更新與尺寸保存 — 修復報告

日期：2026-12-03
範圍：僅修 G1 真實生圖驗收發現的兩項缺陷，不擴大到 G1b／G2。

---

## 1. 修改檔案清單與原因

| 檔案 | 類型 | 修改原因 |
|---|---|---|
| `app.js` | 修改 | 問題一（生成後歷史不即時更新）＋問題二（payload 欄位名與後端不一致） |
| `history_db.py` | 修改 | 問題二（尺寸欄位契約、合法性驗證、顯示來源 fallback） |
| `devtools/history_live_refresh_test.mjs` | 新增 | 問題一的回歸測試（前端即時更新邏輯隔離驗證） |
| `devtools/history_dimensions_test.py` | 新增 | 問題二的回歸測試（尺寸寫入契約隔離驗證） |
| `devtools/README.md` | 修改 | 第 3 節「History／分類套用測試」補登既有／新增測試 |

未修改：`server.py`（路由已原樣轉送 payload，無需動）、`index.html`、`app.css`、任何正式資料庫、任何使用者圖片或模型。

---

## 2. 根因與修復方式

### 2.1 問題一：生成完成後歷史沒有即時更新

**根因**

`app.js` 的 `ingestHistory()` 在 `j.status === "indexed"` 分支只做了兩件事：

```
renderResults(items);
renderHistory();      // ← 只重畫，不改資料
await refreshHistoryStatus();
```

`renderHistory()` 是純渲染函式，內容來自 `S.hist`。而 `S.hist` 只會被 `loadHistory()` 更新 —— 從頭到尾沒有任何地方在 ingest 成功後去撈新的歷史清單。因此：

- 新圖確實已經寫進 SQLite（`j.image_ids` 有值、`items[i].url` 已改成 `/api/history/image/<id>`），但 `S.hist` 仍是舊陣列。
- 「最近」條（`#histBar`）與「完整歷史庫」視窗都渲染 `S.hist`，所以看不到新圖。
- 只有重新整理頁面（觸發 `historyBootstrap()` → `loadHistory(true)`）才會出現 —— 與 G1 報告描述的症狀完全一致。

**修復方式**

新增 `HISTORY_LIVE_REFRESH` 區段（`app.js`）：

- `mergeHistoryItems(current, incoming)`：以 `image_id` 去重，把尚未出現的項目補到最前面，不修改傳入的陣列。回傳新陣列，不動原陣列。
- `refreshHistoryTop()`：呼叫 `GET /api/history?limit=30`（後端以 `created_at DESC` 排序），把結果合併進 `S.hist`，然後重繪。

設計取捨：

| 決策 | 理由 |
|---|---|
| 用「取最新一頁後合併」而非 `loadHistory(true)` | `loadHistory(true)` 會清空 `S.hist` 並重設 `histCursor`，使用者已載入的舊頁會消失、分頁游標被破壞。合併只補新項目，不動既有資料。 |
| 以 `image_id` 去重 | 避免重複呼叫、或與背景載入撞期時產生重複卡片。 |
| 補進來的項目來自後端 API | 完整帶 `sel`／`loras`／`seed` 等欄位，燈箱的「狀態還原」「分類替換」照常可用（不是前端拼的半套資料）。 |
| 另設 `S.histRefreshing`／`S.histNeedReload` 旗標 | 不重用 `S.histLoading`：那個旗標會擋掉使用者按「載入更多」。刷新中再來一次會記住要求並在 `finally` 補跑，不丟失新圖。 |
| 從 `ingestHistory()` 移除原本的 `renderHistory()` | 原本會重畫兩次（縮圖閃爍）；改由 `refreshHistoryTop()` 的 `finally` 統一重繪一次。 |
| 失敗時保留既有 `S.hist` | 後端暫時不可用時不可因為刷新失敗而清空使用者看得到的歷史；錯誤訊息寫進 `S.histError`。 |

另外補上「完整歷史庫」視窗：原本卡片 HTML 在 `openHistoryModal()` 內直接內嵌產生並綁定 click。抽成 `renderHistoryModalCards()` 後：

- 視窗開著時生成完成，卡片也會跟著更新（新增 `S.histModalOpen` 旗標 + `closeModal()` 清除）。
- 卡片渲染邏輯只有一份，不會出現「條列更新了但視窗沒更新」的兩套程式碼。

### 2.2 問題二：歷史紀錄沒有保存寬高

**根因（欄位名不一致）**

前端送出的是 `w`／`h`，後端讀的是 `width`／`height`：

- `app.js` `ingestHistory()`：`w: o.w, h: o.h`
- `history_db.py` `_payload_values()`：`for key in ("seed","steps","cfg","width","height","batch_size")`

兩邊名字對不上 → 後端 `_presence(payload,"width","num")` 回傳「欄位不存在」→ `values["width"] = None` → `generation.width/height` 寫成 NULL。

而 G1 四筆新紀錄的 `generation.width`、`generation.height`、以及 `images.width/height` 全部是 NULL，直接造成：

- 歷史卡（`openHistoryModal`）顯示 `?×?`（`it.w || "?"`）。
- 燈箱（`paintLightbox`）顯示 `null×null`（直接字串化 NULL）。

**修復方式**

1. **前端**：payload 改送正式欄位名 `width: o.w, height: o.h`。
2. **後端**：`_payload_values()` 對尺寸改走獨立處理，同時認得正式欄位與舊別名：

   ```python
   for key, alias in (("width", "w"), ("height", "h")):
       p, v = _presence(payload, key, "num")
       if not p:
           p, v = _presence(payload, alias, "num")
       values[key] = _dimension(v) if p else None
   ```

   正式欄位優先；只有正式欄位缺值才回退到別名。這讓 SQLite `pending_ingest` 裡既存的舊 payload（`w`／`h`）在 retry 時也能補上尺寸。
3. **尺寸合法性**：新增 `MAX_DIMENSION = 65536` 與 `_dimension(value)`。只接受 1～65536 的整數；`bool`、非數值、非正值、小數、超界一律視為「沒有尺寸」寫入 NULL。絕不寫入 0 或猜測值。
4. **顯示來源 fallback**：`_row_item()` 原本只讀 `images.width/height`。舊的掃描列（`images.width` 為 NULL，但 `generation.width` 有值）會顯示不出尺寸。改為 `images` 優先、NULL 時退回 `generation`（`_SELECT` 加了 `g.width AS gen_width` 別名避免同名衝突）。
5. **ingest 時回填**：若這張圖先前已被掃描索引過（`images` 已有列、寬高為 NULL），ingest 會用 `COALESCE(width,?)` 補上尺寸，只補 NULL 不覆寫既有值。

**相容性驗證**

正式 Simple UI 進程目前跑的是舊版 `history_db.py`（未重啟）。以 `git show HEAD:history_db.py` 取出的舊後端實測：新前端送出的 `width/height` payload 在舊後端一樣能正確寫入 `generation.width/height = 1024`，列表也回傳 `w/h = 1024`。**重啟前後都不會壞掉**，且新後端額外提供尺寸驗證與顯示 fallback。

---

## 3. 測試基準與修改後結果

### 3.1 修改前基準（已於本任務開頭執行，全部通過）

| 指令 | 結果 |
|---|---|
| `node --check app.js` | exit 0 |
| `python -m py_compile history_db.py` | exit 0 |
| `python devtools/history_db_test.py` | Ran 36 tests, OK |
| `node devtools/history_reuse_test.mjs` | 15 tests passed |
| `python devtools/history_created_at_test.py` | Ran 16 tests, OK |
| `node devtools/history_pending_ui_test.mjs` | 57 checks passed |
| `node devtools/history_lightbox_test.mjs` | 9 tests passed |
| `python devtools/history_prompt_sel_compat_test.py` | Ran 12 tests, OK |

### 3.2 修改後結果（全部通過）

| 指令 | 結果 |
|---|---|
| `node --check app.js` | exit 0 |
| `python -m py_compile history_db.py` | exit 0 |
| `python devtools/history_db_test.py` | **Ran 36 tests, OK**（無回歸） |
| `node devtools/history_reuse_test.mjs` | **15 tests passed** |
| `python devtools/history_created_at_test.py` | **Ran 16 tests, OK** |
| `node devtools/history_pending_ui_test.mjs` | **57 checks passed** |
| `node devtools/history_lightbox_test.mjs` | **9 tests passed** |
| `python devtools/history_prompt_sel_compat_test.py` | **Ran 12 tests, OK** |
| `python devtools/history_dimensions_test.py` | **Ran 10 tests, OK**（新增） |
| `node devtools/history_live_refresh_test.mjs` | **17 checks passed**（新增） |
| `python devtools/history_api_test.py` | Ran 14 tests, OK |
| `node devtools/category_apply_ui_test.mjs` | 23 UI tests passed |
| `node devtools/prompt_integration_contract_test.mjs` | PASS |

### 3.3 真實瀏覽器驗收（隔離實例）

為了在不動正式服務、不跑 GPU 的前提下做真實瀏覽器驗收，另起一份隔離實例：

- Simple UI：port **7861**，`SIMPLE_UI_HISTORY_DB` 指到 `C:\ComfyUI\tmp\hist-e2e\db\history.sqlite3`（全新獨立 DB）
- ComfyUI：mock（port **18190**，只寫 PNG 到暫存輸出資料夾，不碰 GPU）
- 輸出資料夾：`C:\ComfyUI\tmp\hist-e2e\out`
- 驗收完畢後兩個行程都已停止，暫存目錄已刪除

驗收結果（使用者本機真實 Chrome，經 browse relay）：

| 項目 | 結果 |
|---|---|
| 生成完成後**不重新整理頁面**，最近條出現新圖 | ✅ `#histBar` 縮圖數 0 → 1 |
| 再生成一張，不重新整理頁面 | ✅ 縮圖數 1 → 2，且新圖在最前（`ui_e2e_00002_.png`、`ui_e2e_00001_.png`） |
| 歷史卡尺寸 | ✅ 舊：`?×?` → 新：`ui_e2e_00001_.png · 1024×1024` |
| 燈箱尺寸 | ✅ 舊：`null×null` → 新：`1024×1024 · 種子 276487854 · ui_e2e_00001_.png` |
| 歷史庫視窗卡片 | ✅ 顯示 `1024×1024` |
| Console 錯誤 | ✅ 0 筆 |
| 版面不捲動 | ✅ `scrollHeight === innerHeight`（826）、`scrollWidth === innerWidth`（1123） |

隔離實例的 localStorage 只有 `ui.settings` 一個 key，完全沒有碰正式 7860 的 localStorage。

### 3.4 新增回歸測試

**`devtools/history_live_refresh_test.mjs`（17 checks）**

從 `app.js` 抽出 `HISTORY_LIVE_REFRESH` 區段在 `vm` 內執行，stub `S`／`historyApi`／`renderHistory`。不開瀏覽器、不連服務、不碰正式 SQLite。

- `mergeHistoryItems`（5）：新項補最前面、重複呼叫不產生重複、無 `image_id` 一律忽略、不修改傳入陣列、非陣列輸入安全降級
- `refreshHistoryTop`（6）：取最新一頁並補到最前、連續兩次不重複、失敗保留既有歷史且仍重繪、刷新中再來一次會補跑、成功後清掉 `histError`
- 歷史庫視窗（3）：視窗沒開時不做事、視窗開著但沒有卡片容器時安全跳過、刷新後會通知視窗重繪
- 靜態契約（3）：payload 送 `width/height`、indexed 分支內呼叫 `refreshHistoryTop()`、不重置 `S.hist`／不動 cursor、後端認得 `width/w` 別名且有 `_dimension`

**`devtools/history_dimensions_test.py`（10 tests）**

暫存目錄 + 獨立 SQLite + 合成 PNG。不碰正式 DB／圖片／localStorage／服務。

- 正式欄位 `width/height` 寫入 `generation` 與 `images` 兩張表
- 舊別名 `w/h` 仍被接受
- 正式欄位優先於別名
- 非法值（0、-1、字串、None、True、12.5、10 的 9 次方）不寫入
- 缺值不寫入
- `list_images()` 回傳 `w/h`
- `_payload_values()` 契約
- 舊掃描列在 ingest 時被補上尺寸
- `images` 缺尺寸時列表退回 `generation` 的尺寸
- 既有尺寸不被覆寫

### 3.5 未執行／無法以本方法執行的測試

| 測試 | 原因 |
|---|---|
| `devtools/cross_tab_sync_test.js` | 是**頁內測試**（需在頁面 main world 載入後呼叫 `window.__syncTests.unit()`），本來就不能用 `node` 直接跑；用 `node` 執行會因 `window is not defined` 失敗，與本次修改無關。未在正式頁面執行，因為它會寫入／還原正式 localStorage，違反本次「不修改正式 localStorage」的約束。 |
| `devtools/phase1_generate.mjs` 等正式環境腳本 | 會連正式 7860 並**真實生成（GPU）**，本次授權禁止真實 GPU 生圖，故不執行。 |
| `devtools/wd14_*.mjs/py` | 與本次修改無關，且需要本機 WD14 venv／會真實反推。 |
| 真實 ComfyUI 下的生成驗收 | 本次授權禁止真實 GPU 生圖；改以 mock ComfyUI 的隔離實例做等價驗收。 |

---

## 4. 正式服務與正式資料是否受影響

| 項目 | 狀態 |
|---|---|
| 正式 ComfyUI（PID 2944，port 8188） | **未受影響**，全程未停止、未重啟、未修改。 |
| 正式 Simple UI（PID 11820，port 7860） | **未受影響**，全程未停止、未重啟。程式碼變更會在下次使用者自行重啟服務時生效。 |
| WD14 Worker | 未觸碰。 |
| 正式 SQLite | **未寫入**。全程只用唯讀 mode=ro 連線查詢。最新 indexed_at 為 2026-12-03 13:27（前一輪 G1 驗收），本次作業期間無新增紀錄。列數維持 images 231／generation 231。 |
| 正式 localStorage | **未修改**。瀏覽器驗收全部在 port 7861 的隔離實例進行，該 origin 的 localStorage 只有 `ui.settings`。 |
| 使用者圖片／模型 | 未搬移、未刪除、未覆蓋。 |
| 隔離測試殘留 | 已清除：7861 的 Simple UI 行程（PID 1524）與 18190 的 mock（PID 15996）都已停止，`C:\ComfyUI\tmp\hist-e2e` 與 `C:\ComfyUI\tmp\compat-check` 已刪除。驗證後 port 7860／8188 仍由原 PID 監聽。 |

---

## 5. Git 最終狀態

```
## main...origin/main [ahead 3]
 M app.js
 M devtools/README.md
 M devtools/reports/README.md      ← 使用者既有修改，本次未觸碰
 M history_db.py
?? devtools/history_dimensions_test.py      ← 本次新增
?? devtools/history_live_refresh_test.mjs   ← 本次新增
（其餘 ?? 為既有 untracked 報告與代辦項目.md，本次未觸碰）
```

- HEAD：`afbd60d84173fc72e70a49e06910f3d3d69748c2`（`docs: modernize project and developer guides`）
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`
- `git diff --stat`：`app.js`、`history_db.py`、`devtools/README.md`（+6）、`devtools/reports/README.md`（使用者既有）
- `git diff --check`：**無 whitespace error**。只有 Git 的 `LF will be replaced by CRLF` 提示（`core.autocrlf=true` 的正常行為，非問題）。
- 行尾：`app.js` 全 CRLF（與原檔一致）；`history_db.py`、`devtools/README.md` 全 LF（與 HEAD 版本一致，未被改變）。
- **本次未執行任何 Git 寫入操作**（無 stage／commit／push／reset／restore／stash／checkout／clean）。

---

## 6. 未解決問題與風險

1. **正式服務尚未載入新的後端程式碼**
   `history_db.py` 是被 `server.py` import 的，正式 Simple UI 進程仍跑舊版。後端的新尺寸驗證與顯示 fallback 要等使用者下次自行重啟服務才生效。
   但已實測：舊後端 + 新前端 payload 可正常寫入尺寸，**重啟前後都不會壞掉**。

2. **舊的歷史紀錄不會回填尺寸**
   依約束「不修改既有歷史資料、不執行 migration、不回填舊紀錄」，G1 之前那些 `width/height` 為 NULL 的紀錄維持原樣，歷史卡仍會顯示 `?×?`。
   其中由掃描器索引、但 PNG 內有 metadata 的紀錄，`generation.width` 可能有值 —— 這些在新後端生效後會透過 `_row_item()` 的 fallback 正確顯示，不需改資料。

3. **跨分頁的即時更新不在本次範圍**
   本次修的是「同一分頁生成完成後立即更新」。另一個分頁生成新圖時，本分頁的歷史不會即時跳出（需等待 45 秒的背景同步或重新整理）。歷史本來就是分頁 API 的架構，要做跨分頁推送需要另外設計，本次刻意不擴大。

4. **歷史庫視窗開著時無法按生成**
   這是既有 UI 行為（modal 覆蓋整個畫面），不是本次引入。已驗證視窗開著時背景完成生成，卡片仍會更新。

5. **`refreshHistoryTop()` 只取最新 30 筆**
   若使用者已載入超過 30 筆舊頁，刷新只會檢查最近 30 筆是否是新項目。因為比對是「有無出現過」而非「位置」，舊項目不受影響，新項目一定在最新 30 筆內（剛生成的），不會漏。

---

## 7. 驗收條件對照

| 驗收條件 | 結果 |
|---|---|
| 新圖 ingest 成功後，不重新整理頁面，最近條與歷史庫就能看到新圖 | ✅ 隔離實例實測：0→1→2 張，新圖在最前 |
| 新生成的歷史紀錄正確保存寬高；歷史卡與燈箱取得正確尺寸 | ✅ 實測 `1024×1024`（原 `?×?` / `null×null`） |
| 不可產生重複歷史項目 | ✅ `mergeHistoryItems` 以 `image_id` 去重，有單元測試覆蓋 |
| 不可破壞分頁、既有歷史資料、圖片存在性檢查或 pending ingest 機制 | ✅ 不重置 `S.hist`、不動 `histCursor`；`/api/check` 與 pending 路徑未動，57 項 pending UI 檢查全過 |
| 不可只修其中一個 UI 區域 | ✅ 最近條（`renderHistory`）與歷史庫視窗（`renderHistoryModalCards`）都更新 |
| 測試必須隔離，不得寫入正式歷史資料庫 | ✅ 全部隔離（temp dir／獨立 SQLite／mock／stub），正式 DB 全程唯讀 |

---

## 8. 補強紀錄：`_dimension()` 對非有限數值的防護（P2）

追加日期：2026-12-03（第二次工作階段，獨立審查遺留項）

### 8.1 問題

`_dimension()` 直接呼叫 `int(value)`，而 `int()` 對 NaN／±Infinity 會拋例外：

```
_dimension(float('nan'))   → ValueError: cannot convert float NaN to integer
_dimension(float('inf'))   → OverflowError: cannot convert float infinity to integer
_dimension(float('-inf'))  → OverflowError: cannot convert float infinity to integer
```

這個例外不只影響 `_dimension()` 本身，也會沿著 `_payload_values()` 往上炸：

```
_payload_values({'generation_id':'g','width':float('nan'),'height':float('nan')})
→ ValueError: cannot convert float NaN to integer
```

NaN 與 Infinity 是合法 JSON 數字（`json.dumps` 會寫成 `NaN`／`Infinity`），所以一個壞掉的尺寸值足以讓整次 ingest 直接失敗 —— 與本專案「壞資料不可讓使用者卡住」的原則不符。

### 8.2 修改方式

`history_db.py`：

- 新增 `import math`（Python 標準庫，無新外部依賴）。
- `_dimension()` 在型別檢查之後、呼叫 `int()` 之前，先擋掉非有限浮點數：

  ```python
  if isinstance(value, float) and not math.isfinite(value):
      return None
  ```

  檢查放在 `int(value)` **之前**是關鍵：一旦先轉 int 就已經拋例外了。

行為對照（補強後實測）：

| 輸入 | 補強前 | 補強後 |
|---|---|---|
| `float('nan')` | ❌ ValueError | ✅ `None` |
| `float('inf')` | ❌ OverflowError | ✅ `None` |
| `float('-inf')` | ❌ OverflowError | ✅ `None` |
| `1024` / `1024.0` | ✅ `1024` | ✅ `1024`（不變） |
| `0` / `-1` / `True` / `'1024'` / `None` / `12.5` / `10**9` | ✅ `None` | ✅ `None`（不變） |

其他邏輯一律未動：`_payload_values()` 的欄位流程、`MAX_DIMENSION`、ingest 的寫入、`_row_item()` 的 fallback 全部維持原樣。

### 8.3 新增測試

`devtools/history_dimensions_test.py` 新增 `NonFiniteDimension` 測試類別（共 5 項，該檔由 10 項增為 15 項）：

- `test_non_finite_values_return_none_without_raising`：NaN／+Inf／−Inf 直接呼叫 `_dimension()` 回傳 `None` 且不拋例外。
- `test_non_finite_values_are_not_written`：帶 NaN／±Inf 的 payload 走完整 ingest，`generation` 與 `images` 兩張表的寬高都維持 NULL。
- `test_non_finite_alias_is_also_ignored`：舊別名 `w`／`h` 也走同一套檢查。
- `test_payload_values_accepts_non_finite_without_raising`：`_payload_values()` 層級不再拋例外。
- `test_normal_numbers_still_work`：正常整數、合法浮點、`MAX_DIMENSION` 邊界，以及所有既有非法值的行為都維持不變（回歸保護）。

### 8.4 測試結果

修改前基準（全部通過）：`history_dimensions_test.py` 10 項、`history_db_test.py` 36 項、`history_created_at_test.py` 16 項、`history_api_test.py` 14 項、`history_prompt_sel_compat_test.py` 12 項、`history_live_refresh_test.mjs` 17 checks、`history_reuse_test.mjs` 15 checks、`history_pending_ui_test.mjs` 57 checks、`history_lightbox_test.mjs` 9 checks。

修改後結果（全部通過，無回歸）：

| 指令 | 結果 |
|---|---|
| `python -m py_compile history_db.py` | exit 0 |
| `python -m py_compile devtools/history_dimensions_test.py` | exit 0 |
| `python devtools/history_dimensions_test.py` | **Ran 15 tests, OK**（10 → 15） |
| `python devtools/history_db_test.py` | Ran 36 tests, OK |
| `python devtools/history_created_at_test.py` | Ran 16 tests, OK |
| `python devtools/history_api_test.py` | Ran 14 tests, OK |
| `python devtools/history_prompt_sel_compat_test.py` | Ran 12 tests, OK |
| `node devtools/history_live_refresh_test.mjs` | 17 checks passed |
| `node devtools/history_reuse_test.mjs` | 15 tests passed |
| `node devtools/history_pending_ui_test.mjs` | 57 checks passed |
| `node devtools/history_lightbox_test.mjs` | 9 tests passed |
| `node --check app.js` | exit 0 |
| `git diff --check` | 無 whitespace error（僅 `core.autocrlf` 的 LF→CRLF 提示） |

### 8.5 本階段的 Git 狀態與影響範圍

```
## main...origin/main [ahead 3]
 M app.js
 M devtools/README.md
 M devtools/reports/README.md      ← 使用者既有修改，未觸碰
 M history_db.py                  ← 本階段新增：import math + _dimension 防護
?? devtools/history_dimensions_test.py              ← 本階段擴充
?? devtools/history_live_refresh_test.mjs           ← 前一階段新增
?? devtools/reports/history-live-refresh-and-dimensions-fix.md  ← 本報告（追加）
（其餘 ?? 為既有 untracked 報告與 代辦項目.md，未觸碰）
```

- HEAD：`afbd60d84173fc72e70a49e06910f3d3d69748c2`（未變動）
- Remote：`origin https://github.com/Sid-1996/sid-comfyui-simple-ui.git`（未變動）
- **本階段仍未執行任何 Git 寫入操作**（無 stage／commit／push／reset／restore／stash／checkout／clean）。

本階段影響範圍：

- 只改 `history_db.py`（新增 `import math` + `_dimension()` 一行防護）、`devtools/history_dimensions_test.py`（新增 5 項測試）、本報告（追加本節）。
- 正式服務未停止、未重啟、未修改；正式 History 資料未動、未執行 migration；localStorage、模型、使用者資料皆未碰觸。
- **載入時效**：本次觀察到正式 Simple UI 進程（PID 15692）啟動於 2026-12-03 14:27:57，早於本次 `history_db.py` 的編輯時間（14:37:32），
  因此運行中的行程仍是未含 NaN 防護的版本 —— 本次補強要等下次自行重啟服務才會生效。
  （前一階段的 `width`/`height` 欄位契約已包含在該行程中，故正式環境的尺寸保存不受影響。）
- 測試全部使用暫存目錄 + 獨立 SQLite（temp dir），不寫入正式資料庫。
- `devtools/LESSONS.md` 仍不存在（與前次審查一致）；依指示只記錄，未自行建立。
