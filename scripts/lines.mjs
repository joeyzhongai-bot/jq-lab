// The studio and the local homepage use the same ordered set. This file is never published.
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {brandName} from '../src/utils/brand.mjs';
import {covers,englishLine,communityVision} from '../src/utils/lines.ts';
const inline=process.argv[2]==='--inline';
const target=inline?process.argv[3]:'docs/lines.html';
const read=p=>readFileSync(p,'utf8');
const font=path=>'data:font/woff2;base64,'+readFileSync(path).toString('base64');
const picture=name=>{
  const path='public/posters/encounter'+name+'.webp';
  return inline?resolve(path):'data:image/webp;base64,'+readFileSync(path).toString('base64');
};
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const mark=read('src/components/LensMark.astro').trim();
const words=v=>v.first+(['story','wonder'].includes(v.id)?(v.id==='story'?'':' '):'，')+v.last;
const options=covers.map((v,i)=>'<option value="'+i+'">'+esc(words(v))+'</option>').join('');
const arrow='<svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-width="1.6" fill="none" aria-hidden="true"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>';
const card=n=>`<section class="line" aria-label="${n?'第二句':'第一句'}">
  <div class="cover">
    <div class="brand">${mark}${esc(brandName)}</div>
    <div class="call" aria-live="polite" aria-atomic="true">
      <h2><span></span> <span></span></h2>
      <p class="sub"></p>
    </div>
  </div>
  <div class="picker">
    <button type="button" aria-label="${n?'右侧':'左侧'}上一句" data-n="-1">${arrow}</button>
    <label><span class="num"></span><span class="name"></span><i></i><select aria-label="选择第${n?'二':'一'}句">${options}</select></label>
    <button type="button" aria-label="${n?'右侧':'左侧'}下一句" data-n="1">${arrow}</button>
  </div>
  <p class="reading"></p>
</section>`;
const data=JSON.stringify({covers,englishLine,communityVision}).replaceAll('<','\\u003c');
const serif='node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-standard-';
const fonts=`@font-face{font-family:Song;src:url('${font('public/fonts/encounter-sc.woff2')}') format('woff2');font-weight:600}
@font-face{font-family:Source;src:url('${font(serif+'normal.woff2')}') format('woff2');font-style:normal;font-weight:200 900;}
@font-face{font-family:Source;src:url('${font(serif+'italic.woff2')}') format('woff2');font-style:italic;font-weight:200 900;}`;
const doc=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(brandName)} · 标语试读</title>
<style>${fonts}
${read('scripts/lines.css')}</style></head>
<body><main data-mode="pair">
<div class="line-modes" role="group" aria-label="试读方式">
<button type="button" data-mode="pair" aria-pressed="true">并排看</button>
<button type="button" data-mode="hero" aria-pressed="false">单独看</button>
<button type="button" data-mode="type" aria-pressed="false">只读字</button>
</div>
<div class="spread">${card(0)}${card(1)}</div>
<div class="all" hidden>
  ${covers.map((v,i)=>'<button type="button" data-choose="'+i+'"><span>'+String(i+1).padStart(2,'0')+'</span><b>'+esc(words(v))+'</b>'+arrow+'</button>').join('')}
</div>
<template id="art"><img class="wide" src="${picture('')}" alt=""><img class="portrait" src="${picture('-mobile')}" alt=""></template>
</main>
<script type="application/json" id="variants">${data}</script>
<script>${read('scripts/lines-client.js')}</script>
<!-- ${[read('public/fonts/noto-serif-sc-LICENSE.txt'),read('node_modules/@fontsource-variable/source-serif-4/LICENSE')].join('\n').replaceAll('--','—')} -->
</body></html>`;
writeFileSync(target+'.part',doc);
renameSync(target+'.part',target);
console.log(target+' · '+covers.length+' 句');
