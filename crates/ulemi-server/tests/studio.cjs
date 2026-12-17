// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/studio.cjs
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp, rm} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {test} = require('node:test');
const {setTimeout: delay} = require('node:timers/promises');

const skill = {id: 'brief', name: 'Brief', description: 'Brief a reader',
  body: 'Use the red-pencil style.', reference: 'Private example 53471', enabled: true};
const reply = (res, content) => res.end(JSON.stringify({choices: [{message: {role: 'assistant', content}}]}));

async function until(check) {
  for (let i = 0; i < 200; ++i) {
    const value = await check();
    if (value) return value;
    await delay(15);
  }
  assert.fail('Expected state was never observed');
}

async function start(t, handle) {
  const errors = [];
  const mock = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/handshake') return res.end('{}');
    try {
      let body = '';
      for await (const chunk of req) body += chunk;
      const data = JSON.parse(body);
      assert.equal(req.url, data.tools ? '/v1/responses' : '/v1/chat/completions');
      handle(data, res);
    } catch (error) {
      errors.push(error);
      res.writeHead(500).end();
    }
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  const origin = 'http://127.0.0.1:' + mock.address().port;
  const dir = await mkdtemp(join(tmpdir(), 'ulemi-studio-'));
  const bin = process.env.ULEMI_BIN || resolve(__dirname, '../../../target/debug/ulemi');
  const child = spawn(bin, ['serve', '--port', '0', '--db', join(dir, 'test.redb')], {
    stdio: ['ignore', 'ignore', 'pipe'], env: {HOME: dir, PATH: process.env.PATH,
      OPENAI_BASE_URL: origin + '/v1', OPENAI_API_KEY: 'fixture', ULEMI_MODEL: 'fixture-model'}
  });
  t.after(async () => {
    mock.closeAllConnections();
    mock.close();
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    await rm(dir, {recursive: true, force: true});
    assert.ifError(errors[0]);
  });
  return new Promise((ok, fail) => {
    let output = '';
    child.once('error', fail);
    child.once('exit', () => fail(new Error(output)));
    child.stderr.on('data', chunk => {
      output += chunk;
      const match = output.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (match) ok(match[1] + '/api/');
    });
  });
}

