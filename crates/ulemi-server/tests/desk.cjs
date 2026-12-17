// cargo build -p ulemi-server && node crates/ulemi-server/tests/desk.cjs
// Requires Playwright and Chromium or Chrome. All model requests stay on loopback.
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
const {chromium} = require('playwright');

const model = 'gpt-6.3-astra';
const first = 'What is the capital of Japan?';
const follow = 'Which island is that city on?';
const slow = 'How many hours are in a week?';
const fast = 'How many minutes are in an hour?';
const failure = 'What is the current weather in Tokyo?';
const create = 'Create a reusable app for my weekly groceries.';
const checked = 'Which groceries have I checked?';
const read = 'Check Weekly groceries for Rice, its current version and any scheduled actions.';
const math = 'What is 6 times 7, and how many meters are in 2.5 km?';
const search = 'Look up the latest public market bulletin.';
const past = 'Find my earlier question about Japan.';
const blocked = new Map([
  ['Read the weekly list and tell me what is checked.', 'web_search'],
  ['Read the grocery list and summarize it.', 'create_app'],
  ['Read my shopping checklist and count the items.', 'operate_app'],
]);
const privateTools = new Set(['read_app', 'list_schedules', 'list_versions', 'search_records', 'search_conversations',
  'calculate', 'statistics', 'convert_units', 'format_json', 'encode_text']);
const query = 'Most recent public market bulletin';
const source = {url: 'https://example.org/bulletin', title: 'Market bulletin'};
const replies = new Map([
  [first, 'Tokyo. <img src=x>'],
  [follow, 'Honshu.'],
  [slow, 'There are 168 hours in a week.'],
  [fast, 'There are 60 minutes in an hour.'],
  [checked, 'Rice is checked.'],
  [read, 'Rice is checked. Version 1 has no schedules.'],
  [math, 'The product is 42 and the distance is 2500 m.'],
  [search, 'The market bulletin is available.'],
  [past, 'You asked for the capital of Japan.'],
]);
const spec = {mode: 'a2ui', title: 'Weekly groceries',
  root: {id: 'groceries', type: 'Checklist', props: {items: ['Rice', 'Milk']}}};

function toolCall(name, args) {
  return {type: 'function_call', id: 'fc_' + name, call_id: 'call_' + name, name, arguments: JSON.stringify(args)};
}

async function start(t, mock) {
  const dir = await mkdtemp(join(tmpdir(), 'ulemi-desk-'));
  const binary = process.env.ULEMI_BIN || resolve(__dirname, '../../../target/debug/ulemi');
  const child = spawn(binary, ['serve', '--host', '127.0.0.1', '--port', '0', '--db', join(dir, 'test.redb')], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {PATH: process.env.PATH, HOME: dir, NODE_PATH: process.env.NODE_PATH,
      PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
      ULEMI_BROWSER_CHECKS: process.env.ULEMI_BROWSER_CHECKS,
      OPENAI_API_KEY: 'local-test', OPENAI_BASE_URL: mock + '/v1'},
  });
  t.after(async () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
    await rm(dir, {recursive: true, force: true});
  });
  return new Promise((accept, reject) => {
    let output = '';
    child.once('error', reject);
    child.once('exit', () => reject(new Error('Server exited before startup\n' + output)));
    child.stderr.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      const address = output.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (address) accept(address[1]);
    });
  });
}

