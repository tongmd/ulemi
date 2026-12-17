(() => {
  'use strict';
  // Set the language before the bundled app's opening html tag is parsed.
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang === 'zh' || lang === 'en') document.documentElement.lang = lang;
  const data = new Map(Object.entries(window.__ulemiRecords));
  delete window.__ulemiRecords;
  const pending = new Map();
  let sequence = 0, effects = 0;
  function send(action, detail = {}) {
    effects++;
    parent.postMessage({bridge:'ulemi',action,...detail}, '*');
  }
  const methods = {
    key(index) { return [...data.keys()][Number(index)] ?? null; },
    getItem(key) { return data.get(String(key)) ?? null; },
    setItem(key,value) {
      key = String(key); value = String(value);
      if (key.length > 512 || value.length > 800000 || new TextEncoder().encode(JSON.stringify({key,value})).length>800000) throw new DOMException('Record exceeds storage quota','QuotaExceededError');
      data.set(key,value);
      send('set',{key,value});
    },
    removeItem(key) { key = String(key); data.delete(key); send('remove',{key}); },
    clear() { for (const key of [...data.keys()]) methods.removeItem(key); },
  };
  const storage = new Proxy(Object.create(null),{
    get(_,key) {
      if (key === 'length') return data.size;
      if (Object.hasOwn(methods,key)) return methods[key];
      return data.get(key);
    },
    set(_,key,value) { methods.setItem(key,value); return true; },
    deleteProperty(_,key) { methods.removeItem(key); return true; },
    ownKeys() { return [...data.keys()]; },
    getOwnPropertyDescriptor(_,key) {
      return data.has(key) ? {configurable:true,enumerable:true,writable:true,value:data.get(key)} : undefined;
    },
  });
  Object.defineProperty(window,'localStorage',{value:storage});
  function settle({id,result,error}) {
    const call=pending.get(id);
    if (!call) return;
    pending.delete(id);
    clearTimeout(call.timeout);
    if (error) call.reject(new Error(error)); else call.resolve(result);
  }
  const channel=new MessageChannel();
  const post=channel.port1.postMessage.bind(channel.port1);
  channel.port1.onmessage=event=>settle(event.data);
  parent.postMessage({bridge:'ulemi',action:'tools'},'*',[channel.port2]);
  let gesture;
  const phase=Function.prototype.call.bind(Object.getOwnPropertyDescriptor(Event.prototype,'eventPhase').get);
  // Resolve common interactions locally. Never forward keystrokes, field values
  // or arbitrary page text as requests to change an app.
  let observing, lastMiss, building, changing;
  function inspect(event) {
    // Even a scripted checkbox.click() can generate a trusted change.
    // Match it to the input (or its label) that received the physical action.
    if (!event.isTrusted) {
      if (event.type==='click') changing=null;
      return;
    }
    if (event.type==='pointerdown' || event.type==='keydown') {
      changing=event.target.closest?.('label')?.control || event.target;
    }
    observing?.disconnect();
    observing=null;
    if (event.type==='click') gesture=event;
    // Native edits, selections, shortcuts and drags already have local behavior.
    // Only committed changes and activations may need another implementation.
    const control=event.submitter || event.target.closest?.('button,[role=button],input,select,textarea,a,form,[draggable=true]');
    if (!control || control.disabled || !/^[a-zA-Z][\w.-]{0,95}$/.test(control.id)) return;
    const button=control.matches('button,[role=button]');
    const commit=event.type==='change' && (control.matches('select') ||
      (control===changing && control.matches('input[type=checkbox],input[type=range]')));
    if (event.type==='change') changing=null;
    const deferred=control.hasAttribute('data-ulemi-feature');
    if (!(event.type==='click' && button || commit || event.type==='submit' && button || event.type==='drop')) return;
    const controlId=control.id;
    if (document.querySelectorAll('[id="'+controlId+'"]').length!==1) return;
    // Private channel. No form values, selected text or runtime labels.
    post({action:'focused',controlId});
    if (deferred && (commit || event.type==='click')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (building) return;
      building=true;
      gesture=null;
      request('feature',{controlId},(action,data)=>post({action,...data})).then(result=>{
        // Apply only a checked, local handler to the original sandbox control.
        if (!result?.handler || !control.isConnected || control.id!==controlId) return;
        control.removeAttribute('data-ulemi-feature');
        control.setAttribute(commit?'onchange':'onclick',result.handler);
        if (document.hidden || !result.activate) return;
        if (commit) control.dispatchEvent(new Event('change',{bubbles:true}));
        else control.click();
      }).catch(()=>{}).finally(()=>{building=false;});
      return;
    }
    // A quiet click may be valid (copy, audio, canvas). Only suggest a repair
    // after a second quiet activation; never replay an unknown operation.
    if (commit || control.matches('[aria-expanded],[aria-pressed],[aria-haspopup]')) return;
    if (event.type==='click' && control.type==='submit' && control.form) return;
    const count=effects;
    const monitor=new MutationObserver(()=>{
      monitor.disconnect();
      if (observing===monitor) observing=lastMiss=null;
    });
    observing=monitor;
    monitor.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
    setTimeout(()=>{
      monitor.disconnect();
      if (observing!==monitor) return;
      observing=null;
      if (count!==effects || event.defaultPrevented || !control.isConnected || document.hidden) {
        lastMiss=null;
        return;
      }
      if (lastMiss===controlId) {
        lastMiss=null;
        post({action:'unresolved',controlId});
      } else lastMiss=controlId;
    },900);
  }
  for (const type of ['pointerdown','click','input','change','submit','keydown','drop']) addEventListener(type,inspect,true);
  function interact(action,detail) {
    if (!gesture || !phase(gesture)) return Promise.reject(new Error('Tap the control to continue.'));
    gesture=null;
    return request(action,detail,(action,data)=>post({action,...data}));
  }
  function request(action,detail,deliver=send) {
    return new Promise((resolve,reject)=>{
      if (deliver!==send) effects++;
      const id=String(++sequence);
      const timeout=setTimeout(()=>{
        pending.delete(id);
        reject(new Error('Check activity for this task.'));
      },180000);
      pending.set(id,{resolve,reject,timeout});
      deliver(action,{id,...detail});
    });
  }
  let state={};
  function setContext(context) {
    state=context;
    send('context',{context});
  }
  document.addEventListener('selectionchange',()=>{
    const highlight=getSelection()?.toString().slice(0,4000);
    send('context',{context:{...state,highlight}});
  });
  const bridge = Object.freeze({
    phone(name,args={}) { return interact('phone',{name:String(name),args}); },
    tool(name,args={}) { return interact('tool',{name:String(name),args}); },
    openFile(file) { return interact('openFile',{file}); },
    scheduleStatus(name) { return request('scheduleStatus',{name:String(name)},(action,data)=>post({action,...data})); },
    schedule(name) { return interact('schedule',{name:String(name)}); },
    request(prompt) { return interact('request',{prompt:String(prompt)}); },
    ai(prompt,context = {}) { return request('ai',{prompt:String(prompt),context}); },
    run(name,context = {}) { return request('run',{name:String(name),context}); },
    experiment(input) {return request('experiment',{input});},
    videoExport: !navigator.userAgent.includes(' UlemiAndroid/'),
    capture: !navigator.userAgent.includes(' UlemiAndroid/') && window.MediaRecorder ? ()=>request('capture',{}) : undefined,
    setContext,
    localStorage:storage,
  });
  Object.defineProperties(window,{
    ulemi:{value:bridge},
  });
  function sync(key,value) {
    const oldValue=methods.getItem(key);
    if (oldValue===value) return;
    if (value==null) data.delete(key); else data.set(key,value);
    dispatchEvent(new StorageEvent('storage',{key,oldValue,newValue:value}));
  }
  addEventListener('message',event => {
    if (event.source !== parent || event.data?.bridge !== 'ulemi') return;
    if (event.data.action==='storage') return sync(event.data.key,event.data.value);
    if (event.data.action==='snapshot') {
      const snapshot=event.data.data;
      for (const key of new Set([...data.keys(),...Object.keys(snapshot)])) {
        sync(key,Object.hasOwn(snapshot,key) ? snapshot[key] : null);
      }
      return;
    }
    settle(event.data);
  });
})();
