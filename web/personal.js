'use strict';

// One trusted document owns the navigation, permissions and phone port.
// Sandboxed app frames can request a sheet, never a native session or its data.
const wideDesk = matchMedia('(min-width:1024px)');
const iosPhone = window.webkit?.messageHandlers?.ulemiPhone;
const nativePhone = !!iosPhone || navigator.userAgent.includes(' UlemiPhone/1');
let deskView='chat', returnView='chat', homeDraft='', phoneSpace, phonePort, phoneSerial=0;
const phoneRequests=new Map();
const timeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const tr=(cn,en)=>bilingual(cn,en);
const cloudPhone=(op,values)=>api('/api/phone','POST',{op,...values});
let deviceInfo={devices:[],drafts:[]}, deviceGrants={}, recentApps=[], taskRows=[], pendingTools=[];
let snapshotNumber=0,deviceSnapshot;
const storageKey=kind=>'ulemi.'+kind+'.'+phoneSpace;
function storedValue(kind,defaultValue) {
  try {return JSON.parse(localStorage.getItem(storageKey(kind))) ?? defaultValue;}
  catch {return defaultValue;}
}
function storeValue(kind,value) {
  if (phoneSpace) localStorage.setItem(storageKey(kind),JSON.stringify(value));
}
function rememberApp(id){
  recentApps=[id,...recentApps.filter(item=>item!==id)].slice(0,12);
  storeValue('recent',recentApps);
  renderNavigation();
}
function backFromApp(){location.hash=returnView==='apps'?'apps':'';}
function showHome(view='chat'){
  menu(false);
  $('#drawer').close();
  if (view==='apps' && archived) {archived=false; resetGallery();$('#search').value='';language();}
  const hash=view==='apps'?'#apps':'';
  if (location.hash!==hash) location.hash=hash;
  else if (view==='chat') goal.focus();
}
function renderNavigation(){
  const view=current?'app':deskView;
  document.body.dataset.view=view;
  showTaskBrief();
  for(const key of ['apps','chat']){
    const node=$('#nav-'+key);
    if (key===view) node.setAttribute('aria-current','page');
    else node.removeAttribute('aria-current');
  }
  const right=$('#quick-apps');
  right.setAttribute('aria-label',t(view==='apps'?'navChat':'navApps'));
  const recent=$('#nav-recent');
  if (archived) return;
  const byId=new Map(apps.map(a=>[a.id,a]));
  const list=[...new Set([...apps.filter(a=>a.pinned), ...recentApps.map(id=>byId.get(id)).filter(Boolean), ...apps])].slice(0,6);
  recent.replaceChildren();
  if (!list.length) return;
  recent.append(element('small','',tr('常用应用','Frequently used')));
  for (const a of list) {
    const item=button('','nav-item',()=>openPinnedApp(a.id));
    item.append(appIcon(a.title,a.icon),element('span','nav-label',a.title));
    if(a.id===current?.id)item.setAttribute('aria-current','page');
    recent.append(item);
  }
}
function initPersonal(){
  for(const [key,zh,en] of [
    ['navChat','对话','Chat'],['navApps','小应用','Apps'],['navTasks','任务','Tasks'],['navPhone','连接手机','Connect phone'],
    ['intro','今天想做点什么？','What would you like to do today?'],
    ['more','更多','More'],['permissionScope','允许范围','Scope'],
    ['once','仅这次','Just once'],['always','始终允许','Always allow'],['expired','这次请求已过期，请重新提出。','This request has expired. Please ask again.'],
    ['remembered','已记住本次授权，随时可在连接里撤销。','Saved. You can revoke this under Connections.']
  ]){strings.zh[key]=zh;strings.en[key]=en;}
  wideDesk.addEventListener('change',()=>menu(false));
  menu(false);
  $('#nav-chat').onclick=()=>showHome();
  $('#nav-apps').onclick=()=>showHome('apps');
  $('#quick-apps').onclick=()=>showHome(deskView==='chat'?'apps':'chat');
  $('#nav-tasks').onclick=safe(tasksDrawer);
  $('#open-brief').onclick=safe(()=>briefTask && taskDetails(briefTask));
  $('#hide-brief').onclick=()=>{if(briefTask)hideTaskBrief(briefTask.batch.at);};
  goal.addEventListener('focus',showTaskBrief);
  goal.addEventListener('blur',showTaskBrief);
  $('#nav-phone').onclick=safe(welcomePhone);
  $('#drawer').addEventListener('close',()=>{
    refreshConnectionCards();
    if (drawerMode==='navPhone'&&!storedValue('phoneSetup',null)) storeValue('onboarded',true);
    $('#drawer-body').querySelectorAll('input[type=password]').forEach(el=>el.value='');
    drawerMode=null;
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)return;
    if(drawerMode==='connections'&&!driveLinking)void safe(connectionsDrawer)();
    if(drawerMode===tr('这台手机','This phone'))void safe(phoneDetails)();
    if(phoneSpace)void taskSnapshot();
  });
  setInterval(()=>{if(!document.hidden&&phoneSpace)void taskSnapshot();},60000);
}
function taskBadge(){
  const n=pendingTools.length+deviceInfo.drafts.filter(d=>d.device===boundId()).length+
    taskRows.filter(s=>unseen(s)).length;
  const badge=$('#task-count');
  badge.textContent=String(n);badge.hidden=!n;
  showTaskBrief();
}
// Keep older deliveries in Tasks. Dismissing the home reminder never reads one.
let briefTask;
function hideTaskBrief(at){
  storeValue('briefThrough',Math.max(at,storedValue('briefThrough',0)));
  showTaskBrief();
}
function showTaskBrief(){
  const box=$('#task-brief');
  if(!phoneSpace || current || deskView!=='chat' || location.hash.startsWith('#app/') ||
     goal.value || document.activeElement===goal){
    box.hidden=true;
    return;
  }
  let newest=storedValue('briefThrough',0);
  briefTask=undefined;
  for(const task of taskRows){
    if(unseen(task) && task.batch?.at>newest){
      newest=task.batch.at;
      briefTask=task;
    }
  }
  box.hidden=!briefTask;
  if(!briefTask)return;
  const {topic,title,batch}=briefTask;
  $('#open-brief span').textContent=topic||title||t('navTasks');
  $('#open-brief strong').textContent=topic && batch.items ?
    tr(batch.items+' 篇新论文',batch.items+(batch.items===1?' new paper':' new papers')) : tr('有新结果','New results');
  $('#hide-brief').setAttribute('aria-label',tr('收起提示，结果保留在任务中','Dismiss reminder and keep results in Tasks'));
}
function unseen(s){
  return s.unread===true;
}
function loadDevice(info){
  if (phoneSpace && phoneSpace!==info.space) {
    acceptRename(++renameRequest,'');
    $('#drawer').close();
    location.reload();
    return false;
  }
  phoneSpace=info.space;
  deviceInfo=info;
  deviceGrants=storedValue('scopes',{});
  if(deviceGrants.key && !info.devices.some(d=>d.id===boundId())){
    deviceGrants={};storeValue('scopes',deviceGrants);
  }
  return true;
}
async function taskSnapshot(){
  const seq=++snapshotNumber;
  try{
    deviceSnapshot=api('/api/phone').then(info=>seq===snapshotNumber && loadDevice(info));
    const [desk,schedules,loaded]=await Promise.all([api('/api/desk'),api('/api/schedules'),deviceSnapshot]);
    if(seq!==snapshotNumber||!loaded)return;
    pendingTools=desk.filter(row=>row.intent==='confirm_tool');
    taskRows=schedules;
    taskBadge();
    return desk;
  }catch {return null;}
}
async function restoreWorkspace(){
  const historyRows=await taskSnapshot();
  if(!historyRows)return;
  recentApps=storedValue('recent',[]);
  renderNavigation();
  const sessionKey='ulemi.desk.'+phoneSpace;
  let ids;
  try{ids=JSON.parse(sessionStorage.getItem(sessionKey));}catch{}
  if(!Array.isArray(ids)) ids=historyRows.filter(r=>r.intent==='answered').slice(0,4).reverse().map(r=>r.id);
  if(!turns.childElementCount){
    for(const id of ids.slice(-24)) {
      if(typeof id==='string' && /^[\w.-]{1,96}$/.test(id)) void askDesk('',id);
    }
  }
  const linked=new URLSearchParams(location.search).get('login_link');
  if(linked){
    history.replaceState(null,'',location.pathname+location.hash);
    return safe(loginMethods)(null,linked==='error'?tr('绑定未完成，请重试。','Linking was not completed. Please try again.'):null);
  }
  const callback=new URLSearchParams(location.search);
  if (callback.has('connected')) {
    const service=callback.get('connected'),reason=callback.get('reason');
    history.replaceState(null,'',location.pathname+location.hash);
    if(service==='drive'||(service==='error'&&['drive_scope_required','drive_exchange_failed'].includes(reason))){
      const services=await connectionsDrawer();
      if(drawerMode==='connections')driveFeedback(service==='error'?reason:verifiedDrive(services)?'connected':'unverified');
      return;
    }
    if(service==='error') notice(tr('账号未连接，请重试。','Connection failed. Please retry.'));
    return safe(connectionsDrawer)();
  }
  if(nativePhone && !location.hash && (!storedValue('onboarded',false)||storedValue('phoneSetup',null)) && !goal.value && !$('#drawer').open) welcomePhone();
}
function group(...children){const g=element('div','personal-group');g.append(...children);return g;}
function actionsLine(...items){const row=element('div','personal-actions');row.append(...items);return row;}
function rowItem(title,detail,action,end){
  const row=action?button('','personal-row',safe(action)):element('div','personal-row');
  const label=element('span');label.append(element('strong','',title));
  if(detail)label.append(element('small','',detail));
  row.append(label);
  if(end) row.append(typeof end==='string'?element('small','',end):end);
  else if(action)row.append(element('span','','›'));
  return row;
}
function actionButton(label,fn,kind='quiet'){
  return button(label,kind,async e=>{
    const el=e.currentTarget;
    if(el.disabled)return;
    el.disabled=true;
    const target=el.closest('dialog')?.querySelector('#drawer-body') || el.closest('.personal-card');
    target?.querySelector('.inline-error')?.remove();
    try{await fn(e);}catch(error){
      if(target?.isConnected && (!target.closest('dialog')||target.closest('dialog').open)){
        const msg=element('p','inline-error',error.message);msg.setAttribute('role','alert');target.append(msg);
        msg.scrollIntoView({block:'nearest'});
      }else notice(error.message);
    }finally{el.disabled=false;}
  });
}
function libraryStart(){
  return group(...[
    ['travel-plan','旅行规划','Travel planner'],['paper-watch','论文追踪','Paper watch'],['sound-shelf','唱片小屋','Record player']
  ].map(([id,cn,en])=>rowItem(tr(cn,en),'',async()=>{ $('#drawer').close();await generate({demo:id});})),
    rowItem(t('appHub'),'',miniHub));
}
function quickActions(){
  const body=drawer('more');
  if(!current)body.append(libraryStart());
  if(nativePhone)body.append(group(
    rowItem(tr('查日程','Check calendar'),'',()=>{if(!current)showHome();return calendarToday(tr('查看今天的日程','Show my calendar today'));}),
    rowItem(tr('添加日程','Add event'),'',()=>eventEditor('calendar.add')),
    rowItem(tr('写短信','Write a text'),'',()=>smsEditor()),
    rowItem(tr('查找联系人','Find a contact'),'',()=>contactEditor()),
    rowItem(tr('提醒我','Remind me'),'',()=>eventEditor('reminder')),
    rowItem(tr('打开地图','Open maps'),'',()=>mapEditor())
  ));
  body.append(group(rowItem(t('create_app'),'',galleryNew),rowItem(t('navTasks'),'',tasksDrawer),
    rowItem(t('connections'),'',connectionsDrawer)));
  if(!current)body.append(group(rowItem(t('collaborate'),'',()=>{$('#drawer').close();$('#collaborate').click();})));
}
function appResult(row){
  const item=apps.find(a=>a.id===row.app_id);
  const card=element('section','personal-card');
  if(item?.template==='travel-plan' && typeof tripCover==='function')card.append(tripCover());
  const label=item?.title||row.title||t('navApps');
  card.append(element('h3','',label),actionButton(tr('打开应用','Open app'),()=>openPinnedApp(row.app_id),'primary'));
  return card;
}
function localTurn(prompt){
  if(current)return scopedCard(nativePhone?tr('手机日历','Phone calendar'):tr('发送到手机','Send to phone'));
  const turn=element('article','desk-turn');
  turn.dataset.local='true';
  const card=element('section','personal-card');
  if(prompt)turn.append(element('p','desk-question',prompt));
  turn.append(card);turns.append(turn);saveDesk();
  requestAnimationFrame(()=>{turns.scrollTop=turns.scrollHeight;});
  return card;
}
function finishPhoneRequest(payload){
  if(!payload || !Number.isInteger(payload.phone))return;
  phoneRequests.get(payload.phone)?.(payload);
}
async function phoneRequest(action,args={}){
  const id=++phoneSerial,space=phoneSpace;
  let result;
  if(iosPhone)result=await iosPhone.postMessage({id,action,args});
  else{
    if(!nativePhone || !phonePort)throw new Error(tr('请在手机里重新打开 Ulemi。','Reopen Ulemi on your phone.'));
    result=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{phoneRequests.delete(id);reject(new Error(tr('未收到手机回执，请先检查操作结果。','No response. Check your phone before trying again.')));},action==='linkAccount'?600000:120000);
      phoneRequests.set(id,res=>{clearTimeout(timer);phoneRequests.delete(id);resolve(res);});
      phonePort.postMessage(JSON.stringify({id,action,args}));
    });
  }
  if(!result?.ok)throw new Error(result?.error||t('failed'));
  if(space&&space===phoneSpace&&(Object.hasOwn(phoneScopes,action)||['sms','maps','share'].includes(action))){
    // A receipt must never become a failed action if device storage is full.
    try{storeValue('phoneUsage',{...storedValue('phoneUsage',{}),[action]:Date.now()});}catch{}
  }
  return result.data;
}
// Only the signed-in top document can initiate dictation. Never send a result.
let dictation;
function labelMic(mic,active=false){
  mic.title=active?tr('停止听写','Stop dictation'):tr('语音输入','Voice input');
  mic.setAttribute('aria-label',mic.title);
  mic.setAttribute('aria-pressed',String(active));
}
function cancelDictation(){
  const session=dictation;
  if(!session)return;
  session.cancel();
  session.finish();
}
function wireMic(mic,input){
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  mic.hidden=!nativePhone&&!Recognition;
  labelMic(mic);
  mic.onclick=async event=>{
    if(!event.isTrusted||input.disabled||document.hidden)return;
    if(dictation){
      if(dictation.mic===mic)dictation.stop();
      return;
    }
    const dialog=mic.closest('dialog');
    const valid=()=>input.isConnected && (!dialog||dialog.open);
    const report=message=>{
      if(!dialog) return notice(message,true);
      const error=element('p','inline-error',message);
      error.setAttribute('role','alert');
      mic.closest('form').append(error);
    };
    if(dialog)mic.closest('form').querySelector('.inline-error')?.remove();
    const lang=locale==='zh'?'zh-CN':'en-US';
    const session={mic,stop(){},cancel(){},finish};
    const submit=input.form.querySelector('[type=submit]');
    const original=input.value, start=input.selectionStart, end=input.selectionEnd;
    let timer;
    function finish(){
      if(dictation!==session)return;
      clearTimeout(timer);
      dictation=null;
      labelMic(mic);
      input.removeEventListener('input',cancelDictation);
      if(input===goal)goal.oninput();
      else submit.disabled=false;
    }
    dictation=session;
    labelMic(mic,true);
    submit.disabled=true;
    input.addEventListener('input',cancelDictation);
    try{
      let text;
      if(nativePhone){
        if(iosPhone){
          session.cancel=()=>void phoneRequest('dictate.cancel').catch(()=>{});
          session.stop=()=>void phoneRequest('dictate.stop').catch(cancelDictation);
        }
        ({text}=await phoneRequest('dictate',{lang}));
      }else{
        const speech=new Recognition();
        speech.lang=lang;
        speech.interimResults=false;
        speech.continuous=false;
        text=await new Promise((resolve,reject)=>{
          let transcript='';
          speech.onresult=event=>{
            transcript=Array.from(event.results,r=>r[0].transcript).join('');
          };
          speech.onerror=event=>{
            if(event.error==='aborted')resolve('');
            else reject(new Error(event.error==='not-allowed'||event.error==='service-not-allowed'?
              tr('请在浏览器设置中允许使用麦克风。','Allow microphone access in your browser settings.'):
              tr('没听清，请再试一次或使用键盘听写。','Try again or use keyboard dictation.')));
          };
          speech.onend=()=>resolve(transcript);
          session.stop=()=>speech.stop();
          session.cancel=()=>{speech.abort();resolve('');};
          speech.start();
          timer=setTimeout(()=>session.cancel(),65000);
        });
      }
      if(dictation!==session || !valid() || !text?.trim() || input.disabled || input.value!==original)return;
      finish();
      if(original.length-end+start+text.length>input.maxLength)
        return report(tr('文字太长，请分段听写。','Dictate a shorter passage.'));
      input.setRangeText(text,start,end,'end');
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.focus({preventScroll:true});
    }catch(error){
      if(dictation===session && valid())report(error.message||t('failed'));
    }finally{finish();}
  };
}
window.addEventListener('pagehide',cancelDictation);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && !nativePhone)cancelDictation();
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && dictation){
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelDictation();
  }
},true);

