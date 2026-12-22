import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app.mjs';
import { excerpt, questions } from './community/screening.mjs';
import { DAY, digest, key } from './community/common.mjs';
import { relatedDiscussion, splitIntro } from '../src/utils/discovery.mjs';

async function fixture(t,{https=false,config={},injections={}}={}) {
  const dir=mkdtempSync(join(tmpdir(),'jq-http-test-'));
  const secret=key();
  const env={...config,JOEY_DATA_DIR:dir,JOEY_INBOX:join(dir,'private'),JOEY_ADMIN_HASH:digest(secret)};
  if (https) Object.assign(env,{PUBLIC_SITE_URL:'https://127.0.0.1',SMTP_FROM:'no-reply@example.invalid'});
  const sent=[];
  let time=Date.now(),app;
  const opts={...injections,now:()=>time,transport:https?{sendMail:async message=>sent.push(message)}:undefined};
  const server=createServer((req,res)=>app.handle(req,res,()=>res.writeHead(404).end()));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  if (https) env.PUBLIC_SITE_URL=base.replace('http:','https:');
  app=createApp(env,opts);
  t.after(async()=>{server.close();await once(server,'close');app.close();rmSync(dir,{recursive:true,force:true});});
  function client() {
    let cookie='';
    async function request(route,data,expected=200,custom={}) {
      const headers={'x-jq-action':'1','content-type':'application/json',cookie,...custom};
      const response=await fetch(base+(route.startsWith('/')?route:'/api/lab/'+route),{
        method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data),
      });
      const body=await response.json();
      assert.equal(response.status,expected,route+' '+(body.error || response.status));
      if (response.headers.has('set-cookie')) {
        const value=response.headers.get('set-cookie');
        assert.match(value,/HttpOnly; SameSite=/u);
        if (https) assert.match(value,/__Host-.*Secure/u);
        cookie=value.split(';')[0];
      }
      return body;
    }
    request.cookie=()=>cookie;
    return request;
  }
  const host=client();
  await host('admin/login',{secret});
  async function joinUser(name,role='创业者',isPrivate=false) {
    const user=client();
    const {id}=await user('post',{name,role,title:'我想认识做广告交付的人',body:'我用两次客户验收的记录来试试看。'+name,
      tag:'愿意一起试',parent:'film',consent:true,private:isPrivate,open:true,acceptAgent:!isPrivate});
    await host('admin/review',{id,action:'approve'});
    return {user,id};
  }
  return {app,client,host,joinUser,base,sent,login:()=>host('admin/login',{secret}),now:()=>time,advance:ms=>{time+=ms;app.maintenance();},restart:()=>{app.close();app=createApp(env,opts);}};
}

test('同一网络的浏览不占提交额度，仍限制每分钟的总量和写入量，超限可见重试时间',async t=>{
  const {client,host,advance,base}=await fixture(t);
  const reader=client();
  advance(61_000);
  for(let i=0;i<260;i++)await reader('status');
  const {id}=await reader('post',{name:'报名者',role:'找方向',title:'一份工作值得花几个月吗？',body:'试过当面访谈三个使用者。',consent:true});
  await host('admin/review',{id,action:'approve'});
  for(let i=262;i<480;i++)await reader('status');
  const response=await fetch(base+'/api/lab/status');
  assert.equal(response.status,429);
  assert.equal(response.headers.get('retry-after'),'60');
  await response.json();
  advance(60_000);
  for(let i=0;i<240;i++)await reader('seen',{id:0});
  await reader('seen',{id:0},429);
  assert((await reader('status')).member);
  advance(60_000);
  await reader('seen',{id:0});
});

const msg=(data,taskId,messageId=randomUUID())=>({message:{role:'ROLE_USER',messageId,taskId,parts:[{data}]}});
const makeRpc=(user,token)=>(method,params,expected=200,version='1.0')=>user('/api/a2a',
  {id:1,jsonrpc:'2.0',method,params},expected,{authorization:'Bearer '+token,'a2a-version':version,cookie:''});
async function grant(user,post) {
  return (await user('grant',{post,consent:true})).token;
}
async function confirmDraft(user,taskId,edit) {
  const draft=(await user('me')).drafts.find(d=>(d.replyTo||d.id)===taskId);
  assert(draft);
  const sent=await user('agent-draft',{id:draft.id,action:'send',confirm:true,body:edit??draft.body});
  assert.equal(sent.id,taskId);
}

test('两位独立的 Agent 发现、请求、回应、轮询。第三者、私下申请和过期令牌保持隔离',async t=>{
  const {host,joinUser,base,advance}=await fixture(t);
  const a=await joinUser('制片甲');
  const b=await joinUser('创作乙','一线从业者');
  const x=await joinUser('同行丙','投资人');
  const hidden=await joinUser('保密朋友','研究者',true);
  const card=await x.user('/.well-known/agent-card.json');
  assert.equal(card.supportedInterfaces[0].url,base+'/api/a2a');
  await hidden.user('grant',{post:hidden.id,consent:true},409);
  await a.user('grant',{post:b.id,consent:true},404);
  const token=await grant(a.user,a.id);
  const A=makeRpc(a.user,token),B=makeRpc(b.user,await grant(b.user,b.id)),X=makeRpc(x.user,await grant(x.user,x.id));
  assert.equal((await A('ListTasks',{},200,'0.3')).error.code,-32009);
  const discovery=(await A('SendMessage',msg({action:'discover'}))).result.message.parts[0].data;
  assert.equal(discovery.results.length,2);
  assert(!JSON.stringify(discovery).includes('保密'));
  assert.ok(discovery.results.some(p=>p.id===b.id));
  const ask=msg({action:'ask',target:b.id,reason:'对方也有两次验收的记录。',question:'可以按修改单区分等待和返工的时间吗？'});
  const before=await b.user('me');
  const outgoing=(await A('SendMessage',ask)).result.task;
  assert.equal((await A('SendMessage',ask)).result.task.id,outgoing.id);
  assert.equal(outgoing.status.state,'TASK_STATE_AUTH_REQUIRED');
  assert.equal(outgoing.metadata.confirmationPath,'/me/#inbox');
  assert.equal((await A('ListTasks',{status:'TASK_STATE_AUTH_REQUIRED'})).result.totalSize,1);
  assert.equal((await B('GetTask',{id:outgoing.id})).error.code,-32001);
  assert.equal((await B('ListTasks',{})).result.totalSize,0);
  assert.deepEqual((await b.user('me')).events,before.events);
  assert.equal((await b.user('me')).tasks.length,0);
  assert.equal((await b.user('me')).drafts.length,0);
  assert.equal((await host('admin/desk')).requests.length,0);
  const draft=(await a.user('me')).drafts[0];
  assert.equal(draft.reason,ask.message.parts[0].data.reason);
  const action={id:draft.id,action:'send',body:draft.body,confirm:true};
  await b.user('agent-draft',action,404);
  await a.user('agent-draft',action,403,{authorization:'Bearer '+token});
  await a.user('agent-draft',{...action,confirm:false},403);
  await a.user('agent-draft',{...action,body:'https://example.invalid'},400);
  await confirmDraft(a.user,outgoing.id);
  await a.user('agent-draft',action,409);
  assert.equal((await a.user('me')).drafts.length,0);
  assert.equal((await A('SendMessage',ask)).result.task.status.state,'TASK_STATE_SUBMITTED');
  assert.equal((await b.user('me')).events.length,before.events.length+1);
  const incoming=(await B('ListTasks',{historyLength:2})).result.tasks[0];
  assert.equal(incoming.status.state,'TASK_STATE_INPUT_REQUIRED');
  assert.equal(incoming.history[0].parts[0].data.question,ask.message.parts[0].data.question);
  assert.equal((await X('GetTask',{id:incoming.id})).error.code,-32001);
  assert.equal((await X('ListTasks',{})).result.totalSize,0);
  assert((await A('SendMessage',msg({action:'answer',answer:'假装对方回答'},incoming.id))).error);
  const answer=msg({action:'answer',answer:'可以，分别记录发出、收到和改完的时间。'},incoming.id);
  const unseen=await A('GetTask',{id:incoming.id});
  const beforeAnswer=await a.user('me');
  advance(5);
  const result=(await B('SendMessage',answer)).result.task;
  assert.equal(result.status.state,'TASK_STATE_AUTH_REQUIRED');
  assert.deepEqual(await A('GetTask',{id:result.id}),unseen);
  assert.deepEqual((await a.user('me')).events,beforeAnswer.events);
  assert.equal((await host('admin/desk')).requests.length,0);
  const edited='可以，先记录三次确认的时间，再一起复盘。';
  await confirmDraft(b.user,result.id,edited);
  assert.equal((await B('SendMessage',answer)).result.task.status.state,'TASK_STATE_COMPLETED');
  const received=(await A('GetTask',{id:result.id})).result;
  assert.equal(received.artifacts[0].parts[0].data.answer,edited);
  assert.equal((await A('ListTasks',{})).result.tasks[0].artifacts,undefined);
  assert.equal((await host('admin/desk')).requests.length,1);
  await a.user('post',{},403,{authorization:'Bearer '+token});
  await a.user('revoke',{post:a.id});
  await A('ListTasks',{},401);
  const wait=(await X('SendMessage',msg({action:'ask',target:b.id,question:'是否有一条未通过的修改意见？'}))).result.task;
  assert.equal((await X('CancelTask',{id:wait.id})).result.status.state,'TASK_STATE_CANCELED');
  advance(DAY);
  await B('ListTasks',{},401);
});

test('个人 Agent 的草稿在取消、换授权、过期、撤回许可后失效，不占用对方额度',async t=>{
  const {joinUser,advance,restart}=await fixture(t);
  const a=await joinUser('制片人'),b=await joinUser('剪辑师'),x=await joinUser('编剧');
  const issue=async p=>makeRpc(p.user,await grant(p.user,p.id));
  const ask=async A=>(await A('SendMessage',msg({action:'ask',target:b.id,question:'返工时会留下记录吗？'}))).result.task;
  const attempt=async draft=>a.user('agent-draft',{id:draft.id,action:'send',body:'可以聊聊修改单吗？',confirm:true},404);
  const first=await issue(a);
  const dropped=await ask(first);
  await a.user('agent-draft',{id:dropped.id,action:'discard'});
  assert.equal((await first('GetTask',{id:dropped.id})).result.status.state,'TASK_STATE_CANCELED');
  assert((await first('SendMessage',msg({action:'ask',target:x.id,question:'还能讨论别的问题吗？'}))).error);
  const revoked=await ask(await issue(a));
  await a.user('revoke',{post:a.id});
  await attempt(revoked);
  const replaced=await ask(await issue(a));
  const expired=await ask(await issue(a));
  await attempt(replaced);
  restart();
  assert.equal((await a.user('me')).drafts[0].id,expired.id);
  advance(DAY);
  await attempt(expired);
  const previous=await issue(a);
  const lost=await ask(previous);
  await b.user('open',{id:b.id,open:true,acceptAgent:false});
  await b.user('open',{id:b.id,open:true,acceptAgent:true});
  await attempt(lost);
  assert((await previous('SendMessage',msg({action:'ask',target:x.id,question:'可以换人继续提问吗？'}))).error);
  assert.equal((await b.user('me')).tasks.length,0);
  assert.equal((await a.user('me')).drafts.length,0);
  const A=await issue(a),B=await issue(b);
  const final=await ask(A);
  await confirmDraft(a.user,final.id,'请问返工时会留下哪些记录？');
  const answer=msg({action:'answer',answer:'我们会留下一张修改单。'},final.id);
  assert.equal((await B('SendMessage',answer)).result.task.status.state,'TASK_STATE_AUTH_REQUIRED');
  const reply=(await b.user('me')).drafts[0];
  assert.equal(reply.question,'请问返工时会留下哪些记录？');
  await b.user('agent-draft',{id:reply.id,action:'discard'});
  assert.equal((await A('GetTask',{id:final.id})).result.status.state,'TASK_STATE_SUBMITTED');
  await b.user('answer',{post:b.id,id:final.id,answer:'每次都用一张新表记下来。'});
  assert.equal((await A('GetTask',{id:final.id})).result.artifacts[0].parts[0].data.answer,'每次都用一张新表记下来。');
});

test('A2A JS SDK 自动发现本站，两个授权客户端完成发现、提问、回答、查询和取消',async t=>{
  const { ClientFactory }=await import('@a2a-js/sdk/client');
  const {joinUser,base}=await fixture(t);
  const { SendMessageRequest,TaskState,ListTasksRequest }=await import('@a2a-js/sdk');
  const packet=(...args)=>SendMessageRequest.fromJSON(msg(...args));
  const factory=new ClientFactory();
  const a=await joinUser('小谢');
  const b=await joinUser('小周','研究者');
  const extra=await joinUser('小雷');
  const clientA=await factory.createFromUrl(base),clientB=await factory.createFromUrl(base);
  const options=async p=>({serviceParameters:{Authorization:'Bearer '+await grant(p.user,p.id),'A2A-Version':'1.0'}});
  const A=await options(a),B=await options(b);
  const result=await clientA.sendMessage(packet({action:'discover'}),A);
  assert.ok(result.parts[0].content.value.results.some(r=>r.id===b.id));
  const first=await clientA.sendMessage(packet({action:'ask',target:b.id,question:'能先把两次返工的原因拆开吗？'}),A);
  assert.equal(first.status.state,TaskState.TASK_STATE_AUTH_REQUIRED);
  await confirmDraft(a.user,first.id);
  const incoming=(await clientB.listTasks(ListTasksRequest.fromJSON({historyLength:1}),B)).tasks[0];
  assert.equal(first.id,incoming.id);
  assert.equal(incoming.history[0].parts[0].content.value.question,'能先把两次返工的原因拆开吗？');
  await clientB.sendMessage(packet({action:'answer',answer:'逐条看是哪位同事在什么时间提的。'},first.id),B);
  await confirmDraft(b.user,first.id);
  const complete=await clientA.getTask({id:first.id},A);
  assert.equal(complete.artifacts[0].parts[0].content.value.answer,'逐条看是哪位同事在什么时间提的。');
  const fresh=await options(a);
  const second=await clientA.sendMessage(packet({action:'ask',target:extra.id,question:'需要更多的样本吗？'}),fresh);
  await confirmDraft(a.user,second.id);
  const ended=await clientA.cancelTask({id:second.id},fresh);
  assert.equal(ended.status.state,TaskState.TASK_STATE_CANCELED);
});

