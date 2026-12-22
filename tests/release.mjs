// Verify only the contents of a delivered archive. No external HTTP or real user data.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';

import { brandName } from '../src/utils/brand.mjs';

const file=readFileSync('release/current.txt','utf8').trim();
assert.match(file,/^jinqiu-lab-[a-f\d]{12}\.tar\.gz$/u);
const archive=resolve('release',file);
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),readFileSync(archive+'.sha256','utf8').split(' ')[0]);
const listing=execFileSync('tar',['-tzf',archive],{encoding:'utf8'}).trim().split('\n');
assert(!listing.some(path=>path.includes('/experiments/type-scale/')),'归档的字号标尺不进入部署包');
assert(listing.length>50 && listing.every(n=>n==='jinqiu-lab/deploy/site.env.example'||n.startsWith('jinqiu-lab/') && !n.includes('..') &&
  !/(?:\.(?:env|pem|sqlite|test\.mjs|gguf)\b|administrator\.hash|joey-talk-|supper\.webp|\.DS_Store)/iu.test(n)));
const tmp=mkdtempSync(join(tmpdir(),'jq-package-'));
const cwd=join(tmp,'jinqiu-lab'), backup=join(tmp,'backup'), restored=join(tmp,'restored');
const host='founders.example.org', origin='https://'+host;
const env={PATH:process.env.PATH,HOME:tmp,PUBLIC_SITE_URL:origin,JOEY_DATA_DIR:join(tmp,'data'),JOEY_TRUST_PROXY:'1',
  NODE_NO_WARNINGS:'1',NODE_ENV:'production'};