test('homepage answers, concurrent tasks, history and explicit creation', {timeout: 60000}, async t => {
  const errors = [], calls = [];
  const calculation = [
    {type: 'reasoning', id: 'rs_math', summary: [], encrypted_content: 'opaque-fixture'},
    toolCall('calculate', {expression: '6 * 7'}),
    toolCall('convert_units', {value: 2.5, from: 'km', to: 'm'}),
  ];
  let release;
  const held = new Promise(done => { release = done; });
  const mock = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    try {
      assert.equal(req.method, 'POST');
      let body = '';
      for await (const chunk of req) body += chunk;
      const data = JSON.parse(body);
      assert.equal(data.model, model);
      if (req.url === '/v1/chat/completions') {
        assert.equal(data.tools, undefined);
        assert.equal(data.response_format.type, 'json_object');
        assert.ok(data.messages.at(-1).content.includes(create), 'Only explicit creation should generate an AppSpec');
        calls.push('generate');
        return res.end(JSON.stringify({choices: [{message: {role: 'assistant', content: JSON.stringify(spec)}}]}));
      }
      assert.equal(req.url, '/v1/responses');
      assert.equal(data.store, false);
      assert.equal(data.messages, undefined);
      if (typeof data.input === 'string') {
        calls.push('web_search');
        assert.equal(data.input, query);
        assert.deepEqual(data.tools, [{type: 'web_search'}]);
        assert.ok(!body.includes(spec.title) && !body.includes(replies.get(read)));
        const citation = {type: 'url_citation', ...source};
        return res.end(JSON.stringify({output: [
          {type: 'web_search_call', status: 'completed'},
          {type: 'message', content: [{type: 'output_text', text: replies.get(search), annotations: [
            citation, citation, {type: 'url_citation', url: 'file:///ignored'},
          ]}]},
        ]}));
      }
      const {input, tools} = data;
      assert.equal(data.reasoning.effort, 'low');
      assert.ok(tools.every(t => t.type === 'function' && t.name && t.parameters && t.strict === false && !t.function));
      const output = [];
      function call(name, args) {
        assert.ok(tools.some(t => t.name === name));
        output.push(toolCall(name, args));
      }
      const answer = text => output.push({type: 'message', role: 'assistant', content: [{type: 'output_text', text}]});
      const question = input.filter(m => m.role === 'user').at(-1).content;
      if (question === 'Retrieve my design files.' || question === 'Plan lunch.') {
        const all = JSON.stringify(input);
        assert.ok(all.includes('Mochi') && all.includes('Keep it simple'));
        assert.ok(!all.includes('other-identity') && !all.includes('old city'));
        if (question === 'Retrieve my design files.') {
          assert.ok(all.includes('phone.contacts') && all.includes('denied'));
          assert.ok(all.includes('new city'));
          assert.ok(!all.includes('injected-data'));
          call('show_connection', {id:'drive'});
        } else {
          assert.ok(!all.includes('new city'));
          answer('Lunch.');
        }
        return res.end(JSON.stringify({output}));
      }
      const prompt = [...replies.keys(), ...blocked.keys(), failure, create].find(q => question.includes(q));
      assert.ok(prompt, 'Unexpected desk prompt');
      calls.push(prompt);
      const results = input.filter(m => m.type === 'function_call_output');
      const byId = new Map(results.map(m => [m.call_id, JSON.parse(m.output)]));
      if (prompt === follow) {
        assert.ok(JSON.stringify(input).includes(first));
        assert.ok(JSON.stringify(input).includes(replies.get(first)));
      }
      if (prompt === failure) {
        res.writeHead(503);
        return res.end(JSON.stringify({error: {message: 'Fixture unavailable'}}));
      }
      if (prompt === slow) await held;
      if (prompt === create) call('create_app', {});
      else if (prompt === checked && !results.length) {
        assert.ok(tools.some(t => t.name === 'get_weather'));
        call('get_app_state', {});
      } else if (prompt === checked) {
        const {fields} = byId.get('call_get_app_state');
        assert.deepEqual(fields.filter(field => field.checked).map(field => field.label), ['Rice']);
        answer(replies.get(checked));
      } else if (prompt === search) call('web_search', {query});
      else if (prompt === math && !results.length) {
        for (const item of calculation.slice(1)) assert.ok(tools.some(t => t.name === item.name));
        output.push(...calculation);
      } else if (prompt === math) {
        assert.equal(results.length, 2);
        assert.deepEqual(input.slice(-5), [...calculation, ...results]);
        assert.equal(byId.get('call_calculate').result, 42);
        assert.equal(byId.get('call_convert_units').result, 2500);
        assert.equal(byId.get('call_convert_units').unit, 'm');
        answer(replies.get(math));
      } else if (prompt === past && !results.length) {
        call('search_conversations', {query:'Japan'});
      } else if (prompt === past) {
        const hits = byId.get('call_search_conversations').matches;
        assert.equal(hits.length, 1);
        assert.equal(hits[0].prompt, first);
        assert.equal(hits[0].answer, replies.get(first));
        assert.deepEqual(new Set(tools.map(tool => tool.name)), privateTools);
        answer(replies.get(past));
      } else if ((prompt === read || blocked.has(prompt)) && !results.length) {
        const reader = tools.find(tool => tool.name === 'read_app');
        const [app_id] = reader.parameters.properties.app_id.enum;
        call('read_app', {app_id});
      } else if (prompt === read || blocked.has(prompt)) {
        const {id, fields} = byId.get('call_read_app');
        assert.ok(id);
        assert.deepEqual(fields.filter(field => field.checked).map(field => field.label), ['Rice']);
        assert.deepEqual(new Set(tools.map(tool => tool.name)), privateTools);
        if (blocked.has(prompt)) {
          // A model can still return an unoffered call. The server must reject it before dispatch.
          const name = blocked.get(prompt);
          const args = name === 'web_search' ? {query: 'Private list: Rice'} : name === 'operate_app' ? {app_id: id} : {};
          output.push(toolCall(name, args));
        } else if (results.length === 1) {
          call('search_records', {query: 'Rice'});
          call('list_versions', {app_id: id});
          call('list_schedules', {app_id: id});
        } else {
          assert.equal(results.length, 4);
          const hits = byId.get('call_search_records').apps;
          assert.deepEqual(hits.map(app => app.id), [id]);
          assert.deepEqual(hits[0].fields.map(f => [f.label, f.checked]), [['Rice', true]]);
          const versions = byId.get('call_list_versions');
          assert.equal(versions.app_id, id);
          assert.equal(versions.current_version, 1);
          assert.equal(versions.versions.length, 1);
          const schedules = byId.get('call_list_schedules');
          assert.equal(schedules.app_id, id);
          assert.deepEqual(schedules.schedules, []);
          answer(replies.get(read));
        }
      } else answer(replies.get(prompt));
      res.end(JSON.stringify({model, output}));
    } catch (error) {
      errors.push(error.message);
      res.writeHead(500);
      res.end('{}');
    }
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  t.after(() => { release(); mock.close(); mock.closeAllConnections(); });
  const origin = await start(t, 'http://127.0.0.1:' + mock.address().port);
  const browser = await chromium.launch().catch(() => chromium.launch({channel: 'chrome'}));
  t.after(() => browser.close());
  const page = await browser.newPage({locale: 'en-US', timezoneId: 'America/New_York', baseURL: origin});
  const headers = {'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document'};
  const home = await page.request.get('/', {headers});
  assert.equal(home.status(), 200);
  assert.equal(home.headers()['cache-control'], 'private, no-store');
  assert.equal((await page.request.get('/ulemi.apk', {headers})).status(), 404);
  assert.equal((await page.request.get('/api/apps', {headers})).status(), 403);
  assert.equal((await page.request.get('/', {headers:{...headers,'sec-fetch-dest':'iframe'}})).status(), 403);
  assert.equal((await page.request.post('/api/desk', {headers})).status(), 403);
  page.setDefaultTimeout(12000);
  const submissions = [];
  page.on('request', req => {
    if (req.method() === 'POST' && req.url() === origin + '/api/desk') submissions.push(req.postDataJSON().prompt);
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const goal = page.locator('#goal');
  async function get(path) {
    const response = await page.request.get(path);
    assert.ok(response.ok(), path + ' returned ' + response.status());
    return response.json();
  }
  async function replay(id, prompt, parent_id, expected = 202) {
    const response = await page.request.post('/api/desk', {data: {request_id: id, prompt, parent_id}});
    assert.equal(response.status(), expected);
    return response.json();
  }
  async function submit(prompt, parent) {
    await goal.fill(prompt);
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === origin + '/api/desk' && r.request().method() === 'POST'),
      prompt === first ? page.locator('#create').click() : goal.press('Enter'),
    ]);
    assert.ok(response.ok());
    const data = response.request().postDataJSON();
    if (parent !== undefined) assert.equal(data.parent_id ?? null, parent);
    const row = await response.json();
    assert.equal(row.prompt, prompt);
    assert.ok(row.id);
    return row.id;
  }
  async function finish(id, status = 'done') {
    const path = '/api/desk/' + id;
    let row = await get(path);
    for (let i = 0; i < 200 && row.status === 'running'; i++) {
      await delay(50);
      row = await get(path);
    }
    assert.deepEqual(errors, []);
    assert.equal(row.status, status);
    assert.equal(row.id, id);
    return row;
  }
  async function visibleReply(prompt) {
    const turn = page.locator('#desk .desk-turn').filter({has: page.locator('.desk-question', {hasText: prompt})});
    const answer = turn.locator('.desk-answer');
    await answer.filter({hasText: replies.get(prompt)}).waitFor();
    assert.equal(await answer.locator('img').count(), 0);
    assert.equal(await turn.count(), 1);
    return turn;
  }

  await page.goto('/');
  const original = await finish(await submit(first, null));
  assert.equal(original.answer, replies.get(first));
  await visibleReply(first);
  await page.reload();
  await visibleReply(first);
  const continuation = await finish(await submit(follow, original.id));
  await visibleReply(follow);
  await page.locator('#desk-close').click();
  await page.locator('#desk').waitFor({state: 'hidden'});
  await page.reload();
  if (!await page.isVisible('#menu-panel')) await page.click('#menu');
    if (!await page.isVisible('.menu-row')) await page.click('.menu-more-summary');
  assert.ok(await page.locator('#desk').isHidden());
  await page.locator('#history').click();
  const history = prompt => page.locator('#drawer-body .receipt').filter({
    has: page.locator('.desk-question', {hasText: prompt}),
  });
  for (const prompt of [first, follow]) {
    const row = history(prompt);
    await row.locator('.desk-answer').filter({hasText: replies.get(prompt)}).waitFor();
    assert.equal(await row.count(), 1);
  }
  await history(first).locator('.desk-resume').click();
  await visibleReply(first);
  // Restore an existing receipt in the Android transport, without submitting it again.
  const mobile = await browser.newPage({baseURL:origin, locale:'en-US', timezoneId:'America/New_York', userAgent:'Test UlemiAndroid/1',
    viewport:{width:360,height:760}});
  const {space}=await get('/api/phone');
  await mobile.addInitScript(({space,id})=>{
    sessionStorage.setItem('ulemi.desk.'+space,JSON.stringify([id]));
    window.addEventListener('copy',e=>{window.copied=e.clipboardData.getData('text/plain')},{once:true});
  },{space,id:original.id});
  await mobile.goto('/');
  await mobile.locator('.desk-copy').click();
  assert.equal(await mobile.evaluate(()=>window.copied),replies.get(first));
  await mobile.close();
  await page.locator('#desk-close').click();
  const saved = [original.id, continuation.id];
  assert.deepEqual((await get('/api/desk')).map(row => row.id).sort(), saved.sort());

  // Force the second answer to arrive first, without relying on model latency.
  const a = await submit(slow, null);
  for (let i = 0; i < 100 && !calls.includes(slow); i++) await delay(20);
  assert.ok(calls.includes(slow));
  const duplicates = await Promise.all(Array.from({length: 8}, () => replay(a, slow)));
  for (const row of duplicates) {
    assert.equal(row.id, a);
    assert.equal(row.status, 'running');
  }
  await replay(a, fast, null, 409);
  assert.equal(calls.filter(prompt => prompt === slow).length, 1);
  const b = await submit(fast);
  assert.notEqual(a, b);
  await goal.fill('Unsent draft');
  assert.equal((await finish(b)).answer, replies.get(fast));
  await visibleReply(fast);
  assert.equal((await get('/api/desk/' + a)).status, 'running');
  release();
  assert.equal((await finish(a)).answer, replies.get(slow));
  await visibleReply(slow);
  await visibleReply(fast);
  assert.equal(await goal.inputValue(), 'Unsent draft');
  assert.deepEqual((await get('/api/desk')).map(row => row.id).sort(), [...saved, a, b].sort());

  // Follow the newest question, even though the earlier reply arrived later.
  const failed = await finish(await submit(failure, b), 'failed');
  const errorTurn = page.locator('#desk .desk-turn').filter({has: page.locator('.desk-question', {hasText: failure})});
  await errorTurn.locator('.desk-error').filter({hasText: failed.error}).waitFor();
  assert.deepEqual((await get('/api/desk')).map(row => row.id).sort(), [...saved, a, b].sort());
  assert.deepEqual((await get('/api/apps')).apps, []);
  assert.equal(new URL(page.url()).hash, '');
  assert.deepEqual(calls, [first, follow, slow, fast, failure]);
  const built = await finish(await submit(create, b));
  assert.equal(built.intent, 'create_app');
  await page.locator('#stage-title').getByText(spec.title, {exact: true}).waitFor();
  assert.equal((await replay(built.id, create, b)).job_id, built.job_id);
  assert.deepEqual((await get('/api/apps')).apps.map(app => app.title), [spec.title]);
  const records = '/api/apps/' + built.app_id + '/records';
  const [write] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(origin + records + '/') && r.request().method() === 'PATCH'),
    page.getByRole('checkbox', {name: 'Rice'}).check(),
  ]);
  assert.ok(write.ok());
  const run = await page.request.post('/api/apps/' + built.app_id + '/ai', {
    data: {request_id: 'check-groceries', prompt: checked, expected_version: 1},
  });
  assert.ok(run.ok());
  const receipt = await run.json();
  assert.equal(receipt.answer, replies.get(checked));
  assert.deepEqual(receipt.tools, [{name: 'get_app_state', ok: true}]);
  await page.locator('#minimize').click();
  await page.locator('#stage').waitFor({state: 'hidden'});
  const before = await get(records);
  const report = await finish(await submit(read));
  assert.deepEqual(report.tools, ['read_app', 'search_records', 'list_versions', 'list_schedules'].map(name => ({name, ok: true})));
  await visibleReply(read);
  const result = await finish(await submit(search, report.id));
  assert.deepEqual(result.sources, [source]);
  await visibleReply(search);
  await page.locator('#desk a[href="' + source.url + '"]').waitFor();
  const calculated = await finish(await submit(math, result.id));
  const trace = (await visibleReply(math)).locator('.tool-trace span');
  const labels = await trace.allTextContents();
  assert.equal(labels.length, 2);
  assert.match(labels[0], /^✓ .*calc/i);
  assert.match(labels[1], /^✓ .*unit/i);
  const expectedTools = [{name: 'calculate', ok: true}, {name: 'convert_units', ok: true}];
  assert.deepEqual(calculated.tools, expectedTools);
  assert.ok(!JSON.stringify(calculated).includes('opaque-fixture'));
  const answers = await get('/api/desk');
  assert.deepEqual(answers.find(row => row.id === calculated.id).tools, expectedTools);
  if (!await page.isVisible('#menu-panel')) await page.click('#menu');
    if (!await page.isVisible('.menu-row')) await page.click('.menu-more-summary');
  await page.locator('#history').click();
  await history(math).locator('.tool-trace').waitFor();
  assert.deepEqual(await history(math).locator('.tool-trace span').allTextContents(), labels);
  await page.locator('#close-drawer').click();
  for (const prompt of blocked.keys()) {
    await finish(await submit(prompt, calculated.id), 'failed');
  }
  assert.deepEqual(await get('/api/desk'), answers);
  assert.equal((await finish(await submit(past, calculated.id))).answer, replies.get(past));
  assert.deepEqual(await get(records), before);
  assert.deepEqual((await get('/api/apps')).apps.map(app => app.title), [spec.title]);
  const denied = [...blocked.keys()];
  assert.deepEqual(submissions, [first, follow, slow, fast, failure, create, read, search, math, ...denied, past]);
  assert.deepEqual(calls, [first, follow, slow, fast, failure, create, 'generate', checked, checked, read, read, read, search, 'web_search',
    math, math, ...denied.flatMap(prompt => [prompt, prompt]), past, past]);
  // Personal commands survive a new conversation without going through a model.
  const local = async prompt => finish(await submit(prompt));
  assert.equal((await local('改名叫other-identity')).assistant_name, 'other-identity');
  assert.equal((await local('改名叫Mochi')).assistant_name, 'Mochi');
  await page.waitForFunction(() => document.title === 'Mochi' &&
    document.querySelector('.brand-label').textContent === 'Mochi');
  assert.match((await local('你叫什么名字？')).answer, /Mochi/);
  await local('set your personality to Keep it simple');
  await local('I live in old city');
  await local('I live in new city');
  await local('Remember my password is forbidden');
  const memory = await get('/api/memory');
  assert.deepEqual(memory.rules.map(r => r.text), ['I live in new city']);
  assert.equal(memory.assistant_name, 'Mochi');
  assert.equal((await local('查看连接状态')).connection, 'all');
  assert.equal((await local('连接 Google Drive')).connection, 'drive');
  await page.locator('.connection-card[data-target="drive"] .connection-line').waitFor();
  const beforeModel = calls.length;
  async function desk(id,prompt) {
    const result = await page.request.post('/api/desk',{data:{
      request_id:id,prompt,device_status:{'phone.contacts':'denied','github':'injected-data','phone.maps':'injected-data'}
    }});
    assert.equal(result.status(),202);
    return finish(id);
  }
  assert.equal((await desk('ask-permission','Retrieve my design files.')).connection,'drive');
  await local('forget new city');
  assert.equal((await get('/api/memory')).rules.length,0);
  assert.equal((await desk('after-forget','Plan lunch.')).answer,'Lunch.');
  assert.equal(calls.length,beforeModel);
  assert.deepEqual(errors, []);
});

