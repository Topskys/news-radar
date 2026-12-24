const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);
/** 抖音 AI 技术视频允许参与今日摘要；B 站热词仍只作热搜展示。 */
const DIGEST_EXCLUDED_SOURCE_IDS = new Set(['bilibili-hot']);
const DIGEST_WINDOW_HOURS = 24;
const WEEKLY_WINDOW_HOURS = 24 * 7;
const HOUR_MS = 3_600_000;
const WEEK_MS = WEEKLY_WINDOW_HOURS * HOUR_MS;
const MAX_SUMMARY_LENGTH = 360;
const MIN_AI_SUMMARY_LENGTH = 20;
const WEEKLY_TOPICS_LIMIT = 10;
const MAX_WEEKLY_TOPIC_LENGTH = 20;
const DEFAULT_TAVILY_TIMEOUT_MS = 30_000;
const TAVILY_ENDPOINT = 'https://api.tavily.com/search';
const DIGEST_TAVILY_QUERY =
  '请使用简体中文，基于近 7 天（今日摘要聚焦过去 24 小时）的 AI 领域新闻，只输出以下固定结构，不要列表、Markdown 或额外解释：先输出今日摘要正文（不超过 300 字，一段话）；再单独一行输出「【本周热词】」，下一行输出 5-10 个本周 AI 领域热词，用中文顿号「、」分隔；不要编造，不要解释。';
/** 优先参考中文 AI 科技媒体与重点一手来源，提升摘要质量与时效性。 */
const DIGEST_DOMAINS = [
  'qbitai.com',
  'jiqizhixin.com',
  '36kr.com',
  'ifanr.com',
  'infoq.cn',
  'tmtpost.com',
  'juejin.cn',
  'techcrunch.com',
  'theverge.com',
  'openai.com',
  'anthropic.com',
  'deepmind.google',
];
const TAVILY_REJECTION_PATTERN =
  /(?:sources?\s+(?:do not|don't|did not|don't seem)|insufficient information|无法(?:确认|确定|概括|判断|提供|回答)|证据不足|没有提供.*(?:信息|新闻)|现有(?:来源|材料).{0,12}(?:没有|未|无法)|未找到.{0,8}(?:相关|足够)|cannot (?:confirm|answer|provide)|not enough (?:information|evidence))/i;
const WEEKLY_TOPIC_MARKER =
  /(?:【\s*本周热词\s*】|\[\s*本周热词\s*\]|【\s*Weekly\s*Topics\s*】|\bWeekly\s*Topics\s*[:：]|本周热词\s*[:：]|(?:^|[\r\n])\s*#{0,6}\s*本周热词(?=\s*(?:$|[\r\n:：]|[:：])))/iu;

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
  const candidates = items.filter((item) => !DIGEST_EXCLUDED_SOURCE_IDS.has(item.sourceId));
  const recent = candidates.filter((item) => {
    const addedAt = resolveAddedAt(item, firstSeen, now);
    return Number.isFinite(addedAt) && now - addedAt <= DIGEST_WINDOW_HOURS * HOUR_MS;
  });
  if (recent.length > 0) return { items: recent, scope: 'rolling' };
  return { items: candidates, scope: 'all' };
}

function countTopics(pool) {
  const topicCounts = new Map();
  for (const item of pool) {
    const text = `${item.title ?? ''} ${item.summary ?? ''}`;
    for (const topic of DIGEST_TOPICS) {
      if (topic.pattern.test(text)) {
        topicCounts.set(topic.name, (topicCounts.get(topic.name) ?? 0) + 1);
      }
    }
  }
  return topicCounts;
}

function collectTopics(pool) {
  const topicCounts = countTopics(pool);
  return DIGEST_TOPICS.map((topic, index) => ({
    name: topic.name,
    count: topicCounts.get(topic.name) ?? 0,
    index,
  }))
    .filter((topic) => topic.count > 0)
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map(({ name, count }) => ({ name, count }));
}

