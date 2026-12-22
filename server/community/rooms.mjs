import { DAY, id, integer, pick, ref, requireThat as check, sharedText, words } from './common.mjs';
import { available, pairSource } from './exchanges.mjs';
import { outcomes } from '../../src/utils/community.mjs';

export function introduce(c,d) {
  const [p,q] = pairSource(c,d.a,d.b,true);
  available(c,p,q);
  const note = sharedText(d.note,5,240,'介绍理由');
  const minutes=d.minutes===undefined?null:integer(d.minutes,1,1440,'准备时间（1 到 1440 分钟）');
  // The host can introduce the same people either from the queue or by picking two posts.
  // Resolve an exact request once and retire competing requests, including reverse matches.
  const pending=c.all(`SELECT t.id,t.a,t.b,t.method,t.state FROM tasks t
    JOIN posts x ON t.a=x.id JOIN posts y ON t.b=y.id
    WHERE t.state IN ('requested','answered','waiting') AND
    ((x.owner=? AND y.owner=?) OR (x.owner=? AND y.owner=?)) ORDER BY t.changed DESC`,
    p.owner,q.owner,q.owner,p.owner);
  const selected=d.task?ref(d.task):null;
  const match=pending.find(t=>t.state!=='waiting' && (selected ? t.id===selected && t.a===p.id && t.b===q.id :
    (t.a===p.id && t.b===q.id) || (t.a===q.id && t.b===p.id)));
  if (selected) check(match,'请重新查看申请。',409);
  for (const t of pending) c.run('UPDATE tasks SET state=?,changed=? WHERE id=?',
    t===match?'introduced':'cancelled',c.now(),t.id);
  const rid = id();
  c.run(`INSERT INTO pairs(id,a,b,task,note,state,created,changed)
      VALUES(?,?,?,?,?,'invited',?,?)`,rid,p.id,q.id,match?.id || null,note,c.now(),c.now());
  c.run('INSERT INTO followups(pair,source) VALUES(?,?)',rid,match?.method || 'direct');
  if(minutes)c.run('INSERT INTO intro_effort(pair,minutes) VALUES(?,?)',rid,minutes);
  for (const who of [p.owner,q.owner]) c.notify(who,'主持人想介绍一位伙伴给你。请在两周内答复。');
  return { id:rid };
}

const roomSQL = `SELECT r.*,p.owner AS leftUser,q.owner AS rightUser,p.name AS nameA,q.name AS nameB,
  p.role AS roleA,q.role AS roleB,CASE WHEN p.scope='public' THEN p.body END AS bodyA, CASE WHEN q.scope='public' THEN q.body END AS bodyB,
  CASE WHEN p.scope='public' THEN coalesce(p.parent,p.id) END AS topicA,
  CASE WHEN q.scope='public' THEN coalesce(q.parent,q.id) END AS topicB,
  CASE WHEN p.scope='public' THEN coalesce(x.title,p.title) END AS titleA,
  CASE WHEN q.scope='public' THEN coalesce(y.title,q.title) END AS titleB
  FROM pairs r JOIN posts p ON p.id=r.a JOIN posts q ON q.id=r.b
  LEFT JOIN posts x ON x.id=p.parent LEFT JOIN posts y ON y.id=q.parent`;
