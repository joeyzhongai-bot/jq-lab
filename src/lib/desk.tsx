import {render} from 'preact';
import {useEffect,useState} from 'preact/hooks';
import {api,when,qUrl,storyUrl,type Exchange,type Fields,type Item,type Story,useResource} from './lab';
import {Action,Arrow,Copy,Form,Loading,TextArea} from './ui';
import {Opportunities,type Review as Hypothesis,type Signal} from './opportunities';
import {Publish} from './publish';
import {Operations} from './operations';
import {due,stages,type Stage,type OpsData} from './ops';

type Reload=()=>Promise<void>;
type Followup={due:number;both:number;again:number};
type Pair={id:string;nameA:string;nameB:string;state:string;total:number;returned:number;created:number;started:number;due:number;minutes:number|null;source:string};
type Participation={
  questions:{total:number;answered:number};trials:{total:number;finished:number;shared:number};
  waiting:{id:string;title:string;published:number;total:number}[];
};
type Desk=OpsData & {
  activity:Participation;
  serverTime:number;
  discoveries:{marked:number;delivered:number;started:number};
  proposals:{id:string;anchor:string;target:string;quoteA:string;quoteB:string;question:string}[];
  signals:Signal[];reviews:Hypothesis[];
  pending:Item[]; connections:Item[]; active:Item[]; requests:Exchange[];
  pairs:Pair[]; reports:{id:string;kind:string;item:string;body:string;created:number}[];
  suspended:{id:string;name:string;role:string}[];stories:Story[];
  stats:Followup & {active:number;declined:number;agent:Followup;people:Followup};
};
type Login={allowed:boolean;local:boolean;configured:boolean};
type Mail={id:string;kind?:string;email:string;name:string;brief:string;created:string};
const member=(p:Item)=>p.name+' · '+p.role;
const caption=(p:Item)=>p.tag==='定向介绍'?'定向介绍 · 仅主持人审阅':p.scope==='private'?'私下申请':p.parent?'回应 · '+p.tag:p.tag;
const keyLabel=(p:Item)=>member(p)+' · '+(p.scope==='private'?'私下 · ':'')+(p.title||p.body).slice(0,28);
function Content({item:p}:{item:Item}) {
  return <>
    <div class="caption"><span class="identity">{caption(p)}</span><b>{member(p)}</b>
      {!!p.owner&&p.tag!=='定向介绍'&&<span>{p.open?'愿意被介绍':'未开放介绍'}</span>}<time>{when(p.created||p.published,true)}</time></div>
    <h3>{p.title || p.topic}</h3>
    <p class="words">{p.body}</p>
  </>;
}
function Effort(){
  return <label class="field">这次介绍花了几分钟？（选填，仅主持人可见）
    <input type="number" inputMode="numeric" min="1" max="1440" name="minutes" placeholder="包括读材料和写介绍的时间"/>
  </label>;
}
const introNote=(v:Fields)=>({note:v.note,minutes:v.minutes?Number(v.minutes):undefined});
function Review({p,refresh,target}:{p:Item;refresh:Reload;target?:Item}) {
  const [decline,set]=useState(false);
  const [fast,allow]=useState(false);
  const [match,pair]=useState(false);
  const decide=async(action:string,reason?:string)=>{await api('admin/review',{id:p.id,action,reason,fast:action==='approve'&&fast});await refresh();};
  return <article class="entry">
    <Content item={p}/>
    {p.tag==='定向介绍'&&<div class="quote">
      {target?<><p class="small">对方的公开原文 · {target.name}</p><p class="words">{target.body}</p></>:<p>原内容已不再接受介绍，请退回申请。</p>}
    </div>}
    {p.scope==='public'&&p.owner&&<label class="check"><input type="checkbox" checked={fast} onChange={e=>allow(e.currentTarget.checked)}/>也允许此人以后直接发布普通回应。新问题、私下申请和有风险的内容仍待审。</label>}
    <div class="actions">
      {p.tag==='定向介绍'?target&&<button type="button" class="outline" onClick={()=>{pair(!match);set(false);}}>{match?'收起介绍':'写介绍理由'}</button>:
        <Action kind="outline" run={()=>decide('approve')}>{p.scope==='private'?'通过，保持私密':'审核并公开'}</Action>}
      <button type="button" class="link" onClick={()=>{set(!decline);pair(false);}}>{decline?'取消退回':'退回修改'}</button>
    </div>
    {match&&target&&<Form label="请双方确认" submit={async v=>{await api('admin/review',{action:'introduce',id:p.id,...introNote(v)});await refresh();}}>
      <TextArea name="note" label="为什么值得认识？双方都会看到这句话。" placeholder="另写介绍理由，隐去申请原文和私人信息。" rows={3} max={240}/>
      <Effort/>
    </Form>}
    {decline&&<Form className="spaced" submit={v=>decide('decline',v.reason)} label="退回给本人">
      <TextArea name="reason" label="需要补充什么？" min={2} max={140} rows={2}/>
    </Form>}
  </article>;
}

