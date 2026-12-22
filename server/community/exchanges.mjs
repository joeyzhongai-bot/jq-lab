import { DAY, id, ref, sharedText, words, requireThat as check } from './common.mjs';

export function pairSource(c,a,b,allowPrivate=false) {
  check(a !== b,'请选择两个人的内容。');
  const find = c.db.prepare(`SELECT p.*,coalesce(q.title,p.title) AS topic FROM posts p
    JOIN members m ON p.owner=m.id LEFT JOIN posts q ON q.id=p.parent
    WHERE p.id=? AND p.state='live' AND p.open=1 AND m.suspended=0`);
  const first = find.get(ref(a)), second=find.get(ref(b));
  check(first && second && (allowPrivate || (first.scope==='public' && second.scope==='public')),'有一方没有开放介绍。',409);
  check(first.owner!==second.owner,'请选择另一位参与者。');
  return [first,second];
}
function between(c,table,p,q,condition,...params) {
  return c.one(`SELECT 1 FROM ${table} s JOIN posts p ON p.id=s.a JOIN posts q ON q.id=s.b
    WHERE ((p.owner=? AND q.owner=?) OR (q.owner=? AND p.owner=?)) AND (${condition})`,
    p.owner,q.owner,p.owner,q.owner,...params);
}
export function available(c,p,q) {
  check(!between(c,'pairs',p,q,"s.state IN ('invited','active') OR s.changed>?",c.now()-30*DAY),
    '这两位已收到过介绍，请先留些时间。',409);
}

export function checkExchange(c,p,q,method) {
  if (method==='agent')check(c.one('SELECT 1 FROM accepts_agent WHERE post=?',q.id),'对方没有开放 Agent 提问。',409);
  available(c,p,q);
  check(!between(c,'tasks',p,q,"s.created>? OR s.state IN ('answered','requested')",c.now()-7*DAY),
    '你们最近有过交流或还在等审核，先看看上次的进展。',409);
  const recent = (col,who) => c.one(`SELECT count(*) AS n FROM tasks t JOIN posts p ON p.id=t.${col}
      WHERE p.owner=? AND t.created>?`,who,c.now()-DAY).n;
  check(recent('a',p.owner)<3,'每天最多向三位伙伴提问。',429);
  check(recent('b',q.owner)<5,'对方今天收到的问题已经够多了。',429);
}

export function startExchange(c,a,b,question,method,messageId=id(),tid=id()) {
  const [p,q] = pairSource(c,a,b);
  const text = sharedText(question,5,220,'问题');
  const retry = c.one('SELECT * FROM tasks WHERE a=? AND messageId=?',a,messageId);
  if (retry) {
    check(retry.b===b && retry.question===text && retry.method===method,'这条消息的编号已被使用。',409);
    return retry;
  }
  checkExchange(c,p,q,method);
  c.run(`INSERT INTO tasks(id,a,b,question,state,created,changed,messageId,method)
    VALUES(?,?,?,?,?,?,?,?,?)`,tid,a,b,text,method==='intro'?'requested':'waiting',c.now(),c.now(),messageId,method);
  if (method!=='intro') c.notify(q.owner,'有个 Agent 想听听你对一道题的看法。你也可以自己回答。');
  return c.one('SELECT * FROM tasks WHERE id=?',tid);
}

export function exchange(c,tid,postId) {
  return check(c.one("SELECT * FROM tasks WHERE id=? AND (a=? OR b=?) AND NOT (method='intro' AND b=?)",
    ref(tid),postId,postId,postId),'这次交流已失效。',404);
}
export function answerExchange(c,tid,postId,answer,replyId=id()) {
  const t = exchange(c,tid,postId);
  check(t.b===postId && t.method!=='intro','只有收到问题的一方可以回答。',403);
  const text = sharedText(answer,5,300,'回答');
  if (t.replyId===replyId && t.answer===text) return t;
  check(t.state==='waiting' && t.created+7*DAY>c.now(),'这次交流已经结束。',409);
  const [p] = pairSource(c,t.a,t.b);
  c.run("UPDATE tasks SET answer=?,replyId=?,state='answered',changed=? WHERE id=?",text,replyId,c.now(),tid);
  c.notify(p.owner,'对方回应了你的问题。主持人会看看适不适合介绍。');
  return exchange(c,tid,postId);
}
export function cancelExchange(c,tid,pid,onlyWaiting=false) {
  const t = exchange(c,tid,pid);
  if (t.state==='cancelled') return t;
  check((onlyWaiting?['waiting']:['waiting','answered','requested']).includes(t.state),'这个请求已处理。',409);
  c.run("UPDATE tasks SET state='cancelled',changed=? WHERE id=?",c.now(),tid);
  return exchange(c,tid,pid);
}
export function myExchanges(c,owner) {
  return c.all(`SELECT s.id,s.a,s.b,s.question,s.answer,s.state,s.created,s.method,
    (s.b=q.id AND q.owner=?) AS incoming, p.name AS asker, q.name AS recipient,
    coalesce(x.title,p.title) AS topicA,coalesce(y.title,q.title) AS topicB
    FROM tasks s JOIN posts p ON p.id=s.a JOIN posts q ON q.id=s.b
    LEFT JOIN posts x ON x.id=p.parent LEFT JOIN posts y ON y.id=q.parent
    WHERE p.owner=? OR (q.owner=? AND s.method!='intro') ORDER BY s.changed DESC`,owner,owner,owner);
}

export function reviewTask(c,d) {
  const t = c.one('SELECT * FROM tasks WHERE id=?',ref(d.task));
  check(t && ['answered','requested'].includes(t.state),'这次请求已处理或撤回。',409);
  const [p,q] = pairSource(c,t.a,t.b);
  const reason = words(d.note,2,160,'建议');
  c.run("UPDATE tasks SET state='declined',changed=? WHERE id=?",c.now(),t.id);
  c.notify(p.owner,'这次暂不介绍。'+reason);
  if (t.method!=='intro') c.notify(q.owner,'这次交流已结束。主持人这次没有安排介绍。');
  return {done:true};
}
