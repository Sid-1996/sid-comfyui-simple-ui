# 审查记录（最终版）：UI 可读性／可发现性打磨

> 本文是《[代码审查标准](../../docs/code-review-standard.md)》§7.2 的首次试审与复审闭环记录，并用于校准清单与流程；HEAD、`git status`、测试数字均为当时快照。
>
> 审查日期：2026-12-28 · 初审基准 HEAD：`2b36ec6` · 最终复核提交：`be83a82`（审查机制批次为 `2ca6bc0`）· 初审时对象为未提交工作区改动

## 最终结论：通过（S0 0 · S1 0 · S2 0 · S3 0 · P 3；初审发现 6 项已全部修复）

- **变更范围**（初审 `git diff --numstat` 口径）：`app.css` +254/−179（433 行变更）、`index.html` +9/−4（13）、`tags.js` +24/−4（28）、`app.js` +2/−0（2）；4 个档案合计 +289/−187，性质为 UI 可读性与可发现性打磨。最终 `be83a82` 另含 `AGENTS.md` §9 与量测报告。
  - 勘误：本记录初版误把 4 档合计的 insertions/deletions 写成 `app.css` 单档数字；已依交接档 `.workbuddy-ai/handover-to-reviewer-20261228.md` 与当时 `git diff --numstat` 更正。
- **高风险触发**：未命中标准 §6 任一场景（`<script>` 顺序、`*_START/*_END` 切片、`ui.*` 契约、后端路由、安全守衛、CI 清单均未触及）；因 `app.css` 变更面积较大，已补齐三视口隔离量测作为第二视角证据。
- **自动化门禁（最终复核）**：`python devtools/review_gate.py --strict` → PASS 6 · WARN 0 · INFO 2 · FAIL 0（退出码 0）；`python devtools/doctor.py --no-network` → 正常 7、需要注意 0、不影响 3；`node --check` 14 个 JS 与 5 个 Python 内存编译全通过。
- **缺陷统计（最终）**：S0 0 · S1 0 · S2 0（初审 3 项已修）· S3 0（初审 3 项已修）· P 3

## 红线核查（标准 §4，12 条）

| # | 红线 | 结果 |
|---|---|---|
| 1 | 资料格式契约 | 未触发（无 `ui.*` / `sel` 读写改动） |
| 2 | 不提交使用者资料 | 未触发（门禁新增行隐私扫描 PASS） |
| 3 | 提示词组装单一入口 | 未触发 |
| 4 | 单一入口不重复造轮子 | 未触发（无 `norm()` / `esc()` 新增副本） |
| 5 | 无框架/构建/CDN/第三方套件 | 未触发（新增 head 内联脚本为原生 JS） |
| 6 | 回路边界 | 未触发 |
| 7 | 删图三道闸 | 未触发 |
| 8 | 同源与凭证守衛 | 未触发 |
| 9 | 测试不碰真实凭证 | 未触发 |
| 10 | 不碰正式环境 | 未触发（本次审查未启停任何服务） |
| 11 | UI 不可退化 | **通过**：文案仍繁体白话、SVG stroke 1.75、18+ 未动、无 emoji；三视口 `documentElement.scrollW/H` 等于 viewport、Console 0 错误（见 S2-1 量测记录） |
| 12 | 不承诺未实作功能 / 文件同步 | **通过**：`AGENTS.md` §9 已同步两条新约定；P2 顶列密度刻意不做并说明测试约束 |

## 缺陷与亮点清单（初审发现，均已修复）

### S2 — 一般（建议本轮处理）

- **[S2] 全局 UI 改动缺隔离环境版面验证证据 — 标准 §5.2 末条、§5.4 / 流程 §2 阶段 2**
  `app.css:47` 把 `--fs-xs` 从 `11px` 提到 `12px` 并新增 `--fs-lg: 14px`，配合 432 行字号/圆角/高度 token 替换与 `.go-kbd`、`.tags-hint`、`.help-body`、`.set-body` 多层背景，在 1280×720 短窗口有挤压与溢出风险；`index.html:8` 与 `tags.js:286,890` 的 `fitTagsHint()` / `syncCatArrows()` 也改变了布局与焦点行为。建议在隔离 profile 下以 1920×1080 / 1366×768 / 1280×720 量测 `document.documentElement.scrollHeight === innerHeight`、Console 0 错误与分类箭头键盘聚焦，并把结果附在 PR 验证栏。**影响**：若实测已做但未留记录，补记录即可；若未做则升级为 S1 并阻塞合并（标准 §5.2 与「一屏不捲動」红线）。

- **[S2] 低效能装置判定过于宽泛且静默吞错 — `index.html:8`**
  `try { if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) document.documentElement.dataset.perf = "lite"; } catch (e) {}`：部分隐私浏览器会把 `hardwareConcurrency` 固定回报为 2，使非低效能装置也关掉毛玻璃与背景漂移；空 `catch` 隐藏了异常。建议至少加条件 `>= 1 && <= 4` 与注释说明「只关装饰、不影响功能」，并避免无注释的空 catch。**影响**：仅影响装饰效果，不破坏功能，但误判面比预期大。

