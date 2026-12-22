import { brandName } from './brand.mjs';

// A bridge describes a possible transfer between two practices, never a claim about a person.
// Match each person's own words. No contact data, job title or moderator notes are required.
export const bridges = [
  {
    left:/(?:低温|实验室|仪器|样品|设备).{0,42}(?:等温|温度|升温|降温|冷却|切换|等待)|温度稳/u,
    right:/(?:印染|染缸|清缸|换色|换模|换线|换料|洗缸).{0,50}(?:排单|清洗|顺序|调换|时间|冲洗|浅色|深色)|(?:排单|排产|深色|浅色).{0,30}(?:换色|染缸|清缸|洗缸)/u,
    idea:'换个顺序，能不能少等一会儿？',
    why:'比如，从深色切换到浅色要多洗几次缸。仪器升温和降温，耗时也可能不同。',
    try:'找几次切换记录，挑出顺序能换的几项，算算换完能省多少时间。',
    fields:['管低温仪器的研究者','给印染厂排单的师傅'],
  },
  {
    left:/(?:巡演|道具|剧场|布展|展品|器材|仓库).{0,44}(?:丢|漏|少一|清点|落下|收齐|找不到|遗失|遗漏)/u,
    right:/(?:工具|收纳|维修|扳手|工装|器械).{0,44}(?:定置|空位|轮廓|缺件|定位槽|凹槽|形状|影子板|空槽)/u,
    idea:'少了一件东西，能一眼就看出来吗？',
    why:'给物件留一个固定的位置，没放回去的那一件就会留下空位。',
    try:'选一箱常带走的东西，画出每件的位置，请另一人试着找出缺了哪件。',
    fields:['剧场的舞台监督','带着工具箱跑现场的维修师傅'],
  },
  {
    left:/(?:病历|实验|配方|样本|训练数据|模型).{0,48}(?:失败|漏|缺失|没记|没留|没进|记录不全|少了|很少留下)/u,
    right:/(?:维修|车间|售后|故障|工单|换件).{0,40}(?:倒查|反查|漏记|漏报|比对|对账|留痕|核对|追溯)/u,
    idea:'没进记录本的结果，还能找回来吗？',
    why:'一件事常常会留下两种记录。工单能帮人找漏报，机时也可能帮人找漏记。',
    try:'选一天，把实际使用记录与结果表对一遍，只交流缺了哪些步骤。',
    fields:['整理实验记录的研究者','倒查漏报的维修工程师'],
  },
  {
    left:/(?:广告|设计|客户|动画|视频|片子|制片|改片).{0,46}(?:返工|改稿|推翻|确认|签字|改了|来回改|改动|修改)/u,
    right:/(?:建筑|工程|装修|软件|施工|研发|产品).{0,40}(?:变更单|签核|版本控制|冻结需求|评审记录|变更记录|验收流程|决策记录)|(?:变更单|签核).{0,20}(?:工程|施工|研发)/u,
    idea:'谁在什么时候改了主意？',
    why:'改片记录和工程变更单，都能把等决定的时间和重做的时间分开。',
    try:'各画一张不带人名的修改时间线，找出最早可以确认的一处决定。',
    fields:['做广告片的制片人','管工程变更的项目经理'],
  },
  {
    left:/(?:备菜|剩菜|餐馆|餐厅|饭店|火锅店|食堂|饭馆|小店|咖啡店|门店|备货).{0,50}(?:客流|天气|下雨|雨天|剩|卖不完|销量|明天|周末|多少|预测|校历|备货|采购量|放假)|(?:剩菜|备菜)/u,
    right:/(?:公交|地铁|交通|出行|网约车|景区|客运|调度).{0,45}(?:班次|预测|节假日|校历|运力|排班|天气|人流|客流|调度)/u,
    idea:'天气一样，来的人为什么差这么多？',
    why:'排车和备菜都要提前估人流。学校放假、附近的演出可能比天气更要紧。',
    try:'各挑两个天气相近的日子，看看加上校历或活动日程后，预估会不会更准。',
    fields:['给小店备货的人','做城市交通调度的人'],
  },
  {
    left:/(?:报警|告警|预警|误报|假阳性|传感器|异响).{0,40}(?:没人|忽略|不看|错过|误报|关掉|反应|处置|看一眼)|(?:误报|报警疲劳)/u,
    right:/(?:游戏|飞行|驾驶|航空|交互|消防|应急|控制室|监控).{0,48}(?:提示音|警报分级|声音设计|警示音|优先级|分级响应|注意力|分级提醒|提示设计)/u,
    idea:'怎样让真正重要的提醒被人听见？',
    why:'负责声音和操作提示的人，可能知道怎样在嘈杂环境里区分轻重缓急。',
    try:'在模拟环境里排一组提示，观察初次接触的人会优先处理哪一个。',
    fields:['关注误报的设备工程师','做声音交互的设计师'],
  },
  {
    left:/(?:产品|软件|工具|用户|界面|功能|应用|App|AI).{0,42}(?:上手|新手|第一次用|第一次打开|不敢点|学不会|入门|不看教程|不会用)/iu,
    right:/(?:教练|教师|老师|游戏|教学|培训|带新人|乐器).{0,42}(?:练习|引导|反馈|示范|关卡|拆解|一节课|通关|提示|第一步)/u,
    idea:'第一次用，能不能自己迈出第一步？',
    why:'游戏和教学里常把复杂的事拆成一次小尝试，让人马上看到结果。',
    try:'让一个没用过的人试一次。先不讲解，只观察他从哪里开始犹豫。',
    fields:['设计新产品的人','设计第一节课的教练'],
  },
  {
    left:/(?:博物馆|展览|场馆|古迹|美术馆|导览).{0,46}(?:观众|路线|停留|小朋友|讲解|导览|互动|参观)/u,
    right:/(?:编剧|叙事|游戏|密室|剧本|桌游|戏剧).{0,35}(?:分支|探索|故事线|线索|闯关|剧情|寻宝|任务设计)/u,
    idea:'一条线索能带人走完一场展览吗？',
    why:'叙事设计可以让参观者带着自己的问题去发现下一件展品。',
    try:'用三个展品编一条线索，请第一次来的人选下一站。',
    fields:['做展览的策展人','做叙事游戏的设计师'],
  },
];
const clean=value=>String(value||'').normalize('NFKC').replace(/\s+/gu,'').slice(0,1400);
export function trace(text) {
  const t=clean(text);
  return bridges.flatMap((b,id)=>{
    const l=b.left.test(t),r=b.right.test(t);
    if(l===r)return [];
    return [{id,side:l?0:1}];
  });
}
export function transfer(first,second) {
  for(const a of first) {
    if(second.some(b=>a.id===b.id&&a.side!==b.side)){
      const {idea,why,try:step}=bridges[a.id];
      return {idea,why,step,complementary:true};
    }
  }
}

