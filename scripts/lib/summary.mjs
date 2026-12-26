import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MAX_HTML_BYTES = 1_500_000;
const MAX_SUMMARY_LENGTH = 300;
// 单次运行最多抓取的页面数，避免条数放大后单轮耗时超出 CI 时限；
// 未抓取的条目不会写入缓存，下一轮会继续补抓。
const MAX_FETCHES_PER_RUN = 300;
const NEGATIVE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PAGE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SKIP_SUMMARY_HOST =
  /(?:^|\.)(?:x\.com|twitter\.com|tiktok\.com|github\.com|youtube\.com|youtu\.be)$/i;

const AI_LABEL_PATTERN =
  /<(span|div|h[1-6]|p|strong|b|em|label|dt)\b[^>]*>\s*(?:AI\s*(?:摘要|总结)|人工智能摘要|AI\s+Summary|AI\s+TL;?DR)\s*<\/\1>/gi;
const SUMMARY_CONTAINER_PATTERN = /summary|abstract|tldr|tl-dr|digest|ai-content/i;

function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, decimal) => {
      try {
        return String.fromCodePoint(parseInt(decimal, 10));
      } catch {
        return '';
      }
    })
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#0*39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ');
}

function readHtmlAttr(tag, name) {
  const match = tag.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'),
  );
  if (!match) return '';
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

/** 从起始标签位置提取同名元素的内部 HTML，避免正则碰到嵌套 div 提前截断。 */
function extractElementInnerHtml(html, openTagStart, tagName) {
  const openTagEnd = html.indexOf('>', openTagStart);
  if (openTagEnd < 0) return '';
  const tagPattern = new RegExp(`<(/?)${tagName}\\b[^>]*>`, 'gi');
  tagPattern.lastIndex = openTagStart;
  let depth = 0;
  let match;
  while ((match = tagPattern.exec(html))) {
    if (match[0].endsWith('/>')) continue;
    if (match[1]) depth--;
    else depth++;
    if (depth === 0) return html.slice(openTagEnd + 1, match.index);
  }
  return '';
}

function findSummaryContainer(html, startIndex) {
  const limit = Math.min(html.length, startIndex + 1800);
  let cursor = startIndex;
  while (cursor < limit) {
    const open = html.indexOf('<', cursor);
    if (open < 0 || open >= limit) break;
    const tagMatch = html.slice(open).match(/^<([a-z][a-z0-9-]*)\b[^>]*>/i);
    if (!tagMatch) {
      cursor = open + 1;
      continue;
    }
    const [fullTag, rawName] = tagMatch;
    const tagName = rawName.toLowerCase();
    if (['div', 'section', 'aside', 'article', 'ul', 'ol', 'p'].includes(tagName)) {
      const marker = [
        readHtmlAttr(fullTag, 'class'),
        readHtmlAttr(fullTag, 'id'),
        readHtmlAttr(fullTag, 'data-testid'),
        readHtmlAttr(fullTag, 'aria-label'),
      ].join(' ');
      if (SUMMARY_CONTAINER_PATTERN.test(marker)) {
        const inner = extractElementInnerHtml(html, open, tagName);
        if (inner) return inner;
      }
    }
    cursor = open + fullTag.length;
  }
  return '';
}

function innerHtmlToText(fragment) {
  const withBreaks = String(fragment ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(?:p|li|h[1-6]|br|div|section|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:p|li|h[1-6]|div|section|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const lines = decodeHtmlEntities(withBreaks)
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  while (
    lines.length > 0 &&
    /^(?:AI\s*(?:摘要|总结)|人工智能摘要|AI\s+Summary|AI\s+TL;?DR)[:：]?$/i.test(lines[0])
  ) {
    lines.shift();
  }
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * 从原文 HTML 中提取站点提供的「AI 摘要」。目前兼容 InfoQ 等显式标注
 * AI 摘要且正文容器含 summary 语义的页面，找不到时返回空字符串。
 */
export function extractAiSummary(html) {
  const text = String(html || '');
  if (!text) return '';

  AI_LABEL_PATTERN.lastIndex = 0;
  let match;
  while ((match = AI_LABEL_PATTERN.exec(text))) {
    const afterLabel = match.index + match[0].length;
    const container = findSummaryContainer(text, afterLabel);
    if (!container) continue;
    const summary = innerHtmlToText(container);
    if (summary.length < 20) continue;
    return summary.slice(0, MAX_SUMMARY_LENGTH).trim();
  }
  return '';
}

async function readHtmlPrefix(response, maxBytes) {
  const body = response.body;
  if (!body) return response.text();
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let total = 0;
  let output = '';
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const remaining = maxBytes - total;
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      output += decoder.decode(chunk, { stream: true });
      total += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) break;
    }
    output += decoder.decode();
  } finally {
    try {
      await reader.cancel();
    } catch {
      // 读取已结束或已取消时忽略。
    }
  }
  return output;
}

