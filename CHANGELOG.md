## 0.1.0 (2026-12-16)

### 新功能

- 初始化 AI 资讯聚合平台 b4b3eb3
- **notify:** 推送改为每 3 小时汇总发送 5c7ac79
- **search:** 集成 Tavily 风格 AI 搜索 7703061
- **search:** AI 搜索拆为独立页面并精简初始界面 49fc22c
- **search:** AI 搜索改为持久化勾选项并自动触发 09bdcf4
- **search:** Ctrl+K 搜索框集成 Tavily AI 搜索 1e7a6d9
- **ui:** 下拉框改用 shadcn Select 组件 14d7d8a

### 问题修复

- **search:** AI 摘要跟随提问语言生成 336ea4a

### 性能优化

- **hooks:** 将类型检查移出 pre-commit 8053c9e

### 重构调整

- **search:** 移除独立 AI 搜索页面，统一使用 Ctrl+K 搜索框 d7c3d65

### 样式与体验

- 品牌改为 News Radar 并统一导航宽度 e0d746e
- 适配手机与平板并移除结果条数 6e85c25
- 语言切换改为下拉框 b8a8050
- **search:** AI 搜索输入框改用 shadcn Input 胶囊样式并回车提交 fc09b1f
- **search:** AI 搜索组件宽度对齐资讯列表 c885e8b

### 其他变更

- 同步 next dev 生成的 agent 规则 de1a19c
- **changelog:** 接入 conventional-changelog 生成迭代日志 68c2e9b
- **ci:** 资讯聚合改为每 30 分钟运行一次 cc9300a
- **search:** 减少 AI 搜索结果数量到 3 条 8a153bd
