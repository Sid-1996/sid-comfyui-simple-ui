# 代码审查标准 — Sid-simple-ui

> 一份给开发者与 AI Coding Agent 共用的审查判据。**以现行程序码为准**：文件与程序不一致时，一律以程序为准，并在同一次改动内把文件修好。
>
> 配套文件：[代码审查流程](code-review-process.md) · 开发规范 [`AGENTS.md`](../AGENTS.md) · 上手与红线 [`docs/agent-quickstart.md`](agent-quickstart.md) · 测试目录 [`devtools/README.md`](../devtools/README.md) · PR 模板 [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md)

---

## 1. 目标与适用范围

本项目是单人/小团队维护的 Windows 本機單頁前端（原生 HTML/CSS/JS + Python 标准库后端），已有约 3.3 万行程序码、14 个前端模块、40+ 个后端路由与 70+ 个 `devtools` 验证脚本。质量波动的主要来源不是缺少测试，而是**隐性契约多、文件分散、审查没有统一判据**。

本标准的目标是：

1. **守住产品简单性**：一屏到底、只有一个主要动作、白话错误提示、没有死路。
2. **守住资料契约与安全红线**：既有 `ui.*` / `sel` / API 契约、本機資料与凭证不外洩。
3. **把个人记忆变成可复用清单**：让每次改动都能按同一套判据自查与互审。
4. **自动化优先**：能由 CI / 门禁脚本判定的，不靠人眼重复劳动。

适用范围：所有进入 `main` 的改动（含功能、修复、重构、测试、文档、CI 配置），以及 AI Coding Agent 产生的所有代码变更。

---

## 2. 六个质量维度

审查按以下六个维度逐项过，每个维度只需回答「这次改动有没有破坏它」。

| # | 维度 | 核心判据 | 主要依据 |
|---|---|---|---|
| D1 | **正确性与行为等价** | 正常流程、取消/中断、竞态、错误处理、边界值是否正确；重构必须与旧行为等价 | `AGENTS.md` §6、§8 |
| D2 | **契约与相容性** | `sel`/`combos`/`adult`/`showEn` 与所有 `ui.*` 键、API 回传格式与错误码、`<script>` 载入顺序、`window.*` 全域 API 签章是否维持相容 | `AGENTS.md` §2、§4、§5、§8；`agent-quickstart.md` §7、§9 |
| D3 | **安全与隐私** | 同源守衛、路径边界、删图内容比对、XSS 转义、API Key 生命周期、不提交使用者资料 | `AGENTS.md` §4、§5.2、§10；`SECURITY.md` |
| D4 | **可测试性与可维护性** | 纯资料层与 DOM/网络/localStorage 隔离、单一入口不重复造轮子、切片标记不被破坏、变更面积最小 | `AGENTS.md` §3、§4、§11、§12 |
| D5 | **UI/UX 一致性** | 一屏不捲動、hover 不改尺寸、繁体白话文案、inline SVG、18+ 预设隐藏、唯一主要动作 | `AGENTS.md` §9；`agent-quickstart.md` §9 |
| D6 | **文件与交付品质** | `AGENTS.md` / `agent-quickstart.md` / `devtools/README.md` / PR 模板同步、测试登记进 CI、隔离验证证据、无私人路径 | `AGENTS.md` §11、§12、§13 |

**顺序建议**：先 D3 + D2（红线与契约，最容易造成不可逆损失），再 D1（行为），最后 D4 / D5 / D6。

---

## 3. 缺陷分级与处置规则

