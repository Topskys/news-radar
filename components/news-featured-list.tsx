'use client';

import { useState } from 'react';
import { getCategoryDotClass } from '@/lib/category-color';
import { formatRelativeTime, formatTime, isVideoItem, type NewsItem } from '@/lib/news-data';

function FeaturedThumb({ item }: { item: NewsItem }) {
  const [failed, setFailed] = useState(false);
  const image = item.image?.trim();
  if (!image || failed) return null;

  return (
    <span className="relative h-11 w-16 shrink-0 overflow-hidden rounded-lg bg-fd-secondary sm:h-12 sm:w-20">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={image}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover:scale-105"
        onError={() => setFailed(true)}
      />
      {isVideoItem(item) && (
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100"
          aria-hidden="true"
        >
          <span className="flex size-5 items-center justify-center rounded-full bg-black/60 text-white shadow-sm ring-1 ring-white/20">
            <svg viewBox="0 0 24 24" fill="currentColor" className="ml-0.5 size-3">
              <path d="M8 5.5v13l10.5-6.5L8 5.5Z" />
            </svg>
          </span>
        </span>
      )}
    </span>
  );
}

export function NewsFeaturedList({
  items,
  now,
  onOpen,
}: {
  items: NewsItem[];
  now: number;
  onOpen: (item: NewsItem) => void;
}) {
  if (items.length === 0) return null;

  return (
    <ol className="mt-3 divide-y divide-fd-border overflow-hidden rounded-xl border border-fd-border bg-fd-card shadow-sm">
      {items.map((item, index) => (
        <li key={item.id} className="min-w-0">
          <a
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onOpen(item)}
            title={item.title}
            className="group flex min-w-0 items-center gap-3 px-3 py-3 transition-colors hover:bg-fd-secondary/70 focus-visible:bg-fd-secondary/70 focus-visible:outline-none sm:gap-4 sm:px-4"
          >
            <span
              className={`w-5 shrink-0 text-center text-sm font-semibold tabular-nums ${
                index < 3 ? 'text-fd-primary' : 'text-fd-muted-foreground/70'
              }`}
              aria-hidden="true"
            >
              {String(index + 1).padStart(2, '0')}
            </span>
            <FeaturedThumb item={item} />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm leading-snug font-medium break-words text-fd-foreground [overflow-wrap:anywhere] group-hover:underline">
                {item.title}
              </span>
              <span className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[11px] text-fd-muted-foreground">
                <span
                  className={`size-1.5 shrink-0 rounded-full ${getCategoryDotClass(item.category)}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate">{item.sourceName}</span>
                <span aria-hidden="true">·</span>
                <span
                  className="shrink-0 whitespace-nowrap"
                  title={`${item.category} · ${formatTime(item.publishedAt)}`}
                >
                  {formatRelativeTime(item.publishedAt, now)}
                </span>
              </span>
            </span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="hidden size-4 shrink-0 text-fd-muted-foreground/60 transition-[translate,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:text-fd-primary motion-safe:group-hover:translate-x-0.5 sm:block"
              aria-hidden="true"
            >
              <path d="M7 17 17 7M8 7h9v9" />
            </svg>
          </a>
        </li>
      ))}
    </ol>
  );
}
