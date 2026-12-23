'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { DailyDigest } from '@/lib/news-curation';
import { formatRelativeTime, formatTime } from '@/lib/news-data';

const MAX_WEEKLY_TOPICS = 10;
const TOPIC_GAP = 6;
const MOBILE_QUERY = '(max-width: 639px)';

export function NewsDigestSection({
  digest,
  weeklyTopics,
  now,
  updatedAt,
}: {
  digest: DailyDigest;
  weeklyTopics: Array<{ name: string; count: number }>;
  now: number;
  updatedAt?: string;
}) {
  const timestamp = digest.generatedAt || updatedAt;
  const topics = useMemo(() => weeklyTopics.slice(0, MAX_WEEKLY_TOPICS), [weeklyTopics]);
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const [visibleTopics, setVisibleTopics] = useState(topics.length);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [summaryClamped, setSummaryClamped] = useState(false);

  useEffect(() => {
    const node = summaryRef.current;
    if (!node) return;
    const media = window.matchMedia(MOBILE_QUERY);
    const update = () => {
      if (!media.matches) {
        setSummaryExpanded(false);
        setSummaryClamped(false);
        return;
      }
      if (summaryExpanded) return;
      setSummaryClamped(node.scrollHeight > node.clientHeight + 1);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    media.addEventListener('change', update);
    void document.fonts?.ready.then(update).catch(() => {});
    return () => {
      observer.disconnect();
      media.removeEventListener('change', update);
    };
  }, [digest.summary, summaryExpanded]);

  useEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;

    const update = () => {
      const total = weeklyTopics.length;
      if (topics.length === 0) {
        setVisibleTopics(0);
        return;
      }
      const available = row.clientWidth;
      const labelWidth =
        measure.querySelector<HTMLElement>('[data-topic-measure="label"]')?.offsetWidth ?? 0;
      const moreWidth =
        measure.querySelector<HTMLElement>('[data-topic-measure="more"]')?.offsetWidth ?? 0;
      const chipWidths = Array.from(
        measure.querySelectorAll<HTMLElement>('[data-topic-measure="chip"]'),
      ).map((chip) => chip.offsetWidth);

      let used = labelWidth;
      let count = 0;
      for (let index = 0; index < topics.length; index += 1) {
        const nextUsed = used + TOPIC_GAP + (chipWidths[index] ?? 0);
        const remaining = total - (index + 1);
        const needed = nextUsed + (remaining > 0 ? TOPIC_GAP + moreWidth : 0);
        if (needed > available) break;
        used = nextUsed;
        count = index + 1;
      }
      setVisibleTopics(count);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    observer.observe(measure);
    void document.fonts?.ready.then(update).catch(() => {});
    return () => observer.disconnect();
  }, [topics, weeklyTopics.length]);

  const shownTopics = topics.slice(0, visibleTopics);
  const hiddenTopicCount = Math.max(0, weeklyTopics.length - visibleTopics);

  return (
    <section
      aria-labelledby="daily-digest-heading"
      className="relative mt-6 overflow-hidden rounded-2xl border border-fd-primary/20 bg-fd-card p-4 shadow-sm sm:p-5"
    >
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-fd-primary/[0.09] via-transparent to-fd-primary/[0.04]"
        aria-hidden="true"
      />
      <div className="relative">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-fd-primary/12 text-fd-primary">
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
              <path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3Z" />
              <path d="M19 15v4M17 17h4M5 15v2M4 16h2" />
            </svg>
          </span>
          <h2
            id="daily-digest-heading"
            className="text-sm font-semibold tracking-wide text-fd-foreground sm:text-[15px]"
          >
            今日摘要
          </h2>
          <span
            title={digest.model ? `由 ${digest.model} 生成` : '由 AI 生成'}
            className="rounded-full border border-fd-primary/20 bg-fd-primary/[0.07] px-1.5 py-0.5 text-[10px] font-medium text-fd-primary"
          >
            AI 生成
          </span>
          {timestamp && (
            <span
              className="ml-auto text-[11px] text-fd-muted-foreground"
              title={formatTime(timestamp)}
            >
              {formatRelativeTime(timestamp, now)}
            </span>
          )}
        </div>
        <p
          ref={summaryRef}
          className={`mt-3 text-sm leading-7 text-fd-foreground/90 sm:text-[15px] ${
            summaryExpanded ? '' : 'max-sm:line-clamp-5'
          }`}
        >
          {digest.summary}
        </p>
        {summaryClamped && (
          <button
            type="button"
            aria-expanded={summaryExpanded}
            onClick={() => setSummaryExpanded((current) => !current)}
            className="mt-1 inline-flex items-center text-xs font-medium text-fd-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 sm:hidden"
          >
            {summaryExpanded ? '收起' : '展开全文'}
          </button>
        )}
        {weeklyTopics.length > 0 && (
          <div
            ref={rowRef}
            className="mt-3 flex min-w-0 flex-nowrap items-center gap-1.5 overflow-hidden"
          >
            <span className="shrink-0 text-[11px] font-medium text-fd-muted-foreground">
              本周热词
            </span>
            {shownTopics.map((topic) => (
              <a
                key={topic.name}
                href={`https://www.bing.com/search?q=${encodeURIComponent(topic.name)}`}
                target="_blank"
                rel="noopener noreferrer"
                title={`本周 ${topic.count} 条相关资讯，点击在新窗口搜索`}
                className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-fd-primary/15 bg-fd-primary/[0.06] px-2 py-0.5 text-[11px] font-medium text-fd-primary transition-colors hover:border-fd-primary/35 hover:bg-fd-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
              >
                {topic.name}
              </a>
            ))}
            {hiddenTopicCount > 0 && (
              <span
                title={`另有 ${hiddenTopicCount} 个热词`}
                aria-label={`另有 ${hiddenTopicCount} 个热词`}
                className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-fd-primary/15 bg-fd-primary/[0.06] px-2 py-0.5 text-[11px] font-medium text-fd-primary"
              >
                +{hiddenTopicCount}
              </span>
            )}
          </div>
        )}
        {topics.length > 0 && (
          <div
            ref={measureRef}
            aria-hidden="true"
            className="pointer-events-none invisible absolute top-0 left-0 flex h-0 w-max items-center gap-1.5 overflow-hidden"
          >
            <span
              data-topic-measure="label"
              className="shrink-0 text-[11px] font-medium text-fd-muted-foreground"
            >
              本周热词
            </span>
            {topics.map((topic) => (
              <span
                data-topic-measure="chip"
                key={topic.name}
                className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-fd-primary/15 bg-fd-primary/[0.06] px-2 py-0.5 text-[11px] font-medium text-fd-primary"
              >
                {topic.name}
              </span>
            ))}
            <span
              data-topic-measure="more"
              className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-fd-primary/15 bg-fd-primary/[0.06] px-2 py-0.5 text-[11px] font-medium text-fd-primary"
            >
              +{weeklyTopics.length}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
