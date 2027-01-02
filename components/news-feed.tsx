'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BASE_PATH, formatRelativeTime, formatTime, type NewsItem } from '@/lib/news-data';
import {
  buildDailyDigest,
  buildWeeklyTopics,
  curateNews,
  HOT_SEARCH_SOURCE_IDS,
} from '@/lib/news-curation';
import {
  clearHistory,
  recordRead,
  removeHistoryEntry,
  toggleFavorite,
  useFavoriteIds,
  useHistoryEntries,
} from '@/lib/news-storage';
import { useNewsData, useNewsDigest } from '@/lib/use-news-data';
import { useNow } from '@/lib/use-now';
import { NewsCard } from './news-card';
import { NewsDigestSection } from './news-digest';
import { NewsFeaturedList } from './news-featured-list';
import { NewsFeedSkeleton } from './news-feed-skeleton';
import { NewsHistoryDialog } from './news-history';

const PAGE_SIZE = 20;
const MAX_WEEKLY_TOPICS = 10;
const LANG_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英文' },
];

const MOBILE_QUERY = '(max-width: 639px)';
const DESKTOP_QUERY = '(min-width: 1024px)';

function getFeedSourceRank(sourceId: string) {
  if (sourceId === 'douyin-hot') return 0;
  return HOT_SEARCH_SOURCE_IDS.has(sourceId) ? 2 : 1;
}

function subscribeColumnCount(callback: () => void) {
  const mobile = window.matchMedia(MOBILE_QUERY);
  const desktop = window.matchMedia(DESKTOP_QUERY);
  mobile.addEventListener('change', callback);
  desktop.addEventListener('change', callback);
  return () => {
    mobile.removeEventListener('change', callback);
    desktop.removeEventListener('change', callback);
  };
}

function getColumnCountSnapshot() {
  if (window.matchMedia(MOBILE_QUERY).matches) return 1;
  if (window.matchMedia(DESKTOP_QUERY).matches) return 3;
  return 2;
}

function getColumnCountServerSnapshot() {
  return 2;
}

function normalizeWeeklyTopics(value: unknown): Array<{ name: string; count: number }> {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const topics: Array<{ name: string; count: number }> = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as { name?: unknown; count?: unknown };
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!name || seen.has(name)) continue;
    let count = 1;
    if (record.count !== undefined && record.count !== null) {
      if (typeof record.count !== 'number' || !Number.isFinite(record.count) || record.count <= 0) {
        continue;
      }
      count = record.count;
    }
    seen.add(name);
    topics.push({ name, count });
    if (topics.length >= MAX_WEEKLY_TOPICS) break;
  }
  return topics;
}

type FilterOption = { value: string; label: string; count?: number };

function SectionHeading({
  id,
  icon,
  title,
  description,
  action,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-fd-primary/10 text-fd-primary">
          {icon}
        </span>
        <h2 id={id} className="text-sm font-semibold tracking-tight sm:text-[15px]">
          {title}
        </h2>
      </div>
      <div className="flex items-center gap-2">
        <p className="text-xs text-fd-muted-foreground">{description}</p>
        {action}
      </div>
    </div>
  );
}

function FilterGroup({
  label,
  options,
  value,
  onChange,
  allLabel = '全部',
  initialVisible,
}: {
  label: string;
  options: FilterOption[];
  value: string | string[];
  onChange: (value: string) => void;
  allLabel?: string;
  initialVisible?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const base =
    'rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40';
  const active = 'border-fd-primary bg-fd-primary text-fd-primary-foreground';
  const inactive =
    'border-fd-border bg-fd-background text-fd-muted-foreground hover:border-fd-primary/50 hover:text-fd-foreground';
  const selected = Array.isArray(value) ? value : value === 'all' ? [] : [value];
  const isAll = selected.length === 0;
  const collapsible = initialVisible !== undefined && options.length > initialVisible;
  const visibleOptions =
    !collapsible || expanded
      ? options
      : options.filter(
          (option, index) => index < initialVisible || selected.includes(option.value),
        );
  const hiddenCount = options.length - visibleOptions.length;

  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
      <span className="shrink-0 pt-1 text-xs font-medium text-fd-muted-foreground sm:w-10">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={isAll}
          onClick={() => onChange('all')}
          className={`${base} ${isAll ? active : inactive}`}
        >
          {allLabel}
        </button>
        {visibleOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected.includes(option.value)}
            aria-label={
              option.count !== undefined ? `${option.label}，${option.count} 条` : undefined
            }
            onClick={() => onChange(option.value)}
            title={option.count !== undefined ? `${option.label} · ${option.count} 条` : undefined}
            className={`${base} ${selected.includes(option.value) ? active : inactive}`}
          >
            {option.label}
            {option.count !== undefined && (
              <span className="ml-1 tabular-nums opacity-60">{option.count}</span>
            )}
          </button>
        ))}
        {collapsible && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
            className="rounded-full px-1.5 py-1 text-xs text-fd-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
          >
            {expanded ? '收起' : `展开其余 ${hiddenCount} 个`}
          </button>
        )}
      </div>
    </div>
  );
}