/**
 * 近 7 天热词统计池：排除热搜源，取近 7 天资讯；不足 10 条时退回全部候选，
 * 与前端 lib/news-curation.ts 的 buildWeeklyTopics 保持同口径。
 */
function getWeeklyPool(items, now) {
  const candidates = items.filter((item) => !HOT_SEARCH_SOURCE_IDS.has(item.sourceId));
  const weekly = candidates.filter((item) => {
    const timestamp = toTimestamp(item.publishedAt);
    return Number.isFinite(timestamp) && now - timestamp <= WEEK_MS;
  });
  return weekly.length >= 10 ? weekly : candidates;
}

/** 基于近 7 天资讯池统计本周热词，按热度排序取前 10，并带上出现次数。 */
export function buildWeeklyTopics(items, now = Date.now(), limit = WEEKLY_TOPICS_LIMIT) {
  const pool = getWeeklyPool(items, now);
  const topicCounts = countTopics(pool);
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

function cleanTitle(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^[#\d.\-•\s]+/, '')
    .trim();
}

/** 去掉抖音视频摘要里的固定前缀和互动元数据，保留视频描述正文。 */
function cleanDouyinSummary(summary) {
  const raw = String(summary ?? '');
  const parts = raw.split(' · ');
  if (parts.length <= 1) return raw.trim();
  const contentIndex = parts.findIndex(
    (part, index) =>
      index > 0 && !/^(?:作者|热度|点赞|评论|收藏|分享|时长)(?:\s|$)/u.test(part.trim()),
  );
  return contentIndex >= 0 ? parts.slice(contentIndex).join(' · ').trim() : '';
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
      gist: extractGist(
        entry.item.sourceId === 'douyin-hot'
          ? cleanDouyinSummary(entry.item.summary)
          : entry.item.summary,
        entry.title,
      ),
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
  const weeklyTopics = buildWeeklyTopics(items, now);
  return {
    generatedAt: new Date(now).toISOString(),
    source: 'rule',
    model: null,
    scope,
    windowHours: DIGEST_WINDOW_HOURS,
    total: pool.length,
    summary: buildSummary(pool, scope),
    topics: topics.slice(0, 4),
    weeklyTopics,
  };
}

function stripWeeklyMarkerSection(text) {
  const value = String(text ?? '');
  const match = WEEKLY_TOPIC_MARKER.exec(value);
  if (!match) return value;
  return value.slice(0, match.index);
}

/** 清理 AI 摘要中的 Markdown、标记与可能残留的「本周热词」段落。 */
function cleanAiSummary(value) {
  let text = String(value ?? '');
  text = text.replace(/```[a-zA-Z0-9_-]*\s*/g, ' ').replace(/```/g, ' ');
  text = stripWeeklyMarkerSection(text);
  text = text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*(?:[-*+•]|\d+[.)、])\s+/gm, '');
  text = cleanText(text);
  return text
    .replace(/^(?:【\s*今日摘要\s*】|\[\s*今日摘要\s*\]|今日摘要\s*[:：]?|摘要\s*[:：]?)\s*/u, '')
    .trim();
}

