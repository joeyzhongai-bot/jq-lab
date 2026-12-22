import test from 'node:test';
import assert from 'node:assert/strict';
import {watchInstruction} from '../src/utils/reader-task.mjs';

test('查新指令只带本站公开题号，沿用用户选的目标，不传链接中的其他信息',()=>{
  const s=watchInstruction('https://lab.example.org/me/?code=private#xyz','film','找一起试的人');
  for(const phrase of ['找一起试的人','https://lab.example.org/api/lab/briefing?topic=film','匿名 GET','未经确认','since','key 和 stamp','next 为 null','429','不要打开'])assert(s.includes(phrase));
  assert.doesNotMatch(s,/private|xyz|\/me\//);
  assert(!watchInstruction('https://lab.example.org','','找方向').includes('topic='));
  assert.equal(watchInstruction('https://lab.example.org','film&code=42','找方向'),'');
});

test('本机、测试域名、地址占位符和 HTTP 页面不生成持续查新指令',()=>{
  for(const origin of ['http://lab.example.org','https://127.0.0.1','https://local.lan','https://[::1]',
    'https://192.168.3.101:4378','https://localhost','https://community.invalid','https://jq.test','https://a.local.']) {
    assert.equal(watchInstruction(origin,null,'找方向'),'');
  }
});
