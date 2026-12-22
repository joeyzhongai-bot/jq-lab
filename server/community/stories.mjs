import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { id, DAY, pick, ref, requireThat as check, words } from './common.mjs';
import { storyKinds } from '../../src/utils/community.mjs';
import { post } from './posts.mjs';

const MAX = 256 * 1024 * 1024;
const filmName = /^[a-f0-9]{24}$/u;
const filePath=(c,fid)=>join(c.root,'media',fid+'.mp4');

export async function uploadFilm(c,req) {
  check(req.headers['content-type']?.split(';')[0]==='video/mp4','上传文件需要是 MP4 视频。',415);
  check(!req.headers['content-length'] || Number(req.headers['content-length'])<=MAX,'视频不能超过 256 MB。',413);
  const fid=id();
  const dest=filePath(c,fid);
  mkdirSync(join(c.root,'media'),{mode:0o700,recursive:true});
  const temp=dest+'.tmp';
  const handle=await open(temp,'wx',0o600);
  let bytes=0;
  try {
    try {
      for await (const chunk of req) {
        bytes+=chunk.length;
        check(bytes<=MAX,'视频不能超过 256 MB。',413);
        await handle.writeFile(chunk);
      }
      await handle.sync();
    } finally { await handle.close(); }
    const read=await open(temp,'r');
    const header=Buffer.alloc(16);
    try { await read.read(header,0,16,0); }
    finally { await read.close(); }
    check(bytes>32 && header.toString('ascii',4,8)==='ftyp' && header.readUInt32BE()<=bytes,
      '这个文件没有可识别的 MP4 头，请重新导出。',415);
    renameSync(temp,dest);
    return {film:fid};
  } catch(e) {
    if (existsSync(temp)) unlinkSync(temp);
    throw e;
  }
}
export function cleanMedia(c) {
  const base=join(c.root,'media');
  if (!existsSync(base)) return;
  for (const name of readdirSync(base)) {
    const match=name.match(/^([a-f0-9]{24})\.mp4(?:\.tmp)?$/u);
    if (!match || c.one('SELECT 1 FROM stories WHERE film=?',match[1])) continue;
    const path=join(base,name);
    if (statSync(path).mtimeMs<c.now()-DAY) unlinkSync(path);
  }
}
export function play(c,req,res,fid) {
  check(filmName.test(fid) && c.one('SELECT 1 FROM stories WHERE film=?',fid),'找不到这条视频。',404);
  const file=filePath(c,fid);
  check(existsSync(file),'视频暂时无法播放。',404);
  const {size}=statSync(file);
  const range=req.headers.range;
  let start=0,end=size-1;
  if (range) {
    const m=range.match(/^bytes=(\d*)-(\d*)$/u);
    if (m) {
      start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
      end=m[1] && m[2]?Math.min(end,Number(m[2])):end;
    }
    if (!m || !m[1]&&!m[2] || start>end || start>=size) {
      res.writeHead(416,{'Content-Range':'bytes */'+size}).end(); return;
    }
    res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
  }
  res.writeHead(range?206:200,{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':end-start+1});
  if (req.method==='HEAD') { res.end(); return; }
  const stream=createReadStream(file,{start,end});
  res.on('close',()=>stream.destroy());
  stream.on('error',()=>res.destroy()).pipe(res);
}

export function publish(c,d) {
  const kind=pick(d.kind,storyKinds);
  const title=words(d.title,3,90,'标题');
  const intro=words(d.intro,5,220,'简介');
  const body=words(d.body,kind==='视频'?0:10,20000,'正文');
  const film=kind==='视频' ? d.film : null;
  if (kind==='视频') check(typeof film==='string' && filmName.test(film) && existsSync(filePath(c,film)),'请先上传视频。');
  let q=d.question ? ref(d.question) : null;
  if (q) check(c.one("SELECT 1 FROM posts WHERE id=? AND state='live' AND scope='public' AND parent IS NULL",q),'所选问题已撤回。');
  if (d.ask) {
    check(!q,'只需选择一种讨论方式。');
    q=post(c,{title:d.ask,tag:kind,body:d.invitation||intro,consent:true},null).id;
  }
  const sid=id();
  c.run('INSERT INTO stories VALUES(?,?,?,?,?,?,?,?)',sid,kind,title,intro,body,c.now(),film,q);
  return {id:sid};
}
export function unpublish(c,d) {
  check(c.run('DELETE FROM stories WHERE id=?',ref(d.id)).changes,'内容已撤回。',404);
  return {done:true};
}
export function stories(c,sid) {
  if (sid) {
    const story=c.one('SELECT s.*,p.title AS topic FROM stories s LEFT JOIN posts p ON s.question=p.id WHERE s.id=?',ref(sid));
    check(story,'分享已撤下或链接有误。',404);
    return {story};
  }
  return {stories:c.all('SELECT id,kind,title,intro,created,question FROM stories ORDER BY created DESC')};
}