test('regional language follows the device unless the user picks a language', {timeout: 30000}, async t => {
  const origin = await start(t, 'http://127.0.0.1:1');
  const browser = await chromium.launch().catch(() => chromium.launch({channel: 'chrome'}));
  t.after(() => browser.close());
  const page = await browser.newPage({locale: 'en-US', timezoneId: 'Asia/Shanghai'});
  page.setDefaultTimeout(5000);
  const select = async locale => {
    if (!await page.isVisible('#menu-panel')) await page.click('#menu');
    if (!await page.isVisible('.menu-row')) await page.click('.menu-more-summary');
    await page.click('#language');
    await page.click('#drawer-body button[data-locale="' + locale + '"]');
  };
  const state = () => page.evaluate(() => [document.documentElement.lang, localStorage.getItem('ulemi.language')]);
  await page.goto(origin);
  assert.deepEqual(await state(), ['zh-CN', null]);
  await select('en');
  assert.deepEqual(await state(), ['en', 'en']);
  for (const [selector,label] of [['.nav-group','Main navigation'],['#activity','Activity'],['#manage','Manage']]) {
    assert.equal(await page.getAttribute(selector,'aria-label'),label);
  }
  await page.reload();
  assert.deepEqual(await state(), ['en', 'en']);
  await select('auto');
  assert.deepEqual(await state(), ['zh-CN', null]);
  for (const [locale, native, expected] of [
    ['en-US', '', 'en'], ['en-HK', '', 'zh-CN'], ['zh-CN', 'en', 'en'], ['en-US', 'zh', 'zh-CN'],
  ]) {
    const userAgent = native ? 'Test UlemiAndroid/3 UlemiLocale/' + native : undefined;
    const tab = await browser.newPage({locale, userAgent, timezoneId: 'America/New_York'});
    await tab.goto(origin);
    assert.equal(await tab.locator('html').getAttribute('lang'), expected);
    await tab.close();
  }
});

