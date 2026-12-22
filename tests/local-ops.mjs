// Optional, real local inference on synthetic data. No provider, account or event is contacted.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {localModel} from '../server/model.mjs';
import {settings} from '../server/storage.mjs';
import {openDatabase} from '../server/community/database.mjs';
import {manageMeet,participate,meetDesk} from '../server/community/meetings.mjs';
import {screeners} from '../server/community/conversations.mjs';
import {prepare,findPeople} from '../server/community/operations.mjs';
import {post,moderate} from '../server/community/posts.mjs';
import {DAY} from '../server/community/common.mjs';

const model=localModel(settings());
assert(model.enabled(),'请先指定本地 JOEY_GGUF 模型文件。');
const dir=mkdtempSync(join(tmpdir(),'jq-llm-check-'));
const c=openDatabase({JOEY_DATA_DIR:dir},Date.now);
c.notify=()=>{};
const owner='demo',name='样本甲',role='研究者';
try {
  c.run('INSERT INTO members(id,name,role,created) VALUES(?,?,?,?)',owner,name,role,Date.now());
  const body='我复盘了三次短片验收。客户两次改了字幕，一次要求重做最后一帧。三次都在等人签字。';
  const entry=post(c,{name,role,body,consent:true,tag:'亲身经历',parent:'film'},owner);
  moderate(c,{id:entry.id,action:'approve'});
  const {id}=manageMeet(c,{action:'publish',time:new Date(Date.now()+3*DAY+28800000).toISOString().slice(0,16),
    capacity:10,minutes:90,city:'测试城',venue:'虚构场馆四楼',title:'短片验收在等谁？',intro:'请带一次改片的经历。',question:'film',consent:true});
  const text='我把两版短片的确认时间放到同一张表里，发现等待签字花了四天，返工只用了半天。';
  const signup=participate(c,owner,{action:'apply',id,revision:1,body:text,consent:true,ai:true});
  const screen=screeners(c,model);
  assert(screen(signup.id));
  const start=Date.now();
  let state;
  do {
    await delay(350);
    state=meetDesk(c).dates[0].signups[0];
  } while(state.source!=='model'&&Date.now()-start<100000);
  console.log('本地提问',state.source,state.quote,state.question);
  assert.doesNotMatch(state.question,/哪位|谁|拖沓|责任人|姓名|客户名/u);
  assert.equal(state.source,'model');assert(text.includes(state.quote));
  const found=await findPeople(c,{owners:[owner],query:'实际验收过短片的经历'},model);
  console.log('公开原话',found.source,found.matches[0]?.quote);
  assert.equal(found.source,'model');assert(found.matches[0]?.quote&&body.includes(found.matches[0].quote));
  for(const mode of ['compose','notice','brief']){
    const r=await prepare(c,{id,mode,question:'film',kind:'prepare',revision:1},model);
    console.log(mode,r.source,r.value);
    assert.equal(r.source,'model');
    assert(!JSON.stringify(r.value).includes('虚构场馆'));
    if(mode==='brief'){assert(r.value.evidence.includes(body));assert.match(r.value.counter,/还缺反例/u);}
  }
} finally {
  c.stopped=true;model.stop();c.close();rmSync(dir,{recursive:true,force:true});
}
