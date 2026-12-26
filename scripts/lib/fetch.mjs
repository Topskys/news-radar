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

const DOUYIN_DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DOUYIN_BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const DOUYIN_BOT_FALLBACK_UA =
  'Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)';

const DOUYIN_HOT_LIST_TIMEOUT_MS = 12000;
const DOUYIN_DETAIL_TIMEOUT_MS = 15000;
const DOUYIN_MAX_DETAIL_FETCHES = 14;
const DOUYIN_DETAIL_CONCURRENCY = 4;
const DOUYIN_MAX_ITEMS = 10;

/** 候选热词：AI 主题词，或抖音「科技/知识」类话题标签（6000）。 */
const DOUYIN_AI_TOPIC =
  /(?<![a-z0-9])(?:ai|aigc|agi|gpt|chatgpt|claude|gemini|deepseek|openai|anthropic|agent|llm|sora|kimi|qwen|doubao|llama|manus|midjourney|cursor|copilot|codex|jepa|gpu|nvidia)(?![a-z0-9])|人工智能|大模型|基础模型|语言模型|智能体|生成式|机器学习|深度学习|神经网络|强化学习|多模态|世界模型|扩散模型|算力|显卡|芯片|半导体|英伟达|机器人|具身智能|人形机器人|自动驾驶|无人驾驶|豆包|可灵|通义|文心|元宝|智谱|混元|月之暗面|论文|科研|开源模型|技术突破/i;

/** 技术正向词：必须是具体模型/工具/研究/硬件/机器人等实质技术信号，裸 AI/科技 不算。 */
const DOUYIN_STRONG_TECH =
  /(?<![a-z0-9])(?:gpt(?:-?\d+(?:\.\d+)?)?|chatgpt|openai|claude(?:\s*code)?|anthropic|gemini|deepmind|deepseek|llama|qwen|kimi|glm|grok|xai|mistral|sora|veo|jepa|agent|cursor|copilot|codex|mcp|rag|transformer|moe|gpu|cuda|nvidia|tpu|hbm|robotaxi|waic|neurips|icml|cvpr|acl|iclr|ide)(?![a-z0-9])|大模型|基础模型|语言模型|视觉模型|视频生成模型|图像生成模型|开源模型|世界模型|推理模型|多模态|生成式|扩散模型|深度学习|机器学习|强化学习|神经网络|预训练|后训练|微调|模型训练|模型发布|模型开源|模型评测|基准测试|benchmark|论文|arxiv|技术突破|科研成果|AI\s*实验室|AI\s*研究|智能体|AI\s*编程|AI\s*写代码|AI\s*代码|代码工具|编程助手|开发者工具|AI\s*Infra|英伟达|显卡|算力|芯片|半导体|机器人|具身智能|人形机器人|机械臂|自动驾驶|无人驾驶|技术访谈|技术对谈|开发者大会|技术大会|AI\s*峰会|人工智能大会/i;

/** AI 语境：避免把仅带芯片/评测等关键词的泛科技内容误判为 AI 技术内容。 */
const DOUYIN_AI_CONTEXT =
  /(?<![a-z0-9])(?:ai|aigc|agi|llm|gpt(?:-?\d+(?:\.\d+)?)?|chatgpt|openai|claude|anthropic|gemini|deepmind|deepseek|llama|qwen|kimi|glm|grok|xai|mistral|sora|veo|jepa|agent|cursor|copilot|codex|mcp|rag|transformer|moe|gpu|cuda|nvidia|tpu|hbm|robotaxi|waic)(?![a-z0-9])|人工智能|大模型|基础模型|语言模型|视觉模型|视频生成模型|图像生成模型|开源模型|世界模型|推理模型|模型|智能体|生成式|机器学习|深度学习|神经网络|强化学习|多模态|扩散模型|训练|推理|算力|英伟达|AI\s*实验室|AI\s*研究|AI\s*编程|AI\s*代码|机器人|具身智能|人形机器人|机械臂|自动驾驶|无人驾驶|智能驾驶/i;

