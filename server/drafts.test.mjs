import test from 'node:test';
import assert from 'node:assert/strict';
import { helpPrompt,readDraft } from '../src/utils/community-prompt.mjs';

test('公开草稿一次粘贴拆成两栏，私下申请有独立提示且无法混入公开表单',()=>{
  const text='【问题】天气对客流有什么影响？\r\n\r\n【背景】我在两家饭馆帮过忙。';
  assert.deepEqual(readDraft(text),{title:'天气对客流有什么影响？',body:'我在两家饭馆帮过忙。'});
  const priv='【想认识】 做过选址的店主\n【背景】 我试过观察客流。';
  assert(!readDraft(priv));
  assert(!readDraft(text,true));
  assert.equal(readDraft(priv,true).title,'做过选址的店主');
  for (const input of ['两行\n没有标记',text+'【背景】另一个',text+'测'.repeat(801),null])assert(!readDraft(input));
  assert.match(helpPrompt(''),/【问题】/u);
  assert.match(helpPrompt('',true),/私下请主持人/u);
  assert.match(helpPrompt('电影'),/回应一道公开问题/u);
  assert(!helpPrompt('电影').includes('【问题】'));
  assert(helpPrompt().includes('过去的聊天'));
});
