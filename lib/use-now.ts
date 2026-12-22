'use client';

import { useEffect, useState } from 'react';

/** 定时返回最新时间戳，让「刚刚 / 几分钟前」等相对时间保持更新。 */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);

  return now;
}
