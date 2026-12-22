import { helpPrompt,readDraft } from '../utils/community-prompt.mjs';
import type { TargetedClipboardEvent } from 'preact';
import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { roles,kinds } from '../utils/community.mjs';
import { api, type Item, type Personal, type Fields, param, useResource, via } from './lab';
import {Arrow, Copy, Follow, Form, Loading, TextArea} from './ui';
import {RecoveryCard} from './recovery';

export function Receipt({privateOnly,first,topic,live,discover,watching}:{privateOnly:boolean;first:boolean;topic?:string;live?:boolean;discover?:boolean;watching?:boolean}) {
  const me=useResource<Personal>('me');
  useEffect(()=>{document.querySelector<HTMLElement>('#submission-title')?.focus();},[]);
  return <section class="stack">
    <h2 id="submission-title" tabIndex={-1}>{discover?'介绍已送交主持人':privateOnly?'已交给主持人。':live?'你的回应已公开。':'已提交，等主持人看过再公开。'}</h2>
    <p>{discover?(watching?'审核公开后，锦秋Lab 会帮你留意互补的伙伴。每七天最多提醒一次，遇到想认识的人再请主持人介绍。':'审核通过后，你可以用这段经历找伙伴，或让自己的 Agent 先去聊聊。'):privateOnly?'申请原文不会公开。适合介绍时，你会先收到邀请。':'你可以随时在「我的」里查看进展或撤回内容。'}</p>
    {!me.data?<Loading {...me}/>:me.data.account?<RecoveryCard hasCode={!!me.data.account.hasCode} refresh={me.refresh}/>:first&&
      <p role="alert" class="error">已提交，但浏览器未记住你的身份。请先检查本站的 Cookie 设置，不要重复提交。</p>}
    <div class="actions">
      <a class={me.data?.account?.hasCode?'solid':'link'} href="/me/">回到我的进展 <Arrow/></a>
      {discover?<a class="link" href="/me/#posts">管理我的介绍</a>:<a class="link subdued" href="/questions/">看看其他问题</a>}
    </div>
    {topic&&me.data?.member&&!me.data.posts?.some(p=>p.id===topic)&&<div>
      <Follow topic={topic} active={!!me.data.watching?.some(w=>w.id===topic)} refresh={me.refresh}/>
    </div>}
    {me.data?.mail&&!me.data.account?.email&&<p class="small"><a class="inline" href="/me/#settings">开启邮件提醒</a>，有进展时收一封提示邮件。</p>}
  </section>;
}