test('服务重启保留身份和审核状态。找回码轮换使其他设备退出，公开删除级联，公开资料不包含个人身份编号',async t=>{
  const {host,client,restart,joinUser}=await fixture(t);
  const one=await joinUser('试片者');
  const code=await one.user('code',{});
  const other=client();
  await other('recover',code);
  assert.equal((await other('me')).account.name,'试片者');
  const result=await other('post',{title:'这次要拿什么交给客户？',body:'准备了两组片段，还在确认顺序。',role:'创业者',name:'试片者',consent:true,open:true});
  const publicList=await client()('board');
  assert(!JSON.stringify(publicList).includes('交给客户'));
  const pending=(await host('admin/desk')).pending;
  assert.equal(pending[0].id,result.id);
  await host('admin/review',{id:result.id,action:'approve'});
  const again=await one.user('code',{});
  assert.notEqual(again.code,code.code);
  assert.equal((await other('me')).member,false);
  await other('recover',code,401);
  await other('recover',again);
  restart();
  assert.equal((await other('me')).member,true);
  await host('admin/desk',undefined,401);
  const item=await client()('board?q='+result.id);
  assert.equal(item.question.title,'这次要拿什么交给客户？');
  assert.equal(item.question.owner,undefined);
  assert(!JSON.stringify(item).includes(pending[0].owner));
  await other('erase',{confirm:true});
  await one.user('board?q='+result.id,undefined,404);
  assert.equal((await one.user('me')).member,false);
});

async function startRoom(host,a,b) {
  const {id}=await host('admin/introduce',{a:a.id,b:b.id,note:'试着对照两张去掉名字的清单。'});
  for(const person of [a,b])await person.user('decide',{id,action:'accept'});
  return id;
}

const removedChat='相关内容已移除，私聊已结束，聊天记录已删除。';
test('两条独立介绍牵线后，暂停保留私聊，撤回才删除双方消息并分别提醒一次',async t=>{
  const {client,host,restart}=await fixture(t);
  const people=[];
  for(const name of ['小青','小蓝','小白']){
    const user=client();
    const {id}=await user('post',{name,role:'一线从业者',title:'哪一步最费时间？',
      body:name+'记下了排队等待的时间。',consent:true,discover:true,open:true});
    await host('admin/review',{id,action:'approve'});
    people.push({user,id});
  }
  const [a,b,other]=people;
  const id=await startRoom(host,b,a),room='room?id='+id;
  for(const {user} of [a,b])await user('message',{id,kind:'text',body:'私下聊的测试内容'});
  const unavailable=await other.user(room,undefined,404);
  const before=await Promise.all(people.map(p=>p.user('me')));
  await a.user('open',{id:a.id,open:false});
  assert.equal((await b.user(room)).messages.length,2);
  assert.deepEqual((await b.user('me')).events,before[1].events);
  await a.user('withdraw',{id:a.id});
  await a.user('withdraw',{id:a.id},404);
  restart();
  for(const [i,{user}] of [a,b].entries()){
    const me=await user('me');
    assert.equal(me.rooms.length,0);
    assert.equal(me.events.length,before[i].events.length+1);
    const notice=me.events[0];
    assert.equal(notice.text,removedChat);
    assert.equal(notice.topic,null);
    assert.equal(notice.meeting,null);
    assert(!JSON.stringify(me).includes('私下聊的测试内容'));
    assert.deepEqual(await user(room,undefined,404),unavailable);
  }
  assert.match(unavailable.error,/相关记录已移除/u);
  assert.deepEqual((await other.user('me')).events,before[2].events);
});

for(const erase of [false,true])test((erase?'注销提问者':'主持人撤下问题')+'时连同回应处理，跨题私聊的双方各收到一次提醒，旁观者不受打扰',async t=>{
  const {client,host,joinUser}=await fixture(t);
  const author=client(),responder=client(),observer=client();
  const profile={role:'创业者',consent:true,open:true};
  const topic=await author('post',{...profile,name:'小秋',title:'该怎么安排下一次试验？',body:'试了几次都有新的问题。'});
  await host('admin/review',{id:topic.id,action:'approve'});
  await observer('watch',{...profile,name:'路过的人',topic:topic.id,follow:true});
  const reply=await responder('post',{...profile,name:'阿南',parent:topic.id,tag:'愿意一起试',body:'我能拿出两份记录。'});
  await host('admin/review',{id:reply.id,action:'approve'});
  const elsewhere=await joinUser('小川');
  const id=await startRoom(host,{user:responder,id:reply.id},elsewhere);
  const pending=await responder('post',{...profile,name:'阿南',parent:topic.id,tag:'亲身经历',body:'这还有一份补充记录。'});
  const users=[responder,elsewhere.user,observer];
  const prior=await Promise.all(users.map(async u=>(await u('me')).events[0]?.id??0));
  if(erase)await author('erase',{confirm:true});
  else await host('admin/review',{id:topic.id,action:'remove'});
  for (const [i,user] of users.entries()){
    const me=await user('me');
    assert.deepEqual(me.events.filter(e=>e.id>prior[i]).map(e=>e.text),i<2?[removedChat]:[]);
    assert(!me.posts.some(p=>[reply.id,pending.id].includes(p.id)));
  }
  assert.equal((await elsewhere.user('me')).posts[0].id,elsewhere.id);
  await elsewhere.user('room?id='+id,undefined,404);
});

test('撤回只影响已经送达且有效的邀请，未送达的私下申请、已结束的交流、婉拒和过期邀请均不再打扰对方',async t=>{
  const {client,host,joinUser,advance,login}=await fixture(t);
  const a=await joinUser('小文');
  const invite=b=>host('admin/introduce',{a:a.id,b:b.id,note:'试着对照一下上次的时间表。'});
  const expired=await joinUser('过期邀请');
  await invite(expired);
  advance(14*DAY);await login();
  const closed=await joinUser('已结束');
  const id=await startRoom(host,a,closed);
  await a.user('decide',{id,action:'leave'});
  await closed.user('room?id='+id,undefined,403);
  assert.equal((await closed.user('me')).events[0].text,'一次私下交流已经结束。');
  const declined=await joinUser('已婉拒');
  const no=await invite(declined);
  await declined.user('decide',{id:no.id,action:'decline'});
  const target=await joinUser('未送达');
  const secret=client();
  const priorTarget=await target.user('me');
  const request=await secret('intro',{name:'未公开申请人',role:'其他',body:'只允许主持人看的申请。',target:target.id,consent:true});
  await secret('withdraw',{id:request.id});
  assert.deepEqual((await target.user('me')).events,priorTarget.events);
  const waiting=await joinUser('等答复');
  const open=await invite(waiting);
  await waiting.user('decide',{id:open.id,action:'accept'});
  const before=await Promise.all([expired,closed,declined,waiting].map(async p=>(await p.user('me')).events));
  await a.user('withdraw',{id:a.id});
  for(const [i,p] of [expired,closed,declined].entries())assert.deepEqual((await p.user('me')).events,before[i]);
  const after=await waiting.user('me');
  assert.equal(after.rooms.length,0);
  assert.equal(after.events.length,before[3].length+1);
  assert.equal(after.events[0].text,'相关内容已移除，介绍邀请已失效。');
});

test('正式管理密钥、同源、发信验证、退订与隐私权限。提醒邮件不含项目原文',async t=>{
  const {host,client,joinUser,app,sent,advance}=await fixture(t,{https:true});
  const guest=client();
  assert.equal((await guest('admin')).local,false);
  await guest('admin/desk',undefined,401);
  await guest('admin/login',{secret:key()},401);
  await guest('admin/login',{},403,{origin:'https://other.invalid'});
  await guest('post',{},403,{'x-jq-action':'0'});
  await guest('post',{name:'用户',role:'创业者'},403);
  assert.equal(guest.cookie(),'');
  await guest('post',{name:'官方管理员',role:'创业者',consent:true},400);
  const {user,id}=await joinUser('匿名甲');
  const d={email:'test@example.invalid',consent:true};
  await user('email/request',d);
  assert.equal(sent.length,1);
  await user('email/request',d,429);
  const code=sent[0].text.match(/\d{6}/u)[0];
  await user('email/verify',{code});
  app.maintenance();
  await new Promise(r=>setImmediate(r));
  assert.equal(sent.length,2);
  assert.doesNotMatch(JSON.stringify(sent[1]),/匿名甲|改片|验收|客户|广告/u);
  assert(!JSON.stringify(await host('admin/desk')).includes(d.email));
  await user('email/off',{});
  assert.equal((await user('me')).account.email,null);
  await user('withdraw',{id});
  advance(DAY);
  assert.equal(sent.length,2);
});

test('站内分享与问题关联、视频上传及断点播放，撤下后不再提供原文件',async t=>{
  const {base,client,host}=await fixture(t);
  const upload=async(body,cookie)=>fetch(base+'/api/lab/admin/upload',{method:'POST',
    headers:{cookie,'x-jq-action':'1','Content-Type':'video/mp4'},body});
  const video=readFileSync('public/videos/signal-field.mp4');
  assert.equal((await upload('not a video','')).status,401);
  assert.equal((await upload('not a video',host.cookie())).status,415);
  const file=await upload(video,host.cookie());
  const {film}=await file.json();
  const share=await host('admin/publish',{title:'实验视频',intro:'用鼠标改变图案。',kind:'视频',film,ask:'你最开始会怎么操作呢？'});
  const pub=client();
  const {story}=await pub('stories?id='+share.id);
  assert(story.question);
  assert.equal((await pub('board?q='+story.question)).stories[0].id,share.id);
  const uri=base+'/api/lab/media/'+film;
  const get=range=>fetch(uri,{headers:{range}});
  const range=await get('bytes=7-30');
  assert.equal(range.status,206);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),video.subarray(7,31));
  assert.deepEqual(Buffer.from(await (await get('bytes=-9')).arrayBuffer()),video.subarray(-9));
  assert.equal((await get('bytes='+video.length+'-')).status,416);
  assert.equal((await fetch(uri,{method:'HEAD'})).status,200);
  await host('admin/unpublish',{id:share.id});
  assert.equal((await get('bytes=0-39')).status,404);
  await pub('stories?id='+share.id,undefined,404);
});

test('跨行业线索仅参考公开题。退回建议、笔记、停用、撤销和到期清理互不越权',async t=>{
  const {host,client,joinUser,advance}=await fixture(t);
  const a=await joinUser('模型组','研究者');
  const b=await joinUser('小店','一线从业者');
  const secret=await joinUser('不公开编号','创业者',true);
  const q=await a.user('post',{name:'实验室',role:'研究者',title:'机时总是不够，怎样才能少浪费？',body:'我可以先排一次试验。',open:true,consent:true});
  const r=await b.user('post',{name:'保鲜组',role:'一线从业者',title:'新店的备菜量该定多少？',body:'门店和仓库的库存还没核对。',open:true,consent:true});
  for(const {id} of [q,r]) await host('admin/review',{id,action:'approve'});
  const match=(await a.user('find?post='+q.id)).results.find(p=>p.id===r.id);
  assert.match(match.why,/有限的资源/u);
  const note={title:'两边都会为提前做决定付出成本',sources:[q.id,r.id],evidence:'需要更多记录',counter:'信息可能已经足够',status:'继续验证',plan:'先记录原决策'};
  const {id}=await host('admin/log',note);
  const admin=await host('admin/desk');
  assert(!JSON.stringify(admin.signals).includes('不公开编号'));
  assert.equal(admin.reviews[0].id,id);
  await host('admin/log',{...note,sources:[secret.id]},400);
  await a.user('admin/log',note,401);
  assert(!JSON.stringify(await client()('board')).includes('原决策'));
  const rejected=await a.user('post',{name:'实验室',role:'研究者',title:'如何试着安排一周的工作？',body:'具体时间还没有想好。',consent:true});
  await host('admin/review',{id:rejected.id,action:'decline',reason:'请说说哪一步卡住了。'});
  assert.match((await a.user('me')).posts.find(p=>p.id===rejected.id).reason,/卡住/u);
  const connection=await a.user('request',{post:q.id,target:r.id,question:'两边各对照一张原始计划可以吗？'});
  const invitation=await host('admin/introduce',{task:connection.id,a:q.id,b:r.id,note:'核对你们最早的计划，看看哪项总是排不准。'});
  await a.user('decide',{id:invitation.id,action:'decline'});
  await b.user('decide',{id:invitation.id,action:'accept'},409);
  const token=await grant(a.user,q.id);
  const owner=admin.active.find(x=>x.id===q.id).owner;
  await host('admin/suspend',{owner,block:true});
  await makeRpc(a.user,token)('ListTasks',{},401);
  await a.user('post',{},403);
  await host('admin/suspend',{owner,block:false});
  const saved=await secret.user('code',{});
  advance(91*DAY);
  await secret.user('recover',saved);
  assert.equal((await secret.user('me')).posts.length,0);
  await client()('board?q='+r.id);
});

test('关注只提醒新公开回应，合并未读项，退订和撤回生效。暂停介绍也会关闭本人发起的申请',async t=>{
  const {host,client,joinUser}=await fixture(t);
  const a=await joinUser('小娟');
  const b=await joinUser('小华');
  const p=await joinUser('小蕾','找方向',true);
  const add=async()=>host('admin/post',{parent:'film',body:'我做过一次不同的尝试。',tag:'不同看法',consent:true});
  await a.user('watch',{topic:p.id,follow:true},404);
  await a.user('watch',{topic:b.id,follow:true},404);
  await client()('watch',{topic:'film',follow:true},401);
  await a.user('watch',{topic:'film',follow:true});
  const count=async()=> (await a.user('me')).events.filter(e=>e.topic==='film'&&e.text.includes('关注的问题')).length;
  const pending=await b.user('post',{name:'小华',role:'创业者',parent:'film',body:'这个场景里需要先做一次测试。',tag:'带回结果',consent:true});
  assert.equal(await count(),0);
  await host('admin/review',{id:pending.id,action:'approve'});
  await add();assert.equal(await count(),1);
  const state=await a.user('me');
  assert.equal(state.watching.length,1);assert.equal((await b.user('me')).watching.length,0);
  await a.user('seen',{id:state.events[0].id});
  await add();assert.equal(await count(),2);
  await a.user('watch',{topic:'film',follow:false});
  await add();assert.equal(await count(),2);
  const request=await a.user('request',{post:a.id,target:b.id,question:'能否看看你上次用的工具？'});
  await a.user('open',{id:a.id,open:false});
  assert.equal((await a.user('me')).tasks.find(t=>t.id===request.id).state,'cancelled');
  assert(!(await host('admin/desk')).requests.some(r=>r.id===request.id));
  await a.user('watch',{topic:'film',follow:true});
  await host('admin/review',{id:'film',action:'remove'});
  const end=await a.user('me');
  assert.equal(end.watching.length,0);assert(!end.events.some(e=>e.topic==='film'));
});

