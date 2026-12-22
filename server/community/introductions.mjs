import { DAY,id,ref,requireThat as check,sharedText } from './common.mjs';
import { introduce } from './rooms.mjs';
import { available } from './exchanges.mjs';

// The application is private to the applicant and host. It can back only this specific introduction.
export function requestIntro(c,owner,d) {
  check(d.consent===true,'请确认由主持人审阅。',403);
  const target=c.one(`SELECT p.id,p.name,p.owner FROM posts p JOIN members m ON m.id=p.owner
    WHERE p.id=? AND p.open=1 AND p.scope='public' AND p.state='live' AND m.suspended=0`,ref(d.target));
  check(target&&target.owner!==owner,'这条内容暂时不接受介绍。',409);
  const body=sharedText(d.body,5,220,'希望一起试什么');
  const prior=c.one(`SELECT a.id,a.body,i.target FROM intro_targets i JOIN posts a ON a.id=i.application
    JOIN posts b ON b.id=i.target WHERE a.owner=? AND b.owner=? AND a.state='pending'`,owner,target.owner);
  if(prior) {
    check(prior.body===body&&prior.target===target.id,'已经向这位伙伴申请过介绍。可在「我的内容」查看。',409);
    return {id:prior.id};
  }
  available(c,{owner},target);
  check(!c.one(`SELECT 1 FROM tasks s JOIN posts p ON s.a=p.id JOIN posts q ON s.b=q.id
    WHERE ((p.owner=? AND q.owner=?) OR (q.owner=? AND p.owner=?)) AND
    (s.state IN ('requested','answered','waiting') OR s.created>?)`,owner,target.owner,owner,target.owner,c.now()-7*DAY),
    '近期已有交流，请先看看上次的进展。',409);
  check(c.one("SELECT count(*) AS n FROM posts WHERE owner=? AND tag='定向介绍' AND (state='pending' OR created>?)",owner,c.now()-DAY).n<3,
    '先等主持人看完这几份申请吧。',429);
  const me=c.one('SELECT name,role FROM members WHERE id=? AND suspended=0',owner);
  check(me,'当前参与权限已暂停。',403);
  const pid=id();
  c.run(`INSERT INTO posts(id,owner,scope,name,role,tag,title,body,state,open,created)
    VALUES(?,?,'private',?,?,'定向介绍',?,?,'pending',0,?)`,pid,owner,me.name,me.role,'想认识'+target.name,body,c.now());
  c.run('INSERT INTO intro_targets VALUES(?,?)',pid,target.id);
  return {id:pid};
}

export function approveIntro(c,d) {
  const entry=c.one(`SELECT a.id,i.target FROM intro_targets i JOIN posts a ON a.id=i.application
    WHERE a.id=? AND a.state='pending' AND a.scope='private' AND a.tag='定向介绍'`,ref(d.id));
  check(entry&&entry.target,'申请已处理，或原文不再接受介绍。',409);
  // This transaction never puts the applicant into the general matching pool.
  c.run("UPDATE posts SET state='live',published=?,open=1 WHERE id=?",c.now(),entry.id);
  const result=introduce(c,{a:entry.id,b:entry.target,note:d.note,minutes:d.minutes});
  c.run('UPDATE posts SET open=0 WHERE id=?',entry.id);
  return result;
}
