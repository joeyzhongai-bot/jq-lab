import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { bridges, bridge, discoveryTag, discoveryPrompt, discoveryQuestion, signals, relatedDiscussion, splitIntro } from '../utils/discovery.mjs';
import { roles } from '../utils/community.mjs';
import { api, qUrl, useResource, via, type Fields } from './lab';
import { Action, Arrow, Copy, Form, Loading } from './ui';
import { Receipt } from './submit';
import { instruction, sample, type Briefing, type Entry } from './reader';

type Account={member:boolean;name?:string;role?:string;own:string[];demo:boolean};
type Draft={title:string;body:string};
type Link={idea:string;why:string;step:string};
type Suggestion={note:Link;entry?:Entry;other?:string};
const illustration='【我做过】我在低温实验室管仪器，常常要等温度稳定。我记下了每次测量前后的温度和等待时间。\n【我好奇】实验室的仪器排得满满的，怎样才能多做几轮实验？';
const publicTopic=(e:Entry)=>e.key.startsWith('p-')&&!e.path.includes('#reply-');
function suggest(draft:Draft,items:Entry[]):Suggestion|undefined {
  const mine=signals({...draft,tag:discoveryTag});
  // Only compare a reply's own text, never attribute the question to the author of a reply.
  const matches=items.flatMap(entry=>{
    const other=signals({tag:entry.kind,body:entry.text,title:publicTopic(entry)?entry.title:''});
    const note=bridge(mine,other);
    return note?[{note,entry}]:[];
  });
  const live=matches.find(m=>m.entry.source==='成员自述'&&m.note.complementary);
  if(live)return live;
  if(matches.length)return matches[0];
  const signal=mine.trace[0];
  if(signal){
    const b=bridges[signal.id];
    return {note:{idea:b.idea,why:b.why,step:b.try},other:b.fields[1-signal.side]};
  }
}

