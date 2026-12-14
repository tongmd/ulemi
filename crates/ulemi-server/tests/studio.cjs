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
const lookup = tools => tools.find(t => t.function.name === 'use_skill')?.function;
const reply = (res, content) => res.end(JSON.stringify({choices: [{message: {role: 'assistant',
  ...(typeof content === 'string' ? {content} : content)}}]}));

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
      assert.equal(req.url, '/v1/chat/completions');
      let body = '';
      for await (const chunk of req) body += chunk;
      handle(JSON.parse(body), res);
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
      CANON_URL: origin, OPENAI_BASE_URL: origin + '/v1', OPENAI_API_KEY: 'fixture', ULEMI_MODEL: 'fixture-model'}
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
  const base = await start(t, ({messages, tools, model}, res) => {
    assert.equal(model, 'fixture-model');
    assert.ok(messages.some(m => m.role === 'system' && m.content.includes('Saved style')));
    const users = messages.filter(m => m.role === 'user');
    const prompt = users[0].content;
    const visible = JSON.stringify(messages);
    if (prompt === 'automatic' && !messages.some(m => m.role === 'tool')) {
      assert.deepEqual(lookup(tools).parameters.properties.id.enum, [skill.id]);
      assert.ok(!visible.includes(skill.body));
      return reply(res, {content: null, tool_calls: [{id: 'one', type: 'function',
        function: {name: 'use_skill', arguments: JSON.stringify({id: skill.id})}}]});
    }
    assert.ok(visible.includes(skill.body) && visible.includes(skill.reference));
    if (prompt === 'automatic' || prompt === 'explicit') return reply(res, 'Brief ready');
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
  assert.equal(lookup((await get('studio')).tools), undefined);
  await submit('disabled', {skill: skill.id});
  assert.equal((await completed('disabled')).status, 'failed');
  assert.equal((await save({...await disabled.json(), skills: []})).status, 200);
  assert.deepEqual((await get('studio')).settings.skills, []);

  const download = await fetch(base + 'library/study-map/download/zh');
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /attachment;.*study-map\.html/);
  const html = await download.text();
  assert.match(html, /<html lang="zh"/);
  assert.match(html, /<title>学习框图<\/title>/);
  assert.doesNotMatch(html, /@@[A-Z]+@@|<script[^>]+\bsrc=/i);
  assert.equal((await fetch(base + 'library/study-map/download/invalid')).status, 404);
});

test('standalone tools work offline, persist locally and isolate changes across tabs', {timeout:45000}, async t=>{
  const {chromium}=require('playwright');
  const {writeFile}=require('node:fs/promises');
  const {pathToFileURL}=require('node:url');
  const base=await start(t,()=>assert.fail('unexpected model access'));
  const dir=await mkdtemp(join(tmpdir(),'ulemi-tools-'));
  const browser=await chromium.launch();
  t.after(async()=>{await browser.close();await rm(dir,{recursive:true,force:true});});
  const context=await browser.newContext({offline:true,viewport:{width:320,height:660}});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if (!r.url().startsWith('file:')) errors.push(r.url());});
  const entries=await (await fetch(base+'library')).json();
  assert.equal(entries.length,9);
  for (const item of entries) {
    const res=await fetch(base+'library/'+item.id+'/download/zh');
    const file=join(dir,item.id+'.html');
    assert.equal(res.status,200);
    await writeFile(file,await res.text());
    await page.goto(pathToFileURL(file).href);
    assert.equal(await page.title(),item.zh);
    assert.ok(await page.locator('#root').innerText());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),item.id);
  }
  const url=pathToFileURL(join(dir,'daily-draw.html')).href;
  await page.goto(url);
  const other=await context.newPage();
  await other.goto(url);
  await page.getByText('抽取今日一签',{exact:true}).click();
  await page.getByLabel('我的回答').fill('保留记录');
  await page.getByText('保存日记',{exact:true}).click();
  await other.locator('dialog[open]').waitFor({timeout:3500});
  await page.reload();
  assert.equal(await page.getByLabel('我的回答').inputValue(),'保留记录');
  assert.deepEqual(errors,[]);
});
