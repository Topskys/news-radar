import type { NewsItem } from './news-data';

export type FeedChannel = 'all' | 'headline' | 'featured';

export const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);

const HEADLINE_COUNT = 12;
const FEATURED_COUNT = 12;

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
 * 按时效、来源质量、内容完整度与关键词信号自动生成首页频道：
 * - 今日头条：近 24 小时综合排序，限制同一来源/分类连续刷屏。
 * - 精选：综合内容深度、来源质量与时效挑选。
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
    2,
    3,
  );
  const featuredCandidates = candidates.filter((item) => !RELEASE_FEED_SOURCES.has(item.sourceId));
  const featured = pickWithDiversity(
    featuredCandidates.map((item) => ({ item, score: featuredScore(item, now) })),
    FEATURED_COUNT,
    2,
    4,
  );

  return { headline, featured };
}
