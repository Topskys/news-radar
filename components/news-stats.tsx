'use client';

import { useMemo, type ReactNode } from 'react';
import {
  formatTime,
  getRecentDateKeys,
  getShanghaiDateKey,
  type HistoryEntry,
  type NewsItem,
  type NewsMeta,
} from '@/lib/news-data';

type CountRow = { label: string; count: number };

function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-fd-border bg-fd-card p-4">
      <p className="text-xs text-fd-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 truncate text-[11px] text-fd-muted-foreground">{hint}</p>}
    </div>
  );
}

function MiniStat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg bg-fd-secondary/50 p-3">
      <p className="text-[11px] text-fd-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 truncate text-[11px] text-fd-muted-foreground">{hint}</p>}
    </div>
  );
}

function StatSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-fd-border bg-fd-card p-4 sm:p-5">
      <header>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-fd-muted-foreground">{description}</p>}
      </header>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-xs text-fd-muted-foreground">{text}</p>;
}

function DistributionBars({
  rows,
  total,
  emptyText,
}: {
  rows: CountRow[];
  total: number;
  emptyText: string;
}) {
  if (rows.length === 0) return <Empty text={emptyText} />;
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => {
        const percent = total > 0 ? Math.round((row.count / total) * 100) : 0;
        return (
          <li key={row.label}>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-fd-foreground" title={row.label}>
                {row.label}
              </span>
              <span className="shrink-0 tabular-nums text-fd-muted-foreground">
                {row.count} 条 · {percent}%
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-fd-secondary">
              <div
                className="h-full rounded-full bg-fd-primary/80"
                style={{ width: `${Math.max(4, (row.count / max) * 100)}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function TrendChart({
  data,
  label,
  emptyText,
}: {
  data: Array<{ key: string; count: number }>;
  label: string;
  emptyText: string;
}) {
  const total = data.reduce((sum, day) => sum + day.count, 0);
  if (total === 0) return <Empty text={emptyText} />;
  const max = Math.max(1, ...data.map((day) => day.count));

  return (
    <div
      className="flex items-stretch gap-1.5 sm:gap-2"
      role="img"
      aria-label={`${label}，共 ${total} 条`}
    >
      {data.map((day) => {
        const height = day.count > 0 ? Math.max(6, Math.round((day.count / max) * 100)) : 0;
        const dayLabel = day.key.slice(5).replace('-', '/');
        return (
          <div key={day.key} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="h-3 text-[10px] leading-none tabular-nums text-fd-muted-foreground">
              {day.count}
            </span>
            <div
              className="flex h-24 w-full max-w-8 items-end overflow-hidden rounded-t-md bg-fd-secondary/60"
              title={`${day.key}：${day.count} 条`}
            >
              <div
                className="w-full rounded-t-md bg-fd-primary/80 transition-[height]"
                style={{ height: `${height}%` }}
              />
            </div>
            <span className="text-[10px] leading-none tabular-nums text-fd-muted-foreground">
              {dayLabel}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function NewsStats({
  items,
  meta,
  history,
  favoriteIds,
}: {
  items: NewsItem[];
  meta: NewsMeta | null;
  history: HistoryEntry[];
  favoriteIds: Set<string>;
}) {
  const computed = useMemo(() => {
    const langCounts = { zh: 0, en: 0 };
    const categoryCounts = new Map<string, number>();
    const sourceCounts = new Map<string, { name: string; count: number }>();

    for (const item of items) {
      langCounts[item.lang === 'en' ? 'en' : 'zh'] += 1;
      categoryCounts.set(item.category, (categoryCounts.get(item.category) || 0) + 1);
      const sourceKey = item.sourceId || item.sourceName;
      const source = sourceCounts.get(sourceKey);
      if (source) source.count += 1;
      else sourceCounts.set(sourceKey, { name: item.sourceName, count: 1 });
    }

    const now = new Date();
    const dayKeys = getRecentDateKeys(7, now);
    const recentDayKeys = new Set(dayKeys);
    const feedByDay = new Map<string, number>();
    for (const item of items) {
      const key = getShanghaiDateKey(new Date(item.publishedAt));
      if (recentDayKeys.has(key)) feedByDay.set(key, (feedByDay.get(key) || 0) + 1);
    }

    const readByDay = new Map<string, number>();
    const readBySource = new Map<string, { name: string; count: number }>();
    let lastReadAt = '';
    for (const entry of history) {
      const readTime = Date.parse(entry.readAt);
      if (!Number.isNaN(readTime)) {
        const key = getShanghaiDateKey(new Date(readTime));
        if (recentDayKeys.has(key)) readByDay.set(key, (readByDay.get(key) || 0) + 1);
        if (!lastReadAt || readTime > Date.parse(lastReadAt)) lastReadAt = entry.readAt;
      }
      const sourceKey = entry.item.sourceId || entry.item.sourceName;
      const source = readBySource.get(sourceKey);
      if (source) source.count += 1;
      else readBySource.set(sourceKey, { name: entry.item.sourceName || '未知来源', count: 1 });
    }

    const categoryRows = [...categoryCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'));

    const sourceRows = [...sourceCounts.values()]
      .map(({ name, count }) => ({ label: name, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'));

    const topReadSources = [...readBySource.values()]
      .map(({ name, count }) => ({ label: name, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
      .slice(0, 5);

    return {
      langCounts,
      categoryRows,
      sourceRows,
      topReadSources,
      feedSourceCount: sourceCounts.size,
      readSourceCount: readBySource.size,
      lastReadAt,
      feedTrend: dayKeys.map((key) => ({ key, count: feedByDay.get(key) || 0 })),
      readTrend: dayKeys.map((key) => ({ key, count: readByDay.get(key) || 0 })),
    };
  }, [items, history]);

  const metaStats = meta?.stats;
  const failedSources = meta?.sources?.filter((source) => source.status === 'error') ?? [];
  const enabledSources = metaStats?.sources ?? computed.feedSourceCount;
  const lastRunDescription = meta?.lastRunAt
    ? `最近运行 ${formatTime(meta.lastRunAt)}${meta.finishedAt ? ` · 完成于 ${formatTime(meta.finishedAt)}` : ''}`
    : '来自 public/data/meta.json';

  return (
    <section aria-label="数据统计" className="mt-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">数据统计</h2>
        <p className="mt-1 text-xs text-fd-muted-foreground sm:text-sm">
          基于当前资讯数据与本地阅读、收藏记录实时统计
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="当前资讯"
          value={items.length}
          hint={`中文 ${computed.langCounts.zh} · 英文 ${computed.langCounts.en}`}
        />
        <StatCard
          label="订阅源"
          value={enabledSources}
          hint={`当前资讯覆盖 ${computed.feedSourceCount} 个来源`}
        />
        <StatCard
          label="已读文章"
          value={history.length}
          hint={
            history.length > 0
              ? `来自 ${computed.readSourceCount} 个来源`
              : '点击文章标题后开始记录'
          }
        />
        <StatCard label="收藏文章" value={favoriteIds.size} hint="保存在当前浏览器" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <StatSection title="发布趋势" description="近 7 天发布的资讯数量">
          <TrendChart data={computed.feedTrend} label="近 7 天发布趋势" emptyText="暂无资讯数据" />
        </StatSection>
        <StatSection
          title="阅读趋势"
          description={
            computed.lastReadAt
              ? `近 7 天阅读数量 · 最近阅读 ${formatTime(computed.lastReadAt)}`
              : '近 7 天阅读数量'
          }
        >
          <TrendChart
            data={computed.readTrend}
            label="近 7 天阅读趋势"
            emptyText="还没有阅读记录，点击文章标题后这里会出现阅读趋势。"
          />
        </StatSection>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <StatSection title="分类分布" description={`当前共 ${items.length} 条资讯`}>
          <DistributionBars
            rows={computed.categoryRows}
            total={items.length}
            emptyText="暂无资讯数据"
          />
        </StatSection>
        <StatSection title="语言分布" description={`当前共 ${items.length} 条资讯`}>
          <DistributionBars
            rows={[
              { label: '中文', count: computed.langCounts.zh },
              { label: '英文', count: computed.langCounts.en },
            ]}
            total={items.length}
            emptyText="暂无资讯数据"
          />
        </StatSection>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <StatSection title="来源排行" description="当前资讯条数最多的前 10 个来源">
          <DistributionBars
            rows={computed.sourceRows.slice(0, 10)}
            total={items.length}
            emptyText="暂无资讯数据"
          />
        </StatSection>
        <StatSection
          title="常读来源"
          description={
            history.length > 0
              ? `已读 ${history.length} 篇，覆盖 ${computed.readSourceCount} 个来源`
              : '按阅读次数排序的前 5 个来源'
          }
        >
          <DistributionBars
            rows={computed.topReadSources}
            total={history.length}
            emptyText="暂无阅读记录"
          />
        </StatSection>
      </div>

      <StatSection title="聚合运行数据" description={lastRunDescription}>
        {metaStats ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MiniStat
                label="抓取源"
                value={`${metaStats.ok ?? 0} / ${metaStats.sources ?? enabledSources}`}
                hint={metaStats.failed ? `失败 ${metaStats.failed} 个` : '全部正常'}
              />
              <MiniStat
                label="抓取条目"
                value={metaStats.fetched ?? 0}
                hint={`过滤后 ${metaStats.filtered ?? 0} 条`}
              />
              <MiniStat
                label="保留资讯"
                value={metaStats.kept ?? 0}
                hint={`去重后 ${metaStats.deduped ?? 0} 条`}
              />
              <MiniStat
                label="本次新增"
                value={metaStats.new ?? 0}
                hint={`待推送 ${metaStats.pending ?? 0} 条`}
              />
            </div>
            {failedSources.length > 0 ? (
              <div className="mt-4 rounded-lg border border-red-500/25 bg-red-500/5 p-3">
                <p className="text-xs font-medium text-red-500">
                  抓取异常源（{failedSources.length}）
                </p>
                <ul className="mt-2 space-y-1.5">
                  {failedSources.map((source) => (
                    <li key={source.id} className="text-xs text-fd-muted-foreground">
                      <span className="font-medium text-fd-foreground">{source.name}</span>
                      {source.error && (
                        <span
                          className="ml-1 line-clamp-2 break-words text-red-500/90"
                          title={source.error}
                        >
                          {source.error}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-4 text-xs text-fd-muted-foreground">所有启用的订阅源抓取正常。</p>
            )}
          </>
        ) : (
          <Empty text="暂无聚合运行数据，等待下一次聚合运行后生成。" />
        )}
      </StatSection>
    </section>
  );
}
