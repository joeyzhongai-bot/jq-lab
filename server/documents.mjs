import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { brandName } from '../src/utils/brand.mjs';

// Only these explicit projections can appear in shared links, search crawlers or feeds.
export function publicIndex({one,all}) {
  return {
    question: id=>one("SELECT title,body AS intro FROM posts WHERE id=? AND parent IS NULL AND state='live' AND scope='public'",id),
    meeting: id=>one("SELECT title,intro,city,starts,state FROM meetings WHERE id=?",id),
    article: id=>one('SELECT title,intro,body,film FROM stories WHERE id=?',id),
    topics: ()=>all("SELECT id,title FROM posts WHERE parent IS NULL AND state='live' AND scope='public' ORDER BY pinned DESC,published DESC LIMIT 5000"),
    stories: ()=>all('SELECT id,kind,title,intro,created FROM stories ORDER BY created DESC LIMIT 5000'),
  };
}
const placeholder='https://community.invalid';
const escaped = s=>String(s).replace(/[&<>"']/gu,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
function policy(html,experiment) {
  const hashes=new Set();
  for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/giu)) {
    if (!match[1].trim()) continue;
    hashes.add("'sha256-"+createHash('sha256').update(match[1].replace(/\r\n?/gu,'\n')).digest('base64')+"'");
  }
  return [
    "default-src 'self'","base-uri 'none'","object-src 'none'","form-action 'self'",
    "frame-ancestors "+(experiment?"'self'":"'none'"),
    "script-src 'self' 'wasm-unsafe-eval' "+[...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'","font-src 'self' data:","img-src 'self' data: blob:",
    "worker-src 'self' blob:","media-src 'self' blob:","connect-src 'self' data: blob:",
    "frame-src 'self' https://player.bilibili.com"
  ].join('; ');
}
function share(html,entry,url) {
  const title=escaped(entry.title+' · '+brandName);
  const intro=escaped(Array.from(entry.intro).slice(0,160).join('').replace(/\s+/gu,' '));
  const body='<article class="stack"><h1>'+escaped(entry.title)+'</h1><p class="words">'+escaped(entry.intro)+'</p>'+
    (entry.film?'<video controls playsinline preload="metadata" style="max-width:100%" src="/api/lab/media/'+escaped(entry.film)+'"></video>':'')+
    (entry.body?'<p class="words">'+escaped(entry.body)+'</p>':'')+'<p>请启用 JavaScript 参与讨论。</p></article>';
  return html.replace(/<title>[^<]*<\/title>/u,()=>'<title>'+title+'</title>')
    .replace(/<meta property="og:title" content="[^"]*">/u,()=>'<meta property="og:title" content="'+title+'">')
    .replace(/<meta (name="description"|property="og:description") content="[^"]*">/gu,(_,key)=>'<meta '+key+' content="'+intro+'">')
    .replace(/<link rel="canonical" href="[^"]*">/u,()=>'<link rel="canonical" href="'+escaped(url)+'">')
    .replace(/<meta property="og:url" content="[^"]*">/u,()=>'<meta property="og:url" content="'+escaped(url)+'">')
    .replace(/<meta name="robots" content="noindex,nofollow">/u,'')
    .replace(/<noscript>[\s\S]*?<\/noscript>/u,()=>'<noscript>'+body+'</noscript>');
}
function feed(xml,items,origin) {
  const extra=items.slice(0,40).map(s=>{
    const url=escaped(origin+'/stories/?id='+s.id);
    return '<item><title>'+escaped('['+s.kind+'] '+s.title)+'</title><link>'+url+'</link><guid isPermaLink="true">'+url+
      '</guid><description>'+escaped(s.intro)+'</description><pubDate>'+new Date(s.created).toUTCString()+'</pubDate></item>';
  }).join('');
  return xml.replace('</language>',()=>'</language>'+extra);
}
function load(file,experiment) {
  const body=readFileSync(file,'utf8');
  if(file.endsWith('llms.txt')||file.endsWith('SKILL.md'))return {body,policy:'',type:file.endsWith('.md')?'text/markdown':'text/plain'};
  const xml=file.endsWith('.xml');
  return {body,policy:xml?'':policy(body,experiment),type:xml?'application/xml':'text/html'};
}
export function documents(root,site,idx,preview=false) {
  const paths=new Map();
  // Index output paths once. Never join a request pathname to a filesystem path.
  function scan(folder,base) {
    for (const item of readdirSync(folder,{withFileTypes:true})) {
      const path=base+item.name, file=join(folder,item.name);
      if (item.isDirectory() && !item.name.startsWith('_')) scan(file,path+'/');
      if (!item.isFile() || (!/\.(?:html|xml)$/u.test(path) && !['/llms.txt','/skills/jinqiu-lab-reader/SKILL.md'].includes(path))) continue;
      const key=item.name==='index.html'?base:path;
      const experiment=path.startsWith('/experiments/');
      const entry={file,key,experiment,data:preview?null:load(file,experiment)};
      paths.set(path,entry);
      if (item.name==='index.html') {
        paths.set(base,entry);
        if (base!=='/') paths.set(base.slice(0,-1),entry);
      }
    }
  }
  scan(root,'/');
  const home=paths.get('/');
  if (!home || !paths.has('/404.html')) throw Error('没有完整的站点文件，请先构建。');
  if (site && !preview && ![site,placeholder].some(s=>home.data.body.includes('rel="canonical" href="'+s+'/"'))) {
    throw Error('构建域名与 PUBLIC_SITE_URL 不一致。请使用可迁移包，或按实际域名重新构建。');
  }
  return (req,res,missing=false)=>{
    const raw=req.url.split('?')[0];
    const entry=paths.get(missing?'/404.html':raw);
    if (!entry) return false;
    const origin=site || 'http://'+req.headers.host;
    const {key}=entry;
    let status=key==='/404.html'?404:200;
    const data=entry.data || load(entry.file,entry.experiment);
    let html=data.body.replaceAll(placeholder,()=>origin);
    // A host can retire a starter question without editing its source article or example.
    if(data.policy && html.includes('href="/questions/?q=')) {
      html=html.replace(/href="\/questions\/\?q=([a-z0-9-]{1,64})"([^>]*>)(去看这道题|加入这场讨论)/gu,
        (link,id,attrs)=>idx.question(id)?link:'href="/questions/"'+attrs+'看看其他话题');
    }
    if (key==='/meet/') {
      const id=new URLSearchParams(req.url.slice(raw.length)).get('id');
      if (id) {
        const meet=/^[a-z0-9-]{1,64}$/u.test(id) && idx.meeting(id);
        if (!meet) { status=404; res.setHeader('X-Robots-Tag','noindex'); }
        else {
          const date=new Date(meet.starts).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
          html=share(html,{title:(meet.state==='cancelled'?'已取消 · ':'')+meet.title,
            intro:meet.city+' · '+date+'（北京时间） · '+meet.intro},origin+'/meet/?id='+id);
        }
      }
    } else if (key==='/questions/' || key==='/stories/') {
      const article=key==='/stories/';
      const field=article?'id':'q';
      const id=new URLSearchParams(req.url.slice(raw.length)).get(field);
      if (id) {
        const content=/^[a-z0-9-]{1,64}$/u.test(id) && (article ? idx.article(id) : idx.question(id));
        if (content) html=share(html,content,origin+key+'?'+field+'='+id);
        else { status=404; res.setHeader('X-Robots-Tag','noindex'); }
      } else if (!article) {
        const links=idx.topics().slice(0,50).map(t=>'<li><a href="/questions/?q='+escaped(t.id)+'">'+escaped(t.title)+'</a></li>').join('');
        html=html.replace('<noscript>',()=>'<noscript><h1>一起琢磨</h1><ol>'+links+'</ol>');
      }
    } else if (key==='/rss.xml') html=feed(html,idx.stories(),origin);
    else if (key==='/sitemap-0.xml') {
      const urls=idx.topics().map(p=>'/questions/?q='+p.id).concat(idx.stories().map(s=>'/stories/?id='+s.id));
      html=html.replace('</urlset>',()=>urls.map(u=>'<url><loc>'+escaped(origin+u)+'</loc></url>').join('')+'</urlset>');
    }
    if (data.policy) res.setHeader('Content-Security-Policy',data.policy);
    res.writeHead(status,{'Content-Type':data.type+'; charset=utf-8','Cache-Control':'no-cache','Content-Length':Buffer.byteLength(html)});
    res.end(req.method==='HEAD'?undefined:html);
    return true;
  };
}