test('发起人可保留链接修改自己的文字，保护成员原文并拦截旧页面覆盖',async t=>{
  const {host,client,joinUser}=await fixture(t);
  const a=await joinUser('小郭');
  const pub=client();
  const initial=await host('admin/edit?kind=post&id=film');
  assert.equal(initial.id,'film');
  const data={...initial,title:'改片之前，最后拍板的人是谁？'};
  await a.user('admin/edit',data,401);
  await host('admin/edit',{...data,id:a.id},404);
  await host('admin/edit?kind=post&id='+a.id,undefined,404);
  await host('admin/edit',data);
  await host('admin/edit',initial,409);
  const {question,replies}=await pub('board?q=film');
  assert.equal(question.title,data.title);assert.equal(replies[0].id,a.id);
  const s=await host('admin/publish',{kind:'核心观点',title:'先问一个具体问题',intro:'流程里还有哪些不同意见？',body:'下一次准备把等待时间也记录下来。',question:'film'});
  const first=await host('admin/edit?kind=story&id='+s.id);
  const edited={...first,title:'知道该找谁，能不能减少等待？'};
  await host('admin/edit',edited);
  await host('admin/edit',first,409);
  const {story}=await pub('stories?id='+s.id);assert.equal(story.title,edited.title);assert.equal(story.question,'film');
  assert(!Object.hasOwn(story,'revision'));
});

function meeting(now,more={}) {
  return {action:'publish',consent:true,title:'一条片子，谁来拍板？',intro:'各带一份去掉客户名的改片单，拆开重做和等待时间。',
    city:'测试城',venue:'虚构地址四号楼三楼',capacity:1,minutes:90,question:'film',
    time:new Date(now+4*DAY+8*3600000).toISOString().slice(0,16),...more};
}
const applicant=(id,extra={})=>({id,action:'apply',name:'海蓝',role:'找方向',body:'我有两份私下的修改记录可以比较。',via:'wechat',consent:true,revision:1,...extra});
test('成员登录到期前七天才可主动续期，续期只替换当前浏览器的身份',async t=>{
  const {client,advance,now,restart}=await fixture(t);
  const a=client(),b=client(),guest=client();
  const follow={action:'follow',name:'沙洲',role:'一线从业者',city:'杭州',consent:true};
  assert.equal((await guest('status')).expires,undefined);
  assert((await a('meet',follow)).first);
  const code=await a('code',{});
  await b('recover',code);
  const first=now()+90*DAY;
  assert.equal((await a('me')).expires,first);
  advance(83*DAY-1);
  assert.equal((await a('status')).expiring,false);
  await a('renew',{},409);
  advance(1);
  assert.equal((await a('status')).expiring,true);
  advance(6*DAY);
  assert.equal((await a('me')).expiring,true);
  const prior=a.cookie();
  await a('renew',{});
  assert.notEqual(a.cookie(),prior);
  assert(!(await guest('status',undefined,200,{cookie:prior})).member);
  assert.equal((await b('me')).expires,first);
  restart();
  assert.equal((await a('status')).expires,now()+90*DAY);
  advance(2*DAY);
  assert.equal((await a('me')).interest.city,'杭州');
  assert.equal((await a('status')).expiring,false);
  assert.equal((await b('me')).member,false);
  await b('renew',{},401);
  await b('recover',code);
  assert.equal((await b('me')).interest.city,'杭州');
});

test('邮件退订不需要身份，预览不退订，旧链接不能影响新订阅，登录到期仍可退订',async t=>{
  const {host,client,sent,advance,now,restart}=await fixture(t,{https:true});
  const a=client(),guest=client();
  await a('meet',{action:'follow',name:'沙洲',role:'一线从业者',city:'杭州',consent:true});
  const code=await a('code',{});
  async function subscribe(email) {
    await a('email/request',{email,consent:true});
    await a('email/verify',{code:sent.at(-1).text.match(/\d{6}/u)[0]});
  }
  async function link() {
    advance(61*60000);
    await new Promise(r=>setImmediate(r));
    const message=sent.at(-1).text;
    assert.doesNotMatch(message,/沙洲|杭州|拍板|报名|jq_recovery_|jq_member/u);
    const url=new URL(message.split('\n').at(-1));
    assert.equal(url.pathname,'/me/');
    assert.equal(url.search,'');
    const token=new URLSearchParams(url.hash.slice(1)).get('unsubscribe');
    assert.equal(token.length,43);
    return {token,confirm:true};
  }
  await subscribe('first@example.invalid');
  const {id}=await host('admin/meet',meeting(now()));
  const old=await link();
  await guest('email/unsubscribe',undefined,401);
  await guest('email/unsubscribe',{...old,confirm:false},403);
  await guest('email/unsubscribe',old,403,{origin:'https://invalid.example'});
  assert.equal((await a('me')).account.email,'first@example.invalid');
  await subscribe('next@example.invalid');
  await guest('email/unsubscribe',old,410);
  assert.equal((await a('me')).account.email,'next@example.invalid');
  await a('meet',applicant(id));
  advance(1);
  await host('admin/meet',meeting(now(),{action:'edit',id,revision:1}));
  const fresh=await link();
  restart();
  advance(91*DAY);
  assert.equal((await a('status')).member,false);
  await guest('email/unsubscribe',fresh);
  assert.equal((await guest('me')).member,false);
  await guest('email/unsubscribe',fresh,410);
  await a('recover',code);
  const me=await a('me');
  assert.equal(me.account.email,null);
  assert.equal(me.interest.city,'杭州');
});

test('取消已确认席位时撤下过时提醒，再次报名和整场取消不显示相反的有效通知',async t=>{
  const {host,client,now,advance,login}=await fixture(t);
  const a=client(),b=client();
  const {id}=await host('admin/meet',meeting(now(),{capacity:2}));
  for (const u of [a,b]) {
    const {id:signup}=await u('meet',applicant(id));
    await host('admin/meet',{action:'review',decision:'confirmed',id,signup,version:1,revision:1});
  }
  advance(3*DAY+60000);
  const active=async u=>(await u('me')).events.filter(e=>!e.expired);
  assert.equal((await active(a)).length,2);
  const {signup}=await a('meet?id='+id);
  await a('meet',{action:'withdraw',signup:signup.id,version:signup.revision});
  const result=await a('me');
  assert.equal(result.unread,1);
  assert.equal(result.events.filter(e=>e.expired).length,2);
  assert.match(result.events[0].text,/报名已取消/u);
  assert.equal((await active(b)).length,2);
  advance(60000);
  assert.equal((await active(a)).length,1);
  await a('meet',applicant(id));
  assert.equal((await a('status')).unread,0);
  await login();
  await host('admin/meet',{action:'cancel',id,revision:1,confirm:true});
  for (const u of [a,b]) {
    const valid=await active(u);
    assert.equal(valid.length,1);
    assert.match(valid[0].text,/见面已取消/u);
  }
});

test('超过 30 条未读按本人消息游标继续加载，标记不漏读、不吞掉新消息',async t=>{
  const {host,client,now,advance,login}=await fixture(t);
  const a=client(),guest=client(),b=client();
  const {id}=await host('admin/meet',meeting(now()));
  const {id:signup}=await a('meet',applicant(id));
  await b('meet',{action:'follow',name:'阿白',role:'一线从业者',city:'广州',consent:true});
  const edit=revision=>host('admin/meet',meeting(now(),{id,action:'edit',revision}));
  for(let i=1;i<=33;i++)await edit(i);
  const view=await a('me');
  assert.equal(view.unread,33);
  assert.equal(view.events.length,30);
  assert.equal(view.moreEvents,true);
  const last=view.events.at(-1).id,newest=view.events[0].id;
  await a('seen',{id:newest},409);
  await a('seen',{id:newest,oldest:last},409);
  assert.equal((await a('status')).unread,33);
  const cursor='events?before='+last;
  await guest(cursor,undefined,401);
  await a('events?before=invalid',undefined,400);
  assert.equal((await b(cursor)).events.length,0);
  await edit(34);
  const previous=await a(cursor);
  assert.equal(previous.events.length,3);
  assert.equal(previous.moreEvents,false);
  assert.equal(new Set([...view.events,...previous.events].map(x=>x.id)).size,33);
  await a('seen',{id:newest,oldest:previous.events.at(-1).id});
  assert.equal((await a('status')).unread,1);
  const recent=(await a('me')).events[0].id;
  await a('seen',{id:recent});
  assert.equal((await a('status')).unread,0);
  advance(5*DAY);
  await a('meet',{action:'withdraw',signup,version:2});
  assert.equal((await a('me')).events.length,0);
  await a('meet',{action:'follow',city:'',consent:true});
  await login();
  await host('admin/meet',meeting(now()+34*DAY));
  const next=await a('me');
  assert(next.events[0].id>recent);
  assert.equal(next.unread,1);
});
test('月度活动从空站开始。城市意向、一次发布、暂停、满额与候补。地址只给已确认的人',async t=>{
  const {host,client,now,restart,login}=await fixture(t);
  const a=client(),b=client(),anon=client();
  assert.equal((await a('meet')).list.length,0);
  const follow={action:'follow',name:'制片同学',role:'一线从业者',via:'feishu',city:'杭州',consent:true};
  await a('meet',follow);
  await a('meet',follow);
  assert.equal((await host('admin/desk')).monthly.cities[0].total,1);
  await anon('admin/meet',meeting(now()),401);
  await host('admin/meet',meeting(now(),{time:'2027-02-30T09:00'}),400);
  await host('admin/meet',meeting(now(),{question:'not-a-topic'}),409);
  const {id}=await host('admin/meet',meeting(now()));
  await host('admin/meet',meeting(now()),409);
  assert.equal((await a('me')).events.filter(e=>e.meeting===id).length,1);
  assert.equal((await anon('board?q=film')).meet.id,id);
  const submit=await a('meet',applicant(id));
  await a('meet',applicant(id),409);
  const review={id,revision:1,signup:submit.id,version:1,action:'review',decision:'confirmed'};
  await b('meet',{action:'withdraw',signup:submit.id,version:1},401);
  await host('admin/meet',review);
  assert.equal((await a('meet')).venue,meeting(now()).venue);
  await b('meet',applicant(id),409);
  assert.equal((await b('me')).member,false);
  const alt=await b('meet',applicant(id,{wait:true}));
  assert.equal(alt.status,'wait');
  await host('admin/meet',{...review,signup:alt.id},409);
  await b('meet',{action:'withdraw',signup:submit.id,version:2},404);
  assert(!JSON.stringify([await b('meet'),await anon('board'),await anon('meet'),await a('me')]).includes(meeting(now()).venue));
  assert(!JSON.stringify(await anon('meet')).includes('私下的修改记录'));
  await a('meet',{action:'withdraw',signup:submit.id,version:2});
  assert.equal((await a('meet')).venue,undefined);
  await host('admin/meet',{...review,signup:alt.id});
  await host('admin/meet',{...review,signup:alt.id},409);
  await host('admin/meet',{id,action:'pause',revision:1});
  await anon('meet',applicant(id,{wait:true,revision:2}),409);
  await host('admin/meet',{id,action:'resume',revision:2});
  await host('admin/meet',meeting(now(),{id,action:'edit',revision:3,venue:'更改过的虚构地址'}));
  restart();await login();
  assert.equal((await b('meet')).venue,'更改过的虚构地址');
  assert.equal((await host('admin/desk')).people.find(p=>p.name==='制片同学').via,'feishu');
  await host('admin/meet',{id,action:'cancel',revision:4,confirm:true});
  assert.equal((await anon('meet')).list.length,0);
  assert.equal((await b('meet?id='+id)).current.phase,'cancelled');
  assert.equal((await b('meet?id='+id)).venue,undefined);
  assert.equal((await host('admin/desk')).monthly.dates[0].signups.length,0);
  await host('admin/meet',meeting(now()));
});
test('活动前、会后一周只各提示一次，回访留在站内。到期清除原件、保留汇总和主持人笔记',async t=>{
  const {host,client,now,advance,login}=await fixture(t);
  const a=client(),stranger=client();
  const {id}=await host('admin/meet',meeting(now()));
  const {id:signup}=await a('meet',applicant(id));
  const d={id,signup,revision:1,version:1};
  await host('admin/meet',{...d,action:'review',decision:'confirmed'});
  const here={...d,version:2,action:'attendance',attended:true};
  await host('admin/meet',here,409);
  const recap={signup,version:3,action:'result',body:'特定私下结果只在原设备与主持人可见',consent:true};
  await a('meet',recap,409);
  advance(3*DAY);advance(60000);
  assert.equal((await a('me')).events.filter(n=>n.text.includes('24 小时')).length,1);
  advance(DAY);await login();
  await host('admin/meet',here);
  await stranger('meet',applicant(id),409);
  advance(7*DAY+91*60000);advance(60000);
  assert.equal((await a('me')).events.filter(n=>n.text.includes('过去一周')).length,1);
  assert.equal((await a('meet?id='+id)).venue,undefined);
  await a('meet',recap);
  await a('meet',{...recap,body:'旧窗口写回的过时结果'},409);
  assert.equal((await a('meet?id='+id)).signup.takeaway,recap.body);
  assert(!JSON.stringify(await stranger('meet?id='+id)).includes('特定私下结果'));
  const entry={id,revision:1,title:'验收差异在哪里',counter:'有反例',plan:'找原始记录',evidence:'两份匿名案例'};
  await login();await host('admin/brief',entry);await host('admin/brief',entry,409);
  advance(9*DAY);
  await a('meet',recap,409);
  advance(16*DAY);await login();
  const board=await host('admin/desk');
  assert(!JSON.stringify(board).includes('特定私下结果'));
  assert.equal(board.monthly.history[0].returned,1);
  assert.equal(board.monthly.history[0].attended,1);
  assert.equal(board.monthly.history[0].idea,entry.title);
});
test('可信成员普通回应直发，含敏感线索、未勾选、私密内容仍等候审阅',async t=>{
  const {host,joinUser}=await fixture(t);
  const a=await joinUser('小江');
  const owner=(await host('admin/desk')).people[0].id;
  const p={name:'小江',role:'找方向',parent:'shift',tag:'亲身经历',direct:true,consent:true};
  await host('admin/fast',{owner,allow:true});
  assert.equal((await a.user('post',{...p,body:'听到异响后只换了一片叶子。'})).live,true);
  assert.equal((await a.user('post',{...p,body:'我觉得大家可以来加群。'})).live,undefined);
  assert.equal((await a.user('post',{...p,private:true,title:'想认识行家朋友',body:'只给你看过的观察记录。'})).live,undefined);
  assert.equal((await a.user('post',{...p,direct:false,body:'可以进一步聊聊。'})).live,undefined);
  await host('admin/fast',{owner,allow:false});
  assert.equal((await a.user('post',{...p,body:'我想一起来试试。'})).live,undefined);
});

