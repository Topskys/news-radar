import { Inter } from 'next/font/google';
import { BackToTop } from '@/components/back-to-top';
import { Provider } from '@/components/provider';
import { Snowfall } from '@/components/snowfall';
import './global.css';

const inter = Inter({
  subsets: ['latin'],
});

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
