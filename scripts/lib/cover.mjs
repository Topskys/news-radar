import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MAX_HTML_BYTES = 1_500_000;
// 单次运行最多抓取的页面数，避免条数放大后单轮耗时超出 CI 时限；
// 未抓取的条目不会写入缓存，下一轮会继续补抓。
const MAX_FETCHES_PER_RUN = 300;
const NEGATIVE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PAGE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SKIP_COVER_HOST = /(?:^|\.)(?:x\.com|twitter\.com)$/i;

const TRACKING_IMAGE =
  /(?:feedburner|feedproxy|doubleclick|googlesyndication|scorecardresearch|quantserve|google-analytics|facebook\.com\/tr)/i;
const BAD_IMAGE_PATH =
  /(?:logo|avatar|gravatar|favicon|sprite|emoji|emoticon|qrcode|qr[-_]?code|placeholder|spinner|blank|transparent|jetpack|\/rss\/)|(?:^|[/_.-])(?:loading|spacer|icons?|badge)(?:[/_.?&=-]|$)|(?:^|\/)1x1(?:[/_.?&=-]|$)/i;
const BAD_CLASS =
  /(?:logo|avatar|favicon|sprite|emoji|emoticon|qrcode|qr[-_]?code|placeholder|spinner|loading|blank|transparent|pixel|spacer|icon|badge)/i;

const META_IMAGE_KEYS = [
  'og:image',
  'og:image:secure_url',
  'og:image:url',
  'twitter:image',
  'twitter:image:src',
  'image',
];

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
    .replace(/&nbsp;/gi, ' ')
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
  if (!value || /^(?:data|blob):/i.test(value)) return '';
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

function isUsablePageImage(url) {
  if (!url || TRACKING_IMAGE.test(url)) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const pathname = parsed.pathname.toLowerCase();
    if (/\.svgz?$/i.test(pathname)) return false;
    if (BAD_IMAGE_PATH.test(pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

function pickLargestFromSrcset(value) {
  const entries = decodeHtmlEntities(value)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.split(/\s+/)[0])
    .filter(Boolean);
  return entries.length > 0 ? entries[entries.length - 1] : '';
}

/**
 * 从原始文章 HTML 中提取代表性封面图：优先 og:image / twitter:image，
 * 其次文章正文图片与视频 poster。
 */
export function extractPageImage(html, base) {
  const text = String(html || '');
  if (!text) return '';

  const metaEntries = [];
  for (const match of text.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = (
      readHtmlAttr(tag, 'property') ||
      readHtmlAttr(tag, 'name') ||
      readHtmlAttr(tag, 'itemprop')
    ).toLowerCase();
    const content = readHtmlAttr(tag, 'content');
    if (key && content) metaEntries.push({ key, content });
  }

  const firstMetaValue = (key) => metaEntries.find((entry) => entry.key === key)?.content || '';
  const width = parseInt(firstMetaValue('og:image:width'), 10);
  const height = parseInt(firstMetaValue('og:image:height'), 10);
  const metaTooSmall =
    (Number.isFinite(width) && width > 0 && width < 320) ||
    (Number.isFinite(height) && height > 0 && height < 180);

  const candidates = [];
  let order = 0;

  if (!metaTooSmall) {
    const seen = new Set();
    for (const key of META_IMAGE_KEYS) {
      for (const entry of metaEntries) {
        if (entry.key !== key) continue;
        const url = resolveImageUrl(entry.content, base);
        if (!url || seen.has(url) || !isUsablePageImage(url)) continue;
        seen.add(url);
        candidates.push({ url, priority: 3, order: order++ });
      }
    }
  }

  for (const match of text.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = readHtmlAttr(tag, 'rel').toLowerCase();
    if (!rel.split(/\s+/).includes('image_src')) continue;
    const url = resolveImageUrl(readHtmlAttr(tag, 'href'), base);
    if (url && isUsablePageImage(url)) candidates.push({ url, priority: 2, order: order++ });
  }

  for (const match of text.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const className = `${readHtmlAttr(tag, 'class')} ${readHtmlAttr(tag, 'id')}`;
    if (BAD_CLASS.test(className)) continue;
    if (BAD_CLASS.test(readHtmlAttr(tag, 'alt'))) continue;

    const imgWidth = parseInt(readHtmlAttr(tag, 'width'), 10);
    const imgHeight = parseInt(readHtmlAttr(tag, 'height'), 10);
    if (
      (Number.isFinite(imgWidth) && imgWidth > 0 && imgWidth < 180) ||
      (Number.isFinite(imgHeight) && imgHeight > 0 && imgHeight < 110)
    ) {
      continue;
    }

    for (const attr of [
      'data-src',
      'data-original',
      'data-lazy-src',
      'data-url',
      'data-srcset',
      'srcset',
      'src',
    ]) {
      const raw = readHtmlAttr(tag, attr);
      if (!raw) continue;
      const rawUrl = /srcset/i.test(attr) ? pickLargestFromSrcset(raw) : raw;
      if (!rawUrl) continue;
      const url = resolveImageUrl(rawUrl, base);
      if (!url || !isUsablePageImage(url)) continue;
      candidates.push({ url, priority: 1, order: order++ });
      break;
    }
  }

  for (const match of text.matchAll(/<video\b[^>]*>/gi)) {
    const url = resolveImageUrl(readHtmlAttr(match[0], 'poster'), base);
    if (url && isUsablePageImage(url)) candidates.push({ url, priority: 1, order: order++ });
  }

  candidates.sort((a, b) => b.priority - a.priority || a.order - b.order);
  return candidates[0]?.url || '';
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

/** 抓取原文页面并提取封面图；失败时返回空字符串。 */
export async function fetchArticleCover(url, { timeoutMs = 8500 } = {}) {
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
    return extractPageImage(html, response.url || url);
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
 * 为缺少封面的条目抓取原文页面并补齐 image 字段。
 * 结果按条目 id 缓存在 data/image-cache.json，未命中的条目 24 小时后再重试。
 */
export async function enrichCoverImages(
  items,
  {
    cachePath,
    concurrency = 6,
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
    if (item.image) continue;
    if (skipSourceIds.has(item.sourceId)) continue;
    if (SKIP_COVER_HOST.test(hostOf(item.link))) continue;

    const cached = cache[item.id];
    if (cached && typeof cached === 'object') {
      if (typeof cached.image === 'string' && cached.image) {
        item.image = cached.image;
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
      const image = await fetchArticleCover(item.link, { timeoutMs });
      if (image) {
        item.image = image;
        found++;
      }
      cache[item.id] = { image: image || '', checkedAt: new Date().toISOString() };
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
        image: typeof entry.image === 'string' ? entry.image : '',
        checkedAt:
          typeof entry.checkedAt === 'string' ? entry.checkedAt : new Date(now).toISOString(),
      };
    }
  }
  await saveCache(cachePath, pruned);

  return {
    missing: items.filter((item) => !item.image).length,
    fromCache,
    skippedRecentMiss,
    deferred,
    fetched,
    found,
    cacheSize: Object.keys(pruned).length,
  };
}
