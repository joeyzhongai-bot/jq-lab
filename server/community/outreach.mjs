import { DAY, MINUTE, Problem, id, digest, pick, ref, sharedText, words, requireThat as check } from './common.mjs';
import { totalsMirror } from './mirror.mjs';
import { meetingRecord } from './operations.mjs';
import { channels,connectors } from './channels.mjs';

export function setGroup(c,d) {
  const e=meetingRecord(c,d);
  const kind=pick(d.kind,['feishu','wechat','wecom']);
  const old=c.one('SELECT changed FROM meet_groups WHERE meeting=? AND kind=? AND expires>?',e.id,kind,c.now());
  check((old?.changed||0)===(d.changed||0),'群入口有更新，请刷新后再操作。',409);
  if(d.remove===true) {
    c.run('DELETE FROM meet_groups WHERE meeting=? AND kind=?',e.id,kind);
    return {done:true};
  }
  check(d.consent===true,'请核对这是本期群入口，且允许向已确认的人展示。',403);
  c.run('DELETE FROM meet_groups WHERE expires<=?',c.now());
  const expires=Math.min(d.expires,e.starts+e.minutes*MINUTE+14*DAY);
  check(Number.isSafeInteger(d.expires) && expires>c.now(),'请设置未来的失效时间。');
  const content=words(d.content,10,1400000,'入群方式');
  if (kind==='feishu') {
    let link;
    try { link=new URL(content); } catch { throw new Problem('请使用飞书群分享链接。'); }
    check(link.protocol==='https:' && !link.username && !link.password && !link.port && content.length<1400 &&
      /^(?:[a-z0-9-]+\.)*feishu\.cn$/u.test(link.hostname) &&
      /^\/(?:client\/chat\/chatter\/add_by_link|invite(?:\/|$)|s\/|chat\/share\/)/u.test(link.pathname),'请填飞书群分享链接，不能填写机器人地址。');
  } else {
    const image=content.match(/^data:image\/(png|jpeg);base64,([a-zA-Z0-9+/]+={0,2})$/u);
    check(image,'只接收处理过的 PNG 或 JPEG 群二维码。');
    const raw=Buffer.from(image[2],'base64');
    const good=image[1]==='png'?raw.toString('hex',0,8)==='89504e470d0a1a0a':raw.toString('hex',0,3)==='ffd8ff';
    check(good && raw.length>48 && raw.length<=1024*1024,'群二维码文件无效或超过 1 MB。');
  }
  c.run(`INSERT INTO meet_groups VALUES(?,?,?,?,?) ON CONFLICT(meeting,kind)
    DO UPDATE SET content=excluded.content,expires=excluded.expires,changed=excluded.changed`,
    e.id,kind,content,expires,Math.max(c.now(),(old?.changed||0)+1));
  for(const row of c.all("SELECT owner FROM meet_signups WHERE meeting=? AND state='confirmed'",e.id)) {
    if(!c.one(`SELECT 1 FROM event_meetings t JOIN events n ON n.id=t.event JOIN members m ON m.id=n.owner
      WHERE t.meeting=? AND n.owner=? AND n.expired=0 AND n.text LIKE '见面群入口%' AND n.id>m.seen`,e.id,row.owner))
      c.notify(row.owner,'见面群入口有更新。是否加入由你决定。',null,e.id);
  }
  return {expires};
}

function reserve(c,meeting,channel,fingerprint,amount,summary) {
  check(!c.one(`SELECT 1 FROM meet_actions WHERE fingerprint=? AND
    (state IN ('working','unknown') OR (created>? AND state!='failed'))`,fingerprint,c.now()-DAY),
    '相同操作已提交或还在核对。请先查看发送记录。',409);
  const key=id();
  c.run("INSERT INTO meet_actions VALUES(?,?,?,?,'working',?,?,?)",key,meeting,channel,amount,c.now(),fingerprint,summary);
  return key;
}

