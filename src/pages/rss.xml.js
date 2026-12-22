import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import { siteConfig } from '../site.config';
import { sortByDateDesc } from '../utils/content';
import { withBase } from '../utils/url';

export async function GET(context) {
  const [essays, notes, videos, labs] = await Promise.all([
    getCollection('essays'),
    getCollection('notes'),
    getCollection('videos'),
    getCollection('lab'),
  ]);

  const combined = [
    ...sortByDateDesc(essays)
      .filter((item) => !item.data.archiveOnly)
      .map((item) => ({
        title: `[研究] ${item.data.title}`,
        description: item.data.summary,
        pubDate: item.data.publishedAt,
        link: withBase(`/essays/${item.id}/`),
      })),
    ...sortByDateDesc(notes)
      .filter((item) => !item.data.archiveOnly)
      .map((item) => ({
        title: `[随笔] ${item.data.title}`,
        description: item.data.summary,
        pubDate: item.data.publishedAt,
        link: withBase(`/notes/${item.id}/`),
      })),
    ...sortByDateDesc(videos)
      .filter((item) => !item.data.demo)
      .map((item) => ({
        title: `[视频] ${item.data.title}`,
        description: item.data.summary,
        pubDate: item.data.publishedAt,
        link: withBase(`/videos/${item.id}/`),
      })),
    ...sortByDateDesc(labs).map((item) => ({
      title: `[实验] ${item.data.title}`,
      description: item.data.summary,
      pubDate: item.data.publishedAt,
      link: withBase(`/lab/${item.id}/`),
    })),
  ].sort((a, b) => b.pubDate.getTime() - a.pubDate.getTime());

  return rss({
    title: siteConfig.brandName,
    description: siteConfig.description,
    site: context.site ?? siteConfig.siteUrl,
    items: combined,
    customData: '<language>zh-cn</language>',
  });
}
