import path from 'node:path';
import { buildEmailDigestWithAi } from './email-summary.mjs';

const DEFAULT_LIMIT = 10;
const MAX_AI_CANDIDATES = 60;
const RECENT_SHORTLIST_SIZE = 20;
const HOUR_MS = 3_600_000;

/** 与 scripts/lib/digest.mjs 保持一致的来源权重，用于无模型时的规则排序。 */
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

const IMPORTANCE_PATTERN =
  /(?:发布|推出|上线|开源|融资|收购|宣布|突破|获批|上市|合作|投资|芯片|模型|智能体|agent|openai|anthropic|gemini|deepseek|claude|gpt|llama|qwen|nvidia|英伟达)/i;

function toTimestamp(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string' || !value.trim()) return Number.NaN;
  return Date.parse(value);
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}

function normalizeLimit(limit, total) {
  const requested = Number(limit);
  const safe = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : DEFAULT_LIMIT;
  return Math.max(1, Math.min(total, safe));
}

function scoreCandidate(item, maxTimestamp) {
  let score = 0;
  const sourceId = String(item?.sourceId ?? '');
  if (HIGHLIGHT_SOURCE_IDS.has(sourceId)) score += 40;
  else if (EDITORIAL_SOURCE_IDS.has(sourceId)) score += 8;
  if (sourceId === 'bilibili-hot') score -= 20;

  if (item?.lang === 'zh') score += 4;

  const keywords = Array.isArray(item?.keywords) ? item.keywords : [];
  score += Math.min(3, keywords.length) * 4;

  const title = String(item?.title ?? '').trim();
  const summary = String(item?.summary ?? '').trim();
  if (title.length >= 10 && title.length <= 48) score += 4;
  else if (title.length < 6) score -= 10;

  if (summary.length >= 40) score += 8;
  else if (summary.length >= 20) score += 4;
  else if (!summary) score -= 4;

  if (IMPORTANCE_PATTERN.test(`${title} ${summary}`)) score += 8;

  const timestamp = toTimestamp(item?.publishedAt);
  if (Number.isFinite(timestamp) && Number.isFinite(maxTimestamp)) {
    const deltaHours = Math.max(0, (maxTimestamp - timestamp) / HOUR_MS);
    if (deltaHours <= 6) score += 30;
    else if (deltaHours <= 24) score += 18;
    else if (deltaHours <= 48) score += 10;
    else if (deltaHours <= 96) score += 4;
  }
  return score;
}

function rankCandidates(candidates) {
  const list = Array.isArray(candidates) ? candidates : [];
  const timestamps = list
    .map((item) => toTimestamp(item?.publishedAt))
    .filter((value) => Number.isFinite(value));
  const maxTimestamp = timestamps.length > 0 ? Math.max(...timestamps) : Number.NaN;
  return list.map((item, index) => ({
    item,
    index,
    timestamp: toTimestamp(item?.publishedAt),
    score: scoreCandidate(item, maxTimestamp),
  }));
}

function compareRanked(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  const aTime = Number.isFinite(a.timestamp) ? a.timestamp : 0;
  const bTime = Number.isFinite(b.timestamp) ? b.timestamp : 0;
  if (bTime !== aTime) return bTime - aTime;
  return a.index - b.index;
}

/** 规则排序：来源权重、关键词命中、内容充实度与时效性综合评分。 */
export function selectByRule(candidates, limit = DEFAULT_LIMIT) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length === 0) return [];
  const effectiveLimit = normalizeLimit(limit, list.length);
  return rankCandidates(list)
    .sort(compareRanked)
    .slice(0, effectiveLimit)
    .map((entry) => entry.item);
}

/**
 * 免费模型单次 prompt 不宜过大：候选超过 60 条时，保留最新 20 条，
 * 再用规则评分补足到 60 条，确保最近重要资讯不会丢失。
 */
export function buildAiShortlist(candidates, maxCandidates = MAX_AI_CANDIDATES) {
  const list = Array.isArray(candidates) ? candidates : [];
  const cap = Math.max(1, Number(maxCandidates) || MAX_AI_CANDIDATES);
  if (list.length <= cap) return [...list];
  const ranked = rankCandidates(list);
  const picked = new Map();
  const add = (entry) => {
    if (picked.size < cap && !picked.has(entry.index)) picked.set(entry.index, entry);
  };
  const latest = [...ranked]
    .sort((a, b) => {
      const aTime = Number.isFinite(a.timestamp) ? a.timestamp : 0;
      const bTime = Number.isFinite(b.timestamp) ? b.timestamp : 0;
      if (bTime !== aTime) return bTime - aTime;
      return compareRanked(a, b);
    })
    .slice(0, Math.min(RECENT_SHORTLIST_SIZE, cap));
  latest.forEach(add);
  [...ranked].sort(compareRanked).forEach(add);
  return [...picked.values()].sort(compareRanked).map((entry) => entry.item);
}

