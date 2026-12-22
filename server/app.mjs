import { localModel } from './model.mjs';
import { createTalkApi } from './api.mjs';
import { crossOriginReader } from './community/reading.mjs';
import { createCommunity } from './community/api.mjs';
import { settings } from './storage.mjs';

export function createApp(env=settings(),opts={}) {
  const model=opts.model || localModel(env);
  const community=createCommunity(env,{...opts,model});
  const talk=createTalkApi(env,model,{demo:opts.demo});
  function handle(req,res,next) {
    if (!req.headers.host || (env.PUBLIC_SITE_URL && req.headers.host!==new URL(env.PUBLIC_SITE_URL).host)) {
      res.writeHead(421).end(); return;
    }
    if (env.PUBLIC_SITE_URL && req.url.startsWith('/api/') && req.headers.origin && req.headers.origin!==env.PUBLIC_SITE_URL && !crossOriginReader(req,env)) {
      res.writeHead(403,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify({error:'请在本站提交。'})); return;
    }
    return community.handle(req,res,()=>talk.handle(req,res,()=>{
      if (req.url.startsWith('/api/')) { res.writeHead(404).end(); return; }
      next();
    }));
  }
  function close() { community.close(); talk.close(); }
  return {handle,close,publicIndex:community.publicIndex,maintenance:community.maintenance};
}
