import type { NewsItem } from './news-data';

export type DailyDigest = {
  windowHours: number;
  total: number;
  summary: string;
  topics: Array<{ name: string; count: number }>;
  /** 聚合脚本生成的近 7 天热词；旧版 digest.json 或前端兜底时可能缺省。 */
  weeklyTopics?: Array<{ name: string; count: number }>;
  /** 聚合脚本生成：ai=模型生成，rule=规则摘要；前端兜底时缺省。 */
  source?: 'ai' | 'rule';
  model?: string | null;
  generatedAt?: string;
};

export const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);
/** 抖音 AI 技术视频允许参与今日摘要；B 站热词只作热搜展示。 */
const DIGEST_EXCLUDED_SOURCE_IDS = new Set(['bilibili-hot']);

const HEADLINE_COUNT = 1;
const FEATURED_COUNT = 6;
const DIGEST_WINDOW_HOURS = 24;
const WEEK_MS = 7 * 24 * 3_600_000;

/** 官方发布、一手技术博客与高质量科技媒体。 */
const PRIMARY_AND_EDITORIAL_SOURCES = new Set([
  'openai',
  'anthropic',
  'deepmind',
  'huggingface',
  'google-ai',
  'github-ai',
  'github-changelog',
  'microsoft-ai',
  'nvidia-genai',
  'claude-code',
  'vllm-blog',
  'vllm-releases',
  'sglang-releases',
  'triton-releases',
  'nvidia-cuda',
  'github-karpathy',
  'github-torvalds',
  'techcrunch-ai',
  'verge-ai',
  'ars-ai',
  'infoq-cn',
  'qbitai',
  'jiqizhixin',
  'the-decoder',
  'meituan-tech',
  'simon-willison',
  'lwn',
  'semianalysis',
  'nature',
  'quanta',
  'brendan-gregg',
  'krebs-security',
  'schneier-security',
  'hackaday',
  'css-tricks',
  'wired-ai',
  'venturebeat-ai',
  'tmtpost',
  '36kr',
  'ifanr',
  'marktechpost',
  'sean-goedecke',
  'ruanyifeng',
  'baoyu-blog',
  'supertechfans',
  'juejin',
  'juejin-weekly',
  'aihot-daily',
  'xinzhiyuan-wechat',
]);

/** 官方账号的一手发布。 */
const OFFICIAL_SOCIAL_SOURCES = new Set([
  'x-openai',
  'x-openaidevs',
  'x-chatgptapp',
  'x-anthropicai',
  'x-claudeai',
  'x-googleai',
  'x-googledeepmind',
  'x-geminiapp',
  'x-xai',
  'x-huggingface',
  'x-nvidiaai',
  'x-aiatmeta',
  'x-msftresearch',
  'x-groqinc',
  'x-cursor-ai',
  'x-windsurf-ai',
  'x-boltdotnew',
  'x-langchainai',
  'x-llama-index',
  'x-ollama',
  'x-firecrawl-dev',
  'x-browser-use',
  'x-openrouterai',
  'x-aisdk',
  'x-deeplearningai',
  'x-github',
  'x-figma',
  'x-notionhq',
  'x-notebooklm',
  'x-deepseek-ai',
  'x-alibaba-qwen',
  'x-txhunyuan',
  'x-skywork-ai',
  'x-kling-ai',
  'x-hailuo-ai',
  'x-fishaudio',
  'x-hey-im-monica',
  'x-dify-ai',
  'x-jinaai',
  'x-milvusio',
]);

const EDITORIAL_SOURCE_IDS = new Set([...PRIMARY_AND_EDITORIAL_SOURCES]);
for (const sourceId of [
  'juejin',
  'juejin-weekly',
  'ifanr',
  'baoyu-blog',
  'ruanyifeng',
  'supertechfans',
  'marktechpost',
  'xinzhiyuan-wechat',
]) {
  EDITORIAL_SOURCE_IDS.delete(sourceId);
}

const COMMUNITY_SOURCES = new Set(['hn-ai', 'github-trending']);

/** 版本发布类订阅源信息密度低，不进入「精选」。 */
const RELEASE_FEED_SOURCES = new Set([
  'vllm-releases',
  'sglang-releases',
  'triton-releases',
  'github-changelog',
  'claude-code',
]);

