'use strict';

let chosenSkill;
const bilingual = (zh,en) => locale === 'zh' ? zh : en;
const pretty = value => JSON.stringify(value,null,2);

function initStudio() {
  const labels = {
    studio:['高级设置','Advanced'], collaborate:['协作','Collaborate'], appHub:['应用中心','Mini apps'], extensionHub:['扩展','Extensions'],
    source:['查看源码','Source'], draft:['起草','Draft'], review:['独立核查','Independent review'],
    provider:['模型服务','Model service'], prompts:['指令','Prompts'], skills:['技能','Skills'], toolList:['工具','Tools'],
    desktop:['桌面对话','Desktop chat'], generator:['创建应用','App creation'], appPrompt:['应用内助手','App assistant'],
    saveSettings:['保存更改','Save changes'], resetSetting:['恢复默认','Restore default'], trace:['运行详情','Run details']
  };
  for (const [key,[zh,en]] of Object.entries(labels)) {
    strings.zh[key]=zh;
    strings.en[key]=en;
  }
  $('#studio').onclick=safe(studioDrawer);
  function clearKey() {
    const key=$('#provider-key');
    if (key) key.value='';
  }
  $('#drawer').addEventListener('close',clearKey);
  window.addEventListener('pagehide',clearKey);
  const team=$('#collaborate');
  team.onclick=()=>{
    const enabled=team.getAttribute('aria-pressed')!=='true';
    team.setAttribute('aria-pressed',String(enabled));
    notice(enabled ? bilingual('下一条消息由两位助手分别起草和核查，再汇总。共调用模型三次，期间不使用工具。','Two assistants draft and check your next message, then combine their answers. Three model calls, no tools.') : '');
    deskModes(!!current); goal.focus();
  };
  $('#chosen-skill').onclick=()=>{ chosenSkill=null; deskModes(!!current); };

}

function deskModes(opened) {
  const team=$('#collaborate'), chosen=$('#chosen-skill');
  if (opened) {team.setAttribute('aria-pressed','false');chosenSkill=null;}
  team.hidden=opened || team.getAttribute("aria-pressed")!=="true";
  chosen.hidden=!chosenSkill;
  if (chosenSkill) {
    chosen.textContent=chosenSkill.name.slice(0,14)+' ×';
    chosen.title=chosenSkill.name;
  }
}
function consumeDeskModes() {
  const team=$('#collaborate');
  const flags={team:team.getAttribute('aria-pressed')==='true',skill:chosenSkill?.id};
  team.setAttribute('aria-pressed','false');
  if (flags.team) notice('');
  chosenSkill=null;
  deskModes(false);
  return flags;
}

function disclosure(label,cls='studio-card') {
  const node=element('details',cls);
  node.append(element('summary','',label));
  return node;
}

function sourceButton(parent,load) {
  let view;
  return button(t('source'),'quiet',safe(async event=>{
    const trigger=event.currentTarget;
    if (view?.isConnected) {view.remove();return;}
    trigger.disabled=true;
    try {
      const spec=await load();
      if (!trigger.isConnected) return;
      const raw=spec.mode==='html' ? spec.html : pretty(spec);
      view=element('section','studio');
      view.append(element('pre','source-code',raw),button(t('copy'),'quiet',safe(async e=>{
        const btn=e.currentTarget;
        await copyAnswer(raw);
        btn.textContent=t('copied');
      })));
      parent.append(view);
      view.scrollIntoView({block:'nearest'});
    } finally {trigger.disabled=false;}
  }));
}

