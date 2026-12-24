import { preload } from 'react-dom';
import { Snowfall } from '@/components/snowfall';
import { BASE_PATH } from '@/lib/news-data';
import NewsFeed from '@/components/news-feed';

export default function HomePage() {
  preload(`${BASE_PATH}/data/news.json`, { as: 'fetch', crossOrigin: 'anonymous' });
  preload(`${BASE_PATH}/data/digest.json`, { as: 'fetch', crossOrigin: 'anonymous' });
  return (
    <>
      <Snowfall />
      <NewsFeed />
    </>
  );
}
