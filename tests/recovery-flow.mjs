// Synthetic accounts on an ephemeral loopback server. No external mail or user data.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {chromium,devices,webkit} from 'playwright-core';

const dist=resolve(process.env.LAB_TEST_DIST||'dist');
const root=mkdtempSync(join(tmpdir(),'jq-recovery-'));
const cwd=join(root,'site');
mkdirSync(cwd);
const child=spawn(process.execPath,[resolve('server/index.mjs'),'--preview','--dist',dist,'--port','0'],{
  cwd,env:{PATH:process.env.PATH,HOME:root,JOEY_DATA_DIR:join(root,'data')},stdio:['ignore','pipe','inherit']
});
const browsers=[],issues=[];
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function phone(browser,width) {
  const p=await browser.newPage({...devices['iPhone 13'],viewport:{width,height:844},deviceScaleFactor:1,
    locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>issues.push(e.message));
  p.on('request',r=>{if(r.url().includes('jq_recovery_'))issues.push('找回码出现在 URL');});
  return p;
}
async function check(p,label) {
  await p.evaluate(()=>document.fonts.ready);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' 横向溢出');
  if(process.env.LAB_SCREENSHOTS){
    mkdirSync(process.env.LAB_SCREENSHOTS,{recursive:true});
    assert(!await p.locator('code:visible').count());
    await p.screenshot({path:join(process.env.LAB_SCREENSHOTS,'recovery-'+label+'.png')});
  }
}
async function download(p,label) {
  const event=p.waitForEvent('download');
  await button(p,label).tap();
  const data=readFileSync(await (await event).path(),'utf8');
  assert(data.includes('CLASS:PRIVATE')&&data.includes('BEGIN:VALARM'));
  assert(!/小桥|小河|保密的消息|测试会议室|jq_recovery_|\/room\/|\?id=/u.test(data));
  assert(data.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
  return data;
}
try {
  const base=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('测试服务未启动')),9000);
    child.stdout.on('data',chunk=>{
      const url=String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/u)?.[0];
      if(url){clearTimeout(timer);resolve(url);}
    });
    child.once('exit',()=>{clearTimeout(timer);reject(Error('测试服务退出'));});
  });
  const post=async(p,route,data={},status=200)=>{
    const r=await p.request.post(base+'/api/lab/'+route,{headers:{'x-jq-action':'1'},data});
    assert.equal(r.status(),status,route);
    return r.json();
  };
  const chrome=await chromium.launch({channel:'chrome'});
  browsers.push(chrome);
  const safari=await webkit.launch();
  browsers.push(safari);
  const a=await phone(chrome,375),b=await phone(chrome,390),host=await phone(chrome,390),other=await phone(safari,320);
  await a.goto(base+'/questions/?q=film#reply');
  await a.locator('#answer [name=body]').fill('我试着把验收安排在开拍前一天。');
  await a.locator('#answer [name=name]').fill('小桥');
  await a.locator('#answer [name=open]').tap();
  await a.locator('#answer [name=consent]').tap();
  await button(a,'提交回应').tap();
  await button(a,'生成我的找回码').waitFor();
  await check(a,'receipt');
  await button(a,'生成我的找回码').tap();
  const code=await a.locator('#answer code').textContent();
  assert(code.startsWith('jq_recovery_'));
  // Check the explicit copy action without writing a test credential to the system clipboard.
  await a.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async value=>{window.copiedCorrectly=value===document.querySelector('#answer code')?.textContent;}
  }}));
  await button(a,'复制找回码').tap();
  assert(await a.evaluate(()=>window.copiedCorrectly));
  await button(a,'已保存，收起').tap();
  assert.equal(await a.locator('#answer code').count(),0);
  assert(!await a.evaluate(()=>[localStorage,sessionStorage].some(storage=>JSON.stringify(storage).includes('jq_recovery_'))));
  const item=(await (await a.request.get(base+'/api/lab/me')).json()).posts[0];
  const friend=await post(b,'post',{name:'小河',role:'创业者',body:'我负责确认修改后的脚本。',tag:'愿意一起试',parent:'film',consent:true,open:true});
  await post(host,'admin/login');
  for(const id of [item.id,friend.id])await post(host,'admin/review',{id,action:'approve'});
  const {id}=await post(host,'admin/introduce',{a:item.id,b:friend.id,note:'请对照两次验收的时间。'});
  for(const p of [a,b])await post(p,'decide',{id,action:'accept'});
  const due=Date.now()+7*86400000;
  await post(a,'message',{id,kind:'plan',body:'保密的消息，先对照两份表。',due});
  const room=base+'/room/?id='+id;
  await a.goto(room);
  const reminder=await download(a,'存到日历');
  const back=reminder.match(/^URL:(.+)$/mu)?.[1].trim();
  assert.equal(back,base+'/me/#check-in-'+due);
  assert(!reminder.includes(id));
  await other.goto(back);
  await button(other,'找回我的内容').waitFor();
  await check(other,'guest');
  await other.locator('[name=code]').fill(code);
  await button(other,'找回我的内容').tap();
  await other.waitForURL(room);
  await other.locator('.speech').waitFor();
  await post(a,'code',{onlyIfMissing:true},409);
  assert.equal((await other.request.get(base+'/api/lab/room?id='+id)).status(),200);
  assert(!await button(other,'结束私聊').isVisible());
  await check(other,'room');
  await post(b,'withdraw',{id:friend.id});
  await other.reload();
  await other.getByRole('heading',{name:'暂时无法打开私聊'}).waitFor();
  assert(!/保密的消息|小河/u.test(await other.locator('main').innerText()));
  await check(other,'withdrawn');
  const c=await phone(chrome,390);
  const third=await post(c,'post',{name:'小林',role:'研究者',body:'我在跟踪确认前用掉的时间。',tag:'愿意一起试',parent:'film',consent:true,open:true});
  await post(host,'admin/review',{id:third.id,action:'approve'});
  const next=await post(host,'admin/introduce',{a:item.id,b:third.id,note:'找两份确认单试一试。'});
  for(const p of [a,c])await post(p,'decide',{id:next.id,action:'accept'});
  await post(c,'message',{id:next.id,kind:'text',body:'保密的消息，只发给伙伴。'});
  await other.goto(base+'/room/?id='+next.id);
  await other.locator('.speech').waitFor();
  await post(c,'decide',{id:next.id,action:'leave'});
  await other.locator('textarea[aria-label="私信"]').fill('这段话不能发出。');
  await button(other,'发送').tap();
  await other.getByRole('heading',{name:'暂时无法打开私聊'}).waitFor();
  assert(!/保密的消息|小林/u.test(await other.locator('main').innerText()));
  console.log('Chrome 提交、模拟复制，WebKit 换端找回、回访、重复生成保护、撤回及结束私聊后的隐私检查通过。');

  // The host can give a free-text appointment. The user, not a parser, confirms its time.
  await other.route('**/api/lab/me',async route=>{
    const response=await route.fetch();
    const json=await response.json();
    json.conversations=[{id:'synthetic',title:'一次交流',state:'scheduled',revision:1,
      invitation:'最近方便聊聊吗？',appointment:'周二十点，北京时间，测试会议室。'}];
    await route.fulfill({response,json});
  });
  await other.goto(base+'/me/');
  await other.locator('summary').filter({hasText:'存到日历'}).tap();
  const start=other.locator('[name=start]');
  assert.equal(await start.inputValue(),'');
  await start.fill('2099-10-02T10:00');
  await other.locator('[name=minutes]').fill('20');
  await check(other,'calendar');
  const scheduled=await download(other,'下载日历文件');
  assert(scheduled.includes('DTSTART:20991002T020000Z')&&scheduled.includes('DTEND:20991002T022000Z'));
  assert(scheduled.includes('TRIGGER:-PT10M'));
  assert.deepEqual(issues,[]);
  console.log('模拟一对一安排的时间确认、北京时间转换、日历内容和提前提醒通过。');
}finally{
  await Promise.all(browsers.map(b=>b.close()));
  if(child.exitCode===null&&child.signalCode===null){
    const closed=once(child,'exit');
    child.kill('SIGTERM');
    await closed;
  }
  rmSync(root,{recursive:true,force:true});
}
