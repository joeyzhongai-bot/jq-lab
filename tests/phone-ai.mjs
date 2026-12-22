// Run with node tests/phone-ai.mjs. Only synthetic input, a temporary LAN port and a disposable demo store.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const lan=Object.values(networkInterfaces()).flat().find(n=>n.family==='IPv4'&&!n.internal&&
  /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/u.test(n.address));
assert(lan,'请先连接可信的局域网。');
const {PATH,JOEY_GGUF,JOEY_LLAMA_BIN}=process.env;
const tmp=mkdtempSync(join(tmpdir(),'jq-phone-ai-'));
const child=spawn(process.execPath,['server/index.mjs','--demo','--local-ai','--port','0'],{
  env:{PATH,HOME:tmp,JOEY_GGUF,JOEY_LLAMA_BIN,JOEY_DEMO_DIR:join(tmp,'demo')},stdio:['ignore','pipe','inherit']
});

function client(origin){
  let cookie='';
  return async(path,data,token,expected=200)=>{
    const headers={origin,cookie,'content-type':'application/json','x-jq-action':'1'};
    if(token)headers.authorization='Bearer '+token;
    const res=await fetch(origin+'/api/'+path,{method:data?'POST':'GET',headers,redirect:'error',
      body:JSON.stringify(data),signal:AbortSignal.timeout(110000)});
    const json=await res.json();
    assert.equal(res.status,expected,path+' '+(json.error||res.status));
    if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
    return json;
  };
}
try {
  const port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('手机预览启动超时。')),10000);
    child.once('exit',()=>{clearTimeout(timer);reject(Error('演示服务提前退出。'));});
    child.stdout.on('data',chunk=>{
      const hit=String(chunk).match(/http:\/\/127\.0\.0\.1:(\d+)\//u);
      if(hit){clearTimeout(timer);resolve(Number(hit[1]));}
    });
  });
  assert(port>0&&port!==4377&&port!==4378);
  const mac=client('http://127.0.0.1:'+port);
  const phone=client('http://'+lan.address+':'+port);
  const status=await phone('lab/status'),talk=await phone('talk/status');
  assert(status.demo&&talk.demo&&!status.mail&&talk.model&&!talk.bookingOpen);
  assert.equal((await phone('lab/admin')).local,false);
  await phone('lab/admin/letters',undefined,undefined,401);
  await mac('lab/admin/login',{});
  const project='我在大学旁边开火锅店，想用天气预报调整蔬菜采购量。';
  let turn=await phone('talk/start',{project});
  const token=turn.token;
  const answers=['雨天晚上经常剩十几斤青菜，附近学校放假时又不一样。','我整理了两个月的采购记录，准备把上课日和假期分开。','我想请教做客流预测的人。'];
  for(const [index,answer] of answers.entries()){
    assert.equal(turn.source,'model','第 '+(index+1)+' 轮未用真实模型');
    assert(turn.question);
    if(index===1)assert.doesNotMatch(turn.question,/减少|增加/u);
    console.log('AI 追问',index+1,turn.question);
    turn=await phone('talk/answer',{index,answer},token);
  }
  assert(turn.brief.includes(project)&&!turn.booking);
  assert.deepEqual((await mac('lab/admin/letters')).entries,[]);
  const name='小蓝',brief='我想对照校历和采购记录，估计学校放假时要备多少菜。';
  await phone('talk/share',{name,email:'demo@example.invalid',brief,consent:true},token);
  const {entries}=await mac('lab/admin/letters');
  assert.deepEqual(entries.map(e=>e.brief),[brief]);
  assert.equal(readdirSync(join(tmp,'demo','letters')).length,1);
  await phone('talk/end',{},token);
  console.log('提交前收件箱为空，Mac 端只收到确认后的文字。');

  const venue='虚构场馆四楼';
  const {id}=await mac('lab/admin/meet',{action:'publish',consent:true,title:'短片验收在等谁？',
    intro:'请带一次改片的经历。',city:'测试城',venue,capacity:10,minutes:90,question:'film',
    time:new Date(Date.now()+3*86400000+28800000).toISOString().slice(0,16)});
  const body='我把两版短片的确认时间放到同一张表里，发现等待签字花了四天，返工只用了半天。';
  const {id:signup}=await phone('lab/meet',{id,action:'apply',revision:1,name,role:'创业者',body,consent:true,ai:true});
  const deadline=Date.now()+100000;
  let state;
  do {
    await delay(500);
    state=await phone('lab/meet?id='+id);
  } while(state.signup.waiting&&Date.now()<deadline);
  assert.equal(state.signup.source,'model','真实模型未完成报名摘录');
  assert(state.signup.excerpt&&body.includes(state.signup.excerpt));
  assert.equal(state.signup.state,'applied');
  assert(!state.venue);
  const applicant=(await mac('lab/admin/desk')).monthly.dates[0].signups.find(s=>s.id===signup);
  assert.equal(applicant.quote,state.signup.excerpt);
  await mac('lab/admin/meet',{action:'review',id,signup,version:applicant.revision,revision:1,decision:'confirmed'});
  const result=await phone('lab/meet?id='+id);
  assert.equal(result.signup.state,'confirmed');
  assert.equal(result.venue,venue);
  console.log('手机报名、模型摘录、Mac 审核和手机查看席位与地址通过。');
} finally {
  if(child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill('SIGTERM');await exit;}
  rmSync(tmp,{recursive:true,force:true});
}
