// Embedded in the Rust binary. Generated scripts run only inside Chromium's sandbox.
// Node only parses classic scripts when Chromium or Playwright is unavailable.
const input = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const {html, bridge, actions, spec} = input;
const host = 'https://ulemi.invalid/';
const {Script} = require('node:vm');

function syntax() {
  for (const [,attrs,code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/ig)) {
    const type = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i)?.[1];
    if (!type || /^(text|application)\/(java|ecma)script$/i.test(type)) new Script(code);
  }
  return {method:'syntax', interaction:null};
}

async function launch() {
  let chromium;
  try { ({chromium} = require('playwright')); }
  catch { return null; }
  const options = {
    chromiumSandbox:true,
    headless:true,
    timeout:6500,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
          '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
  };
  for (const channel of [undefined,'chrome']) {
    try { return await chromium.launch({...options,channel}); }
    catch { /* The host may have a system Chrome but no downloaded Chromium. */ }
  }
  return null;
}

// Load the shipped workspace against an empty, disposable account. No request
// is forwarded, even for remote images, background events or agent actions.
async function renderA2ui(page, context) {
  const app = {id:'preview',version:1,spec};
  const path = '/api/apps/preview';
  const records = Object.create(null);
  await page.addInitScript(() => {
    window.EventSource = class { close() {} };
    window.confirm = () => true;
  });
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin + '/' !== host) return route.abort();
    const name = url.pathname;
    if (req.method() === 'GET') {
      if (name === '/') return route.fulfill({contentType:'text/html',body:input.index});
      if (name === '/app.js') return route.fulfill({contentType:'text/javascript',body:input.js});
      if (name === '/planners.js') return route.fulfill({contentType:'text/javascript',body:input.planners});
      if (name === '/planners.css') return route.fulfill({contentType:'text/css',body:input.plannersCss});
      if (name === '/personal.js') return route.fulfill({contentType:'text/javascript',body:input.personal});
      if (name === '/hub.js') return route.fulfill({contentType:'text/javascript',body:input.hub});
      if (name === '/hub.css') return route.fulfill({contentType:'text/css',body:input.hubCss});
      if (name === '/gallery.css') return route.fulfill({contentType:'text/css',body:input.galleryCss});
      if (name === '/studio.js') return route.fulfill({contentType:'text/javascript',body:input.studio});
      if (name === '/studio.css') return route.fulfill({contentType:'text/css',body:input.studioCss});
      if (name === '/style.css') return route.fulfill({contentType:'text/css',body:input.css});
      if (name === '/api/apps') return route.fulfill({json:{apps:[{id:app.id,title:spec.title}]}});
      if (name === path) return route.fulfill({json:app});
      if (name === path+'/records') return route.fulfill({json:records});
    }
    if (req.method() === 'PATCH' && name.startsWith(path+'/records/')) {
      records[name.split('/').pop()] = req.postDataJSON().value;
      return route.fulfill({status:204});
    }
    if (req.method() === 'POST' && name === path+'/runs') {
      return route.fulfill({json:{id:req.postDataJSON().request_id,app_id:app.id,
        status:'done',tools:[],answer:'Preview',finished:Date.now()}});
    }
    return route.abort();
  });
  await page.goto(host+'#app/preview');
  const view = page.locator('#canvas .app-view');
  await view.waitFor({state:'attached'});
  const steps = new Set(), calls = new Set();
  if (!await view.evaluate(el => el.innerText.trim() || el.querySelector('input,textarea,img,meter'))) {
    throw Error('App rendered an empty page');
  }
  // Reach controls in nested tabs using the renderer's actual selection handlers.
  async function reveal(target) {
    await target.evaluate(el => {
      for (let p = el; p; p = p.parentElement) {
        if (p.hidden && p.role === 'tabpanel') {
          const group = p.parentElement.children;
          group[0].children[[...group].indexOf(p)-1].click();
        }
      }
      if (!el.getClientRects().length) throw Error('Control is hidden');
    });
  }
  async function send(method, interact) {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === method), interact()
    ]);
    const req = response.request(), body = req.postDataJSON();
    if (!response.ok() || body.expected_version !== app.version) throw Error('Bad preview request');
    return {body, key:new URL(req.url()).pathname.split('/').pop()};
  }
  for (const [kind, selector, value] of [
    ['input','.field [data-key]','Preview'], ['check','input[type=checkbox]',true]
  ]) {
    const field = view.locator(selector).first();
    if (!await field.count()) continue;
    await reveal(field);
    const {body,key} = await send('PATCH', () => kind === 'input' ? field.fill(value) : field.check());
    if (key !== await field.getAttribute('data-key') || body.value !== value) {
      throw Error('Incorrect field binding');
    }
    steps.add(kind);
  }
  for (const [selector,attr,kind] of [
    ['.pick','aria-pressed','select'], ['.tab-list > [role=tab][aria-selected=false]','aria-selected','tab']
  ]) {
    const control = view.locator(selector).first();
    if (!await control.count()) continue;
    await reveal(control);
    await control.evaluate((el,attr) => {
      el.click();
      if (el.getAttribute(attr) !== 'true') throw Error('Selection failed');
    },attr);
    steps.add(kind);
  }
  const bindings = [];
  function walk(node) {
    if (node.type === 'Button') bindings.push(node.props);
    node.children?.forEach(walk);
  }
  walk(spec.root);
  const buttons = view.locator('button.primary');
  if (await buttons.count() !== bindings.length) throw Error('Button did not render');
  for (const [index, {action,prompt}] of bindings.entries()) {
    const button = buttons.nth(index);
    await reveal(button);
    const {body} = await send(action === 'save' ? 'PATCH' : 'POST', () => button.evaluate(el => el.click()));
    if (action === 'save') steps.add('save');
    else if (action === 'ai') {
      if (body.action || body.prompt !== prompt) throw Error('Incorrect AI binding');
      steps.add('ai');
    } else {
      if (body.action !== action || !spec.actions?.some(a => a.id === action)) {
        throw Error('Incorrect action binding: ' + action);
      }
      steps.add('action');
      calls.add(body.action);
    }
  }
  return {method:'browser',interaction:[...steps].join('+') || null,actions:[...calls]};
}

