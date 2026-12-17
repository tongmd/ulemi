// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/connections.cjs
// ULEMI_TEST_BROWSER=chromium or webkit also exercises the visible desktop and phone flows.
'use strict';

const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {test} = require('node:test');
const {setTimeout: delay} = require('node:timers/promises');

const email = 'owner@example.test';
const alternate = 'alternate@example.test';
const login = 'fixture-owner';
const draft = {to: 'friend@example.test', subject: 'Plan', body: 'An unsent draft.'};
const secret = 'fixture-credential-must-stay-local';

// Only these executables are on the server's PATH. Record every invocation,
// including malformed ones, so even a failed attempt at a second write counts.
const stub = `#!${process.execPath}
const args = process.argv.slice(2);
const name = require('node:path').basename(process.argv[1]);
require('node:fs').appendFileSync(process.env.HOME + '/calls', JSON.stringify([name, ...args]) + '\\n');
const token = '${secret}';
console.error(token);
const reply = value => {
  const send = () => console.log(JSON.stringify(value));
  if (require('node:fs').existsSync(process.env.HOME + '/slow-' + name)) setTimeout(send,10000);
  else send();
};
if (name === 'gh' && args[0] === 'api' && args.at(-1) === 'user') {
  reply({login:'${login}', token});
} else if (name === 'gog' && args.slice(-2).join(' ') === 'auth list') {
  reply([{email:'${email}', services:['gmail','drive'], token}, {email:'${alternate}', services:['drive']}]);
} else if (name === 'gog' && args.includes('--account=${email}') && args.includes('sheets')) {
  reply([['region','cost'],['East','10'],['East'],['East','12.5']]);
} else if (name === 'gog' && args.includes('--account=${email}') && args.includes('gmail')) {
  if (args.includes('search')) {
    if (args.includes('subject:failed')) process.exit(1);
    const start=Date.now();
    const deliver=()=>{
      if(args.includes('subject:paused') && !require('node:fs').existsSync(process.env.HOME+'/release') && Date.now()-start<8000) return setTimeout(deliver,20);
      reply([{id:'abc123', subject:'Private invoice', token}]);
    };
    deliver();
  }
  else if (args.includes('drafts') && args.includes('create')) {
    setTimeout(() => reply({draftId:'draft001', message:{id:'abc123', raw: token}}), args.includes('--subject=In-flight')?1500:100);
  } else process.exitCode = 1;
} else process.exitCode = 1;
`;

async function start(children, dir, model, enabled) {
  const binary = process.env.ULEMI_BIN || resolve(__dirname, '../../../target/debug/ulemi');
  const child = spawn(binary, ['serve', '--host', '127.0.0.1', '--port', '0', '--db', join(dir, enabled + '.redb')], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {PATH: dir, HOME: dir, OPENAI_BASE_URL: model + '/v1',
      OPENAI_API_KEY: 'fixture-model-key', ...(enabled && {ULEMI_CONNECTIONS: '1'})},
  });
  children.push(child);
  const origin = await new Promise((accept, reject) => {
    let output = '';
    child.once('error', reject);
    child.once('exit', () => reject(new Error('Server exited before startup')));
    child.stderr.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      const match = output.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (match) accept(match[1]);
    });
  });
  child.origin=origin;
  return async function request(path, status = 200, data, method = data ? 'POST' : 'GET') {
    const response = await fetch(origin + '/api/' + path, {method, redirect:'error',
      headers: {'content-type':'application/json'}, body: JSON.stringify(data)});
    const raw = await response.text();
    assert.ok(!raw.includes(secret) && !raw.includes('fixture-model-key'), 'Credential leaked to client');
    assert.equal(response.status, status, method + ' ' + path);
    return raw ? JSON.parse(raw) : null;
  };
}

