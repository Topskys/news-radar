import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fetchAllSources } from './lib/fetch.mjs';
import { enrichCoverImages } from './lib/cover.mjs';
import { processFeeds } from './lib/process.mjs';
import { enrichArticleSummaries } from './lib/summary.mjs';
import { readState, writeState } from './lib/state.mjs';
import { notifyAll, sendEmail } from './lib/notify.mjs';
import { buildDigest } from './lib/digest.mjs';
import { updateGithubRanking } from './lib/github-ranking.mjs';

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, 'config/sources.json');
const DATA_DIR = path.join(ROOT, 'public/data');
const DOCS_DIR = path.join(ROOT, 'content/docs');
const SHANGHAI_TIME_ZONE = 'Asia/Shanghai';
const SHANGHAI_PARTS_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: SHANGHAI_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hour12: false,
});

function getShanghaiParts(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return { dayKey: '', hour: Number.NaN };
  }
  const parts = SHANGHAI_PARTS_FORMAT.formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return {
    dayKey: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
  };
}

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
        `| ${escapeCell(source.name)} | ${source.lang === 'zh' ? '中文' : '英文'} | ${escapeCell(source.category || '未分类')} | [${source.type && source.type !== 'rss' ? 'JSON' : 'RSS'}](${source.url}) |`,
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
    limit: config.perSourceLimit || 60,
  });

  const { items, stats } = processFeeds(results, config);
  const summaryStats = await enrichArticleSummaries(items, {
    cachePath: path.join(ROOT, 'data/summary-cache.json'),
    concurrency: config.summaryConcurrency || 8,
    skipSourceIds: new Set(
      sources.filter((source) => source.type && source.type !== 'rss').map((source) => source.id),
    ),
  });
  console.log('[aggregate] 原文 AI 摘要:', JSON.stringify(summaryStats));
  const state = await readState();
  const nowMs = startedAt.getTime();
  const newItems = state.firstRun ? [] : items.filter((item) => !state.seen.has(item.id));
  const firstSeen = new Map(state.firstSeen);
  for (const item of items) {
    if (firstSeen.has(item.id)) continue;
    // 本次新抓到的条目录为当前时间；历史已见条目缺失记录时用发布时间回填。
    const publishedAt = Date.parse(item.publishedAt);
    const timestamp = state.seen.has(item.id) ? publishedAt : nowMs;
    firstSeen.set(
      item.id,
      new Date(Number.isFinite(timestamp) && timestamp <= nowMs ? timestamp : nowMs).toISOString(),
    );
  }
  const digestPromise = buildDigest(items, { now: nowMs, firstSeen });
  const coverStats = await enrichCoverImages(items, {
    cachePath: path.join(ROOT, 'data/image-cache.json'),
    concurrency: 8,
    skipSourceIds: new Set(
      sources.filter((source) => source.type && source.type !== 'rss').map((source) => source.id),
    ),
  });
  console.log('[aggregate] 封面:', JSON.stringify(coverStats));
  const digest = await digestPromise;
  console.log(
    '[aggregate] 摘要来源:',
    JSON.stringify({ source: digest.source, model: digest.model, total: digest.total }),
  );

  // 汇总推送：新增条目先进入待推送队列，每天固定推送小时（北京时间）由 AI 精选后发送
  const configuredPushHour = Number(config.pushHour);
  const pushHour =
    Number.isInteger(configuredPushHour) && configuredPushHour >= 0 && configuredPushHour <= 23
      ? configuredPushHour
      : 10;
  const pushLimit = Number(config.pushLimit) || 10;
  const testEmailOnly = process.env.TEST_EMAIL === 'true';
  const forcePush = process.env.FORCE_PUSH === 'true';
  const pendingById = new Map();
  for (const item of [...state.pending, ...newItems]) pendingById.set(item.id, item);
  const pending = [...pendingById.values()]
    .sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0))
    .slice(0, 100);

  const nowShanghai = getShanghaiParts(startedAt);
  const lastPushShanghai = getShanghaiParts(state.lastPushAt ? new Date(state.lastPushAt) : null);
  const digestDue =
    !testEmailOnly &&
    !state.firstRun &&
    (forcePush ||
      (nowShanghai.hour === pushHour && lastPushShanghai.dayKey !== nowShanghai.dayKey));

  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(
    path.join(DATA_DIR, 'news.json'),
    `${JSON.stringify({ updatedAt: startedAt.toISOString(), items }, null, 2)}\n`,
  );
  await writeFile(path.join(DATA_DIR, 'digest.json'), `${JSON.stringify(digest, null, 2)}\n`);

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
      pushed: 0,
      pending: pending.length,
      digestDue,
      firstRun: state.firstRun,
    },
    digest: {
      source: digest.source,
      model: digest.model,
      generatedAt: digest.generatedAt,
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

  await mkdir(DOCS_DIR, { recursive: true });
  await writeFile(
    path.join(DOCS_DIR, 'sources.mdx'),
    renderSourcesDoc(config, startedAt.toISOString()),
  );

  const allIds = new Set([...state.seen, ...items.map((item) => item.id)]);

  let pendingAfterPush = pending;
  let lastPushAt = state.lastPushAt;
  let pushedCount = 0;
  let notifications;

  if (testEmailOnly) {
    notifications =
      pending.length > 0
        ? [await sendEmail(pending, process.env, pushLimit)]
        : [{ channel: 'email', status: 'empty' }];
    pendingAfterPush = pending;
    lastPushAt = state.lastPushAt;
  } else if (state.firstRun) {
    notifications = [{ channel: 'all', status: 'skipped (first run)' }];
    pendingAfterPush = [];
    lastPushAt = startedAt.toISOString();
  } else if (digestDue) {
    if (pending.length > 0) {
      notifications = await notifyAll(pending, process.env, pushLimit);
      const deliveredIds = new Set();
      for (const result of notifications) {
        if (result.status !== 'sent' || !Array.isArray(result.selectedIds)) continue;
        for (const id of result.selectedIds) {
          if (typeof id === 'string' && id) deliveredIds.add(id);
        }
      }
      if (deliveredIds.size > 0) {
        pendingAfterPush = pending.filter((item) => !deliveredIds.has(item.id));
        lastPushAt = startedAt.toISOString();
        pushedCount = deliveredIds.size;
      } else {
        pendingAfterPush = pending;
        lastPushAt = state.lastPushAt;
        console.warn('[aggregate] 推送未成功，保留待推送队列与 lastPushAt，下一轮将重试');
      }
    } else {
      notifications = [{ channel: 'all', status: 'empty' }];
      pendingAfterPush = [];
    }
  } else {
    notifications = [{ channel: 'all', status: 'buffered', count: pending.length }];
  }

  meta.stats.pushed = pushedCount;
  meta.stats.pending = pendingAfterPush.length;
  await writeFile(path.join(DATA_DIR, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);

  const savedCount = await writeState(allIds, startedAt.toISOString(), {
    pending: pendingAfterPush,
    lastPushAt,
    firstSeen,
  });

  const trendingResult = results.find((result) => result.source.id === 'github-trending');
  const trendingItems = trendingResult?.items ?? [];
  if (trendingItems.length > 0) {
    try {
      const rankingStats = await updateGithubRanking({
        trendingItems,
        env: process.env,
        now: startedAt,
      });
      console.log('[aggregate] GitHub 仓库排行榜:', JSON.stringify(rankingStats));
    } catch (error) {
      console.warn(
        '[aggregate] GitHub 仓库排行榜更新失败:',
        error instanceof Error ? error.message : String(error),
      );
    }
  } else {
    console.warn('[aggregate] GitHub Trending 无数据，保留现有仓库排行榜页面');
  }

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
