import { useEffect,useState } from 'preact/hooks';
import { storyKinds,kinds } from '../utils/community.mjs';
import { api,qUrl,storyUrl,type Fields,type Item } from './lab';
import { Arrow,Form,TextArea } from './ui';

export function Publish({items,refresh}:{items:Item[];refresh:()=>Promise<void>}) {
  const topicId=new URLSearchParams(location.search).get('topic');
  const initial=items.find(p=>p.id===topicId&&p.scope==='public'&&!p.parent)?.id;
  const [kind,setKind]=useState(initial?'核心观点':'开放问题');
  const [selected,setSelected]=useState(initial||'');
  const [file,setFile]=useState<File>();
  const [src,setSrc]=useState('');
  const [url,setUrl]=useState('');
  const [uploaded,setUploaded]=useState('');
  const [issuing,setIssuing]=useState(false);
  const [notice,setNotice]=useState('');
  const [revision,revise]=useState(0);
  useEffect(()=>{
    if (!file) {setSrc('');return;}
    const blob=URL.createObjectURL(file);
    setSrc(blob);
    return ()=>URL.revokeObjectURL(blob);
  },[file]);
  const questions=items.filter(p=>!p.parent && p.scope==='public');
  const topic=kind==='开放问题',reply=kind==='回应',video=kind==='视频';
  async function submit(v:Fields) {
    setIssuing(true);setUrl('');
    try {
      if (topic||reply) {
        const item=await api<{id:string}>('admin/post',{...v,consent:true});
        if (topic&&v.pin) await api('admin/review',{action:'pin',id:item.id});
        setUrl(qUrl(v.parent||item.id));
      } else {
        let film=uploaded;
        if (video&&!film) {
          if (!file || file.size>256*1024*1024) throw Error('请选用不超过 256 MB 的 MP4。');
          setNotice('视频上传中，请勿关掉这个页面。');
          film=(await api<{film:string}>('admin/upload',file)).film;
          setUploaded(film);
        }
        const story=await api<{id:string}>('admin/publish',{...v,kind,film:video?film:undefined,question:selected==='new'?'':selected});
        setUrl(storyUrl(story.id));
      }
      revise(n=>n+1);setFile(undefined);setUploaded('');setSelected('');
      await refresh();
      requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'instant'}));
    } finally {setIssuing(false);setNotice('');}
  }
  return <section class="stack">
    {url&&<div role="status" class="notice">已发布。<a class="link" href={url}>查看内容 <Arrow/></a></div>}
    <label class="field">发布类型
      <select disabled={issuing} value={kind} onChange={e=>{setKind(e.currentTarget.value);setUrl('');}}>
        {['开放问题','回应',...storyKinds].map(v=><option key={v}>{v}</option>)}
      </select>
    </label>
    <Form key={revision} submit={submit} label="确认发布" waiting={notice||'发布中…'}>
      {reply?<label class="field">要回应的问题<select name="parent" required>
        <option value="">选择公开问题</option>{questions.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
      </select></label>:
        <label class="field">{topic?'问题':'标题'}<input name="title" required minLength={topic?5:3} maxLength={topic?70:90}/></label>}
      {topic&&<label class="field">主题<input name="tag" placeholder="例如 AI 产品" maxLength={16}/></label>}
      {reply&&<label class="field">回应类型<select name="tag">{kinds.map(k=><option key={k}>{k}</option>)}</select></label>}
      {video&&<>
        <label class="field">本地 MP4 · 最大 256 MB
          <input type="file" name="video" accept="video/mp4,.mp4" required={!file} disabled={issuing} onChange={e=>{
            setFile(e.currentTarget.files?.[0]);setUploaded('');
          }}/>
        </label>
        {src&&<video class="upload" controls playsInline src={src} aria-label="发布前预览"/>}
        <p class="small muted">请先确认浏览器能播放画面和声音。建议使用 H.264 视频、AAC 音频，将字幕压入画面。服务端不转码。</p>
      </>}
      {!topic&&!reply&&<TextArea name="intro" label="简介" rows={2} max={220}/>}
      <TextArea name="body" label={topic?'背景和你想听的经历':reply?'你的回应':video?'补充说明或文稿（选填）':'正文 · 纯文字，空一行分段'}
        max={topic||reply?800:20000} min={video?0:topic||reply?5:10} rows={video?4:topic||reply?5:12} optional={video}/>
      {topic&&<label class="check"><input type="checkbox" name="pin"/>放在首页首位</label>}
      {!topic&&!reply&&<>
        <p class="small muted">个人 Agent 能读到简介。正文首段有 10 到 220 字时，也会原样收进公开简报。可以用它讲一次具体的尝试。</p>
        <label class="field">关联讨论<select value={selected} onChange={e=>setSelected(e.currentTarget.value)}>
          <option value="">不关联</option><option value="new">同时发起一道新问题</option>
          {questions.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
        </select></label>
        {selected==='new'&&<><label class="field">讨论标题<input required name="ask" minLength={5} maxLength={70}/></label>
          <TextArea label="你希望读者回答什么？" name="invitation" rows={3}/></>}
      </>}
      <label class="check"><input required type="checkbox" name="reviewed"/>我已核对内容和授权，可以公开发布。</label>
    </Form>
  </section>;
}