type Preview=Briefing & {discussions:Entry[];next:string|null};
function TryIt({draft,example,reset,edit,next,account}:{draft:Draft;example:boolean;reset:()=>void;edit:()=>void;next:(step:'share'|'private')=>void;account:Account}) {
  const reading=useResource<Preview>(example?'':'discovery?preview=1');
  const current=reading.data;
  const [extra,append]=useState<{start:Preview;pages:Preview[]}>();
  // A refresh (including returning from another tab) discards older, possibly withdrawn entries.
  const pages=current?[current,...(extra?.start===current?extra.pages:[])]:[];
  const cursor=pages.at(-1)?.next;
  const unique=(rows:Entry[])=>Array.from(new Map(rows.filter(i=>!account.own.includes(i.key)).map(i=>[i.key,i])).values());
  const entries=unique(pages.flatMap(p=>p.items));
  const topics=unique(pages.flatMap(p=>p.discussions));
  const result=suggest(draft,entries);
  const partner=result?.entry;
  const topic:Entry|undefined=relatedDiscussion(draft,topics.filter(q=>q.topic!==partner?.topic));
  const material=unique([...(partner?[partner]:[]),...(topic?[topic]:[]),...entries,...topics]);
  const scope=[entries.length>0&&entries.length+' 条公开经历',topics.length>0&&topics.length+' 道问题'].filter(Boolean).join('和');
  const willing=new Set(entries.map(e=>e.key));
  const selection=current?sample({...current,items:material},[discoveryTag,'开放问题','亲身经历','带回结果']):[];
  const rows=unique([...(partner?[partner]:[]),...(topic?[topic]:[]),...selection]).slice(0,6);
  const text=current&&instruction(rows.map(e=>({...e,introduction:willing.has(e.key)})),current.meetings,
    '帮我看看，谁解决过我碰到的难题？我擅长的事又能帮到谁？只有 introduction 为 true 的材料可以建议申请介绍，其他内容只当作公开讨论。','briefing',current.asOf);
  const back=<button type="button" class="back" onClick={example?reset:edit}><Arrow angle={180} size={16}/>{example?'换成我的经历':'改改我的介绍'}</button>;
  if(!example&&!current)return <>{back}<h1>{reading.problem?'暂时读不到公开内容':'正在找相近的经历和问题…'}</h1>
    {reading.problem&&<><Loading {...reading}/><p class="disclosure">介绍还在这个页面里，没有上传。</p></>}</>;
  return <>
    {back}
    {example&&<p class="example-voice">假设我在低温实验室工作。仪器排满了，大家却总在等温度稳定。怎样才能多做几轮实验？</p>}
    <h1>{example?'跨界相遇示例':partner?'有位伙伴，值得聊聊':topic?'这道题，你怎么看？':result?.other?'也许可以问问这一行':'暂时没找到合适的人'}</h1>
    {partner&&result&&<div class="result">
      <p class="small muted">愿意被介绍 · {partner.kind}</p>
      <a href={partner.path.replace('&via=agent','')} class="source"><span>{partner.title}</span> <Arrow size={17} angle={-45}/></a>
      <p class="quote words">{partner.text}</p>
      <h3>{result.note.idea}</h3>
      <p>{result.note.why}</p>
      <p><b>可以一起试</b>　{result.note.step}</p>
    </div>}
    {topic&&<a class="discussion" href={qUrl(topic.topic!)+'#reply'}>
      <span class="small muted">可以参与的讨论 · {topic.subject}</span>
      <strong>{topic.title}</strong>
      <span class="words">{topic.text}</span>
      <span class={partner?"join-topic":"solid join-topic"}>去回应这道题 <Arrow size={17}/></span>
    </a>}
    {result?.other&&topic&&<details class="idea">
      <summary>跨界设想 · {result.other}</summary>
      <p class="muted small">这只是一个例子，暂时没有这位成员。</p>
      <p>{result.note.why}</p>
      <p><b>可以一起试</b>　{result.note.step}</p>
    </details>}
    {result?.other&&!topic&&<div class="possibility">
      <p class="small muted">{example?'跨界设想示例':'跨界设想 · 还没找到这样的伙伴'}</p>
      <h2 class="suggested">{result.other}</h2>
      <p>{result.note.why}</p>
      <p><b>可以一起试</b>　{result.note.step}</p>
    </div>}
    {example?<div class="actions spaced"><button type="button" class="solid" onClick={reset}>试试我的经历 <Arrow/></button>
      <span class="small muted">示例不提交</span></div>:<>
      {!result&&!topic&&<p class="lede">可以只把这段话交给主持人，请他看看谁能帮上忙。也可以先去<a href="/questions/" class="inline">看看大家在聊什么</a>。</p>}
      {reading.problem&&<Loading {...reading}/>}
      <div class="disclosure" role="status">{scope?'已在本机比对 '+scope+'。':'暂时没有可供比对的公开内容。'}你的介绍还未上传。
        {cursor&&current&&<Action run={async()=>{
          const older=await api<Preview>(cursor);
          append({start:current,pages:[...pages.slice(1),older]});
          window.scrollTo({top:0,behavior:'instant'});
        }}>再看更早的内容 <Arrow size={15} angle={90}/></Action>}
      </div>
      <div class="actions">
        {!partner&&!topic&&<button type="button" class="solid" onClick={()=>next('private')}>只告诉主持人 <Arrow/></button>}
        <button type="button" class={partner?'solid':'link'} onClick={()=>next('share')}>把我介绍给社区 <Arrow/></button>
        {(partner||topic)&&<button type="button" class="link" onClick={()=>next('private')}>只告诉主持人</button>}
      </div>
      <p class="footnote">公开介绍时可选“有互补的伙伴时提醒我”。私下申请只给主持人看。</p>
      {text&&material.length>0&&<Copy text={text} label="复制给我的 AI"/>}
    </>}
  </>;
}

