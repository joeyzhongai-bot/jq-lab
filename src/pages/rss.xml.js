import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import { siteConfig } from '../site.config';
import { sortByDateDesc } from '../utils/content';

export async function GET(context) {
  const [essays, notes, videos, labs] = await Promise.all([
    getCollection('essays'),
    getCollection('notes'),
    getCollection('videos'),
    getCollection('lab'),
  ]);

  const combined = [
    ...sortByDateDesc(essays).map((item) => ({
      title: `[文章] ${item.data.title}`,
      description: item.data.summary,
      pubDate: item.data.publishedAt,
      link: `/essays/${item.id}/`,
    })),
    ...sortByDateDesc(notes).map((item) => ({
      title: `[笔记] ${item.data.title}`,
      description: item.data.summary,
      pubDate: item.data.publishedAt,
      link: `/notes/${item.id}/`,
    })),
    ...sortByDateDesc(videos).map((item) => ({
      title: `[视频] ${item.data.title}`,
      description: item.data.summary,
      pubDate: item.data.publishedAt,
      link: `/videos/${item.id}/`,
    })),
    ...sortByDateDesc(labs).map((item) => ({
      title: `[实验] ${item.data.title}`,
      description: item.data.summary,
      pubDate: item.data.publishedAt,
      link: `/lab/${item.id}/`,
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
