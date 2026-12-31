import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { selectNvidiaModels, selectOpenRouterFreeModels } from './email-summary.mjs';

const DEFAULT_LIMIT = 20;
const GITHUB_API_TIMEOUT_MS = 15_000;
const GITHUB_API_CONCURRENCY = 4;
const METADATA_TTL_MS = 12 * 60 * 60 * 1000;
const CACHE_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const DEFAULT_AI_TIMEOUT_MS = 30_000;
const AI_BATCH_SIZE = 8;
const MAX_MODEL_ATTEMPTS = 4;
const MAX_INTRO_LENGTH = 140;
const MAX_SENTENCES = 2;
const FALLBACK_DESCRIPTION_LENGTH = 160;

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const OPENROUTER_HEADERS = {
  'HTTP-Referer': 'https://topskys.github.io/news-radar',
  'X-Title': 'News Radar',
};

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const CJK_PATTERN = /[\u3400-\u9fff]/u;
const ARRAY_WRAPPER_KEYS = [
  'summaries',
  'intros',
  'introductions',
  'items',
  'data',
  'repos',
  'repositories',
  'results',
  'result',
  'output',
  'list',
  'ranking',
];
const INTRO_FIELD_KEYS = [
  'summary',
  'intro',
  'introduction',
  'description',
  'text',
  'content',
  'zh',
  'cn',
];
const REPO_FIELD_KEYS = ['repo', 'repository', 'fullName', 'full_name', 'name', 'id'];

const INTRO_SYSTEM_PROMPT =
  '你是一名严谨的中文科技媒体编辑，只根据给定的 GitHub 仓库事实撰写中文简介，不编造未提供的信息。';

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toValidDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : new Date();
}

