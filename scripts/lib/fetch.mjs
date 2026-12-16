import Parser from 'rss-parser';

const parser = new Parser({
  timeout: 15000,
  customFields: {
    item: [
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
      ['media:group', 'mediaGroup', { keepArray: true }],
      ['itunes:image', 'itunesImage'],
    ],
  },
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

const IMAGE_EXT = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i;
const TRACKING_IMAGE =
  /(?:feedburner|feedproxy|doubleclick|googlesyndication|scorecardresearch|pixel\.wp|stats\.wordpress|quantserve)/i;

function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&amp;|&#0*38;|&#x0*26;/gi, '&')
    .replace(/&quot;|&#0*34;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

function readHtmlAttr(tag, name) {
  const match = tag.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'),
  );
  if (!match) return '';
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

function resolveImageUrl(raw, base) {
  const value = decodeHtmlEntities(raw);
  if (!value || /^data:/i.test(value)) return '';
  const absolute = value.startsWith('//') ? `https:${value}` : value;
  try {
    const url = new URL(absolute, base || undefined);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

function isImageUrl(url, trusted = false) {
  if (!url || TRACKING_IMAGE.test(url)) return false;
  if (trusted) return true;
  try {
    return IMAGE_EXT.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function collectMediaUrls(value, out) {
  if (Array.isArray(value)) {
    for (const entry of value) collectMediaUrls(entry, out);
    return;
  }
  if (!value || typeof value !== 'object') return;

  const attrs = value.$ && typeof value.$ === 'object' ? value.$ : value;
  const rawUrl = typeof attrs.url === 'string' ? attrs.url : attrs.href;
  if (typeof rawUrl === 'string') {
    const medium = String(attrs.medium || '').toLowerCase();
    const type = String(attrs.type || '').toLowerCase();
    const trusted = medium === 'image' || type.startsWith('image/') || (!medium && !type);
    out.push({ url: rawUrl, trusted });
  }

  for (const [key, nested] of Object.entries(value)) {
    if (key === '$' || key === 'url' || key === 'href') continue;
    collectMediaUrls(nested, out);
  }
}

function extractMediaImage(item, base) {
  const candidates = [];
  for (const field of [
    item.mediaThumbnail,
    item.mediaContent,
    item.mediaGroup,
    item.itunesImage,
    item.enclosure,
  ]) {
    collectMediaUrls(field, candidates);
  }
  for (const candidate of candidates) {
    const url = resolveImageUrl(candidate.url, base);
    if (url && isImageUrl(url, candidate.trusted)) return url;
  }
  return '';
}

function extractHtmlImage(html, base) {
  const text = String(html || '');
  if (!text) return '';
  const candidates = [];

  for (const match of text.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    for (const attr of ['src', 'data-src', 'data-original', 'data-lazy-src', 'data-url']) {
      const value = readHtmlAttr(tag, attr);
      if (value && !/^data:/i.test(value)) candidates.push(value);
    }
    const srcset = readHtmlAttr(tag, 'srcset');
    if (srcset) {
      const first = srcset.split(',')[0]?.trim().split(/\s+/)[0];
      if (first && !/^data:/i.test(first)) candidates.push(first);
    }
  }
  for (const match of text.matchAll(/<video\b[^>]*>/gi)) {
    const poster = readHtmlAttr(match[0], 'poster');
    if (poster && !/^data:/i.test(poster)) candidates.push(poster);
  }

  for (const raw of candidates) {
    const url = resolveImageUrl(raw, base);
    if (url && isImageUrl(url, true)) return url;
  }
  return '';
}

function pickImage(item, base) {
  const media = extractMediaImage(item, base);
  if (media) return media;
  const html = item['content:encoded'] || item.content || item.summary || '';
  return extractHtmlImage(html, base);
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
      return (feed.items || []).slice(0, limit).map((item) => {
        const link = item.link || item.guid || '';
        return {
          title: item.title || '',
          link,
          summary: item.contentSnippet || item.summary || item.content || '',
          image: pickImage(item, link || feed.link || url),
          publishedAt: item.isoDate || item.pubDate || null,
        };
      });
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