function Connect({left,right,task,refresh,reset}:{left:Item;right:Item;task?:Exchange;refresh:Reload;reset?:()=>void}) {
  const [reject,setReject]=useState(false);
  const submit=async(v:Fields)=>{
    if (reject) await api('admin/pass',{task:task!.id,note:v.note});
    else await api('admin/introduce',{a:left.id,b:right.id,task:task?.id,...introNote(v)});
    reset?.();await refresh();
  };
  return <article class="stack">
    <div class="twins">
      {[left,right].map(p=><div class="box" key={p.id}>
        <div class="caption">{p.scope==='private'?'私下申请，仅你可见':p.tag}</div>
        <h3>{member(p)}</h3>
        <p class="small"><b>{p.topic||p.title}</b></p>
        <p class="small words">{p.body}</p>
      </div>)}
    </div>
    {task&&<div class="quote">
      <p class="small words">{task.method==='intro'?'申请理由　':'提问　'}{task.question}</p>
      {task.answer && <p class="small words">回应　{task.answer}</p>}
    </div>}
    <Form key={String(reject)} label={reject?'回复申请人':'请双方确认'} submit={submit}
      after={task&&<button type="button" class="link" onClick={()=>setReject(!reject)}>{reject?'改为介绍':'暂不介绍'}</button>}>
      <TextArea name="note" rows={3} label={reject?'只发给发起人的建议':'为什么值得彼此认识？'} min={reject?2:5} max={reject?160:240}
        placeholder={reject?'写下不合适的原因，或一个更具体的方向':'双方都能看到这段话。请先确认利益冲突，不要透露身份线索或复制私下申请。'}/>
      {!reject&&<Effort/>}
    </Form>
  </article>;
}
function Activity({activity}:{activity:Participation}) {
  const {questions,trials,waiting}=activity;
  return <section class="reach-metrics">
    {!!waiting.length&&<div class="section" id="waiting">
      <h2>{waiting[0].total} 道题还在等同行回应</h2>
      <p class="muted small">近 30 天里，已公开一天仍没有其他成员回应的问题。先请做过这件事的人讲一次不同的经历。</p>
      {waiting.map(item=><div key={item.id} class="waiting between">
        <a class="link" href={qUrl(item.id)}>{item.title} <Arrow size={15}/></a>
        <Copy label="复制邀请" text={'这道题让我想起了你。有人在问「'+item.title+'」你碰到过类似的情况吗？如果方便，想听听你当时是怎么判断的。\n'+location.origin+qUrl(item.id)+'&via=referral'}/>
      </div>)}
    </div>}
    <details class="fold spaced">
      <summary>有人接话吗？试完以后有人回来吗？</summary>
      <div class="twins">
        <div class="box">
          <h3>七天内收到同行回应</h3>
          <p class="identity metric-count">{questions.total?questions.answered+' / '+questions.total:'还在观察'}</p>
          <p class="small muted">7 至 35 天前公开的成员问题，不计本人和社区编辑的回应。</p>
        </div>
        <div class="box">
          <h3>两周内带回结果</h3>
          <p class="identity metric-count">{trials.total?trials.shared+' / '+trials.total:'还在观察'}</p>
          <p class="small muted">14 至 30 天前开始的尝试，扣除已取消的。{trials.total>0?'其中 '+trials.finished+' 次已在两周内结束。':''}只计两周内提交且仍公开的结果。</p>
        </div>
      </div>
    </details>
  </section>;
}