function cleanTopicName(value) {
  let name = String(value ?? '')
    .replace(/^[\s>|]+/u, '')
    .replace(/^(?:(?:\d{1,2}[.)、]|[-*+•·]|#{1,6})\s*)+/u, '')
    .replace(/^["'“”‘’`*_]+|["'“”‘’`*_]+$/gu, '')
    .trim();
  // 去掉「Agent：说明」形式的解释尾巴。
  name = name.replace(/[:：].*$/u, '').trim();
  name = name
    .replace(/^[\[【(（]|[\]】)）]$/gu, '')
    .replace(/[。；;，,、\s]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  return name;
}

function parseTopicList(raw) {
  const result = [];
  const push = (value) => {
    const name = cleanTopicName(value);
    if (!name || name.length > MAX_WEEKLY_TOPIC_LENGTH) return;
    if (!/[\p{L}\p{N}]/u.test(name)) return;
    if (/^(?:暂无|无|none|null|n\/a)$/i.test(name)) return;
    result.push(name);
  };
  const pushString = (value) => {
    for (const part of String(value ?? '').split(/[,，、;；|]+/)) push(part);
  };
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (entry && typeof entry === 'object') {
        push(entry.name ?? entry.topic ?? entry.word ?? entry.title ?? '');
      } else {
        pushString(entry);
      }
    }
    return result;
  }
  if (typeof raw === 'string') {
    for (const line of raw.split(/[\r\n]+/)) {
      if (line.trim()) pushString(line);
    }
  }
  return result;
}

function tryParseJsonObject(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const unfenced = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const candidates = [unfenced];
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start >= 0 && end > start && (start !== 0 || end !== unfenced.length - 1)) {
    candidates.push(unfenced.slice(start, end + 1));
  }
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // 尝试下一种候选
    }
  }
  return null;
}

/** 解析 Tavily answer：兼容 JSON 与带「本周热词」分隔标记的文本；缺少标记时保留摘要。 */
function parseTavilyAnswer(content) {
  const raw = Array.isArray(content)
    ? content.map((part) => (typeof part === 'string' ? part : (part?.text ?? ''))).join('')
    : String(content ?? '');
  if (!raw.trim()) return null;

  const parsed = tryParseJsonObject(raw);
  if (parsed) {
    let summary = parsed.summary ?? parsed['今日摘要'] ?? parsed.todaySummary ?? '';
    if (typeof summary !== 'string') summary = '';
    const weeklyRaw = parsed.weeklyTopics ?? parsed.weekly_topics ?? parsed['本周热词'] ?? [];
    let weeklyTopics = parseTopicList(weeklyRaw);
    const marker = WEEKLY_TOPIC_MARKER.exec(summary);
    if (marker) {
      const tail = summary.slice(marker.index + marker[0].length);
      summary = summary.slice(0, marker.index);
      if (weeklyTopics.length === 0) weeklyTopics = parseTopicList(tail);
    }
    if (summary.trim()) return { summary, weeklyTopics };
    return null;
  }

  const marker = WEEKLY_TOPIC_MARKER.exec(raw);
  if (marker && marker.index > 0) {
    return {
      summary: raw.slice(0, marker.index),
      weeklyTopics: parseTopicList(raw.slice(marker.index + marker[0].length)),
    };
  }
  // 看起来像 JSON 却无法解析时按格式异常处理，避免把原始 JSON 当成摘要。
  if (/^\s*[{[]/.test(raw)) return null;
  return { summary: raw, weeklyTopics: [] };
}

/** 用规则词典在近 7 天资讯池中的匹配数回填热词出现次数，未匹配时至少为 1。 */
function backfillWeeklyTopicCounts(names, items, now) {
  const pool = getWeeklyPool(items, now);
  const topicCounts = countTopics(pool);
  const texts = pool.map((item) => `${item.title ?? ''} ${item.summary ?? ''}`.toLowerCase());
  const seen = new Set();
  const resolved = [];
  for (const rawName of names) {
    const name = cleanTopicName(rawName ?? '');
    if (!name || name.length > MAX_WEEKLY_TOPIC_LENGTH) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const dictionaryTopic = DIGEST_TOPICS.find((entry) => entry.name.toLowerCase() === key);
    let count = 0;
    if (dictionaryTopic) {
      count = topicCounts.get(dictionaryTopic.name) ?? 0;
    } else {
      count = texts.reduce((total, text) => total + (text.includes(key) ? 1 : 0), 0);
    }
    resolved.push({ name, count: Math.max(1, count) });
    if (resolved.length >= WEEKLY_TOPICS_LIMIT) break;
  }
  return resolved.sort((a, b) => b.count - a.count);
}

function buildTavilyQuery(items) {
  const videos = (Array.isArray(items) ? items : [])
    .filter((item) => item?.sourceId === 'douyin-hot')
    .slice(0, 4);
  if (videos.length === 0) return DIGEST_TAVILY_QUERY;
  const clues = videos
    .map((item) => {
      const title = cleanTitle(item.title);
      const desc = shorten(cleanDouyinSummary(item.summary), 30);
      return desc ? `${title}（${desc}）` : title;
    })
    .filter(Boolean)
    .join('；');
  if (!clues) return DIGEST_TAVILY_QUERY;
  return `${DIGEST_TAVILY_QUERY} 可参考以下本地抓取的抖音 AI 技术热门视频线索（若与今日 AI 主题相关可纳入摘要）：${clues}`;
}

/** 调用 Tavily Search API 获取同时包含今日摘要与本周热词的 answer（只发一次请求，不重试）。 */
async function requestTavilyAnswer({ apiKey, env, fetchImpl, timeoutMs, items }) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('fetch 不可用');
  const envTimeout = Number(env?.DIGEST_TAVILY_TIMEOUT_MS);
  const effectiveTimeout =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : Number.isFinite(envTimeout) && envTimeout > 0
        ? envTimeout
        : DEFAULT_TAVILY_TIMEOUT_MS;

  const response = await doFetch(TAVILY_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      query: buildTavilyQuery(items),
      topic: 'news',
      days: 7,
      search_depth: 'advanced',
      max_results: 8,
      include_answer: 'advanced',
      include_domains: DIGEST_DOMAINS,
      include_domains_mode: 'prefer',
    }),
    signal: AbortSignal.timeout(effectiveTimeout),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = data?.error?.message || data?.detail?.error || `HTTP ${response.status}`;
    throw new Error(`Tavily ${message}`);
  }
  const answer = data?.answer;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Tavily 未返回有效内容');
  return answer;
}

