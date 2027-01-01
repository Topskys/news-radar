# News Radar

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Node.js](https://img.shields.io/badge/Node.js-24-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-automated-2088FF?logo=githubactions&logoColor=white)](https://github.com/features/actions)

> 零服务器、零数据库的 AI 资讯聚合与日报平台

News Radar 每天定时抓取中英文 AI 资讯源，经过清洗、过滤、去重与内容增强后，生成静态资讯站并通过 Telegram 与邮件日报 **News Radar Daily** 推送每日精选，同时根据 GitHub Trending Daily 自动生成 GitHub 仓库排行榜。站点由 GitHub Pages 托管，抓取、构建、部署与状态回写全部由 GitHub Actions 完成，无需维护服务器或数据库。

在线站点：<https://topskys.github.io/news-radar/>

## 功能特性

- **多源聚合**：在 `config/sources.json` 中集中管理 120+ 个中英文资讯源，支持 RSS / Atom、Bilibili 热搜、抖音 AI 技术热门视频等类型，可按语言、分类与启用状态配置。
- **内容处理**：清洗 HTML 与追踪参数、中英文关键词过滤、URL 规范化去重、按发布时间排序；支持单源限流、单源关键词覆盖与备用订阅地址。抖音 AI 技术视频最多保留 10 条并置顶。
- **内容增强**：抓取原文 AI 摘要与封面图，按文章 `id` 缓存并定期清理；生成「今日摘要 / 本周热词」，配置 Tavily 时由模型生成，失败或未配置时自动回退为规则摘要。
- **GitHub 仓库排行榜**：聚合流程根据 GitHub Trending Daily 自动生成 `/docs/github-ranking` 页面，展示热榜仓库、语言、Stars、Forks 与 AI 生成的中文简介；仓库元数据来自 GitHub API 并缓存，AI 简介复用免费模型，失败时回退为仓库原始描述。
- **站点体验**：首页提供今日摘要、本周热词、今日头条、精选推荐与全部资讯流；支持按语言、分类、来源筛选及关键词搜索；`Ctrl+K` 集成站内搜索与 Tavily AI 问答；收藏与阅读历史保存在浏览器本地；另提供 `/timeline` 资讯时间线与 `/stats` 数据统计页。
- **消息推送**：新增资讯先进入待推送队列（最多 100 条），每天北京时间 10:00 汇总发送至 Telegram 与邮箱，渠道之间相互独立；22:00 轮只抓取聚合与积累队列。
- **News Radar Daily**：邮件日报固定每天北京时间 10:00 推送。从待推送队列中用动态选择的 OpenRouter / NVIDIA 免费模型挑选最重要的最多 `pushLimit` 条，生成中文导语、每篇中文摘要与推荐理由，并按文章 `id` 缓存摘要；支持深色标题链接、原生有序列表、纯文本版本、SMTP 超时重试与测试邮件模式。
- **工程化**：Next.js 16 静态导出 + Fumadocs 16 文档站；ESLint、Prettier、TypeScript 类型检查、Husky、Commitlint 与自动生成的 CHANGELOG；GitHub Actions 每天两次聚合、构建并部署。

## 工作流程

[![News Radar 架构：GitHub Actions 驱动资讯抓取、过滤、内容增强、队列推送与静态站点部署](./docs/assets/architecture.svg)](./docs/assets/architecture.svg)

1. **抓取**：并发拉取所有启用源，单源失败不影响整体任务，超时与错误记录在 `meta.json`。
2. **清洗与筛选**：过滤非 AI 内容与无效条目，规范化 URL 后去重，按发布时间排序并按配置截断。
3. **内容增强**：抓取原文 AI 摘要与封面；结合过去 24 小时首次收录资讯和近 7 天话题生成今日摘要与本周热词；根据 GitHub Trending Daily 生成 GitHub 仓库排行榜及其中文简介。
4. **状态与推送**：对比 `data/seen.json` 计算新增条目并进入待推送队列；每天北京时间 10:00 汇总一次，用免费模型从队列中精选最多 `pushLimit` 条生成中文导语、摘要与推荐理由后发送。
5. **构建与部署**：导出静态站点到 `out/` 并部署至 GitHub Pages，同时提交状态、缓存与生成数据，供下一轮运行使用。

## 技术栈

Next.js 16、React 19、TypeScript 6、Tailwind CSS、Fumadocs 16、MDX、Tavily Search API、OpenRouter / NVIDIA 免费模型

## 快速开始

环境要求：

- Node.js 24+
- pnpm 12+

```bash
pnpm install
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
pnpm aggregate               # 执行一次抓取，生成 public/data 并写入状态与缓存
pnpm dev                     # 启动开发服务器 http://localhost:3000
```

`pnpm aggregate` 会访问外部资讯源，并在已配置推送渠道且处于北京时间 10:00 推送窗口时真实发送消息。仅本地浏览时可先不配置 `.env.local` 中的推送变量。

### 常用命令

| 命令                | 说明                                                          |
| ------------------- | ------------------------------------------------------------- |
| `pnpm dev`          | 启动本地开发服务器                                            |
| `pnpm aggregate`    | 执行一次资讯抓取、摘要生成、数据写入与推送判断                |
| `pnpm build`        | 构建静态站点到 `out/`                                         |
| `pnpm start`        | 使用 `serve` 本地预览 `out/`                                  |
| `pnpm lint`         | ESLint 检查（Next.js Core Web Vitals 规则）                   |
| `pnpm lint:fix`     | ESLint 自动修复                                               |
| `pnpm format`       | Prettier 格式化                                               |
| `pnpm format:check` | Prettier 格式校验                                             |
| `pnpm types:check`  | Next.js 类型生成与 TypeScript 类型检查                        |
| `pnpm check`        | 执行 `lint`、`format:check` 与 `types:check`，CI 使用同一入口 |
| `pnpm changelog`    | 根据提交历史重新生成并格式化 `CHANGELOG.md`                   |

## 配置说明

### 环境变量

所有配置均为可选，未配置的推送渠道会被自动跳过。完整说明见 [推送配置](./content/docs/notify.mdx)。

| 变量                         | 用途                                                             |
| ---------------------------- | ---------------------------------------------------------------- |
| `TELEGRAM_BOT_TOKEN`         | Telegram Bot Token                                               |
| `TELEGRAM_CHAT_ID`           | Telegram 目标聊天或频道 ID                                       |
| `SMTP_HOST`                  | SMTP 服务器地址                                                  |
| `SMTP_PORT`                  | SMTP 端口，默认 `587`；`465` 使用 SSL                            |
| `SMTP_USER`                  | 邮箱账号                                                         |
| `SMTP_PASS`                  | 邮箱密码或应用专用密码                                           |
| `MAIL_FROM`                  | 发件人地址，留空时等于 `SMTP_USER`                               |
| `MAIL_TO`                    | 收件人地址，多个地址用逗号分隔                                   |
| `OPENROUTER_API_KEY`         | 邮件 AI 精选/摘要与仓库简介使用的 OpenRouter Key（优先免费模型） |
| `NVIDIA_API_KEY`             | OpenRouter 不可用时的 NVIDIA 备用 Key                            |
| `GITHUB_TOKEN`               | 可选，本地拉取 GitHub 仓库元数据时使用；Actions 自动注入         |
| `TAVILY_API_KEY`             | 聚合阶段生成今日摘要与本周热词使用（服务端）                     |
| `NEXT_PUBLIC_TAVILY_API_KEY` | 浏览器端 AI 搜索使用。**该变量会进入前端产物，对访客公开**       |
| `NEXT_PUBLIC_BASE_PATH`      | 站点路径前缀，例如 `/news-radar`；本地留空，CI 构建时自动注入    |
| `TEST_EMAIL`                 | 设为 `true` 时仅发送测试邮件，不修改待推送队列与 `lastPushAt`    |
| `FORCE_PUSH`                 | 设为 `true` 时忽略 10 点窗口立即执行正常推送（不用于测试邮件）   |

> 请勿提交 `.env.local` 或任何密钥。Tavily 未配置 API Key 时，AI 搜索会使用无密钥额度（按请求 IP 限流）。

### 资讯源配置

编辑 `config/sources.json` 增删资讯源，无需修改代码：

```json
{
  "id": "my-source",
  "name": "我的资讯源",
  "url": "https://example.com/feed.xml",
  "lang": "zh",
  "category": "技术前沿",
  "enabled": true,
  "type": "rss",
  "keywords": ["AI", "大模型"],
  "fallbackUrls": ["https://example.com/feed-backup.xml"]
}
```

| 字段                    | 说明                                                     |
| ----------------------- | -------------------------------------------------------- |
| `id`                    | 唯一标识，用于状态记录与筛选                             |
| `name`                  | 展示名称                                                 |
| `url`                   | RSS / Atom 或 JSON 接口地址                              |
| `lang`                  | 语言，仅支持 `zh` 或 `en`                                |
| `category`              | 分类，如厂商动态、技术前沿、开源社区、行业资讯、产品应用 |
| `enabled`               | 设为 `false` 可临时停用该源                              |
| `type`                  | 可选，默认 `rss`；支持 `bilibili-hot`、`douyin-hot`      |
| `keywords`              | 可选，配置后覆盖全局关键词过滤规则                       |
| `fallbackUrls`          | 可选，主地址失败时依次尝试的备用地址                     |
| `timezoneOffsetMinutes` | 可选，用于纠正源发布时间所在时区，避免时间线条目跨天     |

全局配置项：`keywords`（全局关键词）、`maxItems`（单次最多保留条目数，默认 1000）、`perSourceLimit`（单源抓取上限，默认 60）、`pushLimit`（单次推送条数，默认 10）、`pushHour`（Asia/Shanghai 推送小时，默认 10）、`concurrency`（抓取并发，默认 5）、`summaryConcurrency`（摘要并发，默认 8）。

### 推送与邮件

- 新增条目进入待推送队列（最多 100 条），按发布时间倒序排列；首次运行只初始化状态，不推送历史内容。
- Actions 每天北京时间 10:00 与 22:00 执行两次；邮件日报固定在 10:00 轮推送，22:00 轮只抓取聚合、更新站点并积累待推送队列。
- 推送时从队列中用动态选择的免费模型挑选最重要的最多 `pushLimit` 条，生成中文导语、每篇中文摘要与推荐理由；模型不可用或失败时按规则回退为原文摘要。Telegram 与邮件独立执行，未配置凭证的渠道跳过。
- 邮件主题为 `News Radar Daily · YYYY/MM/DD`，HTML 与纯文本双版本；标题使用深色链接、正文使用原生 `<ol>`，头部展示 logo、`News Radar Daily` 与指向 GitHub 仓库排行榜的 `Document` 链接（不显示日期）。文章摘要按 `id` 缓存在 `data/email-summary-cache.json`，默认保留 30 天。
- 邮件发送带连接/握手超时与 SMTP 临时错误重试（最多 3 次尝试），认证失败等 `5xx` 错误不会重试；若所有渠道均未发送成功，会保留待推送队列与 `lastPushAt`，下一次运行重试。
- 需要立即验证邮件时，可手动触发测试邮件：

```bash
gh workflow run "Aggregate AI News" --ref main -f test_email=true
```

测试模式会向 `MAIL_TO` 发送待推送队列经 AI 精选后的最多 10 条资讯，但**不会修改**待推送队列与 `lastPushAt`。如需在 10 点窗口之外立即执行一次正常推送，可使用 `-f force_push=true`。

## 部署到 GitHub Pages

1. 将代码推送到 GitHub 仓库的 `main` 分支。
2. 在仓库 **Settings → Pages → Build and deployment** 中，将 **Source** 设为 **GitHub Actions**。
3. 在 **Settings → Secrets and variables → Actions** 中添加所需 Secret（见[环境变量](#环境变量)）。
4. 在 **Actions** 页面手动运行一次 `Aggregate AI News`，完成后访问 `https://<用户名>.github.io/<仓库名>/`。

工作流 `Aggregate AI News` 的执行顺序为：

```text
checkout → pnpm run check → pnpm run aggregate → pnpm run build
→ upload Pages artifact → commit generated state → deploy to GitHub Pages
```

- 默认每天北京时间 10:00 与 22:00（UTC 02:00 / 14:00）运行，也支持在 Actions 页面或通过 `gh workflow run` 手动触发（`test_email` 测试邮件、`force_push` 强制正常推送）。
- 站点默认部署在项目路径下，workflow 会自动将 `NEXT_PUBLIC_BASE_PATH` 设为 `/${{ github.event.repository.name }}`。如果使用自定义域名，请将该环境变量改为空字符串后重新构建。
- 聚合产生的状态与数据会由 workflow 自动提交回仓库（带 `[skip ci]`），包括 `data/seen.json`、`data/image-cache.json`、`data/summary-cache.json`、`data/email-summary-cache.json`、`data/github-rank-cache.json`、`public/data/*`、`content/docs/sources.mdx` 与 `content/docs/github-ranking.mdx`。

## 数据与缓存

| 文件                            | 说明                                                   |
| ------------------------------- | ------------------------------------------------------ |
| `public/data/news.json`         | 当前聚合后的资讯列表                                   |
| `public/data/digest.json`       | 今日摘要与本周热词                                     |
| `public/data/meta.json`         | 最近运行时间、统计信息、资讯源状态与摘要元数据         |
| `data/seen.json`                | 已读集合、首次收录时间、待推送队列与 `lastPushAt`      |
| `data/summary-cache.json`       | 原文 AI 摘要缓存，按文章 `id` 存储，默认保留 30 天     |
| `data/image-cache.json`         | 封面图缓存，按文章 `id` 存储，默认保留 30 天           |
| `data/email-summary-cache.json` | 邮件日报中文摘要缓存，按文章 `id` 存储，默认保留 30 天 |
| `data/github-rank-cache.json`   | GitHub 仓库元数据与 AI 简介缓存，供仓库排行榜复用      |

## 项目结构

```text
.
├── app/                     # Next.js 路由：首页、/timeline、/stats、/docs、API 与 OG 资源
├── components/              # 资讯卡片、摘要、筛选搜索、时间线、统计、历史等 UI 组件
├── lib/                     # 前端数据、筛选、Tavily 搜索、本地存储与时间线工具
├── scripts/
│   ├── aggregate.mjs        # 聚合入口：抓取 → 处理 → 摘要/封面 → 排行榜 → 推送 → 写状态
│   └── lib/                 # fetch / process / summary / cover / digest / github-rank / notify / state
├── config/sources.json      # 资讯源与全局聚合配置
├── content/docs/            # Fumadocs 文档内容（sources.mdx、github-ranking.mdx 自动生成）
├── docs/                    # SPEC / SDD / PLAN / UI 优化等设计文档与架构图
├── data/                    # 运行状态与摘要/封面/邮件/排行榜缓存
├── public/data/             # 构建读取的静态数据 JSON
├── .github/workflows/       # 每天两次的聚合、构建与 GitHub Pages 部署
├── .env.example             # 环境变量示例
├── CHANGELOG.md             # conventional-changelog 生成的更新日志
└── AGENTS.md                # 仓库与 Fumadocs 协作约定
```

## 开发规范

- **提交前检查**：运行 `pnpm run check`，确保 ESLint、Prettier 与 TypeScript 检查通过；CI 使用同一命令。
- **提交信息**：遵循 Conventional Commits，并通过 commitlint 校验：

  ```text
  <type>(<scope>): <subject>
  ```

  常用类型：`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`。例如：

  ```text
  feat(aggregate): 支持备用 RSS 地址自动切换
  fix(notify): 修复邮件标题链接颜色
  docs(readme): 重写项目说明
  ```

- **Git Hooks**：Husky 在 `commit-msg` 阶段校验提交信息；`pre-commit` 阶段由 lint-staged 对暂存文件执行 ESLint 与 Prettier。完整的类型检查由 `pnpm run check` 和 CI 执行。
- **更新日志**：`CHANGELOG.md` 由 `pnpm changelog` 按提交历史生成。发布版本时先更新 `package.json` 的 `version` 并提交，再生成更新日志、提交 `CHANGELOG.md` 并打上 `vX.Y.Z` 标签。
- **TypeScript 版本**：项目固定在 TypeScript 6.0.x，以兼容当前 `typescript-eslint`，请勿随意升级到 TS 7。

## 文档

| 文档                                                   | 说明                                                 |
| ------------------------------------------------------ | ---------------------------------------------------- |
| [需求规格（SPEC）](./docs/SPEC.md)                     | 项目背景、功能需求、验收标准                         |
| [软件设计说明（SDD）](./docs/SDD.md)                   | 架构、数据流与模块设计                               |
| [实施计划（PLAN）](./docs/PLAN.md)                     | SDLC 阶段与任务清单                                  |
| [UI 优化计划](./docs/UI-OPTIMIZATION.md)               | 首页与交互优化方向                                   |
| [站点使用指南](./content/docs/index.mdx)               | 功能入口与工作流程概览                               |
| [推送配置](./content/docs/notify.mdx)                  | Telegram、SMTP、邮件 AI 精选与测试邮件说明           |
| [订阅源清单](./content/docs/sources.mdx)               | 当前启用的资讯源列表（自动生成）                     |
| [GitHub 仓库排行榜](./content/docs/github-ranking.mdx) | GitHub Trending Daily 热榜与 AI 中文简介（自动生成） |