function Today({data}:{data:Desk}) {
  const waiting=data.activity.waiting[0]?.total||0;
  const pending=data.pairs.filter(r=>r.state==='invited'&&r.created+14*86400000>data.serverTime);
  const due=data.pairs.filter(r=>r.state==='active'&&r.due<=data.serverTime&&r.total<2).sort((a,b)=>a.due-b.due);
  if(!waiting&&!pending.length&&!due.length)return null;
  return <section class="today">
    <h2>今天要跟进</h2>
    {waiting>0&&<a class="link" href="#waiting">{waiting} 道题超过一天没人回应 <Arrow size={15}/></a>}
    {([['等双方确认',pending,'锦秋Lab 有一份介绍等你看。愿意见面或想婉拒，都可以在「我的」里答复。'],
      ['到了回访日',due,'上次约好一起试的事，后来怎么样了？哪怕没来得及试，也可以回来留一句。']] as const)
      .map(([label,list,copy])=>list.length>0&&<details class="fold" key={label}>
        <summary>{list.length} 对{label}</summary>
        {list.map(r=><div class="between small" key={r.id}>
          <span>{r.nameA} × {r.nameB}</span><span class="muted">{r.started?'约在 '+when(r.due):when(r.created)+' 发出'}</span>
        </div>)}
        <p class="small muted">站内已有提醒。如需另行联系，请单独发送。</p>
        <Copy label="复制提醒" text={copy+'\n'+location.origin+'/me/'}/>
      </details>)}
  </section>;
}

