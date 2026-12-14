// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/connections.cjs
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
const reply = value => console.log(JSON.stringify(value));
if (name === 'gh' && args[0] === 'api' && args.at(-1) === 'user') {
  reply({login:'${login}', token});
} else if (name === 'gog' && args.slice(-2).join(' ') === 'auth list') {
  reply([{email:'${email}', services:['gmail','drive'], token}]);
} else if (name === 'gog' && args.includes('--account=${email}') && args.includes('sheets')) {
  reply([['region','cost'],['East','10'],['East'],['East','12.5']]);
} else if (name === 'gog' && args.includes('--account=${email}') && args.includes('gmail')) {
  if (args.includes('search')) reply([{id:'abc123', subject:'Private invoice', token}]);
  else if (args.includes('drafts') && args.includes('create')) {
    setTimeout(() => reply({draftId:'draft001', message:{id:'abc123', raw: token}}), 100);
  } else process.exitCode = 1;
} else process.exitCode = 1;
`;

async function start(children, dir, model, enabled) {
  const binary = process.env.ULEMI_BIN || resolve(__dirname, '../../../target/debug/ulemi');
  const child = spawn(binary, ['serve', '--host', '127.0.0.1', '--port', '0', '--db', join(dir, enabled + '.redb')], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {PATH: dir, HOME: dir, CANON_URL: model, OPENAI_BASE_URL: model + '/v1',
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
        if (data.values) {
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
  const api = await start(children, dir, model, true);
  const connect = (client, id, account, expected = '', code = 204) =>
    client('connections/' + id, code, {account, expected}, 'PUT');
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
  assert.deepEqual(gmail.available, [email]);
  assert.equal(gmail.tools.find(t => t.name === 'gmail_draft').write, true);
  assert.equal(gmail.tools.find(t => t.name === 'gmail_search').write, false);
  await turn('disconnected', 'failed');
  await connect(api, 'gmail', 'unknown@example.test', '', 422);
  await connect(api, 'gmail', email);
  await connect(api, 'github', login);
  await connect(api, 'drive', email);
  const summary = await turn('sheet');
  assert.equal(summary.answer,'Totals verified.');
  assert.deepEqual(summary.tools,[{name:'sheets_read',ok:true},{name:'analyze_table',ok:true}]);
  await connect(api, 'gmail', '', '', 409);
  assert.equal((await turn('profile')).answer, 'Profile verified.');
  const blocked = await turn('private', 'failed');
  assert.deepEqual(blocked.tools[0], {name:'gmail_search', ok:true});

  // A proposal does not outlive access to its selected account.
  assert.equal((await turn('stale')).intent, 'confirm_tool');
  await connect(api, 'gmail', '', email);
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

  const confirmations = await Promise.all(Array.from({length: 8}, () => confirm('approve', true)));
  assert.ok(confirmations.every(row => row.confirmation && ['running', 'done'].includes(row.status)));
  const done = await api('desk/approve');
  assert.equal(done.status, 'done');
  assert.equal(done.args, undefined);
  assert.deepEqual(done.tools, [{name:'gmail_draft', ok:true}]);
  assert.match(done.answer, /draft001/);
  assert.deepEqual(await confirm('approve', true), done);
  assert.deepEqual(await submit('approve'), done);
  const work = await writes();
  assert.equal(work.length, 1);
  assert.deepEqual(work[0].slice(-6), ['gmail','drafts','create','--to=' + draft.to,'--subject=' + draft.subject,'--body=' + draft.body]);
  assert.deepEqual((await api('desk')).find(row => row.id === done.id), done);
  assert.deepEqual(errors, []);
});