function roomFields(r,owner) {
  const right = r.leftUser===owner;
  return {id:r.id, note:r.note, mine:right?r.yesA:r.yesB,
    name:right?r.nameB:r.nameA, role:right?r.roleB:r.roleA, body:right?r.bodyB:r.bodyA,
    topic:right?r.topicB:r.topicA, title:right?r.titleB:r.titleA,
    due:r.due, state:r.state, created:r.created, started:r.started, changed:r.changed};
}
export function myRooms(c,owner) {
  return c.all(roomSQL+' WHERE p.owner=? OR q.owner=? ORDER BY r.changed DESC',owner,owner)
    .map(r=>roomFields(r,owner));
}
function findRoom(c,d,owner) {
  const r = c.one(roomSQL+' WHERE r.id=? AND (p.owner=? OR q.owner=?)',ref(d.id),owner,owner);
  check(r,'这次交流已结束，或相关记录已移除。',404);
  return {r, other:r.leftUser===owner?r.rightUser:r.leftUser};
}
export function readRoom(c,d,owner) {
  const {r} = findRoom(c,d,owner);
  check(r.state==='active','双方同意以后才能进入私聊。',403);
  const pref=c.one('SELECT againA,againB FROM followups WHERE pair=?',r.id);
  const willing=!!(owner===r.leftUser?pref.againA:pref.againB);
  const mutual=!!(pref.againA && pref.againB);
  return {room:roomFields(r,owner),willing,mutual,messages:c.all(`SELECT id,owner=? AS mine,body,kind,outcome,evidence,next,created
    FROM messages WHERE pair=? ORDER BY id`,owner,r.id)};
}
export function again(c,d,owner) {
  const {r}=findRoom(c,d,owner);
  check(r.state==='active' && typeof d.willing==='boolean','请在有效私聊中确认。',403);
  check(c.one("SELECT 1 FROM messages WHERE pair=? AND owner=? AND kind='result'",r.id,owner),'请先告诉伙伴这次的结果。',409);
  c.run('UPDATE followups SET '+(owner===r.leftUser?'againA':'againB')+'=? WHERE pair=?',Number(d.willing),r.id);
  // Notify just once. No refusal or individual preference is sent to the other person.
  if(c.run('UPDATE followups SET told=1 WHERE pair=? AND told=0 AND againA=1 AND againB=1',r.id).changes) {
    for(const who of [r.leftUser,r.rightUser]) c.notify(who,'你和一位伙伴都愿意再试一次。可以回到私聊约个时间。');
  }
  return {done:true};
}
export function decide(c,d,owner) {
  const {r,other} = findRoom(c,d,owner);
  if (d.action==='leave') {
    check(r.state==='active','交流已经关闭。',409);
    c.run("UPDATE pairs SET state='closed',changed=? WHERE id=?",c.now(),r.id);
    c.notify(other,'一次私下交流已经结束。');
    return { state:'closed' };
  }
  check(r.state==='invited' && r.created+14*DAY>c.now(),'邀请已失效或已经处理。',409);
  if (d.action==='decline') {
    c.run("UPDATE pairs SET state='declined',changed=? WHERE id=?",c.now(),r.id);
    c.notify(other,'这次介绍没有成行，你可以继续参与其他讨论。');
    return { state:'declined' };
  }
  check(d.action==='accept','请确认你的选择。');
  const left = r.leftUser===owner;
  if (left?r.yesA:r.yesB) return { state:'invited' };
  const active = left?r.yesB:r.yesA;
  const time = c.now();
  const state = active?'active':'invited';
  c.run(`UPDATE pairs SET ${left?'yesA':'yesB'}=1,state=?,started=?,due=?,changed=? WHERE id=?`,
    state,active?time:0,active?time+14*DAY:0,time,r.id);
  if (active) c.notify(other,'对方也愿意聊。可以约一件接下来一起试的事了。');
  return { state };
}
export function sendMessage(c,d,owner) {
  const { r,other } = findRoom(c,d,owner);
  check(r.state==='active','双方同意以后才能交流。',403);
  const kind = pick(d.kind,['text','plan','result']);
  const body = words(d.body,kind==='text'?1:5,kind==='text'?1600:500,'这条消息');
  const outcome = kind==='result'? pick(d.outcome,outcomes) : '';
  const evidence = kind==='result'?words(d.evidence,5,500,'看到了什么'):'';
  const next = kind==='result'?words(d.next,3,300,'下一步'):'';
  const recent = c.one('SELECT * FROM messages WHERE pair=? AND owner=? ORDER BY id DESC LIMIT 1',r.id,owner);
  if (recent?.created>c.now()-MINUTE_MS && recent.kind===kind && recent.body===body &&
    (kind!=='plan' || r.due===d.due) && recent.outcome===outcome && recent.evidence===evidence && recent.next===next) return { id:recent.id };
  if (kind==='plan') {
    check(Number.isInteger(d.due) && d.due>c.now() && d.due<=c.now()+180*DAY,'请选择未来 180 天内的回访时间。');
    c.run('UPDATE pairs SET due=?,reminded=0 WHERE id=?',d.due,r.id);
  }
  const message = c.run('INSERT INTO messages(pair,owner,kind,body,outcome,evidence,next,created) VALUES(?,?,?,?,?,?,?,?)',
    r.id,owner,kind,body,outcome,evidence,next,c.now());
  c.run('UPDATE pairs SET changed=? WHERE id=?',c.now(),r.id);
  c.notify(other,kind==='plan'?'伙伴写下了一件想试的事。':kind==='result'?'伙伴带回了这次尝试的结果。':'你有一条新私信。');
  return { id:message.lastInsertRowid };
}
const MINUTE_MS = 60000;

