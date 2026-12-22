import {DAY, MINUTE, id, ref, words, sharedText, signupProof, signupIntent, integer, pick, requireThat as check} from './common.mjs';

// All scheduling decisions use the server clock. Hosts enter China Standard Time, even while travelling.
function localTime(value) {
  const stamp=words(value,16,16,'日期和时间');
  const t=Date.parse(stamp+':00+08:00');
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/u.test(stamp) && Number.isFinite(t) &&
    new Date(t+8*3600000).toISOString().slice(0,16)===stamp,'请检查日期和开始时间。');
  return t;
}
export const originTag=value=>['wechat','wecom','feishu','agent','qr','referral'].includes(value)?value:'site';
function cityName(value,optional=false) {
  const city=sharedText(value,optional?0:1,24,'城市');
  check(!city || /^[\p{L} ·•.\-]+$/u.test(city),'这里只填写城市名，不用留地址。');
  return city;
}
function phase(m,now) {
  if (m.state==='cancelled') return 'cancelled';
  if (m.starts+m.minutes*MINUTE<=now) return 'ended';
  if (m.starts<=now) return 'ongoing';
  if (m.state==='paused') return 'paused';
  return m.confirmed>=m.capacity?'full':'open';
}
// Use an explicit public projection even when reading records for authenticated visitors.
const fields=`e.id,e.title,e.intro,e.starts,e.minutes,e.city,e.capacity,e.question,e.revision,e.state,
  (SELECT count(*) FROM meet_signups a WHERE a.meeting=e.id AND a.state='confirmed') AS confirmed,
  (SELECT title FROM posts q WHERE q.id=e.question AND q.state='live' AND q.scope='public' AND q.parent IS NULL) AS topic`;
