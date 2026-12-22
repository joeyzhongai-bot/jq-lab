import {render} from 'preact';
import {useEffect, useRef, useState} from 'preact/hooks';
import {Arrow} from './ui';
import {Submit} from './submit';
import {BriefRegistration} from './meet';
import {meetUrl, type Meet} from './meeting';
import '../styles/meet.css';

// The selection lives only in this dialog. Neither the full brief nor its token
// is passed to the posting form, browser storage, URL or clipboard.
function BriefPassage({text,dialog,meeting}:{text:string;dialog:HTMLDialogElement;meeting?:Meet}) {
  const [choice, select] = useState<string>();
  const [submitted, sent] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const limit=meeting?400:800;
  const paragraphs = text.replace(/\r\n?/g,'\n').split(/\n[ \t]*\n+/).map(p=>p.trim()).filter(Boolean);
  useEffect(()=>{
    if (!submitted) title.current?.focus({preventScroll:true});
    title.current?.closest('dialog')?.scrollTo({top:0,behavior:'instant'});
  },[choice, submitted]);
  return <>
    <header>
      <h2 ref={title} tabIndex={-1} id="carry-title">{meeting?(choice?'核对报名内容':'选一段去报名'):submitted?'社区提问':choice?'核对你的问题':'选一段作为背景'}</h2>
      <button type="button" class="link" onClick={()=>{if(!busy(dialog))dialog.close();}}>{submitted?'完成':'关闭'}</button>
    </header>
    {choice ? <>
      {!submitted && <div class="between">
        <p class="small muted">只提交下方内容，请删去隐私和机密。</p>
        <button type="button" class="link" onClick={()=>{if(!busy(dialog))select(undefined);}}>重新选一段</button>
      </div>}
      {meeting?<BriefRegistration id={meeting.id} initial={choice} submitted={()=>dialog.close()}/>
        :<Submit excerpt={choice} onSent={()=>sent(true)} />}
    </> : <>
      {meeting&&<p class="words">{meeting.title}</p>}
      <p class="small muted">下一步可以修改。其他段落、附件和对话都不会带过去。</p>
      <div class="passages">{paragraphs.map((p,i)=>{
        const match=p.match(/^(开场介绍|为什么做|尝试与进展|想和主持人讨论)\n([\s\S]+)$/u);
        const body=match?match[2].trim():p;
        return <button type="button" key={i} onClick={()=>select(body)} disabled={body.length>limit}>
          <span>{match&&<b>{match[1]}</b>}<span class="words">{body}</span>
            {body.length>limit&&<span class="error small">超过 {limit} 字，请先缩短这一段。</span>}</span>
          <Arrow/>
        </button>;
      })}</div>
      {!paragraphs.length&&<p class="small">提纲里暂时没有文字。请先写一段。</p>}
      {meeting&&<a class="link" href={meetUrl(meeting.id)}>不带入提纲，去活动页填写 <Arrow/></a>}
    </>}
  </>;
}
const busy=(dialog:HTMLDialogElement)=>!!dialog.querySelector('button[type=submit][aria-busy=true]');
export function chooseParagraph(dialog:HTMLDialogElement,text:string,meeting?:Meet) {
  dialog.oncancel=e=>{if(busy(dialog))e.preventDefault();};
  dialog.onclose=()=>{
    render(null,dialog);
    dialog.onclose=dialog.oncancel=null;
  };
  render(<BriefPassage text={text} dialog={dialog} meeting={meeting}/>,dialog);
  dialog.showModal();
}
