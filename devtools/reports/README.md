# Sid-simple-ui 開發報告索引

本文件是**歷史報告導航**，不取代設計契約、實作報告或審查紀錄，也不是目前驗收結果。

> **讀取原則**
>
> - 每份報告內的 HEAD、Git status、untracked 數量、測試數字與「待辦」都是**當時快照**，不要改寫，也不要當成目前狀態。
> - 即時狀態請執行 `git status --short --branch`、`git rev-parse HEAD`；技術事實以目前程式碼為準，先查根目錄 [`AGENTS.md`](../../AGENTS.md) 與 CodeGraph。
> - 本頁只做分類導航；**不複製完整技術細節**，也不把早期測試數字當成最新驗收結果。
> - 所有歷史報告保留原始內容，不因過時而刪除或改寫。

## 目前狀態摘要（相對於歷史報告）

- **Prompt／Tag 系統（A2 契約、A3 UX、Phase 1）已完成設計與實作**，不是待辦。契約最終補正見下方 A2 鏈；Phase 1 是早期實作紀錄。
- **LoRA 基礎功能、Trigger Words、Civitai Explorer、歷史分類套用、Personal API Key 都已產品化**。不再列為「未來要做」。
- **早期 `lora_ui_test.mjs` 的 Civitai「Checkpoint 辨識完成」等待逾時已解決**：後續隔離 E2E（隔離 Simple UI 7861 + mock ComfyUI 18188 + mock Civitai 18189 + 獨立 profile）已完成，**79 UI tests passed**（紀錄見 [`git-cleanup-2026-11-28.md`](./git-cleanup-2026-11-28.md)）。舊報告保留原文，但不再是「目前已知問題」。
- **Civitai 模型下載／OAuth 不是現行功能**。現行帳號功能只有 Personal API Key 的本機保存、狀態、測試與移除； OAuth 是未採用的歷史設計（見 §11）。
- 工作區是否乾淨、untracked 數量會變動；本頁不固定記錄。目前有兩個本機 A/B 原始資料目錄刻意不進 Git，禁止讀取／移動／刪除。

---

## 1. 現行權威文件

| 文件 | 用途 |
|---|---|
| [`../../README.md`](../../README.md) | 一般使用者功能與操作說明 |
| [`../../AGENTS.md`](../../AGENTS.md) | 開發者／Coding Agent 的架構、API、資料契約與安全規範 |
| [`../README.md`](../README.md) | 測試工具分類、前置條件與隔離方式 |
| [`../../SECURITY.md`](../../SECURITY.md) | 安全政策入口 |
| [`documentation-deprecation-audit-2026-11-28.md`](./documentation-deprecation-audit-2026-11-28.md) | 本輪文件現代化的唯讀盤點依據 |
| [`documentation-modernization-2026-11-28.md`](./documentation-modernization-2026-11-28.md) | 本次文件整理任務的執行報告 |

## 2. Prompt／Tag 系統

**A2 資料契約演化鏈**（各輪是契約收斂證據，不是重複副本，請保留完整鏈）：

[初版資料模型](./prompt-tag-system-a2-data-model-design.md) → [R1 修正](./prompt-tag-system-a2-r1-design-correction.md) → [R2 一致性](./prompt-tag-system-a2-r2-model-consistency.md) → [R3 收斂](./prompt-tag-system-a2-r3-final-model.md) → [R4 模型補正](./prompt-tag-system-a2-r4-final-model-correction.md) → [R4-R1 契約修正](./prompt-tag-system-a2-r4-r1-final-contract-fixes.md) → [R4-R1-R1 最後補正](./prompt-tag-system-a2-r4-r1-r1-final-contract-fixes.md)。

**A3 UX／Phase 1**：

- [前期盤點](./prompt-tag-system-consolidation-audit.md)
- [A3-R1 UX 設計](./prompt-tag-system-a3-r1-ux-design.md) → [A3-R2 多輪設計修正](./prompt-tag-system-a3-r2-ux-design.md)（§1.4 為最新設計決策）
- [Phase 1 實作報告](./a3-phase1-implementation.md)、[收尾盤點](./a3-phase1-closeout-inventory.md)、[報告索引](./a3-phase1-report-index.md)
  - ⚠️ 此處的測試結果是**早期快照**，不是最新驗收結果；Civitai timeout 後續已解決，見上方摘要。

