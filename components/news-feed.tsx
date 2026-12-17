'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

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
const PAGE_SIZE = 20;
/** 热搜类订阅源：内容时效性弱、会挤占首屏，列表默认排在普通资讯之后。 */
const HOT_SEARCH_SOURCE_IDS = new Set(['bilibili-hot', 'douyin-hot']);
const LANG_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英文' },
];

type LayoutMode = 'grid' | 'list';
const LAYOUT_STORAGE_KEY = 'news-radar-layout';
const LAYOUT_EVENT = 'news-radar-layout-change';
const FAVORITES_STORAGE_KEY = 'news-radar:favorites';
const FAVORITES_EVENT = 'news-radar:favorites-change';

function subscribeFavorites(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(FAVORITES_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(FAVORITES_EVENT, callback);
  };
}

function getFavoritesSnapshot(): string {
  try {
    return window.localStorage.getItem(FAVORITES_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function getFavoritesServerSnapshot(): string {
  return '';
}

function parseFavoriteIds(raw: string): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === 'string'));
  } catch {
    return new Set();
  }
}

function toggleFavorite(id: string) {
  const ids = parseFavoriteIds(getFavoritesSnapshot());
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // 无痕模式等场景下写入失败时忽略，仅影响持久化。
  }
  window.dispatchEvent(new Event(FAVORITES_EVENT));
}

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