test('paper watches keep topic, local time and title matches separate', {timeout:30000}, async t=>{
  const origin=await start(t,'http://127.0.0.1:1');
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  for(const [locale,zone,cases] of [
    ['zh-CN','Asia/Shanghai',[
      ['每天早上八点看有没有新论文。','','08:00'],
      ['每天早上八点看看有没有关于信息检索的新论文','信息检索','08:00'],
      ['每天晚上八点半追踪 multimodal reasoning 新论文','multimodal reasoning','20:30']]],
    ['en-US','America/New_York',[
      ['Track papers on multimodal reasoning every morning at 8 am','multimodal reasoning','08:00'],
      ['Search for new papers on large language models daily at 8:15 am','large language models','08:15'],
      ['Find papers about object tracking every day at 4 pm','object tracking','16:00']]]
  ]){
    const page=await browser.newPage({locale,timezoneId:zone,isMobile:true,hasTouch:true,viewport:{width:360,height:760}});
    page.setDefaultTimeout(4000);
    const posts=[];
    page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname);});
    await page.goto(origin);
    const editor=page.locator('#drawer-body');
    for(const [text,topic,clock] of cases){
      await page.fill('#goal',text);
      await page.tap('#create');
      const input=editor.getByRole('textbox',{name:locale==='zh-CN'?'追踪主题':'Topic'});
      assert.equal(await input.inputValue(),topic,text);
      assert.equal(await editor.getByLabel(zone,{exact:false}).inputValue(),clock);
      if(!topic){
        await editor.getByRole('button',{name:'确认追踪'}).tap();
        assert.ok(await input.evaluate(el=>el===document.activeElement));
      }
      await page.tap('#close-drawer');
    }
    assert.deepEqual(posts.filter(p=>/\/desk$|\/paper-watch\/open$|\/schedules$/.test(p)),[]);
    assert.deepEqual(await page.evaluate(()=>[
      plannerApi.paperReason('Model model graph','A MODEL of computation'),
      plannerApi.paperReason('vision','A MODEL of computation')
    ]),[locale==='zh-CN'?'标题包含“Model”':'Title contains “Model”','']);
    await page.close();
  }
});