function Queue({data,refresh}:{data:Desk;refresh:Reload}) {
  const all=data.pending.length+data.requests.length+data.reports.length+data.proposals.length;
  const {n,signups,talks,follow,vacant}=due(data);
  const tasks=!!n&&<div class="notice stack">
    {!!signups&&<a href="#guests" class="link">{signups} 份线下报名待审核 <Arrow size={16}/></a>}
    {!!vacant&&<a href="#guests" class="link">{vacant} 场有空位，待确认候补 <Arrow size={16}/></a>}
    {!!follow&&<a href="#one" class="link">{follow} 人有现场标记或带回了新结果 <Arrow size={16}/></a>}
    {!!talks&&<a href="#one" class="link">{talks} 人接受了单独交流的邀请 <Arrow size={16}/></a>}
  </div>;
  if (!all && tasks) return tasks;
  if (!all) return <><div class="empty">待审内容都处理完了。可以去<a class="inline" href="#people">介绍伙伴</a>，或<a class="inline" href="#publish">发起一个问题</a>。</div></>;
  return <div class="stack">
    {tasks}
    {data.reports.length>0&&<section>
      <h2>需要核查</h2>
      {data.reports.map(f=>{
        const p=data.active.find(q=>f.item===q.id);
        const r=data.pairs.find(q=>f.item===q.id);
        return <article class="entry" key={f.id}>
          <div class="caption">{f.kind==='room'?'私聊':f.kind==='task'?'Agent 交流':'投稿'} · {when(f.created,true)}</div>
          <p class="words">{f.body}</p>
          {p&&<><p class="quote words">{p.name} · {p.title} {p.body}</p><Moderation p={p} refresh={refresh}/></>}
          {r&&<p class="small">涉及 {r.nameA} 和 {r.nameB}<ClosePair pair={r} refresh={refresh}/></p>}
          {f.kind==='task'&&<Action confirm="取消该任务，并撤销两端本条授权？" run={async()=>{await api('admin/stop-task',{id:f.item});await refresh();}}>停止这次交流</Action>}
          <Form className="spaced" label="标为已处理" kind="outline" submit={async v=>{await api('admin/resolve',{id:f.id,note:v.note});await refresh();}}>
            <input name="note" maxLength={120} aria-label="回复" placeholder="可选填回复。有站内身份的反馈人能看到。"/>
          </Form>
        </article>;
      })}
    </section>}
    {data.pending.length>0&&<section>
      <h2>投稿与申请</h2><p class="small muted">检查真实场景、有没有能回答的问题，以及隐私和利益冲突。身份为本人自述。</p>
      {data.pending.map(p=><Review p={p} key={p.id} refresh={refresh} target={p.target?data.connections.find(i=>i.id===p.target):undefined}/>)}
    </section>}
    {data.proposals.length>0&&<details class="fold">
      <summary>Agent 找到 {data.proposals.length} 对可能互补的伙伴</summary>
      <p class="small muted">本地 AI 找到两段可能互补的公开经历。请核对原文，只有你另写的建议会进第一位成员的提醒，每七天最多一条。</p>
      {data.proposals.map(s=>{
        const a=data.connections.find(p=>p.id===s.anchor),b=data.connections.find(p=>p.id===s.target);
        if(!a||!b)return null;
        return <article key={s.id} class="entry stack">
          <div class="twins">{[a,b].map((p,i)=><div key={p.id}>
            <a class="inline" href={qUrl(p.parent||p.id)+(p.parent?'#reply-'+p.id:'')}>{p.name} · {p.topic}</a>
            <p class="quote words">{i?s.quoteB:s.quoteA}</p>
          </div>)}</div>
          <p class="small muted words">AI 试着问　{s.question}</p>
          <Form label={'留给'+a.name+'的提醒'} submit={async v=>{await api('admin/discovery',{id:s.id,action:'suggest',note:v.note,unexpected:v.unexpected==='on'});await refresh();}}
            after={<Action run={async()=>{await api('admin/discovery',{id:s.id,action:'skip'});await refresh();}}>跳过这对</Action>}>
            <TextArea name="note" label="你觉得他们能一起试什么？" rows={2} max={200} placeholder="只写公开材料里的线索。给对方发邀请前，会另行征求同意。"/>
            <label class="check"><input type="checkbox" name="unexpected"/><span>我之前没想到可以介绍这两位。仅供主持人复盘。</span></label>
          </Form>
        </article>;
      })}
    </details>}
    {data.requests.length>0&&<section>
      <h2>介绍请求</h2>
      {data.requests.map(t=>{
        const a=data.connections.find(p=>p.id===t.a),b=data.connections.find(p=>p.id===t.b);
        return a&&b&&<div class="entry" key={t.id}><Connect left={a} right={b} task={t} refresh={refresh}/></div>;
      })}
    </section>}
  </div>;
}

