import { render } from 'preact';
import { sections } from '../site.config';
import { useEffect,useState } from 'preact/hooks';
import {dated,meetUrl,returnCalendar,seatText} from './meeting';
import { type Conversation,talkLabels,type Discovery,type EventPage,type Item,type Personal,type Room,api,qUrl,roomUrl,useResource,when } from './lab';
import { TrialCard } from './trials';
import { Drafts,Network,Task,type Reload } from './connect';
import {Action,Arrow,Follow,Form,Loading,RecoveryTip} from './ui';
import {RecoveryCard} from './recovery';

function Guest({refresh}:{refresh:Reload}) {
  return <>
    <h1>我的进展</h1>
    <p class="lede">之前在微信里报的名？先回微信打开本站。换到 Safari 或其他浏览器，请用找回码。</p>
    <div class="notice spaced">
      <Form label="找回我的内容" submit={async (v,form)=>{
        await api('recover',v);
        form.reset();
        if(!(await api<{member:boolean}>('status')).member)throw Error('浏览器未能保存身份。请允许本站使用 Cookie，再试一次。');
        await refresh();
      }}>
        <label class="field">我的找回码<input type="password" required name="code" autoComplete="off" autoCapitalize="none" spellcheck={false} maxLength={80} placeholder="粘贴你保存的找回码"/></label>
        <p class="small muted">还没保存？趁原浏览器仍登录，去「我的」里的设置生成找回码。请勿转发。</p>
      </Form>
    </div>
    <h2 class="section">第一次来？</h2>
    <p class="small muted">无需注册。提问、留介绍或报名后，就能在这里查看进展。</p>
    <div class="actions spaced">
      <a href="/discover/" class="outline">说说我在做什么 <Arrow/></a><a href="/questions/" class="link">看看最近的话题</a>
      <a href="/community/?mode=private" class="link">私下申请</a>
      <a href="/meet/" class="link">每月线下见面</a>
    </div>
  </>;
}

function Unsubscribe({token}:{token:string}) {
  const [done,setDone]=useState(false);
  return <section class="stack">
    <h1>{done?'已关闭邮件提醒':'关闭邮件提醒'}</h1>
    {done?<p role="status">邮箱已移除。站内消息和活动报名不受影响。</p>:<>
      <p>只关闭收到这封邮件的邮箱对应的提醒，并移除邮箱。你仍可以在「我的」查看站内消息。</p>
      <div><Action kind="solid" run={async()=>{
        await api('email/unsubscribe',{token,confirm:true});
        setDone(true);
      }}>确认退订</Action></div>
    </>}
    <a class="link" href="/me/">回到我的进展 <Arrow/></a>
  </section>;
}

function Settings({me,refresh}:{me:Personal;refresh:Reload}) {
  const [notice,setNotice]=useState('');
  const [renewed,setRenewed]=useState(false);
  const [pending,setPending]=useState(false);
  const m=me.account!;
  return <div class="stack">
    <section class="box">
      <h2>保存找回码</h2>
      <p class="small muted spaced" role="status">{renewed&&'已续期。'}本次登录有效期为 90 天，{me.expires&&when(me.expires,true)}（北京时间）到期。</p>
      {me.expiring&&!m.suspended&&<Action kind="outline" run={async()=>{
        await api('renew',{});
        await refresh();
        setRenewed(true);
      }}>从今天起再登录 90 天</Action>}
      {!m.suspended&&<RecoveryCard settings hasCode={!!m.hasCode} refresh={refresh}/>}
    </section>
    {(me.mail||m.email)&&<section class="box stack">
      <h2>邮件提醒</h2>
      {m.email?<><p>你已确认 {m.email}。提醒邮件不含消息原文，每封邮件都可以直接退订。</p>
        <div><Action run={async()=>{await api('email/off',{});setNotice('已关闭提醒并移除邮箱。');await refresh();}}>关闭并移除邮箱</Action></div></>:
        pending?<Form submit={async v=>{await api('email/verify',v);setPending(false);setNotice('提醒已开启。');await refresh();}} label="确认开启"
          after={<button type="button" class="link" onClick={()=>setPending(false)}>重填邮箱</button>}>
          <label class="field">输入邮件里的六位确认码<input name="code" required inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6}/></label>
          <p class="small muted">十分钟内有效。</p>
        </Form>:
        <Form submit={async v=>{await api('email/request',{email:v.email,consent:v.consent==='on'});setPending(true);setNotice('');}} label="发送确认码" kind="outline">
          <label class="field">邮箱<input type="email" autoComplete="email" required name="email" maxLength={254}/></label>
          <label class="check"><input type="checkbox" required name="consent"/><span>确认后，用这个邮箱接收新消息提醒。随时可以关闭。</span></label>
        </Form>}
      {notice&&<p class="status" role="status">{notice}</p>}
    </section>}
    <div class="actions">
      <Action confirm={m.hasCode?'请确认已保存找回码。退出当前浏览器？':'你还没生成找回码，退出后无法再找回。仍要退出？'} run={async()=>{await api('logout',{});location.replace('/me/');}}>退出当前设备</Action>
      <Action kind="link danger" confirm="这会永久移除你的站内身份、提问及其下的回应、相关介绍和私聊。单独留给锦秋Lab 的来信和提纲按原期限保留。仍要注销？" run={async()=>{
        await api('erase',{confirm:true});location.replace('/me/');
      }}>注销并删除社区记录</Action>
      <a class="link subdued" href="/rules/">社区规则与隐私</a>
    </div>
  </div>;
}