const HEADLINE_KEYWORDS = [
  '发布',
  '开源',
  '突破',
  '首个',
  '最强',
  '模型',
  'agent',
  '智能体',
  'claude',
  'openai',
  'gemini',
  'deepseek',
  '融资',
  '收购',
  '芯片',
  '白皮书',
  '报告',
];

const DEPTH_KEYWORDS = [
  '实践',
  '拆解',
  '原理',
  '架构',
  '深入',
  '指南',
  '白皮书',
  '评测',
  '复盘',
  '实战',
  '源码',
  '解析',
  '如何',
  '为什么',
  '教程',
  '研究',
  '报告',
  'benchmark',
  'deep dive',
  'guide',
  'architecture',
  'inside',
  'review',
  'case study',
  'analysis',
  'tutorial',
];

/** 资讯摘要的话题词典：按名称顺序作为同分时的排序依据。 */
const DIGEST_TOPICS: Array<{ name: string; pattern: RegExp }> = [
  { name: 'Agent', pattern: /(?:agent|智能体|mcp|claude code|codex|cursor|windsurf)/i },
  { name: 'Claude', pattern: /(?:claude|anthropic)/i },
  { name: 'OpenAI', pattern: /(?:openai|chatgpt|gpt-[0-9]|sora)/i },
  { name: 'Gemini', pattern: /(?:gemini|deepmind|google ai)/i },
  { name: 'DeepSeek', pattern: /(?:deepseek|深度求索)/i },
  { name: '开源', pattern: /(?:开源|open[- ]?source|github)/i },
  { name: '大模型', pattern: /(?:大模型|基础模型|foundation model|llm)/i },
  { name: '多模态', pattern: /(?:多模态|multimodal|omni)/i },
  { name: '视频生成', pattern: /(?:视频生成|文生视频|video model|seedance|可灵|kling|veo)/i },
  { name: 'AI 编程', pattern: /(?:编程|coding|copilot|代码生成)/i },
  { name: '芯片算力', pattern: /(?:芯片|gpu|算力|nvidia|英伟达|cuda|tpu)/i },
  { name: '机器人', pattern: /(?:机器人|robot|具身)/i },
  { name: '融资并购', pattern: /(?:融资|估值|ipo|收购|acquisition|funding|raises)/i },
  { name: '安全', pattern: /(?:安全|漏洞|对齐|jailbreak|security|safety)/i },
];

function sourceWeight(sourceId: string) {
  if (PRIMARY_AND_EDITORIAL_SOURCES.has(sourceId)) return 20;
  if (OFFICIAL_SOCIAL_SOURCES.has(sourceId)) return 18;
  if (COMMUNITY_SOURCES.has(sourceId)) return 13;
  if (sourceId.startsWith('x-')) return 13;
  return 12;
}

function countKeywordHits(text: string, keywords: string[]) {
  let hits = 0;
  for (const keyword of keywords) {
    if (text.includes(keyword)) hits += 1;
  }
  return hits;
}

function freshnessScore(publishedAt: string, now: number, windowHours: number) {
  const timestamp = Date.parse(publishedAt);
  if (Number.isNaN(timestamp)) return 0;
  const ageHours = Math.max(0, (now - timestamp) / 3_600_000);
  if (ageHours >= windowHours) return 0;
  return 1 - ageHours / windowHours;
}

function baseQualityScore(item: NewsItem) {
  const summaryLength = item.summary.trim().length;
  let score = 0;
  if (summaryLength >= 100) score += 10;
  else if (summaryLength >= 50) score += 6;
  else if (summaryLength > 0) score += 3;
  if (item.image?.trim()) score += 4;
  if (item.keywords.length >= 2) score += 4;
  else if (item.keywords.length === 1) score += 2;
  return score;
}

function headlineScore(item: NewsItem, now: number) {
  const text = `${item.title} ${item.summary}`.toLowerCase();
  const keywordScore = Math.min(12, countKeywordHits(text, HEADLINE_KEYWORDS) * 2);
  return (
    freshnessScore(item.publishedAt, now, 24) * 38 +
    sourceWeight(item.sourceId) +
    baseQualityScore(item) * 0.7 +
    keywordScore
  );
}

function featuredScore(item: NewsItem, now: number) {
  const text = `${item.title} ${item.summary}`.toLowerCase();
  const depthScore = Math.min(18, countKeywordHits(text, DEPTH_KEYWORDS) * 3);
  return (
    freshnessScore(item.publishedAt, now, 72) * 24 +
    sourceWeight(item.sourceId) * 1.5 +
    baseQualityScore(item) +
    depthScore
  );
}