| 级别 | 名称 | 判定标准 | 典型例子 | 处置 |
|---|---|---|---|---|
| **S0** | 阻塞 / Blocker | 造成资料毁损或外洩、破坏稳定契约、安全漏洞、CI 失败、把正式服务或使用者资料置于风险中 | 改变 `ui.loras` 格式且无迁移；删图跳过 SHA-256 比对；API Key 写入 localStorage/日志/报告；`node --check` 或 CI 测试失败；停止正式 7860 服务 | **禁止合并**，必须修复并补回归测试 |
| **S1** | 严重 / Major | 核心功能出错、相容性风险、关键路径缺验证、文件与程序不一致、测试未登记 CI 而失效 | 前端直连 `ws://127.0.0.1:8188`；新增 `/api/*` 路由漏同源守衛；改 `<script>` 顺序未更新两份说明；新增纯 Node 测试漏加 `ci.yml`；改 `esc()` 未同步检查另一份 | **必须修复**，或经维护者书面记录例外与后续 issue |
| **S2** | 一般 / Minor | 非关键边界处理、可维护性、文案精度、可预期的性能浪费 | 重复实现 `norm()`；错误提示不够白话；未释放事件监听；缺注释说明非显然约束 | 建议本轮修；可转 issue 跟踪，不阻塞合并 |
| **S3** | 建议 / Nit | 纯风格、命名偏好、注释措辞，不影响行为与契约 | 变量命名、空行、CSS 书写顺序 | 可选，作者可拒绝，不阻塞 |
| **P** | 亮点 / Praise | 值得沉淀为规范或复用的做法 | 新增可离线运行的纯资料测试并同步 CI 与 README | 记录到审查结论，便于月度沉淀 |

**就高原则**：有争议时按「对使用者资料与体验的最坏影响」定级。凡涉及安全、隐私、凭证或不可逆写入的问题，**最低 S1**；涉及真实凭证外洩或资料毁损的直接 **S0**。

---

## 4. 项目红线（命中即 S0/S1，不接受「先合再改」）

以下 12 条直接来自现行规范，审查时逐条核对；命中者不得合并：

1. **不改资料格式契约**：`sel`、`combos`、`adult`、`showEn` 与所有 `ui.*` 键的栏位与语意必须相容；旧资料仍可读；`ui.extra` 不回头读旧 `pos`。
2. **不提交使用者资料**：生成图片、localStorage 内容、API Key、含个人画面的截图、开发者机器的绝对路径不得进入版本控制或公开文件（含测试 fixture 与历史报告）。
3. **提示词组装只走 `PromptComposer.compose()`**，不在 `app.js` 另写一套。
4. **单一入口不重复造轮子**：LoRA 解析/Workflow 只走 `LoraCore`；分类套用只走 `CategoryApplyCore`；适配分级与排序只走 `CivitaiCore`；正規化优先注入 `TagSemantics.normalize()`，不新增本地 `norm()` 副本。
5. **不引入外部依赖**：原生 HTML/CSS/JS，无框架、无 build step、无外部 CDN 或字型；后端只用 Python 标准库（Python 3.10+，不为旧版加相容层）。
6. **本机回路边界**：前端不直连 ComfyUI；HTTP 走同源 `/comfy/*`，WebSocket 走同源 `/ws?clientId=...`；`COMFY_URL` 只接受 loopback 且明确 port，不新增第二套来源或静默回退固定 port。
7. **删图三道闸**：路径边界 + 类型 `output` + ComfyUI `/view` 串流 SHA-256 内容比对；任一不符即取消；ComfyUI 离线时不得移除历史。
8. **同源与凭证守衛**：写操作需 `X-SimpleUI: 1` 与 Origin 同 host 白名单；Bearer 仅限 HTTPS + `civitai.com` + 443 + 无 userinfo，且 3xx 一律 `REDIRECT_BLOCKED`；Explorer 图片 URL 只接受 `https://image.civitai.com`；Key 明文不快取、不写日志，前端只见 `configured`/`error`。
9. **测试不碰真实凭证与外部服务**：一律假 Key + mock；不得在测试或文件中呼叫真实 Civitai API；不得擅自设定、测试或移除使用者的 Key。
10. **不碰正式环境与既有资料**：不停止/重启正式 ComfyUI、`server.py`、WD14 Worker；不修改既有报告与使用者修改；不读/移动/删除未追踪的本机 A/B 原始资料目录。
11. **UI 不可退化**：一屏不捲動、hover 不改变元素尺寸、唯一主要动作、繁体白话文案且错误提示说明下一步、inline SVG（stroke 1.75）不用 emoji 当功能图示、18+ 预设隐藏。
12. **不承诺未实作功能**；文件与程序不一致时以程序为准并同步修正两份说明。

