import { brandName } from '../../src/utils/brand.mjs';
import { discoveryTag, bridge, signals } from '../../src/utils/discovery.mjs';
import { encounter } from './discovery.mjs';
import { roles, kinds } from '../../src/utils/community.mjs';
import { DAY, checkName, id, pick, ref, requireThat as check, sharedText, words } from './common.mjs';

export const publicFields = 'id,parent,name,role,tag,title,body,source,sourceTitle,open,published,pinned, owner IS NULL AS editorial';
export function board(c, topic) {
  const { one, all } = c;
  if (topic) {
    const question = one(`SELECT ${publicFields} FROM posts WHERE id=? AND parent IS NULL AND state='live' AND scope='public'`,ref(topic));
    check(question, '这道题还未公开或已经撤回。', 404);
    const replies = all(`SELECT ${publicFields},
      (SELECT link.inspiration FROM result_sources link JOIN posts anchor ON anchor.id=link.inspiration
       WHERE link.result=posts.id AND anchor.parent=posts.parent AND anchor.state='live' AND anchor.scope='public') AS inspiredBy
       FROM posts WHERE parent=? AND scope='public' AND state='live' ORDER BY published`,topic);
    return { question, replies, stories:all('SELECT id,title,kind FROM stories WHERE question=? ORDER BY created DESC',topic) };
  }
  const latest=one(`SELECT r.id,r.parent,r.body,r.published,q.title FROM posts r JOIN posts q ON q.id=r.parent
    WHERE r.owner IS NOT NULL AND r.tag='带回结果' AND r.scope='public' AND r.state='live'
    AND q.parent IS NULL AND q.scope='public' AND q.state='live' ORDER BY r.published DESC,r.id DESC LIMIT 1`);
  return { latest,questions: all(`SELECT ${publicFields},
      (SELECT count(*) FROM posts AS r WHERE r.parent=p.id AND r.scope='public' AND r.state='live') AS replies,
      (SELECT count(*) FROM posts AS r WHERE r.parent=p.id AND r.scope='public' AND r.state='live' AND r.tag='带回结果') AS results,
      (SELECT max(r.published) FROM posts AS r WHERE r.parent=p.id AND r.scope='public' AND r.state='live' AND r.tag='带回结果') AS lastResult
    FROM posts AS p WHERE parent IS NULL AND state='live' AND scope='public' ORDER BY pinned DESC, published DESC`) };
}