**Prompt 來源／輸出呈現／歷史分類套用**：

- [Prompt 來源研究](./prompt-source-ux-research.md)、[Prompt 來源實作](./prompt-source-ux-implementation.md)、[Prompt 視覺差異預覽](./prompt-visual-diff-preview.md)
- [歷史提示詞分類套用—調查](./history-prompt-category-apply-investigation.md)、[實作](./history-prompt-category-apply-implementation.md)
- [標籤學習 Phase 1](./tag-learning-phase1.md)

## 3. LoRA 基礎功能

- [LoRA Phase 1](./lora-phase1.md)
- [真實生成 A/B](./lora-real-generation-ab-test.md)、[Amora LoRA 真實生成 A/B](./amora-lora-real-generation-ab-test.md)
- [Amora Star Savior 版本核對](./amora-star-savior-version-3276795-audit.md)、[官方核對](./amora-star-savior-official-crosscheck.md)、[下載安裝](./amora-star-savior-download-install.md)
- [LoRA UX 文案](./lora-ux-copy.md)、[Civitai 快捷入口](./lora-civitai-shortcut.md)

> A/B 原始資料位於本機 `lora-ab-20261126/` 與 `amora-lora-ab-20261126/`，刻意不進 Git；只與上述報告配對，**不讀取、不移動、不刪除**。

## 4. LoRA Trigger Words

- [A1 審查](./lora-trigger-words-a1-audit.md)
- [UX 審查](./lora-trigger-words-ux-audit.md) → [UX Phase 2](./lora-trigger-words-ux-phase2.md) → [修正鏈](./lora-trigger-words-ux-phase2-review-fixes.md) → [r2](./lora-trigger-words-ux-phase2-review-fixes-r2.md) → [r3](./lora-trigger-words-ux-phase2-review-fixes-r3.md)
- [Civitai 作者建議觸發詞 UX](./lora-civitai-author-suggestions-ux.md)

## 5. Civitai Explorer

- [Explorer Phase 1](./lora-explorer-phase1.md)
- [真實情境審查](./lora-explorer-real-world-audit.md)
- 圖片預覽：[研究](./lora-image-preview-research.md) → [S0](./lora-image-preview-s0.md) → [Phase 2](./lora-image-preview-phase2.md)

> 早期 E2E timeout 已在後續隔離 E2E 解決（見上方摘要）；舊報告仍保留當時結果。

## 6. Personal API Key（現行採用的路線）

**實作與安全修正**：

- [階段 A：安全儲存與連線驗證](./lora-personal-api-key-phase-a.md)
- [R1：Bearer redirect 洩漏修正](./lora-personal-api-key-phase-a-r1.md)
- [R1a：空 Port 邊界修正](./lora-personal-api-key-phase-a-r1a.md)

**審查與整合評估**：

- [本機程式碼獨立核對](./lora-personal-api-key-audit.md)
- [使用體驗與實際套用整合審查](./lora-personal-api-key-and-application-audit.md)
- [設計導正審查](./lora-personal-api-key-design-review.md)

**Phase B／B1（路徑解析器，與 Key 同一時期但不同功能）**：

- [B-0 下載閉環審查](./lora-personal-api-key-phase-b-audit.md) → [R1](./lora-personal-api-key-phase-b-audit-r1.md) → [R2](./lora-personal-api-key-phase-b-audit-r2.md)
- [B1 實作規格](./lora-personal-api-key-phase-b-implementation-spec.md)
- [B1 路徑解析器實作](./lora-personal-api-key-phase-b1-implementation.md)
- [B1 獨立審查 R1](./lora-personal-api-key-phase-b1-review-r1.md) → [R2](./lora-personal-api-key-phase-b1-review-r2.md) → [R2 regex 修正](./lora-personal-api-key-phase-b1-review-r2-regex-fix.md)

> **模型下載／Download Worker 沒有實作**；B/B1 只到唯讀路徑解析器。不要把這些報告當成「下載功能已上線」的證據，也不要把任何真實 API Key 寫進報告或測試。

## 7. WD14 與輸出目錄

- [本機 WD14 與輸出目錄修正](./fix-local-wd14-and-output-directory.md)

## 8. 程序控制與環境安全

程序控制沒有獨立歷史報告；目前以根目錄 `ui_control.ps1`／`ui_panel.pyw` 原始碼、根目錄 `AGENTS.md` §10／§13 與 `devtools/README.md` §8、§10 的隔離測試為準。相關安全結論散見 §9 的 open-source readiness 系列。