function NewsCover({ item, layout }: { item: NewsItem; layout: LayoutMode }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const image = item.image?.trim();

  // 没有封面时不再渲染大块占位，卡片改为紧凑文字卡。
  if (!image) return null;

  // 只有封面加载失败时才回退到小占位，避免首屏出现大片空白。
  if (failed) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center gap-1.5 bg-fd-secondary/50 text-[11px] text-fd-muted-foreground ${
          layout === 'list'
            ? 'h-12 w-full border-b border-fd-border/60 sm:h-auto sm:w-28 sm:flex-col sm:border-r sm:border-b-0'
            : 'h-12 w-full border-b border-fd-border/60'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4 shrink-0 opacity-70"
          aria-hidden="true"
        >
          <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
          <path d="m3 16 5-5 4 4 3-3 6 6" />
          <circle cx="9" cy="9" r="1.5" />
          <path d="M3 3l18 18" />
        </svg>
        <span>封面加载失败</span>
      </div>
    );
  }

  return (
    <div
      className={`relative aspect-video w-full shrink-0 overflow-hidden bg-fd-secondary ${
        layout === 'list' ? 'sm:aspect-auto sm:w-48 md:w-56' : ''
      }`}
    >
      <div
        className="absolute inset-0 bg-gradient-to-br from-fd-secondary via-fd-secondary/70 to-fd-primary/10"
        aria-hidden="true"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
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
    </div>
  );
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lang, setLang] = useState<'all' | 'zh' | 'en'>('all');
  const [category, setCategory] = useState('all');
  const [sources, setSources] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const filterRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const favoritesRaw = useSyncExternalStore(
    subscribeFavorites,
    getFavoritesSnapshot,
    getFavoritesServerSnapshot,
  );
  const favoriteIds = useMemo(() => parseFavoriteIds(favoritesRaw), [favoritesRaw]);
  const layout = useSyncExternalStore(subscribeLayout, getLayoutSnapshot, getLayoutServerSnapshot);
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    getIsMobileSnapshot,
    getIsMobileServerSnapshot,
  );
  const effectiveLayout: LayoutMode = isMobile ? 'grid' : layout;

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
    fetch(`${BASE_PATH}/data/news.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<FeedData>;
      })
      .then((payload) => setData(payload))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '未知错误'))
      .finally(() => setLoading(false));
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

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-4 sm:py-10">
      <header>
        <p className="text-xs text-fd-muted-foreground sm:text-sm">AI 资讯聚合 · 自动订阅与推送</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">News Radar</h1>
        <p className="mt-2 text-xs text-fd-muted-foreground sm:text-sm">
          共 {data.items.length} 条{data.updatedAt ? ` · 更新于 ${formatTime(data.updatedAt)}` : ''}
        </p>
      </header>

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
              onClick={() => setFiltersOpen((open) => !open)}
              aria-expanded={filtersOpen}
              aria-controls="news-filter-panel"
              aria-label={
                activeFilterCount > 0 ? `筛选，已选 ${activeFilterCount} 项` : '打开筛选条件'
              }
              className={`relative inline-flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                filtersOpen || activeFilterCount > 0
                  ? 'border-fd-primary/50 bg-fd-primary/10 text-fd-primary'
                  : 'border-fd-border text-fd-muted-foreground hover:text-fd-foreground'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                className="size-4"
                aria-hidden="true"
              >
                <path d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              {activeFilterCount > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-fd-primary text-[10px] font-medium text-fd-primary-foreground">
                  {activeFilterCount}
                </span>
              )}
            </button>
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

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          加载失败：{error}
        </p>
      )}

      {loading && <p className="mt-10 text-center text-sm text-fd-muted-foreground">加载中…</p>}

      {!loading && !error && visible.length === 0 && (
        <p className="mt-10 text-center text-sm text-fd-muted-foreground">
          {favoritesOnly
            ? favoriteIds.size === 0
              ? '还没有收藏的资讯，点击卡片底部的爱心即可收藏。'
              : '收藏的资讯与当前筛选条件不匹配。'
            : '暂无匹配资讯，可尝试调整筛选条件。'}
        </p>
      )}

      <div
        className={`mt-6 w-full ${
          effectiveLayout === 'grid'
            ? 'grid grid-cols-1 items-start gap-4 sm:grid-cols-2'
            : 'flex flex-col gap-4'
        }`}
      >
        {displayed.map((item) => {
          const hasImage = Boolean(item.image?.trim());
          return (
            <article
              key={item.id}
              className={`group flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-xl border border-fd-border bg-fd-card transition-shadow hover:shadow-md ${
                effectiveLayout === 'list' ? 'sm:flex-row' : ''
              }`}
            >
              <NewsCover item={item} layout={effectiveLayout} />
              <div
                className={`relative min-w-0 flex-1 ${
                  hasImage
                    ? 'p-4 sm:p-5'
                    : 'p-4 before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-gradient-to-r before:from-fd-primary/60 before:via-fd-primary/20 before:to-transparent'
                }`}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-fd-muted-foreground">
                  <span className="max-w-full break-words rounded-md bg-fd-secondary px-2 py-0.5 text-fd-secondary-foreground">
                    {item.sourceName}
                  </span>
                  <span className="ml-auto">{formatTime(item.publishedAt)}</span>
                </div>
                <h2 className="mt-2 text-base font-semibold leading-snug break-words [overflow-wrap:anywhere] sm:mt-3">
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
                  <p className="mt-2 line-clamp-2 text-sm break-words text-fd-muted-foreground [overflow-wrap:anywhere] sm:line-clamp-3">
                    {item.summary}
                  </p>
                )}
                {item.keywords.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 sm:mt-3">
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
                <div className="mt-3 flex items-center justify-end border-t border-fd-border/60 pt-2.5">
                  <button
                    type="button"
                    onClick={() => toggleFavorite(item.id)}
                    aria-pressed={favoriteIds.has(item.id)}
                    aria-label={favoriteIds.has(item.id) ? '取消收藏' : '收藏这条资讯'}
                    title={favoriteIds.has(item.id) ? '取消收藏' : '收藏'}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 ${
                      favoriteIds.has(item.id)
                        ? 'border-fd-primary/50 bg-fd-primary/10 text-fd-primary'
                        : 'border-fd-border text-fd-muted-foreground hover:border-fd-primary/50 hover:text-fd-primary'
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill={favoriteIds.has(item.id) ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="size-3.5"
                      aria-hidden="true"
                    >
                      <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
                    </svg>
                    {favoriteIds.has(item.id) ? '已收藏' : '收藏'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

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
    </main>
  );
}
