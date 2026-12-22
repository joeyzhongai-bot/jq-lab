import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAY, MINUTE, checkName, digest, id, key, pick, same, words, requireThat as check } from './common.mjs';
import { roles } from '../../src/utils/community.mjs';

const names = {user:'jq_member',admin:'jq_host'};
export function identities(c,env,preview) {
  const {one,run,root,now}=c;
  const admins = new Map();
  const secure=!!env.PUBLIC_SITE_URL;
  function token(req,kind) {
    const name=(secure?'__Host-':'')+names[kind]+'=';
    return (req.headers.cookie||'').split(';').map(k=>k.trim()).find(k=>k.startsWith(name))?.slice(name.length) || '';
  }
  function cookie(res,kind,value,age) {
    const name=(secure?'__Host-':'')+names[kind];
    const attrs='; Path=/; HttpOnly; SameSite='+(kind==='admin'?'Strict':'Lax')+(secure?'; Secure':'')+'; Max-Age='+age;
    res.setHeader('Set-Cookie',name+'='+value+attrs);
  }
  function local(req) {
    return preview && !secure && env.JOEY_TRUST_PROXY!=='1' && !req.headers['x-forwarded-for'] && !req.headers.forwarded &&
      ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
      /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/u.test(req.headers.host||'');
  }
  function hash() {
    const file=join(root,'administrator.hash');
    return env.JOEY_ADMIN_HASH || (existsSync(file) ? readFileSync(file,'utf8').trim() : '');
  }
  function isAdmin(req) {
    const admin=admins.get(digest(token(req,'admin')));
    return !!(admin && admin.expires>now() && (admin.local ? local(req) : same(admin.hash,hash())));
  }
  function login(req,res,data) {
    const localhost=local(req);
    const pass=hash();
    if (!localhost) check(pass && data.secret && same(digest(words(data.secret,20,100,'管理密钥')),pass),'密钥无效，请检查管理配置。',401);
    const raw=key();
    for (const [h,s] of admins) if (s.expires<=now()) admins.delete(h);
    admins.set(digest(raw),{expires:now()+8*60*MINUTE,local:localhost,hash:pass});
    cookie(res,'admin',raw,8*3600);
    return {done:true};
  }
  function logout(req,res,kind) {
    if (kind==='admin') admins.delete(digest(token(req,kind)));
    else run('DELETE FROM sessions WHERE hash=?',digest(token(req,kind)));
    cookie(res,kind,'',0);
    return {done:true};
  }
  function current(req) {
    const time=now();
    const member=one('SELECT owner,expires FROM sessions WHERE hash=? AND expires>?',digest(token(req,'user')),time);
    if (member) return {...member,expiring:member.expires<=time+7*DAY};
  }
  const owner=req=>current(req)?.owner;
  function session(res,uid) {
    const raw=key();
    run('INSERT INTO sessions VALUES(?,?,?)',digest(raw),uid,now()+90*DAY);
    cookie(res,'user',raw,90*86400);
  }
  function renew(req,res) {
    const active=current(req);
    check(active?.expiring,'请在登录到期前 7 天内续期。',409);
    run('DELETE FROM sessions WHERE hash=?',digest(token(req,'user')));
    session(res,active.owner);
    return {done:true};
  }
  function create(res,d) {
    const uid=id();
    const name=checkName(d.name);
    const role=pick(d.role,roles);
    run('INSERT INTO members(id,name,role,created) VALUES(?,?,?,?)',uid,name,role,now());
    session(res,uid);
    return uid;
  }
  function recover(res,d) {
    const code=words(d.code,40,80,'找回码');
    const m=one('SELECT id FROM members WHERE recovery=?',digest(code));
    check(m,'找回码不正确或已失效。',401);
    session(res,m.id);
    return {done:true};
  }
  function issue(uid,req,{onlyIfMissing=false}={}) {
    const raw='jq_recovery_'+key();
    // A receipt may be open in more than one tab. An old receipt must not rotate a saved code.
    const result=run('UPDATE members SET recovery=? WHERE id=?'+(onlyIfMissing?' AND recovery IS NULL':''),digest(raw),uid);
    check(result.changes,'你已经生成过找回码。如需换码，请在「我的」里打开设置。',409);
    run('DELETE FROM sessions WHERE owner=? AND hash!=?',uid,digest(token(req,'user')));
    return {code:raw};
  }
  return {login,logout,isAdmin,local,create,recover,current,owner,renew,issue,configured:()=>!!hash()};
}