function visible(m,now) {
  const {confirmed,state,...record}=m;
  return {...record,phase:phase(m,now)};
}
export function upcoming(c,question) {
  const list=c.all(`SELECT `+fields+` FROM meetings e
    WHERE e.state!='cancelled' AND e.starts+e.minutes*60000>? AND (? IS NULL OR e.question=?)
    ORDER BY e.starts LIMIT 24`,c.now(),question||null,question||null);
  return list.map(m=>visible(m,c.now()));
}
export function myMeetings(c,uid) {
  const meetings=c.all(`SELECT `+fields+`,s.state AS status FROM meet_signups s JOIN meetings e ON s.meeting=e.id
    WHERE s.owner=? AND e.starts+e.minutes*60000>? ORDER BY e.starts`,uid,c.now()-30*DAY);
  return {meetings:meetings.map(m=>visible(m,c.now())),interest:c.one('SELECT city FROM meet_interest WHERE owner=?',uid)};
}
export function showMeet(c,uid,requested) {
  const list=upcoming(c);
  const active=requested?ref(requested):list[0]?.id;
  const member=uid?c.one('SELECT name,role,suspended,recovery IS NOT NULL AS hasCode FROM members WHERE id=?',uid):undefined;
  const interest=uid?c.one('SELECT city FROM meet_interest WHERE owner=?',uid):undefined;
  const base={list,member,interest};
  if (!active) {
    const suggestion=c.one(`SELECT id,title FROM posts WHERE parent IS NULL AND scope='public' AND state='live'
      ORDER BY pinned DESC,published DESC LIMIT 1`);
    return {...base,suggestion};
  }
  const e=c.one('SELECT '+fields+' FROM meetings e WHERE e.id=?',active);
  check(e,'没有找到这场见面。',404);
  const current=visible(e,c.now());
  const signup=uid && !member?.suspended && current.phase!=='cancelled' ?
    c.one(`SELECT s.id,s.state,s.body,s.proof,s.intent,s.revision,n.takeaway,n.attended,x.consent AS ai,x.question,x.reply,x.source,j.prompt,j.answer,
      CASE WHEN x.source='model' AND x.reply='' THEN x.quote END AS excerpt,
      EXISTS(SELECT 1 FROM meet_clips k WHERE k.signup=s.id AND k.stage='apply' AND k.state='waiting') AS waiting
      FROM meet_signups s LEFT JOIN meet_notes n ON n.signup=s.id LEFT JOIN meet_screen x ON x.signup=s.id
      LEFT JOIN meet_questions j ON j.signup=s.id
      WHERE s.meeting=? AND s.owner=?`,active,uid):undefined;
  const venue=signup?.state==='confirmed' && current.phase!=='ended'?
    c.one('SELECT venue FROM meetings WHERE id=?',active).venue:undefined;
  const groups=signup?.state==='confirmed' ? c.all('SELECT kind,content,expires FROM meet_groups WHERE meeting=? AND expires>?',active,c.now()):[];
  return {...base,current,signup,venue,groups,canReturn:!!(signup?.attended && current.phase==='ended' && current.starts+current.minutes*MINUTE+14*DAY>c.now())};
}
const clean=value=>value.normalize('NFKC').replace(/[\s\p{P}]+/gu,'');
const opening='如果当场只能验证一件事，你会带什么证据，什么结果会让你改变想法？';
const cancelledRegistration='报名已取消。如果存过日历，请手动移除这场见面。';
const startingSoon='你报名的线下见面将在 24 小时内开始。请核对时间和地点。';
function expireNotices(c,meeting,owner,templates=[]) {
  // A changed time or seat does not cancel an unrelated note from the host.
  const filter=templates.length?' AND text IN ('+templates.map(()=>'?').join(',')+')':'';
  c.run(`UPDATE events SET expired=1 WHERE expired=0 AND id IN (SELECT event FROM event_meetings WHERE meeting=?)
    AND (? IS NULL OR owner=?)`+filter,meeting,owner??null,owner??null,...templates);
}
export function participate(c,uid,d) {
  const action=pick(d.action,['follow','unfollow','apply','withdraw','result','reply','clarify']);
  if (action==='unfollow') {
    c.run('DELETE FROM meet_interest WHERE owner=?',uid);
    return {done:true};
  }
  if (action==='withdraw') {
    const row=c.one(`SELECT e.starts,s.revision,s.meeting FROM meet_signups s JOIN meetings e ON e.id=s.meeting
      WHERE s.id=? AND s.owner=?`,ref(d.signup),uid);
    check(row,'找不到这条报名。',404);
    check(row.revision===d.version,'报名状态有更新，请刷新后再试。',409);
    c.run('DELETE FROM conversations WHERE meeting=? AND owner=?',row.meeting,uid);
    c.run('DELETE FROM meet_signups WHERE id=? AND owner=?',d.signup,uid);
    if(row.starts>c.now()) {
      expireNotices(c,row.meeting,uid);
      c.notify(uid,cancelledRegistration,null,row.meeting);
    } else {
      // After the event the action is “删除本期报名记录”, not a new cancellation.
      c.run('DELETE FROM events WHERE owner=? AND id IN (SELECT event FROM event_meetings WHERE meeting=?)',uid,row.meeting);
    }
    return {done:true};
  }
  check(d.consent===true,'请先确认提交。',403);
  if (action==='clarify') {
    const submitted=sharedText(d.body,2,400,'给主持人的回复');
    const ok=c.run(`UPDATE meet_questions SET answer=? WHERE signup=? AND answer='' AND
      EXISTS(SELECT 1 FROM meet_signups s JOIN meetings e ON s.meeting=e.id WHERE s.id=meet_questions.signup
        AND s.owner=? AND s.revision=? AND s.state IN ('applied','wait') AND e.starts>? AND e.state!='cancelled')`,
      submitted,ref(d.signup),uid,integer(d.version,1,2147483647,'报名版本'),c.now()).changes;
    check(ok,'问题已回复或报名状态有变，请刷新后查看。',409);
    c.run('UPDATE meet_signups SET revision=revision+1 WHERE id=?',d.signup);
    return {done:true};
  }
  if (action==='reply') {
    const row=c.one(`SELECT x.question FROM meet_signups s JOIN meetings e ON e.id=s.meeting JOIN meet_screen x ON x.signup=s.id
      WHERE s.id=? AND s.owner=? AND s.state IN ('applied','wait') AND e.starts>? AND x.reply=''`,ref(d.signup),uid,c.now());
    check(row && (row.question===d.question || d.question===opening) && row.question,'追问或报名已更新，请刷新后再试。',409);
    c.run('UPDATE meet_screen SET reply=?,question=?,revision=revision+1 WHERE signup=?',sharedText(d.body,5,400,'补充'),d.question,d.signup);
    c.run('UPDATE meet_signups SET revision=revision+1 WHERE id=?',d.signup);
    return {done:true};
  }
  if (action==='result') {
    const s=c.one(`SELECT s.revision,e.starts+e.minutes*60000 AS finished FROM meet_signups s JOIN meetings e ON s.meeting=e.id
      JOIN meet_notes n ON n.signup=s.id WHERE s.id=? AND s.owner=? AND s.state='confirmed' AND n.attended=1 AND e.state!='cancelled'`,ref(d.signup),uid);
    check(s && s.finished<=c.now() && s.finished+14*DAY>c.now(),'会后两周内，已经到场的人可以写下结果。',409);
    check(s.revision===d.version,'你的回访已更新，请重新打开本期活动后再改。',409);
    c.run('UPDATE meet_signups SET revision=revision+1 WHERE id=?',d.signup);
    c.run('DELETE FROM meet_defer WHERE signup=?',d.signup);
    c.run("UPDATE meet_clips SET state='manual',queued=queued+1,facet='',quote='',question='' WHERE signup=? AND stage='result'",d.signup);
    c.run('UPDATE meet_notes SET takeaway=?,returned=? WHERE signup=?',sharedText(d.body,5,500,'会后结果'),c.now(),d.signup);
    c.run("UPDATE meet_screen SET quote='',follow='',revision=revision+1 WHERE signup=?",d.signup);
    return {done:true};
  }
  if (action==='follow') {
    c.run(`INSERT INTO meet_interest VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET city=excluded.city,created=excluded.created`,
      uid,cityName(d.city??'',true),c.now());
    return {done:true};
  }
  const event=c.one('SELECT '+fields+' FROM meetings e WHERE e.id=?',ref(d.id));
  check(event && event.state==='open' && event.starts>c.now(),'这场见面已经停止报名。',409);
  check(event.revision===d.revision,'活动安排有更新，请刷新后再确认。',409);
  const status=event.confirmed>=event.capacity?'wait':'applied';
  check(status!=='wait'||d.wait===true,'名额刚刚满了。刷新后可以选择候补。',409);
  const body=sharedText(d.body,5,400,'想带来的经历或问题');
  const proof=signupProof(d.proof);
  const intent=signupIntent(d.intent);
  const sid=id();
  check(c.run(`INSERT OR IGNORE INTO meet_signups(id,meeting,owner,body,proof,intent,state,created) VALUES(?,?,?,?,?,?,?,?)`,
    sid,event.id,uid,body,proof,intent,status,c.now()).changes,'你已经报过名了，请在“我的”查看。',409);
  expireNotices(c,event.id,uid,[cancelledRegistration,'新一期线下见面开放报名了。']);
  c.run('INSERT INTO meet_notes(signup,via) VALUES(?,?)',sid,originTag(d.via));
  const question=opening;
  c.run('INSERT INTO meet_screen(signup,consent,question) VALUES(?,?,?)',sid,Number(d.ai===true),question);
  return {done:true,id:sid,status};
}

