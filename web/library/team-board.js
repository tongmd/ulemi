const board=read('tasks',[]);
const save=()=>write('tasks',board);
const form=h('section'),columns=h('div',{className:'stack'});
const taskBy=id=>board.find(row=>row.id===id);
const ready=row=>row.requires.every(id=>taskBy(id)?.done);
const depends=(row,id,seen=new Set())=>{
  if(row.id===id)return true;
  if(seen.has(row.id))return false;
  seen.add(row.id);
  return row.requires.some(other=>depends(taskBy(other),id,seen));
};
function edit(row){
  const lastReport=row?.report;
  const title=h('input',{maxLength:90,value:row?.title||''});
  const owner=h('input',{maxLength:48,value:row?.owner||''});
  const brief=h('textarea',{rows:3,maxLength:900,value:row?.brief||''});
  const report=h('textarea',{rows:4,maxLength:2600,value:row?.report||''});
  const deps=board.filter(other=>!row||!depends(other,row.id));
  const checks=deps.map(other=>h('input',{type:'checkbox',checked:row?.requires.includes(other.id)}));
  function apply(){
    if(row?.report!==lastReport)return notify(t('已有新草稿，请复制尚未保存的编辑再重新打开。','A draft arrived. Copy edits and reopen this task.'));
    if(!title.value.trim())return notify(t('请填写任务','Enter a task'));
    if(!row&&board.length>=40)return notify(t('最多 40 个任务','Up to 40 tasks'));
    const requires=deps.filter((_,i)=>checks[i].checked).map(other=>other.id);
    if(requires.some(id=>!taskBy(id)))return edit(row);
    if(row?.done&&requires.some(id=>!taskBy(id).done))return notify(t('请先重开此任务','Reopen the task first'));
    const task=row||{id:uid(),done:false};
    Object.assign(task,{title:title.value.trim(),owner:owner.value.trim(),brief:brief.value,report:report.value,requires});
    if(!row)board.push(task);
    save();edit();render();
  }
  form.replaceChildren(...[field(t('任务','Task'),title),field(t('负责人或助手角色','Owner or assistant role'),owner),
    field(t('要求','Brief'),brief),row&&field(t('结果','Result'),report),
    deps.length>0&&h('details',null,h('summary',null,t('前置任务','Dependencies')),deps.map((other,i)=>h('label',null,checks[i],other.title))),
    h('div',{className:'actions'},btn(row?t('保存修改','Save'):t('添加任务','Add task'),apply,'primary'),row&&btn(t('取消','Cancel'),()=>edit()))].filter(Boolean));
  if(row){form.scrollIntoView({block:'start'});title.focus();}
}
const running=new Set();
async function draft(row) {
  if(!window.ulemi?.ai||running.has(row.id)||!ready(row))return;
  const summary=()=>JSON.stringify({title:row.title,role:row.owner,brief:row.brief,
    inputs:row.requires.map(id=>{const item=taskBy(id);return [item.title,item.report.slice(0,700)];}).slice(0,12)});
  const input=summary(),prior=row.report;
  running.add(row.id);render();
  try{
    const text=await window.ulemi.ai(t('按任务要求和上游成果撰写可审阅的简短结果。只提供草稿，不能声称执行了外部操作。','Draft a concise deliverable based on the brief and input results. Do not claim any external action.')+'\n'+input);
    if(!ready(row)||summary()!==input||row.report!==prior||row.done)return showText(t('任务已更改，保留草稿供参考','Task changed. Copy the draft if needed.'),text);
    row.report=text.slice(0,2600);save();
  }catch(e){notify(e.message);}
  finally{running.delete(row.id);render();}
}
function card(row){
  const locked=running.has(row.id);
  const toggle=btn(row.done?t('重开','Reopen'):t('标为完成','Complete'),()=>{
    if(row.done&&board.some(other=>other.done&&other.requires.includes(row.id)))return notify(t('请先重开依赖它的任务','Reopen completed dependents first'));
    row.done=!row.done;save();render();
  });
  const remove=btn(t('删除','Delete'),()=>{
    if(board.some(other=>other.requires.includes(row.id)))return notify(t('请先移除对本任务的依赖','Remove dependencies first'));
    board.splice(board.indexOf(row),1);save();edit();render();
  },'danger');
  return h('article',{className:'task'},h('h3',null,row.title),h('small',null,row.owner||t('待分配','Unassigned')),
    row.brief&&h('p',null,row.brief),row.requires.length>0&&h('small',null,t('依赖 ','Requires ')+row.requires.map(id=>taskBy(id).title).join(', ')),
    row.report&&h('details',null,h('summary',null,t('查看结果','View result')),h('p',null,row.report)),
    locked?h('p',null,t('正在起草…','Drafting…')):h('div',{className:'actions'},btn(t('编辑','Edit'),()=>edit(row)),
      !row.done&&!row.report&&ready(row)&&window.ulemi?.ai&&btn(t('助手起草','Draft'),()=>draft(row)),ready(row)&&toggle,remove));
}
function render(){
  const groups=[[],[],[]];
  for(const row of board)groups[row.done?2:ready(row)?0:1].push(row);
  const labels=[t('可执行','Ready'),t('等待前置任务','Blocked'),t('已完成','Completed')];
  columns.replaceChildren(...groups.map((list,i)=>list.length?h('section',{className:'column'},h('h2',null,labels[i]+'  '+list.length),list.map(card)):null).filter(Boolean));
}
const exportReport=btn(t('汇总报告','Collect reports'),()=>showText(t('报告','Reports'),board.map(row=>(row.done?'[x] ':'[ ] ')+row.title+'  '+row.owner+'\n'+row.report).join('\n\n')));
root.append(form,columns,exportReport);edit();render();
