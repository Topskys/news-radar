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

async function fetchJson(url) {
  const response = await withHardTimeout(
    fetch(url, {
      headers: {
        'User-Agent': 'news-radar/1.0 (+AI news aggregator)',
        Accept: 'application/json, text/plain, */*',
      },
    }),
    20000,
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const HOT_SEARCH_LIMIT = 50;

/** 将热榜关键词转换为统一的抓取条目，保留前 50 位供 AI 关键词过滤。 */
function hotSearchItems(list, build) {
  const fetchedAt = new Date().toISOString();
  return list
    .slice(0, HOT_SEARCH_LIMIT)
    .map((entry, index) => build(entry, index, fetchedAt))
    .filter((item) => item.title);
}

function cleanKeyword(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 非 RSS 的 JSON 热搜订阅源适配器，返回与 RSS 条目相同的字段。 */
const CUSTOM_FETCHERS = {
  async 'bilibili-hot'(source) {
    const data = await fetchJson(source.url);
    if (data?.code !== 0) throw new Error(data?.message || 'Bilibili API error');
    const list = data?.data?.trending?.list;
    if (!Array.isArray(list)) throw new Error('Bilibili trending list missing');
    return hotSearchItems(list, (entry, index, fetchedAt) => {
      const keyword = cleanKeyword(entry.show_name || entry.keyword);
      return {
        title: keyword,
        link: `https://search.bilibili.com/all?keyword=${encodeURIComponent(keyword)}`,
        summary: `Bilibili 热搜第 ${index + 1} 位${entry.heat_score ? ` · 热度 ${entry.heat_score}` : ''}`,
        publishedAt: fetchedAt,
      };
    });
  },

  async 'douyin-hot'(source) {
    const data = await fetchJson(source.url);
    const list = data?.word_list;
    if (!Array.isArray(list)) throw new Error('Douyin hot list missing');
    return hotSearchItems(list, (entry, index, fetchedAt) => {
      const keyword = cleanKeyword(entry.word);
      return {
        title: keyword,
        link: `https://www.douyin.com/search/${encodeURIComponent(keyword)}`,
        summary: `抖音热搜第 ${index + 1} 位${entry.hot_value ? ` · 热度 ${entry.hot_value}` : ''}`,
        publishedAt: fetchedAt,
      };
    });
  },
};

async function fetchRssSource(source, limit) {
  const urls = [
    source.url,
    ...(Array.isArray(source.fallbackUrls) ? source.fallbackUrls : []),
  ].filter(Boolean);
  let lastError;
  for (const url of urls) {
    try {
      const feed = await withHardTimeout(parser.parseURL(url), 20000);
      return (feed.items || []).slice(0, limit).map((item) => ({
        title: item.title || '',
        link: item.link || item.guid || '',
        summary: item.contentSnippet || item.summary || item.content || '',
        publishedAt: item.isoDate || item.pubDate || null,
      }));
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('No feed URL configured');
}

/**
 * 抓取并解析单个订阅源（默认 RSS/Atom，也支持内置 JSON 热搜适配器）。
 * 任何失败都被转换为 error 字段，保证不会中断整体聚合。
 */
export async function fetchSource(source, limit = 30) {
  try {
    const customFetcher = CUSTOM_FETCHERS[source.type];
    const items = customFetcher
      ? await customFetcher(source, limit)
      : await fetchRssSource(source, limit);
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