export function meetDesk(c) {
  const cities=c.all(`SELECT city,count(*) AS total FROM meet_interest GROUP BY city ORDER BY total DESC,city`);
  const dates=c.all(`SELECT `+fields+`,e.venue FROM meetings e WHERE e.starts+e.minutes*60000>?
      ORDER BY e.state='cancelled', e.starts+e.minutes*60000<=?,e.starts`,c.now()-30*DAY,c.now());
  const registrations=c.db.prepare(`SELECT s.id,s.owner,s.state,s.revision,s.created,s.body,s.proof,s.intent,m.name,m.role,n.via,n.attended,n.takeaway,n.returned,
      j.prompt,j.answer,x.consent AS ai,x.quote,x.question,x.reply,x.source,x.memo,x.flag,x.follow,x.revision AS reviewVersion,
      EXISTS(SELECT 1 FROM meet_defer g WHERE g.signup=s.id) AS deferred,
      EXISTS(SELECT 1 FROM meet_invited h WHERE h.signup=s.id) AS invited
    FROM meet_signups s JOIN members m ON m.id=s.owner LEFT JOIN meet_notes n ON n.signup=s.id
      LEFT JOIN meet_screen x ON x.signup=s.id LEFT JOIN meet_questions j ON j.signup=s.id
    WHERE s.meeting=? AND m.suspended=0
    ORDER BY CASE s.state WHEN 'applied' THEN 0 WHEN 'wait' THEN 1 WHEN 'confirmed' THEN 2 ELSE 3 END,s.created`);
  const bySignup=new Map();
  for(const {signup,...clip} of c.all("SELECT signup,stage,state,facet,quote,question FROM meet_clips ORDER BY queued,rowid")){
    if(!bySignup.has(signup))bySignup.set(signup,[]);
    bySignup.get(signup).push(clip);
  }
  const history=c.all(`SELECT e.title,e.month,e.city,e.question,e.revision,t.*,z.invited,z.booked,z.met,d.title AS idea,d.evidence,d.counter,d.plan,d.changed AS draftChanged
    FROM meet_totals t JOIN meetings e ON t.meeting=e.id LEFT JOIN meet_depth z ON z.meeting=e.id LEFT JOIN meet_drafts d ON d.meeting=e.id ORDER BY e.starts DESC LIMIT 36`);
  return {cities,history,dates:dates.map(m=>{
    const state=phase(m,c.now());
    const progress=c.one(`SELECT count(*) AS invited,coalesce(sum(h.booked),0) AS booked,coalesce(sum(h.met),0) AS met
      FROM meet_invited h JOIN meet_signups s ON s.id=h.signup WHERE s.meeting=?`,m.id);
    const sources=c.all(`SELECT n.via,count(*) AS applied,sum(n.attended) AS attended,count(i.signup) AS invited,
      coalesce(sum(i.met),0) AS met FROM meet_signups s JOIN meet_notes n ON s.id=n.signup
      LEFT JOIN meet_invited i ON s.id=i.signup WHERE s.meeting=? GROUP BY n.via ORDER BY applied DESC,n.via`,m.id);
    const groups=c.all('SELECT kind,expires,changed FROM meet_groups WHERE meeting=? AND expires>?',m.id,c.now());
    const lark=c.one('SELECT name FROM meet_lark WHERE meeting=?',m.id);
    const draft=c.one('SELECT * FROM meet_drafts WHERE meeting=?',m.id);
    const actions=c.all('SELECT channel,amount,state,created,summary FROM meet_actions WHERE meeting=? ORDER BY created DESC,rowid DESC LIMIT 40',m.id);
    return {...m,...progress,sources,phase:state,canMark:m.starts-2*3600000<=c.now() && m.starts+m.minutes*MINUTE+14*DAY>c.now() && state!=='cancelled',venue:state==='ended'?'':m.venue,signups:registrations.all(m.id).map(s=>({...s,clips:bySignup.get(s.id)||[]})),groups,lark,draft,actions};
  })};
}

