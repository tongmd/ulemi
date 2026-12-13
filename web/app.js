'use strict';
const $ = selector => document.querySelector(selector);
const strings = {
  zh: {
    welcome:'你的应用从这里开始', intro:'提个问题、开始任务，或创建一个应用。', apps:'我的应用', archiveTitle:'已归档', expand:'放大', shrink:'还原', library:'已归档', gallery:'桌面', memory:'记忆', search:'搜索应用', manage:'管理', activity:'记录', send:'发送',
    placeholder:'你想做什么？', none:'没有找到应用',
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
    welcome:'Your apps start here', intro:'Ask a question, start a task, or build an app.', apps:'My apps', archiveTitle:'Archive', expand:'Expand', shrink:'Restore size', library:'Archive', gallery:'Desktop', memory:'Memory', search:'Search apps', manage:'Manage', activity:'Activity', send:'Send',
    placeholder:'What would you like to do?', none:'No apps found',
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
let locale = localStorage.getItem('ulemi.language');
if (!Object.hasOwn(strings,locale)) locale = navigator.language.startsWith('zh') ? 'zh' : 'en';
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
const starters = {
  zh: [
    ['记录开支','做一个个人记账应用，支持分类、月度预算和导出 CSV。'],
    ['规划本周','做一个周计划应用，包含任务、优先级和简洁的日历视图。'],
    ['保存读书笔记','做一个阅读清单，能记录书目和阅读进度，并搜索读书笔记。'],
    ['养成习惯','做一个每日习惯追踪应用，可以打卡并查看每周进度。']
  ],
  en: [
    ['Track expenses','Build a personal expense tracker with categories, a monthly budget, and CSV export.'],
    ['Plan my week','Build a weekly planner with tasks, priorities, and a simple calendar view.'],
    ['Save reading notes','Build a reading list with books, progress, and searchable notes.'],
    ['Start a habit','Build a daily habit tracker with check-ins and weekly progress.']
  ]
};
function appIcon(title, hash) {
  const NS = 'http://www.w3.org/2000/svg';
  const uid = 'ic' + (appIcon._n = (appIcon._n || 0) + 1);
  const el = (tag, attrs, kids) => {
    const node = document.createElementNS(NS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (kids) for (const k of kids) node.append(k);
    return node;
  };
  const themes = {
    travel: {
      c: ['#3B93E6', '#1A5CA8'],
      draw: () => [
        el('rect', {x:31, y:13.5, width:11, height:9, rx:2, fill:'#FFE7A8', transform:'rotate(12 36.5 18)'}),
        el('path', {d:'M23 19.5v-3.2a2.5 2.5 0 0 1 2.5-2.5h9a2.5 2.5 0 0 1 2.5 2.5v3.2', fill:'none', stroke:'#DDF0FF', 'stroke-width':2.8, 'stroke-linecap':'round'}),
        el('rect', {x:13, y:19, width:34, height:27, rx:5.5, fill:'#F9FCFF'}),
        el('rect', {x:20, y:19, width:3.8, height:27, fill:'#EA9B42'}),
        el('rect', {x:36.2, y:19, width:3.8, height:27, fill:'#EA9B42'}),
        el('rect', {x:25.8, y:28, width:8.4, height:6, rx:1.8, fill:'#2A74C8'}),
        el('path', {d:'M28 31h4', stroke:'#EAF4FF', 'stroke-width':1.5, 'stroke-linecap':'round'}),
        el('rect', {x:18, y:45.5, width:4, height:2.5, rx:1.2, fill:'#CFE6FC'}),
        el('rect', {x:38, y:45.5, width:4, height:2.5, rx:1.2, fill:'#CFE6FC'})
      ]
    },
    finance: {
      c: ['#2F9E72', '#176749'],
      draw: () => [
        el('rect', {x:15.5, y:14.5, width:18, height:11, rx:3, fill:'#BCEBD4'}),
        el('circle', {cx:38.5, cy:19, r:7, fill:'#F7C95B'}),
        el('circle', {cx:38.5, cy:19, r:4.4, fill:'none', stroke:'#C98416', 'stroke-width':1.4}),
        el('rect', {x:12.5, y:20.5, width:35, height:25.5, rx:5.5, fill:'#FAFDFB'}),
        el('path', {d:'M13.5 26.8h33', stroke:'#D7EAE0', 'stroke-width':1.4}),
        el('rect', {x:35.5, y:29.5, width:13, height:8.5, rx:4.25, fill:'#1F7A56'}),
        el('circle', {cx:40, cy:33.75, r:2.1, fill:'#F8D36E'})
      ]
    },
    reading: {
      c: ['#E26E4D', '#AD4028'],
      draw: () => [
        el('rect', {x:11.5, y:19.5, width:37, height:26, rx:3.5, fill:'#7A2715', 'fill-opacity':.32}),
        el('path', {d:'M13 17.5c6 0 12 .8 17 3.8v23c-5-2.6-11-3.3-17-3.3a1.5 1.5 0 0 1-1.5-1.5V19a1.5 1.5 0 0 1 1.5-1.5z', fill:'#FFFDF8'}),
        el('path', {d:'M47 17.5c-6 0-12 .8-17 3.8v23c5-2.6 11-3.3 17-3.3a1.5 1.5 0 0 0 1.5-1.5V19a1.5 1.5 0 0 0-1.5-1.5z', fill:'#F6EDE2'}),
        el('path', {d:'M16.5 25.5h8.5M16.5 30.5h8.5M16.5 35.5h6.5', stroke:'#D6C0AA', 'stroke-width':1.8, 'stroke-linecap':'round'}),
        el('path', {d:'M35.5 18.6h5v14.8l-2.5-2.3-2.5 2.3z', fill:'#F2B84B'})
      ]
    },
    plan: {
      c: ['#536CE0', '#3144AC'],
      draw: () => [
        el('rect', {x:13, y:15.5, width:34, height:31.5, rx:6, fill:'#FFFFFF'}),
        el('path', {d:'M13 21.5a6 6 0 0 1 6-6h22a6 6 0 0 1 6 6v4H13z', fill:'#E85E50'}),
        el('rect', {x:20.5, y:11.5, width:3.6, height:7.8, rx:1.8, fill:'#DDE6FF'}),
        el('rect', {x:35.9, y:11.5, width:3.6, height:7.8, rx:1.8, fill:'#DDE6FF'}),
        el('rect', {x:18.5, y:29.5, width:5.5, height:4.5, rx:1.4, fill:'#CFD8F5'}),
        el('rect', {x:27.2, y:29.5, width:5.5, height:4.5, rx:1.4, fill:'#CFD8F5'}),
        el('rect', {x:36, y:29.5, width:5.5, height:4.5, rx:1.4, fill:'#CFD8F5'}),
        el('rect', {x:18.5, y:36.8, width:5.5, height:4.5, rx:1.4, fill:'#CFD8F5'}),
        el('rect', {x:27.2, y:35.8, width:14.3, height:6.6, rx:3.3, fill:'#3E6E59'}),
        el('path', {d:'M31.6 39.1l1.8 1.8 3.6-3.6', fill:'none', stroke:'#FFFFFF', 'stroke-width':1.8, 'stroke-linecap':'round', 'stroke-linejoin':'round'})
      ]
    },
    habit: {
      c: ['#48A469', '#257345'],
      draw: () => [
        el('circle', {cx:30, cy:30, r:17.5, fill:'none', stroke:'#FFFFFF', 'stroke-opacity':.22, 'stroke-width':3}),
        el('path', {d:'M30 12.5a17.5 17.5 0 1 1-14.3 27.6', fill:'none', stroke:'#E2FAE7', 'stroke-width':3, 'stroke-linecap':'round'}),
        el('path', {d:'M30 41.5V27', stroke:'#FFFFFF', 'stroke-width':2.7, 'stroke-linecap':'round'}),
        el('path', {d:'M30 33c-7.4 0-10.8-4.7-10-10.5 5.9-.4 10 3.2 10 10.5z', fill:'#D4F7DB'}),
        el('path', {d:'M30 29.2c7.8 0 11.4-5.1 10.6-11.2-6.3-.4-10.6 3.5-10.6 11.2z', fill:'#FFFFFF'})
      ]
    },
    recipe: {
      c: ['#EE8B3B', '#C6551B'],
      draw: () => [
        el('path', {d:'M23 19.2c0-2.2 1.8-2.6 1.8-4.5M30 17.6c0-2.2 1.8-2.6 1.8-4.5M37 19.2c0-2.2 1.8-2.6 1.8-4.5', fill:'none', stroke:'#FFE8CA', 'stroke-width':2.1, 'stroke-linecap':'round'}),
        el('path', {d:'M11.5 29.5h4.5M44 29.5h4.5', stroke:'#FFF4E6', 'stroke-width':3.2, 'stroke-linecap':'round'}),
        el('path', {d:'M15 28h30v8.5a11 11 0 0 1-11 11h-8a11 11 0 0 1-11-11z', fill:'#FFFDF9'}),
        el('rect', {x:13.5, y:23.5, width:33, height:4.8, rx:2.4, fill:'#FFE0B5'}),
        el('rect', {x:26.5, y:20.4, width:7, height:3.3, rx:1.65, fill:'#FFFDF9'}),
        el('rect', {x:18, y:33.5, width:24, height:3.2, rx:1.6, fill:'#F0A15E', 'fill-opacity':.55})
      ]
    },
    research: {
      c: ['#7255C8', '#463094'],
      draw: () => [
        el('path', {d:'M25.5 14.5h9v9.2l9.3 16.1a4.2 4.2 0 0 1-3.6 6.2H19.8a4.2 4.2 0 0 1-3.6-6.2l9.3-16.1z', fill:'#F9F7FF'}),
        el('path', {d:'M21.8 32.5h16.4l3.4 6a2.2 2.2 0 0 1-1.9 3.5H20.3a2.2 2.2 0 0 1-1.9-3.5z', fill:'#58D3B9'}),
        el('rect', {x:23, y:12.5, width:14, height:3, rx:1.5, fill:'#E3DCFF'}),
        el('circle', {cx:27, cy:37.4, r:1.8, fill:'#FFFFFF', 'fill-opacity':.86}),
        el('circle', {cx:33.5, cy:35.6, r:1.3, fill:'#FFFFFF', 'fill-opacity':.78}),
        el('path', {d:'M43.5 15l1.1 2.9 2.9 1.1-2.9 1.1-1.1 2.9-1.1-2.9-2.9-1.1 2.9-1.1z', fill:'#F9D876'})
      ]
    },
    notes: {
      c: ['#E2A832', '#B57613'],
      draw: () => [
        el('path', {d:'M16 12.5h19.5L45 22v22.5a3.5 3.5 0 0 1-3.5 3.5H16a3.5 3.5 0 0 1-3.5-3.5V16a3.5 3.5 0 0 1 3.5-3.5z', fill:'#FFFDF7'}),
        el('path', {d:'M35.5 12.5V19a3 3 0 0 0 3 3H45z', fill:'#F0D594'}),
        el('path', {d:'M18 24.5h13M18 30.5h17M18 36.5h11', stroke:'#D7C294', 'stroke-width':2.2, 'stroke-linecap':'round'}),
        el('g', {transform:'rotate(-38 39 39)'}, [
          el('rect', {x:31, y:36.2, width:15.5, height:5.6, rx:1.6, fill:'#334B40'}),
          el('rect', {x:43, y:36.2, width:3.6, height:5.6, rx:1.4, fill:'#E56D54'}),
          el('path', {d:'M31 36.2l-4.2 2.8 4.2 2.8z', fill:'#F5D99F'})
        ])
      ]
    },
    photo: {
      c: ['#D85B7B', '#A12F4F'],
      draw: () => [
        el('rect', {x:13.5, y:16, width:28, height:30, rx:4, fill:'#FCE8EE', 'fill-opacity':.6, transform:'rotate(-8 27.5 31)'}),
        el('rect', {x:16.5, y:14.5, width:29.5, height:31.5, rx:4.5, fill:'#FFFFFF'}),
        el('rect', {x:19.5, y:17.5, width:23.5, height:19.5, rx:2.5, fill:'#F8D9E2'}),
        el('circle', {cx:24.8, cy:22.8, r:2.6, fill:'#F7BA52'}),
        el('path', {d:'M19.5 37l6.8-8.2 4.8 5.2 3.6-3.8 8.3 6.8z', fill:'#B9496B'}),
        el('path', {d:'M27.5 37l5.8-6.4 9.7 6.4z', fill:'#882D49'})
      ]
    },
    dev: {
      c: ['#435666', '#24323E'],
      draw: () => [
        el('rect', {x:11.5, y:15.5, width:37, height:29, rx:5.5, fill:'#18222B', stroke:'#9BB3C7', 'stroke-opacity':.35, 'stroke-width':1.2}),
        el('circle', {cx:17, cy:20.5, r:1.5, fill:'#E86A5B'}),
        el('circle', {cx:22, cy:20.5, r:1.5, fill:'#EFC05B'}),
        el('circle', {cx:27, cy:20.5, r:1.5, fill:'#5CC485'}),
        el('path', {d:'M18.5 28.5l4.6 4-4.6 4', fill:'none', stroke:'#6FE3B2', 'stroke-width':2.5, 'stroke-linecap':'round', 'stroke-linejoin':'round'}),
        el('rect', {x:26.5, y:34.5, width:9, height:2.5, rx:1.25, fill:'#D5E3EE'})
      ]
    }
  };
  const fallbacks = [
    {
      c: ['#4C7C65', '#2D5241'],
      draw: () => [
        el('rect', {x:14, y:14.5, width:14.5, height:31, rx:4.2, fill:'#FAFDFB'}),
        el('rect', {x:31.5, y:14.5, width:14.5, height:14, rx:4.2, fill:'#CFE8D8'}),
        el('rect', {x:31.5, y:31.5, width:14.5, height:14, rx:4.2, fill:'#F5D37E'})
      ]
    },
    {
      c: ['#31818E', '#1B535F'],
      draw: () => [
        el('circle', {cx:30, cy:30, r:16.5, fill:'none', stroke:'#D7F3F7', 'stroke-width':2.6, 'stroke-opacity':.78}),
        el('path', {d:'M30 17l5.2 13-5.2-2.6L24.8 30z', fill:'#FFFFFF'}),
        el('path', {d:'M30 43l5.2-13-5.2 2.6L24.8 30z', fill:'#F6C967'}),
        el('circle', {cx:30, cy:30, r:2.3, fill:'#1D5662'})
      ]
    },
    {
      c: ['#C8725A', '#954935'],
      draw: () => [
        el('rect', {x:15, y:15, width:30, height:10, rx:3.5, fill:'#FCE6DC', 'fill-opacity':.65}),
        el('rect', {x:13, y:24.5, width:34, height:11, rx:3.8, fill:'#FDEEE7', 'fill-opacity':.86}),
        el('rect', {x:15, y:34.5, width:30, height:10.5, rx:3.8, fill:'#FFFFFF'})
      ]
    },
    {
      c: ['#5B6AA8', '#3A4578'],
      draw: () => [
        el('rect', {x:13, y:15, width:34, height:30, rx:5.5, fill:'#F8FAFF'}),
        el('path', {d:'M13 20.5a5.5 5.5 0 0 1 5.5-5.5h23a5.5 5.5 0 0 1 5.5 5.5v2.5H13z', fill:'#D6DDF8'}),
        el('rect', {x:17, y:26.5, width:11, height:14, rx:2.8, fill:'#97A6E2'}),
        el('rect', {x:31, y:26.5, width:12, height:6, rx:2.2, fill:'#C8D1F5'}),
        el('rect', {x:31, y:34.5, width:12, height:6, rx:2.2, fill:'#E2E7FB'})
      ]
    }
  ];

  const text = String(title || '');
  let theme;
  if (/出行|旅行|旅游|行李|机票|酒店|交通|东京|地铁|路线|trip|travel|pack|flight|hotel|transit|map/i.test(text)) theme = themes.travel;
  else if (/记账|开支|支出|消费|预算|账单|财务|钱包|工资|报销|汇率|expense|budget|finance|money|wallet|bill|cost/i.test(text)) theme = themes.finance;
  else if (/阅读|读书|书单|书目|书籍|书架|小说|read|book|library|novel|shelf/i.test(text)) theme = themes.reading;
  else if (/计划|日程|日历|周计划|待办|任务|清单|排期|提醒|番茄|plan|calendar|schedule|todo|task|week|agenda|checklist/i.test(text)) theme = themes.plan;
  else if (/习惯|打卡|坚持|每日|运动|健身|跑步|冥想|喝水|睡眠|健康|habit|streak|daily|fitness|health|run|sleep/i.test(text)) theme = themes.habit;
  else if (/菜谱|食谱|美食|做饭|烹饪|今晚吃|晚餐|午餐|早餐|菜单|点餐|咖啡|甜点|吃|餐|recipe|dinner|food|cook|meal|kitchen|dish|cafe|menu/i.test(text)) theme = themes.recipe;
  else if (/科研|论文|学术|实验|研究|课题|文献|雷达|模型|框架|对比|选型|开源|arxiv|paper|research|lab|science|study|benchmark|repo|radar/i.test(text)) theme = themes.research;
  else if (/笔记|日记|随笔|灵感|备忘|写作|文档|草稿|摘要|知识|note|memo|journal|diary|write|draft|doc|wiki/i.test(text)) theme = themes.notes;
  else if (/照片|相册|摄影|图片|画廊|回忆|我们|胶片|photo|album|gallery|camera|memory/i.test(text)) theme = themes.photo;
  else if (/代码|编程|开发|调试|接口|终端|脚本|code|dev|api|script|cli/i.test(text)) theme = themes.dev;
  else {
    let h = Number.isFinite(hash) ? Math.abs(Math.trunc(hash)) : 0;
    if (!Number.isFinite(hash) && text) {
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    }
    theme = fallbacks[h % fallbacks.length];
  }

  const grad = el('linearGradient', {id: uid, x1:0, y1:0, x2:.85, y2:1}, [
    el('stop', {offset:'0%', 'stop-color': theme.c[0]}),
    el('stop', {offset:'100%', 'stop-color': theme.c[1]})
  ]);
  const svg = el('svg', {viewBox:'0 0 60 60', width:'100%', height:'100%', 'aria-hidden':'true'}, [
    el('defs', null, [grad]),
    el('rect', {width:60, height:60, rx:15, fill:`url(#${uid})`}),
    ...theme.draw(),
    el('rect', {x:.75, y:.75, width:58.5, height:58.5, rx:14.25, fill:'none', stroke:'#FFFFFF', 'stroke-opacity':.22, 'stroke-width':1.5})
  ]);
  const wrap = element('span', 'tile-icon');
  wrap.append(svg);
  return wrap;
}
function menu(open) {
  $('#menu-panel').hidden = !open;
  $('#menu').setAttribute('aria-expanded',String(open));
}
function language() {
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  document.title = 'Ulemi';
  for (const node of document.querySelectorAll('[data-text]')) node.textContent = t(node.dataset.text);
  $('#language').textContent = locale === 'zh' ? 'EN' : '中文';
  $('#search').placeholder = t('search');
  $('#archive-toggle').textContent = t(archived ? 'gallery' : 'library');
  $('#quick').replaceChildren(...starters[locale].map(([title,prompt]) => button(title,'starter',() => {
    goal.value = prompt;
    goal.dispatchEvent(new Event('input'));
    goal.focus();
  })));
  controls();
  renderGallery();
}
function controls() {
  const opened = !!current;
  document.body.classList.toggle('in-app',opened);
  $('#stage').hidden = $('#mode').hidden = !opened;
  $('#mode').textContent = t(revision ? 'revise' : 'agent');
  $('#mode').setAttribute('aria-pressed',String(revision));
  $('#mode').title = t(revision ? 'agent' : 'revise');
  goal.placeholder = t(!opened ? 'placeholder' : revision ? 'change' : 'ask');
  $('#create').disabled = busy || !goal.value.trim();
  $('#create').textContent = t(busy ? 'working' : 'send');
  $('#canvas').inert = busy;
  for (const node of document.querySelectorAll('#goal, #examples, #mode, #manage, .starter')) node.disabled = busy;
}
const flag = (id, key, value) => api('/api/apps/' + id + '/layout/' + key,'PUT',value);
let gallerySequence = 0, building;
async function refreshGallery() {
  const seq = ++gallerySequence;
  const data = await api('/api/apps?archived=' + archived);
  if (seq !== gallerySequence) return;
  apps = data.apps;
  renderGallery();
}
function renderGallery() {
  const query = $('#search').value.toLowerCase().trim();
  const empty = !building && !apps.length && !archived && !query && !current;
  document.body.classList.toggle('is-empty',empty);
  document.body.classList.toggle('has-apps',!empty);
  $('#welcome').hidden = !empty;
  $('[data-text="apps"]').textContent = t(archived ? 'archiveTitle' : 'apps');
  const items = apps.filter(app => app.title.toLowerCase().includes(query));
  $('#count').textContent = items.length || '';
  board.replaceChildren();
  if (building && !archived) {
    const tile = button('','tile building',() => {});
    tile.disabled = true;
    tile.append(appIcon(building,0),element('span','tile-label',t('generating')));
    board.append(tile);
  }
  if (!items.length && !empty && !building) board.append(element('div','empty',t('none')));
  for (const [index,app] of items.entries()) {
    const tile = button('','tile',() => { location.hash = 'app/' + app.id; });
    tile.title = app.title;
    tile.setAttribute('aria-current',String(app.id === current?.id));
    tile.append(appIcon(app.title,Number(recordHash(app.id,10))),element('span','tile-label',app.title));
    board.append(tile);
    if (query || archived) continue;
    tile.draggable = true;
    tile.ondragstart = event => {
      tile.classList.add('dragging');
      event.dataTransfer.setData('application/x-ulemi',String(index));
    };
    tile.ondragover = event => {
      if (!board.querySelector('.dragging')) return;
      event.preventDefault();
      tile.classList.add('drop-target');
    };
    tile.ondragleave = () => tile.classList.remove('drop-target');
    tile.ondragend = () => board.querySelectorAll('.drop-target,.dragging').forEach(el => el.classList.remove('drop-target','dragging'));
    tile.ondrop = safe(async event => {
      event.preventDefault();
      const from = Number.parseInt(event.dataTransfer.getData('application/x-ulemi'),10);
      if (!items[from] || from === index || items[from].pinned !== app.pinned || !board.querySelector('.dragging')) return;
      try {
        await flag(items[from].id,'position',{other:app.id,from,to:index});
      } finally { await refreshGallery(); }
    });
  }
}
async function route() {
  const seq = ++loadSequence;
  menu(false);
  $('#drawer').close();
  $('#reply').hidden = true;
  revision = false;
  notice('');
  const id = /^#app\/([\w.-]{1,96})$/.exec(location.hash)?.[1];
  if (!id || current?.id !== id) expand(false);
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
  $('#stage-icon').replaceChildren(appIcon(current.spec.title,Number(recordHash(current.id,10))));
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
    if (!edit) {
      building = data.prompt || t(data.demo);
      renderGallery();
    }
    try { await listen(job.job_id); }
    finally { building = undefined; renderGallery(); }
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
  const id = current?.id;
  const body = drawer('activity');
  if (!id) {
    const rows = await api('/api/activity');
    if (drawerMode !== 'activity') return;
    if (!rows.length) body.append(element('p','',t('noActivity')));
    for (const event of rows) {
      const row = element('article','receipt');
      row.append(button(event.title,'quiet',() => { $('#drawer').close(); location.hash = 'app/' + event.app_id; }),
        element('p','mono',new Date(event.at).toLocaleString(locale)));
      if (event.prompt) row.append(element('strong','',event.prompt));
      showResult(row,event);
      body.append(row);
    }
    return;
  }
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
  $('#create').disabled = true;
  goal.style.height = '';
}));
goal.oninput = () => {
  $('#create').disabled = busy || !goal.value.trim();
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
function expand(on) {
  document.body.classList.toggle('expanded',on);
  $('#expand').setAttribute('aria-pressed', String(on));
  $('#expand').title = t(on ? 'shrink' : 'expand');
  $('#expand').setAttribute('aria-label',$('#expand').title);
}
$('#expand').onclick = () => expand(!document.body.classList.contains('expanded'));
$('#search').oninput = renderGallery;
$('#search').onkeydown = event => {
  if (event.key === 'Enter') board.querySelector('button:not(:disabled)')?.click();
  if (event.key === 'Escape') { event.target.value = ''; renderGallery(); event.target.blur(); }
};
$('#archive-toggle').onclick = safe(async () => {
  archived = !archived;
  $('#search').value = '';
  language();
  if (location.hash) location.hash = '';
  else await refreshGallery();
});
$('#memory').onclick = safe(memoryDrawer);
$('#activity').onclick = $('#history').onclick = safe(activityDrawer);
$('#manage').onclick = safe(manage);
$('#close-drawer').onclick = () => $('#drawer').close();
$('#close-app').onclick = () => location.hash = '';
$('#notice').onclick = () => notice('');
$('#menu').onclick = () => menu($('#menu-panel').hidden);
document.addEventListener('click',event => {
  if (!event.target.closest('.top-left') || event.target.closest('#menu-panel button')) menu(false);
});
document.addEventListener('keydown',event => {
  if ($('#drawer').open || event.isComposing) return;
  if (event.key === 'Escape' && !$('#menu-panel').hidden) { menu(false); $('#menu').focus(); return; }
  if (event.target.closest('input,textarea,[contenteditable]')) return;
  if (event.key === 'Escape' && current) {
    if (document.body.classList.contains('expanded')) expand(false);
    else location.hash = '';
  }
  if (!current && apps.length && (event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key === 'k'))) {
    event.preventDefault();
    $('#search').focus();
  }
});
window.addEventListener('hashchange',safe(async () => {
  goal.value = '';
  $('#create').disabled = true;
  goal.style.height = '';
  await route();
}));
language();
if (location.hash) safe(refreshGallery)();
safe(route)();
