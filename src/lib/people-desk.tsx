import { useState } from 'preact/hooks';
import { roles } from '../utils/community.mjs';
import { api,qUrl,when } from './lab';
import { Action,Form } from './ui';
import { meetUrl,seatText,viaText } from './meeting';
import { before,type OpsData,type Person,type Refresh,type Meeting } from './ops';

const entrance:Record<string,string>={discover:'自我介绍',question:'提问',reply:'回应',private:'私下申请',apply:'线下报名',follow:'见面提醒',trial:'试一周',watch:'关注问题',intro:'申请介绍'};
type Match={owner:string;post:string;quote:string};
type Found={source:string;matches:Match[];considered:number};
export function PeopleDesk({data,event:e,choose,refresh}:{data:OpsData;event?:Meeting;choose:(ids:string[])=>void;refresh:Refresh}) {
  const [q,search]=useState(''),[stage,setStage]=useState(''),[role,setRole]=useState(''),[via,setVia]=useState('');
  const [found,setFound]=useState<Found>();
  const [picked,set]=useState<string[]>([]);
  const [limit,show]=useState(24);
  const clear=()=>{setFound(undefined);show(24);set([]);};
  const criteria:Record<string,(p:Person)=>boolean>={
    '寻找伙伴':p=>p.posts.some(r=>r.tag==='寻找伙伴'&&r.open),'订阅见面消息':p=>!!p.following,'愿意被介绍':p=>p.posts.some(r=>r.open),'有不同看法':p=>p.posts.some(r=>r.tag==='不同看法'),
    '带回过结果':p=>p.posts.some(r=>r.tag==='带回结果')||p.meetings.some(m=>m.returned),'已到过场':p=>p.meetings.some(m=>m.attended),
    '私下申请':p=>!!p.applied,'本期已报名':p=>p.meetings.some(m=>m.id===e?.id),'见过伙伴':p=>!!p.introductions,
  };
  const base=data.people.filter(p=>(!stage || criteria[stage](p)) && (!role||role===p.role) && (!via||(p.via||'site')===via)
    && [p.name,p.city,p.role,...p.posts.flatMap(r=>[r.topic,r.tag,r.body,...r.themes]),...p.meetings.flatMap(m=>[m.city,m.title])]
      .join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  const evidence=(p:Person)=>found?.matches.find(h=>h.owner===p.id&&p.posts.some(r=>(r.parent||r.id)===h.post&&r.body.includes(h.quote)));
  const list=found?base.filter(p=>evidence(p)):base;
  const eligible=(p:Person)=>!!e && before(e) && !p.suspended && p.following && !p.meetings.some(m=>m.id===e.id);
  const available=list.filter(eligible);
  const selected=available.filter(p=>picked.includes(p.id)).map(p=>p.id);
  return <section class="stack">
    <h2>成员与经历 · {data.people.length}</h2>
    <p class="small muted">按本站身份汇总。检索公开回应、参与记录和自报城市。私下申请只显示进度，来信不合并。</p>
    <div class="twins">
      <input type="search" value={q} placeholder="称呼、城市、问题或原话" aria-label="查找成员" onInput={x=>{clear();search(x.currentTarget.value);}}/>
      <select aria-label="按身份筛选" value={role} onChange={x=>{clear();setRole(x.currentTarget.value);}}>
        <option value="">全部身份</option>{roles.map(r=><option>{r}</option>)}
      </select>
      <select aria-label="按进展筛选" value={stage} onChange={x=>{clear();setStage(x.currentTarget.value);}}>
        <option value="">全部进展</option>{Object.keys(criteria).map(v=><option>{v}</option>)}
      </select>
      <select aria-label="按首次来源筛选" value={via} onChange={x=>{clear();setVia(x.currentTarget.value);}}>
        <option value="">首次来源</option>{Object.entries(viaText).map(([v,k])=><option value={v}>{k}</option>)}
      </select>
    </div>
    <Form label={data.channels.ai?'让 AI 找原话':'匹配公开原话'} waiting="核对原文…" kind="outline"
      after={found&&<button class="link" type="button" onClick={clear}>清除结果</button>}
      submit={async v=>{
        set([]);const result=await api<Found>('admin/find',{query:v.ask,owners:base.slice(0,600).map(p=>p.id)});setFound(result);
      }}>
      <label class="field">想找哪种亲历者？
        <input name="ask" required minLength={2} maxLength={150} placeholder="比如，亲自验收过片子，改过多版的人"/>
      </label>
    </Form>
    {found&&<p role="status" class="small muted">{found.source==='model'?'本地 AI 检索，原句已比对':'按关键词和共同问题匹配'} · 核对 {found.considered} 条公开原文。只列直接相关的经历。</p>}
    <div class="between rule"><b>符合条件 · {list.length}</b>
      {!!available.length&&<button type="button" class="link" onClick={()=>set(selected.length===available.length?[]:available.map(p=>p.id))}>
        {selected.length===available.length?'取消选择':'选中可邀请的 '+available.length+' 人'}
      </button>}
    </div>
    {!!e&&before(e)&&<div class="small muted">可邀请已订阅且尚未报名的人。本期 · {e.title}
      {!!selected.length&&<div><button class="solid" type="button" onClick={()=>choose(selected)}>预览给 {selected.length} 人的邀请</button></div>}</div>}
    {!list.length&&<p class="empty">{data.people.length?'当前没有对应记录。':'成员在本站提问、报名或订阅后，第一条记录会出现在这里。'}</p>}
    <div>{list.slice(0,limit).map(p=>{
      const hit=evidence(p);
      return <article key={p.id} class="entry">
        <div class="between">
          <h3>{p.name} · {p.role}</h3>
          {!!eligible(p)&&<label class="check"><input type="checkbox" checked={selected.includes(p.id)}
            onChange={x=>set(x.currentTarget.checked?[...selected,p.id]:selected.filter(id=>id!==p.id))}/> 选中</label>}
        </div>
        <div class="caption">
          <span>{when(p.created)} · {viaText[p.via||'site']} · {entrance[p.channel||'']||'参与'}</span>
          {!!p.city&&<span>意向 · {p.city}</span>}
          <span>{p.posts.length} 条公开内容</span><span>{p.introductions} 次双向确认</span>
          {!!p.applied&&<span>有私下申请</span>}{!!p.suspended&&<span>已暂停</span>}
        </div>
        {hit?<p class="quote">{hit.quote} <a class="inline" href={qUrl(hit.post)}>核对原文</a></p>:
          !!p.posts.length&&<p class="words small">{p.posts[0].body.slice(0,130)}{p.posts[0].body.length>130?'…':''}</p>}
        <details class="fold">
          <summary>查看参与记录</summary>
          {p.posts.map(r=><div class="quote" key={r.id}>
            <a href={qUrl(r.parent||r.id)} class="inline">{r.topic}</a><p>{r.body}</p>
            <p class="small muted">{r.tag}　{r.themes.join(' · ')}　{r.open?'愿意被介绍':''}</p>
          </div>)}
          {p.meetings.map(m=><p class="small" key={m.id}><a href={meetUrl(m.id)} class="inline">{m.title}</a> · {m.returned?'带回结果':m.attended?'已到场':seatText[m.state]}</p>)}
          {p.following?<p class="small muted">已订阅见面消息</p>:<p class="small muted">未订阅新场次通知</p>}
          {!!p.posts.length&&!p.suspended&&<Action confirm={p.fast?'恢复逐条审核？':'确认允许此人今后发布普通回应？敏感内容和新问题仍需审核。'}
            run={async()=>{await api('admin/fast',{owner:p.id,allow:!p.fast});await refresh();}}>{p.fast?'恢复逐条审核':'允许普通回应直发'}</Action>}
          {!p.suspended&&<div><Action kind="link danger" confirm={'暂停 '+p.name+' 的参与权限？这会删除报名、订阅和深聊记录，结束配对和 Agent 授权。恢复权限不会恢复这些记录。'}
            run={async()=>{await api('admin/suspend',{owner:p.id,block:true});await refresh();}}>暂停参与</Action></div>}
        </details>
      </article>;
    })}</div>
    {limit<list.length&&<button class="link" onClick={()=>show(limit+30)}>再看一批</button>}
  </section>;
}
