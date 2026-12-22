// Opt-in, loopback-only smoke test. All members and text below are invented.
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {settings} from '../server/storage.mjs';
import {localModel} from '../server/model.mjs';
import {openDatabase} from '../server/community/database.mjs';
import {post,moderate} from '../server/community/posts.mjs';
import {explorer,myDiscoveries,reviewDiscovery,suggestedPairs} from '../server/community/discovery.mjs';

const model=localModel(settings());
assert(model.enabled(),'需要可用的本地模型。');
const dir=mkdtempSync(join(tmpdir(),'jq-lab-encounter-'));
const c=openDatabase({JOEY_DATA_DIR:dir},Date.now);
const notices=[];
c.notify=(owner,text)=>notices.push([owner,text]);
let calls=0;
let ready;
const finished=new Promise(resolve=>{ready=resolve;});
c.explore=explorer(c,{enabled:model.enabled,async organize(...args){
  calls++;
  try{return await model.organize(...args);}finally{setImmediate(ready);}
}});
function add(owner,title,body,watch) {
  const info={name:owner,role:'一线从业者',consent:true,open:true,discover:true,scout:watch,title,body};
  c.run('INSERT INTO members(id,name,role,created) VALUES(?,?,?,?)',owner,owner,info.role,c.now());
  const {id}=post(c,info,owner);
  c.transaction(()=>moderate(c,{id,action:'approve'}));
  return id;
}
try{
  const a=add('客人甲','怎样在不松开双手时翻页？','我在手工装配时，两只手都得扶着零件。每翻一页电子图纸都得请同事帮忙。',true);
  const b=add('客人乙','演奏以外，哪里还需要这件小工具？','我演奏大提琴时两只手都忙着，就接了个蓝牙脚踏板，用脚给电子乐谱翻页。',false);
  let timer;
  await Promise.race([finished,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('等待模型超时')),115000);})]).finally(()=>clearTimeout(timer));
  assert.equal(calls,1);
  assert.equal(myDiscoveries(c,'客人甲').length,0);
  const pairs=suggestedPairs(c);
  if(!pairs.length){
    console.log('本地模型本次未给出合规候选。未推送。');
    process.exitCode=2;
  }else{
    const [s]=pairs;
    assert.equal(s.anchor,a);assert.equal(s.target,b);
    assert(c.one('SELECT body FROM posts WHERE id=?',a).body.includes(s.quoteA));
    assert(c.one('SELECT body FROM posts WHERE id=?',b).body.includes(s.quoteB));
    console.log('本地模型 · 经历原句核对通过 · 仅供主持人审阅',s.question);
    c.transaction(()=>reviewDiscovery(c,{id:s.id,action:'suggest',note:'可以先用两页纸样试试脚踏翻页，看看是否影响装配动作。'}));
    assert.equal(myDiscoveries(c,'客人甲')[0].target,b);
    assert.deepEqual(myDiscoveries(c,'客人乙'),[]);
    assert.equal(notices.filter(([,text])=>text.includes('伙伴线索')).length,1);
    console.log('本地模型 · 主持人确认建议后，仅已订阅一方得到线索');
  }
}finally{
  c.stopped=true;
  model.stop();
  c.close();
  rmSync(dir,{recursive:true,force:true});
}
