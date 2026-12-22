import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from './community/database.mjs';
import { identities } from './community/identity.mjs';

test('重复点击旧回执不会换码或登出其他浏览器，主动换码才会撤销旧码和其他登录',t=>{
  const root=mkdtempSync(join(tmpdir(),'lab-recovery-'));
  const db=openDatabase({JOEY_DATA_DIR:root},Date.now);
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true});});
  const auth=identities(db,{},true);
  const browser=()=>({
    headers:{cookie:''},
    setHeader(name,value){if(name==='Set-Cookie')this.headers.cookie=value.split(';')[0];}
  });
  const first=browser(),other=browser();
  const uid=auth.create(first,{name:'小溪',role:'找方向'});
  const initial=auth.issue(uid,first,{onlyIfMissing:true});
  auth.recover(other,initial);
  assert.equal(auth.owner(other),uid);
  assert.throws(()=>auth.issue(uid,first,{onlyIfMissing:true}),{status:409});
  assert.equal(auth.owner(other),uid);
  auth.recover(browser(),initial);
  const next=auth.issue(uid,first,{onlyIfMissing:false});
  assert.equal(auth.owner(other),undefined);
  assert.equal(auth.owner(first),uid);
  assert.throws(()=>auth.recover(browser(),initial),{status:401});
  auth.recover(other,next);
  assert.equal(auth.owner(other),uid);
});
