'use client';

import { useState } from 'react';
import { BASE_PATH, formatRelativeTime, formatTime } from '@/lib/news-data';
import {
  clearHistory,
  recordRead,
  removeHistoryEntry,
  useFavoriteIds,
  useHistoryEntries,
} from '@/lib/news-storage';
import { useNewsData } from '@/lib/use-news-data';
import { useNow } from '@/lib/use-now';
import { NewsHistoryDialog } from './news-history';
import { NewsStats } from './news-stats';

export default function StatsPage() {
  const { data, meta, loading, error } = useNewsData();
  const favoriteIds = useFavoriteIds();
  const historyEntries = useHistoryEntries();
  const now = useNow();
  const [historyOpen, setHistoryOpen] = useState(false);

  return (
    <main className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-4 sm:py-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs text-fd-muted-foreground sm:text-sm">AI 资讯聚合 · 数据概览</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">数据统计</h1>
          <p className="mt-2 text-xs text-fd-muted-foreground sm:text-sm">
            基于当前资讯数据与本地阅读、收藏记录实时统计
            {data.updatedAt ? (
              <>
                {' · '}
                <span title={formatTime(data.updatedAt)}>
                  更新于 {formatRelativeTime(data.updatedAt, now)}
                </span>
              </>
            ) : (
              ''
            )}
          </p>
        </div>
        <div className="flex w-full items-center gap-1 sm:w-auto">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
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
            href={`${BASE_PATH}/`}
            className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-fd-primary bg-fd-primary px-3 py-2 text-xs font-medium text-fd-primary-foreground shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 sm:flex-none sm:px-4"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-3.5 shrink-0"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
            返回资讯
          </a>
        </div>
      </header>

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          加载失败：{error}
        </p>
      )}

      {loading ? (
        <div className="mt-6 space-y-4" role="status" aria-label="正在加载统计数据">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-[88px] animate-pulse rounded-xl border border-fd-border bg-fd-card"
              />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, index) => (
              <div
                key={index}
                className="h-56 animate-pulse rounded-xl border border-fd-border bg-fd-card"
              />
            ))}
          </div>
          <span className="sr-only">加载中…</span>
        </div>
      ) : (
        <div className="mt-6">
          <NewsStats
            items={data.items}
            meta={meta}
            history={historyEntries}
            favoriteIds={favoriteIds}
            now={now}
          />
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
