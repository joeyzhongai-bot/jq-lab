import { DAY,id,pick,ref,requireThat as check,sharedText } from './common.mjs';

// A personal experiment is never a post, a subscription or permission to contact a member.
export function trial(c,owner,d) {
  const action=pick(d.action,['start','finish','cancel']);
  if(action!=='start') {
    const tid=ref(d.id);
    const row=c.one('SELECT finished FROM trials WHERE owner=? AND id=?',owner,tid);
    check(row&&!row.finished,'这次尝试已经结束或取消。',404);
    if(action==='cancel')c.run('DELETE FROM trials WHERE owner=? AND id=?',owner,tid);
    else c.run("UPDATE trials SET plan='',finished=? WHERE owner=? AND id=?",c.now(),owner,tid);
    return {done:true};
  }
  check(d.consent===true,'请先确认保存和提醒。',403);
  const topic=ref(d.topic);
  check(c.one("SELECT 1 FROM posts WHERE id=? AND parent IS NULL AND state='live' AND scope='public'",topic),'请选择还在讨论的公开问题。',404);
  const plan=sharedText(d.plan,5,160,'这周想试的事');
  const existing=c.one('SELECT id,due,plan FROM trials WHERE owner=? AND topic=? AND finished=0',owner,topic);
  if (existing) {
    check(existing.plan===plan,'你已为这道题留过计划。请回到「我的」查看。',409);
    return {id:existing.id,due:existing.due};
  }
  check(c.one('SELECT count(*) AS n FROM trials WHERE owner=? AND finished=0',owner).n<3,'最多同时试三件事，先完成其中一件吧。',409);
  const tid=id(),start=c.now(),due=start+7*DAY;
  c.run('INSERT INTO trials(id,owner,topic,plan,started,due) VALUES(?,?,?,?,?,?)',tid,owner,topic,plan,start,due);
  return {id:tid,due};
}
export function myTrials(c,owner){
  return c.all(`SELECT t.id,t.topic,t.plan,t.due,p.title,t.due<=? AS ready
    FROM trials t JOIN posts p ON p.id=t.topic WHERE t.owner=? AND t.finished=0 AND t.started>?
    AND p.state='live' AND p.scope='public' ORDER BY t.due`,c.now(),owner,c.now()-30*DAY);
}
export function trialReminders(c) {
  const now=c.now();
  const due=c.all(`SELECT t.id,t.topic,t.owner FROM trials t JOIN posts p ON p.id=t.topic
    JOIN members m ON m.id=t.owner WHERE t.finished=0 AND t.reminded=0 AND t.due<=? AND t.started>?
    AND m.suspended=0 AND p.scope='public' AND p.state='live'`,now,now-30*DAY);
  for (const t of due) {
    c.notify(t.owner,'一周到了，这次尝试有什么发现？',t.topic);
    c.run('UPDATE trials SET reminded=? WHERE id=?',now,t.id);
  }
}

// Use completed observation windows. An author's own follow-up and editorial replies aren't peer replies.
export function participation(c) {
  const now=c.now();
  const peers=`SELECT 1 FROM posts r WHERE r.parent=p.id AND r.owner IS NOT NULL AND r.owner!=p.owner
    AND r.scope='public' AND r.state='live' AND r.published>=p.published`;
  const memberQuestion=`p.parent IS NULL AND p.owner IS NOT NULL AND p.state='live' AND p.scope='public'`;
  const questions=c.one(`SELECT count(*) AS total, count(*) FILTER(WHERE EXISTS(
      `+peers+` AND r.published<=p.published+?)) AS answered FROM posts p WHERE `+memberQuestion+
      ' AND p.published>? AND p.published<=?',7*DAY,now-35*DAY,now-7*DAY);
  const trials=c.one(`SELECT count(*) AS total,count(*) FILTER(WHERE t.finished>0 AND t.finished<=t.started+?) AS finished,
      count(*) FILTER(WHERE p.state='live' AND p.scope='public' AND p.tag='带回结果'
        AND p.parent=t.topic AND p.owner=t.owner AND p.created<=t.started+?) AS shared
    FROM trials t LEFT JOIN posts p ON p.id=t.result WHERE t.started>? AND t.started<=?`,14*DAY,14*DAY,now-30*DAY,now-14*DAY);
  const waiting=c.all('SELECT p.id,p.title,p.published,count(*) OVER() AS total FROM posts p WHERE '+memberQuestion+
    ' AND p.published<=? AND p.published>? AND NOT EXISTS ('+peers+') ORDER BY p.published LIMIT 3',now-DAY,now-30*DAY);
  return {questions,trials,waiting};
}
