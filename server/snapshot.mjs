// node server/snapshot.mjs backup NEW_FOLDER | verify SNAPSHOT | restore SNAPSHOT NEW_FOLDER | scheduled ROOT
import { backup, DatabaseSync } from 'node:sqlite';
import { chmodSync, constants, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve, dirname, basename, sep } from 'node:path';
import { privateRoot } from './community/database.mjs';
import { letterRoot, retentionDays, settings } from './storage.mjs';

process.umask(0o077);
const usage='用法：backup <新目录> | verify <备份目录> | restore <备份目录> <新目录> | scheduled <私有备份根目录>';
function demand(ok,msg) { if(!ok) throw Error(msg); }
const letterPattern=/^joey-talk-[0-9a-f-]{36}\.json$/u;
const allowed=/^(?:lab\.sqlite|media\/[0-9a-f]{24}\.mp4|letters\/joey-talk-[0-9a-f-]{36}\.json)$/u;
function checkPath(path) {
  const cwd=realpathSync(process.cwd());
  demand(![cwd,sep,homedir()].includes(path) && !path.startsWith(cwd+sep),'请使用网站目录之外的私有路径。');
}
function temporary(path,current) {
  checkPath(path);
  demand(!existsSync(path),'目的地已经存在，请用一个新目录。');
  mkdirSync(dirname(path),{mode:0o700,recursive:true});
  const real=join(realpathSync(dirname(path)),basename(path));
  checkPath(real);
  if (current) demand(!real.startsWith(realpathSync(current)+sep),'请把目标目录放在来源目录之外。');
  const temp=mkdtempSync(real+'.partial-');
  mkdirSync(join(temp,'media')); mkdirSync(join(temp,'letters'));
  return temp;
}
function copy(source,dest,name) {
  demand(allowed.test(name),'文件类型不符合预期。');
  const file=join(source,name);
  demand(lstatSync(file).isFile() && realpathSync(file)===join(realpathSync(source),name),'请检查文件与目录权限。');
  copyFileSync(file,join(dest,name),constants.COPYFILE_EXCL);
  chmodSync(join(dest,name),0o600);
}
async function sum(dir,file) {
  demand(allowed.test(file),'备份文件名无效。');
  const path=join(dir,file);
  demand(lstatSync(path).isFile() && realpathSync(path)===join(realpathSync(dir),file),'备份文件异常。');
  const hash=createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
function inspect(path) {
  const db=new DatabaseSync(join(path,'lab.sqlite'),{readOnly:true});
  try {
    demand(db.prepare('PRAGMA quick_check').get().quick_check==='ok' &&
      !db.prepare('PRAGMA foreign_key_check').get(),'SQLite 校验未通过。');
    demand(db.prepare('PRAGMA user_version').get().user_version===1,'备份版本不匹配。');
    return db.prepare('SELECT DISTINCT film FROM stories WHERE film IS NOT NULL').all().map(r=>'media/'+r.film+'.mp4');
  } finally {db.close();}
}
async function verify(dir) {
  checkPath(realpathSync(dir));
  const file=join(dir,'manifest.json');
  demand(lstatSync(file).isFile(),'没有找到备份清单。');
  const manifest=JSON.parse(readFileSync(file,'utf8'));
  demand(manifest.version===1 && manifest.files?.['lab.sqlite'],'备份清单无效。');
  for (const [file,sha] of Object.entries(manifest.files)) demand(await sum(dir,file)===sha,'文件校验失败，备份可能不完整。');
  for (const media of inspect(dir)) demand(Object.hasOwn(manifest.files,media),'缺少已发布的视频。');
  return manifest;
}
async function snapshot(dest,env,drill=false) {
  const source=privateRoot(env);
  const letters=letterRoot(env);
  const sqlite=join(source,'lab.sqlite');
  demand(existsSync(sqlite) && lstatSync(sqlite).isFile(),'没有可备份的社区数据库。');
  const tmp=temporary(dest,source);
  const db=new DatabaseSync(sqlite,{readOnly:true});
  const path=join(tmp,'lab.sqlite');
  try { await backup(db,path); } finally { db.close(); }
  // Work on a copy only. No admin secret, Agent grants, temporary model session or draft upload.
  const cloned=new DatabaseSync(path);
  try {
    cloned.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; DELETE FROM grants;');
    // A restored copy cannot resume external writes without a fresh decision.
    if(cloned.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meet_mirror'").get())
      cloned.exec("UPDATE meet_mirror SET state='off' WHERE state IN ('working','on')");
    cloned.exec('VACUUM;');
  }
  finally { cloned.close(); }
  const names=['lab.sqlite'];
  for(const file of inspect(tmp)) {copy(source,tmp,file);names.push(file);}
  const deadline=Date.now()-retentionDays*86400000;
  if(existsSync(letters)) for (const f of readdirSync(letters,{withFileTypes:true})) {
    if(!f.isFile() || !letterPattern.test(f.name)) continue;
    const src=join(letters,f.name);
    const data=JSON.parse(readFileSync(src,'utf8'));
    if(!(Date.parse(data.created)>=deadline))continue;
    const name='letters/'+f.name;
    copyFileSync(src,join(tmp,name),constants.COPYFILE_EXCL);
    chmodSync(join(tmp,name),0o600);
    names.push(name);
  }
  const files={};
  for(const file of names.sort()) files[file]=await sum(tmp,file);
  writeFileSync(join(tmp,'manifest.json'),JSON.stringify({version:1,created:new Date().toISOString(),files},null,2)+'\n',{flag:'wx'});
  if (drill) {
    // Test the actual restore path before publishing the snapshot. Clean up
    // only this invocation's scratch directory, never an existing backup.
    const scratch=mkdtempSync(join(dirname(tmp),'.restore-check-'));
    try { await restore(tmp,join(scratch,'data')); }
    finally { rmSync(scratch,{recursive:true,force:true}); }
  } else await verify(tmp);
  demand(!existsSync(dest),'目标目录已被占用。');
  renameSync(tmp,dest);
}
async function restore(src,dest) {
  const {files}=await verify(src);
  const tmp=temporary(dest,src);
  for(const [name,sha] of Object.entries(files)) {
    copy(src,tmp,name);
    demand(await sum(tmp,name)===sha,'恢复文件校验未通过。');
  }
  inspect(tmp);
  demand(!existsSync(dest),'目标目录已被占用。');
  renameSync(tmp,dest);
}
async function scheduled(root) {
  const env=process.env;
  demand(env.JOEY_DATA_DIR && existsSync(join(env.JOEY_DATA_DIR,'lab.sqlite')),'请指定已有数据库的 JOEY_DATA_DIR。');
  const folder=lstatSync(root);
  demand(folder.isDirectory() && (folder.mode & 0o077)===0,'请先准备仅服务账号可访问的私有备份目录。');
  const dir=realpathSync(root);
  checkPath(dir);
  const letters=letterRoot(env);
  if (existsSync(letters)) {
    const inbox=realpathSync(letters);
    demand(dir!==inbox && !dir.startsWith(inbox+sep),'备份目录不能放在收件箱中。');
  }
  const stamp=new Date().toISOString().replace(/[-:.]/gu,'');
  const dest=join(dir,'jinqiu-'+stamp+'-'+randomUUID());
  await snapshot(dest,env,true);
  console.log('备份和恢复核验通过 '+dest);
}
const [action,file,destination,extra]=process.argv.slice(2);
demand(file&&!extra,usage);
if (action==='scheduled'&&!destination) await scheduled(resolve(file));
else if(action==='backup'&&!destination) {
  await snapshot(resolve(file),settings());
  console.log('已备份并校验。请将备份按私有数据保管。');
}
else if(action==='verify'&&!destination) {await verify(resolve(file)); console.log('清单、SQLite 和已发布的视频均通过校验。');}
else if(action==='restore'&&destination) {
  await restore(resolve(file),resolve(destination));
  console.log('已恢复到新目录，原数据未改动。请核对删除和撤权记录，设置 JOEY_DATA_DIR，清空 JOEY_INBOX，生成新管理密钥后再接入。');
}
else throw Error(usage);
