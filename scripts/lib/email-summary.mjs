import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_MODEL_ATTEMPTS = 6;
const MAX_SUMMARY_LENGTH = 260;
const PROMPT_SUMMARY_LIMIT = 600;
const CACHE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const CURATION_SUMMARY_LIMIT = 260;
const CURATION_TITLE_LIMIT = 140;
const MAX_INTRO_LENGTH = 320;
const MAX_REASON_LENGTH = 120;
const DEFAULT_DIGEST_LIMIT = 10;

const OPENROUTER_EXCLUDE_PATTERN =
  /(?:embed|rerank|moderation|guard|whisper|tts|speech|audio|music|lyria|image|video|clip|ocr|diffusion|toolcall|detector|translat)/i;
const NVIDIA_EXCLUDE_PATTERN =
  /(?:embed|rerank|guard|safety|moderation|detector|clip|gliner|pii|translat|starcoder|decider|decision|cosmos|calibration|ising|riva|arctic|retriev|nvclip|synthetic-video|toolcall)/i;
const NON_TEXT_OUTPUT = /(?:audio|image|video|music|speech|tts|lyria)/i;

const SYSTEM_PROMPT =
  '你是一名严谨的中文 AI 科技媒体编辑。只根据用户提供的标题与原始摘要生成中文摘要，不编造没有提供的细节。';
const SYSTEM_PROMPT_CURATION =
  '你是一名严谨的中文 AI 科技媒体编辑，负责从当日新增资讯中挑选最重要内容并撰写编辑精选邮件。只依据用户提供的标题与原始摘要，不编造未提供的信息。';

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

function buildCurationPrompt(candidates, limit) {
  const entries = candidates.map((item, index) => {
    const title =
      String(item?.title ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, CURATION_TITLE_LIMIT) || '（无标题）';
    const summary =
      String(item?.summary ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, CURATION_SUMMARY_LIMIT) || '（无摘要）';
    const source =
      String(item?.sourceName ?? '')
        .replace(/\s+/g, ' ')
        .trim() || '未知来源';
    const publishedAt = String(item?.publishedAt ?? '').trim();
    const lang = item?.lang === 'zh' ? '中文' : '英文';
    return `[${index + 1}] 来源：${source} | 语言：${lang}${publishedAt ? ` | 时间：${publishedAt}` : ''}\n标题：${title}\n原始摘要：${summary}`;
  });
  return `请从下面 ${candidates.length} 篇候选资讯中挑选最重要的最多 ${limit} 篇，组成今天的编辑精选邮件日报，并生成中文导语、每篇中文摘要与入选理由。要求：
1. 只输出严格的 JSON 对象，不要 Markdown 代码块或任何解释，格式为：{"intro":"...","items":[{"index":1,"summary":"...","reason":"..."}]}
2. intro 为 60-140 字中文导语，概括今日值得关注的重点与趋势，不要编造。
3. items 按重要性从高到低排序，最多 ${limit} 条；index 必须是候选编号（1 到 ${candidates.length}），不得重复。
4. summary 为 45-100 字中文摘要，最多两句；英文文章也必须输出中文，保留关键事实（主体、动作、数字或影响），信息不足时简洁概括标题。
5. reason 为 15-40 字中文入选理由，说明为何值得关注，不要复述摘要。
6. 不要输出标题、序号、链接或“摘要：”“值得关注：”之类的前缀。

候选资讯：
${entries.join('\n\n')}`;
}

function buildCurationMessages(candidates, limit) {
  return [
    { role: 'system', content: SYSTEM_PROMPT_CURATION },
    { role: 'user', content: buildCurationPrompt(candidates, limit) },
  ];
}

