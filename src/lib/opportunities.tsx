import { useState } from 'preact/hooks';
import { api,qUrl,when,type Fields } from './lab';
import { Action, Arrow, Form, TextArea } from './ui';

export type Signal={id:string;title:string;replies:number;results:number;counters:number;offers:number;roles:string[];themes:string[]};
export type Review={id:string;title:string;sources:string[];evidence:string;counter:string;plan:string;status:string;changed:number};
type Props={signals:Signal[];reviews:Review[];refresh:()=>Promise<void>};
export function Opportunities({signals,reviews,refresh}:Props) {
  const [editing,edit]=useState<Review|null>();
  const [source,select]=useState('');
  const [more,toggle]=useState(false);
  const start=(q:string)=>{select(q);edit(null);window.scrollTo({top:0,behavior:'instant'});};
  async function log(v:Fields,f:HTMLFormElement) {
    const sources=new FormData(f).getAll('sources');
    await api('admin/log',{...v,id:editing?.id,changed:editing?.changed,sources});
    edit(undefined);await refresh();
    requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'instant'}));
  }
  const all=signals.slice().sort((a,b)=>b.results-a.results||b.counters-a.counters||b.offers-a.offers);
  return <>
    <h2>哪些问题值得再看？</h2>
    <p class="small muted">只看公开问题。先看带回的结果和反例，再看谁愿意一起试。同一人可以多次回应，条数只供查找。</p>
    {editing!==undefined?<section class="notice">
      <Form label="记在工作台" submit={log} after={<button class="link" type="button" onClick={()=>edit(undefined)}>取消</button>}>
        <label class="field">你想验证的判断<input name="title" minLength={5} maxLength={140} required defaultValue={editing?.title||''} placeholder="哪两件事可能有同一个原因？"/></label>
        <div class="references">
          <b>选 1 至 3 个公开问题</b>
          {all.map(q=><label key={q.id} class="check"><input name="sources" type="checkbox" value={q.id}
            defaultChecked={editing?editing.sources.includes(q.id):q.id===source}/>{q.title}</label>)}
        </div>
        <TextArea optional name="evidence" label="一手依据" rows={3} max={900} initial={editing?.evidence} placeholder="谁付出了什么代价？有没有人在用、在付费？"/>
        <TextArea optional name="counter" label="反例" rows={2} max={900} initial={editing?.counter} placeholder="什么情况会让你改主意？"/>
        <TextArea name="plan" label="下一步" min={3} rows={2} max={500} initial={editing?.plan} placeholder="下次要找谁问哪件事？"/>
        <label class="field">当前判断<select name="status">
          {['还在找证据','继续验证','换个方向','暂时放下'].map(s=><option key={s} selected={s===(editing?.status||'还在找证据')}>{s}</option>)}
        </select></label>
        <p class="small muted">记录仅保存在工作台。请写问题和证据，不复制成员身份、未公开材料或私信。</p>
      </Form>
    </section>:<>
      {reviews.map(n=><article key={n.id} class="box">
        <div class="caption">{n.status}<time>{when(n.changed,true)}</time></div>
        <h3>{n.title}</h3>
        {n.evidence&&<p class="small words">依据　{n.evidence}</p>}
        {n.counter&&<p class="small words">反例　{n.counter}</p>}
        <p class="small words">下一步　{n.plan}</p>
        {n.sources.map(s=>{const q=signals.find(x=>x.id===s);return <p key={s} class="small">
          {q?<a class="inline" href={qUrl(s)}>{q.title}</a>:'原问题已撤回'}</p>;})}
        <div class="actions">
          <button class="link" onClick={()=>{edit(n);window.scrollTo({top:0,behavior:'instant'});}}>更新判断</button>
          <Action kind="link danger" confirm="这条工作台笔记将删除，公开问题会保留。" run={async()=>{await api('admin/unlog',{id:n.id});await refresh();}}>删除笔记</Action>
        </div>
      </article>)}
      <div>{(more?all:all.slice(0,8)).map(s=><article key={s.id} class="entry">
        <h3><a href={qUrl(s.id)}>{s.title}</a></h3>
        <p class="small muted">{s.replies?s.replies+' 条回应 · '+s.counters+' 条不同看法 · '+s.offers+' 条愿意一起试 · '+s.results+' 条进展':'还没有成员回应。可以先找一个持相反意见的人。'}</p>
        {!!s.roles.length&&<p class="small muted">参与者自述身份　{s.roles.join('、')}</p>}
        {!!s.themes.length&&<p class="small">可追问　{s.themes.join('、')}</p>}
        <div class="actions">
          <button class="link" onClick={()=>start(s.id)}>记下一条判断</button><a class="link subdued" href={qUrl(s.id)}>看原题 <Arrow size={15}/></a>
        </div>
      </article>)}
      {!more&&all.length>8&&<button class="link" onClick={()=>toggle(true)}>展开全部问题</button>}</div>
    </>}
  </>;
}