function updateGuests(c,e,text,includeFollowers=false) {
  const ids=new Set(c.all("SELECT owner FROM meet_signups WHERE meeting=? AND state!='declined'",e.id).map(r=>r.owner));
  if (includeFollowers) for (const r of c.all('SELECT owner FROM meet_interest')) ids.add(r.owner);
  for (const owner of ids) c.notify(owner,text,null,e.id);
}
const decisions={
  wait:'这次请你先候补。有空位时，主持人会再确认。',
  confirmed:'主持人已确认你的席位。打开见面详情查看地址。',
  declined:'这次没能安排席位，欢迎继续在线上讨论。',
};
export function manageMeet(c,d) {
  const action=pick(d.action,['publish','edit','pause','resume','cancel','review','attendance','clarify']);
  let event;
  if (action!=='publish') {
    event=c.one('SELECT '+fields+' FROM meetings e WHERE e.id=?',ref(d.id));
    check(event && event.state!=='cancelled','找不到活动或活动已取消。',404);
    check(d.revision===event.revision,'安排已更新，请刷新后重试。',409);
    if (action==='attendance') {
      check(event.starts-2*3600000<=c.now() && event.starts+event.minutes*MINUTE+14*DAY>c.now(),'活动前两小时至结束后两周内可登记到场。',409);
      const seat=c.one(`SELECT s.*,n.attended FROM meet_signups s JOIN meet_notes n ON n.signup=s.id WHERE s.id=? AND s.meeting=? AND s.state='confirmed'`,ref(d.signup),event.id);
      check(seat && typeof d.attended==='boolean' && seat.revision===d.version,'这条报名有更新，请刷新。',409);
      check(d.attended || !c.one('SELECT 1 FROM meet_notes WHERE signup=? AND returned IS NOT NULL',seat.id),'对方已经提交会后结果。',409);
      if (!d.attended) {
        check(!c.one('SELECT 1 FROM meet_invited WHERE signup=?',seat.id),'已发送一对一邀请。',409);
        c.run('DELETE FROM meet_defer WHERE signup=?',seat.id);
        c.run("UPDATE meet_screen SET flag=0,memo='',follow='',revision=revision+1 WHERE signup=?",seat.id);
      }
      c.run('UPDATE meet_notes SET attended=? WHERE signup=?',Number(d.attended),seat.id);
      c.run('UPDATE meet_signups SET revision=revision+1 WHERE id=?',seat.id);
      return {done:true};
    }
    check(event.starts>c.now() || (action==='cancel' && event.starts+event.minutes*MINUTE>c.now()),
      '已经开始或结束，无法再调整。',409);
  }
  if (action==='review'||action==='clarify') {
    const seat=c.one(`SELECT s.* FROM meet_signups s JOIN members m ON s.owner=m.id
      WHERE s.id=? AND s.meeting=? AND m.suspended=0`,ref(d.signup),event.id);
    check(seat && seat.revision===d.version,'报名已变更，请刷新后重试。',409);
    if (action==='clarify') {
      check(['applied','wait'].includes(seat.state),'只能向待审核或候补的人提问。',409);
      check(d.confirm===true,'请确认收件人和内容。',403);
      const prompt=sharedText(d.prompt,5,200,'问题');
      const {venue}=c.one('SELECT venue FROM meetings WHERE id=?',event.id);
      check(!clean(venue)||!clean(prompt).includes(clean(venue)),'请勿把详细地址写进问题里。');
      check(c.run('INSERT OR IGNORE INTO meet_questions(signup,prompt) VALUES(?,?)',seat.id,prompt).changes,'本期已问过对方了。',409);
      c.run('UPDATE meet_signups SET revision=revision+1 WHERE id=?',seat.id);
      c.notify(seat.owner,'主持人看过你的报名，想请你补充一个细节。可以选答。',null,event.id);
      return {done:true};
    }
    const state=pick(d.decision,Object.keys(decisions));
    if (seat.state===state) return {done:true};
    check(!c.one('SELECT 1 FROM meet_notes WHERE signup=? AND attended=1',seat.id),'已经登记到场。请先核实并撤销到场。',409);
    check(state!=='confirmed'||event.confirmed<event.capacity,'席位已满。请先释放席位或增加名额。',409);
    if(state!=='confirmed') {
      c.run('UPDATE meet_notes SET attended=0 WHERE signup=?',seat.id);
      c.run("DELETE FROM meet_reminded WHERE signup=? AND kind='start'",seat.id);
    }
    expireNotices(c,event.id,seat.owner,[...Object.values(decisions),startingSoon]);
    c.run('UPDATE meet_signups SET state=?,revision=revision+1 WHERE id=?',state,seat.id);
    c.notify(seat.owner,decisions[state],null,event.id);
    return {done:true};
  }
  if (['pause','resume','cancel'].includes(action)) {
    const state=action==='pause'?'paused':action==='resume'?'open':'cancelled';
    if (action==='cancel') {
      check(d.confirm===true,'请确认取消活动。',403);
      expireNotices(c,event.id);
      updateGuests(c,event,'这场见面已取消，请同步调整自己的日历。',true);
      c.run('DELETE FROM meet_signups WHERE meeting=?',event.id);
      c.run('DELETE FROM meet_groups WHERE meeting=?',event.id);
      c.run('DELETE FROM meet_lark WHERE meeting=?',event.id);
    }
    c.run(`UPDATE meetings SET state=?,revision=revision+1,changed=?,
      venue=CASE WHEN ?='cancelled' THEN '' ELSE venue END WHERE id=?`,state,c.now(),state,event.id);
    return {done:true};
  }
  check(d.consent===true,'请核对公开内容与私密地址。',403);
  const title=sharedText(d.title,3,70,'活动主题');
  const intro=sharedText(d.intro,5,600,'邀请');
  const city=cityName(d.city);
  const venue=words(d.venue,2,200,'具体地址');
  check(!clean(venue) || ![title,intro,city].some(v=>clean(v).includes(clean(venue))),'公开文字中包含详细地址，请仅在地址栏填写。');
  const capacity=integer(d.capacity,1,500,'人数');
  const starts=localTime(d.time),month=d.time.slice(0,7);
  const minutes=integer(d.minutes,15,720,'时长');
  const question=d.question?ref(d.question):null;
  if (question) check(c.one("SELECT 1 FROM posts WHERE id=? AND parent IS NULL AND scope='public' AND state='live'",question),'请选择当前公开的问题。',409);
  check(starts>c.now(),'请选一个未来的时间。');
  check(!c.one("SELECT 1 FROM meetings WHERE month=? AND id<>? AND state!='cancelled'",month,event?.id||''),
    '这个月已经有一场见面。可以修改原来的安排，或选下个月。',409);
  if (event) {
    check(starts===event.starts||!c.one("SELECT 1 FROM meet_notes n JOIN meet_signups s ON s.id=n.signup WHERE s.meeting=? AND n.attended=1",event.id),'已有到场记录，无法更改开始时间。',409);
    check(capacity>=event.confirmed,'名额不能少于已确认人数。',409);
    c.run(`UPDATE meetings SET month=?,starts=?,minutes=?,city=?,venue=?,capacity=?,title=?,intro=?,
      question=?,revision=revision+1,changed=? WHERE id=?`,month,starts,minutes,city,venue,capacity,title,intro,question,c.now(),event.id);
    if (starts!==event.starts) {
      c.run("DELETE FROM meet_reminded WHERE kind='start' AND signup IN (SELECT id FROM meet_signups WHERE meeting=?)",event.id);
      expireNotices(c,event.id,null,[startingSoon]);
    }
    c.run('UPDATE meet_groups SET expires=min(expires,?) WHERE meeting=?',starts+minutes*MINUTE+14*DAY,event.id);
    updateGuests(c,event,'这次线下见面的安排有更新。请核对时间和地点，已存到日历的请手动更新。');
    return {id:event.id};
  }
  const eid=id();
  c.run(`INSERT INTO meetings(id,month,starts,minutes,city,venue,capacity,title,intro,question,state,changed)
    VALUES(?,?,?,?,?,?,?,?,?,?,'open',?)`,eid,month,starts,minutes,city,venue,capacity,title,intro,question,c.now());
  updateGuests(c,{id:eid},'新一期线下见面开放报名了。',true);
  return {id:eid};
}

