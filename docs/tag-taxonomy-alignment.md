# 標籤分類對照表（UI 可見分類 → 粗分類）

> 本文件是 `tags.js`（UI 可見分類）與 `tag_categories.js`（語意層粗分類）之間的**唯一對照依據**。
> 驗證工具：[`devtools/tag_taxonomy_test.mjs`](../devtools/tag_taxonomy_test.mjs)（`node devtools/tag_taxonomy_test.mjs`，純資料測試）。

## 0. 兩層分類的分工

| 層 | 檔案 | 用途 | 規則 |
|---|---|---|---|
| UI 可見分類 | `tags.js` 的 `CATS` | 使用者看得到、點得到的中文分類（14 個） | 顯示用，**不新增粗分類 id** |
| 粗分類 | `tag_categories.js` 的 `MAP` | 語意層使用的 10 個粗分類 | 消費端 `app.js` 有硬編碼清單（`CA_CATS` / `RV_MODE_CATS`），**不可新增 id** |

粗分類 id（固定 10 個）：`character`、`clothing`、`body`、`pose`、`expression`、`composition`、`background`、`style`、`adult`、`other`。

`TagCategories.of(tag)` 會把標籤正規化（轉小寫、底線與空白一律視為空白）後查 `MAP`，**查不到一律回 `other`**。所以新標籤要能被分類，就必須在 `MAP` 裡有對應的 key（空白形式，例如 `black serafuku`；底線形式的 `black_serafuku` 會被正規化成前者）。

## 1. 對照表：UI 可見分類 → 允許的粗分類集合

| UI 可見分類 | 允許的粗分類 | 說明 |
|---|---|---|
| 常用 | `style` `character` `background` `composition` `body` `pose` `expression` `clothing` | 混合籃：品質詞、構圖詞、人物詞都可能落在這裡 |
| 人物 | `character` `body` | 角色特徵（種族、職業、髮色眼色）與身體特徵（痣、膚質、體型） |
| 頭髮 | `character` `clothing` | 髮型／髮色歸 `character`（設計前提），髮飾歸 `clothing` |
| 臉&表情 | `expression` `character` `body` | 表情歸 `expression`；眼色歸 `character`；睫毛／唇形等細節歸 `body` |
| 服裝 | `clothing` `body` | 衣物歸 `clothing`；裸肩、露腰等裸露狀態歸 `body` |
| 配件 | `clothing` `character` `body` `other` | 配件多為 `clothing`；純物件（鍵盤、滑鼠）留在 `other` |
| 動作 | `pose` `composition` `expression` | 姿勢動作歸 `pose`；回頭、視線方向歸 `composition`；張嘴等歸 `expression` |
| 構圖&光影 | `composition` `style` `background` | 取景歸 `composition`；光影／畫風歸 `style`；背景色歸 `background` |
| 場景 | `background` `composition` `style` `adult` | 場景與傢俱歸 `background`；多重視角等歸 `composition`；媒體風格歸 `style`；馬賽克遮罩歸 `adult` |
| 風格 | `style` | 畫風／媒體／品質詞 |
| 成人向 | `adult` `body` `clothing` | 成人內容不得外流到 `style`／`background` 等非成人分類 |
| 成人·身體服裝 | `adult` `body` `clothing` | 同上 |
| 成人·動作 | `adult` `pose` `body` | 成人動作可落在 `pose`（例如跨坐、和服跪坐姿） |
| 成人·R18 | `adult` `body` `clothing` | 成人內容以 `adult` 為主；角色特徵例外見下表 |

## 2. 例外清單（明確列出，不得默許擴張）

| UI 分類 | 標籤 | 粗分類 | 理由 |
|---|---|---|---|
| 配件 | `holding bottle` | `pose` | 配件分類裡的「拿著瓶子」是動作性標籤，粗分類只能是姿勢動作 |
| 場景 | `detached collar` | `clothing` | 「分離領」本質是服裝配件，收在場景分類是 UI 分類本身的歸屬問題 |
| 成人·R18 | `ganguro` | `character` | 角色造型風格，不是成人內容；不為了對齊而硬塞進 `adult` |
| 成人·R18 | `asian` | `character` | 角色特徵，不是成人內容 |
| 成人·R18 | `virgin` | `character` | 角色設定，不是成人內容 |

`devtools/tag_taxonomy_test.mjs` 會檢查這張例外表每一筆都真的存在且值一致，避免例外表腐爛成「什麼都能例外」。

## 3. `other` 桶的保留規則

`other` 不是垃圾桶，而是**這套 10 個粗分類沒有對應位置的收納處**。保留理由分四類：

| 保留理由 | 例子 | 說明 |
|---|---|---|
| 序號與年份 | `39`、`2007`–`2024`、`1koma`–`5koma` | 數字不是分類；分鏡編號與年份沒有語意分類 |
| 標點與顏文字 | `!`、`??`、`<|> <|>`、`:>=` | 顏文字已被 `expression` 收走一部分，剩餘是純符號 |
| 符號裝飾 | `|`、`$`、`♻` 類的單一字元 | 沒有語意分類可言 |
| 尚未定義者／純物件 | `apple`、`guitar`、`microphone`、`patreon username`、`credits` | 這套粗分類沒有「道具／媒介／文字」分類位，強行塞進其他分類反而會污染語意層 |

判定原則：**只有在它確實能落在既有 10 個粗分類之一時才搬走**；其餘一律留在 `other`。

## 4. 維護規則

1. 新增標籤時，先決定 UI 可見分類（`tags.js` 的 `CATS`），再確認 `tag_categories.js` 的 `MAP` 落在上表的允許集合內。
2. `MAP` 的 key 一律用**空白**形式（底線會被 `of()` 正規化成空白，兩邊不一致就會掉回 `other`）。
3. 不新增粗分類 id：消費端 `app.js` 的 `CA_CATS`／`RV_MODE_CATS` 是硬編碼的。
4. 成人內容留在 `adult`，不得外流到 `pose`／`body`／`style`。
5. 角色／服裝槽的語意歸屬屬於 `tag_semantics.js`，不在本文件範圍；本輪**未變更** `tag_semantics.js` 的 `VERSION`（`tag-semantics/1`），因此既有換角預覽不會失效。
