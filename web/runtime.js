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
      if (key.length > 512 || value.length > 120000) throw new DOMException('Record exceeds storage quota','QuotaExceededError');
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
  const bridge = Object.freeze({
    ai(prompt,context = {}) {
      return new Promise((resolve,reject) => {
        const id = String(++sequence);
        const timeout = setTimeout(() => {
          pending.delete(id);
          reject(new Error('AI request timed out'));
        },70000);
        pending.set(id,{resolve,reject,timeout});
        send('ai',{id,prompt:String(prompt),context});
      });
    },
    localStorage:storage,
  });
  Object.defineProperties(window,{
    ulemi:{value:bridge},
    liveuiagent:{value:bridge},
  });
  addEventListener('message',event => {
    if (event.source !== parent || event.data?.bridge !== 'ulemi') return;
    const {id,result,error} = event.data;
    const call = pending.get(id);
    if (!call) return;
    pending.delete(id);
    clearTimeout(call.timeout);
    if (error) call.reject(new Error(error)); else call.resolve(result);
  });
})();
