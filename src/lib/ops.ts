import type {Conversation,Item} from './lab';
import type {Seat,Meet,Group,Intent} from './meeting';

export type Refresh=()=>Promise<void>;
export type Person={
  id:string;name:string;role:string;created:number;via?:string;channel?:string;following:number;city?:string;
  applied:number;fast:number;pending:number;suspended:number;introductions:number;
  posts:{id:string;topic:string;parent?:string;tag:string;body:string;open:number;published:number;themes:string[]}[];
  meetings:{id:string;title:string;city:string;state:Seat;via:string;starts:number;attended:number;returned?:number}[];
};
export type Signup={
  id:string;owner:string;revision:number;state:Seat;created:number;body:string;proof:string;intent?:Intent;name:string;role:string;
  via:string;attended:number;takeaway:string;returned?:number;ai:number;source:string;quote:string;
  clips:{stage:'apply'|'reply'|'result';state:string;facet:string;quote:string;question:string}[];
  question:string;reply:string;prompt?:string;answer?:string;memo:string;flag:number;invited:number;deferred:number;follow:string;reviewVersion:number;
};
export type Channel='site'|'feishu'|'wecom'|'lark'|'customer';
export const channels:Record<Channel,string>={site:'站内消息',feishu:'飞书群机器人',wecom:'企业微信群机器人',lark:'当期飞书筹备群',customer:'企微客户群任务'};
export const receipts:Record<string,string>={working:'等待回执',delivered:'已写入站内',accepted:'平台已接收',approval:'待企业微信成员确认',failed:'平台未接受',unknown:'待核对，请勿重发'};
export type Draft={title:string;evidence:string;counter:string;plan:string;changed?:number};
export type Mirror={state:string;changed:number;target:string};
export type Meeting=Meet & {sources:{via:string;applied:number;attended:number;invited:number;met:number}[];mirror:Mirror;invited:number;booked:number;met:number;state:string;venue:string;confirmed:number;signups:Signup[];canMark:boolean;groups:Group[];
  lark?:{name:string};draft?:Draft;actions:{channel:Channel;summary:string;amount:number;state:string;created:number}[]};
export type HostTalk=Conversation & {owner:string;name:string;role:string;next:string;changed:number};
export type OpsData={people:Person[];conversations:HostTalk[];active:Item[];
  monthly:{cities:{city:string;total:number}[];dates:Meeting[];
    history:{meeting:string;revision:number;mirror:Mirror;title:string;month:string;city:string;question?:string;applied:number;confirmed:number;attended:number;returned:number;invited:number;booked:number;met:number;draftChanged?:number;idea?:string;evidence?:string;counter?:string;plan?:string}[]};
  channels:{available:Record<Channel,boolean>;labels:Record<Channel,string>;ai:boolean}};
export type Ready={data:OpsData;event:Meeting;refresh:Refresh};
export const before=(e:Meeting)=>['open','full','paused'].includes(e.phase);
export const sourceTag=(source:string)=>source==='model'?'本地 AI 草稿':'按原文和模板整理';
export const eventKey=(e:Meeting)=>({id:e.id,revision:e.revision});
export const tabNames={meet:'每月安排',guests:'报名筛选与到场',members:'成员和经历',outreach:'通知与群',debrief:'活动复盘',one:'一对一深聊'};
export type Stage=keyof typeof tabNames;
export const stages=Object.keys(tabNames) as Stage[];
export const hostStage=()=>stages.find(m=>m===location.hash.slice(1))||'meet';
export function counts(e:Meeting){
  const rows=e.signups;
  return [rows.length,e.confirmed,rows.filter(s=>s.attended).length,rows.filter(s=>s.returned).length,e.invited,e.booked,e.met];
}
export const due=(d:OpsData)=>{
  const signups=d.monthly.dates.filter(before).flatMap(m=>m.signups).filter(s=>s.state==='applied').length;
  const talks=d.conversations.filter(t=>t.state==='accepted').length;
  const follow=d.monthly.dates.filter(m=>m.phase==='ended').flatMap(m=>m.signups)
    .filter(s=>s.attended&&!s.deferred&&!s.invited&&(s.flag||s.returned)).length;
  const vacant=d.monthly.dates.filter(m=>before(m)&&m.confirmed<m.capacity&&m.signups.some(s=>s.state==='wait')).length;
  return {signups,talks,follow,vacant,n:talks+signups+follow+vacant};
};
