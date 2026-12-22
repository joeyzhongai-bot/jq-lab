import {useEffect,useState} from 'preact/hooks';
import {Action,Form,TextArea} from './ui';
import {api,when,talkLabels} from './lab';
import {dated,intentText,saveFile,seatText,viaText} from './meeting';
import {eventKey,before,type Meeting,type Ready,type Signup,type HostTalk,type Refresh,type OpsData} from './ops';

function csvCell(value:string) {
  const safe=/^[=+\-@\t\r]/u.test(value)?"'"+value:value;
  return /[",\r\n]/u.test(safe)?'"'+safe.replaceAll('"','""')+'"':safe;
}

function splitProof(proof:string) {
  const urls=proof.match(/https?:\/\/\S+/gu)||[];
  const rest=proof.replace(/https?:\/\/\S+/gu,'').replace(/^[\s·•\-—|,，、]+|[\s·•\-—|,，、]+$/gu,'').trim();
  return {referrer:rest,link:urls.length?urls.join(' '):proof.trim()};
}

function exportGuestsCsv(event:Meeting,conversations:HostTalk[]) {
  const headers=['姓名与角色','来源与推荐人','代表作链接 proof','当前在做的事与 AI 用法','场次与参与意愿','一线观察备注','内部状态','后续跟进'];
  const lines=[headers.map(csvCell).join(',')];
  for(const s of event.signups) {
    const channel=viaText[s.via]||'直接访问';
    const {referrer,link}=splitProof(s.proof||'');
    const source=referrer?channel+' · '+referrer:channel;
    const work=[s.body,s.reply?'补充：'+s.reply:'',s.answer?'答复：'+s.answer:''].filter(Boolean).join('\n');
    const session=[dated(event.starts).slice(0,10)+' '+event.city+' · '+event.title,s.intent?intentText[s.intent]:'未填写'].join(' | ');
    const notes=[s.memo,s.takeaway?'会后结果：'+s.takeaway:''].filter(Boolean).join('\n');
    const status=[s.attended?'已到场':seatText[s.state],s.flag?'值得再聊':''].filter(Boolean).join(' · ');
    const talk=conversations.find(t=>t.owner===s.owner && t.meeting===event.id);
    const followup=talk
      ?['一对一：'+talkLabels[talk.state],talk.appointment?'安排：'+talk.appointment:'',talk.next?'下一步：'+talk.next:''].filter(Boolean).join('；')
      :s.invited?'已发一对一邀请':s.deferred?'本期暂不约':s.flag?'待发一对一邀请':'';
    lines.push([
      [s.name,s.role].filter(Boolean).join(' · '),
      source,
      link,
      work,
      session,
      notes,
      status,
      followup,
    ].map(csvCell).join(','));
  }
  saveFile('\uFEFF'+lines.join('\r\n'),'text/csv;charset=utf-8','jinqiu-lab-guests-'+dated(event.starts).slice(0,10)+'.csv');
}

function Observe({s,talk,over,refresh}:{s:Signup;talk?:HostTalk;over:boolean;refresh:Refresh}) {
  const [editing,set]=useState(!s.memo);
  const [writing,write]=useState(false);
  return <div class="spaced stack">
    {s.takeaway&&<div class="notice"><b>本人带回的结果</b><p class="words">{s.takeaway}</p></div>}
    {s.follow&&s.takeaway&&<p class="quote">AI 建议核对　{s.follow}</p>}
    {editing?<Form label="保存现场观察" kind="outline" submit={async v=>{
      await api('admin/guest',{signup:s.id,action:'observe',version:s.reviewVersion,memo:v.memo,flag:v.flag==='on'});
      set(false);await refresh();
    }}>
      <TextArea name="memo" label="你在现场看到什么？仅自己可见" initial={s.memo} min={0} max={500} rows={2} optional placeholder="哪句话推翻了之前的判断？下次想和他核对什么？"/>
      <label class="check"><input name="flag" type="checkbox" defaultChecked={!!s.flag}/>值得再单独聊聊</label>
    </Form>:<div>
      <p class="words"><b>{s.flag?'值得再聊':'现场观察'}　</b>{s.memo}</p>
      <button class="link subdued" onClick={()=>set(true)}>修改观察</button>
    </div>}
    {talk?<a class="inline" href="#one">一对一 · {talkLabels[talk.state]}</a>:s.invited?<p class="small muted">本期已邀请过，不再打扰。</p>:s.deferred?<p class="small muted">本期暂不约。对方带回新结果时会重新提醒。</p>:s.flag&&over&&!editing?
      writing?<Form label="发出一对一邀请" after={<button type="button" class="link" onClick={()=>write(false)}>取消</button>}
        submit={async v=>{await api('admin/guest',{action:'invite',signup:s.id,version:s.reviewVersion,confirm:v.confirm==='on',invitation:v.invitation});write(false);await refresh();}}>
        <TextArea name="invitation" label={'给 '+s.name+' 的邀请'} max={400} rows={3} min={6} initial={'你好，想接着上次的话题，单独聊二十分钟。'+(s.follow||'有哪一步，你已经改了主意？')}/>
        <label class="check"><input required type="checkbox" name="confirm"/>我已核对对象和原文，只把这段邀请发给本人。</label>
      </Form>:<div><button class="solid" onClick={()=>write(true)}>写一对一邀请</button></div>:null}
  </div>;
}

function Evidence({s}:{s:Signup}) {
  if(!s.ai)return <p class="small muted">本人选择人工审阅。</p>;
  const ready=s.clips.filter(c=>c.state==='ready');
  const waiting=s.clips.some(c=>c.state==='waiting');
  const label={apply:'报名',reply:'补充',result:'会后'};
  return <>
    {!!ready.length&&<div class="quote">
      <p class="small muted">本地 AI 按原文摘录，标签供参考</p>
      {ready.map(c=><p key={c.stage} class="small"><b>{label[c.stage]} · {c.facet}</b>　“{c.quote}”</p>)}
      {!s.takeaway&&<p class="small">待核对　{s.follow||s.question}</p>}
    </div>}
    {waiting?<p class="small muted" role="status">AI 正在整理原文，可先人工审阅。</p>:
      !ready.length&&<p class="small muted">暂无可核对的 AI 摘录，请直接看原文。</p>}
  </>;
}

function PersonalQuestion({s}:{s:Signup}) {
  if(!s.prompt)return null;
  return <div class="quote">
    <p class="small words">你问　{s.prompt}</p>
    {s.answer?<p class="words"><b>本人答复　</b>{s.answer}</p>:<p class="small muted">对方还没答复。是否回答由本人决定。</p>}
  </div>;
}

function ProofLine({proof}:{proof?:string}) {
  if(!proof)return null;
  const parts=proof.split(/(https?:\/\/\S+)/gu);
  return <p class="small words"><b>推荐或代表作　</b>{parts.map((part,i)=>/^https?:\/\//u.test(part)?
    <a key={i} class="inline" href={part} target="_blank" rel="noopener noreferrer">{part}</a>:part)}</p>;
}

function Participant({s,data,event:e,refresh}:Ready & {s:Signup}) {
  const pending=before(e);
  const review=async(decision:string)=>{
    await api('admin/meet',{...eventKey(e),action:'review',signup:s.id,version:s.revision,decision});
    await refresh();
  };
  const talk=data.conversations.find(t=>t.owner===s.owner && t.meeting===e.id);
  return <article class="entry">
    <div class="caption"><span class="identity">{s.attended?'已到场':seatText[s.state]}</span>
      <span>{s.role}</span><span>{viaText[s.via]||'直接访问'}</span>{!!s.intent&&<span>{intentText[s.intent]}</span>}<time>{when(s.created,true)}</time></div>
    <h3>{s.name}</h3><p class="words">{s.body}</p>
    <ProofLine proof={s.proof}/>
    {s.reply&&<div><p class="small muted">追问　{s.question}</p><p class="words"><b>补充　</b>{s.reply}</p></div>}
    <Evidence s={s}/>
    <PersonalQuestion s={s}/>
    {pending&&['applied','wait'].includes(s.state)&&!s.prompt&&<details class="fold">
      <summary>想请本人再说一句</summary>
      <Form key={s.revision} label="发给本人" kind="outline" submit={async v=>{
        await api('admin/meet',{...eventKey(e),action:'clarify',signup:s.id,version:s.revision,prompt:v.prompt,confirm:v.confirm==='on'});await refresh();
      }}>
        <TextArea name="prompt" label={'想问 '+s.name+' 什么？'} min={5} max={200} rows={2} placeholder="哪条修改意见真的让你多等了一天？"/>
        <label class="check"><input type="checkbox" name="confirm" required/>已核对对象和内容。本期只问一次，对方选答。这轮不交给 AI。</label>
      </Form>
    </details>}
    {pending&&!s.attended&&<div class="actions">
      {s.state!=='confirmed'&&<Action kind="outline" disabled={e.confirmed>=e.capacity} run={()=>review('confirmed')}>{e.confirmed>=e.capacity?'名额已满':s.state==='wait'?'确认递补':'确认席位'}</Action>}
      {s.state!=='wait'&&s.state!=='confirmed'&&<Action run={()=>review('wait')}>转候补</Action>}
      {s.state!=='declined'&&<Action kind="link danger" confirm={s.state==='confirmed'?'撤回已确认的席位？对方可能已经看过地址或加入外部群。':'本期不安排席位并告知本人？'} run={()=>review('declined')}>{s.state==='confirmed'?'收回席位':'本次不安排'}</Action>}
    </div>}
    {s.state==='confirmed'&&e.canMark&&<div class="actions">
      <Action kind={s.attended?'link subdued':'solid'} confirm={s.attended?'同时清除这次现场观察？':undefined}
        run={async()=>{await api('admin/meet',{...eventKey(e),action:'attendance',signup:s.id,version:s.revision,attended:!s.attended});await refresh();}}>
        {s.attended?'撤销到场':'登记到场'}</Action>
    </div>}
    {!!s.attended&&<Observe key={s.reviewVersion} s={s} talk={talk} over={e.phase==='ended'} refresh={refresh}/>}
  </article>;
}

export function Screening(props:Ready) {
  const {event:e,data}=props;
  const [query,setQuery]=useState('');
  const [filter,change]=useState('all');
  const [facet,sort]=useState('');
  const waiting=e.signups.some(s=>s.clips.some(c=>c.state==='waiting'));
  useEffect(()=>{
    if(!waiting||!data.channels.ai)return;
    const timer=window.setInterval(()=>{if(!document.hidden)props.refresh();},6000);
    return ()=>clearInterval(timer);
  },[waiting,data.channels.ai,props.refresh]);
  const facets=[...new Set(e.signups.flatMap(s=>s.clips.map(c=>c.facet)).filter(Boolean))];
  const rows=e.signups.filter(s=>[s.name,s.role,s.body,s.proof,s.intent?intentText[s.intent]:'',s.reply,s.prompt,s.answer,s.takeaway,s.memo].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
    .filter(s=>!facet||s.clips.some(c=>c.facet===facet))
    .filter(s=>filter==='all'||s.state===filter||filter==='answered'&&s.answer||filter==='asked'&&s.prompt&&!s.answer&&['applied','wait'].includes(s.state)||filter==='attended'&&s.attended||filter==='flag'&&s.flag||filter==='back'&&s.returned);
  const wait=e.signups.filter(s=>s.state==='wait').length;
  const list=[['all','全部'],['applied','待审核'],['asked','已问本人'],['answered','本人已答复'],['confirmed','已确认'],['wait','候补'],['declined','未安排'],['attended','到场'],['back','带回结果'],['flag','值得再聊']];
  return <section>
    <div class="between">
      <h2>{e.confirmed} / {e.capacity} 个席位已确认</h2>
      <button type="button" class="outline" disabled={!e.signups.length} onClick={()=>exportGuestsCsv(e,data.conversations)}>导出当期人才表 (CSV)</button>
    </div>
    <p class="small muted">{before(e)?'挑带着不同证据来的人。AI 只整理本人同意的材料，最后由你确认。活动前两小时可登记到场。':'回看现场观察和后来做过的事。会后 14 天内可补登记到场。'}</p>
    {before(e)&&!!wait&&e.confirmed<e.capacity&&<p class="notice spaced">有 {wait} 人在候补。现在可以确认递补。</p>}
    <div class="ops-filter spaced">
      <input aria-label="搜索报名" type="search" placeholder="称呼、经历、原话" value={query} onInput={x=>setQuery(x.currentTarget.value)}/>
      <select aria-label="报名进度" value={filter} onChange={x=>change(x.currentTarget.value)}>{list.map(([k,v])=><option value={k}>{v}</option>)}</select>
    </div>
    {!!facets.length&&<div class="actions">
      <select aria-label="按摘录内容找人" value={facet} onChange={x=>sort(x.currentTarget.value)}>
        <option value="">全部材料，含人工审核</option>
        {facets.map(f=><option key={f}>{f}</option>)}
      </select>
    </div>}
    {rows.map(s=><Participant key={s.id} s={s} {...props}/>)}
    {!rows.length&&<p class="empty spaced">{e.signups.length?'没有符合条件的报名。':'目前还没有人报名。'}</p>}
    {data.channels.ai&&<p class="small muted spaced">标签只描述这段话。确认席位前，记得也看只选了人工审核的报名。</p>}
  </section>;
}
function Conversation({r,refresh}:{r:HostTalk;refresh:Refresh}) {
  const save=async(action:string,other={})=>{await api('admin/conversation',{id:r.id,action,revision:r.revision,...other});await refresh();};
  return <section class="entry stack">
    <div class="caption"><span class="identity">{talkLabels[r.state]}</span>{r.title} · {when(r.changed)}</div>
    <h3>{r.name} · {r.role}</h3>
    <p class="words">{r.invitation}</p>
    {r.availability&&<p class="notice words">本人回复　{r.availability}</p>}
    {['accepted','scheduled'].includes(r.state)&&<>
      <Form label={r.appointment?'更新并告知本人':'发送约见安排'} kind="outline" submit={v=>save('schedule',v)}>
        <TextArea name="appointment" label="约见时间与方式" initial={r.appointment} rows={2} min={4} max={400} placeholder="请写明时区、地点或会议入口。只给本人看。"/>
      </Form>
    </>}
    {['accepted','scheduled','met'].includes(r.state)&&<details class="fold">
      <summary>{r.next?'查看后续计划':'已经聊过，记下下一步'}</summary>
      <Form label="保存深聊记录" kind="outline" submit={v=>save('met',v)}>
        <TextArea name="next" label="下一步 · 只给你看" min={3} max={600} rows={3} initial={r.next} placeholder="什么事值得一起做？谈融资前请另征本人同意。"/>
      </Form>
    </details>}
    {['invited','accepted','scheduled','met'].includes(r.state)&&<div>
      <Action kind="link subdued" confirm="结束这份邀请并告知对方？已约的外部日历需另行取消。" run={()=>save('close')}>结束交流</Action>
    </div>}
  </section>;
}

export function Conversations({data,refresh,goto}:{data:OpsData;refresh:Refresh;goto:(id:string)=>void}) {
  const [query,search]=useState('');
  const include=(name:string,title:string)=>[name,title].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const decide=async(s:Signup)=>{await api('admin/guest',{action:s.deferred?'reopen':'defer',signup:s.id,version:s.reviewVersion});await refresh();};
  const candidates=data.monthly.dates.filter(m=>m.phase==='ended').flatMap(m=>m.signups.filter(s=>s.attended && !s.invited &&
    !data.conversations.some(r=>r.meeting===m.id&&r.owner===s.owner)).map(s=>({s,m})))
    .sort((a,b)=>b.s.flag-a.s.flag||Number(!!b.s.returned)-Number(!!a.s.returned));
  const ongoing=data.conversations.filter(t=>['accepted','scheduled'].includes(t.state));
  const urgent=candidates.filter(({s})=>!s.deferred&&(s.flag||s.returned));
  const later=candidates.filter(({s})=>s.deferred);
  return <section>
    <h2>谁值得再聊一次？</h2>
    <p class="small muted">先看你现场标记的人，再看带回结果的人。只给实际到场的伙伴写邀请。</p>
    {(candidates.length+data.conversations.length>3)&&<input type="search" class="spaced" aria-label="查找深聊记录" placeholder="称呼或活动主题" value={query} onInput={x=>search(x.currentTarget.value)}/>}
    {!!ongoing.length&&<div class="spaced">
      <h3>等你约时间或记下一步 · {ongoing.length}</h3>
      {ongoing.filter(t=>include(t.name,t.title)).map(r=><Conversation key={r.id+r.revision} r={r} refresh={refresh}/>)}
    </div>}
    {!!urgent.length&&candidates.length>1&&<p class="caption spaced">现场标记或已有回访 · {urgent.length} 人</p>}
    {candidates.filter(({s,m})=>!s.deferred&&include(s.name,m.title)).map(({s,m})=><article key={s.id} class="entry">
      <div class="caption"><span class="identity">{s.flag?'你标记过':s.returned?'有新结果':'已到场'}</span> {m.title}</div>
      <h3>{s.name} · {s.role}</h3>
      <details class="fold" open={!s.memo&&!s.takeaway}>
        <summary>对照报名和补充</summary>
        <p class="words">{s.body}</p>
        <ProofLine proof={s.proof}/>
        {!!s.intent&&<p class="small words"><b>参与意愿　</b>{intentText[s.intent]}</p>}
        {s.reply&&<p class="words">补充　{s.reply}</p>}
        <Evidence s={s}/>
        <PersonalQuestion s={s}/>
      </details>
      <button type="button" class="link" onClick={()=>goto(m.id)}>查看这一期的现场记录</button>
      <Observe key={s.reviewVersion} s={s} over refresh={refresh}/>
      <div><Action kind="link subdued" run={()=>decide(s)}>这次暂不约，不通知对方</Action></div>
    </article>)}
    {!candidates.length&&!data.conversations.length&&<p class="empty spaced">还没有需要跟进的人。见面时在“报名筛选与到场”里记下观察。</p>}
    {!!later.length&&<details class="fold">
      <summary>暂不约 · {later.length} 人</summary>
      <p class="small muted">本人补了新结果，会重新出现在上面。</p>
      {later.filter(({s,m})=>include(s.name,m.title)).map(({s,m})=><div class="between" key={s.id}>
        <span>{s.name} · {m.title}</span><Action run={()=>decide(s)}>放回待看</Action>
      </div>)}
    </details>}
    {data.conversations.filter(t=>!ongoing.includes(t)&&include(t.name,t.title)).map(r=><Conversation key={r.id+r.revision} r={r} refresh={refresh}/>)}
  </section>;
}
