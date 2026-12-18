'use client';

export type TavilyResult = {
  title: string;
  url: string;
  content: string;
  score?: number;
  published_date?: string | null;
};

export type TavilyPayload = {
  answer: string;
  results: TavilyResult[];
};

type TavilyResponse = {
  answer?: string;
  results?: TavilyResult[];
  error?: { message?: string };
  detail?: { error?: string };
};

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
const API_KEY = process.env.NEXT_PUBLIC_TAVILY_API_KEY || '';

let domainsPromise: Promise<string[]> | null = null;

/** 从聚合脚本生成的 meta.json 读取已订阅源域名；首次真正发起 AI 搜索时再懒加载并缓存。 */
export function getSubscribedDomains(): Promise<string[]> {
  if (!domainsPromise) {
    domainsPromise = fetch(`${BASE_PATH}/data/meta.json`)
      .then(async (response) => {
        if (!response.ok) return [];
        const meta = (await response.json()) as { domains?: string[] };
        return meta.domains || [];
      })
      .catch(() => {
        domainsPromise = null;
        return [];
      });
  }
  return domainsPromise;
}

/** 调用 Tavily Search：优先匹配订阅源，失败时抛出可直接展示的错误。 */
export async function searchTavily(question: string, domains: string[]): Promise<TavilyPayload> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (API_KEY) headers.Authorization = `Bearer ${API_KEY}`;
  else headers['X-Tavily-Access-Mode'] = 'keyless';

  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query: question,
      topic: 'news',
      search_depth: 'basic',
      max_results: 3,
      // advanced 摘要会跟随提问语言生成（中文提问返回中文摘要，英文提问返回英文摘要）
      include_answer: 'advanced',
      include_domains: domains,
      include_domains_mode: 'prefer',
    }),
  });
  const data = (await response.json()) as TavilyResponse;

  if (!response.ok) {
    const message = data.error?.message || data.detail?.error || `HTTP ${response.status}`;
    throw new Error(message);
  }

  const isZh = /[\u4e00-\u9fff]/.test(question);

  return {
    answer:
      data.answer ||
      (isZh
        ? '未生成摘要，请查看下方来源。'
        : 'No summary generated. Please check the sources below.'),
    results: data.results || [],
  };
}
