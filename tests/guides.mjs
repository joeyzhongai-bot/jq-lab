import { chromium,webkit } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { resolve,join } from 'node:path';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const dest=process.env.LAB_SCREENSHOTS;
if(dest)mkdirSync(dest,{recursive:true});
const render=async(w,kit)=>{
  const browser=kit?await webkit.launch():await chromium.launch({channel:'chrome'});
  const p=await browser.newPage({viewport:{width:w,height:860},isMobile:kit,hasTouch:kit,locale:'zh-CN'});
  const errors=[];
  p.on('request',r=>{if(/^https?:/u.test(r.url()))errors.push('在线资源 '+r.url());});
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(5000);
  try {
    for(const name of ['community','operator','operations','deploy']) {
      const path=pathToFileURL(resolve('docs/'+name+'.html')).href;
      await p.goto(path,{waitUntil:'load'});
      const check=await p.evaluate(async()=>{
        await Promise.all([document.fonts.ready,...Array.from(document.images).map(i=>i.decode())]);
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        return [document.documentElement.scrollWidth<=innerWidth+1,
          document.querySelectorAll('h1').length===1,Array.from(document.images).every(i=>i.naturalWidth>0),
          Array.from(document.querySelectorAll('a[href^="#"]')).every(a=>document.getElementById(a.hash.slice(1))),
          !/\uFFFD|undefined|下一桌|小饭桌/u.test(document.body.innerText)];
      });
      assert(check.every(Boolean),name+' '+w+' '+check);
      if(dest)await p.screenshot({path:join(dest,'guide-'+name+'-'+w+'.png')});
      if(name==='community'){
        assert.equal(await p.locator('main details').count(),3);
        await p.locator('main details').nth(1).locator('summary').evaluate(b=>{if(b instanceof HTMLElement)b.click();});
        assert.equal(await p.locator('main details[open]').count(),2);
        const input=async(n,m)=>p.evaluate(([n,m])=>{
          const change=(id,value)=>{const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('input'));};
          change('total',n);change('repeat',m);
          return [document.getElementById('share').textContent,document.getElementById('conclusion').textContent];
        },[n,m]);
        assert.match((await input(0,0))[1],/停下/u);
        assert.match((await input(3,2))[1],/同一类/u);
        assert.match((await input(5,1))[1],/为什么/u);
        assert.match((await input(4,2))[1],/第二道/u);
        if(dest)await p.locator('.trial').screenshot({path:join(dest,'guide-score-'+w+'.png')});
      }
    }
    await p.goto(pathToFileURL(resolve('docs/lines.html')).href);
    await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()));});
    const press=locator=>kit?locator.tap():locator.click();
    const change=async mode=>press(p.locator('button[data-mode='+mode+']'));
    const phrase=p.locator('.line').first();
    assert.equal(await p.locator('.cover:visible').count(),2);
    const total=await p.locator('.all button').count();
    assert(total>=8);
    assert((await phrase.locator('h2').innerText()).includes('各自入迷'));
    if(dest)await p.screenshot({path:join(dest,'lines-pair-'+w+'.png')});
    await press(phrase.locator('[data-n="1"]'));
    assert.equal(await phrase.getAttribute('data-line'),'gravity');
    assert.equal(await p.locator('.line').last().getAttribute('data-line'),'spark');
    for(const mode of ['pair','hero']) {
      await change(mode);
      for(let i=0;i<total;i++){
        await phrase.locator('select').selectOption(String(i));
        assert(await phrase.evaluate(el=>document.documentElement.scrollWidth<=innerWidth+1&&
          el.querySelector('h2').scrollWidth<=el.clientWidth+1&&el.querySelector('.sub').scrollWidth<=el.clientWidth+1&&
          el.querySelector('.picker').scrollWidth<=el.clientWidth+1),mode+' '+i+' at '+w);
      }
    }
    await change('type');
    assert.equal(await p.locator('.cover:visible').count(),0);
    await press(p.locator('[data-choose="0"]'));
    assert.equal(await p.locator('.cover:visible').count(),1);
    assert.equal(await phrase.getAttribute('data-line'),'spark');
    if(dest)await p.screenshot({path:join(dest,'lines-hero-'+w+'.png')});
    assert.deepEqual(errors,[]);
    console.log(w+' px · 四份离线文档、标语试读、章节跳转、案例和回访试算通过');
  } finally {await browser.close();}
};
await render(1320,false);
await render(390,true);
await render(320,true);
