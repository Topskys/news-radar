import { createHash } from 'node:crypto';

const TRACKING_PARAM = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$)/i;

/** 去掉追踪参数与 hash，用于稳定去重。 */
export function normalizeUrl(raw) {
  if (!raw) return '';
  try {
    const url = new URL(raw);
    url.hash = '';
    url.hostname = url.hostname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return String(raw).split('#')[0];
  }
}

/** 去除 HTML 标签与常见实体，压缩空白。 */
export function stripHtml(input) {
  return String(input ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** 返回命中的关键词列表（中英文均不区分大小写）。 */
export function matchKeywords(text, keywords) {
  const lower = String(text).toLowerCase();
  return (keywords || []).filter((keyword) => {
    const value = String(keyword).trim();
    return value.length > 0 && lower.includes(value.toLowerCase());
  });
}

function toIsoDate(value) {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/** 清理摘要中的站点引导文案等噪音。 */
function cleanSummary(value) {
  return stripHtml(value)
    .replace(/点击查看原文\s*>?/g, '')
    .trim();
}

/** 将 RSS 条目转换为统一的 NewsItem。 */
export function toNewsItem(feedItem, source, keywords) {
  const title = stripHtml(feedItem.title);
  const link = normalizeUrl(feedItem.link);
  const summary = cleanSummary(feedItem.summary).slice(0, 300);
  const matched = matchKeywords(`${title} ${summary}`, keywords);

  return {
    id: createHash('sha1')
      .update(link || title)
      .digest('hex')
      .slice(0, 16),
    title,
    link,
    summary,
    image: typeof feedItem.image === 'string' ? feedItem.image : '',
    sourceId: source.id,
    sourceName: source.name,
    lang: source.lang === 'zh' ? 'zh' : 'en',
    category: source.category || '未分类',
    publishedAt: toIsoDate(feedItem.publishedAt),
    keywords: matched,
  };
}

/**
 * 过滤 + 去重 + 排序 + 截断。
 */
export function processFeeds(results, config) {
  const globalKeywords = config.keywords || [];
  const seenUrls = new Set();
  const seenTitles = new Set();
  const items = [];
  const nowMs = Date.now();
  // 允许 30 分钟时钟误差；超出的「未来时间」多为源站时区标注错误，回落到当前时间。
  const FUTURE_TOLERANCE_MS = 30 * 60_000;
  let fetched = 0;
  let filtered = 0;

  for (const result of results) {
    if (result.error) continue;
    fetched += result.items.length;
    const keywords =
      Array.isArray(result.source.keywords) && result.source.keywords.length > 0
        ? result.source.keywords
        : globalKeywords;

    for (const feedItem of result.items) {
      const item = toNewsItem(feedItem, result.source, keywords);
      if (!item.title || !item.link) continue;
      const publishedMs = Date.parse(item.publishedAt);
      if (Number.isFinite(publishedMs) && publishedMs > nowMs + FUTURE_TOLERANCE_MS) {
        item.publishedAt = new Date(nowMs).toISOString();
      }
      if (keywords.length > 0 && item.keywords.length === 0) continue;
      filtered++;

      const titleKey = item.title.toLowerCase();
      if (seenUrls.has(item.id) || seenTitles.has(titleKey)) continue;
      seenUrls.add(item.id);
      seenTitles.add(titleKey);
      items.push(item);
    }
  }

  items.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  // 抖音 AI 技术视频置顶展示（最多 10 条），同时确保不会因总条数截断而被丢弃。
  const videoItems = items.filter((item) => item.sourceId === 'douyin-hot').slice(0, 10);
  const videoIds = new Set(videoItems.map((item) => item.id));
  const maxItems = config.maxItems || 1000;
  const limited = [...videoItems, ...items.filter((item) => !videoIds.has(item.id))].slice(
    0,
    maxItems,
  );

  return {
    items: limited,
    stats: { fetched, filtered, deduped: items.length, kept: limited.length },
  };
}