function boundId(){return deviceGrants.key?.slice(0,32);}
const phoneScopes={
  'calendar.list':['calendar','查看近期日程','Read upcoming events'],
  'calendar.add':['calendar','添加个人日程','Add personal events'],
  'contacts.find':['contacts','按姓名找联系人','Find contacts by name'],
  reminder:['reminders','添加提醒','Create reminders']
};
function allowed(action,status){
  if(action==='reminder')return iosPhone?status.reminders:status.calendar==='granted';
  const value=status[phoneScopes[action][0]];
  return value==='granted'||(value==='limited'&&(action==='contacts.find'||(iosPhone&&action==='calendar.add')));
}
function phoneAccess(action,status){
  if(action==='reminder')return iosPhone?status.reminderPermission:status.calendar;
  return status[phoneScopes[action][0]];
}
const needsSettings=access=>access==='denied'||(!iosPhone&&access==='limited');
function rememberScope(action,yes){
  deviceGrants[action]=yes;storeValue('scopes',deviceGrants);
}
async function bindPhone(pendingKey){
  if(!phoneSpace){const info=await api('/api/phone');loadDevice(info);}
  const key=deviceGrants.key || pendingKey || requestId()+requestId();
  await cloudPhone('bind',{key,platform:iosPhone?(/iPad/.test(navigator.userAgent)?'iPad':'iPhone'):'Android'});
  deviceGrants.key=key;
  storeValue('scopes',deviceGrants);
}
function welcomePhone(){
  const body=drawer('navPhone'), box=element('div','phone-welcome');
  const unfinished=storedValue('phoneSetup',null);
  const img=element('img');img.src='/assets/bear.png';img.alt=assistantName;
  box.append(img,element('h2','',greeting()),element('p','',tr('查日程、排旅行，和我说一声就好。','Tell me about your day or your next trip.')));
  box.append(group(
    rowItem(tr('日历和提醒','Calendar & reminders'),tr('查看日程，写入个人安排和提醒','Read your schedule and add events or reminders')),
    rowItem(tr('联系人','Contacts'),tr('在本机按名字查找','Look up a name on this device')),
    rowItem(tr('短信草稿','Text drafts'),tr('在系统短信中由你发送','Send it yourself in Messages'))
  ));
  box.append(element('p','',tr('授权后同一范围不再反复询问。可从其他设备传入草稿，随时可在连接中撤销。','Reuse these permissions and receive drafts from your other devices. Revoke anytime in Connections.')));
  const pending=status=>(iosPhone?['calendar','contacts','reminders']:['calendar','contacts'])
    .filter(scope=>(scope==='reminders'?status.reminderPermission:status[scope])==='unknown');
  const connect=actionButton(unfinished?tr('继续连接','Continue setup'):t('navPhone'),async()=>{
    const status=await phoneRequest('status');
    if(!phoneSpace||!connect.isConnected||!$('#drawer').open)return;
    // The OS owns individual decisions. A resumed tap requests only undecided
    // ones, and a lost bind response can be retried with the same device key.
    const key=deviceGrants.key||storedValue('phoneSetup',null)||requestId()+requestId();
    storeValue('phoneSetup',key);
    const scopes=pending(status);
    const next=scopes.length?await phoneRequest('connect',{scopes}):status;
    if(!connect.isConnected||!$('#drawer').open||storedValue('phoneSetup',null)!==key)return;
    if(pending(next).length)throw new Error(tr('连接中断，点一次即可继续。','Setup interrupted. Tap to continue.'));
    await bindPhone(key);
    if(storedValue('phoneSetup',null)!==key)return;
    for(const a of Object.keys(phoneScopes)){
      if(deviceGrants[a]!==false)deviceGrants[a]=!!allowed(a,next);
    }
    storeValue('scopes',deviceGrants);
    storeValue('onboarded',true);
    storeValue('phoneSetup',null);
    if(!connect.isConnected||!$('#drawer').open)return;
    $('#drawer').close();
    notice(Object.keys(phoneScopes).every(a=>deviceGrants[a])?tr('已连接手机','Phone connected'):tr('已保存你的选择。受限项目可在连接中恢复。','Saved your choices. Review limited access in Connections.'),true);
    void taskSnapshot();
  },'primary');
  box.append(actionsLine(connect,button(tr('暂时跳过','Skip for now'),'quiet',()=>{
    storeValue('phoneSetup',null);storeValue('onboarded',true);$('#drawer').close();
  })));
  body.append(box);
}
// App views may be reused after navigation. A pending phone operation belongs
// to the initiating visit and, when present, its open top-level dialog.
function phoneView(card){
  const owner=current,seq=loadSequence,hash=location.hash,dialog=card?.closest('dialog');
  return ()=>owner===current && hash===location.hash && (!owner || seq===loadSequence) &&
    (!card || (card.isConnected && (!dialog || dialog.open)));
}
// A home-screen shortcut can become interactive before the account's
// remembered grants arrive. Reuse that request without waiting for chat history.
async function scopeStatus(){
  if(!phoneSpace && deviceSnapshot)await deviceSnapshot.catch(()=>false);
  // Another device can revoke this binding while the phone stays open.
  // Refresh before relying on a grant, independently of the task badge.
  if(deviceGrants.key && !loadDevice(await api('/api/phone')))throw new Error(t('canceled'));
  return phoneRequest('status');
}
// A one-use approval belongs to this closure. Persistent approval is checked
// against OS status again before each invocation and is scoped to this account.
async function useScope(action,card,work){
  const [kind,cn,en]=phoneScopes[action];
  const active=phoneView(card);
  const run=async (remember,automatic=false)=>{
    const status=await phoneRequest('status');
    if(!active())return;
    if(automatic&&!deviceGrants[action])throw new Error(t('canceled'));
    if(!allowed(action,status))throw new Error(tr('还未取得系统权限。请在手机设置中允许后再试。','Allow access in Settings before trying again.'));
    if(remember && !deviceGrants.key)await bindPhone();
    if(!active())return;
    if(remember)rememberScope(action,true);
    await work();
  };
  const status=await scopeStatus();
  if(!active())return;
  if(deviceGrants[action] && allowed(action,status))return run(false,true);
  card.replaceChildren(element('h3','',tr(cn,en)),element('p','',tr('仅限本机，可在连接中撤销。','On this device only. Revoke in Connections.')));
  const access=phoneAccess(action,status);
  if(access==='unavailable'){
    card.replaceChildren(element('p','',tr('这台手机暂不支持该功能。','Unavailable on this phone.')));
    return;
  }
  if(needsSettings(access)){
    card.append(actionButton(tr('打开手机设置','Phone settings'),()=>phoneRequest('settings')),
      actionButton(tr('重新检查','Check again'),()=>useScope(action,card,work)));
    return;
  }
  const ask=async remember=>{
    if(!allowed(action,status))await phoneRequest('connect',{scopes:[action==='reminder'&&!iosPhone?'calendar':kind]});
    await run(remember);
  };
  const choices=actionsLine();
  let decided=false;
  function decide(callback){
    return async()=>{
      if(decided)return;
      decided=true;
      for(const b of choices.children)b.disabled=true;
      try{await callback();}catch(e){decided=false;for(const b of choices.children)b.disabled=false;throw e;}
    };
  }
  choices.append(actionButton(t('always'),decide(()=>ask(true)),'primary'),actionButton(t('once'),decide(()=>ask(false))),
    actionButton(t('connectionCancel'),decide(()=>{card.textContent=tr('已取消','Cancelled');})));
  card.append(choices);
}


