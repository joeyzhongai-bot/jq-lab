import { approveIntro } from './introductions.mjs';
import { participation } from './trials.mjs';
import { manageMeet,meetDesk } from './meetings.mjs';
import { digest, id, ref, pick, sharedText, words, requireThat as check } from './common.mjs';
import { cards, moderate, patterns, post } from './posts.mjs';
import { closeRoom, introduce, roomOverview } from './rooms.mjs';
import { reviewTask } from './exchanges.mjs';
import { publish, stories, unpublish } from './stories.mjs';

export function dashboard(c) {
  const pending = c.all(`SELECT s.*,p.title AS topic,i.target FROM posts s LEFT JOIN posts p ON s.parent=p.id
    LEFT JOIN intro_targets i ON s.id=i.application WHERE s.state='pending' ORDER BY s.created`);
  const connections = cards(c,true);
  const requests = c.all(`SELECT id,a,b,method,question,answer,created FROM tasks
    WHERE state IN ('answered','requested') ORDER BY changed`);
  const reports = c.all('SELECT * FROM flags ORDER BY created');
  const active = c.all(`SELECT s.*,p.title AS topic FROM posts s LEFT JOIN posts p ON s.parent=p.id
    WHERE s.state='live' ORDER BY s.pinned DESC,s.published DESC`);
  const suspended = c.all('SELECT id,name,role FROM members WHERE suspended=1');
  const debates = new Map(active.filter(p=>!p.parent && p.scope==='public').map(p=>[p.id,{
    id:p.id,title:p.title,replies:0,counters:0,results:0,offers:0,roles:new Set(),themes:new Set(patterns(p.title+' '+p.body))
  }]));
  for (const p of active) {
    const q=debates.get(p.parent||p.id);
    if (!q || !p.owner || p.scope!=='public') continue;
    q.roles.add(p.role);
    if (p.parent) q.replies++;
    if (p.tag==='不同看法') q.counters++;
    if (p.tag==='带回结果') q.results++;
    if (p.tag==='愿意一起试') q.offers++;
    for (const name of patterns(p.body)) q.themes.add(name);
  }
  const signals=[...debates.values()].map(q=>({...q,roles:[...q.roles],themes:[...q.themes]}));
  const reviews=c.all('SELECT * FROM reviews ORDER BY changed DESC').map(s=>({...s,sources:JSON.parse(s.sources)}));
  return { activity:participation(c), pending, connections, requests, active, reports, suspended,signals,reviews,monthly:meetDesk(c),...stories(c),...roomOverview(c) };
}

export function report(c,d,uid) {
  const kind=pick(d.kind,['room','post','task']);
  const item=ref(d.item);
  const object=kind==='room'?'pairs':'tasks';
  if (kind==='post') {
    check(c.one("SELECT 1 FROM posts WHERE id=? AND state='live' AND scope='public'",item),'这条内容已撤回。',404);
  } else {
    check(c.one(`SELECT 1 FROM ${object} s JOIN posts p ON p.id=s.a JOIN posts q ON q.id=s.b
        WHERE s.id=? AND (p.owner=? OR q.owner=?)`,item,uid,uid),'这次交流已结束。',404);
  }
  const body=words(d.body,3,300,'情况说明');
  const fid=id();
  c.run('INSERT INTO flags VALUES(?,?,?,?,?,?)',fid,uid,kind,item,body,c.now());
  return {done:true};
}

export function editable(c,kind,key) {
  const id=ref(key);
  check(['post','story'].includes(kind),'请指定编辑类型。');
  const row=kind==='post'
    ? c.one("SELECT id,title,body,parent FROM posts WHERE id=? AND owner IS NULL AND scope='public' AND state='live'",id)
    : c.one('SELECT id,title,body,intro,kind AS category FROM stories WHERE id=?',id);
  check(row,'只能修改社区发布且仍公开的内容。',404);
  return {...row,kind,revision:digest(JSON.stringify(row))};
}

