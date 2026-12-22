import test from 'node:test';
import assert from 'node:assert/strict';
import { nextReply } from './model.mjs';
import { excerpt, questions } from './community/screening.mjs';

function choose(line, ask) {
  return {enabled:()=>true, organize:async (_, input)=>({
    quote:Object.keys(input.原话).find(k=>input.原话[k]===line), ask,
  })};
}

test('陪练故事保留行动人，即使选中的原话只含逗号后的细节', async () => {
  for (const [who, line] of [['她','她改做了一个会追问的 AI 陪练'],['他们','后来改做了一个会追问的 AI 陪练']]) {
    const intro=who+'起初做了个题库，'+line+'，下周请同学试试。';
    const prompt=await nextReply(choose(line,'尝试新办法'),intro,[]);
    assert.equal(prompt.source,'model');
    assert(prompt.text.includes('「'+line+'」'));
    assert(prompt.text.includes('让'+who+'换了做法'));
    assert(!prompt.text.includes('让你想到'));
  }
  const line='我想先拿同一个问题试三次';
  const prompt=await nextReply(choose(line,'尝试新办法'),'她改做了陪练，'+line+'。',[]);
  assert(prompt.text.includes('让你想到'));
});

test('第三方的尝试与计划都不当作访客做过的事', async () => {
  const plan='她打算改做一个会追问的陪练';
  const first=await nextReply(choose(plan,'转折'),plan,[]);
  assert.equal(first.source,'model');
  assert(!first.text.includes('换了做法'));
  const line='我的室友已经试了三次';
  const next=await nextReply(choose(line,'已有尝试'),plan,[{question:first.text,answer:line}]);
  assert.equal(next.source,'model');
  assert(next.text.includes('「'+line+'」'));
  assert(!next.text.includes('你已经试过'));
});

test('面试里被问到用户反馈不会触发产品留存追问，有明确续费经历时保留留存追问', () => {
  const material='我把同一个面试问题换了三种问法，请室友各答了一遍，发现一问到用户反馈就会卡住。';
  assert.match(questions('apply',material)[0],/卡住/u);
  for (const stage of ['apply','reply','result']) {
    for (const text of [material,'我在练习使用显微镜。','她正在整理用户反馈。']) {
      assert.doesNotMatch(questions(stage,text).join(''),/继续用和放弃|还愿不愿意用/u);
    }
  }
  assert.match(questions('apply','上个月有三家客户没有续费。')[0],/继续用和放弃/u);
});

test('报名模型可直接跳过全部候选，选中时也只能逐字摘录报名者的话', async () => {
  const line='室友一被问到用户反馈就卡住';
  const material='面试练习时，'+line+'。';
  let calls=0;
  const model={organize:async instruction=>{
    calls++;
    assert.match(instruction,/choice 填 0/u);
    return {choice:0};
  }};
  assert.equal(await excerpt(model,'apply','面试练习',material),undefined);
  assert.equal(calls,1);
  model.organize=async()=>({choice:1,quote:line,facet:'亲手做过'});
  const selected=await excerpt(model,'apply','面试练习',material);
  assert.equal(selected.quote,line);
  assert.match(selected.question,/卡住/u);
  model.organize=async()=>({choice:1,quote:'用户都不再用了',facet:'实际结果'});
  assert.equal(await excerpt(model,'apply','面试练习',material),undefined);
});