test('studio, model calls and trace receipts', {timeout: 30000}, async t => {
  const held = [], consultations = [];
  let merges = 0;
  const base = await start(t, (request, res) => {
    assert.equal(request.model, 'fixture-model');
    const {tools} = request;
    const messages = tools ? request.input : request.messages;
    assert.ok(messages.some(m => m.role === 'system' && m.content.includes('Saved style')));
    const users = messages.filter(m => m.role === 'user');
    const prompt = users[0].content;
    const visible = JSON.stringify(messages);
    if (prompt === 'automatic' && !messages.some(m => m.type === 'function_call_output')) {
      assert.deepEqual(tools.find(t => t.name === 'use_skill').parameters.properties.id.enum, [skill.id]);
      assert.ok(!visible.includes(skill.body));
      return res.end(JSON.stringify({output: [{type: 'function_call', call_id: 'one',
        name: 'use_skill', arguments: JSON.stringify({id: skill.id})}]}));
    }
    assert.ok(visible.includes(skill.body) && visible.includes(skill.reference));
    if (prompt === 'automatic' || prompt === 'explicit') {
      assert.equal(request.store, false);
      return res.end(JSON.stringify({output: [{type: 'message', role: 'assistant',
        content: [{type: 'output_text', text: 'Brief ready'}]}]}));
    }
    assert.ok(!tools?.length);
    if (users.length > 1) {
      ++merges;
      assert.ok(visible.includes('Report A'));
      assert.equal(visible.includes('Report B'), prompt === 'team');
      return reply(res, 'Combined answer');
    }
    consultations.push(messages);
    held.push(res);
  });
  const send = (path, method, data) => fetch(base + path, {method,
    headers: {'content-type': 'application/json'}, body: JSON.stringify(data)});
  const get = async path => {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    return res.json();
  };
  const save = settings => send('studio', 'PUT', settings);
  const submit = async (id, options) => {
    const res = await send('desk', 'POST', {request_id: id, prompt: id, ...options});
    assert.equal(res.status, 202);
  };
  const completed = id => until(async () => {
    const row = await get('desk/' + id);
    return row.status !== 'running' && row;
  });

  const {settings, defaults, model, tools} = await get('studio');
  assert.deepEqual(settings, defaults);
  assert.equal(model, 'fixture-model');
  assert.deepEqual(settings.skills.map(s => s.id).sort(), ['analysis', 'polish_text']);
  for (const name of ['create_app', 'analyze_table', 'install_app', 'use_skill'])
    assert.ok(tools.some(t => t.function.name === name), name);

  const edits = {...settings, skills: [skill], desktop: settings.desktop + '\nSaved style'};
  assert.equal((await save({...edits, skills: [skill, skill]})).status, 422);
  assert.equal((await save({...edits, desktop: ' '})).status, 422);
  assert.equal((await save({...edits, skills: [{...skill, id: '../bad'}]})).status, 422);
  const writes = await Promise.all(Array.from({length: 16}, (_, n) =>
    save({...edits, desktop: edits.desktop + n})));
  assert.equal(writes.filter(r => r.status === 409).length, 15);
  assert.equal(writes.filter(r => r.status === 200).length, 1);
  const saved = await writes.find(r => r.ok).json();
  assert.notEqual(saved.revision, settings.revision);
  assert.equal((await save(settings)).status, 409);
  const latest = await get('studio');
  assert.deepEqual(latest.settings, saved);
  assert.deepEqual(latest.defaults, defaults);
  const listed = JSON.stringify(latest.tools);
  assert.ok(!listed.includes(skill.reference) && !listed.includes(skill.body));

  for (const id of ['automatic', 'explicit']) {
    await submit(id, id === 'explicit' ? {skill: skill.id} : {});
    const row = await completed(id);
    assert.equal(row.answer, 'Brief ready');
    const trace = await get('traces/' + row.trace_id);
    assert.equal(trace.revision, saved.revision);
    assert.deepEqual(trace.children, []);
    assert.ok(!JSON.stringify(trace).includes(skill.reference));
    if (id === 'automatic') {
      assert.deepEqual(trace.steps.map(s => s.name), ['use_skill']);
      assert.equal(trace.steps[0].output.private, true);
    } else assert.equal(trace.skill, skill.id);
  }

  for (const id of ['team', 'degraded']) {
    const options = {team: true, skill: skill.id};
    await submit(id, options);
    // Both requests must reach the model before either can return.
    await until(() => held.length === 2);
    assert.notDeepEqual(consultations.at(-1), consultations.at(-2));
    const read = () => get('desk/' + id);
    assert.ok((await read()).children.every(c => c.status === 'running'));
    reply(held.shift(), 'Report A');
    await until(async () => (await read()).children?.some(c => c.status === 'done'));
    if (id === 'team') reply(held.shift(), 'Report B');
    else held.shift().writeHead(503).end();
    const row = await completed(id);
    assert.equal(row.answer, 'Combined answer');
    const trace = await get('traces/' + row.trace_id);
    assert.deepEqual(trace.steps, []);
    assert.deepEqual(trace.children.map(c => c.role).sort(), ['draft', 'review']);
    assert.ok(trace.children.every(c => Number.isFinite(c.total_ms)));
    assert.equal(trace.children.filter(c => c.status === 'failed').length, Number(id === 'degraded'));
    await submit(id, options);
    assert.equal((await read()).trace_id, row.trace_id);
  }
  assert.equal(consultations.length, 4);
  assert.equal(merges, 2);

  const disabled = await save({...saved, skills: [{...skill, enabled: false}]});
  assert.equal(disabled.status, 200);
  assert.ok(!(await get('studio')).tools.some(t => t.function.name === 'use_skill'));
  await submit('disabled', {skill: skill.id});
  assert.equal((await completed('disabled')).status, 'failed');
  assert.equal((await save({...await disabled.json(), skills: []})).status, 200);
  assert.deepEqual((await get('studio')).settings.skills, []);
});

