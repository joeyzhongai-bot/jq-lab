import { meetingUpdates, originTag, upcoming, showMeet, myMeetings, participate } from './meetings.mjs';
import { bookingPage } from '../api.mjs';
import { privateTalks,hostTalks,followTalk,respond,reviewGuest,screeners } from './conversations.mjs';
import { outreach,setGroup } from './outreach.mjs';
import { people,saveNotes,findPeople,prepare } from './operations.mjs';
import { requestIntro } from './introductions.mjs';
import { dispatchDiscoveries, explorer, myDiscoveries, reviewDiscovery, scout, scoutOutcomes, suggestedPairs } from './discovery.mjs';
import { myTrials, trial, trialReminders } from './trials.mjs';
import { briefing,crossOriginReader,discoveryReading } from './reading.mjs';
import { publicIndex } from '../documents.mjs';
import { openDatabase } from './database.mjs';
import { identities } from './identity.mjs';
import { notifications } from './notifications.mjs';
import { MINUTE, Problem, readJson, ref, requireThat as check } from './common.mjs';
import { board, myPosts, ownPost, post, removeMember, removePost, suggestions, toggle, watch } from './posts.mjs';
import { again, decide, myRooms, readRoom, reminders, sendMessage } from './rooms.mjs';
import { administer, dashboard, editable, report } from './admin.mjs';
import { answerExchange, cancelExchange, myExchanges, startExchange } from './exchanges.mjs';
import { decideDraft, myDrafts } from './drafts.mjs';
import { agentCard, grant, rpc, ungrant } from './a2a.mjs';
import { cleanMedia, play, stories, uploadFilm } from './stories.mjs';
import { inbox } from '../storage.mjs';

