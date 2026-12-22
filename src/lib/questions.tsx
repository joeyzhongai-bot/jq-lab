import {sections} from '../site.config';
import {meetUrl,phaseText} from './meeting';
import { discoveryTag } from '../utils/discovery.mjs';
import { brandName } from '../utils/brand.mjs';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { api,via,useResource,param,qUrl,storyUrl,when,type Item,type Board,type Topic,type Personal } from './lab';
import {Arrow, Back, Copy, Flag, Follow, Form, Loading, QuestionRow,TextArea} from './ui';
import {RecoveryCard} from './recovery';
import {Submit} from './submit';
import {GuestIdentity,TryForm,TrialCard} from './trials';

function Browse() {
  const board=useResource<Board>('board');
  const [filter,setFilter]=useState('全部');
  const qs=board.data?.questions??[];
  const filters=[
    ['全部',()=>true],
    [discoveryTag,(q:Item)=>q.tag===discoveryTag],
    ['成员提问',(q:Item)=>!q.editorial&&q.tag!==discoveryTag],
    ['社区选题',(q:Item)=>!!q.editorial],
    ['有新进展',(q:Item)=>!!q.results],
  ] as const;
  const available=filters.filter(([,match])=>qs.some(match));
  const active=available.find(([name])=>name===filter)??filters[0];
  const items=qs.filter(active[1]);
  if(filter==='有新进展')items.sort((a,b)=>(b.lastResult||0)-(a.lastResult||0));
  return <>
    <div class="headline">
      <div><h1>{sections.questions.label}</h1><p class="lede">挑个熟悉的话题，讲讲你当时是怎么做的。</p></div>
      <a href="/community/" class="solid">带个问题来 <Arrow/></a>
    </div>
    {!board.data?<Loading {...board}/>:<>
      {available.length>2?<div class="tabs" role="group" aria-label="筛选问题">
        {available.map(([f])=><button key={f} type="button" aria-pressed={active[0]===f} onClick={()=>setFilter(f)}>{f}</button>)}
      </div>:<div class="rule" style={{paddingTop:0}}/>}
      {items.length?items.map((q,i)=><QuestionRow key={q.id} q={q} solo={i===0}/>):<p class="empty spaced">还没有公开问题。欢迎带来你的第一个观察。</p>}
    </>}
    <div class="spaced"><a class="link" href="/meet/">每月线下见一次 <Arrow size={16}/></a></div>
    <div class="section notice"><h3>不方便公开？</h3><p>可以只告诉主持人你想找谁。申请原文不进入公开讨论和 Agent 检索。</p>
      <a class="link" href="/community/?mode=private">私下申请 <Arrow/></a></div>
  </>;
}

