'use client';

import { useEffect, useState } from 'react';
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogFooter,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
  type SharedProps,
} from 'fumadocs-ui/components/dialog/search';
import { useStaticSearch } from 'fumadocs-core/search/client';
import { useI18n } from 'fumadocs-ui/contexts/i18n';
import { getSubscribedDomains, searchTavily, type TavilyResult } from '@/lib/tavily';

export default function DefaultSearchDialog(props: SharedProps) {
  const { locale } = useI18n();
  const search = useStaticSearch({ locale });
  const [domains, setDomains] = useState<string[]>([]);
  const [aiMode, setAiMode] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiResults, setAiResults] = useState<TavilyResult[]>([]);
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    getSubscribedDomains()
      .then(setDomains)
      .catch(() => setDomains([]));
  }, []);

  async function runAiSearch() {
    const question = search.search.trim();
    if (!question || aiLoading) return;

    setAiMode(true);
    setAiLoading(true);
    setAiError('');
    setAiAnswer('');
    setAiResults([]);

    try {
      const data = await searchTavily(question, domains);
      setAiAnswer(data.answer);
      setAiResults(data.results);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '搜索失败，请稍后重试');
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <SearchDialog {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>

        {aiMode ? (
          <div className="max-h-[55vh] overflow-y-auto p-4 text-sm">
            <div className="mb-3 flex items-center justify-between gap-3">
              <span className="font-medium">✨ AI 摘要</span>
              <button
                type="button"
                onClick={() => setAiMode(false)}
                className="rounded-md border border-fd-border px-2 py-1 text-xs text-fd-muted-foreground hover:text-fd-foreground"
              >
                返回文档搜索
              </button>
            </div>
            {aiLoading && <p className="text-fd-muted-foreground">正在向 Tavily 提问…</p>}
            {aiError && <p className="text-sm text-red-500">AI 搜索失败：{aiError}</p>}
            {aiAnswer && (
              <p className="whitespace-pre-wrap leading-relaxed text-fd-foreground">{aiAnswer}</p>
            )}
            {aiResults.length > 0 && (
              <div className="mt-4 space-y-2">
                <p className="text-xs text-fd-muted-foreground">参考来源</p>
                {aiResults.map((item, index) => (
                  <a
                    key={`${item.url}-${index}`}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-lg border border-fd-border p-2 hover:border-fd-primary"
                  >
                    <span className="font-medium">
                      {index + 1}. {item.title}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-fd-muted-foreground">
                      {item.content}
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        ) : (
          <SearchDialogList />
        )}

        <SearchDialogFooter className="flex flex-row items-center justify-between gap-2">
          <button
            type="button"
            onClick={runAiSearch}
            disabled={!search.search.trim() || aiLoading}
            className="rounded-md bg-fd-primary px-3 py-1.5 text-xs font-medium text-fd-primary-foreground disabled:opacity-50"
          >
            ✨ 用 AI 搜索{search.search ? `「${search.search}」` : ''}
          </button>
          <span className="hidden text-xs text-fd-muted-foreground sm:inline">
            Ctrl K 搜文档 · AI 由 Tavily 提供
          </span>
        </SearchDialogFooter>
      </SearchDialogContent>
    </SearchDialog>
  );
}