export function Submit({topic,replies=[],privateOnly=false,initialTag,excerpt='',onSent}:{topic?:Item;replies?:Item[];privateOnly?:boolean;initialTag?:string;excerpt?:string;onSent?:()=>void}) {
  const me=useResource<Personal>('me');
  const [pasteStatus,pasted]=useState('');
  const [introductions,accept]=useState(false);
  const [tag,changeTag]=useState(initialTag||kinds[0]);
  const [editingIdentity,editIdentity]=useState(false);
  const returning=!!topic&&tag==='带回结果';
  const [done,setDone]=useState<{first:boolean;live?:boolean}>();
  if (done) return <Receipt {...done} privateOnly={privateOnly} topic={topic?.id}/>;
  if (!me.data) return <Loading {...me}/>;
  const profile=me.data.account;
  const references=returning?replies.filter(r=>!r.editorial&&!me.data?.posts?.some(p=>p.id===r.id)):[];
  const paste=(e:TargetedClipboardEvent<HTMLElement>)=>{
    const input=e.target;
    if(topic || !(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) ||
      !['title','body'].includes(input.name) || !e.clipboardData) return;
    const text=e.clipboardData.getData('text/plain');
    if(!privateOnly && text.trimStart().startsWith('【想认识】')) {
      e.preventDefault();
      pasted('这是私下申请的草稿。请切换到“私下申请”，再粘贴一次。');
      return;
    }
    const fields=input.form?.elements;
    const title=fields?.namedItem('title'),body=fields?.namedItem('body');
    if(!(title instanceof HTMLInputElement && body instanceof HTMLTextAreaElement))return;
    const draft=readDraft(text,privateOnly);
    if(!draft)return;
    if(title.value || body.value) {
      e.preventDefault();
      pasted('两栏中已有内容。清空两栏后可以一次粘贴整份草稿，也可以只粘贴想改的句子。');
      return;
    }
    e.preventDefault();
    title.value=draft.title;body.value=draft.body;
    pasted('两栏都已填好。请核对事实，删去不想分享的内容。');
  };
  const join=async (v:Fields)=>{
    const data=await api<{first?:boolean;id:string;live?:boolean}>('post',{...v,via:via(),direct:!!(topic && profile?.fast),parent:topic?.id,private:privateOnly,consent:v.consent==='on',open:v.open==='on',acceptAgent:v.open==='on'&&v.acceptAgent==='on'});
    const account=await api<Personal>('me').catch(()=>null);
    if (account && !account.member) throw Error('已提交，但浏览器没有保存身份。请使用允许本站 Cookie 的浏览器，避免重复提交。');
    onSent?.();
    setDone({first:!!data.first,live:data.live});
  };
  return <div onPaste={paste}><Form submit={join} label={privateOnly?'提交给主持人':topic?'提交回应':'提交问题'} after={<a class="link" href="/rules/">规则与隐私</a>}>
    {topic&&initialTag==='带回结果'?<input type="hidden" name="tag" value={initialTag}/>:topic ? <label class="field">我想分享
      <select name="tag" onChange={e=>changeTag(e.currentTarget.value)}>{kinds.map(v=><option key={v} selected={v===tag}>{v}</option>)}</select>
    </label> : <label class="field">{privateOnly?'你想认识什么样的人？':'你想弄明白什么？'}
      <input name="title" minLength={5} maxLength={70} required placeholder={privateOnly?'比如，做过广告交付的制片人':'用一句话，问一件具体的事'}/>
    </label>}
    <div>
      <TextArea label={privateOnly?'你在试什么，想请对方帮哪一步？':returning?'试了什么？结果让你改了主意吗？':topic?'说说你亲历过的事':'你已经试过什么？'} name="body" initial={excerpt}
        placeholder={returning?'原来怎么想，后来实际看到了什么？没成功也值得讲。':topic?'哪一次让你改了主意？有反例更好。':'卡在哪一步？最想听谁的经验或反例？'} rows={excerpt?5:3}/>
      {!excerpt&&<div class="between">
        <Copy text={helpPrompt(topic?.title,privateOnly,returning)} label="复制提示词给 AI"/>
        {!returning&&<span class="mini muted">{topic?'核对回答后粘贴回来':'一次粘贴，填好两栏'}</span>}
      </div>}
      {returning&&me.data.trials?.some(t=>t.topic===topic?.id)&&<p class="small muted">提交后结束这次尝试并删除私人计划。上面只写你想公开的部分。</p>}
      {pasteStatus&&<p class="small muted" role="status">{pasteStatus}</p>}
    </div>
    {references.length>0&&<details class="fold">
      <summary>哪条回应帮到了你？选填</summary>
      <label class="field">在结果旁附上这条原文
        <select name="inspiredBy"><option value="">不引用</option>{references.map(r=><option key={r.id} value={r.id}>{r.name} · {r.body.slice(0,38)}</option>)}</select>
      </label>
      <p class="small muted spaced">两条公开内容会互相链接。对方关注了这道题时，会在站内收到提醒。</p>
    </details>}
    {returning&&profile&&!editingIdentity?<div class="between">
      <input type="hidden" name="name" value={profile.name}/>
      <input type="hidden" name="role" value={profile.role}/>
      <span class="small muted">以 {profile.name} · {profile.role} 公开回应</span>
      <button type="button" class="link" onClick={()=>editIdentity(true)}>修改</button>
    </div>:<div class="twins">
      <label class="field">怎么称呼你<input name="name" maxLength={18} required defaultValue={profile?.name || ''} autoComplete="nickname" placeholder="可用昵称"/></label>
      <label class="field">你当前的身份<select name="role">
        {roles.map(r=><option key={r} selected={r===(profile?.role || roles[0])}>{r}</option>)}
      </select></label>
    </div>}
    <div class="checks">
      {!privateOnly&&<label class="check"><input type="checkbox" name="open" checked={introductions} onChange={e=>accept(e.currentTarget.checked)}/><span>我愿意被主持人介绍。双方同意后才能私聊。</span></label>}
      {!privateOnly&&introductions&&<label class="check"><input type="checkbox" name="acceptAgent"/><span>也允许其他成员的 Agent 就这段话向我提问。</span></label>}
      <label class="check"><input name="consent" type="checkbox" required/><span>{privateOnly?
        '我同意主持人审阅。受邀人只看称呼、身份和介绍理由。申请原文不公开，不给 Agent。':
        topic&&profile?.fast?'同意直接公开回应、称呼和身份，个人 Agent 也能阅读。部分内容仍需审核。':'同意审核后公开文字、称呼和身份。个人 Agent 也能阅读公开文字。'}</span></label>
    </div>
  </Form></div>;
}
function Join() {
  const [privacy,setPrivacy]=useState(param('mode')==='private');
  return <>
    <h1>带个问题来</h1>
    <p class="lede">还没想清楚？<a class="inline" href="/talk/">让 AI 帮你理一理</a>。</p>
    <div class="tabs" role="group" aria-label="选择谁能看到">
      <button aria-pressed={!privacy} onClick={()=>setPrivacy(false)}>公开提问</button>
      <button aria-pressed={privacy} onClick={()=>setPrivacy(true)}>私下申请</button>
    </div>
    <div class="spaced" hidden={privacy}><Submit/></div>
    <div class="spaced" hidden={!privacy}><Submit privateOnly/></div>
    <p class="small muted spaced">只想分享项目或作品？<a class="inline" href="/community/#write">直接写给锦秋Lab</a></p>
  </>;
}
export function mountJoin() {
  render(<Join/>,document.getElementById('join')!);
  if (location.hash==='#write') requestAnimationFrame(()=>document.getElementById('write')?.scrollIntoView({behavior:'instant'}));
}