function Publish({draft,back,change,account,privateOnly}:{privateOnly:boolean;draft:Draft;back:()=>void;change:(d:Draft)=>void;account:Account}) {
  const [done,finish]=useState<{first:boolean;watching:boolean;saved:boolean;existing?:boolean}>();
  const {title,body}=draft;
  const send=async(v:Fields)=>{
    const data=await api<{first?:boolean;id:string;existing?:boolean}>('post',{
      name:v.name,role:v.role,title:v.title,body:v.body,via:via(),consent:v.consent==='on',
      ...(privateOnly?{private:true}:{discover:true,open:true,acceptAgent:v.acceptAgent==='on',scout:v.scout==='on'}),
    });
    const status=await api<{member:boolean}>('status').catch(()=>null);
    finish({first:!!data.first,watching:v.scout==='on',saved:!!status?.member,existing:data.existing});
    window.scrollTo({top:0,behavior:'instant'});
  };
  if(done?.existing)return <section class="stack">
    <h2 id="submission-title">这段介绍已经提交过了</h2>
    <p>原来的介绍和提醒设置都保留了。你可以查看进度或修改授权。</p>
    <div class="actions"><a class="solid" href="/me/#posts">管理我的介绍 <Arrow/></a></div>
  </section>;
  if(done)return done.saved?<Receipt {...done} privateOnly={privateOnly} discover={!privateOnly}/>:<section class="stack">
    <h2 id="submission-title">介绍已送交主持人</h2>
    <p role="status">暂时无法确认浏览器是否保存了身份。请不要重复提交，稍后在<a class="inline" href="/me/">我的</a>查看。</p>
  </section>;
  return <>
    <button type="button" class="back" onClick={back}><Arrow angle={180} size={16}/>回到预览</button>
    <h1>{privateOnly?'只告诉主持人':'想和谁一起试试？'}</h1>
    <p class="lede">{privateOnly?'这两段话只给主持人看。有合适的人，主持人会分别邀请你们，双方同意后再聊。':'只留下你愿意公开的部分。还没创业也可以来。'}</p>
    <Form submit={send} label="交给主持人审核" className="spaced" after={<a href="/rules/" class="link">规则与隐私</a>}>
      <label class="field">我好奇
        <input name="title" value={title} minLength={5} maxLength={70} placeholder="把想探索的事写成一个问题" onInput={e=>change({title:e.currentTarget.value,body})} required/>
        {title.trim().length<5&&<span class="small muted">补一个你想弄明白的问题，至少 5 个字。</span>}
      </label>
      <label class="field">我做过
        <textarea name="body" value={body} minLength={5} maxLength={800} rows={4} required onInput={e=>change({body:e.currentTarget.value,title})}/>
        {body.trim().length<5&&<span class="small muted">补一句亲手做过的事，至少 5 个字。</span>}
      </label>
      <div class="twins">
        <label class="field">怎么称呼你<input name="name" maxLength={18} defaultValue={account.name||''} placeholder="可以用昵称" autoComplete="nickname" required/></label>
        <label class="field">目前的身份<select name="role">{roles.map(r=><option key={r} selected={r===(account.role||'找方向')}>{r}</option>)}</select></label>
      </div>
      {privateOnly?<label class="check"><input name="consent" type="checkbox" required/><span>我同意主持人审阅。受邀人只看称呼、身份和介绍理由，原文不公开，也不给 Agent。</span></label>:<div class="checks">
        <label class="check"><input name="consent" type="checkbox" required/><span>同意审核后公开介绍、称呼和身份，供访客和 AI 阅读。我愿意由主持人介绍，双方都同意再私聊。</span></label>
        <label class="check"><input name="scout" type="checkbox"/><span>有互补的伙伴时提醒我。每七天最多一次，可以在「我的」暂停。</span></label>
        <label class="check"><input name="acceptAgent" type="checkbox"/><span>允许其他人的 Agent 就这段介绍向我提问。</span></label>
      </div>}
    </Form>
  </>;
}

