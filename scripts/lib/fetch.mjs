import Parser from 'rss-parser';

const parser = new Parser({
  timeout: 15000,
  headers: {
    'User-Agent': 'news-radar/1.0 (+AI news aggregator)',
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
  },
});

/** 硬性超时，覆盖 DNS 解析等 rss-parser 自身 timeout 管不到的阶段。 */
function withHardTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * 抓取并解析单个 RSS/Atom 源。
 * 任何失败都被转换为 error 字段，保证不会中断整体聚合。
 */
export async function fetchSource(source, limit = 30) {
  try {
    const feed = await withHardTimeout(parser.parseURL(source.url), 20000);
    const items = (feed.items || []).slice(0, limit).map((item) => ({
      title: item.title || '',
      link: item.link || item.guid || '',
      summary: item.contentSnippet || item.summary || item.content || '',
      publishedAt: item.isoDate || item.pubDate || null,
    }));
    return { source, items, error: null };
  } catch (error) {
    return {
      source,
      items: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 以固定并发数抓取所有源，结果顺序不保证。
 */
export async function fetchAllSources(sources, { concurrency = 5, limit = 30 } = {}) {
  const results = [];
  let cursor = 0;

  async function worker() {
    while (cursor < sources.length) {
      const source = sources[cursor++];
      const result = await fetchSource(source, limit);
      results.push(result);
      const state = result.error ? `ERROR: ${result.error}` : `OK (${result.items.length})`;
      console.log(`  [${result.source.lang}] ${result.source.name}: ${state}`);
    }
  }

  const workers = Array.from(
    { length: Math.min(Math.max(concurrency, 1), sources.length) },
    worker,
  );
  await Promise.all(workers);
  return results;
}
