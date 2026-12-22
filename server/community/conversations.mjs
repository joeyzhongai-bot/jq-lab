import {excerpt} from './screening.mjs';
import {DAY,MINUTE,id,ref,pick,sharedText,words,requireThat as check} from './common.mjs';

export function privateTalks(c,owner,booking) {
  const rows=c.all(`SELECT r.id,r.meeting,e.title,r.invitation,r.state,r.availability,r.appointment,r.created,r.revision
    FROM conversations r JOIN meetings e ON r.meeting=e.id
    WHERE r.owner=? AND r.state NOT IN ('declined','expired','closed') ORDER BY r.created DESC`,owner);
  return rows.map(r=>({...r,bookingAvailable:!!booking,booking:r.state==='accepted'?booking:null}));
}
export function hostTalks(c) {
  return c.all(`SELECT r.*,m.name,m.role,e.title FROM conversations r JOIN members m ON m.id=r.owner JOIN meetings e ON e.id=r.meeting
    WHERE m.suspended=0 ORDER BY r.changed DESC`);
}

export function respond(c,uid,d) {
  const action=pick(d.action,['accept','decline','close','erase']);
  const r=c.one('SELECT * FROM conversations WHERE id=? AND owner=?',ref(d.id),uid);
  check(r,'没有找到这份邀请。',404);
  check(r.revision===d.revision,'邀请状态有变，请刷新。',409);
  if (action==='erase') {
    c.run('DELETE FROM conversations WHERE id=?',r.id);
    return {done:true};
  }
  if (action==='close') {
    check(['accepted','scheduled','met'].includes(r.state),'这次交流已结束。',409);
    c.run("UPDATE conversations SET state='closed',appointment='',availability='',revision=revision+1,changed=? WHERE id=?",c.now(),r.id);
    return {done:true};
  }
  check(r.state==='invited' && r.created+14*DAY>c.now(),'邀请已结束。',409);
  const accept=action==='accept';
  const availability=accept?words(d.availability,0,260,'方便的时间'):'';
  check(!accept || (d.consent===true && (availability.length>=2 || !!c.booking)),'请确认愿意和主持人聊聊，并写下方便的时间。');
  c.run('UPDATE conversations SET state=?,availability=?,revision=revision+1,changed=? WHERE id=?',
    accept?'accepted':'declined',availability,c.now(),r.id);
  return {done:true};
}

export function reviewGuest(c,d) {
  const row=c.one(`SELECT s.owner,s.meeting,e.starts,e.minutes,x.revision,x.flag,x.memo FROM meet_signups s
    JOIN meet_notes n ON n.signup=s.id JOIN meetings e ON s.meeting=e.id JOIN meet_screen x ON x.signup=s.id
    JOIN members m ON m.id=s.owner WHERE s.id=? AND n.attended=1 AND m.suspended=0 AND s.state='confirmed' AND e.state!='cancelled'`,ref(d.signup));
  check(row,'请先登记实际到场。',409);
  check(row.revision===d.version,'回访或现场记录刚刚更新，请刷新。',409);
  if (d.action==='defer' || d.action==='reopen') {
    check(row.starts+row.minutes*MINUTE<=c.now(),'请在活动结束后处理。',409);
    check(!c.one('SELECT 1 FROM meet_invited WHERE signup=?',d.signup),'本期已发过邀请。',409);
    if (d.action==='defer') c.run('INSERT OR IGNORE INTO meet_defer VALUES(?)',d.signup);
    else c.run('DELETE FROM meet_defer WHERE signup=?',d.signup);
    c.run('UPDATE meet_screen SET revision=revision+1 WHERE signup=?',d.signup);
    return {done:true};
  }
  if (d.action==='observe') {
    const memo=words(d.memo,0,500,'现场观察');
    check(!d.flag || memo.length>=4,'请写一句值得继续聊的具体理由。');
    if(d.flag)c.run('DELETE FROM meet_defer WHERE signup=?',d.signup);
    c.run('UPDATE meet_screen SET memo=?,flag=?,revision=revision+1 WHERE signup=?',memo,Number(d.flag===true),d.signup);
    return {done:true};
  }
  check(d.action==='invite' && d.confirm===true && row.flag && row.memo,'先核对现场观察，再亲自确认邀请。',409);
  check(row.starts+row.minutes*MINUTE<=c.now(),'活动结束后再发出邀请。',409);
  check(!c.one('SELECT 1 FROM meet_defer WHERE signup=?',d.signup),'已暂放这份记录，请先恢复。',409);
  check(!c.one(`SELECT 1 FROM conversations WHERE owner=? AND (meeting=? OR state IN ('invited','accepted','scheduled') OR created>?)`,
    row.owner,row.meeting,c.now()-30*DAY),'对方已有邀请或最近一个月刚收到邀请。',409);
  check(c.run('INSERT OR IGNORE INTO meet_invited(signup) VALUES(?)',d.signup).changes,'本期已经发过邀请，不再重复打扰。',409);
  const rid=id();
  c.run(`INSERT INTO conversations(id,meeting,owner,invitation,state,created,changed) VALUES(?,?,?,?,'invited',?,?)`,
    rid,row.meeting,row.owner,sharedText(d.invitation,6,400,'邀请'),c.now(),c.now());
  c.notify(row.owner,'主持人想约你单独聊聊，请在两周内决定。');
  return {id:rid};
}
export function followTalk(c,d) {
  const r=c.one('SELECT * FROM conversations WHERE id=?',ref(d.id));
  check(r && r.revision===d.revision,'对方已更新状态，请刷新后再试。',409);
  const action=pick(d.action,['schedule','met','close']);
  if(action!=='close')c.run('UPDATE meet_invited SET booked=1,met=max(met,?) WHERE signup IN (SELECT id FROM meet_signups WHERE meeting=? AND owner=?)',Number(action==='met'),r.meeting,r.owner);
  if(action==='schedule') {
    check(['accepted','scheduled'].includes(r.state),'对方同意后才能安排时间。',409);
    const value=words(d.appointment,4,400,'约见安排');
    c.run("UPDATE conversations SET state='scheduled',appointment=?,changed=?,revision=revision+1 WHERE id=?",value,c.now(),r.id);
    c.notify(r.owner,'主持人更新了单独交流的时间和方式，请在“我的”查看。');
  } else if(action==='met') {
    check(['accepted','scheduled','met'].includes(r.state),'请先等对方确认。',409);
    c.run("UPDATE conversations SET state='met',next=?,changed=?,revision=revision+1 WHERE id=?",
      words(d.next,3,600,'会后下一步'),c.now(),r.id);
  } else {
    check(['invited','accepted','scheduled','met'].includes(r.state),'邀请已结束。',409);
    c.run("UPDATE conversations SET state='closed',availability='',appointment='',changed=?,revision=revision+1 WHERE id=?",c.now(),r.id);
    c.notify(r.owner,'这次单独交流已经结束。');
  }
  return {done:true};
}