- **[S2] 新增 UI 设计约定未同步开发规范 — `AGENTS.md` §9 / `app.css:47,2518`**
  本次引入两条稳定约定：「任何说明文字不得小于 12px（`--fs-xs`）」与「`html[data-perf=lite]` / `prefers-reduced-transparency` 时关闭装饰效果、保留全部功能」，但 `AGENTS.md` §9 未记载。建议在 §9 补一条对应说明，避免后续改动回退。**影响**：隐性约定只留在 CSS 注释里，易被下次改动破坏（标准 D6）。

### S3 — 建议（可选，不阻塞）

- **[S3] `.help-body h3:first-child` 是不可达规则 — `app.css:1942`、`app.js:6309`**
  `showHelp()` 中 `.help-body` 的第一个子元素是 `<div class="mascot-tip">`，不是 `h3`，所以 `.help-body h3:first-child` 永不生效；现有 `.help-body .mascot-tip + h3` 已实际处理了首段分隔线。建议删除死规则，并同步 `<div class="help-body">` 内子元素的缩进（当前未缩进，降低可读性）。

- **[S3] 分类边缘淡出条与箭头有 2px 重叠 — `app.css:398-399`**
  `.cats-wrap` 左内边距 8px + 箭头 26px + gap 2px = 36px，而 `::before` 设在 `left: 34px`（右侧对称），会轻微压到箭头边缘 2px；虽然 `pointer-events: none`，仍建议改为 `36px` 与内容边缘对齐。

- **[S3] 渐变透明色硬编码与 `--surface` 耦合 — `app.css:890-891,398-399`**
  `rgba(23, 23, 31, 0)` 恰等于 `--surface: #17171f` 的透明形式，但换主题或改 `--surface` 时会失配。可改用 `transparent` 或新增 `--surface-0` token（当前主题固定，不构成缺陷）。

### P — 亮点（值得沉淀）

- **[P] 设计 token 系统化**：圆角 `--r-xs/sm/btn/btn-lg/md/lg/modal/xl`、高度 `--h-sm/md/lg`、字号 `--fs-xs/sm/md/lg` 统一了原先散落的 `6/7/8/9/10/11/12/18px` 与 `10–12.5px` 硬编码，直接对应今天早些时候 UI 评估指出的「字号偏小、圆角/按钮高度未完全 token 化」。
- **[P] 分类箭头边界判定修正 — `tags.js:890-895`**：旧写法 `scrollLeft + clientWidth >= scrollWidth - 2` 在内容不足以滚动时会把「下一类」状态判错；新写法先算 `max = scrollWidth - clientWidth` 并以 `max > 1` 闸控，同时让 `can-left`/`can-right` 与 `disabled` 共用同一真值来源，消除两处状态漂移。
- **[P] 可发现性与无障碍改进**：移除分类箭头的 `tabindex="-1"` 使其可键盘聚焦；空状态补 `Ctrl+Enter` 引导；生成按钮加 `<kbd>` 快捷键提示并在 `is-guide`/`disabled` 与窄屏下自动收起；`fitTagsHint()` 在短窗口自动收起避免提示框被切一半。

## 契约与文件同步核对

- `<script src>` 14 个模组顺序未变，与 `AGENTS.md` §2/§4 及 `agent-quickstart.md` §6 一致（门禁 SCRIPT_ORDER PASS）。
- `app.js` 9 组 `*_START/*_END` 切片标记与 devtools 引用未受影响（门禁 SLICE PASS）。
- 未新增测试档，无需改 `ci.yml`；`devtools/README.md` 无需改测试清单。
- `AGENTS.md` §9 待补两条新 UI 约定（S2-3）。

## 后续动作

1. 补隔离环境视口量测与 Console 验证记录（S2-1）；若实测发现一屏捲動或 hover 变尺寸，按 S0/S1 处理。
2. 收紧 `index.html` 低效能判定并去掉无注释空 catch（S2-2）。
3. 同步 `AGENTS.md` §9（S2-3）；S3 可选清理。
4. 本轮反馈已用于校准《代码审查标准》§5.2 清单（新增「全局设计 token 调整」与「性能/无障碍降级开关」两项检查）。

---

## 交接回复与复审状态（2026-12-28，依 `.workbuddy-ai/handover-to-reviewer-20261228.md`）