const elapsed = value => value>=1000 ? (value/1000).toFixed(2)+' s' : Math.round(value)+' ms';
function liveChildren(node,children) {
  const snapshot=children.map(c=>c.status).join('/');
  if (node.dataset.phase===snapshot) return;
  const open=[...node.querySelectorAll('details')].map(d=>d.open);
  node.dataset.phase=snapshot;
  const running=children.some(c=>c.status==='running');
  node.replaceChildren(element('div','step-line',running ? bilingual('并行协作','Working in parallel') : bilingual('正在汇总','Combining answers')));
  appendChildren(node,children,open);
}
function appendChildren(node,children,open=[]) {
  children.forEach((child,i)=>{
    const label=t(child.role)+'  '+t(child.status)+(child.total_ms ? '  '+elapsed(child.total_ms) : '');
    const detail=disclosure(label,'');
    detail.open=!!open[i];
    detail.append(element('pre','',child.answer || child.error || t('thinking')));
    node.append(detail);
  });
}
function runDetail(row) {
  const detail=disclosure(t('trace')+(row.total_ms != null ? '  '+elapsed(row.total_ms) : ''),'run-detail');
  let loaded=false;
  detail.ontoggle=async()=>{
    if (!detail.open || loaded) return;
    loaded=true;
    const status=element('div','step-line',t('working'));
    detail.append(status);
    try {
      const result=await api('/api/traces/'+encodeURIComponent(row.trace_id));
      status.textContent=[result.model,t(result.status),result.skill].filter(Boolean).join('  ');
      if (result.children.length) {
        detail.append(element('div','step-line',bilingual('主助手 → 起草与核查 → 汇总','Assistant → Draft and check → Synthesis')));
        appendChildren(detail,result.children);
      }
      for (const step of result.steps) {
        const inner=disclosure((step.ok?'✓ ':'× ')+t(step.name)+'  '+elapsed(step.ms),'');
        for (const [label,value] of [[bilingual('输入','Input'),step.input],[bilingual('输出','Output'),step.output]]) {
          const text=value?.private ?
            [bilingual('已隐藏内容','Content hidden'),value.fields?.join(', '),value.bytes+' B'].filter(Boolean).join('  ') : pretty(value);
          inner.append(element('div','step-line',label),element('pre','',text));
        }
        detail.append(inner);
      }
      detail.append(element('div','step-line',result.run));
    } catch(error) {loaded=false;status.remove();detail.firstChild.textContent=t('trace')+'  '+error.message;}
  };
  return detail;
}

