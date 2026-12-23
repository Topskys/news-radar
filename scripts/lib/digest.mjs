const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);
const DIGEST_WINDOW_HOURS = 24;
const HOUR_MS = 3_600_000;
const TAVILY_ENDPOINT = 'https://api.tavily.com/search';
const MAX_SUMMARY_LENGTH = 360;

const DIGEST_QUERY =
  '请务必使用简体中文回答：过去24小时 AI 领域最重要的新闻有哪些？用不超过150字的一段中文概括核心事件和趋势，不要使用列表或 Markdown。';

/** 优先参考中文 AI 科技媒体，提升中文摘要质量与时效性。 */
const DIGEST_DOMAINS = [
  'qbitai.com',
  'jiqizhixin.com',
  '36kr.com',
  'ifanr.com',
  'infoq.cn',
  'tmtpost.com',
  'juejin.cn',
];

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

function recentPool(items, now) {
  const candidates = items.filter((item) => !HOT_SEARCH_SOURCE_IDS.has(item.sourceId));
  const recent = candidates.filter((item) => {
    const timestamp = Date.parse(item.publishedAt);
    return Number.isFinite(timestamp) && now - timestamp <= DIGEST_WINDOW_HOURS * HOUR_MS;
  });
  return recent.length >= 10 ? recent : candidates;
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

/** 纯规则摘要：Tavily 未配置、限流或返回异常时使用。 */
export function buildRuleDigest(items, now = Date.now()) {
  const pool = recentPool(items, now);
  const base = {
    generatedAt: new Date(now).toISOString(),
    source: 'rule',
    model: null,
    windowHours: DIGEST_WINDOW_HOURS,
    total: pool.length,
  };
  if (pool.length === 0) {
    return { ...base, summary: '暂时还没有可汇总的资讯，稍后再来看看。', topics: [] };
  }

  const categoryCounts = new Map();
  for (const item of pool) {
    categoryCounts.set(item.category, (categoryCounts.get(item.category) ?? 0) + 1);
  }
  const categories = [...categoryCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'),
  );
  const topics = collectTopics(pool);
  const categoryText = categories
    .slice(0, 3)
    .map(([name, count]) => `${name} ${count} 条`)
    .join('、');
  const topTopics = topics.slice(0, 3).map((topic) => topic.name);
  const topicText = topTopics.length > 0 ? `热门话题集中在 ${topTopics.join('、')} 等方向。` : '';
  const summary = `近 ${DIGEST_WINDOW_HOURS} 小时共收录 ${pool.length} 条 AI 资讯，其中${categoryText}。${topicText}`;

  return { ...base, summary, topics: topics.slice(0, 4) };
}

function cleanSummary(value) {
  let text = String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/^\s*[-*•]\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  text = text.replace(/^(?:AI\s*摘要|今日摘要|摘要)\s*[:：]\s*/i, '').trim();
  if (text.length > MAX_SUMMARY_LENGTH) {
    const sliced = text.slice(0, MAX_SUMMARY_LENGTH);
    const lastStop = Math.max(
      sliced.lastIndexOf('。'),
      sliced.lastIndexOf('！'),
      sliced.lastIndexOf('？'),
    );
    text = lastStop >= 40 ? sliced.slice(0, lastStop + 1) : sliced;
  }
  return text.replace(/^["'「『]|["'」』]$/g, '').trim();
}

function validateSummary(value) {
  const summary = cleanSummary(value);
  if (summary.length < 20) throw new Error('Tavily 返回的摘要过短');
  if (!/[\u4e00-\u9fff]/.test(summary)) throw new Error('Tavily 未返回中文摘要');
  if (
    /(?:sources?\s+(?:do not|don't|did not|don't seem)|insufficient information|无法(?:确认|确定|概括|判断)|证据不足|没有提供.*(?:信息|新闻)|现有(?:来源|材料).{0,12}(?:没有|未|无法))/i.test(
      summary,
    )
  ) {
    throw new Error('Tavily 未找到足够的当日资讯');
  }
  return summary;
}

async function requestTavilySummary({ apiKey, fetchImpl = fetch }) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  else headers['X-Tavily-Access-Mode'] = 'keyless';

  const response = await fetchImpl(TAVILY_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query: DIGEST_QUERY,
      topic: 'news',
      days: 1,
      search_depth: 'advanced',
      max_results: 6,
      include_answer: 'advanced',
      include_domains: DIGEST_DOMAINS,
      include_domains_mode: 'prefer',
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const data = await response.json();
  if (!response.ok) {
    const message = data?.error?.message || data?.detail?.error || `HTTP ${response.status}`;
    throw new Error(`Tavily ${message}`);
  }
  return validateSummary(data?.answer);
}

/**
 * 生成首页「今日摘要」：统一通过 Tavily Search（include_answer=advanced）获取 AI 摘要，
 * 未配置 Key、限流或返回异常时回退到纯规则摘要，不阻塞聚合流程。
 */
export async function buildDigest(
  items,
  { now = Date.now(), env = process.env, logger = console, fetchImpl = fetch } = {},
) {
  const rule = buildRuleDigest(items, now);
  const pool = recentPool(items, now);
  if (pool.length === 0) return rule;

  const apiKey = String(env.TAVILY_API_KEY || env.NEXT_PUBLIC_TAVILY_API_KEY || '').trim();
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const summary = await requestTavilySummary({ apiKey, fetchImpl });
      return {
        ...rule,
        generatedAt: new Date(now).toISOString(),
        source: 'ai',
        model: 'Tavily',
        summary,
      };
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      // 限流、额度或鉴权错误重试无意义，直接回退。
      if (/429|rate|quota|credit|unauthor|forbidden|401|403/i.test(message)) break;
    }
  }
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  logger?.warn?.(`[digest] Tavily 摘要生成失败，已回退规则摘要: ${message}`);
  return rule;
}
