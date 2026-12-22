import { weekly } from './weekly.mjs';
import { discoveryFlow } from './discovery-flow.mjs';
import { monthly } from './monthly.mjs';
import { checkFiles } from './document-flow.mjs';
// The local model is optional. All writes go to a disposable, isolated directory.
import { settings } from '../server/storage.mjs';
import assert from 'node:assert/strict';
import {entries} from './community-entry.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright-core';

const tls=process.env.LAB_HTTPS_TEST_ORIGIN;
if(tls)assert.match(tls,/^https:\/\/127\.0\.0\.1:\d{4,5}$/u);
const dist=process.env.LAB_TEST_DIST || 'dist';
assert(existsSync(join(dist,'index.html')),'请先运行 npm run build。');
const ai=process.argv.includes('--local-ai');
const onlyWeek=process.argv.includes('--week-only')&&!tls&&!ai;
const onlyDiscovery=process.argv.includes('--discovery-only')&&!ai;
if(ai){
  assert(!tls,'本机推理验收只能在隔离的回环预览上运行。');
  assert(settings().JOEY_GGUF,'请先配置本机的 JOEY_GGUF。');
}
const tmp=mkdtempSync(join(tmpdir(),'jq-browser-'));
const platform=process.argv.includes('--webkit')?'webkit':'chrome';
const screens=process.env.LAB_SCREENSHOTS;
if(screens) mkdirSync(screens,{recursive:true});
const env={...process.env,JOEY_DATA_DIR:tmp,JOEY_INBOX:join(tmp,'letters'),JOEY_TRUST_PROXY:'0',JOEY_GGUF:ai?process.env.JOEY_GGUF:'',LAB_BOOKING_URL:'',
  JOEY_BOOKING_URL:'',SMTP_HOST:'',PUBLIC_SITE_URL:'',JOEY_ADMIN_HASH:''};
