const starter = [
  ['高数', '函数在某点可导，能推出什么连续性结论？', '一定在该点连续。反过来不成立，例如绝对值函数在零点连续但不可导。'],
  ['高数', '单调递增的实数列在什么条件下收敛？', '有上界。极限等于所有项的上确界。'],
  ['高数', '当 x 趋于 0，(1 − cos x) / x² 的极限是多少？', '1/2。用 1 − cos x = 2 sin²(x/2) 化简。'],
  ['线代', '怎样从行列式判断方阵是否可逆？', '行列式不等于零时可逆。行列式为零时各列线性相关。'],
  ['线代', '一个三行五列的矩阵秩为二，齐次方程组解空间的维数是多少？', '3。未知量个数减去秩，即 5 − 2。'],
  ['概率', '两个独立事件的概率分别是 0.4 和 0.5，同时发生的概率是多少？', '0.2。独立事件的交集概率等于各自概率的乘积。'],
  ['概率', '若随机变量 X 的方差是 4，3X + 1 的方差是多少？', '36。加常数不改变方差，乘以 3 使方差扩大到原来的 9 倍。'],
  ['英语', 'The survey was conducted twice. 这里的 conduct 是什么意思？', '开展、实施。整句可译为“这项调查进行了两次”。'],
  ['英语', 'The results are consistent with our prediction. 哪个短语表示“与……相符”？', 'be consistent with。也可以用 agree with 表达相似含义。'],
  ['英语', '如何理解 Few applicants declined the offer. 里的 few？', '几乎没有。整句强调拒绝录用的申请者很少，a few 则表示有一些。']
];
const deck = read('deck', {
  cards: starter.map(([subject,q,a]) => ({subject,q,a,level:0,due:0})), total:0, days:{}
});
let shown, flipped = false;
const save = () => write('deck',deck);
function grade(known) {
  const days = [1,3,7,14,30,60];
  shown.due = Date.now() + (known ? days[shown.level] * 86400000 : 600000);
  shown.level = known ? Math.min(shown.level+1,days.length-1) : 0;
  const day = today();
  deck.days[day] = (deck.days[day] || 0) + 1;
  deck.total++;
  save();
  flipped = false;
  draw();
}
function draw() {
  const due = deck.cards.filter(c => c.due <= Date.now());
  shown = due[0];
  const question = h('article',{className:'stack'});
  if (shown) {
    question.append(h('small', {className:'badge'},shown.subject),h('h2',null,shown.q));
    if (flipped) {
      question.append(h('p',null,shown.a),h('div',{className:'actions'},
        btn(t('10 分钟后再练','Again in 10 min'),()=>grade(false)),
        btn(t('记住了','Got it'),()=>grade(true),'primary')));
    } else question.append(btn(t('查看答案','Reveal answer'),()=>{flipped=true;draw()},'primary'));
  } else {
    const next = new Date(Math.min(...deck.cards.map(c=>c.due)));
    question.append(h('h2',null,t('本轮完成','All caught up')),
      h('p',null,t('下次复习 ','Next review ')+next.toLocaleString()),
      btn(t('检查新到期卡片','Check due cards'),draw));
  }
  const subject = h('input',{maxLength:32,placeholder:t('自主复习','My cards')});
  const q = h('textarea',{rows:2,maxLength:400}), a = h('textarea',{rows:3,maxLength:1000});
  const batch = h('textarea',{rows:5,maxLength:60000,placeholder:t('问题 | 答案','Question | Answer')});
  function add(rows) {
    const error = text => notify(t('未添加，','No cards added. ')+text);
    if (rows.some(r=>r.length!==2 || !r[0] || !r[1] || r[0].length>400 || r[1].length>1000))
      return error(t('检查问题和答案，每行限一对。','Check each question and answer pair.'));
    const seen = new Set(deck.cards.map(c=>c.q));
    const fresh = rows.filter(([text]) => !seen.has(text) && seen.add(text));
    if (!fresh.length) return error(t('问题已存在。','These questions already exist.'));
    if (fresh.length + deck.cards.length > 1200) return error(t('卡片总数上限 1200 张。','Limit of 1,200 cards.'));
    deck.cards.unshift(...fresh.map(([q,a])=>({q,a,subject:subject.value.trim()||t('自主复习','My cards'),level:0,due:0})));
    save(); flipped=false; draw();
    notify(t('新卡片数量 ','New cards ')+fresh.length);
  }
  const editor = h('details',null,h('summary',null,t('制作卡片','Add cards')),
    field(t('科目','Subject'),subject),field(t('问题','Question'),q),field(t('答案','Answer'),a),
    btn(t('添加卡片','Add card'),()=>add([[q.value.trim(),a.value.trim()]]),'primary'),
    field(t('批量导入，每行用 | 或制表符分开问题和答案','One pair per line, split with | or tab'),batch),
    btn(t('批量添加','Import'),()=>add(batch.value.trim().split(/\r?\n/).filter(s=>s.trim()).map(s=>s.split(/[|\t]/).map(v=>v.trim())))));
  const summary = [t('待复习 ','Due ')+due.length,t('今日已练 ','Today ')+(deck.days[today()]||0),
    t('累计练习 ','Reviews ')+deck.total,t('总卡数 ','Cards ')+deck.cards.length];
  const exportCards = () => showText(t('卡片备份','Card backup'),deck.cards.map(c=>[c.q,c.a].map(text=>text.replace(/[\t\r\n]+/g,' ')).join('\t')).join('\n'));
  root.replaceChildren(h('div',{className:'row'},summary.map(v=>h('small',null,v))),question,editor,
    btn(t('导出问答','Export questions'),exportCards));
  window.ulemi?.setContext({selected:shown?[shown.q]:[],progress:summary});
}
draw();