function ClosePair({pair,refresh}:{pair:Pair;refresh:Reload}) {
  if (!['invited','active'].includes(pair.state)) return null;
  return <Action kind="link danger" confirm="关闭后双方将无法继续私聊。确定？" run={async()=>{
    await api('admin/close',{id:pair.id});await refresh();
  }}>关闭介绍</Action>;
}
function People({data,refresh}:{data:Desk;refresh:Reload}) {
  const [a,setA]=useState('');
  const [b,setB]=useState('');
  const left=data.connections.find(p=>p.id===a);
  const right=data.connections.find(p=>p.id===b);
  const [sent,setSent]=useState(false);
  const enough=new Set(data.connections.map(p=>p.owner)).size>1;
  return <>
    <section class="stack">
      <h2>介绍两位伙伴</h2>
      {!enough?<p class="empty">需要两位已通过审核、愿意被介绍的人。你可以先<a class="inline" href="#publish">发一个开放问题</a>。</p>:<>
        <label class="field">第一位
          <select value={a} onChange={e=>{setA(e.currentTarget.value);setB('');setSent(false);}}>
            <option value="">选择一条已审核的内容</option>
            {data.connections.map(p=><option key={p.id} value={p.id}>{keyLabel(p)}</option>)}
          </select>
        </label>
        {left&&<label class="field">第二位
          <select value={b} onChange={e=>setB(e.currentTarget.value)}>
            <option value="">选择另一位参与者</option>
            {data.connections.filter(p=>p.owner!==left.owner).map(p=><option key={p.id} value={p.id}>{keyLabel(p)}</option>)}
          </select>
        </label>}
        {left&&right&&<Connect key={a+b} left={left} right={right} refresh={refresh} reset={()=>{setA('');setB('');setSent(true);}}/>}
        {sent&&<p role="status" class="notice">已经邀请双方，请等他们各自确认。</p>}
      </>}
    </section>
    <section class="section">
      <h2>有哪些人带回了结果？</h2>
      <div class="metrics">
        {[[data.stats.active,'正在交流'],[data.stats.due,'已满两周'],[data.stats.both,'两周内双方都回访'],[data.stats.again,'其中双方愿再合作']].map(([n,label])=>
          <div key={String(label)}><strong>{n}</strong><span>{label}</span></div>)}
      </div>
      <p class="small muted">按仍保留的介绍记录统计。第三项只算已满两周、且双方在前 14 天都填过结果的介绍。提交次数不代表合作质量。后台不显示私聊正文。</p>
      {data.discoveries.marked>0&&<details class="breakdown">
        <summary>Agent 多发现了几对伙伴？</summary>
        <p class="small">你标记了 {data.discoveries.marked} 条原先没想到的建议，其中 {data.discoveries.delivered} 条已发出站内提醒，{data.discoveries.started} 条后来双方都同意聊聊。</p>
        <p class="small muted">只算通过原来两条内容建立的联系。建议最多保留 90 天，停用提醒或撤回后数字会变。双方也可能通过别的途径认识。</p>
      </details>}
      {!!data.stats.due&&<details class="breakdown"><summary>看看不同介绍方式的回访</summary>
        {[data.stats.agent,data.stats.people].map((g,i)=>
          <p class="small" key={i}>{i?'成员申请或主持人介绍':'Agent 发起问答'}　满两周 {g.due} 对，双方回访 {g.both} 对，其中双方愿再合作 {g.again} 对。</p>)}
        <p class="small muted">按介绍的起点分组，Agent 提出的问题也可以由本人回答。两组的对象和问题可能不同。</p>
      </details>}
      {data.pairs.map(r=><article key={r.id} class="entry">
        <div class="between"><h3>{r.nameA} × {r.nameB}</h3><span class="caption">{r.started?'开始于 '+when(r.started):'发出于 '+when(r.created)}</span></div>
        <p class="small muted">{r.source==='agent'?'Agent 发起问答':r.source==='direct'?'主持人牵线':'成员发起'}{r.minutes?' · 准备了 '+r.minutes+' 分钟':''}</p>
        <div class="between"><p class="small muted">{r.state==='invited'?'等双方确认':r.state==='active'?'回访日 '+when(r.due)+' · 已有 '+r.total+' 人带回结果':'已结束'}</p>
          <ClosePair pair={r} refresh={refresh}/></div>
      </article>)}
    </section>
  </>;
}

function Moderation({p,refresh}:{p:Item;refresh:Reload}) {
  async function act(route:string,d:object) {await api('admin/'+route,d);await refresh();}
  return <div class="actions">
    {p.scope==='public'&&!p.parent&&!p.pinned&&<Action run={()=>act('review',{id:p.id,action:'pin'})}>放到首页首位</Action>}
    {!!p.pinned&&<span class="status">首页首位</span>}
    {p.scope==='public'&&<a class="link" href={qUrl(p.parent||p.id)}>查看讨论 <Arrow size={15}/></a>}
    {p.owner&&<Action kind="link danger" confirm="这会暂停投稿和介绍，关闭私聊与 Agent 授权，并删除见面订阅、报名和单独交流记录。公开文字仍需另行撤下。" run={()=>act('suspend',{owner:p.owner,block:true})}>暂停成员</Action>}
    <Action kind="link danger" confirm="将移除这条内容、相关回应、介绍和私聊。确定？" run={()=>act('review',{id:p.id,action:'remove'})}>移除内容</Action>
  </div>;
}