function Post({p,refresh}:{p:Item;refresh:Reload}) {
  const personal=p.scope==='private';
  const directed=p.tag==='定向介绍';
  const label=p.state==='live'?(directed?'已发出介绍':personal?'已通过':'已公开'):p.state==='declined'?'建议修改':'审核中';
  return <article class="entry">
    <div class="caption">{p.tag} <time>{when(p.created)}</time> <span class="identity">{label}</span></div>
    <h3>{p.title||p.topic}</h3>
    <p class="words">{p.body}</p>
    {p.reason&&<p class="quote">主持人的建议　{p.reason}</p>}
    {!!p.open&&!personal&&p.state!=='declined'&&<div class="between">
      {!!p.scout&&<span class="small muted">{p.state==='pending'?'审核通过后开始留意伙伴':'正在留意互补的伙伴，每七天最多提醒一次'}</span>}
      {(!!p.scout||p.state==='live')&&<Action kind="link" confirm={p.scout?undefined:'只根据这段公开内容留意愿意被介绍的伙伴，每七天最多一次，有合适的再提醒。'}
        run={async()=>{await api('scout',{post:p.id,action:p.scout?'pause':'start',consent:!p.scout});await refresh();}}>{p.scout?'暂停伙伴提醒':'帮我留意互补的伙伴'}</Action>}
    </div>}
    <div class="actions">
      {p.state==='live'&&!personal&&<a class="link" href={qUrl(p.parent||p.id)}>查看讨论{p.replies?' · '+p.replies+' 条回应':''} <Arrow size={16}/></a>}
      {p.state==='live'&&!!p.open&&!personal&&<a class="link" href={'/me/?post='+p.id+'#network'}>用这条找人</a>}
      {p.state==='live'&&!directed&&<Action kind="link subdued" confirm={p.open?
        '暂停后，已有私聊和原文都会保留。伙伴提醒、Agent 授权和未完成的介绍、交流请求将停止。确认暂停？':
        personal?'同意主持人再次向你发出介绍邀请？':'愿意让主持人依据这段话介绍你？其他成员的 Agent 提问需要另行开启。'}
        run={async()=>{await api('open',{id:p.id,open:!p.open});await refresh();}}>{p.open?'暂停介绍':'接受介绍'}</Action>}
      {p.state==='live'&&!!p.open&&!personal&&<Action kind="link subdued" confirm={p.acceptAgent?
        '停止接收新提问，取消这条内容收到的待答和待审 Agent 请求？主持人仍可以介绍你。':
        '允许其他成员授权的 Agent 就这条公开内容向你提问？你可自己回答或不答。'}
        run={async()=>{await api('open',{id:p.id,open:true,acceptAgent:!p.acceptAgent});await refresh();}}>{p.acceptAgent?'关闭 Agent 提问':'允许 Agent 提问'}</Action>}
      <Action kind="link danger" confirm={(p.state==='live'&&!!p.open&&!directed?'只想停止新介绍？请取消，改选「暂停介绍」。':'')+
        '撤回会永久删除这条内容、相关回应、Agent 任务和介绍，双方的相关私聊也会一并删除。确认撤回？'} run={async()=>{
        await api('withdraw',{id:p.id});await refresh();
      }}>撤回</Action>
    </div>
  </article>;
}

