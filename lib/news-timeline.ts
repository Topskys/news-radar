import { getShanghaiDateKey, type NewsItem } from './news-data';

export type TimelineDay = {
  dateKey: string;
  items: NewsItem[];
  sourceCount: number;
  categories: string[];
};

const UNKNOWN_DATE_KEY = 'unknown';

function timestampOf(item: NewsItem) {
  const timestamp = new Date(item.publishedAt).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

/** 按上海时区自然日聚合资讯：日期倒序，同日按发布时间倒序，时间缺失的条目排在最后。 */
export function groupNewsByDay(items: NewsItem[]): TimelineDay[] {
  const buckets = new Map<string, NewsItem[]>();
  for (const item of items) {
    const dateKey = getShanghaiDateKey(new Date(item.publishedAt)) || UNKNOWN_DATE_KEY;
    const bucket = buckets.get(dateKey);
    if (bucket) bucket.push(item);
    else buckets.set(dateKey, [item]);
  }

  return [...buckets.entries()]
    .map(([dateKey, dayItems]) => {
      const sorted = [...dayItems].sort((a, b) => timestampOf(b) - timestampOf(a));
      return {
        dateKey,
        items: sorted,
        sourceCount: new Set(sorted.map((item) => item.sourceId)).size,
        categories: [...new Set(sorted.map((item) => item.category).filter(Boolean))].slice(0, 4),
      };
    })
    .sort((a, b) => {
      if (a.dateKey === UNKNOWN_DATE_KEY) return 1;
      if (b.dateKey === UNKNOWN_DATE_KEY) return -1;
      return b.dateKey.localeCompare(a.dateKey);
    });
}

const CLOCK_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const WEEKDAY_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  weekday: 'short',
});

/** 时间线里每条资讯展示的「时:分」，统一按上海时区。 */
export function formatClock(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--';
  return CLOCK_FORMAT.format(date);
}

/** 日期锚点标题里的星期，例如「周五」。 */
export function formatWeekday(dateKey: string) {
  if (dateKey === UNKNOWN_DATE_KEY) return '';
  const date = new Date(`${dateKey}T12:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return '';
  return WEEKDAY_FORMAT.format(date);
}

/** 顶部日期导航的短标签，例如「12/25」。 */
export function formatDayShort(dateKey: string) {
  if (dateKey === UNKNOWN_DATE_KEY) return '未知';
  return `${dateKey.slice(5, 7)}/${dateKey.slice(8, 10)}`;
}

export function isUnknownDateKey(dateKey: string) {
  return dateKey === UNKNOWN_DATE_KEY;
}
