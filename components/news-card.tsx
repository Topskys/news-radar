'use client';

import { useState } from 'react';
import { cleanSummary, formatTime, type LayoutMode, type NewsItem } from '@/lib/news-data';

function NewsCover({
  item,
  layout,
  hideMobile,
}: {
  item: NewsItem;
  layout: LayoutMode;
  hideMobile?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const image = item.image?.trim();

  // 没有封面时不再渲染大块占位，卡片改为紧凑文字卡。
  if (!image) return null;

  // 封面加载失败时直接收起封面区域，像无图卡片一样压缩高度。
  if (failed) return null;

  return (
    <div
      className={`relative aspect-video w-full shrink-0 overflow-hidden bg-fd-secondary ${
        layout === 'list' ? 'sm:aspect-auto sm:w-48 md:w-56' : ''
      } ${hideMobile ? 'hidden sm:block' : ''}`}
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

export function NewsCard({
  item,
  layout,
  favorite,
  onToggleFavorite,
  onOpen,
  readAt,
  onRemoveHistory,
  hideMobileCover,
}: {
  item: NewsItem;
  layout: LayoutMode;
  favorite: boolean;
  onToggleFavorite: (id: string) => void;
  onOpen: (item: NewsItem) => void;
  readAt?: string;
  onRemoveHistory?: (id: string) => void;
  hideMobileCover?: boolean;
}) {
  const hasImage = Boolean(item.image?.trim());
  const summary = cleanSummary(item.summary);

  return (
    <article
      className={`group flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-xl border border-fd-border bg-fd-card transition-shadow hover:shadow-md ${
        layout === 'list' ? 'sm:flex-row' : ''
      }`}
    >
      <NewsCover item={item} layout={layout} hideMobile={hideMobileCover} />
      <div className={`min-w-0 flex-1 ${hasImage ? 'p-4 sm:p-5' : 'p-4'}`}>
        <div className="flex min-w-0 flex-nowrap items-center justify-between gap-2 text-xs text-fd-muted-foreground">
          <span
            title={item.sourceName}
            className="min-w-0 shrink truncate text-fd-muted-foreground"
          >
            {item.sourceName}
          </span>
          <span className="shrink-0 whitespace-nowrap">{formatTime(item.publishedAt)}</span>
        </div>
        <h2 className="mt-2 text-base font-semibold leading-snug break-words [overflow-wrap:anywhere] sm:mt-3">
          <a
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onOpen(item)}
            className="hover:underline"
          >
            {item.title}
          </a>
        </h2>
        {summary && (
          <p className="mt-2 line-clamp-2 text-sm break-words text-fd-muted-foreground [overflow-wrap:anywhere] sm:line-clamp-3">
            {summary}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 sm:mt-3">
          {item.keywords.slice(0, 4).map((keyword) => (
            <span
              key={keyword}
              className="rounded bg-fd-primary/10 px-1.5 py-0.5 text-[11px] text-fd-primary"
            >
              {keyword}
            </span>
          ))}
          <button
            type="button"
            onClick={() => onToggleFavorite(item.id)}
            aria-pressed={favorite}
            aria-label={favorite ? '取消收藏' : '收藏这条资讯'}
            title={favorite ? '取消收藏' : '收藏'}
            className={`inline-flex shrink-0 items-center justify-center border-0 bg-transparent p-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 ${
              favorite ? 'text-fd-primary' : 'text-fd-muted-foreground hover:text-fd-primary'
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill={favorite ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-3.5"
              aria-hidden="true"
            >
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
          </button>
        </div>
        {readAt && (
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-fd-border/70 pt-2 text-xs text-fd-muted-foreground">
            <span className="min-w-0 truncate">阅读于 {formatTime(readAt)}</span>
            {onRemoveHistory && (
              <button
                type="button"
                onClick={() => onRemoveHistory(item.id)}
                aria-label={`从阅读历史移除：${item.title}`}
                title="从阅读历史移除"
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-fd-secondary hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
              >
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
                  <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
                </svg>
                移除
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
