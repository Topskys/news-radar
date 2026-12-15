import AiSearch from '@/components/ai-search';
import NewsFeed from '@/components/news-feed';

export default function HomePage() {
  return (
    <div className="space-y-6 sm:space-y-8">
      <AiSearch />
      <NewsFeed />
    </div>
  );
}