// Accept only short, declarative interactions. Never evaluate supplied checks
// in Node. Each run uses the same opaque-origin iframe and storage bridge as
// the app, with a private in-memory store that is thrown away afterwards.
async function exercise(page, frame, check) {
  if (!Array.isArray(check) || check.length < 2 || check.length > 16)
    throw Error('check needs 2–16 user steps, got '+check?.length);
  const size = async (width, height) => {
    await page.locator('iframe').evaluate((el, [w,h]) => {el.width=w;el.height=h;}, [width,height]);
    await page.waitForTimeout(60);
    const issue = await frame.evaluate(() => {
      const root = document.documentElement;
      if (root.scrollWidth > innerWidth + 2) return 'page overflows by ' + (root.scrollWidth-innerWidth)+'px';
      const controls = [...document.querySelectorAll('button,input,select,textarea,[role=button],a[href],canvas,[tabindex]')];
      let count=0;
      for (const el of controls) {
        const r=el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility==='hidden') continue;
        count++;
        const name=(el.id || el.getAttribute('aria-label') || el.innerText || el.tagName).slice(0,42);
        if ((r.left < -2 || r.right > innerWidth+2) && !el.closest('dialog:not([open])')) {
          let box=el.parentElement;
          while(box && !/auto|scroll/.test(getComputedStyle(box).overflowX)) box=box.parentElement;
          if (!box) return name+' is beyond the right or left edge';
        }
        if (el.matches('button,[role=button]') && (r.width<32 || r.height<32))
          return name+' has a small touch area '+Math.round(r.width)+'x'+Math.round(r.height)+'; give buttons at least 44px';
        if (el.matches('button') && el.scrollWidth>el.clientWidth+3) return name+' label is clipped';
      }
      if (!count) return 'no visible interactive controls';
    });
    if (issue) throw Error('At '+width+'px: '+issue);
    // Resolve names through the browser's role model, including labels
    // associated by for= or aria-labelledby. Repeat with populated data.
    if (width===320) {
      const roles=['button','slider','textbox','spinbutton','combobox','checkbox','radio','tab','link','searchbox'];
      const unnamed=await Promise.all(roles.map(role=>frame.getByRole(role,{name:'',exact:true})
        .evaluateAll(items=>items.map(el=>el.id||el.tagName.toLowerCase()))));
      const ids=unnamed.flat();
      if(ids.length)throw Error('Missing accessible name for '+ids.slice(0,5).join(', ')+'. Add a label or aria-label.');
    }
  };
  await size(320,480);
  await size(1024,700);
  await size(375,600);
  // Count only results that changed after interacting with the app.
  const initial=await frame.evaluate(ids=>ids.map(id=>{
    const el=document.getElementById(id);
    if(!el?.getClientRects().length || getComputedStyle(el).visibility==='hidden') return null;
    return (el.matches('input,textarea,select')?el.value:el.innerText)?.slice(0,4096);
  }),check.map(step=>Array.isArray(step)&&step[0]==='see'&&typeof step[1]==='string'?step[1]:''));
  const original=await page.evaluate(()=>[...window.memory]);
  const changedRecords=()=>page.evaluate(initial=>{
    const before=new Map(initial);
    return [...window.memory].filter(([k,v])=>before.get(k)!==v).length;
  },original);
  const filled=new Set(), moved=new Map();
  const position=el=>el.evaluate(e=>{
    const r=e.getBoundingClientRect();
    return {x:r.left+scrollX,y:r.top+scrollY};
  });
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  let acted=false, verified=0, reopened=false, writes=0;
  let targetVerified=false, beforeTarget;
  const target=input.interaction;
  const readVisible=async id=>frame.evaluate(id=>{
    const el=document.getElementById(id);
    if (!el?.getClientRects().length || getComputedStyle(el).visibility==='hidden') return null;
    return (el.matches('input,textarea,select')?el.value:el.innerText)?.slice(0,4096);
  },id);
  for (const [index,step] of check.entries()) {
    if (!Array.isArray(step) || step.some(s=>typeof s!=='string'||!s.length||s.length>160)) throw Error('Use arrays of short strings in check');
    const [op,id,value]=step;
    const failure=msg=>Error('Check '+(index+1)+' '+op+' '+(id||'')+': '+msg);
    if (op==='reopen'||op==='stored') {
      if(!acted)throw failure('act before checking saved data');
      // A previous edit may already be in storage while the last one is debounced.
      await page.waitForTimeout(op==='stored'?350:400);
      writes=await changedRecords();
      if (!writes) throw failure('no records changed in localStorage after user input');
      if (op==='reopen') {
        // A new document cannot echo the previous editor's live input.
        await frame.goto('about:blank');
        await frame.goto(host+'app');
        await page.waitForTimeout(90);
        filled.clear();
        for(const [key,expected] of moved){
          const target=frame.locator('[id="'+key+'"]');
          if(!await target.isVisible() || distance(expected,await position(target))>5)
            throw failure(key+' did not restore the dragged position');
        }
        reopened=true;verified=0;
      }
      continue;
    }
    if (!id || !/^[a-zA-Z][\w.:-]*$/.test(id)) throw failure('Use an element ID without #');
    const el=frame.locator('[id="'+id+'"]');
    try {
      if (id===target && ['click','fill','select','drag'].includes(op)) {
        const next=check[index+1];
        if (await el.evaluate(e=>e.hasAttribute('data-ulemi-feature'))) throw Error('Control is still deferred');
        if (next?.[0]==='see' && next[1]!==target) beforeTarget=await readVisible(next[1]);
      }
      if (op==='see' && value) {
        await el.waitFor({state:'visible',timeout:1000});
        const read=()=>el.evaluate(e=>e.matches('input,textarea,select')?e.value:e.innerText);
        let text=await read();
        if(!text.includes(value)){await page.waitForTimeout(180);text=await read();}
        if(!text.includes(value))throw Error('expected '+value+' but found '+text.slice(0,110));
        if (beforeTarget!==undefined && text.slice(0,4096)!==beforeTarget) targetVerified=true;
        beforeTarget=undefined;
        if (acted && !filled.has(id) && text.slice(0,4096)!==initial[index]) verified++;
      } else if(reopened && !verified) {
        throw Error('use see to verify the restored result before another action');
      } else if(op==='drag'){
        const dx=Number(value),dy=Number(step[3]);
        if(![dx,dy].every(n=>Number.isInteger(n)&&Math.abs(n)<=400) || Math.hypot(dx,dy)<10)
          throw Error('use drag with two pixel offsets, e.g. ["drag","grip","30","45"]');
        await el.scrollIntoViewIfNeeded();
        const box=await el.boundingBox();
        if(!box)throw Error('drag handle is hidden');
        const x=box.x+box.width/2,y=box.y+box.height/2;
        const start=await position(el);
        await page.mouse.move(x,y);
        await page.mouse.down();
        try {await page.mouse.move(x+dx,y+dy,{steps:8});}
        finally {await page.mouse.up();}
        await page.waitForTimeout(130);
        const end=await position(el);
        if(distance(start,end)<6)throw Error('drag did not move the element');
        moved.set(id,end);acted=true;
      } else if(op==='click'){
        await el.click({timeout:1150});acted=true;
      } else if((op==='fill'||op==='select')&&value) {
        if(op==='fill')await el.fill(value,{timeout:1100});
        else await el.selectOption(value,{timeout:1100});
        filled.add(id);acted=true;
      } else throw Error('unsupported step');
    } catch (e) {throw failure(e.message.slice(0,225));}
  }
  if(target && !targetVerified) throw Error('Exercise '+target+' and immediately verify its visible result on another element with see');
  if(!verified)throw Error('Verify an actual visible change from the initial screen'+(reopened?' after reopen':'')+' using see');
  if(!reopened && (writes || await changedRecords()))
    throw Error('Records changed: use stored, reopen and see to verify the saved result');
  await size(320,480);
  return {method:'browser',interaction:check.map(s=>s[0]).join('+'),widths:[320,375,1024],reopened,writes};
}