function cleanGeneratedIntro(value) {
  let text = String(value ?? '')
    .replace(/```[a-zA-Z0-9_-]*\s*/g, ' ')
    .replace(/```/g, ' ')
    .replace(/<\/?think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
    .replace(/^["'“”‘’`]+|["'“”‘’`]+$/gu, '')
    .replace(/^(?:今日导读|导语|导读|编者按)\s*[:：]\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (text.length > MAX_INTRO_LENGTH) {
    text = `${text.slice(0, MAX_INTRO_LENGTH - 1).trim()}…`;
  }
  return text;
}

function cleanGeneratedReason(value) {
  let text = String(value ?? '')
    .replace(/```[a-zA-Z0-9_-]*\s*/g, ' ')
    .replace(/```/g, ' ')
    .replace(/<\/?think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
    .replace(/^["'“”‘’`]+|["'“”‘’`]+$/gu, '')
    .replace(/^\s*(?:[-*+•]|\d+[.)、])\s*/u, '')
    .replace(/^(?:值得关注|入选理由|推荐理由|理由)\s*[:：]\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (text.length > MAX_REASON_LENGTH) {
    text = `${text.slice(0, MAX_REASON_LENGTH - 1).trim()}…`;
  }
  return text;
}

function parseCurationResponse(raw, sourceCandidates, limit) {
  const candidatesList = Array.isArray(sourceCandidates) ? sourceCandidates : [];
  const candidateCount = candidatesList.length;
  const text = String(raw ?? '')
    .replace(/<\/?think>[\s\S]*?(?:<\/think>|$)/gi, ' ')
    .trim();
  if (!text) return null;
  const candidates = [];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  candidates.push(text);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const intro = cleanGeneratedIntro(
        parsed.intro ?? parsed['导语'] ?? parsed.introduction ?? parsed.overview ?? '',
      );
      const rawItems = Array.isArray(parsed.items)
        ? parsed.items
        : Array.isArray(parsed.articles)
          ? parsed.articles
          : Array.isArray(parsed.selected)
            ? parsed.selected
            : Array.isArray(parsed.entries)
              ? parsed.entries
              : Array.isArray(parsed.data)
                ? parsed.data
                : null;
      if (!intro || !rawItems) continue;
      const seen = new Set();
      const items = [];
      for (const entry of rawItems) {
        if (!entry || typeof entry !== 'object') continue;
        let candidateIndex = -1;
        const indexValue =
          entry.index ?? entry.idx ?? entry.rank ?? entry.position ?? entry.no ?? entry.number;
        if (indexValue !== undefined && indexValue !== null && indexValue !== '') {
          const index = Number(indexValue);
          if (Number.isInteger(index) && index >= 1 && index <= candidateCount) {
            candidateIndex = index - 1;
          }
        }
        if (candidateIndex < 0) {
          const rawId = entry.id ?? entry.articleId ?? entry.newsId;
          if (rawId !== undefined && rawId !== null && rawId !== '') {
            const wantedId = String(rawId).trim();
            const foundIndex = candidatesList.findIndex(
              (item) => String(item?.id ?? '').trim() === wantedId,
            );
            if (foundIndex >= 0) candidateIndex = foundIndex;
          }
        }
        if (candidateIndex < 0 || seen.has(candidateIndex)) continue;
        const summary = cleanGeneratedSummary(
          entry.summary ?? entry['摘要'] ?? entry.text ?? entry.content ?? '',
        );
        if (!summary) continue;
        const reason =
          cleanGeneratedReason(
            entry.reason ?? entry['理由'] ?? entry.why ?? entry.reasonText ?? '',
          ) || '综合时效性与重要性入选';
        seen.add(candidateIndex);
        items.push({ index: candidateIndex, summary, reason });
        if (items.length >= limit) break;
      }
      if (items.length === 0) continue;
      return { intro, items };
    } catch {
      // 尝试下一种候选格式
    }
  }
  return null;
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
  messages,
  maxTokens,
  timeoutMs,
  fetchImpl,
  headers,
  reasoning,
}) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('fetch 不可用');
  const requestMessages = messages ?? buildMessages(items ?? []);
  const tokenBudget = maxTokens ?? Math.min(4096, Math.max(1200, (items?.length ?? 0) * 220));
  let response;
  try {
    response = await doFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...headers,
      },
      body: JSON.stringify({
        model,
        messages: requestMessages,
        temperature: 0.2,
        max_tokens: tokenBudget,
        stream: false,
        ...(reasoning ? { reasoning } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new Error(`${model}: ${formatError(error)}`);
  }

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

async function curateWithOpenRouter(candidates, limit, apiKey, { timeoutMs, fetchImpl, errors }) {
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
    const modelCandidates = rankOpenRouterFreeModels(models).slice(0, MAX_MODEL_ATTEMPTS);
    if (modelCandidates.length === 0) throw new Error('未找到可用的免费文本模型');
    const messages = buildCurationMessages(candidates, limit);
    for (const candidate of modelCandidates) {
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
          messages,
          maxTokens: 4096,
          timeoutMs,
          fetchImpl,
          headers: {
            'HTTP-Referer': 'https://topskys.github.io/news-radar',
            'X-Title': 'News Radar',
          },
          reasoning,
        });
        const parsed = parseCurationResponse(raw, candidates, limit);
        if (!parsed) throw new Error(`${model}: 返回格式无法解析`);
        return { provider: 'openrouter', model, intro: parsed.intro, items: parsed.items };
      } catch (error) {
        errors.push(`OpenRouter ${formatError(error)}`);
      }
    }
  } catch (error) {
    errors.push(`OpenRouter ${formatError(error)}`);
  }
  return null;
}

async function curateWithNvidia(candidates, limit, apiKey, { env, timeoutMs, fetchImpl, errors }) {
  if (!apiKey) return null;
  const baseUrl = nvidiaBaseUrl(env);
  try {
    const data = await fetchJson(`${baseUrl}/models`, { apiKey, timeoutMs, fetchImpl });
    const rawModels = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
    const modelCandidates = selectNvidiaModels(rawModels).slice(0, MAX_MODEL_ATTEMPTS);
    if (modelCandidates.length === 0) throw new Error('未找到可用的对话模型');
    const messages = buildCurationMessages(candidates, limit);
    for (const model of modelCandidates) {
      try {
        const raw = await requestChatCompletion({
          url: `${baseUrl}/chat/completions`,
          apiKey,
          model,
          messages,
          maxTokens: 4096,
          timeoutMs,
          fetchImpl,
        });
        const parsed = parseCurationResponse(raw, candidates, limit);
        if (!parsed) throw new Error(`${model}: 返回格式无法解析`);
        return { provider: 'nvidia', model, intro: parsed.intro, items: parsed.items };
      } catch (error) {
        errors.push(`NVIDIA ${formatError(error)}`);
      }
    }
  } catch (error) {
    errors.push(`NVIDIA ${formatError(error)}`);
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
      const reason = typeof entry.reason === 'string' ? entry.reason.trim() : '';
      pruned[id] = {
        summary,
        ...(reason ? { reason } : {}),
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

/**
 * 让免费模型从候选中挑选最多 limit 篇重点资讯，并生成中文导语、摘要与入选理由。
 * 复用按 id 缓存的摘要/理由（兼容只有 summary 的旧缓存），失败时返回 fallback 交由调用方走规则回退。
 */
export async function buildEmailDigestWithAi(
  candidates,
  { env = process.env, limit = DEFAULT_DIGEST_LIMIT, fetchImpl, timeoutMs, cachePath } = {},
) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length === 0) {
    return {
      status: 'empty',
      provider: null,
      model: null,
      intro: '',
      items: [],
      fromCache: 0,
      generated: 0,
    };
  }

  const requestedLimit = Number(limit);
  const effectiveLimit = Math.max(
    1,
    Math.min(
      list.length,
      Number.isFinite(requestedLimit) && requestedLimit > 0
        ? Math.floor(requestedLimit)
        : DEFAULT_DIGEST_LIMIT,
    ),
  );
  const now = Date.now();
  const cache = await loadSummaryCache(cachePath);
  const timeout = resolveTimeout(env, timeoutMs);
  const errors = [];
  const openRouterKey = apiKeyOf(env?.OPENROUTER_API_KEY);
  const nvidiaKey = apiKeyOf(env?.NVIDIA_API_KEY || env?.NVIDIA_NIM_API_KEY);

  let result = null;
  if (openRouterKey) {
    result = await curateWithOpenRouter(list, effectiveLimit, openRouterKey, {
      timeoutMs: timeout,
      fetchImpl,
      errors,
    });
  }
  if (!result && nvidiaKey) {
    result = await curateWithNvidia(list, effectiveLimit, nvidiaKey, {
      env,
      timeoutMs: timeout,
      fetchImpl,
      errors,
    });
  }
  if (!result) {
    const hasKey = Boolean(openRouterKey || nvidiaKey);
    return {
      status: hasKey ? 'fallback' : 'skipped',
      provider: null,
      model: null,
      intro: '',
      items: [],
      fromCache: 0,
      generated: 0,
      error: errors.length > 0 ? errors.join('; ') : undefined,
    };
  }

  let fromCache = 0;
  let generated = 0;
  const items = [];
  for (const entry of result.items) {
    const item = list[entry.index];
    if (!item) continue;
    const key = cacheKeyOf(item);
    const cached =
      key && cache[key] && typeof cache[key] === 'object' && !Array.isArray(cache[key])
        ? cache[key]
        : null;
    const cachedSummary = typeof cached?.summary === 'string' ? cached.summary.trim() : '';
    const cachedReason = typeof cached?.reason === 'string' ? cached.reason.trim() : '';
    const usedCache = Boolean(cachedSummary);
    const summary = cachedSummary || entry.summary;
    const reason = cachedReason || entry.reason;
    if (usedCache) fromCache += 1;
    else generated += 1;
    items.push({ index: entry.index, summary, reason });
    if (cachePath && key) {
      cache[key] = {
        summary,
        ...(reason ? { reason } : {}),
        provider:
          usedCache && typeof cached?.provider === 'string' && cached.provider
            ? cached.provider
            : result.provider,
        model:
          usedCache && typeof cached?.model === 'string' && cached.model
            ? cached.model
            : result.model,
        updatedAt: new Date(now).toISOString(),
      };
    }
  }

  if (items.length === 0) {
    return {
      status: 'fallback',
      provider: null,
      model: null,
      intro: '',
      items: [],
      fromCache: 0,
      generated: 0,
      error: '模型未返回有效的入选文章',
    };
  }

  if (cachePath) {
    const currentIds = new Set(list.map(cacheKeyOf).filter(Boolean));
    await saveSummaryCache(cachePath, pruneSummaryCache(cache, currentIds, now)).catch((error) => {
      console.warn(
        `[email-summary] 写入摘要缓存失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }

  return {
    status: 'ok',
    provider: result.provider,
    model: result.model,
    intro: result.intro,
    items,
    fromCache,
    generated,
  };
}
