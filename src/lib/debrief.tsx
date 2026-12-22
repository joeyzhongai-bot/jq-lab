import {useState} from 'preact/hooks';
import {api,when,qUrl} from './lab';
import {Action,Copy,Form,TextArea} from './ui';
import {dated,saveFile} from './meeting';
import {before,eventKey,sourceTag,type Draft,type Ready} from './ops';

function markdown(d:Draft) {
  return ['# '+d.title,'## 看到了什么',d.evidence||'待核实','## 反例和分歧',d.counter||'待核实','## 接下来试什么',d.plan].join('\n\n')+'\n';
}
export function Debrief({event:e,refresh,data}:Ready) {
  const [work,set]=useState<Draft>();
  const [status,show]=useState('');
  const [ready,done]=useState('');
  const [revision,revise]=useState(0);
  const [base,remember]=useState('');
  const version=e.revision+'-'+(e.draft?.changed||0);
  const dirty=!!base,stale=dirty&&base!==version;
  const mark=(value:boolean)=>remember(value?version:'');
  const [added,complete]=useState(false);
  const [generating,busy]=useState(false);
  const [notes,write]=useState('');
  const [consent,permit]=useState(false);
  const old=e.draft;
  const next=work||old;
  const linked=e.question&&e.topic;
  const prepare=async()=>{
    busy(true);
    try {
      const r=await api<{value:Draft;source:string;count:number}>('admin/prepare',{...eventKey(e),mode:'brief',notes,consent});
      set(r.value);revise(v=>v+1);done('');mark(true);
      show(sourceTag(r.source)+' · 参考 '+r.count+' 条公开回应。请逐句核对出处，再保存。');
    } finally {busy(false);}
  };
  return <section class="stack">
    <h2>{before(e)?'见面前，先列出分歧':'这次见面改变了什么判断？'}</h2>
    <p class="small muted">看公开回应，找出相互矛盾的地方。报名、私聊、个人回访和现场观察都不会被自动写入复盘。</p>
    {!!linked&&<div><a href={qUrl(e.question!)} class="link" target="_blank" rel="noopener">核对原讨论 · {e.topic}</a></div>}
    <details class="fold">
      <summary>补充已获同意的匿名记录</summary>
      <label class="field">只用于这次整理，摘录会随你保存的复盘保留
        <textarea rows={4} maxLength={1500} value={notes} onInput={x=>{write(x.currentTarget.value);permit(false);}}
          placeholder="去掉姓名、机构、地址和能认出当事人的细节。每行一条，反例请用“反例”加冒号开头。"/>
      </label>
      <label class="check"><input type="checkbox" checked={consent} onChange={x=>permit(x.currentTarget.checked)}/>已获同意，内容已匿名，可用于本地整理和保存。</label>
    </details>
    <div class="actions">
      <Action kind="outline" confirm={dirty?'用新草稿替换当前未保存的文字？':undefined} disabled={stale||!!notes.trim()&&!consent} run={prepare}>
        {data.channels.ai?'让 AI 整理草稿':'从原文整理草稿'}
      </Action>
      {status&&<p class="small muted" role="status">{status}</p>}
    </div>
    {stale&&<div class="notice" role="alert">另一处更新了本期安排或记录。请先复制需要的文字，再读取新版本。
      <Action confirm="放弃这里未保存的修改，读取新版本？" run={()=>{set(undefined);mark(false);done('');show('');revise(n=>n+1);}}>读取新版本</Action>
    </div>}
    <div onInput={()=>{if(!dirty)mark(true);done('');}}>
      <Form key={(base||version)+'-'+revision} lock={generating||stale} label="保存私密记录" submit={async v=>{
        if(stale)throw Error('请先读取新版本。');
        await api('admin/brief',{...eventKey(e),...v,changed:old?.changed||0});
        set(undefined);mark(false);write('');permit(false);show('');done('已保存，只有你能看。');complete(false);await refresh();
      }}>
        <label class="field">目前的判断<input name="title" required minLength={3} maxLength={140} defaultValue={next?.title||e.title}/></label>
        <TextArea name="evidence" label="看到了什么？" rows={3} optional min={0} max={900} initial={next?.evidence} placeholder="写清能核对的事实，保留原话出处。"/>
        <TextArea name="counter" label="有哪些反例？" rows={3} optional min={0} max={900} initial={next?.counter}/>
        <TextArea name="plan" label="下周能试哪一件事？" min={3} rows={2} max={500} initial={next?.plan}/>
        <label class="check"><input required type="checkbox" name="permission"/>已核对出处和许可，去掉了身份线索。这份记录会长期保留，直到手动删除。</label>
      </Form>
    </div>
    {ready&&<p class="notice" role="status">{ready}</p>}
    {old&&<div class="stack">
      <p class="caption">已保存版本 · {when(old.changed!,true)}{dirty?' · 另有未保存的修改':''}</p>
      <div class="actions">
        <button type="button" class="link" onClick={()=>saveFile(markdown(old),'text/markdown;charset=utf-8','recap-'+dated(e.starts).slice(0,10)+'.md')}>导出 Markdown</button>
        <Copy label="复制私密记录" text={markdown(old)}/>
        <Action key={old.changed} disabled={stale} kind="link danger" confirm="删除本期私密记录和未保存的修改？已单独保存的线索不会删除。" run={async()=>{
          await api('admin/brief',{...eventKey(e),changed:old.changed,remove:true});await refresh();set(undefined);revise(n=>n+1);show('');done('已删除。');mark(false);
        }}>删除记录</Action>
      </div>
      <div class="actions">
        {linked&&old.title.length>=5&&!added&&<Action disabled={dirty} kind="outline" run={async()=>{
          await api('admin/log',{...old,status:'还在找证据',sources:[e.question]});complete(true);await refresh();
        }}>另存为研究线索</Action>}
        {added&&<a href="#signals" class="link">已加入线索，查看下一步</a>}
        <a class="link" href={(linked?'?topic='+encodeURIComponent(e.question!):'')+'#publish'}>另写一篇公开分享</a>
      </div>
      <p class="small muted">公开分享从空白正文开始。公开引用别人的内容前，请单独征得对方同意。</p>
    </div>}
  </section>;
}
