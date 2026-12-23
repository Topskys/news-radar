const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);
const DIGEST_WINDOW_HOURS = 24;
const HOUR_MS = 3_600_000;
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

/** 编辑类来源在内容综述中优先于个人专栏与社交动态。 */
const EDITORIAL_SOURCE_IDS = new Set([
  'openai',
  'anthropic',
  'deepmind',
  'huggingface',
  'google-ai',
  'github-ai',
  'techcrunch-ai',
  'verge-ai',
  'ars-ai',
  'venturebeat-ai',
  'wired-ai',
  'the-decoder',
  'infoq-cn',
  'qbitai',
  'jiqizhixin',
  '36kr',
  'tmtpost',
  'meituan-tech',
  'simon-willison',
  'semianalysis',
  'lwn',
]);

function toTimestamp(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string' || !value.trim()) return Number.NaN;
  return Date.parse(value);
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
 * 取过去 24 小时内首次收录的资讯；缺少 firstSeen 时以发布时间近似。
 * 若窗口内为空则退回最近资讯，保证摘要不为空。
 */
export function buildRecentNewPool(items, { now = Date.now(), firstSeen } = {}) {
  const candidates = items.filter((item) => !HOT_SEARCH_SOURCE_IDS.has(item.sourceId));
  const recent = candidates.filter((item) => {
    const addedAt = resolveAddedAt(item, firstSeen, now);
    return Number.isFinite(addedAt) && now - addedAt <= DIGEST_WINDOW_HOURS * HOUR_MS;
  });
  if (recent.length > 0) return { items: recent, scope: 'rolling' };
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

function isChineseText(value) {
  return /[\u4e00-\u9fff]/.test(value);
}

/** 清理摘要里的链接、社交互动数据和公众号推广尾巴，只保留正文信息。 */
function cleanText(value) {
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

function shorten(text, max) {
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

/** 一句摘要与标题的字面重合度，用来剔除只复述标题的句子。 */
function titleOverlap(sentence, title) {
  const compact = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const source = compact(title);
  const target = compact(sentence);
  if (source.length < 2 || target.length < 2) return 0;
  const grams = new Set();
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

/** 从资讯摘要中提取内容要点；缺少有效摘要或只是复述标题时返回空串。 */
function extractGist(rawSummary, title) {
  const text = cleanText(rawSummary);
  if (!text) return '';
  let candidate = text;
  if (candidate.startsWith(title)) {
    candidate = candidate.slice(title.length).replace(/^[\s：:，,。.!！?？—\-]+/u, '');
  }
  if (candidate.length < 12) return '';
  // 去掉「本文分享在……：」这类引语，保留冒号后的正文要点。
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
  const fresh = sentences.filter((sentence) => titleOverlap(sentence, title) < 0.6);
  const picked = fresh.length > 0 ? fresh : sentences;
  let gist = picked[0] ?? candidate;
  if (gist.length < 26 && picked[1] && titleOverlap(picked[1], title) < 0.6) {
    gist = `${gist}${picked[1]}`;
  }
  return gist;
}

function storyKey(title) {
  return title.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function storyScore(entry) {
  let score = 0;
  if (HIGHLIGHT_SOURCE_IDS.has(entry.item.sourceId)) score += 40;
  if (EDITORIAL_SOURCE_IDS.has(entry.item.sourceId)) score += 6;
  if (isChineseText(entry.title)) score += 20;
  if (entry.title.length >= 10 && entry.title.length <= 44) score += 5;
  if (entry.gist && isChineseText(entry.gist)) {
    if (entry.gist.length >= 28) score += 28;
    else if (entry.gist.length >= 22) score += 12;
    else if (entry.gist.length < 18) score -= 6;
    if (/[？?]\s*$/u.test(entry.gist)) score -= 10;
  }
  if (/(?:发布|推出|上线|开源|融资|收购|宣布|突破|获批|上市|合作|投资)/u.test(entry.title)) {
    score += 8;
  }
  return score;
}

/** 挑选多条跨来源、内容充实的资讯，并提取标题与摘要要点。 */
function selectStories(pool, limit = 3) {
  const ranked = pool
    .map((item) => ({ item, title: cleanTitle(item.title) }))
    .filter(({ title }) => title.length >= 6)
    .map((entry) => ({
      ...entry,
      gist: extractGist(entry.item.summary, entry.title),
    }))
    .map((entry) => ({ ...entry, score: storyScore(entry) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (toTimestamp(b.item.publishedAt) || 0) - (toTimestamp(a.item.publishedAt) || 0);
    });

  const picked = [];
  const sourceUsage = new Map();
  const usedTitles = new Set();
  const pick = (requireNewSource) => {
    for (const entry of ranked) {
      if (picked.length >= limit) break;
      const sourceCount = sourceUsage.get(entry.item.sourceId) ?? 0;
      if (requireNewSource && sourceCount >= 1) continue;
      if (sourceCount >= 2) continue;
      const key = storyKey(entry.title);
      if (usedTitles.has(key)) continue;
      picked.push({ title: shorten(entry.title, 48), gist: entry.gist });
      sourceUsage.set(entry.item.sourceId, sourceCount + 1);
      usedTitles.add(key);
    }
  };
  pick(true);
  pick(false);
  return picked;
}

function buildSummary(pool, scope) {
  if (pool.length === 0) return '暂时还没有可汇总的新增资讯，稍后再来看看。';

  const stories = selectStories(pool);
  if (stories.length === 0) return '暂时还没有可汇总的新增资讯，稍后再来看看。';

  const entries = stories.map(({ title, gist }) => {
    const gistLimit = 105 - title.length;
    if (!gist || title.length > 42 || gistLimit < 16) return title;
    return `${title}——${shorten(gist, gistLimit)}`;
  });
  const intro =
    scope === 'rolling' ? '过去 24 小时，AI 领域的主要动态包括：' : '近期，AI 领域的主要动态包括：';
  const summary = `${intro}${entries.join('；')}。`;
  return summary.length <= MAX_SUMMARY_LENGTH
    ? summary
    : `${summary.slice(0, MAX_SUMMARY_LENGTH - 1).trimEnd()}…`;
}

/** 纯规则摘要：仅基于传入的资讯池统计，不依赖外部搜索，刷新数据后自动同步。 */
export function buildRuleDigest(items, now = Date.now(), firstSeen) {
  const { items: pool, scope } = buildRecentNewPool(items, { now, firstSeen });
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
 * 生成首页「今日摘要」：汇总过去 24 小时内首次收录的资讯（多条、跨分类），
 * 不调用外部搜索，避免摘要偏离本站新增数据。
 */
export async function buildDigest(items, { now = Date.now(), firstSeen } = {}) {
  return buildRuleDigest(items, now, firstSeen);
}
