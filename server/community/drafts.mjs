import { DAY, id, ref, requireThat as check, sharedText } from './common.mjs';
import { answerExchange, checkExchange, exchange, pairSource, startExchange } from './exchanges.mjs';

// Drafts belong to a grant, not to both participants. Only the drafting party
// sees the interruption. A pending reply must not even change the asker's clock.
export function agentTasks(c,post,tid=null,after=0) {
  return c.all(`SELECT * FROM (
      SELECT t.id,t.a,t.b,t.question,t.answer,t.state,t.messageId,t.replyId,
        coalesce(d.changed,t.changed) AS changed, d.id IS NOT NULL AS approval
      FROM tasks t LEFT JOIN agent_drafts d ON d.replyTo=t.id AND d.post=? AND d.state='pending'
      WHERE t.method='agent' AND (t.a=? OR t.b=?)
      UNION ALL
      SELECT id,post,peer,body,'',state,messageId,NULL,changed,state='pending'
      FROM agent_drafts WHERE post=? AND replyTo IS NULL AND state!='sent'
    ) WHERE (? IS NULL OR id=?) AND changed>=? ORDER BY changed DESC,id DESC`,post,post,post,post,tid,tid,after);
}

export function stageMessage(c,post,peer,data,messageId,replyTo=null) {
  const body=replyTo?sharedText(data.answer,5,300,'回答'):sharedText(data.question,5,220,'问题');
  const reason=replyTo?'':sharedText(data.reason,0,160,'推荐理由');
  const old=c.one('SELECT * FROM agent_drafts WHERE post=? AND messageId=?',post.id,messageId);
  if (old) {
    check(old.peer===peer && old.replyTo===replyTo && old.body===body && old.reason===reason,'这条消息的编号已被使用。',409);
    return old.replyTo||old.id;
  }
  const [p,q]=pairSource(c,post.id,peer);
  if (replyTo) {
    const task=exchange(c,replyTo,p.id);
    check(task.b===p.id && task.a===peer && task.method==='agent','只有收到问题的一方可以回答。',403);
    if(task.replyId===messageId && task.answer===body)return task.id;
    check(task.state==='waiting' && task.created+7*DAY>c.now(),'这次交流已经结束。',409);
    check(!c.one('SELECT 1 FROM agent_drafts WHERE replyTo=?',replyTo),'这次授权已经拟过回答，请主人在站内处理。',409);
  } else {
    const prior=c.one('SELECT * FROM tasks WHERE a=? AND messageId=?',p.id,messageId);
    if(prior) {
      check(prior.method==='agent' && prior.b===peer && prior.question===body,'这条消息的编号已被使用。',409);
      return prior.id;
    }
    check(c.run('INSERT OR IGNORE INTO agent_question_used(post) VALUES(?)',p.id).changes,'这次授权已经拟过问题。请主人在站内查看。',409);
    checkExchange(c,p,q,'agent');
  }
  const draft=id();
  const event=c.notify(p.owner,replyTo?'你的 Agent 拟好了回答，请确认后再发送。':'你的 Agent 拟好了问题，请确认后再发送。');
  c.run(`INSERT INTO agent_drafts(id,post,peer,replyTo,messageId,body,reason,state,created,changed,event)
    VALUES(?,?,?,?,?,?,?,'pending',?,?,?)`,draft,p.id,peer,replyTo,messageId,body,reason,c.now(),c.now(),event);
  return replyTo||draft;
}

export function myDrafts(c,owner) {
  return c.all(`SELECT d.id,d.post,d.peer,d.replyTo,d.body,d.reason,q.name,q.role,q.body AS quote,
      coalesce(q.parent,q.id) AS topic,t.question,
      min(g.expires,coalesce(t.created+?,g.expires)) AS expires
    FROM agent_drafts d JOIN grants g ON g.post=d.post JOIN posts p ON p.id=d.post
    JOIN posts q ON q.id=d.peer LEFT JOIN tasks t ON t.id=d.replyTo
    WHERE p.owner=? AND d.state='pending' AND g.expires>?
      AND (d.replyTo IS NULL OR (t.state='waiting' AND t.created+?>?))
    ORDER BY d.created DESC`,7*DAY,owner,c.now(),7*DAY,c.now());
}

export function discardDraft(c,post,draft) {
  c.run("UPDATE agent_drafts SET state='cancelled',changed=? WHERE id=? AND post=? AND state='pending'",c.now(),draft,post);
}

// Only the member API calls this, inside the same transaction as validation,
// delivery and notification. The browser can edit the text, never the recipient.
export function decideDraft(c,d,owner) {
  const row=c.one(`SELECT d.* FROM agent_drafts d JOIN grants g ON g.post=d.post JOIN posts p ON p.id=d.post
    WHERE d.id=? AND p.owner=? AND g.expires>?`,ref(d.id),owner,c.now());
  check(row,'草稿已失效，请刷新查看。',404);
  check(row.state==='pending','这条草稿已经处理过了。',409);
  if (d.action==='discard') {
    discardDraft(c,row.post,row.id);
    return {done:true};
  }
  check(d.action==='send' && d.confirm===true,'请确认发送给这位伙伴。',403);
  c.run("UPDATE agent_drafts SET state='sent',changed=? WHERE id=?",c.now(),row.id);
  const task=row.replyTo
    ? answerExchange(c,row.replyTo,row.post,d.body,row.messageId)
    : startExchange(c,row.post,row.peer,d.body,'agent',row.messageId,row.id);
  return {id:task.id};
}
