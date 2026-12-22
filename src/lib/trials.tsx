import { useState } from 'preact/hooks';
import { firstStep,roles } from '../utils/community.mjs';
import { api,qUrl,via,when,type Item,type Personal,type Trial } from './lab';
import { returnCalendar } from './meeting';
import { Action, Arrow, Form, TextArea } from './ui';
import { RecoveryCard } from './recovery';

type Reload=()=>Promise<void>;
export function GuestIdentity(){
  return <div class="twins">
    <label class="field">怎么称呼你<input name="name" maxLength={18} required autoComplete="nickname" placeholder="可用昵称"/></label>
    <label class="field">你当前的身份<select name="role">{roles.map(r=><option key={r}>{r}</option>)}</select></label>
  </div>;
}
export function TryForm({question,me,watch=false,done}:{question:Item;me:Personal;watch?:boolean;done:()=>Promise<void>}) {
  const [blocked,warn]=useState(false);
  if(blocked)return <p class="error" role="alert">已保存，但浏览器未记住身份。请使用允许本站 Cookie 的浏览器。</p>;
  return <Form label={watch?'有新回应时提醒我':'七天后提醒我'} after={<a href="/rules/" class="link">隐私说明</a>} submit={async v=>{
    const request={...v,topic:question.id,via:via(),consent:v.consent==='on'};
    if(watch)await api('watch',{...request,follow:true});
    else await api('trial',{...request,action:'start'});
    if(!me.member && !(await api<Personal>('status')).member){warn(true);return;}
    await done();
  }}>
    {!watch&&<TextArea label="这周我打算" name="plan" rows={2} min={5} max={160} initial={firstStep(question.id,question.title)}/>}
    {!me.member&&<GuestIdentity/>}
    {!me.member&&<p class="small muted">这个浏览器会记住你 90 天。主持人能看到你的称呼、身份和参与方式。</p>}
    <label class="check"><input type="checkbox" required name="consent"/><span>{watch?'同意接收这道题的站内提醒，可随时取消。':'同意保存计划，七天后在「我的」提醒我一次。计划仅自己可见，Agent 读不到。'}</span></label>
  </Form>;
}
export function TrialCard({trial:t,refresh,reply,backup=false}:{trial:Trial;refresh:Reload;reply?:()=>void;backup?:boolean}){
  const finish=async(action:string)=>{await api('trial',{id:t.id,action});await refresh();};
  return <article class="box trial-card">
    <div class="caption"><strong class="identity">{t.ready?'这周试得怎么样？':'试一周'}</strong><span>{when(t.due)} 回顾 · 仅自己可见</span></div>
    {!reply&&<h3><a href={qUrl(t.topic)}>{t.title}</a></h3>}
    <p class="words">{t.plan}</p>
    <div class="actions">
      {reply?<button type="button" class="link" onClick={reply}>带回结果 <Arrow size={16}/></button>:<a class="link" href={qUrl(t.topic)+'#result'}>带回结果 <Arrow size={16}/></a>}
      {!t.ready&&<Action kind="link subdued" run={()=>returnCalendar(t.due)}>存到日历</Action>}
      <Action kind="link subdued" confirm="结束提醒并清除这份计划？不会公开任何文字。" run={()=>finish('finish')}>已试过，暂不公开</Action>
      <Action kind="link subdued" confirm="删除计划和提醒？已导入日历的记录需手动移除。" run={()=>finish('cancel')}>取消尝试</Action>
    </div>
    {reply&&<RecoveryCard hasCode={!backup} refresh={refresh}/>}
  </article>;
}
