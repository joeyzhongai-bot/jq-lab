// After building, run node tests/brief-meeting.mjs [--webkit].
// Separate loopback-only demo and ordinary apps. No local .env, LLM or inbox.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, webkit, devices } from 'playwright-core';
import sirv from 'sirv';
import { createApp } from '../server/app.mjs';

const root=resolve(process.env.LAB_TEST_DIST||'dist');
const screens=process.env.LAB_SCREENSHOTS;
if(screens)mkdirSync(screens,{recursive:true});
assert(existsSync(join(root,'talk/index.html')));
const browser=process.argv.includes('--webkit')?await webkit.launch():await chromium.launch({channel:'chrome'});
const selected='我把两版短片的确认时间放到同一张表里。';
const hidden='只有我知道的测试内容';
const edited='两版短片都在等客户确认，我想试试先看分镜。';

async function check(demo) {
  const dir=mkdtempSync(join(tmpdir(),'jq-brief-meeting-'));
  const model={enabled:()=>true,organize:async()=>({quote:'Q1',ask:'想法'}),stop(){}};
  const app=createApp({JOEY_DATA_DIR:dir,JOEY_INBOX:join(dir,'letters')},{demo,preview:true,model});
  const assets=sirv(root,{dev:true});
  const server=createServer((req,res)=>app.handle(req,res,()=>assets(req,res)));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const admin=await browser.newContext({baseURL:base,extraHTTPHeaders:{origin:base,'x-jq-action':'1'}});
  const context=await browser.newContext({...devices['iPhone 13'],viewport:{width:375,height:812},
    deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  try {
    const host=async(route,data)=>{
      const response=await admin.request.fetch('/api/lab/admin/'+route,{method:data?'POST':'GET',data});
      assert.equal(response.status(),200,route+' '+await response.text());
      return response.json();
    };
    await host('login',{});
    const {id}=await host('meet',{action:'publish',consent:true,title:'短片验收在等谁？',
      intro:'请带一次改片的经历。',city:'测试城',venue:'虚构场馆四楼',capacity:10,minutes:90,
      question:'film',time:new Date(Date.now()+3*86400000+28800000).toISOString().slice(0,16)});
    const page=await context.newPage();
    page.setDefaultTimeout(7000);
    const shot=async name=>{
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      if(screens)await page.screenshot({path:join(screens,(demo?'demo':'normal')+'-brief-'+name+'.png')});
    };
    await page.goto(base+'/talk/');
    await page.locator('#message:enabled').waitFor();
    await shot('open');
    for(const line of ['我在想客户为什么总要来回改片。','上周改了三遍。',selected,'想找做广告的人一起试试。']){
      await page.locator('#message').fill(line);
      await page.locator('#send').tap();
      await page.waitForFunction(()=>!document.querySelector('#review').hidden||!document.querySelector('#message').value);
    }
    const action=page.locator('#choose-meeting');
    await action.waitFor();
    const brief=page.locator('#brief');
    await brief.fill(await brief.inputValue()+'\n\n'+hidden);
    const posts=[];
    page.on('request',r=>{if(r.method()==='POST')posts.push(r);});
    await page.locator('#show-share').tap();
    assert.equal(await page.locator('#share [name=email]').inputValue(),demo?'demo@example.invalid':'');
    assert.equal(await action.isVisible(),false);
    assert.equal(await page.locator('#share [name=consent]').isChecked(),false);
    await page.locator('#share [name=consent]').check();
    await page.locator('#show-share').tap();
    assert.equal(await page.locator('#share [name=consent]').isChecked(),false);
    await action.scrollIntoViewIfNeeded();
    await shot('choices');
    await action.tap();
    const dialog=page.locator('#carry');
    const choose=()=>dialog.locator('.passages button').filter({hasText:selected}).tap();
    const form=dialog.locator('form');
    const body=form.locator('[name=body]');
    await choose();
    assert.equal(await body.inputValue(),selected);
    await dialog.getByRole('button',{name:'重新选一段'}).tap();
    await choose();
    await body.waitFor();
    assert.equal(await form.locator('[name=consent]').isChecked(),false);
    assert.equal(await form.locator('[name=ai]').isChecked(),false);
    await shot('confirm');
    await body.fill(edited);
    await form.locator('[name=name]').fill('测试小余');
    await form.locator('[name=consent]').check();
    const storage=await page.evaluate(()=>JSON.stringify([sessionStorage,localStorage]));
    for(const line of [selected,edited,hidden]){
      assert(!storage.includes(line));
      assert(!decodeURIComponent(page.url()).includes(line));
    }
    assert.equal(posts.length,0);
    await form.locator('button[type=submit]').tap();
    await page.locator('#meet-response').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('id'),id);
    assert.equal(posts.length,1);
    assert.equal(posts[0].url(),base+'/api/lab/meet');
    const data=posts[0].postDataJSON();
    assert.equal(data.body,edited);
    assert(data.consent&&!data.ai);
    assert(!posts[0].postData().includes(hidden)&&!posts[0].postData().includes(selected));
    assert.equal((await host('letters')).entries.length,0);
    assert(!(await (await context.request.get(base+'/api/lab/board')).text()).includes(edited));
    console.log((demo?'演示':'普通')+'模式通过。手机初聊可以单独选段报名，只提交改过的文字，未寄出提纲。');
  } finally {
    await context.close();
    await admin.close();
    server.close();
    await once(server,'close');
    app.close();
    rmSync(dir,{recursive:true,force:true});
  }
}
try {
  await check(false);
  await check(true);
} finally {await browser.close();}
