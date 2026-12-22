import { sections, siteConfig } from '../site.config';

// The profile contains only public information. Older agents may still use the previous page names as keys.
export const profile = {
  name: siteConfig.brandName,
  site: siteConfig.brandName,
  motto: siteConfig.motto.join(' '),
  bio: siteConfig.tagline + siteConfig.interests,
  pages: Object.fromEntries([...Object.values(sections), siteConfig.network, siteConfig.about, siteConfig.talk]
    .flatMap(item => [
      [item.label, item.href],
      ...('previousLabel' in item && item.previousLabel ? [[item.previousLabel, item.href]] : []),
      ...('aliases' in item && Array.isArray(item.aliases) ? item.aliases.map((alias: string) => [alias, item.href]) : []),
    ])),
  meetings: {schedule:'每月一场，30–40 人',page:'/meet/',application:'仅限本人报名'},
  network: { read: '/api/lab/briefing', readerSkill: '/skills/jinqiu-lab-reader/SKILL.md', card: '/.well-known/agent-card.json', instructions: '/network.md' },
  agent: { instructions: '/agent.md', connect: '/talk/#agent' },
  feed: '/rss.xml',
};
