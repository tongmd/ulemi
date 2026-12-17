'use strict';
const $ = selector => document.querySelector(selector);
const strings = {
  zh: {
    language:'语言',automatic:'跟随地区',menu:'菜单',close:'关闭',
    intro:'提个问题、开始任务，或创建一个应用。', apps:'我的应用', archiveTitle:'已归档', expand:'放大', shrink:'还原', library:'已归档', gallery:'桌面', memory:'记忆', search:'搜索应用', manage:'管理', activity:'记录', send:'发送',
    closeDesk:'关闭问答',followup:'继续追问', none:'没有找到应用',
    agent:'助手', ask:'让助手操作当前应用', revise:'修改', change:'描述你想修改的界面或功能',
    working:'正在执行…', generating:'正在生成应用…', starters:'从示例开始', confirmAction:'允许助手执行以下指令吗？', canceled:'已取消',
    archive:'归档', restore:'恢复', pin:'置顶', unpin:'取消置顶', remove:'删除', confirm:'永久删除此应用、数据、版本和定时任务？此操作无法撤销。工作区会话和诊断记录会保留。',
    get_app_state:'读取应用', set_field:'更新字段', save_note:'保存笔记', list_notes:'查找笔记', read_note:'读取笔记', fetch_page:'读取网页',
    notes:'笔记', done:'已保存', failed:'执行失败', interrupted:'已中断', noActivity:'暂无记录',
    all:'全部', incomplete:'未完成', sort:'按名称排序', defaultSort:'原始顺序',
    reading:'阅读清单', packing:'出行清单', dinner:'今晚吃什么', research:'科研卡片台',
    unsaved:'无法保存修改', saved:'已保存', requestFailed:'请求失败', proseError:'应用生成失败。'
  },
  en: {
    language:'Language',automatic:'Automatic',menu:'Menu',close:'Close',
    intro:'Ask a question, start a task, or build an app.', apps:'My apps', archiveTitle:'Archive', expand:'Expand', shrink:'Restore size', library:'Archive', gallery:'Desktop', memory:'Memory', search:'Search apps', manage:'Manage', activity:'Activity', send:'Send',
    closeDesk:'Close conversation',followup:'Continue conversation', none:'No apps found',
    agent:'Agent', ask:'Ask a question or give your agent a task', revise:'Edit', change:'Describe what you want to change',
    working:'Working…', generating:'Building your app…', starters:'Start with an example', confirmAction:'Let the agent run this instruction?', canceled:'Canceled',
    archive:'Archive', restore:'Restore', pin:'Pin', unpin:'Unpin', remove:'Delete', confirm:'Permanently delete this app, its data, versions and schedules? You cannot undo this. Workspace conversations and diagnostic logs will remain.',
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
  drive_search:['搜索云端硬盘','Search Drive'], drive_list:['列出文件','List files'], drive_presentations:['查找演示文稿','Find presentations'], drive_pdfs:['查找 PDF','Find PDFs'], drive_get:['查看文件详情','View file details'],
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
let noticeTimer;
function notice(message, dismiss=false, passthrough=false) {
  clearTimeout(noticeTimer);
  if (dismiss || message===t('saved')) noticeTimer=setTimeout(()=>notice(''),2800);
  const banner = $('#notice');
  banner.style.pointerEvents = passthrough ? 'none' : '';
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
    const payload = JSON.parse(data);
    if (!Array.isArray(payload)) return finishPhoneRequest(payload);
    const [id,status,body] = payload;
    requests.get(id)?.(new Response(status === 204 ? null : body,{status}));
    requests.delete(id);
  };
  phonePort = port;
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
  let response;
  try {
    response = await (mobileRequest && method !== 'GET' ? mobileRequest(url,options) : fetch(url,options));
  } catch (cause) {
    if (!(cause instanceof TypeError)) throw cause;
    throw new Error(bilingual('连接中断，请检查网络后重试。','Connection interrupted. Check your network and retry.'),{cause});
  }
  if (response.ok) return response.status === 204 ? undefined : response.json();
  const body = await response.json().catch(() => ({}));
  const error = new Error(body.error || `${t('requestFailed')} (${response.status})`);
  error.status = response.status;
  throw error;
}
function appIcon(title, icon) {
  const NS = 'http://www.w3.org/2000/svg';
  const uid = 'ic' + (appIcon._n = (appIcon._n || 0) + 1);
  const el = (tag, attrs, kids) => {
    const node = document.createElementNS(NS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (kids) for (const k of kids) node.append(k);
    return node;
  };
  const R = (x, y, width, height, rx, fill, extra) => el('rect', Object.assign({x, y, width, height, fill}, rx ? {rx} : null, extra));
  const C = (cx, cy, r, fill, extra) => el('circle', Object.assign({cx, cy, r, fill}, extra));
  const P = (d, fill, extra) => el('path', Object.assign({d, fill}, extra));
  const S = (d, stroke, sw, extra) => el('path', Object.assign({d, fill:'none', stroke, 'stroke-width':sw, 'stroke-linecap':'round', 'stroke-linejoin':'round'}, extra));
  const wrapSvg = (size, kids) => {
    const wrap = element('span', 'tile-icon');
    wrap.append(el('svg', {viewBox:`0 0 ${size} ${size}`, width:'100%', height:'100%', 'aria-hidden':'true'}, kids));
    return wrap;
  };
  const hex = v => typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim()) ? v.trim() : null;

  if (icon && typeof icon === 'object' && Array.isArray(icon.paths)) {
    const bg = hex(icon.bg);
    const paths = [];
    for (const item of icon.paths.slice(0, 6)) {
      if (!Array.isArray(item) || item.length < 2) continue;
      const fill = hex(item[0]);
      const d = typeof item[1] === 'string' ? item[1].trim() : '';
      if (fill && d && d.length <= 2048 && /^[MmZzLlHhVvCcSsQqTtAa0-9.,+\-\s]+$/.test(d)) paths.push(el('path', {d, fill}));
    }
    if (bg && paths.length) {
      return wrapSvg(64, [
        el('defs', null, [el('clipPath', {id: uid}, [el('rect', {width:64, height:64, rx:15})])]),
        el('g', {'clip-path': `url(#${uid})`}, [
          R(0, 0, 64, 64, 15, bg),
          el('g', {transform:'translate(3.2 3.2) scale(0.9)'}, paths)
        ])
      ]);
    }
  }

  const text = String(title || '');
  const isFestival = /音乐节|演唱会|演出|livehouse|剧场|门票|票夹|排演|节展|festival|concert|ticket|stage|gig|lineup/i.test(text);
  const isLuggage = /行李秤|电子秤|体重秤|称重|行李箱|打包|装箱|luggage|suitcase|baggage|scale|weigh/i.test(text);

  if (!isFestival && /唱片|黑胶|音乐|歌单|曲目|播客|音频|电台|声景|旋律|sound|vinyl|music|audio|playlist|album|record|radio|podcast|song/i.test(text)) {
    return wrapSvg(64, [
      R(0, 0, 64, 64, 15, '#E4EDE6'), C(32, 32, 21, '#242924'),
      C(32, 32, 16.8, 'none', {stroke:'#FFFFFF', 'stroke-opacity':.09, 'stroke-width':.9}),
      C(32, 32, 13.5, 'none', {stroke:'#FFFFFF', 'stroke-opacity':.15, 'stroke-width':1.2}),
      C(32, 32, 7.5, '#C67B48'), C(32, 32, 2.2, '#F9F7F1')
    ]);
  }
  if (!isLuggage && /出行|旅行|旅游|行程|京都|行李|机票|酒店|交通|东京|地铁|路线|trip|travel|itinerary|kyoto|pack|flight|hotel|transit|journey|tour|map/i.test(text)) {
    return wrapSvg(64, [
      el('defs', null, [el('clipPath', {id: uid}, [el('rect', {width:64, height:64, rx:15})])]),
      el('g', {'clip-path': `url(#${uid})`}, [
        R(0, 0, 64, 64, 0, '#F2E2CC'), C(46, 19, 9, '#FFF7EA'),
        P('M0 44 Q 20 30, 40 40 T 64 36 L64 64 L0 64 Z', '#5D7D69'),
        P('M15 26 Q 32 21, 49 26 L47 30 Q 32 26, 17 30 Z', '#B84A39'),
        R(21, 28, 4.2, 24, 1.5, '#A53F2F'), R(38.8, 28, 4.2, 24, 1.5, '#A53F2F'),
        R(18, 34, 28, 3.2, 1.2, '#B84A39')
      ])
    ]);
  }
  if (/论文|科研|学术|文献|课题|实验|研究|arxiv|paper|papers|research|scholar|science|study|preprint|academic|literature|benchmark|radar/i.test(text)) {
    return wrapSvg(64, [
      R(0, 0, 64, 64, 15, '#E8F0EB'),
      R(15, 13, 34, 38, 7, '#FFFFFF', {stroke:'#2D5A43', 'stroke-width':2}),
      S('M23 24 H41 M23 31 H39 M23 38 H33', '#2D5A43', 2.4),
      C(44, 44, 9, '#2D5A43'), S('M40.5 44l2.4 2.4 4.8-5', '#FFFFFF', 2.2)
    ]);
  }

  const themes = {
    festival: {
      bg: '#2C363F',
      draw: () => [el('g', {transform:'rotate(-10 30 30)'}, [
        P('M15 19 H45 A3 3 0 0 1 48 22 V26.5 A3.5 3.5 0 0 0 48 33.5 V38 A3 3 0 0 1 45 41 H15 A3 3 0 0 1 12 38 V33.5 A3.5 3.5 0 0 0 12 26.5 V22 A3 3 0 0 1 15 19 Z', '#D46B52'),
        S('M35.5 22 V24 M35.5 27 V29 M35.5 32 V34 M35.5 37 V38.5', '#2C363F', 1.6, {'stroke-opacity':.45}),
        S('M22.5 34 V25.5 L30.5 23.8 V32', '#FFF7EA', 2.2),
        C(20.5, 34.5, 2.4, '#FFF7EA'), C(28.5, 32.5, 2.4, '#FFF7EA'),
        S('M39.5 26.5 H43.5 M39.5 30.5 H43 M39.5 34.5 H43.5', '#F8D49A', 1.9)
      ])]
    },
    luggage: {
      bg: '#E5EEF0',
      draw: () => [
        S('M21 21 V14.5 Q21 13 22.5 13 H30.5 Q32 13 32 14.5 V21', '#3E5D6D', 2.3),
        R(12, 20.5, 29, 25.5, 5.5, '#3E5D6D'),
        R(17.5, 20.5, 3.2, 25.5, 0, '#DFB45F'), R(32.3, 20.5, 3.2, 25.5, 0, '#DFB45F'),
        R(16, 46, 3.6, 2.6, 1.2, '#2B424E'), R(33.4, 46, 3.6, 2.6, 1.2, '#2B424E'),
        C(41.5, 40.5, 8.2, '#FFFFFF', {stroke:'#3E5D6D', 'stroke-width':1.8}),
        S('M36.8 40.5 A4.7 4.7 0 0 1 46.2 40.5', '#CBD7DC', 1.5),
        S('M41.5 41.5 L44.8 37.5', '#C46850', 2), C(41.5, 41.5, 1.5, '#3E5D6D')
      ]
    },
    badminton: {
      bg: '#E2EFEA',
      draw: () => [el('g', {transform:'rotate(38 30 30)'}, [
        P('M19 15 Q24.5 12.6 30 14.6 Q35.5 12.6 41 15 L34.8 34.2 H25.2 Z', '#FFFFFF', {stroke:'#2D5A43', 'stroke-width':1.6, 'stroke-linejoin':'round'}),
        S('M25 15.5 L27.8 33.8 M30 15 V33.8 M35 15.5 L32.2 33.8 M22 23.5 H38', '#B4CBBF', 1.3),
        R(24.8, 33.4, 10.4, 4, 1.5, '#2D5A43'),
        P('M25.4 37.2 H34.6 V40.2 A4.6 4.6 0 0 1 25.4 40.2 Z', '#C47843')
      ])]
    },
    knit: {
      bg: '#F4E8EC',
      draw: () => [
        S('M14 45 L44 15', '#7C543A', 2.6), S('M44 44 L16 16', '#9B6C4C', 2.6),
        C(45, 14, 3, '#DFB45F'), C(15, 15, 3, '#DFB45F'),
        S('M38 43 Q45 46 48 42', '#C06256', 2), C(30, 32, 13.5, '#C06256'),
        S('M20 24 Q30 22 41 31 M18 30 Q29 28 40 38', '#F7ECE6', 1.6, {'stroke-opacity':.78}),
        S('M22 41 Q29 36 33 21 M28 44 Q35 39 39 25', '#F7ECE6', 1.6, {'stroke-opacity':.62})
      ]
    },
    plant: {
      bg: '#EAF1E1',
      draw: () => [
        S('M26.5 31 V19', '#2D5A43', 2.2),
        P('M26.5 28 C18 28 14 22 16 16 C22 16.5 26.5 21 26.5 28 Z', '#5C8A6A'),
        P('M26.5 26 C35 26 38.5 20.5 37 15 C31 15.5 26.5 19.5 26.5 26 Z', '#2D5A43'),
        P('M26.5 21 C23.8 17 24.2 13 26.5 11 C28.8 13 29.2 17 26.5 21 Z', '#78A885'),
        P('M16.5 34.5 H36.5 L33.8 47 A2 2 0 0 1 31.8 48.5 H21.2 A2 2 0 0 1 19.2 47 Z', '#C47843'),
        R(14.5, 30.8, 24, 4.4, 2, '#B06233'),
        P('M43.5 12.5 C43.5 12.5 47.8 17.8 47.8 20.6 A4.3 4.3 0 0 1 39.2 20.6 C39.2 17.8 43.5 12.5 43.5 12.5 Z', '#588CA5'),
        C(42.1, 20.1, 1.1, '#FFFFFF')
      ]
    },
    quote: {
      bg: '#E8EDF4',
      draw: () => [
        R(12, 14, 36, 32, 7, '#FFFFFF', {stroke:'#46617A', 'stroke-width':1.5}),
        C(20, 23, 2.4, '#C47843'), S('M18 22.5 Q18.2 19 21.2 18.5', '#C47843', 2),
        C(26.6, 23, 2.4, '#C47843'), S('M24.6 22.5 Q24.8 19 27.8 18.5', '#C47843', 2),
        S('M33.5 22.5 H42', '#B8C6D4', 2), R(17.5, 29.5, 2.6, 10.5, 1.3, '#C47843'),
        S('M23.5 32 H42 M23.5 37.8 H36', '#46617A', 2.3)
      ]
    },
    coffee: {
      bg: '#F3EAE0',
      draw: () => [
        S('M26.5 15.5 C26.5 13.5 28.2 13.2 28.2 11.4 M32.5 15.5 C32.5 13.5 34.2 13.2 34.2 11.4', '#C47843', 1.8),
        S('M38.5 32.5 H42.5 A4.5 4.5 0 0 1 42.5 41.5 H40', '#7A4E34', 2.2),
        P('M22.5 29 H35.5 L41 44.5 A3.5 3.5 0 0 1 37.7 48.5 H20.3 A3.5 3.5 0 0 1 17 44.5 Z', '#FFFFFF', {stroke:'#7A4E34', 'stroke-width':1.8, 'stroke-linejoin':'round'}),
        P('M19.2 38.5 Q29 37 38.8 38.5 L40.2 44.5 A2.8 2.8 0 0 1 37.6 47.6 H20.4 A2.8 2.8 0 0 1 17.8 44.5 Z', '#6B3E26'),
        P('M17 18.5 H41 L33.5 29 H24.5 Z', '#FAF5EE', {stroke:'#7A4E34', 'stroke-width':1.8, 'stroke-linejoin':'round'}),
        R(20, 28, 18, 2.8, 1.4, '#7A4E34'), S('M23.5 22 L26.5 26 M29 22 V26 M34.5 22 L31.5 26', '#D5BFA9', 1.4)
      ]
    },
    board: {
      bg: '#ECEFE9',
      draw: () => [
        R(11, 14, 38, 30, 5.5, '#FFFFFF', {stroke:'#566A63', 'stroke-width':1.8}),
        R(22, 44, 16, 2.8, 1.4, '#566A63'),
        R(15, 18.5, 11.5, 11.5, 1.8, '#F0CC64', {transform:'rotate(-5 20.7 24.2)'}),
        R(31.5, 18, 11.5, 11.5, 1.8, '#87B599', {transform:'rotate(4 37.2 23.7)'}),
        R(21.5, 29.5, 12, 11, 1.8, '#D98066', {transform:'rotate(3 27.5 35)'}),
        S('M17.5 23.5 H23.5 M34.5 23 H40 M24.5 34.5 H30.5', '#FFFFFF', 1.6, {'stroke-opacity':.85})
      ]
    },
    tea: {
      bg: '#E5EFE3',
      draw: () => [
        S('M27 17 C27 15 28.8 14.8 28.8 13 M33 17 C33 15 34.8 14.8 34.8 13', '#7BA186', 1.8),
        S('M19 34 C14.5 33 13.5 28.5 12 25.5', '#34614B', 3.4), S('M40 27.5 C46.5 27.5 47.5 36.5 40 37.5', '#34614B', 2.8),
        P('M21 25 H39 C42.5 29 42.5 40 37.5 44.5 A3 3 0 0 1 35.4 45.5 H24.6 A3 3 0 0 1 22.5 44.5 C17.5 40 17.5 29 21 25 Z', '#34614B'),
        P('M22.5 25 A7.5 4.2 0 0 1 37.5 25 Z', '#4A7B63'), C(30, 20.5, 2.3, '#DFB45F'),
        P('M30 39 C26.5 36.5 26.5 32.5 30 30.5 C33.5 32.5 33.5 36.5 30 39 Z', '#9BC4AA')
      ]
    },
    split: {
      bg: '#F6EEDC',
      draw: () => [
        P('M16 12 H36 A2.5 2.5 0 0 1 38.5 14.5 V45.5 L35.5 43 L32.5 45.5 L29.5 43 L26.5 45.5 L23.5 43 L20.5 45.5 L17.5 43 L14.5 45.5 V14.5 A2.5 2.5 0 0 1 16 12 Z', '#FFFFFF', {stroke:'#8C7A5B', 'stroke-width':1.5, 'stroke-linejoin':'round'}),
        S('M19 19 H33 M19 24 H29', '#B9AC95', 2), S('M18.5 30 H23 M26.5 30 H31 M34 30 H35', '#C47843', 2),
        S('M19 36 H27', '#2D5A43', 2.2), C(38, 36.5, 7, '#2D5A43'),
        C(42, 41.5, 7, '#DFB45F', {stroke:'#F6EEDC', 'stroke-width':1.5}),
        C(42, 41.5, 3.6, 'none', {stroke:'#A87424', 'stroke-width':1.2})
      ]
    },
    finance: {
      bg: '#EAEFE8',
      draw: () => [
        R(14, 21, 34, 25, 6, '#2D5A43'), R(14, 25, 34, 5, 0, '#234735'),
        C(40, 17, 6.5, '#DFB45F'), C(40, 17, 3.6, 'none', {stroke:'#B07E2A', 'stroke-width':1.3}),
        R(35, 32, 14, 8, 4, '#F9F7F1'), C(40, 36, 2, '#C47843')
      ]
    },
    reading: {
      bg: '#F4EAE2',
      draw: () => [
        P('M14 18c6 0 11.5.9 16 3.6v23c-4.5-2.4-10-3.1-16-3.1a2 2 0 0 1-2-2V20a2 2 0 0 1 2-2z', '#FFFFFF', {stroke:'#B66A4A', 'stroke-width':1.6}),
        P('M46 18c-6 0-11.5.9-16 3.6v23c4.5-2.4 10-3.1 16-3.1a2 2 0 0 0 2-2V20a2 2 0 0 0-2-2z', '#FBF6F0', {stroke:'#B66A4A', 'stroke-width':1.6}),
        S('M17.5 26h7.5M17.5 31h7.5M17.5 36h5.5', '#C7A693', 1.8), P('M35.5 19h5v14.5l-2.5-2.2-2.5 2.2z', '#C47843')
      ]
    },
    plan: {
      bg: '#E8EEF2',
      draw: () => [
        R(13, 16, 34, 31, 7, '#FFFFFF', {stroke:'#46617A', 'stroke-width':1.6}),
        P('M13 22a6 6 0 0 1 6-6h22a6 6 0 0 1 6 6v3.5H13z', '#C46850'), S('M22 12v6M38 12v6', '#46617A', 2.4),
        R(19, 30, 5, 4.5, 1.4, '#D4DFEA'), R(27.5, 30, 5, 4.5, 1.4, '#D4DFEA'),
        R(36, 30, 5, 4.5, 1.4, '#D4DFEA'), R(19, 37.5, 5, 4.5, 1.4, '#D4DFEA'),
        R(27.5, 36.8, 13.5, 6, 3, '#2D5A43'), S('M31.8 39.8l1.6 1.6 3.2-3.2', '#FFFFFF', 1.7)
      ]
    },
    habit: {
      bg: '#2E5845',
      draw: () => [
        C(30, 30, 18, 'none', {stroke:'#FFFFFF', 'stroke-opacity':.18, 'stroke-width':2.6}),
        S('M30 12a18 18 0 1 1-14.6 28.4', '#CBE5D5', 2.6), S('M30 42V27', '#F9F7F1', 2.5),
        P('M30 33.5c-7 0-10.2-4.4-9.5-10 5.6-.4 9.5 3 9.5 10z', '#9AC6AC'),
        P('M30 29.5c7.4 0 10.8-4.8 10-10.6-6-.4-10 3.3-10 10.6z', '#F9F7F1')
      ]
    },
    recipe: {
      bg: '#F6ECE1',
      draw: () => [
        S('M23.5 19c0-2 1.6-2.4 1.6-4.2M30 17.5c0-2 1.6-2.4 1.6-4.2M36.5 19c0-2 1.6-2.4 1.6-4.2', '#C47843', 2),
        S('M12 29.5h4M44 29.5h4', '#8E4B2F', 3),
        P('M15.5 28h29v8a10.5 10.5 0 0 1-10.5 10.5h-8A10.5 10.5 0 0 1 15.5 36z', '#C47843'),
        R(14, 23.5, 32, 4.5, 2.25, '#8E4B2F'), R(26.5, 20.4, 7, 3.1, 1.55, '#8E4B2F'),
        S('M21 35h18', '#F9F0E3', 2.4, {'stroke-opacity':.75})
      ]
    },
    notes: {
      bg: '#F5EFE1',
      draw: () => [
        P('M16 13h19l9.5 9.5V44a3.5 3.5 0 0 1-3.5 3.5H16a3.5 3.5 0 0 1-3.5-3.5V16.5A3.5 3.5 0 0 1 16 13z', '#FFFFFF', {stroke:'#C5A872', 'stroke-width':1.5}),
        P('M35 13v6.5a3 3 0 0 0 3 3h6.5z', '#EADAB6'), S('M18.5 25h12.5M18.5 31h16M18.5 37h10', '#C9B48B', 2.1),
        el('g', {transform:'rotate(-38 39 39)'}, [
          R(31.5, 36.4, 14.5, 5.2, 1.6, '#2D5A43'), R(43, 36.4, 3.2, 5.2, 1.2, '#C47843'),
          P('M31.5 36.4l-4 2.6 4 2.6z', '#E9CFA0')
        ])
      ]
    },
    photo: {
      bg: '#F2E7E5',
      draw: () => [
        R(13.5, 16, 28, 29.5, 4.5, '#E8D5D0', {transform:'rotate(-7 27.5 31)'}),
        R(16.5, 14.5, 29, 31, 5, '#FFFFFF', {stroke:'#B68D84', 'stroke-width':1.3}),
        R(19.5, 17.5, 23, 19, 2.5, '#F3E6DA'), C(25.2, 22.8, 2.7, '#D99A5B'),
        P('M19.5 36.5l6.5-7.6 4.6 4.8 3.6-3.6 8.3 6.4z', '#6A8B76'), P('M27.5 36.5l5.5-6 9.5 6z', '#3D624E')
      ]
    },
    dev: {
      bg: '#2A3336',
      draw: () => [
        R(11.5, 15.5, 37, 29, 6, '#1D2426', {stroke:'#6B7F82', 'stroke-opacity':.36, 'stroke-width':1.2}),
        C(17, 20.5, 1.5, '#D6725E'), C(22, 20.5, 1.5, '#DFB45F'), C(27, 20.5, 1.5, '#73A987'),
        S('M18.5 28.5l4.4 3.8-4.4 3.8', '#8AC4A3', 2.4), R(26.5, 34.2, 9, 2.4, 1.2, '#D8E0DD')
      ]
    }
  };

  let theme;
  if (isFestival) theme = themes.festival;
  else if (isLuggage) theme = themes.luggage;
  else if (/羽毛球|羽球|网球|乒乓|球拍|记分|计分|比分|得分|球局|badminton|shuttlecock|racket|scoreboard|score|tennis/i.test(text)) theme = themes.badminton;
  else if (/毛衣|编织|毛线|钩针|棒针|行数|针数|手作|刺绣|裁缝|knit|yarn|crochet|stitch|wool|sweater/i.test(text)) theme = themes.knit;
  else if (/花草|浇水|绿植|盆栽|植物|园艺|养花|多肉|花园|种花|plant|garden|water|flower|botanical|succulent|flora/i.test(text)) theme = themes.plant;
  else if (/摘句|摘抄|金句|语录|单词|词汇|英语|英文|外语|句本|词典|quote|excerpt|vocab|english|phrase|glossary|flashcard/i.test(text)) theme = themes.quote;
  else if (/泡茶|茶具|茶室|茶记|茶叶|抹茶|乌龙|普洱|绿茶|红茶|\btea\b|steeper|matcha|oolong|teapot|infuser/i.test(text)) theme = themes.tea;
  else if (/手冲|咖啡|拿铁|美式|浓缩|豆单|烘豆|coffee|espresso|latte|pour.?over|barista|cafe/i.test(text)) theme = themes.coffee;
  else if (/便利贴|白板|看板|便签|贴纸|墙贴|思维导图|sticky|post-it|whiteboard|kanban|pinboard|corkboard/i.test(text)) theme = themes.board;
  else if (/分账|聚餐|均摊|拼单|AA制|\baa\b|小票|收据|split|receipt|bill.?split|tip/i.test(text)) theme = themes.split;
  else if (/记账|开支|支出|消费|预算|账单|财务|钱包|工资|报销|汇率|expense|budget|finance|money|wallet|bill|cost/i.test(text)) theme = themes.finance;
  else if (/阅读|读书|书单|书目|书籍|书架|小说|read|book|library|novel|shelf/i.test(text)) theme = themes.reading;
  else if (/计划|日程|日历|周计划|待办|任务|清单|排期|提醒|番茄|plan|calendar|schedule|todo|task|week|agenda|checklist/i.test(text)) theme = themes.plan;
  else if (/习惯|打卡|坚持|每日|运动|健身|跑步|冥想|喝水|睡眠|健康|habit|streak|daily|fitness|health|run|sleep/i.test(text)) theme = themes.habit;
  else if (/菜谱|食谱|美食|做饭|烹饪|今晚吃|晚餐|午餐|早餐|菜单|点餐|甜点|吃|餐|recipe|dinner|food|cook|meal|kitchen|dish|menu/i.test(text)) theme = themes.recipe;
  else if (/笔记|日记|随笔|灵感|备忘|写作|文档|草稿|摘要|知识|note|memo|journal|diary|write|draft|doc|wiki/i.test(text)) theme = themes.notes;
  else if (/照片|相册|摄影|图片|画廊|回忆|我们|胶片|photo|album|gallery|camera|memory/i.test(text)) theme = themes.photo;
  else if (/代码|编程|开发|调试|接口|终端|脚本|code|dev|api|script|cli/i.test(text)) theme = themes.dev;
  if (theme) return wrapSvg(60, [R(0, 0, 60, 60, 15, theme.bg), ...theme.draw()]);

  const clean = text.trim().replace(/^[\s《「【(\["'\u00b7•\-_]+/, '');
  const cjk = clean.match(/^[\u4e00-\u9fff]/);
  const words = !cjk && clean.match(/[A-Z]?[a-z0-9]+|[A-Z]+(?=[A-Z][a-z]|\b)/g);
  const any = !cjk && (!words || !words.length) && clean.match(/[\u4e00-\u9fffA-Za-z0-9]/);
  const mark = cjk ? cjk[0] : words && words.length >= 2 ? (words[0][0] + words[1][0]).toUpperCase() : words && words[0] ? words[0].slice(0, 2).toUpperCase() : any ? any[0].toUpperCase() : 'U';
  const palettes = [['#E6EFE9', '#2D5A43', '#C47843'], ['#F4ECE0', '#6E4731', '#2D5A43'], ['#E7EEF3', '#365066', '#C46850'], ['#F3E8E6', '#7A3E36', '#DFB45F']];
  const [bg, ink, dot] = palettes[mark.charCodeAt(0) % palettes.length];
  const label = el('text', {
    x: 30, y: 31, fill: ink, 'text-anchor': 'middle', 'dominant-baseline': 'central',
    'font-size': mark.length > 1 ? 20 : 25, 'font-weight': 700, 'letter-spacing': mark.length > 1 ? -0.4 : 0,
    'font-family': 'ui-sans-serif,-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif'
  });
  label.textContent = mark;
  return wrapSvg(60, [
    R(0, 0, 60, 60, 15, bg),
    R(10, 10, 40, 40, 10, '#FFFFFF', {'fill-opacity':.76, stroke:ink, 'stroke-opacity':.16, 'stroke-width':1.3}),
    C(43.5, 16.5, 2.2, dot),
    label
  ]);
}
function menu(open) {
  open = !!open && !wideDesk.matches;
  $('#menu-panel').hidden = !wideDesk.matches && !open;
  document.body.classList.toggle('menu-open',open);
  $('#menu').setAttribute('aria-expanded',String(open));
}
// Names belong to the signed-in workspace, never to browser storage or a past turn.
// Reads may finish out of order. A successful rename supersedes all pending reads.
let assistantName='Ulemi', profileRead=0, renameRequest=0, appliedRename=0;

function composerHint() {
  const hint = current ? t(revision ? 'change' : 'ask') : tr('给 '+assistantName+' 发消息','Message '+assistantName);
  const queued=current?.outbox.items.length;
  goal.placeholder = queued ? tr('还有 '+queued+' 条待发送',queued+' queued') : hint;
  goal.setAttribute('aria-label',hint);
}
function greeting() {
  return tr('你好，我是 '+assistantName,'Hi, I’m '+assistantName);
}
function renderAssistant() {
  document.title = current?.spec.title || assistantName;
  for (const el of document.querySelectorAll('.brand-label,.brand-name')) {
    el.textContent = assistantName;
    const link = el.closest('a');
    link.setAttribute('aria-label',assistantName);
    link.title = assistantName;
  }
  for (const el of document.querySelectorAll('.welcome-title,.phone-welcome h2')) el.textContent = greeting();
  for (const img of document.querySelectorAll('.welcome-bear-halo img,.phone-welcome img')) img.alt = assistantName;
  composerHint();
}
function setAssistant(name) {
  if (typeof name !== 'string') return;
  const input = $('#assistant-name');
  const untouched = input && input.value === assistantName;
  assistantName = name.trim() || 'Ulemi';
  renderAssistant();
  if (untouched) input.value = assistantName;
  if (input && !input.disabled) input.dispatchEvent(new Event('input'));
}
function acceptRename(ticket,name) {
  if (ticket < appliedRename) return;
  appliedRename = ticket;
  ++profileRead;
  setAssistant(name);
}
async function refreshAssistant() {
  const read = ++profileRead;
  try {
    const profile = await api('/api/memory?profile=1');
    if (read === profileRead) setAssistant(profile.assistant_name);
  } catch (error) {
    if (read === profileRead && error.status === 401) acceptRename(++renameRequest,'');
  }
}

function language() {
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  renderAssistant();
  for (const node of document.querySelectorAll('[data-text]')) node.textContent = t(node.dataset.text);
  $('#language').textContent = t('language');
  for (const node of document.querySelectorAll('#menu-panel,.nav-group')) node.setAttribute('aria-label',tr('主导航','Main navigation'));
  for (const [id,key] of Object.entries({language:'language',menu:'menu',search:'search',cards:'apps',activity:'activity',manage:'manage',
    'close-app':'close','close-drawer':'close',expand:document.body.classList.contains('expanded')?'shrink':'expand'})) {
    $('#'+id).setAttribute('aria-label',t(key));
  }
  labelMic($('#dictate'),dictation?.mic===$('#dictate'));
  $('#examples').setAttribute('aria-label',t('more'));
  $('#desk-close').setAttribute('aria-label',t('closeDesk'));
  $('#logout').textContent = locale === 'zh' ? '退出登录' : 'Sign out';
  $('#search').placeholder = t('search');
  galleryLanguage();
  $('#archive-toggle').textContent = t(archived ? 'gallery' : 'library');
  $('#quick-apps').setAttribute('aria-label',t('navApps'));
  $('#create').setAttribute('aria-label',t('send'));
  $('#nav-phone').hidden = !nativePhone;
  controls();
  renderGallery();
}
const composerBusy = () => !current && (generating.has(undefined) || location.hash.startsWith('#app/'));
function controls() {
  const opened = !!current;
  deskModes(opened);
  document.body.classList.toggle('in-app',opened);
  $('#stage').hidden = $('#mode').hidden = !opened;
  $('#mode').textContent = t(revision ? 'revise' : 'agent');
  $('#mode').setAttribute('aria-pressed',String(revision));
  $('#mode').title = t(revision ? 'agent' : 'revise');
  composerHint();
  const busy = composerBusy();
  if(busy && dictation?.mic===$('#dictate'))cancelDictation();
  $('#dictate').disabled=busy;
  $('#create').disabled = busy || !!dictation || !goal.value.trim();
  $('#create').textContent = t(busy ? 'working' : 'send');
  $('#minimize').title=t('minimize');
  $('#minimize').setAttribute('aria-label',t('minimize'));
  for (const node of document.querySelectorAll('#goal, #examples, #mode, #gallery-create, .starter')) node.disabled = busy;
  $('#manage').disabled = busy || generating.has(current?.id);
}
const flag = (id, key, value) => api('/api/apps/' + id + '/layout/' + key,'PUT',value);
let gallerySequence = 0, building, galleryLoad;
async function refreshGallery() {
  const seq = ++gallerySequence;
  galleryLoad = api('/api/apps?archived=' + archived).finally(()=>{
    if (seq===gallerySequence) galleryLoad=null;
  });
  const data = await galleryLoad;
  if (seq !== gallerySequence) return;
  apps = data.apps;
  gallery.hasApps=data.has_apps;
  renderGallery();
}
function renderGallery() {
  renderNavigation();
  if (current) {
    $('#gallery-selection').hidden=$('#gallery-pages').hidden=true;
    return;
  }
  const query = $('#search').value.toLowerCase().trim();
  const empty = $('#desk').hidden;
  $('.hub-bar').hidden = board.hidden = false;
  document.body.classList.toggle('is-empty',empty);
  document.body.classList.toggle('has-apps',!!apps.length);
  $('#welcome').hidden = !empty;
  $('[data-text="apps"]').textContent = t(archived ? 'archiveTitle' : 'apps');
  const items = gallerySlice(query);
  board.replaceChildren();
  if (building && !archived) {
    const tile = button('','tile building',() => {});
    tile.disabled = true;
    tile.append(appIcon(building),element('span','tile-label',t('generating')));
    board.append(tile);
  }
  if (!items.length && !building) {
    const hidden=!archived && !query && gallery.hasApps;
    if (!hidden && !archived && !query) board.append(libraryStart());
    else board.append(element('div','empty',hidden?bilingual('应用都在「已归档」中。','All your apps are in the archive.'):t('none')));
  }
  for (const [index,app] of items.entries()) {
    const tile = button('','tile',() => selectOrOpen(app));
    tile.title = app.title;
    tile.dataset.id=app.id;
    markTile(tile,app.id);
    tile.setAttribute('aria-current',String(app.id === current?.id));
    tile.append(appIcon(app.title,app.icon),element('span','tile-label',app.title));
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
  views.get(id)?.tools?.close();
  views.get(id)?.view.remove();
  views.delete(id);
  records.delete(id);
  for (const key of uiState.keys()) if (key.startsWith(id+'/')) uiState.delete(key);
}
const readRecords = app => api('/api/apps/'+app.id+'/records?version='+app.version);
async function readApp(id,previous,reopening) {
  // A revision can land between the two requests. Retry a fresh open once.
  for (let attempt=0;;attempt++) {
    const app=await api('/api/apps/'+id);
    if (previous?.version===app.version) {
      await syncRecords(previous);
      return {app:previous};
    }
    // A minimized view may still have private input. Only follow our own completed revision.
    if (reopening && previous && (previous.builtVersion!==app.version || chatPending(previous) || unsaved(previous.id))) {
      previous.stale=previous.version;
      return {app:previous};
    }
    try { return {app,stored:await readRecords(app)}; }
    catch (error) { if (attempt || error.status!==409) throw error; }
  }
}
async function route(loaded) {
  cancelDictation();
  const seq = ++loadSequence;
  menu(false);
  $('#drawer').close();
  $('#reply').hidden = true;
  notice('');
  document.title=assistantName;
  if (location.pathname.startsWith('/mini/') && location.hash!=='#app/'+location.pathname.split('/')[2]) {
    history.replaceState(null,'','/'+location.hash);
  }
  const id = /^#app\/([\w.-]{1,96})$/.exec(location.hash)?.[1];
  const reopening=current?.id!==id;
  if (!current) {
    homeDraft=goal.value;
    if (id) returnView=deskView;
  }
  if (!id) deskView=location.hash==='#apps'?'apps':'chat';
  if (current) {
    delete current.lastControl;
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
  if (!id) {
    goal.value=homeDraft;
    goal.oninput();
    return refreshGallery();
  }
  const previous = views.get(id);
  let app,stored;
  try {
    ({app,stored}=loaded || await readApp(id,previous,reopening));
  } catch (error) {
    if (seq!==loadSequence) return;
    history.replaceState(null,'',deskView==='apps' ? '/#apps' : '/');
    goal.value=homeDraft;
    controls();
    goal.oninput();
    notice(error.status===404
      ? bilingual('此应用已移除。请从工作区重新选择。','This app was removed. Choose another in your workspace.')
      : error.message);
    return;
  }
  if (seq !== loadSequence) return;
  if (app===previous) {
    current = previous;
  } else {
    closeView(id);
    current = {...app,view:element('div','app-view'),draft:previous?.draft || '',context:{},
      revision:previous?.revision,outbox:previous?.outbox || {items:[]}};
    views.set(id,current);
    $('#canvas').append(current.view);
    records.set(id,new Map(Object.entries(stored)));
    renderStage();
  }
  current.view.hidden = false;
  document.title=app.spec.title;
  $('#stage-title').textContent = current.spec.title;
  $('#stage-icon').replaceChildren(appIcon(current.spec.title,current.spec.icon));
  revision = !!current.revision;
  goal.value = current.draft;
  controls();
  goal.oninput();
  showProgress();
  renderGallery();
  rememberApp(id);
  if (hasConflicts(id)) conflictsDrawer();
  else if (current.outbox.items.length) void sendNext();
  else if (pinHelpFor===id) {pinHelpFor=null; await manage(true);}
  else offerUpdate(current);
}
function frameFor(app,preview=false) {
  const frame = element('iframe');
  frame.title = app.spec.title;
  if (!preview) frame.onload=safe(async()=>{
    if (!await syncRecords(app) || views.get(app.id)!==app) return;
    const data={};
    for (const [key,item] of records.get(app.id)) if (key.startsWith('html.') && item?.key!=null) data[item.key]=item.value;
    frame.contentWindow?.postMessage({bridge:'ulemi',action:'snapshot',data},'*');
  });
  frame.setAttribute('sandbox','allow-scripts');
  frame.src = '/runtime/' + app.id + (preview ? '?preview=' : '?v=') + app.version;
  if (/^<html [^>\n]*\bdata-tool=/.test(app.spec.html)) frame.src += '&lang=' + locale;
  return frame;
}
function renderStage() {
  current.view.replaceChildren(current.spec.mode === 'html' ? frameFor(current) : renderNode(current.spec.root,current.id,0));
  if (current.spec.mode==='a2ui') decoratePlanner(current);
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
function generationError(job) {
  const message = job.error==='Model request timed out' ? tr('生成超时，请重试。','Generation timed out. Please retry.')
    : job.error==='Model request failed' ? tr('暂时无法连接模型服务。','The model service is unavailable.') : job.error || t('proseError');
  return Object.assign(new Error(message),{finished:true});
}
async function listen(id,progress=notice) {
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
      if (['failed','interrupted'].includes(job.status)) throw generationError(job);
      if (['repairing','validating'].includes(job.status)) progress(t(job.status));
      await new Promise(resolve => setTimeout(resolve,900));
    }
  }
  return new Promise((resolve,reject) => {
    const sse = new EventSource('/api/jobs/' + id + '/events');
    sse.onmessage = event => {
      const job = JSON.parse(event.data);
      if (['repairing','validating'].includes(job.status)) progress(t(job.status));
      if (job.status === 'done') { sse.close(); resolve(job); }
      if (['failed','interrupted'].includes(job.status)) {
        sse.close();
        reject(generationError(job));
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
  finally { generating.delete(id); controls(); void sendNext(); }
}
function updateNotice(unchanged) {
  notice(unchanged ? tr('检查通过，应用没有改动。','Checks passed. No changes made.')
    : tr('已更新，可以再试了。','Updated. Try it now.'),true,true);
}
function generate(data, edit) {
  const from = location.hash;
  return run(edit?.id,async () => {
    notice(data.interaction?tr('正在补全这个功能…','Building this feature…'):t('generating'));
    const path = edit ? '/api/apps/' + edit.id + '/revise' : data.demo ? '/api/library/'+encodeURIComponent(data.demo)+'/open' : '/api/apps';
    const job = await api(path,'POST',{...data,locale,request_id:requestId(),expected_version:edit?.version});
    if (!edit) {
      building = data.prompt || t(data.demo);
      renderGallery();
    }
    let result;
    try { result=await listen(job.job_id); }
    finally { if (!edit) building = undefined; renderGallery(); }
    if (result.unchanged) {
      if (edit===current) updateNotice(true);
      return;
    }
    if (edit) edit.builtVersion=result.version;
    notice('');
    if (!edit) { resetGallery(); archived = false; $('#search').value = ''; language(); }
    gallery.channel?.postMessage({action:'refresh',items:[]});
    await refreshGallery();
    if (from !== location.hash) return;
    const ready=()=>notice(tr('已补好，再点一次即可使用。','Ready. Tap the control again to use it.'),true,true);
    if (data.interaction && edit===current && result.validation?.control===data.interaction) {
      const next=await api('/api/apps/'+edit.id);
      if (edit!==current || from!==location.hash) return;
      const handler=localHandler(edit,next,data.interaction);
      if (handler) {
        Object.assign(edit,next);
        const activate=!result.validation.external && !result.validation.targetWrites &&
          !/\b(?:ulemi|localStorage|sessionStorage)\b/.test(handler);
        if (!activate) ready();
        return {handler,activate};
      }
    }
    if (edit) {
      await route();
      if (data.interaction && current?.id===edit.id) ready();
    }
    else location.hash = 'app/' + job.app_id;
  });
}
// Remember receipt IDs, never the private content of a phone result.
const turns = $('#desk-turns');
function saveDesk() {
  const ids = [...turns.children].filter(turn => !turn.dataset.local).map(turn => turn.dataset.id).slice(-24);
  if (phoneSpace) sessionStorage.setItem('ulemi.desk.'+phoneSpace,JSON.stringify(ids));
  $('#desk').hidden = !turns.childElementCount;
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
  if (row.connection) renderConnectionCard(turn,row);
  else if (!row.memory_action && (row.tools?.length || row.trace_id)) showResult(turn,row,true);
}
function addTurn(id,prompt,owner) {
  const turn = element('article','desk-turn');
  turn.dataset.id = id;
  turn.append(element('p','desk-question',prompt),element('div','desk-pending',t('thinking')));
  if (owner) {
    owner.chat=turn;
    showProgress();
    return turn;
  }
  turns.append(turn);
  saveDesk();
  turns.scrollTop = turns.scrollHeight;
  return turn;
}
function confirmTool(node,row) {
  if (row.expires_at && Date.now()>=row.expires_at) return null;
  node.className = 'tool-confirm';
  const fields = element('dl','tool-confirm-args');
  function field(label,value) {
    const content = element('dd','',value);
    content.dir = 'auto';
    fields.append(element('dt','',label),content);
  }
  field(t('connectionAccount'),row.account);
  if (row.scope) field(t('permissionScope'),row.scope);
  for (const [key,value] of Object.entries(row.args)) {
    const id = key === 'to' && row.name === 'calendar_create_event' ? 'end' : key;
    field(row.server_id ? key : t('field_' + id),typeof value === 'object' ? JSON.stringify(value,null,2) : value);
  }
  const actions = element('div','tool-confirm-actions actions');
  node.replaceChildren(element('strong','',row.server_id ? row.title : t(row.name)),fields,actions);
  return new Promise(resolve => {
    const expiry = row.expires_at && setTimeout(()=>resolve(null),row.expires_at-Date.now());
    function decide(confirmed,always=false) {
      clearTimeout(expiry);
      for (const child of actions.children) child.disabled=true;
      resolve(always ? {confirmed,always} : {confirmed});
    }
    const approve = button(t('connectionConfirm'),'primary',() => decide(true));
    const decline = button(t('connectionCancel'),'quiet',() => decide(false));
    if (row.can_remember){
      approve.textContent=t('once');
      approve.className='quiet';
      actions.append(button(t('always'),'primary',()=>decide(true,true)));
    }
    actions.append(approve,decline);
  });
}
// Retry a dropped transport only for a read or a submission with a stable
// request id. A new user turn must not inherit the previous turn's body.
const interrupted = e => !e.status || [502,503,504].includes(e.status);
async function deskFetch(send,active) {
  for (let attempt=0;;attempt++) {
    try {return await send();}
    catch(error) {
      if (attempt>=2 || !interrupted(error)) throw error;
      await new Promise(resolve=>setTimeout(resolve,attempt ? 1200 : 350));
      if (!active()) throw error;
    }
  }
}
async function askDesk(prompt,restore,owner,retry) {
  if (owner && owner!==current) return;
  const ticket = restore && !retry ? 0 : ++renameRequest;
  const parent = turns.querySelectorAll('[data-answered]');
  const id = restore || requestId();
  const turn = addTurn(id,prompt,owner);
  const pending = turn.lastChild;
  const active = () => !owner && !restore && turn.isConnected && turns.lastChild === turn && !location.hash && !goal.value;
  const drop = () => {
    if (!owner) {turn.remove();saveDesk();}
    else if (owner.chat===turn) {
      owner.chat=null;
      if (owner===current) showProgress();
    }
  };
  const attached = () => owner ? views.get(owner.id)===owner && owner.chat===turn : turn.isConnected;
  const visible = () => attached() && (!owner || current===owner);
  const poll = () => deskFetch(()=>api('/api/desk/' + encodeURIComponent(id)),visible);
  let body=retry;
  try {
    const device_status=restore ? undefined : await deskDeviceStatus();
    if (owner && !attached()) return drop();
    if (!restore) body={
      ...(owner ? {focus:{id:owner.id,version:owner.version},recent_control:recentControl(owner),selection:contextFor(owner),parent_id:owner.chatParent}
        : {...consumeDeskModes(),parent_id:parent[parent.length-1]?.dataset.id}),
      prompt,request_id:id,locale,local_time:new Date().toString(),device_status
    };
    let row = body ? await deskFetch(()=>api('/api/desk','POST',body),visible) : await poll();
    body=null;
    turn.firstChild.textContent = row.prompt;
    async function settled(receipt) {
      while (receipt.status === 'running' && attached()) {
        if (receipt.children) liveChildren(pending,receipt.children);
        await new Promise(resolve => setTimeout(resolve,650));
        receipt = await poll();
      }
      return receipt;
    }
    row = await settled(row);
    if (!attached()) return;
    if (row.intent === 'confirm_tool' && row.status === 'done') {
      const choice = confirmTool(pending,row);
      if (choice) void taskSnapshot();
      if (turn === turns.lastChild) turns.scrollTop = Math.max(0,turn.offsetTop - turns.offsetTop - 16);
      const confirmed = await choice;
      // Mobile browsers can suspend timers while the confirmation is open.
      if (!confirmed || (row.expires_at && Date.now()>=row.expires_at)) {
        pending.className='desk-error finished';
        pending.textContent=t('expired');
        void taskSnapshot();
        return;
      }
      if (!visible()) return;
      pending.className = 'desk-pending';
      pending.textContent = t('working');
      row = await settled(await api('/api/desk/' + encodeURIComponent(id) + '/confirm','POST',confirmed));
      void taskSnapshot();
    }
    if (!attached()) return;
    if (row.status !== 'done') {
      if (row.trace_id) turn.append(runDetail(row));
      pending.className='desk-error finished';
      pending.textContent=row.error || t('failed');
      return;
    }
    if (ticket && ticket >= appliedRename) {
      if (typeof row.assistant_name === 'string') acceptRename(ticket,row.assistant_name);
      else {
        appliedRename = ticket;
        void refreshAssistant();
      }
    }
    if (row.intent === 'answered') {
      if (owner) owner.chatParent=id;
      turn.dataset.answered = '';
      pending.remove();
      showAnswer(turn,row);
      if (owner) revealReply(turn);
      if (row.remembered && !row.automatic) turn.append(element('small','',t('remembered')));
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
      pending.textContent = row.repair ? t('repairing') : t('generating');
      const job=await listen(row.job_id, label=>{pending.textContent=label;});
      if (job.unchanged) {
        if (owner===current && owner) { drop();updateNotice(true); }
        else {
          pending.className='desk-answer';
          pending.textContent=tr('检查通过，应用没有改动。','Checks passed. No changes made.');
        }
        return;
      }
      if (owner && row.app_id===owner.id) owner.builtVersion=job.version;
      if (active()) { resetGallery(); archived = false; $('#search').value = ''; language(); notice(''); }
      gallery.channel?.postMessage({action:'refresh',items:[]});
      await refreshGallery();
    }
    if (!row.app_id) return drop();
    if (owner && row.app_id===owner.id) {
      if (row.run_id) {
        await onRun(await api('/api/apps/'+owner.id+'/runs/'+row.run_id));
        return drop();
      }
      if (row.job_id && owner===current) {
        drop();
        await route();
        if (current?.id===owner.id) updateNotice(false);
        return;
      }
    }
    const jump=active();
    pending.replaceWith(appResult(row));
    if (jump) openPinnedApp(row.app_id);
  } catch (error) {
    if (restore && error.status === 404) return drop();
    pending.className = 'desk-error';
    pending.textContent = error.message;
    if (error.finished) {
      if (owner) {
        pending.classList.add('finished');
        pending.textContent=tr('没能通过检查，已保留原版。可以再描述一下问题。','The change failed validation. Your app is unchanged. You can describe the problem again.');
      }
      pending.append(button(tr('重新生成','Generate again'),'quiet',()=>{
        if (!visible()) return;
        const text=turn.firstChild.textContent;
        drop();
        void askDesk(text,undefined,owner).finally(sendNext);
      }));
    } else if (!error.status || error.status >= 500) {
      if (interrupted(error)) pending.textContent=tr('连接中断，消息还在这里。','Connection interrupted. Your message is still here.');
      pending.append(button(body ? tr('重试','Retry') : tr('查看进度','Check progress'),'quiet',() => {
        const text = turn.firstChild.textContent;
        drop();
        void askDesk(text,id,owner,body).finally(sendNext);
      }));
    } else pending.classList.add('finished');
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
function revealReply(turn) {
  const panel=$('#reply'), answer=turn.querySelector('.desk-answer');
  if (!answer || !panel.contains(answer) || panel.hidden) return;
  const bounds=panel.getBoundingClientRect(), top=answer.getBoundingClientRect().top;
  if (top+48>bounds.bottom) panel.scrollTop+=top-bounds.top-6;
}
function showProgress() {
  if (!current) return;
  const id = current.id, reply = $('#reply'), row = latest.get(id);
  const live = running(id);
  if (current.chat) {
    const app=current;
    reply.hidden=false;
    if (!reply.contains(app.chat)) {
      reply.replaceChildren(button('×','quiet close',()=>{
        const cancel=app.chat.querySelector('.tool-confirm button:last-child');
        if (cancel) return cancel.click();
        app.chat=null;
        reply.hidden=true;
        void sendNext();
      }),app.chat);
      reply.scrollTop=0;
      revealReply(app.chat);
    }
    return;
  }
  reply.replaceChildren();
  const rendered = row?.status==='done' && row.tools?.some(tool=>tool.changes?.length) &&
    ((row.action==='plan' && current.view.querySelector('.planner-travel')) ||
     (row.action==='watch' && current.view.querySelector('.planner-papers')) ||
     (current.spec.mode==='html' && current.spec.actions?.some(a=>a.id===row.action && a.steps.some(step=>step.op==='set_field'))));
  const preview = row?.status==='done' && row.action && (row.action===current.previewAction ||
    (current.previewAction===undefined && current.spec.actions?.some(a=>a.id===row.action && dailyPost(a))));
  reply.hidden = !live.length && (!row || rendered || preview || current.dismissed===row.id);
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
  if (!android && !iosPhone) {
    const stream = new EventSource('/api/runs/events');
    stream.onmessage = safe(e => apply(JSON.parse(e.data)));
    return;
  }
  // Native web views can lose a long-lived stream during network changes.
  // Poll while visible, and fetch one fresh snapshot when resuming.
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
  await flush(app.id);
  if (app!==current) {
    if (userChat) throw new Error(t('canceled'));
    return;
  }
  if (userChat) return askDesk(prompt,undefined,app);
  if (!chatPending(app)) app.chat=null;
  const input={prompt,action,context:contextFor(app,context),request_id:requestId(),expected_version:app.version};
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
const dailyPost = action => action?.steps.length===1 && action.steps[0].op==='daily_post';
const siteDay = publisher => new Date().toLocaleDateString('en-CA',{timeZone:publisher.time_zone});
function actionLabel(action){
  return dailyPost(action) ? tr('预览今日日记','Preview today’s diary') : action.label;
}
function describe(action) {
  if (dailyPost(action)) return tr('仅预览今日日记，不会发布。','Preview today’s diary only. This does not publish.');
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
// Approval belongs to one declared action and immutable version. Free-form
// frame prompts still require review each time.
function actionKey(app,action){return [app.id,app.version,action.id].join('/');}
function actionAllowed(app,action){
  return phoneSpace && storedValue('actions',{})[actionKey(app,action)]===true;
}
function allowAction(app,action,enabled){
  const rules=storedValue('actions',{});
  const key=actionKey(app,action);
  if(enabled)rules[key]=true;else delete rules[key];
  storeValue('actions',rules);
}
async function runAction(name,context,fromFrame=false) {
  const app=current,action=app?.spec.actions?.find(a=>a.id===name);
  if(!action)throw new Error(t('unknown'));
  if(fromFrame || action.steps.some(s=>['fetch_page','analyze','search_papers'].includes(s.op))){
    const active=!fromFrame || (navigator.userActivation?.isActive && Date.now()-(app.lastAction||0)>1000);
    if(!active || !actionAllowed(app,action)){
      const canceled=()=>new Error(t('canceled'));
      if(!phoneSpace){
        if(!confirm(actionLabel(action)+'\n\n'+describe(action)))throw canceled();
      }else{
        const modal=$('#drawer');
        if(modal.open)throw canceled();
        const body=titled('permissionScope');
        body.append(element('h3','',actionLabel(action)),element('p','',describe(action)),
          element('p','',tr('仅限当前版本的这项操作，可在应用管理中撤销。','Only this action in this version. Revoke it in Manage.')));
        const choice=await new Promise(resolve=>{
          let answer;
          const choose=value=>()=>{answer=value;modal.close();};
          const timer=setTimeout(choose(null),90000);
          modal.addEventListener('close',()=>{clearTimeout(timer);resolve(answer);},{once:true});
          const buttons=actionsLine();
          if(active)buttons.append(button(t('always'),'primary',choose('always')));
          buttons.append(button(t('once'),active?'quiet':'primary',choose('once')),
            button(t('connectionCancel'),'quiet',choose(null)));
          body.append(buttons);
        });
        if(!choice||current!==app||document.hidden)throw canceled();
        if(choice==='always')allowAction(app,action,true);
      }
    }
    app.lastAction=Date.now();
  }
  if (!dailyPost(action)) return ask(action.label,context,name);
  app.previewAction=fromFrame ? name : null;
  const day=app.publisher && siteDay(app.publisher);
  const text=await ask(actionLabel(action),{},name);
  if (text) app.diary={name,day,text};
  return text;
}
function recordHash(text, radix = 36) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(radix);
}
const conflicts = new Map();
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const hasConflicts = id => [...conflicts.values()].some(change=>change.app===id);
const unsaved = id => hasConflicts(id) || [...pending.values()].some(change=>change.app===id);
function applyRecord(app,key,value,previous) {
  const store=records.get(app.id);
  if (value===undefined) store.delete(key); else store.set(key,value);
  if (app.planner || app.spec.mode==='a2ui') queueMicrotask(()=>refreshPlanner(app));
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
function canLoadUpdate(app) {
  return app && app.stale===app.version && current===app && views.get(app.id)===app &&
    location.hash==='#app/'+app.id && !document.hidden && !document.querySelector('dialog[open]') &&
    !dictation && !app.confirmingPost && !appBusy(app) && !app.outbox.items.length && !running(app.id).length &&
    !unsaved(app.id);
}
async function loadUpdate(app) {
  if (!canLoadUpdate(app)) return;
  const seq=loadSequence, epoch=app.epoch;
  const loaded=await readApp(app.id);
  if (seq===loadSequence && epoch===app.epoch && canLoadUpdate(app)) await route(loaded);
}
function offerUpdate(app) {
  if (!canLoadUpdate(app)) return;
  // An iframe can hold unsaved input that the host cannot inspect.
  notice(tr('应用有更新，请先保存编辑。','Update available. Save edits first.'));
  $('#notice').append(button(tr('载入新版','Load update'),'quiet',safe(event=>{
    event.stopPropagation();
    return loadUpdate(app);
  })));
}
async function syncRecords(app) {
  const seq=app.read=(app.read||0)+1, epoch=app.epoch, version=app.version;
  const active=()=>views.get(app.id)===app && app.read===seq && app.version===version;
  let stored;
  try { stored=await readRecords(app); }
  catch (error) {
    if (!active()) return;
    if (error.status!==409) throw error;
    app.stale=version;
    offerUpdate(app);
    return;
  }
  if (!active()) return;
  if (epoch!==app.epoch) return syncRecords(app);
  mergeRecords(app,stored);
  return true;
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
            edit.remote=(await readRecords(server))[key];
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
  }).finally(()=>{pending.delete(path);offerUpdate(owner);});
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
      if (!mine && !change.stale) {
        try { change.remote=(await readRecords(app))[change.key]; }
        catch (error) { if (error.status!==409) throw error; change.stale=true; }
      }
      conflicts.delete(path);
      if (change.stale) app.stale=app.version;
      else if (mine) {
        records.get(app.id).set(change.key,change.remote);
        await save(app.id,change.key,change.value);
      } else applyRecord(app,change.key,change.remote,change.value);
      if (hasConflicts(app.id)) conflictsDrawer();
      else { $('#drawer').close(); notice(''); if (change.stale) await loadUpdate(app); }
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
  cancelDictation();
  drawerMode = mode;
  $('#drawer-title').textContent = t(mode);
  $('#drawer-body').replaceChildren();
  if (!$('#drawer').open) $('#drawer').showModal();
  return $('#drawer-body');
}
async function memoryDrawer() {
  const panel = element('div','memory-panel');
  drawer('memory').append(panel);
  $('#drawer').addEventListener('close',()=>panel.remove(),{once:true});
  const active = () => panel.isConnected && drawerMode === 'memory' && $('#drawer').open;
  const read = profileRead;
  panel.textContent = tr('加载中…','Loading…');
  let state;
  try { state = await api('/api/memory'); }
  catch {
    if (active()) panel.replaceChildren(button(tr('重新加载','Try again'),'quiet',safe(memoryDrawer)));
    return;
  }
  if (!active()) return;
  if (read === profileRead) {
    ++profileRead;
    setAssistant(state.assistant_name);
  }

  const form = element('form','memory-name');
  const heading = element('div','memory-heading');
  const nameLabel = element('label','',tr('助手昵称','Assistant name'));
  const name = element('input');
  nameLabel.htmlFor = name.id = 'assistant-name';
  name.autocomplete = 'off';
  name.value = assistantName;
  name.placeholder = 'Ulemi';
  const reset = button(tr('恢复默认','Reset'),'quiet',()=>update({assistant_name:''}));
  reset.id = 'assistant-reset';
  reset.setAttribute('aria-label',tr('恢复默认昵称','Reset assistant name'));
  const save = element('button','primary',tr('保存','Save'));
  save.id = 'assistant-save';
  save.setAttribute('aria-label',tr('保存昵称','Save assistant name'));
  heading.append(nameLabel,reset);
  form.append(heading,line(name,save));
  form.onsubmit = event => {
    event.preventDefault();
    const value = name.value.trim();
    if ([...value].length > 32) return tell(tr('昵称最多 32 个字符','Use up to 32 characters.'),true);
    void update({assistant_name:value});
  };
  const identity = element('details','memory-persona');
  const tone = element('summary','',tr('性格与说话方式','Personality and tone'));
  const persona = element('textarea');
  persona.id = 'assistant-persona';
  persona.setAttribute('aria-label',tone.textContent);
  persona.rows = 3;
  persona.value = state.persona || '';
  persona.placeholder = tr('比如，语气温和，先说结论。','For example, be warm and lead with the answer.');
  const actions = element('div','memory-actions');
  const clear = button(reset.textContent,'quiet',()=>update({persona:''}));
  const apply = button(save.textContent,'primary',()=>update({persona:persona.value.trim()}));
  clear.setAttribute('aria-label',tr('恢复默认性格与说话方式','Reset personality and tone'));
  apply.setAttribute('aria-label',tr('保存性格与说话方式','Save personality and tone'));
  const result = element('p','memory-feedback');
  result.setAttribute('role','status');
  result.hidden = true;
  actions.append(clear,apply);
  identity.append(tone,persona,actions,result);
  form.append(identity);
  persona.oninput = () => { result.hidden = true; sync(); };

  const learning = element('label','memory-learning');
  const toggle = element('input');
  toggle.id = 'memory-learning';
  toggle.type = 'checkbox';
  toggle.setAttribute('role','switch');
  toggle.checked = state.learning;
  toggle.onchange = () => update({learning:toggle.checked});
  learning.append(element('span','',tr('学习并使用记忆','Learn and use memories')),toggle);

  const file = element('details','memory-file');
  const summary = element('summary','',tr('查看记忆文件','View memory file'));
  file.append(summary);
  file.ontoggle = readFile;
  async function readFile() {
    file.replaceChildren(summary);
    if (!file.open || !active()) return;
    const content = element('pre','',tr('加载中…','Loading…'));
    content.tabIndex = 0;
    content.setAttribute('aria-label','MEMORY.md');
    file.append(content);
    try {
      const response = await fetch('/api/memory/file',{cache:'no-store',credentials:'same-origin',redirect:'error'});
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/plain')) throw new Error();
      const value = await response.text();
      if (!active() || !file.open || !content.isConnected) return;
      content.textContent = value;
      const heading = element('div','memory-heading');
      const copy = button(tr('复制','Copy'),'quiet',async()=>{
        try {
          await copyAnswer(content.textContent);
          copy.textContent = tr('已复制','Copied');
        } catch {
          window.getSelection()?.selectAllChildren(content);
          copy.textContent = tr('长按复制','Hold to copy');
        }
      });
      heading.append(element('span','','MEMORY.md'),copy);
      content.before(heading);
    } catch {
      content.textContent = tr('无法读取，请收起后重试。','Could not read the file. Close and reopen to retry.');
    }
  }

  const add = element('form','memory-add');
  const title = element('label','',tr('已保存的记忆','Saved memories'));
  const text = element('textarea');
  title.htmlFor = text.id = 'memory-text';
  text.rows = 1;
  text.placeholder = tr('希望我记住什么？','What should I remember?');
  const submit = element('button','primary',tr('添加','Add'));
  submit.id = 'memory-add';
  add.append(title,line(text,submit));
  add.onsubmit = event => { event.preventDefault(); void update({text:text.value.trim()}); };
  const feedback = element('p','memory-feedback');
  feedback.setAttribute('role','status');
  feedback.hidden = true;
  const list = element('div','memory-list');
  panel.replaceChildren(form,learning,file,add,feedback,list);
  name.onchange = name.oninput = text.oninput = sync;
  sync();
  showRules();

  function line(...items) {
    const row = element('div','memory-line');
    row.append(...items);
    return row;
  }
  function tell(message,failed=false,target=feedback) {
    target.hidden = !message;
    target.classList.toggle('is-error',failed);
    target.textContent = message;
  }
  function sync() {
    save.disabled = (name.value.trim() || 'Ulemi') === assistantName;
    reset.hidden = assistantName === 'Ulemi';
    apply.disabled = persona.value.trim() === (state.persona || '');
    clear.hidden = !state.persona;
    submit.disabled = !text.value.trim();
  }
  function showRules(changed) {
    const drafts = new Map([...list.children].filter(row=>row.querySelector('textarea')).map(row=>[row.dataset.id,row]));
    drafts.delete(String(changed));
    list.replaceChildren(...state.rules.map(rule => {
      if (drafts.has(String(rule.id))) return drafts.get(String(rule.id));
      const row = element('div','memory-rule');
      row.dataset.id = rule.id;
      const actions = element('div','memory-actions');
      function view() {
        const remove = button(t('remove'),'quiet memory-delete',()=>{
          if (confirm(tr('删除这条记忆？','Delete this memory?'))) void update({id:rule.id,forget:true});
        });
        actions.replaceChildren(button(tr('编辑','Edit'),'quiet memory-edit',edit),remove);
        row.replaceChildren(element('p','',rule.text),actions);
      }
      function edit() {
        const input = element('textarea');
        input.rows = 2;
        input.value = rule.text;
        input.setAttribute('aria-label',tr('编辑记忆','Edit memory'));
        const done = button(save.textContent,'primary memory-save',()=>update({id:rule.id,text:input.value.trim()}));
        input.oninput = () => { done.disabled = !input.value.trim() || input.value.trim() === rule.text; };
        input.oninput();
        actions.replaceChildren(button(tr('取消','Cancel'),'quiet memory-cancel',view),done);
        row.replaceChildren(input,actions);
        input.focus();
      }
      view();
      return row;
    }));
  }
  async function update(payload) {
    if (!active() || panel.ariaBusy === 'true') return;
    const target = 'persona' in payload ? result : feedback;
    if ('persona' in payload && [...payload.persona].length > 1000) {
      return tell(tr('最多可写 1000 个字符。','Use up to 1,000 characters.'),true,result);
    }
    if ('text' in payload && (!payload.text || new TextEncoder().encode(payload.text).length > 4000)) {
      return tell(tr('请把记忆写得简短些。','Please shorten this memory.'),true);
    }
    const rename = 'assistant_name' in payload ? ++renameRequest : 0;
    panel.ariaBusy = 'true';
    const controls = panel.querySelectorAll('input:enabled,button:enabled,textarea:enabled');
    controls.forEach(el=>el.disabled=true);
    tell('');
    result.hidden = true;
    try {
      let next;
      try {next=await api('/api/memory','PUT',payload);}
      catch(error) {
        if (!rename || !interrupted(error)) throw error;
        // A lost response can follow a successful write. Check before asking
        // the user to save again, without overwriting another device's edit.
        next=await deskFetch(()=>api('/api/memory'),active);
        if (next.assistant_name!==(payload.assistant_name || 'Ulemi')) throw error;
      }
      if (rename) acceptRename(rename,next.assistant_name);
      if (!active()) return;
      state = next;
      if (rename) name.value = assistantName;
      if ('persona' in payload) persona.value = state.persona || '';
      if ('text' in payload && !payload.id) text.value = '';
      if ('text' in payload || payload.forget) showRules(payload.id);
      if (file.open) void readFile();
      tell(t('saved'),false,target);
    } catch (error) {
      if (rename && error.status===409) await refreshAssistant();
      if (active()) tell(error.status===409
        ? tr('记忆已更新，请核对后再保存。','Memory changed. Review and save again.')
        : rename && interrupted(error) ? tr('尚未确认保存，请检查网络后重试。','Save not confirmed. Check your connection and retry.') : t('unsaved'),true,target);
    } finally {
      panel.ariaBusy = 'false';
      controls.forEach(el=>el.disabled=false);
      toggle.checked = state.learning;
      sync();
    }
  }
}
// Preview pixels stay in the authenticated shell. The sandbox receives only
// success or failure after the first page has actually loaded.
async function openDriveFile(app,file,start=1) {
  if (app!==current || !/^[\w-]{1,256}$/.test(file)) throw new Error(t('canceled'));
  const path='/api/apps/'+app.id+'/preview';
  const pane=titled(tr('文件预览','File preview'));
  const status=element('p','link-hint',tr('正在打开云盘文件…','Opening file from Drive…'));
  status.role='status';
  const link=sourceLink('https://drive.google.com/open?id='+file,tr('在 Google 云盘中打开','Open in Google Drive'));
  const controls=element('div','actions');
  const dialog=$('#drawer');
  const active=()=>current===app && dialog.open && pane.contains(status);
  pane.append(status,link);
  let base,picture;
  const release=()=>{
    dialog.removeEventListener('close',release);
    picture?.remove();
    if (base) void api(base,'DELETE').catch(()=>{});
    base=null;
  };
  dialog.addEventListener('close',release,{once:true});
  try {
    let doc=await api(path,'POST',{version:app.version,file});
    if (doc.key) base=path+'/'+doc.key;
    if (!active()) throw new Error(t('canceled'));
    if (base) {
      do {
        doc=await deskFetch(()=>api(base),active);
        if (!active()) throw new Error(t('canceled'));
      } while (doc.pending);
    }
    if (doc.connection) {
      renderConnectionCard(pane,doc);
      throw new Error(t('connectionOff'));
    }
    if (!base || !Number.isInteger(doc.pages) || doc.pages<1) throw new Error(t('requestFailed'));
    const label=element('span');
    const previous=button(tr('上一页','Previous'),'quiet',()=>void move(-1));
    const next=button(tr('下一页','Next'),'quiet',()=>void move(1));
    next.id='drive-next';
    previous.id='drive-prev';
    controls.append(previous,label,next);
    let index=0;
    async function show(n){
      previous.disabled=next.disabled=true;
      const img=element('img','a2-image');
      img.alt=tr('第 '+n+' 页','Page '+n);
      img.src=base+'/'+n;
      await img.decode();
      if (!active() || !img.naturalWidth) throw new Error(t('requestFailed'));
      index=n;
      picture?.replaceWith(img);
      picture=img;
      label.textContent=n+' / '+doc.pages;
      status.hidden=true;
      previous.disabled=n===1;
      next.disabled=n===doc.pages;
    }
    async function move(delta){
      try {await show(index+delta);}
      catch {
        if (!active()) return;
        // A decoder error is ambiguous. Only an expired handle warrants
        // another authorized download; a network failure can be retried.
        const expired=await api(base).then(()=>false,error=>error.status===404);
        if (!active()) return;
        if (expired) {
          release();
          await openDriveFile(app,file,index+delta).catch(()=>{});
          return;
        }
        status.hidden=false;
        status.textContent=tr('这一页加载失败，请重试或重新打开文件。','Page unavailable. Try again or reopen the file.');
        previous.disabled=index<=1;
        next.disabled=index>=doc.pages;
      }
    }
    await show(Math.min(start,doc.pages));
    link.before(picture,controls);
  } catch(error) {
    release();
    if (active()) {
      status.textContent=error.status===409?t('changed'):tr('暂时无法预览，请重试或在云盘中打开。','Preview unavailable. Try again or open in Drive.');
      link.before(button(tr('重新打开','Retry'),'quiet',safe(()=>openDriveFile(app,file,start))));
    }
    throw error;
  }
}


// Parse the immutable source in an inert template. Live DOM, form data and
// document contents cannot supply a feature prompt or grant a permission.
const featureTemplates=new WeakMap();
function featureSource(spec,id) {
  if (typeof id!=='string' || !/^[a-zA-Z][\w.-]{0,95}$/.test(id) || spec.mode!=='html') return;
  let template=featureTemplates.get(spec);
  if (!template) {
    template=element('template');
    template.innerHTML=spec.html;
    featureTemplates.set(spec,template);
  }
  const matches=template.content.querySelectorAll('[id="'+id+'"]');
  if (matches.length) {
    if (matches.length===1 && matches[0].matches('button,[role=button],select,input[type=range],input[type=checkbox],[draggable=true]')) return {control:matches[0]};
    return;
  }
  // Dynamic controls may only offer a repair for a literal ID in the original
  // script or template. Runtime labels, values and computed IDs stay local.
  for (const block of template.content.querySelectorAll('script,template')) {
    const code=block.tagName==='SCRIPT'?block.textContent:block.innerHTML;
    const declarations=code.matchAll(/(?:\bid\s*[=:]|\.setAttribute\(\s*['"]id['"]\s*,)\s*(['"`])([a-zA-Z][\w.-]{0,95})\1/g);
    for (const match of declarations) if (match[2]===id) return {dynamic:true};
  }
}
function recentControl(app) {
  const last=app?.lastControl;
  if (last && app.version===last.version && Date.now()-last.at<120000) return last.id;
}
function localHandler(app,next,id) {
  if (next.version!==app.version+1) return;
  const before=featureSource(app.spec,id)?.control,after=featureSource(next.spec,id)?.control;
  const attr=before?.matches('select,input')?'onchange':'onclick';
  const handler=after?.getAttribute(attr);
  if (!handler || !before?.hasAttribute('data-ulemi-feature') || after.hasAttribute('data-ulemi-feature')) return;
  const template=before.getRootNode().cloneNode(true);
  const patched=template.getElementById(id);
  patched.removeAttribute('data-ulemi-feature');
  patched.setAttribute(attr,handler);
  if (!template.isEqualNode(after.getRootNode())) return;
  if (JSON.stringify({...app.spec,html:null})!==JSON.stringify({...next.spec,html:null})) return;
  return handler;
}

// The sandbox runtime transfers a private port before any app script runs.
// Only the visible revision can receive a result. App HTML never sees credentials.
function connectTools(app,port) {
  if (app.tools) return port.close();
  app.tools=port;
  const foreground=()=>app===current && app.view.isConnected && !app.view.hidden && !document.hidden && app.tools===port;
  port.onmessage=async ({data})=>{
    const {id,action,name,args,file,prompt,controlId}=data;
    const fail=error=>port.postMessage({id,error});
    if (!foreground()) return fail(t('canceled'));
    try {
      if (action==='focused') {
        // Only a stable ID in the saved source can be used to repair this app.
        app.lastControl=featureSource(app.spec,controlId) ? {id:controlId,at:Date.now(),version:app.version} : null;
        return;
      }
      if (action==='feature' || action==='unresolved') {
        const source=featureSource(app.spec,controlId);
        const deferred=source?.control?.hasAttribute('data-ulemi-feature');
        if (!source || (!source.dynamic && deferred!==(action==='feature'))) return fail(t('canceled'));
        const version=app.version;
        const build=async()=>{
          if (!foreground() || app.version!==version) return;
          if (appBusy(app)) throw new Error(t('working'));
          return generate({interaction:controlId,prompt:tr('补全当前应用的控件 ','Implement the current app control ')+controlId},app);
        };
        if (!deferred) {
          notice(tr('操作没有可见结果','No visible result'),true);
          $('#notice').append(button(tr('补全功能','Add feature'),'quiet',safe(build)));
          if (action==='feature') port.postMessage({id,result:null});
          return;
        }
        const result=await build();
        if (foreground()) port.postMessage({id,result});
        return;
      }
      if (action==='phone') {
        if ($('#drawer').open || !navigator.userActivation?.isActive) return fail(t('canceled'));
        await openPhoneAction(name,args);
        if (foreground()) port.postMessage({id,result:{status:'opened'}});
        return;
      }
      if (action==='scheduleStatus') {
        const result=await postStatus(app,name);
        if (foreground()) port.postMessage({id,result});
        return;
      }
      if (action==='schedule') {
        if (app.confirmingPost) return fail(t('working'));
        app.confirmingPost=true;
        try {
          const result=await schedulePost(app,name,foreground);
          if (foreground()) port.postMessage({id,result});
        } finally { app.confirmingPost=false; }
        return;
      }
      if (action==='request') {
        if (!prompt?.trim() || goal.value.trim()) return fail(bilingual('请先处理输入框里的草稿。','Finish the draft in the composer first.'));
        revision=false;
        goal.value=prompt.slice(0,12000);
        controls();
        goal.oninput();
        goal.focus();
      } else if (action==='openFile') {
        if (typeof file!=='string' || !/^[\w-]{1,256}$/.test(file)) return fail(t('requestFailed'));
        await openDriveFile(app,file);
      } else if (action==='tool') {
        const row=await api('/api/apps/'+app.id+'/tools','POST',{version:app.version,name,args});
        if (!foreground()) return fail(t('canceled'));
        if (row.connection) {
          renderConnectionCard(scopedCard(t('connections')),row);
          return fail(t('connectionOff'));
        }
        return port.postMessage({id,result:row.result});
      } else return fail(t('requestFailed'));
      port.postMessage({id,result:true});
    } catch(error) {
      if (action==='feature' && foreground()) notice(error.status===409 ? t('changed') : tr('暂时无法补全，点原控件可重试。','Could not finish this feature. Tap the control to retry.'),true);
      fail(error.status===409?t('changed'):error.message===t('canceled')?t('canceled'):t('requestFailed'));
    }
  };
}
window.addEventListener('message',async event => {
  const message=event.data;
  if (event.origin!=='null'||message?.bridge!=='ulemi') return;
  const app=[...views.values()].find(a=>a.view.querySelector('iframe')?.contentWindow===event.source);
  if (!app) return;
  if (message.action==='tools' && event.ports[0]) return connectTools(app,event.ports[0]);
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
function publicationStatus(row,timeZone) {
  const state=row.enabled ? tr('已开启每日发布','Daily publishing enabled') : t('paused');
  const last=row.last_status ? ' '+t('last')+' '+(row.last_status==='done'?tr('已完成','Completed'):t(row.last_status)) : '';
  return state+last+(row.enabled&&row.next_at?' '+t('next')+' '+new Date(row.next_at).toLocaleString(locale,{timeZone})+' '+timeZone:'');
}
async function postStatus(app,name) {
  const action=app.spec.actions?.find(a=>a.id===name);
  if (!dailyPost(action) || !app.publisher) throw new Error(t('unknown'));
  const rows=await api('/api/apps/'+app.id+'/schedules');
  const row=rows.find(s=>!s.stale && s.action===name && s.expected_version===app.version);
  return row ? publicationStatus(row,app.publisher.time_zone) : null;
}
async function schedulePost(app,name,foreground) {
  const {version}=app;
  const saved=await postStatus(app,name);
  if (saved) return saved;
  const action=app.spec.actions.find(a=>a.id===name);
  const {publisher}=app;
  const {author,url,time_zone}=publisher;
  const path='/api/apps/'+app.id+'/schedules';
  const modal=$('#drawer');
  const active=()=>foreground() && app.version===version;
  if (!active() || modal.open) throw new Error(t('canceled'));
  const day=siteDay(publisher);
  app.previewAction=name;
  const preview=app.diary?.name===name && app.diary.day===day ? app.diary.text : await ask(actionLabel(action),{},name);
  if (!preview || !active() || modal.open) throw new Error(t('canceled'));
  const body=titled(tr('确认公开发布','Confirm public publishing'));
  body.append(element('strong','',author),element('p','',url),
    element('p','',t('day')+' '+action.steps[0].at+' '+time_zone),
    element('p','desk-answer',preview));
  const approved=await new Promise(resolve=>{
    let yes=false;
    const timer=setTimeout(()=>modal.close(),90000);
    modal.addEventListener('close',()=>{clearTimeout(timer);resolve(yes);},{once:true});
    body.append(button(tr('发布今天这篇并开启每日发布','Publish today’s post and enable daily publishing'),'primary',event=>{
      if (!event.isTrusted || !modal.open) return;
      yes=true;
      modal.close();
    }));
  });
  if (!approved || !active() || day!==siteDay(publisher)) throw new Error(t('canceled'));
  let row=await api(path,'POST',{request_id:requestId(),action:name,expected_version:version,
    confirmed:true,interval_ms:86400000,first_at:Date.now(),time_zone,publication:publisher,preview});
  row=await refreshSchedule(path,row,active);
  void taskSnapshot();
  return publicationStatus(row,time_zone);
}
// Read the receipt only. A slow connection must never replay the action.
async function refreshSchedule(path,row,active) {
  for (const delay of [750,1250,2000,3000,5000]) {
    if (!active() || !row.enabled || !['queued','running'].includes(row.last_status)) break;
    await new Promise(resolve=>setTimeout(resolve,delay));
    if (!active()) break;
    const schedules=await api(path).catch(()=>null);
    if (!schedules) break;
    const next=schedules.find(s=>s.id===row.id);
    if (!next || next.stale || next.last_at!==row.last_at) throw new Error(t('changed'));
    row=next;
  }
  return row;
}
async function schedulesDrawer() {
  const app=current, body=drawer('schedules'), path='/api/apps/'+app.id+'/schedules';
  const schedules=await api(path);
  if (drawerMode!=='schedules' || app!==current) return;
  const options=(app.spec.actions||[]).filter(a=>a.steps[0].op!=='selected' && !dailyPost(a));
  for (const schedule of schedules) {
    const row=element('article','receipt');
    const url=path+'/'+schedule.id;
    const status=schedule.stale ? t('changed') : schedule.enabled ?
      t('next')+' '+new Date(schedule.next_at).toLocaleString(locale) : t('paused');
    row.append(element('strong','',(schedule.topic||schedule.prompt)+'  '+t(intervals[schedule.interval_ms]||schedule.interval_ms/60000+' min')),element('p','',status));
    if (schedule.last_at) row.append(element('p','mono',t('last')+' '+new Date(schedule.last_at).toLocaleString(locale)+' '+t(schedule.last_status)));
    const actions=actionGroup();
    paperRetry(actions,schedule);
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
  if (!options.length) {
    if (!schedules.length) body.append(element('p','',app.spec.actions?.some(dailyPost)
      ? tr('在应用内预览并确认公开发布。','Preview and approve public publishing in the app.') : t('noActions')));
    return;
  }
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
  const topic=element('input');
  topic.maxLength=120;
  topic.value=records.get(app.id)?.get('node.topic')||'';
  topic.placeholder=bilingual('固定追踪的论文主题','Fixed paper topic');
  topic.setAttribute('aria-label',topic.placeholder);
  name.onchange=()=>{
    const a=options[name.selectedIndex];
    topic.hidden=a.steps[0].op!=='search_papers';
    topic.required=!topic.hidden;
    info.textContent=describe(a);
  };
  name.onchange();
  form.append(topic,info,submit);
  form.onsubmit=safe(async e=>{
    e.preventDefault();
    const first_at=Date.parse(start.value);
    if (first_at<Date.now()) return alert(t('future'));
    if (!topic.hidden && !topic.value.trim()) return topic.focus();
    submit.disabled=true;
    try {
      await api(path,'POST',{action:name.value,expected_version:app.version,confirmed:true,first_at,interval_ms:Number(interval.value),request_id:requestId(),time_zone:timeZone(),topic:topic.hidden?undefined:topic.value.trim()});
      void taskSnapshot();
      await schedulesDrawer();
    } finally {submit.disabled=false;}
  });
  body.append(form);
}
async function manage(install=false) {
  const app = current;
  const body = drawer('manage');
  const pin = pinRow(app);
  body.append(pin);
  if (install===true) showPinHelp(app);
  // A direct launch can finish before the initial gallery request.
  if (galleryLoad) await galleryLoad;
  if (current!==app || !pin.isConnected || !$('#drawer').open) return;
  const item = apps.find(a => a.id === app.id) ||
    (await api('/api/apps?archived=' + !archived)).apps.find(a => a.id === app.id);
  if (!item || current!==app || !pin.isConnected || !$('#drawer').open) return;
  galleryActions(body,item,true);
  body.append(
    actionGroup(sourceButton(body,() => app.spec),button(t('versions'),'quiet',safe(versionsDrawer)),button(t('schedules'),'quiet',safe(schedulesDrawer))));
  if (hasConflicts(app.id)) body.append(button(t('conflicts'),'quiet',conflictsDrawer));
  const detail=element('details','receipt');
  detail.append(element('summary','',t('permissions')));
  detail.ontoggle=()=>{
    if (detail.open && !detail.querySelector('.connection-card')) renderConnectionCard(detail,{connection:'all'});
  };
  body.append(detail);
  if (app.spec.actions?.length) body.append(element('h3','',t('action')));
  for (const action of app.spec.actions||[]) {
    const row=element('article','receipt');
    row.append(button(actionLabel(action),'quiet',safe(async()=>{
      $('#drawer').close();
      await runAction(action.id);
    })),element('p','mono',describe(action)));
    if(actionAllowed(app,action))row.append(actionButton(tr('撤销始终允许','Revoke always allow'),()=>{allowAction(app,action,false);return manage();}));
    body.append(row);
  }
}
wireMic($('#dictate'),goal);
$('#drawer').addEventListener('close',()=>{
  if(dictation?.mic.closest('dialog'))cancelDictation();
  offerUpdate(current);
});
// The outbox belongs to an open app, not a specific revision. Resolve the
// target and version only when each message reaches the front of the queue.
const chatPending = app => app.chat?.querySelector('.desk-pending,.tool-confirm,.desk-error:not(.finished)');
const appBusy = app => generating.has(app.id) || app.outbox.busy || chatPending(app);
async function sendNext() {
  const app=current;
  if (!app?.outbox.items.length || location.hash!=='#app/'+app.id || appBusy(app)) return;
  const box=app.outbox;
  const item=box.items.shift();
  box.busy=true;
  composerHint();
  try {
    if (item.revision) await generate({prompt:item.prompt},app);
    else if (item.day) {
      const turn=addTurn(requestId(),item.prompt,app);
      const result=await plannerApi.adjustDay(app,item.day,item.prompt);
      turn.lastChild.replaceWith(element('p','desk-answer',result));
      revealReply(turn);
    }
    else await personalMessage(item.prompt);
  } catch (error) {
    const owner=views.get(app.id);
    if (owner?.outbox!==box) return;
    if (owner===current && item.revision) notice('');
    const pending=addTurn(requestId(),item.prompt,owner).lastChild;
    pending.className='desk-error';
    pending.textContent=error.message;
    pending.append(button(tr('重试','Retry'),'quiet',()=>{
      owner.chat=null;
      showProgress();
      box.items.unshift(item);
      void sendNext();
    }));
  } finally {
    box.busy=false;
    void sendNext();
    offerUpdate(app);
  }
}
$('#composer').addEventListener('submit',safe(async event => {
  event.preventDefault();
  const prompt = goal.value.trim();
  if (dictation || composerBusy() || !prompt) return;
  if (current) {
    const day=revision ? undefined : plannerApi.chatDay(current,prompt);
    current.outbox.items.push({prompt,revision,day});
    goal.value='';
    goal.oninput();
    composerHint();
    return sendNext();
  }
  const request = personalMessage(prompt);
  goal.value='';
  goal.oninput();
  try { await request; } catch(e) {
    if (!current && !goal.value) {goal.value=prompt; goal.oninput();}
    if (!current) throw e;
  }
}));
goal.oninput = () => {
  showTaskBrief();
  $('#create').disabled = !!dictation || composerBusy() || !goal.value.trim();
  goal.style.height = 'auto';
  goal.style.height = goal.scrollHeight + 'px';
};
goal.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#composer').requestSubmit();
  }
};
$('#app-hub').onclick = safe(miniHub);
$('#examples').onclick = safe(quickActions);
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
window.addEventListener('pageshow',event=>{ if (event.persisted) void refreshAssistant(); followRegion(); });
window.addEventListener('storage',event=>{if (event.key === 'ulemi.language') followRegion();});
document.addEventListener('visibilitychange',()=>{if (!document.hidden) { followRegion(); void refreshAssistant(); }});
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
  if (location.hash!=='#apps') location.hash='apps';
  else await refreshGallery();
});
$('#memory').onclick = safe(memoryDrawer);
$('#connections').onclick = safe(connectionsDrawer);
$('#activity').onclick = $('#history').onclick = safe(activityDrawer);
$('#manage').onclick = safe(manage);
$('#close-drawer').onclick = () => $('#drawer').close();
$('#minimize').onclick = backFromApp;
$('#close-app').onclick = safe(async()=>{
  const app=current;
  await flush(app.id);
  if (current!==app) return;
  closeView(app.id);
  backFromApp();
});
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && current) {showProgress(); void safe(syncRecords)(current);}
  else if (!document.hidden) void safe(refreshGallery)();
});
$('#notice').onclick = () => notice('');
function workspaceBack() {
  if ($('#drawer').open) $('#drawer').close();
  else if (document.body.classList.contains('menu-open')) menu(false);
  else if (document.body.classList.contains('expanded')) expand(false);
  else if (current) backFromApp();
  else if (location.hash==='#apps' && !gallery.selected && !$('#search').value && !archived) location.hash='';
  else if (deskView==='chat') return false;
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
if (nativePhone) {
  $('#logout').hidden = false;
  $('#logout').onclick=safe(()=>phoneRequest('signOut'));
} else if (android) {
  $('#logout').hidden = false;
  $('#logout').onclick = () => { location.href = 'ulemi://logout'; };
} else if (!navigator.userAgent.includes('UlemiMobile/')) {
  fetch('/auth/options').then(r => r.ok && r.json()).then(info => {
    if (!info?.signed_in) return;
    $('#logout').hidden = false;
    $('#logout').onclick = safe(async () => {
      const response = await fetch('/auth/logout',{method:'POST'});
      if (!response.ok) throw new Error(t('failed'));
      if(phoneSpace)sessionStorage.removeItem('ulemi.desk.'+phoneSpace);
      localStorage.setItem('ulemi.logout',String(Date.now()));
      location.replace('/login');
    });
  }).catch(() => {});
  window.addEventListener('storage',event => {
    if (event.key === 'ulemi.logout') {
      acceptRename(++renameRequest,'');
      if(phoneSpace)sessionStorage.removeItem('ulemi.desk.'+phoneSpace);
      location.replace('/login');
    }
  });
  window.addEventListener('pageshow',event => { if (event.persisted) location.reload(); });
}
window.addEventListener('offline',() => notice(locale === 'zh' ? '网络已断开，恢复连接后可继续' : 'Offline. Reconnect to continue.'));
window.addEventListener('online',safe(async () => {
  notice('');
  void refreshAssistant();
  if (current) await syncRecords(current);
  else await refreshGallery();
}));
$('#menu').onclick = () => menu($('#menu-panel').hidden);
document.addEventListener('click',event => {
  if (!event.target.closest('.top-left') || event.target.closest('#menu-panel button')) menu(false);
});
document.addEventListener('keydown',event => {
  if ($('#drawer').open || event.isComposing) return;
  if (event.key === 'Escape' && document.body.classList.contains('menu-open')) { menu(false); $('#menu').focus(); return; }
  if (event.target.closest('input,textarea,[contenteditable]')) return;
  if (event.key === 'Escape' && !current && gallery.selected) { gallery.selected=null; renderGallery(); return; }
  if (event.key === 'Escape' && current) {
    if (document.body.classList.contains('expanded')) expand(false);
    else location.hash = '';
  }
  if (!current && apps.length && (event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key === 'k'))) {
    event.preventDefault();
    if (deskView!=='apps') {location.hash='apps';window.addEventListener('hashchange',()=>$('#search').focus(),{once:true});} else $('#search').focus();
  }
});
window.addEventListener('hashchange',safe(()=>route()));
initStudio();
initPersonal();
initGallery();
startLauncher();
followRuns();
language();
if (location.hash) safe(refreshGallery)();
safe(route)();
void refreshAssistant();
void restoreWorkspace();
