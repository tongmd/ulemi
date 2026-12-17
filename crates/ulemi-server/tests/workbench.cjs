// cargo build -p ulemi-server && node crates/ulemi-server/tests/workbench.cjs
// Requires Playwright and Chromium or Chrome. ULEMI_BIN can select a different build.
'use strict';

const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {test} = require('node:test');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');

function startServer(dir) {
  const binary = process.env.ULEMI_BIN || resolve(__dirname, '../../../target/debug/ulemi');
  const server = spawn(binary, ['serve', '--host', '127.0.0.1', '--port', '0', '--db', join(dir, 'test.redb')], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {PATH: process.env.PATH, HOME: dir, NODE_PATH: process.env.NODE_PATH,
      PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
      ULEMI_BROWSER_CHECKS: process.env.ULEMI_BROWSER_CHECKS, OPENAI_BASE_URL: 'http://127.0.0.1:1'},
  });
  const ready = new Promise((accept, reject) => {
    let output = '';
    server.once('error', reject);
    server.once('exit', () => reject(new Error('Server exited before startup\n' + output)));
    server.stderr.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      const address = output.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (address) accept(address[1]);
    });
  });
  return {server, ready};
}

async function confirm(page, button, expected) {
  const [dialog] = await Promise.all([
    page.waitForEvent('dialog').then(async dialog => {
      await dialog.accept();
      return dialog;
    }),
    button.click(),
  ]);
  assert.equal(dialog.type(), 'confirm');
  assert.match(dialog.message(), expected);
}

