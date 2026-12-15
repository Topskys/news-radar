import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fetchAllSources } from './lib/fetch.mjs';
import { processFeeds } from './lib/process.mjs';
import { readState, writeState } from './lib/state.mjs';
import { notifyAll } from './lib/notify.mjs';

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, 'config/sources.json');
const DATA_DIR = path.join(ROOT, 'public/data');
const DOCS_DIR = path.join(ROOT, 'content/docs');

async function readConfig() {
  const raw = await readFile(CONFIG_PATH, 'utf8');
  return JSON.parse(raw);
}

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ');
}

function renderSourcesDoc(config, now) {
  const rows = config.sources
    .filter((source) => source.enabled !== false)
    .map(
      (source) =>
        `| ${escapeCell(source.name)} | ${source.lang === 'zh' ? '中文' : '英文'} | ${escapeCell(source.category || '未分类')} | [RSS](${source.url}) |`,
    )
    .join('\n');

  return `---
title: 订阅源
description: 当前订阅的 AI 资讯源清单
---

平台定时抓取以下资讯源，并经过 AI 关键词过滤与去重后展示。清单由 \`config/sources.json\` 自动生成。

> 最近同步：${now}

| 名称 | 语言 | 分类 | 地址 |
| --- | --- | --- | --- |
${rows}

如需增删订阅源，编辑 \`config/sources.json\` 后将变更推送到仓库即可。
`;
}

async function main() {
  const startedAt = new Date();
  console.log(`[aggregate] 开始 ${startedAt.toISOString()}`);

  let config;
  try {
    config = await readConfig();
  } catch (error) {
    console.error('[aggregate] 无法读取配置:', error);
    process.exitCode = 1;
    return;
  }

  const sources = (config.sources || []).filter((source) => source.enabled !== false);
  console.log(`[aggregate] 启用 ${sources.length} 个资讯源`);

  const results = await fetchAllSources(sources, {
    concurrency: config.concurrency || 5,
    limit: config.perSourceLimit || 30,
  });

  const { items, stats } = processFeeds(results, config);
  const state = await readState();
  const newItems = state.firstRun ? [] : items.filter((item) => !state.seen.has(item.id));
  const toPush = newItems.slice(0, config.pushLimit || 10);

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(
    path.join(DATA_DIR, 'news.json'),
    `${JSON.stringify({ updatedAt: startedAt.toISOString(), items }, null, 2)}\n`,
  );

  const domains = [
    ...new Set(
      sources
        .map((source) => {
          try {
            return new URL(source.url).hostname.replace(/^www\./, '');
          } catch {
            return '';
          }
        })
        .filter(Boolean),
    ),
  ];

  const meta = {
    lastRunAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    domains,
    stats: {
      sources: sources.length,
      ok: results.filter((result) => !result.error).length,
      failed: results.filter((result) => result.error).length,
      ...stats,
      new: newItems.length,
      pushed: toPush.length,
      firstRun: state.firstRun,
    },
    sources: results.map((result) => ({
      id: result.source.id,
      name: result.source.name,
      lang: result.source.lang,
      status: result.error ? 'error' : 'ok',
      count: result.items.length,
      ...(result.error ? { error: result.error } : {}),
    })),
  };
  await writeFile(path.join(DATA_DIR, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);

  await mkdir(DOCS_DIR, { recursive: true });
  await writeFile(
    path.join(DOCS_DIR, 'sources.mdx'),
    renderSourcesDoc(config, startedAt.toISOString()),
  );

  const allIds = new Set([...state.seen, ...items.map((item) => item.id)]);
  const savedCount = await writeState(allIds, startedAt.toISOString());

  const notifications = state.firstRun
    ? [{ channel: 'all', status: 'skipped (first run)' }]
    : await notifyAll(toPush, process.env, config.pushLimit || 10);

  console.log('[aggregate] 摘要:', JSON.stringify({ ...meta.stats, savedCount }));
  console.log('[aggregate] 推送:', JSON.stringify(notifications));
  console.log('[aggregate] 完成');
}

// RSS 源可能留下未关闭的 socket，显式退出避免 CI 任务挂起。
main()
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((error) => {
    console.error('[aggregate] 失败:', error);
    process.exit(1);
  });
