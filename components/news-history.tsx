'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatHistoryDate, type HistoryEntry, type NewsItem } from '@/lib/news-data';
import { NewsCard } from './news-card';

export function NewsHistory({
  entries,
  favoriteIds,
  onToggleFavorite,
  onOpen,
  onRemove,
  onClear,
}: {
  entries: HistoryEntry[];
  favoriteIds: Set<string>;
  onToggleFavorite: (id: string) => void;
  onOpen: (item: NewsItem) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  const [confirmingClear, setConfirmingClear] = useState(false);

  useEffect(() => {
    if (!confirmingClear) return;
    const timer = window.setTimeout(() => setConfirmingClear(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmingClear]);

  const groups = useMemo(() => {
    const now = new Date();
    const grouped = new Map<string, HistoryEntry[]>();
    for (const entry of entries) {
      const label = formatHistoryDate(entry.readAt, now);
      const list = grouped.get(label);
      if (list) list.push(entry);
      else grouped.set(label, [entry]);
    }
    return [...grouped.entries()].map(([label, items]) => ({ label, items }));
  }, [entries]);

  return (
    <section aria-label="阅读历史" className="mt-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">阅读历史</h2>
          <p className="mt-1 text-xs text-fd-muted-foreground sm:text-sm">
            共 {entries.length} 篇 · 记录保存在当前浏览器，点击文章标题时自动记录
          </p>
        </div>
        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (confirmingClear) {
                onClear();
                setConfirmingClear(false);
              } else {
                setConfirmingClear(true);
              }
            }}
            className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 ${
              confirmingClear
                ? 'border-red-500/50 bg-red-500/10 text-red-500'
                : 'border-fd-border text-fd-muted-foreground hover:border-red-500/40 hover:text-red-500'
            }`}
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
            {confirmingClear ? '确认清空？' : '清空阅读历史'}
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-fd-border bg-fd-card p-8 text-center">
          <p className="text-sm text-fd-muted-foreground">
            还没有阅读记录，在资讯列表中点击文章标题后会自动出现在这里。
          </p>
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          {groups.map((group) => (
            <div key={group.label}>
              <h3 className="mb-2 text-xs font-medium text-fd-muted-foreground">{group.label}</h3>
              <div className="flex flex-col gap-3">
                {group.items.map((entry) => (
                  <NewsCard
                    key={entry.item.id}
                    item={entry.item}
                    layout="list"
                    favorite={favoriteIds.has(entry.item.id)}
                    onToggleFavorite={onToggleFavorite}
                    onOpen={onOpen}
                    readAt={entry.readAt}
                    onRemoveHistory={onRemove}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
