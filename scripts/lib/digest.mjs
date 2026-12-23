const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);
const DIGEST_WINDOW_HOURS = 24;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BEIJING_OFFSET_MS = 8 * HOUR_MS;
const MIN_TODAY_ITEMS = 5;
const MAX_SUMMARY_LENGTH = 360;

/** 与前端 lib/news-curation.ts 保持一致的资讯话题词典。 */
const DIGEST_TOPICS = [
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

/** 摘要优先引用的一手与编辑类来源，避免短讯和社交碎片占据全部篇幅。 */
const HIGHLIGHT_SOURCE_IDS = new Set([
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
  'techcrunch-ai',
  'verge-ai',
  'ars-ai',
  'venturebeat-ai',
  'wired-ai',
  'the-decoder',
  'marktechpost',
  'infoq-cn',
  'qbitai',
  'jiqizhixin',
  '36kr',
  'ifanr',
  'tmtpost',
  'juejin',
  'meituan-tech',
  'simon-willison',
  'baoyu-blog',
  'ruanyifeng',
  'supertechfans',
  'xinzhiyuan-wechat',
  'aihot-daily',
  'semianalysis',
  'lwn',
]);

function toTimestamp(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string' || !value.trim()) return Number.NaN;
  return Date.parse(value);
}

function startOfBeijingDay(now) {
  return Math.floor((now + BEIJING_OFFSET_MS) / DAY_MS) * DAY_MS - BEIJING_OFFSET_MS;
}

function resolveAddedAt(item, firstSeen, now) {
  const recorded = firstSeen instanceof Map ? firstSeen.get(item.id) : firstSeen?.[item.id];
  const recordedAt = toTimestamp(recorded);
  if (Number.isFinite(recordedAt)) return Math.min(recordedAt, now);
  // 兼容历史 state：缺少 firstSeen 时以发布时间近似首次收录时间。
  const publishedAt = toTimestamp(item.publishedAt);
  return Number.isFinite(publishedAt) ? Math.min(publishedAt, now) : Number.NaN;
}

/**
 * 取北京时间当天首次收录的资讯；凌晨数量过少时退回近 24 小时新增，
 * 仍为空时退回最近资讯，保证摘要不为空。
 */
export function buildTodayPool(items, { now = Date.now(), firstSeen } = {}) {
  const candidates = items.filter((item) => !HOT_SEARCH_SOURCE_IDS.has(item.sourceId));
  const dayStart = startOfBeijingDay(now);
  const today = candidates.filter((item) => {
    const addedAt = resolveAddedAt(item, firstSeen, now);
    return Number.isFinite(addedAt) && addedAt >= dayStart;
  });
  if (today.length >= MIN_TODAY_ITEMS) return { items: today, scope: 'today' };

  const rolling = candidates.filter((item) => {
    const addedAt = resolveAddedAt(item, firstSeen, now);
    return Number.isFinite(addedAt) && now - addedAt <= DIGEST_WINDOW_HOURS * HOUR_MS;
  });
  if (rolling.length > 0) return { items: rolling, scope: 'rolling' };
  return { items: candidates, scope: 'all' };
}

function collectTopics(pool) {
  const topicCounts = new Map();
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
    .map(({ name, count }) => ({ name, count }));
}

function cleanTitle(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^[#\d.\-•\s]+/, '')
    .trim();
}

function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** 挑选跨来源、跨分类的代表性标题，让摘要覆盖多条新增资讯而非单条。 */
function selectHighlights(pool, limit = 3) {
  const sorted = [...pool].sort((a, b) => {
    const preferredA = HIGHLIGHT_SOURCE_IDS.has(a.sourceId) ? 0 : 1;
    const preferredB = HIGHLIGHT_SOURCE_IDS.has(b.sourceId) ? 0 : 1;
    if (preferredA !== preferredB) return preferredA - preferredB;
    const chineseA = /[\u4e00-\u9fff]/.test(a.title) ? 0 : 1;
    const chineseB = /[\u4e00-\u9fff]/.test(b.title) ? 0 : 1;
    if (chineseA !== chineseB) return chineseA - chineseB;
    return (toTimestamp(b.publishedAt) || 0) - (toTimestamp(a.publishedAt) || 0);
  });
  const picked = [];
  const usedSources = new Set();
  const usedCategories = new Set();
  const page = (requireNewCategory) => {
    for (const item of sorted) {
      if (picked.length >= limit) break;
      if (usedSources.has(item.sourceId)) continue;
      if (requireNewCategory && usedCategories.has(item.category)) continue;
      const title = cleanTitle(item.title);
      if (title.length < 6) continue;
      picked.push({ item, title });
      usedSources.add(item.sourceId);
      usedCategories.add(item.category);
    }
  };
  page(true);
  page(false);
  return picked.map(({ item, title }) => ({ item, title: truncate(title, 26) }));
}

function buildSummary(pool, scope) {
  if (pool.length === 0) return '暂时还没有可汇总的新增资讯，稍后再来看看。';

  const categoryCounts = new Map();
  const sourceIds = new Set();
  for (const item of pool) {
    categoryCounts.set(item.category, (categoryCounts.get(item.category) ?? 0) + 1);
    sourceIds.add(item.sourceId);
  }
  const categories = [...categoryCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'),
  );
  const categoryText = categories
    .slice(0, 3)
    .map(([name, count]) => `${name} ${count} 条`)
    .join('、');
  const topTopics = collectTopics(pool)
    .slice(0, 3)
    .map((topic) => topic.name);
  const topicText = topTopics.length > 0 ? `，热议方向包括 ${topTopics.join('、')}` : '';
  const highlights = selectHighlights(pool);
  const highlightText =
    highlights.length > 0
      ? `。值得关注：${highlights.map((entry) => `「${entry.title}」`).join('、')}`
      : '';
  const label =
    scope === 'today' ? '今日新增' : scope === 'rolling' ? '近 24 小时新增' : '近期收录';
  const summary = `${label} ${pool.length} 条 AI 资讯，来自 ${sourceIds.size} 个来源，覆盖${categoryText}等 ${categories.length} 个分类${topicText}${highlightText}。`;
  return summary.length <= MAX_SUMMARY_LENGTH
    ? summary
    : `${summary.slice(0, MAX_SUMMARY_LENGTH - 1)}…`;
}

/** 纯规则摘要：仅基于传入的资讯池统计，不依赖外部搜索，刷新数据后自动同步。 */
export function buildRuleDigest(items, now = Date.now(), firstSeen) {
  const { items: pool, scope } = buildTodayPool(items, { now, firstSeen });
  const topics = collectTopics(pool);
  return {
    generatedAt: new Date(now).toISOString(),
    source: 'rule',
    model: null,
    scope,
    windowHours: DIGEST_WINDOW_HOURS,
    total: pool.length,
    summary: buildSummary(pool, scope),
    topics: topics.slice(0, 4),
  };
}

/**
 * 生成首页「今日摘要」：汇总当天首次收录的资讯（多条、跨分类），
 * 不调用外部搜索，避免摘要偏离本站新增数据。
 */
export async function buildDigest(items, { now = Date.now(), firstSeen } = {}) {
  return buildRuleDigest(items, now, firstSeen);
}
