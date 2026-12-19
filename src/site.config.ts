export interface NavItem {
  label: string;
  href: string;
}

export interface ExternalLink {
  label: string;
  href: string;
}

export const siteConfig = {
  brandName: 'JOEY LAB',
  brandSub: '独立内容与实验工坊',
  tagline: '记录深度文章、田野笔记、影像拆解与可交互网页实验的个人实验室。',
  description: 'JOEY LAB 是一个面向长期沉淀的独立内容与实验工坊，涵盖深度文章、日常笔记、视频放映室与互动网页实验。',
  siteUrl: 'https://example.com',
  author: 'Joey',
  email: 'hello@example.com',
  wechatId: 'your-wechat-id',

  // 中国大陆服务器部署备案信息（留空则不在页脚渲染；填写后自动显示并链接至工信部备案查询页）
  icpNumber: '', // 示例: '京ICP备2026000000号-1'
  policeRecord: '', // 示例: '京公网安备 11010502000000号'

  nav: [
    { label: '文章', href: '/essays/' },
    { label: '笔记', href: '/notes/' },
    { label: '视频', href: '/videos/' },
    { label: '实验', href: '/lab/' },
    { label: '关于', href: '/about/' },
  ] satisfies NavItem[],

  links: [
    { label: 'GitHub', href: 'https://github.com/' },
    { label: '小红书', href: 'https://www.xiaohongshu.com/' },
    { label: 'Bilibili', href: 'https://www.bilibili.com/' },
    { label: 'RSS', href: '/rss.xml' },
  ] satisfies ExternalLink[],
};
