# SDD — AI 资讯聚合平台软件设计说明

| 项目     | 内容                                     |
| -------- | ---------------------------------------- |
| 文档类型 | Software Design Document（软件设计说明） |
| 对应规格 | [SPEC.md](./SPEC.md) v0.1                |
| 版本     | v0.1（待评审）                           |
| 状态     | 待人工确认（Gate G1）                    |

---

## 1. 架构总览

```mermaid
flowchart LR
    S1[英文 RSS 源] --> AGG
    S2[中文 RSS 源] --> AGG
    CFG[config/sources.json] --> AGG
    AGG[聚合脚本 aggregate.mjs] -->|去重/过滤| DATA[public/data/*.json]
    AGG -->|生成| DOC[content/docs/sources.mdx]
    AGG -->|读取写入| STATE[data/seen.json]
    AGG --> TG[Telegram Bot API]
    AGG --> MAIL[SMTP 邮件]
    DATA --> BUILD[Next.js 静态构建 output: export]
    DOC --> BUILD
    BUILD --> OUT[out/]
    OUT --> DEPLOY[actions/deploy-pages]
    DEPLOY --> PAGES[GitHub Pages]
    GH[GitHub Actions cron] --> AGG
```

**设计原则**：无运行时服务、无数据库；状态用仓库内 JSON 文件持久化；所有外部 IO（RSS、Telegram、SMTP）都容错降级。

## 2. 模块划分

| 模块     | 位置                              | 职责                                      |
| -------- | --------------------------------- | ----------------------------------------- |
| 配置     | `config/sources.json`             | 订阅源与关键词、全局过滤阈值              |
| 聚合器   | `scripts/aggregate.mjs`           | 编排抓取、解析、过滤、去重、落盘、推送    |
| RSS 解析 | `scripts/lib/fetch.mjs`           | 并发抓取、超时、重试、统一条目结构        |
| 过滤去重 | `scripts/lib/process.mjs`         | AI 关键词过滤、URL 规范化、去重、排序截断 |
| 状态管理 | `scripts/lib/state.mjs`           | 读写 `seen.json`，判定新增条目            |
| 推送     | `scripts/lib/notify.mjs`          | Telegram / 邮件发送，独立开关与降级       |
| Web      | `app/` + `content/docs/`          | 首页资讯流 + Fumadocs 文档区              |
| 部署     | `.github/workflows/aggregate.yml` | 定时、构建、推送、回写状态、部署          |

## 3. 数据模型

```ts
// 单条资讯
interface NewsItem {
  id: string;            // sha1(normalizedUrl)
  title: string;
  link: string;
  summary: string;       // 纯文本，去除 HTML
  sourceId: string;
  sourceName: string;
  lang: 'zh' | 'en';
  category: string;
  publishedAt: string;   // ISO 8601
  keywords: string[];    // 命中的关键词
}

// 数据文件 public/data/news.json
{ "updatedAt": string, "items": NewsItem[] }

// 状态文件 data/seen.json
{ "seen": string[], "lastRunAt": string }

// 运行元数据 public/data/meta.json
{
  "lastRunAt": string,
  "sources": [{ "id", "name", "status": "ok"|"error", "count", "error?" }],
  "stats": { "fetched", "filtered", "new", "pushed" }
}
```

`config/sources.json` 结构：

```json
{
  "keywords": ["AI", "大模型", "LLM", "OpenAI", "Agent", "RAG", "扩散模型"],
  "maxItems": 300,
  "pushLimit": 10,
  "pushIntervalMinutes": 1440,
  "sources": [
    {
      "id": "openai",
      "name": "OpenAI Blog",
      "url": "https://openai.com/news/rss.xml",
      "lang": "en",
      "category": "厂商动态",
      "enabled": true
    }
  ]
}
```

源条目可选字段：`type`（如 `bilibili-hot`、`douyin-hot`，使用内置 JSON 热搜适配器，默认按 RSS/Atom 抓取）、`fallbackUrls`（备用 RSS/Atom 地址列表）、`keywords`（覆盖全局关键词）。

## 4. 关键流程（单次运行时序）

```mermaid
sequenceDiagram
    participant GH as GitHub Actions
    participant AGG as aggregate.mjs
    participant RSS as RSS 源
    participant ST as seen.json
    participant NT as 通知渠道
    participant FS as 文件系统

    GH->>AGG: 启动（cron / 手动）
    AGG->>ST: 读取已读集合（首次为空）
    par 并发抓取
      AGG->>RSS: GET feed（15s 超时）
      RSS-->>AGG: XML
    end
    AGG->>AGG: 解析 → 过滤 → 去重 → 排序
    AGG->>AGG: 计算新增条目
    alt 首次运行
      AGG->>ST: 写入全部 id，不推送
    else 非首次
      AGG->>AGG: 新增加入 pending 队列
      alt 到达推送间隔
        AGG->>NT: 汇总推送最新 N 条
        AGG->>ST: 追加新 id、移除已推送的 pending、记录 lastPushAt
      else 未到间隔
        AGG->>ST: 追加新 id（保留 pending）
      end
    end
    AGG->>FS: 写 news.json / meta.json / sources.mdx
    GH->>GH: next build → out/
    GH->>GH: 回写 seen.json 与数据文件
    GH->>GH: deploy-pages
```

## 5. 目录结构（目标）

