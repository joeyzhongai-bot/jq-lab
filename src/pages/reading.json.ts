import type { APIRoute } from 'astro';
import { latestPosts } from '../utils/posts';

// Same public, non-demo publications the homepage can feature. Never include raw frontmatter.
export const GET: APIRoute = async () => new Response(JSON.stringify((await latestPosts()).map(item=>({
  path:item.href, title:item.title, text:item.summary, kind:item.type, published:item.publishedAt.getTime(),
  quote:item.agentQuote, stamp:Math.max(item.publishedAt.getTime(),item.updatedAt?.getTime()??0)
}))),{headers:{'Content-Type':'application/json; charset=utf-8'}});
