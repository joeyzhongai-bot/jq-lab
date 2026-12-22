import {useState} from 'preact/hooks';
import {api,when} from './lab';
import {Action,Arrow,Copy,Form} from './ui';
import {dated,meetUrl,groupText,meetTime,type GroupKind} from './meeting';
import {before,eventKey,channels,receipts,sourceTag,type Channel,type Ready} from './ops';

type Preview={ticket:string;channel:Channel;text:string;target:string;members:{id:string;name:string;role:string}[]};
const groups:GroupKind[]=['wechat','feishu','wecom'];
const audiences:Record<string,string>={followers:'已订阅、还没报名',applied:'待审核',wait:'候补中',confirmed:'已确认席位',attended:'已登记到场',selected:'刚才选中的订阅者'};
const asText=(value:File)=>new Promise<string>((resolve,reject)=>{
  const r=new FileReader();
  r.onerror=()=>reject(Error('读不到图片，请换一张。'));
  r.onload=()=>resolve(String(r.result));
  r.readAsDataURL(value);
});
function GroupEntry({event:e,refresh}:Ready) {
  const [kind,pick]=useState<GroupKind>('wechat');
  const [saved,done]=useState('');
  const old=e.groups.find(g=>g.kind===kind);
  const cap=e.starts+e.minutes*60000+14*86400000;
  const latest=Math.min(Date.now()+7*86400000,cap);
  return <section class="stack rule">
    <h2>确认席位后，自愿入群</h2>
    <p class="small muted">只在本期报名页展示，不把名单发给平台。撤回入口后，已经保存的二维码或链接仍可能有效，请在平台同步失效。</p>
    {e.groups.map(g=><div class="between" key={g.kind}>
      <b>{groupText[g.kind]} · {when(g.expires,true)} 到期</b>
      <Action kind="link danger" confirm="撤下本站入口？" run={async()=>{
        await api('admin/group',{...eventKey(e),kind:g.kind,changed:g.changed,remove:true});done('');await refresh();
      }}>撤下</Action>
    </div>)}
    {saved&&<p role="status" class="notice">{saved}</p>}
    <details class="fold">
      <summary>添加或更新群入口</summary>
      <label class="field">群类型<select value={kind} onChange={x=>pick(x.currentTarget.value as GroupKind)}>
        {groups.map(g=><option value={g}>{groupText[g]}</option>)}
      </select></label>
      <Form key={kind+(old?.changed||0)} label={old?'更新本期入口':'保存本期入口'} className="spaced" kind="outline" submit={async(v,f)=>{
        let content=v.content;
        if(kind!=='feishu') {
          const file=new FormData(f).get('image');
          if(!(file instanceof File)||!file.size||file.size>1024*1024||!['image/png','image/jpeg'].includes(file.type))throw Error('请选 1 MB 以内的 PNG 或 JPEG。');
          content=await asText(file);
        }
        await api('admin/group',{...eventKey(e),kind,content,changed:old?.changed||0,expires:Date.parse(v.expires+':00+08:00'),consent:v.consent==='on'});
        done(groupText[kind]+'入口已保存。只有已确认席位的人能看到。');await refresh();
      }}>
        {kind==='feishu'?<label class="field">飞书群分享链接<input name="content" type="url" required maxLength={1400} placeholder="请使用允许外部成员加入的飞书群"/></label>:
          <label class="field">本期入群二维码 · PNG 或 JPEG，1 MB 以内
            <input type="file" name="image" required accept="image/png,image/jpeg"/>
          </label>}
        <label class="field">本站展示截止时间 · 北京时间
          <input type="datetime-local" name="expires" defaultValue={dated(old?.expires||latest)} max={dated(cap)} required/>
        </label>
        <p class="small muted">不能晚于平台入口本身的有效期，本站最晚展示至会后 14 天。</p>
        <label class="check"><input type="checkbox" name="consent" required/>已核对群、有效期及加入权限，可以提醒已确认的人。</label>
      </Form>
    </details>
  </section>;
}