async function studioDrawer() {
  const body=drawer('studio'), box=element('div','studio');
  const tabs=element('nav','studio-tabs'), panel=element('div','studio-panel');
  const message=element('div','studio-muted',t('working'));
  message.setAttribute('role','status');
  box.append(tabs,panel,message);
  body.append(box);
  const path='/api/studio';
  let data;
  try {data=await api(path);}
  catch(error) {message.textContent=error.message;return;}
  if (!box.isConnected) return;
  let settings=data.settings;
  let activeTab, prompt='desktop', selected=settings.skills[0]?.id;
  const note=text=>element('p','studio-muted',text);
  const action=(text,fn,cls='quiet')=>button(text,cls,async event=>{
    const target=event.currentTarget;
    target.disabled=true;
    try {await fn();}
    catch(error) {
      message.textContent=error.status===409 ?
        bilingual('其他页面已经更新了设置。请复制未保存的修改，重新打开后再编辑。','Settings changed in another window. Copy your edits and reopen this panel.') : error.message;
      message.scrollIntoView({block:'nearest'});
    } finally {target.disabled=false;}
  });
  function field(label,key,item,rows) {
    const wrap=element('label','',label), input=element(rows?'textarea':'input');
    input.name=key;
    if (rows) input.rows=rows;
    input.value=item[key];
    input.oninput=()=>{item[key]=input.value;message.textContent='';};
    wrap.append(input);
    return wrap;
  }
  function chooser(label,choices,value,change) {
    const wrap=element('label','',label), input=element('select');
    for (const [key,name] of choices) input.add(new Option(name,key));
    input.value=value;
    input.onchange=()=>{change(input.value);render();};
    wrap.append(input);
    return wrap;
  }
  function toolbar(...items) {
    const bar=element('div','studio-actions');
    bar.append(...items);
    return bar;
  }
  async function save() {
    const sent=pretty(settings);
    const saved=await api(path,'PUT',settings);
    const unchanged=sent===pretty(settings);
    settings.revision=saved.revision;
    if (!settings.skills.some(s=>s.id===chosenSkill?.id && s.enabled)) {chosenSkill=null;deskModes(!!current);}
    message.textContent=unchanged ? bilingual('已保存','Saved') : bilingual('仍有未保存的修改','There are unsaved edits');
    return unchanged;
  }
  async function provider() {
    const url='/api/provider', section=element('section');
    panel.append(section);
    let saved=await api(url);
    if (!section.isConnected) return;
    const services={
      ulemi:[bilingual('Ulemi 默认服务','Ulemi default'),'',saved.default_model],
      openai:['OpenAI','https://api.openai.com/v1','gpt-6.3-astra','responses'],
      deepseek:['DeepSeek','https://api.deepseek.com','deepseek-flash','chat'],
      qwen:['Qwen','https://dashscope.aliyuncs.com/compatible-mode/v1','qwen-plus','chat'],
      gemini:['Gemini','https://generativelanguage.googleapis.com/v1beta/openai','gemini-4-hydrogen','chat'],
      custom:[bilingual('自定义兼容 API','Custom compatible API'),'','','chat']
    };
    function active() {
      if (!saved.custom) return 'ulemi';
      return Object.keys(services).find(id=>services[id][1]===saved.endpoint && services[id][3]===saved.protocol) || 'custom';
    }
    function display(id,draft=id===active()?saved:null) {
      data.model=saved.model;
      section.replaceChildren();
      message.textContent='';
      function control(text,tag='input') {
        const label=element('label','',text), node=element(tag);
        label.append(node); section.append(label);
        return node;
      }
      section.append(note(bilingual('当前模型 ','Current model ')+saved.model+bilingual('。所有设备共用此设置。','. All devices share this setting.')));
      const choice=control(bilingual('服务商','Provider'),'select');
      for (const [key,[name]] of Object.entries(services)) choice.add(new Option(name,key));
      choice.value=id;
      choice.onchange=()=>display(choice.value);
      const [,base,modelName,protocol]=services[id];
      const custom=id!=='ulemi';
      const saveButton=action(custom?bilingual('测试并保存','Test and save'):t('resetSetting'),apply,'primary');
      const pricing=bilingual('自带 API 时 Ulemi 免费，测试和使用费用由服务商收取。','Ulemi is free with your own API key. Your provider may charge for tests and usage.');
      if (!custom) {
        if (saved.custom) section.append(note(bilingual('恢复后将使用 ','Switch back to ')+modelName),toolbar(saveButton));
        else section.append(note(pricing));
        return;
      }
      const endpoint=control(bilingual('服务地址','API base URL'));
      endpoint.type='url';
      endpoint.placeholder='https://api.example.com/v1';
      endpoint.readOnly=id!=='custom';
      endpoint.value=draft?.endpoint??base;
      const model=control(bilingual('模型名','Model name'));
      model.value=draft?.model??modelName;
      const method=control(bilingual('协议','Protocol'),'select');
      method.add(new Option('Chat Completions','chat'));
      method.add(new Option('Responses','responses'));
      method.value=draft?.protocol??protocol;
      method.parentElement.hidden=id!=='custom';
      const key=control(bilingual('API 密钥','API key'));
      key.id='provider-key'; key.type='password';
      for (const field of [key,endpoint,model]) {
        field.autocomplete='off'; field.spellcheck=false; field.autocapitalize='none';
        field.setAttribute('autocorrect','off');
      }
      section.append(note(pricing));
      const row=element('div','studio-row'), consent=element('label'), allow=element('input'), target=element('span');
      allow.type='checkbox';consent.append(allow,target);row.append(consent);
      section.append(row,toolbar(saveButton));
      function validate() {
        let host;
        try {
          const address=new URL(endpoint.value.trim());
          if (address.protocol==='https:' && !address.username && !address.password && !address.search && !address.hash) host=address.host;
        } catch {}
        target.textContent=host?bilingual('我同意将密钥、对话、工作区上下文和工具结果发送至 '+host+'。','I agree to send my key, conversations, workspace context and tool results to '+host+'.'):bilingual('请输入有效的 HTTPS 服务地址。','Enter a valid HTTPS base URL.');
        allow.disabled=!host;
        saveButton.disabled=!host || !allow.checked || !key.value.trim() || !model.value.trim();
      }
      endpoint.oninput=()=>{key.value='';allow.checked=false;validate();};
      model.oninput=key.oninput=allow.onchange=validate;
      validate();
      async function apply() {
        const config={revision:saved.revision,custom};
        if (custom) Object.assign(config,{protocol:method.value,endpoint:endpoint.value.trim(),model:model.value.trim()});
        const pending=api(url,'PUT',custom?{...config,key:key.value.trim()}:config);
        if (custom) key.value='';
        message.textContent=t('working');
        for (const field of section.querySelectorAll('select,input')) field.disabled=true;
        try {
          saved=await pending;
          if (!section.isConnected) return;
          display(active());
          message.textContent=bilingual('已保存。之后的请求将使用 ','Saved. Future requests will use ')+saved.model;
        } catch (error) {
          if (!section.isConnected) return;
          if (error.status===409) {
            saved=await api(url);
            if (!section.isConnected) return;
            display(active());
            message.textContent=bilingual('其他设备已更新设置，请确认后重试。','Settings changed on another device. Check them before trying again.');
          } else {
            display(id,config);
            message.textContent=bilingual('未保存。请检查服务地址、模型和密钥。','Not saved. Check the URL, model and key.');
          }
        }
      }
    }
    display(active());
  }
  function prompts() {
    const section=element('section');
    section.append(chooser(bilingual('系统指令','System prompt'),[['desktop',t('desktop')],['app',t('appPrompt')],['generator',t('generator')]],prompt,id=>prompt=id),
      field(data.model,prompt,settings,11),
      note(bilingual('修改会应用于之后的请求。外部操作仍需确认。','Edits apply to future requests. External actions still require approval.')),
      toolbar(action(t('saveSettings'),save,'primary'),action(t('resetSetting'),()=>{settings[prompt]=data.defaults[prompt];render();})));
    panel.append(section);
  }
  function skills() {
    const section=element('section');
    panel.append(section);
    const item=settings.skills.find(s=>s.id===selected);
    if (item) section.append(chooser(bilingual('当前技能','Selected skill'),settings.skills.map(s=>[s.id,s.name]),selected,id=>selected=id));
    const add=()=>{const skill={id:requestId(),name:bilingual('新技能','New skill'),enabled:true,description:'',body:'',reference:''};settings.skills.push(skill);selected=skill.id;render();};
    if (item) {
      const enabled=element('input'), line=element('div','studio-row'),label=element('label');
      enabled.type='checkbox';
      enabled.checked=item.enabled;
      label.append(enabled,bilingual('启用此技能','Enable this skill'));
      line.append(label,action(bilingual('新建','New'),add));
      section.append(line,field(bilingual('名称','Name'),'name',item),field(bilingual('适用场景','When to use'),'description',item),
        field(bilingual('执行指令','Instructions'),'body',item,5),field(bilingual('参考资料','References'),'reference',item,3));
      const use=action(bilingual('用于下次提问','Use next'),async()=>{
        if (!(await save())) return;
        chosenSkill={...item};
        deskModes(false);
        $('#drawer').close();
        goal.focus();
      });
      use.disabled=!item.enabled;
      enabled.onchange=()=>{item.enabled=enabled.checked;use.disabled=!item.enabled;};
      const remove=()=>{if (!confirm(t('remove')+' '+item.name+'?')) return;settings.skills=settings.skills.filter(s=>s!==item);selected=settings.skills[0]?.id;render();};
      const actions=[action(t('saveSettings'),save,'primary')];
      if (!current) actions.push(use);
      actions.push(action(t('remove'),remove,'danger'));
      section.append(toolbar(...actions));
    } else section.append(toolbar(action(bilingual('新建技能','New skill'),add),action(t('saveSettings'),save,'primary')));
    const transfer=disclosure(bilingual('导入或导出技能','Import or export a skill'));
    const payload=element('textarea');
    payload.setAttribute('aria-label',bilingual('技能文本','Skill JSON'));
    payload.placeholder=bilingual('粘贴技能 JSON','Paste skill JSON');
    const importSkill=()=>{
      const invalid=bilingual('请检查技能名称、执行指令和 JSON 格式。','Check the skill name, instructions and JSON format.');
      let row;
      try { row=JSON.parse(payload.value); } catch { throw Error(invalid); }
      const {name,description='',body,reference=''}=row||{};
      if (![name,description,body,reference].every(v=>typeof v==='string') || !name.trim() || !body.trim()) throw Error(invalid);
      selected=requestId();
      settings.skills.push({name,description,body,reference,id:selected,enabled:false});
      render();
    };
    transfer.ontoggle=()=>{
      if (!item || !transfer.open) return;
      const {name,description,body,reference}=item;
      payload.value=pretty({name,description,body,reference});
    };
    transfer.append(payload,toolbar(action(bilingual('复制 JSON','Copy JSON'),async()=>{
      await copyAnswer(payload.value);
      message.textContent=t('copied');
    }),action(bilingual('导入为停用的新技能','Import disabled copy'),importSkill)));
    section.append(transfer);
    section.append(note(bilingual('保存后生效。启用的技能可以由桌面助手自动选择。','Save to apply. The desktop assistant can select enabled skills automatically.')));
  }
  function toolCard(tool) {
    const title=t(tool.name), card=disclosure(tool.title || title);
    if (title!==tool.name || tool.title) card.append(element('code','',tool.name));
    card.append(element('p','',tool.description),element('pre','',pretty(tool.inputSchema || tool.parameters)));
    return card;
  }
  async function tools() {
    const {tools}=await api(path);
    if (activeTab!=='toolList') return;
    const section=element('section'),filter=element('input');
    filter.type='search';
    filter.placeholder=bilingual('搜索工具','Search tools')+' ('+tools.length+')';
    filter.setAttribute('aria-label',filter.placeholder);
    section.append(filter,note(bilingual('可用工具会随当前应用、对话和账号连接变化。','Availability depends on your apps, conversation and connected accounts.')));
    panel.append(section);
    const cards=tools.map(item=>toolCard(item.function));
    panel.append(...cards);
    filter.oninput=()=>cards.forEach(card=>{card.hidden=!card.textContent.toLowerCase().includes(filter.value.trim().toLowerCase());});
  }
  async function mcp() {
    const servers=await api('/api/mcp');
    if (activeTab!=='MCP') return;
    panel.append(note(bilingual('选择要启用的服务。可在连接中查看和撤销已授予的权限。','Enable a service to use its tools. Review saved permissions under Connections.')));
    for (const server of servers) {
      const section=element('section');
      section.append(element('h3','',server.local ? bilingual('本地日期计算','Local date calculator') : server.label),
        note([server.local?bilingual('本地服务','Local service'):bilingual('远程服务','Remote service'),server.protocol].join('  ')));
      for (const tool of server.tools) section.append(toolCard(tool));
      const change=async()=>{
        if (server.user_token && !server.enabled) return serviceDetail(server,true);
        await api('/api/mcp/'+encodeURIComponent(server.id),'PUT',{enabled:!server.enabled,expected:server.revision});
        if (activeTab==='MCP') render();
      };
      section.append(toolbar(action(server.enabled?bilingual('断开','Disconnect'):bilingual('连接','Connect'),change,server.enabled?'quiet':'primary')));
      panel.append(section);
    }
  }
  const pages={provider,prompts,skills,toolList:tools,MCP:mcp};
  function render() {
    panel.replaceChildren();
    message.textContent='';
    for (const tab of tabs.children) tab.setAttribute('aria-pressed',String(activeTab===tab.dataset.tab));
    const id=activeTab;
    Promise.resolve(pages[id]()).catch(error=>{if (activeTab===id) message.textContent=error.message;});
  }
  for (const key of Object.keys(pages)) {
    const tab=button(t(key),'quiet',()=>{if (key!==activeTab){activeTab=key;render();}});
    tab.dataset.tab=key;
    tabs.append(tab);
  }
  activeTab='prompts';
  render();
}