export function administer(c,route,d) {
  const {run,one}=c;
  switch (route) {
    case 'admin/fast': {
      const uid=ref(d.owner);
      if (d.allow===true) {
        check(one("SELECT 1 FROM posts p JOIN members m ON m.id=p.owner WHERE p.owner=? AND p.state='live' AND p.scope='public' AND m.suspended=0",uid),'请先审核一条公开内容。',409);
        run('INSERT OR IGNORE INTO member_fast_reply VALUES(?,?)',uid,c.now());
      } else run('DELETE FROM member_fast_reply WHERE owner=?',uid);
      return {done:true};
    }
    case 'admin/meet': return manageMeet(c,d);
    case 'admin/edit': {
      const old=editable(c,d.kind,d.id);
      check(d.revision===old.revision,'内容已经更新。请保留你的草稿，重新打开这条内容。',409);
      if(d.kind==='story') {
        run('UPDATE stories SET title=?,intro=?,body=? WHERE id=?',words(d.title,3,90,'标题'),words(d.intro,5,220,'简介'),
          words(d.body,old.category==='视频'?0:10,20000,'正文'),old.id);
        run('INSERT OR REPLACE INTO story_edits VALUES(?,?)',old.id,c.now());
      } else {
        run("UPDATE posts SET title=?,body=? WHERE id=? AND owner IS NULL",old.parent?'':sharedText(d.title,5,70,'问题'),
          sharedText(d.body,5,800,'正文'),old.id);
        run('INSERT OR REPLACE INTO post_edits VALUES(?,?)',old.id,c.now());
      }
      return {done:true};
    }
    case 'admin/log': {
      check(Array.isArray(d.sources) && d.sources.length && d.sources.length<=3,'请选择一至三个公开问题。');
      const selected=[...new Set(d.sources.map(ref))];
      for (const s of selected) check(one("SELECT 1 FROM posts WHERE id=? AND state='live' AND scope='public' AND parent IS NULL",s),'请只选择已公开的问题。');
      const fields=[words(d.title,5,140,'想法'),JSON.stringify(selected),words(d.evidence,0,900),words(d.counter,0,900),
        words(d.plan,3,500,'下一步'),pick(d.status,['还在找证据','继续验证','换个方向','暂时放下'])];
      if(!d.id){
        const existing=one('SELECT id FROM reviews WHERE title=? AND sources=? AND evidence=? AND counter=? AND plan=? AND status=?',...fields);
        if(existing)return {id:existing.id};
      }
      const rid=d.id?ref(d.id):id();
      if (d.id) {
        const changed=run('UPDATE reviews SET title=?,sources=?,evidence=?,counter=?,plan=?,status=?,changed=? WHERE id=? AND changed=?',
          ...fields,c.now(),rid,Number(d.changed||0));
        check(changed.changes,'另一台设备已经修改这条记录，请刷新后重试。',409);
      } else run('INSERT INTO reviews VALUES(?,?,?,?,?,?,?,?,?)',rid,...fields,c.now(),c.now());
      return {id:rid};
    }
    case 'admin/unlog': {
      run('DELETE FROM reviews WHERE id=?',ref(d.id));
      return {done:true};
    }
    case 'admin/publish': return publish(c,d);
    case 'admin/unpublish': return unpublish(c,d);
    case 'admin/post': return post(c,d,null);
    case 'admin/review': return d.action==='introduce'?approveIntro(c,d):moderate(c,d);
    case 'admin/introduce': return introduce(c,d);
    case 'admin/pass': return reviewTask(c,d);
    case 'admin/close': return closeRoom(c,d);
    case 'admin/stop-task': {
      const task=one('SELECT id,a,b FROM tasks WHERE id=?',ref(d.id));
      if (task) {
        run("UPDATE tasks SET state='cancelled',changed=? WHERE id=?",c.now(),task.id);
        run('DELETE FROM grants WHERE post IN (?,?)',task.a,task.b);
        for (const room of c.all("SELECT id FROM pairs WHERE task=? AND state IN ('active','invited')",task.id)) closeRoom(c,room);
      }
      return {done:true};
    }
    case 'admin/resolve': {
      const f=one('SELECT * FROM flags WHERE id=?',ref(d.id));
      check(f,'已经处理。',404);
      if (f.owner) c.notify(f.owner,'主持人已处理你的反馈。'+words(d.note,0,120,'回复'));
      run('DELETE FROM flags WHERE id=?',f.id);
      return {done:true};
    }
    case 'admin/suspend': {
      const uid=ref(d.owner);
      check(typeof d.block==='boolean' && one('SELECT 1 FROM members WHERE id=?',uid),'资料有误。');
      run('UPDATE members SET suspended=? WHERE id=?',Number(d.block),uid);
      if (d.block) {
        run('DELETE FROM conversations WHERE owner=?',uid);
        run('DELETE FROM member_fast_reply WHERE owner=?',uid);
        run('DELETE FROM meet_interest WHERE owner=?',uid);
        run('DELETE FROM meet_signups WHERE owner=?',uid);
        run('UPDATE posts SET open=0 WHERE owner=?',uid);
        run('DELETE FROM accepts_agent WHERE post IN (SELECT id FROM posts WHERE owner=?)',uid);
        run('DELETE FROM grants WHERE post IN (SELECT id FROM posts WHERE owner=?)',uid);
        for (const [table,state] of [['pairs','closed'],['tasks','cancelled']]) {
          run(`UPDATE ${table} SET state=?,changed=? WHERE
            (a IN (SELECT id FROM posts WHERE owner=?) OR b IN (SELECT id FROM posts WHERE owner=?))
            AND state IN ('invited','active','waiting','answered','requested')`,state,c.now(),uid,uid);
        }
      }
      c.notify(uid,d.block?'主持人已暂停你的参与权限。你仍可撤回内容和注销。':'主持人已恢复你的参与权限。');
      return {done:true};
    }
    default: return check(false,'没有这项操作。',404);
  }
}