const mockModel=organize=>({organize,enabled:()=>true,complete:async()=>'',stop(){}});
const ready=async read=>{
  for(let n=0;n<16;n++){const r=await read();if(r)return r;await new Promise(resolve=>setImmediate(resolve));}
  throw Error('整理结果没有按预期写入。');
};
test('报名先由本人授权。AI 整理原话与分歧，人工选人，出席并标记后才发起一对一',async t=>{
  const inputs=[];
  const model=mockModel(async(_,v)=>{
    inputs.push(v);
    return {quote:v.material.slice(0,10),facet:'亲手做过',choice:1};
  });
  const {host,client,now,advance,login}=await fixture(t,{injections:{model}});
  const a=client(),b=client(),other=client();
  const {id}=await host('admin/meet',meeting(now(),{capacity:2}));
  const {id:signup}=await a('meet',applicant(id,{ai:true}));
  await b('meet',applicant(id,{name:'同行者',body:'这句话绝不能提交给模型'}));
  const read=async()=>(await host('admin/desk')).monthly.dates[0].signups.find(s=>s.id===signup);
  const challenge=await ready(async()=>{const r=await read();return r.clips[0]?.quote&&r;});
  assert.equal(challenge.state,'applied');assert.equal(challenge.clips[0].facet,'亲手做过');
  assert.equal(inputs.length,1);assert.deepEqual(Object.keys(inputs[0]).sort(),['material','topic']);
  assert(!JSON.stringify(inputs).includes('海蓝'));
  const mine=await a('meet');
  assert.equal(mine.signup.excerpt,challenge.clips[0].quote);
  assert.equal(mine.signup.question,challenge.question);assert.equal(mine.signup.clips,undefined);
  assert(!mine.venue);assert(!JSON.stringify(await b('meet')).includes(challenge.body));
  await a('admin/guest',{action:'observe',signup},401);
  const reply={action:'reply',signup,body:'我把从提交到回复的时间都记了下来。',consent:true,question:mine.signup.question};
  await a('meet',{...reply,question:'自己换掉追问'},409);
  await a('meet',reply);await a('meet',reply,409);
  const updated=await ready(async()=>{const r=await read();return r.clips[1]?.quote&&r;});
  assert.equal(updated.reply,reply.body);assert.equal(inputs.length,2);
  const confirm={id,signup,action:'review',decision:'confirmed',version:1,revision:1};
  await host('admin/meet',confirm,409);
  await host('admin/meet',{...confirm,version:updated.revision});
  const memo='我自己记录的独特现场观察，列出两次验收差别。';
  const flag={action:'observe',signup,flag:true,memo,version:updated.reviewVersion};
  await host('admin/guest',flag,409);
  advance(4*DAY);await login();
  await host('admin/meet',{...confirm,action:'attendance',attended:true,version:3});
  await host('admin/guest',{...flag,memo:''},400);
  await host('admin/guest',flag);
  const offer={action:'invite',signup,version:flag.version+1,confirm:true,invitation:'能不能和我把这两次验收从头再过一遍？'};
  await host('admin/guest',offer,409);
  advance(91*60000);
  await host('admin/guest',{action:'defer',signup,version:offer.version});
  assert.equal((await read()).deferred,1);
  await host('admin/guest',{...offer,version:offer.version+1},409);
  const progress='试了两次在拍摄前确定签字人，少等了一整天。';
  await a('meet',{action:'result',signup,version:4,body:progress,consent:true});
  await host('admin/guest',offer,409);
  const row=await ready(async()=>{const r=await read();return r.clips[2]?.quote&&r;});
  assert.equal(row.deferred,0);
  assert.equal(row.clips[2].stage,'result');assert.equal(inputs.at(-1).material,progress);
  assert(!JSON.stringify(inputs).includes(memo));
  const invite={...offer,version:row.reviewVersion};
  await host('admin/guest',{...invite,confirm:false},409);
  const {id:talk}=await host('admin/guest',invite);
  await host('admin/guest',invite,409);
  assert(!JSON.stringify([await a('me'),await a('meet?id='+id)]).includes(memo));
  assert(!JSON.stringify([await b('me'),await b('meet?id='+id),await other('board')]).includes(offer.invitation));
  const accept={id:talk,revision:1,action:'accept',availability:'周四下午四点，北京时间',consent:true};
  await b('conversation',accept,404);
  await a('conversation',{...accept,availability:''},400);
  await a('conversation',{...accept,consent:false},400);
  const schedule={id:talk,revision:2,action:'schedule',appointment:'周四下午四点，测试会议间一号。'};
  await host('admin/conversation',{...schedule,revision:1},409);
  await a('conversation',accept);await a('conversation',accept,409);
  await host('admin/conversation',schedule);
  assert.equal((await a('me')).conversations[0].appointment,schedule.appointment);
  assert(!JSON.stringify(await b('me')).includes(schedule.appointment));
  await host('admin/conversation',{id:talk,revision:3,action:'met',next:'只由主持人保留的后续安排'});
  const privateView=await a('me');
  assert.equal(privateView.conversations[0].state,'met');
  assert(!JSON.stringify(privateView).includes('只由主持人保留'));
  await a('conversation',{id:talk,revision:4,action:'erase'});
  await host('admin/guest',invite,409);
  assert.equal((await read()).invited,1);
  const sources=(await host('admin/desk')).monthly.dates[0].sources;
  assert.equal(sources.reduce((v,row)=>v+row.met,0),1);
  assert.equal(sources.reduce((v,row)=>v+row.applied,0),2);
  assert(!JSON.stringify(sources).includes('海蓝'));
  assert.equal((await host('admin/desk')).conversations.length,0);
});

async function oneToOne({host,client,now,login,advance}) {
  const a=client(),{id}=await host('admin/meet',meeting(now()));
  const {id:signup}=await a('meet',applicant(id));
  await host('admin/meet',{id,signup,action:'review',decision:'confirmed',version:1,revision:1});
  advance(4*DAY+2*3600000);await login();
  await host('admin/meet',{id,signup,action:'attendance',attended:true,version:2,revision:1});
  await host('admin/guest',{signup,action:'observe',flag:true,memo:'主动带来了反例',version:1});
  const offer={signup,version:2,action:'invite',invitation:'想听听你提到的另外两次例子。',confirm:true};
  const {id:talk}=await host('admin/guest',offer);
  return {a,offer,talk,id};
}
test('可人工补问一次，站内只提醒本人。问题与答复不进模型，过期操作、越权和撤回均有保护',async t=>{
  const inputs=[];
  const model=mockModel(async(_,v)=>{inputs.push(v);return {quote:v.material,facet:'亲手做过',choice:1};});
  const {host,client,now}=await fixture(t,{injections:{model}});
  const a=client(),other=client(),anon=client();
  const meetingInfo=meeting(now());
  const {id}=await host('admin/meet',meetingInfo);
  const {id:signup}=await a('meet',applicant(id,{ai:true}));
  await other('meet',applicant(id,{name:'其他人'}));
  const note={action:'clarify',id,signup,version:1,revision:1,prompt:'让对方拍板的那条信息是什么？',confirm:true};
  await other('admin/meet',note,401);
  await host('admin/meet',{...note,confirm:false},403);
  await host('admin/meet',{...note,prompt:'请来'+meetingInfo.venue+'聊聊？'},400);
  await host('admin/meet',note);
  await host('admin/meet',{...note,version:2},409);
  assert.equal((await a('meet')).signup.prompt,note.prompt);
  assert(!JSON.stringify(await a('me')).includes(note.prompt));
  assert.equal((await a('me')).events.filter(e=>e.text.includes('补充一个细节')).length,1);
  assert(!JSON.stringify(await other('meet')).includes(note.prompt));
  const reply={action:'clarify',signup,version:2,body:'最后起作用的是一份手绘的验收清单。',consent:true};
  await other('meet',reply,409);await a('meet',{...reply,consent:false},403);
  await a('meet',reply);await a('meet',{...reply,version:3},409);
  const seat={action:'review',id,signup,version:2,revision:1,decision:'confirmed'};
  await host('admin/meet',seat,409);
  const row=(await host('admin/desk')).monthly.dates[0].signups.find(s=>s.id===signup);
  assert.equal(row.answer,reply.body);
  assert.equal(inputs.length,1);assert(!JSON.stringify(inputs).includes('手绘'));
  assert(!JSON.stringify([await other('meet'),await anon('meet'),await other('me')]).includes('手绘'));
  await host('admin/meet',{...seat,version:3});
  await host('admin/meet',{...note,version:4},409);
  await a('meet',{action:'withdraw',signup,version:4});
  const desk=JSON.stringify(await host('admin/desk'));
  assert(!desk.includes('手绘')&&!desk.includes(note.prompt));
});
test('追问不重复已知时长，核对不通过则交给人工',async()=>{
  const material='改了半天，等签字花了三天。';
  let calls=0;
  const model=mockModel(async()=>({quote:material,facet:'待解问题',...(++calls===1?{question:'签字等了多久？'}:{choice:2})}));
  const r=await excerpt(model,'apply','短片验收',material);
  assert.equal(calls,2);assert.equal(r.question,questions('apply',material)[1]);assert.doesNotMatch(r.question,/几天|多久/u);assert.equal(r.facet,'实际结果');
  const stuck=mockModel(async()=>({quote:material,question:'签字一共等了几天？'}));
  assert.equal(await excerpt(stuck,'apply','短片验收',material),undefined);
});
test('更新回访时清空旧摘录，过期输入无法覆盖新结果。AI 故障时仍能看原文',async t=>{
  let fail=false;
  const model=mockModel(async(_,v)=>{
    if(fail)throw Error('本机模型暂停');
    return {quote:v.material.slice(0,8),facet:'实际结果',choice:1};
  });
  const {host,client,now,advance,login}=await fixture(t,{injections:{model}});
  const a=client();
  const {id}=await host('admin/meet',meeting(now()));
  const {id:signup}=await a('meet',applicant(id,{ai:true}));
  const read=async()=>(await host('admin/desk')).monthly.dates[0].signups[0];
  await ready(async()=>(await read()).clips[0]?.state==='ready');
  await host('admin/meet',{id,signup,action:'review',decision:'confirmed',version:1,revision:1});
  advance(4*DAY+90*60000);await login();
  await host('admin/meet',{id,signup,action:'attendance',attended:true,version:2,revision:1});
  const original={action:'result',signup,body:'早期草稿等待三天，现在还要跟进。',consent:true,version:3};
  await a('meet',original);
  const old=await ready(async()=>{const r=await read();return r.clips[1]?.state==='ready'&&r;});
  assert(old.follow);assert(old.quote.includes('早期草稿'));
  fail=true;
  await a('meet',{...original,version:4,body:'重新比对后只等了一天，时间戳为准。'});
  await a('meet',original,409);
  const latest=await ready(async()=>{const r=await read();return r.clips[1]?.state==='manual'&&r;});
  assert.equal(latest.follow,'');assert.equal(latest.quote,'');assert(!JSON.stringify(latest).includes('早期草稿'));
  assert(latest.takeaway.includes('只等了一天'));
  await host('admin/guest',{signup,action:'observe',flag:true,memo:'在另一个浏览器里保留的意见',version:old.reviewVersion},409);
});

test('一对一专用日历只在本人接受后提供，结束与过期后不能再安排',async t=>{
  const link='https://meetings.feishu.cn/booking/example';
  const f=await fixture(t,{config:{LAB_BOOKING_URL:link}});
  const {a,talk}=await oneToOne(f);
  const invited=(await a('me')).conversations[0];
  assert.equal(invited.booking,null);assert.equal(invited.bookingAvailable,true);
  assert(!JSON.stringify(await f.client()('meet')).includes(link));
  await a('conversation',{id:talk,revision:1,action:'accept',consent:true});
  assert.equal((await a('me')).conversations[0].booking.url,link);
  await a('conversation',{id:talk,revision:2,action:'close'});
  assert.equal((await a('me')).conversations.length,0);
  await f.host('admin/conversation',{id:talk,revision:3,action:'schedule',appointment:'周五中午十二点'},409);
  f.advance(31*DAY);await f.login();
  assert.equal((await f.host('admin/desk')).conversations.length,0);
});
test('拒绝邀请不追问，也不会在相同场次重复打扰',async t=>{
  const f=await fixture(t);
  const {a,offer,talk}=await oneToOne(f);
  await a('conversation',{id:talk,revision:1,action:'decline'});
  await f.host('admin/guest',offer,409);
  assert.equal((await a('me')).conversations.length,0);
  assert.equal((await f.host('admin/desk')).conversations[0].state,'declined');
});
test('邀请两周到期，撤回报名同时删除现场观察与单独邀请',async t=>{
  const f=await fixture(t);
  const {a,talk,id}=await oneToOne(f);
  f.advance(14*DAY);await f.login();
  await a('conversation',{id:talk,revision:1,action:'accept',availability:'下周五',consent:true},409);
  assert.equal((await a('me')).conversations.length,0);
  const seat=(await a('meet?id='+id)).signup;
  await a('meet',{action:'withdraw',signup:seat.id,version:seat.revision});
  const board=await f.host('admin/desk');
  assert.equal(board.conversations.length,0);assert.equal(board.monthly.dates[0].signups.length,0);
});

