const params=[
  ['model_name_or_path',t('模型名称或路径','Model name or path'),'Qwen/Qwen3-4B-Instruct-2507'],
  ['dataset',t('已注册的数据集','Registered dataset'),'alpaca_en_demo'],
  ['template',t('对话模板','Chat template'),'qwen3_nothink'],
  ['learning_rate',t('学习率','Learning rate'),.0001,1e-12,1],
  ['num_train_epochs',t('训练轮数','Epochs'),3,.01,10000],
  ['lora_rank',t('LoRA 秩','LoRA rank'),8,1,4096,true],
  ['lora_alpha',t('LoRA 缩放系数','LoRA alpha'),16,1,65536,true],
  ['lora_target',t('LoRA 模块','LoRA target'),'all'],
  ['cutoff_len',t('最大序列长度','Sequence length'),2048,1,1048576,true],
  ['per_device_train_batch_size',t('每张卡的批量','Batch per device'),1,1,4096,true],
  ['gradient_accumulation_steps',t('梯度累积步数','Gradient accumulation'),8,1,65536,true],
  ['output_dir',t('输出目录','Output directory'),'saves/experiment/lora']
];
const inputs={},config=read('config',{}),archive=read('runs',[]);
const fieldset=h('section',null,h('h2',null,t('LoRA 监督微调','LoRA fine-tuning')));
const results=h('div',{className:'stack'}),history=h('section'),yaml=h('pre',{className:'code-view'});
function update(){
  const lines=['stage: sft','do_train: true','finetuning_type: lora','report_to: none','logging_steps: 10'];
  for(const [id,label] of params){
    const input=inputs[id];
    if(!input.checkValidity()||!input.value.trim()){
      yaml.textContent=t('请检查 ','Check ')+label;return;
    }
    config[id]=input.type==='number'?input.valueAsNumber:input.value.trim();
    const value=id==='learning_rate'?config[id].toExponential().replace(/^(\d)e/,'$1.0e'):JSON.stringify(config[id]);
    lines.push(id+': '+value);
  }
  yaml.textContent=lines.join('\n');
  return yaml.textContent;
}
for(const [id,label,initial,min,max,integer] of params){
  const input=h('input',{value:config[id]??initial,type:min?'number':'text',min,max,step:integer?1:'any',maxLength:300,required:true});
  input.oninput=update;input.onchange=()=>{if(update())write('config',config);};
  inputs[id]=input;fieldset.append(field(label,input));
}
const generate=btn(t('复制 YAML','Copy YAML'),()=>{
  const text=update();
  if(!text)return notify(yaml.textContent);
  write('config',config);showText('train.yaml',text);
},'primary');
update();
fieldset.append(h('div',{className:'actions'},generate,btn(t('训练命令','Training command'),()=>showText('LlamaFactory','llamafactory-cli train train.yaml'))),
  h('details',null,h('summary',null,t('检查 YAML','Review YAML')),yaml),
  h('small',null,t('确认模型、对话模板和数据集对应，在训练环境中运行命令。','Check template and dataset compatibility. Run the command in your training environment.')));
function summarize(series) {
  const rows=[...series].sort(([a],[b])=>a-b);
  if(!rows.length)return null;
  const first=rows[0],last=rows.at(-1);
  let best=first,high=first[1];
  for(const point of rows){
    if(point[1]<best[1])best=point;
    high=Math.max(high,point[1]);
  }
  // Bound each archived preview without changing summary statistics.
  const samples=Math.min(rows.length,200);
  const preview=Array.from({length:samples},(_,i)=>rows[Math.round(i*(rows.length-1)/Math.max(1,samples-1))]);
  return {first,last,best,high,count:rows.length,preview};
}
function chart(label,s){
  if(!s)return;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),line=document.createElementNS(svg.namespaceURI,'polyline');
  svg.setAttribute('class','track');svg.setAttribute('viewBox','0 0 320 130');svg.setAttribute('aria-label',label);
  const [i,a]=s.first,[j,b]=s.last,[k,low]=s.best;
  line.setAttribute('points',s.preview.map(([step,y])=>[12+296*(step-i)/(j-i||1),118-106*(y-low)/(s.high-low||1)].join(',')).join(' '));
  svg.append(line);
  const reading=h('output');
  const cursor=h('input',{type:'range',min:0,max:s.preview.length-1,value:s.preview.length-1,'aria-label':label});
  cursor.oninput=()=>{
    const [step,value]=s.preview[+cursor.value];
    reading.textContent='Step '+step+'   '+label+' '+value;
  };
  cursor.oninput();
  return h('article',null,h('h3',null,label),
    s.count>1&&h('p',null,'Step '+i+' → '+j+'   '+label+' '+a+' → '+b),
    s.count>1&&svg,reading,s.count>1&&cursor,
    h('small',null,t('最低值 '+low+'（Step '+k+'），共 '+s.count+' 条记录','Minimum '+low+' at step '+k+' across '+s.count+' records')));
}
function view(run){
  return h('article',null,h('h3',null,run.name),h('small',null,new Date(run.at).toLocaleString()+'   '+run.skipped+t(' 行未采用',' skipped rows')),
    chart('Loss',run.loss),chart('Eval loss',run.eval));
}
function list(){
  history.hidden=!archive.length;
  history.replaceChildren(h('h2',null,t('历史记录','History')),
    ...archive.map(run=>h('details',null,h('summary',null,run.name+'  '+new Date(run.at).toLocaleDateString()),view(run),
      btn(t('删除记录','Delete record'),()=>{archive.splice(archive.indexOf(run),1);write('runs',archive);list();},'danger'))));
}
const file=h('input',{type:'file',hidden:true,accept:'.jsonl,.txt,.log,text/plain,application/json'});
file.onchange=async()=>{
  const f=file.files[0];if(!f)return;
  file.value='';
  if(f.size>12*1024*1024)return notify(t('日志不得超过 12 MiB','Log size limit is 12 MiB'));
  const train=new Map(),valid=new Map();
  let skipped=0;
  file.disabled=true;
  try{
    for(const row of (await f.text()).split('\n')){
      if(!row.trim())continue;
      try{
        const data=JSON.parse(row),step=data.current_steps??data.step??data.global_step;
        if(!Number.isSafeInteger(step)||step<0){skipped++;continue;}
        if(Number.isFinite(data.loss))train.set(step,data.loss);
        if(Number.isFinite(data.eval_loss))valid.set(step,data.eval_loss);
        if(!Number.isFinite(data.loss)&&!Number.isFinite(data.eval_loss))skipped++;
      }catch{skipped++;}
    }
    if(!train.size&&!valid.size)return notify(t('日志需要步数和数值型 loss 或 eval_loss。','Expected step and numeric loss or eval_loss.'));
    const run={at:Date.now(),name:f.name,loss:summarize(train),eval:summarize(valid),skipped};
    const save=btn(t('保存摘要','Save summary'),()=>{
      if(archive.length>=15)return notify(t('最多归档 15 份，请先移除旧记录。','Remove an old summary to archive another.'));
      archive.unshift(run);write('runs',archive);save.disabled=true;list();
    });
    results.replaceChildren(view(run),save);
  }catch(e){notify(e.message);}finally{file.disabled=false;}
};
root.append(h('section',null,file,btn(t('导入训练日志','Load training log')+'  trainer_log.jsonl',()=>file.click()),results),history,fieldset);
list();