---

## 5. 分类型审查清单

作者提交前、审查者评审时共享这份清单。每条都用 `- [ ]` 记录结论；不适用请标 `N/A`，不要留白。

### 5.1 前端纯资料层与核心模块（`*_core.js`、`tag_semantics.js`、`dict.js` 等）

- [ ] 不碰 DOM、不读写 localStorage、不发网络请求；副作用边界与 `AGENTS.md` §3 一致。
- [ ] 对外以 IIFE 暴露 `window.*`，`Object.freeze` 与既有函式签章未变；新增 API 已登记到 `AGENTS.md` §4。
- [ ] 不改写传入参数与来源物件（例如 `caPlanApply` 绝不写回 `item.sel`、`history_detail_core` 为纯函式）。
- [ ] 输入正規化口径一致（NFKC → 小写 → 底线与空白收敛 → 去头尾空白）；没有新增一份 `norm()`。
- [ ] 动态 HTML 全部经 `esc()` 转义；改动两份 `esc()`（`dict.js` 与 `conflict_notice.js`）之一时已同步检查另一份。
- [ ] 稳定排序、稳定指纹（`fingerprint()` / `sideKey()`）不含阵列索引，重绘不会翻掉使用者状态。
- [ ] 有对应的纯 Node 单元测试，覆盖正常、边界与失败路径，且已加入 `ci.yml`。

### 5.2 UI 层与样式（`app.js`、`index.html`、`app.css`）

- [ ] `index.html` 的 `<script>` 顺序与 `AGENTS.md` §2/§4 的依赖说明一致（`dict.js`、`prompt_core.js` 不得排在 `tags.js` 之后；`app.js` 最后）；两处相依註解同步更新。
- [ ] `app.js` 中 `*_START / *_END` 切片标记未被改名或搬移；若必须变动，已同步检查所有依赖切片字符串的 `devtools/*_test.mjs`。
- [ ] `Tags.restore()` 与 `Tags.addTags()` 未混用；增量加入走 `addTags()`。
- [ ] 交易式写入（Smart Swap、LoRA 迁移、设定保存）遵循「读取 → 准备 → 写入 → 读回验证 → 失败回復」，失败时不改内存态与既有 key。
- [ ] 摺叠/展开状态（`collapsed`、`softOpen`）由呼叫端带入并重绘保持；冲突解除后復原列不随卡片消失。
- [ ] 快捷鍵维持不变（`Ctrl/Cmd+Enter`、`Esc` 两层、`/`、`?`、灯箱 `←`/`→`）。
- [ ] 页面不捲動、hover 不変尺寸、只用系统字与 `app.css` 既有设计变数、18+ 预设隐藏。
- [ ] 错误提示是繁体白话并指出下一步操作；状态提示使用 `aria-live`；无 emoji 功能图示。
- [ ] UI 改动已在隔离环境经浏览器验证（载入、点击、Console 0 错误、版面量测），未使用使用者 Chrome profile。
- [ ] 调整全局设计 token（字号／圆角／高度下限）或新增会改变布局的提示元素时，已在 1280×720 等最小支持视口量测「一屏不捲動」「hover 不変尺寸」，并确认徽章、快捷键提示与提示框不挤压或溢出。
- [ ] 新增效能／无障碍降级开关（如 `data-perf`、`prefers-reduced-*`）时，判定条件不误伤多数装置、降级只关装饰不影响功能、无无注释的空 `catch`，且新约定已同步 `AGENTS.md` §9。

### 5.3 后端与 API（`server.py`、`history_db.py`、`comfy_lora_paths.py`）