const child=tls?undefined:spawn(process.execPath,['server/index.mjs','--preview','--dist',dist,'--port','0'],{env,stdio:['ignore','pipe','inherit']});
let browser;
let base;
const issues=[];
const pages=[];
const step=text=>console.log(platform+' · '+text);
// Mobile WebKit uses touch hit testing. Do not translate an emulated mouse event into a tap.
const press=locator=>locator.page().viewportSize().width<=650 ? locator.tap() : locator.click();
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const link=(p,name)=>p.getByRole('link',{name,exact:true});
async function page(width=390) {
  const opts=width>650?{viewport:{width,height:900}}:{...devices['iPhone 13'],viewport:{width,height:844},deviceScaleFactor:1};
  const context=await browser.newContext({...opts,ignoreHTTPSErrors:!!tls,locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const p=await context.newPage();
  p.setDefaultTimeout(ai?24000:12000);
  p.on('pageerror',err=>issues.push([p.url(),err.message]));
  p.on('response',res=>{if(res.status()>=400 && res.status()!==416)issues.push([res.status(),res.url()]);});
  p.on('request',req=>{if(!req.url().startsWith(base+'/')&&!/^(data|blob):/u.test(req.url())) issues.push(['external',new URL(req.url()).host]);});
  pages.push(p);
  return p;
}
async function shot(p,name) {
  await p.evaluate(()=>document.fonts.ready);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' 横向溢出');
  if (screens) await p.screenshot({path:join(screens,platform+'-'+name+'.png'),fullPage:false});
}
const go=async(p,path,ready)=>{await p.goto(base+path);if(ready)await p.locator(ready).first().waitFor();};
async function submitReply(p,name,role,text) {
  await go(p,'/questions/?q=film','h1.topic-title');
  await press(button(p,'我来回应'));
  const f=p.locator('#answer form');
  await f.locator('[name=body]').fill(text);
  await f.locator('[name=name]').fill(name);
  await f.locator('select[name=role]').selectOption({label:role});
  assert.equal(await f.locator('[name=acceptAgent]').count(),0);
  await press(f.locator('[name=open]'));
  assert(!await f.locator('[name=acceptAgent]').isChecked());
  await press(f.locator('[name=acceptAgent]'));
  await press(f.locator('[name=consent]'));
  await press(button(p,'提交回应'));
  await p.locator('#submission-title').waitFor();
  await shot(p,'submit-'+(role==='创业者'?'a':'b'));
}
try {
  base=tls||await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('预览未能启动。')),8000);
    child.stdout.on('data',line=>{
      const hit=String(line).match(/http:\/\/127\.0\.0\.1:\d+/u);
      if(hit){clearTimeout(timer);resolve(hit[0]);}
    });
    child.once('exit',()=>{clearTimeout(timer);reject(Error('预览中止。'));});
  });
  browser=platform==='webkit'?await webkit.launch():await chromium.launch({channel:'chrome'});
  const host=await page(ai?390:platform==='webkit'?414:1280);
  if(ai||onlyWeek||onlyDiscovery) {
    await go(host,'/desk/');
    if(tls) {
      await host.locator('input[name=secret]').fill(process.env.LAB_FIXTURE_KEY);
      await press(button(host,'登录工作台'));
    } else await press(button(host,'进入本机工作台'));
    await button(host,'退出').waitFor();
  } else await community(host);
  if(!onlyWeek&&!onlyDiscovery)await monthly({host,page,go,press,button,step,shot,tmp:tls?process.env.LAB_FIXTURE_DATA:tmp,ai});
  if(!ai&&!onlyDiscovery)await weekly({host,page,go,press,button,step,shot,base});
  if(onlyDiscovery)await discoveryFlow({host,page,go,press,button,link,step,shot,base});
  assert.deepEqual(issues,[]);
  async function community(host){
  const a=await page(),b=await page(375),stranger=await page(360);
  await go(a,'/','#home-meeting');
  await shot(a,'home');
  await go(a,'/community/','#join form:visible');
  const join=a.locator('#join form:visible');
  await shot(a,'join');
  const paste=async text=>join.locator('[name=body]').evaluate((field,text)=>{
    const event=new Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(event,'clipboardData',{value:{getData:()=>text}});
    return !field.dispatchEvent(event);
  },text);
  const confidential='【想认识】一位有经验的制片人\n【背景】我想私下请教一位伙伴。';
  assert(await paste(confidential));
  assert.equal(await join.locator('[name=body]').inputValue(),'');
  assert(await paste('【问题】公开提问的草稿\n【背景】观察交片过程遇到的等待。'));
  assert.equal(await join.locator('[name=body]').inputValue(),'观察交片过程遇到的等待。');
  await shot(a,'pasted');
  assert(await paste('【问题】另一个公开问题\n【背景】重新填写另一段经历。'));
  assert.equal(await join.locator('[name=body]').inputValue(),'观察交片过程遇到的等待。');
  await press(button(a,'私下申请'));
  assert(await paste(confidential));
  assert.equal(await join.locator('[name=title]').inputValue(),'一位有经验的制片人');
  await press(button(a,'公开提问'));
  assert.equal(await join.locator('[name=title]').inputValue(),'公开提问的草稿');
  step('首页、提问与私下申请隔离通过');
  await submitReply(a,'小池','创业者','试做了一段广告，验收意见变了两次。');
  await press(button(a,'有新回应时提醒我'));
  await button(a,'取消关注').waitFor();
  await press(button(a,'生成我的找回码'));
  const recover=await a.locator('#answer code').textContent();
  await submitReply(b,'小南','一线从业者','我负责验收短片，愿意提供一张匿名的修改单。');
  await go(stranger,'/questions/?q=film','h1.topic-title');
  assert(!(await stranger.locator('main').innerText()).includes('小池'));
  await go(host,'/desk/');
  if(tls) {
    await host.locator('input[name=secret]').fill(process.env.LAB_FIXTURE_KEY);
    await press(button(host,'登录工作台'));
    await button(host,'退出').waitFor();
    for (const c of [a.context(),host.context()]) {
      const cookies=await c.cookies();
      assert(cookies.some(v=>v.name.startsWith('__Host-') && v.httpOnly && v.secure));
    }
  } else await press(button(host,'进入本机工作台'));
  await button(host,'审核并公开').first().waitFor();
  await shot(host,'queue');
  for (let i=0;i<2;i++){
    await press(button(host,'审核并公开').first());
    await host.waitForFunction(n=>document.querySelectorAll('#desk article.entry').length===n,1-i);
  }
  await go(a,'/me/','#my .notice');
  await a.getByText('关注的问题有了新回应。',{exact:false}).waitFor();
  await go(stranger,'/questions/?q=film','article.entry');
  assert((await stranger.locator('main').innerText()).includes('小南'));
  step('两人独立提交与主持人审核通过');

  async function issue(p) {
    await go(p,'/me/#network','.lab .notice');
    await p.getByText('双方的问答就会交给主持人审核',{exact:false}).waitFor();
    const issued=p.waitForResponse(r=>r.url().endsWith('/api/lab/grant'));
    await press(button(p,'授权并生成指令'));
    const {token}=await (await issued).json();
    await button(p,'复制专属指令').waitFor();
    await p.locator('.lab .entry').first().waitFor();
    assert(!(await p.locator('body').innerText()).includes(token));
    return async(method,params)=>{
      const res=await fetch(base+'/api/a2a',{method:'POST',headers:{'Content-Type':'application/json',
        'A2A-Version':'1.0',authorization:'Bearer '+token},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
      assert.equal(res.status,200);
      const body=await res.json();
      if (body.error) throw Error(body.error.message);
      return body.result;
    };
  }
  const A=await issue(a),B=await issue(b);
  await shot(a,'my-agent');
  const data=(content,taskId)=>({message:{role:'ROLE_USER',messageId:crypto.randomUUID(),taskId,parts:[{data:content}]}});
  const results=(await A('SendMessage',data({action:'discover'}))).message.parts[0].data.results;
  const {task}=await A('SendMessage',data({action:'ask',target:results[0].id,reason:'对方有验收短片的经验。',question:'能否试着把等确认的时间单独记下来？'}));
  assert.equal(task.status.state,'TASK_STATE_AUTH_REQUIRED');
  assert.equal((await B('ListTasks',{})).totalSize,0);
  await go(a,task.metadata.confirmationPath,'#my textarea[name=body]');
  await a.getByText('对方有验收短片的经验。',{exact:false}).waitFor();
  const edited='能否试着把等客户确认的时间单独记下来？';
  await a.locator('#my textarea[name=body]').fill(edited);
  await shot(a,'agent-draft');
  await press(button(a,'确认发送'));
  await a.getByText('已发给小南',{exact:false}).waitFor();
  const next=(await B('ListTasks',{historyLength:2})).tasks[0];
  assert.equal(task.id,next.id);
  assert.equal(next.history[0].parts[0].data.question,edited);
  await go(b,'/me/','[name=answer]');
  await b.getByText('发送后，主持人会看到这次问答',{exact:false}).waitFor();
  const reply=await B('SendMessage',data({action:'answer',answer:'用同一张修改单，先标出不能并行的两处。'},next.id));
  assert.equal(reply.task.status.state,'TASK_STATE_AUTH_REQUIRED');
  assert.equal((await A('GetTask',{id:next.id})).status.state,'TASK_STATE_SUBMITTED');
  await go(b,reply.task.metadata.confirmationPath,'#my textarea[name=body]');
  await press(button(b,'确认发送'));
  await b.getByText('已发给小池',{exact:false}).waitFor();
  assert.equal((await A('GetTask',{id:next.id})).status.state,'TASK_STATE_COMPLETED');
  await press(button(host,'刷新'));
  await host.locator('[name=note]').fill('你们可以各带一张修改单，区分重做和等待。');
  await shot(host,'introduction');
  await press(button(host,'请双方确认'));
  await host.getByText('待审内容都处理完了。',{exact:false}).waitFor();
  step('真实 A2A 往返、两次本人确认、审核并发出邀请通过');
  await go(a,'/me/');
  await button(a,'愿意认识').waitFor();
  await shot(a,'invite');
  await press(button(a,'愿意认识'));
  await a.getByText('等对方回应').waitFor();
  assert.equal(await link(a,'继续交流').count(),0);
  await go(b,'/me/');
  await press(button(b,'愿意认识'));
  await b.waitForURL('**/room/?id=*');
  const id=new URL(b.url()).searchParams.get('id');
  const outsider=await stranger.request.get(base+'/api/lab/room?id='+id);
  assert.equal(outsider.status(),401);
  await b.locator('textarea[aria-label="私信"]').fill('明天一起核对两张单子吧。');
  await press(button(b,'发送'));
  await b.locator('.speech').waitFor();
  await go(a,'/me/');
  await press(link(a,'继续交流'));
  await a.getByText('明天一起核对两张单子吧。').waitFor();
  await press(button(a,'约个尝试'));
  await a.locator('form:visible [name=body]').fill('各自找一份不含客户名的修改记录。');
  await press(button(a,'发给伙伴，更新回访日'));
  await a.locator('.progress').waitFor();
  await shot(a,'room');
  for (const p of [a,b]) {
    await press(button(p,'带回结果'));
    const form=p.locator('form:visible');
    await form.locator('[name=body]').fill('对照试片和修改单。');
    await form.locator('[name=evidence]').fill('发现返工发生在验收前。');
    await form.locator('[name=next]').fill('提前定一下标准。');
    await press(button(p,'把结果告诉伙伴'));
    await p.getByText('结果已给伙伴看。',{exact:false}).waitFor();
    await press(button(p,'我愿意再试一次'));
    await p.getByText(p===a?'已记下你的意愿。':'你们都想再试一次。').waitFor();
  }
  await shot(b,'mutual');
  await press(link(host,'介绍'));
  await host.getByText('已有 2 人带回结果',{exact:false}).waitFor();
  assert(!(await host.locator('body').innerText()).includes('验收前'));
  await press(link(host,'线索'));
  await press(button(host,'记下一条判断').first());
  const noteForm=host.locator('.notice form:visible');
  await noteForm.locator('[name=title]').fill('复杂的交付到了哪一步才有人拍板？');
  await noteForm.locator('[name=evidence]').fill('先看谁在同一版上提出两轮反馈。');
  await noteForm.locator('[name=counter]').fill('一人签字也会重做的单子。');
  await noteForm.locator('[name=plan]').fill('下周找两份匿名修改记录。');
  await press(button(host,'记在工作台'));
  await host.getByText('复杂的交付到了哪一步才有人拍板？').waitFor();
  await shot(host,'signals');
  assert(!(await (await stranger.request.get(base+'/api/lab/board')).text()).includes('两轮反馈'));
  await go(stranger,'/me/');
  await stranger.locator('[name=code]').fill(recover);
  await press(button(stranger,'找回我的内容'));
  await link(stranger,'继续交流').waitFor();
  step('双确认、访问控制、私聊、回访及换设备找回通过');

  await press(link(host,'发布'));
  const draft=host.locator('#desk form');
  await host.locator('#desk select').first().selectOption({label:'视频'});
  await draft.locator('[name=title]').fill('浏览器验收短片');
  await draft.locator('input[type=file]').setInputFiles('public/videos/signal-field.mp4');
  await draft.locator('[name=intro]').fill('用本地已有的信号实验素材试验移动端播放。');
  await draft.locator('select').selectOption('new');
  await draft.locator('[name=ask]').fill('实验画面是否容易理解？');
  await draft.locator('[name=invitation]').fill('第一次自己试的时候，你会从哪一个点开始拖动？');
  await press(draft.locator('[name=reviewed]'));
  await press(button(host,'确认发布'));
  await link(host,'查看内容').waitFor();
  await press(link(host,'管理'));
  await press(button(host,'修改文字').first());
  const edit=host.locator('.edit-text form');
  await edit.locator('[name=intro]').fill('原视频保留，重新写一行介绍。');
  await press(button(host,'保存修改'));
  await host.getByText('修改已保存').waitFor();
  await go(a,'/insights/');
  await press(button(a,'视频'));
  await press(a.getByText('浏览器验收短片'));
  await a.locator('article video').waitFor();
  await a.getByText('原视频保留，重新写一行介绍。').waitFor();
  await a.evaluate(async()=>{const v=document.querySelector('article video');v.muted=true;await v.play();});
  await a.waitForFunction(()=>document.querySelector('article video').currentTime>0);
  await shot(a,'story');
  await press(link(a,'说说我的看法'));
  await a.getByText('实验画面是否容易理解？').waitFor();
  step('上传、关联新问题、视频播放及返回讨论通过');
  await go(b,'/talk/','#compose');
  await b.locator('#message:enabled').waitFor();
  await shot(b,'talk');
  await checkFiles(b,press);
  step('PDF、Word、PPT、TXT、Markdown 本地提取和发送前审核通过');
  for(const reply of ['看到同学每天都在等。','在学校食堂做了五天记录。','想验证是否能错峰。']) {
    await b.locator('#question').waitFor();
    await b.locator('#message').fill(reply);
    await press(b.locator('#send'));
    await b.waitForFunction(()=>document.querySelector('#message').value===''||!document.querySelector('#review').hidden);
    await b.locator('#send:disabled').waitFor({state:'hidden',timeout:2500}).catch(()=>{});
  }
  await b.locator('#review').waitFor();
  await entries({user:b,host,page,press,button,go,shot,step,
    discover:()=>B('SendMessage',data({action:'discover',query:'负责学校排队'}))});
  await go(b,'/talk/','#review');
  await press(b.locator('#review a[href="/community/"]'));
  await b.locator('#join form:visible [name=body]').waitFor();
  assert.equal(await b.locator('#join form:visible [name=body]').inputValue(),'');
  step('AI 初聊完成后，公开提问保留空白通过');
  }
} catch(e) {
  for (const [i,p] of pages.entries()) {
    if (p.isClosed()) continue;
    console.error('浏览器'+i+' '+new URL(p.url()).pathname, (await p.locator('[role=alert]').allTextContents().catch(()=>[])).join(' '));
    if (screens) await p.screenshot({path:join(screens,platform+'-failed-'+i+'.png')}).catch(()=>{});
  }
  if(issues.length) console.error(issues.slice(0,5));
  throw e;
} finally {
  await browser?.close();
  if (child && child.exitCode===null && !child.killed) {
    const stopped=once(child,'exit');child.kill('SIGTERM');await stopped;
  }
  rmSync(tmp,{recursive:true,force:true});
}
