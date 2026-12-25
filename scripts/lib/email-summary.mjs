import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_MODEL_ATTEMPTS = 4;
const MAX_SUMMARY_LENGTH = 260;
const PROMPT_SUMMARY_LIMIT = 600;
const CACHE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const OPENROUTER_EXCLUDE_PATTERN =
  /(?:embed|rerank|moderation|guard|whisper|tts|speech|audio|music|lyria|image|video|clip|ocr|diffusion|toolcall|detector|translat)/i;
const NVIDIA_EXCLUDE_PATTERN =
  /(?:embed|rerank|guard|safety|moderation|detector|clip|gliner|pii|translat|starcoder|decider|decision|cosmos|calibration|ising|riva|arctic|retriev|nvclip|synthetic-video|toolcall)/i;
const NON_TEXT_OUTPUT = /(?:audio|image|video|music|speech|tts|lyria)/i;

const SYSTEM_PROMPT =
  '你是一名严谨的中文 AI 科技媒体编辑。只根据用户提供的标题与原始摘要生成中文摘要，不编造没有提供的细节。';

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}

function resolveTimeout(env, timeoutMs) {
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) return timeoutMs;
  const envTimeout = Number(env?.EMAIL_SUMMARY_TIMEOUT_MS);
  return Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : DEFAULT_TIMEOUT_MS;
}

function apiKeyOf(value) {
  return String(value ?? '').trim();
}

function nvidiaBaseUrl(env) {
  const configured = String(env?.NVIDIA_BASE_URL ?? '').trim();
  return (configured || DEFAULT_NVIDIA_BASE_URL).replace(/\/+$/u, '');
}

