'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { getSubscribedDomains, searchTavily, type TavilyResult } from '@/lib/tavily';

const EXAMPLES = [
  '最近有哪些大模型发布？',
  'AI Agent 领域有什么新进展？',
  '开源模型有哪些值得关注的新动态？',
];

export default function AiSearch() {
  const [query, setQuery] = useState('');
  const [domains, setDomains] = useState<string[]>([]);
  const [answer, setAnswer] = useState('');
  const [results, setResults] = useState<TavilyResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [asked, setAsked] = useState('');

  useEffect(() => {
    getSubscribedDomains()
      .then(setDomains)
      .catch(() => setDomains([]));
  }, []);

  async function search(value: string) {
    const question = value.trim();
    if (!question || loading) return;

    setAsked(question);
    setAnswer('');
    setResults([]);
    setError('');
    setLoading(true);

    try {
      const data = await searchTavily(question, domains);
      setAnswer(data.answer);
      setResults(data.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : '搜索失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(query);
  }

  return (
    <section className="mx-auto w-full max-w-6xl px-3 sm:px-4">
      <div className="rounded-2xl border border-fd-border bg-fd-card p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xl" aria-hidden>
            ✨
          </span>
          <h2 className="text-base font-semibold sm:text-lg">AI 搜索</h2>
          <span className="rounded-md bg-fd-primary/10 px-2 py-0.5 text-xs text-fd-primary">
            Tavily
          </span>
        </div>
        <p className="mt-1 text-xs text-fd-muted-foreground sm:text-sm">
          用自然语言提问，AI 汇总答案并附上来源；优先检索本站订阅的资讯源。
        </p>

        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="例如：本周 AI Agent 有哪些重要进展？"
            aria-label="AI 搜索问题"
            className="w-full min-w-0 rounded-lg border border-fd-border bg-fd-background px-3 py-2.5 text-sm outline-none placeholder:text-fd-muted-foreground focus:border-fd-primary sm:w-auto sm:flex-1"
          />
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="w-full rounded-lg bg-fd-primary px-5 py-2.5 text-sm font-medium text-fd-primary-foreground transition-opacity disabled:opacity-50 sm:w-auto"
          >
            {loading ? '搜索中…' : '提问'}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => {
                setQuery(example);
                void search(example);
              }}
              disabled={loading}
              className="rounded-full border border-fd-border px-3 py-1 text-xs text-fd-muted-foreground transition-colors hover:border-fd-primary hover:text-fd-primary disabled:opacity-50"
            >
              {example}
            </button>
          ))}
        </div>

        {error && (
          <p className="mt-5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
            AI 搜索暂时不可用：{error}
            <span className="mt-1 block text-xs text-fd-muted-foreground">
              可稍后重试，或使用下方的本地筛选查找资讯。Keyless 额度用尽时可配置
              <code className="mx-1">NEXT_PUBLIC_TAVILY_API_KEY</code>。
            </span>
          </p>
        )}

        {answer && (
          <div className="mt-5 rounded-lg border border-fd-primary/20 bg-fd-primary/5 p-4">
            <p className="text-xs font-medium text-fd-primary">AI 摘要 · {asked}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{answer}</p>
          </div>
        )}

        {results.length > 0 && (
          <div className="mt-5">
            <p className="text-xs font-medium text-fd-muted-foreground">参考来源</p>
            <ol className="mt-2 space-y-2">
              {results.map((item, index) => (
                <li key={`${item.url}-${index}`} className="rounded-lg border border-fd-border p-3">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-medium hover:underline"
                  >
                    {index + 1}. {item.title}
                  </a>
                  <p className="mt-1 line-clamp-2 text-xs text-fd-muted-foreground">
                    {item.content}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        )}

        <p className="mt-4 text-[11px] text-fd-muted-foreground">
          搜索由 Tavily 提供，答案由 AI 生成，可能与原文有偏差，请以来源链接为准。
        </p>
      </div>
    </section>
  );
}