function Invitation({r,refresh}:{r:Room;refresh:Reload}) {
  async function decide(action:string) {
    const data=await api<{state:string}>('decide',{id:r.id,action});
    if (data.state==='active') location.assign(roomUrl(r.id));
    else await refresh();
  }
  return <article class="entry">
    <div class="caption"><strong class="identity">{r.name}</strong>{r.role}<span>
      {r.state==='active'?'已开通私聊':r.state==='invited'?(r.mine?'等对方回应':'主持人想介绍你们认识'):'本次介绍已结束'}
    </span></div>
    <p class="words">{r.note}</p>
    {r.topic && <a class="link subdued" href={qUrl(r.topic)}>{r.title} <Arrow size={15} angle={-45}/></a>}
    {r.state==='active'&&<div class="between">
      <a class="solid" href={roomUrl(r.id)}>继续交流 <Arrow/></a>
      <span class="small muted">{when(r.due)} 回来看结果</span>
    </div>}
    {r.state==='invited'&&<>
      {r.body && <p class="quote words">{r.body}</p>}
      <p class="small muted">邀请两周内有效。两边都愿意才开通私聊，不交换联系方式。</p>
      <div class="actions spaced">
        {!r.mine&&<Action kind="solid" run={()=>decide('accept')}>愿意认识</Action>}
        <Action confirm="这次介绍将结束。对方不会收到拒绝理由。" run={()=>decide('decline')}>{r.mine?'撤回同意':'这次先不约'}</Action>
      </div>
    </>}
  </article>;
}

function AppointmentCalendar() {
  const [saved,mark]=useState(false);
  return <details class="fold">
    <summary>存到日历</summary>
    <Form label="下载日历文件" kind="outline" submit={async v=>{
      returnCalendar(Date.parse(v.start+'+08:00'),'appointment',Number(v.minutes));
      mark(true);
    }}>
      <p class="small muted">请对照上面的安排填写北京时间。日历只记录时段和本站入口，不含姓名、地点或对话。</p>
      <label class="field">开始时间（北京时间）<input type="datetime-local" name="start" step={60} min={dated(Date.now())} required onInput={()=>mark(false)}/></label>
      <label class="field">时长（分钟）<input type="number" name="minutes" inputMode="numeric" min={1} max={240} defaultValue="30" required onInput={()=>mark(false)}/></label>
    </Form>
    {saved&&<p class="small muted" role="status">请确认导入日历。改期或取消后，请同步修改自己的日历。</p>}
  </details>;
}

function OneToOne({talk,refresh}:{talk:Conversation;refresh:Reload}) {
  const [accept,set]=useState(false);
  const act=async(action:string,v?:Record<string,string>)=>{
    await api('conversation',{id:talk.id,revision:talk.revision,action,availability:v?.availability||'',consent:v?.consent==='on'});
    await refresh();
  };
  return <article class="box stack">
    <div class="caption"><strong class="identity">{talk.state==='invited'?'一对一邀请':'一对一交流'}</strong>{talkLabels[talk.state]}</div>
    <h3>{talk.title}</h3>
    <p class="words">{talk.invitation}</p>
    {talk.state==='invited'?<>
      <p class="small muted">邀请两周内有效。婉拒不影响下次报名。此次交流不代表投资意向。</p>
      {!accept?<div class="actions">
        <button type="button" class="solid" onClick={()=>set(true)}>愿意聊聊 <Arrow/></button>
        <Action kind="link subdued" confirm="这次先不约？不需要说明理由。" run={()=>act('decline')}>这次先不约</Action>
      </div>:<Form label="接受邀请" submit={v=>act('accept',v)} after={<button class="link" type="button" onClick={()=>set(false)}>返回</button>}>
        <label class="field">{talk.bookingAvailable?'接受后可以直接选时段，也可以先留言':'什么时候方便？'}<textarea name="availability" rows={2} maxLength={260} required={!talk.bookingAvailable} minLength={2} placeholder={talk.bookingAvailable?'选填。预约成功以日历确认为准。':'给两个时间和时区。'}/></label>
        <label class="check"><input type="checkbox" name="consent" required/>同意主持人就这次交流与我联系。时间由双方确认。</label>
      </Form>}
    </>:<>
      {!!talk.availability&&<p class="small muted">你写的时间 · {talk.availability}</p>}
      {talk.booking&&<a class="link" href={talk.booking.url} target="_blank" rel="noreferrer">去{talk.booking.provider}确认时段 <Arrow angle={-45}/></a>}
      {talk.appointment&&<p class="notice words">主持人的安排　{talk.appointment}</p>}
      {talk.state==='scheduled'&&talk.appointment&&<AppointmentCalendar key={talk.revision}/>}
      <div class="actions">
        <Action kind="link subdued" confirm="结束站内交流？已约的外部日历请另行取消。" run={()=>act('close')}>结束这次交流</Action>
        <Action kind="link danger" confirm="删除本次一对一记录？外部日历请另行处理。" run={()=>act('erase')}>删除记录</Action>
      </div>
    </>}
  </article>;
}

