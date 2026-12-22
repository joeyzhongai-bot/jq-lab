import { documents } from './documents.mjs';
import { brandName } from '../src/utils/brand.mjs';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { networkInterfaces, homedir } from 'node:os';
import { parseArgs,parseEnv } from 'node:util';
import { createApp } from './app.mjs';
import { settings } from './storage.mjs';
import { privateRoot } from './community/database.mjs';

const { values } = parseArgs({ options: {
  preview: { type: 'boolean' }, demo: {type:'boolean'}, site:{type:'boolean'}, 'local-ai':{type:'boolean'},
  host: { type: 'string' }, port: { type: 'string' }, dist:{type:'string'},
} });
process.umask(0o077);
const demo = !!values.demo;
const preview = !!values.preview || demo;
const demoAI=!!values['local-ai'];
if (demoAI && !demo) throw Error('--local-ai 仅用于独立的手机演示。');
const env=demo?{JOEY_DATA_DIR:process.env.JOEY_DEMO_DIR || join(homedir(),'.joey-lab',demoAI?'demo-ai':'demo')} : settings();
if (demo) env.JOEY_INBOX=join(env.JOEY_DATA_DIR,'letters');
if (demoAI) {
  // Do not load the normal inbox, administrator key, integrations or proxy settings into the LAN demo.
  const local=existsSync('.env.talk.local')?parseEnv(readFileSync('.env.talk.local','utf8')):{};
  for(const name of ['JOEY_GGUF','JOEY_LLAMA_BIN'])env[name]=process.env[name]??local[name];
  if(!env.JOEY_GGUF||!existsSync(env.JOEY_GGUF))throw Error('请先配置可用的本机 JOEY_GGUF 模型文件，或运行 npm run phone 体验预设问题。');
}
if (preview && !demo && values.host && !['127.0.0.1','::1','localhost'].includes(values.host))
  throw Error('带私人资料的本机预览只允许回环地址。手机演示请用 npm run phone。');
const root=values.dist || 'dist';
const port=Number(values.port || (preview?(demo?4378:4321):env.JOEY_PORT||4379));
const host=demo?'0.0.0.0':preview?values.host ||'127.0.0.1':'127.0.0.1';
const networks=Object.values(networkInterfaces()).flat().filter(n=>n.family==='IPv4' && !n.internal &&
  /^(?:10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/u.test(n.address));
if (!preview && values.site) {
  const origin=new URL(env.PUBLIC_SITE_URL || 'http://localhost');
  if (origin.protocol!=='https:' || env.PUBLIC_SITE_URL!==origin.origin || /(?:\.invalid|\.test|^localhost|^example\.com)$/iu.test(origin.hostname)) {
    throw Error('请先设置 PUBLIC_SITE_URL 为正式 HTTPS 站点的来源地址，末尾不带斜杠。');
  }
  const pass=join(privateRoot(env),'administrator.hash');
  if (!/^[a-f0-9]{64}$/u.test(env.JOEY_ADMIN_HASH || (existsSync(pass)?readFileSync(pass,'utf8').trim():''))) throw Error('请先运行 npm run admin:key。');
}
const catalog=join(root,'reading.json');
const reading=(preview || values.site) && existsSync(catalog)?JSON.parse(readFileSync(catalog,'utf8')):[];
const app=createApp(env,{preview,demo,reading});
let serve;
if (preview || values.site) {
  const {default:sirv}=await import('sirv');
  const doc=documents(root,env.PUBLIC_SITE_URL,app.publicIndex,preview);
  const assets=sirv(root,{dev:preview,extensions:[],onNoMatch:(req,res)=>doc(req,res,true)});
  serve=(req,res)=>{
    try {
      if (doc(req,res)) return;
      const path=req.url.split('?')[0];
      let name;
      try { name=decodeURIComponent(path); } catch { return doc(req,res,true); }
      if (/(?:^|\/)\.{1,2}(?:\/|$)|\.(?:xml|html?)$|[\\\0]|\/$/iu.test(name)) return doc(req,res,true);
      assets(req,res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  };
}
const ipNumber=ip=>ip.split('.').reduce((n,b)=>(n<<8)+Number(b),0);
const allowed=new Set(['localhost','127.0.0.1','[::1]',...networks.map(n=>n.address)]);
const server=createServer((req,res)=>{
  const client=req.socket.remoteAddress;
  if (preview && (!allowed.has(req.headers.host?.replace(/:\d+$/u,'')) ||
      (demo && client!=='127.0.0.1' && !networks.some(n=>
        (ipNumber(client)&ipNumber(n.netmask))===(ipNumber(n.address)&ipNumber(n.netmask)))))) {
    res.writeHead(403).end(); return;
  }
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if (!req.url.startsWith('/experiments/')) res.setHeader('X-Frame-Options','DENY');
  if (preview) res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('Cache-Control',!preview && req.url.startsWith('/_astro/')?'public,max-age=31536000,immutable':'no-cache');
  app.handle(req,res,()=>{
    if (serve && ['GET','HEAD'].includes(req.method)) return serve(req,res);
    res.writeHead(404).end();
  });
});
server.requestTimeout=15*60*1000;
server.headersTimeout=15000;
server.listen(port,host,()=>{
  console.log(brandName+'  http://'+(demo?'127.0.0.1':host)+':'+server.address().port+'/');
  if (demo) for(const n of networks) console.log((demoAI?'本机 AI 初聊':'同一局域网内的独立演示')+'  http://'+n.address+':'+server.address().port+(demoAI?'/talk/':'/'));
});
function stop() { server.close(()=>app.close()); }
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