test('account tools require opt-in, isolate private reads, and execute approved writes once', {timeout: 45000}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ulemi-connections-'));
  const log = join(dir, 'calls');
  await writeFile(log, '');
  for (const name of ['gh', 'gog']) await writeFile(join(dir, name), stub, {mode: 0o700});
  const calls = async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  const writes = async () => (await calls()).filter(args => args.includes('drafts'));
  const errors = [];
  const mock = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/v1/handshake') return res.end('{}');
    try {
      assert.equal(req.url, '/v1/responses');
      let raw = '';
      for await (const chunk of req) raw += chunk;
      assert.ok(!raw.includes(secret), 'Credential leaked to model');
      const {input: items, tools, store} = JSON.parse(raw);
      assert.equal(store, false);
      assert.ok(Array.isArray(items), 'Unexpected web search');
      const names = tools.map(tool => tool.name);
      const output = [];
      const call = (name, args) => output.push({type:'function_call', call_id:'call_' + name, name,
        arguments:JSON.stringify(args)});
      const answer = text => output.push({type:'message', role:'assistant', content:[{type:'output_text', text}]});
      const input = items.at(-1);
      if (input.type === 'function_call_output') {
        assert.equal(input.call_id, items.at(-2).call_id);
        const data = JSON.parse(input.output);
        assert.ok(!names.includes('web_search') && !names.includes('gmail_draft'));
        if (data.error) {
          assert.equal(input.call_id,'call_gmail_search');
          answer('Lookup failed.');
        } else if (data.values) {
          assert.ok(names.includes('analyze_table') && !names.includes('gmail_search'));
          call('analyze_table',{column:'cost',group_by:'region'});
        } else if (data.groups) {
          assert.equal(data.groups[0].stats.sum,22.5);
          assert.equal(data.groups[0].missing,1);
          answer('Totals verified.');
        } else if (data.login) {
          assert.ok(!names.includes('gmail_search') && names.includes('github_profile'));
          assert.equal(data.login, login);
          answer('Profile verified.');
        } else {
          assert.ok(!names.includes('github_profile') && names.includes('gmail_get'));
          assert.equal(data.threads[0].subject, 'Private invoice');
          // A second-round call from a malicious model must fail before web search.
          call('web_search', {query:'Private invoice'});
        }
      } else if (input.content === 'disconnected') {
        assert.ok(!names.includes('gmail_search') && !names.includes('github_profile'));
        call('gmail_draft', draft);
      } else {
        assert.ok(names.includes('gmail_draft') && names.includes('github_profile'));
        if (input.content === 'profile') call('github_profile', {});
        else if (input.content === 'sheet') call('sheets_read',{spreadsheet_id:'example',range:'A1:B4'});
        else if (input.content === 'private') call('gmail_search', {query:'subject:invoice'});
        else if (input.content === 'failed-read') call('gmail_search', {query:'subject:failed'});
        else if (input.content === 'paused') call('gmail_search', {query:'subject:paused'});
        else if (input.content === 'publish') call('github_comment',{repo:'unit/test',number:'12',body:'Outside'});
        else if (input.content === 'interrupted') call('gmail_draft',{...draft,subject:'In-flight'});
        else if (input.content === 'recipient') call('gmail_draft',{...draft,to:'another@example.test'});
        else call('gmail_draft', draft);
      }
      res.end(JSON.stringify({output}));
    } catch (e) {
      errors.push(e.message);
      res.writeHead(500).end('{}');
    }
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  const model = 'http://127.0.0.1:' + mock.address().port;
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const closed = once(child, 'close');
        child.kill();
        await closed;
      }
    }
    mock.close();
    mock.closeAllConnections();
    await rm(dir, {recursive:true, force:true});
  });
  const off = await start(children, dir, model, false);
  let api = await start(children, dir, model, true);
  const connect = (client, id, account, expected = '', code = 204) =>
    client('connections/' + id, code, {account, expected}, 'PUT');
  const lastUsed = async id => (await api('connections')).find(s => s.id === id).last_used;
  const confirm = (id, confirmed) => api('desk/' + id + '/confirm', 200, {confirmed});
  const submit = id => api('desk', 202, {request_id:id, prompt:id});
  async function turn(id, status = 'done') {
    let row = await submit(id);
    for (let i = 0; i < 200 && row.status === 'running'; i++) {
      await delay(25);
      row = await api('desk/' + id);
    }
    assert.deepEqual(errors, []);
    assert.equal(row.status, status);
    return row;
  }

  assert.deepEqual(await off('connections'), []);
  await connect(off, 'gmail', email, '', 422);
  assert.deepEqual(await calls(), []);
  const services = await api('connections');
  const gmail = services.find(s => s.id === 'gmail');
  assert.equal(gmail.account, '');
  assert.equal(gmail.last_used, null);
  assert.deepEqual(gmail.available, [email]);
  assert.equal(gmail.tools.find(t => t.name === 'gmail_draft').write, true);
  assert.equal(gmail.tools.find(t => t.name === 'gmail_search').write, false);
  await turn('disconnected', 'failed');
  await connect(api, 'gmail', 'unknown@example.test', '', 422);
  await connect(api, 'gmail', email);
  await connect(api, 'github', login);
  await connect(api, 'drive', email);
  // A slow host probe affects only its suggestions, never a saved account.
  for (const [cli, slow, fast, other] of [['gh','github','gmail',email],['gog','gmail','github',login]]) {
    const marker = join(dir,'slow-'+cli);
    await writeFile(marker,'');
    const started = Date.now();
    const partial = await api('connections');
    assert.ok(Date.now()-started < 7000,'Connection list waited for a stalled CLI');
    await rm(marker);
    assert.deepEqual(partial.find(s=>s.id===slow).available,[]);
    assert.ok(partial.find(s=>s.id===slow).account);
    assert.deepEqual(partial.find(s=>s.id===fast).available,[other]);
  }
  assert.deepEqual((await api('connections')).find(s=>s.id==='gmail').available,[email]);
  assert.equal(await lastUsed('drive'), null);
  const summary = await turn('sheet');
  assert.equal(summary.answer,'Totals verified.');
  assert.deepEqual(summary.tools,[{name:'sheets_read',ok:true},{name:'analyze_table',ok:true}]);
  assert.ok(await lastUsed('drive') > 0);
  await connect(api, 'drive', alternate, email);
  assert.equal(await lastUsed('drive'), null);
  await connect(api, 'drive', email, alternate);
  assert.equal(await lastUsed('drive'), null);
  await connect(api, 'gmail', '', '', 409);
  assert.equal((await turn('profile')).answer, 'Profile verified.');
  assert.ok(await lastUsed('github') > 0);
  assert.equal(await lastUsed('gmail'), null);
  const blocked = await turn('private', 'failed');
  assert.deepEqual(blocked.tools[0], {name:'gmail_search', ok:true});
  const readAt = await lastUsed('gmail');
  assert.ok(Number.isSafeInteger(readAt) && readAt > 0);
  assert.deepEqual((await turn('failed-read')).tools,[{name:'gmail_search',ok:false}]);
  assert.equal(await lastUsed('gmail'), readAt);

  // A read started under an earlier connection must never reach the model.
  const reading=turn('paused','failed');
  const started=async ()=>(await calls()).some(args=>args.includes('subject:paused'));
  for(let i=0;i<100 && !(await started());i++) await delay(20);
  assert.ok(await started());
  await connect(api,'gmail','',email);
  assert.equal(await lastUsed('gmail'), null);
  await connect(api,'gmail',email);
  await writeFile(join(dir,'release'),'');
  const discarded=await reading;
  assert.ok(!discarded.tools.length && !JSON.stringify(discarded).includes('Private invoice'));
  assert.equal(await lastUsed('gmail'), null);

  // A proposal does not outlive access to its selected account.
  assert.equal((await turn('stale')).intent, 'confirm_tool');
  await connect(api, 'gmail', '', email);
  assert.ok(!(await api('desk')).some(row=>row.id==='stale'));
  const stale = await confirm('stale', true);
  assert.equal(stale.status, 'failed');
  await connect(api, 'gmail', email);
  assert.deepEqual(await confirm('stale', true), stale);

  for (const id of ['cancel', 'approve']) {
    const proposal = await turn(id);
    assert.equal(proposal.intent, 'confirm_tool');
    assert.equal(proposal.name, 'gmail_draft');
    assert.equal(proposal.account, email);
    assert.deepEqual(proposal.args, draft);
    assert.deepEqual(await writes(), []);
  }
  const canceled = await confirm('cancel', false);
  assert.equal(canceled.confirmation, false);
  assert.deepEqual(await confirm('cancel', true), canceled);
  assert.deepEqual(await writes(), []);
  assert.equal(await lastUsed('gmail'), null);

  const confirmations = await Promise.all(Array.from({length: 8}, () => confirm('approve', true)));
  assert.ok(confirmations.every(row => row.confirmation && ['running', 'done'].includes(row.status)));
  const done = await api('desk/approve');
  assert.equal(done.status, 'done');
  assert.equal(done.args, undefined);
  assert.deepEqual(done.tools, [{name:'gmail_draft', ok:true}]);
  assert.equal(done.tool_result.draftId,'draft001');
  assert.match(done.answer,/尚未发送/);
  const onceAt = await lastUsed('gmail');
  assert.ok(Number.isSafeInteger(onceAt) && onceAt > readAt);
  assert.deepEqual(await confirm('approve', true), done);
  assert.deepEqual(await submit('approve'), done);
  const work = await writes();
  assert.equal(work.length, 1);
  assert.deepEqual(work[0].slice(-6), ['gmail','drafts','create','--to=' + draft.to,'--subject=' + draft.subject,'--body=' + draft.body]);
  assert.deepEqual((await api('desk')).find(row => row.id === done.id), done);
  assert.deepEqual(errors, []);

  // Keep the same workspace on disk. One-time approval never becomes sticky.
  const restart = async (signal='SIGTERM') => {
    const server=children.at(-1), closed=once(server,'close');
    server.kill(signal); await closed;
    api=await start(children,dir,model,true);
  };
  const grants=async ()=>(await api('connections')).find(s=>s.id==='gmail').permissions;
  const pending=async ()=>(await api('desk')).filter(r=>r.intent==='confirm_tool').map(r=>r.id).sort();
  const allow=id=>api('desk/'+id+'/confirm',200,{confirmed:true,always:true});
  const revoke=id=>api('permissions/'+id,204,undefined,'DELETE');
  assert.deepEqual(await grants(),[]);
  const first=await turn('first');
  assert.equal(first.can_remember,true);
  assert.ok(first.expires_at>first.at);
  assert.ok(first.scope.includes(draft.to));
  assert.equal((await turn('publish')).can_remember,false);
  await api('desk/publish/confirm',422,{confirmed:true,always:true});
  await turn('racing');
  await restart();
  assert.equal(await lastUsed('gmail'), onceAt);
  assert.deepEqual(await pending(),['first','publish','racing']);
  await confirm('publish',false);
  await Promise.all(Array.from({length:24},()=>allow('first')));
  assert.equal((await writes()).length,2);
  assert.deepEqual(await pending(),['racing']);
  assert.equal((await grants()).length,1);
  const [rule]=await grants();
  assert.equal(rule.name,'gmail_draft');
  await restart();
  assert.deepEqual(await grants(),[rule]);
  // Replay the same request from multiple devices and verify exactly one write.
  const results=await Promise.all(Array.from({length:20},()=>turn('repeat')));
  assert.ok(results.every(r=>r.automatic && r.remembered && !r.args));
  assert.equal((await writes()).length,3);
  assert.ok((await grants())[0].last_used>rule.last_used);
  assert.equal((await turn('recipient')).intent,'confirm_tool');
  await confirm('recipient',false);
  await Promise.all([revoke(rule.id),revoke(rule.id)]);
  assert.deepEqual(await grants(),[]);
  assert.deepEqual(await pending(),[]);
  assert.equal((await allow('racing')).status,'failed');
  assert.equal((await writes()).length,3);
  assert.equal((await turn('again')).intent,'confirm_tool');
  await allow('again');
  assert.equal((await writes()).length,4);
  // Simulate a crash after a remote request has left the server but before
  // its receipt. Neither recovery nor replay may trigger a second write.
  await submit('interrupted');
  for(let i=0;i<150 && (await writes()).length<5;i++) await delay(20);
  assert.equal((await writes()).length,5);
  await restart('SIGKILL');
  const interrupted=await turn('interrupted','failed');
  assert.ok(interrupted.automatic && !interrupted.args);
  assert.match(interrupted.error,/重启/);
  assert.deepEqual(await confirm('interrupted',true),interrupted);
  assert.deepEqual((await api('desk')).find(row=>row.id==='interrupted'),interrupted);
  assert.equal((await writes()).length,5);
  await connect(api,'gmail','',email);
  await connect(api,'gmail',email);
  assert.deepEqual(await grants(),[]);
  assert.equal((await turn('reconnected')).intent,'confirm_tool');
  await confirm('reconnected',false);
  assert.deepEqual(await pending(),[]);
  if(process.env.ULEMI_TEST_BROWSER){
    const engine=require('playwright')[process.env.ULEMI_TEST_BROWSER];
    const options=process.env.ULEMI_TEST_BROWSER_PATH?{executablePath:process.env.ULEMI_TEST_BROWSER_PATH}:{};
    const browser=await engine.launch(options).catch(()=>engine.launch({channel:'chrome'}));
    t.after(()=>browser.close());
    const origin=children.at(-1).origin;
    for (const width of [1366,360]){
      const mobile=width<800;
      const page=await browser.newPage({viewport:{width,height:800},isMobile:mobile,hasTouch:mobile,locale:mobile?'zh-CN':'en-US'});
      page.setDefaultTimeout(8000);
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      await page.goto(origin);
      const send=async prompt=>{
        await page.fill('#goal',prompt);
        await page.click('#create');
        return page.locator('.desk-turn').filter({hasText:prompt}).last();
      };
      const prompt='Prepare a Gmail draft for '+draft.to+' today '+width;
      const chosen=await send(prompt);
      await chosen.getByRole('button',{name:/Always allow|始终允许/}).click();
      await chosen.locator('.desk-answer').waitFor();
      const [rule]=await grants();
      assert.equal(rule.name,'gmail_draft');
      await page.reload();
      const repeat=await send(prompt+' next time');
      await repeat.locator('.desk-answer').waitFor();
      assert.equal(await repeat.locator('.tool-confirm').count(),0);
      if(mobile)await page.click('#menu');
      await page.click('#connections');
      const drawer=page.locator('#drawer-body');
      await drawer.getByText('Gmail',{exact:true}).click();
      await drawer.getByText(rule.scope,{exact:true}).waitFor();
      const [remove]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/permissions/')),drawer.getByRole('button',{name:/Revoke|撤销/}).click()]);
      assert.equal(remove.status(),204);
      assert.deepEqual(await grants(),[]);
      await page.click('#close-drawer');
      const declined=await send(prompt+' after removal');
      await declined.getByRole('button',{name:/Cancel|取消/}).click();
      await declined.locator('.desk-answer').waitFor();
      if(mobile)await checkPhone(page,origin,send,drawer);
      assert.deepEqual(errors,[]);
      await page.close();
    }
    await checkToolQueue(browser,origin,errors);
    assert.equal((await writes()).length,9);
  }
  assert.deepEqual(errors,[]);
});

