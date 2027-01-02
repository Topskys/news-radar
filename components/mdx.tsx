import defaultMdxComponents from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';
import { GithubRanking } from '@/components/github-ranking';
import NewsTimeline from '@/components/news-timeline';

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    GithubRanking,
    NewsTimeline,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