function Contact({item,mine,refresh}:{item:Item;mine?:Personal;refresh:()=>Promise<void>}) {
  const [writing,write]=useState(false);
  const [sent,done]=useState(false);
  if(!item.open||item.editorial||!mine||mine.account?.suspended||mine.posts?.some(p=>p.id===item.id))return null;
  if(sent||mine.posts?.some(p=>p.target===item.id&&p.state==='pending'))return <div class="small muted" role="status">
    <p>已交给主持人。<a href="/me/#posts" class="inline">查看或撤回</a></p>
    {sent&&mine.account&&<RecoveryCard hasCode={!!mine.account.hasCode} refresh={refresh}/>}
  </div>;
  if(!writing)return <button class="link" type="button" onClick={()=>write(true)}>请主持人介绍 <Arrow size={15}/></button>;
  return <Form className="intro-form notice" label="只交给主持人" submit={async v=>{
    await api('intro',{...v,target:item.id,via:via(),consent:v.consent==='on'});
    done(true);
    await refresh();
  }} after={<button class="link" type="button" onClick={()=>write(false)}>收起</button>}>
    <TextArea name="body" label={'如果认识'+item.name+'，你们可以先试什么？'} rows={3} max={220} placeholder="讲一句你做过的事，想和对方一起验证什么。"/>
    {!mine.member&&<GuestIdentity/>}
    <label class="check"><input type="checkbox" required name="consent"/><span>同意由主持人审阅这次申请。对方只会看到我的称呼、身份和介绍理由。双方同意后才能私聊。</span></label>
  </Form>;
}
function Discussion({id}:{id:string}) {
  const topic=useResource<Topic>('board?q='+encodeURIComponent(id));
  const me=useResource<Personal>('me');
  const [mode,setMode]=useState(location.hash==='#reply'?'亲身经历':location.hash==='#result'?'带回结果':'');
  const [onlyResults,filter]=useState(false);
  const [anchor,selectAnchor]=useState(location.hash.slice(1));
  const [watched,setWatched]=useState(false);
  function reply(tag='亲身经历') {
    setMode(tag);
    requestAnimationFrame(()=>document.getElementById('answer')?.scrollIntoView({block:'start'}));
  }
  useEffect(()=>{
    if (!topic.data) return;
    document.title=topic.data.question.title+' · '+brandName;
    const jump=()=>{
      const name=location.hash.slice(1);
      selectAnchor(name);
      if(name.startsWith('reply-'))filter(false);
      if(name==='reply'||name==='result')setMode(name==='reply'?'亲身经历':'带回结果');
      const target=/^reply-[a-z0-9-]+$/.test(name)?name:['reply','result'].includes(name)?'answer':'';
      if(target)requestAnimationFrame(()=>document.getElementById(target)?.scrollIntoView({block:'start'}));
    };
    jump();
    window.addEventListener('hashchange',jump);
    return ()=>window.removeEventListener('hashchange',jump);
  },[topic.data?.question.id]);
  const back=<Back href="/questions/">全部问题</Back>;
  if (!topic.data) return <>{back}<Loading {...topic}/></>;
  const {question:q,replies,stories,meet}=topic.data;
  const trial=me.data?.trials?.find(t=>t.topic===q.id);
  const following=!!me.data?.watching?.some(w=>w.id===q.id);
  const results=replies.filter(r=>r.tag==='带回结果');
  const followups=new Map<string,Item[]>();
  for(const r of results)if(r.inspiredBy)followups.set(r.inspiredBy,[...followups.get(r.inspiredBy)||[],r]);
  const trying=mode==='trial'||mode==='watch';
  const done=async()=>{
    await me.refresh();
    setWatched(mode==='watch');
    setMode('');
    requestAnimationFrame(()=>document.getElementById('taking-part')?.scrollIntoView({block:'nearest'}));
  };
  return <>
    {back}
    <article>
      <div class="caption"><span class="identity">{q.name}</span><span>{q.editorial?q.tag:q.role}</span>{!q.editorial&&<time>{when(q.published)}</time>}</div>
      <h1 class="topic-title">{q.title}</h1>
      <p class="words">{q.body}</p>
      {q.source&&<a href={q.source} class="link spaced">读原文 · {q.sourceTitle} <Arrow angle={-45}/></a>}
      {stories.map(s=><p key={s.id}><a class="link" href={storyUrl(s.id)}>{s.kind} · {s.title} <Arrow angle={-45}/></a></p>)}
      {!mode&&<div class="actions spaced">
        <button type="button" class="solid" onClick={()=>reply()}>我来回应 <Arrow/></button>
        {me.data&&!trial&&<button type="button" class="link" onClick={()=>reply('trial')}>试一周</button>}
        {me.data&&!me.data.posts?.some(p=>p.id===q.id)&&(me.data.member?
          <Follow short topic={q.id} active={following} refresh={me.refresh}/>:
          <button class="link subdued" type="button" onClick={()=>reply('watch')}>关注</button>)}
        <Contact item={q} mine={me.data} refresh={me.refresh}/>
      </div>}
      <div id="taking-part">
        {!mode&&trial&&<div class="spaced"><TrialCard trial={trial} refresh={me.refresh} reply={()=>reply('带回结果')} backup={!me.data?.account?.hasCode}/></div>}
        {watched&&following&&<div class="notice spaced stack">
          <p role="status">有新回应会在<a class="inline" href="/me/">我的</a>提醒你。</p>
          {!trial&&me.data?.account&&<RecoveryCard hasCode={!!me.data.account.hasCode} refresh={me.refresh}/>}
        </div>}
        {me.problem&&<Loading {...me}/>}
      </div>
    </article>
    {meet&&<aside class="notice spaced"><a class="link" href={meetUrl(meet.id)}>{meet.city} · {when(meet.starts)} 线下见面 · {phaseText[meet.phase]} <Arrow/></a><p>{meet.title}</p></aside>}
    {mode&&<section id="answer" class="section stack rule">
      <div class="between"><h2>{mode==='trial'?'挑一件事，试一周':mode==='watch'?'关注这道题':mode==='带回结果'?'带回一次尝试的结果':'说说你的看法'}</h2><button type="button" onClick={()=>setMode('')} class="link">收起</button></div>
      {trying?me.data?<TryForm key={mode} question={q} me={me.data} watch={mode==='watch'} done={done}/>:<Loading {...me}/>:
        <Submit key={mode} topic={q} replies={replies} initialTag={mode} onSent={()=>{me.refresh();topic.refresh();}}/>}
    </section>}
    <section class="section">
      <div class="between section-title"><h2>{replies.length?'回应 · '+replies.length:'从一段经历开始'}</h2>
        {replies.length>0&&!mode&&<button type="button" class="link" onClick={()=>reply('带回结果')}>我来补个进展</button>}</div>
      {!replies.length&&<p class="muted spaced">还没有公开回应。你见过相反的例子吗？</p>}
      {results.length>0&&results.length<replies.length&&<div class="tabs" role="group" aria-label="筛选回应">
        <button type="button" aria-pressed={!onlyResults} onClick={()=>filter(false)}>全部回应</button>
        <button type="button" aria-pressed={onlyResults} onClick={()=>filter(true)}>只看结果 · {results.length}</button>
      </div>}
      {(onlyResults&&results.length?results:replies).map(r=><article key={r.id} class={'entry'+(r.tag==='带回结果'?' outcome':'')} id={'reply-'+r.id} data-linked={anchor==='reply-'+r.id?'true':undefined}>
        <div class="caption"><strong class="ink">{r.name}</strong><span>{r.role}</span><span class="identity">{r.tag}</span><time>{when(r.published)}</time></div>
        <p class="words">{r.body}</p>
        {r.inspiredBy&&<p class="small"><a class="inline" href={'#reply-'+r.inspiredBy} onClick={()=>filter(false)}>最初是哪条回应启发了这次尝试？</a></p>}
        {!!followups.get(r.id)?.length&&<p class="small"><a class="inline" href={'#reply-'+followups.get(r.id)!.at(-1)!.id}>后来有人试了，看看结果 <Arrow size={14}/></a></p>}
        <div class="actions"><Contact item={r} mine={me.data} refresh={me.refresh}/>{!r.editorial&&<Flag kind="post" item={r.id}/>}</div>
      </article>)}
      <p class="small muted spaced">成员身份与经历由本人描述。讨论不代表投资意见。<a class="inline" href="/rules/">社区规则</a></p>
      <div class="actions">
        <a class="link" href={'/network/?topic='+q.id}>让我的 Agent 读这道题 <Arrow/></a>
        <Copy label="分享问题" share text={location.origin+qUrl(q.id)}/>
        {!q.editorial&&<Flag kind="post" item={q.id}/>}
      </div>
    </section>
  </>;
}
export function mountQuestions() {
  const id=param('q');
  const app=document.getElementById('questions')!;
  if (id) app.classList.add('narrow');
  render(id?<Discussion id={id}/>:<Browse/>,app);
}