- [ ] 新路由集中在 `do_GET` / `do_POST` / `do_PUT` 分派；JSON 走 `_json(code, obj)`、原始位元組走 `_send()`；错误回传适当 HTTP status + 稳定 `code` + 白话中文 `error`。
- [ ] 外部输入（query、body、路径、图片）完整验证，拒绝时不发生部分写入；参数上限与白名单沿用既有风格。
- [ ] 写操作完成同源守衛（`X-SimpleUI: 1` + Origin 白名单）；路径类操作完成 `realpath()` / `commonpath()` 边界检查、拒绝 reparse point 与符号链接逃逸。
- [ ] 静态档案白名单 `ALLOWED` 未放宽；`/comfy/simpleui/lora-path` 持续回 404，绝对本机路径不回传浏览器。
- [ ] WebSocket 隧道保留握手后剩余 bytes 与补送逻辑，frame 原封不动。
- [ ] 输出目录三来源优先级不变，`COMFY_OUTPUT_DIR` 明确设定但无效时不回退；与 `WD14_TMP` 不重叠检查仍在。
- [ ] 历史库写入有备份/交易与 cursor 分页一致性；`created_at` 时间单位统一；图片本体仍留在档案系统。
- [ ] 不涉及真实 API Key 的读取/回显；`key/status` 永不回传 Key 或密文，`key/test` 仅回白名单栏位。
- [ ] WD14 维持 CPU-only、选用时不影响基本服务；未设定时回 503 `WD14_NOT_CONFIGURED`。
- [ ] 有隔离测试（随机 port + 暂存 `DATA_DIR` + mock 服务），且测试覆写 `server.DATA_DIR` 与 `server._KEY_PATH`（进程内 import 时）。

### 5.4 测试与 `devtools/`

- [ ] 新增 `devtools/*_test.mjs` 若为「纯 Node、无浏览器/服务」，**必须同步加入 `.github/workflows/ci.yml` 的 Node unit tests 清单**；新增 Python 隔离测试同步加入 `windows-python-tests` 与 `devtools/README.md`。
- [ ] 测试环境隔离：独立 headless Chrome profile、独立 Port、mock 服务、暂存档；不连正式 7860/8188、不用真实 Key、不占 GPU（除非显式取得同意）。
- [ ] 测试断言针对行为与契约，不为了数量堆无价值测试；失败时能给出可读的 diffs/原因。
- [ ] 历史报告不修改；新报告的 HEAD、Git 状态、测试数字标注为「当时快照」。

### 5.5 文件、配置与 CI

- [ ] 改档名、环境变量 → `docs/agent-quickstart.md` 同步（`doctor.py --no-network` 会挡）。
- [ ] 改模块清单、载入顺序、路由、全域 API、localStorage key → `AGENTS.md` §2/§4/§5/§8 同步；改测试方式 → `devtools/README.md` 同步；改验证步骤 → `.github/PULL_REQUEST_TEMPLATE.md` 同步。
- [ ] `python devtools/doctor.py --no-network` 通过。
- [ ] CI 两个 job（ubuntu Node / windows Python）清单与实际可执行测试无漂移。
- [ ] 文件中不含开发者专属绝对路径或私人工具细节；路径使用占位符或通用写法。

### 5.6 AI Coding Agent 产出的专项检查

本项目大量由 AI Agent 协助开发，以下为**额外必检项**（对应 `AGENTS.md` §0、§12、§13 与 `agent-quickstart.md` §8.4）：

- [ ] 改动前先读过现行程序码，未依据历史报告的旧数字/旧 HEAD 或记忆推断现状。
- [ ] 执行了 `python devtools/doctor.py` 与对应范围的真实测试，交付说明中如实回报结果，未虚报「已验证」。
- [ ] 未执行未授权的 `git add/commit/push/reset/checkout/clean`，未启停正式服务，未安装套件。
- [ ] 未把 `norm()`、`esc()`、提示词/LoRA/分类套用/分级排序等逻辑另写一份平行实现。
- [ ] 变更聚焦既有档案与函式，无大规模重写或顺手格式化无关档案。
- [ ] 若agent 修改了规范文件，已说明与现行程序码的差异并保持一致。

---

## 6. 高风险变更的加强审查

命中下列任一情形，除第 5 节清单外，还需**第二视角审查**（另一位开发者或独立的 AI 审查 pass）与对应回归集：