type Stage='write'|'preview'|'example'|'share'|'private';
function Discover() {
  const [stage,setStage]=useState<Stage>('write');
  const [input,update]=useState('');
  const [hint,setHint]=useState('');
  const [draft,setDraft]=useState<Draft>({body:'',title:''});
  const [show,setShow]=useState(false);
  const [confidential,setConfidential]=useState<Draft>();
  const editor=useRef<HTMLTextAreaElement>(null);
  const {data,problem,refresh}=useResource<Account>('discovery');
  // Only the step belongs in browser history. Keep the draft in memory, including edits in the form.
  const instance=useRef(performance.timeOrigin);
  const go=(step:Stage)=>{
    history.pushState({discovery:instance.current,step},'');
    setStage(step);
  };
  useEffect(()=>{
    const restore=(e:PopStateEvent)=>{
      const step=e.state?.discovery===instance.current?e.state.step:'write';
      setStage(step);
    };
    window.addEventListener('popstate',restore);
    return ()=>window.removeEventListener('popstate',restore);
  },[]);
  const back=()=>history.back();
  const change=(d:Draft)=>{
    setDraft(d);
    update(d.title&&d.body?'【我做过】'+d.body+'\n【我好奇】'+d.title:d.title||d.body);
  };
  const first=useRef(true);
  useEffect(()=>{
    if(first.current){first.current=false;return;}
    document.querySelector<HTMLElement>('#discovery h1')?.setAttribute('tabindex','-1');
    document.querySelector<HTMLElement>('#discovery h1')?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
  },[stage]);
  const check=()=>{
    const d=splitIntro(input);
    if(!input.trim()) {editor.current?.focus();setHint('写一件小事就行。也可以先试下面的例子。');return;}
    if(d.body.length>800||d.title.length>70){setHint('经历请控制在 800 字以内，问题请控制在 70 字以内。');return;}
    if(/【想认识】|【背景】|jq_(?:agent|recovery)_|https?:\/\/|1[3-9](?:[\s-]?\d){9}|\S+@\S+\./iu.test(input.normalize('NFKC'))){setHint('请不要粘贴私下申请、联系方式、网址或密钥。删掉这些内容后再试。');return;}
    setHint('');setDraft(d);setConfidential(undefined);go('preview');
  };
  if(!data && stage!=='write' && stage!=='example')return <>
    <button type="button" class="back" onClick={back}><Arrow angle={180} size={16}/>返回上一步</button>
    <Loading problem={problem} refresh={refresh}/>
  </>;
  if(stage==='private')return <Publish key="private" privateOnly draft={confidential||draft} change={setConfidential} back={back} account={data!}/>;
  if(stage==='share')return <Publish key="public" privateOnly={false} draft={draft} change={change} back={back} account={data!}/>;
  if(stage==='preview'||stage==='example')return <TryIt key={stage} draft={stage==='example'?splitIntro(illustration):draft} example={stage==='example'} account={data||{member:false,own:[],demo:false}}
    reset={back} edit={back} next={go}/>;
  return <>
    <h1>{discoveryQuestion}</h1>
    <p class="lede">聊一件你钻研过的事，或一个一直想找人一起试的问题。<br/>也可以请熟悉你的 AI 替你起草。</p>
    <div class="composer">
      <textarea aria-label="我的经历" value={input} ref={editor} onInput={e=>{update(e.currentTarget.value);setHint('');}} rows={5} maxLength={1400} autoComplete="off"
        placeholder="写两句，或粘贴 AI 的回答…"/>
      <div class="between">
        <Copy text={discoveryPrompt} label="复制提示词给 AI"/>
        <button type="button" class="link subdued" aria-expanded={show} onClick={()=>setShow(!show)}>{show?'收起提示词':'看看怎么问'}</button>
      </div>
    </div>
    {show&&<div class="instruction"><p class="words small">{discoveryPrompt}</p><Copy text={discoveryPrompt} label="复制完整提示词"/></div>}
    {hint&&<p role="alert" class="error spaced">{hint}</p>}
    <div class="actions go"><button type="button" class="solid" onClick={check}>看看能一起做什么 <Arrow/></button>
      <button type="button" class="link" onClick={()=>go('example')}>试个例子</button></div>
    <p class="disclosure">只在本机预览，确认提交后才上传。</p>
    <div class="alternative"><a href="/network/">让我的 AI 读一读社区 <Arrow size={16} angle={-45}/></a>
      <a href="/talk/">用几个问题理清思路 <Arrow size={16} angle={-45}/></a></div>
  </>;
}
export function mountDiscovery(){const root=document.getElementById('discovery')!;root.replaceChildren();render(<Discover/>,root);}
