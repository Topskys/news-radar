const SHANGHAI_MONTH_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  month: 'numeric',
});

/** 按上海时区判断是否处于冬季（气象学冬季：12 月、1 月、2 月）。 */
export function isWinter(date: Date = new Date()) {
  const month = Number(SHANGHAI_MONTH_FORMAT.format(date));
  return month === 12 || month === 1 || month === 2;
}