test('a failed paper watch can retry its own slot without replaying other actions', {timeout:20000}, async t=>{
  const origin=await start(t,'http://127.0.0.1:1');
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:'zh-CN',isMobile:true,hasTouch:true,viewport:{width:360,height:760}});
  page.setDefaultTimeout(5000);
  const slot=Date.now()-3600000;
  const watch={id:'watch',app_id:'papers',topic:'multimodal reasoning',enabled:true,last_at:slot,
    last_status:'failed',can_retry:true,interval_ms:86400000,next_at:slot+86400000};
  const journal={...watch,id:'diary',topic:null,title:'Kiti 日记',last_status:'interrupted',can_retry:false};
  const posts=[];
  let polls=0;
  await page.route('**/api/schedules',r=>r.fulfill({json:[journal,watch]}));
  await page.route('**/api/apps/papers/schedules/watch/retry',async r=>{
    posts.push([r.request().method(),r.request().postDataJSON()]);
    await r.fulfill({json:{...watch,last_status:'queued',can_retry:false}});
  });
  await page.route('**/api/apps/papers/schedules',r=>{
    polls++;
    return r.fulfill({json:[journal,{...watch,can_retry:false,last_status:'done',new_items:0}]});
  });
  await page.goto(origin);
  await page.tap('#menu');
  await page.tap('#nav-tasks');
  const body=page.locator('#drawer-body'), retry=body.getByRole('button',{name:'重新检索'});
  await body.getByText(journal.title).tap();
  assert.equal(await retry.count(),0);
  await body.locator('button').first().tap();
  await body.getByText(watch.topic).tap();
  await retry.evaluate(el=>{el.click();el.click();});
  await body.getByText(/没有新增论文/).waitFor();
  assert.equal(await retry.count(),0);
  assert.deepEqual(posts,[['POST',{slot}]]);
  assert.equal(polls,1);
  // Closing the drawer mid-search must never reopen or read the new batch.
  await body.locator('button').first().tap();
  await body.getByText(watch.topic).tap();
  await retry.tap();
  await page.tap('#close-drawer');
  await delay(1050);
  assert.equal(await page.isVisible('#drawer'),false);
  assert.equal(posts.length,2);
  assert.equal(polls,1);
});

