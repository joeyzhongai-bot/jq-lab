import {createHmac} from 'node:crypto';
import {Problem,digest,requireThat as check} from './common.mjs';
import {brandName} from '../../src/utils/brand.mjs';

// All destinations are chosen by the server operator. Never use a user-supplied request URL.
export const channels={site:'站内消息',feishu:'飞书群机器人',lark:'本期飞书筹备群',wecom:'企业微信群机器人',customer:'企微客户群任务'};
export function connectors(env,opts={}) {
  const network=opts.channelFetch || fetch;
  const live=!!(env.PUBLIC_SITE_URL && !opts.preview && !opts.demo);
  const app=!!(live && env.LAB_FEISHU_APP_ID && env.LAB_FEISHU_APP_SECRET);
  const lark=app && /^ou_[a-z0-9_-]+$/iu.test(env.LAB_FEISHU_OWNER||'');
  const tableReady=app && /^[a-zA-Z0-9_-]{6,100}$/u.test(env.LAB_FEISHU_BASE_TOKEN||'') &&
    /^tbl[a-zA-Z0-9_-]{3,96}$/u.test(env.LAB_FEISHU_TABLE_ID||'') &&
    /^[\p{L}\p{N} .·_-]{1,32}$/u.test(env.LAB_FEISHU_TABLE_LABEL||'');
  const feishu=live && /^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9_-]{8,}$/u.test(env.LAB_FEISHU_WEBHOOK||'');
  const wecom=live && /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[a-zA-Z0-9_-]{8,}$/u.test(env.LAB_WECOM_WEBHOOK||'');
  const customer=live && !!(env.LAB_WECOM_CORP && env.LAB_WECOM_SECRET && env.LAB_WECOM_SENDER &&
    /^wr[a-zA-Z0-9_-]+$/u.test(env.LAB_WECOM_CHAT||''));
  const available={site:true,feishu,wecom,lark,customer};
  const labels={site:channels.site,lark:channels.lark,feishu:env.LAB_FEISHU_TARGET||'',wecom:env.LAB_WECOM_TARGET||'',customer:env.LAB_WECOM_CUSTOMER_TARGET||''};
  for(const k of ['feishu','wecom','customer']) {
    if (!/^[\p{L}\p{N} .·_-]{1,32}$/u.test(labels[k])) {available[k]=false;labels[k]='';}
  }
  const cache=new Map();
  async function call(url,body,token,method) {
    const res=await network(url,{method:method||(body?'POST':'GET'),redirect:'error',
      signal:AbortSignal.timeout(9000),headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    if(!res.ok) throw Error('channel unavailable');
    return res.json();
  }
  async function access(platform) {
    const item=cache.get(platform);
    if (item && item.until>Date.now()) return item.token;
    const data=platform==='lark'?
      await call('https://accounts.feishu.cn/oauth/v3/token',{grant_type:'client_credentials',
        client_id:env.LAB_FEISHU_APP_ID,client_secret:env.LAB_FEISHU_APP_SECRET}):
      await call('https://qyapi.weixin.qq.com/cgi-bin/gettoken?'+new URLSearchParams({corpid:env.LAB_WECOM_CORP,corpsecret:env.LAB_WECOM_SECRET}));
    if(!data?.access_token)throw new Problem('平台没有签发凭据，请检查应用设置与出口网络。',502);
    const age=Math.min(7200,Number(data.expires_in)||0);
    if(age>180)cache.set(platform,{token:data.access_token,until:Date.now()+(age-120)*1000});
    return data.access_token;
  }
  const ok=v=>{if(!v)throw new Problem('平台没有接受请求，请核对权限、目标群和机器人设置。',502);};
  async function create(e) {
    check(lark,'当前未接入飞书应用机器人。',409);
    const name=brandName+' · '+e.month+' 线下筹备';
    const params=new URLSearchParams({user_id_type:'open_id',set_bot_manager:'true',uuid:'meet-'+e.id});
    const r=await call('https://open.feishu.cn/open-apis/im/v1/chats?'+params,{
      owner_id:env.LAB_FEISHU_OWNER,name,chat_mode:'group',chat_type:'private',membership_approval:'approval_required',
    },await access('lark'));
    ok(r.code===0 && /^oc_[\w-]+$/u.test(r.data?.chat_id||''));
    return {name,chat:r.data.chat_id};
  }
  async function send(channel,text,nonce,chat) {
    check(available[channel] && channel!=='site','请先接入该渠道。',409);
    if (channel==='feishu') {
      const timestamp=String(Math.floor(Date.now()/1000));
      const secret=env.LAB_FEISHU_SIGN;
      const signature=secret?{timestamp,sign:createHmac('sha256',timestamp+'\n'+secret).update('').digest('base64')}:{};
      const data=await call(env.LAB_FEISHU_WEBHOOK,{...signature,msg_type:'text',content:{text}});
      ok(data.code===0 || (data.code===undefined && data.StatusCode===0));
    } else if (channel==='wecom') {
      check(Buffer.byteLength(text)<=2048,'企微机器人消息过长。');
      const data=await call(env.LAB_WECOM_WEBHOOK,{msgtype:'text',text:{content:text}});
      ok(data.errcode===0);
    } else if(channel==='lark') {
      check(chat,'请先创建本期飞书筹备群。',409);
      const data=await call('https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id',{
        receive_id:chat,msg_type:'text',content:JSON.stringify({text}),uuid:nonce,
      },await access('lark'));
      ok(data.code===0 && data.data?.message_id);
    } else if(channel==='customer') {
      const token=await access('wecom');
      const result=await call('https://qyapi.weixin.qq.com/cgi-bin/externalcontact/add_msg_template?access_token='+encodeURIComponent(token),
        {chat_type:'group',chat_id_list:[env.LAB_WECOM_CHAT],sender:env.LAB_WECOM_SENDER,text:{content:text}});
      ok(result.errcode===0 && result.msgid && !result.fail_list?.length);
      return 'approval';
    } else throw new Problem('没有这个渠道。');
    return 'accepted';
  }
  const table=tableReady?{
    label:env.LAB_FEISHU_TABLE_LABEL,
    target:digest(JSON.stringify([env.LAB_FEISHU_APP_ID,env.LAB_FEISHU_BASE_TOKEN,env.LAB_FEISHU_TABLE_ID,env.LAB_FEISHU_TABLE_LABEL])),
    async write(fields,record,nonce) {
      const base='https://open.feishu.cn/open-apis/bitable/v1/apps/'+env.LAB_FEISHU_BASE_TOKEN+'/tables/'+env.LAB_FEISHU_TABLE_ID+'/records';
      const url=record?base+'/'+encodeURIComponent(record):base+'?client_token='+encodeURIComponent(nonce);
      const res=await call(url,{fields},await access('lark'),record?'PUT':'POST');
      const saved=res.data?.record?.record_id;
      ok(res.code===0 && /^rec[\w-]+$/u.test(saved||'') && (!record||record===saved));
      return saved;
    }
  }:null;
  return {available,labels,create,send,table};
}