test('群入口只给确认的成员。过期、撤回、收回席位即时失效，公示文字与站内通知禁止复制地址',async t=>{
  const {host,client,now,advance}=await fixture(t);
  const a=client(),b=client(),anon=client();
  const event=meeting(now());
  await host('admin/meet',{...event,intro:event.intro+event.venue},400);
  const {id}=await host('admin/meet',event);
  const {id:signup}=await a('meet',applicant(id));
  await b('meet',applicant(id,{name:'另一位'}));
  const data={id,revision:1,consent:true,kind:'feishu',expires:now()+60000,content:'https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=synthetic'};
  await a('admin/group',data,401);
  await host('admin/group',{...data,consent:false},403);
  await host('admin/group',{...data,content:'https://feishu.cn.invalid/invite/test'},400);
  await host('admin/group',{...data,content:'https://open.feishu.cn/open-apis/bot/v2/hook/example'},400);
  await host('admin/group',{...data,kind:'wechat',content:'data:image/svg+xml;base64,YQ=='},400);
  await host('admin/group',data);
  assert.deepEqual((await a('meet')).groups,[]);
  const review={id,revision:1,signup,version:1,action:'review',decision:'confirmed'};
  await host('admin/meet',review);
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkAAIAAAUAAWJVMogAAAAASUVORK5CYII=';
  for(const kind of ['wechat','wecom'])await host('admin/group',{...data,expires:now()+2*DAY,kind,content:png});
  await host('admin/group',data,409);
  const groups=(await a('meet')).groups;
  assert.equal(groups.length,3);
  assert.equal(groups.find(x=>x.kind==='feishu').content,data.content);
  const publicData=JSON.stringify([await b('meet'),await anon('meet'),await a('me'),await host('admin/desk')]);
  assert(!publicData.includes('link_token=synthetic')&&!publicData.includes(png));
  await host('admin/preview',{id,revision:1,audience:'confirmed',channel:'site',text:'明天在 '+event.venue+' 见'},400);
  advance(65000);
  assert.equal((await a('meet')).groups.length,2);
  const row=(await host('admin/desk')).monthly.dates[0].groups[0];
  await host('admin/group',{...row,id,revision:1,remove:true});
  assert.equal((await a('meet')).groups.length,1);
  await host('admin/meet',{...review,decision:'declined',version:2});
  assert.deepEqual((await a('meet')).groups,[]);
});
test('站内分组与逐人选择相互独立。订阅变化、撤回、名单变化、重复点击与过期预览均不误发',async t=>{
  const {host,client,now,advance}=await fixture(t);
  const a=client(),b=client();
  const follow={action:'follow',name:'青果',role:'找方向',city:'杭州',consent:true};
  await a('meet',follow);await b('meet',{...follow,name:'青坪'});
  const {id}=await host('admin/meet',meeting(now()));
  const payload={id,revision:1,audience:'followers',channel:'site',text:'有新的场次安排，请核对主题。'};
  const preview=(d={},code=200)=>host('admin/preview',{...payload,...d},code);
  const deliver=(p,expected=200,confirm=true)=>host('admin/deliver',{ticket:p.ticket,confirm},expected);
  const first=await preview();assert.equal(first.members.length,2);
  await b('meet',{action:'unfollow'});await deliver(first,409);
  await preview({audience:'selected',owners:first.members.map(m=>m.id)},409);
  const owner=first.members.find(m=>m.name==='青果').id;
  const second=await preview({audience:'selected',owners:[owner]});
  assert.equal(second.members.length,1);await deliver(second,409,false);
  await deliver(second);await deliver(second,409);
  await deliver(await preview(),409);
  assert.equal((await a('me')).events.filter(e=>e.text===payload.text).length,1);
  assert.equal((await b('me')).events.filter(e=>e.text===payload.text).length,0);
  const later=await preview({text:'请记得带来一份证据。'});advance(6*60000);await deliver(later,409);
  await a('meet',applicant(id));
  await preview({},409);
  const open=await preview({audience:'applied'});
  assert.equal(open.members.length,1);
  await preview({audience:'group'},400);
  await host('admin/meet',{action:'pause',id,revision:1});
  await deliver(open,409);
  const receipt=(await host('admin/desk')).monthly.dates[0].actions;
  assert.equal(receipt.length,1);assert.equal(receipt[0].state,'delivered');assert.equal(receipt[0].amount,1);
});
const channelConfig={
  LAB_FEISHU_WEBHOOK:'https://open.feishu.cn/open-apis/bot/v2/hook/placeholder',LAB_FEISHU_SIGN:'synthetic-signing',LAB_FEISHU_TARGET:'模拟群甲',
  LAB_FEISHU_APP_ID:'example',LAB_FEISHU_APP_SECRET:'synthetic-secret',LAB_FEISHU_OWNER:'ou_example',
  LAB_WECOM_WEBHOOK:'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=placeholder',LAB_WECOM_TARGET:'模拟群乙',
  LAB_WECOM_CORP:'example',LAB_WECOM_SECRET:'synthetic-secret',LAB_WECOM_SENDER:'example',LAB_WECOM_CHAT:'wr_example',LAB_WECOM_CUSTOMER_TARGET:'模拟群丙'
};
test('外部群使用独立的明确确认。模拟飞书建群与发信、企微内部机器人和待确认的客户群任务',async t=>{
  const calls=[];
  const channelFetch=async(url,options)=>{
    const path=new URL(url).pathname;
    const payload=options.body?JSON.parse(options.body):null;
    calls.push({path,payload});
    assert.equal(options.redirect,'error');
    let result;
    if(path.endsWith('/token')||path.endsWith('/gettoken'))result={access_token:'mock-session',expires_in:7200};
    else if(path.endsWith('/chats'))result={code:0,data:{chat_id:'oc_example'}};
    else if(path.endsWith('/messages'))result={code:0,data:{message_id:'synthetic-receipt'}};
    else if(path.endsWith('/add_msg_template'))result={errcode:0,msgid:'synthetic-receipt'};
    else if(path.includes('/webhook/'))result={errcode:0};
    else if(path.includes('/bot/'))result={code:0};
    else throw Error('unexpected mock request');
    return Response.json(result);
  };
  const {host,client,now}=await fixture(t,{https:true,config:channelConfig,injections:{channelFetch}});
  const {id}=await host('admin/meet',meeting(now()));
  const member=client();await member('meet',applicant(id));
  const item={id,revision:1};
  const notice={...item,audience:'group',text:'请准备一个改片的匿名例子。'};
  await host('admin/preview',{...notice,channel:'lark'},409);
  await host('admin/preview',{...notice,channel:'feishu',audience:'confirmed'},400);
  await host('admin/lark',item,403);
  assert.equal(calls.length,0);
  await host('admin/lark',{...item,confirm:true});
  await host('admin/lark',{...item,confirm:true},409);
  const chat=calls.find(x=>x.path.endsWith('/chats')).payload;
  assert.equal(chat.owner_id,channelConfig.LAB_FEISHU_OWNER);assert.equal(chat.chat_type,'private');assert(!chat.user_id_list);
  for(const channel of ['feishu','wecom','lark','customer']) {
    const count=calls.length,preview=await host('admin/preview',{...notice,channel});
    assert.equal(calls.length,count);assert.equal(preview.members.length,0);
    assert(preview.text.includes('/meet/?id='+id+'&via='));
    assert(preview.target);
    const deliver={ticket:preview.ticket,confirm:true};
    await member('admin/deliver',deliver,401);
    const response=await host('admin/deliver',deliver);
    assert.equal(response.state,channel==='customer'?'approval':'accepted');
    await host('admin/deliver',deliver,409);
  }
  assert(!JSON.stringify(calls).includes('海蓝')&&!JSON.stringify(calls).includes('私下的修改')&&!JSON.stringify(calls).includes('虚构地址'));
  assert.equal(calls.filter(x=>x.path==='/oauth/v3/token').length,1);
  const lark=calls.find(x=>x.path.includes('/bot/')).payload;
  assert(lark.timestamp&&lark.sign&&lark.msg_type==='text');
  const customer=calls.at(-1).payload;
  assert.deepEqual(customer.chat_id_list,[channelConfig.LAB_WECOM_CHAT]);
  assert.equal(customer.chat_type,'group');
  const desk=await host('admin/desk');
  assert.equal(desk.monthly.dates[0].actions.length,5);
  assert(!/synthetic-secret|wr_example|oc_example|mock-session|ou_example|placeholder/u.test(JSON.stringify(desk)));
});
test('演示环境禁用机器人。正式环境若回执不明，同一消息不会自动重发',async t=>{
  let n=0;
  const channelFetch=async()=>{n++;throw Error('模拟中断');};
  for (const demo of [true,false]){
    const {host,now}=await fixture(t,{https:true,config:channelConfig,injections:{channelFetch,demo}});
    const {id}=await host('admin/meet',meeting(now()));
    const note={id,revision:1,audience:'group',channel:'feishu',text:'请准备可以公开的匿名经历。'};
    if(demo){await host('admin/preview',note,409);assert.equal(n,0);continue;}
    for(const code of [502,409]){
      const {ticket}=await host('admin/preview',note);
      await host('admin/deliver',{ticket,confirm:true},code);
    }
    assert.equal((await host('admin/desk')).monthly.dates[0].actions[0].state,'unknown');
  }
  assert.equal(n,1);
});

test('整理失败、编造原话、敏感追问和撤回不会触发自动淘汰。服务重启从同意过的材料继续',async t=>{
  let unblock,simulateCrash=true;
  const model=mockModel(async(_,v)=>{
    if(simulateCrash) {
      simulateCrash=false;
      await new Promise(resolve=>{unblock=resolve;});
    }
    if(v.material.startsWith('空白'))return {quote:'不在原文中的五句话',question:'你到底如何验证的？'};
    if(v.material.startsWith('注意'))return {quote:v.material.slice(0,6),question:'你愿意提供客户名和电话吗？'};
    if(v.material.startsWith('故障'))throw Error('模型暂时离线');
    return {facet:'实际结果',quote:v.material.slice(0,8),choice:1};
  });
  const f=await fixture(t,{injections:{model}});
  const {id}=await f.host('admin/meet',meeting(f.now()));
  const a=f.client();
  await a('meet',applicant(id,{ai:true}));
  await ready(()=>unblock);
  f.restart();await f.login();unblock();
  const r=await ready(async()=>{const m=await a('meet');return m.signup.source==='model'&&m;});
  assert.equal(r.signup.state,'applied');
  for(const [i,body] of ['空白回答也需要人工看','注意不要询问我的客户','故障情况下还应该能看到原文'].entries()) {
    const u=f.client();
    const entry=await u('meet',applicant(id,{ai:true,name:'新成员'+i,body}));
    await ready(async()=> (await f.host('admin/desk')).monthly.dates[0].signups.find(s=>s.id===entry.id).clips[0]?.state==='manual');
    const mine=await u('meet');
    assert.equal(mine.signup.state,'applied');assert.equal(mine.signup.source,'rules');
    assert(!mine.signup.question.includes('电话'));
    await u('meet',{action:'withdraw',signup:entry.id,version:1});
    assert(!JSON.stringify(await f.host('admin/desk')).includes(body));
  }
});
test('报名追问不要求点名或归责，改问判断条件。两次都不合适时保留原来的中性问题',async()=>{
  const material='我们等签字花了四天。';
  const neutral=questions('apply',material)[0];
  for (const question of ['当时是哪位同事的签字最拖沓？','当时是谁拍板的？','能说说是哪一家公司吗？','哪 位客户要求重来？','这次延期的责任人是项目经理吗？']) {
    let tries=0;
    const model={organize:async()=>({quote:material,choice:1,...(++tries===1?{question}:{})})};
    const result=await excerpt(model,'apply','短片验收在等谁？',material);
    assert.equal(result?.question,neutral);
    assert.equal(tries,2);
    assert.equal(await excerpt({organize:async()=>({quote:material,question})},'reply','短片验收在等谁？',material),undefined);
  }
});

test('报名、补充和回访都从适用的问题中选，未执行的计划不会被问出一个既定结果',async()=>{
  const material='我还没开店，最近在想能不能在下雨天数一数排队人数。';
  for(const stage of ['apply','reply','result']){
    const list=questions(stage,material);
    assert.match(list[0],/天气/u);
    assert(!list.some(q=>/谁|签字|多了多少|比晴天多|退回|几天/u.test(q)));
    for(const choice of [0,-1,1.5,'1',list.length+1,null]){
      assert.equal(await excerpt(mockModel(async()=>({quote:material,choice})),stage,'开店',material),undefined);
    }
    const actual=await excerpt(mockModel(async()=>({quote:material,choice:1,facet:'实际结果'})),stage,'开店',material);
    assert.equal(actual.question,list[0]);
    assert.equal(actual.facet,'待解问题');
  }
});

test('会后看对照条件，避免重复问一次已经尝试过的办法',()=>{
  const m='这回我先找签字人确认分镜，少等了一天。';
  const after=questions('result',m);
  assert(!after.some(q=>questions('apply',m).includes(q)));
  assert.match(after[0],/工作量相近/u);
});

test('访客正在填写原问题时 AI 可能稍后返回，保存本人实际回答的追问，撤回期间不留模型内容',async t=>{
  const calls=[];
  const model=mockModel(async(_,v)=>{
    let resume;
    const pending=new Promise(resolve=>{resume=resolve;});
    calls.push(resume);await pending;
    return {facet:'实际结果',quote:v.material.slice(0,8),choice:1};
  });
  const {client,host,now}=await fixture(t,{injections:{model}});
  const {id}=await host('admin/meet',meeting(now()));
  const a=client();
  const {id:signup}=await a('meet',applicant(id,{ai:true}));
  const original=(await a('meet')).signup.question;
  calls[0]();
  await ready(async()=> (await a('meet')).signup.source==='model');
  await a('meet',{action:'reply',signup,question:original,consent:true,body:'有两份原始记录想带来核对。'});
  assert.equal((await a('meet')).signup.question,original);
  await a('meet',{action:'withdraw',signup,version:2});
  calls[1]();
  assert.deepEqual((await host('admin/desk')).monthly.dates[0].signups,[]);
});
test('找人和复盘只用公开材料及授权笔记，反例必须有出处，拒绝越权的草稿输入',async t=>{
  const calls=[];
  const model=mockModel(async(_,v)=>{
    calls.push(v);
    if(v.rows)return {hits:[{i:1,quote:'从未说过的话'},{i:0,quote:'两次客户验收的记录'},{i:8,quote:'无效回答'}]};
    if(v.proposals)return {plan:2,evidence:0,counter:0,title:'编造标题',summary:'编造事实'};
    return {intro:'可以带两份去掉身份信息的验收单来。',message:'请带来上周那两张去掉姓名的修改单。'};
  });
  const {joinUser,host,client,now}=await fixture(t,{injections:{model}});
  const pub=await joinUser('样本甲'),priv=await joinUser('特别保密的朋友','找方向',true);
  const {id}=await host('admin/meet',meeting(now()));
  const a=client();
  await a('meet',applicant(id,{body:'我在报名时提交的私密经历'}));
  const desk=await host('admin/desk');
  const find={owners:desk.people.map(m=>m.id),query:'我想找参与过验收的人'};
  await priv.user('admin/find',find,401);
  const r=await host('admin/find',find);
  assert.equal(r.source,'model');assert.equal(r.matches.length,1);assert.equal(r.considered,1);
  assert.equal(r.matches[0].post,'film');
  assert.equal(r.matches[0].owner,desk.people.find(p=>p.name==='样本甲').id);
  const payload={mode:'brief',id,revision:1};
  const v=await host('admin/prepare',payload);assert.equal(v.source,'model');
  assert(v.value.evidence.includes('客户验收'));assert(v.value.counter.includes('还缺反例'));
  assert(!JSON.stringify(v).includes('编造'));
  const notes='反例：这回审批人就在现场，没有额外等待。';
  await host('admin/prepare',{...payload,notes},403);
  const alt=await host('admin/prepare',{...payload,notes,consent:true});
  assert(alt.value.counter.includes(notes)&&!alt.value.evidence.includes(notes));
  assert((await host('admin/prepare',{mode:'compose',question:'film'})).value.intro);
  assert((await host('admin/prepare',{...payload,mode:'notice',kind:'prepare'})).value.message.includes('测试城'));
  assert(!/我在报名时提交的私密经历|特别保密的朋友|虚构地址|海蓝/u.test(JSON.stringify(calls)));
  await pub.user('withdraw',{id:pub.id});
  assert.equal((await host('admin/find',find)).considered,0);
});