test('packing workbench with local actions, conflicts, schedules and version restore', {timeout: 60000}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ulemi-workbench-'));
  const {server, ready} = startServer(dir);
  let browser;
  t.after(async () => {
    await browser?.close();
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
    await rm(dir, {recursive: true, force: true});
  });

  const origin = await ready;
  browser = await chromium.launch().catch(() => chromium.launch({channel: 'chrome'}));
  const page = await browser.newPage({locale: 'en-US', timezoneId: 'America/New_York', baseURL: origin});
  page.setDefaultTimeout(18000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const button = name => page.getByRole('button', {name, exact: true});
  const drawer = page.locator('#drawer');
  const close = () => page.locator('#close-drawer').click();
  async function manage(name) {
    await page.locator('#manage').click();
    await button(name).click();
  }
  async function api(path, data) {
    const response = await page.request.fetch(path, {method: data ? 'POST' : 'GET', data});
    assert.ok(response.ok(), path + ' returned ' + response.status() + ' ' + await response.text());
    return response.json();
  }

  await page.goto('/');
  await page.click('#examples');
  await page.locator('#drawer-body .personal-row').filter({hasText:/应用中心|Mini apps/}).click();
  await button('Trip Packing').click();
  await page.locator('#stage-title').getByText('Trip Packing', {exact: true}).waitFor();
  const id = new URL(page.url()).hash.split('/')[1];
  const app = '/api/apps/' + id;
  const records = () => api(app + '/records');
  const notes = page.locator('#canvas [data-key="node.notes"]');
  const passport = page.getByRole('checkbox', {name: 'Passport'});
  await passport.check();
  const [run] = await Promise.all([
    page.waitForRequest(req => req.url() === origin + app + '/runs' && req.method() === 'POST'),
    button('Save unpacked items').click(),
  ]);
  await page.locator('#reply p').getByText('Charger Travel journal', {exact: true}).waitFor();
  assert.match(await page.locator('#reply .tool-trace').innerText(), /remaining.*Unpacked items/);
  const request = run.postDataJSON();
  assert.equal(request.action, 'remaining');
  assert.equal((await api(app + '/runs', request)).status, 'done');
  assert.deepEqual(Object.values(await api(app + '/notes')), [
    {title: 'Unpacked items', text: 'Charger\nTravel journal'},
  ]);

  // Minimize must retain this live view, including state that has never reached the server.
  const original = await notes.elementHandle();
  const draft = page.locator('#goal');
  await draft.fill('Unsent draft');
  await page.locator('#minimize').click();
  await page.locator('#stage').waitFor({state: 'hidden'});
  await page.click('#nav-apps');
  await page.locator(`#cards [data-id="${id}"][data-state="open"]`).click();
  await notes.waitFor();
  assert.ok(await notes.evaluate((field, before) => field === before, original));
  assert.equal(await draft.inputValue(), 'Unsent draft');
  assert.ok(await passport.isChecked());

  // Simulate another client committing a change after the browser read the field.
  for (const [choice, remote, local, expected] of [
    ['Use server value', 'Shared draft', 'My draft', 'Shared draft'],
    ['Keep mine', 'Newer shared draft', 'My final text', 'My final text'],
  ]) {
    const edit = await page.request.put(app + '/records/node.notes', {
      headers: {'content-type': 'application/json'}, data: JSON.stringify(remote),
    });
    assert.equal(edit.status(), 204);
    await notes.fill(local);
    await drawer.locator('.conflict').waitFor();
    const comparison = await drawer.locator('.conflict').innerText();
    assert.ok(comparison.includes(remote) && comparison.includes(local), comparison);
    assert.equal((await records())['node.notes'], remote);
    await button(choice).click();
    await drawer.waitFor({state: 'hidden'});
    assert.equal(await notes.inputValue(), expected);
    assert.equal((await records())['node.notes'], expected);
  }

  // Two independent clients. Leave an edit in flight on the phone during the revision.
  const mobile=await browser.newPage({baseURL:origin,locale:'en-US',timezoneId:'America/New_York',isMobile:true,hasTouch:true,viewport:{width:375,height:760}});
  mobile.setDefaultTimeout(8000);
  mobile.on('pageerror',error=>errors.push(error.message));
  const notesURL=origin+app+'/records/node.notes';
  let capture;
  const intercepted=new Promise(resolve=>{capture=resolve;});
  const patches=[];
  await mobile.route('**/*',route=>{
    const request=route.request();
    if (request.method()==='PATCH' && request.url()===notesURL) {
      patches.push(request.postDataJSON());
      if (patches.length===1) return capture(route);
    }
    return new URL(request.url()).origin===origin ? route.continue() : route.abort();
  });
  await mobile.goto(page.url());
  const mobileNotes=mobile.locator('#canvas [data-key="node.notes"]');
  await mobileNotes.waitFor();
  const firstVersion=await api(app);
  await mobileNotes.fill('First draft');
  // The request event can precede interception. Own the paused route before revising.
  const edit=await intercepted;
  assert.equal(patches[0].expected_version,1);
  assert.equal(patches[0].value,'First draft');
  await mobileNotes.fill('Phone draft');
  // Hold a real confirmation UI and its next queued message open across the update.
  const sent=[];
  await page.route(origin+'/api/desk',route=>{
    if (route.request().method()!=='POST') return route.continue();
    const {prompt}=route.request().postDataJSON();
    sent.push(prompt);
    return route.fulfill({json:sent.length===1
      ? {status:'done',intent:'confirm_tool',name:'calendar_create_event',args:{},prompt,account:'test'}
      : {status:'done',intent:'answered',answer:'Queue delivered',prompt}});
  });
  await page.route('**/api/desk/*/confirm',route=>route.fulfill({json:{status:'done',intent:'answered',answer:'Canceled'}}));
  const decline=page.locator('#reply .tool-confirm button:last-child');
  for (const message of ['Add a trip reminder','Review my list']) {
    await draft.fill(message);
    await page.click('#create');
    await decline.waitFor();
  }
  await draft.fill('Unsent draft');
  // Use a validated JSON patch to add a selection action without contacting a model.
  const revision=await mobile.request.post(app + '/revise', {data:{
    request_id: 'add-selection', expected_version: 1, patch: [
      {op: 'replace', path: '/title', value: 'Packing v2'},
      {op: 'add', path: '/actions/-', value: {
        id: 'copy', label: 'Copy selection', steps: [{op: 'selected'}, {op: 'set_field', field: 'notes'}],
      }},
      {op: 'add', path: '/root/children/-', value: {id: 'extras', type: 'List', props: {items: ['Umbrella', 'Scarf']}}},
      {op: 'add', path: '/root/children/-', value: {id: 'copy-button', type: 'Button', props: {label: 'Copy selection', action: 'copy'}}},
    ],
  }});
  assert.equal(revision.status(),202,await revision.text());
  const {job_id}=await revision.json();
  let result;
  for (let attempt = 0; attempt < 180; attempt++) {
    result = await api('/api/jobs/' + job_id);
    if (['done', 'failed', 'interrupted'].includes(result.status)) break;
    await delay(100);
  }
  assert.equal(result.status, 'done', result.error);
  assert.equal((await page.request.get(app+'/records?version=1')).status(),409);
  assert.deepEqual(await api(app+'/records?version=2'),await records());
  // Isolate the version guard while the expected field value still matches.
  assert.equal((await records())['node.notes'],patches[0].expected);
  assert.equal((await page.request.patch(notesURL,{data:patches[0]})).status(),409);
  assert.equal((await records())['node.notes'],patches[0].expected);
  assert.equal((await page.request.put(notesURL,{
    headers:{'content-type':'application/json'},data:JSON.stringify('New version text'),
  })).status(),204);
  async function resume(client,event) {
    const [read]=await Promise.all([
      client.waitForResponse(r=>r.url()===origin+app+'/records?version=1'),
      client.evaluate(event=>(event==='online'?window:document).dispatchEvent(new Event(event)),event),
    ]);
    assert.equal(read.status(),409);
  }
  await resume(mobile,'online');
  assert.equal(await mobileNotes.inputValue(),'Phone draft');
  assert.equal(await mobile.locator('#notice button').count(),0);
  const [rejected]=await Promise.all([
    mobile.waitForResponse(response=>response.request()===edit.request()),
    edit.continue(),
  ]);
  assert.equal(rejected.status(),409);
  const conflict=mobile.locator('#drawer .conflict');
  await conflict.waitFor();
  await resume(mobile,'visibilitychange');
  assert.match(await conflict.innerText(),/Phone draft/);
  assert.match(await conflict.innerText(),/New version text/);
  assert.equal(await conflict.getByRole('button',{name:'Keep mine'}).count(),0);
  assert.equal(await mobile.locator('#notice button').count(),0);
  assert.equal((await records())['node.notes'],'New version text');
  await mobile.getByRole('button',{name:'Use server value'}).tap();
  await mobile.getByRole('button',{name:'Copy selection'}).waitFor();
  assert.equal(await mobileNotes.inputValue(),'New version text');
  assert.equal(patches.length,1);

  await resume(page,'visibilitychange');
  assert.ok(await decline.isVisible());
  assert.equal(await page.locator('#notice button').count(),0);
  assert.deepEqual(sent,['Add a trip reminder']);
  await decline.click();
  await page.locator('#reply').getByText('Queue delivered').waitFor();
  assert.deepEqual(sent,['Add a trip reminder','Review my list']);
  await button('Load update').waitFor();
  assert.ok(await notes.evaluate((field,before)=>field===before,original));
  assert.equal(await notes.inputValue(),'My final text');
  assert.equal(await draft.inputValue(),'Unsent draft');
  await button('Load update').click();
  await button('Copy selection').waitFor();
  assert.equal(await notes.inputValue(),'New version text');
  assert.equal(await draft.inputValue(),'Unsent draft');

  // If the revision lands just after GET app, the initial open must fetch the new spec.
  await mobile.route(origin+app,route=>route.fulfill({json:firstVersion}),{times:1});
  await mobile.reload();
  await mobile.getByRole('button',{name:'Copy selection'}).waitFor();
  assert.equal(await mobileNotes.inputValue(),'New version text');
  await mobile.close();
  for (const expected of ['Passport', 'Scarf']) {
    if (expected === 'Scarf') await button('Scarf').click();
    await button('Copy selection').click();
    await page.locator('#reply p').getByText(expected, {exact: true}).waitFor();
    assert.equal(await notes.inputValue(), expected);
    assert.equal((await records())['node.notes'], expected);
  }

  await manage('Schedules');
  const form = drawer.locator('.schedule-form');
  await form.waitFor();
  assert.deepEqual(await form.locator('select').first().locator('option').allTextContents(), ['Save unpacked items']);
  await form.locator('select').last().selectOption('3600000');
  assert.equal(await form.locator('select').last().locator('option:checked').innerText(), 'Hourly');
  await button('Add schedule').click();
  await button('Pause').click();
  await button('Resume').waitFor();
  const schedules = () => api(app + '/schedules');
  const paused = await schedules();
  assert.equal(paused.length, 1);
  assert.equal(paused[0].enabled, false);
  assert.equal(paused[0].interval_ms, 3600000);
  await button('Resume').click();
  await button('Pause').waitFor();
  assert.equal((await schedules())[0].enabled, true);
  await close();

  const before = await records();
  await manage('Versions');
  const old = drawer.locator('article').filter({hasText: 'Trip Packing'});
  await old.getByRole('button', {name: 'Preview'}).click();
  await old.locator('.version-preview').waitFor();
  assert.equal((await api(app)).version, 2);
  await confirm(page, old.getByRole('button', {name: 'Restore'}), /v1/);
  await page.locator('#stage-title').getByText('Trip Packing', {exact: true}).waitFor();
  assert.equal((await api(app)).version, 3);
  assert.deepEqual(await records(), before);
  assert.ok(await passport.isChecked());
  assert.equal(await notes.inputValue(), 'Scarf');
  assert.equal(await button('Copy selection').count(), 0);
  const [stale] = await schedules();
  assert.ok(stale.stale && !stale.enabled);
  await manage('Schedules');
  await confirm(page, button('Delete'), /Delete this schedule/);
  await drawer.locator('article').waitFor({state: 'detached'});
  assert.deepEqual(await schedules(), []);
  // Let the actual timer call the same action without a model key.
  await close();
  const plan=await api(app+'/schedules',{
    request_id:'fire-once',action:'remaining',first_at:Date.now()+500,interval_ms:86400000,
    confirmed:true,expected_version:3,
  });
  for (let attempt=0;attempt<60;attempt++) {
    if ((await schedules())[0].last_status==='done') break;
    await delay(100);
  }
  assert.equal((await schedules())[0].last_status,'done');
  const [pending]=await api('/api/schedules');
  assert.ok(pending.unread && pending.last_checked_at >= pending.last_at);
  assert.equal(pending.batch.job_id,pending.last_job_id);
  const phone=await browser.newPage({locale:'en-US',timezoneId:'America/New_York',viewport:{width:320,height:640},isMobile:true,hasTouch:true});
  phone.setDefaultTimeout(5000);
  await phone.goto(origin);
  const brief=phone.locator('#task-brief');
  await brief.waitFor();
  assert.match(await brief.innerText(),/Trip Packing.*New results/s);
  await phone.fill('#goal','my draft');
  assert.ok(!await brief.isVisible());
  await phone.fill('#goal','');
  await phone.locator('#goal').blur();
  await phone.tap('#hide-brief');
  await phone.reload();
  await phone.waitForFunction(()=>document.querySelector('#task-count').textContent==='1');
  assert.ok(!await brief.isVisible());
  assert.equal((await schedules())[0].unread,true);
  // The other device can still open the exact unread delivery from chat.
  await page.evaluate(()=>taskSnapshot());
  assert.ok(!await page.locator('#task-brief').isVisible());
  await page.goto(origin);
  await Promise.all([
    page.waitForResponse(r=>r.url()===origin+app+'/schedules/'+plan.id+'/read' && r.request().method()==='PUT'),
    page.click('#open-brief')
  ]);
  assert.equal(await page.locator('#drawer-title').innerText(),'Trip Packing');
  await page.locator('#task-brief').waitFor({state:'hidden'});
  await close();
  assert.equal((await schedules())[0].unread,false);
  await phone.close();
  await page.goto(origin+'/#app/'+id);
  await page.locator('#stage-title').getByText('Trip Packing',{exact:true}).waitFor();
  const replies=await Promise.all([1,2].map(()=>page.request.put(app+'/schedules/'+plan.id+'/read',{data:{slot:pending.batch.slot}})));
  assert.ok(replies.every(response=>response.ok()));
  assert.equal((await schedules())[0].unread,false);
  assert.equal(Object.keys(await api(app+'/notes')).length,2);
  assert.equal((await page.request.delete(app+'/schedules/'+plan.id)).status(),204);

  // The excerpt action should receive only the user's highlighted passage.
  await page.locator('#minimize').click();
  await page.click('#examples');
  await page.locator('#drawer-body .personal-row').filter({hasText:/应用中心|Mini apps/}).click();
  await button('Research Card Workbench').click();
  const source=page.locator('textarea[data-key="node.source"]');
  await source.fill('First paragraph.\nSecond paragraph.');
  await source.evaluate(el=>el.setSelectionRange(17,34));
  await button('Save selected text').click();
  await page.locator('#reply p').getByText('Second paragraph.',{exact:true}).waitFor();
  const research=new URL(page.url()).hash.split('/')[1];
  assert.deepEqual(Object.values(await api('/api/apps/'+research+'/notes')),[{title:'Excerpt',text:'Second paragraph.'}]);
  assert.deepEqual(errors, []);
});
