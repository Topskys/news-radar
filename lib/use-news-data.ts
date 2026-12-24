'use client';

import { useEffect, useState } from 'react';
import { BASE_PATH, type FeedData, type NewsMeta } from './news-data';
import type { DailyDigest } from './news-curation';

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

function isValidWeeklyTopics(value: unknown) {
  if (value === undefined) return true;
  if (!Array.isArray(value)) return false;
  return value.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const topic = entry as { name?: unknown; count?: unknown };
    return (
      typeof topic.name === 'string' &&
      (topic.count === undefined ||
        (typeof topic.count === 'number' && Number.isFinite(topic.count)))
    );
  });
}

function isDigestPayload(value: unknown): value is DailyDigest {
  if (!value || typeof value !== 'object') return false;
  const digest = value as Partial<DailyDigest>;
  return (
    typeof digest.summary === 'string' &&
    digest.summary.trim().length > 0 &&
    typeof digest.windowHours === 'number' &&
    typeof digest.total === 'number' &&
    Array.isArray(digest.topics) &&
    isValidWeeklyTopics(digest.weeklyTopics)
  );
}

/** 读取聚合脚本生成的今日摘要；文件缺失或格式异常时返回 null，由前端规则摘要兜底。 */
export function useNewsDigest() {
  const [digest, setDigest] = useState<DailyDigest | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${BASE_PATH}/data/digest.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<unknown>;
      })
      .then((payload) => {
        if (!cancelled && isDigestPayload(payload)) setDigest(payload);
      })
      .catch(() => {
        // 摘要不可用时使用前端规则摘要兜底。
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return digest;
}