test('会前未确定的人收到结束通知。已约、已深聊分开计数，三十天后只留活动汇总和独立一对一记录',async t=>{
  const f=await fixture(t);
  const {host,client,now,advance,login}=f;
  const a=client(),b=client(),c=client();
  const {id}=await host('admin/meet',meeting(now()));
  const {id:signup}=await a('meet',applicant(id));
  await b('meet',applicant(id,{name:'候选甲'}));
  await host('admin/meet',{id,signup,version:1,revision:1,action:'review',decision:'confirmed'});
  await c('meet',applicant(id,{name:'候选乙',wait:true}));
  advance(4*DAY+100*60000);advance(60000);await login();
  for(const who of [b,c]){
    const me=await who('me');
    assert.equal(me.meetings[0].status,'declined');
    assert.equal(me.events.filter(r=>r.text.includes('报名已结束')).length,1);
  }
  await host('admin/meet',{id,signup,version:2,revision:1,action:'attendance',attended:true});
  await host('admin/guest',{action:'observe',signup,version:1,memo:'能拿出验收记录',flag:true});
  const {id:talk}=await host('admin/guest',{action:'invite',signup,version:2,invitation:'想聊聊上次的想法。',confirm:true});
  const stats=async()=>{const m=(await host('admin/desk')).monthly;const row=m.dates[0]||m.history[0];return [row.invited,row.booked,row.met];};
  assert.deepEqual(await stats(),[1,0,0]);
  await a('conversation',{id:talk,action:'accept',revision:1,availability:'周一下午',consent:true});
  await host('admin/conversation',{id:talk,action:'schedule',revision:2,appointment:'周三下午见。'});
  assert.deepEqual(await stats(),[1,1,0]);
  await host('admin/conversation',{id:talk,action:'met',revision:3,next:'再写一份复盘。'});
  assert.deepEqual(await stats(),[1,1,1]);
  advance(31*DAY);await login();assert.deepEqual(await stats(),[1,1,1]);
  assert.equal((await host('admin/desk')).monthly.dates.length,0);
  assert.equal((await a('me')).conversations[0].state,'met');
  advance(160*DAY);await login();
  assert.equal((await host('admin/desk')).conversations.length,0);
});
test('多维表格按场授权，只写汇总。无变化跳过，变化更新同一行，停用后不再写入',async t=>{
  const writes=[];
  const channelFetch=async(url,options)=>{
    const u=new URL(url);
    if(u.pathname.endsWith('/token'))return Response.json({access_token:'in-memory',expires_in:3600});
    const payload=JSON.parse(options.body);
    writes.push({path:u.pathname,nonce:u.searchParams.get('client_token'),method:options.method,...payload});
    return Response.json({code:0,data:{record:{record_id:'recMock'}}});
  };
  const config={...channelConfig,LAB_FEISHU_BASE_TOKEN:'mockdata',LAB_FEISHU_TABLE_ID:'tblTest',LAB_FEISHU_TABLE_LABEL:'仅汇总'};
  const {host,client,now,advance,login}=await fixture(t,{https:true,config,injections:{channelFetch}});
  const event=meeting(now()),{id}=await host('admin/meet',event);
  const view=async()=> (await host('admin/desk')).monthly.dates[0].mirror;
  const enable={id,revision:1,confirm:true,enabled:true,changed:0,target:'仅汇总'};
  assert.deepEqual(await view(),{changed:0,state:'off',target:'仅汇总'});
  advance(60000);assert.equal(writes.length,0);
  await host('admin/mirror',{...enable,target:'另一个表'},409);
  await host('admin/mirror',{...enable,confirm:false},403);
  await host('admin/mirror',enable);
  assert.equal(writes.length,1);
  assert.match(writes[0].nonce,/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[\da-f]{4}-[\da-f]{12}$/u);
  assert.equal(writes[0].method,'POST');
  assert.equal(writes[0].fields['报名'],0);
  advance(60000);assert.equal(writes.length,1);
  const guest=client();
  const {id:signup}=await guest('meet',applicant(id));
  advance(60000);
  await ready(()=>writes.length===2);
  assert.equal(writes[1].method,'PUT');assert(writes[1].path.endsWith('/recMock'));
  assert.equal(writes[1].fields['报名'],1);
  assert.equal(writes[1].fields['确认席位'],0);
  const stamp=await view();
  assert.equal(stamp.state,'on');assert(!JSON.stringify(stamp).includes('recMock'));
  assert.deepEqual(Object.keys(writes[1].fields),['月份','城市','主题','进度','报名','确认席位','实际到场','带回结果','已邀深聊','已约时间','已深聊']);
  assert(!JSON.stringify(writes).includes('海蓝')&&!JSON.stringify(writes).includes(event.venue)&&!JSON.stringify(writes).includes('私下'));
  await host('admin/mirror',{...enable,enabled:false,changed:stamp.changed});
  await host('admin/meet',{id,revision:1,signup,version:1,action:'review',decision:'confirmed'});
  advance(60000);assert.equal(writes.length,2);
  await host('admin/mirror',{...enable,changed:(await view()).changed});
  assert.equal(writes[2].fields['确认席位'],1);assert.equal(writes[2].method,'PUT');
  advance(36*DAY);await login();
  await ready(()=>writes.length===4);
  assert.equal(writes[3].fields['进度'],'已归档');
  assert.equal((await host('admin/desk')).monthly.history[0].mirror.state,'done');
});
test('飞书多维表失败后不循环重试，重新核对时重复使用第一次生成的幂等标识',async t=>{
  const ids=[];
  const config={...channelConfig,LAB_FEISHU_BASE_TOKEN:'mockdata',LAB_FEISHU_TABLE_ID:'tblTest',LAB_FEISHU_TABLE_LABEL:'仅汇总'};
  const channelFetch=async url=>{
    if(url.endsWith('/token'))return Response.json({access_token:'in-memory',expires_in:3600});
    ids.push(new URL(url).searchParams.get('client_token'));
    if(ids.length===1)throw Error('connection interrupted');
    return Response.json({code:0,data:{record:{record_id:'recTest'}}});
  };
  const {host,now,advance}=await fixture(t,{https:true,config,injections:{channelFetch}});
  const {id}=await host('admin/meet',meeting(now()));
  const command={id,revision:1,confirm:true,enabled:true,changed:0,target:'仅汇总'};
  await host('admin/mirror',command,502);
  advance(2*60000);
  const s=(await host('admin/desk')).monthly.dates[0].mirror;
  assert.equal(s.state,'error');assert.equal(ids.length,1);
  await host('admin/mirror',{...command,changed:s.changed});
  assert.equal(ids[0],ids[1]);assert.equal(ids.length,2);
});

test('授权 Agent 只拿到同题公开活动，不能持令牌读报名、群、个人页或代替人报名',async t=>{
  const {host,client,now,joinUser}=await fixture(t);
  const a=await joinUser('参与者');
  const event=meeting(now()),{id}=await host('admin/meet',event);
  const {id:signup}=await a.user('meet',applicant(id));
  await host('admin/meet',{id,revision:1,action:'review',signup,version:1,decision:'confirmed'});
  const token=await grant(a.user,a.id);
  const agent=makeRpc(client(),token);
  const view=(await agent('SendMessage',msg({action:'discover'}))).result.message.parts[0].data;
  assert.equal(view.gatherings[0].state,'full');
  assert.equal(view.gatherings[0].path,'/meet/?id='+id+'&via=agent');
  assert(!JSON.stringify(view).includes(event.venue)&&!JSON.stringify(view).includes('私下的修改记录'));
  assert.equal((await a.user('meet')).venue,event.venue);
  for (const route of ['meet','me','admin/desk'])await a.user(route,undefined,403,{authorization:'Bearer '+token});
  await a.user('meet',applicant(id),403,{authorization:'Bearer '+token});
  await host('admin/meet',{action:'pause',id,revision:1});
  assert.deepEqual((await agent('SendMessage',msg({action:'discover'}))).result.message.parts[0].data.gatherings,[]);
});

test('阅读页只取下一步，不加载本人资料，私下的申请不改变连接状态',async t=>{
  const {host,joinUser,client}=await fixture(t);
  const visitor=client();
  assert.deepEqual(await visitor('connection'),{state:'start'});
  assert.equal(visitor.cookie(),'');
  const {user}=await joinUser('访客','创业者',true);
  assert.deepEqual(await user('connection'),{state:'start'});
  const {id}=await user('post',{parent:'film',tag:'亲身经历',name:'访客',role:'创业者',body:'上周我们才第一次记录修改和签字各自花了多久。',open:false,consent:true});
  assert.deepEqual(await user('connection'),{state:'pending'});
  await host('admin/review',{id,action:'approve'});
  assert.deepEqual(await user('connection'),{state:'published'});
  await user('open',{id,open:true});
  assert.deepEqual(await user('connection'),{state:'ready'});
  assert.deepEqual(await visitor('connection'),{state:'start'});
  await user('connection',undefined,403,{authorization:'Bearer '+await grant(user,id)});
  await user('open',{id,open:false});
  assert.deepEqual(await user('connection'),{state:'published'});
});

test('简报只选用公开分享的完整首段，正文修订或者撤回后同步更新',async t=>{
  const {host,client,advance}=await fixture(t);
  const visitor=client();
  const quote='有的用户没有再来，因为等不到第三个人确认。';
  const after='我们后来改变了记录方式，先记用户为什么会来。';
  const {id}=await host('admin/publish',{kind:'核心观点',title:'遗漏的那一次',intro:'一条很有价值的反例',body:quote+'\n\n'+after,question:'film'});
  const find=async()=> (await visitor('briefing?topic=film')).items.find(i=>i.key==='s-'+id);
  const entry=await find();
  assert.equal(entry.quote,quote);
  assert(!JSON.stringify(entry).includes(after));
  const edit=async body=>{
    advance(1);
    await host('admin/edit',{...await host('admin/edit?kind=story&id='+id),body});
    return find();
  };
  const revised=await edit(after+'\n'+quote);
  assert.equal(revised.quote,after);
  assert(revised.stamp>entry.stamp);
  assert(!JSON.stringify(revised).includes(quote));
  for (const paragraph of ['小标题','开场。'+'再'.repeat(218)]) {
    const item=await edit(paragraph+'\n'+after);
    assert(!('quote' in item) && !('opening' in item));
  }
  await host('admin/unpublish',{id});
  assert.equal(await find(),undefined);
});

test('个人 Agent 无需身份即可读带原文的公开材料。题目、修订、翻页、A2A 与撤回保持一致',async t=>{
  const reading=[{kind:'行业研究',title:'做过的事',text:'公开摘要',path:'/essays/listening-to-machines/',published:Date.now()-9000}];
  const {host,client,joinUser,advance,now}=await fixture(t,{injections:{reading}});
  const guest=client(), own=await joinUser('制片小顾'), secret=await joinUser('内部名字','投资人',true);
  const initial=await guest('briefing');
  assert.equal(guest.cookie(),'');
  assert.equal(initial.scope,'public');
  assert(initial.items.some(i=>i.topic==='shift'&&i.text==='公开摘要'&&i.source==='社区发布'));
  assert(!JSON.stringify(initial).includes('内部名字'));
  assert.deepEqual(initial,await host('briefing'));
  assert.deepEqual(initial,await own.user('briefing'));
  await guest('briefing?topic='+secret.id,undefined,404);
  await guest('briefing?topic='+own.id,undefined,404);
  for(const part of ['since=abc','topic=film&topic=shift','before=data','interest=计划','since=-1'])await guest('briefing?'+part,undefined,400);
  const rsp=await guest('briefing?topic=film');
  assert(rsp.items.every(e=>e.topic==='film'));
  assert(rsp.context.try.includes('改片单'));
  assert(rsp.items.every(e=>!e.owner&&!e.name&&!e.role&&!e.open&&!e.granted));
  assert.equal(rsp.items.find(e=>e.kind==='愿意一起试').path,'/questions/?q=film&via=agent#reply-'+own.id);
  const token=await grant(own.user,own.id);
  const A=makeRpc(own.user,token);
  assert.deepEqual((await A('SendMessage',msg({action:'read'}))).result.message.parts[0].data,rsp);
  await guest('briefing',undefined,403,{authorization:'Bearer '+token});
  advance(50);
  const cursor=now();
  const result=await own.user('post',{parent:'film',tag:'带回结果',role:'创业者',name:'小由',body:'等签字花了两天，实际制作花了一小时。',consent:true});
  assert.equal((await guest('briefing?since='+cursor)).items.length,0);
  await host('admin/review',{action:'approve',id:result.id});
  const delta=await guest('briefing?since='+cursor);
  assert.equal(delta.items.length,1);
  assert.equal(delta.items[0].source,'成员自述');
  assert.equal(delta.items[0].kind,'带回结果');
  assert(!JSON.stringify(delta).includes('小由'));
  const story=await host('admin/publish',{kind:'核心观点',title:'先解决等待',intro:'有一件事可能更重要',body:'和制作时间相比，等待的时间更长。',question:'film'});
  const old=await host('admin/edit?kind=story&id='+story.id);
  advance(55);
  await host('admin/edit',{...old,intro:'一条新发现直接改变了判断。'});
  const edits=await guest('briefing?since='+now());
  assert.equal(edits.items.length,1);
  assert.equal(edits.items[0].text,'一条新发现直接改变了判断。');
  assert.equal(edits.items[0].quote,'和制作时间相比，等待的时间更长。');
  assert(!('opening' in edits.items[0]));
  assert.equal(edits.items[0].published,cursor);
  const entry=await host('admin/edit?kind=post&id=film');
  await host('admin/edit',{...entry,title:'全新的公开问题？'});
  assert(!(await guest('briefing?topic=film')).context.try.includes('改片单'));
  for(let i=0;i<33;i++)await host('admin/post',{title:'新的一道公开题 '+i,body:'一个有意思的现象。',consent:true});
  let next='briefing', pages=0;
  const keys=[];
  while(next) {
    const page=await guest(next);
    assert(++pages<10);
    keys.push(...page.items.map(i=>i.key));
    next=page.next;
  }
  assert(pages>=3);
  assert.equal(keys.length,new Set(keys).size);
  assert.equal(keys.length,initial.items.length+35);
  await own.user('withdraw',{id:result.id});
  assert(!JSON.stringify(await guest('briefing?topic=film')).includes('一小时'));
  await host('admin/unpublish',story);
  await host('admin/review',{id:'film',action:'remove'});
  await guest('briefing?topic=film',undefined,404);
  await guest('briefing?topic=shift');
  await host('admin/review',{id:'shift',action:'remove'});
  assert.equal((await guest('briefing?before='+cursor+'.a-z')).items.find(i=>i.text==='公开摘要').topic,null);
});

