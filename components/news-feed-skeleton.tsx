function Shimmer({ className }: { className: string }) {
  return <span aria-hidden="true" className={`skeleton-shimmer block rounded-md ${className}`} />;
}

function HeadingSkeleton({ wide = false }: { wide?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Shimmer className="size-6 rounded-md" />
        <Shimmer className={`h-4 ${wide ? 'w-24' : 'w-16'}`} />
      </div>
      <Shimmer className="h-3 w-32 sm:w-44" />
    </div>
  );
}

export function NewsFeedSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载资讯…</span>

      {/* AI 今日摘要 */}
      <div
        aria-hidden="true"
        className="mt-6 rounded-2xl border border-fd-border bg-fd-card p-4 shadow-sm sm:p-5"
      >
        <div className="flex items-center gap-2">
          <Shimmer className="size-7 shrink-0 rounded-lg" />
          <Shimmer className="h-4 w-36" />
          <Shimmer className="ml-auto h-3 w-28" />
        </div>
        <Shimmer className="mt-4 h-3.5 w-full" />
        <Shimmer className="mt-2.5 h-3.5 w-11/12" />
        <Shimmer className="mt-2.5 h-3.5 w-3/5" />
        <div className="mt-4 flex gap-1.5">
          <Shimmer className="h-5 w-16 rounded-full" />
          <Shimmer className="h-5 w-14 rounded-full" />
          <Shimmer className="h-5 w-20 rounded-full" />
        </div>
      </div>

      {/* 今日头条 */}
      <div aria-hidden="true" className="mt-8">
        <HeadingSkeleton />
        <div className="mt-3 grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="overflow-hidden rounded-xl border border-fd-border bg-fd-card"
            >
              <Shimmer className="aspect-video w-full rounded-none" />
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <Shimmer className="h-3 w-28" />
                  <Shimmer className="h-3 w-14" />
                </div>
                <Shimmer className="mt-3 h-5 w-11/12" />
                <Shimmer className="mt-2 h-5 w-2/3" />
                <Shimmer className="mt-3 h-3.5 w-full" />
                <Shimmer className="mt-2 h-3.5 w-4/5" />
                <div className="mt-3 flex gap-1.5">
                  <Shimmer className="h-5 w-12" />
                  <Shimmer className="h-5 w-10" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 精选列表 */}
      <div aria-hidden="true" className="mt-8">
        <HeadingSkeleton />
        <div className="mt-3 divide-y divide-fd-border overflow-hidden rounded-xl border border-fd-border bg-fd-card">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4">
              <Shimmer className="h-4 w-5 shrink-0" />
              <Shimmer className="h-11 w-16 shrink-0 rounded-lg sm:h-12 sm:w-20" />
              <div className="min-w-0 flex-1">
                <Shimmer className="h-4 w-11/12" />
                <div className="mt-2 flex items-center gap-2">
                  <Shimmer className="h-3 w-24" />
                  <Shimmer className="h-3 w-12" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 筛选框行 */}
      <div
        aria-hidden="true"
        className="mt-8 flex items-center gap-2 rounded-xl border border-fd-border bg-fd-card px-3 py-3 shadow-sm"
      >
        <Shimmer className="size-4 shrink-0 rounded-full" />
        <Shimmer className="h-4 w-48 max-w-[55%]" />
        <Shimmer className="ml-auto size-8 shrink-0 rounded-lg" />
      </div>

      {/* 瀑布流 */}
      <div aria-hidden="true" className="mt-8">
        <HeadingSkeleton wide />
        <div className="mt-3 grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          {[0, 1].map((column) => (
            <div key={column} className="flex min-w-0 flex-col gap-4">
              {Array.from({ length: 3 }).map((_, index) => {
                const withImage = (column + index) % 3 !== 1;
                return (
                  <div
                    key={index}
                    className="overflow-hidden rounded-xl border border-fd-border bg-fd-card"
                  >
                    {withImage && <Shimmer className="aspect-video w-full rounded-none" />}
                    <div className="p-4">
                      <div className="flex items-center justify-between gap-3">
                        <Shimmer className="h-3 w-28" />
                        <Shimmer className="h-3 w-14" />
                      </div>
                      <Shimmer className="mt-3 h-5 w-11/12" />
                      <Shimmer className="mt-2 h-5 w-3/5" />
                      {withImage && (
                        <>
                          <Shimmer className="mt-3 h-3.5 w-full" />
                          <Shimmer className="mt-2 h-3.5 w-4/5" />
                        </>
                      )}
                      <div className="mt-3 flex gap-1.5">
                        <Shimmer className="h-5 w-12" />
                        <Shimmer className="h-5 w-10" />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
