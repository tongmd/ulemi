'use strict';
const $ = selector => document.querySelector(selector);
const strings = {
  zh: {
    language:'语言',automatic:'跟随地区',menu:'菜单',close:'关闭',
    welcome:'你的应用从这里开始', intro:'提个问题、开始任务，或创建一个应用。', apps:'我的应用', archiveTitle:'已归档', expand:'放大', shrink:'还原', library:'已归档', gallery:'桌面', memory:'记忆', search:'搜索应用', manage:'管理', activity:'记录', send:'发送',
    placeholder:'问问题、交代任务，或创建应用',closeDesk:'关闭问答',followup:'继续追问', none:'没有找到应用',
    agent:'助手', ask:'让助手操作当前应用', revise:'修改', change:'描述你想修改的界面或功能',
    working:'正在执行…', generating:'正在生成应用…', starters:'从示例开始', confirmAction:'允许助手执行以下指令吗？', canceled:'已取消',
    archive:'归档', restore:'恢复', pin:'置顶', unpin:'取消置顶', remove:'删除', confirm:'永久删除此应用、数据、版本和定时任务？此操作无法撤销。工作区会话和诊断记录会保留。',
    fallback:'本地偏好', reachable:'Canon 已连接', learning:'启用学习', durable:'添加长期偏好', add:'保存偏好', edit:'保存修改', forget:'忘记',
    get_app_state:'读取应用', set_field:'更新字段', save_note:'保存笔记', list_notes:'查找笔记', read_note:'读取笔记', fetch_page:'读取网页',
    notes:'笔记', done:'已保存', failed:'执行失败', interrupted:'已中断', noActivity:'暂无记录',
    all:'全部', incomplete:'未完成', sort:'按名称排序', defaultSort:'原始顺序',
    reading:'阅读清单', packing:'出行清单', dinner:'今晚吃什么', research:'科研卡片台',
    unsaved:'无法保存修改', saved:'已保存', requestFailed:'请求失败', proseError:'应用生成失败。'
  },
  en: {
    language:'Language',automatic:'Automatic',menu:'Menu',close:'Close',
    welcome:'Your apps start here', intro:'Ask a question, start a task, or build an app.', apps:'My apps', archiveTitle:'Archive', expand:'Expand', shrink:'Restore size', library:'Archive', gallery:'Desktop', memory:'Memory', search:'Search apps', manage:'Manage', activity:'Activity', send:'Send',
    placeholder:'Ask a question, start a task, or build an app',closeDesk:'Close conversation',followup:'Continue conversation', none:'No apps found',
    agent:'Agent', ask:'Ask a question or give your agent a task', revise:'Edit', change:'Describe what you want to change',
    working:'Working…', generating:'Building your app…', starters:'Start with an example', confirmAction:'Let the agent run this instruction?', canceled:'Canceled',
    archive:'Archive', restore:'Restore', pin:'Pin', unpin:'Unpin', remove:'Delete', confirm:'Permanently delete this app, its data, versions and schedules? You cannot undo this. Workspace conversations and diagnostic logs will remain.',
    fallback:'Local preferences', reachable:'Canon connected', learning:'Enable learning', durable:'Add a durable preference', add:'Save preference', edit:'Save changes', forget:'Forget',
    get_app_state:'Read app', set_field:'Update field', save_note:'Save note', list_notes:'Find notes', read_note:'Read note', fetch_page:'Read page',
    notes:'Notes', done:'Saved', failed:'Failed', interrupted:'Interrupted', noActivity:'No activity yet',
    all:'All', incomplete:'To do', sort:'Sort A–Z', defaultSort:'Original order',
    reading:'Reading List', packing:'Trip Packing', dinner:'Dinner Planner', research:'Research Card Workbench',
    unsaved:'Could not save this change', saved:'Saved', requestFailed:'Request failed', proseError:'The app could not be generated.'
  }
};
Object.assign(strings.zh,{
  copy:'复制',copied:'已复制',copyFailed:'复制失败',
  read_app:'读取应用',search_records:'搜索记录',list_schedules:'查看定时任务',list_versions:'查看版本历史',
  create_app:'创建应用',open_app:'打开应用',modify_app:'修改应用',operate_app:'操作应用',remove_app:'删除应用',
  inputs:'读取表单',search_sources:'检索来源',read_article:'读取正文',web_search:'搜索网页',get_weather:'查询天气',github_repo:'查询 GitHub 仓库',exchange_rate:'查询汇率',search_papers:'检索论文',
  calculate:'计算',statistics:'统计分析',convert_units:'单位换算',format_json:'格式化 JSON',encode_text:'文本编解码',
  open:'已打开',minimize:'最小化',stop:'停止',running:'正在执行',thinking:'思考中',queued:'等待中',commit:'正在保存',run_action:'执行动作',
  conflicts:'解决编辑冲突',compare:'本地修改已保留。选择要使用的内容。',localValue:'本地',serverValue:'服务端',mine:'保留我的',remote:'使用服务端',changed:'应用版本已变更，请重新确认。',
  versions:'版本历史',preserved:'恢复时会创建一个新版本，已有数据和笔记会保留。',preview:'预览',rollback:'恢复到',current:'当前版本',repaired:'已修复',browser:'浏览器检查',a2ui:'组件检查',syntax:'语法检查',static:'静态检查',validating:'正在验证应用…',repairing:'正在修复应用…',
  schedules:'定时执行',frequency:'重复频率',first:'首次执行',next:'下次',last:'上次',paused:'已暂停',pause:'暂停',resume:'继续',minute:'每分钟',hour:'每小时',day:'每天',week:'每周',schedule:'添加计划',confirmSchedule:'允许按以下计划自动执行？',future:'请选择未来的时间',removeSchedule:'删除这条计划？已开始的任务会继续执行。',noActions:'没有可定时执行的动作。切换到修改模式，添加一个不需要手动选择内容的动作。',
  action:'应用动作',unknown:'未找到此动作',permissions:'工具权限',selected:'读取选中项',input:'读取输入',checked:'已勾选',unchecked:'未勾选',dedup:'去重',filter:'筛选',map:'格式化',count:'计数',sum:'求和',analyze:'模型分析',sort:'排序'
});
Object.assign(strings.en,{
  copy:'Copy',copied:'Copied',copyFailed:'Copy failed',
  read_app:'Read app',search_records:'Search records',list_schedules:'List schedules',list_versions:'List versions',
  create_app:'Create app',open_app:'Open app',modify_app:'Edit app',operate_app:'Operate app',remove_app:'Delete app',
  inputs:'Read fields',search_sources:'Find sources',read_article:'Read article',web_search:'Search the web',get_weather:'Check weather',github_repo:'Look up GitHub repository',exchange_rate:'Check exchange rate',search_papers:'Search papers',
  calculate:'Calculate',statistics:'Statistics',convert_units:'Convert units',format_json:'Format JSON',encode_text:'Encode or decode text',
  open:'Open',minimize:'Minimize',stop:'Stop',running:'Running',thinking:'Thinking',queued:'Queued',commit:'Saving',run_action:'Run action',
  conflicts:'Review edits',compare:'Your draft is safe. Choose which value to keep.',localValue:'Local',serverValue:'Server',mine:'Keep mine',remote:'Use server value',changed:'The app has changed. Confirm the new version first.',
  versions:'Versions',preserved:'Restoring creates a new version and keeps your data and notes.',preview:'Preview',rollback:'Restore',current:'Current',repaired:'Repaired',browser:'Browser checked',a2ui:'Components checked',syntax:'Syntax checked',static:'Static check',validating:'Checking app…',repairing:'Repairing app…',
  schedules:'Schedules',frequency:'Frequency',first:'First run',next:'Next',last:'Last',paused:'Paused',pause:'Pause',resume:'Resume',minute:'Every minute',hour:'Hourly',day:'Daily',week:'Weekly',schedule:'Add schedule',confirmSchedule:'Allow these recurring actions?',future:'Choose a future time',removeSchedule:'Delete this schedule? In-progress tasks will continue.',noActions:'No eligible actions. Use Edit to add an action that can run without a live selection.',
  action:'App actions',unknown:'Unknown action',permissions:'Tools',selected:'Read selection',input:'Read field',checked:'Checked',unchecked:'Unchecked',dedup:'Deduplicate',filter:'Filter',map:'Format',count:'Count',sum:'Sum',analyze:'Analyze'
});
function regionalLanguage() {
  const native = navigator.userAgent.match(/ UlemiLocale\/(zh|en)\b/);
  if (native) return native[1];
  const tag = navigator.language || 'en';
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return /^(zh|yue)(-|$)|^[a-z]{2,3}(-[a-z]{4})?-(CN|HK|MO|TW)(-|$)/i.test(tag) ||
    /^Asia\/(Shanghai|Chongqing|Urumqi|Harbin|Hong_Kong|Macau|Taipei)$/.test(zone) ? 'zh' : 'en';
}
function preferredLanguage() {
  const choice = localStorage.getItem('ulemi.language');
  return choice === 'zh' || choice === 'en' ? choice : regionalLanguage();
}
let locale = preferredLanguage();
// Service names, operation labels and the exact fields shown before a write.
const connectionLabels = {
  analyze_table:['表格统计','Analyze table'],
  use_skill:['使用技能','Use skill'], mcp_dates_interval:['计算日期间隔','Date interval'], search_conversations:['搜索历史对话','Search past conversations'],
  connections:['连接','Connections'], connectionOff:['未连接','Disconnected'], connectionDisconnect:['断开连接','Disconnect'], connectionTools:['个工具','tools'],
  connectionWarning:[
    '连接后，此私有工作区可通过所选账号读取记录，并将相关内容发送给模型。每次更改外部数据前都需要再次确认。',
    'This private workspace can read records through the connected account and send relevant results to its model. Each external change requires separate confirmation.'
  ],
  connectionAllow:['允许连接此账号吗？','Connect this account?'], connectionEmpty:['暂无可连接的账号。','No accounts are available.'],
  connectionWrite:['需确认','Confirmation required'], connectionConfirm:['确认执行','Confirm'], connectionCancel:['取消','Cancel'],
  connectionAccount:['账号','Account'], service_github:['GitHub','GitHub'], service_drive:['Google 云端硬盘','Google Drive'],
  service_calendar:['Google 日历','Google Calendar'], service_tasks:['Google 任务','Google Tasks'], service_gmail:['Gmail','Gmail'],
  service_contacts:['Google 通讯录','Google Contacts'], service_chat:['Google Chat','Google Chat'],
  github_profile:['查看 GitHub 资料','View GitHub profile'], github_repositories:['列出仓库','List repositories'],
  github_search_issues:['搜索议题和拉取请求','Search issues and pull requests'], github_issue:['查看议题','Read issue'],
  github_pull_request:['查看拉取请求','Read pull request'], github_commits:['查看近期提交','List recent commits'],
  github_runs:['查看工作流运行记录','List workflow runs'], github_file:['读取仓库文件','Read repository file'],
  github_create_issue:['创建 GitHub 议题','Create a GitHub issue'], github_comment:['发布 GitHub 评论','Post a GitHub comment'],
  drive_search:['搜索云端硬盘','Search Drive'], drive_list:['列出文件','List files'], drive_get:['查看文件详情','View file details'],
  docs_read:['读取文档','Read document'], sheets_read:['读取表格','Read spreadsheet'], slides_list:['列出演示文稿中的幻灯片','List slides'],
  slides_read:['读取幻灯片','Read slide'], docs_create:['新建 Google 文档','Create a Google document'], docs_append:['向 Google 文档追加文字','Append text to a Google document'],
  calendar_list:['列出日历','List calendars'], calendar_events:['查看日程','List events'], calendar_search:['搜索日程','Search events'],
  calendar_freebusy:['查看空闲时间','Check availability'], calendar_create_event:['创建 Google 日历日程','Create a Google Calendar event'],
  tasks_lists:['列出任务清单','List task lists'], tasks_list:['查看任务','List tasks'], tasks_create:['创建 Google 任务','Create a Google task'],
  gmail_search:['搜索邮件会话','Search email threads'], gmail_messages:['搜索邮件','Search messages'], gmail_get:['阅读邮件','Read message'],
  gmail_thread:['查看邮件会话','Read email thread'], gmail_draft:['创建 Gmail 草稿','Create a Gmail draft'],
  contacts_search:['搜索联系人','Search contacts'], chat_spaces:['列出聊天空间','List chat spaces'], chat_messages:['查看聊天消息','Read chat messages'],
  field_repo:['仓库','Repository'], field_number:['议题或拉取请求编号','Issue or pull request number'], field_title:['标题','Title'],
  field_body:['正文','Body'], field_to:['收件人','Recipient'], field_subject:['主题','Subject'], field_from:['开始时间','Start'],
  field_end:['结束时间','End'], field_location:['地点','Location'], field_description:['说明','Description'], field_calendar_id:['日历 ID','Calendar ID'],
  field_due:['截止日期','Due date'], field_list_id:['任务清单 ID','Task list ID'], field_notes:['备注','Notes'],
  field_folder_id:['文件夹 ID','Folder ID'], field_doc_id:['文档 ID','Document ID'], field_text:['追加内容','Text to append']
};
for (const [key,[zh,en]] of Object.entries(connectionLabels)) {
  strings.zh[key] = zh;
  strings.en[key] = en;
}
const t = key => strings[locale]?.[key] ?? key;
const records = new Map(), pending = new Map(), uiState = new Map();
const board = $('#cards'), goal = $('#goal');
let current, drawerMode, apps = [], archived = false, revision = false, loadSequence = 0;
const views = new Map(), generating = new Set();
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
// Android's authenticated transport sends a port only to the top document.
const android = navigator.userAgent.includes(' UlemiAndroid/');
let mobileRequest;
if (android) window.addEventListener('message',event => {
  if (event.data !== 'ulemi' || !event.ports.length || event.source || mobileRequest) return;
  const port = event.ports[0], requests = new Map();
  let next = 0;
  port.onmessage = ({data}) => {
    const [id,status,body] = JSON.parse(data);
    requests.get(id)?.(new Response(status === 204 ? null : body,{status}));
    requests.delete(id);
  };
  mobileRequest = (url,options) => new Promise((resolve,reject) => {
    const id = ++next;
    const timeout = setTimeout(() => { requests.delete(id); reject(new Error(t('requestFailed'))); },45000);
    requests.set(id,response => { clearTimeout(timeout); resolve(response); });
    port.postMessage(JSON.stringify({id,url,method:options.method,body:options.body}));
  });
});
async function api(url, method = 'GET', data) {
  const options = {method};
  if (data !== undefined) {
    options.headers = {'Content-Type':'application/json'};
    options.body = JSON.stringify(data);
  }
  const response = await (mobileRequest && method !== 'GET' ? mobileRequest(url,options) : fetch(url,options));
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
  document.title = current?.spec.title || 'Ulemi';
  for (const node of document.querySelectorAll('[data-text]')) node.textContent = t(node.dataset.text);
  $('#language').textContent = t('language');
  for (const [id,key] of Object.entries({language:'language',menu:'menu',search:'search',cards:'apps',goal:'placeholder',
    'close-app':'close','close-drawer':'close',expand:document.body.classList.contains('expanded')?'shrink':'expand'})) {
    $('#'+id).setAttribute('aria-label',t(key));
  }
  $('#examples').setAttribute('aria-label',t('appHub'));
  $('#desk-close').setAttribute('aria-label',t('closeDesk'));
  $('#logout').textContent = locale === 'zh' ? '退出登录' : 'Sign out';
  $('#search').placeholder = t('search');
  galleryLanguage();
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
  deskModes(opened);
  document.body.classList.toggle('in-app',opened);
  $('#stage').hidden = $('#mode').hidden = !opened;
  $('#mode').textContent = t(revision ? 'revise' : 'agent');
  $('#mode').setAttribute('aria-pressed',String(revision));
  $('#mode').title = t(revision ? 'agent' : 'revise');
  goal.placeholder = t(!opened ? 'placeholder' : revision ? 'change' : 'ask');
  const busy = generating.has(current?.id);
  $('#create').disabled = busy || !goal.value.trim();
  $('#create').textContent = t(busy ? 'working' : 'send');
  $('#minimize').title=t('minimize');
  $('#minimize').setAttribute('aria-label',t('minimize'));
  for (const node of document.querySelectorAll('#goal, #examples, #mode, #manage, #gallery-create, .starter')) node.disabled = busy;
}
const flag = (id, key, value) => api('/api/apps/' + id + '/layout/' + key,'PUT',value);
let gallerySequence = 0, building;
async function refreshGallery() {
  const seq = ++gallerySequence;
  const data = await api('/api/apps?archived=' + archived);
  if (seq !== gallerySequence) return;
  apps = data.apps;
  gallery.hasApps=data.has_apps;
  renderGallery();
}
function renderGallery() {
  if (current) {
    $('#gallery-selection').hidden=$('#gallery-pages').hidden=true;
    return;
  }
  const query = $('#search').value.toLowerCase().trim();
  const blank = !building && !apps.length && !gallery.hasApps && !archived && !query;
  $('.hub-bar').hidden = board.hidden = !$('#desk').hidden && blank;
  const empty = $('#desk').hidden && blank;
  document.body.classList.toggle('is-empty',empty);
  document.body.classList.toggle('has-apps',!empty);
  $('#welcome').hidden = !empty;
  $('[data-text="apps"]').textContent = t(archived ? 'archiveTitle' : 'apps');
  const items = gallerySlice(query);
  board.replaceChildren();
  if (building && !archived) {
    const tile = button('','tile building',() => {});
    tile.disabled = true;
    tile.append(appIcon(building,0),element('span','tile-label',t('generating')));
    board.append(tile);
  }
  if (!items.length && !empty && !building) {
    const hidden=!archived && !query && gallery.hasApps;
    board.append(element('div','empty',hidden?bilingual('应用都在「已归档」中。','All your apps are in the archive.'):t('none')));
  }
  for (const [index,app] of items.entries()) {
    const tile = button('','tile',() => selectOrOpen(app));
    tile.title = app.title;
    tile.dataset.id=app.id;
    markTile(tile,app.id);
    tile.setAttribute('aria-current',String(app.id === current?.id));
    tile.append(appIcon(app.title,Number(recordHash(app.id,10))),element('span','tile-label',app.title));
    board.append(galleryCell(app,tile));
    if (query || archived || gallery.selected || $('#gallery-sort').value!=='desk') continue;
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
        await flag(items[from].id,'position',{other:app.id,from:gallery.offset+from,to:gallery.offset+index});
      } finally { await refreshGallery(); }
    });
  }
}
function closeView(id) {
  views.get(id)?.view.remove();
  views.delete(id);
  records.delete(id);
  for (const key of uiState.keys()) if (key.startsWith(id+'/')) uiState.delete(key);
}
async function route() {
  const seq = ++loadSequence;
  menu(false);
  $('#drawer').close();
  $('#reply').hidden = true;
  notice('');
  document.title='Ulemi';
  if (location.pathname.startsWith('/mini/') && location.hash!=='#app/'+location.pathname.split('/')[2]) {
    history.replaceState(null,'','/'+location.hash);
  }
  const id = /^#app\/([\w.-]{1,96})$/.exec(location.hash)?.[1];
  if (current) {
    current.draft = goal.value;
    current.revision = revision;
    current.view.hidden = true;
  }
  if (!id || current?.id !== id) expand(false);
  current = undefined;
  revision = false;
  goal.value = '';
  goal.style.height = '';
  controls();
  renderGallery();
  if (!id) return refreshGallery();
  const path = '/api/apps/' + id;
  const app = await api(path).catch(error=>{
    if (error.status!==404 || seq!==loadSequence) throw error;
    history.replaceState(null,'','/');
    notice(bilingual('此应用已移除。请从工作区重新选择。','This app was removed. Choose another in your workspace.'));
  });
  if (!app || seq!==loadSequence) return;
  const previous = views.get(id);
  const reuse=previous?.version===app.version;
  const stored = reuse ? await syncRecords(previous) : await api(path+'/records');
  if (seq !== loadSequence) return;
  if (reuse) {
    current = previous;
  } else {
    closeView(id);
    current = {...app,view:element('div','app-view'),draft:previous?.draft || '',context:{}};
    views.set(id,current);
    $('#canvas').append(current.view);
    records.set(id,new Map(Object.entries(stored)));
    renderStage();
  }
  current.view.hidden = false;
  document.title=app.spec.title;
  $('#stage-title').textContent = current.spec.title;
  $('#stage-icon').replaceChildren(appIcon(current.spec.title,Number(recordHash(current.id,10))));
  revision = !!current.revision;
  goal.value = current.draft;
  controls();
  goal.oninput();
  showProgress();
  renderGallery();
  if (hasConflicts(id)) conflictsDrawer();
  else if (pinHelpFor===id) {pinHelpFor=null; const target=current; await manage(); showPinHelp(target);}
}
function frameFor(app,preview=false) {
  const frame = element('iframe');
  frame.title = app.spec.title;
  if (!preview) frame.onload=safe(async()=>{
    await syncRecords(app);
    if (views.get(app.id)!==app) return;
    const data={};
    for (const [key,item] of records.get(app.id)) if (key.startsWith('html.') && item?.key!=null) data[item.key]=item.value;
    frame.contentWindow?.postMessage({bridge:'ulemi',action:'snapshot',data},'*');
  });
  frame.setAttribute('sandbox','allow-scripts');
  frame.src = '/runtime/' + app.id + (preview ? '?preview=' : '?v=') + app.version;
  return frame;
}
function renderStage() {
  current.view.replaceChildren(current.spec.mode === 'html' ? frameFor(current) : renderNode(current.spec.root,current.id,0));
}
function contextFor(app,extra) {
  const view = app.view;
  const active = el => !el.closest('[role="tabpanel"][hidden]');
  const choice = [...view.querySelectorAll('.pick[aria-pressed=true]')].filter(active);
  const checks = [...view.querySelectorAll('input:checked')].filter(active);
  const tab = [...view.querySelectorAll('[role=tab][aria-selected=true]')].filter(active).map(el => el.textContent);
  const highlight=typeof app.context.highlight==="string" && app.context.highlight.trim();
  const selected = highlight ? [highlight] : choice.length ? choice.map(el => el.textContent) : checks.map(el => el.parentElement.textContent);
  return {tab,selected:selected.slice(0,80),keys:[...(choice.length ? choice : checks)].map(el=>el.dataset.key).slice(0,80),
    ...app.context,...extra};
}
async function listen(id) {
  if (android) {
    let retries = 0;
    for (;;) {
      let job;
      try {
        job = await api('/api/jobs/' + id);
        retries = 0;
      } catch (e) {
        if ((e.status && e.status < 500 && e.status !== 429) || ++retries > 12) throw e;
        notice(locale === 'zh' ? '正在重新连接，任务进度会自动恢复' : 'Reconnecting to check progress');
        await new Promise(resolve => setTimeout(resolve,Math.min(5000,1000 * retries)));
        continue;
      }
      if (job.status === 'done') return job;
      if (['failed','interrupted'].includes(job.status)) throw new Error(job.error || t('proseError'));
      if (['repairing','validating'].includes(job.status)) notice(t(job.status));
      await new Promise(resolve => setTimeout(resolve,900));
    }
  }
  return new Promise((resolve,reject) => {
    const sse = new EventSource('/api/jobs/' + id + '/events');
    sse.onmessage = event => {
      const job = JSON.parse(event.data);
      if (['repairing','validating'].includes(job.status)) notice(t(job.status));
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
async function run(id,action) {
  if (generating.has(id)) throw new Error(t('working'));
  generating.add(id);
  controls();
  try { await flush(id); return await action(); }
  finally { generating.delete(id); controls(); }
}
function generate(data, edit) {
  const from = location.hash;
  return run(edit?.id,async () => {
    notice(t('generating'));
    const path = edit ? '/api/apps/' + edit.id + '/revise' : data.demo ? '/api/library/'+encodeURIComponent(data.demo)+'/open' : '/api/apps';
    const job = await api(path,'POST',{...data,locale,request_id:requestId(),expected_version:edit?.version});
    if (!edit) {
      building = data.prompt || t(data.demo);
      renderGallery();
    }
    try { await listen(job.job_id); }
    finally { if (!edit) building = undefined; renderGallery(); }
    notice('');
    if (!edit) { resetGallery(); archived = false; $('#search').value = ''; language(); }
    gallery.channel?.postMessage({action:'refresh',items:[]});
    await refreshGallery();
    if (from !== location.hash) return;
    if (edit) await route();
    else location.hash = 'app/' + job.app_id;
  });
}
// The desktop remembers only receipt IDs in this tab. Closing it starts a fresh thread.
const turns = $('#desk-turns');
function saveDesk() {
  const ids = [...turns.children].map(turn => turn.dataset.id).slice(-24);
  sessionStorage.setItem('ulemi.desk',JSON.stringify(ids));
  $('#desk').hidden = !ids.length;
  renderGallery();
}
$('#desk-close').onclick = () => {
  turns.replaceChildren();
  saveDesk();
  goal.focus();
};
function sourceLink(url,label) {
  let target;
  try { target = new URL(url); } catch {}
  if (target?.protocol !== 'https:' || target.username || target.password || !/^https:\/\/[^/\\]/i.test(url) || /[\s\\]/.test(url)) {
    return document.createTextNode(label || '');
  }
  const link = element('a','',label || target.hostname);
  link.href = target.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}
function appendInline(node,text) {
  let pos = 0;
  for (const match of text.matchAll(/\[([^\]\n]{1,512})\]\((https:\/\/(?:[^()\s]|\([^()\s]*\))+)\)|\*\*([^*\n]+)\*\*/gi)) {
    node.append(text.slice(pos,match.index),match[3] ? element('strong','',match[3]) : sourceLink(match[2],match[1]));
    pos = match.index + match[0].length;
  }
  node.append(text.slice(pos));
}
function tableCells(line) {
  if (!line?.includes('|')) return [];
  const cells = line.trim().split(/(?<!\\)\|/);
  if (cells.length === 1) return [];
  if (cells[0] === '') cells.shift();
  if (cells[cells.length-1] === '') cells.pop();
  return cells.map(cell => cell.trim().replace(/\\\|/g,'|'));
}
function renderAnswer(turn,row,desktop=false) {
  const answer = element('div','desk-answer');
  const lines = row.answer.replace(/^#{1,6} +/gm,'').split(/\r?\n/);
  const paragraph = [];
  function flush() {
    const text = paragraph.join('\n').replace(/^\n+|\n+$/g,'');
    paragraph.length = 0;
    if (!text) return;
    const p = element('p');
    appendInline(p,text);
    answer.append(p);
  }
  for (let i=0; i<lines.length;) {
    const header = tableCells(lines[i]), divider = tableCells(lines[i+1]);
    if (!header.some(Boolean) || divider.length !== header.length || !divider.every(s => /^:?-{3,}:?$/.test(s))) {
      paragraph.push(lines[i++]);
      continue;
    }
    const rows = [];
    let j = i + 2;
    while (j < lines.length && lines[j].includes('|')) rows.push(tableCells(lines[j++]));
    if (!rows.length || rows.some(cells => cells.length !== header.length)) {
      paragraph.push(...lines.slice(i,j));
      i = j;
      continue;
    }
    flush();
    const table = element('table');
    function addRow(section,cells,tag) {
      const tr = section.insertRow();
      for (const text of cells) {
        const cell = element(tag);
        if (tag === 'th') cell.scope = 'col';
        appendInline(cell,text);
        tr.append(cell);
      }
    }
    addRow(table.createTHead(),header,'th');
    const body = table.createTBody();
    for (const cells of rows) addRow(body,cells,'td');
    answer.append(table);
    i = j;
  }
  flush();
  turn.append(answer);
  const links = element('div','desk-sources');
  for (const source of row.sources || []) links.append(sourceLink(source.url,source.title));
  if (desktop) {
    const copy = button(t('copy'),'quiet desk-copy',async () => {
      copy.disabled = true;
      try {
        await copyAnswer(row.answer);
        copy.textContent = t('copied');
      } catch { copy.textContent = t('copyFailed'); }
      setTimeout(() => { copy.textContent = t('copy'); copy.disabled = false; },1800);
    });
    copy.dataset.text = 'copy';
    copy.setAttribute('aria-live','polite');
    links.append(copy);
  }
  if (links.childNodes.length) turn.append(links);
}
async function copyAnswer(text) {
  // Android WebView advertises the Clipboard API but can deny writeText.
  // Use the current tap to populate a single native copy event instead.
  if (android) {
    const copy = event => {
      event.clipboardData.setData('text/plain',text);
      event.preventDefault();
    };
    document.addEventListener('copy',copy,{once:true});
    try { if (document.execCommand('copy')) return; }
    finally { document.removeEventListener('copy',copy); }
  }
  await navigator.clipboard.writeText(text);
}
function showAnswer(turn,row) {
  renderAnswer(turn,row,true);
  if (row.widget) turn.append(inlineResult(row.widget));
  if (row.tools?.length || row.trace_id) showResult(turn,row,true);
}
function addTurn(id,prompt) {
  const turn = element('article','desk-turn');
  turn.dataset.id = id;
  turn.append(element('p','desk-question',prompt),element('div','desk-pending',t('thinking')));
  turns.append(turn);
  saveDesk();
  turns.scrollTop = turns.scrollHeight;
  return turn;
}
function confirmTool(node,row) {
  node.className = 'tool-confirm';
  const fields = element('dl','tool-confirm-args');
  function field(label,value) {
    const content = element('dd','',value);
    content.dir = 'auto';
    fields.append(element('dt','',label),content);
  }
  field(row.server_id ? 'MCP' : t('connectionAccount'),row.account);
  for (const [key,value] of Object.entries(row.args)) {
    const id = key === 'to' && row.name === 'calendar_create_event' ? 'end' : key;
    field(row.server_id ? key : t('field_' + id),typeof value === 'object' ? JSON.stringify(value,null,2) : value);
  }
  const actions = element('div','tool-confirm-actions actions');
  node.replaceChildren(element('strong','',row.server_id ? row.title+' / '+row.name : t(row.name)),fields,actions);
  return new Promise(resolve => {
    function decide(confirmed) {
      approve.disabled = decline.disabled = true;
      resolve(confirmed);
    }
    const approve = button(t('connectionConfirm'),'primary',() => decide(true));
    const decline = button(t('connectionCancel'),'quiet',() => decide(false));
    actions.append(decline,approve);
  });
}
async function askDesk(prompt,restore) {
  const parent = turns.querySelectorAll('[data-answered]');
  const id = restore || requestId();
  const turn = addTurn(id,prompt);
  const pending = turn.lastChild;
  const active = () => turn.isConnected && turns.lastChild === turn && !location.hash && !goal.value;
  const drop = () => { turn.remove(); saveDesk(); };
  const poll = () => api('/api/desk/' + encodeURIComponent(id));
  try {
    let row = restore ? await poll() : await api('/api/desk','POST',{
      ...consumeDeskModes(),prompt,request_id:id,locale,local_time:new Date().toString(),parent_id:parent[parent.length-1]?.dataset.id
    });
    turn.firstChild.textContent = row.prompt;
    async function settled(receipt) {
      while (receipt.status === 'running' && turn.isConnected) {
        if (receipt.children) liveChildren(pending,receipt.children);
        await new Promise(resolve => setTimeout(resolve,650));
        receipt = await poll();
      }
      return receipt;
    }
    row = await settled(row);
    if (!turn.isConnected) return;
    if (row.intent === 'confirm_tool' && row.status === 'done') {
      const choice = confirmTool(pending,row);
      if (turn === turns.lastChild) turns.scrollTop = Math.max(0,turn.offsetTop - turns.offsetTop - 16);
      const confirmed = await choice;
      if (!turn.isConnected) return;
      pending.className = 'desk-pending';
      pending.textContent = t('working');
      row = await settled(await api('/api/desk/' + encodeURIComponent(id) + '/confirm','POST',{confirmed}));
    }
    if (!turn.isConnected) return;
    if (row.status !== 'done') {
      if (row.trace_id) turn.append(runDetail(row));
      throw new Error(row.error || t('failed'));
    }
    if (row.intent === 'answered') {
      turn.dataset.answered = '';
      pending.remove();
      showAnswer(turn,row);
      if (turn === turns.lastChild) turns.scrollTop = Math.max(0,turn.offsetTop - turns.offsetTop - 16);
      return;
    }
    if (row.intent === 'remove_app') {
      pending.replaceWith(button(t('remove') + ' ' + row.title,'quiet',safe(async () => {
        const item=(await api('/api/apps')).apps.find(app=>app.id===row.app_id);
        if (!item || item.version!==row.version) throw new Error(t('changed'));
        if (await galleryUpdate('delete',[item])) drop();
      })));
      return;
    }
    if (row.job_id) {
      pending.textContent = t('generating');
      await listen(row.job_id);
      if (active()) { resetGallery(); archived = false; $('#search').value = ''; language(); notice(''); }
      gallery.channel?.postMessage({action:'refresh',items:[]});
      await refreshGallery();
    }
    const open = () => { drop(); location.hash = 'app/' + row.app_id; };
    if (active()) open();
    else pending.replaceWith(button(row.title || t('apps'),'quiet',open));
  } catch (error) {
    if (restore && error.status === 404) return drop();
    pending.className = 'desk-error';
    pending.textContent = error.message;
    if (!error.status || error.status >= 500) {
      pending.append(button(locale === 'zh' ? '查看进度' : 'Check progress','quiet',() => {
        const text = turn.firstChild.textContent;
        drop();
        void askDesk(text,id);
      }));
    }
  }
}
function showResult(node, result, live=false) {
  const trace = element('div','tool-trace');
  for (const tool of result.tools || []) {
    const tag = element('span','', (tool.ok ? '✓ ' : '× ') + t(tool.name));
    if (tool.action) tag.textContent+=' '+tool.action;
    for (const change of tool.changes||[]) {
      tag.textContent+=' '+(change.title || change.key);
    }
    if (tool.error) tag.title = tool.error;
    trace.append(tag);
  }
  if (!live) {
    if (result.answer) renderAnswer(node,result);
    else node.append(element('p','',result.error || t(result.status)));
  }
  if (trace.childElementCount) node.append(trace);
  if (result.trace_id) node.append(runDetail(result));
}
const active = new Map(), latest = new Map(), waiting = new Map();
const runPath = row => '/api/apps/'+row.app_id+'/runs/'+row.id;
const seenKey = id => 'ulemi.read.'+id;
const running = id => [...active.values()].filter(row=>row.app_id===id);
function markTile(tile,id) {
  const row = latest.get(id);
  const unread = row && localStorage.getItem(seenKey(id)) !== row.id;
  const status = running(id).length ? 'running' : unread ? row.status : views.has(id) ? 'open' : '';
  tile.dataset.state = ['failed','canceled','interrupted'].includes(status) ? 'failed' : status;
  tile.setAttribute('aria-label',tile.title+(status ? '  '+t(status) : ''));
}
function showProgress() {
  if (!current) return;
  const id = current.id, reply = $('#reply'), row = latest.get(id);
  const live = running(id);
  reply.replaceChildren();
  reply.hidden = !live.length && (!row || current.dismissed===row.id);
  if (row && !document.hidden) localStorage.setItem(seenKey(id),row.id);
  if (reply.hidden) return;
  for (const task of live) {
    const line = element('div','run-progress');
    const tools = element('div','actions');
    tools.append(button(t('stop'),'quiet',safe(async event=>{
      event.target.disabled = true;
      try { await api(runPath(task)+'/stop','POST'); }
      catch(e) {event.target.disabled=false; throw e;}
    })));
    line.append(element('span','',task.prompt.slice(0,70)+' — '+t(task.step || 'running')),tools);
    reply.append(line);
    if (task.tools.length) showResult(reply,task,true);
  }
  if (!live.length && row) {
    reply.append(button('×','quiet close',()=>{ current.dismissed=row.id; reply.hidden=true; }));
    showResult(reply,row);
  }
}
async function onRun(row) {
  const id = row.app_id, path = runPath(row);
  if (row.status === 'running') {
    active.set(path,row);
  } else {
    active.delete(path);
    const old = latest.get(id);
    if (!old || (row.finished||0) >= old.finished) latest.set(id,row);
    const app = views.get(id);
    try {
      if (app && row.id!==old?.id) await syncRecords(app);
    } catch(e) { notice(e.message); }
    waiting.get(path)?.(row);
  }
  if (current?.id===id) showProgress();
  for (const tile of board.querySelectorAll('.tile[data-id]')) if (tile.dataset.id===id) markTile(tile,id);
}
function followRuns() {
  async function apply(update) {
    if (!update.snapshot) return onRun(update);
    const missed = new Set([...active.keys(),...waiting.keys()]);
    for (const row of update.snapshot) {
      missed.delete(runPath(row));
      if (row.status === 'running' || latest.get(row.app_id)?.id !== row.id || waiting.has(runPath(row)))
        void onRun(row).catch(err=>notice(err.message));
    }
    for (const path of missed) {
      const row=await api(path);
      if (row.status!=='running' || active.has(path)) await onRun(row);
    }
  }
  if (!android) {
    const stream = new EventSource('/api/runs/events');
    stream.onmessage = safe(e => apply(JSON.parse(e.data)));
    return;
  }
  // Some Android WebViews bypass request interception for EventSource.
  let timer, refreshing = false;
  async function refresh() {
    if (refreshing || document.hidden) return;
    refreshing = true;
    clearTimeout(timer);
    try { await apply(await api('/api/runs')); }
    catch (error) { if (error.status === 401) notice(error.message); }
    finally {
      refreshing = false;
      timer = setTimeout(refresh,active.size || waiting.size ? 1800 : 15000);
    }
  }
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('online',refresh);
  window.addEventListener('hashchange',refresh);
  void refresh();
}
function awaitResult(row) {
  if (row.status !== 'running') return Promise.resolve(row);
  const path = runPath(row);
  return new Promise((resolve,reject)=>{
    // Recover a fast response or a missed stream event without repeating a write.
    let timer;
    function clear() { clearTimeout(timer); waiting.delete(path); }
    waiting.set(path, result=>{clear();resolve(result);});
    const poll = async ()=>{
      if (!waiting.has(path)) return;
      try {
        const receipt=await api(path);
        if (receipt.status!=='running') return await onRun(receipt);
        timer=setTimeout(poll,5000);
      } catch(e){clear();reject(e);}
    };
    timer=setTimeout(poll,200);
  });
}
async function flush(id) {
  const results=await Promise.all([...pending.values()].filter(c=>c.app===id).map(c=>c.task));
  if (results.includes(false) || hasConflicts(id)) throw new Error(t('unsaved'));
}
async function ask(prompt,context,action,userChat=false) {
  const app=current;
  const input={prompt,action,context:contextFor(app,context),user_chat:userChat,request_id:requestId(),expected_version:app.version};
  await flush(app.id);
  const path='/api/apps/'+app.id+'/runs';
  let row;
  try { row=await api(path,'POST',input); }
  catch (e) {
    if (e.status) throw e;
    row=await api(path,'POST',input);
  }
  if (android || row.status!=='running') await onRun(row);
  const result=await awaitResult(row);
  if (result.status!=='done') throw new Error(result.error||t(result.status));
  return result.answer;
}
function confirmAction(prompt,context) {
  if (!confirm(t('confirmAction') + '\n\n' + prompt)) throw new Error(t('canceled'));
  return ask(prompt,context);
}
function describe(action) {
  const labels = new Map();
  function collect(node) {
    if (node?.props?.label) labels.set(node.id,node.props.label);
    node?.children?.forEach(collect);
  }
  collect(current.spec.root);
  const label = id => labels.get(id) || id;
  return action.steps.map(step=>{
    if (step.op==='search_papers') return bilingual('将检索关键词发送到 Crossref','Send search keywords to Crossref');
    if (step.op==='inputs') return step.fields.map(label).join(locale==='zh'?'、':', ');
    if (step.op==='analyze') return bilingual('交给当前模型分析','Analyze with the selected model');
    return [t(step.op),label(step.field),step.title,step.url,step.contains].filter(Boolean).join(' ');
  }).join(' → ');
}
function runAction(name,context,fromFrame=false) {
  const action=current.spec.actions?.find(a=>a.id===name);
  if (!action) throw new Error(t('unknown'));
  if ((fromFrame || action.steps.some(s=>['fetch_page','analyze','search_papers'].includes(s.op))) &&
       !confirm(action.label+'\n\n'+describe(action))) throw new Error(t('canceled'));
  return ask(action.label,context,name);
}
function recordHash(text, radix = 36) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(radix);
}
const conflicts = new Map();
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const hasConflicts = id => [...conflicts.values()].some(change=>change.app===id);
function applyRecord(app,key,value,previous) {
  const store=records.get(app.id);
  if (value===undefined) store.delete(key); else store.set(key,value);
  if (key.startsWith('html.')) {
    app.view.querySelector('iframe')?.contentWindow.postMessage({bridge:'ulemi',action:'storage',
      key:value?.key ?? previous?.key,value:value?.value ?? null},'*');
  } else {
    const field=[...app.view.querySelectorAll('input[data-key],textarea[data-key]')].find(el=>el.dataset.key===key);
    if (!field) return;
    if (field.type==='checkbox') {
      field.checked=!!value;
      if (field.closest('.checklist').parentElement.querySelector('.check-tools button')?.getAttribute('aria-pressed')==='true') field.parentElement.hidden=field.checked;
    } else if (field.value!==(value??field.defaultValue)) {
      if (field.tagName==='INPUT' && value?.includes?.('\n')) {
        const multi=element('textarea');
        multi.dataset.key=key;
        multi.defaultValue=field.defaultValue;
        multi.maxLength=field.maxLength;
        multi.placeholder=field.placeholder;
        multi.oninput=field.oninput;
        multi.onfocus=multi.onselect=field.onfocus;
        multi.value=value;
        field.replaceWith(multi);
        if (app.context.field===key) delete app.context.highlight;
      } else field.value=value??field.defaultValue;
    }
  }
}
async function syncRecords(app) {
  const seq=app.read=(app.read||0)+1, epoch=app.epoch;
  const stored=await api('/api/apps/'+app.id+'/records');
  if (views.get(app.id)!==app || app.read!==seq) return;
  if (epoch!==app.epoch) return syncRecords(app);
  mergeRecords(app,stored);
}
function mergeRecords(app,stored) {
  const store=records.get(app.id);
  for (const key of new Set([...store.keys(),...Object.keys(stored)])) {
    const path='/api/apps/'+app.id+'/records/'+key;
    if (pending.has(path)||conflicts.has(path)) continue;
    const previous=store.get(key);
    const value=Object.hasOwn(stored,key) ? stored[key] : undefined;
    if (!same(previous,value)) applyRecord(app,key,value,previous);
  }
}
function save(app, key, value, html = false) {
  if (html) {
    value=value===undefined ? undefined : {key,value};
    key='html.'+recordHash(key,16).padStart(8,'0');
  }
  const store=records.get(app), owner=views.get(app);
  if (!owner) return Promise.resolve(false);
  const expected=store.get(key);
  owner.epoch=(owner.epoch||0)+1;
  if (value===undefined) store.delete(key); else store.set(key,value);
  const path='/api/apps/'+app+'/records/'+key;
  const change=pending.get(path)||conflicts.get(path);
  if (change) {
    change.value=value;
    return change.task;
  }
  const edit={app,key,expected,value,version:owner.version};
  pending.set(path,edit);
  edit.task=(async()=>{
    do {
      const next=edit.value;
      for (let attempt=0;;attempt++) {
        try {
          await api(path,'PATCH',{expected_version:edit.version,missing:edit.expected===undefined,
            expected:edit.expected,remove:next===undefined,value:next});
          break;
        } catch (error) {
          if (error.status===409) {
            const server=await api('/api/apps/'+app);
            if (server.version!==edit.version) edit.stale=true;
            edit.remote=(await api('/api/apps/'+app+'/records'))[key];
            if (!edit.stale && same(edit.remote,next)) break;
          }
          if (error.status!==503 || attempt>=3) throw error;
          await new Promise(resolve=>setTimeout(resolve,500));
        }
      }
      edit.expected=next;
      owner.epoch++;
    } while (!same(edit.expected,edit.value));
    return true;
  })().catch(error=>{
    conflicts.set(path,edit);
    if (current?.id===app) {
      notice(t('unsaved')+'  '+error.message);
      conflictsDrawer();
    }
    return false;
  }).finally(()=>pending.delete(path));
  return edit.task;
}
function conflictsDrawer() {
  const app=current, body=drawer('conflicts');
  body.append(element('p','',t('compare')));
  for (const [path,change] of conflicts) {
    if (change.app!==app.id) continue;
    const row=element('article','conflict');
    const format=v=>String(v?.value??v??'—');
    const label=[...app.view.querySelectorAll('input,textarea')].find(n=>n.dataset.key===change.key)?.parentNode?.textContent;
    const actions=element('div','actions');
    async function resolve(mine) {
      if (!mine) change.remote=(await api('/api/apps/'+app.id+'/records'))[change.key];
      conflicts.delete(path);
      records.get(app.id).set(change.key,change.remote);
      if (mine) await save(app.id,change.key,change.value);
      else {
        applyRecord(app,change.key,change.remote,change.value);
      }
      if (hasConflicts(app.id)) conflictsDrawer();
      else { $('#drawer').close(); notice(''); if (change.stale) await route(); }
    }
    if (!change.stale) actions.append(button(t('mine'),'primary',safe(()=>resolve(true))));
    actions.append(button(t('remote'),'quiet',safe(()=>resolve(false))));
    row.append(element('strong','',label||change.value?.key||change.key),
      element('p','',t('localValue')+' '+format(change.value)),element('p','',t('serverValue')+' '+format(change.remote)),actions);
    if (change.stale) row.prepend(element('p','',t('changed')));
    body.append(row);
  }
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
      (props.items||[]).forEach((item,index)=>{
        const li=element('li');
        const pick=button(item,'pick',()=>pick.setAttribute('aria-pressed',String(pick.getAttribute('aria-pressed')!=='true')));
        pick.setAttribute('aria-pressed','false');
        pick.dataset.key=node.id+'.'+index;
        li.append(pick);
        el.append(li);
      });
      break;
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
        check.dataset.key = id;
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
      const input = element(props.multiline || String(stored?.get(key)??props.value??'').includes('\n') ? 'textarea':'input');
      if (input.tagName==='TEXTAREA') input.rows=8;
      input.defaultValue=props.value??'';
      input.dataset.key=key;
      input.value = stored?.get(key) ?? props.value ?? '';
      function focus() {
        const owner=views.get(app);
        if (owner) owner.context={field:key,label:props.label,highlight:this.value.slice(this.selectionStart,this.selectionEnd)};
      }
      input.onselect=input.onfocus=input.onkeyup=input.onmouseup=focus;
      input.placeholder = props.placeholder || '';
      input.maxLength = 8000;
      input.oninput=function(){
        const owner=views.get(app);
        if (owner) delete owner.context.highlight;
        void save(app,key,this.value);
      };
      el.append(input);
      break;
    }
    case 'Button':
      el = button(props.label,'primary',async () => {
        try {
          if (props.action === 'save' && await save(app,key,new Date().toISOString())) notice(t('saved'));
          if (props.action === 'ai') await confirmAction(props.prompt);
          else if (props.action !== 'save') {
            el.disabled=true;
            try { await runAction(props.action); } finally { el.disabled=false; }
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
        if (views.has(app)) views.get(app).context={};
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
async function connectionsDrawer() {
  const body = drawer('connections');
  const section = element('div','connections');
  const warning = element('p','connection-warning',t('connectionWarning'));
  const loading = element('p','mono',t('working'));
  section.append(warning,loading);
  body.append(section);
  let rows;
  try { rows = await api('/api/connections'); }
  catch (error) { loading.textContent = error.message; return; }
  if (!section.isConnected || !$('#drawer').open) return;
  loading.remove();
  rows = rows.filter(row => row.account || row.available.length);
  if (!rows.length) section.append(element('p','mono',t('connectionEmpty')));
  for (const row of rows) {
    const item = element('article','connection receipt');
    const service = t('service_' + row.id);
    const select = element('select','connection-account');
    select.setAttribute('aria-label',service + ' ' + t('connectionAccount'));
    const off = new Option(t(row.account ? 'connectionDisconnect' : 'connectionOff'),'');
    select.append(off);
    for (const account of new Set([...row.available, row.account])) {
      if (account) select.append(new Option(account,account));
    }
    select.value = row.account;
    select.disabled = select.options.length <= 1;
    const feedback = element('p','notice');
    feedback.hidden = true;
    feedback.setAttribute('role','status');
    select.onchange = async () => {
      const account = select.value, expected = row.account;
      if (expected === account) return;
      if (account && !confirm([t('connectionAllow'),service,account,t('connectionWarning')].join('\n\n'))) {
        select.value = expected;
        return;
      }
      select.disabled = true;
      feedback.hidden = true;
      try {
        await api('/api/connections/' + encodeURIComponent(row.id),'PUT',{account,expected});
        row.account = account;
        off.textContent = t(account ? 'connectionDisconnect' : 'connectionOff');
      } catch (error) {
        if (error.status === 409 && section.isConnected && $('#drawer').open) {
          await connectionsDrawer();
          return;
        }
        select.value = expected;
        feedback.textContent = error.message;
        feedback.hidden = false;
      } finally { select.disabled = false; }
    };
    const details = element('details','connection-tools');
    details.append(element('summary','',row.tools.length + (locale === 'zh' ? '' : ' ') + t('connectionTools')));
    const list = element('ul');
    for (const tool of row.tools) {
      list.append(element('li','',t(tool.name) + (tool.write ? ' (' + t('connectionWrite') + ')' : '')));
    }
    details.append(list);
    item.append(element('strong','',service),select,details,feedback);
    section.append(item);
  }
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
  const message=event.data;
  if (event.origin!=='null'||message?.bridge!=='ulemi') return;
  const app=[...views.values()].find(a=>a.view.querySelector('iframe')?.contentWindow===event.source);
  if (!app) return;
  if (['capture','exportVideo'].includes(message.action)) {
    if (current===app && !document.hidden && !android) await handleMedia(event,app);
    return;
  }
  if (message.action==='experiment' && app===current && !document.hidden) {
    try {
      const result=await runExperiment(message.input);
      event.source.postMessage({bridge:'ulemi',id:message.id,result},'*');
    } catch(e){event.source.postMessage({bridge:'ulemi',id:message.id,error:e.message},'*');}
    return;
  }
  if (message.action==='context') {
    try {
      const text=JSON.stringify(message.context);
      if (text.length<=12000 && message.context && typeof message.context==='object') app.context=JSON.parse(text);
    } catch { /* Ignore non-JSON frame data. */ }
    return;
  }
  if (message.action === 'set' || message.action === 'remove') {
    if (typeof message.key !== 'string' || message.key.length > 512) return;
    if (message.action === 'set' && (typeof message.value !== 'string' || message.value.length > 800000)) return;
    await save(app.id,message.key,message.action === 'set' ? message.value : undefined,true);
  } else if (['ai','run'].includes(message.action) && typeof message.id==='string') {
    try {
      if (app!==current || document.hidden) throw new Error(t('canceled'));
      const result = message.action==='run' ? await runAction(message.name,message.context,true)
        : await confirmAction(String(message.prompt),message.context);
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
    const [events,answers] = await Promise.all([api('/api/activity'),api('/api/desk')]);
    const rows = events.concat(answers).sort((a,b) => b.at-a.at);
    if (drawerMode !== 'activity') return;
    if (!rows.length) body.append(element('p','',t('noActivity')));
    for (const event of rows) {
      const row = element('article','receipt');
      if (event.intent === 'answered') {
        row.append(element('p','desk-question',event.prompt),element('p','mono',new Date(event.at).toLocaleString(locale)));
        showAnswer(row,event);
        row.append(button(t('followup'),'quiet desk-resume',() => {
          $('#drawer').close();
          turns.replaceChildren();
          const turn = addTurn(event.id,event.prompt);
          turn.lastChild.remove();
          turn.dataset.answered = '';
          showAnswer(turn,event);
          goal.focus();
        }));
        body.append(row);
        continue;
      }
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
function actionGroup(...nodes) {
  const row=element('div','actions');
  row.append(...nodes);
  return row;
}
async function versionsDrawer() {
  const app=current, body=drawer('versions'), base='/api/apps/'+app.id;
  const {versions}=await api(base+'/versions');
  if (drawerMode!=='versions' || app!==current) return;
  body.append(element('p','',t('preserved')));
  if (!android) {
    const link=element('a','quiet',bilingual('导出 Git 历史','Export Git history'));
    link.href=base+'/history.gitstream';link.download='ulemi-'+app.id+'.gitstream';body.append(link);
  }
  for (const v of versions) {
    const row=element('article','receipt');
    row.append(element('strong','',v.title+'  v'+v.version+(v.version===app.version ? '  '+t('current') : '')),
      element('span','mono',[v.updated && new Date(v.updated).toLocaleString(locale),v.validation?.method && t(v.validation.method),v.validation?.repaired && t('repaired')].filter(Boolean).join('  ')));
    const actions=actionGroup(button(t('preview'),'quiet',safe(async()=>{
      if (row.querySelector('.version-preview')) return row.querySelector('.version-preview').remove();
      const old=await api(base+'/versions/'+v.version);
      const preview=element('section','version-preview');
      if (old.spec.mode==='html') preview.append(frameFor(old,true));
      else {
        const tree=renderNode(old.spec.root,app.id,0);
        tree.inert=true;
        preview.append(tree);
      }
      row.append(preview);
    })));
    actions.append(sourceButton(row,async () => (await api(base+'/versions/'+v.version)).spec));
    if (v.version<app.version) actions.append(button(t('rollback'),'quiet',safe(async e=>{
      if (!confirm(t('rollback')+' v'+v.version+'?\n'+t('preserved'))) return;
      e.target.disabled=true;
      try {
        await flush(app.id);
        await api(base+'/rollback','POST',{version:v.version,expected_version:app.version,request_id:requestId()});
        $('#drawer').close();
        await Promise.all([route(),refreshGallery()]);
      } finally {e.target.disabled=false;}
    })));
    row.append(actions);
    body.append(row);
  }
}
const intervals = {60000:'minute',3600000:'hour',86400000:'day',604800000:'week'};
async function schedulesDrawer() {
  const app=current, body=drawer('schedules'), path='/api/apps/'+app.id+'/schedules';
  const schedules=await api(path);
  if (drawerMode!=='schedules' || app!==current) return;
  const options=(app.spec.actions||[]).filter(a=>a.steps[0].op!=='selected');
  for (const schedule of schedules) {
    const row=element('article','receipt');
    const url=path+'/'+schedule.id;
    const status=schedule.stale ? t('changed') : schedule.enabled ?
      t('next')+' '+new Date(schedule.next_at).toLocaleString(locale) : t('paused');
    row.append(element('strong','',schedule.prompt+'  '+t(intervals[schedule.interval_ms]||schedule.interval_ms/60000+' min')),element('p','',status));
    if (schedule.last_at) row.append(element('p','mono',t('last')+' '+new Date(schedule.last_at).toLocaleString(locale)+' '+t(schedule.last_status)));
    const actions=actionGroup();
    if (!schedule.stale) actions.append(button(t(schedule.enabled?'pause':'resume'),'quiet',safe(async()=>{
      await api(url,'PUT',{enabled:!schedule.enabled});
      await schedulesDrawer();
    })));
    actions.append(button(t('remove'),'quiet',safe(async()=>{
      if (!confirm(t('removeSchedule'))) return;
      await api(url,'DELETE');
      await schedulesDrawer();
    })));
    row.append(actions);
    body.append(row);
  }
  if (!options.length) return body.append(element('p','',t('noActions')));
  const form=element('form','schedule-form');
  const name=element('select'), interval=element('select'), start=element('input');
  const controls=[[name,'action'],[interval,'frequency'],[start,'first']];
  for (const [input,key] of controls) {
    const label=element('label','field',t(key));
    input.required=true;
    label.append(input);
    form.append(label);
  }
  options.forEach(a=>name.add(new Option(a.label,a.id)));
  for (const [ms,key] of Object.entries(intervals)) interval.add(new Option(t(key),ms));
  interval.value='86400000';
  start.type='datetime-local';
  const date=new Date(Date.now()+3600000);
  start.value=new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  const info=element('p','mono'), submit=element('button','primary',t('schedule'));
  name.onchange=()=>{info.textContent=describe(options[name.selectedIndex]);};
  name.onchange();
  form.append(info,submit);
  form.onsubmit=safe(async e=>{
    e.preventDefault();
    const first_at=Date.parse(start.value);
    if (first_at<Date.now()) return alert(t('future'));
    if (!confirm([t('confirmSchedule'),name.selectedOptions[0].text,info.textContent,new Date(first_at).toLocaleString(locale),interval.selectedOptions[0].text].join('\n'))) return;
    submit.disabled=true;
    try {
      await api(path,'POST',{action:name.value,expected_version:app.version,confirmed:true,first_at,interval_ms:Number(interval.value),request_id:requestId()});
      await schedulesDrawer();
    } finally {submit.disabled=false;}
  });
  body.append(form);
}
async function manage() {
  const app = current;
  const body = drawer('manage');
  let item = apps.find(a => a.id === app.id);
  if (!item) item = (await api('/api/apps?archived=' + !archived)).apps.find(a => a.id === app.id);
  if (!item || drawerMode !== 'manage') return;
  body.append(pinRow(app));
  galleryActions(body,item,true);
  body.append(
    actionGroup(sourceButton(body,() => app.spec),button(t('versions'),'quiet',safe(versionsDrawer)),button(t('schedules'),'quiet',safe(schedulesDrawer))));
  if (hasConflicts(app.id)) body.append(button(t('conflicts'),'quiet',conflictsDrawer));
  if (app.spec.agent) {
    body.append(element('p','',app.spec.agent.instructions),
      element('p','mono',t('permissions')+'  '+app.spec.agent.tools.map(t).join(' / ')));
  }
  if (app.spec.actions?.length) body.append(element('h3','',t('action')));
  for (const action of app.spec.actions||[]) {
    const row=element('article','receipt');
    row.append(button(action.label,'quiet',safe(async()=>{
      $('#drawer').close();
      await runAction(action.id);
    })),element('p','mono',describe(action)));
    body.append(row);
  }
}
$('#composer').addEventListener('submit',safe(async event => {
  event.preventDefault();
  const prompt = goal.value.trim();
  if (generating.has(current?.id) || !prompt) return;
  const owner=current;
  const request = !current ? askDesk(prompt) : revision ? generate({prompt},current) : ask(prompt,undefined,undefined,true);
  goal.value='';
  goal.oninput();
  try { await request; } catch(e) {
    if (owner===current && !goal.value) {goal.value=prompt; goal.oninput();}
    if (owner===current) throw e;
  }
}));
goal.oninput = () => {
  $('#create').disabled = generating.has(current?.id) || !goal.value.trim();
  goal.style.height = 'auto';
  goal.style.height = goal.scrollHeight + 'px';
};
goal.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#composer').requestSubmit();
  }
};
$('#app-hub').onclick = $('#examples').onclick = safe(miniHub);
$('#extensions').onclick = safe(extensions);
$('#mode').onclick = () => { revision = !revision; controls(); goal.focus(); };
function followRegion() {
  const next = preferredLanguage();
  if (locale === next) return;
  locale = next;
  language();
  if (current?.spec.mode === 'a2ui') renderStage();
}
window.addEventListener('languagechange',followRegion);
window.addEventListener('pageshow',followRegion);
window.addEventListener('storage',event=>{if (event.key === 'ulemi.language') followRegion();});
document.addEventListener('visibilitychange',()=>{if (!document.hidden) followRegion();});
$('#language').onclick = () => {
  const selected = localStorage.getItem('ulemi.language') || 'auto';
  const choices = {auto:t('automatic'),zh:'中文',en:'English'};
  drawer('language').append(actionGroup(...Object.entries(choices).map(([value,label]) => {
    const active = value === selected;
    const option = button(label,active?'primary':'quiet',()=>{
      if (value === 'auto') localStorage.removeItem('ulemi.language');
      else localStorage.setItem('ulemi.language',value);
      $('#drawer').close();
      followRegion();
    });
    option.dataset.locale = value;
    option.setAttribute('aria-pressed',String(active));
    return option;
  })));
};
function expand(on) {
  document.body.classList.toggle('expanded',on);
  $('#expand').setAttribute('aria-pressed', String(on));
  $('#expand').title = t(on ? 'shrink' : 'expand');
  $('#expand').setAttribute('aria-label',$('#expand').title);
}
$('#expand').onclick = () => expand(!document.body.classList.contains('expanded'));
$('#search').oninput = () => { gallery.page=0; gallery.selected?.clear(); renderGallery(); };
$('#search').onkeydown = event => {
  if (event.key === 'Enter') board.querySelector('.tile:not(:disabled)')?.click();
  if (event.key === 'Escape') { event.target.value = ''; event.target.oninput(); event.target.blur(); }
};
$('#archive-toggle').onclick = safe(async () => {
  resetGallery();
  archived = !archived;
  $('#search').value = '';
  language();
  if (location.hash) location.hash = '';
  else await refreshGallery();
});
$('#memory').onclick = safe(memoryDrawer);
$('#connections').onclick = safe(connectionsDrawer);
$('#activity').onclick = $('#history').onclick = safe(activityDrawer);
$('#manage').onclick = safe(manage);
$('#close-drawer').onclick = () => $('#drawer').close();
$('#minimize').onclick = () => location.hash = '';
$('#close-app').onclick = safe(async()=>{
  const app=current;
  await flush(app.id);
  if (current!==app) return;
  closeView(app.id);
  location.hash='';
});
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && current) {showProgress(); void safe(syncRecords)(current);}
  else if (!document.hidden) void safe(refreshGallery)();
});
$('#notice').onclick = () => notice('');
function workspaceBack() {
  if ($('#drawer').open) $('#drawer').close();
  else if (!$('#menu-panel').hidden) menu(false);
  else if (document.body.classList.contains('expanded')) expand(false);
  else if (location.hash) location.hash = '';
  else if (!$('#desk').hidden) $('#desk-close').click();
  else if (gallery.selected) { gallery.selected=null; renderGallery(); }
  else if ($('#search').value) { $('#search').value = ''; $('#search').oninput(); }
  else if (archived) $('#archive-toggle').click();
  else return false;
  return true;
}
function receiveText(text) {
  if (location.hash) {
    window.addEventListener('hashchange',() => receiveText(text),{once:true});
    location.hash = '';
    return;
  }
  if ($('#drawer').open) $('#drawer').close();
  menu(false);
  goal.value = goal.value ? goal.value + '\n' + text : text;
  goal.oninput();
  goal.focus();
}
if (android) {
  $('#logout').hidden = false;
  $('#logout').onclick = () => { location.href = 'ulemi://logout'; };
} else if (!navigator.userAgent.includes('UlemiMobile/')) {
  fetch('/auth/options').then(r => r.ok && r.json()).then(info => {
    if (!info?.signed_in) return;
    $('#logout').hidden = false;
    $('#logout').onclick = safe(async () => {
      const response = await fetch('/auth/logout',{method:'POST'});
      if (!response.ok) throw new Error(t('failed'));
      sessionStorage.removeItem('ulemi.desk');
      localStorage.setItem('ulemi.logout',String(Date.now()));
      location.replace('/login');
    });
  }).catch(() => {});
  window.addEventListener('storage',event => {
    if (event.key === 'ulemi.logout') {
      sessionStorage.removeItem('ulemi.desk');
      location.replace('/login');
    }
  });
  window.addEventListener('pageshow',event => { if (event.persisted) location.reload(); });
}
window.addEventListener('offline',() => notice(locale === 'zh' ? '网络已断开，恢复连接后可继续' : 'Offline. Reconnect to continue.'));
window.addEventListener('online',safe(async () => {
  notice('');
  if (current) await syncRecords(current);
  else await refreshGallery();
}));
$('#menu').onclick = () => menu($('#menu-panel').hidden);
document.addEventListener('click',event => {
  if (!event.target.closest('.top-left') || event.target.closest('#menu-panel button')) menu(false);
});
document.addEventListener('keydown',event => {
  if ($('#drawer').open || event.isComposing) return;
  if (event.key === 'Escape' && !$('#menu-panel').hidden) { menu(false); $('#menu').focus(); return; }
  if (event.target.closest('input,textarea,[contenteditable]')) return;
  if (event.key === 'Escape' && !current && gallery.selected) { gallery.selected=null; renderGallery(); return; }
  if (event.key === 'Escape' && current) {
    if (document.body.classList.contains('expanded')) expand(false);
    else location.hash = '';
  }
  if (!current && apps.length && (event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key === 'k'))) {
    event.preventDefault();
    $('#search').focus();
  }
});
window.addEventListener('hashchange',safe(route));
initStudio();
initGallery();
startLauncher();
followRuns();
language();
if (location.hash) safe(refreshGallery)();
safe(route)();
for (const id of JSON.parse(sessionStorage.getItem('ulemi.desk') || '[]')) void askDesk('',id);