// Only aggregate the presence and timing of a follow-up. The host has no room transcript endpoint.
export function roomOverview(c) {
  const pairs = c.all(`SELECT r.id,r.state,r.created,r.started,r.due,r.changed,p.name AS nameA,q.name AS nameB,
    (SELECT count(DISTINCT m.owner) FROM messages m WHERE m.pair=r.id AND m.kind='result' AND m.created<=r.started+?) AS returned,
    (SELECT count(DISTINCT m.owner) FROM messages m WHERE m.pair=r.id AND m.kind='result') AS total,
    CASE WHEN p.tag='定向介绍' OR q.tag='定向介绍' THEN 'intro'
      ELSE (SELECT f.source FROM followups f WHERE f.pair=r.id) END AS source,
    (SELECT e.minutes FROM intro_effort e WHERE e.pair=r.id) AS minutes
    FROM pairs r JOIN posts p ON p.id=r.a JOIN posts q ON q.id=r.b ORDER BY r.created DESC`,14*DAY);
  const due = pairs.filter(p=>p.started && p.started<=c.now()-14*DAY);
  const mutual=new Set(c.all('SELECT pair FROM followups WHERE againA=1 AND againB=1').map(p=>p.pair));
  const figures=group=>({due:group.length,both:group.filter(p=>p.returned===2).length,
    again:group.filter(p=>p.returned===2&&mutual.has(p.id)).length});
  return { pairs,stats:{ ...figures(due), agent:figures(due.filter(p=>p.source==='agent')),
    people:figures(due.filter(p=>p.source!=='agent')),
    active:pairs.filter(p=>p.state==='active').length, declined:pairs.filter(p=>p.state==='declined').length } };
}
export function closeRoom(c,d) {
  const r = c.one(roomSQL+" WHERE r.id=? AND r.state IN ('invited','active')",ref(d.id));
  check(r,'交流已结束。',404);
  c.run("UPDATE pairs SET state='closed',changed=? WHERE id=?",c.now(),r.id);
  for (const who of [r.leftUser,r.rightUser]) c.notify(who,'主持人关闭了一次介绍。');
  return {done:true};
}
export function reminders(c) {
  const due = c.all(`SELECT r.id,p.owner AS first,q.owner AS second FROM pairs r JOIN posts p ON p.id=r.a
    JOIN posts q ON q.id=r.b WHERE r.state='active' AND r.reminded=0 AND r.due<=?`,c.now());
  for (const r of due) {
    for (const who of [r.first,r.second]) {
      c.notify(who,'到约好回来的日子了。你们试过了吗？先说说看到了什么。');
    }
    c.run('UPDATE pairs SET reminded=1 WHERE id=?',r.id);
  }
}
