# PLAN — SDLC 阶段计划与人机配合闸门

| 项目     | 内容                                              |
| -------- | ------------------------------------------------- |
| 方法论   | SPEC → SDD → TASKS → Implement → Verify → Operate |
| 文档状态 | SPEC/SDD v0.1 已产出，等待确认                    |

---

## 1. 阶段与闸门

| 阶段    | AI（我）产出            | 人工（你）动作                        | 闸门     |
| ------- | ----------------------- | ------------------------------------- | -------- |
| G0 需求 | `docs/SPEC.md`          | 确认/修改需求、频率、推送目标、仓库名 | 需求批准 |
| G1 设计 | `docs/SDD.md`           | 确认架构、状态方案、技术选型          | 设计批准 |
| G2 任务 | `docs/PLAN.md` 任务清单 | 确认优先级与实现顺序                  | 任务批准 |
| G3 实现 | 代码 + 本地验证         | 审阅关键提交、提供 Secrets            | 实现完成 |
| G4 验证 | 自测报告 + 构建产物     | 验收 AC-01~AC-09                      | 验收通过 |
| G5 上线 | 配置说明 + 运维手册     | 推送仓库、开启 Pages、配置 Secrets    | 发布     |

> 规则：未通过上一闸门，不进入下一阶段；若你要求跳过某闸门，我会明确标注风险后执行。

## 2. 任务清单

### T0 基座（依赖 G1）

- [ ] T0.1 初始化 Next.js 16 + Fumadocs 16 项目（`npm create fumadocs-app` 或 CLI `init`），确认 Node 版本兼容
- [ ] T0.2 配置静态导出 `output: 'export'` 与 `basePath`
- [ ] T0.3 安装聚合/推送依赖：`rss-parser`、`nodemailer`、`tsx`（如需）
- [x] T0.4 建立目录骨架与 `.gitignore`、`.env.example`
- [x] T0.5 包管理器切换为 pnpm；配置 commitlint（Angular/Conventional）+ Husky（commit-msg、pre-commit）
- [x] T0.6 配置 ESLint 10（`eslint-config-next/core-web-vitals`）+ Prettier + lint-staged，TypeScript 固定 6.0.x

### T1 聚合内核（依赖 T0）

- [ ] T1.1 `config/sources.json` 与类型定义
- [ ] T1.2 `scripts/lib/fetch.mjs`：并发抓取 + 超时 + 容错
- [ ] T1.3 `scripts/lib/process.mjs`：AI 关键词过滤 + 规范化去重 + 排序截断
- [ ] T1.4 `scripts/lib/state.mjs`：已读状态读写与首次运行判定
- [ ] T1.5 `scripts/aggregate.mjs`：编排 + 生成 `news.json`/`meta.json`/`sources.mdx`

### T2 推送（依赖 T1）

- [ ] T2.1 `scripts/lib/notify.mjs`：Telegram 发送 + HTML 转义
- [ ] T2.2 邮件发送（nodemailer）+ 模板
- [ ] T2.3 渠道开关与失败降级、推送限量

### T3 Web 展示（依赖 T0/T1）

- [ ] T3.1 首页 `app/page.tsx` + `components/news-feed.tsx`
- [ ] T3.2 语言/分类筛选 + 搜索 + basePath 感知的 fetch
- [ ] T3.3 Fumadocs 文档页：`index.mdx`、`sources.mdx`、`notify.mdx`、`meta.json`

### T4 自动化（依赖 T1~T3）

- [ ] T4.1 `.github/workflows/aggregate.yml`：cron + 手动触发 + 权限 + concurrency
- [ ] T4.2 聚合 → 构建 → 部署 Pages → 状态回写
- [ ] T4.3 README 部署与配置说明

### T5 验证（依赖 T4）

- [ ] T5.1 本地跑通 `pnpm aggregate`（含失败源降级）
- [ ] T5.2 连续两次运行验证去重与“仅推新增”
- [ ] T5.3 `pnpm run build` 产出 `out/`，检查 basePath 下资源
- [ ] T5.4 逐条核对 AC-01~AC-09

## 3. 当前状态

- [x] G0 需求澄清（已通过问答确定：TG+邮件 / Next+Fumadocs / 订阅资讯源 / 中英混合）
- [x] SPEC.md 产出
- [x] SDD.md 产出
- [ ] **G0/G1 人工确认 ← 当前闸门**
- [ ] T0~T5 实现