test('app controls and composer use the current workspace without tool declarations', {timeout: 30000}, async t => {
  const origin = await start(t, 'http://127.0.0.1:1');
  const browser = await chromium.launch().catch(() => chromium.launch({channel: 'chrome'}));
  t.after(() => browser.close());
  const page = await browser.newPage({baseURL:origin, locale:'zh-CN', isMobile:true, hasTouch:true, viewport:{width:375,height:780}});
  page.setDefaultTimeout(6000);
  await page.goto(origin);
  const {app_id,job_id} = await (await page.request.post('/api/apps', {
    data:{request_id:'app-controls',demo:'sound-shelf'}
  })).json();
  for (let i=0; i<100; i++) {
    const job=await (await page.request.get('/api/jobs/'+job_id)).json();
    if (job.status==='done') break;
    assert.notEqual(job.status,'failed');
    await delay(50);
  }
  const reads=[];
  page.on('request',r=>{
    if (r.url()===origin+'/api/apps/'+app_id+'/tools') reads.push(r.postDataJSON());
  });
  await page.goto(origin+'/#apps');
  for (const suffix of ['', '/records']) {
    await page.route(url=>url.origin===origin && url.pathname==='/api/apps/'+app_id+suffix, route=>route.abort(), {times:1});
    await page.goto(origin+'/#app/'+app_id);
    await page.waitForFunction(()=> location.hash==='#apps' && !document.querySelector('#gallery-create').disabled);
    assert.match(await page.locator('#notice').textContent(), /连接中断/);
  }
  await page.goto(origin+'/#app/'+app_id);
  const frame=page.frameLocator('#canvas iframe');
  await frame.getByRole('button',{name:'下一首',exact:true}).waitFor();
  const english=await browser.newPage({locale:'en-US',timezoneId:'America/New_York',isMobile:true,viewport:{width:375,height:780}});
  english.setDefaultTimeout(5000);
  await english.goto(page.url());
  const player=english.frameLocator('#canvas iframe');
  await player.getByRole('button',{name:'Next',exact:true}).waitFor();
  await player.getByRole('slider',{name:'Playback progress'}).waitFor();
  await english.close();
  await frame.locator('body').evaluate(body=>{
    const button=document.createElement('button');
    button.id='read-drive';
    button.textContent='Drive';
    button.onclick=async()=>{
      try {await window.ulemi.tool('drive_presentations');}
      catch {button.textContent='retry';}
    };
    body.replaceChildren(button);
    button.click();
  });
  await frame.getByRole('button',{name:'retry'}).waitFor();
  assert.deepEqual(reads,[]);
  await frame.locator('#read-drive').tap();
  await page.locator('#drawer .connection-card[data-target="drive"]').waitFor();
  assert.deepEqual(reads,[{name:'drive_presentations',args:{},version:1}]);
  await page.evaluate(()=>document.querySelector('#drawer').close());
  // Opening a file must wait for a decodable first page, never a synthetic
  // click on an external link. Unauthorized reads stop before conversion.
  const preview='/api/apps/'+app_id+'/preview';
  const open=(file,version=1)=>page.request.post(preview,{data:{file,version}});
  assert.equal((await open('../private')).status(),422);
  assert.equal((await open('slides',2)).status(),409);
  assert.deepEqual(await (await open('slides')).json(),{connection:'drive'});
  await frame.locator('#read-drive').evaluate(button=>{
    button.onclick=async()=>{
      try {await window.ulemi.openFile('slides');button.textContent='loaded';}
      catch {button.textContent='unavailable';}
    };
  });
  const jpeg=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]);
  const calls=[];
  let opens=0,polls=0,finish;
  const lateStatus=new Promise(resolve=>{finish=resolve;});
  await page.route('**'+preview+'**',async route=>{
    const req=route.request();
    const path=new URL(req.url()).pathname;
    calls.push(req.method()+path.slice(preview.length));
    if (req.method()==='POST') {
      assert.deepEqual(req.postDataJSON(),{version:1,file:'slides'});
      return route.fulfill({json:{key:'preview-'+(++opens)}});
    }
    if (req.method()==='DELETE') return route.fulfill({status:204});
    if (path===preview+'/preview-1') {
      if (++polls===1) return route.abort();
      return route.fulfill({json:polls===2 ? {pending:true} : {pages:2}});
    }
    if (path===preview+'/preview-3') return calls.filter(c=>c==='GET/preview-3').length===1
      ? route.fulfill({json:{pages:2}}) : route.fulfill({status:404});
    if (path===preview+'/preview-3/2') return route.fulfill({status:404});
    if (path===preview+'/preview-4') return route.fulfill({json:{pages:2}});
    if (path===preview+'/preview-2') {
      await lateStatus;
      return route.fulfill({json:{pages:2}});
    }
    return route.fulfill({contentType:'image/jpeg',body:Buffer.from(jpeg,'base64')});
  });
  const closePreview=async key=>{
    const closed=page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url()===origin+preview+'/'+key);
    await page.tap('#close-drawer');
    assert.equal((await closed).status(),204);
  };
  await frame.locator('#read-drive').tap();
  await frame.getByRole('button',{name:'loaded'}).waitFor({state:'attached'});
  await page.tap('#drive-next');
  await page.locator('#drawer-body img[src$="/2"]').waitFor();
  await closePreview('preview-1');
  assert.deepEqual(calls.splice(0),['POST','GET/preview-1','GET/preview-1','GET/preview-1',
    'GET/preview-1/1','GET/preview-1/2','DELETE/preview-1']);
  // Close during conversion. A late ready response must not fetch pixels or reopen the drawer.
  const pending=page.waitForRequest(r=>r.method()==='GET'&&r.url()===origin+preview+'/preview-2');
  await frame.locator('#read-drive').tap();
  await pending;
  try {await closePreview('preview-2');}
  finally {finish();}
  await frame.getByRole('button',{name:'unavailable'}).waitFor({state:'attached'});
  assert.equal(await page.locator('#drawer[open], #drawer-body img').count(),0);
  assert.deepEqual(calls.splice(0),['POST','GET/preview-2','DELETE/preview-2']);
  // The user pauses on page one past the preview lifetime, then taps next.
  await frame.locator('#read-drive').tap();
  await page.locator('#drawer-body img[src$="/preview-3/1"]').waitFor();
  await page.tap('#drive-next');
  await page.locator('#drawer-body img[src$="/preview-4/2"]').waitFor();
  await closePreview('preview-4');
  assert.equal(calls.filter(c=>c==='POST').length,2);
  assert.ok(!calls.includes('GET/preview-4/1'));
  const request=page.waitForRequest(r=>r.url()===origin+'/api/desk'&&r.method()==='POST');
  await page.fill('#goal','查看连接状态');
  await page.tap('#create');
  assert.deepEqual((await request).postDataJSON().focus,{id:app_id,version:1});
  await page.locator('#reply .connection-card[data-target="all"] .connection-line').first().waitFor();
  assert.equal(await page.locator('#desk-turns .connection-card').count(),0);
  // A long question must not hide the start of the answer under the keyboard.
  await page.setViewportSize({width:320,height:399});
  await page.route('**/api/desk',route=>route.request().method()==='POST'
    ? route.fulfill({json:{prompt:route.request().postDataJSON().prompt,status:'done',intent:'answered',answer:'首行可见'}})
    : route.continue());
  await page.fill('#goal','请解释这段文字。'.repeat(10));
  await page.tap('#create');
  const answer=page.locator('#reply .desk-answer').filter({hasText:'首行可见'});
  await answer.waitFor();
  assert.ok(await answer.evaluate(node=>{
    const p=node.closest('#reply').getBoundingClientRect(), line=node.querySelector('p').getBoundingClientRect();
    return line.top>=p.top && line.bottom<=p.bottom;
  }));
});

