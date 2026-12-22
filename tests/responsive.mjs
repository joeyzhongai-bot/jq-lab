// Read-only browser sweep of the built site with local, disposable data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { globSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

const dist=process.env.LAB_TEST_DIST||'dist',screens=process.env.LAB_SCREENSHOTS;
const apple=process.argv.includes('--webkit');
const widths=apple?[320,390,768]:[360,430,820,1024,1440];
const tmp=mkdtempSync(join(tmpdir(),'jq-layout-'));
const env={PATH:process.env.PATH,HOME:tmp,JOEY_DATA_DIR:join(tmp,'db'),JOEY_INBOX:join(tmp,'letters'),JOEY_GGUF:'',JOEY_BOOKING_URL:'',
  JOEY_ADMIN_HASH:'',JOEY_TRUST_PROXY:'0',SMTP_HOST:'',PUBLIC_SITE_URL:''};
const child=spawn(process.execPath,['server/index.mjs','--preview','--dist',dist,'--port','0'],{env,stdio:['ignore','pipe','inherit']});
const routes=globSync('**/index.html',{cwd:dist}).filter(s=>!['room','stories'].includes(s.split('/')[0]))
  .map(s=>'/'+s.slice(0,-10)).concat(['/community/#write','/community/?mode=private','/questions/?q=film','/talk/#agent','/404.html']);
const elements={'/discover/':'#discovery .composer','/network/':'#reader .solid','/':'#home-meeting','/community/':'#join form:visible','/community/?mode=private':'#join form:visible',
  '/community/#write':'#write form','/questions/':'.question-row','/questions/?q=film':'.topic-title','/desk/':'#desk h1',
  '/me/':'#my h1','/meet/':'#meet .meet-head','/talk/':'#compose'};
