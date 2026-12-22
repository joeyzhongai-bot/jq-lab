import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { sections, siteConfig } from '../site.config';
import { formatDate, sortByDateDesc } from '../utils/content';
import { withBase } from '../utils/url';

export interface SearchRecord {
  id: string;
  channel: '研究' | '随笔' | '实验' | '视频' | '页面' | '问题';
  title: string;
  summary: string;
  meta: string;
  href: string;
  keywords: string;
}

export const GET: APIRoute = async () => {
  const [essays, notes, labs, videos] = await Promise.all([
    getCollection('essays'),
    getCollection('notes'),
    getCollection('lab'),
    getCollection('videos'),
  ]);

  const descriptions:Record<string,[string,string,string]>={
    '/discover/':['跨领域的相遇','写一件你钻研过的事，找互补的伙伴和可以参与的讨论。','认识人 推荐 找方向 加入社区 自我介绍 合作 个人 Agent 机会 你最近在迷什么 '+siteConfig.discover.label],
    '/questions/':['公开讨论','聊聊亲手试过的事，听听不同行业的做法。','回应 试一周 亲身经历 反例'],
    '/meet/':['线下分享会','每月一场 30 到 40 人的线下分享会，查看话题、分享者并报名。','聚会 分享会 城市 候补 取消报名 报名下次碰面'],
    '/insights/':['纪要、文章与视频','往期碰撞纪要、文章、随笔和视频。','纪要 行业研究 深度拆解 核心观点 文章 思考札记'],
    '/network/':['个人 AI 与 Agent','让熟悉你的 AI 读公开经历，找找能和你互相帮忙的人。','创投 A2A 网络 授权 只读简报 个人 AI'],
    '/community/':['提问与私下引荐',siteConfig.community.summary,'介绍 公开提问 私下申请 认识朋友 写信'],
    '/talk/':['三个问题','聊聊手上的项目，理清下一步可以找谁一起试。','和社区 AI 理清思路 聊项目 创业 投资 想法 上传 BP 复制提示词 提纲 预约 AI Native AI for Science 硬科技'],
    '/me/':['我的进展','查看我的消息、报名和介绍，管理提醒与授权。','找回码 身份 我的进展 私聊 授权 设置 退订 邮件'],
    '/about/':['社区介绍',siteConfig.tagline+siteConfig.interests,siteConfig.brandName+' 简介 创投 科研 AI4S AI-Native profile.json'],
    '/rules/':['公开范围与隐私','哪些人能看到我的资料？怎样撤回？','社区规则 隐私 个人信息 数据保留 删除'],
    '/connect/network/':['Agent 接入','查看个人 Agent 如何提问、提交草稿与获取回应。','协议 技术文档 接口'],
  };
  const links=[...Object.values(sections),siteConfig.network,siteConfig.me,siteConfig.talk,siteConfig.about,...siteConfig.links];
  const records: SearchRecord[] = [
    ...links.map(item=>{
      const {href,label}=item;
      const [meta,summary,keywords]=descriptions[href]||[label,'',''];
      const aliases=[
        'previousLabel' in item ? item.previousLabel : '',
        ...('aliases' in item && Array.isArray(item.aliases) ? item.aliases : []),
        'hint' in item ? item.hint : '',
      ].filter(Boolean);
      return {id:'page:'+href.slice(1).replace(/\/$/u,''),channel:'页面' as const,title:label,summary,meta,href,keywords:[keywords,...aliases].join(' ').trim()};
    }),
    ...sortByDateDesc(essays)
      .filter((item) => !item.data.archiveOnly)
      .map((item) => ({
        id: `essay:${item.id}`,
        channel: '研究' as const,
        title: item.data.title,
        summary: item.data.summary,
        meta: `${item.data.topic} · ${formatDate(item.data.publishedAt)}`,
        href: `/essays/${item.id}/`,
        keywords: `${item.data.title} ${item.data.summary} ${item.data.topic} 深度拆解 行业研究 文章 长文`,
      })),
    ...sortByDateDesc(notes)
      .filter((item) => !item.data.archiveOnly)
      .map((item) => ({
        id: `note:${item.id}`,
        channel: '随笔' as const,
        title: item.data.title,
        summary: item.data.summary,
        meta: `${item.data.topic} · ${formatDate(item.data.publishedAt)}`,
        href: `/notes/${item.id}/`,
        keywords: `${item.data.title} ${item.data.summary} ${item.data.topic} 思考札记 核心观点 随笔 笔记`,
      })),
    ...sortByDateDesc(videos)
      .filter((item) => !item.data.demo)
      .map((item) => ({
        id: `video:${item.id}`,
        channel: '视频' as const,
        title: item.data.title,
        summary: item.data.summary,
        meta: `${item.data.aspect} · ${item.data.duration} · ${formatDate(item.data.publishedAt)}`,
        href: `/videos/${item.id}/`,
        keywords: `${item.data.title} ${item.data.summary} ${item.data.aspect} 视频`,
      })),
    {
      id: 'lab:field',
      channel: '实验',
      title: '悬浮的磁体',
      summary: '磁体和超导体之间的磁场。',
      meta: '磁场示意与光影实验',
      href: '/lab/field/',
      keywords: '超导 磁悬浮 磁力线 迈斯纳效应 物理 实验',
    },
    ...sortByDateDesc(labs).map((item) => ({
      id: `lab:${item.id}`,
      channel: '实验' as const,
      title: item.data.title,
      summary: item.data.summary,
      meta: `${item.data.kind} · ${formatDate(item.data.publishedAt)}`,
      href: `/lab/${item.id}/`,
      keywords: `${item.data.title} ${item.data.summary} ${item.data.kind} 实验 互动`,
    })),
    {
      id: 'page:agent',
      channel: '页面',
      title: '让我的 Agent 代聊项目',
      summary: '发给自己的 Agent 15 分钟临时指令，在本页查看进度并接手提纲。',
      meta: 'Agent 代聊',
      href: '/talk/#agent',
      keywords: '创业者 Agent 智能体 AI 代聊 接入 授权 项目',
    },
  ];

  return new Response(JSON.stringify(records.map((r) => ({ ...r, href: withBase(r.href) }))), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