// Persist the stage, never a second copy of the raw application. Pick work up after a restart.
export function screeners(c,model) {
  let running=false;
  const enabled=()=>!!model?.enabled?.() && !!model.organize;
  function load(sid) {
    return c.one(`SELECT s.body,e.title,x.reply,n.takeaway FROM meet_screen x
      JOIN meet_signups s ON s.id=x.signup JOIN meet_notes n ON s.id=n.signup JOIN meetings e ON e.id=s.meeting
      WHERE x.signup=? AND x.consent=1 AND s.state!='declined' AND e.state!='cancelled'`,sid);
  }
  const read=(row,stage)=>row?.[stage==='result'?'takeaway':stage==='reply'?'reply':'body'];
  async function drain() {
    if(c.stopped||running||!enabled())return;
    running=true;
    try {
      while(!c.stopped) {
        const task=c.one("SELECT signup,stage,queued FROM meet_clips WHERE state='waiting' ORDER BY queued,rowid LIMIT 1");
        if(!task)break;
        const {signup:sid,stage,queued}=task;
        const row=load(sid);
        const ai=await excerpt(model,stage,row?.title,read(row,stage)).catch(()=>null);
        if(c.stopped)break;
        c.transaction(()=>{
          const fresh=load(sid);
          if(!fresh || !ai || row?.title!==fresh.title || read(row,stage)!==read(fresh,stage)) {
            c.run("UPDATE meet_clips SET state='manual' WHERE signup=? AND stage=? AND queued=?",sid,stage,queued);
            return;
          }
          const {quote,question,facet}=ai;
          if(!c.run("UPDATE meet_clips SET state='ready',quote=?,question=?,facet=? WHERE signup=? AND stage=? AND queued=?",
            quote,question,facet,sid,stage,queued).changes)return;
          if(stage==='apply') c.run("UPDATE meet_screen SET quote=?,question=?,source='model' WHERE signup=? AND reply=''",quote,question,sid);
          else c.run("UPDATE meet_screen SET quote=?,follow=?,source='model' WHERE signup=?",quote,question,sid);
        });
      }
    } catch {if(!c.stopped)console.error('报名材料暂未完成整理。请以原文为准。');}
    finally {running=false;}
  }
  queueMicrotask(drain);
  return (sid,stage='apply')=>{
    if(!sid||!enabled()||!load(sid))return false;
    c.run(`INSERT INTO meet_clips (signup,stage,queued) VALUES(?,?,?)
      ON CONFLICT(signup,stage) DO UPDATE SET state='waiting',queued=max(excluded.queued,meet_clips.queued+1),facet='',quote='',question=''`,
      sid,stage,c.now());
    queueMicrotask(drain);
    return true;
  };
}
