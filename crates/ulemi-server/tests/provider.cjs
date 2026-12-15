// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/provider.cjs
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ulemi-provider-'));
  const bin = process.env.ULEMI_BIN || resolve(__dirname, '../../../target/debug/ulemi');
  const server = spawn(bin, ['serve', '--port', '0', '--db', join(dir, 'test.redb')], {
    stdio:['ignore','ignore','pipe'], env:{HOME:dir, PATH:process.env.PATH,
      CANON_URL:'http://127.0.0.1:1', OPENAI_BASE_URL:'http://127.0.0.1:1/v1',
      OPENAI_API_KEY:'default-secret', ULEMI_MODEL:'fixture-model'}
  });
  t.after(async () => {
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
    await rm(dir, {recursive:true, force:true});
  });
  return new Promise((ok, fail) => {
    let log = '';
    server.once('error', fail);
    server.once('exit', () => fail(Error(log)));
    server.stderr.on('data', chunk => {
      log += chunk;
      const match = log.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (match) ok(match[1]);
    });
  });
}

test('provider selection requires workspace consent and keeps keys out of the UI and storage', {timeout:35000}, async t => {
  const origin = await workspace(t);
  const url = origin + '/api/provider';
  const initial = await (await fetch(url)).json();
  assert.equal(initial.custom, false);
  assert.equal(initial.default_model, 'fixture-model');
  assert.equal(initial.endpoint, '');
  assert.ok(!('key' in initial) && !JSON.stringify(initial).includes('default-secret'));
  const secret = 'test-private-api-value';
  const custom = {revision:initial.revision, custom:true, model:'fixture', protocol:'chat', key:secret};
  const rejected = await fetch(url, {method:'PUT', headers:{'content-type':'application/json'},
    body:JSON.stringify({...custom, endpoint:'http://127.0.0.1:1/v1'})});
  assert.equal(rejected.status, 422);
  assert.ok(!(await rejected.text()).includes(secret));
  assert.deepEqual(await (await fetch(url)).json(), initial);

  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({locale:'zh-CN', viewport:{width:340, height:740}});
  page.setDefaultTimeout(6000);
  const errors = [], writes = [];
  let failNext;
  page.on('pageerror', e => errors.push(e.message));
  await page.route(url, route => {
    if (route.request().method() !== 'PUT') return route.continue();
    const body = route.request().postDataJSON();
    writes.push(body);
    if (failNext) {
      const status = failNext;
      failNext = undefined;
      return route.fulfill({status, json:{error:secret}});
    }
    const {key, ...settings} = body;
    return route.fulfill({json:body.custom?{...settings, revision:'saved', default_model:initial.default_model}:initial});
  });
  await page.goto(origin);
  async function open() {
    if (!await page.isVisible('#menu-panel')) await page.click('#menu');
    if (!await page.isVisible('.menu-row')) await page.click('.menu-more-summary');
    await page.click('#studio');
    await page.locator('[data-tab=prompts][aria-pressed=true]').waitFor();
    await page.click('[data-tab=provider]');
  }
  await open();
  const service = page.getByLabel('服务商');
  const base = page.getByLabel('服务地址',{exact:true});
  const key = page.locator('#provider-key');
  const consent = page.locator('.studio-row input[type=checkbox]');
  const save = page.getByRole('button', {name:'测试并保存'});
  assert.equal(await service.inputValue(), 'ulemi');
  for (const id of ['openai','deepseek','qwen','gemini']) {
    await service.selectOption(id);
    assert.ok((await base.inputValue()).startsWith('https://'));
    assert.ok(await page.getByLabel('模型名').inputValue());
    assert.equal(await key.getAttribute('type'), 'password');
    assert.equal(await key.getAttribute('autocomplete'), 'off');
    assert.equal(await key.evaluate(el => el.spellcheck), false);
    assert.ok(await save.isDisabled());
  }
  await key.fill(secret);
  await service.selectOption('custom');
  assert.equal(await key.inputValue(), '');
  await base.fill('http://invalid.example');
  assert.ok(await consent.isDisabled());
  await base.fill('https://test.invalid/v1');
  await page.getByLabel('模型名').fill('fixture');
  await page.getByLabel('协议').selectOption('responses');
  await key.fill(secret);
  assert.ok(await save.isDisabled());
  await consent.check();
  await base.fill('https://other.invalid/v1');
  assert.ok(!(await consent.isChecked()));
  assert.equal(await key.inputValue(), '');
  assert.equal(writes.length, 0);
  await key.fill(secret);
  await consent.check();
  assert.ok((await page.locator('.studio-row').innerText()).includes('other.invalid'));
  assert.equal(await page.locator('#drawer-body').evaluate(el => el.scrollWidth - el.clientWidth), 0);
  await save.click();
  await page.getByText(/已保存。之后的请求/).waitFor();
  assert.deepEqual(writes, [{...custom, endpoint:'https://other.invalid/v1', protocol:'responses'}]);
  assert.equal(await key.inputValue(), '');
  assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage,document.body.innerHTML]))).includes(secret));
  await service.selectOption('ulemi');
  await page.getByRole('button', {name:'恢复默认'}).click();
  await page.getByText(/已保存。之后的请求将使用 fixture-model/).waitFor();
  assert.deepEqual(writes[1], {revision:'saved', custom:false});
  await service.selectOption('openai');
  await key.fill(secret);
  for (const status of [502,409]) {
    failNext = status;
    await consent.check();
    await save.click();
    await page.getByText(status === 409 ? /其他设备已更新/ : /未保存。请检查/).waitFor();
    assert.ok(!(await page.content()).includes(secret));
    if (status === 502) {
      assert.equal(await key.inputValue(), '');
      assert.ok(await save.isDisabled());
      await key.fill(secret);
    }
  }
  assert.equal(await service.inputValue(), 'ulemi');
  await service.selectOption('deepseek');
  await key.fill(secret);
  await page.click('#close-drawer');
  await page.waitForFunction(() => !document.querySelector('#provider-key')?.value);
  assert.deepEqual(errors, []);
});