function Share({event:e}:Ready) {
  const links=[['wechat','微信'],['feishu','飞书'],['wecom','企业微信'],['agent','Agent'],['qr','现场扫码'],['referral','朋友转发']];
  const [via,set]=useState('wechat');
  const url=location.origin+meetUrl(e.id)+'&via='+via;
  const line=e.title+'\n'+e.city+' · '+meetTime(e)+'（北京时间）\n'+e.intro+'\n'+url;
  return <details class="fold">
    <summary>手动转发到微信，或复制带来源的链接</summary>
    <label class="field">分享渠道<select value={via} onChange={x=>set(x.currentTarget.value)}>
      {links.map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>
    <p class="quote words small">{line}</p>
    <div class="actions">
      <Copy text={line} label="复制公开邀请"/>
      <Copy text={url} label="只复制链接"/>
      <Copy text={url} label="分享" share/>
    </div>
    <p class="small muted">链接只标记来源，不识别个人或具体群。预览地址只在本机或同一局域网可用。</p>
  </details>;
}

function Notify({data,event:e,refresh,selected}:Ready & {selected:string[]}) {
  const [channel,choose]=useState<Channel>('site');
  const [audience,pick]=useState(selected.length?'selected':before(e)?'confirmed':'attended');
  const [kind,setKind]=useState(selected.length?'invite':before(e)?'prepare':'return');
  const [body,edit]=useState('');
  const [preview,show]=useState<Preview>();
  const [result,report]=useState('');
  const [status,set]=useState('');
  const [busy,lock]=useState(false);
  const site=channel==='site';
  const prepare=async()=>{
    lock(true);
    try {
      const r=await api<{value:{message:string};source:string}>('admin/prepare',{...eventKey(e),mode:'notice',kind});
      edit(r.value.message);set(sourceTag(r.source));report('');
    } finally {lock(false);}
  };
  const deliver=async()=>{
    try {
      const r=await api<{state:string}>('admin/deliver',{ticket:preview!.ticket,confirm:true});
      report(receipts[r.state]);edit('');set('');
    } catch(err) {report((err as Error).message); }
    finally {show(undefined);await refresh();}
  };
  const enabled=(key:Channel)=>data.channels.available[key]&&(key!=='lark'||!!e.lark);
  return <section class="stack">
    <h2>通知谁？</h2>
    {result&&<p role="status" class="notice">{result}</p>}
    {preview?<div class="notice stack">
      <h3>发送前核对 · {preview.target}</h3>
      {site?<details class="fold" open><summary>站内收件人 · {preview.members.length} 人</summary>
        <div class="references">{preview.members.map(p=><p class="small" key={p.id}>{p.name} · {p.role}</p>)}</div>
      </details>:<p>消息面向整个群。{channel==='customer'?'会提交给企业微信，仍需负责成员在客户端确认。':'请确认全部群成员都适合收到这条消息。'}</p>}
      <p class="words">{preview.text}</p>
      <p class="small">预览 5 分钟内有效。范围有变化时需要重新预览。</p>
      <div class="actions">
        <Action kind="solid" disabled={busy} run={async()=>{lock(true);try{await deliver();}finally{lock(false);}}}>
          {site?'确认发送给 '+preview.members.length+' 人':channel==='customer'?'确认创建群发任务':'确认发送到整个群'}
        </Action>
        <button type="button" class="link" disabled={busy} onClick={()=>show(undefined)}>返回修改</button>
      </div>
    </div>:<Form label="预览内容和收件人" lock={busy} submit={async v=>{
      report('');
      show(await api<Preview>('admin/preview',{...eventKey(e),text:v.text,channel,audience:site?audience:'group',
        owners:site&&audience==='selected'?selected:undefined}));
    }}>
      <div class="twins">
        <label class="field">发送渠道<select value={channel} disabled={busy} onChange={x=>choose(x.currentTarget.value as Channel)}>
          {(Object.keys(channels) as Channel[]).map(k=><option value={k} disabled={!enabled(k)}>
            {channels[k]}{!enabled(k)?k==='lark'&&data.channels.available.lark?' · 未创建':' · 未接入':''}
          </option>)}
        </select></label>
        {site?<label class="field">接收范围<select value={audience} disabled={busy} onChange={x=>pick(x.currentTarget.value)}>
          {Object.entries(audiences).filter(([k])=>k==='selected'?!!selected.length&&before(e):k!=='followers'||before(e))
            .map(([k,v])=><option value={k}>{v}{k==='selected'?' · '+selected.length+' 人':''}</option>)}
        </select></label>:<div class="box"><h3>{channel==='lark'?e.lark?.name:data.channels.labels[channel]}</h3>
          <p class="small">将发往整个群。站内筛选不会限制群内接收人。</p></div>}
      </div>
      {site&&before(e)&&<div><a class="link" href="#members">按经历挑选订阅者 <Arrow size={16}/></a></div>}
      <div class="ops-filter">
        <select aria-label="通知用途" value={kind} disabled={busy} onChange={x=>setKind(x.currentTarget.value)}>
          <option value="invite">邀请报名</option><option value="prepare">会前准备</option><option value="return">会后回访</option>
        </select>
        <Action run={prepare} confirm={body?'替换现有文字？':undefined}>{data.channels.ai?'让 AI 拟通知':'使用通知模板'}</Action>
      </div>
      <label class="field">正文 · 自动关联本期活动
        <textarea name="text" minLength={5} maxLength={440} rows={5} required value={body} readOnly={busy} placeholder="只写可公开的信息。请勿填写姓名、地址和联系方式。" onInput={x=>edit(x.currentTarget.value)}/>
      </label>
      {status&&<p class="small muted" role="status">{status} · 请核对原文和对象。</p>}
    </Form>}
  </section>;
}

export function Outreach(props:Ready & {selected:string[]}) {
  const {data,event:e,refresh}=props;
  const active=e.starts+e.minutes*60000+14*86400000>Date.now();
  return <div class="stack">
    {active?<Notify {...props}/>:<p class="notice">这期回访已经结束，不能再发送通知或添加群入口。</p>}
    {before(e)&&<Share {...props}/>}
    <details class="fold" open={!!e.actions.length}>
      <summary>发送记录 · {e.actions.length}</summary>
      {e.actions.map((a,i)=><div class="entry" key={i}>
        <div class="caption">{when(a.created,true)} · {channels[a.channel]} · {a.amount}{a.channel==='site'?' 人':' 个群'} · {receipts[a.state]}</div>
        <p class="small words">{a.summary}</p>
      </div>)}
      <p class="small muted">保留最近 40 条操作。平台接收后，仍需到对应群查看送达情况。回执不明时不自动重发。</p>
    </details>
    {active&&<GroupEntry {...props}/>}
    {before(e)&&<details class="fold">
      <summary>飞书内部筹备群</summary>
      <p class="small muted">只用来协调活动，群主由服务器配置。不会加入报名人，也不会把名单发给机器人。</p>
      {e.lark?<p class="notice">{e.lark.name} · 已建立</p>:data.channels.available.lark?
        <Action confirm="在飞书创建一个由指定筹备人管理的内部群？" run={async()=>{try{await api('admin/lark',{...eventKey(e),confirm:true});}finally{await refresh();}}}>创建本期筹备群</Action>:
        <p class="small">尚未接入飞书应用。预览模式不调用外部平台。</p>}
    </details>}
  </div>;
}
