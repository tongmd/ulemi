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
const replies = new Map([
  [first, 'Tokyo. <img src=x>'],
  [follow, 'Honshu.'],
  [slow, 'There are 168 hours in a week.'],
  [fast, 'There are 60 minutes in an hour.'],
]);
const spec = {mode: 'a2ui', title: 'Weekly groceries',
  root: {id: 'groceries', type: 'Checklist', props: {items: ['Rice', 'Milk']}}};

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
  let release;
  const held = new Promise(done => { release = done; });
  const mock = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    try {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/v1/chat/completions');
      let body = '';
      for await (const chunk of req) body += chunk;
      const {model: requested, messages, tools, response_format} = JSON.parse(body);
      assert.equal(requested, model);
      const message = {role: 'assistant'};
      const input = messages.filter(m => m.role === 'user').at(-1).content;
      if (response_format) {
        assert.equal(response_format.type, 'json_object');
        assert.ok(input.includes(create), 'Only explicit creation should generate an AppSpec');
        calls.push('generate');
        message.content = JSON.stringify(spec);
      } else {
        const prompt = [...replies.keys(), failure, create].find(q => input.includes(q));
        assert.ok(prompt, 'Unexpected desk prompt');
        calls.push(prompt);
        if (prompt === follow) {
          assert.ok(JSON.stringify(messages).includes(first));
          assert.ok(JSON.stringify(messages).includes(replies.get(first)));
        }
        if (prompt === failure) {
          res.writeHead(503);
          return res.end(JSON.stringify({error: {message: 'Fixture unavailable'}}));
        }
        if (prompt === slow) await held;
        if (prompt === create) {
          assert.ok(tools.some(tool => tool.function.name === 'create_app'));
          message.content = null;
          message.tool_calls = [{id: 'build', type: 'function', function: {name: 'create_app', arguments: '{}'}}];
        } else message.content = replies.get(prompt);
      }
      res.end(JSON.stringify({model, choices: [{index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop'}]}));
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
  const page = await browser.newPage({locale: 'en-US', baseURL: origin});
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
  await page.locator('#menu').click();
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
  await page.locator('#desk-close').click();
  const saved = [original.id, continuation.id];
  assert.deepEqual((await get('/api/desk')).map(row => row.id).sort(), saved.sort());

  // Force the second answer to arrive first, without relying on model latency.
  const a = await submit(slow, null);
  for (let i = 0; i < 100 && !calls.includes(slow); i++) await delay(20);
  assert.ok(calls.includes(slow));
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

  await finish(await submit(failure), 'failed');
  assert.deepEqual((await get('/api/apps')).apps, []);
  assert.equal(new URL(page.url()).hash, '');
  assert.deepEqual(calls, [first, follow, slow, fast, failure]);
  await finish(await submit(create));
  await page.locator('#stage-title').getByText(spec.title, {exact: true}).waitFor();
  assert.deepEqual((await get('/api/apps')).apps.map(app => app.title), [spec.title]);
  assert.deepEqual(submissions, [first, follow, slow, fast, failure, create]);
  assert.deepEqual(calls, [...submissions, 'generate']);
  assert.deepEqual(errors, []);
});