export function outreach(c,env,opts) {
  const remote=connectors(env,opts);
  const staged=new Map();
  const status=()=>({available:remote.available,labels:remote.labels,ai:!!opts.model?.enabled()});
  const result=(k,state)=>{c.run('UPDATE meet_actions SET state=? WHERE id=?',state,k);return {state};};
  function failed(k,err) {
    result(k,err instanceof Problem?'failed':'unknown');
    if(err instanceof Problem) throw err;
    throw new Problem('未得到平台的明确回执。请先在群里核对，不会自动重发。',502);
  }
  async function create(d) {
    const e=meetingRecord(c,d);
    check(d.confirm===true && remote.available.lark,'请先配置并确认新建内部筹备群。',403);
    check(e.starts>c.now()&&!c.one('SELECT 1 FROM meet_lark WHERE meeting=?',e.id),'已有筹备群或活动已经开始。',409);
    const k=reserve(c,e.id,'lark',digest('create '+e.id),1,'新建当期飞书内部筹备群');
    try {
      const group=await remote.create(e);
      return c.transaction(()=>{
        if(c.one("SELECT 1 FROM meetings WHERE id=? AND state!='cancelled'",e.id))
          c.run('INSERT INTO meet_lark VALUES(?,?,?)',e.id,group.chat,group.name);
        return result(k,'accepted');
      });
    } catch(err) { return failed(k,err); }
  }
  function prepare(d) {
    const e=meetingRecord(c,d);
    const via=pick(d.channel,Object.keys(channels));
    const mode=pick(d.audience,['followers','applied','wait','confirmed','attended','selected','group']);
    check(remote.available[via],'此渠道尚未配置。',409);
    check(via==='site'?mode!=='group':mode==='group','平台群与站内筛选是两种不同的发送范围。');
    const value=sharedText(d.text,5,440,'通知正文');
    check(!/[<>@]|(?:webhook|link_token|access_token|二维码[:：]|jq_host_|jq_recovery_)/iu.test(value),'不要填写授权码、群链接或群内提及。');
    const plain=v=>v.normalize('NFKC').replace(/[\s\p{P}]+/gu,'');
    check(!e.venue || !plain(e.venue) || !plain(value).includes(plain(e.venue)),'具体地址只在已确认席位的页面显示，请从通知里移除。');
    check(e.starts+e.minutes*MINUTE+14*DAY>c.now(),'本期已结束回访。',409);
    let target=remote.labels[via];
    const members=[];
    const chat=via==='lark'?c.one('SELECT chat,name FROM meet_lark WHERE meeting=?',e.id):undefined;
    if (via==='lark') {check(chat,'请先建立本期筹备群。',409);target=chat.name;}
    if (via==='site') {
      if (mode==='followers' || mode==='selected') check(e.starts>c.now(),'活动已开始，只能联系本期报名人。',409);
      const pool=c.all(`SELECT m.id,m.name,m.role,i.owner IS NOT NULL AS followed,s.state,n.attended
        FROM members m LEFT JOIN meet_interest i ON m.id=i.owner
        LEFT JOIN meet_signups s ON s.owner=m.id AND s.meeting=?
        LEFT JOIN meet_notes n ON n.signup=s.id WHERE m.suspended=0 ORDER BY m.id`,e.id);
      const chosen=mode==='selected'?new Set((Array.isArray(d.owners)?d.owners:[]).map(ref)):null;
      for (const p of pool) {
        const ok=mode==='selected'?chosen.has(p.id) && p.followed && !p.state:
          mode==='followers'?p.followed&&!p.state:mode==='attended'?p.state==='confirmed'&&p.attended:p.state===mode;
        if(ok)members.push({id:p.id,name:p.name,role:p.role});
      }
      if (chosen) check(chosen.size===members.length,'名单已变动，请只选订阅了见面消息且还没报名的人。',409);
      check(members.length>0,'当前范围内没有可以通知的人。',409);
    }
    const viaTag=['feishu','lark'].includes(via)?'feishu':'wecom';
    const text=via==='site'?value:value+'\n'+env.PUBLIC_SITE_URL+'/meet/?id='+e.id+'&via='+viaTag;
    const fingerprint=digest(JSON.stringify([e.id,via,target,chat?.chat,text,members.map(p=>p.id)]));
    return {members,text,fingerprint,via,target,chat:chat?.chat};
  }
  function preview(d) {
    const item=prepare(d),ticket=id();
    for(const [k,v] of staged) if (v.until<=c.now()||staged.size>=70) staged.delete(k);
    staged.set(ticket,{d,until:c.now()+5*MINUTE,fingerprint:item.fingerprint});
    return {ticket,channel:item.via,text:item.text,target:item.target,members:item.members};
  }
  async function send(d) {
    const checkId=ref(d.ticket),record=staged.get(checkId);
    check(d.confirm===true && record && record.until>c.now(),'请重新预览并确认。',409);
    staged.delete(checkId);
    const {members,text,fingerprint,via,chat}=prepare(record.d);
    check(record.fingerprint===fingerprint,'接收人或群设置有变，请重新预览。',409);
    const event=record.d.id;
    const stage=()=>reserve(c,event,via,fingerprint,members.length||1,text.split('\n')[0].slice(0,60));
    if(via==='site') return c.transaction(()=>{
      const key=stage();
      for(const m of members)c.notify(m.id,text,null,event);
      return result(key,'delivered');
    });
    const key=stage();
    try{return result(key,await remote.send(via,text,key,chat));}
    catch(err){return failed(key,err);}
  }
  return {create,preview,send,status,totals:totalsMirror(c,remote.table)};
}
