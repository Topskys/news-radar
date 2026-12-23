'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BASE_PATH, formatRelativeTime, formatTime, type NewsItem } from '@/lib/news-data';
import { curateNews, HOT_SEARCH_SOURCE_IDS, type FeedChannel } from '@/lib/news-curation';
import {
  clearHistory,
  recordRead,
  removeHistoryEntry,
  toggleFavorite,
  useFavoriteIds,
  useHistoryEntries,
} from '@/lib/news-storage';
import { useNewsData } from '@/lib/use-news-data';
import { useNow } from '@/lib/use-now';
import { LogoMark } from './logo';
import { NewsCard } from './news-card';
import { NewsHistoryDialog } from './news-history';

const PAGE_SIZE = 20;
const LANG_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英文' },
];
const FEED_CHANNELS: Array<{
  value: FeedChannel;
  label: string;
  description: string;
}> = [
  { value: 'all', label: '全部', description: '按发布时间展示全部资讯' },
  {
    value: 'headline',
    label: '今日头条',
    description: '近 24 小时按时效、来源与内容完整度自动排序',
  },
  {
    value: 'featured',
    label: '精选',
    description: '按内容深度、来源质量与时效自动挑选',
  },
];

const MOBILE_QUERY = '(max-width: 639px)';

function subscribeMobile(callback: () => void) {
  const media = window.matchMedia(MOBILE_QUERY);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}

function getIsMobileSnapshot() {
  return window.matchMedia(MOBILE_QUERY).matches;
}

function getIsMobileServerSnapshot() {
  return false;
}

type FilterOption = { value: string; label: string };

function ChannelIcon({ channel }: { channel: FeedChannel }) {
  const className = 'size-3.5 shrink-0';
  if (channel === 'headline') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M12 22c4.2 0 7-2.8 7-7 0-2.7-1.6-5.1-4-7.5-.3 1.9-1.4 3.1-3 3.8.3-2.7-.8-5.5-3.4-7.8.2 2.2-.8 4.2-2.4 6.1C5 11.6 5 13.4 5 15c0 4.2 2.8 7 7 7Z" />
        <path d="M12 18c1.7 0 2.8-1.1 2.8-2.7 0-1.3-.8-2.3-2.8-3.8-2 1.5-2.8 2.5-2.8 3.8 0 1.6 1.1 2.7 2.8 2.7Z" />
      </svg>
    );
  }
  if (channel === 'featured') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
        <path d="M19 3v3M17.5 4.5h3" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="7" height="7" x="3" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="14" rx="1" />
      <rect width="7" height="7" x="3" y="14" rx="1" />
    </svg>
  );
}

