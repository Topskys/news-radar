'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { getSubscribedDomains, searchTavily, type TavilyResult } from '@/lib/tavily';

const STORAGE_KEY = 'news-radar:ai-search-enabled';
const PREFERENCE_EVENT = 'news-radar:ai-search-preference';
const DEBOUNCE_MS = 500;

function subscribePreference(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(PREFERENCE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(PREFERENCE_EVENT, onChange);
  };
}

function getPreferenceSnapshot() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function getServerPreferenceSnapshot() {
  return false;
}

export default function DefaultSearchDialog(props: SharedProps) {
  const { locale } = useI18n();
  const search = useStaticSearch({ locale });
  const aiEnabled = useSyncExternalStore(
    subscribePreference,
    getPreferenceSnapshot,
    getServerPreferenceSnapshot,
  );
  const [domains, setDomains] = useState<string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiResults, setAiResults] = useState<TavilyResult[]>([]);
  const [aiError, setAiError] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    getSubscribedDomains()
      .then(setDomains)
      .catch(() => setDomains([]));
  }, []);

  function toggleAi(enabled: boolean) {
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // 忽略写入失败
    }
    window.dispatchEvent(new Event(PREFERENCE_EVENT));

    if (!enabled) {
      requestId.current += 1;
      setAiLoading(false);
      setAiAnswer('');
      setAiResults([]);
      setAiError('');
    }
  }

  const question = search.search.trim();
  const showAi = aiEnabled && question.length > 0;

  useEffect(() => {
    if (!props.open) return;

    const current = search.search.trim();
    const id = ++requestId.current;

    if (!aiEnabled || !current) {
      const resetTimer = setTimeout(() => {
        if (id !== requestId.current) return;
        setAiLoading(false);
        setAiAnswer('');
        setAiResults([]);
        setAiError('');
      }, 0);

      return () => {
        clearTimeout(resetTimer);
        if (id === requestId.current) requestId.current += 1;
      };
    }

    const timer = setTimeout(async () => {
      if (id !== requestId.current) return;
      setAiLoading(true);
      setAiError('');
      setAiAnswer('');
      setAiResults([]);

      try {
        const data = await searchTavily(current, domains);
        if (id !== requestId.current) return;
        setAiAnswer(data.answer);
        setAiResults(data.results);
      } catch (err) {
        if (id !== requestId.current) return;
        setAiError(err instanceof Error ? err.message : '搜索失败，请稍后重试');
      } finally {
        if (id === requestId.current) setAiLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      if (id === requestId.current) requestId.current += 1;
    };
  }, [props.open, aiEnabled, search.search, domains]);

  return (
    <SearchDialog {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>

        {showAi ? (
          <div className="max-h-[55vh] overflow-y-auto p-4 text-sm">
            <div className="mb-3 flex items-center gap-2 font-medium">
              <span>✨ AI 摘要</span>
              {aiLoading && (
                <span className="text-xs font-normal text-fd-muted-foreground">
                  正在向 Tavily 提问…
                </span>
              )}
            </div>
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
          <label className="flex cursor-pointer items-center gap-2 text-xs text-fd-foreground">
            <Checkbox
              checked={aiEnabled}
              onCheckedChange={(checked) => toggleAi(checked === true)}
              aria-label="使用 AI 搜索"
            />
            <span>✨ 使用 AI 搜索</span>
          </label>
          <span className="hidden text-xs text-fd-muted-foreground sm:inline">
            Ctrl K 打开搜索 / AI 问答 · AI 由 Tavily 提供
          </span>
        </SearchDialogFooter>
      </SearchDialogContent>
    </SearchDialog>
  );
}