```
news-radar/
├─ app/
│  ├─ layout.tsx
│  ├─ page.tsx                 # 首页资讯流（client）
│  ├─ globals.css
│  └─ docs/[[...slug]]/page.tsx
├─ components/
│  └─ news-feed.tsx            # 资讯流卡片 + 筛选 + 搜索
├─ content/docs/               # Fumadocs 内容
│  ├─ index.mdx
│  ├─ sources.mdx              # 聚合脚本生成
│  ├─ notify.mdx
│  └─ meta.json
├─ config/sources.json
├─ data/seen.json
├─ public/data/                # 生成产物
│  ├─ news.json
│  └─ meta.json
├─ scripts/
│  ├─ aggregate.mjs
│  └─ lib/{fetch,process,state,notify}.mjs
├─ .github/workflows/aggregate.yml
├─ source.config.ts            # Fumadocs 配置（依模板）
├─ next.config.mjs             # output: export + basePath
├─ package.json / tsconfig.json
└─ docs/{SPEC,SDD,PLAN}.md
```

## 6. 技术选型与理由

| 选型                                      | 理由                                       |
| ----------------------------------------- | ------------------------------------------ |
| Next.js 16 + Fumadocs 16                  | 用户指定；静态导出支持完善，文档区开箱即用 |
| `rss-parser`                              | 轻量、同时支持 RSS/Atom，容错好            |
| Node 原生 `fetch` + `AbortSignal.timeout` | 免依赖、并发控制简单                       |
| `nodemailer`                              | 邮件生态标准，支持 SMTP                    |
| Telegram Bot HTTP API                     | 无需 SDK，POST `sendMessage` 即可          |
| `actions/deploy-pages`                    | GitHub 官方，权限模型清晰                  |

**取舍说明**：

- 选静态导出而非 SSR：Pages 只托管静态文件；SSR 需要服务器，违背零运维目标。
- 选仓库 JSON 作状态而非 Actions Cache：实现简单、可审计、手动触发也能正确工作；代价是每次运行产生一次状态提交。
- 选“新增汇总推送”而非每次运行立即推送：避免每小时一次的频繁打扰，默认每天汇总一次；代价是状态文件需多存 `pending` 队列与 `lastPushAt`，并依赖 `seen.json` 的准确性，因此首次运行特殊处理。

## 7. 配置与密钥

| 变量                      | 用途               | 必填           |
| ------------------------- | ------------------ | -------------- |
| `TELEGRAM_BOT_TOKEN`      | Telegram Bot Token | 否（跳过 TG）  |
| `TELEGRAM_CHAT_ID`        | 目标聊天/频道 ID   | 否（跳过 TG）  |
| `SMTP_HOST` / `SMTP_PORT` | SMTP 服务器        | 否（跳过邮件） |
| `SMTP_USER` / `SMTP_PASS` | 邮箱账号密码       | 否             |
| `MAIL_FROM` / `MAIL_TO`   | 发件人/收件人      | 否             |
| `NEXT_PUBLIC_BASE_PATH`   | Pages 项目路径前缀 | 构建时设置     |

本地用 `.env.local`，CI 用 GitHub Secrets；`.env.example` 仅列键名。

## 8. GitHub Actions 设计

- 触发：`schedule`（cron `0 * * * *`）+ `workflow_dispatch`。
- 权限：`contents: write`（回写状态）、`pages: write`、`id-token: write`。
- 步骤：checkout → setup pnpm 12 → setup-node 24 + cache → `pnpm install --frozen-lockfile` → `pnpm aggregate` → `pnpm run build` → 上传 artifact → deploy-pages → 提交状态文件。
- `concurrency` 组避免并发运行互相覆盖状态。
- 回写提交使用 `[skip ci]` 防止循环触发（cron 工作流本身不会被 push 触发，但保留保护）。

## 9. 错误处理与边界

- 单源抓取失败：记录 `status: error`，跳过该源，继续其他源。
- XML 解析失败：视为该源失败；不写入半截数据。
- 通知失败：`try/catch` 包裹，记录日志，不影响 `meta.json` 与构建。
- 空新增或未到推送间隔：不发送推送，仍更新 `meta.json` 与 `lastRunAt`，新增留在 `pending` 队列。
- `seen.json` 损坏：回退为空数组并告警（宁可多推一次，不可全盘失败）。

## 10. 安全

- 所有密钥仅通过 Secrets 注入；日志中禁止打印 Token/密码。
- Telegram `sendMessage` 使用 `parse_mode: HTML`，对标题做转义，防止注入。
- 邮件正文用纯文本 + 简单 HTML 模板，用户可控内容一律转义。
- 生成的摘要去除 HTML 标签与脚本，避免站点 XSS。

## 11. 关键设计决策记录

| 决策                                    | 备选                    | 结论与理由                                                                               |
| --------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------- |
| 状态存仓库 JSON                         | Actions Cache / 外部 KV | 简单可审计；仓库小文件可接受                                                             |
| 每日摘要用首页动态筛选，不生成每日 MDX  | 每天生成 MDX 页面       | 避免 Fumadocs 页面树频繁变动，稳定性优先                                                 |
| 源清单放 JSON                           | 硬编码 TS               | 用户无需改代码即可订阅                                                                   |
| 推送汇总新增（默认每 1440 分钟 / 每天） | 每次运行立即推送        | 兼顾时效与避免刷屏，符合“订阅”语义                                                       |
| basePath 由 Actions 注入                | 写死仓库名              | 换仓库/自定义域名时零改代码                                                              |
| pnpm + commitlint + Husky               | npm / 无提交校验        | 依赖安装确定性强；提交信息统一 Angular/Conventional 规范，pre-commit 自动类型检查        |
| ESLint 10 + Prettier + lint-staged      | 仅 tsc / Biome          | 官方 `eslint-config-next` 规则集，Prettier 负责格式化，`eslint-config-prettier` 消除冲突 |
| TypeScript 6.0.x                        | 脚手架默认 TS 7         | `typescript-eslint` 8.x 不支持 TS 7，会导致 ESLint 配置加载失败；TS 6 同时满足 Next 16   |