function originalSummary(item) {
  return String(item?.summary ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function ruleReason(item) {
  if (HIGHLIGHT_SOURCE_IDS.has(String(item?.sourceId ?? ''))) {
    return '来自重点来源，时效性与重要性靠前';
  }
  const keywords = Array.isArray(item?.keywords) ? item.keywords : [];
  if (keywords.length > 0) return '命中关注关键词，时效性靠前';
  return '按时效性与来源权重综合排序入选';
}

function buildRuleIntro(selected, totalCandidates) {
  if (selected.length === 0) return '';
  const sources = new Set(
    selected.map((entry) => String(entry.item?.sourceName ?? '').trim()).filter(Boolean),
  );
  const sourceNote = sources.size > 1 ? `，覆盖 ${sources.size} 个来源` : '';
  return `从 ${totalCandidates} 篇待推送资讯中按来源权重、时效性与主题相关性精选出 ${selected.length} 篇${sourceNote}，以下为今日值得关注的要点。`;
}

/** 无可用模型或 AI 失败时的规则回退：按规则排序，保留原文摘要。 */
export function buildRuleEmailDigest(candidates, limit = DEFAULT_LIMIT, options = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length === 0) {
    return {
      curatedBy: 'rule',
      status: 'empty',
      provider: null,
      model: null,
      intro: '',
      selected: [],
      fromCache: 0,
      generated: 0,
      totalCandidates: 0,
    };
  }
  const effectiveLimit = normalizeLimit(limit, list.length);
  const selectedItems = selectByRule(list, effectiveLimit);
  return {
    curatedBy: 'rule',
    status: options.status ?? (options.error ? 'fallback' : 'skipped'),
    provider: null,
    model: null,
    intro: buildRuleIntro(
      selectedItems.map((item) => ({ item })),
      list.length,
    ),
    selected: selectedItems.map((item) => ({
      item,
      summary: originalSummary(item),
      reason: ruleReason(item),
    })),
    fromCache: 0,
    generated: 0,
    totalCandidates: list.length,
    ...(options.error ? { error: options.error } : {}),
  };
}

/** 生成邮件精选内容：AI 成功则用 AI 挑选与撰写，失败时自动回退规则排序与原文摘要。 */
export async function prepareEmailDigest(
  candidates,
  env = process.env,
  limit = DEFAULT_LIMIT,
  options = {},
) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length === 0) {
    return {
      curatedBy: 'rule',
      status: 'empty',
      provider: null,
      model: null,
      intro: '',
      selected: [],
      fromCache: 0,
      generated: 0,
      totalCandidates: 0,
    };
  }
  const runtimeEnv = env || process.env;
  const effectiveLimit = normalizeLimit(limit, list.length);
  const shortlist = buildAiShortlist(list);
  const cachePath =
    String(runtimeEnv.EMAIL_SUMMARY_CACHE_PATH || '').trim() ||
    path.join(process.cwd(), 'data/email-summary-cache.json');

  let aiResult;
  try {
    aiResult = await buildEmailDigestWithAi(shortlist, {
      env: runtimeEnv,
      limit: effectiveLimit,
      cachePath,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(Number.isFinite(options.timeoutMs) ? { timeoutMs: options.timeoutMs } : {}),
    });
  } catch (error) {
    return buildRuleEmailDigest(list, effectiveLimit, {
      error: formatError(error),
      status: 'fallback',
    });
  }

  if (aiResult.status === 'ok' && Array.isArray(aiResult.items) && aiResult.items.length > 0) {
    const selected = aiResult.items
      .map((entry) => {
        const item = shortlist[entry.index];
        if (!item) return null;
        return {
          item,
          summary: String(entry.summary ?? '').trim() || originalSummary(item),
          reason: String(entry.reason ?? '').trim(),
        };
      })
      .filter(Boolean)
      .slice(0, effectiveLimit);
    if (selected.length > 0) {
      return {
        curatedBy: 'ai',
        status: 'ok',
        provider: aiResult.provider,
        model: aiResult.model,
        intro: String(aiResult.intro ?? '').trim() || buildRuleIntro(selected, list.length),
        selected,
        fromCache: aiResult.fromCache ?? 0,
        generated: aiResult.generated ?? 0,
        totalCandidates: list.length,
        shortlistSize: shortlist.length,
      };
    }
  }

  return buildRuleEmailDigest(list, effectiveLimit, {
    ...(aiResult.error ? { error: aiResult.error } : {}),
    status: aiResult.status === 'skipped' ? 'skipped' : 'fallback',
  });
}
