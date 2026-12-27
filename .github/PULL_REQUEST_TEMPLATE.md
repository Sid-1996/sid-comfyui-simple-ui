## 变更说明

<!-- 改了什么 / 为什么 / 怎么验（请附实际执行过的命令与真实结果；未跑的项目也请说明原因） -->

## 变更类型

- [ ] 修正 bug
- [ ] 新功能
- [ ] 重构 / 样式
- [ ] 测试 / devtools
- [ ] 文件 / CI

## 红线与契约核对（必勾；不适用请标 N/A）

- [ ] 未改变 `sel` / `combos` / `adult` / `showEn` 与所有 `ui.*` 资料契约（或已附迁移与相容性回归）
- [ ] 未触碰安全与隐私红线：凭证、同源守衛、路径边界、删图 SHA-256 比对、使用者资料、正式服务
- [ ] 提示词组装 / LoRA / 分类套用 / 分级排序仍走既有单一入口，未新增平行实现
- [ ] 未引入框架、build step、外部 CDN、外部字型或第三方 Python 套件
- [ ] UI 维持一屏不捲動、hover 不変尺寸、繁体白话文案、inline SVG、18+ 预设隐藏

## 验证

- [ ] `python devtools/doctor.py --no-network`
- [ ] `python devtools/review_gate.py`
- [ ] CI 两个 job 全部通过（JS/Python 语法、Node/Python 测试、文件一致性）
- [ ] 已按变更范围执行相关 `devtools` 测试（列出命令与结果）：
- [ ] UI 改动已在隔离 profile 浏览器验证：Console 0 错误、一屏不捲動、hover 不変尺寸

## 文件与测试同步

- [ ] 改档名 / 环境变量 → `docs/agent-quickstart.md`
- [ ] 改模块清单 / `<script>` 载入顺序 / 路由 / API / localStorage → `AGENTS.md`
- [ ] 改测试方式或新增测试 → `devtools/README.md` 与 `.github/workflows/ci.yml`
- [ ] 命中《[代码审查标准](../docs/code-review-standard.md)》§6 高风险场景，已执行加强审查与第二视角

## 审查结论（审查者填写）

- 缺陷统计：S0 ___ · S1 ___ · S2 ___ · S3 ___ · P ___
- 结论：通过 / 需修改 / 阻挡
- 关键发现与复审项：

<!-- 维护者说明：本 repo 偏个人使用，PR 可能不会合并，但欢迎讨论。审查判据见 docs/code-review-standard.md，流程见 docs/code-review-process.md。 -->
