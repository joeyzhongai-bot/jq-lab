import { meetUrl,phaseText } from './meeting';
import { withBase } from '../utils/url';
import { displayStoryKind } from '../utils/community.mjs';
import { render } from 'preact';
import { api,when,storyUrl,type Story,type Board } from './lab';
import { Arrow } from './ui';
import '../styles/lab.css';

export function mountHome() {
  const weekly=document.querySelector<HTMLAnchorElement>('#weekly')!;
  const title=document.querySelector<HTMLAnchorElement>('#weekly-title')!;
  const meeting=document.querySelector<HTMLAnchorElement>('#home-meeting')!;
  const originalMeeting=meeting.cloneNode(true) as HTMLAnchorElement;
  let version=0;
  const refresh=async()=>{
    const current=++version;
    const {meet}=await api<Board>('board');
    if(current!==version)return;

    if(meet) {
      const url=meetUrl(meet.id);
      weekly.href=title.href=meeting.href=url;
      weekly.querySelector('span')!.textContent=meet.phase==='open'?'报名下次碰面':meet.phase==='full'?'申请候补席位':'看看下次碰面';
      const summary=meet.city+' · '+when(meet.starts)+' · '+meet.title;
      title.textContent=title.title=summary;
      title.hidden=false;
      document.querySelector('#home-meeting strong')!.textContent=meet.city+' · '+when(meet.starts)+' 线下分享会';
      document.querySelector('#meet-entry')!.textContent=meet.title;
      document.querySelector('#meet-action')!.textContent=phaseText[meet.phase];
    } else {
      weekly.href=title.href=withBase('/meet/');
      weekly.querySelector('span')!.textContent='看看下次碰面';
      title.textContent=title.title='';
      title.hidden=true;
      if(meeting.href!==originalMeeting.href) {
        meeting.href=originalMeeting.href;
        meeting.replaceChildren(...Array.from(originalMeeting.childNodes,n=>n.cloneNode(true)));
      }
    }
  };
  const fetchBoard=()=>refresh().catch(()=>{});
  fetchBoard();
  window.addEventListener('pageshow',e=>{if(e.persisted)fetchBoard();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)fetchBoard();});
  const posts=document.querySelector<HTMLElement>('#home-posts')!;
  api<{stories:Story[]}>('stories').then(({stories})=>{
    if (!stories.length) return;
    const fresh=document.createElement('div');
    const list=stories.slice(0,3);
    [...posts.children].slice(3-list.length).forEach(el=>el.remove());
    posts.prepend(fresh);
    render(<>{list.map(s=><a key={s.id} class="fresh" href={storyUrl(s.id)}><span>{displayStoryKind(s.kind)}</span><h3>{s.title}</h3><Arrow angle={-45}/></a>)}</>,fresh);
  }).catch(()=>{});
}
