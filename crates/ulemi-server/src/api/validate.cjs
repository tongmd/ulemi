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
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin + '/' !== host) return route.abort();
    const name = url.pathname;
    if (req.method() === 'GET') {
      if (name === '/') return route.fulfill({contentType:'text/html',body:input.index});
      if (name === '/app.js') return route.fulfill({contentType:'text/javascript',body:input.js});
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
    ['.pick','aria-pressed','select'], ['[role=tab][aria-selected=false]','aria-selected','tab']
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

async function validate() {
  const browser = await launch();
  if (!browser) return input.required || spec ? {method:'unavailable'} : syntax();
  try {
    const context = await browser.newContext({
      offline:true, acceptDownloads:false
    });
    const page = await context.newPage();
    page.setDefaultTimeout(2200);
    let error;
    page.on('pageerror', e => { error ??= e.message; });
    if (spec) {
      const report = await renderA2ui(page, context);
      if (error) throw Error(error);
      return report;
    }
    const policy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
    // The only two responses are local strings. The parent ignores storage messages
    // and mocks AI replies. There is no actual account, data or tool dispatch.
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url === host && route.request().frame() === page.mainFrame()) {
        return route.fulfill({contentType:'text/html', body:`
          <script>
            const actions = new Set(${JSON.stringify(actions)});
            addEventListener('message', e => {
              const m = e.data;
              if (m?.bridge !== 'ulemi') return;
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
        return route.fulfill({contentType:'text/html', headers:{'content-security-policy':policy},
          body:`<!doctype html><meta charset="utf-8"><script>window.__ulemiRecords={};${bridge}</script>${html}`});
      }
      return route.abort();
    });
    await page.goto(host);
    const frame = page.frame({url:host + 'app'});
    if (!frame) throw Error('App frame did not load');
    await page.waitForTimeout(100);
    if (error) throw Error(error);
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
