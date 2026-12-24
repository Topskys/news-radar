# News Radar

零服务器、零数据库的 AI 资讯聚合平台。定时抓取中英文 AI 资讯源，过滤去重后生成静态站点部署到 GitHub Pages，并定期把新增内容汇总推送到 Telegram 与邮箱。

## 功能

- **自动订阅**：在 `config/sources.json` 中维护 RSS/Atom 源与 JSON 热搜源（Bilibili、抖音），支持中英混合、按分类与语言组织
- **今日摘要**：首页顶部汇总过去 24 小时内首次收录的多条资讯内容，提取标题与摘要要点串成一段动态综述（纯本地生成，不依赖外部搜索）
- **AI 搜索**：Ctrl+K 搜索框集成 Tavily 风格的 AI 搜索——自然语言提问，返回 AI 摘要与引用来源，并优先检索订阅源
- **智能过滤**：中英双语关键词过滤，URL 规范化去重，按发布时间排序；封面优先取订阅源媒体，缺失时抓取原文解析 `og:image` 或正文配图
- **站内筛选**：搜索框支持按语言、分类与订阅源过滤，订阅源可多选并支持逐项移除
- **收藏**：卡片星标一键收藏，本地持久化，可切换到「仅看收藏」视图
- **阅读历史**：点击文章标题自动记录阅读历史，保存在当前浏览器，可通过首页弹窗查看、移除或清空记录
- **数据统计**：独立页面 `/stats` 展示发布/阅读趋势、分类与语言分布、来源排行、常读来源及聚合运行状态
- **汇总推送**：新增条目先进入待推送队列，默认每天汇总发送一次 Telegram / 邮件（`pushIntervalMinutes: 1440`，可调；单次最多 `pushLimit` 条），首次运行不推送历史。邮件发送前会动态选择 OpenRouter / NVIDIA 当前的免费模型，为每篇文章生成中文摘要，失败时自动回退原始摘要
- **静态站点**：Next.js 16 + Fumadocs 16，静态导出后由 GitHub Pages 托管
- **定时运行**：GitHub Actions cron（默认每小时一次）或手动触发

## 本地开发

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm aggregate  # 抓一次数据，写入 public/data 与 data/seen.json
pnpm run build  # 静态产物输出到 out/
```

复制 `.env.example` 为 `.env.local` 可本地测试推送渠道，该文件不会入库。

## 部署到 GitHub Pages

1. 把代码推送到 GitHub 仓库（当前分支 `main`）。
2. 仓库 **Settings → Pages → Build and deployment** 中，Source 选择 **GitHub Actions**。
3. 在 **Settings → Secrets and variables → Actions → New repository secret** 添加推送所需密钥（见下表）。
4. 在 Actions 页面手动运行一次 `Aggregate AI News`，确认成功后访问 `https://<用户名>.github.io/<仓库名>/`。

> 站点使用项目站点路径，`NEXT_PUBLIC_BASE_PATH` 由 workflow 自动注入为 `/${{ github.event.repository.name }}`。如果使用自定义域名，请把 workflow 中该行改为空字符串并重新构建。

### Secrets

| Secret                       | 必填 | 说明                                        |
| ---------------------------- | ---- | ------------------------------------------- |
| `TELEGRAM_BOT_TOKEN`         | 否   | Telegram Bot Token                          |
| `TELEGRAM_CHAT_ID`           | 否   | 目标聊天/频道 ID                            |
| `SMTP_HOST`                  | 否   | SMTP 服务器                                 |
| `SMTP_PORT`                  | 否   | 端口，默认 587；465 使用 SSL                |
| `SMTP_USER`                  | 否   | 邮箱账号                                    |
| `SMTP_PASS`                  | 否   | 邮箱密码或应用专用密码                      |
| `MAIL_FROM`                  | 否   | 发件人，留空则等于 `SMTP_USER`              |
| `MAIL_TO`                    | 否   | 收件人，多个用逗号分隔                      |
| `OPENROUTER_API_KEY`         | 否   | 邮件文章摘要的 OpenRouter Key（免费模型）   |
| `NVIDIA_API_KEY`             | 否   | OpenRouter 不可用时的 NVIDIA Key（备用）    |
| `NEXT_PUBLIC_TAVILY_API_KEY` | 否   | 浏览器端 AI 搜索使用的 Tavily Key（会公开） |

未配置的渠道会被跳过；配置方法见站点 `/docs/notify`。

## 今日摘要

聚合脚本会在抓取完成后，从过去 24 小时内首次收录的资讯（依据 `data/seen.json` 中的 `firstSeen` 时间，缺少记录时以发布时间回退）中挑选多条代表性内容，清理并提取每条资讯的标题与摘要要点，串成一段中文动态综述写入 `public/data/digest.json`。摘要不输出条数、来源数等统计数字，完全在本地生成，不调用外部搜索，确保内容与本站新增资讯一致。

