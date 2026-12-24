import { preload } from 'react-dom';
import { BASE_PATH } from '@/lib/news-data';
import StatsPage from '@/components/stats-page';

export default function StatsRoutePage() {
  preload(`${BASE_PATH}/data/news.json`, { as: 'fetch', crossOrigin: 'anonymous' });
  preload(`${BASE_PATH}/data/meta.json`, { as: 'fetch', crossOrigin: 'anonymous' });
  return <StatsPage />;
}