test('home shortcuts reopen the same workspace app, including from another tab', {timeout: 55000}, async t => {
  const {chromium} = require('playwright');
  const {readFile} = require('node:fs/promises');
  const base = await start(t, () => assert.fail('unexpected model access'));
  const origin = new URL(base).origin;
  const entries = await (await fetch(base + 'library')).json();
  assert.equal(entries.length, 32);
  assert.equal(new Set(entries.map(item => item.id)).size, entries.length);
  assert.equal((await fetch(base + 'library/daily-draw/download/zh')).status, 404);

  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({locale: 'zh-CN', viewport: {width: 360, height: 740}});
  context.setDefaultTimeout(10000);
  const errors = [];
  context.on('weberror', event => errors.push(event.error().message));
  const page = await context.newPage();
  await page.goto(origin);
  const tile = page.locator('.mini-tile[data-demo="daily-draw"]');
  const journal = tab => tab.frameLocator('#canvas iframe:visible');
  await page.click('#examples');
  await page.locator('#drawer-body .personal-row').filter({hasText:/应用中心|Mini apps/}).click();
  await tile.waitFor();
  const demos = await page.locator('.mini-tile').evaluateAll(items => items.map(el => el.dataset.demo));
  assert.deepEqual(demos.sort(), ['reading', 'packing', 'dinner', 'research', ...entries.map(item => item.id)].sort());
  await tile.click();
  await journal(page).getByText('抽取今日一签', {exact: true}).click();
  const id = new URL(page.url()).hash.slice('#app/'.length);
  assert.match(id, /^[\w-]+$/);
  const path = '/mini/' + id + '/';
  const answer = '今天拍到了窗边的彩虹';
  await journal(page).getByLabel('我的回答').fill(answer);
  const saved = page.waitForResponse(r => r.request().method() === 'PATCH' &&
    r.url().includes('/apps/' + id + '/records/') && r.request().postData().includes(answer));
  await journal(page).getByText('保存日记', {exact: true}).click();
  assert.ok((await saved).ok());
  await page.click('#close-app');
  await page.waitForURL(url => url.pathname === '/' && !url.hash);
  await page.click('#examples');
  await page.locator('#drawer-body .personal-row').filter({hasText:/应用中心|Mini apps/}).click();
  await tile.locator('.mini-open').waitFor();
  await tile.click();
  assert.equal(await journal(page).getByLabel('我的回答').inputValue(), answer);
  assert.equal(page.url(), origin + '/#app/' + id);
  assert.deepEqual((await (await fetch(base + 'apps')).json()).apps.map(app => app.id), [id]);

  await page.click('#manage');
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    context.waitForEvent('request', req => req.url() === origin + path + '?pin=1' && req.isNavigationRequest()),
    page.waitForResponse(base + 'apps/' + id + '/shortcut').then(r => assert.equal(r.status(), 204)),
    page.click('#pin-shortcut')
  ]);
  await tab.locator('.pin-help').waitFor();
  assert.equal(tab.url(), origin + path + '#app/' + id);
  assert.equal(await tab.locator('.pin-help input').inputValue(), origin + path);
  assert.equal(await tab.locator('link[rel=manifest]').getAttribute('href'), path + 'app.webmanifest');
  assert.equal(await tab.locator('link[rel=apple-touch-icon]').getAttribute('href'), path + 'icon.png');
  assert.equal(await journal(tab).getByLabel('我的回答').inputValue(), answer);

  const response = await fetch(origin + path + 'app.webmanifest');
  assert.match(response.headers.get('content-type'), /^application\/manifest\+json/);
  const manifest = await response.json();
  assert.equal(manifest.name, '每日一签');
  for (const key of ['id', 'scope', 'start_url']) assert.equal(manifest[key], path);
  assert.equal(manifest.display, 'standalone');
  assert.deepEqual(manifest.icons, [{src: path + 'icon.png', type: 'image/png', sizes: '512x512'}]);
  const icon = await fetch(origin + manifest.icons[0].src);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  const png = Buffer.from(await icon.arrayBuffer());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);

  const downloading = tab.waitForEvent('download');
  await tab.getByText('下载快捷方式', {exact: true}).click();
  const download = await downloading;
  const mac = await tab.evaluate(() => /Mac/.test(navigator.platform));
  assert.ok(download.suggestedFilename().endsWith(mac ? '.webloc' : '.url'));
  const text = await readFile(await download.path(), 'utf8');
  assert.equal(text, mac
    ? '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>URL</key><string>' + origin + path + '</string></dict></plist>'
    : '[InternetShortcut]\r\nURL=' + origin + path + '\r\n');

  const launchTab = await context.newPage();
  // A shortcut never needs to wait for a potentially large gallery.
  let release;
  const blocked=new Promise(resolve=>{release=resolve;});
  await launchTab.route('**/api/apps?archived=false',async route=>{await blocked;await route.continue();},{times:1});
  await launchTab.goto(origin + path + '?pin=1');
  try {
    await launchTab.locator('.pin-help').waitFor();
    assert.equal(await launchTab.locator('.pin-help input').inputValue(),origin + path);
    assert.equal(launchTab.url(),origin + path + '#app/' + id);
  } finally {release();}
  await launchTab.locator('.gallery-name input').waitFor();
  assert.equal(await launchTab.locator('.gallery-name input').inputValue(),'每日一签');

  const phone = await context.newPage();
  await phone.addInitScript(()=>{
    window.calls=[];
    window.webkit={messageHandlers:{ulemiPhone:{postMessage:async msg=>{
      if (msg.action==='openSafari') window.calls.push(msg.args);
      return {ok:true};
    }}}};
  });
  await phone.goto(origin + '/#app/' + id);
  await phone.click('#manage');
  assert.match(await phone.locator('#pin-feedback').innerText(),/Safari.*分享.*添加到主屏幕/);
  assert.deepEqual(await phone.evaluate(()=>window.calls),[]);
  await phone.click('#pin-shortcut');
  await phone.waitForFunction(()=>window.calls.length===1);
  assert.deepEqual(await phone.evaluate(()=>window.calls),[{path}]);
  await phone.close();
  await launchTab.goto(origin + path);
  await launchTab.locator('#stage-title').filter({hasText: '每日一签'}).waitFor();
  assert.equal(await journal(launchTab).getByLabel('我的回答').inputValue(), answer);
  assert.equal(await launchTab.locator('#drawer').isVisible(), false);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#drawer').getByText('删除', {exact: true}).click();
  await page.waitForURL(url => url.pathname === '/' && !url.hash);
  for (const file of ['app.webmanifest', 'icon.png']) assert.equal((await fetch(origin + path + file)).status, 404);
  // Deletion closes every open copy immediately. The original shortcut must
  // also stay invalid when opened independently after that synchronization.
  await launchTab.waitForURL(origin + '/');
  await launchTab.locator('#notice').filter({hasText: '应用已移除'}).waitFor();
  await launchTab.goto(origin + path);
  await launchTab.locator('#notice').filter({hasText: '应用已移除'}).waitFor();
  assert.equal(launchTab.url(), origin + '/');
  // Loading the same new game in two windows must not create conflicting saves.
  await page.click('#examples');
  await page.locator('#drawer-body .personal-row').filter({hasText:/应用中心|Mini apps/}).click();
  await page.locator('.mini-tile[data-demo="island-mail"]').click();
  const game = p => journal(p).getByText('→',{exact:true});
  await game(page).waitFor();
  await launchTab.goto(page.url());
  await game(launchTab).waitFor();
  const ride = p => game(p).evaluate(el => JSON.parse(el.ownerDocument.defaultView.localStorage.getItem('ride')));
  assert.equal(await ride(page),null);
  assert.equal(await ride(launchTab),null);
  const move = page.waitForResponse(r => r.request().method()==='PATCH' && r.url().includes('/records/'));
  await game(page).click();
  assert.ok((await move).ok());
  await launchTab.reload();
  assert.equal((await ride(launchTab)).player,1);
  assert.deepEqual(errors, []);
});