| 高风险场景 | 必做回归（择相关者全跑） |
|---|---|
| 改 `index.html` `<script>` 顺序，或搬移/改名 `app.js` 的 `*_START/*_END` 区块 | `prompt_integration_contract_test.mjs`、`smart_swap_ui_test.mjs`、`history_live_refresh_test.mjs`、`history_search_ui_test.mjs`、`history_reuse_test.mjs`、`tag_taxonomy_test.mjs`；检查所有引用切片名称的测试 |
| 改 `ui.*` / `sel` 资料格式或迁移逻辑 | `lora_migration_test.mjs`、`tags_selection_api_test.mjs`、`history_prompt_sel_compat_test.py`、`smart_swap_ui_test.mjs`、`lora_author_persistence_test.mjs` |
| 改 `server.py` 路由、代理、WS、同源守衛或删图 | `history_api_test.py`、`lora_api_test.py`、`lora_recycle_bin_test.py`、`static_serving_test.py`、`test_output_dir_config.py`、`lora_explorer_api_test.py` |
| 改 Civitai / API Key 相关逻辑 | `lora_personal_key_test.py`、`lora_personal_key_ui_test.mjs`、`lora_download_test.py`、`lora_explorer_core_test.mjs`、`lora_download_ui_test.mjs` |
| 改 `prompt_core.js` / `PromptComposer` / `TagSemantics` / `LoraCore` | `prompt_core_test.mjs`、`prompt_integration_contract_test.mjs`、`tag_semantics_test.mjs`、`lora_core_test.mjs`、`lora_trigger_position_test.mjs`、`conflict_detect_test.mjs`、`history_detail_core_test.mjs` |
| 改 CI、doctor.py 或三份核心规范文件 | `python devtools/doctor.py --no-network`、`python devtools/review_gate.py`；逐项比对 `ci.yml` 与实际测试清单 |

> 若回归集涉及真实 GPU 生图或本机 WD14 Worker，须先取得使用者同意；优先用 mock 与隔离环境完成等价验证。

---

## 7. 审查意见写法与记录模板

### 7.1 意见格式

```text
[级别] 文件路径:行号 — 问题与证据 — 建议改法 — 理由/影响
```

- **好例子**：`[S0] server.py:2190 — _lora_recycle() 的成功回传包含 bridge 给出的绝对本机路径，而该回传会经 /comfy 代理暴露给浏览器，违反 AGENTS.md §5.1 — 仅在后端使用绝对路径，回传只带 name 与相对显示名 — 避免泄漏开发者路径。`
- **坏例子**：`这里不太安全，建议改一下。`（无级别、无证据、无可执行建议）

每条意见只讲一个议题；先说风险再说改法；不确定时标 `[问题]` 并要求作者澄清，而不是直接判 S1。

### 7.2 审查结论模板

```markdown
## 审查结论：通过 / 需修改 / 阻挡

- 变更范围：<档案清单与行数>
- 高风险触发：<无 / 列出第 6 节场景>
- 自动化门禁：<review_gate.py 结果；CI job 结果；额外回归>
- 缺陷统计：S0 x · S1 x · S2 x · S3 x · P x
- 关键发现：<逐条按第 7.1 节格式列出>
- 契约/文件同步：<已同步 / 待同步项目>
- 结论与下一步：<合并条件、需复审查项、后续 issue>
```

---

## 8. 度量与校准（轻量，不增加流程负担）

只收集五项，用于发现系统性短板而非考核个人：

1. **审查覆盖率**：进入 `main` 的改动中执行过审查清单的比例（目标 100%，紧急修复事后补审）。
2. **S0/S1 拦截数**：在合并前被挡下的严重问题数量与类别分布。
3. **首次通过率**：第一次提交即无 S0/S1 的比例（反映作者自审与门禁是否有效）。
4. **返工轮次**：单个变更的平均审查轮次（过高通常表示需求或契约说明不清）。
5. **CI / 测试登记漂移数**：`review_gate.py` 查出的未登记测试或过期清单数量（目标 0）。

每月一次 30 分钟校准：把重复出现 ≥2 次的 S1/S2 问题，要么写进第 5 节清单的显式条目，要么转成 `devtools/review_gate.py` 的自动检查，让标准持续变轻而不是越堆越长。
