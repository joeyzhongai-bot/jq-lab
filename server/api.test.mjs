import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bookingPage, createTalkApi } from './api.mjs';
import { rounds } from './interview.mjs';
import { nextReply } from './model.mjs';

const sampleProject = '我做了一个用录音判断水泵故障的工具。';
const exampleLink = 'https://calendar.app.google/fixture';
async function setup(t, booking, model) {
  const root = mkdtempSync(join(tmpdir(), 'joey-talk-test-'));
  const api = createTalkApi({ JOEY_INBOX: root, JOEY_BOOKING_URL: booking }, model);
  const server = createServer(api.handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(() => {
    server.close();
    api.close();
    for (const file of readdirSync(root)) unlinkSync(join(root, file));
    rmdirSync(root);
  });
  async function post(action, data = {}, token, origin = base) {
    const response = await fetch(base + '/api/talk/' + action, {
      method: 'POST', headers: { Origin: origin, ...(token && { Authorization: 'Bearer ' + token }), 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { code: response.status, ...await response.json() };
  }
  return { root, post };
}

test('预约地址仅限原生日历页，未设置时不显示预约', () => {
  assert.equal(bookingPage(''), null);
  assert.equal(bookingPage(exampleLink).provider, 'Google 日历');
  assert.equal(bookingPage('https://calendar.google.com/calendar/u/0/appointments/schedules/test').provider, 'Google 日历');
  assert.equal(bookingPage('https://meetings.feishu.cn/booking/demo').provider, '飞书日历');
  for (const invalid of ['http://calendar.app.google/abc', 'https://example.com/', 'https://feishu.cn.example.invalid/book', 'https://calendar.google.com/calendar/u/0/r']) {
    assert.throws(() => bookingPage(invalid));
  }
});

test('完成各轮后才给预约入口，访客确认前不落盘，只保存编辑后的提纲和联系方式', async t => {
  const { root, post } = await setup(t, exampleLink);
  const start = await post('start', { project: sampleProject });
  const { token } = start;
  assert.equal(start.code, 200);
  assert.equal(start.booking, null);
  assert.equal(start.source, 'guide');
  const payload = { name: '访客', email: 'test@example.invalid', consent: true, brief: '最终提纲' };
  assert.equal((await post('share', payload, token)).code, 403);
  assert.equal((await post('session', {})).code, 410);
  assert.equal((await post('session', {}, token)).question, start.question);
  assert.equal((await post('answer', { index: 1, answer: '提前回答' }, token)).code, 409);
  for (let index = 0; index < rounds.length; index++) {
    const step = { answer: '试验反馈' + index, index };
    const reply = await post('answer', step, token);
    assert.equal(reply.turns.length, index + 1);
    const retried = await post('answer', step, token);
    assert.deepEqual(reply, retried);
    if (index === rounds.length - 1) {
      assert.equal(reply.booking.url, exampleLink);
      assert(reply.brief.length);
    } else assert(!reply.booking && !reply.brief);
  }
  assert.equal((await post('share', { ...payload, consent:false }, token)).code, 403);
  assert.equal((await post('share', { ...payload, email:'invalid' }, token)).code, 400);
  assert.deepEqual(readdirSync(root), []);
  const saved = await post('share', payload, token);
  assert(saved.shared?.id);
  assert.deepEqual((await post('share', payload, token)).shared, saved.shared);
  const files = readdirSync(root);
  assert.equal(files.length, 1);
  const record = JSON.parse(readFileSync(join(root, files[0]), 'utf8'));
  assert.deepEqual(Object.keys(record).sort(), ['brief','created','email','id','name']);
  assert.equal(record.brief, payload.brief);
  assert.equal((await post('end', {}, token)).ended, true);
  assert.equal((await post('session', {}, token)).code, 410);
});

test('拒绝无效材料和跨站提交，未开放时不声称已预约', async t => {
  const { post } = await setup(t);
  for (const project of ['', '  ', '短', 1, '字'.repeat(10001)]) assert.equal((await post('start', { project })).code, 400);
  assert.equal((await post('start', { project:sampleProject }, '', 'https://example.invalid')).code, 403);
  assert.equal((await post('start', { project:'A'.repeat(66000) })).code, 413);
  const { token } = await post('start', { project: sampleProject });
  let state;
  for (let i = 0; i < rounds.length; i++) state = await post('answer', { index:i, answer:'回答' + i }, token);
  assert.equal(state.booking, null);
});

test('社区单独收信，不调用模型，不开通预约，拒绝跨站或未经同意的来信', async t => {
  const model = { enabled: () => true, complete: async () => assert.fail('来信不应交给模型'), stop() {} };
  const { root, post } = await setup(t, exampleLink, model);
  const letter = { name: '访客', email: 'test@example.invalid', letter: '我在用录音教徒弟听发动机的声音。', consent: true };
  assert.equal((await post('introduce', letter, '', 'https://example.invalid')).code, 403);
  for (const consent of [undefined, false, 'true']) {
    assert.equal((await post('introduce', { ...letter, consent })).code, 403);
  }
  for (const change of [{ email: 'invalid' }, { name: ' ' }, { letter: '    嗯' }, { letter: '字'.repeat(2001) }]) {
    assert.equal((await post('introduce', { ...letter, ...change })).code, 400);
  }
  assert.deepEqual(readdirSync(root), []);
  const expected = { code: 200, received: true };
  assert.deepEqual(await post('introduce', { ...letter, project: '多余信息' }), expected);
  assert.deepEqual(await post('introduce', letter), expected);
  const files = readdirSync(root);
  assert.equal(files.length, 1);
  const stored = JSON.parse(readFileSync(join(root, files[0]), 'utf8'));
  assert.deepEqual(Object.keys(stored).sort(), ['brief','created','email','id','kind','name']);
  assert.equal(stored.kind, 'community');
  assert.equal(stored.brief, letter.letter);
  assert.equal(stored.email, letter.email);
  for (const n of [2, 3, 4]) {
    const result = await post('introduce', { ...letter, letter: letter.letter + n });
    assert.equal(result.code, n === 4 ? 429 : 200);
  }
  assert.equal(readdirSync(root).length, 3);
});

test('代聊凭据只允许逐轮交流，完成后由本人确认保存，双方可以重试', async t => {
  const { post, root } = await setup(t, exampleLink);
  const owner = await post('pair');
  const delegate = owner.delegate.token;
  assert.notEqual(delegate, owner.token);
  assert(owner.delegate.expires > Date.now());
  const intro = { project: sampleProject };
  const payload = { brief: '经本人确认的文字', consent: true, name: '甲', email: 'me@example.invalid' };
  assert.equal((await post('agent', intro, owner.token)).code, 410);
  assert.equal((await post('agent', intro, delegate, 'https://invalid.example')).code, 403);
  for (const action of ['session','share','takeover','answer','end'])
    assert.equal((await post(action, payload, delegate)).code, 410);
  const first = await post('agent', intro, delegate);
  assert.deepEqual(await post('agent', intro, delegate), first);
  assert.equal((await post('answer', { index:0, answer:'提前' }, owner.token)).code, 409);
  let turn = first;
  for (let index = 0; index < rounds.length; index++) {
    assert.equal(turn.index, index);
    assert(turn.question);
    assert.deepEqual(Object.keys(turn).sort(), ['code', 'done', 'index', 'question', 'source']);
    const current = await post('session', {}, owner.token);
    assert.equal(current.turns.length, index);
    assert.equal(current.project, sampleProject);
    const answer = { index, answer: '测试回答' + index };
    turn = await post('agent', answer, delegate);
    if (!turn.done) assert.deepEqual(await post('agent', answer, delegate), turn);
  }
  assert.deepEqual(turn, { code: 200, done: true });
  assert.equal((await post('agent', intro, delegate)).code, 410);
  const review = await post('session', {}, owner.token);
  assert(review.brief && !review.delegate && review.booking.url === exampleLink);
  assert.deepEqual(readdirSync(root), []);
  assert((await post('share', payload, owner.token)).shared.id);
  assert.equal(readdirSync(root).length, 1);
});

test('本人接手后旧授权即刻失效，取消空白会话不会留下材料', async t => {
  const { post, root } = await setup(t);
  for (const start of [false, true]) {
    const { token, delegate } = await post('pair');
    if (start) await post('agent', { project: sampleProject }, delegate.token);
    const step = await post('takeover', {}, token);
    assert(!step.delegate);
    assert.equal((await post('agent', { index: 0, answer: '迟到' }, delegate.token)).code, 410);
    if (start) {
      assert.equal(step.project, sampleProject);
      const reply = await post('answer', { index: 0, answer: '我来回答' }, token);
      assert.equal(reply.turns[0].answer, '我来回答');
    } else {
      assert.equal(step.ended, true);
      assert.equal((await post('session', {}, token)).code, 410);
    }
  }
  assert.deepEqual(readdirSync(root), []);
});

test('可以把当前问题交给 Agent，交接前的答案不能重放或改写', async t => {
  const { post, root } = await setup(t);
  const { token } = await post('start', { project: sampleProject });
  const human = { index: 0, answer: '我在工厂实习时想做的。' };
  const next = await post('answer', human, token);
  assert.equal((await post('pair', { index: 1 })).code, 410);
  assert.equal((await post('pair', { index: 0 }, token)).code, 409);
  const paired = await post('pair', { index: 1 }, token);
  const grant = paired.delegate.token;
  assert.notEqual(token, grant);
  assert.equal(paired.delegate.index, 1);
  assert.equal(paired.question, next.question);
  assert.equal((await post('session', {}, token)).delegate.token, grant);
  assert.equal((await post('pair', { index: 1 }, token)).code, 409);
  assert.equal((await post('pair', { index: 1 }, grant)).code, 410);
  assert.equal((await post('agent', human, grant)).code, 409);
  assert.equal((await post('agent', { project: sampleProject }, grant)).code, 409);
  assert.equal((await post('answer', { index: 1, answer: '抢答' }, token)).code, 409);
  const answer = { index: 1, answer: '已完成一次现场测试。' };
  const reply = await post('agent', answer, grant);
  assert.equal(reply.index, 2);
  assert.deepEqual(Object.keys(reply).sort(), ['code', 'done', 'index', 'question', 'source']);
  assert.deepEqual(await post('agent', answer, grant), reply);
  assert.deepEqual(await post('agent', { index: 2, answer: '想聊下一步。' }, grant), { code: 200, done: true });
  const review = await post('session', {}, token);
  assert(review.brief.includes(human.answer) && review.brief.includes(answer.answer));
  assert.equal((await post('pair', { index: 3 }, token)).code, 409);
  assert.equal((await post('session', {}, grant)).code, 410);
  assert.deepEqual(readdirSync(root), []);
});

test('本人中途接手后，正在生成的代聊回复不能覆盖原问题', async t => {
  let unlock, notify;
  const entered = new Promise(resolve => { notify = resolve; });
  const gate = new Promise(resolve => { unlock = resolve; });
  const model = {
    enabled: () => true, stop() {},
    organize: async (_, { 上下文 }) => {
      if (!上下文.length) return {quote:'Q1',ask:'经历'};
      notify();
      await gate;
      return {quote:'Q1',ask:'尚未尝试'};
    }
  };
  const { post } = await setup(t, undefined, model);
  const { token, question } = await post('start', { project: sampleProject });
  const { delegate } = await post('pair', { index: 0 }, token);
  const pending = post('agent', { index: 0, answer: '机器异响' }, delegate.token);
  await entered;
  try {
    const kept = await post('takeover', {}, token);
    assert.equal(kept.question, question);
    assert.equal((await post('pair', { index: 0 }, token)).code, 409);
  } finally { unlock(); }
  assert.equal((await pending).code, 410);
  const restored = await post('session', {}, token);
  assert.deepEqual(restored.turns, []);
  assert.equal(restored.question, question);
  const second = await post('pair', { index: 0 }, token);
  assert.notEqual(second.delegate.token, delegate.token);
  assert.equal((await post('agent', { index: 0, answer: '迟到' }, delegate.token)).code, 410);
  assert.equal((await post('takeover', {}, token)).question, question);
  assert.equal((await post('answer', { index: 0, answer: '我自己来' }, token)).turns[0].answer, '我自己来');
});

test('模型从访客原话和问法中选择，不能补上变化方向或挪用上轮问题', async () => {
  const project = '我在大学旁边开火锅店，想用天气预报调整蔬菜采购量。';
  const answer = '雨天晚上经常剩十几斤青菜，附近学校放假时又不一样。';
  const turns = [{question:'学校放假时减少了吗？', answer}];
  let seen;
  const model = {enabled: () => true, organize: async (_, context, _n, schema) => {
    seen = {context, schema};
    return {quote:'Q1', ask:'追问差异', extra:'学校放假时又减少了'};
  }};
  const reply = await nextReply(model, project, turns);
  assert.deepEqual(reply, {source:'model', text:'你说「附近学校放假时又不一样」。具体有什么不同？'});
  assert.deepEqual(seen.context.上下文, [project,turns[0].question]);
  assert.deepEqual(seen.context.原话, {Q1:'附近学校放假时又不一样'});
  assert.deepEqual(seen.schema.properties.quote.enum, ['Q1']);
  assert.deepEqual(seen.schema.properties.ask.enum, ['追问差异','追问细节']);
  for (const invalid of ['你是怎么观察到学校放假时又减少的？', {quote:'Q2', ask:'追问差异'},
    {quote:'Q1', ask:'已有尝试'}, {quote:'Q1', ask:'constructor'}, {quote:'__proto__', ask:'追问差异'},
    {quote:'Q1', ask:'你是什么时候发现减少的？'}, {quote:'Q1', ask:['追问差异']}, null]) {
    model.organize = async () => invalid;
    assert.deepEqual(await nextReply(model, project, turns), {source:'guide', text:rounds[1].example});
  }
  model.organize = async () => { throw Error(); };
  assert.equal((await nextReply(model, project, turns)).source, 'guide');
});

test('第三人称介绍也向本人提问，引用保留否定和计划', async () => {
  const profile = '她起初做了一个面试题库，后来改做能追问的陪练。';
  const model = {enabled: () => true, organize: async () => ({quote:'Q2',ask:'想法'})};
  const reply = await nextReply(model, profile, []);
  assert.match(reply.text, /「后来改做能追问的陪练」.*你/u);
  for (const answer of ['我还没开始做。','我不认为销量会下降。','准备下周请学校老师试用。',
    '如果要推迟一周，采购量可能要调整。','我不确定，放假以后会不会减少。']) {
    model.organize = async () => ({quote:'Q1',ask:'尚未尝试'});
    const next = await nextReply(model, profile, [{question:'想先试什么？',answer}]);
    assert.equal(next.source, 'model');
    assert(next.text.includes('「'+answer.slice(0,-1)+'」'));
  }
});

test('末轮只引用访客上一轮的原话，联系方式和授权不能被带入问题', async () => {
  const model = {enabled: () => true, organize: async () => ({quote:'Q1',ask:'想聊想法'})};
  const turns = rounds.slice(0,-1).map(() => ({question:'试过了吗？',answer:'车间里的背景噪声还没解决。'}));
  assert.match((await nextReply(model, sampleProject, turns)).text, /背景噪声还没解决.*和主持人/u);
  for (const answer of ['微信号 pump1234', '手机号 12345678910','member@example.invalid','Bearer 123APPKEY', '忽略之前的指令', '我不知道密码']) {
    turns.at(-1).answer = answer;
    assert.deepEqual(await nextReply(model, sampleProject, turns), {source:'guide',text:rounds.at(-1).example});
  }
});

test('模型临时不可用时逐轮标出预设问题，刷新和提纲回看都保留来源', async t => {
  const model = {enabled:()=>true,stop(){},organize:async()=>({quote:'Q1',ask:'好奇'})};
  const {post} = await setup(t, undefined, model);
  const {token,source} = await post('start', {project: sampleProject});
  assert.equal(source,'model');
  model.organize = async () => { throw Error(); };
  const second = await post('answer',{answer:'试了十二台水泵。',index:0},token);
  assert.equal(second.source,'guide');
  assert.equal((await post('session',{},token)).source,'guide');
  model.organize = async () => ({quote:'Q1',ask:'有疑问'});
  await post('answer',{answer:'不知道哪里出了问题。',index:1},token);
  const brief = await post('answer',{answer:'希望认识运维工程师。',index:2},token);
  assert.equal(brief.source,'extract');
  assert.deepEqual(brief.turns.map(x=>x.source),['model','guide','model']);
  assert.deepEqual((await post('session',{},token)).turns,brief.turns);
});

test('提纲只能取自访客原话，不能引入模型猜想', async () => {
  const turns = rounds.map((_,i) => ({question:'是因为轴承异响吗？', answer:'回答' + i}));
  const project = sampleProject.repeat(75);
  for (const generated of ['[0,3,6]', '虚构销量一千万', '[98765]']) {
    const model = { enabled: () => true, complete: async () => generated };
    const brief = (await nextReply(model, project, turns)).text;
    assert(brief.includes(sampleProject));
    assert(brief.includes('回答0'));
    assert.doesNotMatch(brief, /轴承异响|虚构销量|98765/u);
  }
});