const issues=new Set(),links=new Set();
let browser;
if (screens) mkdirSync(screens,{recursive:true});
try {
  const base=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('预览未能启动。')),7000);
    child.once('exit',()=>{clearTimeout(timer);reject(Error('预览进程退出。'));});
    child.stdout.on('data',buf=>{const m=String(buf).match(/http:\/\/127\.0\.0\.1:\d+/u);if(m){clearTimeout(timer);resolve(m[0]);}});
  });
  browser=apple?await webkit.launch():await chromium.launch({channel:'chrome'});
  // The badge must not steal the space needed for the account label on compact phones.
  const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
  await phone.route('**/api/lab/status',r=>r.fulfill({json:{member:true,unread:2}}));
  await phone.goto(base+'/discover/');
  await phone.locator('.unread').waitFor({timeout:5000});
  await phone.evaluate(()=>document.fonts.ready);
  for(const width of [320,360,374,...Array.from({length:27},(_,i)=>375+i),430]){
    await phone.setViewportSize({width,height:844});
    const cramped=await phone.evaluate(()=>{
      const range=document.createRange();
      range.selectNodeContents(document.querySelector('.site-header .chat span'));
      const rect=s=>document.querySelector('.site-header '+s).getBoundingClientRect();
      return range.getClientRects().length!==1||rect('.masthead').right>rect('.actions').left||rect('.menu-toggle').right>innerWidth;
    });
    if(cramped)issues.add(width+' px 未读提示挤压顶栏');
  }
  if(screens)await phone.screenshot({path:join(screens,(apple?'webkit':'chrome')+'-unread.png'),clip:{x:0,y:0,width:430,height:74}});
  await phone.close();
  async function sweep(w) {
    const mobile=w<700 || (apple&&w===768);
    const c=await browser.newContext({locale:'zh-CN',viewport:{width:w,height:w<360?600:860},isMobile:mobile,hasTouch:mobile,
      deviceScaleFactor:1,reducedMotion:w===390?'no-preference':'reduce'});
    const p=await c.newPage();
    p.setDefaultTimeout(6500);
    const error=s=>issues.add(w+' '+new URL(p.url()).pathname+' '+s);
    p.on('pageerror',e=>error(e.message));
    p.on('console',m=>{if(m.type()==='error'&&!m.location().url.endsWith('/404.html'))error((m.location().url||'')+' '+m.text().slice(0,150));});
    p.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/404.html'))error(r.status()+' '+r.url());});
    await p.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.protocol.startsWith('http')&&u.origin!==base){error('外部依赖 '+u.host);return r.abort();}
      return r.continue();
    });
    for (const path of routes) {
      await p.goto(base+path,{waitUntil:'load'});
      if(elements[path]) await p.locator(elements[path]).first().waitFor();
      const state=await p.evaluate(async()=>{
        const imgs=[...document.images];
        imgs.forEach(i=>i.loading='eager');
        await Promise.all([document.fonts.ready,...imgs.map(i=>i.decode().catch(()=>null))]);
        const issues=[];
        if(document.documentElement.scrollWidth>innerWidth+1)issues.push('横向溢出');
        const nav=[...document.querySelectorAll('.navigation a')].filter(el=>el.offsetWidth>1);
        if(new Set(nav.map(el=>Math.round(el.getBoundingClientRect().y))).size>1)issues.push('导航折行');
        for(const el of document.querySelectorAll('img,h1,h2,main a,main button,main input,main textarea,main select,main iframe')) {
          const r=el.getBoundingClientRect();
          if(r.width>1 && (r.left< -2||r.right>innerWidth+2) && !el.closest('[hidden]'))issues.push('越界 '+(el.className||el.tagName));
          if(el.tagName==='IMG'&&el.src&&!el.naturalWidth)issues.push('损坏图片 '+el.src);
        }
        if(document.querySelector('.site-header .brand')?.textContent.trim()!=='锦秋Lab' && document.querySelector('.site-header'))issues.push('页眉不一致');
        if(/小饭桌|同桌设想|undefined|\uFFFD|example\.com|hello@example/u.test(document.body.innerText))issues.push('残留文案');
        return {issues,links:[...document.querySelectorAll('a[href],iframe[src],video[src],link[rel=stylesheet],source[src]')].map(el=>el.href||el.src)};
      });
      state.issues.forEach(error);
      for(const item of state.links)if(item&&item.startsWith(base+'/')&&!(path==='/404.html'&&item.startsWith(base+'/404.html#')))links.add(item.split('#')[0]);
      if(screens&&w===390&&['/about/','/discover/','/community/','/meet/','/talk/','/insights/','/questions/'].includes(path))await p.screenshot({path:join(screens,'page-'+path.split('/')[1]+'.png')});
      if(path==='/' && screens && [320,390,1440].includes(w))await p.screenshot({path:join(screens,'home-'+w+'.png')});
      // The review drawer is excluded from release builds. Test every candidate on the real home page.
      if(path==='/' && await p.locator('#cover-room').count()) {
        await p.goto(base+'/?lines=spark');
        await p.locator('#all-lines').waitFor();
        const n=await p.locator('#cover-room [data-line]').count();
        for(let i=0;i<n;i++) {
          const issues=await p.evaluate(async()=>{
            await document.fonts.ready;
            const hero=document.querySelector('.encounter');
            const id=hero.dataset.line;
            const problems=[];
            for(const item of document.querySelectorAll('#intro-title span,#signature,.begin,.cover-controls')) {
              const box=item.getBoundingClientRect();
              if(box.left<-1||box.right>innerWidth+1||item.scrollWidth>item.clientWidth+1)
                problems.push('标语 '+id+' '+(item.id||item.className||item.textContent)+' 越界');
            }
            if(document.querySelector('.begin').getBoundingClientRect().bottom+4>document.querySelector('.cover-controls').getBoundingClientRect().top)problems.push('标语 '+id+' 导航挡住入口');
            return problems;
          });
          issues.forEach(error);
          const next=p.locator('button[data-dir="1"]');
          if(mobile)await next.tap();else await next.click();
        }
        await p.goto(base+'/');
        await p.locator('#home-meeting').waitFor();
      }
      if(path==='/lab/field/') {
        const visit = async (selector)=>mobile?await p.locator(selector).tap():await p.locator(selector).click();
        await visit('[data-diagram]');
        assert.equal(await p.locator('[data-diagram]').getAttribute('aria-pressed'),'true');
        assert((await p.locator('#dipole-lines').getAttribute('d'))?.length>100);
        await p.waitForFunction(()=>getComputedStyle(document.querySelector('#field-diagram')).opacity==='1');
        if(screens&&w===390)await p.screenshot({path:join(screens,'field-390.png')});
        await visit('[data-next]');
        assert.equal(await p.locator('[data-scene-name]').innerText(),'透镜阵列');
        await visit('[data-next]');
        await visit('[data-motion]');
        assert.equal(await p.locator('[data-scene-name]').innerText(),'语义流场');
        await p.waitForFunction(()=>getComputedStyle(document.querySelector('[data-cold]')).opacity==='0'&&getComputedStyle(document.querySelector('[data-hero-canvas]')).opacity==='1');
        if(screens&&w===390)await p.screenshot({path:join(screens,'wave-390.png')});
      }
      if(path==='/network/') {
        if(screens && [320,390,1440].includes(w))await p.screenshot({path:join(screens,'reader-'+w+'.png')});
        assert(!(await p.locator('#reader').innerText()).includes('正在整理'));
        const btn=p.locator('[data-example]').last();
        if(mobile)await btn.tap();else await btn.evaluate(b=>b.click());
        assert.equal(await btn.getAttribute('aria-pressed'),'true');
        assert.equal(await p.locator('.demo article:visible').getAttribute('id'),await btn.getAttribute('aria-controls'));
        assert.equal(await p.locator('[data-example][aria-pressed="true"]').count(),1);
        if(screens && w===390)await p.screenshot({path:join(screens,'example-390.png')});
      }
      if(path==='/' && mobile) {
        await p.locator('button[aria-controls=mobile-nav]').tap();
        const meet=p.locator('#mobile-nav a[href="/meet/"]').first();
        if (screens&&[320,390].includes(w))await p.screenshot({path:join(screens,'menu-'+w+'.png')});
        const labels=['出来碰面','一些观察','关于我们'];
        assert.deepEqual((await p.locator('#site-nav a').allTextContents()).map(t=>t.trim()),labels);
        assert.deepEqual(await p.locator('#mobile-nav nav a > span').allTextContents(),[...labels,'让我的 AI 读社区']);
        assert.deepEqual(await p.locator('#mobile-nav nav small').allTextContents(),['每月一场 · 30–40 人','纪要、文章和视频','这是个什么社区','公开简报与 A2A']);
        assert(await p.locator('#mobile-nav nav').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        assert((await meet.boundingBox()).height>=44);
        assert((await p.locator('[data-menu-search]').boundingBox()).height>=44);
        await p.locator('[data-menu-search]').tap();
        await p.locator('[data-cmd-input]').fill('广告片');
        await p.locator('[data-cmd-results] a[href*="?q=film"]').first().waitFor();
        for(const [term,path] of [['出来碰面','/meet/'],['线下见','/meet/'],['每月见面','/meet/'],['一些观察','/insights/'],['Lab 手记','/insights/'],['观点与视频','/insights/'],['让我的 AI 读社区','/network/'],['Agent 网络','/network/'],['关于我们','/about/'],['在做什么','/discover/'],['一起琢磨','/questions/'],['隐私','/rules/'],['我的进展','/me/']]){
          await p.locator('[data-cmd-input]').fill(term);
          await p.locator('[data-cmd-results] a[href="'+path+'"]').waitFor();
        }
        await p.locator('[data-cmd-input]').fill('广告片');
        if(await p.locator('[data-cmd-dialog]').evaluate(d=>d.scrollWidth>d.clientWidth+2))error('搜索框溢出');
        if(await p.locator('[data-cmd-dialog] .segmented').evaluate(s=>new Set([...s.querySelectorAll('button:not([hidden])')].map(b=>b.offsetTop)).size>1))error('手机搜索换行');
        if(screens && w===320)await p.screenshot({path:join(screens,'search-320.png')});
        await p.locator('[data-cmd-close]').tap();
        // Simulate a withdrawal while this document is still open.
        await p.route('**/api/lab/board',r=>r.fulfill({json:{questions:[]}}));
        const fetched=p.waitForResponse(r=>r.url()===base+'/api/lab/board');
        await p.locator('button[aria-controls=mobile-nav]').tap();
        await p.locator('[data-menu-search]').tap();
        await fetched;
        await p.locator('[data-cmd-input]').fill('广告片');
        await p.locator('[data-cmd-count]').filter({hasText:/条/}).waitFor({state:'attached'});
        assert.equal(await p.locator('[data-cmd-results] a[href*="?q=film"]').count(),0);
        await p.locator('[data-cmd-close]').tap();
        await p.unroute('**/api/lab/board');
      }
    }
    await c.close();
  }
  for(let i=0;i<widths.length;i+=2)await Promise.all(widths.slice(i,i+2).map(sweep));
  for(const link of links) {
    const r=await fetch(link,{method:'HEAD'});
    if(!r.ok)issues.add(r.status+' '+link);
  }
  console.log(widths.join(' / ')+' px · '+routes.length+' 个页面与状态 · '+links.size+' 条本地链接');
  if(issues.size)console.log([...issues].slice(0,22));
  assert.equal(issues.size,0);
} finally {
  await browser?.close();
  if(child.exitCode===null&&!child.killed){const done=once(child,'exit');child.kill('SIGTERM');await done;}
  rmSync(tmp,{recursive:true,force:true});
}
