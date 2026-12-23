import type { DailyDigest } from '@/lib/news-curation';
import { formatRelativeTime, formatTime } from '@/lib/news-data';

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
          {digest.source === 'ai' && (
            <span
              title={digest.model ? `由 ${digest.model} 生成` : '由 AI 生成'}
              className="rounded-full border border-fd-primary/20 bg-fd-primary/[0.07] px-1.5 py-0.5 text-[10px] font-medium text-fd-primary"
            >
              AI 生成
            </span>
          )}
          {timestamp && (
            <span
              className="ml-auto text-[11px] text-fd-muted-foreground"
              title={formatTime(timestamp)}
            >
              {formatRelativeTime(timestamp, now)}
            </span>
          )}
        </div>
        <p className="mt-3 text-sm leading-7 text-fd-foreground/90 sm:text-[15px]">
          {digest.summary}
        </p>
        {weeklyTopics.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-fd-muted-foreground">本周热词</span>
            {weeklyTopics.map((topic) => (
              <span
                key={topic.name}
                title={`本周 ${topic.count} 条相关资讯`}
                className="inline-flex items-center rounded-full border border-fd-primary/15 bg-fd-primary/[0.06] px-2 py-0.5 text-[11px] font-medium text-fd-primary"
              >
                {topic.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
