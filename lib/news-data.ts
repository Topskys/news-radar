export type NewsItem = {
  id: string;
  title: string;
  link: string;
  summary: string;
  image?: string;
  sourceId: string;
  sourceName: string;
  lang: 'zh' | 'en';
  category: string;
  publishedAt: string;
  keywords: string[];
};

export type FeedData = { updatedAt: string; items: NewsItem[] };

export type NewsMeta = {
  lastRunAt?: string;
  finishedAt?: string;
  stats?: {
    sources?: number;
    ok?: number;
    failed?: number;
    fetched?: number;
    filtered?: number;
    deduped?: number;
    kept?: number;
    new?: number;
    pushed?: number;
    pending?: number;
  };
  sources?: Array<{
    id: string;
    name: string;
    lang?: string;
    status?: string;
    count?: number;
    error?: string;
  }>;
};

export type HistoryEntry = {
  item: NewsItem;
  readAt: string;
};

export type LayoutMode = 'grid' | 'list';

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';

export function cleanSummary(value: string) {
  return value.replace(/点击查看原文\s*>?/g, '').trim();
}

export function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

const SHANGHAI_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 返回上海时区的 YYYY-MM-DD，用于按天聚合统计。 */
export function getShanghaiDateKey(date: Date) {
  if (Number.isNaN(date.getTime())) return '';
  const parts = SHANGHAI_DATE_FORMAT.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value || '';
  const month = parts.find((part) => part.type === 'month')?.value || '';
  const day = parts.find((part) => part.type === 'day')?.value || '';
  return `${year}-${month}-${day}`;
}

/** 生成最近 N 天（含今天）的日期 key，按时间升序。 */
export function getRecentDateKeys(days: number, now = new Date()) {
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    keys.push(getShanghaiDateKey(new Date(now.getTime() - offset * 24 * 60 * 60 * 1000)));
  }
  return keys;
}

export function formatHistoryDate(value: string, now = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未知时间';
  const key = getShanghaiDateKey(date);
  const todayKey = getShanghaiDateKey(now);
  const yesterdayKey = getShanghaiDateKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  if (key === todayKey) return '今天';
  if (key === yesterdayKey) return '昨天';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(date);
}