test('concurrent launches share one installation, a deleted shortcut stays deleted', {timeout:40000}, async t=>{
  const base=await start(t,()=>assert.fail('Mini apps should not need a model to start'));
  const open=async i=>{
    const result=await fetch(base+'library/goal-board/open',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({request_id:'open-'+i,locale:'zh'})});
    assert.equal(result.status,202);
    return result.json();
  };
  const jobs=await Promise.all(Array.from({length:12},(_,i)=>open(i)));
  assert.equal(new Set(jobs.map(r=>r.job_id)).size,1);
  const id=jobs[0].app_id;
  const done=await until(async()=>{
    const row=await (await fetch(base+'jobs/'+jobs[0].job_id)).json();
    return row.status!=='queued' && row.status!=='running' && row;
  });
  assert.equal(done.status,'done');
  const stats=await (await fetch(base+'overview')).json();
  assert.deepEqual(stats.apps.map(a=>a.id),[id]);
  assert.equal(stats.apps[0].records,0);
  assert.ok(stats.apps[0].bytes>1000);
  assert.equal((await open(13)).app_id,id);
  assert.equal((await fetch(base+'apps/'+id,{method:'DELETE'})).status,204);
  const next=await open(14);
  assert.notEqual(next.app_id,id);
  assert.equal((await fetch(base+'apps/'+id)).status,404);
});
