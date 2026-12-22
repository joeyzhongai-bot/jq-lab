import {sections} from '../site.config';
import { brandName } from '../utils/brand.mjs';
import { displayStoryKind } from '../utils/community.mjs';
import {render} from 'preact';
import {useEffect} from 'preact/hooks';
import {param,useResource,when,qUrl,type Story,storyUrl} from './lab';
import {Back,Copy,Arrow,Loading} from './ui';
function Article() {
  const item=useResource<{story:Story}>('stories?id='+encodeURIComponent(param('id')||'missing'));
  const s=item.data?.story;
  useEffect(()=>{if(s)document.title=s.title+' · '+brandName;},[s]);
  return <>
    <Back href="/insights/">{sections.insights.label}</Back>
    {!s?<Loading {...item}/>:<article class="stack">
      <div class="caption"><b class="identity">{displayStoryKind(s.kind)}</b><span>{brandName}</span><time>{when(s.created)}</time></div>
      <h1 class="topic-title">{s.title}</h1>
      <p class="muted">{s.intro}</p>
      {s.film&&<video style={{width:'100%',maxHeight:'70svh',background:'#111a2a',borderRadius:10}} src={'/api/lab/media/'+s.film} playsInline controls preload="metadata" aria-label={s.title}/>}
      {s.body.split(/\n{2,}/).map((p,i)=><p class="words" key={i}>{p}</p>)}
      {s.question&&<section class="notice spaced"><span class="kicker">相关讨论</span><h3>{s.topic}</h3>
        <a class="link" href={qUrl(s.question)}>说说我的看法 <Arrow/></a>
      </section>}
      <div class="actions rule spaced"><Copy label="分享" text={location.origin+storyUrl(s.id)} share/>
        <a class="link" href="/community/">提出新问题 <Arrow/></a>
      </div>
    </article>}
  </>;
}
export function mountStory(){render(<Article/>,document.getElementById('story')!);}
