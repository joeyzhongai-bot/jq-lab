// Build independent offline reading copies. Markdown stays the editable source.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { unified } from 'unified';
import parse from 'remark-parse';
import rehype from 'remark-rehype';
import stringify from 'rehype-stringify';
import { brandName } from '../src/utils/brand.mjs';

const read=file=>readFileSync(file,'utf8');
const md=unified().use(parse).use(rehype).use(stringify);
const asHtml=value=>String(md.processSync(value)).replace(/<a href="https:/gu,'<a rel="noreferrer" target="_blank" href="https:');
const mark=read('src/components/LensMark.astro').trim();
const image='data:image/webp;base64,'+readFileSync('public/posters/cryostat-thread.webp').toString('base64');
const documents=[
  ['community','社区方案','docs/community.md'],
  ['operator','首期运营','docs/operator.md'],
  ['operations','每月见面','docs/operations.md'],
  ['deploy','上线与恢复','deploy/DEPLOY.md'],
];
const index=i=>String(i+1).padStart(2,'0');
const calculator=`
  <div class="trial">
    <div class="line"><b>试算第一批 10 对介绍</b><small>假设情境</small></div>
    <label for="total">双方都在两周内带回结果 <output id="total-label" for="total">4 对</output></label>
    <input id="total" type="range" min="0" max="10" value="4">
    <label for="repeat">其中双方愿再合作 <output id="repeat-label" for="repeat">2 对</output></label>
    <input id="repeat" type="range" min="0" max="4" value="2">
    <div class="summary" role="status"><strong id="share">40%</strong><span id="conclusion">可以小范围试第二道题。</span></div>
    <small>仅供讨论，不读取站内数据。人数少时，先听当事人讲讲为什么。</small>
  </div>`;
function chapter(section,i,main) {
  const [heading,...lines]=section.trim().split('\n');
  const content=lines.join('\n').trim();
  const headings=content.split(/^### /mu);
  let detail=asHtml(headings.shift());
  const cases=main && heading.includes('介绍怎样发生');
  headings.forEach((part,n)=>{
    const [title,...body]=part.trim().split('\n');
    const inner=asHtml(body.join('\n'));
    detail+=cases?'<details '+(n===0?'open':'')+'><summary>'+title+'</summary>'+inner+'</details>':
      '<h3>'+title+'</h3>'+(title.includes('邀请可以')?'<blockquote>'+inner+'</blockquote>':inner);
  });
  if(main&&heading.includes('九十天'))detail+=calculator;
  return {heading,view:'<section id="part-'+(i+1)+'"><div class="unit">'+index(i)+'</div><h2>'+heading+'</h2>'+detail+'</section>'};
}
const css=read('scripts/guide.css'),js=read('scripts/guide-client.js');
for(const [name,label,file] of documents) {
  const main=name==='community';
  const chunks=read(file).split(/^## /mu);
  const [title,lead,...intro]=chunks.shift().trim().split(/\n\n+/u);
  const h1=title.slice(2).replace(brandName+' · ','').replace(brandName+' ','');
  const chapters=chunks.map((s,i)=>chapter(s,i,main));
  const links=chapters.map(({heading},i)=>'<a href="#part-'+(i+1)+'"><span>'+index(i)+'</span>'+heading+'</a>').join('');
  const tabs=documents.map(([page,tab])=>'<a '+(name===page?'aria-current="page" ':'')+'href="'+page+'.html">'+tab+'</a>').join('');
  const extra=main?'<p class="kicker">'+lead.split('　 /　 ')[0]+' <span>2027 首期提案</span></p>':'<p class="kicker">'+label+'</p>';
  const headline=main||name==='operations'?h1.replace('，','，<br><em>')+'</em>':h1;
  const lede=main?intro.shift():lead;
  const html=`<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer"><title>${h1} · ${brandName}</title><style>${css}</style></head>
<body id="top">
<header><div class="shell bar"><a href="#top" class="brand">${mark}${brandName}</a><nav aria-label="阅读指南">${tabs}</nav></div></header>
<div class="shell mast ${main?'primary':''}">
  <div>${extra}<h1>${headline}</h1><div class="lede">${asHtml(lede)}</div></div>
  ${main?'<img src="'+image+'" width="1619" height="971" alt="低温实验装置与一卷纱线，由一根线相连">':''}
</div>
<div class="shell page">
  <div class="aside"><details id="toc" open><summary>目录</summary><nav aria-label="章节">${links}</nav></details>
    <button class="print" type="button">打印或存为 PDF</button></div>
  <main>${intro.length?'<p class="intro">'+asHtml(intro.join('\n\n')).replace(/^<p>|<\/p>$/gu,'')+'</p>':''}
    ${chapters.map(c=>c.view).join('')}
    <footer class="line"><a href="#top">回到开头 ↑</a><span>${label} · ${brandName}</span></footer>
  </main>
</div>
<script>${js}</script></body></html>`;
  const path='docs/'+name+'.html';
  writeFileSync(path+'.part',html);
  renameSync(path+'.part',path);
  console.log(path+' · '+chapters.length+' 章');
}
