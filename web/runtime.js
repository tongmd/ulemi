(() => {
  'use strict';
  const data = new Map(Object.entries(window.__ulemiRecords));
  delete window.__ulemiRecords;
  const pending = new Map();
  let sequence = 0;
  function send(action, detail = {}) {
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
  addEventListener('click',event=>{if(event.isTrusted) gesture=event;},true);
  function interact(action,detail) {
    if (!gesture || !phase(gesture)) return Promise.reject(new Error('Tap the control to continue.'));
    gesture=null;
    return request(action,detail,(action,data)=>post({action,...data}));
  }
  function request(action,detail,deliver=send) {
    return new Promise((resolve,reject)=>{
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
    tool(name,args={}) { return interact('tool',{name:String(name),args}); },
    openFile(file) { return interact('openFile',{file}); },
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
