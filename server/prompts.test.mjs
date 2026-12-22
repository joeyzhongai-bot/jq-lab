import test from 'node:test';
import assert from 'node:assert/strict';
import { replyPrompt, agentPrompt, pastedInstruction } from '../src/utils/talk-prompts.mjs';

test('每轮只复制当前问题和答题要求，误贴时提示改贴回答', () => {
  const opening = replyPrompt();
  assert.match(opening, /你对我的了解/);
  assert.match(opening, /怎样思考和做事/);
  assert.match(opening, /没有过往对话或记忆.*不要写介绍/);
  assert.match(opening, /社区.*几个问题.*下一步.*一起试/);
  assert.doesNotMatch(opening, /社区 AI/u);
  assert.match(opening.slice(0,opening.indexOf('你对我的了解')), /跨行业.*社区/u);
  const question = '下周最想试什么？';
  const prompt = replyPrompt(question);
  assert(prompt.includes(question));
  assert(!prompt.includes('你对我的了解'));
  assert.match(prompt, /先问我/);
  for (const text of [opening, prompt]) {
    assert.doesNotMatch(text, /Authorization|Bearer|https?:|\/api\//iu);
    assert.match(text, /过往对话[和或]记忆/);
    assert.match(text, /不贴聊天原文/);
    assert.match(text, /锦秋Lab.*跨行业.*社区/);
    assert(pastedInstruction(' ' + text + '\n', question));
  }
  assert.equal(pastedInstruction('我想再做一次测试。', question), '');
});

test('代聊从指定问题开始，只有代聊指令包含临时授权', () => {
  const origin = 'https://example.invalid';
  const grant = { token: 'a'.repeat(64) };
  const question = '谁最需要这个工具？';
  const fresh = agentPrompt(origin, grant, '');
  assert(fresh.includes('{"project":'));
  assert.match(fresh, /向锦秋Lab 介绍我/);
  assert.match(fresh, /锦秋Lab.*跨行业.*社区.*一起试/);
  assert.match(fresh, /明确同意分享/);
  for (const index of [0, 1, 2]) {
    const text = agentPrompt(origin, { ...grant, index }, question);
    assert.match(text, /过往对话和记忆/);
    assert(text.includes(origin + '/api/talk/agent'));
    assert(text.includes('Bearer ' + grant.token));
    assert(text.includes('{"index":' + index + ',"answer":'));
    assert(!text.includes('{"project":'));
    assert.deepEqual(JSON.parse(text.split('\n').at(-1)), { question });
    assert(pastedInstruction(text, question));
  }
});
