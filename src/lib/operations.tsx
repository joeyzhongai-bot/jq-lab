import {useEffect,useState} from 'preact/hooks';
import {api,qUrl,when,type Fields} from './lab';
import {Action,Arrow,Copy,Form} from './ui';
import {hostStage,stages,tabNames,eventKey,before,sourceTag,counts,type OpsData,type Refresh,type Meeting,type Mirror,type Stage} from './ops';
import {dated,publicLabel,meetUrl,saveFile,viaText} from './meeting';
import {Screening,Conversations} from './guest-desk';
import {PeopleDesk} from './people-desk';
import {Outreach} from './outreach';
import {Debrief} from './debrief';

type DeskProps={data:OpsData;refresh:Refresh};
function Arrange({data,event:e,finish,back}:{data:OpsData;event?:Meeting;finish:(id:string)=>Promise<void>;back?:()=>void}) {
  const [original]=useState(e?.revision);
  const stale=original!==e?.revision;
  const topics=data.active.filter(p=>p.scope==='public'&&!p.parent);
  const [topic,pick]=useState(e?.question||'');
  const [title,setTitle]=useState(e?.title||'');
  const [body,setBody]=useState(e?.intro||'');
  const [status,show]=useState('');
  const [busy,lock]=useState(false);
  const compose=async()=>{
    lock(true);
    try {
      const r=await api<{value:{intro:string};source:string;count:number}>('admin/prepare',{mode:'compose',question:topic});
      setBody(r.value.intro);
      show(sourceTag(r.source)+' · 参考了 '+r.count+' 条公开回应，请核对。');
    } finally {lock(false);}
  };
  async function submit(v:Fields) {
    if(stale)throw Error('安排已更新，请先取消编辑，核对最新安排。');
    const r=await api<{id:string}>('admin/meet',{...v,action:e?'edit':'publish',...(e?eventKey(e):{}),
      consent:v.consent==='on',capacity:Number(v.capacity),minutes:Number(v.minutes)});
    await finish(r.id);
  }
  return <section class="stack">
    <h2>{e?'调整这次安排':'安排一次见面'}</h2>
    <p class="small muted">每个自然月一场。先选一个有分歧的问题，请做过不同选择的人见面。</p>
    {stale&&<p role="alert" class="notice">其他窗口改过这次安排。请先复制要保留的文字，再点取消，核对最新安排。</p>}
    <Form submit={submit} lock={busy||stale} label={e?'保存并通知报名人':'开放报名并提醒订阅者'}
      after={back&&<button class="link" type="button" onClick={back}>取消</button>}>
      <label class="field">从哪道题开始？
        <select name="question" value={topic} disabled={busy} onChange={x=>{
          const id=x.currentTarget.value;
          if(!title||title===topics.find(p=>p.id===topic)?.title)setTitle(topics.find(p=>p.id===id)?.title||'');
          pick(id);show('');
        }}>
          <option value="">单独发起，不关联讨论</option>
          {topics.map(p=><option value={p.id} key={p.id}>{p.title}</option>)}
        </select>
      </label>
      <label class="field">见面主题<input name="title" minLength={3} maxLength={70} value={title} required onInput={x=>setTitle(x.currentTarget.value)}/></label>
      <div>
        <label class="field">公开邀请
          <textarea name="intro" required minLength={5} maxLength={600} rows={4} value={body} readOnly={busy}
            placeholder="谁来最合适？带什么来，散场前想一起弄明白什么？" onInput={x=>setBody(x.currentTarget.value)}/>
        </label>
        {topic&&<Action run={compose} confirm={body?'用新草稿替换现有邀请？':undefined}>{data.channels.ai?'让 AI 根据讨论拟邀请':'根据主题拟邀请'}</Action>}
        {status&&<p class="small muted" role="status">{status}</p>}
      </div>
      <div class="twins">
        <label class="field">城市<input name="city" maxLength={24} required defaultValue={e?.city}/></label>
        <label class="field">开始时间 · 北京时间<input name="time" type="datetime-local" required defaultValue={e?dated(e.starts):''}/></label>
        <label class="field">时长（分钟）<input name="minutes" type="number" inputMode="numeric" min="15" max="720" required defaultValue={e?.minutes||120}/></label>
        <label class="field">席位（人）<input name="capacity" type="number" inputMode="numeric" min={e?.confirmed||1} max="500" required defaultValue={e?.capacity||35}/></label>
      </div>
      <label class="field">详细地址 · 只给确认席位的人
        <input name="venue" required minLength={2} maxLength={200} defaultValue={e?.venue} placeholder="街道、楼层、房间与入口"/>
      </label>
      <label class="check"><input name="consent" type="checkbox" required/>已核对信息，公开文字不含详细地址。{e?'同意通知本期报名人。':'同意向已订阅的人发送站内提醒。'}</label>
    </Form>
  </section>;
}

