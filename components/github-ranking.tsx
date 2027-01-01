export interface GithubRankingItemData {
  rank: number;
  fullName: string;
  url: string;
  language?: string;
  stars?: string;
  forks?: string;
  intro: string;
}

export function GithubRanking({ items = [] }: { items?: GithubRankingItemData[] }) {
  return (
    <div className="not-prose my-6 flex flex-col gap-3">
      {items.map((item) => (
        <article
          key={`${item.rank}-${item.fullName}`}
          className="rounded-xl border border-fd-border bg-fd-card/60 p-4 transition-colors hover:border-fd-primary/40"
        >
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-fd-primary/10 px-1.5 text-xs font-semibold tabular-nums text-fd-primary">
              {item.rank}
            </span>
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer noopener"
              className="min-w-0 break-words font-semibold text-fd-foreground underline-offset-4 hover:text-fd-primary hover:underline"
            >
              {item.fullName}
            </a>
            <span className="ms-auto flex flex-wrap items-center gap-1.5 text-xs text-fd-muted-foreground">
              {item.language && (
                <span className="rounded-md border border-fd-border px-1.5 py-0.5">
                  {item.language}
                </span>
              )}
              <span className="rounded-md border border-fd-border px-1.5 py-0.5 tabular-nums">
                ★ {item.stars ?? '—'}
              </span>
              <span className="rounded-md border border-fd-border px-1.5 py-0.5 tabular-nums">
                Forks {item.forks ?? '—'}
              </span>
            </span>
          </div>
          <p className="mt-2.5 text-sm leading-7 text-fd-foreground/80">{item.intro}</p>
        </article>
      ))}
    </div>
  );
}
