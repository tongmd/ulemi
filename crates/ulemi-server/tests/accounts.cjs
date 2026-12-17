// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/accounts.cjs
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {once} = require('node:events');
const {mkdtemp,readFile,rm,writeFile} = require('node:fs/promises');
const {createServer} = require('node:net');
const {tmpdir} = require('node:os');
const {join,resolve} = require('node:path');
const {test} = require('node:test');
const {setTimeout:delay} = require('node:timers/promises');
const {chromium,request} = require('playwright');

test('browser challenges, single-use device codes and durable isolated workspaces',{timeout:60000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ulemi-accounts-'));
  const socket=createServer().listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port, origin='http://127.0.0.1:'+port;
  await new Promise(done=>socket.close(done));
  const mailer=join(dir,'mail'), password=randomUUID();
  await writeFile(mailer,'#!'+process.execPath+'\nrequire("node:fs").writeFileSync(__dirname+"/otp",require("node:fs").readFileSync(0));\n',{mode:0o700});
  const bin=process.env.ULEMI_BIN || resolve(__dirname,'../../../target/debug/ulemi');
  let server,browser,device;
  const stop=async()=>{
    if (!server?.pid || server.exitCode!==null || server.signalCode!==null) return;
    const done=once(server,'close'); server.kill(); await done;
  };
  t.after(async()=>{
    await device?.dispose(); await browser?.close(); await stop();
    await rm(dir,{recursive:true,force:true});
  });
  const start=()=>new Promise((ready,fail)=>{
    server=spawn(bin,['serve','--port',String(port),'--db',join(dir,'workspace.redb')],{
      stdio:['ignore','ignore','pipe'],env:{HOME:dir,PATH:process.env.PATH,OPENAI_BASE_URL:origin+'/unused',ULEMI_TOKEN:password,ULEMI_MAILER:mailer,ULEMI_SIGNIN_EMAILS:'guest@example.test',ULEMI_PUBLIC_ORIGIN:origin,
        ULEMI_GOOGLE_CLIENT_ID:'test-google',ULEMI_GOOGLE_CLIENT_SECRET:'test-only-not-shared',
        ULEMI_GOOGLE_AGENT_CLIENT_ID:'test-google-agent',ULEMI_GOOGLE_AGENT_CLIENT_SECRET:'agent-only-not-shared',
        ULEMI_GITHUB_CLIENT_ID:'test-github',ULEMI_GITHUB_CLIENT_SECRET:'test-only-not-shared'}
    });
    let log='';
    server.once('error',fail);
    server.once('exit',()=>fail(Error(log)));
    server.stderr.on('data',chunk=>{log+=chunk;if(log.includes('Ulemi listening on '+origin))ready();});
  });
  await start();
  browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  const context=()=>browser.newContext({baseURL:origin,viewport:{width:360,height:780},serviceWorkers:'block'});
  const guest=await context(), owner=await context();
  const post=(ctx,path,data={})=>ctx.request.post('/auth/'+path,{headers:{Origin:origin},data,maxRedirects:0});
  // Check the public hand-off without contacting either identity provider.
  const anon=await context();
  const pairing='/api/login-methods/device';
  const denied=await anon.request.post(pairing);
  assert.equal(denied.status(),401);
  assert.equal(denied.headers()['www-authenticate'],undefined);
  const getNoRedirect=async(ctx,path)=>ctx.request.get(path,{maxRedirects:0});
  assert.equal((await getNoRedirect(anon,'/')).headers().location,'/login');
  assert.equal((await getNoRedirect(anon,'/mini/abc-12/')).headers().location,'/login?next=/mini/abc-12/');
  for (const ua of ['UlemiMobile/1','WebView UlemiAndroid/7']) {
    const r=await anon.request.get('/',{headers:{'User-Agent':ua},maxRedirects:0});
    assert.equal(r.status(),401);
    assert.equal(r.headers()['www-authenticate'],'Basic realm="Ulemi"');
    const headers={'User-Agent':ua};
    for(const res of [await anon.request.get('/api/login-methods',{headers}),
                      await anon.request.post(pairing,{headers,data:{}})]){
      assert.equal(res.status(),401);
      assert.equal(res.headers()['www-authenticate'],'Basic realm="Ulemi"');
    }
    const refused=await anon.request.post(pairing,{headers:{...headers,Origin:'https://example.test'}});
    assert.equal(refused.status(),403);
    assert.equal(refused.headers()['www-authenticate'],undefined);
  }
  for (const [provider,host] of [['github','github.com'],['google','accounts.google.com']]) {
    const start=await getNoRedirect(anon,'/auth/'+provider+'?next=/login%3Fdevice%3D1');
    const url=new URL(start.headers().location), params=url.searchParams;
    assert.equal(url.hostname,host);
    if(provider==='google')assert.equal(params.get('client_id'),'test-google');
    assert.equal(params.get('redirect_uri'),origin+'/auth/'+provider+'/callback');
    assert.equal(params.get('code_challenge_method'),'S256');
    assert.ok(params.get('state').length>=32);
    assert.ok(!url.href.includes('test-only-not-shared'));
    const cb='/auth/'+provider+'/callback?state='+params.get('state')+'&error=access_denied';
    assert.equal((await getNoRedirect(owner,cb)).headers().location,'/login?error=1');
    assert.equal((await getNoRedirect(anon,cb)).headers().location,'/login?device=1&error=1');
    assert.equal((await getNoRedirect(anon,cb)).headers().location,'/login?error=1');
    assert.equal((await anon.request.get('/api/apps')).status(),401);
  }
  assert.equal((await anon.request.post('/auth/owner',{headers:{Origin:'https://example.test'},data:{password}})).status(),403);
  assert.equal((await post(anon,'email/start',{email:'bad@example.test,other@example.test'})).status(),422);
  assert.equal((await post(anon,'email/start',{email:'outside@example.test'})).status(),204);
  await assert.rejects(readFile(join(dir,'otp')),{code:'ENOENT'});
  assert.equal((await post(anon,'email/verify',{code:'000000'})).status(),401);
  await anon.close();
  async function onceOnly(attempt) {
    const replies=await Promise.all(Array.from({length:6},attempt));
    assert.equal(replies.filter(r=>r.ok()).length,1);
    assert.ok(replies.every(r=>r.ok() || (r.status()>=400 && r.status()<500)));
    return replies.find(r=>r.ok());
  }
  const email='guest@example.test',page=await guest.newPage();
  page.setDefaultTimeout(8000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto('/login?device=1');
  await page.click('#register');
  await page.fill('#email',email);
  await page.click('#email-form button[type=submit]');
  await page.waitForSelector('#code');
  const mail=JSON.parse(await readFile(join(dir,'otp'),'utf8'));
  assert.equal(mail.to,email);
  assert.equal((await post(owner,'email/start',{email})).status(),429);
  assert.match(mail.code,/^\d{6}$/);
  const stolen=await post(owner,'email/verify',{code:mail.code});
  assert.ok(stolen.status()>=400 && stolen.status()<500);
  assert.equal((await owner.request.get('/api/apps')).status(),401);
  await page.fill('#code',mail.code);
  const userPassword = randomUUID();
  await page.fill('#new-password',userPassword);
  await page.click('#verify-form button[type=submit]');
  await page.click('#issue');
  await page.waitForFunction(()=>document.querySelector('#pair-code').textContent.trim());
  const code=(await page.textContent('#pair-code')).trim();
  assert.match(code,/^UM-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
  assert.ok((await guest.cookies()).some(cookie=>cookie.name.endsWith('-session') && cookie.httpOnly && cookie.sameSite==='Lax'));
  await page.close();
  const returning=await context();
  const signIn=await returning.newPage();
  await signIn.goto('/login');
  await signIn.fill('#email',email);
  await signIn.fill('#login-password',userPassword);
  await signIn.click('#email-submit');
  await signIn.waitForURL(origin+'/');
  assert.equal((await (await returning.request.get('/api/phone')).json()).space,
    (await (await guest.request.get('/api/phone')).json()).space);
  await returning.close();
  const exchange=await onceOnly(()=>post(owner,'device/exchange',{code}));
  const {token}=await exchange.json();
  assert.match(token,/^ua_[0-9a-f]{64}$/);
  const basic=value=>'Basic '+Buffer.from('stone:'+value).toString('base64');
  device=await request.newContext({baseURL:origin,extraHTTPHeaders:{Authorization:basic(token)}});
  assert.equal((await device.post(pairing,{headers:{Origin:'https://example.test'}})).status(),403);
  const superseded=await (await device.post(pairing,{headers:{'User-Agent':'UlemiMobile/1'}})).json();
  const screen=await guest.newPage();
  screen.setDefaultTimeout(8000);
  await screen.goto('/');
  await screen.click('#menu');
  await screen.click('#connections');
  await screen.getByText(/Sign in on another device|在另一台设备登录/).click();
  const generate=screen.getByRole('button',{name:/Generate sign-in code|生成登录码/});
  const output=screen.locator('#drawer-body h2');
  await generate.evaluate(button=>button.click());
  assert.equal(await output.count(),0);
  await generate.click();
  await output.waitFor();
  const issued={code:await output.innerText()};
  assert.match(issued.code,/^UM-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
  assert.ok(!(await post(owner,'device/exchange',superseded)).ok());
  assert.equal((await onceOnly(()=>post(owner,'device/exchange',issued))).status(),200);
  await screen.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await output.waitFor({state:'detached'});
  await generate.click();
  await output.waitFor();
  await screen.click('#close-drawer');
  await output.waitFor({state:'detached'});
  await screen.close();
  assert.equal((await post(owner,'owner',{password})).status(),204);
  // A browser and a native session can start the same handoff. A different
  // workspace cannot consume it. Keep the entire test off the public network.
  const begin=await device.post('/api/connections/github/authorize',{data:{expected:''}});
  assert.equal(begin.status(),200);
  const grant=(await begin.json()).url;
  assert.match(new URL(grant).pathname,/^\/auth\/link\/[0-9a-f]{64}$/);
  assert.equal((await getNoRedirect(owner,grant)).headers().location,'/?connected=error');
  const link=await getNoRedirect(guest,grant);
  const params=new URL(link.headers().location).searchParams;
  assert.equal(params.get('scope'),'repo');
  assert.equal(params.get('code_challenge_method'),'S256');
  assert.equal((await getNoRedirect(guest,grant)).headers().location,'/?connected=error');
  const cb='/auth/github/callback?error=access_denied&state='+params.get('state');
  assert.equal((await getNoRedirect(guest,cb)).headers().location,'/?connected=error');
  assert.equal((await getNoRedirect(guest,cb)).headers().location,'/login?error=1');
  // A recognized phrase must only edit the original draft, never launch a task.
  {
    const view=await guest.newPage();
    view.setDefaultTimeout(7500);
    await view.addInitScript(()=>{
      window.SpeechRecognition=class {
        start(){window.testSpeech=this;}
        stop(){this.onresult({results:[[{transcript:'杭州'}]]});this.onend();}
        abort(){this.onend();}
      };
    });
    const errors=[];
    view.on('pageerror',e=>errors.push(e.message));
    await view.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await view.goto('/');
    await view.waitForFunction(()=>typeof phoneSpace==='string');
    const mic=view.locator('#dictate'), input=view.locator('#goal');
    await input.fill('去哪里旅行');
    await input.evaluate(el=>el.setSelectionRange(1,3));
    await mic.click();
    assert.equal(await mic.getAttribute('aria-pressed'),'true');
    assert.ok(await view.locator('#create').isDisabled());
    await mic.click();
    await view.waitForFunction(()=>document.querySelector('#goal').value==='去杭州旅行');
    assert.equal(await input.inputValue(),'去杭州旅行');
    await mic.click();
    await view.keyboard.press('Escape');
    assert.equal(await mic.getAttribute('aria-pressed'),'false');
    await view.evaluate(()=>window.testSpeech.stop());
    assert.equal(await input.inputValue(),'去杭州旅行');
    await mic.click();
    await input.fill('保留新草稿');
    await view.evaluate(()=>window.testSpeech.stop());
    assert.equal(await input.inputValue(),'保留新草稿');
    await view.evaluate(()=>galleryNew());
    const maker=view.locator('.gallery-new');
    await maker.locator('[data-dictate]').click();
    await maker.locator('[data-dictate]').click();
    assert.equal(await maker.locator('textarea').inputValue(),'杭州');
    assert.equal(await input.inputValue(),'保留新草稿');
    await view.click('#close-drawer');
    await view.click('#menu');
    await view.click('#connections');
    await view.getByText(/^(Sign-in methods|登录方式)$/).click();
    await view.getByText(/^(Link Google|绑定 Google)$/).click();
    await view.locator('#drawer-body input[type=password]').fill('wrong-password');
    await view.locator('#drawer-body .primary').click();
    await view.locator('#drawer-body .inline-error').waitFor();
    assert.ok(await guest.request.get('/api/login-methods').then(r=>r.ok()));
    assert.deepEqual(errors,[]);
    await view.close();
  }

  for (const width of [360,1366]) {
    const view=await guest.newPage();
    view.setDefaultTimeout(6000);
    await view.setViewportSize({width,height:800});
    const errors=[];
    view.on('pageerror',e=>errors.push(e.message));
    await view.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await view.goto('/');
    if (width<800) await view.click('#menu');
    await view.click('#connections');
    const sheet=view.locator('#drawer-body');
    await sheet.getByText('Notion',{exact:true}).click();
    const input=sheet.locator('input[type=password]');
    await input.fill('local-test-value');
    await view.click('#close-drawer');
    await view.waitForFunction(()=>!document.querySelector('#drawer-body input[type=password]')?.value);
    if (width<800) await view.click('#menu');
    await view.click('#connections');
    await sheet.getByText(/Google (Calendar|日历)/).click();
    const [start,response]=await Promise.all([
      view.waitForRequest('https://accounts.google.com/**'),
      view.waitForResponse(r=>r.url().endsWith('/api/connections/calendar/authorize')),
      sheet.getByRole('button',{name:/Sign in to connect|登录并连接/}).click(),
    ]);
    assert.equal(response.status(),200);
    assert.ok(start,'OAuth authorization did not leave the workspace');
    const auth=new URL(start.url()).searchParams;
    assert.equal(auth.get('client_id'),'test-google-agent');
    const scopes=auth.get('scope');
    assert.ok(scopes.includes('/auth/calendar.events') && !scopes.includes('drive'));
    assert.deepEqual(errors,[]);
    await view.close();
  }
  assert.ok((await (await guest.request.get('/api/connections')).json()).every(s=>!s.account));
  const install=async (ctx,label)=>{
    const res=await ctx.request.post('/api/library/packing/open',{headers:{Origin:origin},data:{request_id:randomUUID()}});
    assert.equal(res.status(),202);
    const {job_id,app_id}=await res.json();
    for (;;) {
      const job=await (await ctx.request.get('/api/jobs/'+job_id)).json();
      if (job.status==='done') break;
      assert.ok(['queued','running'].includes(job.status),job.status);
      await delay(20);
    }
    const records='/api/apps/'+app_id+'/records';
    assert.equal((await ctx.request.put(records+'/node.notes',{headers:{Origin:origin,'Content-Type':'application/json'},data:JSON.stringify(label)})).status(),204);
    return records;
  };
  const [mine,theirs]=await Promise.all([install(owner,'owner'),install(guest,'guest')]);
  assert.notEqual(mine,theirs);
  for (const [ctx,path] of [[guest,mine],[owner,theirs]]) {
    assert.equal((await ctx.request.get(path)).status(),404);
    assert.equal((await ctx.request.put(path+'/node.notes',{headers:{Origin:origin,'Content-Type':'application/json'},data:'"other"'})).status(),404);
  }
  await stop(); await start();
  for (const [client,path,value] of [[guest.request,theirs,'guest'],[owner.request,mine,'owner'],[device,theirs,'guest']]) {
    const row=await client.get(path);
    assert.equal(row.status(),200);
    assert.equal((await row.json())['node.notes'],value);
  }
  assert.equal((await device.post('/auth/logout')).status(),204);
  assert.equal((await device.get('/api/apps')).status(),401);
  for (const ctx of [guest,owner]) {
    assert.equal((await post(ctx,'logout')).status(),204);
    assert.equal((await ctx.request.get('/api/apps')).status(),401);
  }
  assert.equal((await device.get(mine,{headers:{Authorization:basic(password)}})).status(),200);
  assert.equal((await post(guest,'email/start',{email:email.toUpperCase()})).status(),204);
  const fresh=JSON.parse(await readFile(join(dir,'otp'),'utf8'));
  const verified=await onceOnly(()=>post(guest,'email/verify',{code:fresh.code}));
  assert.equal(verified.status(),204);
  for (let i=0;i<30;i++) assert.equal((await post(owner,'owner',{password:'incorrect'})).status(),401);
  assert.equal((await post(owner,'owner',{password})).status(),429);
  assert.equal((await (await guest.request.get(theirs)).json())['node.notes'],'guest');
});