// Piggyback on the site's existing reminder pass. No external group messages or calendar writes.
export function meetingUpdates(c) {
  const now=c.now();
  const expired=c.all(`SELECT s.id,s.owner,s.meeting FROM meet_signups s JOIN meetings e ON s.meeting=e.id
    WHERE s.state IN ('applied','wait') AND e.starts<=? AND e.state!='cancelled'`,now);
  for(const row of expired){
    c.run("UPDATE meet_signups SET state='declined',revision=revision+1 WHERE id=?",row.id);
    expireNotices(c,row.meeting,row.owner);
    c.notify(row.owner,'本期报名已结束，没有为你确认席位。欢迎在原问题下继续交流。',null,row.meeting);
  }
  const due=c.all(`SELECT s.id,s.owner,e.id AS meeting,e.starts,e.starts+e.minutes*60000 AS ends,n.attended,n.returned
    FROM meet_signups s JOIN meetings e ON s.meeting=e.id JOIN meet_notes n ON n.signup=s.id
    JOIN members m ON m.id=s.owner WHERE s.state='confirmed' AND e.state!='cancelled' AND m.suspended=0
      AND e.starts<=? AND e.starts+e.minutes*60000>?`,now+DAY,now-14*DAY);
  for(const row of due) {
    const before=now<row.starts;
    const after=now>=row.ends+7*DAY && row.attended && !row.returned;
    if (!before && !after) continue;
    if(c.run('INSERT OR IGNORE INTO meet_reminded VALUES(?,?)',row.id,before?'start':'return').changes) {
      c.notify(row.owner,before?startingSoon:
        '见面过去一周了。那天说要试的事，后来怎么样了？',null,row.meeting);
    }
  }
}
