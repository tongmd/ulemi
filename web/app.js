'use strict';
const $ = selector => document.querySelector(selector);
const strings = {
  en: {
    memory:'Canon Memory', intro:'Describe an app, then keep using and shaping it as your work changes.',
    promptLabel:'Describe an app', placeholder:'A reading list with a checklist and space for notes',
    create:'Create app ↗', harness:'Harness', starters:'Start with', gallery:'Your apps', back:'← Your apps',
    activity:'Activity & Eval', revise:'Revise', empty:'Your saved apps will appear here.',
    records:'saved records', archive:'Archive', archived:'Archived', restore:'Restore', pin:'Pin', unpin:'Unpin', remove:'Delete', confirm:'Delete this app from your gallery?',
    queued:'Preparing workspace…', generating:'Building the app…', delta:'Receiving the design…',
    done:'Saved', change:'What should change?', revisePlaceholder:'Add a section for books I want to lend',
    apply:'Apply revision', read:'snapshot', latest:'GUI score', noActivity:'No execution receipts yet.',
    fallback:'Local preferences', reachable:'Canon connected', learning:'Enable learning',
    durable:'Add a durable preference', add:'Save preference', edit:'Save changes', forget:'Forget',
    pending:'Checking', configured:'Configured', live:'Verified', failed:'Probe failed', unavailable:'Unavailable',
    all:'All', incomplete:'To do', sort:'Sort A–Z', defaultSort:'Original order', paper:'Paper', carbon:'Carbon',
    reading:'Reading List', packing:'Trip Packing', dinner:'Dinner Planner', research:'Research Card Workbench',
    unsaved:'Could not save this change', saved:'Saved', requestFailed:'Request failed', proseError:'The app could not be generated.'
  },
  zh: {
    memory:'Canon 知我', intro:'描述你想要的应用，随时回来使用，也可以按需要继续修改。',
    promptLabel:'描述应用', placeholder:'一个可以勾选书目、记录笔记的阅读清单',
    create:'创建应用 ↗', harness:'推理工具', starters:'从示例开始', gallery:'我的应用', back:'← 我的应用',
    activity:'记录与评估', revise:'修订', empty:'已保存的应用将显示在这里。',
    records:'条保存记录', archive:'归档', archived:'已归档', restore:'恢复', pin:'置顶', unpin:'取消置顶', remove:'删除', confirm:'从应用列表删除这个应用？',
    queued:'正在准备工作区…', generating:'正在构建应用…', delta:'正在接收设计…',
    done:'已保存', change:'想修改什么？', revisePlaceholder:'添加一个想借给朋友的书目区域',
    apply:'应用修订', read:'快照', latest:'界面评分', noActivity:'暂无执行记录。',
    fallback:'本地偏好', reachable:'Canon 已连接', learning:'启用学习',
    durable:'添加长期偏好', add:'保存偏好', edit:'保存修改', forget:'忘记',
    pending:'检查中', configured:'已配置', live:'已验证', failed:'验证失败', unavailable:'不可用',
    all:'全部', incomplete:'未完成', sort:'按名称排序', defaultSort:'原始顺序', paper:'纸色', carbon:'碳色',
    reading:'阅读清单', packing:'出行清单', dinner:'今晚吃什么', research:'科研卡片台',
    unsaved:'无法保存修改', saved:'已保存', requestFailed:'请求失败', proseError:'应用生成失败。'
  }
};
const names = {native:'Native',codex:'Codex',claude:'Claude',agy:'Antigravity',dsh:'DSH',qwen:'Qwen',zcode:'ZCode',opencode:'OpenCode'};
const starters = ['reading','packing','dinner','research'];
let locale = localStorage.getItem('ulemi.language') === 'zh' ? 'zh' : 'en';
let theme = localStorage.getItem('ulemi.theme') === 'carbon' ? 'carbon' : 'paper';
let harness = localStorage.getItem('ulemi.harness') || 'native';
let statuses = [];
let current;
let gallery = {apps:[]};
let archived = false;
let drawerMode;
let loadSequence = 0;
let generating = false;
const records = new Map();
const pending = new Map();
const uiState = new Map();