// Precise repeated skills and needs are a second path for subjects outside the editorial examples.
// Use a full phrase from an explicit task, never generic Chinese bigram overlap.
const vague=/^(自己|希望|做过|可以|最近|一个|一些|我的|如何|怎样|怎么|一起|创业|东西|什么|问题|事情|有趣|我在|想要|常常|擅长|别人|用户|经验|方法|项目|大家|需要|相关|个人|领域|行业|团队|寻找|合作|请教|试试|分享|愿意|帮忙|现在|找到|时候|正在|工作|时间|已经|方面|了解|具体|能力|很多|可能|实际|好奇|想找|想做|有没有|为了|我们|伙伴|帮助|一件|没有|一直|尝试|同样|拿手|出来|不同|一起做|一个人|的事情|这件事|感兴趣|大模型|生成式|人工智能|解决问题|不太清楚|感兴趣的|想认识|找方向|创业者|好奇心|产品经理|技术团队)$/iu;
function phrases(text){
  const parts=String(text).slice(0,1400).normalize('NFKC').toLowerCase().match(/[a-z][a-z0-9.+#-]{2,22}|[\p{Script=Han}]{4,}/gu)||[];
  const out=new Set();
  for(const p of parts){
    if(/^[a-z]/u.test(p)){
      if(!/^(?:the|for|with|are|you|and|from|agent|that|can|llm|tech|data|lab|app|ai-native)$/u.test(p))out.add(p);
      continue;
    }
    for(let i=0;i<=p.length-4;i++){
      const gram=p.slice(i,i+4);
      if(!/[的和了是个我想会吗你他有在能把这过中用去到做一人]/u.test(gram) && !vague.test(gram)&&
        ![0,1,2].some(j=>vague.test(gram.slice(j,j+2))))out.add(gram);
    }
  }
  return out;
}
export const discoveryTag='寻找伙伴';
export function signals({title='',body='',tag=''}) {
  const own=tag===discoveryTag;
  return {trace:trace(title+' '+body), offers:phrases(body), needs:phrases(own?title:'')};
}
export function bridge(a,b) {
  const hit=transfer(a.trace,b.trace);
  if(hit)return hit;
  const give=[...a.offers].find(word=>b.needs.has(word));
  const ask=[...b.offers].find(word=>a.needs.has(word));
  if(!give&&!ask)return;
  const word=ask||give;
  const complementary=!!give&&!!ask&&give!==ask;
  return {complementary,idea:'可以从「'+word+'」聊起',why:'一边提到了想探索的事，另一边在自己的经历里提到了同样的词。先核对两边说的是不是一回事。',step:'各讲一个关于「'+word+'」的具体例子，看看两种做法能否放到一起试。'};
}

// Topic relevance is deliberately separate from the two-way skills test for people.
// An exact title, a distinctive shared term or several related cues can lead to a public discussion.
const cues=[
  /备菜|食堂|餐馆|火锅店|餐厅|饭馆|剩菜|饭店|餐饮/u,
  /校历|开学|学校放假|寒暑假|上课日/u,
  /下雨|雨天|天气|降雨/u,
  /人流|客流|客量|进店人数/u,
  /误报|假阳性|误警/u,
  /报警|告警|异响|预警/u,
  /剪辑|改片|制片|广告片|成片/u,
  /改稿|返工|修改单|反复修改|等确认/u,
  /实验记录|训练数据|失败样本|失败的记录|实验数据/u,
  /缺失|失败|没进|没记|漏记/u,
  /上手|不会用|新手|第一次用|第一次打开/u,
  /界面|交互|按钮|教程|引导/u,
];
const comparable=s=>clean(s).toLowerCase().replace(/[\p{P}\p{Z}]/gu,'');
export function relatedDiscussion(draft,topics) {
  const raw=draft.title+' '+draft.body;
  const text=comparable(raw);
  const terms=phrases(raw);
  const evidence=cues.filter(cue=>cue.test(raw));
  const mine=trace(raw);
  let best,score=0;
  for(const topic of topics){
    const title=comparable(topic.title);
    if(title && (title===comparable(draft.title)||title===text||title.length>=6&&text.includes(title)))return topic;
    const body=topic.title+' '+topic.text;
    const shared=[...phrases(body)].filter(word=>terms.has(word));
    const sameSide=trace(body).some(other=>mine.some(a=>a.id===other.id&&a.side===other.side));
    const hits=evidence.filter(cue=>cue.test(body)).length;
    const rank=(sameSide?3:0)+(hits>=2?hits:0)+Math.min(shared.length,4)*2;
    if(rank>score){best=topic;score=rank;}
  }
  return best;
}

export const discoveryQuestion='你最近在迷什么？';
export const discoveryPrompt=[
  '我想加入「'+brandName+'」，一个跨行业社区。请帮我写一段自我介绍，让社区了解我能帮上谁的忙，也想向谁请教。双方都愿意，主持人才会介绍我们认识。',
  '请根据我们平时的聊天和你对我的了解，想想我最近在迷什么。举个例子，说说我做过什么、哪一步最拿手。还有什么是我一直想弄明白的？和谁一起试会很有意思？没有创业项目也没关系。',
  '只写你有依据的事。缺信息就先问我一句，不要替我猜，不要贴聊天原文。删去真实姓名、联系方式、网址、客户名、未公开项目和机密。只给我草稿，不联系任何人。',
  '用我的口吻，按下面两行输出，方便我改好后粘贴回网站。\n【我做过】用一个具体例子介绍我的拿手活，150 字以内。\n【我好奇】用一句话提出我想和别人一起探索的问题，40 字以内。'
].join('\n\n');

export function splitIntro(text) {
  const raw=text.trim().replace(/\r\n?/gu,'\n');
  const s=raw.match(/^【我做过】[ \t：:]*([\s\S]+?)\s*【我好奇】[ \t：:]*([\s\S]+)$/u);
  if(s)return {body:s[1].trim(),title:s[2].trim()};
  const natural=raw.match(/^([\s\S]+[。！；!;\n])\s*([^。！？\n?]+[？?])$/u)
    ||raw.match(/^([\s\S]+?)[，,]\s*((?:如何|怎样|怎么|能不能|有没有|可不可以|谁能|为什么|什么|能否|哪里|哪种)[^。！？\n?]*[？?])$/u);
  if(natural)return {body:natural[1].trim(),title:natural[2].trim()};
  if(/[?？]$/u.test(raw)&&raw.length<=70)return {body:'',title:raw};
  return {body:raw,title:''};
}