async function checkToolQueue(browser,origin,errors){
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'en-US'});
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  const job=await (await page.request.post(origin+'/api/library/paper-watch/open',{data:{request_id:'queue',locale:'en'}})).json();
  for(;;){
    const row=await (await page.request.get(origin+'/api/jobs/'+job.job_id)).json();
    if(row.status==='done')break;
    assert.ok(['running','queued'].includes(row.status),JSON.stringify(row));
    await delay(50);
  }
  const start=Date.now(),sent=[],confirmations=[];
  await page.clock.install({time:new Date(start)});
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.endsWith('/confirm')){
      confirmations.push(req.postDataJSON());
      return route.fulfill({status:503,json:{error:'Connection interrupted'}});
    }
    if(url.pathname.startsWith('/api/desk/') && req.method()==='GET'){
      return route.fulfill({json:{prompt:'Uncertain',status:'done',intent:'answered',answer:'Already confirmed'}});
    }
    if(url.pathname!=='/api/desk'||req.method()!=='POST')return route.continue();
    const {prompt}=req.postDataJSON();
    sent.push(prompt);
    if(prompt==='Rejected')return route.fulfill({status:409,json:{error:'App changed'}});
    if(prompt==='Failed')return route.fulfill({json:{prompt,status:'failed',error:'Action failed'}});
    if(prompt==='Next')return route.fulfill({json:{prompt,status:'done',intent:'answered',answer:'Ready'}});
    const minutes={Expired:-1,Waiting:1,Resumed:4,Uncertain:10};
    return route.fulfill({json:{prompt,status:'done',intent:'confirm_tool',account:email,name:'gmail_draft',
      args:draft,expires_at:start+minutes[prompt]*60000}});
  });
  await page.goto(origin+'/#app/'+job.app_id);
  await page.locator('.planner-papers').waitFor();
  const send=async prompt=>{
    await page.fill('#goal',prompt);
    await page.tap('#create');
  };
  const reply=page.locator('#reply'),approve=reply.getByRole('button',{name:/^(Confirm|确认执行)$/});
  for(const prompt of ['Expired','Rejected','Failed']){
    await send(prompt);
    await reply.locator('.desk-turn').filter({hasText:prompt}).locator('.desk-error.finished').waitFor();
  }
  await send('Waiting');
  await approve.waitFor();
  await send('Next');
  assert.equal(sent.at(-1),'Waiting');
  await page.clock.fastForward(120000);
  await reply.getByText('Ready',{exact:true}).waitFor();
  await send('Resumed');
  await approve.waitFor();
  // Simulate the app resuming after the deadline before its timer can fire.
  await page.clock.setSystemTime(new Date(start+300000));
  await approve.tap();
  await reply.locator('.desk-error.finished').waitFor();
  assert.deepEqual(confirmations,[]);
  await send('Uncertain');
  await approve.tap();
  await reply.getByRole('button',{name:/Check progress|查看进度/}).tap();
  await reply.getByText('Already confirmed',{exact:true}).waitFor();
  assert.deepEqual(confirmations,[{confirmed:true}]);
  assert.deepEqual(sent,['Expired','Rejected','Failed','Waiting','Next','Resumed','Uncertain']);
  await page.close();
}