## AI 搜索

Ctrl+K 搜索框使用 [Tavily Search API](https://tavily.com)：勾选「使用 AI 搜索」后输入问题会自动请求，返回跟随提问语言的 AI 摘要和引用来源（最多 3 条），`topic=news` 且优先匹配 `config/sources.json` 中的订阅源域名。勾选状态会记住，无需每次重选。

- 默认用 **keyless** 模式（无需账号和密钥，但按请求 IP 限流）
- 若额度不足，可设置 `NEXT_PUBLIC_TAVILY_API_KEY`（免费注册每月 1000 credits）。本地写入 `.env.local`，CI 写入同名 GitHub Secret，并在 workflow 的构建步骤注入
- **注意**：`NEXT_PUBLIC_` 变量会进入浏览器 JS 包，任何访客都能看到该 Key。请把它视为公开凭证，设置用量上限；若要保密，需改为服务端代理（静态 Pages 不适用）
- Tavily 不可用时，页面下方的本地筛选仍可正常使用

## 自定义资讯源

编辑 `config/sources.json`：

```json
{
  "id": "my-source",
  "name": "我的资讯源",
  "url": "https://example.com/feed.xml",
  "lang": "zh",
  "category": "技术前沿",
  "enabled": true,
  "keywords": ["AI", "大模型"]
}
```

- `lang` 只能是 `zh` 或 `en`
- `type` 可选，默认按 RSS/Atom 抓取；设为 `bilibili-hot` 或 `douyin-hot` 时使用内置 JSON 热搜适配器
- `fallbackUrls` 可选，主地址失败时按顺序尝试的备用 RSS/Atom 地址
- `keywords` 可选，配置后覆盖全局关键词对该源的过滤规则
- 把 `enabled` 设为 `false` 可临时停用某个源

## 代码质量

```bash
pnpm run lint        # ESLint 检查（Next.js core-web-vitals 规则）
pnpm run lint:fix    # 自动修复
pnpm run format      # Prettier 格式化
pnpm run check       # lint + 格式校验 + 类型检查
```

Husky 在 `pre-commit` 阶段只运行 `lint-staged`（对暂存文件执行 ESLint 与 Prettier），类型检查放到 CI 的 `pnpm run check`，避免每次提交都等 `tsc`。

> 项目使用 TypeScript 6：Next 16 生成的脚手架默认带 TS 7，但 `typescript-eslint` 尚不支持 TS 7，会导致 ESLint 配置加载失败，因此固定为 6.0.x。

## 提交规范

提交信息必须通过 commitlint 校验（Angular / Conventional Commits 规范），并由 Husky 在 `commit-msg` 阶段执行：

```
<type>(<scope>): <subject>
```

例如：

```
feat(aggregator): 添加 RSS 并发抓取
fix(notify): 修复 Telegram 消息未转义问题
docs(readme): 补充部署说明
ci: 添加 GitHub Pages 部署流程
```

允许的类型：`feat` `fix` `docs` `style` `refactor` `perf` `test` `build` `ci` `chore` `revert`。

`pre-commit` 阶段由 lint-staged 对暂存文件执行 ESLint 与 Prettier；类型检查在 CI 的 `pnpm run check` 中执行。

## 更新日志

`CHANGELOG.md` 由 [conventional-changelog](https://github.com/conventional-changelog/conventional-changelog) 根据 Conventional Commits 提交记录自动生成，中文分组标题与类型映射配置在 `changelog.config.mjs`。

```bash
pnpm changelog  # 按 Git 提交历史重新生成并格式化 CHANGELOG.md
```

发布新版本时，先更新 `package.json` 的 `version` 并提交，再执行 `pnpm changelog` 生成对应版本的记录，最后提交 `CHANGELOG.md` 并打上 `vX.Y.Z` 标签。

## 目录结构

```
app/                 首页与 Fumadocs 路由
components/          资讯流组件
config/sources.json  资讯源配置
content/docs/        文档内容（sources.mdx 自动生成）
data/seen.json       已读状态（自动回写）
public/data/         生成的 JSON 数据
scripts/             聚合与推送脚本
changelog.config.mjs CHANGELOG 生成配置
.github/workflows/   定时聚合与 Pages 部署
docs/                SPEC / SDD / PLAN
```

## 设计与规格

- [SPEC.md](./docs/SPEC.md) — 需求规格
- [SDD.md](./docs/SDD.md) — 软件设计说明
- [PLAN.md](./docs/PLAN.md) — SDLC 阶段与任务清单