test('a trip from chat is ready on first open and a second install preserves the saved plan', {timeout:25000},async t=>{
  const trip={destination:'京都',dates:'3 天',itinerary:'第1天 北区\n上午 金阁寺\n第2天 祇园\n下午 茶馆\n第3天 东山\n上午 银阁寺'};
  let installs=0;
  const mock=createServer(async(req,res)=>{
    let body='';
    for await (const chunk of req) body+=chunk;
    const tool=JSON.parse(body).tools.find(x=>x.name==='install_app');
    if (!tool?.parameters.properties.trip) return res.writeHead(400).end();
    const updated=installs++?{...trip,itinerary:'第1天 新方案\n上午 车站'}:trip;
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({output:[toolCall('install_app',{id:'travel-plan',trip:updated})]}));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>mock.close());
  const origin=await start(t,'http://127.0.0.1:'+mock.address().port);
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  const page=await browser.newPage({baseURL:origin,locale:'zh-CN',viewport:{width:390,height:780},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(6500);
  const open=async request_id=>{
    const response=await page.request.post('/api/desk',{data:{request_id,prompt:'把这次行程做成旅行应用',locale:'zh'}});
    assert.ok(response.ok());
    for(let i=0;i<120;i++){
      const row=await (await page.request.get('/api/desk/'+request_id)).json();
      if(row.status==='running'){await delay(50);continue;}
      assert.equal(row.status,'done',row.error);
      assert.equal(row.trip,undefined);
      const job=await (await page.request.get('/api/jobs/'+row.job_id)).json();
      if(job.status==='done')return row.app_id;
      await delay(50);
    }
    assert.fail('Trip failed to open');
  };
  const id=await open('first');
  await page.goto('/#app/'+id);
  const day=page.locator('.planner-day-tab');
  await day.nth(1).tap();
  assert.equal(await day.count(),3);
  await page.getByText('茶馆',{exact:true}).first().waitFor();
  assert.equal(await open('again'),id);
  assert.equal(installs,2);
  const records=await (await page.request.get('/api/apps/'+id+'/records')).json();
  assert.deepEqual(records,{'node.destination':trip.destination,'node.dates':trip.dates,'node.itinerary':trip.itinerary});
});

test('interrupted phone setup resumes undecided permissions and reuses a lost bind receipt', {timeout:30000},async t=>{
  const origin=await start(t,'http://127.0.0.1:1');
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  const page=await browser.newPage({baseURL:origin,locale:'zh-CN',isMobile:true,hasTouch:true,viewport:{width:360,height:740}});
  page.setDefaultTimeout(5500);
  const native={calendar:'unknown',contacts:'unknown',reminders:false,reminderPermission:'unknown'};
  const prompts=[],keys=[];
  let settings=0;
  await page.exposeFunction('visitSettings',()=>{settings++;});
  await page.exposeFunction('nativeStatus',async scopes=>{
    if(scopes){
      prompts.push(scopes);
      if(prompts.length===1){
        native.calendar='granted';
        native.contacts='denied';
      }else{
        native.reminders=true;native.reminderPermission='granted';
      }
    }
    return native;
  });
  await page.addInitScript(()=>{
    const postMessage=async({id,action,args})=>{
      if(action==='settings')await window.visitSettings();
      const data=await window.nativeStatus(action==='connect'?args.scopes:null);
      return {phone:id,ok:true,data};
    };
    Object.defineProperty(window,'webkit',{value:{messageHandlers:{ulemiPhone:{postMessage}}}});
  });
  await page.route('**/api/phone',async route=>{
    const req=route.request();
    if(req.method()!=='POST')return route.continue();
    keys.push(req.postDataJSON().key);
    const response=await route.fetch();
    return keys.length===1?route.fulfill({status:503,body:'interrupted'}):route.fulfill({response});
  });
  const drawer=page.locator('#drawer-body');
  const press=name=>drawer.getByRole('button',{name,exact:true}).tap();
  await page.goto('/');
  await press('连接手机');
  await drawer.locator('.inline-error').waitFor();
  await page.reload();
  await press('继续连接');
  await drawer.locator('.inline-error').waitFor();
  await page.reload();
  await press('继续连接');
  await page.locator('#drawer').waitFor({state:'hidden'});
  assert.deepEqual(prompts,[['calendar','contacts','reminders'],['reminders']]);
  assert.equal(keys.length,2);
  assert.equal(keys[0],keys[1]);
  assert.equal((await (await page.request.get('/api/phone')).json()).devices.length,1);
  await page.reload();
  await page.waitForFunction(()=>!!deviceGrants.key);
  assert.equal(await page.locator('#drawer[open]').count(),0);
  assert.deepEqual(await page.evaluate(()=>[deviceGrants['calendar.list'],deviceGrants['contacts.find'],deviceGrants.reminder,storedValue('phoneSetup',null)]),[true,false,true,null]);
  await page.evaluate(()=>phoneDetails());
  await press('去设置');
  await page.waitForFunction(()=>!document.querySelector('#drawer-body button:disabled'));
  assert.equal(settings,1);
  native.contacts='granted';
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await press('始终允许');
  assert.equal(await page.evaluate(()=>deviceGrants['contacts.find']),true);
  assert.equal(prompts.length,2);
});

test('generated phone controls open trusted sheets without exposing device results', {timeout:40000}, async t=>{
  const operations={
    list:['calendar.list',{days:2}],
    add:['calendar.add',{title:'会面',start:'2032-04-06T02:30:00Z',minutes:45,location:'大厅'}],
    contacts:['contacts.find',{name:'小李'}],
    sms:['sms',{name:'小李',body:'明天见'}],
    maps:['maps',{query:'车站'}],
    reminder:['reminder',{title:'带钥匙'}],
    share:['share',{text:'行程'}],
    invalid:['calendar.list',{days:8}],
    extra:['calendar.add',{title:'会面',confirmed:true}],
    unsupported:['connect',{scopes:['contacts']}]
  };
  const app={mode:'html',title:'日程助手',check:[['click','list'],['see','receipt','opened']],
    html:Object.keys(operations).map(id=>`<button id="${id}">${id}</button>`).join('')+`
      <p id="receipt"></p>
      <script>
        const actions=${JSON.stringify(operations)};
        for (const id of Object.keys(actions)) document.getElementById(id).onclick=async()=>{
          const output=document.getElementById('receipt');
          output.textContent='';
          try {output.textContent=JSON.stringify(await window.ulemi.phone(...actions[id]));}
          catch {output.textContent='rejected';}
        };
      </script>`};
  const mock=createServer(async(req,res)=>{
    for await (const chunk of req) {}
    if (req.url!=='/v1/chat/completions') return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(app)}}]}));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>mock.close());
  const origin=await start(t,'http://127.0.0.1:'+mock.address().port);
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  const page=await browser.newPage({baseURL:origin,locale:'zh-CN',timezoneId:'Asia/Shanghai',
    isMobile:true,hasTouch:true,viewport:{width:375,height:780}});
  page.setDefaultTimeout(6000);
  const {app_id,job_id}=await (await page.request.post('/api/apps',{
    data:{request_id:'phone-controls',prompt:'日程助手'}
  })).json();
  for (;;) {
    const job=await (await page.request.get('/api/jobs/'+job_id)).json();
    if (job.status==='done') break;
    assert.ok(['queued','running'].includes(job.status),job.error);
    await delay(60);
  }
  const requests=[];
  await page.route('**/*',route=>{
    const req=route.request();
    requests.push(req.method()+' '+new URL(req.url()).pathname,req.postData());
    return new URL(req.url()).origin===origin ? route.continue() : route.abort();
  });
  await page.addInitScript(()=>{
    if (window!==window.top) return;
    window.calls=[];
    const postMessage=async({id,action,args})=>{
      if (action!=='status') calls.push({action,args});
      const data={status:{calendar:'granted',contacts:'granted'},
        'calendar.list':[{title:'private-event',start:args.start,end:args.end}],
        'calendar.add':{id:'private-receipt'},
        'contacts.find':[{name:'private-A',phone:'+12025550123'},{name:'private-B',phone:'+12025550124'}],
        sms:{status:'cancelled'}};
      return {phone:id,ok:Object.hasOwn(data,action),data:data[action]};
    };
    Object.defineProperty(window,'webkit',{value:{messageHandlers:{ulemiPhone:{postMessage}}}});
  });
  await page.goto('/#app/'+app_id);
  const frame=page.frameLocator('#canvas iframe'),drawer=page.locator('#drawer-body');
  const press=name=>drawer.getByRole('button',{name,exact:true}).tap();
  const close=()=>page.tap('#close-drawer');
  const calls=()=>page.evaluate(()=>window.calls.map(c=>c.action));
  async function invoke(id,expected='{"status":"opened"}',scripted=false) {
    const button=frame.locator('#'+id);
    if (scripted) await button.evaluate(b=>b.click());
    else await button.tap();
    const receipt=frame.locator('#receipt').filter({hasText:expected});
    await receipt.waitFor();
    assert.equal(await receipt.textContent(),expected);
  }
  await invoke('list','rejected',true);
  for (const id of ['invalid','extra','unsupported']) await invoke(id,'rejected');
  assert.equal(await page.locator('#drawer[open]').count(),0);
  assert.deepEqual(await calls(),[]);
  for (const [id,value] of [['maps','车站'],['reminder','带钥匙'],['share','行程']]) {
    await invoke(id);
    assert.equal(await drawer.locator('input,textarea').first().inputValue(),value);
    await close();
  }
  assert.deepEqual(await calls(),[]);
  await invoke('list');
  await press('始终允许');
  await drawer.getByText('private-event').waitFor();
  const range=await page.evaluate(()=>calls[0].args);
  assert.equal(Date.parse(range.end)-Date.parse(range.start),2*86400000);
  await close();
  await page.reload();
  await invoke('list');
  await drawer.getByText('private-event').waitFor();
  await close();

  // Reading events does not authorize writes. Opening an editor never saves.
  await invoke('add');
  assert.deepEqual(await drawer.locator('input').evaluateAll(nodes=>nodes.map(n=>n.value)),
    ['会面','2032-04-06T10:30','2032-04-06T11:15','大厅']);
  await press('保存到手机');
  assert.deepEqual(await calls(),['calendar.list']);
  await press('仅这次');
  await drawer.getByText('已加入日历').waitFor();
  assert.match(await drawer.textContent(),/10:30.*11:15/);
  await close();

  for (const id of ['contacts','sms']) {
    await invoke(id);
    assert.equal(await drawer.locator('input').inputValue(),'小李');
    assert.equal(await drawer.getByRole('button',{name:'仅这次'}).count(),0);
    assert.deepEqual(await calls(),['calendar.list','calendar.add']);
    if (id==='contacts') await close();
  }
  await press('查找');
  await press('仅这次');
  await drawer.getByRole('button',{name:/private-A/}).tap();
  assert.equal(await drawer.locator('input[type=tel]').inputValue(),'+12025550123');
  assert.deepEqual(await calls(),['calendar.list','calendar.add','contacts.find']);
  await press('打开短信');
  await drawer.getByText(/已取消发送/).waitFor();
  assert.equal(await drawer.locator('textarea').inputValue(),'明天见');
  assert.deepEqual(await calls(),['calendar.list','calendar.add','contacts.find','sms']);
  await close();
  const usage=await page.evaluate(()=>storedValue('phoneUsage',{}));
  assert.deepEqual(Object.keys(usage).sort(),['calendar.add','calendar.list','contacts.find','sms']);
  assert.ok(Object.values(usage).every(Number.isSafeInteger));
  await page.evaluate(()=>phoneDetails());
  assert.equal(await drawer.getByText(/上次使用/).count(),4);
  await close();
  // Simulate another signed-in device revoking the binding. The next tap
  // must not rely on the previous grant even before the task badge refresh.
  const {devices}=await (await page.request.get('/api/phone')).json();
  assert.equal(devices.length,1);
  assert.ok((await page.request.post('/api/phone',{data:{op:'unbind',id:devices[0].id}})).ok());
  await invoke('list');
  await drawer.getByRole('button',{name:'仅这次'}).waitFor();
  await press('取消');
  assert.deepEqual(await calls(),['calendar.list','calendar.add','contacts.find','sms']);
  assert.doesNotMatch(await frame.locator('body').textContent(),/private-|1202555012/);
  assert.doesNotMatch(requests.join(' '),/private-|1202555012|POST \/api\/(desk|apps\/[^/ ]+\/(runs|tools))/);
});