export function post(c, data, owner) {
  const privateRequest = !!owner && data.private===true;
  check(data.consent === true, privateRequest?'请先确认同意提交申请。':'请先确认愿意公开这段文字。',403);
  const { one, run, now } = c;
  const parent = !privateRequest && data.parent ? ref(data.parent) : null;
  if (parent) check(one("SELECT 1 FROM posts WHERE id=? AND parent IS NULL AND state='live' AND scope='public'",parent), '原问题已不在讨论中。',404);
  const name = owner ? checkName(data.name) : brandName;
  const role = owner ? pick(data.role,roles) : '社区';
  const discovery=!!owner&&data.discover===true;
  if(discovery||data.scout===true)check(discovery&&!parent&&!privateRequest&&data.open===true,'请确认公开介绍并接受主持人牵线。',403);
  const tag = privateRequest ? '私下申请' : parent ? pick(data.tag,kinds) : discovery ? discoveryTag : owner ? '社区提问' : sharedText(data.tag || '开放问题',1,16,'主题');
  const title = parent ? '' : sharedText(data.title,5,70,'问题');
  const body = sharedText(data.body,5,800,'正文');
  const inspiration=owner&&parent&&tag==='带回结果'&&data.inspiredBy?ref(data.inspiredBy):null;
  if(inspiration)check(one("SELECT 1 FROM posts WHERE id=? AND parent=? AND owner!=? AND state='live' AND scope='public'",
    inspiration,parent,owner),'原回应已经撤回或不在这道题下。请换一条，或取消引用。',409);
  const open = Number(privateRequest || (!!owner && data.open === true));
  const scope = privateRequest ? 'private' : 'public';
  if (owner) {
    const existing = one(`SELECT id FROM posts WHERE owner=? AND parent IS ? AND title=? AND body=? AND scope=? AND state!='declined'`,owner,parent,title,body,scope);
    if (existing) return { id:existing.id,...(discovery?{existing:true}:{}) };
    check(one("SELECT count(*) AS n FROM posts WHERE state='pending' AND owner=?",owner).n < 6, '已经有六条待审核的内容，先等主持人看完吧。',429);
    run('UPDATE members SET name=?,role=? WHERE id=?',name,role,owner);
  }
  const pid = id();
  run(`INSERT INTO posts(id,owner,parent,name,role,title,tag,body,state,open,created,published,scope)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,pid,owner,parent,name,role,title,tag,body,owner?'pending':'live',open,now(),owner?0:now(),scope);
  if(inspiration)run('INSERT INTO result_sources VALUES(?,?)',pid,inspiration);
  if (discovery && data.scout===true)run('INSERT INTO scouts VALUES(?)',pid);
  if (open && scope==='public' && data.acceptAgent===true)run('INSERT INTO accepts_agent VALUES(?)',pid);
  if (owner && parent && tag==='带回结果')
    run("UPDATE trials SET plan='',finished=?,result=? WHERE owner=? AND topic=? AND finished=0",now(),pid,owner,parent);
  if (!owner && parent) announce(c,pid);
  const direct=!!(parent && owner && data.direct===true && body.length<=400 &&
    !/(?:[@＃#]|[.。](?:com|cn|net|org|io|me)\b|(?:\d[\s.-]*){7,}|加群|投资回报|扫码|私信我|联系方式|群二维码|返利|[微薇][信芯]|保密|机密|身份证)/iu.test(body.normalize('NFKC')) &&
    one('SELECT 1 FROM member_fast_reply WHERE owner=?',owner) &&
    !one("SELECT 1 FROM posts WHERE owner=? AND state='live' AND body=?",owner,body) &&
    one("SELECT count(*) n FROM posts WHERE owner=? AND state='live' AND published>?",owner,now()-DAY).n<6);
  if (direct) moderate(c,{id:pid,action:'approve'});
  return { id:pid,...(direct?{live:true}:{}) };
}

function announce(c,pid) {
  const item = c.one('SELECT * FROM posts WHERE id=?',pid);
  if (item.scope==='private') { c.notify(item.owner,'主持人已通过你的申请。遇到适合一起试的人时，会先请你确认。'); return; }
  if (item.owner) c.notify(item.owner, item.parent?'你的回应已公开。':item.tag===discoveryTag?'你的介绍已公开。':'你的问题已公开。',item.parent||item.id);
  if (item.owner && item.open) encounter(c,item.id);
  if (item.parent) {
    const host = c.one('SELECT owner FROM posts WHERE id=?',item.parent);
    const credited=c.one(`SELECT p.owner,m.seen FROM result_sources r JOIN posts p ON r.inspiration=p.id
      JOIN members m ON m.id=p.owner WHERE r.result=? AND p.parent=? AND p.scope='public'
      AND p.state='live' AND m.suspended=0`,pid,item.parent);
    const thanks='有人试过你的建议，带回了结果。';
    const response='关注的问题有了新回应。',result='有人带回了你关注的问题的结果。';
    // A direct credit reaches its author even if they never followed the whole topic.
    if (credited && credited.owner!==item.owner) {
      const prior=c.one(`SELECT e.id,e.text FROM event_topics t JOIN events e ON t.event=e.id
        WHERE t.topic=? AND e.owner=? AND e.id>? AND e.text IN (?,?,?)`,
        item.parent,credited.owner,credited.seen,response,result,thanks);
      if (prior?.text!==thanks) {
        // Use a fresh event id so an older open page cannot mark this upgrade as read.
        if (prior) c.run('DELETE FROM events WHERE id=?',prior.id);
        c.notify(credited.owner,thanks,item.parent);
      }
    }
    if (host?.owner && host.owner!==item.owner && host.owner!==credited?.owner)
      c.notify(host.owner,'你的问题收到了一条新回应。',item.parent);
    const followers=c.all(`SELECT w.owner FROM watches w JOIN members m ON m.id=w.owner
      WHERE w.topic=? AND m.suspended=0 AND NOT EXISTS (
        SELECT 1 FROM event_topics t JOIN events e ON t.event=e.id AND e.owner=m.id
        WHERE t.topic=w.topic AND e.id>m.seen AND e.text IN (?,?,?)
      )`,item.parent,response,result,thanks);
    for (const f of followers) {
      if(f.owner!==item.owner && f.owner!==host?.owner)c.notify(f.owner,item.tag==='带回结果'?result:response,item.parent);
    }
  }
}

export function watch(c,d,owner) {
  const topic=ref(d.topic);
  check(typeof d.follow==='boolean','请选择是否关注。');
  if(!d.follow) {
    c.run('DELETE FROM watches WHERE owner=? AND topic=?',owner,topic);
  } else {
    const q=c.one("SELECT owner FROM posts WHERE id=? AND state='live' AND scope='public' AND parent IS NULL",topic);
    check(q,'请先选择公开问题。',404);
    check(q.owner!==owner,'自己的问题收到回应会自动提醒。');
    check(c.one('SELECT count(*) AS n FROM watches WHERE owner=? AND topic<>?',owner,topic).n<30,'最多可关注 30 个问题。',409);
    c.run('INSERT OR IGNORE INTO watches(owner,topic) VALUES(?,?)',owner,topic);
  }
  return {done:true};
}

export function moderate(c,d) {
  const { one, run, notify, now } = c;
  const item = one('SELECT * FROM posts WHERE id=?',ref(d.id));
  check(item,'内容已撤回。',404);
  if (d.action==='pin') {
    check(!item.parent && item.scope==='public' && item.state==='live','请选择公开问题。');
    run('UPDATE posts SET pinned=0 WHERE pinned=1');
    run('UPDATE posts SET pinned=1 WHERE id=?',d.id);
  } else if (d.action==='remove') {
    removePost(c,item.id);
  } else {
    check(item.state==='pending','这条已经处理了。',409);
    if (d.action==='approve') {
      check(item.tag!=='定向介绍','请先写下给双方的介绍理由。',409);
      run("UPDATE posts SET state='live',published=? WHERE id=?",now(),d.id);
      if (d.fast===true && item.scope==='public' && item.owner)
        run('INSERT OR IGNORE INTO member_fast_reply(owner,created) VALUES(?,?)',item.owner,now());
      announce(c,d.id);
    } else {
      check(d.action==='decline','请选择审核结果。');
      const reason = words(d.reason,2,140,'给作者的建议');
      run("UPDATE posts SET state='declined',reason=?,open=0 WHERE id=?",reason,d.id);
      run("DELETE FROM accepts_agent WHERE post=?",d.id);
      notify(item.owner,'主持人给你的投稿留了一条修改建议。');
    }
  }
  return { done:true };
}
// Resolve the audience before cascading the delete, inside the caller's transaction.
// Only a delivered invitation or an open room connects the two owners. A private
// request, an Agent draft, or a past decision must never reveal a new contact.
function notifyRemoval(c,{post=null,member=null}) {
  const recipients=c.all(`WITH RECURSIVE removed(id,owner) AS (
      SELECT id,owner FROM posts WHERE id=? OR owner=?
      UNION SELECT p.id,p.owner FROM posts p JOIN removed r ON p.parent=r.id
    ), affected(owner,kind) AS (
      SELECT owner,'post' FROM removed
      UNION ALL
      SELECT p.owner,r.state FROM pairs r JOIN posts p ON p.id IN (r.a,r.b)
      WHERE (r.state='active' OR (r.state='invited' AND r.created>?))
        AND (r.a IN (SELECT id FROM removed) OR r.b IN (SELECT id FROM removed))
    )
    SELECT owner,max(kind='active') AS active,max(kind='invited') AS invited
    FROM affected WHERE owner IS NOT NULL GROUP BY owner`,post,member,c.now()-14*DAY);
  for (const p of recipients) {
    if (p.owner===member) continue;
    c.notify(p.owner,p.active?'相关内容已移除，私聊已结束，聊天记录已删除。':
      p.invited?'相关内容已移除，介绍邀请已失效。':'你参与的内容已移除。');
  }
}
export function removePost(c,pid) {
  notifyRemoval(c,{post:pid});
  c.run('DELETE FROM posts WHERE id=?',pid);
}
export function removeMember(c,uid) {
  notifyRemoval(c,{member:uid});
  c.run('DELETE FROM members WHERE id=?',uid);
}
export function ownPost(c,pid,owner,open=false) {
  const p = c.one('SELECT * FROM posts WHERE id=? AND owner=?',ref(pid),owner);
  check(p,'找不到你的这条投稿。',404);
  if (open) check(p.open && p.scope==='public' && p.state==='live','请先选择一条已公开、愿意被介绍的内容。',409);
  return p;
}
export function toggle(c,d,owner) {
  const p = ownPost(c,d.id,owner);
  check(p.state==='live','投稿仍未公开。',409);
  check(p.tag!=='定向介绍','这份申请只用于所选的那一次介绍。',409);
  check(typeof d.open==='boolean','请选择是否接受介绍。');
  if(d.acceptAgent!==undefined) {
    check(typeof d.acceptAgent==='boolean' && d.open && p.open && p.scope==='public','请先开放这条公开内容的介绍。',409);
    if(d.acceptAgent)c.run('INSERT OR IGNORE INTO accepts_agent VALUES(?)',p.id);
    else {
      c.run('DELETE FROM accepts_agent WHERE post=?',p.id);
      c.run("UPDATE tasks SET state='cancelled',changed=? WHERE b=? AND method='agent' AND state IN ('waiting','answered')",c.now(),p.id);
    }
    return {done:true};
  }
  c.run('UPDATE posts SET open=? WHERE id=?',Number(d.open),p.id);
  if(d.open && !p.open && p.scope==='public')encounter(c,p.id);
  if (!d.open) {
    c.run('DELETE FROM accepts_agent WHERE post=?',p.id);
    c.run('DELETE FROM grants WHERE post=?',p.id);
    c.run("UPDATE tasks SET state='cancelled',changed=? WHERE (a=? OR b=?) AND state IN ('waiting','answered','requested')",c.now(),p.id,p.id);
    c.run("UPDATE pairs SET state='closed',changed=? WHERE (a=? OR b=?) AND state='invited'",c.now(),p.id,p.id);
  }
  return { done:true };
}

export function myPosts(c,owner) {
  return c.all(`SELECT id,parent,scope,title,body,tag,name,role,state,reason,created,open,
    (SELECT title FROM posts t WHERE t.id=p.parent) AS topic,
    (SELECT target FROM intro_targets WHERE application=p.id) AS target,
    (SELECT count(*) FROM posts r WHERE r.parent=p.id AND r.state='live') AS replies,
    EXISTS(SELECT 1 FROM accepts_agent WHERE post=p.id) AS acceptAgent,
    EXISTS(SELECT 1 FROM scouts WHERE post=p.id) AS scout,
    (SELECT expires FROM grants WHERE post=p.id AND expires>?) AS granted
    FROM posts p WHERE owner=? ORDER BY created DESC`,c.now(),owner);
}

// Only compare topics someone explicitly opened for introductions. Never score people.
const stop = new Set(['我在','我是','我想','想和','想把','能不','不能','遇到','里有','多久','好奇','能否','我们','可以','一个','一次','什么','时候','如果','他们','怎么','哪些','这个','最近','自己','时候','需要','问题','事情','发现','还有','用户','一起','别人','你的','这条','正在','愿意','想找','一下','所以','只有','这个','那个','其中','没有','怎样','是否']);
export function terms(value) {
  const units = value.toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]{2,}/gu) ?? [];
  return new Set(units.flatMap(unit=>/^[a-z0-9]/u.test(unit) ? [unit] : Array.from({length:unit.length-1},(_,i)=>unit.slice(i,i+2))).filter(t=>!stop.has(t)));
}
// Concrete, readable cross-industry clues. Pairing still needs the host and both people's consent.
const decisions = [
  ['谁能拍板',/验收|交付|签字|拍板|审批|审片|最终确认|负责确认/u],
  ['怎样减少返工',/返工|重做|重来|改稿|修改单|改动意见|重新制作/u],
  ['怎样补全失败记录',/漏报|漏记|没记录|漏掉|没记全|失败样本|漏检|缺失记录|记录缺失|倒查/u],
  ['怎样安排有限的资源',/排产|排期|备菜|备货|补货|库存|机时|排机|排班|产能分配|算力分配/u],
  ['如何判断该不该行动',/误报|报警|告警|误判|假阳性|误诊|预警/u],
  ['谁真的愿意付费',/付费|付款|复购|续约|愿意买|买单|预算审批/u],
  ['第一次上手',/首次使用|第一次用|第一次上手|新手|上手|新用户|入门门槛/u],
];
export const patterns = text=>decisions.filter(([,expr])=>expr.test(text)).map(([label])=>label);

export function cards(c,includePrivate=false,forAgent=false) {
  return c.all(`SELECT p.id,p.scope,p.parent,p.tag,p.title,p.body,p.name,p.role,p.owner,
    coalesce(t.title,p.title) AS topic,p.published
    FROM posts p LEFT JOIN posts t ON t.id=p.parent
    JOIN members m ON m.id=p.owner
    WHERE p.state='live' AND p.open=1 AND m.suspended=0 AND (? OR p.scope='public')
    AND (?=0 OR EXISTS(SELECT 1 FROM accepts_agent WHERE post=p.id)) ORDER BY p.published DESC`,Number(includePrivate),Number(forAgent));
}
export function withoutOwner({ owner, ...publicItem }) { return publicItem; }
export function suggestions(c,mine,search='',preferred,forAgent=false) {
  const query = words(search,0,60,'关键词').toLowerCase();
  const origin = c.one('SELECT title FROM posts WHERE id=?',mine.parent||mine.id);
  const mineTerms = terms(origin.title+' '+mine.body);
  const decisionsHere=patterns(origin.title+' '+mine.body);
  const interest=signals(mine);
  const seen = new Set(c.all(`SELECT CASE WHEN p.owner=? THEN q.owner ELSE p.owner END AS other
    FROM tasks s JOIN posts p ON s.a=p.id JOIN posts q ON s.b=q.id WHERE (p.owner=? OR q.owner=?)
      AND (s.created>? OR s.state IN ('answered','requested'))
    UNION SELECT CASE WHEN p.owner=? THEN q.owner ELSE p.owner END FROM pairs s JOIN posts p ON s.a=p.id
      JOIN posts q ON s.b=q.id WHERE (p.owner=? OR q.owner=?) AND (s.changed>? OR s.state IN ('active','invited'))`,
    mine.owner,mine.owner,mine.owner,c.now()-7*DAY,mine.owner,mine.owner,mine.owner,c.now()-30*DAY).map(t=>t.other));
  const skipped=new Set(query?[]:c.all(`SELECT b.owner FROM leads l JOIN posts a ON a.id=l.anchor
    JOIN posts b ON b.id=l.target WHERE a.owner=? AND l.hidden=1`,mine.owner).map(row=>row.owner));
  const result = [];
  for (const p of cards(c,false,forAgent)) {
    if (p.owner===mine.owner || seen.has(p.owner) || (skipped.has(p.owner)&&p.id!==preferred)) continue;
    const sentence = [p.topic,p.body,p.role,p.tag].join(' ').toLowerCase();
    const selected=p.id===preferred;
    const match = (mine.parent||mine.id)===(p.parent||p.id);
    const overlaps = [...terms(sentence)].filter(t=>mineTerms.has(t));
    const decision=patterns(sentence).find(label=>decisionsHere.includes(label));
    const connection=bridge(interest,signals(p));
    if (query ? !sentence.includes(query) : !selected && !connection && !match && !decision && !overlaps.length) continue;
    const why = connection?.idea || (selected ? '你选中的内容' : match ? '你们在讨论同一道题' : query ? '提到了“'+query+'”' : decision ? '可能都在问“'+decision+'”' : '都提到“'+overlaps[0]+'”');
    const priority = Number(selected)*95 + (connection?.complementary?44:connection?4:0) + Number(match)*20 + Number(!!decision)*9 + Math.min(8,overlaps.length) + Number(p.tag==='不同看法')*2 + Number(p.role!==mine.role);
    result.push({ ...withoutOwner(p), why, priority, ...(connection?{suggestedStep:connection.step,connection:connection.why}:{}) });
  }
  return result.sort((a,b)=>b.priority-a.priority).slice(0,8).map(({priority,...x})=>x);
}
