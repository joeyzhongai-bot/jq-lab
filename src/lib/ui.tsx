import type { ComponentChildren, TargetedSubmitEvent } from 'preact';
import { copyText } from '../scripts/reply-tools';
import { useEffect,useRef,useState } from 'preact/hooks';
import { api,errorText,fields,type Fields,qUrl,type Item } from './lab';

export function Arrow({angle=0,size=18}:{angle?:number;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 12h17m-7-7 7 7-7 7" transform={'rotate('+angle+' 12 12)'}/>
  </svg>;
}
type Reload=()=>void;
export function Loading({problem,refresh}:{problem:string;refresh:Reload}) {
  return problem?<div class="notice" role="alert">{problem} <button class="link" onClick={refresh}>重试</button></div>:<p class="muted small" role="status">正在读取…</p>;
}
export function Back({href,children}:{href:string;children:ComponentChildren}) {
  return <a class="back" href={href}><Arrow angle={180} size={16}/>{children}</a>;
}
export function RecoveryTip() {
  return <>登录有效期为 90 天。请先<a href="/me/#settings" class="inline">保存找回码</a>，到期或换设备后用它回来。</>;
}
type Task=()=>Promise<unknown>|void;
export function Action({children,run,kind='link',confirm,disabled=false}:{children:ComponentChildren;run:Task;kind?:string;confirm?:string;disabled?:boolean}) {
  const [state,setState]=useState({busy:false,problem:'',confirming:false});
  const lock=useRef(false);
  async function act() {
    if (lock.current) return;
    if (confirm && !state.confirming) { setState({busy:false,problem:'',confirming:true});return; }
    lock.current=true;
    setState({busy:true,problem:'',confirming:false});
    try {await run(); setState({busy:false,problem:'',confirming:false});}
    catch (e) {setState({busy:false,problem:errorText(e),confirming:false});}
    finally {lock.current=false;}
  }
  return <>
    {state.confirming?<span class="confirm">
      <span>{confirm}</span>
      <button class="link danger" type="button" onClick={act}>确认</button>
      <button class="link" type="button" onClick={()=>setState({...state,confirming:false})}>取消</button>
    </span>:<button type="button" class={kind} onClick={act} disabled={disabled || state.busy} aria-busy={state.busy}>{state.busy?'请稍候…':children}</button>}
    {state.problem && <span role="alert" class="error">{state.problem}</span>}
  </>;
}
type FormProps={submit:(v:Fields,form:HTMLFormElement)=>Promise<unknown>;label:string;children?:ComponentChildren;className?:string;kind?:string;after?:ComponentChildren;lock?:boolean;waiting?:string};
export function Form({submit,label,children,className='',kind='solid',after,lock,waiting='提交中…'}:FormProps) {
  const [problem,setProblem]=useState('');
  const [busy,setBusy]=useState(false);
  const sending=useRef(false);
  async function handle(event:TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current=true;
    setBusy(true);setProblem('');
    try { await submit(fields(event.currentTarget),event.currentTarget); }
    catch(e){setProblem(errorText(e));}
    finally{setBusy(false);sending.current=false;}
  }
  return <form class={'lab-form '+className} method="post" onSubmit={handle}>
    {children}
    <div class="form-end">
      <button type="submit" class={kind} disabled={busy||lock} aria-busy={busy}>{busy?waiting:label}{!busy&&kind==='solid'&&<Arrow/>}</button>{after}
    </div>
    {problem&&<p class="error" role="alert">{problem}</p>}
  </form>;
}
export function TextArea({label,name,placeholder='',max=800,min=5,rows=4,initial='',optional=false}:{label:string;name:string;placeholder?:string;max?:number;min?:number;rows?:number;initial?:string;optional?:boolean}) {
  return <label class="field">{label}<textarea name={name} maxLength={max} minLength={min} placeholder={placeholder} required={!optional} rows={rows} defaultValue={initial}/></label>;
}
export function Copy({text,label='复制',share=false,kind='link'}:{text:string;label?:string;share?:boolean;kind?:string}) {
  const [state,setState]=useState('');
  useEffect(()=>setState(''),[text]);
  useEffect(()=>{
    if(state!=='已复制') return;
    const timer=setTimeout(()=>setState(''),2400);
    return ()=>clearTimeout(timer);
  },[state]);
  async function copy() {
    if (share && navigator.share) {
      try { await navigator.share({url:text,title:document.title}); return; }
      catch (e) { if ((e as Error).name==='AbortError') return; }
    }
    setState(await copyText(text)?'已复制':'请长按复制');
  }
  return <>
    <button class={kind} type="button" onClick={copy} aria-live="polite">{state||label}{!state&&kind==='solid'&&<Arrow/>}</button>
    {state==='请长按复制' && <textarea class="fallback" aria-label={state} readOnly value={text} rows={text.length>120?5:2} onFocus={e=>e.currentTarget.select()}/>}
  </>;
}
export function Follow({topic,active,refresh,short=false}:{topic:string;active:boolean;refresh:()=>Promise<void>;short?:boolean}) {
  return <Action kind="link subdued" run={async()=>{
    await api('watch',{topic,follow:!active});
    await refresh();
  }}>{active?'取消关注':short?'关注':'有新回应时提醒我'}</Action>;
}
export function Flag({kind,item}:{kind:string;item:string}) {
  const [open,setOpen]=useState(false);
  const [done,setDone]=useState(false);
  if (done) return <p class="muted small" role="status">已交给主持人处理。</p>;
  return open?<Form label="提交反馈" kind="outline" after={<button type="button" class="link" onClick={()=>setOpen(false)}>取消</button>}
    submit={async v=>{await api('report',{kind,item,body:v.body});setDone(true);}}>
    <TextArea name="body" label="希望主持人核查什么？" min={3} rows={2} max={300} placeholder="只提交这段说明。不要粘贴私聊或他人的个人信息。"/>
  </Form>:<button type="button" class="link subdued" onClick={()=>setOpen(true)}>反馈</button>;
}
export function QuestionRow({q,solo=false}:{q:Item;solo?:boolean}) {
  return <a class={'question-row'+(solo?' solo':'')} href={qUrl(q.id)}>
    <div class="q-meta">{q.tag}{!q.editorial&&' · '+q.name}</div>
    <div><h3>{q.title}</h3>{solo&&<p>{q.body}</p>}</div>
    <span class="q-arrow">{q.results? q.results+' 条进展':q.replies?q.replies+' 条回应':'回应'} <Arrow size={18}/></span>
  </a>;
}
