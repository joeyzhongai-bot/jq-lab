import { brandName, signature } from './utils/brand.mjs';
import { communityVision, englishLine, workingCover } from './utils/lines';
export interface NavItem {
  label: string;
  href: string;
  hint?: string;
  previousLabel?: string;
  aliases?: string[];
}

export interface ExternalLink {
  label: string;
  href: string;
}

// Preserve the former names for search and existing readers of profile.json.
export const sections = {
  discover: { label: '在做什么', href: '/discover/', hint: '说说你擅长什么', previousLabel: '发现伙伴', aliases: ['认识一下'] },
  questions: { label: '一起琢磨', href: '/questions/', hint: '看看大家的问题', previousLabel: '开放问题', aliases: ['聊点什么'] },
  meeting: { label: '出来碰面', href: '/meet/', hint: '每月一场 · 30–40 人', previousLabel: '每月见面', aliases: ['线下见'] },
  insights: { label: '一些观察', href: '/insights/', hint: '纪要、文章和视频', previousLabel: '观点与视频', aliases: ['Lab 手记'] },
} satisfies Record<string, NavItem>;
const about: NavItem = { label: '关于我们', href: '/about/', hint: '这是个什么社区', previousLabel: '关于社区' };
const invitation = communityVision;
const interests = '每月一场 30 到 40 人的跨行业线下分享会。3 到 4 位分享者讲亲手做过、有自己判断的事，后面留足时间自由交流。网站同时向个人 Agent 开放只读简报和 A2A 接入。';

export const siteConfig = {
  brandName,
  signature,
  brandSub: '跨行业社区',
  motto: [englishLine],
  tagline: invitation,
  interests,
  description: `${workingCover.first}，${workingCover.last}。${brandName} 每月办一场 30 到 40 人的跨行业线下分享会，听不同领域的人讲亲手做过的事，也向个人 Agent 开放阅读与 A2A 接入。`,
  siteUrl: import.meta.env.SITE || 'https://community.invalid',
  shortBio: invitation,
  email: '',
  wechatId: '',

  // 中国大陆服务器部署备案信息（留空则不在页脚渲染；填写后自动显示并链接至工信部备案查询页）
  icpNumber: '', // 示例: '京ICP备2026000000号-1'
  policeRecord: '', // 示例: '京公网安备 11010502000000号'

  community: {
    name: '报名下次碰面', label: '报名下次碰面',
    summary: '每月一场 30 到 40 人的线下分享会，聊聊亲手做过的事。',
    href: '/meet/',
  },

  discover: { label: '说说我在做什么', href: sections.discover.href },
  nav: [sections.meeting, sections.insights, about] satisfies NavItem[],
  about,
  talk: { label: '聊聊你的想法', href: '/talk/' },
  me: { label: '我的', href: '/me/' },

  meeting: sections.meeting,
  network: { label: '让我的 AI 读社区', href: '/network/', hint: '公开简报与 A2A', previousLabel: 'Agent 网络' } satisfies NavItem,
  links: [
    { label: '社区规则与隐私', href: '/rules/' },
    { label: 'A2A 接入', href: '/connect/network/' },
    { label: '互动实验', href: '/lab/' },
    { label: 'RSS', href: '/rss.xml' },
  ] satisfies ExternalLink[],
};