function titled(title){
  const body=drawer(title);
  body.scrollTop=0;
  return body;
}
const methodsURL='/api/login-methods';
const providerName=id=>id==='google'?'Google':'GitHub';
const loginTitle=()=>tr('登录方式','Sign-in methods');
async function accountLink(endpoint,payload,mobile){
  const {url}=await api(endpoint+'/authorize','POST',{...payload,mobile});
  const target=new URL(url,location.origin);
  if(target.origin!==location.origin||target.username||target.password||target.search||target.hash||
     !/^\/auth\/link\/[a-f0-9]{64}$/.test(target.pathname))throw new Error(t('failed'));
  return target;
}
async function authorizeAccount(endpoint,payload,mobile){
  const target=await accountLink(endpoint,payload,mobile);
  if(mobile){
    const {code}=await phoneRequest('linkAccount',{path:target.pathname});
    if(!code)return false;
    await api(endpoint+'/complete','POST',{code,ticket:target.pathname.split('/').pop()});
    return true;
  }
  if(nativePhone)await phoneRequest(iosPhone?'openSafari':'openBrowser',{path:target.pathname});
  else location.assign(target);
  return false;
}
let driveLinking=false, preparedDrive;
function verifiedDrive(services){
  return services?.find(row=>row.id==='drive'&&row.account&&row.source==='oauth');
}
function driveFeedback(reason){
  const message={
    connected:tr('Google 云端硬盘已连接。','Google Drive connected.'),
    retryTap:tr('授权已准备好，请再点一次连接。','Tap Connect again to continue with Google.'),
    cancelled:tr('Google 授权已取消或未完成，请重新连接。','Google authorization was cancelled or interrupted. Try connecting again.'),
    unverified:tr('未能确认 Google 云端硬盘的连接，请刷新连接状态。','Could not verify Google Drive. Refresh your connections.'),
    drive_scope_required:tr('请重新连接，并在 Google 同意页面勾选两项云端硬盘权限。','Reconnect and allow both Drive permissions on the Google consent screen.'),
    drive_exchange_failed:tr('Google 账号验证失败，请重新连接。','Google could not verify your account. Reconnect to try again.'),
    404:tr('暂时无法连接 Google 云端硬盘。','Google Drive is currently unavailable.'),
    409:tr('账号已更改，请刷新连接状态。','The account changed. Refresh your connections.'),
    429:tr('请求过多，请稍后重试。','Too many requests. Please try again later.')
  }[reason]||tr('Google 云端硬盘授权未完成，请重试。','Google Drive authorization did not finish. Please try again.');
  const body=$('#drawer[open] #drawer-body');
  if(!body){notice(message,reason==='connected');return;}
  body.querySelector('[data-drive-feedback]')?.remove();
  const ok=reason==='connected'||reason==='retryTap';
  const note=element('p',ok?'':'inline-error',message);
  note.dataset.driveFeedback='';
  note.setAttribute('role',ok?'status':'alert');
  body.prepend(note);body.scrollTop=0;
}
async function connectDrive(event,nativeLink){
  const button=event.currentTarget;
  if(!event.isTrusted||window!==window.top||document.hidden||!button.isConnected||driveLinking)return;
  const mobile=!!iosPhone||!!nativeLink, endpoint='/api/connections/drive';
  const started=Date.now(),space=phoneSpace,original=button.textContent;
  driveLinking=true;
  ++connectionRevision;
  clearTimeout(connectionTimer);
  button.textContent=t('working');
  try{
    const ready=preparedDrive;
    preparedDrive=null;
    const target=mobile&&ready?.space===space&&ready?.expires>started?ready.target:
      await accountLink(endpoint,{expected:''},mobile);
    if(!button.isConnected||phoneSpace!==space)return;
    if(!mobile){
      if(nativePhone)return await phoneRequest('openBrowser',{path:target.pathname});
      location.assign(target);
      return;
    }
    // Native checks a fresh gesture. Keep only an unopened, session-bound
    // ticket in memory if creating it consumed most of the five-second window.
    if(Date.now()-started>4000||document.hidden){
      preparedDrive={target,space,expires:started+540000};
      return driveFeedback('retryTap');
    }
    const reply=await phoneRequest('linkAccount',{path:target.pathname}).catch(()=>null);
    if(!/^[a-f0-9]{64}$/.test(reply?.code||''))return driveFeedback('cancelled');
    await api(endpoint+'/complete','POST',{code:reply.code,ticket:target.pathname.split('/').pop()});
    const service=verifiedDrive(await api('/api/connections').catch(()=>null));
    if(!service)return driveFeedback('unverified');
    if(button.isConnected&&button.closest('dialog[open]'))serviceDetail(service,false,true);
    driveFeedback('connected');
  }catch(error){
    driveFeedback(['drive_scope_required','drive_exchange_failed'].includes(error.message)?error.message:error.status);
  }finally{
    button.textContent=original;
    driveLinking=false;
    refreshConnectionCards();
  }
}
async function loginMethods(info,warning){
  const body=titled(loginTitle());
  const back=goConnections();
  body.append(back);
  info??=await api(methodsURL);
  if(!back.isConnected)return;
  if(!info.eligible)return connectionsDrawer();
  if(warning)body.append(element('p','inline-error',warning));
  const {pending,identities,providers}=info;
  if(pending){
    const decide=async confirmed=>{
      try{await api(methodsURL+'/confirm','POST',{id:pending.id,confirmed});}
      catch(e){
        if(e.status===409)return loginMethods(null,tr('这个账号已在使用中，请换一个账号。','This account is already in use. Choose a different one.'));
        if(e.status===410)return loginMethods(null,tr('确认已过期，请重新绑定。','Confirmation expired. Please start again.'));
        throw e;
      }
      return loginMethods();
    };
    body.append(group(rowItem(providerName(pending.provider),pending.account)),
      element('p','',tr('绑定后，此账号可登录你的邮箱工作区，访问其中的应用和数据。','This account will be able to sign in and access the apps and data in your email workspace.')),
      actionsLine(actionButton(tr('确认绑定','Confirm link'),()=>decide(true),'primary'),
        actionButton(tr('取消','Cancel'),()=>decide(false))));
    return;
  }
  body.append(element('p','',tr('用以下任一账号登录，都能回到这个工作区。','Use any of these accounts to open this workspace.')));
  const methods=group(rowItem(tr('邮箱和密码','Email and password')));
  for(const entry of identities){
    const label=providerName(entry.provider)+(entry.current?tr('（当前登录）',' (current)'):'');
    methods.append(rowItem(label,entry.account,null,actionButton(tr('解绑','Unlink'),()=>verify(entry.provider,entry))));
  }
  body.append(methods);
  if(providers.length)body.append(group(...providers.map(id=>rowItem(
    tr('绑定 ','Link ')+providerName(id),'',()=>verify(id)))));
  function verify(id,entry){
    const title=(entry?tr('解绑 ','Unlink '):tr('绑定 ','Link '))+providerName(id);
    const prompt=titled(title);
    const password=element('input');
    password.type='password';password.autocomplete='current-password';password.maxLength=256;
    password.placeholder=tr('Ulemi 登录密码','Ulemi password');
    password.setAttribute('aria-label',password.placeholder);
    prompt.append(actionButton('‹ '+loginTitle(),()=>loginMethods()));
    if(entry)prompt.append(group(rowItem(providerName(id),entry.account)));
    if(entry?.current)prompt.append(element('p','',tr('解绑后，这台设备会退出登录。','Unlinking will sign you out on this device.')));
    else if(!entry)prompt.append(element('p','',tr('先验证 Ulemi 密码，再选择要绑定的账号。','Verify your Ulemi password, then choose the account to link.')));
    const next=actionButton(entry?tr('确认解绑','Unlink account'):tr('继续','Continue'),async()=>{
      const value=password.value;
      if(!value)return password.focus();
      password.value='';
      try{
        if(entry){
          await api(methodsURL+'/revoke','POST',{id:entry.id,password:value});
          if(entry.current){
            if(nativePhone)return phoneRequest('signOut');
            return location.replace('/login');
          }
        }else if(!await authorizeAccount(methodsURL+'/'+id,{password:value},nativePhone))return;
      }catch(e){
        if(e.status===403)throw new Error(tr('Ulemi 密码不正确，请重试。','Incorrect Ulemi password. Try again.'));
        if(e.status===429)throw new Error(tr('尝试次数过多，请稍后再试。','Too many attempts. Try again later.'));
        throw e;
      }
      if(password.isConnected&&$('#drawer').open)await loginMethods();
    },'primary');
    password.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();next.click();}};
    prompt.append(password,next);
    password.focus();
  }
}

