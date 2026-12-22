// Local handoff for the operator. Only runtime/ belongs on a server.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { signature } from '../src/utils/brand.mjs';

const runtime = readFileSync('release/current.txt','utf8').trim();
if (!/^jinqiu-lab-[a-f0-9]{12}\.tar\.gz$/u.test(runtime)) throw Error('请先生成有效的运行包。');
const base='jinqiu-lab/';
const files=Object.create(null);
const sum=data=>createHash('sha256').update(data).digest('hex');
function add(path, data, mode=0o644) {
  if (files[base+path] || posix.normalize(path)!==path || /[\\\r\n]|^\//u.test(path)) throw Error('文件路径异常。');
  files[base+path]=[data,{os:3,attrs:((0o100000|mode)<<16)>>>0,level:/\.(gz|mp4|webp|jpg|png)$/ui.test(path)?0:6}];
}
function read(path) {
  if (!lstatSync(path).isFile()) throw Error('打包仅接受普通文件 '+path);
  return readFileSync(path);
}
const templates=new Set(['deploy/.env.deploy.example','deploy/.env.talk.example','deploy/site.env.example']);
const formats={
  server:/\.mjs$/u, tests:/\.mjs$/u, scripts:/\.(?:js|mjs|css)$/u,
  src:/\.(?:astro|md|mjs|js|ts|tsx|css|json|svg|woff2)$/u,
  public:/\.(?:svg|webp|png|avif|jpe?g|gif|mp4|webm|woff2?|html|css|js|mjs|json|txt|md|ico|vtt|wasm)$/iu,
  docs:/^(?:community|operator|operations|deploy|lines)\.(?:md|html)$/u,
  deploy:/^(?:DEPLOY\.md|[a-z-]+\.mjs|deploy\.sh|jinqiu-lab\.service|jinqiu-lab-backup\.(?:service|timer)|(?:talk\.)?nginx\.conf\.example)$/u,
};
function gather(root,folder=root) {
  if (!lstatSync(folder).isDirectory()) throw Error('目录异常 '+folder);
  for (const file of readdirSync(folder,{withFileTypes:true})) {
    const path=posix.join(folder,file.name);
    if (file.isSymbolicLink()) throw Error('不打包软链接 '+path);
    if (templates.has(path)) {
      const template=read(path);
      if (/^\s*(?:export\s+)?(?:SMTP_(?:USER|PASS|FROM|HOST)|JOEY_ADMIN_HASH|JOEY_BOOKING_URL|JOEY_GGUF|AI_API_(?:BASE_URL|KEY|MODEL)|LAB_[A-Z_]+)\s*=[^\r\n]+/mu.test(template.toString())) throw Error('请恢复空白示例配置。');
      add('source/'+path,template);
    } else if (!file.name.startsWith('.')) {
      if (file.isDirectory()) gather(root,path);
      else if (!formats[root].test(file.name)) throw Error('请核对文件是否适合交付 '+path);
      else add('source/'+path,read(path),path==='deploy/deploy.sh'?0o755:0o644);
    }
  }
}
for (const root of Object.keys(formats)) gather(root);
for (const name of ['.gitignore','package.json','package-lock.json','tsconfig.json','astro.config.mjs','README.md'])
  add('source/'+name,read(name));
for (const name of ['community','operator','operations','deploy','lines']) add(name+'.html',read('docs/'+name+'.html'));
const archive=read(join('release',runtime)),check=read(join('release',runtime+'.sha256'));
const hash=sum(archive);
if (runtime!=='jinqiu-lab-'+hash.slice(0,12)+'.tar.gz' || check.toString().trim()!==hash+'  '+runtime)
  throw Error('部署包校验失败。');
add('runtime/'+runtime,archive);
add('runtime/'+runtime+'.sha256',check);
add('README.md',strToU8('# '+signature+'\n\n'+[
  '这是一套独立社区的本地交付文件。请先解压。五份 HTML 可以离线阅读。',
  '- [标语试读](lines.html) 可以并排看候选句，首页仍是暂用版本。\n- 先看 [社区方案](community.html)，试算十次介绍后是否值得扩大范围。\n- 开始接待来访者时，打开 [首期运营手册](operator.html)。\n- 筹备活动、筛选报名和安排单独交流，打开 [每月见面与一对一](operations.html)。\n- 部署前读 [上线与恢复](deploy.html)。正式服务器只需要 runtime 里的压缩包和校验文件。',
  '如需改版，完整源码、测试和可编辑文档都在 source。请从 [源码说明](source/README.md) 开始。不要把整个交付包放到公开目录。',
  '没有附带成员资料、来信、管理员密钥、语言模型或个人配置。新站从空白成员库开始。'
].join('\n\n')+'\n'));
const target='release/jinqiu-lab-kit.zip';
const data=zipSync(files);
writeFileSync(target+'.part',data,{mode:0o600});
renameSync(target+'.part',target);
writeFileSync(target+'.sha256.part',sum(data)+'  jinqiu-lab-kit.zip\n');
renameSync(target+'.sha256.part',target+'.sha256');
console.log('完整交付包 '+target+' · '+Object.keys(files).length+' 个文件，含 '+runtime);
