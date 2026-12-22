import { render } from 'preact';
import { useEffect,useRef,useState } from 'preact/hooks';
import { outcomes } from '../utils/community.mjs';
import { api,HttpError,param,qUrl,when,type RoomData,type Fields,type Chat,useResource } from './lab';
import { returnCalendar } from './meeting';
import {Action,Back,Flag,Form,Loading,TextArea} from './ui';

const localDate=(t:number)=>new Date(t+8*3600000).toISOString().slice(0,10);
function Message({m,name}:{m:Chat;name:string}) {
  return <div class={'speech '+(m.mine?'mine':'')+(m.kind==='text'?'':' progress')}>
    <div class="caption">{m.mine?'我':name}<time>{when(m.created,true)}</time></div>
    <div class="bubble">
      {m.kind==='result'&&<strong>{m.outcome}</strong>}
      {m.kind==='plan'&&<strong>接下来一起试</strong>}
      <p class="words">{m.body}</p>
      {m.evidence&&<><p class="words">看到的结果　{m.evidence}</p><p class="words">下一步　{m.next}</p></>}
    </div>
  </div>;
}

function Room() {
  const id=param('id');
  const resource=useResource<RoomData>('room?id='+encodeURIComponent(id),12000);
  const {data,refresh,problem}=resource;
  const [kind,setKind]=useState('text');
  const [sent,setSent]=useState(false);
  const [exported,exportDate]=useState(0);
  const feed=useRef<HTMLDivElement>(null);
  const last=useRef(0);
  useEffect(()=>{
    const node=feed.current;
    if (!node || !data) return;
    const current=data.messages.at(-1);
    if (current?.id===last.current) return;
    if (!last.current || current?.mine || node.scrollHeight-node.scrollTop-node.clientHeight<230) node.scrollTop=node.scrollHeight;
    last.current=current?.id||0;
  },[data]);
  const back=<Back href="/me/">我的进展</Back>;
  if([401,403,404].includes(resource.problemStatus))return <>
    {back}
    <h1>{resource.problemStatus===401?'换了浏览器？':'暂时无法打开私聊'}</h1>
    <p class="lede" role="status">{resource.problemStatus===401?
      '请用原来的浏览器打开，或到「我的」输入找回码。':
      resource.problemStatus===403?'双方都同意后才能查看。已结束的交流不再开放。':
      '这条链接已失效，或当前身份无法访问。介绍撤回后，相关消息会一并移除。'}</p>
    <a href="/me/" class="solid spaced">{resource.problemStatus===401?'找回我的内容':'查看我的进展'}</a>
  </>;
  if (!data) return <>{back}<Loading {...resource}/></>;
  const {room:r,messages,willing,mutual}=data;
  const reported=messages.some(m=>m.mine && m.kind==='result');
  const due=r.due;
  async function update(route:string,body:object){
    try {await api(route,body);}
    catch(e){
      if(e instanceof HttpError&&[401,403,404].includes(e.status))await refresh();
      throw e;
    }
  }
  async function submit(v:Fields,form:HTMLFormElement) {
    await update('message',{...v,id,kind,due:v.due?Date.parse(v.due+'T20:00:00+08:00'):undefined});
    form.reset();
    setSent(kind==='result');
    setKind('text');
    await refresh();
    requestAnimationFrame(()=>{
      const top=document.getElementById('private-room');
      if(top && (window.scrollY<105 || kind==='result')) top.scrollIntoView({block:'start',behavior:'instant'});
    });
  }
  return <>
    {back}
    <h1>{r.name}</h1>
    <p class="lede">{r.note}</p>
    <div class="between spaced">
      <span class="caption">{due>Date.now()?'回访':'已到回访日'} · {when(due,true)}（北京时间）</span>
      {due>Date.now()&&<Action run={()=>{returnCalendar(due,'room');exportDate(due);}}>存到日历</Action>}
    </div>
    {!!exported&&<p class="small muted" role="status">{exported===due?'请在日历中确认导入。提醒不含姓名或私聊内容。':'回访时间有变。请在日历中删除旧提醒，再存一次。'}</p>}
    {problem&&<span role="alert" class="error">{problem}</span>}
    <div class="messages" ref={feed} role="log" aria-label="仅双方可见的站内交流" aria-live="polite">
      {!messages.length&&<div class="empty small">你们都愿意认识。可以从一句具体的邀请开始，例如“明天能不能各拿一份修改单，看看时间花在哪儿了？”</div>}
      {messages.map(m=><Message key={m.id} m={m} name={r.name}/>)}
    </div>
    <div class="tabs" role="group" aria-label="消息种类">
      {[['text','发消息'],['plan','约个尝试'],['result','带回结果']].map(([k,title])=>
        <button type="button" key={k} aria-pressed={kind===k} onClick={()=>{setKind(k);setSent(false);}}>{title}</button>)}
    </div>
    <div class="spaced room-actions">
      {sent&&<p class="notice">结果已给伙伴看。若想公开分享，请另外写一段双方同意公开的文字。
        {r.topic&&<a class="link" href={qUrl(r.topic)+'#result'}>写一条公开进展</a>}</p>}
      {reported&&kind==='text'&&<div class="notice repeat">
        <b>{mutual?'你们都想再试一次。':willing?'已记下你的意愿。':'还愿意和这位伙伴一起试吗？'}</b>
        <p class="small">{mutual?'可以商量下一步，再约个回访日。':'两人都选了愿意，我们才会告诉彼此。工作台只看总数。'}</p>
        <div class="actions">
          {mutual&&<button type="button" class="link" onClick={()=>setKind('plan')}>再约一次</button>}
          <Action kind="link" run={async()=>{await update('again',{id,willing:!willing});await refresh();}}>
            {willing?'收回意愿':'我愿意再试一次'}
          </Action>
        </div>
      </div>}
      <div hidden={kind!=='text'}>
        <Form submit={submit} label="发送">
          <textarea name="body" aria-label="私信" minLength={1} required maxLength={1600} rows={3} placeholder="只有你和这位伙伴能在站内查看。"/>
        </Form>
      </div>
      <div hidden={kind!=='plan'}>
        <Form submit={submit} label="发给伙伴，更新回访日">
          <TextArea label="你们约好试什么？" name="body" max={500} rows={3} placeholder="各自准备什么？做到哪一步就停下来看看？"/>
          <label class="field">回访日（北京时间）<input type="date" name="due" required
            min={localDate(Date.now()+4*3600000)} max={localDate(Date.now()+179*86400000)}
            defaultValue={localDate(due>Date.now()+86400000?due:Date.now()+14*86400000)}/></label>
          <p class="small muted">回访日当天 20:00 站内提醒双方。改期后请各自更新日历。</p>
        </Form>
      </div>
      <div hidden={kind!=='result'}>
        <Form submit={submit} label="把结果告诉伙伴">
          <TextArea name="body" label="这次试了什么？" rows={2} max={500}/>
          <TextArea name="evidence" label="你看到了什么？" rows={2} max={500}/>
          <label class="field">现阶段怎么判断？<select name="outcome">{outcomes.map(o=><option key={o}>{o}</option>)}</select></label>
          <TextArea name="next" label="接下来怎么做？" max={300} min={3} rows={2}/>
          <p class="small muted">这里的文字不会自动公开。主持人后台只统计回访情况。</p>
        </Form>
      </div>
    </div>
    <div class="section rule">
      {r.topic&&<a class="link" href={qUrl(r.topic)}>回到公开问题</a>}
      <details class="fold">
        <summary>私聊设置与反馈</summary>
        <div class="between">
          <Flag item={id} kind="room"/>
          <Action kind="link danger" confirm="结束后，双方都无法再查看这些消息。已存入日历的提醒需要自行移除。确认结束？"
            run={async()=>{await update('decide',{id,action:'leave'});location.replace('/me/');}}>结束私聊</Action>
        </div>
      </details>
    </div>
  </>;
}
export function mountRoom(){render(<Room/>,document.getElementById('private-room')!);}
