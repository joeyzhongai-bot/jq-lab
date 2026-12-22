// Public editorial material only. No member, private inbox or draft data in the build.
export const roles = ['找方向', '创业者', '一线从业者', '研究者', '投资人', '其他'];
export const kinds = ['亲身经历', '不同看法', '愿意一起试', '带回结果'];
export const outcomes = ['继续做', '换个办法', '先停下', '还缺证据'];
export const storyKinds = ['行业研究', '核心观点', '视频'];
export const storyLabels = { 行业研究: '研究', 核心观点: '随笔', 视频: '视频' };
export const displayStoryKind = kind => storyLabels[kind] || kind;

export const starters = [
  {
    id: 'film', try: '挑一张改片单，把返工和等确认的时间分开记。', tag: 'AI 视频', title: '一条 AI 广告片，最后是谁在改？',
    body: '下一版，你会把时间花在提高画质，还是让客户早点确认？翻翻上一次的修改单，哪条意见最费时间？想听听做片子的人，也想听听最后签字的人怎么说。',
  },
  {
    id: 'kitchen', try: '选两个下雨天，一个上课日、一个周末，对比同一道菜剩了多少。', tag: '小店经营', title: '明天下雨，饭馆该少备几份菜？',
    body: '假如店开在学校边上，天气和校历，哪一个对客流影响更大？如果你在店里帮过忙，能讲讲有哪一次，你原以为菜会剩，结果早早就卖完了吗？',
  },
  {
    id: 'lab', try: '对照一天的机时记录，看看有哪些失败的实验没进记录本。', tag: 'AI for Science', title: '下周只能做十次实验，你会听模型的吗？',
    body: '如果训练数据里很少留下失败的记录，你会拿几次机会去试模型最看好的配方？想听一次你推翻推荐结果的经历。只聊你怎么判断，不用给出配方。',
    source: '/notes/missing-runs/', sourceTitle: '做了十次实验，为什么表里只有四行？',
  },
  {
    id: 'shift', try: '找一张维修工单，倒查有没有报警，以及当班的人做了什么。', tag: '工业 AI', title: '第一次误报以后，师傅还会看下一条报警吗？',
    body: '假设工具能听出电机的异响。哪一次报警，真的改变了车间的安排？如果一直没人去看，是报错得太多，还是看了也做不了什么？',
    source: '/essays/listening-to-machines/', sourceTitle: '听得出机器的异响，就能进车间了吗？',
  },
  {
    id: 'first', try: '把自己做的小工具借给一个人。一周里不催他，看看他会不会再用。', tag: '找方向', title: '你给自己做的小工具，后来谁也用上了？',
    body: '为了省一点麻烦，你自己想了个办法。第一个主动来借用的人是谁？他拿去做了什么让你意外的事？一张表、一个小程序，甚至一条手写的规矩都算。',
    source: '/notes/finding-founders/', sourceTitle: '先认识人，再看他发现了什么',
  },
  {
    id: 'motion', try: '不给提示，请一个第一次用的人试试，记下他第一下点了哪里。', tag: '交互设计', title: '看过演示之后，用户会自己上手吗？',
    body: '信号场里有三种不同的变化。如果去掉画面上的提示，你会先点哪里？做过交互设计的朋友，有哪次观察让你决定删掉一段新手教程？',
    source: '/videos/signal-field/', sourceTitle: '移动一个点，画出三种信号场',
  },
];

export function firstStep(id, title) {
  return starters.find(item=>item.id===id && item.title===title)?.try || '找一个亲历过这件事的人，问问他什么时候得出了相反的结论。';
}
