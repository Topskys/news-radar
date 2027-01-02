'use client';

import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { getCategoryDotClass } from '@/lib/category-color';
import {
  BASE_PATH,
  formatHistoryDate,
  formatRelativeTime,
  formatTime,
  isVideoItem,
  type NewsItem,
} from '@/lib/news-data';
import {
  formatClock,
  formatDayShort,
  formatWeekday,
  groupNewsByDay,
  isUnknownDateKey,
} from '@/lib/news-timeline';
import { useNewsData } from '@/lib/use-news-data';
import { useNow } from '@/lib/use-now';

const INITIAL_DAYS = 2;
const DAYS_PER_PAGE = 5;
const NAV_INITIAL_DAYS = 10;

function TimelineEntry({ item }: { item: NewsItem }) {
  const video = isVideoItem(item);

  return (
    <li className="relative pb-4 pl-6 last:pb-0 sm:pl-7">
      <span
        className={`absolute left-0 top-2 size-2 rounded-full ring-4 ring-fd-card ${getCategoryDotClass(item.category)}`}
        aria-hidden="true"
      />
      <div className="flex items-start gap-3">
        <time
          dateTime={item.publishedAt}
          className="w-10 shrink-0 pt-0.5 text-[11px] tabular-nums text-fd-muted-foreground sm:w-11"
        >
          {formatClock(item.publishedAt)}
        </time>
        <div className="min-w-0 flex-1">
          <a
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
            title={item.title}
            className="line-clamp-2 text-[13.5px] font-medium leading-5 break-words [overflow-wrap:anywhere] hover:text-fd-primary hover:underline"
          >
            {item.title}
          </a>
          {video && (
            <div className="mt-1 text-[11px]">
              <span className="rounded bg-fd-primary/10 px-1 py-0.5 text-fd-primary">视频</span>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function TimelineSkeleton() {
  return (
    <div className="mt-6 space-y-4" role="status" aria-busy="true">
      {[0, 1].map((group) => (
        <div key={group} className="rounded-xl border border-fd-border bg-fd-card p-4">
          <div className="flex items-center justify-between">
            <span className="skeleton-shimmer block h-4 w-32 rounded" aria-hidden="true" />
            <span className="skeleton-shimmer block h-3 w-16 rounded" aria-hidden="true" />
          </div>
          <div className="mt-4 space-y-3">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-start gap-3 pl-6">
                <span className="skeleton-shimmer block h-3 w-10 rounded" aria-hidden="true" />
                <span className="skeleton-shimmer block h-4 flex-1 rounded" aria-hidden="true" />
              </div>
            ))}
          </div>
        </div>
      ))}
      <span className="sr-only">正在加载时间线…</span>
    </div>
  );
}

export default function NewsTimeline() {
  const { data, loading, error } = useNewsData({ includeMeta: false });
  const now = useNow();
  const [dayCount, setDayCount] = useState(INITIAL_DAYS);
  const [navExpanded, setNavExpanded] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const days = useMemo(() => groupNewsByDay(data.items), [data.items]);
  const visibleDays = days.slice(0, dayCount);
  const navDays = navExpanded ? days : days.slice(0, NAV_INITIAL_DAYS);
  const videoCount = useMemo(
    () => data.items.filter((item) => isVideoItem(item)).length,
    [data.items],
  );

  function jumpToDay(event: MouseEvent<HTMLAnchorElement>, dateKey: string, index: number) {
    event.preventDefault();
    window.history.replaceState(null, '', `#day-${dateKey}`);
    const scrollToTarget = () => {
      const target = document.getElementById(`day-${dateKey}`);
      if (!target) return;
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const rect = target.getBoundingClientRect();
      const farJump = rect.top > window.innerHeight * 2 || rect.bottom < -window.innerHeight * 2;
      target.scrollIntoView({
        behavior: reduceMotion || farJump ? 'auto' : 'smooth',
        block: 'start',
      });
    };
    if (index + 1 > dayCount) {
      // 目标日期尚未渲染时先扩大渲染范围，等这一帧提交后再滚动到锚点。
      setDayCount(index + 1);
      requestAnimationFrame(() => requestAnimationFrame(scrollToTarget));
    } else {
      scrollToTarget();
    }
  }

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || days.length <= dayCount) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setDayCount((current) => Math.min(current + DAYS_PER_PAGE, days.length));
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [days.length, dayCount]);

  return (
    <div className="not-prose">
      <div className="flex items-center justify-between gap-2">
        {loading ? (
          <span className="skeleton-shimmer block h-3.5 w-40 rounded" aria-hidden="true" />
        ) : (
          <p className="min-w-0 text-xs text-fd-muted-foreground sm:text-sm">
            共 {data.items.length} 条 · {days.length} 天
            {videoCount > 0 ? ` · 视频 ${videoCount} 条` : ''}
            {data.updatedAt ? ` · 更新于 ${formatRelativeTime(data.updatedAt, now)}` : ''}
          </p>
        )}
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
            className="size-4"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </a>
      </div>

      {error && (
        <p className="mt-6 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          加载失败：{error}
        </p>
      )}

      {loading && <TimelineSkeleton />}

      {!loading && !error && days.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-fd-border bg-fd-card/60 px-4 py-10 text-center text-sm text-fd-muted-foreground">
          暂无资讯，聚合脚本运行后即可查看时间线。
        </div>
      )}

      {!loading && !error && days.length > 0 && (
        <>
          <nav
            aria-label="按日期跳转"
            className="mt-4 flex items-center gap-1.5 overflow-x-auto rounded-xl border border-fd-border bg-fd-card px-3 py-2"
          >
            {navDays.map((day, index) => (
              <a
                key={day.dateKey}
                href={`#day-${day.dateKey}`}
                onClick={(event) => jumpToDay(event, day.dateKey, index)}
                className="shrink-0 rounded-full border border-fd-border px-2.5 py-1 text-xs text-fd-muted-foreground transition-colors hover:border-fd-primary/50 hover:text-fd-foreground"
              >
                {formatDayShort(day.dateKey)}
                <span className="ml-1 tabular-nums opacity-60">{day.items.length}</span>
              </a>
            ))}
            {days.length > NAV_INITIAL_DAYS && (
              <button
                type="button"
                aria-expanded={navExpanded}
                onClick={() => setNavExpanded((current) => !current)}
                className="shrink-0 rounded-full px-1.5 py-1 text-xs text-fd-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
              >
                {navExpanded ? '收起' : `展开全部 ${days.length} 天`}
              </button>
            )}
          </nav>

          <div className="mt-4 space-y-4">
            {visibleDays.map((day) => (
              <section
                key={day.dateKey}
                id={`day-${day.dateKey}`}
                aria-labelledby={`day-heading-${day.dateKey}`}
                className="scroll-mt-20 rounded-xl border border-fd-border bg-fd-card p-4 sm:p-5"
              >
                <div className="flex flex-col gap-2 border-b border-fd-border pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <h2
                        id={`day-heading-${day.dateKey}`}
                        className="text-sm font-semibold tracking-tight sm:text-[15px]"
                      >
                        {isUnknownDateKey(day.dateKey)
                          ? '时间未知'
                          : formatHistoryDate(day.items[0].publishedAt, new Date(now))}
                      </h2>
                      {!isUnknownDateKey(day.dateKey) && (
                        <span className="text-xs text-fd-muted-foreground">
                          {formatWeekday(day.dateKey)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-fd-muted-foreground">
                      <span className="tabular-nums">
                        {day.items.length} 条 · {day.sourceCount} 个来源
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-fd-muted-foreground">
                    {day.categoryGroups.map((group) => (
                      <span
                        key={group.category}
                        className="inline-flex items-center gap-1 rounded bg-fd-secondary px-1.5 py-0.5"
                      >
                        <span
                          className={`size-1.5 rounded-full ${getCategoryDotClass(group.category)}`}
                          aria-hidden="true"
                        />
                        <span>{group.category}</span>
                        <span className="tabular-nums opacity-60">{group.items.length}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="mt-3 space-y-4">
                  {day.categoryGroups.map((group, groupIndex) => {
                    const headingId = `day-${day.dateKey}-category-${groupIndex}`;
                    return (
                      <section key={group.category} aria-label={group.category}>
                        <div className="space-y-2.5">
                          {group.sourceGroups.map((sourceGroup, sourceIndex) => {
                            const sourceHeadingId = `${headingId}-source-${sourceIndex}`;
                            return (
                              <section
                                key={sourceGroup.sourceKey}
                                aria-labelledby={sourceHeadingId}
                                className="rounded-lg border border-fd-border/70 bg-fd-background/50 px-3 py-2.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <h4
                                    id={sourceHeadingId}
                                    className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-fd-muted-foreground"
                                  >
                                    <span
                                      className={`size-1.5 shrink-0 rounded-full ${getCategoryDotClass(group.category)}`}
                                      aria-hidden="true"
                                    />
                                    <span className="truncate">{sourceGroup.sourceName}</span>
                                  </h4>
                                  <span className="shrink-0 text-[11px] tabular-nums text-fd-muted-foreground">
                                    {sourceGroup.items.length} 条
                                  </span>
                                </div>
                                <ol className="relative mt-2 before:absolute before:bottom-2 before:left-[3px] before:top-2 before:w-px before:bg-fd-border">
                                  {sourceGroup.items.map((item) => (
                                    <TimelineEntry key={item.id} item={item} />
                                  ))}
                                </ol>
                              </section>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          {days.length > dayCount && (
            <div
              ref={sentinelRef}
              className="mt-6 flex h-10 items-center justify-center gap-2 text-xs text-fd-muted-foreground"
              aria-hidden="true"
            >
              <span className="size-3.5 animate-spin rounded-full border-2 border-fd-border border-t-fd-primary" />
              正在加载更早的日期…
            </div>
          )}

          <p className="mt-6 text-center text-xs text-fd-muted-foreground">
            时间基于上海时区 · 数据更新于 {data.updatedAt ? formatTime(data.updatedAt) : '未知'}
          </p>
        </>
      )}
    </div>
  );
}