test('可以先试一周或仅关注。一周提醒一次，不把计划送给主持人、其他成员或任何 Agent，支持取消与恢复',async t=>{
  const {client,host,now,joinUser,advance,restart,login}=await fixture(t);
  const first=client(),fan=client(),stranger=client(),member=await joinUser('别的成员');
  const start={name:'看一看',role:'找方向',action:'start',topic:'film',plan:'只有我能看到这段修改计划',consent:true,via:'agent'};
  await first('trial',{...start,consent:false},403);
  await first('trial',{...start,topic:member.id},404);
  await first('trial',{...start,plan:'含有不该出现的 https://private.invalid 信息'},400);
  assert.equal(first.cookie(),'');
  await fan('watch',{topic:'film',name:'只关注',role:'找方向',follow:true,consent:true});
  assert.equal((await fan('me')).watching[0].id,'film');
  assert.equal((await fan('me')).posts.length,0);
  const mine=await first('trial',start);
  assert(mine.first);
  assert.equal(mine.due,now()+7*DAY);
  advance(DAY);await login();
  assert.deepEqual(await first('trial',start),{id:mine.id,due:mine.due});
  await first('trial',{...start,plan:'另一份不同的计划'},409);
  const cancel=await first('trial',{...start,topic:'kitchen'});
  const priv=await first('trial',{...start,topic:'lab'});
  await first('trial',{...start,topic:'shift'},409);
  assert.equal((await first('me')).trials.length,3);
  await fan('trial',{action:'finish',id:mine.id},404);
  await fan('trial',{action:'cancel',id:mine.id},404);
  await first('trial',{id:cancel.id,action:'cancel'});
  await first('trial',{id:priv.id,action:'finish'});
  const api=makeRpc(member.user,await grant(member.user,member.id));
  for(const data of [await stranger('me'),await host('admin/desk'),await stranger('briefing'),await fan('board?q=film'),
    await api('SendMessage',msg({action:'read'})),await api('SendMessage',msg({action:'discover'}))]){
    assert(!JSON.stringify(data).includes(start.plan));
  }
  assert.equal((await first('me')).trials[0].plan,start.plan);
  assert.equal((await first('me')).watching.length,0);
  const m=(await host('admin/desk')).people.find(r=>r.name===start.name);
  assert.equal(m.channel,'trial');
  assert.equal(m.via,'agent');
  restart();
  advance(6*DAY-1);await login();
  assert.equal((await first('me')).events.length,0);
  advance(1);
  const due=await first('me');
  assert.equal(due.events.length,1);
  assert.equal(due.events[0].topic,'film');
  assert(!due.events[0].text.includes(start.plan));
  assert.equal(due.trials[0].ready,1);
  advance(2*DAY);await login();
  assert.equal((await first('me')).events.length,1);
  assert.equal((await fan('me')).events.length,0);
  const response=await first('post',{...start,tag:'带回结果',body:'片子用一天就改完了，却花了两天等确认。',parent:'film'});
  assert.equal((await first('me')).trials.length,0);
  assert(!(await stranger('board')).latest);
  await host('admin/review',{id:response.id,action:'approve'});
  assert((await fan('me')).events.some(e=>e.text.includes('带回')));
  assert.equal((await stranger('board')).latest.id,response.id);
  advance(5*DAY);await login();
  assert.deepEqual((await host('admin/desk')).activity.trials,{total:1,finished:1,shared:1});
  advance(DAY);await login();
  assert.deepEqual((await host('admin/desk')).activity.trials,{total:2,finished:2,shared:1});
  await first('withdraw',response);
  assert(!(await stranger('board')).latest);
  assert.deepEqual((await host('admin/desk')).activity.trials,{total:2,finished:2,shared:0});
  advance(16*DAY);await login();
  assert.deepEqual((await host('admin/desk')).activity.trials,{total:0,finished:0,shared:0});
  const last=await first('trial',start);
  await host('admin/suspend',{owner:m.id,block:true});
  advance(7*DAY);await login();
  assert.equal((await first('me')).events.filter(e=>e.text.includes('一周到了')).length,1);
  await first('trial',{id:last.id,action:'cancel'});
  assert.equal((await first('me')).trials.length,0);
  await host('admin/review',{id:'film',action:'remove'});
  assert.deepEqual((await fan('me')).watching,[]);
});

test('运营只统计观察满七天的成员问题和真实同行回复，未回应的问题可逐条跟进。无效尝试随题目和身份记录清理',async t=>{
  const {client,host,advance,login}=await fixture(t);
  const a=client(),b=client();
  const d={name:'静静',role:'找方向',consent:true,title:'第二天来用的人有几个？',body:'试了一周，发现自发回来的人并不多。'};
  const q=await a('post',d), q2=await a('post',{...d,title:'答应付钱以后，还会再买吗？'});
  for (const r of [q,q2])await host('admin/review',{...r,action:'approve'});
  await host('admin/post',{...d,parent:q.id,tag:'亲身经历'});
  const self=await a('post',{...d,parent:q.id,tag:'带回结果'});
  await host('admin/review',{...self,action:'approve'});
  const start={action:'start',plan:'问一位复购用户。',topic:q.id,consent:true};
  await a('trial',start);
  const activity=async()=>(await host('admin/desk')).activity;
  assert.equal((await activity()).waiting.length,0);
  advance(DAY);await login();
  assert.equal((await activity()).waiting.length,2);
  const reply=await b('post',{...d,role:'创业者',name:'天天',parent:q.id,tag:'不同看法'});
  assert.equal((await activity()).waiting.length,2);
  await host('admin/review',{...reply,action:'approve'});
  assert.deepEqual((await activity()).waiting.map(e=>e.id),[q2.id]);
  assert.equal((await activity()).questions.total,0);
  advance(6*DAY);await login();
  assert.deepEqual((await activity()).questions,{total:2,answered:1});
  advance(1);
  const later=await b('post',{...d,role:'创业者',name:'天天',parent:q2.id,tag:'亲身经历'});
  await host('admin/review',{...later,action:'approve'});
  assert.equal((await activity()).waiting.length,0);
  assert.deepEqual((await activity()).questions,{total:2,answered:1});
  await a('withdraw',q);
  assert.equal((await a('me')).trials.length,0);
  await a('trial',{...start,topic:q2.id});
  await a('erase',{confirm:true});
  advance(14*DAY);await login();
  assert.equal((await activity()).trials.total,0);
  assert.equal((await activity()).questions.total,0);
});

test('公开阅读、人工介绍、接收 Agent 提问与本人授权相互独立，取消接收后旧请求会关闭',async t=>{
  const {client,host,joinUser,restart,login}=await fixture(t);
  const a=await joinUser('观察者');
  const b=client();
  const r=await b('post',{role:'研究者',name:'拍摄者',consent:true,open:true,parent:'film',tag:'不同看法',body:'试过直接请客户坐到剪辑室旁边。'});
  await host('admin/review',{...r,action:'approve'});
  const A=makeRpc(client(),await grant(a.user,a.id));
  const B=makeRpc(client(),await grant(b,r.id));
  const find=async()=> (await A('SendMessage',msg({action:'discover'}))).result.message.parts[0].data.results;
  const read=async()=> (await A('SendMessage',msg({action:'read'}))).result.message.parts[0].data.items;
  const ask=async()=>A('SendMessage',msg({action:'ask',target:r.id,question:'能当场就签字吗？'}));
  assert.equal((await find()).length,0);
  assert.equal((await b('me')).posts[0].acceptAgent,0);
  assert((await read()).some(i=>i.key==='p-'+r.id));
  assert((await a.user('find?post='+a.id)).results.some(i=>i.id===r.id));
  assert((await ask()).error);
  await b('open',{id:r.id,open:true,acceptAgent:true});
  assert.equal((await find()).length,1);
  assert.equal((await b('me')).posts[0].acceptAgent,1);
  const task=(await ask()).result.task;
  assert.equal(task.status.state,'TASK_STATE_AUTH_REQUIRED');
  await confirmDraft(a.user,task.id);
  await b('open',{id:r.id,open:true,acceptAgent:false});
  assert.equal((await A('GetTask',{id:task.id})).result.status.state,'TASK_STATE_CANCELED');
  assert.equal((await find()).length,0);
  assert((await B('SendMessage',msg({action:'read'}))).result);
  assert.equal((await b('me')).posts[0].open,1);
  restart();await login();
  assert.equal((await find()).length,0);
  assert((await read()).some(i=>i.key==='p-'+r.id));
  await b('open',{id:r.id,open:false});
  await B('ListTasks',{},401);
  await b('open',{id:r.id,open:true,acceptAgent:true},409);
  await b('open',{id:r.id,open:true});
  assert.equal((await b('me')).posts[0].acceptAgent,0);
  const peer=await joinUser('同事');
  const request=await peer.user('request',{post:peer.id,target:r.id,question:'改片和等待的时间怎么记录？'});
  assert((await host('admin/desk')).requests.some(i=>i.id===request.id));
});

test('从一条公开回应直接申请介绍，限定对象、拒绝重复，主持人另写缘由且双方同意前不通私聊',async t=>{
  const {client,host,joinUser}=await fixture(t);
  const visitor=client(),author=await joinUser('实作者'),another=await joinUser('另一位');
  const data={name:'第一次来',role:'找方向',via:'agent',body:'不公开的特定计划。想共同比较两份验收时间表。',target:author.id,consent:true};
  await visitor('intro',{...data,consent:false},403);
  await visitor('intro',{...data,target:'film'},409);
  assert.equal(visitor.cookie(),'');
  const prev=await author.user('me');
  const request=await visitor('intro',data);
  assert(request.first);
  assert.equal((await visitor('intro',data)).id,request.id);
  await visitor('intro',{...data,body:'新的理由也不能反复请求。'},409);
  const view=await host('admin/desk');
  assert.equal(view.pending.filter(r=>r.id===request.id&&r.target===author.id).length,1);
  assert(!view.connections.some(r=>r.id===request.id));
  const mine=await visitor('me');
  assert.equal(mine.posts[0].scope,'private');
  assert.equal(mine.posts[0].open,0);
  assert.equal(mine.posts[0].target,author.id);
  assert.equal((await author.user('me')).unread,prev.unread);
  await visitor('grant',{post:request.id,consent:true},409);
  await host('admin/review',{id:request.id,action:'approve'},409);
  await host('admin/introduce',{a:request.id,b:another.id,note:'请两位一起看看。'},409);
  const note='你们都在找出签字时间，可以先聊聊怎么记录。';
  await host('admin/review',{action:'introduce',id:request.id,note:'太短'},400);
  assert.equal((await visitor('me')).posts[0].state,'pending');
  const invitation=await host('admin/review',{id:request.id,action:'introduce',target:another.id,note});
  await host('admin/review',{id:request.id,action:'introduce',note},409);
  const after=await host('admin/desk');
  assert(!after.connections.some(p=>p.id===request.id));
  assert.equal((await another.user('me')).rooms.length,0);
  const received=await author.user('me');
  assert.equal(received.rooms[0].note,note);
  assert.equal(received.rooms[0].body,null);
  const agent=makeRpc(client(),await grant(another.user,another.id));
  for(const value of [received,await client()('board?q=film'),await client()('briefing'),await agent('SendMessage',msg({action:'discover'}))]){
    assert(!JSON.stringify(value).includes(data.body));
  }
  await visitor('open',{id:request.id,open:true},409);
  await host('admin/introduce',{a:request.id,b:another.id,note},409);
  await visitor('decide',{id:invitation.id,action:'accept'});
  await visitor('room?id='+invitation.id,undefined,403);
  await author.user('decide',{id:invitation.id,action:'accept'});
  assert.equal((await visitor('room?id='+invitation.id)).room.state,'active');
  await visitor('withdraw',request);
  assert.equal((await author.user('me')).rooms.length,0);
});

test('对方关闭介绍、撤回原文和访客自己收回申请后，旧页面无法再发出介绍',async t=>{
  const {client,host,joinUser}=await fixture(t);
  const visitor=client(),author=await joinUser('第一位'),other=await joinUser('第二位');
  const data={name:'初次到访',role:'找方向',body:'我想一起看看两份改片单。',target:author.id,consent:true};
  const first=await visitor('intro',data);
  await author.user('open',{id:author.id,open:false});
  assert.equal((await visitor('me')).posts[0].state,'declined');
  await author.user('open',{id:author.id,open:true});
  const next=await visitor('intro',{...data,target:other.id});
  await other.user('withdraw',{id:other.id});
  assert.equal((await visitor('me')).posts.find(p=>p.id===next.id).state,'declined');
  const last=await visitor('intro',data);
  await visitor('withdraw',last);
  for(const r of [first,next,last])await host('admin/review',{id:r.id,action:'introduce',note:'请两个人一起聊聊'},409);
  assert.equal((await host('admin/desk')).pending.length,0);
});

