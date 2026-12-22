import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const readJson=path=>JSON.parse(readFileSync(path,'utf8'));
const pkg=readJson('package.json');
const node=(file,...args)=>execFileSync(process.execPath,[file,...args],{stdio:'inherit'});
const output='release';
mkdirSync(output,{recursive:true});
// Keep the build inside the checkout, independent of Astro's shared .astro cache.
const staging=mkdtempSync(join(output,'stage-'));
const base=join(staging,'jinqiu-lab');
const dist=join(base,'dist');
const filter=src=>!['.DS_Store','.bin','.git','node_modules/.cache'].includes(basename(src)) && !basename(src).startsWith('._');
const copy=path=>cpSync(path,join(base,path),{recursive:true,filter});
const sum=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
function verify(dir) {
  for(const f of readdirSync(dir,{withFileTypes:true})) {
    if(f.isSymbolicLink() || /^\.|\.test\.|\.gguf$|\.sqlite|\.pem$|\.env$|^administrator\.hash$|^joey-talk-|^\.env/u.test(f.name))
      throw Error('打包检查发现不应公开的文件，请检查构建目录。');
    if(f.isDirectory())verify(join(dir,f.name));
  }
}
function atomic(path,text) {
  writeFileSync(path+'.tmp',text);
  renameSync(path+'.tmp',path);
}
try {
  const template=readFileSync('deploy/site.env.example','utf8');
  if (/^\s*(?:export\s+)?(?:SMTP_(?:USER|PASS|FROM|HOST)|JOEY_ADMIN_HASH|JOEY_BOOKING_URL|JOEY_GGUF|AI_API_(?:BASE_URL|KEY|MODEL)|LAB_[A-Z_]+)\s*=[^\r\n]+/mu.test(template))
    throw Error('部署示例中含有本机或平台配置。请先恢复空白示例。');
  execFileSync('npm',['run','build','--','--outDir',dist],{stdio:'inherit',env:{...process.env,PUBLIC_SITE_URL:'https://community.invalid'}});
  node('deploy/check-resources.mjs',dist);
  for(const file of ['src/utils/brand.mjs','src/utils/community.mjs','src/utils/discovery.mjs','deploy/site.env.example','deploy/nginx.conf.example',
    'deploy/jinqiu-lab.service','deploy/jinqiu-lab-backup.service','deploy/jinqiu-lab-backup.timer',
    'deploy/DEPLOY.md','docs/operator.md','docs/operations.md']) copy(file);
  for(const directory of ['server','server/community']) {
    for(const f of readdirSync(directory)) if(f.endsWith('.mjs')&&!f.endsWith('.test.mjs')) copy(join(directory,f));
  }
  const dependencies={};
  for(const name of ['sirv','@polka/url','mrmime','totalist','nodemailer']) {
    const path='node_modules/'+name;
    const info=readJson(path+'/package.json');
    dependencies[name]=info.version;
    copy(path);
  }
  const scripts=Object.fromEntries(['start','preview','admin:key','backup','verify:backup','restore','inbox'].map(k=>[k,pkg.scripts[k]]));
  writeFileSync(join(base,'package.json'),JSON.stringify({name:'jinqiu-lab-runtime',version:pkg.version,private:true,
    type:'module',engines:pkg.engines,scripts,dependencies},null,2)+'\n');
  verify(base);
  const temp=join(staging,'package.tar.gz');
  execFileSync('tar',['-czf',temp,'-C',staging,'jinqiu-lab'],{env:{...process.env,COPYFILE_DISABLE:'1',COPY_EXTENDED_ATTRIBUTES_DISABLE:'1'}});
  const sha=sum(temp);
  const file='jinqiu-lab-'+sha.slice(0,12)+'.tar.gz';
  const target=join(output,file);
  if(!existsSync(target))renameSync(temp,target);
  if(sum(target)!==sha)throw Error('归档校验失败。');
  atomic(target+'.sha256',sha+'  '+file+'\n');
  atomic(join(output,'current.txt'),file+'\n');
  console.log('本地可迁移包 '+target);
} finally {
  // Only the private staging folder created above is temporary.
  rmSync(staging,{recursive:true,force:true});
}