function toCount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function truncateText(value, maxLength) {
  const text = String(value ?? '').trim();
  if (!maxLength || text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (match, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(/&#(\d+);/g, (match, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function cleanRssText(value) {
  const stripped = String(value ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(stripped)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRepoRef(item) {
  const candidates = [];
  const title = String(item?.title ?? '').trim();
  if (title) candidates.push(title);
  const link = String(item?.link ?? item?.url ?? '').trim();
  if (link) {
    try {
      const url = new URL(link);
      if (/(^|\.)github\.com$/i.test(url.hostname)) {
        const segments = url.pathname.split('/').filter(Boolean);
        if (segments.length >= 2) {
          candidates.push(`${decodeURIComponent(segments[0])}/${decodeURIComponent(segments[1])}`);
        }
      }
    } catch {
      // 链接无效时只尝试标题
    }
  }

  for (const candidate of candidates) {
    const cleaned = candidate
      .split(/[?#]/)[0]
      .replace(/\.git$/i, '')
      .replace(/^\/+|\/+$/g, '');
    const parts = cleaned.split('/');
    if (parts.length !== 2) continue;
    const [owner, repo] = parts;
    if (!OWNER_PATTERN.test(owner) || !REPO_PATTERN.test(repo)) continue;
    if (repo === '.' || repo === '..') continue;
    return { owner, repo, fullName: `${owner}/${repo}`, key: `${owner}/${repo}`.toLowerCase() };
  }
  return null;
}

function normalizeRepoKey(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  return parseRepoRef({ title: raw })?.key ?? parseRepoRef({ link: raw })?.key ?? null;
}

function normalizeTrendingItems(trendingItems, limit) {
  const max =
    Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : DEFAULT_LIMIT;
  const list = Array.isArray(trendingItems) ? trendingItems : [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (result.length >= max) break;
    const ref = parseRepoRef(item);
    if (!ref || seen.has(ref.key)) continue;
    seen.add(ref.key);
    result.push({
      ...ref,
      rssSummary: cleanRssText(item?.summary),
      link: `https://github.com/${ref.owner}/${ref.repo}`,
    });
  }
  return result;
}

function emptyCache() {
  return { version: 1, updatedAt: null, repos: {} };
}

async function loadCache(cachePath) {
  if (!cachePath) return emptyCache();
  try {
    const parsed = JSON.parse(await readFile(cachePath, 'utf8'));
    if (!isPlainObject(parsed)) return emptyCache();
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      repos: isPlainObject(parsed.repos) ? parsed.repos : {},
    };
  } catch {
    return emptyCache();
  }
}

async function saveCache(cachePath, cache) {
  if (!cachePath) return;
  await mkdir(path.dirname(cachePath), { recursive: true });
  await writeFile(cachePath, `${JSON.stringify(cache, null, 2)}\n`);
}

function normalizeStoredMetadata(raw) {
  if (!isPlainObject(raw)) return null;
  return {
    description:
      typeof raw.description === 'string' ? raw.description.replace(/\s+/g, ' ').trim() : '',
    language: typeof raw.language === 'string' ? raw.language.trim() : '',
    stars: toCount(raw.stars),
    forks: toCount(raw.forks),
    topics: Array.isArray(raw.topics)
      ? raw.topics.map((topic) => String(topic).trim()).filter(Boolean)
      : [],
    htmlUrl: typeof raw.htmlUrl === 'string' ? raw.htmlUrl.trim() : '',
    fetchedAt: typeof raw.fetchedAt === 'string' ? raw.fetchedAt : '',
  };
}

function fetchHeaders(extra = {}) {
  return {
    'User-Agent': 'news-radar',
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

async function fetchRepoMetadata(ref, { env, fetchImpl, nowIso }) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('fetch 不可用');
  const token = String(env?.GITHUB_TOKEN ?? '').trim();
  const url = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const response = await doFetch(url, {
    headers: fetchHeaders(token ? { Authorization: `Bearer ${token}` } : {}),
    signal: AbortSignal.timeout(GITHUB_API_TIMEOUT_MS),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object'
        ? data.message || `HTTP ${response.status}`
        : `HTTP ${response.status}`;
    const error = new Error(`${ref.fullName}: ${String(message).slice(0, 160)}`);
    error.status = response.status;
    throw error;
  }
  if (!isPlainObject(data)) throw new Error(`${ref.fullName}: 响应无效`);
  return {
    description:
      typeof data.description === 'string' ? data.description.replace(/\s+/g, ' ').trim() : '',
    language: typeof data.language === 'string' ? data.language.trim() : '',
    stars: toCount(data.stargazers_count),
    forks: toCount(data.forks_count),
    topics: Array.isArray(data.topics)
      ? data.topics
          .map((topic) => String(topic).trim())
          .filter(Boolean)
          .slice(0, 12)
      : [],
    htmlUrl: typeof data.html_url === 'string' ? data.html_url.trim() : '',
    fetchedAt: nowIso,
  };
}

async function resolveMetadata(ref, entry, { env, nowMs, nowIso, fetchImpl }) {
  const cachedRaw = isPlainObject(entry?.metadata) ? entry.metadata : null;
  const cached = cachedRaw ? normalizeStoredMetadata(cachedRaw) : null;
  const fetchedMs = cached ? Date.parse(cached.fetchedAt) : Number.NaN;
  if (cached && Number.isFinite(fetchedMs) && nowMs - fetchedMs < METADATA_TTL_MS) {
    return { metadata: cached, source: 'cache' };
  }
  try {
    const metadata = await fetchRepoMetadata(ref, { env, fetchImpl, nowIso });
    return { metadata, source: 'api' };
  } catch (error) {
    if (cached) {
      return { metadata: cached, source: 'stale-cache', error: formatError(error) };
    }
    return { metadata: null, source: 'fallback', error: formatError(error) };
  }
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

function fingerprintOf(ref, metadata, description) {
  const payload = JSON.stringify({
    repo: ref.key,
    description: description || '',
    language: metadata?.language || '',
    topics: Array.isArray(metadata?.topics) ? metadata.topics : [],
    htmlUrl: metadata?.htmlUrl || '',
  });
  return createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

function buildFallbackIntro(item) {
  const description = truncateText(item.description, FALLBACK_DESCRIPTION_LENGTH);
  return description || `${item.fullName} 暂无仓库描述。`;
}

function cachedSummaryFor(entry, fingerprint, nowMs) {
  const summary = isPlainObject(entry?.summary) ? entry.summary : null;
  if (!summary) return null;
  const text = typeof summary.text === 'string' ? summary.text.trim() : '';
  if (!text) return null;
  if (summary.fingerprint !== fingerprint) return null;
  const updatedMs = Date.parse(summary.updatedAt);
  if (!Number.isFinite(updatedMs) || nowMs - updatedMs > CACHE_RETENTION_MS) return null;
  return {
    text,
    provider: typeof summary.provider === 'string' ? summary.provider : null,
    model: typeof summary.model === 'string' ? summary.model : null,
    updatedAt: summary.updatedAt,
  };
}

function resolveTimeoutMs(env, timeoutMs) {
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) return timeoutMs;
  const envTimeout = Number(env?.EMAIL_SUMMARY_TIMEOUT_MS);
  return Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : DEFAULT_AI_TIMEOUT_MS;
}

function nvidiaBaseUrl(env) {
  const configured = String(env?.NVIDIA_BASE_URL ?? '').trim();
  return (configured || DEFAULT_NVIDIA_BASE_URL).replace(/\/+$/u, '');
}

function buildBatchPrompt(batch) {
  const entries = batch.map((item, index) => {
    const meta = item.metadata;
    const lines = [
      `[${index + 1}] 仓库：${item.fullName}`,
      `原始描述：${truncateText(item.description, 320) || '（无）'}`,
      `语言：${meta?.language || '未知'}`,
      `Topics：${meta?.topics?.length ? meta.topics.join(', ') : '无'}`,
      `Stars：${meta?.stars ?? '未知'} / Forks：${meta?.forks ?? '未知'}`,
    ];
    if (item.rssSummary && item.rssSummary !== item.description) {
      lines.push(`RSS 摘录：${truncateText(item.rssSummary, 280)}`);
    }
    return lines.join('\n');
  });
  return `请为下面 ${batch.length} 个 GitHub Trending 仓库各写一段中文简介。要求：
1. 只输出严格的 JSON 数组，不要 Markdown 代码块或任何解释；数组长度必须为 ${batch.length}，每项形如 {"repo":"owner/repo","summary":"中文简介"}，repo 必须与输入仓库名完全一致。
2. 每段简介 60-140 个汉字，最多两句；英文仓库也必须用中文输出。
3. 只能基于给出的仓库名、原始描述、语言、Topics、Stars/Forks 等事实，不要编造未提供的信息；不要只逐字复述英文描述。
4. 不要输出链接、序号、项目符号或“简介：”之类的前缀。

仓库列表：
${entries.join('\n\n')}`;
}

function buildChatMessages(batch) {
  return [
    { role: 'system', content: INTRO_SYSTEM_PROMPT },
    { role: 'user', content: buildBatchPrompt(batch) },
  ];
}

function extractContentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          return typeof part.text === 'string'
            ? part.text
            : typeof part.content === 'string'
              ? part.content
              : '';
        }
        return '';
      })
      .join('');
  }
  return '';
}

function limitSentences(text, maxSentences = MAX_SENTENCES) {
  const parts = text.match(/[^。！？!?]+[。！？!?]?/gu) ?? [text];
  const kept = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, maxSentences)
    .join('');
  return kept || text;
}

function cleanIntro(value) {
  let text = String(value ?? '')
    .replace(/```[a-zA-Z0-9_-]*\s*/g, ' ')
    .replace(/```/g, ' ')
    .replace(/<\/?think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
    .replace(/^["'“”‘’`]+|["'“”‘’`]+$/gu, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)、])\s*/u, '')
    .replace(/^(?:AI\s*)?(?:简介|摘要|总结|概述|介绍)\s*[:：]\s*/iu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (!CJK_PATTERN.test(text)) return '';
  text = limitSentences(text);
  if (text.length > MAX_INTRO_LENGTH) {
    const head = text.slice(0, MAX_INTRO_LENGTH);
    const sentenceEnd = Math.max(
      head.lastIndexOf('。'),
      head.lastIndexOf('！'),
      head.lastIndexOf('？'),
      head.lastIndexOf('!'),
      head.lastIndexOf('?'),
    );
    text =
      sentenceEnd >= 30
        ? head.slice(0, sentenceEnd + 1)
        : `${text.slice(0, MAX_INTRO_LENGTH - 1).trimEnd()}…`;
  }
  return text.trim();
}

function extractJsonCandidates(raw) {
  const text = String(raw ?? '')
    .replace(/<\/?think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
    .trim();
  if (!text) return [];
  const candidates = [];
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    const body = match[1].trim();
    if (body) candidates.push(body);
  }
  candidates.push(text);
  for (const [open, close] of [
    ['[', ']'],
    ['{', '}'],
  ]) {
    const start = text.indexOf(open);
    const end = text.lastIndexOf(close);
    if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));
  }
  return [...new Set(candidates.filter(Boolean))];
}

function introTextOf(value) {
  if (typeof value === 'string') return value;
  if (isPlainObject(value)) {
    for (const key of INTRO_FIELD_KEYS) {
      if (typeof value[key] === 'string') return value[key];
    }
  }
  return '';
}

function repoKeyOfEntry(value, batchByKey) {
  if (!isPlainObject(value)) return null;
  for (const key of REPO_FIELD_KEYS) {
    if (typeof value[key] !== 'string') continue;
    const repoKey = normalizeRepoKey(value[key]);
    if (repoKey && batchByKey.has(repoKey)) return repoKey;
  }
  return null;
}

function normalizeParsedPayload(parsed, batch, batchByKey) {
  const out = new Map();
  const add = (repoKey, text) => {
    if (!repoKey || !batchByKey.has(repoKey) || out.has(repoKey)) return;
    const cleaned = cleanIntro(text);
    if (cleaned) out.set(repoKey, cleaned);
  };

  const addList = (list) => {
    if (!Array.isArray(list)) return;
    const keyed = [];
    for (const entry of list) {
      if (isPlainObject(entry)) {
        const repoKey = repoKeyOfEntry(entry, batchByKey);
        if (repoKey) keyed.push([repoKey, introTextOf(entry)]);
      }
    }
    if (keyed.length > 0) {
      for (const [repoKey, text] of keyed) add(repoKey, text);
      if (out.size >= batch.length) return;
    }
    if (keyed.length === 0 && list.length >= batch.length) {
      for (let index = 0; index < batch.length; index++) {
        const entry = list[index];
        if (isPlainObject(entry) && repoKeyOfEntry(entry, batchByKey)) continue;
        add(batch[index].key, introTextOf(entry));
      }
      return;
    }
    for (const entry of list) {
      if (!isPlainObject(entry)) continue;
      if (repoKeyOfEntry(entry, batchByKey)) continue;
      for (const [repo, value] of Object.entries(entry)) {
        const repoKey = normalizeRepoKey(repo);
        if (repoKey && batchByKey.has(repoKey)) add(repoKey, introTextOf(value));
      }
    }
  };

  const visit = (value, depth = 0) => {
    if (depth > 3 || value == null) return;
    if (Array.isArray(value)) {
      addList(value);
      return;
    }
    if (!isPlainObject(value)) return;

    const directKey = repoKeyOfEntry(value, batchByKey);
    if (directKey) {
      add(directKey, introTextOf(value));
      return;
    }

    for (const wrapperKey of ARRAY_WRAPPER_KEYS) {
      const nested = value[wrapperKey];
      if (Array.isArray(nested)) {
        addList(nested);
      } else if (isPlainObject(nested)) {
        visit(nested, depth + 1);
      }
      if (out.size >= batch.length) return;
    }

    for (const [repo, entry] of Object.entries(value)) {
      const repoKey = normalizeRepoKey(repo);
      if (repoKey && batchByKey.has(repoKey)) add(repoKey, introTextOf(entry));
    }
    if (out.size >= batch.length) return;

    for (const nested of Object.values(value)) {
      if (Array.isArray(nested)) {
        addList(nested);
        if (out.size >= batch.length) return;
      }
    }
  };

  visit(parsed);
  return out;
}

function parseIntroResponse(raw, batch) {
  const batchByKey = new Map(batch.map((item) => [item.key, item]));
  for (const candidate of extractJsonCandidates(raw)) {
    let parsed;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      continue;
    }
    const map = normalizeParsedPayload(parsed, batch, batchByKey);
    if (map.size >= batch.length) return batch.map((item) => map.get(item.key));
  }
  return null;
}

async function fetchJson(
  url,
  { apiKey, timeoutMs, fetchImpl, headers = {}, method = 'GET', body } = {},
) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('fetch 不可用');
  const response = await doFetch(url, {
    method,
    headers: {
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const rawMessage =
      data?.error?.message ||
      data?.message ||
      data?.detail?.error ||
      data?.detail ||
      `HTTP ${response.status}`;
    const message = typeof rawMessage === 'string' ? rawMessage : JSON.stringify(rawMessage);
    const error = new Error(message.slice(0, 240));
    error.status = response.status;
    throw error;
  }
  return data;
}

function createModelResolver({ env, timeoutMs, fetchImpl, errors }) {
  const cache = new Map();
  return async (provider) => {
    if (cache.has(provider)) return cache.get(provider);
    let models = [];
    if (provider === 'openrouter') {
      const apiKey = String(env?.OPENROUTER_API_KEY ?? '').trim();
      try {
        const data = await fetchJson(OPENROUTER_MODELS_URL, {
          apiKey,
          timeoutMs,
          fetchImpl,
          headers: OPENROUTER_HEADERS,
        });
        const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
        models = selectOpenRouterFreeModels(list).slice(0, MAX_MODEL_ATTEMPTS);
      } catch (error) {
        errors.push(`OpenRouter 模型列表 ${formatError(error)}`);
      }
    } else if (provider === 'nvidia') {
      const apiKey = String(env?.NVIDIA_API_KEY || env?.NVIDIA_NIM_API_KEY || '').trim();
      const baseUrl = nvidiaBaseUrl(env);
      try {
        const data = await fetchJson(`${baseUrl}/models`, { apiKey, timeoutMs, fetchImpl });
        const list = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
        models = selectNvidiaModels(list).slice(0, MAX_MODEL_ATTEMPTS);
      } catch (error) {
        errors.push(`NVIDIA 模型列表 ${formatError(error)}`);
      }
    }
    cache.set(provider, models);
    return models;
  };
}

async function requestBatchCompletion({
  url,
  apiKey,
  model,
  batch,
  timeoutMs,
  fetchImpl,
  headers,
  extraBody,
}) {
  const data = await fetchJson(url, {
    apiKey,
    timeoutMs,
    fetchImpl,
    headers,
    method: 'POST',
    body: {
      model,
      messages: buildChatMessages(batch),
      temperature: 0.3,
      max_tokens: Math.min(4096, Math.max(1200, batch.length * 260)),
      stream: false,
      ...(extraBody ?? {}),
    },
  });
  const content = extractContentText(
    data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text,
  );
  if (!content.trim()) throw new Error(`${model}: 未返回内容`);
  const intros = parseIntroResponse(content, batch);
  if (!intros) throw new Error(`${model}: 返回格式无法解析`);
  return intros;
}

async function summarizeBatchWithOpenRouter(
  batch,
  apiKey,
  { resolveModels, timeoutMs, fetchImpl, errors },
) {
  if (!apiKey) return null;
  try {
    const candidates = await resolveModels('openrouter');
    if (!candidates.length) throw new Error('未找到可用的免费文本模型');
    for (const model of candidates) {
      try {
        const intros = await requestBatchCompletion({
          url: OPENROUTER_CHAT_URL,
          apiKey,
          model,
          batch,
          timeoutMs,
          fetchImpl,
          headers: OPENROUTER_HEADERS,
          extraBody: { reasoning: { enabled: false } },
        });
        return { provider: 'openrouter', model, intros };
      } catch (error) {
        errors.push(`OpenRouter ${formatError(error)}`);
      }
    }
  } catch (error) {
    errors.push(`OpenRouter ${formatError(error)}`);
  }
  return null;
}

async function summarizeBatchWithNvidia(
  batch,
  apiKey,
  { env, resolveModels, timeoutMs, fetchImpl, errors },
) {
  if (!apiKey) return null;
  const baseUrl = nvidiaBaseUrl(env);
  try {
    const candidates = await resolveModels('nvidia');
    if (!candidates.length) throw new Error('未找到可用的对话模型');
    for (const model of candidates) {
      try {
        const intros = await requestBatchCompletion({
          url: `${baseUrl}/chat/completions`,
          apiKey,
          model,
          batch,
          timeoutMs,
          fetchImpl,
        });
        return { provider: 'nvidia', model, intros };
      } catch (error) {
        errors.push(`NVIDIA ${formatError(error)}`);
      }
    }
  } catch (error) {
    errors.push(`NVIDIA ${formatError(error)}`);
  }
  return null;
}

async function generateIntrosForBatch(batch, { env, resolveModels, timeoutMs, fetchImpl, errors }) {
  const openRouterKey = String(env?.OPENROUTER_API_KEY ?? '').trim();
  if (openRouterKey) {
    const result = await summarizeBatchWithOpenRouter(batch, openRouterKey, {
      resolveModels,
      timeoutMs,
      fetchImpl,
      errors,
    });
    if (result) return result;
  }
  const nvidiaKey = String(env?.NVIDIA_API_KEY || env?.NVIDIA_NIM_API_KEY || '').trim();
  if (nvidiaKey) {
    const result = await summarizeBatchWithNvidia(batch, nvidiaKey, {
      env,
      resolveModels,
      timeoutMs,
      fetchImpl,
      errors,
    });
    if (result) return result;
  }
  return null;
}

function formatCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(value));
}

function escapeMdxCell(value) {
  return String(value ?? '')
    .replace(/\r\n?|\n/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/\\/g, '&#92;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;')
    .replace(/\|/g, '&#124;')
    .replace(/\*/g, '&#42;')
    .replace(/_/g, '&#95;')
    .replace(/`/g, '&#96;')
    .replace(/\[/g, '&#91;')
    .replace(/\]/g, '&#93;');
}

function renderGithubRankingDoc(rows, updatedAt) {
  const header = `---
title: GitHub 仓库排行榜
description: GitHub Trending 每日热门仓库与 AI 简介
---

> 最近更新：${updatedAt}

本榜单来自 **GitHub Trending Daily**（RSS），按每日热榜顺序收录仓库；仓库信息（Stars、Forks、语言、描述）来自 GitHub API，中文简介由 AI 基于仓库事实生成，模型不可用或生成失败时回退为清理后的仓库原始描述。`;

  if (!rows.length) {
    return `${header}

> 暂无榜单数据：尚未抓取到 GitHub Trending 条目，或数据源暂不可用。
`;
  }

  const tableRows = rows.map((row, index) => {
    const repoLabel = escapeMdxCell(row.fullName);
    const repoUrl = `https://github.com/${row.owner}/${row.repo}`;
    const language = row.metadata?.language ? escapeMdxCell(row.metadata.language) : '—';
    const stars = formatCount(row.metadata?.stars);
    const forks = formatCount(row.metadata?.forks);
    const intro = escapeMdxCell(row.intro);
    return `| ${index + 1} | [${repoLabel}](${repoUrl}) | ${language} | ${stars} | ${forks} | ${intro} |`;
  });

  return `${header}

| 排名 | 仓库 | 语言 | Stars | Forks | AI 简介 |
| --- | --- | --- | --- | --- | --- |
${tableRows.join('\n')}

> 榜单随聚合任务自动更新，数据来源：\`github-trending\` 订阅源。
`;
}

async function writeRankingDoc(docPath, rows, updatedAt) {
  await mkdir(path.dirname(docPath), { recursive: true });
  await writeFile(docPath, renderGithubRankingDoc(rows, updatedAt));
}

function pruneCacheRepos(repos, currentKeys, nowMs) {
  const pruned = {};
  for (const key of Object.keys(repos).sort()) {
    const entry = repos[key];
    if (!isPlainObject(entry)) continue;
    const timestamps = [entry.metadata?.fetchedAt, entry.summary?.updatedAt]
      .map((value) => Date.parse(value))
      .filter((value) => Number.isFinite(value));
    const latest = timestamps.length ? Math.max(...timestamps) : Number.NaN;
    if (currentKeys.has(key) || (Number.isFinite(latest) && nowMs - latest <= CACHE_RETENTION_MS)) {
      pruned[key] = entry;
    }
  }
  return pruned;
}

async function runUpdate({
  trendingItems,
  env,
  cachePath,
  docPath,
  nowDate,
  limit,
  fetchImpl,
  timeoutMs,
}) {
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const refs = normalizeTrendingItems(trendingItems, limit);
  const cache = await loadCache(cachePath);

  if (refs.length === 0) {
    await writeRankingDoc(docPath, [], nowIso);
    return {
      count: 0,
      aiCount: 0,
      fallbackCount: 0,
      provider: null,
      model: null,
      repoCount: Object.keys(cache.repos).length,
      updatedAt: nowIso,
      generated: 0,
      reused: 0,
    };
  }

  const resolved = await mapWithConcurrency(refs, GITHUB_API_CONCURRENCY, async (ref) => {
    const entry = isPlainObject(cache.repos[ref.key]) ? cache.repos[ref.key] : {};
    const { metadata, source, error } = await resolveMetadata(ref, entry, {
      env,
      nowMs,
      nowIso,
      fetchImpl,
    });
    const description = metadata?.description || ref.rssSummary || '';
    return {
      ...ref,
      entry,
      metadata,
      metadataSource: source,
      metadataError: error ?? null,
      description,
      fingerprint: fingerprintOf(ref, metadata, description),
    };
  });

  const failedMetadata = resolved.filter(
    (item) => item.metadataSource === 'stale-cache' || item.metadataSource === 'fallback',
  );
  if (failedMetadata.length > 0) {
    const firstError = failedMetadata.find((item) => item.metadataError)?.metadataError;
    console.warn(
      `[github-ranking] GitHub API 获取失败 ${failedMetadata.length}/${resolved.length} 个仓库${firstError ? `: ${firstError}` : ''}`,
    );
  }

  const results = resolved.map((item) => {
    const cached = cachedSummaryFor(item.entry, item.fingerprint, nowMs);
    if (cached) {
      return {
        ...item,
        intro: cached.text,
        ai: true,
        reused: true,
        provider: cached.provider,
        model: cached.model,
      };
    }
    return { ...item, intro: '', ai: false, reused: false, provider: null, model: null };
  });

  const pending = results.filter((item) => !item.ai);
  const timeout = resolveTimeoutMs(env, timeoutMs);
  const errors = [];
  let generated = 0;
  let usedProvider = null;
  let usedModel = null;

  const hasAiKey = Boolean(
    String(env?.OPENROUTER_API_KEY ?? '').trim() ||
    String(env?.NVIDIA_API_KEY || env?.NVIDIA_NIM_API_KEY || '').trim(),
  );
  if (pending.length > 0 && hasAiKey) {
    const resolveModels = createModelResolver({ env, timeoutMs: timeout, fetchImpl, errors });
    for (let start = 0; start < pending.length; start += AI_BATCH_SIZE) {
      const batch = pending.slice(start, start + AI_BATCH_SIZE);
      const result = await generateIntrosForBatch(batch, {
        env,
        resolveModels,
        timeoutMs: timeout,
        fetchImpl,
        errors,
      });
      if (!result) continue;
      for (let index = 0; index < batch.length; index++) {
        const item = batch[index];
        const text = result.intros[index];
        if (!text) continue;
        item.intro = text;
        item.ai = true;
        item.provider = result.provider;
        item.model = result.model;
        generated++;
        usedProvider = result.provider;
        usedModel = result.model;
      }
    }
  }

  const fallbackPending = pending.filter((item) => !item.ai);
  if (fallbackPending.length > 0 && hasAiKey) {
    const detail = errors.length > 0 ? errors.slice(0, 3).join(' | ') : '未返回可用结果';
    console.warn(
      `[github-ranking] AI 简介失败 ${fallbackPending.length}/${pending.length} 个仓库，已回退原始描述: ${detail}`,
    );
  }

  for (const item of results) {
    if (!item.ai) item.intro = buildFallbackIntro(item);
  }

  const nextRepos = {};
  for (const item of results) {
    const previous = isPlainObject(item.entry) ? item.entry : {};
    const entry = { ...previous };
    if (item.metadata) entry.metadata = item.metadata;
    if (item.ai) {
      const previousSummary = isPlainObject(previous.summary) ? previous.summary : null;
      const provider =
        item.provider ??
        (typeof previousSummary?.provider === 'string' ? previousSummary.provider : '');
      const model =
        item.model ?? (typeof previousSummary?.model === 'string' ? previousSummary.model : '');
      const updatedAt =
        item.reused && typeof previousSummary?.updatedAt === 'string'
          ? previousSummary.updatedAt
          : nowIso;
      entry.summary = {
        text: item.intro,
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
        fingerprint: item.fingerprint,
        updatedAt,
      };
    }
    if (Object.keys(entry).length > 0) nextRepos[item.key] = entry;
  }

  const currentKeys = new Set(results.map((item) => item.key));
  const prunedRepos = pruneCacheRepos(nextRepos, currentKeys, nowMs);
  const nextCache = { version: 1, updatedAt: nowIso, repos: prunedRepos };
  try {
    await saveCache(cachePath, nextCache);
  } catch (error) {
    console.warn(`[github-ranking] 写入缓存失败: ${formatError(error)}`);
  }

  try {
    await writeRankingDoc(docPath, results, nowIso);
  } catch (error) {
    console.warn(`[github-ranking] 写入排行榜页面失败: ${formatError(error)}`);
  }

  const fallbackCount = results.filter((item) => !item.ai).length;
  return {
    count: results.length,
    aiCount: results.length - fallbackCount,
    fallbackCount,
    provider: usedProvider,
    model: usedModel,
    repoCount: Object.keys(prunedRepos).length,
    updatedAt: nowIso,
    generated,
    reused: results.filter((item) => item.reused).length,
  };
}

/**
 * 根据聚合抓取到的 github-trending 条目更新 GitHub 仓库排行榜页面与缓存。
 * 依次完成：解析并去重仓库、获取/缓存 GitHub 元数据、生成/缓存 AI 中文简介、渲染 MDX。
 * 任何外部失败都会降级（缓存旧值、RSS 描述回退），不会向调用方抛出中断聚合。
 */
export async function updateGithubRanking({
  trendingItems,
  env = process.env,
  cachePath,
  docPath,
  now = new Date(),
  limit = DEFAULT_LIMIT,
  fetchImpl,
  timeoutMs,
} = {}) {
  const resolvedCachePath =
    typeof cachePath === 'string' && cachePath
      ? cachePath
      : path.join(process.cwd(), 'data/github-rank-cache.json');
  const resolvedDocPath =
    typeof docPath === 'string' && docPath
      ? docPath
      : path.join(process.cwd(), 'content/docs/github-ranking.mdx');
  const nowDate = toValidDate(now);
  const nowIso = nowDate.toISOString();

  try {
    return await runUpdate({
      trendingItems,
      env: env ?? {},
      cachePath: resolvedCachePath,
      docPath: resolvedDocPath,
      nowDate,
      limit,
      fetchImpl,
      timeoutMs,
    });
  } catch (error) {
    console.warn(`[github-ranking] 更新 GitHub 排行榜失败: ${formatError(error)}`);
    try {
      await writeRankingDoc(resolvedDocPath, [], nowIso);
    } catch (writeError) {
      console.warn(`[github-ranking] 写入占位页面失败: ${formatError(writeError)}`);
    }
    return {
      count: 0,
      aiCount: 0,
      fallbackCount: 0,
      provider: null,
      model: null,
      repoCount: 0,
      updatedAt: nowIso,
      generated: 0,
      reused: 0,
    };
  }
}
