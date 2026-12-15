import type { Metadata } from 'next';
import AiSearch from '@/components/ai-search';

export const metadata: Metadata = {
  title: 'AI 搜索',
  description: '用自然语言向 Tavily 提问，获取 AI 摘要与引用来源',
};

export default function AiSearchPage() {
  return (
    <div className="py-6 sm:py-10">
      <AiSearch />
    </div>
  );
}
