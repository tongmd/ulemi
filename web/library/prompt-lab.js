const methods=[['reflect','错误反思','Reflect'],['ace','规则整理','Playbook'],['ape','示例归纳','Induction'],['awm','流程提炼','Procedure'],['retrieve','相似示例','Examples'],['opro','按得分改写','Score history'],['guard','保守修改','Guarded revision'],['feedback','累计反馈','Feedback'],['budget','单处修改','Edit budget'],['trace','差异比较','Contrast'],['explore','探索新策略','Explore']];
const data=read('lab',{prompt:'',strategy:'reflect',train:'',test:'',runs:[]});
const menu=h('select',{},methods.map(([id,zh,en])=>h('option',{value:id},t(zh,en))));
menu.value=data.strategy;
const input=(key,placeholder)=>h('textarea',{rows:3,value:data[key],placeholder,maxLength:3600});
const promptBox=input('prompt',t('输入待改进的指令','Enter an instruction'));
const example=t('每行输入一个问题，用 | 隔开预期答案','One input | expected answer per line');
const training=input('train',example),test=input('test',example);
function parse(text) {
  return text.trim().split('\n').map(line=>{
    const cut=line.lastIndexOf('|');
    if (cut<=0 || !line.slice(cut+1).trim()) throw Error(example);
    return [line.slice(0,cut).trim(),line.slice(cut+1).trim()];
  });
}
const status=h('p',{role:'status'}),history=h('div',{className:'stack'});
function summarize() {
  history.replaceChildren(...data.runs.map(run=>{
    const list=run.results;
    const count=k=>list.filter(r=>r[k].match).length;
    const report=h('details',{},h('summary',{},run.name+'   '+count('before')+'/'+list.length+' → '+count('after')+'/'+list.length),
      h('small',{},run.limited?t('候选超过长度限制，保留原指令。','Original retained due to edit limit.'):t('候选指令','Candidate')),
      h('p',{},run.candidate),
      btn(t('复制候选','Copy candidate'),()=>showText(t('候选指令','Candidate'),run.candidate)),
      btn(t('用于下一轮','Use in next trial'),()=>{promptBox.value=run.candidate;test.value='';persist();}),
      list.map(row=>h('section',{},h('strong',{},row.input),h('p',{},t('目标 ','Target ')+row.expected),h('p',{},t('原版 ','Original ')+row.before.answer),h('p',{},t('候选 ','Candidate ')+row.after.answer))));
    return report;
  }));
  if(history.firstChild)history.firstChild.open=true;
}
function persist() {
  Object.assign(data,{strategy:menu.value,prompt:promptBox.value,train:training.value,test:test.value});
  write('lab',data);
}
for (const control of [menu,promptBox,training,test]) control.onchange=persist;
const run=btn(t('开始比较','Compare'),async()=>{
  try {
    persist();
    const input={prompt:data.prompt,strategy:data.strategy,train:parse(data.train),test:parse(data.test),
      history:data.runs.filter(r=>r.train===data.train).slice(0,4).map(r=>[r.prompt,r.training_score])};
    if (!input.prompt.trim()||input.train.length>2||input.test.length>3) throw Error(t('请检查指令与样例数量。','Check the instruction and example count.'));
    const keys=input.train.concat(input.test).map(x=>x[0].toLowerCase());
    if (new Set(keys).size!==keys.length) throw Error(t('训练和验证问题不能重复。','Use distinct inputs for training and validation.'));
    run.disabled=true;status.textContent=t('正在评测，请保持此窗口打开。','Evaluating. Leave this window open.');
    const train=data.train,name=menu.selectedOptions[0].text;
    const result=await window.ulemi.experiment(input);
    data.runs.unshift({...result,prompt:input.prompt,name,train});
    data.runs.length=Math.min(data.runs.length,10);
    persist();summarize();status.textContent=t('已完成，按答案去掉首尾空白后完全匹配计分。','Complete. Exact match after trimming whitespace.');
  }catch(e){status.textContent=e.message;}finally{run.disabled=false;}
},'primary');
root.append(field(t('原始指令','Instruction'),promptBox),field(t('改进方式','Strategy'),menu),field(t('训练样例  1–2 条','Training examples  1–2'),training),field(t('独立验证  1–3 条','Holdout  1–3'),test),h('small',{},t('优化时只使用训练样例。两版指令分别在验证题上作答。调过指令后请更换验证题。','Only training examples inform the revision. Both versions answer held-out inputs. Use fresh validation inputs after each edit.')),run,status,history);
summarize();
