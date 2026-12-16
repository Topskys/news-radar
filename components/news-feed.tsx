'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type NewsItem = {
  id: string;
  title: string;
  link: string;
  summary: string;
  image?: string;
  sourceId: string;
  sourceName: string;
  lang: 'zh' | 'en';
  category: string;
  publishedAt: string;
  keywords: string[];
};

type FeedData = { updatedAt: string; items: NewsItem[] };

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
const LANG_LABELS: Record<string, string> = { zh: '中文', en: '英文' };

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function NewsCover({ item }: { item: NewsItem }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const image = item.image?.trim();
  const showImage = Boolean(image) && !failed;

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-fd-secondary">
      <div
        className="flex h-full w-full items-center justify-center bg-gradient-to-br from-fd-secondary via-fd-secondary/70 to-fd-primary/15"
        aria-hidden="true"
      >
        <div className="flex flex-col items-center gap-1.5 text-fd-muted-foreground">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-7 opacity-60"
          >
            <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
          </svg>
          <span className="text-[11px]">暂无封面</span>
        </div>
      </div>
      {showImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt={item.title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-300 group-hover:scale-[1.02] ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

export default function NewsFeed() {
  const [data, setData] = useState<FeedData>({ updatedAt: '', items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lang, setLang] = useState<'all' | 'zh' | 'en'>('all');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    fetch(`${BASE_PATH}/data/news.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<FeedData>;
      })
      .then((payload) => setData(payload))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '未知错误'))
      .finally(() => setLoading(false));
  }, []);

  const categories = useMemo(
    () => ['all', ...Array.from(new Set(data.items.map((item) => item.category)))],
    [data.items],
  );

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return data.items.filter((item) => {
      if (lang !== 'all' && item.lang !== lang) return false;
      if (category !== 'all' && item.category !== category) return false;
      if (
        keyword &&
        !`${item.title} ${item.summary} ${item.sourceName}`.toLowerCase().includes(keyword)
      ) {
        return false;
      }
      return true;
    });
  }, [data.items, lang, category, query]);

  const langOptions: { value: 'all' | 'zh' | 'en'; label: string }[] = [
    { value: 'all', label: '全部' },
    { value: 'zh', label: '中文' },
    { value: 'en', label: '英文' },
  ];

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-4 sm:py-10">
      <header>
        <p className="text-xs text-fd-muted-foreground sm:text-sm">AI 资讯聚合 · 自动订阅与推送</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">News Radar</h1>
        <p className="mt-2 text-xs text-fd-muted-foreground sm:text-sm">
          共 {data.items.length} 条{data.updatedAt ? ` · 更新于 ${formatTime(data.updatedAt)}` : ''}
        </p>
      </header>

      <section className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索标题、摘要或来源…"
          aria-label="搜索资讯"
          className="w-full min-w-0 rounded-lg border border-fd-border bg-fd-background px-3 py-2 text-sm outline-none placeholder:text-fd-muted-foreground focus:border-fd-primary sm:w-auto sm:min-w-56 sm:flex-1"
        />
        <Select value={lang} onValueChange={(value) => setLang(value as 'all' | 'zh' | 'en')}>
          <SelectTrigger aria-label="筛选语言" className="w-full sm:w-32">
            <SelectValue placeholder="全部" />
          </SelectTrigger>
          <SelectContent>
            {langOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.value === 'all' ? '全部' : option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger aria-label="筛选分类" className="w-full sm:w-36">
            <SelectValue placeholder="全部" />
          </SelectTrigger>
          <SelectContent>
            {categories.map((item) => (
              <SelectItem key={item} value={item}>
                {item === 'all' ? '全部' : item}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </section>

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          加载失败：{error}
        </p>
      )}

      {loading && <p className="mt-10 text-center text-sm text-fd-muted-foreground">加载中…</p>}

      {!loading && !error && visible.length === 0 && (
        <p className="mt-10 text-center text-sm text-fd-muted-foreground">
          暂无匹配资讯，可尝试调整筛选条件。
        </p>
      )}

      <div className="mt-6 grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
        {visible.map((item) => (
          <article
            key={item.id}
            className="group w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-fd-border bg-fd-card transition-shadow hover:shadow-md"
          >
            <NewsCover item={item} />
            <div className="p-4 sm:p-5">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-fd-muted-foreground">
                <span className="max-w-full break-words rounded-md bg-fd-secondary px-2 py-0.5 text-fd-secondary-foreground">
                  {item.sourceName}
                </span>
                <span>{LANG_LABELS[item.lang] || item.lang}</span>
                <span>·</span>
                <span>{item.category}</span>
                <span className="ml-auto">{formatTime(item.publishedAt)}</span>
              </div>
              <h2 className="mt-3 text-base font-semibold leading-snug break-words [overflow-wrap:anywhere]">
                <a
                  href={item.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  {item.title}
                </a>
              </h2>
              {item.summary && (
                <p className="mt-2 line-clamp-3 text-sm break-words text-fd-muted-foreground [overflow-wrap:anywhere]">
                  {item.summary}
                </p>
              )}
              {item.keywords.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {item.keywords.slice(0, 4).map((keyword) => (
                    <span
                      key={keyword}
                      className="rounded bg-fd-primary/10 px-1.5 py-0.5 text-[11px] text-fd-primary"
                    >
                      {keyword}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
