import type { Meet,Seat } from './meeting';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { withBase } from '../utils/url';

export type Item = {
  id:string; parent?:string; title:string; topic?:string; body:string; name:string; role:string; tag:string;
  open:number; acceptAgent?:number; scout?:number; connection?:string; suggestedStep?:string; pinned:number; published:number; created:number; replies?:number; results?:number; lastResult?:number; source?:string;
  sourceTitle?:string; editorial?:number; state:string; scope:string; granted?:number; reason?:string; why?:string;
  owner?: string; target?:string; inspiredBy?:string;
};
export type Story = {id:string; title:string; intro:string; body:string; kind:string; created:number; film?:string; question?:string; topic?:string};
export type Room = {id:string; name:string; role:string; note:string; topic:string; title:string; body:string; mine:number;
  state:string; started:number; created:number; changed:number; due:number};
export type Chat = {id:number; body:string; mine:number; created:number; kind:string; outcome:string; evidence:string; next:string};
export type Exchange = {id:string; a:string; b:string; question:string; answer:string; state:string; incoming:number; method:string;
  created:number; recipient:string; asker:string; topicA:string; topicB:string};
export type AgentDraft = {id:string; post:string; peer:string; replyTo:string|null; body:string; reason:string;
  name:string; role:string; quote:string; topic:string; question:string|null; expires:number};
export type Conversation={id:string;meeting:string;title:string;state:'invited'|'accepted'|'declined'|'scheduled'|'met'|'expired'|'closed';
  invitation:string;availability:string;appointment:string;revision:number;created:number;bookingAvailable?:boolean;booking?:{provider:string;url:string}};
export const talkLabels:Record<Conversation['state'],string>={invited:'等待本人确认',accepted:'已接受，待约时间',scheduled:'已发约见安排',met:'已深聊',declined:'已婉拒',expired:'邀请已过期',closed:'已结束'};
export type Trial = {id:string;topic:string;title:string;due:number;plan:string;ready:0|1};
export type Discovery = {askable:number;anchor:string;target:string;name:string;role:string;parent?:string;topic:string;body:string;
  delivered:number;idea:string;why:string;step:string};
export type EventPage = {events:{id:number; text:string; created:number; topic?:string;meeting?:string;expired:number}[];moreEvents:boolean};
export type Personal = Partial<EventPage> & {discoveries?:Discovery[];member:boolean; mail:boolean; unread:number; demo:boolean;
  expires?:number;expiring?:boolean;
  account?:{name:string; role:string; created:number; hasCode:number; email?:string; suspended:number; seen:number;fast:number};
  drafts?:AgentDraft[]; conversations?:Conversation[];meetings?:(Meet & {status:Seat})[];interest?:{city:string};
  trials?:Trial[]; posts?:Item[]; tasks?:Exchange[]; rooms?:Room[]; watching?:{id:string;title:string}[]};
export type Board = {questions:Item[];meet?:Meet;latest?:{id:string;parent:string;title:string;body:string;published:number}};
export type Topic = {question:Item; replies:Item[]; stories:Story[];meet?:Meet};
export type RoomData = {room:Room; messages:Chat[]; willing:boolean; mutual:boolean};
export const qUrl=(id:string)=>withBase('/questions/?q='+encodeURIComponent(id));
export const storyUrl=(id:string)=>withBase('/stories/?id='+encodeURIComponent(id));
export const roomUrl=(id:string)=>withBase('/room/?id='+encodeURIComponent(id));
export const apiBase=(import.meta.env.PUBLIC_API_BASE||'').trim().replace(/\/+$/u,'');
export const apiUrl=(route:string)=>apiBase
  ?(apiBase.endsWith('/api/lab')?apiBase:apiBase+'/api/lab')+'/'+route
  :'/api/lab/'+route;
export const param=(k:string)=>new URLSearchParams(location.search).get(k)||'';
export const via=()=>{
  const from=param('via');
  try{return from||sessionStorage.getItem('lab:source')||'site';}catch{return from||'site';}
};
export const when=(t:number,clock=false)=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',
  ...(clock?{hour:'2-digit',minute:'2-digit',hour12:false}:{}),timeZone:'Asia/Shanghai'});
export const errorText=(e:unknown)=>e instanceof Error?e.message:'暂时无法处理，请重试。';

export class HttpError extends Error {
  constructor(message:string,public status:number) {super(message);}
}
export async function api<T={done:boolean}>(route:string,body?:unknown):Promise<T> {
  const writing=body!==undefined;
  const video=body instanceof File;
  let response:Response;
  try {
    response=await fetch(apiUrl(route),{
      method:writing?'POST':'GET',credentials:!writing && route.split('?')[0]==='briefing'?'omit':'same-origin',cache:'no-store',redirect:'error',
      headers: writing?{'X-JQ-Action':'1','Content-Type':video?'video/mp4':'application/json'}:{},
      body:writing?(video?body:JSON.stringify(body)):undefined,
      signal:AbortSignal.timeout(video?900000:['admin/find','admin/prepare','guide'].includes(route)?96000:25000)
    });
  } catch {
    throw new HttpError('暂时没有连上。请检查网络后重试。',0);
  }
  const value=await response.json().catch(()=>null);
  if (!response.ok || !value) throw new HttpError(value?.error || (response.status===413?'文件过大。':'服务暂时不可用，请稍后再试。'),response.status);
  return value as T;
}
export function useResource<T>(route:string,interval=0) {
  const [data,setData]=useState<T>();
  const [problem,setProblem]=useState('');
  const [problemStatus,setProblemStatus]=useState(0);
  const sequence=useRef(0);
  const refresh=useCallback(async()=>{
    const key=++sequence.current;
    try {
      const result=await api<T>(route);
      if (key===sequence.current) {setData(result);setProblem('');setProblemStatus(0);}
    } catch(e) {
      if (key===sequence.current) {
        setProblem(errorText(e));
        setProblemStatus(e instanceof HttpError ? e.status : 0);
        if (e instanceof HttpError && [401,403,404].includes(e.status)) setData(undefined);
      }
    }
  },[route]);
  useEffect(()=>{
    setData(undefined);setProblem('');setProblemStatus(0);
    if (!route) return;
    refresh();
    function visible() { if (!document.hidden) refresh(); }
    const timer=interval?window.setInterval(visible,interval):0;
    window.addEventListener('pageshow',visible);
    document.addEventListener('visibilitychange',visible);
    return ()=>{
      sequence.current++;
      window.clearInterval(timer);
      window.removeEventListener('pageshow',visible);
      document.removeEventListener('visibilitychange',visible);
    };
  },[route,refresh,interval]);
  return {data,problem,problemStatus,refresh};
}
export type Fields = Record<string,string>;
export function fields(form:HTMLFormElement) {
  const values:Fields={};
  new FormData(form).forEach((v,k)=>{if (typeof v==='string') values[k]=v.trim();});
  return values;
}
