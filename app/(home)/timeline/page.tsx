import { preload } from 'react-dom';
import { BASE_PATH } from '@/lib/news-data';
import NewsTimeline from '@/components/news-timeline';

export default function TimelineRoutePage() {
  preload(`${BASE_PATH}/data/news.json`, { as: 'fetch', crossOrigin: 'anonymous' });
  return <NewsTimeline />;
}