function buildPrompt(items) {
  const entries = items.map((item, index) => {
    const title = String(item.title ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const summary = String(item.summary ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, PROMPT_SUMMARY_LIMIT);
    return `[${index + 1}] 标题：${title || '（无标题）'}\n原始摘要：${summary || '（无摘要）'}`;
  });
  return `请为下面 ${items.length} 篇文章各写一条中文摘要。要求：
1. 只输出严格的 JSON 字符串数组，不要 Markdown 代码块或任何解释，数组长度必须为 ${items.length}。
2. 每条摘要 45-100 个汉字，最多两句；英文文章也必须输出中文。
3. 保留关键事实（主体、动作、关键数字或影响），不要编造原文没有的信息；信息不足时简洁概括标题。
4. 不要输出标题、序号、链接或“摘要：”之类的前缀。

文章列表：
${entries.join('\n\n')}`;
}

function buildMessages(items) {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildPrompt(items) },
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

function cleanGeneratedSummary(value) {
  let text = String(value ?? '')
    .replace(/```[a-zA-Z0-9_-]*\s*/g, ' ')
    .replace(/```/g, ' ')
    .replace(/<\/?think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
    .replace(/^["'“”‘’`]+|["'“”‘’`]+$/gu, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)、])\s*/u, '')
    .replace(/^(?:摘要|总结|概述)\s*[:：]\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (text.length > MAX_SUMMARY_LENGTH) {
    text = `${text.slice(0, MAX_SUMMARY_LENGTH - 1).trim()}…`;
  }
  return text;
}

function normalizeSummaryList(rawList, expectedCount) {
  if (!Array.isArray(rawList) || rawList.length < expectedCount) return null;
  const list = rawList.slice(0, expectedCount).map((entry) => {
    if (typeof entry === 'string') return cleanGeneratedSummary(entry);
    if (entry && typeof entry === 'object') {
      return cleanGeneratedSummary(entry.summary ?? entry.text ?? entry.content ?? '');
    }
    return '';
  });
  return list.every(Boolean) ? list : null;
}

function parseSummaryList(raw, expectedCount) {
  const text = String(raw ?? '')
    .replace(/<\/?think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
    .trim();
  if (!text) return null;

  const candidates = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  candidates.push(text);
  const arrayStart = text.indexOf('[');
  const arrayEnd = text.lastIndexOf(']');
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.push(text.slice(arrayStart, arrayEnd + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.summaries)
          ? parsed.summaries
          : Array.isArray(parsed?.items)
            ? parsed.items
            : Array.isArray(parsed?.data)
              ? parsed.data
              : null;
      const normalized = normalizeSummaryList(list, expectedCount);
      if (normalized) return normalized;
    } catch {
      // 尝试下一种候选格式
    }
  }

  const lines = text
    .split(/\r?\n+/u)
    .map((line) =>
      line
        .replace(/^\s*(?:\[?\d+\]?\s*[.、):：-])\s*/u, '')
        .replace(/^\s*[-*+•]\s*/u, '')
        .trim(),
    )
    .filter((line) => line && !/^```/.test(line) && !/^[\[\]{}]/.test(line));
  if (lines.length >= expectedCount) {
    const normalized = normalizeSummaryList(lines, expectedCount);
    if (normalized) return normalized;
  }
  return null;
}

function isFreeOpenRouterModel(model) {
  const pricing = model?.pricing;
  if (!pricing || typeof pricing !== 'object') return false;
  const prompt = Number(pricing.prompt);
  const completion = Number(pricing.completion);
  if (!Number.isFinite(prompt) || prompt !== 0) return false;
  if (!Number.isFinite(completion) || completion !== 0) return false;
  const request = pricing.request == null ? 0 : Number(pricing.request);
  const image = pricing.image == null ? 0 : Number(pricing.image);
  const audio = pricing.audio == null ? 0 : Number(pricing.audio);
  if (Number.isFinite(request) && request > 0) return false;
  if (Number.isFinite(image) && image > 0) return false;
  if (Number.isFinite(audio) && audio > 0) return false;
  return true;
}

function lowestReasoningEffort(efforts) {
  for (const effort of ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) {
    if (efforts.includes(effort)) return effort;
  }
  return null;
}

function rankOpenRouterFreeModels(models) {
  const list = Array.isArray(models) ? models : [];
  const now = Date.now();
  return list
    .filter((model) => {
      const id = String(model?.id ?? '').trim();
      if (!id) return false;
      if (NON_TEXT_OUTPUT.test(id)) return false;
      const architecture = model?.architecture;
      const inputs = Array.isArray(architecture?.input_modalities)
        ? architecture.input_modalities.map((value) => String(value).toLowerCase())
        : [];
      const outputs = Array.isArray(architecture?.output_modalities)
        ? architecture.output_modalities.map((value) => String(value).toLowerCase())
        : [];
      if (inputs.length > 0 && !inputs.includes('text')) return false;
      if (outputs.length > 0 && (outputs.length !== 1 || outputs[0] !== 'text')) return false;
      if (
        Array.isArray(model?.endpoints) &&
        model.endpoints.length > 0 &&
        !model.endpoints.includes('/api/v1/chat/completions')
      ) {
        return false;
      }
      if (!isFreeOpenRouterModel(model)) return false;
      const name = String(model?.name ?? '');
      if (OPENROUTER_EXCLUDE_PATTERN.test(`${id} ${name}`)) return false;
      const expiresAt = model?.expiration_date ? Date.parse(model.expiration_date) : Number.NaN;
      if (Number.isFinite(expiresAt) && expiresAt < now) return false;
      return true;
    })
    .map((model) => {
      const id = String(model.id);
      const params = Array.isArray(model.supported_parameters) ? model.supported_parameters : [];
      const reasoningMeta =
        model?.reasoning && typeof model.reasoning === 'object' ? model.reasoning : null;
      const mandatoryReasoning = reasoningMeta?.mandatory === true;
      const supportedEfforts = Array.isArray(reasoningMeta?.supported_efforts)
        ? reasoningMeta.supported_efforts.map((value) => String(value).toLowerCase())
        : [];
      let score = 0;
      if (!mandatoryReasoning) score += 40;
      if (params.includes('response_format')) score += 8;
      if (params.includes('temperature')) score += 4;
      if ((Number(model.context_length) || 0) >= 32_000) score += 6;
      if (
        /(?:qwen|glm|deepseek|kimi|minimax|gemma|nemotron|llama|mistral|step|inkling)/i.test(id)
      ) {
        score += 6;
      }
      return {
        id,
        score,
        created: Number(model.created) || 0,
        mandatoryReasoning,
        supportedEfforts,
      };
    })
    .sort((a, b) => b.score - a.score || b.created - a.created || a.id.localeCompare(b.id));
}

/** 从 OpenRouter /models 响应中动态筛选并排序免费文本对话模型。 */
export function selectOpenRouterFreeModels(models) {
  return rankOpenRouterFreeModels(models).map((entry) => entry.id);
}

/** 从 NVIDIA /models 响应中动态筛选并排序可用的对话模型。 */
export function selectNvidiaModels(models) {
  const list = Array.isArray(models) ? models : [];
  return list
    .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
    .map((id) => String(id ?? '').trim())
    .filter((id) => id && !NVIDIA_EXCLUDE_PATTERN.test(id))
    .map((id, index) => {
      let score = 0;
      if (/(?:glm|qwen|kimi|minimax|gemma|nemotron|step|inkling|laguna)/i.test(id)) score += 20;
      if (/(?:instruct|chat|-it\b)/i.test(id)) score += 15;
      if (/(?:flash|pro|ultra|lightning|super|max|plus|preview)/i.test(id)) score += 5;
      if (/(?:mini|small|nano|1b|4b|7b|8b|12b)/i.test(id)) score -= 3;
      return { id, score, index };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.id);
}

async function requestChatCompletion({
  url,
  apiKey,
  model,
  items,
  timeoutMs,
  fetchImpl,
  headers,
  reasoning,
}) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('fetch 不可用');
  const response = await doFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...headers,
    },
    body: JSON.stringify({
      model,
      messages: buildMessages(items),
      temperature: 0.2,
      max_tokens: Math.min(4096, Math.max(1200, items.length * 220)),
      stream: false,
      ...(reasoning ? { reasoning } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.message ||
      data?.detail?.error ||
      data?.detail ||
      `HTTP ${response.status}`;
    const error = new Error(`${model}: ${String(message).slice(0, 240)}`);
    error.status = response.status;
    throw error;
  }
  const content = extractContentText(
    data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text,
  );
  if (!content.trim()) throw new Error(`${model}: 未返回内容`);
  return content;
}

async function fetchJson(url, { apiKey, timeoutMs, fetchImpl, headers = {} } = {}) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('fetch 不可用');
  const response = await doFetch(url, {
    headers: {
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      ...headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = data?.error?.message || data?.message || `HTTP ${response.status}`;
    const error = new Error(String(message).slice(0, 240));
    error.status = response.status;
    throw error;
  }
  return data;
}

async function summarizeWithOpenRouter(items, apiKey, { env, timeoutMs, fetchImpl, errors }) {
  if (!apiKey) return null;
  try {
    const data = await fetchJson(OPENROUTER_MODELS_URL, {
      apiKey,
      timeoutMs,
      fetchImpl,
      headers: {
        'HTTP-Referer': 'https://topskys.github.io/news-radar',
        'X-Title': 'News Radar',
      },
    });
    const models = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
    const candidates = rankOpenRouterFreeModels(models).slice(0, MAX_MODEL_ATTEMPTS);
    if (candidates.length === 0) throw new Error('未找到可用的免费文本模型');
    for (const candidate of candidates) {
      const model = candidate.id;
      const reasoning = candidate.mandatoryReasoning
        ? (() => {
            const effort = lowestReasoningEffort(candidate.supportedEfforts);
            return effort ? { effort } : { max_tokens: 128 };
          })()
        : { enabled: false };
      try {
        const raw = await requestChatCompletion({
          url: OPENROUTER_CHAT_URL,
          apiKey,
          model,
          items,
          timeoutMs,
          fetchImpl,
          headers: {
            'HTTP-Referer': 'https://topskys.github.io/news-radar',
            'X-Title': 'News Radar',
          },
          reasoning,
        });
        const summaries = parseSummaryList(raw, items.length);
        if (!summaries) throw new Error(`${model}: 返回格式无法解析`);
        return { provider: 'openrouter', model, summaries };
      } catch (error) {
        errors.push(`OpenRouter ${formatError(error)}`);
      }
    }
  } catch (error) {
    errors.push(`OpenRouter ${formatError(error)}`);
  }
  return null;
}

async function summarizeWithNvidia(items, apiKey, { env, timeoutMs, fetchImpl, errors }) {
  if (!apiKey) return null;
  const baseUrl = nvidiaBaseUrl(env);
  try {
    const data = await fetchJson(`${baseUrl}/models`, { apiKey, timeoutMs, fetchImpl });
    const rawModels = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
    const candidates = selectNvidiaModels(rawModels).slice(0, MAX_MODEL_ATTEMPTS);
    if (candidates.length === 0) throw new Error('未找到可用的对话模型');
    for (const model of candidates) {
      try {
        const raw = await requestChatCompletion({
          url: `${baseUrl}/chat/completions`,
          apiKey,
          model,
          items,
          timeoutMs,
          fetchImpl,
        });
        const summaries = parseSummaryList(raw, items.length);
        if (!summaries) throw new Error(`${model}: 返回格式无法解析`);
        return { provider: 'nvidia', model, summaries };
      } catch (error) {
        errors.push(`NVIDIA ${formatError(error)}`);
      }
    }
  } catch (error) {
    errors.push(`NVIDIA ${formatError(error)}`);
  }
  return null;
}

async function loadSummaryCache(cachePath) {
  if (!cachePath) return {};
  try {
    const parsed = JSON.parse(await readFile(cachePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function saveSummaryCache(cachePath, cache) {
  if (!cachePath) return;
  await mkdir(path.dirname(cachePath), { recursive: true });
  await writeFile(cachePath, `${JSON.stringify(cache, null, 2)}\n`);
}

function cacheKeyOf(item) {
  const id = typeof item?.id === 'string' ? item.id.trim() : '';
  return id || null;
}

function pruneSummaryCache(cache, currentIds, now) {
  const pruned = {};
  for (const id of Object.keys(cache).sort()) {
    const entry = cache[id];
    if (!entry || typeof entry !== 'object') continue;
    const updatedAt = Date.parse(entry.updatedAt);
    if (
      currentIds.has(id) ||
      (Number.isFinite(updatedAt) && now - updatedAt < CACHE_RETENTION_MS)
    ) {
      const summary = typeof entry.summary === 'string' ? entry.summary.trim() : '';
      if (!summary) continue;
      pruned[id] = {
        summary,
        ...(typeof entry.provider === 'string' && entry.provider
          ? { provider: entry.provider }
          : {}),
        ...(typeof entry.model === 'string' && entry.model ? { model: entry.model } : {}),
        updatedAt:
          typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date(now).toISOString(),
      };
    }
  }
  return pruned;
}

/**
 * 为邮件中的每篇文章生成中文摘要：运行时拉取 OpenRouter / NVIDIA 模型列表，
 * 动态选择当前可用的免费模型，不写死模型 ID；失败时回退原始摘要。
 * 传入 cachePath 时按文章 id 复用已生成的摘要，只对未命中的条目调用模型。
 */
export async function summarizeEmailSummaries(
  items,
  { env = process.env, fetchImpl, timeoutMs, cachePath } = {},
) {
  const list = Array.isArray(items) ? items : [];
  const originals = list.map((item) =>
    String(item?.summary ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  if (originals.length === 0) {
    return {
      status: 'empty',
      summaries: originals,
      provider: null,
      model: null,
      fromCache: 0,
      generated: 0,
    };
  }

  const now = Date.now();
  const cache = await loadSummaryCache(cachePath);
  const summaries = [...originals];
  const pending = [];
  let fromCache = 0;

  for (let index = 0; index < list.length; index++) {
    const item = list[index];
    const key = cacheKeyOf(item);
    const entry = key ? cache[key] : null;
    const cachedSummary = entry && typeof entry.summary === 'string' ? entry.summary.trim() : '';
    if (cachedSummary) {
      summaries[index] = cachedSummary;
      fromCache++;
    } else {
      pending.push({ index, item, key });
    }
  }

  if (pending.length === 0) {
    return {
      status: 'cached',
      summaries,
      provider: null,
      model: null,
      fromCache,
      generated: 0,
    };
  }

  const timeout = resolveTimeout(env, timeoutMs);
  const errors = [];
  const openRouterKey = apiKeyOf(env?.OPENROUTER_API_KEY);
  const nvidiaKey = apiKeyOf(env?.NVIDIA_API_KEY || env?.NVIDIA_NIM_API_KEY);
  const pendingItems = pending.map((entry) => entry.item);

  for (const runner of [
    () =>
      summarizeWithOpenRouter(pendingItems, openRouterKey, {
        env,
        timeoutMs: timeout,
        fetchImpl,
        errors,
      }),
    () =>
      summarizeWithNvidia(pendingItems, nvidiaKey, {
        env,
        timeoutMs: timeout,
        fetchImpl,
        errors,
      }),
  ]) {
    try {
      const result = await runner();
      if (!result) continue;
      for (let offset = 0; offset < pending.length; offset++) {
        const { index, key } = pending[offset];
        const summary = result.summaries[offset];
        summaries[index] = summary;
        if (cachePath && key) {
          cache[key] = {
            summary,
            provider: result.provider,
            model: result.model,
            updatedAt: new Date(now).toISOString(),
          };
        }
      }
      if (cachePath) {
        const currentIds = new Set(list.map(cacheKeyOf).filter(Boolean));
        await saveSummaryCache(cachePath, pruneSummaryCache(cache, currentIds, now)).catch(
          (error) => {
            console.warn(
              `[email-summary] 写入摘要缓存失败: ${error instanceof Error ? error.message : String(error)}`,
            );
          },
        );
      }
      return {
        status: 'ok',
        provider: result.provider,
        model: result.model,
        summaries,
        fromCache,
        generated: pending.length,
      };
    } catch (error) {
      errors.push(formatError(error));
    }
  }

  const hasKey = Boolean(openRouterKey || nvidiaKey);
  return {
    status: hasKey ? 'fallback' : 'skipped',
    provider: null,
    model: null,
    summaries,
    fromCache,
    generated: 0,
    error: errors.length > 0 ? errors.join('; ') : undefined,
  };
}
