import { brandName } from '../../src/utils/brand.mjs';
import { randomInt } from 'node:crypto';
import { createTransport } from 'nodemailer';
import { DAY, MINUTE, digest, key, same, words, requireThat as check, Problem } from './common.mjs';

export function notifications(c,env,transport) {
  const {one,run,now}=c;
  const enabled = !!(env.PUBLIC_SITE_URL && transport) || !!(env.PUBLIC_SITE_URL && env.SMTP_HOST && env.SMTP_FROM);
  const codes=new Map(), sent=new Map(), sending=new Set();
  const port=Number(env.SMTP_PORT || 465);
  const mail=enabled?(transport || createTransport({host:env.SMTP_HOST,port,secure:port===465,requireTLS:true,
    connectionTimeout:8000, socketTimeout:10000, greetingTimeout:8000,
    disableFileAccess:true,disableUrlAccess:true,
    auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASS}:undefined})):null;
  async function send(to,subject,text) {
    await mail.sendMail({from:env.SMTP_FROM,to,subject:brandName+' · '+subject,text});
  }
  async function request(d,uid) {
    check(enabled,'站点还未开通邮件提醒。',409);
    const email=words(d.email,5,254,'邮箱');
    check(/^[a-zA-Z\d._%+-]+@[a-zA-Z\d.-]+\.[a-zA-Z]{2,}$/u.test(email),'请填入可用的邮箱。');
    check(d.consent===true,'请确认只接收站内新消息提醒。',403);
    const target=digest(email.toLowerCase());
    for (const [k,v] of codes) if (v.expires<=now()) codes.delete(k);
    for (const [k,v] of sent) if (v<=now()) sent.delete(k);
    check(!sent.has(target) && !sent.has(uid),'验证码已经发出，请一分钟后再试。',429);
    const code=String(randomInt(100000,1000000));
    const record={expires:now()+10*MINUTE,attempts:0,hash:digest(code),email};
    sent.set(target,now()+MINUTE);sent.set(uid,now()+MINUTE);
    codes.set(uid,record);
    try {
      await send(email,'确认接收提醒','确认码为 '+code+'，十分钟内有效。仅在本人的'+brandName+' 页面输入。若不是你本人操作，请忽略。');
    } catch {
      if (codes.get(uid)===record) codes.delete(uid);
      throw new Problem('发送失败。站内消息不受影响，请稍后再试。',503);
    }
    return {done:true};
  }
  function verify(d,uid) {
    const record=codes.get(uid);
    check(record && record.expires>now() && ++record.attempts<=5 && same(record.hash,digest(words(d.code,6,6,'确认码'))),'确认码有误或已过期。');
    run('DELETE FROM mail_optouts WHERE owner=?',uid);
    run('UPDATE members SET email=? WHERE id=?',record.email,uid);
    codes.delete(uid);
    return {done:true};
  }
  function clear(uid) {
    codes.delete(uid);
    run('DELETE FROM mail_optouts WHERE owner=?',uid);
    run('UPDATE members SET email=NULL WHERE id=?',uid);
    return {done:true};
  }
  function unsubscribe(d) {
    check(d.confirm===true,'请确认关闭邮件提醒。',403);
    const token=words(d.token,43,43,'退订码');
    const entry=one('SELECT owner FROM mail_optouts WHERE hash=? AND expires>?',digest(token),now());
    check(entry,'链接已失效或已退订。请使用最新一封提醒邮件中的链接。',410);
    return clear(entry.owner);
  }
  function notify(uid,text,topic,meeting) {
    const {lastInsertRowid}=run('INSERT INTO events(id,owner,text,created) SELECT latest+1,?,?,? FROM event_cursor WHERE slot=1',uid,text,now());
    if (meeting) run('INSERT INTO event_meetings(event,meeting) VALUES(?,?)',lastInsertRowid,meeting);
    if (topic) run('INSERT INTO event_topics(event,topic) VALUES(?,?)',lastInsertRowid,topic);
    return lastInsertRowid;
  }
  // Only a neutral notice is sent. Email jobs are picked up after the write commits.
  async function flush() {
    if (!enabled) return;
    const items=c.all(`SELECT m.id,m.email FROM members m WHERE m.email IS NOT NULL AND m.suspended=0
        AND m.lastMail<? AND EXISTS(SELECT 1 FROM events e WHERE e.owner=m.id AND e.id>m.seen AND e.expired=0 AND e.created>m.lastMail)
        ORDER BY lastMail LIMIT 12`,now()-60*MINUTE);
    for (const {id,email} of items) {
      if (sending.has(id) || !one('SELECT 1 FROM members WHERE id=? AND email=? AND suspended=0',id,email)) continue;
      sending.add(id);
      const time=now();
      const token=key(),hash=digest(token);
      try {
        // A fragment stays out of request logs. Only an explicit POST consumes it.
        run('INSERT INTO mail_optouts VALUES(?,?,?)',hash,id,time+180*DAY);
        const home=env.PUBLIC_SITE_URL+'/me/';
        await send(email,'有新消息','请回到常用浏览器查看。\n'+home+'\n\n关闭邮件提醒，无需登录。链接 180 天内有效。\n'+home+'#unsubscribe='+token);
        if (!c.stopped) run('UPDATE members SET lastMail=? WHERE id=? AND email=?',time,id,email);
      } catch {
        if (!c.stopped) run('DELETE FROM mail_optouts WHERE hash=?',hash);
        console.error('站内提醒未能发出，请检查 SMTP 设置。');
      }
      finally { sending.delete(id); }
      if (c.stopped) return;
    }
  }
  return {enabled,request,verify,clear,unsubscribe,notify,flush,close:()=>mail?.close?.()};
}