function pickWithDiversity<T extends { item: NewsItem; score: number }>(
  scored: T[],
  limit: number,
  maxPerSource: number,
  maxPerCategory: number,
) {
  const sorted = [...scored].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const timeDiff = Date.parse(b.item.publishedAt) - Date.parse(a.item.publishedAt);
    if (timeDiff !== 0 && Number.isFinite(timeDiff)) return timeDiff;
    return a.item.id.localeCompare(b.item.id);
  });
  const picked: T[] = [];
  const pickedIds = new Set<string>();
  const sourceCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  const tryPick = (entry: T, enforceSource: boolean, enforceCategory: boolean) => {
    if (pickedIds.has(entry.item.id)) return false;
    if (enforceSource && (sourceCounts.get(entry.item.sourceId) ?? 0) >= maxPerSource) {
      return false;
    }
    if (enforceCategory && (categoryCounts.get(entry.item.category) ?? 0) >= maxPerCategory) {
      return false;
    }
    picked.push(entry);
    pickedIds.add(entry.item.id);
    sourceCounts.set(entry.item.sourceId, (sourceCounts.get(entry.item.sourceId) ?? 0) + 1);
    categoryCounts.set(entry.item.category, (categoryCounts.get(entry.item.category) ?? 0) + 1);
    return true;
  };

  for (const entry of sorted) {
    if (picked.length >= limit) break;
    tryPick(entry, true, true);
  }
  // 极端数据量下放宽分类限制，保证频道有足够内容。
  if (picked.length < limit) {
    for (const entry of sorted) {
      if (picked.length >= limit) break;
      tryPick(entry, true, false);
    }
  }
  // 最后才放宽来源限制。
  if (picked.length < limit) {
    for (const entry of sorted) {
      if (picked.length >= limit) break;
      tryPick(entry, false, false);
    }
  }
  return picked.map((entry) => entry.item);
}

/**
 * 按时效、来源质量、内容完整度与关键词信号自动生成首页精选：
 * - 今日头条：近 24 小时综合排序，取前 1 条。
 * - 精选推荐：综合内容深度、来源质量与时效挑选，不与头条重复。
 */
export function curateNews(items: NewsItem[], now: number) {
  const candidates = items.filter((item) => !HOT_SEARCH_SOURCE_IDS.has(item.sourceId));
  const recent24h = candidates.filter((item) => {
    const timestamp = Date.parse(item.publishedAt);
    return Number.isFinite(timestamp) && now - timestamp <= 24 * 3_600_000;
  });

  const headlinePool = recent24h.length >= HEADLINE_COUNT ? recent24h : candidates;
  const headline = pickWithDiversity(
    headlinePool.map((item) => ({ item, score: headlineScore(item, now) })),
    HEADLINE_COUNT,
    1,
    2,
  );
  const headlineIds = new Set(headline.map((item) => item.id));
  const featuredCandidates = candidates.filter(
    (item) => !RELEASE_FEED_SOURCES.has(item.sourceId) && !headlineIds.has(item.id),
  );
  const featured = pickWithDiversity(
    featuredCandidates.map((item) => ({ item, score: featuredScore(item, now) })),
    FEATURED_COUNT,
    1,
    2,
  );

  return { headline, featured };
}

/** 统计近 7 天热门话题，供首页「本周热词」展示。 */
export function buildWeeklyTopics(items: NewsItem[], now: number, limit = 10) {
  const candidates = items.filter((item) => !HOT_SEARCH_SOURCE_IDS.has(item.sourceId));
  const weekly = candidates.filter((item) => {
    const timestamp = Date.parse(item.publishedAt);
    return Number.isFinite(timestamp) && now - timestamp <= WEEK_MS;
  });
  const pool = weekly.length >= 10 ? weekly : candidates;
  const topicCounts = new Map<string, number>();
  for (const item of pool) {
    const text = `${item.title} ${item.summary}`;
    for (const topic of DIGEST_TOPICS) {
      if (topic.pattern.test(text)) {
        topicCounts.set(topic.name, (topicCounts.get(topic.name) ?? 0) + 1);
      }
    }
  }
  return DIGEST_TOPICS.map((topic, index) => ({
    name: topic.name,
    count: topicCounts.get(topic.name) ?? 0,
    index,
  }))
    .filter((topic) => topic.count > 0)
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, limit)
    .map(({ name, count }) => ({ name, count }));
}