function goConnections(){return actionButton('‹ '+t('connections'),connectionsDrawer);}
function signInDevice(title){
  const body=titled(title), drawer=$('#drawer'), space=phoneSpace;
  const code=element('h2');
  code.setAttribute('aria-live','polite');
  let expiry;
  function clear(){
    clearTimeout(expiry);
    code.textContent='';
    code.remove();
    drawer.removeEventListener('close',clear);
    document.removeEventListener('visibilitychange',clear);
    window.removeEventListener('pagehide',clear);
  }
  const issue=actionButton(tr('生成登录码','Generate sign-in code'),async event=>{
    if(!event.isTrusted||window!==window.top||document.hidden||!drawer.open||space!==phoneSpace)return;
    const until=Date.now()+180000;
    code.textContent='';
    body.append(code);
    drawer.addEventListener('close',clear);
    document.addEventListener('visibilitychange',clear);
    window.addEventListener('pagehide',clear);
    try{
      const data=await api(methodsURL+'/device','POST',{});
      if(!code.isConnected||document.hidden||!drawer.open||space!==phoneSpace||Date.now()>=until)return clear();
      code.textContent=data.code;
      expiry=setTimeout(clear,until-Date.now());
    }catch(e){clear();throw e;}
  },'primary');
  const back=goConnections();
  back.addEventListener('click',clear);
  body.append(back,element('p','',tr(
    '在另一台设备打开 Ulemi，选择「工作区登录」或「使用登录码或工作区密码」。登录码只能使用一次，3 分钟内有效。请勿发给他人。',
    'In Ulemi on your other device, choose “Workspace sign-in” or “Use a login code or workspace password”. The code works once for 3 minutes. Never share it.')),issue);
}
async function connectionsDrawer(){
  const body=titled('connections');
  const loading=element('p','',t('working'));body.append(loading);
  const [services,servers,status,info,methods]=await Promise.all([
    api('/api/connections'),api('/api/mcp'),readDeviceStatus(2500),api('/api/phone'),
    api(methodsURL).catch(()=>null)
  ]).catch(e=>{loading.textContent=e.message;return [];});
  if(!info||!loading.isConnected)return;
  loading.remove();loadDevice(info);
  refreshConnectionCards();
  if (nativePhone){
    const local=group(rowItem(tr('这台手机','This phone'),deviceGrants.key?tr('查看或撤销权限','Review or revoke access'):t('navPhone'),()=>phoneDetails(status)));
    if(status?.biometricAvailable || status?.biometricEnabled){
      const name=status.biometricName || tr('生物识别','biometrics');
      const enabled=status.biometricEnabled;
      const toggle=actionButton(enabled?tr('关闭','Turn off'):tr('开启','Enable'),async()=>{
        await phoneRequest('biometric',{enabled:!enabled});
        if(drawerMode==='connections')await connectionsDrawer();
      });
      toggle.id='biometric-toggle';
      toggle.setAttribute('aria-pressed',String(enabled));
      toggle.setAttribute('aria-label',tr(name+'解锁','Unlock with '+name));
      local.append(rowItem(tr(name+'解锁','Unlock with '+name),tr('仅限这台手机','On this phone only'),null,toggle));
    }
    if (iosPhone)local.append(rowItem(tr('设备与传感器','Devices & sensors'),'',()=>phoneRequest('devices')),
      rowItem(tr('图片工具','Image tools'),'',()=>phoneRequest('images')));
    body.append(local);
  }
  if(methods){
    const login=group();
    if(methods.eligible)login.append(rowItem(loginTitle(),tr('绑定或解绑账号','Link or unlink accounts'),()=>loginMethods(methods)));
    const title=tr('在另一台设备登录','Sign in on another device');
    login.append(rowItem(title,'',()=>signInDevice(title)));
    body.append(login);
  }
  const others=info.devices.filter(d=>d.id!==boundId());
  if (others.length){
    const phones=group();
    for(const d of others)phones.append(rowItem(d.platform+'  '+d.id.slice(-4),tr('将草稿传到手机','Send a draft to this phone'),()=>handoff(d)));
    body.append(phones);
  }
  const on=group(),off=group();
  for(const r of services){
    if(!r.account&&!r.available?.length&&!r.oauth)continue;
    (r.account?on:off).append(rowItem(t('service_'+r.id),r.account,()=>serviceDetail(r,false,status?.nativeLink)));
  }
  for(const r of servers){
    if(r.local)continue;
    if(r.id==='github')r.label=tr('GitHub 只读','GitHub read only');
    if(r.id==='feishu')r.label=tr('飞书','Feishu');
    (r.enabled?on:off).append(rowItem(r.label, r.permissions?.length?t('always'):'',()=>serviceDetail(r,true)));
  }
  if(on.childElementCount)body.append(element('h3','',tr('已连接','Connected')),on);
  if(off.childElementCount)body.append(element('h3','',tr('可用','Available')),off);
  if(!body.childElementCount)body.append(element('p','',t('connectionEmpty')));
  return services;
}
function lastUse(at){
  return at?tr('上次使用 ','Last used ')+new Date(at).toLocaleString(locale,{dateStyle:'medium',timeStyle:'short'}):'';
}
function serviceDetail(r,external,nativeLink){
  const body=titled(external?r.label:t('service_'+r.id)),linked=external?r.enabled:!!r.account;
  body.append(goConnections());
  const endpoint=(external?'/api/mcp/':'/api/connections/')+encodeURIComponent(r.id);
  const update=async payload=>{await api(endpoint,'PUT',payload);await connectionsDrawer();};
  if(linked){
    body.append(element('p','',r.account||tr('已连接','Connected')));
    if(r.last_used)body.append(element('small','',lastUse(r.last_used)));
    for(const rule of r.permissions||[]){
      const revoke=actionButton(tr('撤销','Revoke'),async()=>{
        await api('/api/permissions/'+encodeURIComponent(rule.id),'DELETE');
        await connectionsDrawer();
      });
      body.append(group(rowItem(rule.scope||t(rule.name),lastUse(rule.last_used),null,revoke)));
    }
    body.append(actionButton(tr('断开连接','Disconnect'),()=>update(external?{enabled:false,expected:r.revision}:{account:'',expected:r.account})));
  }else if(external){
    const token=element('input');
    if(r.user_token){
      token.type='password';token.autocomplete='off';token.spellcheck=false;
      token.placeholder=tr('访问令牌','Access token');token.setAttribute('aria-label',token.placeholder);
      body.append(element('p','',/notion/i.test(r.label)?tr('使用 Notion 商业版或企业版工作区的 MCP 令牌。','Use your Notion workspace MCP token.'):
        /github/i.test(r.label)?tr('仅用于读取 GitHub。请使用只读令牌。','Use a read-only GitHub token.'):
        tr('请使用该服务为你签发的令牌。','Use a token issued to you by this service.')),token);
    }
    body.append(actionButton(tr('连接','Connect'),async()=>{
      const key=token.value.trim();
      if(r.user_token&&!key)return token.focus();
      token.value='';
      await update({enabled:true,expected:r.revision,token:r.user_token?key:undefined});
    },'primary'));
  }else{
    if(r.oauth){
      body.append(element('p','',r.oauth==='github'?tr('GitHub 会请求仓库读写权限。发布内容需要单独确认。','GitHub requests repository access. Publishing requires separate confirmation.'):
        tr('在 Google 核对当前服务需要的权限。','Review permissions for this service with Google.')));
      body.append(actionButton(tr('登录并连接','Sign in to connect'),async event=>{
        if(r.id==='drive')return connectDrive(event,nativeLink);
        if(await authorizeAccount(endpoint,{expected:''},!!nativeLink) && body.isConnected && $('#drawer').open)
          await connectionsDrawer();
      },'primary'));
    }
    if(r.available?.length)body.append(group(...r.available.map(account=>rowItem(account,tr('使用此账号','Use this account'),()=>update({account,expected:''})))));
  }
  if(r.tools?.length){
    const info=element('details','connection-tools');
    info.append(element('summary','',tr('允许的操作','Supported actions')));
    const list=element('ul');
    for (const tool of r.tools)list.append(element('li','',external?(tool.title||tool.name):t(tool.name)));
    info.append(list);body.append(info);
  }
}
async function phoneDetails(status){
  const body=titled(tr('这台手机','This phone')),back=goConnections();
  body.append(back);
  if(!status)status=await phoneRequest('status');
  if(!back.isConnected||!$('#drawer').open)return;
  const scopes=group(),usage=storedValue('phoneUsage',{});
  for(const [action,[kind,cn,en]] of Object.entries(phoneScopes)){
    const active=allowed(action,status)&&deviceGrants[action];
    const access=phoneAccess(action,status);
    if(access==='unavailable'){
      scopes.append(rowItem(tr(cn,en),tr('暂不可用','Unavailable')));
      continue;
    }
    const label=active?t('always'):allowed(action,status)?tr('每次询问','Ask each time'):tr('未授权','Not granted');
    const change=needsSettings(access)?actionButton(tr('去设置','Settings'),()=>phoneRequest('settings')):
      actionButton(active?tr('撤销','Revoke'):t('always'),async()=>{
      if(active)rememberScope(action,false);
      else{
        if(!allowed(action,status)) status=await phoneRequest('connect',{scopes:[action==='reminder'&&!iosPhone?'calendar':kind]});
        if(!allowed(action,status))throw new Error(tr('请在手机设置中允许访问。','Allow access in Settings.'));
        if(!deviceGrants.key)await bindPhone();
        rememberScope(action,true);
      }
      await phoneDetails(status);
    });
    scopes.append(rowItem(tr(cn,en),[label,lastUse(usage[action])].filter(Boolean).join('  '),null,change));
  }
  for(const [action,cn,en] of [['sms','短信草稿','Text drafts'],['maps','地图','Maps'],['share','系统分享','Share sheet']]){
    if(usage[action])scopes.append(rowItem(tr(cn,en),lastUse(usage[action])));
  }
  body.append(scopes);
  if(!deviceGrants.key)body.append(actionButton(t('navPhone'),welcomePhone,'primary'));
  body.append(actionButton(tr('系统权限设置','System permissions'),()=>phoneRequest('settings')));
  if(deviceGrants.key)body.append(actionButton(tr('断开这台手机','Disconnect this phone'),async()=>{
    await cloudPhone('unbind',{id:boundId()});
    deviceGrants={};storeValue('scopes',{});storeValue('phoneSetup',null);await connectionsDrawer();
  }));
}
function handoff(d,initial=''){
  const body=titled(tr('传到手机','Send to phone')),text=element('textarea');
  text.value=initial;text.maxLength=1024;text.rows=4;
  text.placeholder=tr('输入发给手机的草稿','Enter a draft for your phone');text.setAttribute('aria-label',text.placeholder);
  const id=requestId();
  body.append(element('p','',tr('在手机的任务中打开。24 小时内有效，操作由手机执行。','Open in Tasks on your phone within 24 hours. Actions run on that phone.')),text,
    actionButton(tr('传到 ','Send to ')+d.platform,async()=>{
      if(!text.value.trim())return text.focus();
      await cloudPhone('send',{id,device:d.id,text:text.value.trim()});
      await tasksDrawer();
    },'primary'),actionButton(tr('断开此设备','Disconnect device'),async()=>{
      if(!confirm(tr('断开后，该设备的未取草稿会删除。','Disconnect and remove unclaimed drafts?')))return;
      await cloudPhone('unbind',{id:d.id});await connectionsDrawer();
    }));
}
async function tasksDrawer(){
  const body=titled('navTasks'), loading=element('p','',t('working'));
  body.append(loading);
  const loaded=await taskSnapshot();
  if(!loading.isConnected)return;
  if(!loaded){loading.textContent=t('requestFailed');body.append(actionButton(tr('重试','Retry'),tasksDrawer));return;}
  loading.remove();
  const pendingList=group();
  for(const d of deviceInfo.drafts){
    const mine=d.device===boundId();
    const ctl=actionButton(mine?tr('打开','Open'):tr('撤回','Withdraw'),async()=>{
      if(!mine){await cloudPhone('cancel',{id:d.id});return tasksDrawer();}
      if(goal.value.trim())throw new Error(tr('请先保存当前输入框的内容。','Save your current draft first.'));
      const result=await cloudPhone('claim',{key:deviceGrants.key,id:d.id});
      $('#drawer').close();receiveText(result.text);
      void taskSnapshot();
    });
    pendingList.append(rowItem(mine?tr('来自其他设备的草稿','Incoming draft'):tr('等待手机打开','Waiting for phone'),new Date(d.at).toLocaleString(locale),null,ctl));
  }
  for(const task of pendingTools){
    pendingList.append(rowItem(task.prompt,task.scope||task.title||t(task.name),async()=>{
      showHome();
      const existing=Array.from(turns.children).find(n=>n.dataset.id===task.id);
      if(existing)existing.remove();
      void askDesk('',task.id);
    }));
  }
  if(pendingList.childElementCount)body.append(element('h3','',tr('待处理','Pending')),pendingList);
  if(taskRows.length){
    const timers=group();
    for (const s of taskRows){
      const when=ms=>new Date(ms).toLocaleString(locale,{timeZone:s.time_zone||timeZone(),month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
      const next=s.stale?t('changed'):s.enabled?t('next')+' '+when(s.next_at):t('paused');
      const status=paperFailed(s) ? tr('上次检索未完成','Last search incomplete')+'  '+next :
        s.last_checked_at && !s.enabled ? next+'  '+tr('上次检查 ','Last checked ')+when(s.last_checked_at) : next;
      const line=rowItem(s.topic||s.title||s.prompt,status,()=>taskDetails(s),unseen(s)?tr('有新结果','New results'):'›');
      timers.append(line);
    }
    body.append(element('h3','',t('schedules')),timers);
  }
  if(!body.childElementCount)body.append(element('p','',tr('暂无待处理的任务。','No pending tasks.')));
  body.append(actionButton(tr('定期查论文','Track papers'),()=>watchEditor('')));
}
function paperFailed(s){
  return s.topic && ['failed','interrupted'].includes(s.last_status);
}
function paperRetry(controls,s){
  if(!paperFailed(s)||!s.can_retry||!s.enabled||s.stale)return;
  const label=tr('重新检索','Retry search');
  controls.append(actionButton(label,async event=>{
    const control=event.currentTarget, active=()=>control.isConnected && $('#drawer').open;
    const path='/api/apps/'+s.app_id+'/schedules';
    control.textContent=tr('检索中…','Searching…');
    let row;
    try{
      row=await api(path+'/'+s.id+'/retry','POST',{slot:s.last_at});
      row=await refreshSchedule(path,row,active);
    }catch(error){
      if(!active())return;
      // The request may already have arrived. Re-read before offering another attempt.
      const rows=await api(path).catch(()=>null);
      if(!active())return;
      if(!rows){
        control.textContent=label;
        throw error;
      }
      row=rows.find(item=>item.id===s.id);
      if(!row||row.stale||!row.enabled||row.last_at!==s.last_at)return tasksDrawer();
      if(row.can_retry){
        control.textContent=label;
        throw error;
      }
    }
    if(active())return taskDetails(row);
  }));
}
async function taskDetails(s){
  const body=titled(s.topic||s.title||s.prompt);
  const path='/api/apps/'+s.app_id+'/schedules/'+s.id;
  const when=ms=>new Date(ms).toLocaleString(locale,{timeZone:s.time_zone||timeZone()});
  const schedule=s.topic?tr('论文追踪','Paper watch'):s.prompt;
  const status=s.stale?t('changed'):s.enabled?t('next')+' '+when(s.next_at):t('paused');
  body.append(actionButton('‹ '+t('navTasks'),tasksDrawer),
    element('p','',[schedule,t(intervals[s.interval_ms]||'schedule'),s.time_zone].filter(Boolean).join('  ')),
    element('p','',status));
  const controls=actionsLine(actionButton(tr('打开应用','Open app'),()=>{$('#drawer').close();openPinnedApp(s.app_id);},'primary'));
  paperRetry(controls,s);
  if(!s.stale)controls.append(actionButton(t(s.enabled?'pause':'resume'),async()=>{await api(path,'PUT',{enabled:!s.enabled});await tasksDrawer();}));
  controls.append(actionButton(t('remove'),async()=>{
    if(!confirm(tr('删除这条任务？','Remove this schedule?')))return;
    await api(path,'DELETE');await tasksDrawer();
  }));
  body.append(controls);
  if(!s.last_at)return;
  const check=s.topic?tr('上次检查','Last checked'):t('last');
  let statusLine=check+' '+when(s.last_checked_at||s.last_at);
  if(paperFailed(s))statusLine+='  '+tr('本次检索未完成','Search incomplete');
  else if(s.topic && ['running','queued'].includes(s.last_status))statusLine+='  '+tr('检索中…','Searching…');
  else if(s.last_status!=='done')statusLine+='  '+(s.summary||t(s.last_status));
  else if(s.topic&&!s.new_items)statusLine+='  '+tr('没有新增论文','No new papers');
  body.append(element('p','',statusLine));
  const batch=s.batch;
  if(!batch)return;
  if(s.topic || batch.slot!==s.last_at){
    const label=s.topic?tr(batch.items+' 篇论文',batch.items+' '+(batch.items===1?'paper':'papers')):tr('运行结果','Results');
    body.append(element('h3','',label+(batch.slot!==s.last_at?'  '+when(batch.at):'')));
  }
  const details=element('div','receipt');body.append(details);
  const row=await api('/api/apps/'+s.app_id+'/runs/'+batch.job_id);
  if(!details.isConnected||!$('#drawer').open)return;
  if(s.topic && row.sources?.length){
    const lines=row.answer.split('\n');
    for(const source of row.sources){
      const title=element('strong'),caption=element('span'),item=element('div','personal-row');
      title.append(sourceLink(source.url,source.title));
      caption.append(title);
      const reason=plannerApi.paperReason(s.topic,source.title);
      if(reason)caption.append(element('small','',reason));
      const info=lines[lines.indexOf(source.url)-2];
      if(/^\d{4}-\d{2}-\d{2}/.test(info))caption.append(element('small','',info.trim()));
      item.append(caption);details.append(item);
    }
  }else renderAnswer(details,row);
  if(!unseen(s)||document.hidden)return;
  const next=await api(path+'/read','PUT',{slot:batch.slot});
  const index=taskRows.findIndex(row=>row.app_id===s.app_id&&row.id===s.id);
  if(index>=0)taskRows[index]=next;
  hideTaskBrief(batch.at);
  taskBadge();
  if(details.isConnected && unseen(next))body.append(actionButton(tr('查看另一批未读结果','View another unread result'),()=>taskDetails(next)));
}
function formInput(parent,title,value='',type='text'){
  const label=element('label','field',title),input=element(type==='textarea'?'textarea':'input');
  if(type!=='textarea')input.type=type;
  input.value=value;input.setAttribute('aria-label',title);
  label.append(input);parent.append(label);return input;
}
function localStamp(d){return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
async function watchEditor(initial,hour=8,minute=0){
  const body=titled(tr('定期查论文','Track papers'));
  const topic=formInput(body,tr('追踪主题','Topic'),initial);
  topic.maxLength=120;
  const next=new Date();next.setHours(hour,minute,0,0);
  if(+next<Date.now())next.setDate(next.getDate()+1);
  const zone=timeZone();
  const clock=formInput(body,tr('每天','Every day')+' ('+zone+')',localStamp(next).slice(-5),'time');
  body.append(element('p','',tr('将主题发送到 Crossref。每条追踪独立保存，只标记有新论文的结果。','Sends the topic to Crossref. Each search is independent. Only new papers are flagged.')));
  const id=requestId();
  body.append(actionButton(tr('确认追踪','Start tracking'),async()=>{
    if(!topic.value.trim())return topic.focus();
    if(!clock.value)return clock.focus();
    const date=new Date(),[h,m]=clock.value.split(':').map(Number);
    if(timeZone()!==zone)return watchEditor(topic.value,h,m);
    date.setHours(h,m,0,0);if(+date<=Date.now())date.setDate(date.getDate()+1);
    const ticket=await api('/api/library/paper-watch/open','POST',{locale,request_id:id});
    await listen(ticket.job_id);
    const app=await api('/api/apps/'+ticket.app_id);
    await api('/api/apps/'+ticket.app_id+'/schedules','POST',{request_id:id,expected_version:app.version,action:'watch',topic:topic.value.trim(),time_zone:zone,confirmed:true,first_at:+date,interval_ms:86400000});
    await refreshGallery();await tasksDrawer();
  },'primary'));
}


function scopedCard(title){
  const body=titled(title),box=element('section','personal-card');body.append(box);return box;
}
// A generated app can open a fixed phone workflow, never call native RPCs.
// Content and choices stay in this document, including the result of searches.
const phoneFields={
  'calendar.list':{day:10,days:7},'calendar.add':{title:256,start:35,minutes:480,location:512},
  'contacts.find':{name:80},sms:{name:80,phone:48,body:4000},
  reminder:{title:256,start:35},maps:{query:512},share:{text:24000}
};
function openPhoneAction(action,args){
  const invalid=()=>{throw new Error(t('unknown'));};
  if(!Object.hasOwn(phoneFields,action)||!args||Object.getPrototypeOf(args)!==Object.prototype)invalid();
  const fields=phoneFields[action];
  for(const [key,value] of Object.entries(args)){
    if(!Object.hasOwn(fields,key))invalid();
    if(key==='minutes'||key==='days'){
      if(!Number.isInteger(value)||value<1||value>fields[key])invalid();
    }else if(typeof value!=='string'||value.length>fields[key]||value.includes('\0'))invalid();
  }
  if(args.phone&&(args.name||!/^\+?[0-9][0-9 ()-]{0,39}$/.test(args.phone)))invalid();
  const date=value=>new Date(value+'T00:00');
  if(args.day!==undefined&&(!/^\d{4}-\d{2}-\d{2}$/.test(args.day)||localStamp(date(args.day)).slice(0,10)!==args.day))invalid();
  if(args.start!==undefined&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.test(args.start)||
    !Number.isFinite(Date.parse(args.start))||localStamp(date(args.start.slice(0,10))).slice(0,10)!==args.start.slice(0,10)))invalid();
  if(!nativePhone){
    const label={
      'calendar.list':tr('查手机日历','Check phone calendar'),'calendar.add':tr('添加手机日程','Add phone event'),
      'contacts.find':tr('查找联系人','Find contact'),sms:tr('写短信','Draft text'),
      reminder:tr('提醒我','Remind me'),maps:tr('打开地图','Open maps'),share:tr('分享','Share')
    }[action];
    const draft=[label,Object.values(args).join(' ')].join(' ').trim().slice(0,1024);
    return phoneHandoff(scopedCard(tr('发送到手机','Send to phone')),draft);
  }
  switch(action){
    case 'calendar.list':
      return calendarToday('',args.day?date(args.day):0,args.days);
    case 'calendar.add':
    case 'reminder':
      return eventEditor(action,args.title,args.start?new Date(args.start):undefined,args.minutes,{location:args.location});
    case 'contacts.find':
      return contactEditor(args.name,'',undefined,false);
    case 'sms':
      return args.name?contactEditor(args.name,args.body,undefined,false):smsEditor(args.phone,args.body);
    case 'maps':
      return mapEditor(args.query);
    case 'share':{
      const body=titled(tr('分享','Share'));
      const content=formInput(body,tr('内容','Text'),args.text,'textarea');
      content.maxLength=24000;
      body.append(actionButton(tr('打开分享菜单','Open share sheet'),()=>{
        if(!content.value.trim())return content.focus();
        return phoneRequest('share',{text:content.value});
      },'primary'));
    }
  }
}
function phoneHandoff(card,text){
  const devices=deviceInfo.devices;
  card.append(element('p','',devices.length?tr('选择接收草稿的手机。','Choose a phone to receive the draft.'):tr('在手机上打开 Ulemi，选择“连接手机”。','Open Ulemi on your phone and choose Connect phone.')));
  for(const d of devices)card.append(actionButton(d.platform+' '+d.id.slice(-4),()=>handoff(d,text),'primary'));
}
function eventTime({start,end}){
  const format=new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const from=new Date(start),to=new Date(end);
  return to>from && format.formatRange?format.formatRange(from,to):format.format(from);
}
function eventEditor(action,initial='',at,minutes=30,{resume,backLabel=tr('返回短信草稿','Back to draft'),location=''}={}){
  const reminder=action==='reminder';
  const body=titled(reminder?tr('添加提醒','Add reminder'):tr('添加日程','Add an event'));
  const name=formInput(body,tr('名称','Title'),initial);
  const when=formInput(body,tr('时间','When'),localStamp(at||new Date(Date.now()+3600000)),'datetime-local');
  const end=reminder?null:formInput(body,tr('结束时间','End'),localStamp(new Date(Date.parse(when.value)+minutes*60000)),'datetime-local');
  when.onchange=()=>{if(end && when.value)end.value=localStamp(new Date(Date.parse(when.value)+minutes*60000));};
  const place=reminder?null:formInput(body,tr('地点（选填）','Location (optional)'),location);
  const back=resume&&actionButton(backLabel,()=>resume());
  body.append(actionButton(tr('保存到手机','Save on phone'),async()=>{
    if(!name.value.trim())return name.focus();
    if(!when.value||!Number.isFinite(Date.parse(when.value)))return when.focus();
    if(end&&(!end.value||end.value<=when.value))throw new Error(tr('结束时间需要晚于开始时间。','End must be later than start.'));
    const payload={title:name.value.trim(),start:new Date(when.value).toISOString()};
    if(end){payload.end=new Date(end.value).toISOString();payload.location=place.value.trim();}
    const card=scopedCard(reminder?tr('提醒','Reminder'):tr('手机日历','Phone calendar'));
    try{
      await useScope(action,card,async()=>{
        if(!card.isConnected||!$('#drawer').open)return;
        if(back)back.disabled=true;
        try{await saveAppointment(action,payload,card);}
        finally{if(back)back.disabled=false;}
        if(!card.isConnected||!$('#drawer').open)return;
        if(resume)return resume(payload);
        card.replaceChildren(element('h3','',reminder?tr('已添加提醒','Reminder added'):tr('已加入日历','Event saved')),
          element('p','',payload.title+'  '+eventTime(payload)));
        const done=actionButton(tr('完成','Done'),()=>$('#drawer').close());
        card.append(done);
        if(!reminder)card.append(actionButton(tr('写短信告知','Write a text'),()=>smsEditor('',payload.title+' '+eventTime(payload))));
      });
    }catch(e){card.textContent=e.message;}
    // Permission prompts replace their own contents on denial and recheck.
    if(back && card.isConnected)card.after(back);
  },'primary'));
  if(back)body.append(back);
}
async function calendarToday(prompt,day=0,days=1){
  const card=localTurn(prompt),active=phoneView(card);
  card.textContent=t('working');
  const start=day instanceof Date?new Date(day):new Date();
  start.setHours(0,0,0,0);
  if(typeof day==='number')start.setDate(start.getDate()+day);
  const end=new Date(start);end.setDate(end.getDate()+days);
  await useScope('calendar.list',card,async()=>{
    const events=await phoneRequest('calendar.list',{start:start.toISOString(),end:end.toISOString()});
    if(!active())return;
    card.replaceChildren(element('h3','',start.toLocaleDateString(locale,{month:'short',day:'numeric',weekday:'short'})));
    if(!events.length)card.append(element('p','',tr('这段时间没有安排。','No events during this time.')));
    else card.append(group(...events.map(e=>rowItem(e.title,[eventTime(e),e.location].filter(Boolean).join('  '),
      e.location?()=>mapEditor(e.location):null))));
    card.append(actionsLine(actionButton(tr('添加日程','Add event'),()=>eventEditor('calendar.add','',new Date(start.getTime()+10*3600000))),
      actionButton(tr('写短信','Write a text'),()=>smsEditor())));
    if(!current)turns.scrollTop=turns.scrollHeight;
  }).catch(e=>{card.textContent=e.message;});
}
function mapEditor(initial=''){
  const body=titled(tr('地图','Maps')),query=formInput(body,tr('地点','Place'),initial);
  body.append(actionButton(tr('在地图中打开','Open in Maps'),async()=>{
    if(!query.value.trim())return query.focus();
    await phoneRequest('maps',{query:query.value.trim()});
  },'primary'));
}
function contactEditor(initial='',message='',plan,autoSearch=true){
  const body=titled(tr('查找联系人','Find a contact'));
  const name=formInput(body,tr('姓名','Name'),initial);
  const result=element('section','personal-card');result.hidden=true;
  const search=actionButton(tr('查找','Search'),async()=>{
    const value=name.value.trim();
    if(!value)return name.focus();
    result.hidden=false;
    await useScope('contacts.find',result,async()=>{
      const matches=await phoneRequest('contacts.find',{name:value});
      if(!result.isConnected || !$('#drawer').open || name.value.trim()!==value)return;
      result.replaceChildren();
      if(plan&&value!==initial)plan.auto=false;
      if(!matches.length)result.append(element('p','',tr('没有找到匹配的联系人。','No matching contacts.')));
      if(matches.length===1 && message)return smsEditor(matches[0].phone,message,matches[0].name,plan);
      for(const person of matches){
        result.append(rowItem(person.name,person.phone,()=>smsEditor(person.phone,message,person.name,plan)));
      }
    });
  },'primary');
  body.append(actionsLine(search,actionButton(tr('手动填写号码','Type a number'),()=>smsEditor('',message,'',plan))),result);
  if(initial&&autoSearch)search.click();
}
function reviewMeeting(plan,resume,backLabel){
  return actionButton(tr('核对日程','Review event'),()=>{
    eventEditor('calendar.add',plan.title,plan.start,plan.minutes,{backLabel,resume:saved=>{
      if(saved)markSaved(plan,saved);
      return resume(saved);
    }});
  });
}
function smsReceipt(label,plan){
  const body=titled(tr('短信','Messages'));
  body.append(element('p','',label));
  if(!plan)return;
  body.append(element('p','',plan.summary));
  if(!plan.saved)body.append(reviewMeeting(plan,()=>smsReceipt(label,plan),tr('返回短信结果','Back to message status')));
}
async function smsEditor(phone='',message='',name='',plan){
  const body=titled(tr('短信草稿','Draft text'));
  if(plan){
    const state=element('p','',plan.summary);
    body.append(state);
    // Only the first entry with a resolved recipient may save automatically.
    // Manual entry and returning from review must never consume a pending write.
    const auto=plan.auto && phone;
    plan.auto=false;
    if(auto){
      state.textContent=t('working');
      await savePlan(plan,state);
      if(!state.isConnected||!$('#drawer').open)return;
      state.textContent=plan.summary;
    }
  }
  const number=formInput(body,name||tr('收件人号码','Phone number'),phone,'tel');
  const note=formInput(body,tr('内容','Message'),message,'textarea');
  note.rows=4;note.maxLength=4000;
  body.append(element('p','',tr('请在系统短信里核对并发送。','Review and send in Messages.')));
  const open=actionButton(tr('打开短信','Open Messages'),async()=>{
    if(!note.value.trim())return note.focus();
    const res=await phoneRequest('sms',{phone:number.value.trim(),body:note.value});
    if(!open.isConnected||!$('#drawer').open)return;
    const label={
      opened:tr('已打开短信编辑器，请在手机上确认。','Opened Messages. Review on your phone.'),
      sent:tr('短信已发送。','Message sent.'),cancelled:tr('已取消发送，草稿仍保留。','Cancelled. The draft is still here.'),saved:tr('已存入系统草稿。','Saved to drafts.')
    }[res.status];
    if(res.status==='sent'||res.status==='saved')return smsReceipt(label,plan);
    result.textContent=label||tr('未确认发送结果。','Delivery not confirmed.');
  },'primary');
  const result=element('p');
  body.append(actionsLine(open,actionButton(tr('选联系人','Choose contact'),()=>contactEditor('',note.value,plan))),result);
  if(plan&&!plan.saved)body.append(reviewMeeting(plan,saved=>{
    let text=note.value;
    if(saved&&text===plan.draft)text=invite(new Date(saved.start),(Date.parse(saved.end)-Date.parse(saved.start))/60000);
    return smsEditor(number.value,text,name,plan);
  }));
}

// The native receipt ledger survives a reload. Key retries by the normalized
// local event, never by the prompt, the recipient's number or a random turn.
const appointmentWrites=new Map();
async function saveAppointment(action,event,card){
  const active=phoneView(card);
  const fields=[phoneSpace,action,event.title,event.start,event.end,event.location||''];
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(fields)));
  if(!active())throw new Error(t('canceled'));
  const key=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  if(appointmentWrites.has(key))return appointmentWrites.get(key);
  const write=phoneRequest(action,{...event,requestId:key}).then(receipt=>{
    if(!receipt?.id)throw new Error(tr('没有收到保存回执，请检查手机。','No save receipt. Check your phone.'));
  }).catch(error=>{appointmentWrites.delete(key);throw error;});
  if(appointmentWrites.size>=32)appointmentWrites.delete(appointmentWrites.keys().next().value);
  appointmentWrites.set(key,write);
  return write;
}
function markSaved(plan,event){
  plan.saved=true;
  plan.summary=tr('已加入日历 ','Event saved ')+event.title+' '+new Date(event.start).toLocaleString(locale);
}
async function savePlan(plan,card){
  const active=phoneView(card);
  const event={title:plan.title,start:plan.start.toISOString(),end:new Date(+plan.start+plan.minutes*60000).toISOString()};
  try{
    const state=await scopeStatus();
    if(!active())return;
    if(!deviceGrants['calendar.add']||!allowed('calendar.add',state)){
      plan.summary=tr('尚未写入日历，可手动核对。','Not added to Calendar. Review the event to continue.');
      return;
    }
    await saveAppointment('calendar.add',event,card);
    markSaved(plan,event);
  }catch(e){plan.summary=e.message;}
}