async function checkPhone(page,origin,send,drawer){
  await page.addInitScript(()=>{
    window.calls=[];
    const status={calendar:'granted',contacts:'granted',biometricAvailable:true,biometricEnabled:false,biometricName:'Face ID'};
    const postMessage=async({id,action,args})=>{
      if(action==='biometric'){
        calls.push(args.enabled);
        status.biometricEnabled=args.enabled;
        return {phone:id,ok:true,data:status};
      }
      const data={status,'calendar.list':[],'contacts.find':[],
        sms:{status:'sent'},'calendar.add':{id:'saved'}};
      if(action==='calendar.add'||action==='sms')calls.push(action);
      return {phone:id,ok:action in data,data:data[action]};
    };
    Object.defineProperty(window,'webkit',{value:{messageHandlers:{ulemiPhone:{postMessage}}}});
  });
  await page.goto(origin);
  const click=name=>drawer.getByRole('button',{name,exact:true}).click();
  await click('暂时跳过');
  await page.evaluate(()=>{deviceGrants={'calendar.add':true,'calendar.list':true,'contacts.find':true};});
  await send('明天下午三点和小林开会，请加到日历，再帮我写条短信');
  await click('手动填写号码');
  await drawer.locator('input[type=tel]').fill('+12025550123');
  await click('核对日程');
  await click('返回短信草稿');
  const note=drawer.locator('textarea');
  await note.fill('新的邀请');
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  await page.evaluate(()=>{deviceGrants['calendar.add']=false;});
  await click('核对日程');
  await click('保存到手机');
  await click('取消');
  await click('返回短信草稿');
  assert.equal(await note.inputValue(),'新的邀请');
  await click('打开短信');
  await drawer.getByText('短信已发送。').waitFor();
  await click('核对日程');
  await click('保存到手机');
  await click('仅这次');
  await drawer.getByText(/已加入日历/).waitFor();
  assert.match(await drawer.innerText(),/短信已发送/);
  assert.deepEqual(await page.evaluate(()=>calls),['sms','calendar.add']);
  await page.click('#close-drawer');
  await page.click('#menu');
  await page.click('#connections');
  const toggle=drawer.locator('#biometric-toggle');
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert.match(await toggle.getAttribute('aria-label'),/Face ID/);
  await toggle.click();
  await drawer.locator('#biometric-toggle[aria-pressed=true]').waitFor();
  await toggle.click();
  await drawer.locator('#biometric-toggle[aria-pressed=false]').waitFor();
  assert.deepEqual(await page.evaluate(()=>calls),['sms','calendar.add',true,false]);
}