for (const drops of [1, 3]) test('assistant rename survives ' + (drops === 1 ? 'a lost reply' : 'three lost replies and manual retry'), {timeout: 30000}, async t => {
  const origin = await start(t, 'http://127.0.0.1:1');
  const browser = await chromium.launch().catch(() => chromium.launch({channel: 'chrome'}));
  t.after(() => browser.close());
  const context = await browser.newContext({baseURL: origin, locale: 'zh-CN', timezoneId: 'Asia/Shanghai'});
  context.setDefaultTimeout(7000);
  const ids = [], accepted = [], prompt = '记住你的名字是小米';
  await context.route('**/*', async route => {
    const req = route.request();
    if (new URL(req.url()).origin !== origin) return route.abort();
    if (req.method() !== 'POST' || req.url() !== origin + '/api/desk') return route.continue();
    ids.push(req.postDataJSON().request_id);
    if (ids.length > drops) return route.continue();
    // Lose only the reply. The server really accepted the submission.
    accepted.push((await route.fetch()).status());
    await route.abort();
  });
  const named = page => page.waitForFunction(() => document.title === '小米' &&
    document.querySelector('.brand-label').textContent === '小米' &&
    document.querySelector('#goal').placeholder === '给 小米 发消息');
  const page = await context.newPage();
  await page.goto('/');
  assert.equal(await page.locator('.brand-label').first().textContent(), 'Ulemi');
  await page.fill('#goal', prompt);
  await page.click('#create');
  if (drops === 3) await page.locator('#desk-turns .desk-error').getByRole('button', {name: '重试'}).click();
  await page.locator('#desk-turns [data-answered]').waitFor();
  await named(page);
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/');
  await named(reopened);
  assert.deepEqual(accepted, Array(drops).fill(202));
  assert.deepEqual(ids, Array(drops + 1).fill(ids[0]));
  const history = await (await context.request.get('/api/desk')).json();
  assert.deepEqual(history.map(r => [r.id, r.prompt, r.assistant_name]), [[ids[0], prompt, '小米']]);
  const memory = await (await context.request.get('/api/memory')).json();
  assert.equal(memory.assistant_name, '小米');
  assert.deepEqual(memory.rules, []);
});
