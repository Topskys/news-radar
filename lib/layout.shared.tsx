import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { gitConfig } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      // JSX supported
      title: <Logo />,
    },
    links: [
      {
        text: 'Document',
        url: '/docs/github-ranking',
        // 仅显示在站点顶部导航，避免 DocsLayout 侧边栏与页面树中的排行榜重复选中
        on: 'nav',
      },
    ],
    slots: {
      themeSwitch: ThemeToggle,
    },
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
  };
}