function clockNumber(s){
  if(!s)return 0;
  if(/^\d+$/.test(s))return Number(s);
  const value=c=>'零一二三四五六七八九'.indexOf(c);
  const [tens,ones]=s.replace('两','二').replace(/^零(?=.)/,'').split('十');
  return ones===undefined?value(tens):(tens?value(tens):1)*10+(ones?value(ones):0);
}
function parseHour(text){
  const m=text.replace(/(?:周|星期|礼拜)[一二三四五六日天]/g,' ').match(/(?:上午|下午|晚上|中午|早上|早晨|凌晨|傍晚)?\s*(\d{1,2}|[零一二两三四五六七八九十]{1,3})(?:[：:](\d{2})|[点时](半|一刻|三刻|\d{1,2}|[零一二两三四五六七八九十]{1,3})?分?|(?=\s*[ap]m\b))(?:\s*[ap]m\b)?/i);
  if(!m)return;
  let hour=clockNumber(m[1]);
  const minute=({半:30,一刻:15,三刻:45})[m[3]]??clockNumber(m[2]||m[3]);
  if(hour<0||hour>23||minute<0||minute>59)return;
  if(hour<12&&(/下午|晚上|中午|傍晚|pm/i.test(m[0])||/今晚|tonight/i.test(text)))hour+=12;
  if(hour===12&&/凌晨|am/i.test(m[0]))hour=0;
  return {hour,minute,match:m[0].trim(),clear:hour>12||hour===0||/明早|今晚|tonight/i.test(text)||/上午|下午|晚上|中午|早上|早晨|凌晨|傍晚|[ap]m|[：:]/i.test(m[0])};
}
function phoneDay(text){
  const d=text.match(/后天|明天|今天|今晚|明早|(?:下|本|这)?(?:周|星期|礼拜)[一二三四五六日天]|\b(?:day after tomorrow|tomorrow|today|tonight|(?:next |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i);
  if(!d)return;
  const match=d[0].toLowerCase(),today=new Date().getDay()||7;
  if(/后天|after tomorrow/.test(match))return {match:d[0],day:2};
  if(/明|tomorrow/.test(match))return {match:d[0],day:1};
  if(/今天|今晚|today|tonight/.test(match))return {match:d[0],day:0};
  const weekday='一二三四五六日'.indexOf(match.slice(-1).replace('天','日'))+1 ||
    ['mon','tue','wed','thu','fri','sat','sun'].indexOf(match.split(' ').pop().slice(0,3))+1;
  const day=weekday-today+(/^(下|next)/.test(match)||weekday<today?7:0);
  return {match:d[0],day};
}
function invite(start,minutes,period=''){
  const day=start.toLocaleDateString(locale,{month:'short',day:'numeric',weekday:'short'});
  const when=period||start.toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'});
  return tr(day+' '+when+'方便聊'+(minutes===30?'半小时':minutes+'分钟')+'吗？',
    'Would you have '+minutes+' minutes to meet on '+day+(period?' '+when:' at '+when)+'?');
}
function eventTitle(text,day='',clock='',duration=''){
  for(const word of [day,clock,duration]){
    if(!word)continue;
    const i=text.indexOf(word);
    if(i>=0)text=text.slice(0,i).replace(/\b(?:on|at|for)\s*$/i,'')+' '+text.slice(i+word.length);
  }
  return text.trim().replace(/^(?:add|create|schedule)\s+(?:an? )?/i,'')
    .replace(/\b(?:to |on |in )?(?:my )?(?:phone )?calendar\b/gi,'')
    .replace(/(?:添加到?|新建|创建|加入|加到|加个|新增|安排一?个?|一个|到?(?:手机)?日历|日程|[，。,：:])/g,' ')
    .trim().replace(/^(?:(?:的|把|将|请|帮我|event\b)\s*)+/i,'').replace(/\s+/g,' ').trim();
}
function calendarCommand(prompt,instruction){
  // Check the original request before "can you" or a trailing SMS is stripped.
  // Only a complete scheduling clause may opt in to a calendar write.
  if(!instruction)return false;
  const request=prompt.normalize('NFKC');
  if(/["'“”‘’「」『』《》«»`?\r\n\u200b-\u200d\ufeff]/.test(request))return false;
  const zh=request.replace(/\s/g,'');
  if(/不|别|勿|禁止|无需|无须|取消|停止|撤销|避免|算了|暂缓|假[如设使]|如果|要是|若|倘|万一|除非|的话|前提|有空再|确认|仅供|只是|草稿/.test(zh)||
     /吗|呢|么|嘛|请问|问问|如何|为何|是否|能否|可[否以]|怎样|建议|考虑|合适|需要|翻译|译成|译为|翻成|改写|重写|润色|改成|转述|复述|引用|解释|意思|原文|句子|这句|这段|比如|例[如子句]|举例|示例|教程|模拟|测试/.test(zh))return false;
  if(/\b(?:no|not|never|dont|cannot|without|stop|avoid|cancel|skip|except|unless|if|assuming|suppose|supposing|imagine|provided|only|maybe|perhaps|confirm|ask|check|wait|approval|before|instead|but)\b/i.test(request)||
     /\b(?:can|could|would|should|shall|might|may|will|what|why|how|when|where|whether|which|who|does|(?:is|do|are)\s+(?:it|that|this|i|you))\b/i.test(request)||
     /\b(?:translate|translation|rewrite|reword|rephrase|paraphrase|edit|proofread|polish|quote|quoted|quoting|repeat|explain|say|sentence|phrase|wording|example|sample|tutorial|simulate|test|preview|pretend)\b/i.test(request))return false;
  const clause=instruction.trim().replace(/[。.!！]+$/,'').trim();
  if(/^(?:(?:把|将|和|跟|与|约|[开组周例]会|会议)[^，,。；;]{0,64}[，,]?\s*)?(?:请|帮我|请帮我)?(?:加入|添加到|加到)(?:我的|手机)?日历$/.test(clause))return true;
  if(/[，,。.;；!！…—]/.test(clause))return false;
  return /^(?:添加|加入|加到|加个|新增|新建|创建|安排一).{0,35}(?:日历|日程|会议)|^(?:日历|日程)(?:里|上)?(?:添加|新建|新增)|^(?:add|create|schedule)\b.*\b(?:event|meeting|calendar|appointment)\b/i.test(clause);
}
async function meetingPlan(text,who,add,active){
  const date=phoneDay(text),at=parseHour(text);
  const length=text.match(/(\d{1,3}|[一二两三四五六七八九十]{1,3})[\s-]*(分钟|小时|mins?\b|minutes?\b|hours?\b)/i);
  const minutes=length?clockNumber(length[1])*(/小时|hour/i.test(length[2])?60:1):30;
  const [from,to,part]=/下午|afternoon/i.test(text)?[13,18,tr('下午','in the afternoon')]:
    /晚上|今晚|傍晚|evening|tonight/i.test(text)?[18,21,tr('晚上','in the evening')]:
    /上午|早上|早晨|明早|morning/i.test(text)?[9,12,tr('上午','in the morning')]:[9,18,tr('白天','during the day')];
  const start=new Date();start.setDate(start.getDate()+(date?.day||0));
  start.setHours(at?.hour??from,at?.minute||0,0,0);
  const duration=minutes*60000;
  const end=new Date(+start+duration);
  if(!at)end.setHours(to,0,0,0);
  const title=who?tr('和'+who+'见面','Meet with '+who):eventTitle(text,date?.match,at?.match,length?.[0]);
  const plan={title,start,minutes};
  const status=await scopeStatus().catch(()=>null);
  if(!active())return;
  const explicit=date&&at?.clear&&start>Date.now()&&title&&minutes>0&&minutes<=480&&
    !phoneDay(text.replace(date.match,''))&&!parseHour(text.replace(at.match,''))&&
    !/每|或|大约|左右|不要|先别|能否|吗|[?？]|至|到\s*[一二两三四五六七八九十\d]|[-~]\s*\d|[“”「」]|重复|下下|每隔|暂时|\b(?:or|every|until|around|instead|to \d)\b/i.test(text);
  plan.auto=!!(add&&explicit&&deviceGrants['calendar.add']&&status&&allowed('calendar.add',status));
  if(!who)return plan;
  let slot=false;
  if(date&&status&&deviceGrants['calendar.list']&&allowed('calendar.list',status)){
    try{
      const busy=await phoneRequest('calendar.list',{start:start.toISOString(),end:end.toISOString()});
      // Android caps a result at 100. Never advertise an incomplete range as free.
      if(busy.length>=100||busy.some(e=>!Number.isFinite(Date.parse(e.start)+Date.parse(e.end))))throw Error();
      let time=at?+start:Math.max(+start,Math.ceil(Date.now()/900000)*900000);
      for(const e of busy.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))){
        if(time+duration<=Date.parse(e.start))break;
        if(time<Date.parse(e.end))time=Math.ceil(Date.parse(e.end)/900000)*900000;
      }
      slot=time>=Date.now()&&time+duration<=+end;
      if(slot)start.setTime(time);
      else{
        plan.auto=false;
        plan.summary=tr('这段时间没有合适的空档，请再核对时间。','No open slot in this window. Review the time.');
      }
    }catch{plan.auto=false;}
  }
  plan.draft=date?invite(start,minutes,slot||at?'':part):tr('哪天方便聊'+minutes+'分钟？','When would you have '+minutes+' minutes to meet?');
  plan.summary??=slot?tr('根据本机日历建议，尚未加入日历。','Suggested from your calendar. Event not saved.'):
    tr('尚未核对空闲时间。','Availability not checked.');
  return plan;
}

function textCommand(text){
  const key=text.match(/(?:发(?:送)?|拟|写|起草)(?:一?[条个])?短信|短信给|\b(?:(?:send|draft|compose|write)(?: me)? (?:an? )?(?:text(?: message)?|sms)|text)\b/i);
  if(!key||/^(?:text (?:analysis|classification|to speech|editor|adventure)|(?:write|draft) a text (?:about|on|for my essay))\b/i.test(text))return;
  const before=text.slice(0,key.index).replace(/[\s，。,、;；]*((?:并且|并|再|然后|\band then|\band|\bthen)\s*)?(?:请|帮我|请帮我|please )?$/i,'').trim();
  const recipient=before.match(/^给\s*(.{1,80})$/);
  const meeting=before.match(/(?:和|与|跟|约)\s*([^，。,\s]{1,20}?)(?=约|见面|开会|聊|碰面|会面|谈|半小时)|\b(?:with|meet(?: with)?)\s+(.+?)(?=\s+(?:for|at|on|this|next|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|[,;]|$)/i);
  if(before&&!recipient&&!meeting)return;
  let who=recipient?.[1]||meeting?.[1]||meeting?.[2]||'';
  let body=text.slice(key.index+key[0].length).trim();
  if(!who&&(/^(给|to\s)/i.test(body)||/短信给|^text$/i.test(key[0]))){
    body=body.replace(/^(给|to\s+)\s*/i,'');
    const person=body.match(/^(.{1,80}?)(?=[,，。:：]|\s+(?:saying|that says|with the message)\b|内容是|说|$)/i);
    if(person){
      who=person[1].trim();
      body=body.slice(person[0].length);
      if(!body&&/^text$/i.test(key[0])&&/\s/.test(who)){
        const split=who.indexOf(' ');
        body=who.slice(split+1).trim();who=who.slice(0,split);
      }
    }
  }
  body=body.replace(/^[\s,，:：]*(?:内容是|说|saying\b|that says\b|with the message\b)?[\s,，:：]*/i,'');
  if(/^[。.!！]$/.test(body))body='';
  return {who,body,meeting:meeting&&!recipient?before:''};
}
function watchTopic(text,at){
  if(at){
    const index=text.indexOf(at.match);
    if(index>=0)text=text.slice(0,index).replace(/\bat\s*$/i,'')+' '+text.slice(index+at.match.length);
  }
  return text.replace(/\b(?:daily|every (?:morning|day))\b/gi,' ')
    .replace(/^[\s，,]+|[\s，。？,?!.]+$/g,'')
    .replace(/^(?:(?:每天|每日|定期|每早|上午|早上|下午|晚上|帮我|请|看看?有没有|看看|有没有|搜索?|追踪|跟踪|检索|查询|查找|查|有关|关于|推送|推荐|订阅)[\s，,]*)+/,'')
    .replace(/(?:相关)?的?(?:最新|新)?论文$/,'')
    .replace(/^(?:track|search(?: for)?|find|monitor|send(?: me)?|check(?: for)?)\b\s*/i,'')
    .replace(/^(?:(?:new|latest)\s+)?papers?\b(?:\s+(?:on|about)\b)?\s*|\s+(?:(?:new|latest)\s+)?papers?$/i,'')
    .replace(/\s+/g,' ').trim();
}
async function personalMessage(prompt){
  const owner=current,active=phoneView();
  if(!owner && location.hash.startsWith('#app/'))throw new Error(t('working'));
  const answer=()=>{
    if(active())return owner?ask(prompt,undefined,undefined,true):askDesk(prompt);
  };
  const text=prompt.replace(/^(?:(?:请|帮我|麻烦你?|给我(?=做|开发|创建|制作|设计|查|建)|please\b|can you\b|could you\b)\s*)+/i,'');
  const sms=textCommand(text);
  // A question about the connection itself must not open a calendar,
  // contact picker or permission sheet. Keep quoted SMS content local.
  if(!sms&&(/授权|权限|连接|接入|绑定|连上|能用吗|能不能用|能访问|能读取|开通|可用吗|组件|插件|\b(?:permissions?|access|authori[sz]\w*|connect\w*|linked|integrations?|plugins?|available)\b/i.test(text)||
    /(?:google|谷歌|gmail|outlook|飞书|notion|github|linear|\bmcp\b)/i.test(text)&&/日程|日历|通讯录|联系人|提醒|\b(?:calendar|contacts?|reminders?)\b/i.test(text)))return answer();
  const building=/^(?:(?:我想|我要|想要|需要|帮忙|给我)\s*)?(?:做|制作|生成|开发|建|设计|创建|写|新建|搭建|编写|build\b|make\b|create\b|design\b|develop\b|write\b|i (?:want|need)\b).{0,100}(?:应用|小程序|工具|软件|网页|网站|\b(?:app|website|tool|widget)\b)/i.test(text);
  if(/^(?:怎么|如何|为什么|有哪些|问|讲讲|介绍|说明|教我|解释|不要|别|假设|如果|what (?!is on)|why |how |explain |tell me about|do you|is it)/i.test(text)||
     (building&&(!sms||!sms.body))||(!sms&&/怎么|如何|建议|原理|教程|合适吗|适合吗|有什么技巧|有什么好处|要不要|是否应该/.test(text)))return answer();
  const at=parseHour(text);
  const watch=!sms&&/(论文|paper|arxiv)/i.test(text)&&/每天|每日|定期|每早|daily|every (morning|day)/i.test(text)&&
    /追踪|跟踪|搜|查|检索|推送|推荐|订阅|看看?有没有|\b(?:track|search|find|monitor|send|check)\b/i.test(text)&&!/暂停|停止|取消|别再|关闭|stop|cancel|pause/i.test(text);
  if(!owner&&watch){
    return watchEditor(watchTopic(text,at),at?.hour,at?.minute);
  }
  if(!owner&&/^(?:打开唱片小屋|放首歌|播放音乐|听歌|play music)[。.!！]?$/i.test(text))return generate({demo:'sound-shelf'});
  const people=text.match(/^(?:(?:查找|搜索|找|查)(?:一下)?(?:联系人|通讯录)|(?:find|search(?: for)?) (?:a )?contact(?: named)?\b)[：:\s]*/i);
  const maps=text.match(/^(?:用地图查|打开地图|导航到|open maps|navigate to)[：:\s]*/i);
  const transfer=/^(?:发送到手机|传到手机|send to phone)/i.test(text);
  const directive=src=>src.replace(phoneDay(src)?.match||'','').replace(parseHour(src)?.match||'','').trim().replace(/^(?:请|帮我)+/,'');
  const reminder=/^(?:提醒我|remind me\b)/i.test(directive(text));
  const local=!/Google|谷歌|gmail|cloud|飞书|应用|小程序|outlook|共享|他人/i.test(text);
  // Only the scheduling clause can request a write. Quoted SMS content
  // and names read from the device are never interpreted as instructions.
  const instruction=directive(sms?sms.meeting:text);
  const add=local&&calendarCommand(prompt,instruction);
  const list=local&&(/^(?:查|看|列出|有什么|有何|show\b|list\b|check\b|what(?:'s| is) on\b).{0,28}(?:日历|日程|安排|会议|\bcalendar\b)/i.test(text)||
    /^(?:我)?(?:今天|明天|后天|下?周.|星期.)?(?:我)?(?:的|有|有什么|有哪些)?(?:日历|日程|安排|会议)(?:有哪些|有什么|吗)?[?？。]?$/.test(text));
  if(!nativePhone&&(sms||people||transfer||((reminder||add||list||maps)&&/手机|phone/i.test(text)))){
    phoneHandoff(localTurn(prompt),prompt.replace(/^(?:发送到手机|传到手机|send to phone)[：:，,\s]*/i,''));
    return;
  }
  if(!nativePhone)return answer();
  if(sms){
    const plan=sms.meeting?await meetingPlan(sms.meeting,sms.who,add,active):null;
    if(!active())return;
    const message=sms.body||plan?.draft||'';
    if(sms.who&&!/^\+?[\d ()-]+$/.test(sms.who))return contactEditor(sms.who,message,plan);
    return smsEditor(sms.who,message,'',plan);
  }
  if(people)return contactEditor(text.slice(people[0].length).trim());
  if(maps)return mapEditor(text.slice(maps[0].length).trim());
  if(reminder||add){
    const plan=await meetingPlan(text.replace(/(?:帮我|请)?提醒我|^remind me\b/i,''),'',add&&!reminder,active);
    if(!active())return;
    if(plan.auto){
      const card=localTurn(prompt);
      card.textContent=t('working');
      await savePlan(plan,card);
      if(!active())return;
      card.replaceChildren(element('p','',plan.summary));
      if(!plan.saved)card.append(actionButton(tr('核对日程','Review event'),()=>eventEditor('calendar.add',plan.title,plan.start,plan.minutes)));
      return;
    }
    return eventEditor(reminder?'reminder':'calendar.add',plan.title,at||phoneDay(text)?plan.start:undefined,plan.minutes);
  }
  if(list)return calendarToday(prompt,phoneDay(text)?.day||0,/一周|七天|week/i.test(text)?7:1);
  if(/^分享[：:]/.test(text))return phoneRequest('share',{text:text.slice(3)});
  return answer();
}
async function reviseTravelDay(app,index,dayText,instruction){
  await flush(app.id);
  const data=await api('/api/apps/'+app.id+'/day','POST',{expected_version:app.version,index,day:dayText,instruction,locale});
  return data.day;
}

// Receipts carry only a service id. Resolve live state once per batch of
// restored turns, without putting accounts or permission results into chat.
let connectionTimer, connectionRevision=0;
function renderConnectionCard(turn,row){
  if(window!==window.top || typeof row.connection!=='string')return;
  const card=element('section','connection-card');
  card.dataset.target=row.connection;
  card.append(element('p','link-hint',t('working')));
  turn.append(card);
  refreshConnectionCards();
}
function refreshConnectionCards(){
  if(driveLinking||window!==window.top || document.hidden || !document.querySelector('.connection-card'))return;
  const revision=++connectionRevision;
  clearTimeout(connectionTimer);
  connectionTimer=setTimeout(async()=>{
    const cards=[...document.querySelectorAll('.connection-card')];
    if(!cards.length)return;
    const ids=cards.map(c=>c.dataset.target);
    const all=ids.includes('all');
    const services=all||ids.some(id=>!id.startsWith('phone.')&&!id.startsWith('mcp:'));
    const servers=all||ids.some(id=>!id.startsWith('phone.')&&!['drive','calendar','tasks','gmail','contacts','chat'].includes(id));
    const phone=nativePhone&&(all||ids.some(id=>id.startsWith('phone.')));
    const [accounts,extensions,status,info]=await Promise.all([
      services?api('/api/connections').catch(()=>null):[],
      servers?api('/api/mcp').catch(()=>null):[],
      nativePhone&&(phone||services&&(!iosPhone||ids.some(id=>id!=='drive')))?readDeviceStatus(2500):null,
      phone?api('/api/phone').catch(()=>null):null
    ]);
    if(revision!==connectionRevision||document.hidden)return;
    if(info&&!loadDevice(info))return;
    // Keep a newly resolved card in view only if the reader stayed at the bottom.
    const last=cards.at(-1),thread=last.closest('#desk-turns');
    const follow=thread && last.parentElement===thread.lastElementChild && last.querySelector('.link-hint') &&
      thread.scrollHeight-thread.scrollTop-thread.clientHeight<36;
    for(const card of cards)if(card.isConnected)paintConnection(card,accounts,extensions,status,info);
    if(follow){
      const frame=thread.getBoundingClientRect(),box=last.getBoundingClientRect();
      const turnStart=last.parentElement.getBoundingClientRect().top-frame.top-14;
      const fitCard=Math.min(box.bottom-frame.bottom+8,box.top-frame.top-14);
      thread.scrollTop+=Math.max(0,turnStart,fitCard);
    }
  },65);
}
window.addEventListener('pageshow',refreshConnectionCards);
window.addEventListener('focus',refreshConnectionCards);
document.addEventListener('visibilitychange',refreshConnectionCards);

function paintConnection(card,accounts,servers,status,info){
  const target=card.dataset.target, all=target==='all';
  const open=new Set([...card.querySelectorAll('details[open]')].map(d=>d.dataset.group));
  const first=!card.querySelector('details');
  const labels={
    connected:tr('已连接','Connected'),off:tr('未连接','Not connected'),ready:tr('可用','Available'),
    permission:tr('需要授权','Needs permission'),unsupported:tr('暂不可用','Unavailable'),failed:tr('未能获取状态','Status unavailable')
  };
  const manage=tr('管理','Manage'), connect=tr('连接','Connect'), retry=tr('重试','Try again');
  const groups=[];
  function control(title,work,kind='connection-action'){
    return button(title,kind,async event=>{
      const el=event.currentTarget;
      if(!event.isTrusted || window!==window.top || document.hidden || !el.isConnected || el.disabled)return;
      el.disabled=true;
      try{await work(event);}
      catch{notice(tr('操作未完成，请重试。','Could not complete this action. Try again.'),true);}
      finally{el.disabled=false;refreshConnectionCards();}
    });
  }
  function line(title,state,action,work,description){
    const row=element('div','connection-line'),text=element('span');
    row.dataset.state=state;
    text.append(element('strong','',title),element('small','',description||labels[state]));
    row.append(text);
    if(state==='failed'){action=retry;work=refreshConnectionCards;}
    if(work){
      const btn=control(action,work);
      btn.setAttribute('aria-label',action+' '+title);
      row.append(btn);
    }
    return row;
  }
  function groupRows(key,title,rows){
    if(!rows.length)return;
    if(!all){groups.push(rows[0]);return;}
    const group=element('details'),summary=element('summary','',title);
    const count=rows.filter(r=>['ready','connected'].includes(r.dataset.state)).length;
    group.dataset.group=key;
    group.open=first?!groups.length:open.has(key);
    summary.append(element('span','',count+' / '+rows.length));
    group.append(summary,...rows);groups.push(group);
  }
  const serviceName=id=>strings[locale]?.['service_'+id];
  const accountTitle=tr('账号','Accounts');
  if(all||serviceName(target)){
    const rows=accounts?.filter(r=>all||target===r.id).map(r=>{
      const title=serviceName(r.id)||r.id;
      if(!r.account&&!r.oauth&&!r.available?.length)return line(title,'unsupported');
      const direct=!r.account&&r.oauth&&!r.available?.length;
      if(direct&&r.id==='drive')return line(title,'off',connect,event=>connectDrive(event,status?.nativeLink));
      return line(title,r.account?'connected':'off',r.account?manage:connect,direct?
        ()=>authorizeAccount('/api/connections/'+encodeURIComponent(r.id),{expected:''},!!status?.nativeLink):
        ()=>serviceDetail(r,false,status?.nativeLink));
    })||[line(all?accountTitle:serviceName(target),'failed')];
    groupRows('accounts',accountTitle,rows);
  }
  const phoneLabels={
    calendar:tr('手机日历','Phone calendar'),contacts:tr('手机联系人','Phone contacts'),
    reminders:tr('提醒事项','Reminders'),sms:tr('短信草稿','Text drafts'),
    maps:tr('地图','Maps'),devices:tr('设备与传感器','Devices & sensors')
  };
  function phoneLine(kind,title){
    if(!nativePhone)return line(title,'unsupported',null,null,tr('请在手机端打开','Open in the mobile app'));
    if(!status)return line(title,'failed');
    if(kind==='devices')return iosPhone?line(title,'ready',tr('打开','Open'),()=>phoneRequest('devices')):line(title,'unsupported');
    if(kind==='sms'||kind==='maps')return line(title,status[kind]?'ready':'unsupported');
    if(!info||info.space!==phoneSpace)return line(title,'failed');
    const reminder=kind==='reminders',scope=reminder&&!iosPhone?'calendar':kind;
    const access=reminder&&iosPhone?status.reminderPermission:status[scope];
    if(access==='unavailable')return line(title,'unsupported');
    if(needsSettings(access))return line(title,'permission',tr('去设置','Settings'),()=>phoneRequest('settings'));
    const actions=Object.keys(phoneScopes).filter(a=>phoneScopes[a][0]===kind);
    const granted=actions.filter(a=>allowed(a,status)&&deviceGrants.key&&deviceGrants[a]);
    if(granted.length)return line(title,'connected',manage,()=>phoneDetails(status),
      access==='limited'||granted.length<actions.length?tr('部分授权','Limited access'):null);
    return line(title,'permission',tr('始终允许','Always allow'),async()=>{
      const next=actions.every(a=>allowed(a,status))?status:await phoneRequest('connect',{scopes:[scope]});
      if(!actions.some(a=>allowed(a,next)))return;
      if(!deviceGrants.key)await bindPhone();
      for(const a of actions)if(allowed(a,next))rememberScope(a,true);
    });
  }
  if(nativePhone||!all)groupRows('phone',tr('这台手机','This phone'),Object.entries(phoneLabels)
    .filter(([kind])=>all||target==='phone.'+kind).map(([kind,title])=>phoneLine(kind,title)));
  const extensions=tr('扩展','Extensions');
  if(all||!groups.length&&!target.startsWith('phone.')){
    const rows=servers?.filter(r=>!r.local&&(all||target==='mcp:'+r.id||target===r.id)).map(r=>{
      const label=r.id==='github'?tr('GitHub 只读','GitHub read only'):r.id==='feishu'?tr('飞书','Feishu'):r.label;
      return line(label,r.enabled?'connected':'off',r.enabled?manage:connect,()=>serviceDetail({...r,label},true));
    })||[line(extensions,'failed')];
    groupRows('extensions',extensions,rows);
  }
  if(!groups.length)groups.push(line(serviceName(target)||t('connections'),'unsupported'));
  if(all){
    const header=element('header');
    header.append(element('strong','',tr('连接状态','Connections')),control(tr('刷新','Refresh'),refreshConnectionCards,'connection-refresh'));
    groups.unshift(header);
  }
  card.replaceChildren(...groups);
}

async function readDeviceStatus(timeout){
  if(!nativePhone||window!==window.top)return;
  let timer;
  try{
    return await Promise.race([phoneRequest('status'),new Promise(resolve=>{timer=setTimeout(resolve,timeout);})]);
  }catch{return;}finally{clearTimeout(timer);}
}
async function deskDeviceStatus(){
  const status=await readDeviceStatus(350);
  if(!status)return;
  const permission=value=>['granted','limited','unknown','denied','unavailable'].includes(value)?value:'unknown';
  const available=value=>value===true?'granted':value===false?'unavailable':'unknown';
  return {
    'phone.calendar':permission(status.calendar),
    'phone.contacts':permission(status.contacts),
    'phone.reminders':permission(iosPhone?status.reminderPermission:status.calendar),
    'phone.sms':available(status.sms),'phone.maps':available(status.maps),
    'phone.devices':iosPhone?'unknown':'unavailable'
  };
}