async function validate() {
  const browser = await launch();
  if (!browser) return input.required || spec ? {method:'unavailable'} : syntax();
  try {
    const context = await browser.newContext({
      offline:true, acceptDownloads:false
    });
    const page = await context.newPage();
    page.setDefaultTimeout(2200);
    // Draw the same bounded path data at a phone launcher size. A valid
    // color string alone doesn't guarantee a recognizable, visible mark.
    if (input.icon) {
      const visible = await page.evaluate(({bg,paths})=>{
        const canvas = document.createElement('canvas');
        canvas.width=canvas.height=32;
        const c=canvas.getContext('2d');
        c.scale(.5,.5);
        c.fillStyle=bg;
        c.fillRect(0,0,64,64);
        const base=c.getImageData(0,0,1,1).data;
        for(const [color,d] of paths){c.fillStyle=color;c.fill(new Path2D(d));}
        const pixels=c.getImageData(0,0,32,32).data;
        let count=0;
        for(let i=0;i<pixels.length;i+=4){
          if(Math.hypot(pixels[i]-base[0],pixels[i+1]-base[1],pixels[i+2]-base[2])>62)count++;
        }
        return count>=48;
      },input.icon);
      if(!visible)throw Error('Blank or low contrast icon. Replace /icon with a distinct, bold filled shape in the 64x64 viewBox.');
    }
    let error;
    page.on('pageerror', e => { error ??= e.message; });
    if (spec) {
      const report = await renderA2ui(page, context);
      if (error) throw Error(error);
      return report;
    }
    const policy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
    // The only two responses are local strings. The parent handles only in-memory storage messages
    // and mocks AI replies. There is no actual account, data or tool dispatch.
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (url === host && route.request().frame() === page.mainFrame()) {
        return route.fulfill({contentType:'text/html', body:`
          <script>
            window.memory = new Map();
            const actions = new Set(${JSON.stringify(actions)});
            addEventListener('message', e => {
              const m = e.data;
              if (m?.bridge !== 'ulemi' || e.source!==document.querySelector('iframe')?.contentWindow) return;
              if (m.action==='tools' && e.ports[0]) {
                const port=e.ports[0];
                port.onmessage=({data:{id,action,name}})=>{
                  if (action==='phone') {
                    const known=['calendar.list','calendar.add','contacts.find','sms','reminder','maps','share'].includes(name);
                    port.postMessage(known ? {id,result:{status:'opened'}} : {id,error:'Unknown phone action'});
                    return;
                  }
                  if (action==='schedule' || action==='scheduleStatus') {
                    port.postMessage(actions.has(name) ? {id,result:action==='schedule'?'Preview':null} : {id,error:'Unknown app action'});
                    return;
                  }
                  if (action==='openFile' || action==='feature') {
                    port.postMessage({id,error:'Unavailable in offline checks'});
                    return;
                  }
                  const result=name==='drive_presentations'?{files:[]}:{items:[],values:[],text:'',messages:[],threads:[],contacts:[],spaces:[],slides:[],textElements:[]};
                  port.postMessage({id,result:action==='tool'?result:true});
                };
                return;
              }
              if (m.action==='set' && typeof m.key==='string' && typeof m.value==='string' && m.key.length<=512 && m.value.length<=800000 && (memory.has(m.key) || memory.size<128)) memory.set(m.key,m.value);
              if (m.action==='remove') memory.delete(m.key);
              if (m.action === 'run' && !actions.has(m.name)) {
                const error = 'Unknown app action: ' + String(m.name).slice(0,96);
                e.source.postMessage({bridge:'ulemi',id:m.id,error},'*');
                throw Error(error);
              }
              if (m.action === 'ai' || m.action === 'run')
                e.source.postMessage({bridge:'ulemi',id:m.id,result:'Preview'},'*');
            });
          </script>
          <iframe sandbox="allow-scripts" src="/app" width="940" height="680"></iframe>`});
      }
      if (url === host + 'app') {
        const data=await page.evaluate(()=>JSON.stringify(Object.fromEntries(window.memory)));
        const json=JSON.stringify(data).replaceAll('<','\\u003c');
        return route.fulfill({contentType:'text/html', headers:{'content-security-policy':policy},
          body:`<!doctype html><meta charset="utf-8"><style>${input.css||""}</style><script>window.__ulemiRecords=JSON.parse(${json});${bridge}</script>${html}`});
      }
      return route.abort();
    });
    await page.goto(host);
    const frame = page.frame({url:host + 'app'});
    if (!frame) throw Error('App frame did not load');
    await page.waitForTimeout(100);
    if (error) throw Error(error);
    if (input.check != null) {
      const result=await exercise(page,frame,input.check);
      if (input.interaction) result.control=input.interaction;
      if(error)throw Error(error);
      return result;
    }
    const interaction = await frame.evaluate(() => {
      const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
      const first = selector => [...document.querySelectorAll(selector)].find(visible);
      if (!document.body || (!document.body.innerText.trim() &&
          !first('input,textarea,select,img,svg,canvas,button,video,audio'))) {
        throw Error('App rendered an empty page');
      }
      const field = first('input:not([type]):enabled:not([readonly]),input[type=text]:enabled:not([readonly]),textarea:enabled:not([readonly])');
      if (field) {
        field.value = 'Preview';
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.dispatchEvent(new Event('change',{bubbles:true}));
      }
      const control = first('button:enabled,input[type=button]:enabled,input[type=submit]:enabled,input[type=checkbox]:enabled,[role=button]');
      if (control) control.click();
      return [field && 'input',control && 'click'].filter(Boolean).join('+') || null;
    });
    await page.waitForTimeout(130);
    if (error) throw Error(error);
    return {method:'browser', interaction};
  } finally {
    await browser.close();
  }
}

validate().then(result => process.stdout.write(JSON.stringify(result)))
  .catch(error => process.stdout.write(JSON.stringify({error:String(error.message || error).slice(0,600)})));