const run=(...args)=>execFileSync(process.execPath,args,{cwd,env,encoding:'utf8',stdio:'pipe'});
const failure=(...args)=>assert.notEqual(spawnSync(process.execPath,args,{cwd,env,timeout:4500,stdio:'pipe'}).status,0);
function adminKey() {
  const secret=run('server/admin-key.mjs').trim().split('\n').at(-1);
  assert(secret?.startsWith('jq_host_'));
  return secret;
}
let child,port;
async function start() {
  child=spawn(process.execPath,['server/index.mjs','--site','--port','0'],{cwd,env,stdio:['ignore','pipe','inherit']});
  port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('站点启动超时。')),7000);
    child.stdout.on('data',buf=>{
      const match=String(buf).match(/127\.0\.0\.1:(\d+)\//u);
      if(match) {clearTimeout(timer);resolve(Number(match[1]));}
    });
    child.once('exit',()=>{clearTimeout(timer);reject(Error('站点提前中止。'));});
  });
}
async function stop() {
  if(child && child.exitCode==null && child.signalCode==null) {
    const done=once(child,'exit');child.kill('SIGTERM');await done;
  }
  child=null;
}
function send(path,data,headers={},method) {
  const body=data===undefined?null:Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data));
  return new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port,path,method:method||(body?'POST':'GET'),headers:{Host:host,
      ...(body?{'x-jq-action':1,'content-type':'application/json','content-length':body.length,origin}:{}),...headers},
      agent:false,timeout:6000},res=>{
        const parts=[];
        res.on('data',b=>parts.push(b));
        res.on('error',reject);
        res.on('end',()=>{const bytes=Buffer.concat(parts);resolve({headers:res.headers,bytes,text:bytes.toString(),status:res.statusCode});});
      });
    req.on('error',reject);req.on('timeout',()=>req.destroy(Error('请求超时')));req.end(body);
  });
}
function client() {
  let cookie='';
  return async (path,data,status=200,headers={})=>{
    const res=await send(path.startsWith('/')?path:'/api/lab/'+path,data,{cookie,...headers});
    assert.equal(res.status,status,path+' HTTP '+res.status);
    if (res.headers['set-cookie']) {
      const value=res.headers['set-cookie'][0];
      assert(value.startsWith('__Host-') && value.includes('HttpOnly') && value.includes('Secure'));
      cookie=value.split(';')[0];
    }
    return JSON.parse(res.text);
  };
}
try {
  execFileSync('tar',['-xzf',archive,'-C',tmp]);
  for (const name of ['site.env.example','jinqiu-lab-backup.timer','jinqiu-lab-backup.service'])
    assert.deepEqual(readFileSync(join(cwd,'deploy',name)),readFileSync(join('deploy',name)));
  failure('server/index.mjs','--site','--port','0');
  const secret=adminKey();
  failure('server/admin-key.mjs');
  await start();
  const home=await send('/');
  assert.equal(home.status,200);
  assert(home.text.includes('property="og:site_name" content="'+brandName+'"'));
  assert(home.text.includes('property="og:image" content="'+origin+'/posters/encounter.webp"'));
  assert(!home.text.includes('id="cover-room"')&&!home.text.includes('对比收藏')&&!home.text.includes('data-options='));
  assert(home.text.includes('href="/meet/"') && home.text.includes('href="/network/"'));
  assert.match(home.text, /<h1[^>]*id="intro-title"[^>]*><span[^>]*>各自入迷<\/span>\s*<span[^>]*>彼此好奇<\/span>/u);
  assert(home.text.includes('property="og:description" content="各自入迷，彼此好奇。'));
  assert(!home.text.includes('有趣的人'));
  for (const asset of ['/favicon.svg','/apple-touch-icon.png','/posters/encounter.webp','/posters/encounter-mobile.webp','/posters/cryostat-thread.webp']) {
    const r=await send(asset);
    assert(r.status===200 && r.headers['content-type']?.startsWith('image/'),asset);
  }
  assert(home.headers['content-security-policy']?.includes('sha256-'));
  assert(home.text.includes('rel="canonical" href="'+origin+'/"'));
  assert.equal((await send('/',undefined,{host:'wrong.example.org'})).status,421);
  assert.equal((await send('/api/lab/post',{}, {origin:'https://wrong.example.org'})).status,403);
  for (const path of ['/unknown','/server/index.mjs','/site.env.example','/lab.sqlite','/administrator.hash']) {
    const r=await send(path);assert.equal(r.status,404);assert(!r.text.includes('community.invalid'));
  }
  for(const path of ['/','/discover/','/questions/?q=film','/meet/','/network/','/desk/','/rules/','/profile.json','/sitemap-index.xml','/sitemap-0.xml','/rss.xml','/agent.md','/network.md','/robots.txt','/reading.json','/llms.txt','/skills/jinqiu-lab-reader/SKILL.md']) {
    const r=await send(path);assert.equal(r.status,200,path);assert(!r.text.includes('community.invalid'));
    if(path==='/questions/?q=film')assert(r.text.includes('og:url" content="'+origin+'/questions/?q=film"'));
  }
  const hostUser=client(),guest=client(),member=client();
  const agentCard=await guest('/.well-known/agent-card.json');
  assert.equal(agentCard.name,brandName);
  assert.equal(agentCard.supportedInterfaces[0].url,origin+'/api/a2a');
  assert.equal((await guest('/profile.json')).name,brandName);
  const skill=await send('/skills/jinqiu-lab-reader/SKILL.md');
  assert.match(skill.headers['content-type'],/^text\/markdown/u);
  assert(skill.text.startsWith('---\nname: jinqiu-lab-reader')&&skill.text.includes(origin));
  assert((await send('/llms.txt')).text.includes(origin+'/api/lab/briefing'));
  assert((await send('/robots.txt')).text.includes('Allow: /api/lab/briefing'));
  const publicReading=await guest('briefing');
  const outside={origin:'https://reader.example.org','sec-fetch-site':'cross-site'};
  const brief=await send('/api/lab/briefing?topic=film',undefined,outside);
  assert.equal(brief.status,200);
  assert.equal(brief.headers['access-control-allow-origin'],'*');
  assert.equal(brief.headers['access-control-allow-credentials'],undefined);
  assert.equal(brief.headers['set-cookie'],undefined);
  for(const path of ['/api/lab/me','/api/lab/connection','/api/lab/board','/api/lab/admin/desk','/api/lab/briefing/../me'])
    assert.equal((await send(path,undefined,outside)).status,403);
  for(const extra of [{cookie:'jq_member=synthetic'},{authorization:'Bearer unused'}])
    assert.equal((await send('/api/lab/briefing',undefined,{...outside,...extra})).status,403);
  assert(publicReading.items.some(i=>i.kind==='行业研究'&&i.topic==='shift'));
  const editorial=JSON.parse((await send('/reading.json')).text);
  for(const item of publicReading.items.filter(i=>i.key.startsWith('a-'))) {
    const source=editorial.find(i=>i.path+'?via=agent'===item.path);
    assert(source && source.quote===item.quote && source.stamp===item.stamp);
    if (!item.quote) continue;
    const article=await send(item.path);
    assert.equal(article.status,200);
    assert(article.text.includes(item.quote.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')));
  }
  assert.equal(publicReading.items.filter(i=>i.kind==='开放问题').length,6);
  assert(!publicReading.items.some(i=>i.name||i.owner||i.granted));
  assert(agentCard.skills.some(s=>s.id==='read'));
  for(const path of ['/agent.md','/network.md']) assert((await send(path)).text.startsWith('# '+brandName+' ·'));
  assert((await guest('board')).questions.every(q=>q.name===brandName&&q.editorial));
  assert.equal((await guest('/api/talk/status')).bookingOpen,false);
  assert.equal((await guest('admin')).local,false);
  await guest('admin/desk',undefined,401);
  await guest('admin/login',{},401);
  await hostUser('admin/login',{secret});
  assert.equal((await guest('board')).questions.length,6);
  console.log('通过 · 独立启动、域名、公开资源、登录和未授权访问');
  const payload={name:'试用者',role:'找方向',body:'仅在批准后分享改片时间样本。',title:'试用问题 “重做” & <验收>？',consent:true,open:true};
  const q=await member('post',payload);
  const priv=await member('post',{...payload,private:true,title:'不公开的申请编号 PRIVATE',body:'只想和一位制片人交流。'});
  await hostUser('admin/review',{id:priv.id,action:'approve'});
  for (const id of [priv.id,q.id]) {
    const r=await send('/questions/?q='+id);
    assert.equal(r.status,404);assert(!r.text.includes('改片时间样本'));assert(!r.text.includes('PRIVATE'));
  }
  await hostUser('admin/review',{id:q.id,action:'approve'});
  const live=await send('/questions/?q='+q.id);
  assert.equal(live.status,200);assert(live.text.includes('&amp; &lt;验收&gt;'));assert(!live.text.includes('<验收>'));
  const venue='演示地址三楼一号';
  const event=await hostUser('admin/meet',{action:'publish',title:'本次验收谁来确认？',intro:'拿来两份没有个人信息的改片单。',city:'测试城',
    venue,minutes:60,capacity:4,question:q.id,time:new Date(Date.now()+3*86400000).toISOString().slice(0,16),consent:true});
  const signup=await member('meet',{action:'apply',id:event.id,revision:1,body:'只有我带的样本含有两列三个时间点。',consent:true});
  await hostUser('admin/meet',{action:'review',decision:'confirmed',id:event.id,revision:1,version:1,signup:signup.id});
  assert.equal((await member('meet')).venue,venue);
  assert(!(await guest('meet')).venue);
  const preview=await send('/meet/?id='+event.id+'&via=wechat');
  assert.equal(preview.status,200);assert(preview.text.includes('本次验收谁来确认？'));
  assert(!preview.text.includes(venue)&&!preview.text.includes('两列三个时间点'));
  assert.equal((await send('/meet/?id=gone')).status,404);
  const grant=await member('grant',{post:q.id,consent:true});
  const auth={authorization:'Bearer '+grant.token,'a2a-version':'1.0'};
  const rpc={id:1,jsonrpc:'2.0',method:'ListTasks',params:{}};
  await guest('/api/a2a',rpc,200,auth);
  const {code}=await member('code',{});
  await member('/api/talk/introduce',{name:'试用者',email:'test@example.invalid',letter:'这是恢复用的测试来信。',consent:true});
  const bytes=readFileSync(join(cwd,'dist/videos/signal-field.mp4'));
  const {film}=await hostUser('admin/upload',bytes,200,{'content-type':'video/mp4'});
  const s=await hostUser('admin/publish',{kind:'视频',title:'一段测试视频',intro:'测试分享链接与 RSS。',body:'出现了新的反例。',film,question:q.id});
  const meta=await send('/stories/?id='+s.id);
  assert(meta.text.includes('<title>一段测试视频 · ') && meta.text.includes('出现了新的反例'));
  const rss=await send('/rss.xml'),map=await send('/sitemap-0.xml');
  assert(rss.text.includes('/stories/?id='+s.id));
  assert(map.text.includes(q.id)&&map.text.includes(s.id)&&!map.text.includes(priv.id));
  const media=async()=>{
    const r=await send('/api/lab/media/'+film,undefined,{range:'bytes=47-91'});
    assert.equal(r.status,206);assert.deepEqual(r.bytes,bytes.subarray(47,92));
  };
  await media();
  console.log('通过 · 公开与私下内容隔离、链接摘要、RSS、站点地图、MP4 分段播放');
  run('server/snapshot.mjs','backup',backup);
  assert(!existsSync(join(backup,'administrator.hash')));
  run('server/snapshot.mjs','verify',backup);
  failure('server/snapshot.mjs','backup',backup);
  failure('server/snapshot.mjs','restore',backup,env.JOEY_DATA_DIR);
  // Exercise the optional timer's one-shot command locally. Never install a timer.
  const daily=mkdtempSync(join(tmp,'backups-'));
  const schedule=()=>run('server/snapshot.mjs','scheduled',daily);
  failure('server/snapshot.mjs','scheduled',env.JOEY_DATA_DIR);
  const receipt=schedule();
  const [first]=readdirSync(daily);
  assert.match(first,/^jinqiu-\d{8}T\d{9}Z-[a-f0-9-]{36}$/u);
  assert(receipt.includes('备份和恢复核验通过')&&receipt.trim().endsWith(first));
  const successful=join(daily,first);
  const manifest=readFileSync(join(successful,'manifest.json'));
  schedule();
  assert.equal(readdirSync(daily).length,2);
  for(const name of readdirSync(daily)) run('server/snapshot.mjs','verify',join(daily,name));
  assert.deepEqual(readFileSync(join(successful,'manifest.json')),manifest);
  assert(!existsSync(join(successful,'administrator.hash')));
  run('server/snapshot.mjs','restore',successful,restored);
  console.log('通过 · 定时备份命令连续运行、独立试恢复、保留上次备份');
  await guest('/api/a2a',rpc,200,auth);
  await stop();
  env.JOEY_DATA_DIR=restored;
  const newSecret=adminKey();
  assert(newSecret!==secret);
  await start();
  await hostUser('admin/desk',undefined,401);
  await hostUser('admin/login',{secret},401);
  await hostUser('admin/login',{secret:newSecret});
  assert.equal((await hostUser('admin/letters')).entries.length,1);
  assert.equal((await guest('board')).questions.length,7);
  assert.equal((await member('me')).member,true);
  const recovered=client();
  await recovered('recover',{code});
  assert.equal((await recovered('me')).posts.length,2);
  assert.equal((await recovered('meet')).venue,venue);
  assert.equal((await hostUser('admin/desk')).monthly.dates[0].confirmed,1);
  assert(!(await guest('meet')).venue);
  console.log('通过 · 活动分享、私密地址隔离与报名恢复');
  await guest('/api/a2a',rpc,401,auth);
  await media();
  await hostUser('admin/unpublish',{id:s.id});
  assert(!(await send('/rss.xml')).text.includes(s.id));
  assert.equal((await send('/stories/?id='+s.id)).status,404);
  await hostUser('admin/review',{id:'film',action:'remove'});
  assert(!(await send('/network/')).text.includes('href="/questions/?q=film"'));
  await member('withdraw',{id:q.id});
  assert.equal((await send('/questions/?q='+q.id)).status,404);
  writeFileSync(join(backup,'media',film+'.mp4'),'broken test fixture');
  failure('server/snapshot.mjs','verify',backup);
  console.log('通过 · 在线备份、独立恢复、找回身份、旧授权作废、撤回同步与损坏检测');
} finally {
  await stop();
  rmSync(tmp,{recursive:true,force:true});
}