/** 排除非技术泛 AI 内容：娱乐/生活/营销/情感/政策新闻等。 */
const DOUYIN_NON_TECH_EXCLUDE =
  /短剧|漫剧|小说推文|微电影|短片|换脸|写真|头像|壁纸|绘画|特效|娱乐|搞笑|整活|鬼畜|猎奇|剧情|音乐|翻唱|美食|旅行|vlog|穿搭|萌宠|萌娃|情感|恋爱|陪伴|副业|变现|带货|赚钱|涨粉|引流|营销|广告|写一封信|晒出|话题活动|仅供娱乐|全片由.{0,12}AI.{0,4}制作|即梦AI创作者成长计划|AI创作浪潮计划|明星|八卦|绯闻|恋情|综艺|演唱会|电视剧|票房|出口管制|制裁|关税|法案|外交部|军事/i;

function decodeDouyinText(value) {
  let text = String(value ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  text = text.replace(/&#x([0-9a-f]+);/gi, (match, hex) => {
    const code = Number.parseInt(hex, 16);
    return Number.isFinite(code) ? String.fromCodePoint(code) : match;
  });
  text = text.replace(/&#(\d+);/g, (match, dec) => {
    const code = Number.parseInt(dec, 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : match;
  });
  return decodeHtmlEntities(text)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateDouyinText(value, maxLength) {
  const text = cleanKeyword(value);
  if (!maxLength || text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

function parseCountValue(raw) {
  const match = String(raw ?? '')
    .replace(/,/g, '')
    .match(/([\d.]+)\s*(亿|万|w|k)?/i);
  if (!match) return 0;
  const amount = Number.parseFloat(match[1]);
  if (!Number.isFinite(amount)) return 0;
  const unit = (match[2] || '').toLowerCase();
  if (unit === '亿') return amount * 1e8;
  if (unit === '万' || unit === 'w') return amount * 1e4;
  if (unit === 'k') return amount * 1e3;
  return amount;
}

function formatHotValue(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value >= 1e8) return `${(value / 1e8).toFixed(1)}亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(1)}万`;
  return String(Math.round(value));
}

function parseDouyinPublishTime(raw) {
  const match = String(raw ?? '').match(
    /(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/,
  );
  if (!match) return null;
  const pad = (part) => String(part).padStart(2, '0');
  const iso = `${match[1]}-${pad(match[2])}-${pad(match[3])}T${pad(match[4])}:${match[5]}:${match[6] || '00'}+08:00`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function fetchDouyinText(url, headers, timeoutMs) {
  const controller = new AbortController();
  let completed = false;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await withHardTimeout(
      (async () => {
        const response = await fetch(url, { headers, signal: controller.signal });
        const text = await response.text();
        completed = true;
        return { status: response.status, ok: response.ok, text };
      })(),
      timeoutMs + 500,
    );
  } finally {
    clearTimeout(timer);
    if (!completed) controller.abort();
  }
}

async function fetchDouyinHotWords(source) {
  const urls = [
    source.url,
    ...(Array.isArray(source.fallbackUrls) ? source.fallbackUrls : []),
  ].filter(Boolean);
  if (!urls.length) throw new Error('No Douyin hot list URL configured');

  const headers = {
    'User-Agent': DOUYIN_DESKTOP_UA,
    Referer: 'https://www.douyin.com/hot',
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
  };

  const settled = await Promise.allSettled(
    urls.map(async (url) => {
      const response = await fetchDouyinText(url, headers, DOUYIN_HOT_LIST_TIMEOUT_MS);
      if (!response.ok) throw new Error(`Douyin hot API HTTP ${response.status}`);
      let payload;
      try {
        payload = JSON.parse(response.text);
      } catch {
        throw new Error('Douyin hot API returned invalid JSON');
      }
      const data = payload?.data ?? payload;
      const lists = [data?.word_list, data?.trending_list].filter(Array.isArray);
      if (!lists.length) throw new Error('Douyin hot list missing');
      return lists.flat();
    }),
  );

  const words = new Map();
  let successCount = 0;
  let lastError;
  for (const result of settled) {
    if (result.status === 'rejected') {
      lastError = result.reason;
      continue;
    }
    successCount += 1;
    for (const entry of result.value) {
      const sentenceId = String(entry?.sentence_id ?? '').trim();
      const word = cleanKeyword(entry?.word);
      if (!sentenceId || !word || words.has(sentenceId)) continue;
      words.set(sentenceId, entry);
    }
  }
  if (!successCount) {
    throw lastError instanceof Error ? lastError : new Error('Douyin hot list unavailable');
  }
  if (!words.size) throw new Error('Douyin hot list empty');
  return [...words.values()];
}

function douyinCandidateScore(entry) {
  const word = cleanKeyword(entry?.word);
  if (!word || !entry?.sentence_id) return -1;
  const tag = Number(entry.sentence_tag);
  const aiMatch = DOUYIN_AI_TOPIC.test(word);
  if (!aiMatch && tag !== 6000) return -1;
  let score = 0;
  if (DOUYIN_STRONG_TECH.test(word)) score += 4;
  if (aiMatch) score += 2;
  if (tag === 6000) score += 2;
  if (tag === 20001 || tag === 20005) score += 1;
  return score;
}

function isDouyinDetailPage(html) {
  return (
    html.includes('data-e2e="video-detail"') ||
    html.includes('data-e2e="detail-video-info"') ||
    html.includes('data-e2e="related-video"')
  );
}

async function fetchDouyinDetailHtml(entry) {
  const id = encodeURIComponent(String(entry.sentence_id).trim());
  const word = cleanKeyword(entry.word);
  const encodedWord = encodeURIComponent(word);
  const preferWordPath = Number(entry.word_type) === 3 || !Number(entry.hot_value);
  const paths = preferWordPath
    ? [`/hot/${id}/${encodedWord}`, `/hot/${id}`]
    : [`/hot/${id}`, `/hot/${id}/${encodedWord}`];
  const baseHeaders = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9',
  };

  let lastError;
  for (const path of paths) {
    const url = `https://www.douyin.com${path}`;
    let response;
    try {
      response = await fetchDouyinText(
        url,
        { ...baseHeaders, 'User-Agent': DOUYIN_BOT_UA },
        DOUYIN_DETAIL_TIMEOUT_MS,
      );
    } catch (error) {
      lastError = error;
      break;
    }
    if (response.status === 404 || response.status === 503) {
      lastError = new Error(`Douyin detail HTTP ${response.status}`);
      continue;
    }
    if (!response.ok) {
      lastError = new Error(`Douyin detail HTTP ${response.status}`);
      continue;
    }
    if (isDouyinDetailPage(response.text)) return response.text;
    lastError = new Error('Douyin detail page challenge');
    try {
      const retry = await fetchDouyinText(
        url,
        { ...baseHeaders, 'User-Agent': DOUYIN_BOT_FALLBACK_UA },
        DOUYIN_DETAIL_TIMEOUT_MS,
      );
      if (retry.ok && isDouyinDetailPage(retry.text)) return retry.text;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Douyin detail page unavailable');
}

function parseDouyinHotCards(html, relateIndex) {
  const section = relateIndex >= 0 ? html.slice(0, relateIndex) : html;
  const cards = [];
  const seen = new Set();
  const itemRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let match;
  while ((match = itemRegex.exec(section))) {
    const block = match[1];
    const linkMatch = block.match(
      /href\s*=\s*["'](?:https?:)?\/\/www\.douyin\.com\/video\/(\d{10,})/i,
    );
    if (!linkMatch || !/<img\b|<h3\b/i.test(block)) continue;
    const id = linkMatch[1];
    if (seen.has(id)) continue;
    seen.add(id);

    const imgTag = (block.match(/<img\b[^>]*>/i) || [])[0] || '';
    const image =
      resolveImageUrl(readHtmlAttr(imgTag, 'src'), 'https://www.douyin.com') ||
      resolveImageUrl(readHtmlAttr(imgTag, 'data-src'), 'https://www.douyin.com');
    const alt = readHtmlAttr(imgTag, 'alt');
    const h3Match = block.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);
    const desc = decodeDouyinText(h3Match?.[1] || '');
    const durationMatch = block.match(
      /class\s*=\s*["'][^"']*i7glDcIl[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    );
    const duration =
      decodeDouyinText(durationMatch?.[1] || '') ||
      (decodeDouyinText(block).match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/) || [])[0] ||
      '';

    let like = decodeDouyinText(
      (block.match(/class\s*=\s*["'][^"']*fmjGbEwf[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1] ||
        '',
    );
    if (!like) {
      const tailStart = block.search(/<\/h3>/i);
      const tail = tailStart >= 0 ? block.slice(tailStart + 5) : block;
      like = (decodeDouyinText(tail).match(/^\s*([\d.,]+\s*(?:万|亿|w|k)?)/i) || [])[1] || '';
    }

    let author = decodeDouyinText(
      (block.match(/class\s*=\s*["'][^"']*H0OThuDc[^"']*["'][^>]*>([\s\S]{0,800}?)<\/div>/i) ||
        [])[1] || '',
    );
    if (!author) {
      const userMatch = block.match(
        /href\s*=\s*["'][^"']*douyin\.com\/user\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/i,
      );
      author = decodeDouyinText(userMatch?.[1] || '');
    }

    cards.push({ id, image, alt, desc, duration, like, author });
  }
  return cards;
}

function parseDouyinStats(html) {
  const infoIndex = html.search(/data-e2e\s*=\s*["']detail-video-info["']/i);
  if (infoIndex < 0) return [];
  const h2End = html.indexOf('</h2>', infoIndex);
  if (h2End < 0) return [];
  const publishIndex = html.search(/data-e2e\s*=\s*["']detail-video-publish-time["']/i);
  const end = publishIndex > h2End ? publishIndex : Math.min(html.length, h2End + 4000);
  const block = html.slice(h2End + 5, end);
  const stats = [];
  const spanRegex = /<span\b[^>]*>([\s\S]*?)<\/span>/gi;
  let match;
  while ((match = spanRegex.exec(block))) {
    const text = decodeDouyinText(match[1]);
    if (!/^[\d.,]+\s*(?:万|亿|w|k)?$/i.test(text)) continue;
    stats.push(text);
    if (stats.length >= 4) break;
  }
  return stats;
}

function parseDouyinDetailPage(html) {
  const relateIndex = html.indexOf('data-e2e="aweme-relate"');
  const awemeId = (html.match(/data-e2e-aweme-id\s*=\s*["'](\d{10,})["']/i) || [])[1] || '';
  const h1 = decodeDouyinText(
    (html.match(/<h1\b[^>]*class\s*=\s*["'][^"']*uNGPebDo[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i) ||
      [])[1] || '',
  );
  const heatText = decodeDouyinText(
    (html.match(/class\s*=\s*["'][^"']*KfHUFLpS[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) || [])[1] || '',
  );
  const heatMatch = heatText.match(/([\d.,]+\s*(?:万|亿)?)\s*热度/);
  const heatLabel = heatMatch ? `热度 ${heatMatch[1].replace(/\s+/g, '')}` : '';
  const desc = decodeDouyinText(
    (html.match(/<h2\b[^>]*class\s*=\s*["'][^"']*p0KxhPuQ[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i) ||
      [])[1] || '',
  ).replace(/^展开\s*/, '');
  const pubRaw = decodeDouyinText(
    (html.match(
      /<span\b[^>]*data-e2e\s*=\s*["']detail-video-publish-time["'][^>]*>([\s\S]*?)<\/span>/i,
    ) || [])[1] || '',
  );
  const publishedAt = parseDouyinPublishTime(pubRaw);
  const stats = parseDouyinStats(html);
  const cards = parseDouyinHotCards(html, relateIndex);
  return { awemeId, h1, heatLabel, desc, publishedAt, stats, cards };
}

function buildDouyinSummary({ author, heatLabel, stats, duration, desc }) {
  const parts = [];
  if (author) parts.push(`作者 ${author}`);
  if (heatLabel) parts.push(heatLabel);
  if (stats[0]) parts.push(`点赞 ${stats[0]}`);
  if (stats[1]) parts.push(`评论 ${stats[1]}`);
  if (stats[2]) parts.push(`收藏 ${stats[2]}`);
  if (stats[3]) parts.push(`分享 ${stats[3]}`);
  if (duration) parts.push(`时长 ${duration}`);
  const meta = parts.join(' · ');
  const prefix = '抖音 AI 技术热门视频';
  const budget = Math.max(80, 285 - prefix.length - meta.length - 6);
  const excerpt = truncateDouyinText(desc, budget);
  return [prefix, meta, excerpt].filter(Boolean).join(' · ');
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(Math.max(concurrency, 1), items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await worker(items[index], index);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

async function fetchDouyinTechVideos(source, limit) {
  const words = await fetchDouyinHotWords(source);
  const candidates = words
    .map((entry) => ({ entry, score: douyinCandidateScore(entry) }))
    .filter((candidate) => candidate.score >= 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const hotA = Number(a.entry.hot_value) || 0;
      const hotB = Number(b.entry.hot_value) || 0;
      if (hotB !== hotA) return hotB - hotA;
      return (Number(a.entry.position) || 9999) - (Number(b.entry.position) || 9999);
    })
    .slice(0, DOUYIN_MAX_DETAIL_FETCHES)
    .map((candidate) => candidate.entry);

  if (!candidates.length) return [];
  const fetchedAt = new Date().toISOString();
  const detailResults = await mapWithConcurrency(
    candidates,
    DOUYIN_DETAIL_CONCURRENCY,
    async (entry) => {
      try {
        const html = await fetchDouyinDetailHtml(entry);
        return { ok: true, entry, html };
      } catch (error) {
        return { ok: false, entry, error };
      }
    },
  );

  const okResults = detailResults.filter((result) => result.ok);
  if (!okResults.length) {
    const firstError = detailResults.find((result) => result.error)?.error;
    throw firstError instanceof Error ? firstError : new Error('Douyin detail pages unavailable');
  }

  const collected = new Map();
  for (const result of okResults) {
    const { entry, html } = result;
    const page = parseDouyinDetailPage(html);
    const topicTitle = cleanKeyword(entry.word) || page.h1;
    if (!page.cards.length) continue;

    for (const card of page.cards) {
      const isMainVideo = !page.awemeId || card.id === page.awemeId;
      const title = topicTitle || truncateDouyinText(card.desc, 60);
      if (!title) continue;
      const desc = (isMainVideo && page.desc ? page.desc : '') || card.desc || card.alt || '';
      const checkText = `${title} ${desc}`;
      if (DOUYIN_NON_TECH_EXCLUDE.test(checkText)) continue;
      if (!DOUYIN_STRONG_TECH.test(checkText)) continue;
      if (!DOUYIN_AI_CONTEXT.test(checkText)) continue;

      const detailStats = isMainVideo ? page.stats : [];
      const stats = [
        detailStats[0] || card.like || '',
        detailStats[1] || '',
        detailStats[2] || '',
        detailStats[3] || '',
      ];
      const heatLabel =
        (isMainVideo && page.heatLabel) ||
        (Number(entry.hot_value) > 0 ? `热度 ${formatHotValue(entry.hot_value)}` : '');
      const link = `https://www.douyin.com/video/${card.id}`;
      const summary = buildDouyinSummary({
        author: card.author,
        heatLabel,
        stats,
        duration: card.duration,
        desc,
      });
      const item = {
        title,
        link,
        summary,
        image: card.image || '',
        publishedAt: (isMainVideo && page.publishedAt) || fetchedAt,
      };
      const relevance =
        (DOUYIN_STRONG_TECH.test(title) ? 3 : 0) +
        (DOUYIN_STRONG_TECH.test(desc) ? 2 : 0) +
        (Number(entry.sentence_tag) === 6000 ? 1 : 0);
      const heatValue = parseCountValue(heatLabel) || Number(entry.hot_value) || 0;
      const likesValue = parseCountValue(stats[0]);
      const previous = collected.get(card.id);
      if (
        !previous ||
        relevance > previous.relevance ||
        (relevance === previous.relevance && heatValue > previous.heatValue)
      ) {
        collected.set(card.id, { item, relevance, heatValue, likesValue });
      }
    }
  }

  const ranked = [...collected.values()].sort(
    (a, b) => b.relevance - a.relevance || b.heatValue - a.heatValue || b.likesValue - a.likesValue,
  );
  const maxItems = Math.min(DOUYIN_MAX_ITEMS, Number(limit) > 0 ? Number(limit) : 60);
  return ranked.slice(0, maxItems).map((entry) => entry.item);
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

  async 'douyin-hot'(source, limit) {
    return fetchDouyinTechVideos(source, limit);
  },
};

/**
 * 部分订阅源把本地时间直接标成 GMT（例如 InfoQ），解析后整体偏移 8 小时。
 * 通过 source.timezoneOffsetMinutes 显式纠正，避免条目跨天出现在「明天」的时间线上。
 */
function applyTimezoneOffset(value, offsetMinutes) {
  if (!value || !offsetMinutes) return value ?? null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return value;
  return new Date(timestamp + offsetMinutes * 60_000).toISOString();
}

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
          publishedAt: applyTimezoneOffset(
            item.isoDate || item.pubDate || null,
            source.timezoneOffsetMinutes,
          ),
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
export async function fetchSource(source, limit = 60) {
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
export async function fetchAllSources(sources, { concurrency = 5, limit = 60 } = {}) {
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