export function createCommunity(env,opts={}) {
  const c=openDatabase(env,opts.now || Date.now);
  c.reading=opts.reading || [];
  const auth=identities(c,env,opts.preview);
  const mail=notifications(c,opts.preview||opts.demo?{}:env,opts.transport);
  c.notify=mail.notify;
  c.explore=explorer(c,opts.model);
  c.booking=bookingPage(env.LAB_BOOKING_URL || env.JOEY_BOOKING_URL);
  const screen=screeners(c,opts.model);
  const reach=outreach(c,env,opts);
  const box=inbox(env);
  const {one,all,run,now}=c;
  const limits=new Map();
  function rate(key,limit,seconds=60) {
    const old=limits.get(key);
    const item=old && old.until>now() ? old : {n:0,until:now()+seconds*1000};
    limits.set(key,item);
    if (++item.n>limit) {
      const secondsLeft=Math.max(1,Math.ceil((item.until-now())/1000));
      throw Object.assign(new Problem('操作频繁，请 '+secondsLeft+' 秒后再试。',429),{retryAfter:secondsLeft});
    }
  }
  const pulse=()=>{
    try {
      for (const [k,item] of limits) if (item.until<=now()) limits.delete(k);
      c.transaction(()=>{reminders(c);meetingUpdates(c);trialReminders(c);dispatchDiscoveries(c);});
      reach.totals.update().catch(()=>console.error('检查多维表格状态失败。'));
      mail.flush().catch(()=>console.error('检查站内提醒失败。'));
    } catch { console.error('社区状态更新失败，请检查私有存储。'); }
  };
  const cleanup=()=>{
    try { c.prune(); cleanMedia(c); }
    catch { console.error('过期数据未能清理，请检查私有存储。'); }
  };
  const timers=[setInterval(pulse,MINUTE),setInterval(cleanup,60*MINUTE)];
  timers.forEach(t=>t.unref());
  const unread=uid=>uid?one(`SELECT count(*) AS count FROM events WHERE owner=? AND expired=0 AND id>(SELECT seen FROM members WHERE id=?)`,uid,uid).count:0;
  function status(session) {
    const uid=session?.owner;
    return {member:!!uid,unread:unread(uid),mail:mail.enabled,demo:!!opts.demo,
      expires:session?.expires,expiring:session?.expiring};
  }
  function eventPage(uid,before=Number.MAX_SAFE_INTEGER) {
    const events=all(`SELECT e.id,e.created,e.text,e.expired,t.topic,l.meeting FROM events e LEFT JOIN event_topics t ON t.event=e.id
      LEFT JOIN event_meetings l ON l.event=e.id
      WHERE e.owner=? AND e.id<? ORDER BY e.id DESC LIMIT 31`,uid,before);
    return {events:events.slice(0,30),moreEvents:events.length>30};
  }
  function self(session) {
    const uid=session?.owner;
    if (!uid) return status();
    const account=one(`SELECT name,role,created,email,recovery IS NOT NULL AS hasCode,suspended,seen,
      EXISTS(SELECT 1 FROM member_fast_reply f WHERE f.owner=members.id) AS fast FROM members WHERE id=?`,uid);
    const watching=all(`SELECT p.id,p.title FROM watches w JOIN posts p ON p.id=w.topic
      WHERE w.owner=? AND p.scope='public' AND p.state='live' ORDER BY p.published DESC`,uid);
    const posts=myPosts(c,uid);
    return {...status(session),account,...eventPage(uid),watching,posts,discoveries:myDiscoveries(c,uid),trials:myTrials(c,uid),...myMeetings(c,uid),conversations:privateTalks(c,uid,c.booking),rooms:myRooms(c,uid),tasks:myExchanges(c,uid),drafts:myDrafts(c,uid)};
  }
  function get(route,params,req) {
    if (route==='briefing') return briefing(c,params,c.reading);
    if (route==='board') {
      const q=params.get('q');
      return {...board(c,q),meet:upcoming(c,q)[0]};
    }
    if (route==='meet') return {...showMeet(c,auth.owner(req),params.get('id')),mail:mail.enabled,assist:!!opts.model?.enabled()};
    if (route==='stories') return stories(c,params.get('id'));
    if (route==='admin') return {local:!!auth.local(req),allowed:auth.isAdmin(req),configured:auth.configured()};
    if (route.startsWith('admin/')) {
      check(auth.isAdmin(req),'请先登录管理台。',401);
      if (route==='admin/edit') return editable(c,params.get('kind'),params.get('id'));
      if (route==='admin/desk') {
        const data=dashboard(c);
        for (const m of data.monthly.dates)m.mirror=reach.totals.status(m.id);
        for (const m of data.monthly.history)m.mirror=reach.totals.status(m.meeting);
        return {...data,serverTime:c.now(),proposals:suggestedPairs(c),discoveries:scoutOutcomes(c),
          people:people(c),conversations:hostTalks(c),channels:reach.status()};
      }
      if (route==='admin/letters') return {entries:box.entries()};
      return check(false,'页面不存在。',404);
    }
    const session=auth.current(req);
    const uid=session?.owner;
    if (route==='status') return status(session);
    // The public reader only needs the next step, never a copy of a member's private workspace.
    if (route==='connection') {
      const level=uid?one(`SELECT max(CASE WHEN state='pending' THEN 1 WHEN open=1 THEN 3 ELSE 2 END) AS level
        FROM posts WHERE owner=? AND scope='public' AND state IN ('live','pending')`,uid).level:0;
      return {state:['start','pending','published','ready'][level||0]};
    }
    if (route==='me') return self(session);
    if (route==='discovery') {
      if(params.get('preview')==='1')return discoveryReading(c,uid,params);
      if(!uid)return {member:false,demo:!!opts.demo,own:[]};
      return {member:true,demo:!!opts.demo,...one('SELECT name,role FROM members WHERE id=?',uid),
        own:all("SELECT id FROM posts WHERE owner=? AND state='live' AND scope='public'",uid).map(p=>'p-'+p.id)};
    }
    check(uid,'请先回到原设备，或用找回码登录。',401);
    if (route==='events') {
      const before=Number(params.get('before'));
      check(Number.isSafeInteger(before)&&before>0,'消息位置有误，请刷新后再试。');
      return eventPage(uid,before);
    }
    if (route==='room') return readRoom(c,{id:params.get('id')},uid);
    if (route==='find') return {results:suggestions(c,ownPost(c,params.get('post'),uid,true),params.get('q')||'',params.get('target'))};
    return check(false,'页面不存在。',404);
  }

  function memberAction(route,d,req,res) {
    const uid=auth.owner(req);
    if (route==='email/unsubscribe') return mail.unsubscribe(d);
    if (route==='recover') {
      check(!uid,'请先在「我的」中退出当前身份。',409);
      return auth.recover(res,d);
    }
    if (route==='logout') return auth.logout(req,res,'user');
    if(route==='intro'&&!uid) {
      const first=auth.create(res,d);
      run("INSERT INTO member_source VALUES(?,?,'intro')",first,originTag(d.via));
      return {...requestIntro(c,first,d),first:true};
    }
    if (route==='post' && !uid) {
      const first=auth.create(res,d);
      run('INSERT INTO member_source VALUES(?,?,?)',first,originTag(d.via),d.private===true?'private':d.discover===true?'discover':d.parent?'reply':'question');
      return {...post(c,d,first),first:true};
    }
    if (!uid && (route==='trial'&&d.action==='start' || route==='watch'&&d.follow===true&&d.name&&d.role)) {
      check(d.consent===true,'请先确认保存和提醒。',403);
      const first=auth.create(res,d);
      run('INSERT INTO member_source VALUES(?,?,?)',first,originTag(d.via),route);
      const result=route==='trial'?trial(c,first,d):watch(c,d,first);
      return {...result,first:true};
    }
    if (route==='meet' && !uid && ['apply','follow'].includes(d.action)) {
      const first=auth.create(res,d);
      run('INSERT INTO member_source VALUES(?,?,?)',first,originTag(d.via),d.action);
      return {...participate(c,first,d),first:true};
    }
    if (route==='report' && d.kind==='post') return report(c,d,uid||null);
    check(uid,'请先用原浏览器打开，或使用找回码。',401);
    if (route==='seen') {
      const latest=one('SELECT id FROM events WHERE owner=? AND id=?',uid,Number.isSafeInteger(d.id)?d.id:-1);
      if (latest) {
        // Acknowledge only the displayed snapshot. Newer arrivals stay unread.
        const first=d.oldest??one('SELECT min(id) AS id FROM (SELECT id FROM events WHERE owner=? AND id<=? ORDER BY id DESC LIMIT 30)',uid,latest.id).id;
        check(Number.isSafeInteger(first)&&first>0&&first<=latest.id,'消息位置有误，请刷新后再试。');
        check(!one(`SELECT 1 FROM events WHERE owner=? AND expired=0 AND id<? AND id>(SELECT seen FROM members WHERE id=?)`,uid,first,uid),
          '还有未显示的新消息，请先加载。',409);
        run('UPDATE members SET seen=max(seen,?) WHERE id=?',latest.id,uid);
      }
      return {done:true};
    }
    if (route==='erase') {
      check(d.confirm===true,'请确认是否注销。');
      removeMember(c,uid);
      return auth.logout(req,res,'user');
    }
    if (route==='withdraw') {
      const p=ownPost(c,d.id,uid);
      removePost(c,p.id);
      return {done:true};
    }
    if (route==='meet' && ['withdraw','unfollow'].includes(d.action)) return participate(c,uid,d);
    if (route==='email/off') return mail.clear(uid);
    if (route==='scout' && ['pause','dismiss'].includes(d.action)) return scout(c,uid,d);
    if (route==='trial'&&d.action==='cancel') return trial(c,uid,d);
    if (route==='watch'&&d.follow===false) return watch(c,d,uid);
    check(one('SELECT 1 FROM members WHERE id=? AND suspended=0',uid),'当前参与权限已暂停。',403);
    switch (route) {
      case 'renew': return auth.renew(req,res);
      case 'conversation': return respond(c,uid,d);
      case 'meet': return participate(c,uid,d);
      case 'post': return post(c,d,uid);
      case 'code': return auth.issue(uid,req,d);
      case 'email/verify': return mail.verify(d,uid);
      case 'intro': return requestIntro(c,uid,d);
      case 'trial': return trial(c,uid,d);
      case 'watch': return watch(c,d,uid);
      case 'scout': return scout(c,uid,d);
      case 'open': return toggle(c,d,uid);
      case 'grant': return grant(c,d,uid);
      case 'revoke': return ungrant(c,d,uid);
      case 'agent-draft': return decideDraft(c,d,uid);
      case 'request': {
        ownPost(c,d.post,uid,true);
        const t=startExchange(c,d.post,ref(d.target),d.question,'intro');
        return {id:t.id};
      }
      case 'answer':
      case 'cancel': {
        ownPost(c,d.post,uid,true);
        const t=route==='answer' ? answerExchange(c,d.id,d.post,d.answer) : cancelExchange(c,d.id,d.post);
        return {id:t.id};
      }
      case 'again': return again(c,d,uid);
      case 'decide': return decide(c,d,uid);
      case 'message': return sendMessage(c,d,uid);
      case 'report': return report(c,d,uid);
      default: return check(false,'没有这项操作。',404);
    }
  }

  async function dispatch(req,res,url) {
    const path=url.pathname;
    const actual=env.PUBLIC_SITE_URL || 'http://'+req.headers.host;
    const ip=env.JOEY_TRUST_PROXY==='1' && req.headers['x-real-ip'] || req.socket.remoteAddress;
    const read=req.method==='GET'||req.method==='HEAD';
    if (read && path==='/.well-known/agent-card.json') return agentCard(actual);
    if (read && path.startsWith('/api/lab/media/')) return play(c,req,res,path.slice('/api/lab/media/'.length));
    const isRpc=path==='/api/a2a';
    const route=path.slice('/api/lab/'.length);
    if(crossOriginReader(req,env)) {
      res.setHeader('Access-Control-Allow-Origin','*');
    } else {
      if (req.headers.origin) check(req.headers.origin===actual,'请从本站提交。',403);
      const site=req.headers['sec-fetch-site'];
      if (!isRpc) check(!site || ['same-origin','none'].includes(site),'请从本站打开。',403);
    }
    // Browsing and inbox refreshes share only the overall limit with submissions.
    rate('general:'+ip,480);
    if (!read) rate('write:'+ip,240);
    if (!isRpc) check(!req.headers.authorization,'Agent 无权执行此操作。',403);
    if (read && !isRpc) return get(route,url.searchParams,req);
    check(req.method==='POST','请求方法不支持。',405);
    if (!isRpc) {
      check(req.headers['x-jq-action']==='1','请从本站提交。',403);
      if (['admin/login','recover','email/verify','email/unsubscribe'].includes(route)) rate(route+ip,8,300);
      if (['post','meet','report','trial','watch','intro','scout','email/request'].includes(route)) rate(route+ip,route==='email/request'?5:12);
      if (route.startsWith('admin/') && route!=='admin/login') check(auth.isAdmin(req),'管理登录已过期。',401);
      if (route==='admin/upload') return uploadFilm(c,req);
    }
    let d;
    try { d=await readJson(req,route==='admin/group'?1500000:['admin/publish','admin/edit'].includes(route)?100000:65536); }
    catch (e) {
      if (!isRpc || e.status!==400) throw e;
      return {jsonrpc:'2.0',id:null,error:{code:-32700,message:'无效的 JSON 对象。'}};
    }
    if (isRpc) return rpc(c,req,res,d);
    if (route==='admin/login') return auth.login(req,res,d);
    if (route.startsWith('admin/')) {
      check(auth.isAdmin(req),'管理登录已过期。',401);
      if (route==='admin/logout')  return auth.logout(req,res,'admin');
      if (route==='admin/remove-letter') return box.remove(d.id);
      if (route==='admin/discovery') return c.transaction(()=>reviewDiscovery(c,d));
      if (route==='admin/guest') return c.transaction(()=>reviewGuest(c,d));
      if (route==='admin/conversation') return c.transaction(()=>followTalk(c,d));
      if (route==='admin/group') return c.transaction(()=>setGroup(c,d));
      if (route==='admin/brief') return c.transaction(()=>saveNotes(c,d));
      if (route==='admin/mirror') return reach.totals.configure(d);
      if (route==='admin/lark') return reach.create(d);
      if (route==='admin/preview') return reach.preview(d);
      if (route==='admin/deliver') return reach.send(d);
      if (route==='admin/find') return findPeople(c,d,opts.model);
      if (route==='admin/prepare') return prepare(c,d,opts.model);
      return c.transaction(()=>administer(c,route,d));
    }
    if (route==='email/request') {
      const uid=auth.owner(req);
      check(uid && one('SELECT 1 FROM members WHERE id=? AND suspended=0',uid),'请先参与一次讨论。',403);
      rate('mail-all',60,3600);
      return mail.request(d,uid);
    }
    return c.transaction(()=>{
      const value=memberAction(route,d,req,res);
      if(route==='meet' && ['apply','reply','result'].includes(d.action))screen(value.id||d.signup,d.action);
      return value;
    });
  }
  async function handle(req,res,next) {
    if (!req.url.startsWith('/api/lab/') && !req.url.startsWith('/api/a2a') &&
        !req.url.startsWith('/.well-known/agent-card.json')) return next();
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    try {
      const url=new URL(req.url,'http://local.invalid');
      const result=await dispatch(req,res,url);
      if (!res.headersSent) res.end(JSON.stringify(result));
    } catch (error) {
      if (res.headersSent) return res.destroy();
      res.removeHeader('Set-Cookie');
      res.statusCode=error instanceof Problem?error.status:500;
      if (res.statusCode===429&&error.retryAfter) res.setHeader('Retry-After',String(error.retryAfter));
      if (res.statusCode===500) console.error('社区请求失败。错误类型',error.code||error.name);
      res.end(JSON.stringify({error:error instanceof Problem?error.message:'暂时无法处理。请稍后再试。'}));
    }
  }
  function close() {
    c.stopped=true;
    timers.forEach(clearInterval); mail.close(); c.close();
  }
  return {handle,close,publicIndex:publicIndex(c),maintenance(){cleanup();pulse();}};
}
