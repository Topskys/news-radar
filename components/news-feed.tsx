'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  BASE_PATH,
  formatTime,
  type FeedData,
  type LayoutMode,
  type NewsItem,
  type NewsMeta,
} from '@/lib/news-data';
import {
  clearHistory,
  recordRead,
  removeHistoryEntry,
  toggleFavorite,
  useFavoriteIds,
  useHistoryEntries,
} from '@/lib/news-storage';
import { NewsCard } from './news-card';
import { NewsHistory } from './news-history';
import { NewsStats } from './news-stats';

const PAGE_SIZE = 20;
/** 热搜类订阅源：内容时效性弱、会挤占首屏，列表默认排在普通资讯之后。 */
const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);
const LANG_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英文' },
];

type ViewMode = 'feed' | 'history' | 'stats';

const VIEW_OPTIONS: Array<{ value: ViewMode; label: string; icon: ReactNode }> = [
  {
    value: 'feed',
    label: '资讯',
    icon: (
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
        <path d="M4 5h16v14H4zM8 9h8M8 13h8M8 17h5" />
      </svg>
    ),
  },
  {
    value: 'history',
    label: '阅读历史',
    icon: (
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
        <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    value: 'stats',
    label: '数据统计',
    icon: (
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
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </svg>
    ),
  },
];

const LAYOUT_STORAGE_KEY = 'news-radar-layout';
const LAYOUT_EVENT = 'news-radar-layout-change';

function subscribeLayout(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(LAYOUT_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(LAYOUT_EVENT, callback);
  };
}

function getLayoutSnapshot(): LayoutMode {
  try {
    return window.localStorage.getItem(LAYOUT_STORAGE_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function getLayoutServerSnapshot(): LayoutMode {
  return 'grid';
}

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

function changeLayout(next: LayoutMode) {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, next);
  } catch {
    // 无痕模式等场景下无法写入时，仍然通过自定义事件即时切换。
  }
  window.dispatchEvent(new Event(LAYOUT_EVENT));
}

type FilterOption = { value: string; label: string };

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
  const [data, setData] = useState<FeedData>({ updatedAt: '', items: [] });
  const [meta, setMeta] = useState<NewsMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState<ViewMode>('feed');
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
  const layout = useSyncExternalStore(subscribeLayout, getLayoutSnapshot, getLayoutServerSnapshot);
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    getIsMobileSnapshot,
    getIsMobileServerSnapshot,
  );
  const effectiveLayout: LayoutMode = isMobile ? 'grid' : layout;

  function changeView(next: ViewMode) {
    setView(next);
    setFiltersOpen(false);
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
    let cancelled = false;
    fetch(`${BASE_PATH}/data/news.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<FeedData>;
      })
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '未知错误');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    fetch(`${BASE_PATH}/data/meta.json`)
      .then((response) => (response.ok ? (response.json() as Promise<NewsMeta>) : null))
      .then((payload) => {
        if (!cancelled && payload) setMeta(payload);
      })
      .catch(() => {
        // 统计数据加载失败不影响资讯流展示。
      });

    return () => {
      cancelled = true;
    };
  }, []);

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

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const filtered = data.items.filter((item) => {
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
    // 普通资讯优先，热搜条目置后；组内保持原有发布时间顺序（sort 稳定）。
    return filtered.sort(
      (a, b) =>
        Number(HOT_SEARCH_SOURCE_IDS.has(a.sourceId)) -
        Number(HOT_SEARCH_SOURCE_IDS.has(b.sourceId)),
    );
  }, [data.items, lang, category, sources, query, favoritesOnly, favoriteIds]);

  const displayed = visible.slice(0, limit);
  const activeFilterCount =
    Number(lang !== 'all') +
    Number(category !== 'all') +
    Number(sources.length > 0) +
    Number(favoritesOnly);
  const hasAnyCondition = query.trim() !== '' || activeFilterCount > 0;
  const selectedLangLabel = LANG_OPTIONS.find((option) => option.value === lang)?.label;
  const selectedSources = sourceOptions.filter((option) => sources.includes(option.value));

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (view !== 'feed' || !sentinel || visible.length <= limit) return;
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
  }, [view, visible.length, limit]);

  const useTwoColumns = effectiveLayout === 'grid' && !isMobile;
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
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">News Radar</h1>
          <p className="mt-2 text-xs text-fd-muted-foreground sm:text-sm">
            共 {data.items.length} 条
            {data.updatedAt ? ` · 更新于 ${formatTime(data.updatedAt)}` : ''}
          </p>
        </div>
        <div
          role="group"
          aria-label="页面视图"
          className="inline-flex w-full shrink-0 rounded-xl border border-fd-border bg-fd-background p-1 shadow-sm sm:w-auto"
        >
          {VIEW_OPTIONS.map((option) => {
            const active = view === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => changeView(option.value)}
                aria-pressed={active}
                className={`inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 sm:flex-none sm:gap-1.5 sm:px-4 ${
                  active
                    ? 'bg-fd-primary text-fd-primary-foreground'
                    : 'text-fd-muted-foreground hover:text-fd-foreground'
                }`}
              >
                <span className="hidden shrink-0 sm:inline-flex">{option.icon}</span>
                {option.label}
                {option.value === 'history' && historyEntries.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                      active
                        ? 'bg-fd-primary-foreground/20 text-fd-primary-foreground'
                        : 'bg-fd-secondary text-fd-muted-foreground'
                    }`}
                  >
                    {historyEntries.length > 99 ? '99+' : historyEntries.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          加载失败：{error}
        </p>
      )}

      {view === 'feed' && (
        <>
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

            <div
              className="hidden h-[46px] shrink-0 items-center rounded-xl border border-fd-border bg-fd-background p-0.5 shadow-sm sm:inline-flex"
              role="group"
              aria-label="卡片布局"
            >
              <button
                type="button"
                onClick={() => changeLayout('grid')}
                aria-label="卡片视图：图片在上，两列"
                aria-pressed={effectiveLayout === 'grid'}
                title="卡片视图：图片在上，两列"
                className={`inline-flex h-full w-9 items-center justify-center rounded-lg text-xs font-medium transition-colors ${
                  effectiveLayout === 'grid'
                    ? 'bg-fd-primary text-fd-primary-foreground'
                    : 'text-fd-muted-foreground hover:text-fd-foreground'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-4 shrink-0"
                  aria-hidden="true"
                >
                  <rect width="7" height="7" x="3" y="3" rx="1" />
                  <rect width="7" height="7" x="14" y="3" rx="1" />
                  <rect width="7" height="7" x="14" y="14" rx="1" />
                  <rect width="7" height="7" x="3" y="14" rx="1" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => changeLayout('list')}
                aria-label="列表视图：左图右文，单列"
                aria-pressed={effectiveLayout === 'list'}
                title="列表视图：左图右文，单列"
                className={`inline-flex h-full w-9 items-center justify-center rounded-lg text-xs font-medium transition-colors ${
                  effectiveLayout === 'list'
                    ? 'bg-fd-primary text-fd-primary-foreground'
                    : 'text-fd-muted-foreground hover:text-fd-foreground'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="size-4 shrink-0"
                  aria-hidden="true"
                >
                  <rect width="6" height="6" x="3" y="4" rx="1" />
                  <path d="M13 7h8M3 17h6M13 14h8M13 20h8" />
                </svg>
              </button>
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

          {loading && <p className="mt-10 text-center text-sm text-fd-muted-foreground">加载中…</p>}

          {!loading && !error && visible.length === 0 && (
            <p className="mt-10 text-center text-sm text-fd-muted-foreground">
              {favoritesOnly
                ? favoriteIds.size === 0
                  ? '还没有收藏的资讯，点击卡片中的爱心即可收藏。'
                  : '收藏的资讯与当前筛选条件不匹配。'
                : '暂无匹配资讯，可尝试调整筛选条件。'}
            </p>
          )}

          {!loading && useTwoColumns ? (
            <div className="mt-6 grid grid-cols-2 items-start gap-4">
              {displayedColumns.map((column, columnIndex) => (
                <div key={columnIndex} className="flex min-w-0 flex-col gap-4">
                  {column.map((item) => (
                    <NewsCard
                      key={item.id}
                      item={item}
                      layout={effectiveLayout}
                      favorite={favoriteIds.has(item.id)}
                      onToggleFavorite={toggleFavorite}
                      onOpen={recordRead}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            !loading && (
              <div className="mt-6 flex w-full flex-col gap-4">
                {displayed.map((item) => (
                  <NewsCard
                    key={item.id}
                    item={item}
                    layout={effectiveLayout}
                    favorite={favoriteIds.has(item.id)}
                    onToggleFavorite={toggleFavorite}
                    onOpen={recordRead}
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
        </>
      )}

      {view === 'history' && (
        <NewsHistory
          entries={historyEntries}
          favoriteIds={favoriteIds}
          onToggleFavorite={toggleFavorite}
          onOpen={recordRead}
          onRemove={removeHistoryEntry}
          onClear={clearHistory}
        />
      )}

      {view === 'stats' &&
        (loading ? (
          <p className="mt-10 text-center text-sm text-fd-muted-foreground">加载中…</p>
        ) : (
          <NewsStats
            items={data.items}
            meta={meta}
            history={historyEntries}
            favoriteIds={favoriteIds}
          />
        ))}
    </main>
  );
}