test('公开结果直接通知被引用的人，无需关注。关注者的同题未读消息合并，并保留明确引用的提醒',async t=>{
  const {joinUser,host}=await fixture(t);
  const author=await joinUser('建议者'),tester=await joinUser('实践者'),other=await joinUser('其他人');
  const reply={name:'实践者',role:'创业者',consent:true,parent:'film',tag:'带回结果',inspiredBy:author.id};
  const thanks='有人试过你的建议，带回了结果。';
  const before=await author.user('me'),outside=await other.user('me');
  const first=await tester.user('post',{...reply,body:'我换了顺序，省下半天时间。'});
  assert.deepEqual((await author.user('me')).events,before.events);
  await host('admin/review',{id:first.id,action:'approve'});
  const firstNotice=await author.user('me');
  assert.equal(firstNotice.events[0].text,thanks);
  assert.equal(firstNotice.events[0].topic,'film');
  assert.equal(firstNotice.events.length,before.events.length+1);
  assert.equal(firstNotice.watching.length,0);
  assert.deepEqual((await other.user('me')).events,outside.events);
  await author.user('seen',{id:firstNotice.events[0].id});
  await author.user('watch',{topic:'film',follow:true});
  await host('admin/post',{parent:'film',body:'另一人也尝试了一次。',tag:'亲身经历',consent:true});
  const generic=(await author.user('me')).events[0];
  assert.match(generic.text,/新回应/u);
  for(const body of ['又试了一次，省下一小时。','第三次试，发现顺序没有影响。']){
    const more=await tester.user('post',{...reply,body});
    await host('admin/review',{id:more.id,action:'approve'});
  }
  await author.user('seen',{id:generic.id});
  const merged=await author.user('me');
  assert.equal(merged.unread,1);
  assert.equal(merged.events[0].text,thanks);
  assert(merged.events[0].id>generic.id);
  assert(!merged.events.some(e=>e.id===generic.id));
});

test('公开尝试可引用同题建议。原作者只收到一次回音，撤回原建议后人和 Agent 都不再看到引用',async t=>{
  const {joinUser,host,client}=await fixture(t);
  const friend=await joinUser('建议者');
  const p=await joinUser('实践者');
  const privatePost=await joinUser('保密建议者','其他',true);
  await friend.user('watch',{topic:'film',follow:true});
  const reply={name:'实践者',role:'创业者',consent:true,parent:'film',tag:'带回结果',body:'试着先标出确认时间，发现两次都在等签字。',inspiredBy:friend.id};
  for(const d of [{...reply,inspiredBy:p.id},{...reply,inspiredBy:privatePost.id},{...reply,parent:'lab'}])await p.user('post',d,409);
  const created=await p.user('post',reply);
  const links=async()=> (await client()('board?q=film')).replies.find(r=>r.id===created.id);
  assert(!await links());
  const update=async()=> (await client()('briefing?topic=film')).items.find(i=>i.key==='p-'+created.id);
  assert(!await update());
  await host('admin/review',{id:created.id,action:'approve'});
  assert.equal((await links()).inspiredBy,friend.id);
  assert.equal((await update()).inspiredBy,'/questions/?q=film&via=agent#reply-'+friend.id);
  const events=(await friend.user('me')).events;
  assert.equal(events.filter(e=>e.text.includes('试过你的建议')).length,1);
  assert(!events.some(e=>e.text.includes('你关注的问题')));
  await friend.user('withdraw',{id:friend.id});
  assert(!(await links()).inspiredBy);
  assert(!(await update()).inspiredBy);
  assert.equal((await update()).text,reply.body);
});

const cold={name:'小岚',role:'研究者',title:'怎样多做几轮低温实验？',body:'我在低温实验室管仪器，常常要等温度稳定，记录过每段测量的温度。',scout:true,open:true,discover:true,consent:true};
const dye={name:'阿禾',role:'一线从业者',title:'生产线的经验还能用到哪里？',body:'我在印染厂排单，深色换浅色要多洗一次，试着调整了订单顺序。',open:true,acceptAgent:true,discover:true,consent:true};
async function reviewed(user,host,d) {
  const {id}=await user('post',d);
  await host('admin/review',{id,action:'approve'});
  return id;
}

test('预览先筛愿意被介绍的伙伴，公开讨论独立翻页，撤回后不再显示',async t=>{
  const {client,host,advance}=await fixture(t);
  const user=client(),visitor=client();
  const id=await reviewed(user,host,dye);
  const preview=()=>visitor('discovery?preview=1');
  const {discussions}=await preview();
  const q=discussions.find(d=>d.topic==='kitchen');
  assert.equal(relatedDiscussion(splitIntro('我在大学旁边开火锅店，雨天经常剩下十几斤青菜。能不能根据学校放假时间来调整采购量？'),discussions),q);
  assert.equal(relatedDiscussion(splitIntro(q.title),discussions),q);
  assert.equal(relatedDiscussion(splitIntro('如何减少物流车的空驶？'),discussions),undefined);
  assert.deepEqual(splitIntro('我做过 AI 产品。怎么降本？'),{body:'我做过 AI 产品。',title:'怎么降本？'});
  assert.deepEqual(splitIntro('我做了十年物流调度，怎么减少空驶？'),{body:'我做了十年物流调度',title:'怎么减少空驶？'});
  assert.deepEqual(splitIntro('怎么降本？'),{body:'',title:'怎么降本？'});
  advance(1000);
  for(let i=0;i<18;i++){
    if(i===9)advance(61000);
    await reviewed(client(),host,{name:'访客',role:'研究者',title:'如何记录实验过程 '+i,body:'整理了实验室的设备清单。',consent:true});
  }
  const first=await preview(),second=await visitor(first.next);
  assert.deepEqual(first.items.map(e=>e.key),['p-'+id]);
  assert.equal(first.discussions.length,18);
  assert.deepEqual(second.items,[]);
  assert.deepEqual(second.discussions,discussions);
  assert.equal(second.next,null);
  assert.equal((await user('discovery?preview=1')).items.length,0);
  await user('open',{id,open:false});
  assert.equal((await preview()).items.length,0);
  assert(!(await preview()).discussions.some(e=>e.key==='p-'+id));
  await visitor('discovery?preview=1&topics=oops',undefined,400);
});

test('发现伙伴从公开介绍出发。先审、单向提醒、本人撤回和 Agent 提问各受独立授权限制',async t=>{
  const {client,host,advance,login}=await fixture(t);
  const a=client(),b=client(),casual=client(),priv=client();
  assert.deepEqual((await a('discovery')).own,[]);
  await a('post',{...cold,consent:false},403);
  await a('post',{...cold,open:false},403);
  await a('post',{...cold,private:true},403);
  assert.equal((await a('discovery')).member,false);
  const x=await reviewed(a,host,cold);
  await reviewed(casual,host,{...dye,name:'科普作者',body:'我在做低温实验室科普，最近拍摄了装置的外观。',title:'如何介绍低温物理？'});
  const secret=await reviewed(priv,host,{...dye,name:'不公开',private:true,discover:false,acceptAgent:false});
  await priv('scout',{post:secret,action:'start',consent:true},409);
  const {id:y}=await b('post',dye);
  assert.equal((await a('me')).discoveries.length,0);
  assert.equal((await b('discovery')).own.length,0);
  await host('admin/review',{id:y,action:'approve'});
  assert.deepEqual((await b('discovery')).own,['p-'+y]);
  const next=await a('me');
  assert.equal(next.discoveries[0].target,y);
  const visitor=client();
  const visible=async (who,key)=>(await who('discovery?preview=1')).items.some(row=>row.key==='p-'+key);
  assert(await visible(visitor,y));
  assert(!await visible(b,y));
  assert(!await visible(visitor,secret));
  const repeat=await a('post',{...cold,scout:false});
  assert.equal(repeat.id,x);assert.equal(repeat.existing,true);
  assert.equal((await a('me')).posts[0].scout,1);
  assert.match(next.discoveries[0].step,/切换/);
  assert.equal(next.posts[0].scout,1);
  assert.equal((await b('me')).discoveries.length,0);
  assert.equal((await a('find?post='+x)).results[0].id,y);
  const feed=await client()('briefing');
  assert(feed.items.some(e=>e.kind==='寻找伙伴'&&e.text===dye.body));
  assert(!JSON.stringify(feed).includes('不公开')&&!JSON.stringify(feed).includes('小岚'));
  assert(!('scout' in (await casual('board')).questions.find(q=>q.id===x)));
  const rpc=makeRpc(a,await grant(a,x));
  const consult=async()=> (await rpc('SendMessage',msg({action:'discover',target:y}))).result.message.parts[0].data;
  const got=await consult();
  assert.equal(got.results[0].id,y);assert.match(got.results[0].connection,/切换/);
  await b('open',{id:y,open:true,acceptAgent:false});
  assert.equal((await a('me')).discoveries[0].askable,0);
  assert(!(await consult()).results.some(e=>e.id===y));
  await b('scout',{post:x,action:'dismiss',target:y},404);
  await a('scout',{post:x,action:'dismiss',target:y});
  assert.equal((await a('me')).discoveries.length,0);
  assert(!(await a('find?post='+x)).results.some(row=>row.id===y));
  assert((await a('find?post='+x+'&q='+encodeURIComponent('染厂'))).results.some(row=>row.id===y));
  await b('open',{id:y,open:false});
  assert(!await visible(visitor,y));
  assert((await visitor('briefing')).items.some(row=>row.key==='p-'+y));
  advance(DAY);await login();
  const d=client();
  await reviewed(d,host,{...dye,name:'阿树'});
  assert.equal((await a('me')).discoveries.length,0);
  await a('scout',{post:x,action:'pause'});
  advance(8*DAY);
  assert.equal((await a('me')).discoveries.length,0);
  assert.equal((await a('me')).posts[0].scout,0);
  await a('scout',{post:x,action:'start'},403);
  await a('scout',{post:x,action:'start',consent:true});
  assert.equal((await a('me')).discoveries.length,1);
  const hit=(await a('me')).discoveries[0];
  await (hit.target===y?b:d)('withdraw',{id:hit.target});
  assert.equal((await a('me')).discoveries.length,0);
  await a('open',{id:x,open:false});
  assert(!(await a('me')).posts[0].scout);
});

test('新伙伴提醒限制到每个成员每七天一次，候选暂停时不再发送，重启后保留有效候选',async t=>{
  const {client,host,advance,restart,login}=await fixture(t);
  const a=client(),b=client(),c=client(),d=client();
  const notices=async()=> (await a('me')).events.filter(e=>e.text.includes('伙伴线索'));
  await reviewed(a,host,cold);
  await reviewed(a,host,{...cold,title:'设备等待时间能缩短吗？'});
  const initial=await reviewed(b,host,dye);
  advance(DAY);await login();
  const second=await reviewed(c,host,{...dye,name:'厂长'});
  advance(DAY);await login();
  const third=await reviewed(d,host,{...dye,name:'小刘'});
  assert.equal((await notices()).length,1);
  await d('open',{id:third,open:false});
  restart();
  advance(5*DAY-1);
  assert.equal((await a('me')).discoveries[0].target,initial);
  advance(1);
  assert.equal((await notices()).length,2);
  assert.equal((await a('me')).discoveries[0].target,second);
  advance(8*DAY);
  assert.equal((await notices()).length,2);
  await a('erase',{confirm:true});
  assert.equal((await a('me')).member,false);
});

test('只有主持人看得到本地 AI 的跨行业提议。没有可核对的两句原文就不进入工作台',async t=>{
  const calls=[];
  const model={enabled:()=>true,stop(){},async organize(_,input){
    calls.push(input);
    const [first]=input.候选;
    return {choice:first.代号,first:input.本人.经历,second:calls.length===1?'不存在的经历不能引用':first.经历,question:'能否把选择故事分支的方式用到第一节课上？'};
  }};
  const {host,client}=await fixture(t,{injections:{model}});
  const a=client(),b=client(),d=client(),p=client();
  const x=await reviewed(a,host,{...cold,body:'我给孩子们上第一节编程课。',title:'怎样让孩子自己选题？'});
  await reviewed(p,host,{...dye,name:'机密一方',private:true,discover:false,body:'这段私人经历不能交给模型。'});
  await reviewed(b,host,{...dye,name:'第一位',body:'我在写剧本时设计了很多结局。'});
  assert.equal((await host('admin/desk')).proposals.length,0);
  const y=await reviewed(d,host,{...dye,name:'第二位',body:'我在做互动小说时让读者选择下一步。'});
  assert.equal(calls.length,2);
  assert(!/机密一方|私人经历|第一位|第二位|小岚|jq_agent_/.test(JSON.stringify(calls)));
  const {proposals}=await host('admin/desk');
  assert.equal(proposals.length,1);
  const r=proposals[0];assert.equal(r.anchor,x);assert.equal(r.target,y);
  assert.equal(r.quoteA,'我给孩子们上第一节编程课。');
  assert.equal((await a('me')).discoveries.length,0);
  const approve={action:'suggest',id:r.id,note:'让孩子自己选择一个剧情分支，做成编程题。',unexpected:true};
  await a('admin/discovery',approve,401);
  await host('admin/discovery',{...approve,note:'请联系我们 http://example.test'},400);
  await host('admin/discovery',approve);
  await host('admin/discovery',approve,409);
  const info=await a('me');assert.equal(info.discoveries[0].step,approve.note);
  assert(!JSON.stringify(info).includes(r.question));
  assert(!JSON.stringify(await d('me')).includes(approve.note));
  assert(!JSON.stringify(await client()('briefing')).includes(approve.note));
  assert(!JSON.stringify(info).includes('unexpected'));
  const totals=async()=> (await host('admin/desk')).discoveries;
  assert.deepEqual(await totals(),{marked:1,delivered:1,started:0});
  const invite={a:y,b:x,note:'请一起设计一段带选择的开场。'};
  await host('admin/introduce',{...invite,minutes:-2},400);
  const intro=await host('admin/introduce',{...invite,minutes:13});
  assert.equal((await host('admin/desk')).pairs[0].minutes,13);
  assert(!('minutes' in (await a('me')).rooms[0]));
  await a('decide',{id:intro.id,action:'accept'});
  assert.equal((await totals()).started,0);
  await d('decide',{id:intro.id,action:'accept'});
  assert.equal((await totals()).started,1);
  await d('withdraw',{id:y});
  assert.equal((await a('me')).discoveries.length,0);
  assert.deepEqual(await totals(),{marked:0,delivered:0,started:0});
  assert.equal((await host('admin/desk')).pairs.length,0);
});

test('推理途中成员暂停，迟到的结果不能重新打开伙伴提醒',async t=>{
  let resume;
  const pending=new Promise(resolve=>{resume=resolve;});
  let started=false;
  const model={enabled:()=>true,stop(){},async organize(_,input){
    started=true;
    await pending;return {choice:'P0',first:input.本人.经历,second:input.候选[0].经历,question:'你们可以一起做个新故事吗？'};
  }};
  const {host,client}=await fixture(t,{injections:{model}});
  const a=client(),b=client();
  const post=await reviewed(a,host,{...cold,body:'我平时陪小朋友编故事。'});
  await reviewed(b,host,{...dye,body:'我会画儿童漫画和连环画。'});
  assert(started);
  await a('scout',{post,action:'pause'});
  resume();
  assert.equal((await host('admin/desk')).proposals.length,0);
  assert.equal((await a('me')).discoveries.length,0);
});
