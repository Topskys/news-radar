import { createGetUrl } from 'fumadocs-core/source';

export const appName = 'News Radar';
export const docsRoute = '/docs';
export const docsImageRoute = '/og/docs';

// 填写你的 GitHub 信息，用于文档页的「在 GitHub 上编辑」链接。
export const gitConfig = {
  user: 'your-name',
  repo: 'news-radar',
  branch: 'main',
};

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
  const segments = [...page.slugs, 'image.png'];
  return { segments, url: getImageUrl(segments, page.locale) };
}
