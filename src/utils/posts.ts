import { getCollection } from 'astro:content';
import { formatDate, sortByDateDesc } from './content';

export async function latestPosts() {
  const [essays, notes, videos] = await Promise.all([
    getCollection('essays'), getCollection('notes'), getCollection('videos'),
  ]);
  return [
    ...sortByDateDesc(essays).filter(i => !i.data.archiveOnly).map(({id, data}) => ({
      type: '行业研究', href: `/essays/${id}/`, ...data,
      meta: data.topic + (data.readingMinutes ? ' · ' + data.readingMinutes + ' 分钟' : ''),
    })),
    ...sortByDateDesc(notes).filter(i => !i.data.archiveOnly).map(({id, data}) => ({
      type: '核心观点', href: `/notes/${id}/`, ...data, meta: data.topic,
    })),
    ...sortByDateDesc(videos).filter(i => !i.data.demo).map(({id, data}) => ({
      type: '视频', href: `/videos/${id}/`, ...data, meta: data.duration,
    })),
  ].sort((a,b) => b.publishedAt.getTime() - a.publishedAt.getTime())
    .map(item => ({...item, date: formatDate(item.publishedAt)}));
}