const metrics=['报名','确认席位','实际到场','带回结果','已邀深聊','已约时间','已深聊'];
function downloadTotals({monthly:{dates,history}}:OpsData) {
  const all=[['月份','城市','主题',...metrics],
    ...dates.filter(e=>e.phase!=='cancelled').map(e=>[dated(e.starts).slice(0,7),e.city,e.title,...counts(e)]),
    ...history.map(m=>[m.month,m.city,m.title,m.applied,m.confirmed,m.attended,m.returned,m.invited,m.booked,m.met])];
  const escape=(v:string|number)=>{
    const raw=String(v).replace(/[\r\n\t]+/gu,' ').trim();
    const text=/^[=+@-]/u.test(raw.normalize('NFKC'))?"'"+raw:raw;
    return '"'+text.replaceAll('"','""')+'"';
  };
  saveFile('\ufeff'+all.map(row=>row.map(escape).join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8','monthly-'+dated(Date.now()).slice(0,10)+'.csv');
}
function MirrorControl({id,revision,mirror:m,refresh}:{id:string;revision:number;mirror:Mirror;refresh:Refresh}) {
  const states:Record<string,string>={on:'同步中',error:'暂停，需核对回执',working:'正在写入',changed:'目标已变',off:'已关闭',done:'已归档'};
  const save=async(enabled:boolean)=>{
    try{await api('admin/mirror',{id,revision,changed:m.changed,target:m.target,enabled,confirm:true});}
    finally{await refresh();}
  };
  if(m.state==='done')return <p class="small muted">已将人数汇总归档至 {m.target}。</p>;
  return <details class="fold">
    <summary>飞书多维表格 · {m.target?states[m.state]:'未接入'}</summary>
    <div class="stack">
      <p class="small muted">{m.target?'目标表 · '+m.target+'。开启后先写入一条记录，此后每分钟检查变化，只更新这一行。会后 30 天归档。':'目前可导出 CSV 导入表格。在正式服务器配置应用和目标表后，可为本期单独开启同步。'}</p>
      <p class="small">仅包含公开月份、城市、主题、归档状态，以及报名、席位、到场、回访、邀请、约见和深聊人数。请限制表格的查看权限。</p>
      {!!m.changed&&<p class="small muted">最近更新 · {when(m.changed,true)}（北京时间）</p>}
      {m.state==='error'&&<p class="small error">请先在飞书核对有没有写入，检查表头和编辑权限。已经写入但未获回执时，重新开启可能重复建行。</p>}
      {m.state==='changed'&&<p class="small error">目标配置已变更。请先停止旧的同步，再核对新表。</p>}
      <div class="actions">
        {!!m.target&&['off','error'].includes(m.state)&&<Action kind="outline" confirm={'允许将本期汇总人数持续写入“'+m.target+'”？'} run={()=>save(true)}>
          {m.state==='error'?'核对过了，恢复同步':'开启本期人数同步'}
        </Action>}
        {['on','error','changed'].includes(m.state)&&<Action confirm="停止以后更新？已经写入的表格记录会保留。" run={()=>save(false)}>停止同步</Action>}
      </div>
    </div>
  </details>;
}
function Agenda({data,event:e,refresh,choose}:{event?:Meeting;choose:(id:string)=>void}&DeskProps) {
  const [mode,set]=useState<'new'|'edit'|'show'>(e?'show':'new');
  const [saved,done]=useState('');
  const {history,cities}=data.monthly;
  const count=cities.reduce((a,b)=>a+b.total,0);
  const update=async(action:string)=>{
    await api('admin/meet',{...eventKey(e!),action,confirm:true});done('');await refresh();
  };
  const finish=async(id:string)=>{
    await refresh();choose(id);set('show');done(mode==='edit'?'修改已保存，已通知报名人。':'报名已开放。');
  };
  return <div class="stack">
    <details class="fold">
      <summary>{count} 人订阅了见面消息{cities[0]?.city?' · '+cities[0].city+' '+cities[0].total+' 人':''}</summary>
      <p class="small">{cities.map(c=>(c.city||'不限城市')+' '+c.total+' 人').join('　')||'还没有人填写意向。'}</p>
      <div class="actions"><a class="link" href="/meet/">查看报名入口 <Arrow angle={-45}/></a>
        <Copy label="复制公开入口" text={location.origin+'/meet/?via=referral'}/></div>
    </details>
    {(mode!=='show'||!e)?<Arrange data={data} finish={finish} event={mode==='edit'?e:undefined} back={e?()=>set('show'):undefined}/>:<>
      {saved&&<p class="notice" role="status">{saved}</p>}
      <section>
        <div class="caption">{publicLabel(e)} · {e.minutes} 分钟</div>
        <h2>{e.title}</h2>
        <p class="words">{e.intro}</p>
        {e.venue&&<details class="fold"><summary>查看详细地址</summary><p class="words">{e.venue}</p></details>}
        <div class="actions">
          <a href={meetUrl(e.id)} class="link">查看活动页 <Arrow angle={-45}/></a>
          {before(e)&&<Copy text={location.origin+meetUrl(e.id)+'&via=referral'} label="复制邀请链接"/>}
          {e.topic&&<a class="link" href={qUrl(e.question!)}>原讨论</a>}
        </div>
        {e.phase!=='cancelled'&&<>
          <div class="metrics">{counts(e).slice(0,e.phase==='ended'?7:4).map((n,i)=><div key={i}><strong>{n}{i===1?' / '+e.capacity:''}</strong><span>{metrics[i]}</span></div>)}</div>
          <div class="actions">
            <a class="solid" href={e.phase==='ended'?'#one':'#guests'}>{before(e)?'审核报名':e.phase==='ended'?'筛选深聊对象':'登记到场'} <Arrow/></a>
            <a class="link" href="#outreach">通知与群</a>
            <a class="link" href="#debrief">{before(e)?'准备讨论提纲':'整理复盘'}</a>
          </div>
          <p class="small muted spaced">开始前 24 小时内提醒已确认的人。结束后一周，提醒已到场且还没回访的人。</p>
          {!!e.sources.length&&<details class="fold">
            <summary>从哪里报名，后来聊得怎样？</summary>
            <table class="origins" aria-label="按报名来源汇总">
              <thead><tr><th scope="col">报名入口</th><th scope="col">报名</th><th scope="col">到场</th><th scope="col">已邀</th><th scope="col">已聊</th></tr></thead>
              <tbody>{e.sources.map(x=><tr key={x.via}><th scope="row">{viaText[x.via]||viaText.site}</th>
                <td>{x.applied}</td><td>{x.attended}</td><td>{x.invited}</td><td>{x.met}</td></tr>)}</tbody>
            </table>
            <p class="small muted">按报名时的链接统计。已邀和已聊只算一对一。撤回报名后不再计入，活动结束 30 天后只保留全场汇总。</p>
          </details>}
          {before(e)&&<details class="fold"><summary>调整报名和安排</summary>
            <div class="actions">
              <button type="button" class="link" onClick={()=>set('edit')}>修改安排</button>
              <Action run={()=>update(e.phase==='paused'?'resume':'pause')}>{e.phase==='paused'?'恢复报名':'暂停报名'}</Action>
              <Action kind="link danger" confirm="将通知报名人和订阅者，清除本期报名与群入口。已发出的外部消息、已建的群请另外处理。确认取消？" run={()=>update('cancel')}>取消本期</Action>
            </div>
          </details>}
        </>}
      </section>
      <div class="actions">
        <button type="button" class="outline" onClick={()=>set('new')}>安排下一期</button>
        <button type="button" class="link" onClick={()=>downloadTotals(data)}>导出各期人数 CSV</button>
      </div>
      {(e.phase!=='cancelled'||e.mirror.state!=='off')&&<MirrorControl {...eventKey(e)} mirror={e.mirror} refresh={refresh}/>}
    </>}
    {!!history.length&&<details class="fold">
      <summary>往期见面 · {history.length} 场</summary>
      {history.map(h=><article key={h.meeting} class="entry">
        <div class="caption">{h.month} · {h.city}</div><h3>{h.title}</h3>
        <p class="small muted">{h.applied} 人报名，{h.confirmed} 人确认，{h.attended} 人到场，{h.returned} 人带回结果。邀请 {h.invited} 人深聊，约定 {h.booked} 人，已聊 {h.met} 人。</p>
        {h.mirror.state!=='off'&&<MirrorControl id={h.meeting} revision={h.revision} mirror={h.mirror} refresh={refresh}/>}
        {h.idea&&<div class="quote"><b>{h.idea}</b><p class="words">{[h.evidence,h.counter,h.plan].filter(Boolean).join('\n')}</p>
          <Action kind="link danger" confirm="删除这期归档的私密记录？汇总人数和另存的线索会保留。" run={async()=>{
            await api('admin/brief',{id:h.meeting,revision:h.revision,changed:h.draftChanged,remove:true});await refresh();
          }}>删除归档笔记</Action>
        </div>}
      </article>)}
      <button type="button" class="link" onClick={()=>downloadTotals(data)}>导出各期人数 CSV</button>
    </details>}
  </div>;
}

export function Operations({data,refresh}:DeskProps) {
  const [stage,setStage]=useState(hostStage);
  const [id,pick]=useState('');
  const [selected,choose]=useState<string[]>([]);
  const list=data.monthly.dates;
  const fallback=stage==='guests'?list.find(m=>before(m)&&m.signups.some(s=>s.state==='applied'||s.state==='wait'&&m.capacity>m.confirmed)):undefined;
  const event=list.find(m=>m.id===id)||fallback||list[0];
  const go=(value:Stage)=>{location.hash=value;};
  const select=(value:string)=>{pick(value);choose([]);};
  useEffect(()=>{
    const change=()=>{setStage(hostStage());if(hostStage()!=='outreach')choose([]);};
    window.addEventListener('hashchange',change);
    return ()=>window.removeEventListener('hashchange',change);
  },[]);
  useEffect(()=>{if(!id&&event)pick(event.id);},[id,event?.id]);
  const live=event&&event.phase!=='cancelled';
  const params={data,event,refresh};
  return <div class="stack">
    <div class="ops-filter">
      <select aria-label="运营工作" value={stage} onChange={x=>go(x.currentTarget.value as Stage)}>
        {stages.map(k=><option key={k} value={k}>{tabNames[k]}</option>)}
      </select>
      {stage!=='one'&&!!list.length&&<select aria-label="选择见面场次" value={event?.id} onChange={x=>select(x.currentTarget.value)}>
        {list.map(m=><option key={m.id} value={m.id}>{when(m.starts)} · {m.title}{m.phase==='cancelled'?'（已取消）':''}</option>)}
      </select>}
    </div>
    {stage==='meet'?<Agenda key={event?.id} {...params} choose={select}/>:
      stage==='one'?<Conversations data={data} refresh={refresh} goto={v=>{select(v);go('guests');}}/>:
      stage==='members'?<PeopleDesk key={event?.id} {...params} choose={ids=>{choose(ids);go('outreach');}}/>:
      !live?<p class="empty">请先<a class="inline" href="#meet">安排一次见面</a>或切换场次。</p>:
      stage==='guests'?<Screening key={event.id} {...params}/>:
      stage==='outreach'?<Outreach key={event.id+event.revision} {...params} selected={selected}/>:
      <Debrief key={event.id} {...params}/>}
  </div>;
}
