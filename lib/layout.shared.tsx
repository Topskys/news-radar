import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { gitConfig } from './shared';

export function baseOptions({
  includeDocumentLink = true,
}: {
  includeDocumentLink?: boolean;
} = {}): BaseLayoutProps {
  return {
    nav: {
      // JSX supported
      title: <Logo />,
    },
    links: includeDocumentLink
      ? [
          {
            text: 'Document',
            url: '/docs/github-ranking',
          },
        ]
      : [],
    slots: {
      themeSwitch: ThemeToggle,
    },
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
  };
}
