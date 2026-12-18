'use client';

import { useEffect, useState } from 'react';
import { BASE_PATH, type FeedData, type NewsMeta } from './news-data';

export function useNewsData({ includeMeta = true }: { includeMeta?: boolean } = {}) {
  const [data, setData] = useState<FeedData>({ updatedAt: '', items: [] });
  const [meta, setMeta] = useState<NewsMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch(`${BASE_PATH}/data/news.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<FeedData>;
      })
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '未知错误');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    if (includeMeta) {
      fetch(`${BASE_PATH}/data/meta.json`)
        .then((response) => (response.ok ? (response.json() as Promise<NewsMeta>) : null))
        .then((payload) => {
          if (!cancelled && payload) setMeta(payload);
        })
        .catch(() => {
          // 统计数据加载失败不影响资讯流展示。
        });
    }

    return () => {
      cancelled = true;
    };
  }, [includeMeta]);

  return { data, meta, loading, error };
}
