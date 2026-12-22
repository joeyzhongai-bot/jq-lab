import { withBase } from '../utils/url';
export type Phase='open'|'full'|'paused'|'ongoing'|'ended'|'cancelled';
export type Seat='applied'|'confirmed'|'wait'|'declined';
export type Intent=''|'listen'|'panel'|'talk';
export const intentText:Record<Exclude<Intent,''>,string>={
  listen:'仅参与交流',
  panel:'愿意参加圆桌对谈',
  talk:'愿意做 15 分钟主题分享',
};
export type Meet={id:string;title:string;intro:string;starts:number;minutes:number;city:string;capacity:number;
  question?:string;topic?:string;revision:number;phase:Phase};
export type GroupKind='feishu'|'wecom'|'wechat';
export type Group={kind:GroupKind;expires:number;changed:number};
export type MeetView={mail:boolean;assist:boolean;member?:{name:string;role:string;hasCode:number;suspended:number};list:Meet[];current?:Meet;
  signup?:{id:string;revision:number;state:Seat;body:string;proof?:string;intent?:Intent;attended:number;takeaway?:string;ai:number;waiting:number;question:string;excerpt?:string|null;reply:string;prompt?:string;answer?:string;source:string};
  groups?:(Group & {content:string})[];interest?:{city:string};suggestion?:{id:string;title:string};
  canReturn?:boolean;venue?:string};
export const phaseText:Record<Phase,string>={open:'开放报名',full:'已满，可候补',paused:'暂停报名',ongoing:'正在进行',ended:'已结束',cancelled:'已取消'};
export const seatText:Record<Seat,string>={applied:'等待确认',confirmed:'席位已确认',wait:'候补中',declined:'本次未安排'};
export const groupText:Record<GroupKind,string>={feishu:'飞书群',wechat:'微信群',wecom:'企业微信客户群'};
export const viaText:Record<string,string>={site:'站内或直接访问',wechat:'微信',wecom:'企业微信',feishu:'飞书',qr:'现场扫码',agent:'Agent',referral:'朋友转发'};
export const meetUrl=(id?:string)=>withBase('/meet/'+(id?'?id='+encodeURIComponent(id):''));
export const meetTime=(m:Meet)=>new Date(m.starts).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
export const dated=(t:number)=>new Date(t+8*3600000).toISOString().slice(0,16);
export const publicLabel=(m:Meet)=>m.city+' · '+meetTime(m)+' · '+phaseText[m.phase];
export function saveFile(content:string,type:string,name:string) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=document.createElement('a');
  a.href=url;a.download=name;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),45000);
}
const stamp=(t:number)=>new Date(t).toISOString().replace(/[-:]/gu,'').replace(/\.\d+Z$/u,'Z');
const calendarText=(v:string)=>v.replace(/\\/gu,'\\\\').replace(/[,;]/gu,ch=>'\\'+ch).replace(/\r?\n/gu,'\\n');
function fold(line:string) {
  const enc=new TextEncoder();
  let width=0,text='';
  for(const ch of line) {
    const size=enc.encode(ch).length;
    if(width+size>73) {text+='\r\n ';width=1;}
    text+=ch;width+=size;
  }
  return text;
}
// Keep private room details out of calendars that may be visible to coworkers.
export function calendar(m:Meet) {
  const url=location.origin+meetUrl(m.id);
  const data=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Community//Monthly Meeting//ZH','BEGIN:VEVENT',
    'UID:'+m.id+'@'+location.hostname,'SEQUENCE:'+m.revision,'DTSTAMP:'+stamp(Date.now()),
    'DTSTART:'+stamp(m.starts),'DTEND:'+stamp(m.starts+m.minutes*60000),'CLASS:PRIVATE',
    'SUMMARY:'+calendarText(m.title),'LOCATION:'+calendarText(m.city),
    'DESCRIPTION:'+calendarText('用报名时的浏览器打开，查看具体地址。 '+url),'URL:'+url,
    'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n');
  saveFile(data,'text/calendar;charset=utf-8','meet-'+dated(m.starts).slice(0,10)+'.ics');
}

// A calendar may be shared. No room identifiers, names, plans or invitation text go into it.
type Reminder='trial'|'room'|'appointment';
export function returnCalendar(due:number,kind:Reminder='trial',minutes=10) {
  const appointment=kind==='appointment';
  if(!Number.isSafeInteger(due)||due<=Date.now())throw Error('请先确认时间仍在将来。');
  if(!Number.isInteger(minutes)||minutes<1||minutes>240)throw Error('请核对时长。');
  const summary={trial:'回顾这一周的尝试',room:'回看这次尝试',appointment:'一对一交流'}[kind];
  const url=location.origin+withBase('/me/'+(kind==='room'?'#check-in-'+due:''));
  const alarm=appointment&&due-Date.now()>10*60000?'-PT10M':'PT0S';
  const data=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Community//Check In//ZH','BEGIN:VEVENT',
    'UID:'+kind+'-'+due+'@'+location.hostname,'DTSTAMP:'+stamp(Date.now()),
    'DTSTART:'+stamp(due),'DTEND:'+stamp(due+minutes*60000),'CLASS:PRIVATE','TRANSP:'+(appointment?'OPAQUE':'TRANSPARENT'),
    'SUMMARY:'+summary,'DESCRIPTION:'+calendarText('回到常用浏览器查看。 '+url),'URL:'+url,
    'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:'+alarm,'DESCRIPTION:'+summary,'END:VALARM',
    'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n');
  saveFile(data,'text/calendar;charset=utf-8','check-in-'+dated(due).slice(0,10)+'.ics');
}
