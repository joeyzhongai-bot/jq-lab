import {randomUUID} from 'node:crypto';
import {Problem,ref,requireThat as check,digest} from './common.mjs';

// Every column is chosen here. Never serialize a member, a draft or an entire event to an external service.
function summary(c,id) {
  const e=c.one('SELECT month,city,title,state FROM meetings WHERE id=?',id);
  const old=c.one('SELECT * FROM meet_totals JOIN meet_depth USING(meeting) WHERE meeting=?',id);
  const m=old||c.one(`SELECT count(s.id) AS applied,count(s.id) FILTER(WHERE s.state='confirmed') AS confirmed,
    count(n.signup) FILTER(WHERE n.attended=1) AS attended,count(n.returned) AS returned,count(h.signup) AS invited,
    count(h.signup) FILTER(WHERE h.booked=1) AS booked,count(h.signup) FILTER(WHERE h.met=1) AS met
    FROM meet_signups s JOIN meet_notes n ON n.signup=s.id LEFT JOIN meet_invited h ON h.signup=s.id WHERE s.meeting=?`,id);
  const end=e.state==='cancelled'||!!old;
  const fields={
    '月份':e.month,'城市':e.city,'主题':e.title,'进度':e.state==='cancelled'?'已取消':old?'已归档':'更新中',
    '报名':m.applied,'确认席位':m.confirmed,'实际到场':m.attended,'带回结果':m.returned,
    '已邀深聊':m.invited,'已约时间':m.booked,'已深聊':m.met,
  };
  return {fields,end,fingerprint:digest(JSON.stringify(fields))};
}

// A single operator opts in per event. The website never provisions a table or discovers destinations.
export function totalsMirror(c,table) {
  let locked=false;
  const read=key=>c.one('SELECT * FROM meet_mirror WHERE meeting=?',key);
  function status(key) {
    const row=read(key);
    return {target:table?.label||'',changed:row?.changed||0,state:!row?'off':row.state==='off'?'off':
      row.target===table?.target?row.state:'changed'};
  }
  async function flush(key) {
    const row=read(key);
    if(!table||!row||row.target!==table.target||row.state!=='on')return;
    const {fields,end,fingerprint}=summary(c,key);
    if(fingerprint===row.fingerprint)return;
    const changed=Math.max(c.now(),row.changed+1);
    c.run("UPDATE meet_mirror SET state='working',changed=? WHERE meeting=?",changed,key);
    try {
      const record=await table.write(fields,row.record,row.nonce);
      if(!c.stopped)c.run(`UPDATE meet_mirror SET state=?,record=?,fingerprint=?,changed=?
        WHERE meeting=? AND state='working' AND changed=?`,end?'done':'on',record,fingerprint,Math.max(c.now(),changed+1),key,changed);
    } catch {
      if(!c.stopped)c.run("UPDATE meet_mirror SET state='error',changed=? WHERE meeting=? AND state='working' AND changed=?",
        Math.max(c.now(),changed+1),key,changed);
      throw new Problem('多维表格回执异常，已暂停同步。请先在飞书核对表格与权限。',502);
    }
  }
  async function configure(d) {
    const key=ref(d.id);
    const e=c.one('SELECT state,revision FROM meetings WHERE id=?',key);
    check(e && e.revision===d.revision,'活动有更新，请刷新。',409);
    const row=read(key);
    check(d.confirm===true && typeof d.enabled==='boolean','请先确认同步范围。',403);
    check(!locked && row?.state!=='working' && (row?.changed||0)===d.changed,'状态有变化，请刷新后重试。',409);
    const stamp=Math.max(c.now(),(row?.changed||0)+1);
    if(!d.enabled) {
      c.run("UPDATE meet_mirror SET state='off',changed=? WHERE meeting=?",stamp,key);
      return {state:'off'};
    }
    check(table && d.target===table.label,'请先核对多维表格的接入配置。',409);
    check(!row || row.target===table.target || row.state==='off','目标发生变化。请先停止旧的同步。',409);
    const same=row?.target===table.target;
    c.run(`INSERT INTO meet_mirror(meeting,target,record,nonce,state,changed) VALUES(?,?,?,?,'on',?)
      ON CONFLICT(meeting) DO UPDATE SET target=excluded.target,record=excluded.record,nonce=excluded.nonce,
      state='on',fingerprint='',changed=excluded.changed`,key,table.target,same?row.record:'',same?row.nonce:randomUUID(),stamp);
    locked=true;
    try {await flush(key);return status(key);}
    finally {locked=false;}
  }
  async function update() {
    if(!table||locked||c.stopped)return;
    locked=true;
    try {
      const rows=c.all("SELECT meeting FROM meet_mirror WHERE state='on' AND target=? ORDER BY changed",table.target);
      for (const row of rows) {
        if(c.stopped)break;
        await flush(row.meeting).catch(()=>{});
      }
    } finally {locked=false;}
  }
  return {status,configure,update};
}