type Draft={id:string;kind:'story'|'post';revision:string;title:string;body:string;intro:string;category?:string;parent?:string};
function EditText({id,kind,refresh}:{id:string;kind:'post'|'story';refresh:Reload}) {
  const [editing,set]=useState(false);
  const [saved,show]=useState(false);
  const draft=useResource<Draft>(editing?'admin/edit?kind='+kind+'&id='+id:'');
  const old=draft.data;
  const story=kind==='story';
  async function save(v:Fields) {
    await api('admin/edit',{...v,id,kind,revision:old?.revision});
    set(false);show(true);await refresh();
  }
  return <div class="edit-text">
    <button type="button" class="link" aria-expanded={editing} onClick={()=>{set(!editing);show(false);}}>
      {editing?'取消修改':story?'修改文字':'订正文字'}
    </button>
    {saved&&<span class="small muted" role="status">　修改已保存</span>}
    {editing&&(!old?<Loading {...draft}/>:<div class="notice">
      <Form label="保存修改" submit={save}>
        {!old.parent&&<label class="field">{story?'标题':'问题'}<input required name="title" minLength={story?3:5} maxLength={story?90:70} defaultValue={old.title}/></label>}
        {story&&<TextArea name="intro" label="简介" rows={2} max={220} initial={old.intro}/>}
        <TextArea name="body" label={old.category==='视频'?'补充说明或文稿':'正文'} rows={story?9:4} max={story?20000:800} min={old.category==='视频'?0:story?10:5}
          initial={old.body} optional={old.category==='视频'}/>
        <p class="small muted">{story?'保留原链接、发布时间、视频和关联讨论。':'请保留原意。要讨论一个新问题，请另发一题。'}</p>
      </Form>
    </div>)}
  </div>;
}

