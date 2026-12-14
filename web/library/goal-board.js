const plan=read('goal',{name:'',steps:[]});
const goal=h('textarea',{rows:3,value:plan.name,maxLength:800,placeholder:t('写下目标和完成标准','Goal and success criteria')});
const list=h('section'),status=h('p',{role:'status'});
const save=()=>{plan.name=goal.value;write('goal',plan);};
goal.onchange=save;
function paint(){
  const complete=plan.steps.filter(s=>s.done).length;
  list.replaceChildren(h('h2',{},t('执行进度','Progress')+'  '+complete+' / '+plan.steps.length),h('progress',{max:plan.steps.length||1,value:complete}));
  for(const step of plan.steps){
    const state=h('input',{type:'checkbox',checked:step.done,onchange:()=>{step.done=state.checked;save();paint();}});
    const task=h('input',{value:step.task,maxLength:400,onchange:()=>{step.task=task.value;save();}});
    const result=h('textarea',{rows:2,value:step.result,placeholder:t('执行结果或验收依据','Result or evidence'),onchange:()=>{step.result=result.value;save();}});
    const solve=btn(t('请助手处理','Ask assistant'),async()=>{
      solve.disabled=true;
      try{
        const past=plan.steps.filter(s=>s.done).map(s=>s.result.slice(0,300)).join('\n').slice(0,2000);
        result.value=step.result=await window.ulemi.ai(t('完成当前步骤，给出可复核的结果。涉及外部操作时列出待办，不能声称已执行。','Work on this step. Give a verifiable result. List any external actions still needed.')+'\n'+goal.value+'\n'+step.task+'\n'+past);
        save();
      }catch(e){notify(e.message);}finally{solve.disabled=false;}
    });
    list.append(h('article',{},h('label',{},state,t('已验收','Verified')),task,result,h('div',{className:'actions'},solve,btn(t('移除','Remove'),()=>{plan.steps.splice(plan.steps.indexOf(step),1);save();paint();}))));
  }
}
const add=task=>plan.steps.push({task,done:false,result:''});
const suggest=btn(t('生成计划','Draft a plan'),async()=>{
  if(!goal.value.trim())return notify(t('请先填写目标','Enter a goal'));
  suggest.disabled=true;
  try{
    const text=await window.ulemi.ai(t('将目标拆为最多六个能单独验收的步骤，每行一步，只给步骤。','Split the goal into up to six verifiable steps. One step per line, no preface.')+'\n'+goal.value);
    text.split('\n').filter(s=>s.trim()).slice(0,6).forEach(s=>add(s.slice(0,400)));
    save();paint();status.textContent=t('请核对步骤，逐项处理并验收。','Review, run, and verify each step.');
  }catch(e){notify(e.message);}finally{suggest.disabled=false;}
},'primary');
root.append(goal,h('div',{className:'actions'},suggest,btn(t('添加步骤','Add step'),()=>{add('');paint();save();})),status,list);
paint();
