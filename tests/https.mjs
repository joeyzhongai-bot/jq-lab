// Optional full archive + nginx + HTTPS acceptance, with a temporary certificate on loopback only.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { get } from 'node:https';
import assert from 'node:assert/strict';

const pkg=readFileSync('release/current.txt','utf8').trim();
assert.match(pkg,/^jinqiu-lab-[a-f\d]{12}\.tar\.gz$/u);
const dir=mkdtempSync(join(tmpdir(),'jq-tls-'));
const root=join(dir,'jinqiu-lab'),nginx=process.env.NGINX_BIN||'nginx',openssl=process.env.OPENSSL_BIN||'openssl';
const cert=join(dir,'cert.pem'),key=join(dir,'key.pem');
const children=[];
async function port(){
  const server=createServer();
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const n=server.address().port;
  server.close();await once(server,'close');return n;
}
const up=(bin,args,opts={})=>{
  const p=spawn(bin,args,{stdio:['ignore','ignore','inherit'],...opts});
  children.push(p);return p;
};
async function ready(url) {
  for (let n=0;n<48;n++) {
    if(children.some(p=>p.exitCode!==null))throw Error('测试服务已退出。');
    const ok=await new Promise(res=>{
      const req=get(url+'/.well-known/agent-card.json',{ca:readFileSync(cert),agent:false,timeout:1200},r=>{
        let data='';r.on('data',b=>data+=String(b));
        r.on('end',()=>res(r.statusCode===200 && data.includes(url+'/api/a2a')));
      });
      req.on('timeout',()=>req.destroy());req.on('error',()=>res(false));
    });
    if(ok)return;
    await delay(100);
  }
  throw Error('临时 HTTPS 服务未能就绪。');
}
try {
  const [http,tlsPort,api]=await Promise.all([port(),port(),port()]);
  execFileSync('tar',['-xzf',resolve('release',pkg),'-C',dir]);
  const addr='127.0.0.1',url='https://'+addr+':'+tlsPort;
  const env={PATH:process.env.PATH,HOME:dir,JOEY_DATA_DIR:join(dir,'data'),JOEY_TRUST_PROXY:'1',PUBLIC_SITE_URL:url,JOEY_PORT:String(api),NODE_ENV:'production'};
  const secret=execFileSync(process.execPath,['server/admin-key.mjs'],{cwd:root,env,encoding:'utf8',stdio:'pipe'}).trim().split('\n').at(-1);
  execFileSync(openssl,['req','-new','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=127.0.0.1',
    '-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'pipe'});
  mkdirSync(join(dir,'logs'));
  const source=readFileSync(join(root,'deploy/nginx.conf.example'),'utf8');
  const live=source.replace('/etc/letsencrypt/live/lab.example.org/fullchain.pem','"'+cert+'"')
    .replace('/etc/letsencrypt/live/lab.example.org/privkey.pem','"'+key+'"')
    .replaceAll('lab.example.org',addr)
    .replace('listen 80;','listen '+addr+':'+http+';')
    .replace('listen 443 ssl;','listen '+addr+':'+tlsPort+' ssl;')
    .replace('proxy_set_header Host $host;', 'proxy_set_header Host $http_host;')
    .replace('127.0.0.1:4379',addr+':'+api)
    .replace('https://'+addr+'$request_uri','https://'+addr+':'+tlsPort+'$request_uri');
  const conf=join(dir,'nginx.conf');
  writeFileSync(conf,'daemon off; master_process off; error_log logs/error.log; events { worker_connections 128; } http {\n'+live+'\n}');
  const flags=['-p',dir+'/','-c',conf];
  execFileSync(nginx,[...flags,'-t'],{stdio:'inherit'});
  const server=up(process.execPath,['server/index.mjs','--site'],{cwd:root,env,stdio:['ignore','pipe','inherit']});
  await once(server.stdout,'data');
  up(nginx,flags,{cwd:dir});
  await ready(url);
  const redirect=await fetch('http://'+addr+':'+http+'/questions/?q=film',{redirect:'manual'});
  assert.equal(redirect.status,301);assert.equal(redirect.headers.get('location'),url+'/questions/?q=film');
  const args=['--webkit','--discovery-only'].filter(k=>process.argv.includes(k));
  const test=up(process.execPath,['tests/community-flow.mjs',...args],{
    env:{...process.env,LAB_HTTPS_TEST_ORIGIN:url,LAB_FIXTURE_DATA:join(dir,'data'),LAB_FIXTURE_KEY:secret,LAB_TEST_DIST:join(root,'dist'),NODE_EXTRA_CA_CERTS:cert},
    stdio:'inherit',
  });
  assert.equal((await once(test,'exit'))[0],0);
  console.log('通过 · 临时 TLS 证书、本机 Nginx、HTTPS 重定向与正式包浏览器流程');
} finally {
  for(const child of children.reverse())if(child.exitCode===null && child.signalCode===null){
    const done=once(child,'exit');child.kill('SIGTERM');await done;
  }
  rmSync(dir,{recursive:true,force:true});
}