## 9. Open-source readiness

各輪是逐次安全修正的歷史鏈，後綴代表不同審查輪次，不是重複副本：

[Phase 1](./open-source-readiness-phase1.md) → [Phase 2a](./open-source-readiness-phase2a.md) → [2b1](./open-source-readiness-phase2b1.md) → [2b2](./open-source-readiness-phase2b2.md) → [2b3](./open-source-readiness-phase2b3.md) → [2c](./open-source-readiness-phase2c.md) → [2c 實作](./open-source-readiness-phase2c-implementation.md) → [Phase 3](./open-source-readiness-phase3.md) → [3R1](./open-source-readiness-phase3r1.md) → [3R1R](./open-source-readiness-phase3r1r.md) → [3R1V](./open-source-readiness-phase3r1v.md) → [3R1VR](./open-source-readiness-phase3r1vr.md)

## 10. Git／文件整理

- [Git 清理 2026-11-28](./git-cleanup-2026-11-28.md)（隔離 E2E 79 tests passed 的依據在此）
- [文件淘汰盤點 2026-11-28](./documentation-deprecation-audit-2026-11-28.md)
- [README／AGENTS 文件分流](./readme-agents-documentation.md)
- [文件現代化 2026-11-28](./documentation-modernization-2026-11-28.md)（本輪）

## 11. 歷史決策與未採用方案

| 文件 | 狀態 |
|---|---|
| [`lora-oauth-s1-design.md`](./lora-oauth-s1-design.md) | **歷史設計，未採用。** 現行採用的是 [Personal API Key](./lora-personal-api-key-phase-a.md) 路線；OAuth 的 callback／PKCE／scope 分析僅作為當時決策證據保留。 |

> 不要在本頁或現行文件中把 OAuth 寫成目前的登入／授權實作。

## 12. Smart Character Swap（智慧換角）

各輪是同一功能的逐次修正鏈，後綴代表不同輪次，不是重複副本：

[規則設計](./smart-character-swap-rule-design.md) → [UI 原型](./smart-character-swap-ui-prototype.md) → [UI 安全修正](./smart-character-swap-ui-safety-fix.md) → [整合設計](./smart-character-swap-ui-integration-design.md) → [模型準備度](./smart-character-swap-model-readiness.md) → [模型基準](./smart-character-swap-model-benchmark.md) → [語意驗收](./smart-character-swap-semantic-acceptance.md) → [瀏覽器驗收](./smart-character-swap-browser-acceptance.md) → [Live 2 驗收](./smart-character-swap-browser-acceptance-live2.md) → [Live 3 驗收](./smart-character-swap-browser-acceptance-live3.md) → [P1 特徵與 LoRA 載入修正](./smart-character-swap-p1-traits-and-lora-load-fix.md) → [安全套用與 UX 改版](./smart-character-swap-safe-apply-ux-redesign-2026-12-04.md) → [獨立審查修正](./smart-character-swap-safe-apply-review-fixes-2026-12-04.md) → [標籤基礎盤點與衝突調查](./smart-character-swap-tag-foundation-investigation-2026-12-04.md) → [S1 語意基礎 + S2 Smart Swap 接入](./tag-semantics-s1-smart-swap-s2-implementation-2026-12-04.md) → [S2 審查修正：限制個人觸發詞的新增行為（本輪）](./tag-semantics-s2-review-fix-2026-12-04.md)

> 智慧換角目前仍是**原型階段**：planner 規則在 `smart_swap_core.js`，UI 區段在 `app.js` 的 `SMART_SWAP_UI`。安全套用採「準備 → 寫入 → 讀回驗證 → 失敗則回復」的**補償式**流程，不是原子交易。角色數量由來源標籤推估，推不出來一律提問並擋下；身分無法自動辨識，一律要求使用者確認。

---

## 量測原始資料（非報告）

- `_tag_stats_test_report.json`：標籤統計／收藏自動化量測結果（純文字、進版控）。
- `phase1_final_review/_*.json`、`wd14_review/*.json`：版面與功能驗收原始數值（詳見 [`../README.md`](../README.md)）。

報告日期或工作區可能已變；讀取歷史報告時，留意其中記錄的當時 Git／服務狀態，不要當作目前狀態。