function FilterGroup({
  label,
  options,
  value,
  onChange,
  allLabel = '全部',
}: {
  label: string;
  options: FilterOption[];
  value: string | string[];
  onChange: (value: string) => void;
  allLabel?: string;
}) {
  const base =
    'rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40';
  const active = 'border-fd-primary bg-fd-primary text-fd-primary-foreground';
  const inactive =
    'border-fd-border bg-fd-background text-fd-muted-foreground hover:border-fd-primary/50 hover:text-fd-foreground';
  const selected = Array.isArray(value) ? value : value === 'all' ? [] : [value];
  const isAll = selected.length === 0;

  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
      <span className="shrink-0 pt-1 text-xs font-medium text-fd-muted-foreground sm:w-10">
        {label}
      </span>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={isAll}
          onClick={() => onChange('all')}
          className={`${base} ${isAll ? active : inactive}`}
        >
          {allLabel}
        </button>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected.includes(option.value)}
            onClick={() => onChange(option.value)}
            className={`${base} ${selected.includes(option.value) ? active : inactive}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function NewsFeed() {
  const { data, loading, error } = useNewsData({ includeMeta: false });
  const now = useNow();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [feedChannel, setFeedChannel] = useState<FeedChannel>('all');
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
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    getIsMobileSnapshot,
    getIsMobileServerSnapshot,
  );

  function openHistory() {
    setFiltersOpen(false);
    setHistoryOpen(true);
  }

  function updateQuery(value: string) {
    setQuery(value);
    setLimit(PAGE_SIZE);
  }

  function updateFeedChannel(value: FeedChannel) {
    setFeedChannel(value);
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
    const names = new Map<string, string>();
    for (const item of data.items) names.set(item.sourceId, item.sourceName);
    return [...names.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
  }, [data.items]);

  const curated = useMemo(() => curateNews(data.items, now), [data.items, now]);
  const channelItems = feedChannel === 'all' ? data.items : curated[feedChannel];

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const filtered = channelItems.filter((item) => {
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
    // 「全部」频道普通资讯优先，热搜条目置后；组内保持原有发布时间顺序（sort 稳定）。
    if (feedChannel !== 'all') return filtered;
    return filtered.sort(
      (a, b) =>
        Number(HOT_SEARCH_SOURCE_IDS.has(a.sourceId)) -
        Number(HOT_SEARCH_SOURCE_IDS.has(b.sourceId)),
    );
  }, [channelItems, feedChannel, lang, category, sources, query, favoritesOnly, favoriteIds]);

  const channelCounts: Record<FeedChannel, number> = {
    all: data.items.length,
    headline: curated.headline.length,
    featured: curated.featured.length,
  };
  const activeChannel =
    FEED_CHANNELS.find((channel) => channel.value === feedChannel) ?? FEED_CHANNELS[0];
  const displayed = visible.slice(0, limit);
  const activeFilterCount =
    Number(lang !== 'all') +
    Number(category !== 'all') +
    Number(sources.length > 0) +
    Number(favoritesOnly);
  const hasAnyCondition = query.trim() !== '' || activeFilterCount > 0;
  const selectedLangLabel = LANG_OPTIONS.find((option) => option.value === lang)?.label;
  const selectedSources = sourceOptions.filter((option) => sources.includes(option.value));
  let emptyMessage = '暂无匹配资讯，可尝试调整筛选条件。';
  if (favoritesOnly) {
    emptyMessage =
      favoriteIds.size === 0
        ? '还没有收藏的资讯，点击卡片中的爱心即可收藏。'
        : '收藏的资讯与当前筛选条件不匹配。';
  } else if (feedChannel !== 'all') {
    emptyMessage = `${activeChannel.label}暂无匹配资讯，可尝试切换频道或调整筛选条件。`;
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

  const useTwoColumns = !isMobile;
  const displayedColumns = useTwoColumns
    ? [
        displayed.filter((_, index) => index % 2 === 0),
        displayed.filter((_, index) => index % 2 === 1),
      ]
    : [displayed];

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-4 sm:py-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs text-fd-muted-foreground sm:text-sm">
            AI 资讯聚合 · 自动订阅与推送
          </p>
          <h1 className="mt-2 flex items-center gap-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
            <LogoMark className="size-7 shrink-0 text-fd-primary sm:size-8" />
            News Radar
          </h1>
          <p className="mt-2 text-xs text-fd-muted-foreground sm:text-sm">
            共 {data.items.length} 条
            {data.updatedAt ? ` · 更新于 ${formatRelativeTime(data.updatedAt, now)}` : ''}
          </p>
        </div>
        <div className="flex w-full items-center justify-end gap-1 sm:w-auto">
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
      </header>

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          加载失败：{error}
        </p>
      )}

      <section ref={filterRef} className="relative mt-6 flex items-start gap-2">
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
              {favoriteIds.size > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-fd-primary text-[10px] font-medium text-fd-primary-foreground">
                  {favoriteIds.size > 99 ? '99+' : favoriteIds.size}
                </span>
              )}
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
            className="absolute left-0 right-0 top-full z-30 mt-2 max-h-[60vh] overflow-y-auto rounded-xl border border-fd-border bg-fd-card p-4 shadow-xl"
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

      {!loading && !error && (
        <nav
          aria-label="资讯频道"
          className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div
            role="group"
            aria-label="资讯频道"
            className="inline-flex w-fit max-w-full items-center gap-1 rounded-xl border border-fd-border bg-fd-background p-1 shadow-sm"
          >
            {FEED_CHANNELS.map((channel) => {
              const active = feedChannel === channel.value;
              return (
                <button
                  key={channel.value}
                  type="button"
                  onClick={() => updateFeedChannel(channel.value)}
                  aria-pressed={active}
                  title={channel.description}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 ${
                    active
                      ? 'bg-fd-primary text-fd-primary-foreground shadow-sm'
                      : 'text-fd-muted-foreground hover:bg-fd-secondary hover:text-fd-foreground'
                  }`}
                >
                  <ChannelIcon channel={channel.value} />
                  {channel.label}
                  <span
                    className={`rounded-full px-1.5 py-px text-[10px] leading-4 font-medium tabular-nums ${
                      active
                        ? 'bg-fd-primary-foreground/20 text-fd-primary-foreground'
                        : 'bg-fd-secondary text-fd-muted-foreground'
                    }`}
                  >
                    {channelCounts[channel.value]}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-fd-muted-foreground">{activeChannel.description}</p>
        </nav>
      )}

      {loading && <p className="mt-10 text-center text-sm text-fd-muted-foreground">加载中…</p>}

      {!loading && !error && visible.length === 0 && (
        <p className="mt-10 text-center text-sm text-fd-muted-foreground">{emptyMessage}</p>
      )}

      {!loading && useTwoColumns ? (
        <div className="mt-6 grid grid-cols-2 items-start gap-4">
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
      ) : (
        !loading && (
          <div className="mt-6 flex w-full flex-col gap-4">
            {displayed.map((item, index) => (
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
        )
      )}

      {!loading && visible.length > limit && (
        <div
          ref={sentinelRef}
          className="mt-6 flex h-10 items-center justify-center gap-2 text-xs text-fd-muted-foreground"
          aria-hidden="true"
        >
          <span className="size-3.5 animate-spin rounded-full border-2 border-fd-border border-t-fd-primary" />
          正在加载更多…
        </div>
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
