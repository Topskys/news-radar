import { getShanghaiDateKey, type NewsItem } from './news-data';

export type TimelineSourceGroup = {
  sourceKey: string;
  sourceName: string;
  items: NewsItem[];
};

export type TimelineCategoryGroup = {
  category: string;
  items: NewsItem[];
  sourceGroups: TimelineSourceGroup[];
};

export type TimelineDay = {
  dateKey: string;
  items: NewsItem[];
  sourceCount: number;
  categoryGroups: TimelineCategoryGroup[];
};

const UNKNOWN_DATE_KEY = 'unknown';
const UNKNOWN_CATEGORY = '未分类';
const CATEGORY_ORDER = ['行业资讯', '厂商动态', '技术前沿', '开源社区', '产品应用'];

function timestampOf(item: NewsItem) {
  const timestamp = new Date(item.publishedAt).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function categoryRank(category: string) {
  const index = CATEGORY_ORDER.indexOf(category);
  return index === -1 ? CATEGORY_ORDER.length : index;
}

/** 同一大分类内按来源（小分类）合并资讯组，保持资讯原有时间顺序。 */
export function groupItemsBySource(items: NewsItem[]): TimelineSourceGroup[] {
  const buckets = new Map<string, TimelineSourceGroup>();
  for (const item of items) {
    const sourceName = item.sourceName || '未知来源';
    const sourceKey = item.sourceId || sourceName;
    const bucket = buckets.get(sourceKey);
    if (bucket) bucket.items.push(item);
    else buckets.set(sourceKey, { sourceKey, sourceName, items: [item] });
  }
  return [...buckets.values()];
}

/** 同一天内按大分类合并资讯组，大分类内再按来源小分类合并，组内保持发布时间倒序。 */
export function groupItemsByCategory(items: NewsItem[]): TimelineCategoryGroup[] {
  const buckets = new Map<string, NewsItem[]>();
  for (const item of items) {
    const category = item.category || UNKNOWN_CATEGORY;
    const bucket = buckets.get(category);
    if (bucket) bucket.push(item);
    else buckets.set(category, [item]);
  }

  return [...buckets.entries()]
    .map(([category, groupItems]) => ({
      category,
      items: groupItems,
      sourceGroups: groupItemsBySource(groupItems),
    }))
    .sort(
      (a, b) =>
        categoryRank(a.category) - categoryRank(b.category) ||
        a.category.localeCompare(b.category, 'zh-CN'),
    );
}

/** 按上海时区自然日聚合资讯：日期倒序，同日按发布时间倒序并按大分类分组。 */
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
        categoryGroups: groupItemsByCategory(sorted),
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
