'use strict';
const $ = selector => document.querySelector(selector);
const strings = {
  zh: {
    console:'操作台', library:'已归档', gallery:'桌面', memory:'记忆', search:'搜索应用', manage:'管理', activity:'记录', send:'发送',
    create:'创建', placeholder:'一句话描述想创建的应用', empty:'描述一个应用，或点 + 从示例开始', none:'没有找到应用',
    agent:'助手', ask:'让助手操作当前应用', revise:'修改', change:'描述你想修改的界面或功能',
    working:'正在执行…', generating:'正在生成应用…', starters:'从示例开始', confirmAction:'允许助手执行以下指令吗？', canceled:'已取消',
    archive:'归档', restore:'恢复', pin:'置顶', unpin:'取消置顶', remove:'删除', confirm:'从应用列表删除这个应用？',
    fallback:'本地偏好', reachable:'Canon 已连接', learning:'启用学习', durable:'添加长期偏好', add:'保存偏好', edit:'保存修改', forget:'忘记',
    get_app_state:'读取应用', set_field:'更新字段', save_note:'保存笔记', list_notes:'查找笔记', read_note:'读取笔记', fetch_page:'读取网页',
    notes:'笔记', done:'已保存', failed:'执行失败', interrupted:'已中断', noActivity:'暂无记录',
    all:'全部', incomplete:'未完成', sort:'按名称排序', defaultSort:'原始顺序',
    reading:'阅读清单', packing:'出行清单', dinner:'今晚吃什么', research:'科研卡片台',
    unsaved:'无法保存修改', saved:'已保存', requestFailed:'请求失败', proseError:'应用生成失败。'
  },
  en: {
    console:'Desktop', library:'Archive', gallery:'Desktop', memory:'Memory', search:'Search apps', manage:'Manage', activity:'Activity', send:'Send',
    create:'Create', placeholder:'Describe an app to create', empty:'Describe an app or press + to try an example', none:'No apps found',
    agent:'Agent', ask:'Ask a question or give your agent a task', revise:'Edit', change:'Describe what you want to change',
    working:'Working…', generating:'Building your app…', starters:'Start with an example', confirmAction:'Let the agent run this instruction?', canceled:'Canceled',
    archive:'Archive', restore:'Restore', pin:'Pin', unpin:'Unpin', remove:'Delete', confirm:'Delete this app from your gallery?',
    fallback:'Local preferences', reachable:'Canon connected', learning:'Enable learning', durable:'Add a durable preference', add:'Save preference', edit:'Save changes', forget:'Forget',
    get_app_state:'Read app', set_field:'Update field', save_note:'Save note', list_notes:'Find notes', read_note:'Read note', fetch_page:'Read page',
    notes:'Notes', done:'Saved', failed:'Failed', interrupted:'Interrupted', noActivity:'No activity yet',
    all:'All', incomplete:'To do', sort:'Sort A–Z', defaultSort:'Original order',
    reading:'Reading List', packing:'Trip Packing', dinner:'Dinner Planner', research:'Research Card Workbench',
    unsaved:'Could not save this change', saved:'Saved', requestFailed:'Request failed', proseError:'The app could not be generated.'
  }
};
let locale = localStorage.getItem('ulemi.language') || (navigator.language.startsWith('zh') ? 'zh' : 'en');
const t = key => strings[locale]?.[key] ?? key;
const records = new Map(), pending = new Map(), uiState = new Map();
const board = $('#cards'), goal = $('#goal');
let current, drawerMode, apps = [], archived = false, revision = false, busy = false, loadSequence = 0;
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
function appIcon(title, hash) {
  const icons = [
    [/旅行|旅游|出行|行李|机票|行程|路线|天气|东京|travel|trip|pack|flight|weather/i, '#2574A9', 'M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M6 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm3 0v14m6-14v14'],
    [/阅读|读书|书|笔记|日记|文摘|read|book|note|journal|library/i, '#2F5BB7', 'M12 6.5v13m0-13C10.5 5 8 4.5 4.5 4.5v13c3.5 0 6 .5 7.5 2m0-13c1.5-1.5 4-2 7.5-2v13c-3.5 0-6 .5-7.5 2'],
    [/科研|研究|论文|实验|学术|科学|模型|research|paper|lab|science|study|arxiv/i, '#5B4BC4', 'M9 3h6m-5 0v5.5L5.4 17.2Q4.2 19.5 6.8 19.5h10.4q2.6 0 1.4-2.3L14 8.5V3M6.6 15h10.8'],
    [/餐|饭|吃|菜|食|厨|咖啡|茶|dinner|food|meal|cook|recipe|coffee/i, '#C85A28', 'M4 11.5h16v1a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7v-1ZM8 8.5c0-1.4 1-1.9 1-3.3M11.5 8.5c0-1.4 1-1.9 1-3.3M15 8.5c0-1.4 1-1.9 1-3.3'],
    [/清单|待办|日程|安排|计划|习惯|周末|todo|list|plan|task|schedule|daily/i, '#247A54', 'M8 5H6a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3.5h6a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1ZM8.5 12l2 2 5-4.5M8.5 16.5h7'],
    [/账|预算|花销|理财|财务|汇率|budget|finance|bill|money|expense/i, '#1E7266', 'M6 4h12v16.5l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5V4Zm3 5h6m-6 4h4'],
    [/音乐|歌|旋律|播客|通勤|music|audio|song|podcast|radio/i, '#5246C7', 'M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 1 2-2h1.5v6H6a2 2 0 0 1-2-2v-2Zm16 0a2 2 0 0 0-2-2h-1.5v6H18a2 2 0 0 0 2-2v-2Z'],
    [/跑|运动|健身|健康|步数|锻炼|run|sport|fit|health|workout/i, '#1F8A5B', 'M3.5 12h3.5l2.5-6.5 4.5 13 2.5-6.5h4'],
    [/照|相册|摄影|画廊|穿搭|衣橱|photo|album|camera|gallery|outfit|style/i, '#82438A', 'M5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-11A1.5 1.5 0 0 1 5.5 5ZM4 16l4.5-4 3.5 3 3-2.5 5 4M15.5 8.5h.01'],
    [/联系|人脉|朋友|社交|通讯|伙伴|contact|friend|people|team|crm/i, '#168491', 'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5.5 19.5a6.5 6.5 0 0 1 13 0'],
    [/数码|手机|电脑|果机|优选|代码|开发|选型|开源|code|dev|tech|agent|laptop|compare/i, '#3058B8', 'M5 6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5V16H5V6.5ZM3 18.5h18M9.5 10.5l1.7 1.7 3.3-3.4'],
    [0, '#2F6F5E', 'M12 3.5 14.3 9.7 20.5 12l-6.2 2.3L12 20.5l-2.3-6.2L3.5 12l6.2-2.3Z'],
    [0, '#3B62A8', 'M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z'],
    [0, '#B8632C', 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm3.2 5.3-1.8 4.6-4.6 1.8 1.8-4.6Z'],
    [0, '#6A4B9E', 'M12 4.5 4 8.5l8 4 8-4-8-4ZM4 12.5l8 4 8-4M4 16.5l8 4 8-4'],
  ];
  const fallback = icons.filter(([re]) => !re);
  const [, accent, path] = icons.find(([re]) => re && re.test(String(title || ''))) || fallback[(hash >>> 0) % fallback.length];
  const icon = element('span', 'tile-icon');
  icon.style.setProperty('--accent', accent);
  icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  return icon;
}
function language() {
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  document.title = 'Ulemi ' + t('console');
  for (const node of document.querySelectorAll('[data-text]')) node.textContent = t(node.dataset.text);
  $('#language').textContent = locale === 'zh' ? 'EN' : '中文';
  $('#search').placeholder = t('search');
  $('#archive-toggle').textContent = t(archived ? 'gallery' : 'library');
  controls();
  renderGallery();
}
function controls() {
  const opened = !!current;
  document.body.classList.toggle('in-app', opened);
  $('#stage').hidden = $('#mode').hidden = !opened;
  $('#mode').textContent = t(revision ? 'revise' : 'agent');
  $('#mode').setAttribute('aria-pressed', String(revision));
  $('#mode').title = t(revision ? 'agent' : 'revise');
  goal.placeholder = t(!opened ? 'placeholder' : revision ? 'change' : 'ask');
  $('#create').textContent = t(!opened ? 'create' : 'send');
  $('#canvas').inert = busy;
  for (const node of document.querySelectorAll('#composer > *, #manage')) node.disabled = busy;
}
const flag = (id, key, value) => api('/api/apps/' + id + '/layout/' + key,'PUT',value);
async function refreshGallery() {
  const library = archived;
  const data = await api('/api/apps?archived=' + library);
  if (library !== archived) return;
  apps = data.apps;
  renderGallery();
}
function renderGallery() {
  const query = $('#search').value.toLowerCase().trim();
  const items = apps.filter(app => app.title.toLowerCase().includes(query));
  const columns = Math.max(1, Math.floor((board.clientWidth - 16) / 100));
  const slots = new Map();
  if (!query && !archived) {
    for (const app of items) {
      if (Number.isInteger(app.position) && !slots.has(app.position)) slots.set(app.position, app);
    }
  }
  const placed = new Set(slots.values());
  let free = 0;
  for (const app of items) {
    if (placed.has(app)) continue;
    while (slots.has(free)) free++;
    slots.set(free,app);
  }
  $('#count').textContent = items.length || '';
  board.replaceChildren();
  if (!items.length) board.append(element('div','empty',t(query || archived ? 'none' : 'empty')));
  for (const [slot, app] of slots) {
    let dragged = false;
    const tile = button('','tile',() => { if (!dragged) location.hash = 'app/' + app.id; });
    tile.title = app.title;
    tile.setAttribute('aria-current',String(app.id === current?.id));
    tile.append(appIcon(app.title, Number(recordHash(app.id,10))),element('span','tile-label',app.title));
    board.append(tile);
    const col = slot % columns, row = Math.floor(slot / columns);
    tile.style.left = (16 + col * 100) + 'px';
    tile.style.top = (20 + row * 108) + 'px';
    if (query || archived) continue;
    tile.onpointerdown = start => {
      if (!start.isPrimary || start.button !== 0) return;
      dragged = false;
      tile.setPointerCapture(start.pointerId);
      tile.onpointermove = event => {
        const dx = event.clientX - start.clientX, dy = event.clientY - start.clientY;
        if (!dragged && Math.hypot(dx,dy) < 6) return;
        dragged = true;
        tile.classList.add('dragging');
        tile.style.translate = dx + 'px ' + dy + 'px';
      };
      tile.onpointercancel = renderGallery;
      tile.onpointerup = safe(async end => {
        tile.onpointermove = tile.onpointerup = null;
        if (!dragged) return;
        const x = Math.max(0,Math.min(columns-1,col+Math.round((end.clientX-start.clientX)/100)));
        const y = Math.max(0,row+Math.round((end.clientY-start.clientY)/108));
        const dest = Math.min(9999,y*columns+x);
        const other = slots.get(dest);
        app.position = dest;
        if (dest === slot) return renderGallery();
        if (other) other.position = slot;
        renderGallery();
        try {
          await Promise.all([flag(app.id,'position',dest),other && flag(other.id,'position',slot)]);
        } catch (error) { await refreshGallery(); throw error; }
      });
    };
  }
}
async function route() {
  const seq = ++loadSequence;
  $('#drawer').close();
  $('#reply').hidden = true;
  revision = false;
  notice('');
  const id = /^#app\/([\w.-]{1,96})$/.exec(location.hash)?.[1];
  current = undefined;
  $('#canvas').replaceChildren();
  controls();
  renderGallery();
  if (!id) return refreshGallery();
  const path = '/api/apps/' + id;
  const [app, stored] = await Promise.all([api(path),api(path+'/records')]);
  if (seq !== loadSequence) return;
  current = app;
  const map = new Map(Object.entries(stored));
  for (const change of pending.values()) if (change.app === id) map.set(change.key,change.value);
  records.set(id,map);
  renderStage();
  controls();
  renderGallery();
}
function renderStage() {
  $('#stage-title').textContent = current.spec.title;
  const canvas = $('#canvas');
  if (current.spec.mode === 'html') {
    const frame = element('iframe');
    frame.title = current.spec.title;
    frame.setAttribute('sandbox','allow-scripts');
    frame.src = '/runtime/' + current.id + '?v=' + current.version;
    canvas.replaceChildren(frame);
  } else {
    canvas.replaceChildren(renderNode(current.spec.root, current.id, 0));
  }
}
function listen(id) {
  return new Promise((resolve,reject) => {
    const sse = new EventSource('/api/jobs/' + id + '/events');
    sse.onmessage = event => {
      const job = JSON.parse(event.data);
      if (job.status === 'done') { sse.close(); resolve(job); }
      if (['failed','interrupted'].includes(job.status)) {
        sse.close();
        reject(new Error(job.error || t('proseError')));
      }
    };
    sse.onerror = () => {
      if (sse.readyState === EventSource.CLOSED) reject(new Error(t('requestFailed')));
    };
  });
}
const requestId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8,'0')).join('');
async function run(action) {
  if (busy) throw new Error(t('working'));
  busy = true;
  controls();
  notice('');
  try {
    const saved = await Promise.all([...pending.values()].map(change => change.task));
    if (saved.includes(false)) throw new Error(t('unsaved'));
    return await action();
  } finally {
    busy = false;
    controls();
  }
}
function generate(data, edit) {
  const from = location.hash;
  return run(async () => {
    notice(t('generating'));
    const path = edit ? '/api/apps/' + edit.id + '/revise' : '/api/apps';
    const job = await api(path,'POST',{...data,locale,request_id:requestId(),expected_version:edit?.version});
    await listen(job.job_id);
    notice('');
    if (!edit) { archived = false; $('#search').value = ''; language(); }
    await refreshGallery();
    if (from !== location.hash) return;
    if (edit) await route();
    else location.hash = 'app/' + job.app_id;
  });
}
function showResult(node, result) {
  const trace = element('div','tool-trace');
  for (const tool of result.tools || []) {
    const tag = element('span','', (tool.ok ? '✓ ' : '× ') + t(tool.name));
    if (tool.error) tag.title = tool.error;
    trace.append(tag);
  }
  node.append(element('p','',result.answer || result.error || t(result.status)));
  if (trace.childElementCount) node.append(trace);
}
function ask(prompt,context) {
  const app = current;
  return run(async () => {
    const path = '/api/apps/' + app.id, reply = $('#reply');
    reply.hidden = false;
    reply.replaceChildren(element('p','',t('working')));
    try {
      const result = await api(path+'/ai','POST',{prompt,context,request_id:requestId()});
      const updated = await api(path+'/records');
      if (current?.id === app.id) {
        records.set(app.id,new Map(Object.entries(updated)));
        if (app.spec.mode !== 'html' && result.tools.some(x => x.name === 'set_field' && x.ok)) renderStage();
        reply.replaceChildren(button('×','quiet close',() => reply.hidden = true));
        showResult(reply,result);
      }
      if (result.status !== 'done') throw new Error(result.error);
      return result.answer;
    } catch (error) {
      if (current === app && !reply.querySelector('button')) reply.textContent = error.message;
      throw error;
    }
  });
}
function confirmAction(prompt,context) {
  if (!confirm(t('confirmAction') + '\n\n' + prompt)) throw new Error(t('canceled'));
  return ask(prompt,context);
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
    return true;
  })().catch(error => { notice(`${t('unsaved')}, ${error.message}`); return false; }).finally(() => pending.delete(path));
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
          if (preferences.filter) label.hidden = check.checked;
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
          if (props.action === 'save' && await save(app,key,new Date().toISOString())) notice(t('saved'));
          if (props.action === 'ai') await confirmAction(props.prompt);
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
      const result = await confirmAction(message.prompt,message.context);
      event.source.postMessage({bridge:'ulemi',id:message.id,result},'*');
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
async function activityDrawer() {
  const id = current.id;
  const body = drawer('activity');
  const [activity,notes] = await Promise.all(['activity','notes'].map(key => api('/api/apps/' + id + '/' + key)));
  if (drawerMode !== 'activity' || !$('#drawer').open) return;
  if (Object.keys(notes).length) body.append(element('h3','',t('notes')));
  for (const note of Object.values(notes)) {
    const row = element('article','receipt');
    row.append(element('strong','',note?.title || t('notes')),element('p','',note?.text ?? JSON.stringify(note)));
    body.append(row);
  }
  body.append(element('h3','',t('activity')));
  if (!activity.length) body.append(element('p','',t('noActivity')));
  for (const receipt of activity.reverse()) {
    const row = element('article','receipt');
    row.append(element('strong','',receipt.prompt || 'v' + (receipt.version ?? '—')));
    showResult(row,receipt);
    body.append(row);
  }
}
async function manage() {
  const app = current;
  const body = drawer('manage');
  let item = apps.find(a => a.id === app.id);
  if (!item) item = (await api('/api/apps?archived=' + !archived)).apps.find(a => a.id === app.id);
  if (!item || drawerMode !== 'manage') return;
  const actions = element('div','actions');
  for (const [key,label] of [['pinned',item.pinned ? 'unpin' : 'pin'],['archived',item.archived ? 'restore' : 'archive']]) {
    actions.append(button(t(label),'quiet',safe(async () => {
      await flag(app.id,key,!item[key]);
      $('#drawer').close();
      if (key === 'archived') location.hash = '';
      else await refreshGallery();
    })));
  }
  actions.append(button(t('remove'),'quiet',safe(async () => {
    if (!confirm(t('confirm'))) return;
    await api('/api/apps/' + app.id,'DELETE');
    records.delete(app.id);
    location.hash = '';
  })));
  body.append(element('p','mono',app.spec.title + '  v' + app.version),actions);
}
$('#composer').addEventListener('submit',safe(async event => {
  event.preventDefault();
  const prompt = goal.value.trim();
  if (busy || !prompt) return;
  if (current && !revision) await ask(prompt);
  else await generate({prompt},current);
  goal.value = '';
  goal.style.height = '';
}));
goal.oninput = () => {
  goal.style.height = 'auto';
  goal.style.height = goal.scrollHeight + 'px';
};
goal.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#composer').requestSubmit();
  }
};
$('#examples').onclick = () => {
  const body = drawer('starters');
  for (const demo of ['reading','packing','dinner','research']) {
    body.append(button(t(demo),'quiet',safe(async () => {
      $('#drawer').close();
      await generate({demo});
    })));
  }
};
$('#mode').onclick = () => { revision = !revision; controls(); goal.focus(); };
$('#language').onclick = () => {
  locale = locale === 'zh' ? 'en' : 'zh';
  localStorage.setItem('ulemi.language',locale);
  language();
  if (current?.spec.mode === 'a2ui') renderStage();
};
$('#search').oninput = renderGallery;
$('#archive-toggle').onclick = safe(async () => {
  archived = !archived;
  $('#search').value = '';
  language();
  if (location.hash) location.hash = '';
  else await refreshGallery();
});
$('#memory').onclick = safe(memoryDrawer);
$('#activity').onclick = safe(activityDrawer);
$('#manage').onclick = safe(manage);
$('#close-drawer').onclick = () => $('#drawer').close();
$('#close-app').onclick = () => location.hash = '';
$('#notice').onclick = () => notice('');
new ResizeObserver(renderGallery).observe(board);
window.addEventListener('hashchange',safe(async () => {
  goal.value = '';
  goal.style.height = '';
  await route();
}));
language();
if (location.hash) safe(refreshGallery)();
safe(route)();