function cleanDigestText(value: string | undefined) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/[^\s]+/gi, ' ')
    .replace(/#[^#\n]{1,30}#/g, ' ')
    .replace(/#欢迎关注[^。！？\n]*[。！？]?/g, ' ')
    .replace(/Your browser does not support[^.]*\.?/gi, ' ')
    .replace(/Powered by\s+\S+/gi, ' ')
    .replace(/(?:💬|🔄|❤️|👀|📊|⚡|🔗)[\d\s]*/gu, ' ')
    .replace(/View on Twitter/gi, ' ')
    .replace(/[ \t\r\n]+/g, ' ')
    .replace(/^[，。；：、\s]+/, '')
    .trim();
}

function shortenDigestText(text: string, max: number) {
  const trimmed = text.replace(/[，。；：、\s]+$/u, '');
  if (trimmed.length <= max) return trimmed;
  const cut = trimmed.slice(0, max);
  const boundary = Math.max(
    cut.lastIndexOf('。'),
    cut.lastIndexOf('！'),
    cut.lastIndexOf('？'),
    cut.lastIndexOf('；'),
    cut.lastIndexOf('：'),
    cut.lastIndexOf('，'),
    cut.lastIndexOf('、'),
  );
  if (boundary >= Math.floor(max * 0.45)) {
    return cut.slice(0, boundary).replace(/[，。；：、\s]+$/u, '');
  }
  return `${cut.replace(/[，。；：、\s]+$/u, '')}…`;
}

function digestTitleOverlap(sentence: string, title: string) {
  const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const source = compact(title);
  const target = compact(sentence);
  if (source.length < 2 || target.length < 2) return 0;
  const grams = new Set<string>();
  for (let index = 0; index < target.length - 1; index += 1) {
    grams.add(target.slice(index, index + 2));
  }
  let hits = 0;
  let total = 0;
  for (let index = 0; index < source.length - 1; index += 1) {
    total += 1;
    if (grams.has(source.slice(index, index + 2))) hits += 1;
  }
  return total > 0 ? hits / total : 0;
}

function cleanDouyinSummary(summary: string) {
  const raw = String(summary ?? '');
  const parts = raw.split(' · ');
  if (parts.length <= 1) return raw.trim();
  const contentIndex = parts.findIndex(
    (part, index) =>
      index > 0 && !/^(?:作者|热度|点赞|评论|收藏|分享|时长)(?:\s|$)/u.test(part.trim()),
  );
  return contentIndex >= 0 ? parts.slice(contentIndex).join(' · ').trim() : '';
}

function extractDigestGist(rawSummary: string, title: string) {
  const text = cleanDigestText(rawSummary);
  if (!text) return '';
  let candidate = text;
  if (candidate.startsWith(title)) {
    candidate = candidate.slice(title.length).replace(/^[\s：:，,。.!！?？—\-]+/u, '');
  }
  if (candidate.length < 12) return '';
  if (/^本文/u.test(candidate)) {
    const colon = candidate.search(/[：:]/u);
    if (colon >= 6 && candidate.length - colon - 1 >= 12) {
      candidate = candidate.slice(colon + 1).trim();
    }
  }
  if (/欢迎关注|点击关注|扫码|阅读原文|视频 tag/iu.test(candidate)) return '';
  if (/^(?:大家好|哈喽|你好)[，,！!]/u.test(candidate)) return '';
  if (/^(?:我们相信|我们认为|在这个|这是一个|此刻|这个年末)/u.test(candidate)) return '';
  const sentences = candidate
    .split(/(?<=[。！？!?])\s*/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const fresh = sentences.filter((sentence) => digestTitleOverlap(sentence, title) < 0.6);
  const picked = fresh.length > 0 ? fresh : sentences;
  let gist = picked[0] ?? candidate;
  if (gist.length < 26 && picked[1] && digestTitleOverlap(picked[1], title) < 0.6) {
    gist = `${gist}${picked[1]}`;
  }
  return gist;
}

function selectDigestStories(pool: NewsItem[]) {
  const ranked = pool
    .map((item) => ({
      item,
      title: cleanDigestText(item.title).replace(/^[#\d.\-•\s]+/, ''),
    }))
    .filter(({ title }) => title.length >= 6)
    .map((entry) => {
      const gist = extractDigestGist(
        entry.item.sourceId === 'douyin-hot'
          ? cleanDouyinSummary(entry.item.summary)
          : entry.item.summary,
        entry.title,
      );
      let score = 0;
      if (PRIMARY_AND_EDITORIAL_SOURCES.has(entry.item.sourceId)) score += 40;
      if (EDITORIAL_SOURCE_IDS.has(entry.item.sourceId)) score += 6;
      if (/[\u4e00-\u9fff]/.test(entry.title)) score += 20;
      if (entry.title.length >= 10 && entry.title.length <= 44) score += 5;
      if (gist && /[\u4e00-\u9fff]/.test(gist)) {
        if (gist.length >= 28) score += 28;
        else if (gist.length >= 22) score += 12;
        else if (gist.length < 18) score -= 6;
        if (/[？?]\s*$/u.test(gist)) score -= 10;
      }
      if (/(?:发布|推出|上线|开源|融资|收购|宣布|突破|获批|上市|合作|投资)/u.test(entry.title)) {
        score += 8;
      }
      return { ...entry, gist, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (Date.parse(b.item.publishedAt) || 0) - (Date.parse(a.item.publishedAt) || 0);
    });

  const picked: Array<{ title: string; gist: string }> = [];
  const sourceUsage = new Map<string, number>();
  const usedTitles = new Set<string>();
  const pick = (requireNewSource: boolean) => {
    for (const entry of ranked) {
      if (picked.length >= 3) break;
      const sourceCount = sourceUsage.get(entry.item.sourceId) ?? 0;
      if (requireNewSource && sourceCount >= 1) continue;
      if (sourceCount >= 2) continue;
      const key = entry.title.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
      if (usedTitles.has(key)) continue;
      picked.push({ title: shortenDigestText(entry.title, 48), gist: entry.gist });
      sourceUsage.set(entry.item.sourceId, sourceCount + 1);
      usedTitles.add(key);
    }
  };
  pick(true);
  pick(false);
  return picked;
}

/**
 * 基于近 24 小时资讯生成「今日摘要」：挑选多条代表性资讯，提取标题与摘要要点。
 * 纯规则推导、不依赖外部接口，数据更新后摘要自动同步。
 */
export function buildDailyDigest(items: NewsItem[], now: number): DailyDigest {
  const candidates = items.filter((item) => !DIGEST_EXCLUDED_SOURCE_IDS.has(item.sourceId));
  const recent = candidates.filter((item) => {
    const timestamp = Date.parse(item.publishedAt);
    return Number.isFinite(timestamp) && now - timestamp <= DIGEST_WINDOW_HOURS * 3_600_000;
  });
  const rolling = recent.length >= 10;
  const pool = rolling ? recent : candidates;
  if (pool.length === 0) {
    return {
      windowHours: DIGEST_WINDOW_HOURS,
      total: 0,
      summary: '暂时还没有可汇总的资讯，稍后再来看看。',
      topics: [],
      weeklyTopics: buildWeeklyTopics(items, now),
    };
  }

  const topicCounts = new Map<string, number>();
  for (const item of pool) {
    const text = `${item.title} ${item.summary}`;
    for (const topic of DIGEST_TOPICS) {
      if (topic.pattern.test(text)) {
        topicCounts.set(topic.name, (topicCounts.get(topic.name) ?? 0) + 1);
      }
    }
  }
  const topics = DIGEST_TOPICS.map((topic, index) => ({
    name: topic.name,
    count: topicCounts.get(topic.name) ?? 0,
    index,
  }))
    .filter((topic) => topic.count > 0)
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map(({ name, count }) => ({ name, count }));

  const stories = selectDigestStories(pool);
  const entries = stories.map(({ title, gist }) => {
    const gistLimit = 105 - title.length;
    if (!gist || title.length > 42 || gistLimit < 16) return title;
    return `${title}——${shortenDigestText(gist, gistLimit)}`;
  });
  const intro = rolling ? '过去 24 小时，AI 领域的主要动态包括：' : '近期，AI 领域的主要动态包括：';
  const summary =
    entries.length > 0
      ? `${intro}${entries.join('；')}。`
      : '暂时还没有可汇总的资讯，稍后再来看看。';

  return {
    windowHours: DIGEST_WINDOW_HOURS,
    total: pool.length,
    summary,
    topics: topics.slice(0, 4),
    weeklyTopics: buildWeeklyTopics(items, now),
  };
}