const t = key => strings[locale][key] ?? key;
const elapsed = value => Number.isFinite(value) ? `${value < 10 ? value.toFixed(2) : value.toFixed(0)} ms` : '—';
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}
function button(label, className, action) {
  const node = element('button', className, label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
function notice(message) {
  const banner = $('#notice');
  banner.textContent = message;
  banner.hidden = !message;
}
async function api(url, method = 'GET', data) {
  const options = {method};
  if (data !== undefined) {
    options.headers = {'Content-Type':'application/json'};
    options.body = JSON.stringify(data);
  }
  const response = await fetch(url, options);
  if (response.ok) return response.status === 204 ? undefined : response.json();
  const body = await response.json().catch(() => ({}));
  const error = new Error(body.error || `${t('requestFailed')} (${response.status})`);
  error.status = response.status;
  throw error;
}
function language() {
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-text]').forEach(node => { node.textContent = t(node.dataset.text); });
  $('#headline').replaceChildren(locale === 'en' ? 'Make an app ' : '按你的方式', element('em','',locale === 'en' ? 'your way.' : '做个应用。'));
  $('#goal').placeholder = t('placeholder');
  $('#theme').textContent = t(theme);
  $('#language').setAttribute('aria-pressed', String(locale === 'zh'));
  $('#starters').replaceChildren(...starters.map(demo => button(t(demo), 'chip', () => generate({demo}))));
  renderHarnesses();
  renderGallery();
  if (current) renderStage();
}
function renderHarnesses() {
  $('#chosen').textContent = names[harness] || names.native;
  $('#harnesses').replaceChildren(...Object.entries(names).map(([id, label]) => {
    const status = statuses.find(item => item.id === id);
    const chip = button('', 'chip', () => {
      harness = id;
      localStorage.setItem('ulemi.harness', id);
      renderHarnesses();
    });
    const state = status?.state || 'pending';
    chip.dataset.state = state;
    chip.title = [label, t(state), status?.detail].filter(Boolean).join(' · ');
    chip.setAttribute('aria-label', `${label} · ${t(state)}`);
    chip.setAttribute('aria-pressed', String(harness === id));
    chip.append(element('span','dot'), label);
    if (status?.ttft_ms != null) chip.append(element('span','mono',elapsed(status.ttft_ms)));
    return chip;
  }));
}
function renderGallery() {
  const cards = $('#cards');
  $('#archive-toggle').textContent = t(archived ? 'back' : 'archived');
  $('#read-speed').textContent = gallery.read_ms == null ? '' : `${t('read')} · ${elapsed(gallery.read_ms)}`;
  cards.replaceChildren();
  if (!gallery.apps.length) cards.append(element('p','empty',t('empty')));
  for (const app of gallery.apps) {
    const url = `#app/${app.id}`;
    const card = element('article','gallery-card');
    const link = element('a','card-preview');
    link.href = url;
    link.setAttribute('aria-label', app.title);
    const specimen = element('div','specimen');
    specimen.append(element('p','specimen-title',app.title));
    for (const label of app.preview || []) specimen.append(element('p','',label));
    link.append(specimen);
    const copy = element('div','card-copy');
    const name = element('a','',app.title);
    name.href = url;
    const title = element('h3');
    title.append(name);
    copy.append(title,element('p','mono',`${app.mode.toUpperCase()}  ·  v${app.version}  ·  ${names[app.harness] || app.harness}`));
    const footer = element('div','card-foot');
    footer.append(element('p','mono',`${app.record_count} ${t('records')}`),button(t('remove'),'',async () => {
      if (!confirm(t('confirm'))) return;
      try {
        await api(`/api/apps/${app.id}`,'DELETE');
        await refreshGallery();
      } catch (error) { notice(error.message); }
    }));
    const controls = element('div','actions');
    controls.append(button(t(app.pinned ? 'unpin' : 'pin'),'',safe(() => setFlag(app,'pinned',!app.pinned))),
      button(t(app.archived ? 'restore' : 'archive'),'',safe(() => setFlag(app,'archived',!app.archived))));
    controls.append(footer.lastChild);
    footer.append(controls);
    card.append(link,copy,footer);
    cards.append(card);
  }
}
async function refreshGallery() {
  gallery = await api(archived ? '/api/apps?archived=true' : '/api/apps');
  renderGallery();
}
async function setFlag(app,flag,value) {
  await api(`/api/apps/${app.id}/layout/${flag}`,'PUT',value);
  await refreshGallery();
}
async function refreshHarnesses() {
  statuses = await api('/api/harnesses');
  renderHarnesses();
}
function showStage(show) {
  $('#workspace').hidden = show;
  $('#stage').hidden = !show;
}
async function route() {
  const sequence = ++loadSequence;
  const id = /^#app\/([a-zA-Z0-9-]+)$/.exec(location.hash)?.[1];
  if (!id) {
    current = undefined;
    if ($('#drawer').open) $('#drawer').close();
    showStage(false);
    await refreshGallery();
    return;
  }
  const [app, stored] = await Promise.all([api(`/api/apps/${id}`),api(`/api/apps/${id}/records`)]);
  if (sequence !== loadSequence) return;
  current = app;
  records.set(id, new Map(Object.entries(stored)));
  for (const [path, change] of pending) {
    if (change.app === id && pending.has(path)) records.get(id).set(change.key,change.value);
  }
  renderStage();
  showStage(true);
}
function renderStage() {
  if (!current) return;
  $('#stage-title').textContent = current.spec.title;
  $('#stage-meta').textContent = `${current.spec.mode.toUpperCase()}  /  v${current.version}  /  ${names[current.harness] || current.harness}`;
  $('#activity').disabled = false;
  $('#revise').disabled = false;
  const canvas = $('#canvas');
  if (current.spec.mode === 'html') {
    const frame = element('iframe');
    frame.title = current.spec.title;
    frame.setAttribute('sandbox','allow-scripts');
    frame.src = `/runtime/${current.id}?v=${current.version}`;
    canvas.replaceChildren(frame);
  } else {
    canvas.replaceChildren(renderNode(current.spec.root, current.id, 0));
  }
}
function progress() {
  const region = element('div','progress');
  region.setAttribute('role','status');
  const label = element('p','mono',t('queued'));
  const meter = element('progress');
  const skeleton = element('div','skeleton');
  skeleton.setAttribute('aria-hidden','true');
  skeleton.append(element('i'),element('i'),element('i'));
  region.append(label,meter,skeleton);
  let output = '';
  return {region,update(value) {
    if (typeof value.delta === 'string' && output.length < 400000) output += value.delta;
    const name = /"title"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(output)?.[1];
    const patch = /"path"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(output)?.[1];
    if (name || patch) {
      try {
        const description = JSON.parse(name || patch);
        const preview = element('p','mono',String(description).slice(0,120));
        skeleton.replaceChildren(preview);
      } catch { /* Keep the skeleton until the token stream forms valid JSON. */ }
    }

    label.textContent = [t(value.status),value.ttft_ms != null ? `${elapsed(value.ttft_ms)} TTFT` : ''].filter(Boolean).join(' · ');
    if (value.status === 'done') { meter.max = 1; meter.value = 1; }
    if (value.status === 'delta') { meter.max = 1; meter.value = Math.min(.92,.18 + Math.log1p(value.bytes)/12); }
  }};
}
function listen(id, onMessage) {
  return new Promise((resolve,reject) => {
    const sse = new EventSource(`/api/jobs/${id}/events`);
    sse.onmessage = event => {
      const message = JSON.parse(event.data);
      onMessage(message);
      if (message.status === 'done') { sse.close(); resolve(message); }
      if (['failed','interrupted'].includes(message.status)) {
        sse.close();
        reject(new Error(message.error || t('proseError')));
      }
    };
    sse.onerror = async () => {
      sse.close();
      try {
        const job = await api(`/api/jobs/${id}`);
        if (job.status === 'done') resolve(job);
        else reject(new Error(job.error || t('proseError')));
      } catch (error) { reject(error); }
    };
  });
}
function makeRequestId() {
  const browserCrypto = globalThis.crypto;
  if (typeof browserCrypto?.randomUUID === 'function') return browserCrypto.randomUUID();
  if (typeof browserCrypto?.getRandomValues === 'function') {
    const bytes = browserCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  return `${Date.now().toString(16)}-${Math.floor(Math.random() * 2 ** 52).toString(16)}`;
}
async function generate(data, revision) {
  if (generating) return;
  generating = true;
  notice('');
  const feed = progress();
  const create = $('#create');
  create.disabled = true;
  if (revision) {
    $('#drawer-body').append(feed.region);
  } else {
    $('#stage-title').textContent = t('queued');
    $('#stage-meta').textContent = names[harness];
    $('#activity').disabled = true;
    $('#revise').disabled = true;
    $('#canvas').replaceChildren(feed.region);
    showStage(true);
  }
  try {
    const endpoint = revision ? `/api/apps/${revision.id}/revise` : '/api/apps';
    const result = await api(endpoint,'POST',{
      ...data, request_id: makeRequestId(), locale,
      ...(revision ? {expected_version:revision.version} : {harness}),
    });
    await listen(result.job_id, feed.update);
    if (revision) {
      await route();
      if ($('#drawer').open && drawerMode === 'revise') {
        $('#drawer-body').replaceChildren(element('p','',`${t('done')} · v${current.version}`),feed.region);
      }
    } else {
      location.hash = `app/${result.app_id}`;
      $('#goal').value = '';
    }
    await refreshHarnesses();
  } catch (error) {
    feed.region.remove();
    if (revision && $('#drawer').open) $('#drawer-body').append(element('p','notice',error.message));
    else { showStage(false); notice(error.message); }
  } finally {
    create.disabled = false;
    generating = false;
  }
}
function recordHash(text, radix = 36) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(radix);
}
function save(app, key, value, traditionalKey = false) {
  const store = records.get(app);
  if (value === undefined) store?.delete(key);
  else store?.set(key,value);
  const path = `/api/apps/${app}/records/${traditionalKey ? `html.${recordHash(key,16).padStart(8,"0")}` : key}`;
  let change = pending.get(path);
  if (change) {
    change.value = value;
    change.latest = traditionalKey && value !== undefined ? {key,value} : value;
    change.changed = true;
    return change.task;
  }
  change = {app,key,value,latest:traditionalKey && value !== undefined ? {key,value} : value,changed:true};
  pending.set(path,change);
  change.task = (async () => {
    while (change.changed) {
      change.changed = false;
      const latest = change.latest;
      for (let attempt = 0; ; attempt++) {
        try {
          await api(path,latest === undefined ? 'DELETE' : 'PUT',latest);
          break;
        } catch (error) {
          if (error.status !== 503 || attempt >= 3) throw error;
          await new Promise(resolve => setTimeout(resolve,1000));
        }
      }
    }
  })().catch(error => { notice(`${t('unsaved')} · ${error.message}`); }).finally(() => pending.delete(path));
  return change.task;
}
function renderNode(node, app, depth) {
  if (!node || depth > 12 || !/^[\w.-]{1,96}$/.test(node.id)) return element('div');
  const props = node.props || {};
  const stored = records.get(app);
  const key = `node.${node.id}`.length <= 96 ? `node.${node.id}` : `node.${recordHash(node.id)}`;
  const localKey = `${app}/${node.id}`;
  const kids = () => (node.children || []).map(child => renderNode(child,app,depth+1));
  let el;
  switch (node.type) {
    case 'Text': el = element('p','',props.text); break;
    case 'Heading': el = element('h2','a2-heading',props.text); break;
    case 'Badge': el = element('span','a2-badge',props.text); break;
    case 'Divider': el = element('hr','a2-divider'); break;
    case 'Stack': el = element('div','a2-stack'); el.append(...kids()); break;
    case 'Grid':
      el = element('div','a2-grid'); el.style.setProperty('--columns',String(Math.min(4,Math.max(1,Number(props.columns) || 2))));
      el.append(...kids()); break;
    case 'Card':
      el = element('section','a2-card');
      if (props.title) el.append(element('h3','',props.title));
      el.append(...kids()); break;
    case 'Image':
      el = element('img','a2-image'); el.alt = props.alt || '';
      if (typeof props.src === 'string' && props.src.startsWith('https://')) el.src = props.src;
      break;
    case 'List':
      el = element('ul','a2-list');
      el.append(...(props.items || []).map(item => element('li','',item))); break;
    case 'Checklist': {
      el = element('div','checklist');
      const preferences = uiState.get(localKey) || {sort:false, filter:false};
      uiState.set(localKey,preferences);
      const tools = element('div','check-tools');
      const list = element('div','checklist');
      const options = [];
      const seen = new Map();
      if (props.label) el.append(element('p','',props.label));
      const filter = button('', 'quiet', () => { preferences.filter = !preferences.filter; refresh(); });
      const sort = button('', 'quiet', () => { preferences.sort = !preferences.sort; refresh(); });
      for (const item of props.items || []) {
        const index = seen.get(item) || 0;
        seen.set(item,index + 1);
        const id = `check.${recordHash(node.id)}.${recordHash(item)}.${index}`;
        const label = element('label');
        const check = element('input');
        check.type = 'checkbox';
        check.checked = Boolean(stored?.get(id));
        label.append(check,element('span','',item));
        check.addEventListener('change', () => {
          const start = performance.now();
          if (preferences.filter) label.hidden = check.checked;
          check.dataset.localMs = (performance.now()-start).toFixed(3);
          void save(app,id,check.checked);
        });
        options.push({item,label,check});
      }
      function refresh() {
        filter.textContent = preferences.filter ? t('all') : t('incomplete');
        filter.setAttribute('aria-pressed',String(preferences.filter));
        sort.textContent = preferences.sort ? t('defaultSort') : t('sort');
        sort.setAttribute('aria-pressed',String(preferences.sort));
        const ordered = preferences.sort ? options.slice().sort((a,b) => a.item.localeCompare(b.item)) : options;
        for (const option of ordered) { option.label.hidden = preferences.filter && option.check.checked; list.append(option.label); }
      }
      tools.append(filter,sort);
      el.append(tools,list);
      refresh();
      break;
    }
    case 'Input': {
      el = element('label','field',props.label || props.placeholder || 'Input');
      const input = element('input');
      input.value = stored?.get(key) ?? props.value ?? '';
      input.placeholder = props.placeholder || '';
      input.maxLength = 8000;
      input.addEventListener('input', () => void save(app,key,input.value));
      el.append(input);
      break;
    }
    case 'Button':
      el = button(props.label,'primary',async () => {
        try {
          if (props.action === 'save') { await save(app,key,new Date().toISOString()); notice(t('saved')); }
          if (props.action === 'ai') {
            const response = await api(`/api/apps/${app}/ai`,'POST',{prompt:props.prompt,context:{}});
            notice(typeof response.answer === 'string' ? response.answer : JSON.stringify(response.answer));
          }
        } catch (error) { notice(error.message); }
      });
      break;
    case 'Metric':
      el = element('section','a2-card');
      el.append(element('p','mono',props.label),element('strong','a2-metric',props.value)); break;
    case 'Tabs': {
      el = element('section');
      const tabs = element('div','tab-list');
      tabs.setAttribute('role','tablist');
      const panels = kids();
      const controls = (props.labels || []).map((label,index) => {
        const tab = button(label,'chip',() => select(index));
        tab.setAttribute('role','tab');
        return tab;
      });
      function select(index) {
        uiState.set(localKey,index);
        panels.forEach((panel,i) => {
          panel.hidden = i !== index;
          panel.setAttribute('role','tabpanel');
          controls[i].setAttribute('aria-pressed',String(i === index));
          controls[i].setAttribute('aria-selected',String(i === index));
        });
      }
      tabs.append(...controls);
      el.append(tabs,...panels);
      select(Math.min(uiState.get(localKey) || 0, panels.length-1));
      break;
    }
    case 'Chart': {
      el = element('div','chart');
      const values = props.values || [];
      const max = Math.max(1,...values);
      const min = Math.min(0,...values);
      if (props.label) el.append(element('p','',props.label));
      values.forEach((value,index) => {
        const row = element('div','chart-row');
        const label = props.labels?.[index] || String(index+1);
        const meter = element('meter');
        meter.max = max; meter.min = min; meter.value = value;
        meter.setAttribute('aria-label',`${label}: ${value}`);
        row.append(element('span','',label),meter);
        el.append(row);
      });
      break;
    }
    default: el = element('div');
  }
  if (/^#[0-9a-f]{6}$/i.test(props.color)) el.style.color = props.color;
  if (/^#[0-9a-f]{6}$/i.test(props.background)) el.style.backgroundColor = props.background;
  return el;
}
function drawer(mode) {
  drawerMode = mode;
  $('#drawer-title').textContent = t(mode);
  $('#drawer-body').replaceChildren();
  if (!$('#drawer').open) $('#drawer').showModal();
  return $('#drawer-body');
}
function revisionDrawer() {
  const body = drawer('revise');
  const app = current;
  const form = element('form');
  const label = element('label','',t('change'));
  label.htmlFor = 'revision-prompt';
  const input = element('textarea');
  input.id = 'revision-prompt'; input.required = true; input.rows = 4;
  input.placeholder = t('revisePlaceholder');
  const submit = element('button','primary',t('apply'));
  form.append(label,input,element('p','mono',`${names[app.harness]} · v${app.version}`),submit);
  form.addEventListener('submit',async event => {
    event.preventDefault();
    if (!input.value.trim()) return;
    submit.disabled = true;
    await generate({prompt:input.value},app);
    submit.disabled = false;
  });
  body.append(form);
  input.focus();
}
async function memoryDrawer() {
  const body = drawer('memory');
  const status = await api('/api/memory');
  if (drawerMode !== 'memory' || !$('#drawer').open) return;
  const label = element('label','',t('learning'));
  const check = element('input'); check.type = 'checkbox'; check.checked = status.learning;
  label.prepend(check,' ');
  check.addEventListener('change',() => updateMemory({learning:check.checked}));
  body.append(element('p','mono',t(status.reachable ? 'reachable' : 'fallback')),label);
  const form = element('form');
  const text = element('textarea');
  text.placeholder = t('durable'); text.setAttribute('aria-label',t('durable')); text.required = true; text.maxLength = 1500;
  form.append(text,element('button','primary',t('add')));
  form.addEventListener('submit',event => { event.preventDefault(); void updateMemory({text:text.value}); });
  body.append(form);
  for (const rule of status.rules) {
    const row = element('div','memory-rule');
    const value = element('textarea');
    value.value = rule.text; value.setAttribute('aria-label',t('durable')); value.maxLength = 1500;
    const actions = element('div','actions');
    actions.append(button(t('edit'),'quiet',() => updateMemory({id:rule.id,text:value.value})),button(t('forget'),'quiet',() => updateMemory({id:rule.id,forget:true})));
    row.append(value,actions);
    body.append(row);
  }
}
async function updateMemory(payload) {
  try { await api('/api/memory','PUT',payload); await memoryDrawer(); }
  catch (error) { $('#drawer-body').append(element('p','notice',error.message)); }
}
async function activityDrawer() {
  const id = current.id;
  const body = drawer('activity');
  const [activity, gui] = await Promise.all([api(`/api/apps/${id}/activity`),api(`/evaluator/gui?app_id=${id}`)]);
  if (drawerMode !== 'activity' || !$('#drawer').open) return;
  body.append(element('p','mono',`${t('latest')} · ${gui.score ?? '—'}`));
  for (const issue of gui.issues || []) body.append(element('p','',issue));
  if (!activity.length) body.append(element('p','',t('noActivity')));
  for (const receipt of activity.slice().reverse()) {
    const row = element('article','receipt');
    row.append(element('p','',`${names[receipt.harness]} · ${t(receipt.status)}`),
      element('p','mono',`v${receipt.version ?? '—'}  ·  ${elapsed(receipt.total_ms)}  ·  ${elapsed(receipt.ttft_ms)} TTFT`));
    if (receipt.error) row.append(element('p','',receipt.error));
    body.append(row);
  }
}
window.addEventListener('message',async event => {
  const frame = $('#canvas iframe');
  const app = current;
  const message = event.data;
  if (!frame || !app || event.source !== frame.contentWindow || event.origin !== 'null' || message?.bridge !== 'ulemi') return;
  if (message.action === 'set' || message.action === 'remove') {
    if (typeof message.key !== 'string' || message.key.length > 512) return;
    if (message.action === 'set' && (typeof message.value !== 'string' || message.value.length > 120000)) return;
    await save(app.id,message.key,message.action === 'set' ? message.value : undefined,true);
  } else if (message.action === 'ai' && typeof message.id === 'string' && typeof message.prompt === 'string') {
    try {
      const result = await api(`/api/apps/${app.id}/ai`,'POST',{prompt:message.prompt,context:message.context ?? {}});
      event.source.postMessage({bridge:'ulemi',id:message.id,result:result.answer},'*');
    } catch (error) {
      event.source.postMessage({bridge:'ulemi',id:message.id,error:error.message},'*');
    }
  }
});
function safe(action) {
  return async (...args) => {
    try { await action(...args); } catch (error) { notice(error.message); }
  };
}
$('#composer').addEventListener('submit',event => {
  event.preventDefault();
  const prompt = $('#goal').value.trim();
  if (prompt) void generate({prompt});
});
$('#language').addEventListener('click',() => {
  locale = locale === 'en' ? 'zh' : 'en';
  localStorage.setItem('ulemi.language',locale);
  language();
});
$('#archive-toggle').addEventListener('click',safe(async () => { archived = !archived; await refreshGallery(); }));
$('#theme').addEventListener('click',() => {
  theme = theme === 'paper' ? 'carbon' : 'paper';
  localStorage.setItem('ulemi.theme',theme);
  document.documentElement.dataset.theme = theme;
  $('#theme').textContent = t(theme);
});
$('#memory').addEventListener('click',safe(memoryDrawer));
$('#activity').addEventListener('click',safe(activityDrawer));
$('#revise').addEventListener('click',revisionDrawer);
$('#close-drawer').addEventListener('click',() => $('#drawer').close());
window.addEventListener('hashchange',safe(route));
language();
void safe(route)();
void safe(refreshHarnesses)();
setInterval(safe(refreshHarnesses),5000);