function DiscoveryNote({item,refresh}:{item:Discovery;refresh:Reload}) {
  const [asking,ask]=useState(false);
  const [sent,send]=useState(false);
  const link=qUrl(item.parent||item.target)+(item.parent?'#reply-'+item.target:'');
  if(sent)return <p role="status">申请已交给主持人，双方确认后才能私聊。</p>;
  return <section class="box stack discovery-note">
    <div class="between"><span class="identity">可能互补的伙伴 · {when(item.delivered)}</span>
      <Action kind="link subdued" run={async()=>{await api('scout',{action:'dismiss',post:item.anchor,target:item.target});await refresh();}}>略过这次</Action>
    </div>
    <h2>{item.idea}</h2>
    <div>
      <a href={link} class="inline">{item.name} · {item.topic}</a>
      <p class="quote words">{item.body}</p>
    </div>
    <p>{item.why}</p><p class="small muted">{item.step}</p>
    <div class="actions">
      <button type="button" class={asking?'link':'solid'} onClick={()=>ask(!asking)}>{asking?'先不申请':'请主持人介绍'}</button>
      {!!item.askable&&<a class="link" href={'/me/?post='+item.anchor+'&target='+item.target+'#network'}>交给我的 Agent <Arrow angle={-45} size={15}/></a>}
    </div>
    {asking&&<Form label="交给主持人" submit={async v=>{await api('request',{post:item.anchor,target:item.target,question:v.question});send(true);await refresh();}}>
      <label class="field">你想和对方一起试什么？
        <textarea name="question" rows={3} minLength={5} maxLength={220} required defaultValue={item.step}/>
      </label><p class="small muted">主持人先看这段话，双方同意后才能私聊。</p>
    </Form>}
  </section>;
}
function Messages({me,refresh}:{me:Personal;refresh:Reload}) {
  const [expanded,expand]=useState(false);
  const [earlier,setEarlier]=useState<EventPage>();
  const events=[...(me.events||[]),...(earlier?.events||[])];
  const more=earlier?.moreEvents??me.moreEvents;
  const compact=!!me.conversations?.some(t=>t.state==='invited'||t.state==='accepted'||t.state==='scheduled');
  const visible=expanded?events:compact?[]:events.filter(e=>!e.expired).slice(0,3);
  const unseen=me.unread-visible.filter(e=>!e.expired && e.id>me.account!.seen).length;
  async function loadMore() {
    const page=await api<EventPage>('events?before='+events[events.length-1].id);
    setEarlier({events:[...(earlier?.events||[]),...page.events],moreEvents:page.moreEvents});
  }
  async function mark() {
    await api('seen',{id:visible[0].id,oldest:visible[visible.length-1].id});
    window.dispatchEvent(new Event('lab:seen'));
    await refresh();
  }
  if(!events.length)return null;
  return <section class="notice">
    <div class="between">
      <strong>{me.unread?me.unread+' 条新消息':'最近消息'}</strong>
      {(expanded||events.length>visible.length)&&<button type="button" class="link" aria-expanded={expanded}
        onClick={()=>expand(!expanded)}>{expanded?'收起':compact?'查看消息':'查看更多'}</button>}
    </div>
    {visible.map(e=><p class="small" key={e.id}>
      <time class="muted">{when(e.created)}</time>　{e.expired?<span class="muted">已失效 · <del>{e.text}</del></span>:<>
        {e.id>me.account!.seen&&<span class="identity">未读　</span>}
        <span class="words">{e.text}</span>
        {e.meeting&&<a class="inline" href={meetUrl(e.meeting)}> 见面详情</a>}
        {e.topic&&<a class="inline" href={qUrl(e.topic)}>看讨论</a>}
      </>}
    </p>)}
    {expanded&&more&&<div class="between">
      <Action run={loadMore}>加载更早的消息</Action>
      {unseen>0&&<span class="small muted" role="status">还有 {unseen} 条未读</span>}
    </div>}
    {me.unread>0&&unseen===0&&<Action run={mark}>全部标为已读</Action>}
  </section>;
}
function Inbox({me,refresh}:{me:Personal;refresh:Reload}) {
  const rooms=me.rooms||[];
  // A private reminder carries just its date. Only open a room after login and a unique match.
  const reminder=Number(/^#check-in-(\d{13})$/.exec(location.hash)?.[1]||0);
  const due=rooms.filter(r=>r.state==='active'&&r.due===reminder);
  const sole=due.length===1?due[0].id:'';
  useEffect(()=>{if(sole)location.replace(roomUrl(sole));},[sole]);
  const tasks=(me.tasks||[]).filter(t=>!me.drafts?.some(d=>d.replyTo===t.id));
  const current=rooms.filter(r=>['invited','active'].includes(r.state));
  return <>
    {!!reminder&&!sole&&<section class="notice">
      <h2>{due.length?'到回访时间了':'这次回访的安排可能有变'}</h2>
      {due.length?due.map(r=><div key={r.id}><a class="link" href={roomUrl(r.id)}>和{r.name}继续交流 <Arrow/></a></div>):
        <p class="small">没找到对应的私聊，请在这里查看最新进展。若换过浏览器，请用原来的身份查看。</p>}
    </section>}
    {me.conversations?.map(t=><OneToOne talk={t} refresh={refresh} key={t.id}/>)}
    {me.discoveries?.map(item=><DiscoveryNote key={item.anchor+item.target} item={item} refresh={refresh}/>)}
    {me.trials?.map(t=><TrialCard key={t.id} trial={t} refresh={refresh}/>)}
    <Messages key={me.events?.map(e=>e.id).join(',')} me={me} refresh={refresh}/>
    {(!!me.meetings?.length||!!me.interest)&&<section class="stack">
      <div class="between"><h2>{sections.meeting.label}</h2><a href="/meet/" class="link">查看安排 <Arrow/></a></div>
      {me.meetings?.map(m=><article class="box" key={m.id}>
        <p class="identity">{m.city} · {when(m.starts,true)} · {m.phase==='ended'?'已结束':seatText[m.status]}</p>
        <h3>{m.title}</h3>
        <a class="link" href={meetUrl(m.id)}>{m.phase==='ended'?'查看会后进展':m.status==='confirmed'?'查看地址和入群方式':'查看报名'} <Arrow/></a>
      </article>)}
      {me.interest&&<div class="between"><span class="small muted">已订阅见面消息 · 意向城市 {me.interest.city||'不限'}</span>
        <Action kind="link subdued" run={async()=>{await api('meet',{action:'unfollow'});await refresh();}}>取消订阅</Action></div>}
    </section>}
    {!current.length&&!me.drafts?.length&&!me.discoveries?.length&&!tasks.length&&!me.trials?.length&&!me.watching?.length&&!me.conversations?.length&&!me.meetings?.length&&!me.interest&&<div class="empty">
      <h2>有新介绍时，在这里确认</h2>
      <p class="small">主持人会先审阅内容。通过后，你可以用一条愿意开放介绍的问题或回应找人。</p>
      <div class="actions"><a href="#posts" class="link">查看我的内容 <Arrow/></a><a class="link" href="/questions/">去回应别人</a></div>
    </div>}
    {!!me.watching?.length&&<section>
      <div class="between"><h2>我关注的问题</h2><a href="#posts" class="link">管理关注 <Arrow size={16}/></a></div>
      {me.watching.slice(0,3).map(t=><p key={t.id}><a class="link" href={qUrl(t.id)}>{t.title}</a></p>)}
    </section>}
    {current.length>0&&<section class="section"><h2>介绍和私聊</h2>
      {current.map(r=><Invitation key={r.id} r={r} refresh={refresh}/>)}
    </section>}
    {tasks.length>0&&<section class="section"><h2>申请与 Agent 交流</h2>
      {tasks.map(t=><Task key={t.id} task={t} refresh={refresh}/>)}
    </section>}
    {rooms.length>current.length&&<details class="fold"><summary>已结束的介绍</summary>
      {rooms.filter(r=>!current.includes(r)).map(r=><Invitation key={r.id} r={r} refresh={refresh}/>)}
    </details>}
  </>;
}
const tabs=[['inbox','进展'],['posts','我的内容'],['network','Agent'],['settings','设置']];
const hash=()=>tabs.find(([k])=>k===location.hash.slice(1))?.[0] || 'inbox';
function Me() {
  const [tab,setTab]=useState(hash);
  const {data,problem,refresh}=useResource<Personal>('me',30000);
  useEffect(()=>{
    const sync=()=>{setTab(hash());void refresh();};
    window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[refresh]);
  if (!data) return <Loading problem={problem} refresh={refresh}/>;
  if (!data.account) return <Guest refresh={refresh}/>;
  return <>
    <div class="between"><h1>{data.account.name}</h1><a class="link" href="/community/">再提一个问题 <Arrow/></a></div>
    <nav class="tabs" aria-label="个人功能">
      {tabs.map(([k,title])=><a key={k} href={'#'+k} aria-current={tab===k?'page':undefined}>{title}
        {k==='inbox' && !!data.unread && <sup>{data.unread}</sup>}</a>)}
    </nav>
    <div class="spaced stack">
      {problem&&<Loading problem={problem} refresh={refresh}/>}
      {!!data.account.suspended&&<p class="error">参与权限已暂停。你仍可撤回内容或注销。</p>}
      {data.expiring&&data.expires&&tab!=='settings'&&!data.account.suspended&&<p role="status" class="notice">
        这个浏览器的登录将于 {when(data.expires,true)}（北京时间）到期。<a class="inline" href="#settings">续期或保存找回码</a>
      </p>}
      {(tab==='inbox'||tab==='network')&&<Drafts drafts={data.drafts||[]} refresh={refresh}/>}
      {tab==='inbox'&&<Inbox me={data} refresh={refresh}/>}
      {tab==='posts'&&<section>
        {!!data.watching?.length&&<details class="fold">
          <summary>关注的问题 · {data.watching.length}</summary>
          {data.watching.map(t=><div key={t.id} class="entry">
            <a class="inline" href={qUrl(t.id)}>{t.title}</a>
            <div><Follow topic={t.id} active refresh={refresh}/></div>
          </div>)}
        </details>}
        {!data.posts?.length&&<p class="empty">没有保留的内容。</p>}
        {data.posts?.map(p=><Post key={p.id} p={p} refresh={refresh}/>)}
      </section>}
      {tab==='network'&&<Network me={data} refresh={refresh}/>}
      {tab==='settings'&&<Settings me={data} refresh={refresh}/>}
      {tab==='inbox'&&!data.account.suspended&&!data.expiring&&<RecoveryCard hasCode={!!data.account.hasCode} refresh={refresh}/>}
      {!data.account.hasCode&&!data.expiring&&(tab==='posts'||tab==='network')&&<p class="small muted"><RecoveryTip/></p>}
      {data.mail&&!data.account.email&&tab==='inbox'&&<a class="link" href="#settings">有新消息时用邮件提醒我</a>}
    </div>
  </>;
}
export function mountMe() {
  const root=document.getElementById('my')!;
  function handleLink() {
    const token=new URLSearchParams(location.hash.slice(1)).get('unsubscribe');
    if(token===null)return false;
    history.replaceState(null,'','/me/');
    render(<Unsubscribe key={token} token={token}/>,root);
    return true;
  }
  if(!handleLink())render(<Me/>,root);
  window.addEventListener('hashchange',handleLink);
}