/** 抓取原文页面并提取 AI 摘要；失败时返回空字符串。 */
export async function fetchArticleAiSummary(url, { timeoutMs = 8500 } = {}) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
  } catch {
    return '';
  }

  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': PAGE_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
    if (!response.ok) return '';
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.includes('html') && !contentType.includes('xml')) return '';
    const html = await readHtmlPrefix(response, MAX_HTML_BYTES);
    if (!html) return '';
    return extractAiSummary(html);
  } catch {
    return '';
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** 按域名交错排列抓取任务，避免并发请求集中在同一站点。 */
function interleaveByHost(tasks) {
  const queues = new Map();
  for (const task of tasks) {
    const host = hostOf(task.link);
    if (!queues.has(host)) queues.set(host, []);
    queues.get(host).push(task);
  }
  const hosts = [...queues.keys()];
  const ordered = [];
  let added = true;
  while (added) {
    added = false;
    for (const host of hosts) {
      const queue = queues.get(host);
      const next = queue.shift();
      if (next) {
        ordered.push(next);
        added = true;
      }
    }
  }
  return ordered;
}

async function loadCache(cachePath) {
  if (!cachePath) return {};
  try {
    const parsed = JSON.parse(await readFile(cachePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function saveCache(cachePath, cache) {
  if (!cachePath) return;
  await mkdir(path.dirname(cachePath), { recursive: true });
  await writeFile(cachePath, `${JSON.stringify(cache, null, 2)}\n`);
}

/**
 * 为资讯抓取原文中的 AI 摘要，存在时直接覆盖条目摘要。
 * 结果按条目 id 缓存在 data/summary-cache.json，未命中的条目 24 小时后再重试。
 */
export async function enrichArticleSummaries(
  items,
  {
    cachePath,
    concurrency = 5,
    timeoutMs = 8500,
    negativeTtlMs = NEGATIVE_TTL_MS,
    skipSourceIds = new Set(),
  } = {},
) {
  const cache = await loadCache(cachePath);
  const now = Date.now();
  const tasks = [];
  let fromCache = 0;
  let skippedRecentMiss = 0;

  for (const item of items) {
    if (!item.link || skipSourceIds.has(item.sourceId)) continue;
    if (SKIP_SUMMARY_HOST.test(hostOf(item.link))) continue;

    const cached = cache[item.id];
    if (cached && typeof cached === 'object') {
      if (typeof cached.summary === 'string' && cached.summary) {
        item.summary = cached.summary.slice(0, MAX_SUMMARY_LENGTH);
        fromCache++;
        continue;
      }
      const checkedAt = Date.parse(cached.checkedAt);
      if (Number.isFinite(checkedAt) && now - checkedAt < negativeTtlMs) {
        skippedRecentMiss++;
        continue;
      }
    }
    tasks.push(item);
  }

  const ordered = interleaveByHost(tasks);
  const queue =
    ordered.length > MAX_FETCHES_PER_RUN ? ordered.slice(0, MAX_FETCHES_PER_RUN) : ordered;
  const deferred = ordered.length - queue.length;
  let cursor = 0;
  let fetched = 0;
  let found = 0;

  async function worker() {
    while (cursor < queue.length) {
      const item = queue[cursor++];
      fetched++;
      const summary = await fetchArticleAiSummary(item.link, { timeoutMs });
      if (summary) {
        item.summary = summary;
        found++;
      }
      cache[item.id] = { summary: summary || '', checkedAt: new Date().toISOString() };
    }
  }

  const workerCount = Math.min(Math.max(concurrency, 1), queue.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const currentIds = new Set(items.map((item) => item.id));
  const pruned = {};
  for (const id of Object.keys(cache).sort()) {
    const entry = cache[id];
    if (!entry || typeof entry !== 'object') continue;
    const checkedAt = Date.parse(entry.checkedAt);
    if (
      currentIds.has(id) ||
      (Number.isFinite(checkedAt) && now - checkedAt < CACHE_RETENTION_MS)
    ) {
      pruned[id] = {
        summary: typeof entry.summary === 'string' ? entry.summary : '',
        checkedAt:
          typeof entry.checkedAt === 'string' ? entry.checkedAt : new Date(now).toISOString(),
      };
    }
  }
  await saveCache(cachePath, pruned);

  return {
    total: items.length,
    fromCache,
    skippedRecentMiss,
    deferred,
    fetched,
    found,
    failed: fetched - found,
    cacheSize: Object.keys(pruned).length,
  };
}