| 项目 | 前一天判定 | 交接后状态 | 复审备注 |
|---|---|---|---|
| S2-1 隔离环境量测 | 缺证据 | **已补证并入库（`be83a82`）** | `devtools/reports/ui-polish-viewport-verification-20261228.md`：1920×1080 / 1366×768 / 1280×720 三视口 `documentElement.scrollW/H` 均等于 viewport（1280 三栏宽度已补 346/582/292）、Console 0 错误、`.tags-hint` 随 resize 重判、分类箭头 `tabIndex=0` 可聚焦，含重现方式 |
| S2-2 `hardwareConcurrency` | 判定过宽＋空 catch | **已修（`be83a82`）** | `index.html` head 内联脚本改为 IIFE + `typeof n === "number" && n >= 1 && n <= 4`，注解说明下限 1 与隐私浏览器固定回报 2 的保守误判，已移除空 catch |
| S2-3 `AGENTS.md` §9 同步 | 新约定未记载 | **已修（`be83a82`）** | §9 补「说明文字不得小于 12px（`--fs-xs`）、字级/圆角/高度走 token」与「`html[data-perf="lite"]`／`prefers-reduced-transparency` 只关装饰，不得影响功能、对比或资讯」 |
| S3 三项 | 选用清理 | **已修（`be83a82`）** | 删除 `.help-body h3:first-child` 死规则并整理 `showHelp()` 缩进；淡出条 `left/right` 34→36px；新增 `--surface-0` 取代 4 处硬编码透明色 |
| P2 顶列密度 | 未触及 | **认可刻意不做** | `wd14_ui_test.mjs` V3 断言 `#btnReverse` 须在顶列可见，交接方未默默省略，符合「不承诺未实作功能」 |

### 基线已知失败（不计入本次回归）

交接 §4 的两项 `lora_ui_test.mjs` 失败（右栏不必要捲动、合成历史载入）已比对为**基线即存在**，不计为本次改动回归；但其中「测试仍写 `localStorage.ui.gallery`，与现行 SQLite `/api/history` 架构脱节」与先前「CI 测试登记漂移」属同类系统性问题，建议在月度校准立 issue 追踪，避免更多测试默默失效。

### 合并顺序与权限

- 赞同 `.workbuddy-ai/` 为会话记录、不入库。
- 依 `AGENTS.md` §13 与 `docs/agent-quickstart.md` §8.4，未经明确授权不得执行 `git add / commit / push`；本轮**未执行任何 Git 写入**，交接 §6 的「请你先 commit」需由使用者明确授权后方可进行。
- 建议微调顺序：先由使用者授权提交「规范／流程／门禁／CI 登记」这批；本审查报告宜待交接方修完 S2-2／S2-3／S3 并补上 §3 量表后，一次性更新为最终版再入库，避免入库当下仍停留在「需修改」状态。
- 交接方完成修正后，按流程 §2 阶段 5 只复核增量（S2-2、S2-3、S3 三处）与 `python devtools/review_gate.py`，即可关闭本报告剩余项目。

---

## 最终复核（2026-12-28，提交 `be83a82`）

依流程 §2 阶段 5「只验证修复增量与其触及的测试」逐项核对：

| 检查项 | 证据 | 结论 |
|---|---|---|
| S2-2 效能判定 | `index.html` head IIFE：`typeof n === "number" && n >= 1 && n <= 4`，注释说明下限 1 与隐私浏览器回报 2 的保守误判；空 `catch` 已移除 | 通过 |
| S2-3 规范同步 | `AGENTS.md` §9 新增 2 条（12px 下限＋token；降級只关装饰不影响功能/对比/资讯） | 通过 |
| S3 死规则与缩进 | `app.css` 已无 `help-body h3:first-child`；`app.js::showHelp()` 缩进整齐、`.help-body` 正确包住内容且 `modal-foot` 在外 | 通过 |
| S3 淡出条对齐 | `app.css` `.cats-wrap::before/after` 改为 `left/right: 36px` | 通过 |
| S3 透明色 token | 新增 `--surface-0: rgba(23, 23, 31, 0)`；`.cats-wrap::before/after` 与 `.set-body` 4 层背景全部改走该 token，无残留硬编码 | 通过 |
| S2-1 量测证据 | `devtools/reports/ui-polish-viewport-verification-20261228.md`：三视口 `scrollW/H` 等于 viewport、1280 三栏宽度已补齐、Console 0 错误、9 支静态契约测试 PASS、`history_detail_e2e_test.mjs` 15/15 PASS | 通过 |
| 门禁与文件一致性 | `python devtools/review_gate.py --strict` → PASS 6 · WARN 0 · INFO 2 · FAIL 0；`python devtools/doctor.py --no-network` → 正常 7、需要注意 0、不影响 3；`be83a82` 仅含 6 个预期档案，未混入 `.workbuddy-ai/` 或本报告 | 通过 |

**最终判定：通过，可合并／推送（由维护者决定）。** 剩余两项 `lora_ui_test.mjs` 基线失败（右栏捲动、`ui.gallery` 与 SQLite 架构脱节）与 P2 顶列密度均不属本次范围，建议按流程 §2 阶段 6 在月度校准中立项追踪。
