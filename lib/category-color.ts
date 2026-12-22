const CATEGORY_DOT_COLORS: Record<string, string> = {
  行业资讯: 'bg-sky-500 dark:bg-sky-400',
  厂商动态: 'bg-violet-500 dark:bg-violet-400',
  产品应用: 'bg-emerald-500 dark:bg-emerald-400',
  技术前沿: 'bg-amber-500 dark:bg-amber-400',
  开源社区: 'bg-rose-500 dark:bg-rose-400',
};

const FALLBACK_CATEGORY_DOT_COLOR = 'bg-fd-muted-foreground/50';

/** 卡片来源前的分类圆点颜色，用于区分资讯类型。 */
export function getCategoryDotClass(category?: string) {
  if (!category) return FALLBACK_CATEGORY_DOT_COLOR;
  return CATEGORY_DOT_COLORS[category] ?? FALLBACK_CATEGORY_DOT_COLOR;
}
