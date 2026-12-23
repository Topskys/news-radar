import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { BackToTop } from '@/components/back-to-top';
import { Provider } from '@/components/provider';
import { Snowfall } from '@/components/snowfall';
import './global.css';

const inter = Inter({
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://topskys.github.io/news-radar'),
  title: 'News Radar · AI 资讯聚合',
  description: '零服务器的 AI 资讯聚合平台，汇总中英文 AI 资讯、今日摘要、本周热词与精选推荐。',
  applicationName: 'News Radar',
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="zh-CN" className={inter.className} suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <Provider>
          <Snowfall />
          {children}
          <BackToTop />
        </Provider>
      </body>
    </html>
  );
}