/**
 * 生成首页「今日摘要」与「本周热词」：通过 Tavily Search（include_answer=advanced）
 * 单次请求同时生成两者，并切割 answer；未配置 Key、失败或返回无效时回退规则摘要。
 */
export async function buildDigest(
  items,
  { now = Date.now(), firstSeen, env = process.env, fetchImpl, timeoutMs } = {},
) {
  const rule = buildRuleDigest(items, now, firstSeen);
  const { items: pool } = buildRecentNewPool(items, { now, firstSeen });
  if (pool.length === 0) return rule;
  const apiKey = String(env?.TAVILY_API_KEY || env?.NEXT_PUBLIC_TAVILY_API_KEY || '').trim();
  if (!apiKey) return rule;

  try {
    const answer = await requestTavilyAnswer({ apiKey, env, fetchImpl, timeoutMs, items });
    const parsed = parseTavilyAnswer(answer);
    if (!parsed) throw new Error('Tavily 返回内容无法解析');

    const summary = cleanAiSummary(parsed.summary);
    const chineseChars = (summary.match(/[\u4e00-\u9fff]/g) ?? []).length;
    if (!isChineseText(summary) || chineseChars < 6) throw new Error('Tavily 未返回中文摘要');
    if (summary.length < MIN_AI_SUMMARY_LENGTH) throw new Error('Tavily 返回的摘要过短');
    if (TAVILY_REJECTION_PATTERN.test(summary)) throw new Error('Tavily 未找到足够的当日资讯');
    const finalSummary =
      summary.length <= MAX_SUMMARY_LENGTH ? summary : shorten(summary, MAX_SUMMARY_LENGTH - 1);

    const backfilled =
      parsed.weeklyTopics.length > 0
        ? backfillWeeklyTopicCounts(parsed.weeklyTopics, items, now)
        : [];
    const weeklyTopics = backfilled.length > 0 ? backfilled : buildWeeklyTopics(items, now);
    return { ...rule, source: 'ai', model: 'Tavily', summary: finalSummary, weeklyTopics };
  } catch (error) {
    console.warn(
      '[digest] Tavily 摘要生成失败，已回退规则摘要:',
      error instanceof Error ? error.message : String(error),
    );
    return rule;
  }
}
