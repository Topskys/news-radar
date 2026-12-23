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
      <header>
        <p className="text-xs text-fd-muted-foreground sm:text-sm">AI 资讯聚合 · 数据概览</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">数据统计</h1>
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="min-w-0 text-xs text-fd-muted-foreground sm:text-sm">
            本地实时统计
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
          <div className="flex shrink-0 items-center gap-1">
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
              aria-label="返回资讯"
              title="返回资讯"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-fd-muted-foreground transition-colors hover:bg-fd-secondary hover:text-fd-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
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
                <path d="m15 18-6-6 6-6" />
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
