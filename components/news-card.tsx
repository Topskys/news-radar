'use client';

import { useState, type CSSProperties } from 'react';
import { getCategoryDotClass } from '@/lib/category-color';
import {
  cleanSummary,
  formatRelativeTime,
  formatTime,
  isVideoItem,
  type NewsItem,
} from '@/lib/news-data';

const HEART_BURST_PARTICLES: Array<{ x: string; y: string; className: string }> = [
  { x: '0px', y: '-14px', className: 'size-1.5 bg-amber-400' },
  { x: '10px', y: '-10px', className: 'size-1 bg-rose-400' },
  { x: '13px', y: '2px', className: 'size-1 bg-amber-400' },
  { x: '8px', y: '11px', className: 'size-1 bg-rose-400' },
  { x: '-9px', y: '10px', className: 'size-1 bg-amber-400' },
  { x: '-12px', y: '-3px', className: 'size-1 bg-rose-400' },
  { x: '-8px', y: '-11px', className: 'size-1 bg-amber-400' },
];

function NewsCover({
  item,
  priority,
  horizontal = false,
  onOpen,
}: {
  item: NewsItem;
  priority?: boolean;
  horizontal?: boolean;
  onOpen?: (item: NewsItem) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const image = item.image?.trim();
  const video = isVideoItem(item);

  // 没有封面时不再渲染大块占位，卡片改为紧凑文字卡。
  if (!image) return null;

  // 封面加载失败时直接收起封面区域，像无图卡片一样压缩高度。
  if (failed) return null;

  return (
    <a
      href={item.link}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => onOpen?.(item)}
      title={item.title}
      className={`relative block shrink-0 overflow-hidden bg-fd-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-fd-primary/50 ${
        horizontal
          ? 'aspect-video w-full sm:aspect-auto sm:h-auto sm:min-h-56 sm:w-2/5'
          : 'aspect-video w-full'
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
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        referrerPolicy="no-referrer"
        className={`absolute inset-0 h-full w-full object-cover transition-[opacity,scale] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover:scale-[1.045] ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      {video && (
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-within:opacity-100"
          aria-hidden="true"
        >
          <span className="flex size-11 items-center justify-center rounded-full bg-black/55 text-white shadow-lg ring-1 ring-white/25 backdrop-blur-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover:scale-110">
            <svg viewBox="0 0 24 24" fill="currentColor" className="ml-0.5 size-5">
              <path d="M8 5.5v13l10.5-6.5L8 5.5Z" />
            </svg>
          </span>
        </span>
      )}
    </a>
  );
}

export function NewsCard({
  item,
  favorite,
  onToggleFavorite,
  onOpen,
  now,
  priority,
  layout = 'vertical',
}: {
  item: NewsItem;
  favorite: boolean;
  onToggleFavorite: (id: string) => void;
  onOpen: (item: NewsItem) => void;
  now: number;
  priority?: boolean;
  layout?: 'vertical' | 'horizontal';
}) {
  const hasImage = Boolean(item.image?.trim());
  const summary = cleanSummary(item.summary);
  const keywords = Array.from(new Set(item.keywords.filter(Boolean)));
  const visibleKeywords = keywords.slice(0, 3);
  const extraKeywords = keywords.slice(3);
  const horizontal = layout === 'horizontal';
  const [heartAnim, setHeartAnim] = useState<{ id: number; kind: 'in' | 'out' } | null>(null);

  const handleToggleFavorite = () => {
    const nextFavorite = !favorite;
    onToggleFavorite(item.id);
    setHeartAnim((prev) => ({ id: (prev?.id ?? 0) + 1, kind: nextFavorite ? 'in' : 'out' }));
  };

  return (
    <article
      className={`group flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-xl border border-fd-border bg-fd-card transition-[translate,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-fd-primary/35 hover:shadow-[0_14px_34px_-16px_rgb(0_0_0/0.22)] motion-safe:hover:-translate-y-1 dark:hover:shadow-[0_14px_34px_-16px_rgb(0_0_0/0.65)] ${
        horizontal ? 'sm:flex-row' : ''
      }`}
    >
      <NewsCover item={item} priority={priority} horizontal={horizontal} onOpen={onOpen} />
      <div
        className={`min-w-0 flex-1 ${horizontal ? 'p-4 sm:p-6' : hasImage ? 'p-4 sm:p-5' : 'p-4'}`}
      >
        <div className="flex min-w-0 flex-nowrap items-center justify-between gap-2 text-xs text-fd-muted-foreground">
          <span
            title={`${item.category} · ${item.sourceName}`}
            className="flex min-w-0 items-center gap-1.5"
          >
            <span
              className={`size-1.5 shrink-0 rounded-full ${getCategoryDotClass(item.category)}`}
              aria-hidden="true"
            />
            <span className="min-w-0 truncate">{item.sourceName}</span>
          </span>
          <span className="shrink-0 whitespace-nowrap" title={formatTime(item.publishedAt)}>
            {formatRelativeTime(item.publishedAt, now)}
          </span>
        </div>
        <h2 className="mt-2 text-base font-semibold leading-snug break-words [overflow-wrap:anywhere] sm:mt-3">
          <a
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onOpen(item)}
            title={item.title}
            className="line-clamp-2 hover:underline"
          >
            {item.title}
          </a>
        </h2>
        {summary && (
          <p className="mt-2 line-clamp-5 text-[13.5px] leading-5 break-words text-fd-muted-foreground [overflow-wrap:anywhere]">
            {summary}
          </p>
        )}
        <div className="mt-2 flex items-center gap-2 sm:mt-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {visibleKeywords.map((keyword) => (
              <span
                key={keyword}
                className="rounded bg-fd-primary/10 px-1.5 py-0.5 text-[11px] text-fd-primary"
              >
                {keyword}
              </span>
            ))}
            {extraKeywords.length > 0 && (
              <span
                title={extraKeywords.join('、')}
                className="rounded bg-fd-secondary px-1.5 py-0.5 text-[11px] text-fd-muted-foreground"
              >
                +{extraKeywords.length}
                <span className="sr-only"> 个更多标签</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleToggleFavorite}
            aria-pressed={favorite}
            aria-label={favorite ? '取消收藏' : '收藏这条资讯'}
            title={favorite ? '取消收藏' : '收藏'}
            className={`relative -my-1.5 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 ${
              favorite
                ? 'text-rose-500 hover:bg-rose-500/10 dark:text-rose-400'
                : 'text-fd-muted-foreground hover:bg-fd-secondary hover:text-rose-500 dark:hover:text-rose-400'
            }`}
          >
            {heartAnim?.kind === 'in' && (
              <span
                key={`burst-${heartAnim.id}`}
                className="pointer-events-none absolute inset-0"
                aria-hidden="true"
              >
                <span className="favorite-ring absolute inset-1 rounded-full border-2 border-rose-400/70" />
                {HEART_BURST_PARTICLES.map((particle, index) => (
                  <span
                    key={index}
                    className={`favorite-particle absolute left-1/2 top-1/2 rounded-full ${particle.className}`}
                    style={
                      {
                        '--favorite-x': particle.x,
                        '--favorite-y': particle.y,
                      } as CSSProperties
                    }
                  />
                ))}
              </span>
            )}
            <svg
              key={`heart-${heartAnim?.id ?? 'idle'}`}
              viewBox="0 0 24 24"
              fill={favorite ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`size-4 ${
                heartAnim ? (heartAnim.kind === 'in' ? 'favorite-pop' : 'favorite-unpop') : ''
              }`}
              aria-hidden="true"
            >
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
          </button>
        </div>
      </div>
    </article>
  );
}