export default function NewsFeed() {
  const { data, loading, error } = useNewsData({ includeMeta: false });
  const generatedDigest = useNewsDigest();
  const now = useNow();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [lang, setLang] = useState<'all' | 'zh' | 'en'>('all');
  const [category, setCategory] = useState('all');
  const [sources, setSources] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const filterRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const favoriteIds = useFavoriteIds();
  const historyEntries = useHistoryEntries();
  const columnCount = useSyncExternalStore(
    subscribeColumnCount,
    getColumnCountSnapshot,
    getColumnCountServerSnapshot,
  );

  function openHistory() {
    setFiltersOpen(false);
    setHistoryOpen(true);
  }

  function updateQuery(value: string) {
    setQuery(value);
    setLimit(PAGE_SIZE);
  }

  function updateLang(value: 'all' | 'zh' | 'en') {
    setLang(value);
    setLimit(PAGE_SIZE);
  }

  function updateCategory(value: string) {
    setCategory(value);
    setLimit(PAGE_SIZE);
  }

  function updateSource(value: string) {
    setSources((prev) => {
      if (value === 'all') return [];
      return prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value];
    });
    setLimit(PAGE_SIZE);
  }

  function clearAll() {
    setQuery('');
    setLang('all');
    setCategory('all');
    setSources([]);
    setFavoritesOnly(false);
    setLimit(PAGE_SIZE);
  }

  useEffect(() => {
    if (!filtersOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setFiltersOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setFiltersOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [filtersOpen]);

  const categoryOptions = useMemo(
    () =>
      Array.from(new Set(data.items.map((item) => item.category))).map((value) => ({
        value,
        label: value,
      })),
    [data.items],
  );

  const sourceOptions = useMemo(() => {
    const sources = new Map<string, { label: string; count: number }>();
    for (const item of data.items) {
      const current = sources.get(item.sourceId);
      if (current) current.count += 1;
      else sources.set(item.sourceId, { label: item.sourceName, count: 1 });
    }
    return [...sources.entries()]
      .map(([value, { label, count }]) => ({ value, label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'));
  }, [data.items]);

  // 精选、摘要与热词按 5 分钟粒度重算，避免每次相对时间刷新都重新扫描全部资讯。
  const curationNow = useMemo(() => Math.floor(now / (5 * 60_000)) * (5 * 60_000), [now]);
  const curated = useMemo(() => curateNews(data.items, curationNow), [data.items, curationNow]);
  const ruleDigest = useMemo(
    () => buildDailyDigest(data.items, curationNow),
    [data.items, curationNow],
  );
  const weeklyTopics = useMemo(() => {
    const generated = normalizeWeeklyTopics(generatedDigest?.weeklyTopics);
    if (generated.length > 0) return generated;
    return ruleDigest.weeklyTopics ?? buildWeeklyTopics(data.items, curationNow);
  }, [generatedDigest, ruleDigest, data.items, curationNow]);
  const digest = useMemo(() => {
    if (!generatedDigest?.summary.trim()) return { ...ruleDigest, weeklyTopics };
    const summary = generatedDigest.summary.trim();
    // 规则兜底逻辑与聚合脚本一致；若生成时与当前数据存在差异，仍以生成快照为准。
    if (summary === ruleDigest.summary) return { ...ruleDigest, weeklyTopics };
    return {
      ...ruleDigest,
      summary,
      topics: generatedDigest.topics.length > 0 ? generatedDigest.topics : ruleDigest.topics,
      weeklyTopics,
      windowHours: generatedDigest.windowHours,
      total: generatedDigest.total,
      source: generatedDigest.source,
      model: generatedDigest.model,
      generatedAt: generatedDigest.generatedAt,
    };
  }, [generatedDigest, ruleDigest, weeklyTopics]);

  const activeFilterCount =
    Number(lang !== 'all') +
    Number(category !== 'all') +
    Number(sources.length > 0) +
    Number(favoritesOnly);
  const hasAnyCondition = query.trim() !== '' || activeFilterCount > 0;

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    // 首页顶部已展示的头条与精选不再在瀑布流中重复出现；启用筛选时展示全部匹配结果。
    const featuredIds = new Set<string>();
    if (!hasAnyCondition) {
      for (const item of curated.headline) featuredIds.add(item.id);
      for (const item of curated.featured) featuredIds.add(item.id);
    }
    const filtered = data.items.filter((item) => {
      if (!hasAnyCondition && featuredIds.has(item.id)) return false;
      if (favoritesOnly && !favoriteIds.has(item.id)) return false;
      if (lang !== 'all' && item.lang !== lang) return false;
      if (category !== 'all' && item.category !== category) return false;
      if (sources.length > 0 && !sources.includes(item.sourceId)) return false;
      if (
        keyword &&
        !`${item.title} ${item.summary} ${item.sourceName}`.toLowerCase().includes(keyword)
      ) {
        return false;
      }
      return true;
    });
    // 抖音 AI 技术热门视频置顶，普通资讯随后，其他热搜词置后；组内保持原有发布时间顺序（sort 稳定）。
    return filtered.sort((a, b) => getFeedSourceRank(a.sourceId) - getFeedSourceRank(b.sourceId));
  }, [
    data.items,
    curated,
    hasAnyCondition,
    favoritesOnly,
    favoriteIds,
    lang,
    category,
    sources,
    query,
  ]);

  const displayed = visible.slice(0, limit);
  const selectedLangLabel = LANG_OPTIONS.find((option) => option.value === lang)?.label;
  const selectedSources = sourceOptions.filter((option) => sources.includes(option.value));
  let emptyMessage = '暂无匹配资讯，可尝试调整筛选条件。';
  if (favoritesOnly) {
    emptyMessage =
      favoriteIds.size === 0
        ? '还没有收藏的资讯，点击卡片中的爱心即可收藏。'
        : '收藏的资讯与当前筛选条件不匹配。';
  }

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || visible.length <= limit) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((current) => Math.min(current + PAGE_SIZE, visible.length));
        }
      },
      { rootMargin: '300px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visible.length, limit]);

  const displayedColumns = Array.from({ length: columnCount }, (_, columnIndex) =>
    displayed.filter((_, index) => index % columnCount === columnIndex),
  );

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6">
      <header className="flex flex-col">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          AI 资讯聚合 · 自动订阅与推送
        </h1>
        <div className="mt-2 flex items-center justify-between gap-2">
          {loading ? (
            <span className="skeleton-shimmer block h-3.5 w-40 rounded" aria-hidden="true" />
          ) : (
            <p className="min-w-0 text-xs text-fd-muted-foreground sm:text-sm">
              共 {data.items.length} 条
              {data.updatedAt ? ` · 更新于 ${formatRelativeTime(data.updatedAt, now)}` : ''}
            </p>
          )}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={openHistory}
              aria-label="阅读历史"
              title="阅读历史"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-fd-muted-foreground transition-colors hover:bg-fd-secondary hover:text-fd-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-4"
                aria-hidden="true"
              >
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />
              </svg>
            </button>
            <a
              href={`${BASE_PATH}/docs/timeline/`}
              aria-label="资讯时间线"
              title="资讯时间线"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-fd-muted-foreground transition-colors hover:bg-fd-secondary hover:text-fd-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-4"
                aria-hidden="true"
              >
                <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
              </svg>
            </a>
            <a
              href={`${BASE_PATH}/stats/`}
              aria-label="数据统计"
              title="数据统计"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-fd-muted-foreground transition-colors hover:bg-fd-secondary hover:text-fd-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-4"
                aria-hidden="true"
              >
                <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
              </svg>
            </a>
          </div>
        </div>
      </header>

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          加载失败：{error}
        </p>
      )}

      {loading && <NewsFeedSkeleton />}

      {!loading && !error && (
        <>
          <NewsDigestSection
            digest={digest}
            weeklyTopics={weeklyTopics}
            now={now}
            updatedAt={data.updatedAt}
          />

          {curated.headline.length > 0 && (
            <section aria-labelledby="headline-heading" className="mt-8">
              <SectionHeading
                id="headline-heading"
                icon={
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-3.5"
                    aria-hidden="true"
                  >
                    <path d="M12 22c4.2 0 7-2.8 7-7 0-2.7-1.6-5.1-4-7.5-.3 1.9-1.4 3.1-3 3.8.3-2.7-.8-5.5-3.4-7.8.2 2.2-.8 4.2-2.4 6.1C5 11.6 5 13.4 5 15c0 4.2 2.8 7 7 7Z" />
                    <path d="M12 18c1.7 0 2.8-1.1 2.8-2.7 0-1.3-.8-2.3-2.8-3.8-2 1.5-2.8 2.5-2.8 3.8 0 1.6 1.1 2.7 2.8 2.7Z" />
                  </svg>
                }
                title="今日头条"
                description="近 24 小时最值得关注的要闻"
              />
              {curated.headline.map((item) => (
                <NewsCard
                  key={item.id}
                  item={item}
                  layout="horizontal"
                  favorite={favoriteIds.has(item.id)}
                  onToggleFavorite={toggleFavorite}
                  onOpen={recordRead}
                  now={now}
                  priority
                />
              ))}
            </section>
          )}

          {curated.featured.length > 0 && (
            <section aria-labelledby="featured-heading" className="mt-8">
              <SectionHeading
                id="featured-heading"
                icon={
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-3.5"
                    aria-hidden="true"
                  >
                    <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
                    <path d="M19 3v3M17.5 4.5h3" />
                  </svg>
                }
                title="精选推荐"
                description="综合内容深度、来源质量与时效挑选"
              />
              <NewsFeaturedList items={curated.featured} now={now} onOpen={recordRead} />
            </section>
          )}

          <section
            ref={filterRef}
            aria-label="筛选资讯"
            className="relative mt-8 flex items-start gap-2"
          >
            <div
              className={`min-w-0 flex-1 rounded-xl border bg-fd-background shadow-sm transition-colors ${
                filtersOpen
                  ? 'border-fd-primary ring-2 ring-fd-primary/15'
                  : 'border-fd-border hover:border-fd-primary/40'
              }`}
            >
              <div className="flex items-center gap-2 px-3 py-2">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-4 shrink-0 text-fd-muted-foreground"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => updateQuery(event.target.value)}
                  onFocus={() => setFiltersOpen(true)}
                  onClick={() => setFiltersOpen(true)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setFiltersOpen(false);
                  }}
                  placeholder="筛选资讯标题、摘要或来源…"
                  aria-label="筛选资讯标题、摘要或来源"
                  aria-controls="news-filter-panel"
                  className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-fd-muted-foreground"
                />
                {hasAnyCondition && (
                  <button
                    type="button"
                    onClick={clearAll}
                    aria-label="清除搜索和筛选"
                    className="rounded-md p-1 text-fd-muted-foreground transition-colors hover:bg-fd-secondary hover:text-fd-foreground"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      className="size-3.5"
                      aria-hidden="true"
                    >
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setFavoritesOnly((only) => !only);
                    setLimit(PAGE_SIZE);
                  }}
                  aria-pressed={favoritesOnly}
                  aria-label={favoritesOnly ? '显示全部资讯' : '仅看收藏'}
                  title={favoritesOnly ? '显示全部资讯' : '仅看收藏'}
                  className={`relative inline-flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 ${
                    favoritesOnly
                      ? 'border-fd-primary/50 bg-fd-primary/10 text-fd-primary'
                      : 'border-fd-border text-fd-muted-foreground hover:text-fd-foreground'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill={favoritesOnly ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-4"
                    aria-hidden="true"
                  >
                    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
                  </svg>
                </button>
              </div>
              {activeFilterCount > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-fd-border/70 px-3 py-2">
                  {favoritesOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        setFavoritesOnly(false);
                        setLimit(PAGE_SIZE);
                      }}
                      aria-label="移除筛选：仅看收藏"
                      className="inline-flex items-center gap-1 rounded-full bg-fd-primary/10 px-2 py-0.5 text-xs text-fd-primary transition-colors hover:bg-fd-primary/15"
                    >
                      仅看收藏
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                  {lang !== 'all' && selectedLangLabel && (
                    <button
                      type="button"
                      onClick={() => updateLang('all')}
                      aria-label={`移除语言筛选：${selectedLangLabel}`}
                      className="inline-flex items-center gap-1 rounded-full bg-fd-primary/10 px-2 py-0.5 text-xs text-fd-primary transition-colors hover:bg-fd-primary/15"
                    >
                      {selectedLangLabel}
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                  {category !== 'all' && (
                    <button
                      type="button"
                      onClick={() => updateCategory('all')}
                      aria-label={`移除分类筛选：${category}`}
                      className="inline-flex items-center gap-1 rounded-full bg-fd-primary/10 px-2 py-0.5 text-xs text-fd-primary transition-colors hover:bg-fd-primary/15"
                    >
                      {category}
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                  {selectedSources.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => updateSource(option.value)}
                      aria-label={`移除订阅源筛选：${option.label}`}
                      className="inline-flex max-w-full items-center gap-1 rounded-full bg-fd-primary/10 px-2 py-0.5 text-xs break-words text-fd-primary transition-colors [overflow-wrap:anywhere] hover:bg-fd-primary/15"
                    >
                      {option.label}
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filtersOpen && (
              <div
                id="news-filter-panel"
                className="absolute left-0 right-0 top-full z-30 mt-2 max-h-[50vh] overflow-y-auto rounded-xl border border-fd-border bg-fd-card p-4 shadow-xl"
              >
                <div className="flex items-center justify-between gap-3 pb-3">
                  <span className="text-xs font-medium text-fd-muted-foreground">筛选条件</span>
                  <span className="text-xs text-fd-muted-foreground" aria-live="polite">
                    找到 {visible.length} 条
                  </span>
                </div>
                <div className="space-y-3 border-t border-fd-border pt-3">
                  <FilterGroup
                    label="语言"
                    options={LANG_OPTIONS}
                    value={lang}
                    onChange={(value) => updateLang(value as 'all' | 'zh' | 'en')}
                    allLabel="全部语言"
                  />
                  <FilterGroup
                    label="分类"
                    options={categoryOptions}
                    value={category}
                    onChange={updateCategory}
                    allLabel="全部分类"
                  />
                  <FilterGroup
                    label="订阅源"
                    options={sourceOptions}
                    value={sources}
                    onChange={updateSource}
                    allLabel="全部订阅源"
                    initialVisible={12}
                  />
                </div>
                {activeFilterCount > 0 && (
                  <div className="mt-3 flex justify-end border-t border-fd-border pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        updateLang('all');
                        updateCategory('all');
                        updateSource('all');
                        setFavoritesOnly(false);
                        setLimit(PAGE_SIZE);
                      }}
                      className="text-xs text-fd-primary hover:underline"
                    >
                      清除筛选
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <section aria-labelledby="feed-heading" className="mt-8">
            <SectionHeading
              id="feed-heading"
              icon={
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-3.5"
                  aria-hidden="true"
                >
                  <rect width="7" height="7" x="3" y="3" rx="1" />
                  <rect width="7" height="7" x="14" y="3" rx="1" />
                  <rect width="7" height="7" x="14" y="14" rx="1" />
                  <rect width="7" height="7" x="3" y="14" rx="1" />
                </svg>
              }
              title={hasAnyCondition ? '筛选结果' : '全部资讯'}
              description={
                hasAnyCondition ? `找到 ${visible.length} 条匹配资讯` : '按发布时间、热搜排序'
              }
            />

            {visible.length === 0 ? (
              <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-fd-border bg-fd-card/60 px-4 py-10 text-center">
                <span
                  className="flex size-10 items-center justify-center rounded-full bg-fd-secondary text-fd-muted-foreground"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-4"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3M8 11h6" />
                  </svg>
                </span>
                <p className="max-w-md text-sm text-fd-muted-foreground">{emptyMessage}</p>
                {hasAnyCondition && (
                  <button
                    type="button"
                    onClick={clearAll}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-fd-primary px-3 py-1.5 text-xs font-medium text-fd-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
                  >
                    清除筛选
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {displayedColumns.map((column, columnIndex) => (
                  <div key={columnIndex} className="flex min-w-0 flex-col gap-4">
                    {column.map((item, index) => (
                      <NewsCard
                        key={item.id}
                        item={item}
                        favorite={favoriteIds.has(item.id)}
                        onToggleFavorite={toggleFavorite}
                        onOpen={recordRead}
                        now={now}
                        priority={index < 2}
                      />
                    ))}
                  </div>
                ))}
              </div>
            )}

            {visible.length > limit && (
              <div
                ref={sentinelRef}
                className="mt-6 flex h-10 items-center justify-center gap-2 text-xs text-fd-muted-foreground"
                aria-hidden="true"
              >
                <span className="size-3.5 animate-spin rounded-full border-2 border-fd-border border-t-fd-primary" />
                正在加载更多…
              </div>
            )}
          </section>
        </>
      )}

      <NewsHistoryDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        entries={historyEntries}
        onOpen={recordRead}
        onRemove={removeHistoryEntry}
        onClear={clearHistory}
      />
    </main>
  );
}