function Library({data,refresh}:{data:Desk;refresh:Reload}) {
  const [query,setQuery]=useState('');
  const term=query.trim().toLowerCase();
  return <>
    <label class="field">查找公开内容和私下申请<input type="search" placeholder="按问题、名字或关键词找" value={query} onInput={e=>setQuery(e.currentTarget.value)}/></label>
    {data.suspended.map(m=><div class="between notice" key={m.id}>已暂停　{m.name} · {m.role}
      <Action run={async()=>{await api('admin/suspend',{owner:m.id,block:false});await refresh();}}>恢复参与权限</Action>
    </div>)}
    {data.stories.filter(p=>(p.title+p.kind+p.intro).toLowerCase().includes(term)).map(s=>
      <article class="entry" key={s.id}>
        <div class="caption">{s.kind}　{when(s.created)}</div>
        <h3>{s.title}</h3>
        <EditText id={s.id} kind="story" refresh={refresh}/>
        <div class="actions"><a class="link" href={storyUrl(s.id)}>查看</a>
          <Action kind="link danger" confirm="撤下这条分享？关联讨论会保留，未引用的视频文件会在清理时删除。" run={async()=>{
            await api('admin/unpublish',{id:s.id});await refresh();
          }}>撤下</Action>
        </div>
      </article>)}
    {data.active.filter(p=>(member(p)+caption(p)+p.title+p.body+(p.topic||'')).toLowerCase().includes(term)).map(p=>
      <article key={p.id} class="entry"><Content item={p}/>{!p.owner&&<EditText id={p.id} kind="post" refresh={refresh}/>}<Moderation p={p} refresh={refresh}/></article>)}
  </>;
}
function Letters() {
  const box=useResource<{entries:Mail[]}>('admin/letters');
  if (!box.data) return <Loading {...box}/>;
  return <>
    <h2>收到的来信和提纲</h2>
    <p class="small muted">只保留 30 天。这些材料不会进入公开讨论或 Agent 网络。</p>
    {!box.data.entries.length&&<p class="empty">还没有来信。</p>}
    {box.data.entries.map(e=><details class="fold" key={e.id}>
      <summary>{e.name} · {e.kind==='community'?'来信':'对话提纲'} · {when(Date.parse(e.created))}</summary>
      <p class="words">{e.brief}</p><p class="small muted spaced">{e.email}</p>
      <Action kind="link danger" confirm="永久移除这份来信和联系方式？" run={async()=>{await api('admin/remove-letter',{id:e.id});await box.refresh();}}>删除来信</Action>
    </details>)}
  </>;
}
const tabs=[['queue','待处理'],['meet','运营'],['people','介绍'],['signals','线索'],['publish','发布'],['library','管理'],['mail','来信']];
const active=()=>stages.includes(location.hash.slice(1) as Stage)?'meet':tabs.find(([k])=>k===location.hash.slice(1))?.[0]||'queue';
function Panel({logout}:{logout:Reload}) {
  const [tab,setTab]=useState(active);
  const desk=useResource<Desk>('admin/desk');
  const {data,refresh}=desk;
  useEffect(()=>{
    const change=()=>{setTab(active());refresh();};
    window.addEventListener('hashchange',change);
    return ()=>window.removeEventListener('hashchange',change);
  },[refresh]);
  const ops=data?due(data).n:0;
  const count=data?data.pending.length+data.requests.length+data.reports.length+data.proposals.length:0;
  useEffect(()=>{
    if(tab!=='queue'||count)return;
    const tick=window.setInterval(()=>{if(!document.hidden)refresh();},45_000);
    return ()=>window.clearInterval(tick);
  },[tab,count,refresh]);
  return <>
    <div class="between"><h1>社区工作台</h1>
      <div class="actions"><Action run={refresh}>刷新</Action><Action kind="link subdued" run={logout}>退出</Action></div>
    </div>
    <nav class="tabs" aria-label="管理功能">
      {tabs.map(([k,v])=><a key={k} href={'#'+k} aria-current={tab===k?'page':undefined}>{v}{k==='queue'&&!!count&&<sup>{count}</sup>}{k==='meet'&&!!ops&&<sup>{ops}</sup>}</a>)}
    </nav>
    <div class="spaced stack">
      {desk.problem&&<Loading {...desk}/>}
      {data?<>
        {tab==='queue'&&<><Today data={data}/><Queue data={data} refresh={refresh}/><Activity activity={data.activity}/></>}
        {tab==='meet'&&<Operations data={data} refresh={refresh}/>}
        {tab==='people'&&<People data={data} refresh={refresh}/>}
        {tab==='signals'&&<Opportunities signals={data.signals} reviews={data.reviews} refresh={refresh}/>}
        {tab==='publish'&&<Publish items={data.active} refresh={refresh}/>}
        {tab==='library'&&<Library data={data} refresh={refresh}/>}
        {tab==='mail'&&<Letters/>}
      </>:!desk.problem&&<Loading {...desk}/>}
    </div>
  </>;
}
function DeskPage() {
  const access=useResource<Login>('admin');
  if (!access.data) return <Loading {...access}/>;
  if (access.data.allowed) return <Panel logout={async()=>{await api('admin/logout',{});await access.refresh();}}/>;
  const {local,configured}=access.data;
  return <div class="stack">
    <h1>社区工作台</h1>
    {local?<p class="muted">仅本机预览。你可以在这里审核这次试用中的内容。</p>:<p class="muted">主持人专用。查看自己的消息，请去<a href="/me/" class="inline">我的</a>。</p>}
    {!local&&!configured?<p>当前预览未开放远程管理。</p>:
      <Form label={local?'进入本机工作台':'登录工作台'} submit={async v=>{await api('admin/login',v);await access.refresh();}}>
        {!local&&<label class="field">管理密钥<input type="password" required name="secret" autoComplete="current-password" maxLength={100}/></label>}
      </Form>}
  </div>;
}
export function mountDesk(){render(<DeskPage/>,document.getElementById('desk')!);}
