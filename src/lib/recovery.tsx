import { useEffect, useRef, useState } from 'preact/hooks';
import { api, HttpError } from './lab';
import { Action, Arrow, Copy } from './ui';
import '../styles/recovery.css';

type Props={hasCode:boolean;settings?:boolean;refresh?:()=>Promise<void>};

// Keep the only readable copy in the component. Never put it in a URL or web storage.
export function RecoveryCard({hasCode,settings=false,refresh}:Props) {
  const [code,show]=useState('');
  const [issued,setIssued]=useState(false);
  const [alreadySaved,warn]=useState(false);
  const version=useRef(0);
  const existing=hasCode||issued;
  useEffect(()=>{
    const leave=()=>{version.current++;show('');};
    window.addEventListener('pagehide',leave);
    return ()=>{version.current++;window.removeEventListener('pagehide',leave);};
  },[]);
  async function generate(){
    const request=version.current;
    try {
      const result=await api<{code:string}>('code',{onlyIfMissing:!settings||!existing});
      if(request!==version.current)return;
      setIssued(true);
      show(result.code);
      await refresh?.();
    } catch(e) {
      if(e instanceof HttpError&&e.status===409){
        warn(true);
        await refresh?.();
      }
      throw e;
    }
  }
  if(code)return <div class="save-recovery">
    <strong>把找回码存进密码管理器</strong>
    <p class="small">拿到这串码就能查看你的私聊。请勿转发。离开后不再显示。</p>
    <code class="outside" translate={false}>{code}</code>
    <div class="actions">
      <Copy text={code} label="复制找回码" kind="solid"/>
      <button class="link" type="button" onClick={()=>show('')}>已保存，收起</button>
    </div>
  </div>;
  if(!settings&&alreadySaved)return <p class="small" role="status">找回码已生成。请用之前保存的码，或到<a href="/me/#settings" class="inline">设置</a>里换码。</p>;
  if(!settings&&existing)return null;
  return <div class="save-recovery">
    {!settings&&<strong>换浏览器，也能找回进展</strong>}
    <p class="small">{settings?'换设备或清理浏览器数据后，在「我的」输入找回码。':'登录有效期为 90 天。从微信换到 Safari 或其他浏览器时，在「我的」输入找回码。'}</p>
    <Action key={existing?'rotate':'first'} kind={settings?'outline':'solid'}
      confirm={existing?'换码后旧码立即失效，其他设备会退出。继续换码？':undefined}
      run={generate}>{existing?'重新生成找回码':settings?'生成找回码':<>生成我的找回码 <Arrow/></>}</Action>
  </div>;
}
