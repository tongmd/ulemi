// node --test crates/ulemi-server/tests/oauth.cjs (Playwright + Cargo offline cache)
// Compile an isolated fixture with fixed provider URLs pointing to the local mock.
// Production has no switch that could redirect credentials to arbitrary hosts.
'use strict';
const { chromium } = require('playwright');
const http = require('node:http'),
  net = require('node:net'),
  path = require('node:path'),
  fs = require('node:fs');
const { once } = require('node:events'),
  { spawn, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict'),
  { randomUUID, createHash } = require('node:crypto');
const { test } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');

function fixture(dir, provider) {
  const repo = path.resolve(__dirname, '../../..');
  for (const item of ['Cargo.toml', 'Cargo.lock', 'crates', 'web', 'assets'])
    fs.cpSync(path.join(repo, item), path.join(dir, item), { recursive: true });
  for (const name of ['oauth.rs', 'connections/cloud.rs', 'mcp.rs']) {
    const file = path.join(dir, 'crates/ulemi-server/src/api', name);
    let code = fs.readFileSync(file, 'utf8').replaceAll('.https_only(true)', '.https_only(false)');
    const hosts = [
      'accounts.google.com',
      'oauth2.googleapis.com',
      'openidconnect.googleapis.com',
      'github.com',
      'api.github.com',
      'api.githubcopilot.com',
    ];
    if (name === 'connections/cloud.rs') hosts.push('www.googleapis.com');
    for (const host of hosts) code = code.replaceAll('https://' + host + '/', provider + '/' + host + '/');
    fs.writeFileSync(file, code);
  }
  const target = path.join(dir, 'target');
  execFileSync('cargo', ['build', '-p', 'ulemi-server', '--locked', '--offline', '--target-dir', target], {
    cwd: dir,
    env: { ...process.env, CARGO_INCREMENTAL: '0', CARGO_PROFILE_DEV_DEBUG: '0', CARGO_BUILD_JOBS: '3' },
  });
  return path.join(target, 'debug', 'ulemi');
}

test('same-account OAuth, PKCE, refresh and isolated grants survive restart', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ulemi-oauth-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const testServer = net.createServer().listen(0, '127.0.0.1');
  await once(testServer, 'listening');
  const bind = testServer.address().port,
    origin = 'http://127.0.0.1:' + bind;
  await new Promise(r => testServer.close(r));
  const secrets = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()],
    pass = randomUUID();
  const googleLogin = 'mock-google-login', googleAgent = 'mock-google-agent';
  const loginSecret = randomUUID(), agentSecret = randomUUID();
  secrets.push(loginSecret, agentSecret);
  const mailer = path.join(dir, 'mail');
  fs.writeFileSync(mailer, '#!' + process.execPath + '\nrequire("node:fs").writeFileSync(__dirname+"/otp",require("node:fs").readFileSync(0));\n', { mode: 0o700 });
  const actors = new Map();
  const drivePages = [], cursor = 'next+/=&' + 'x'.repeat(600);
  const slide = index => ({
    id: 'file-' + index, name: 'slides'.repeat(60) + index, parents: ['folder'],
    mimeType: 'application/vnd.google-apps.presentation', modifiedTime: '2026-07-01T00:00:00Z',
    webViewLink: 'https://docs.google.com/presentation/d/file-' + index, size: '1234',
  });
  const pending = new Map(),
    errors = [],
    metrics = { cal: 0, mcp: 0, refresh: 0, googleAuth: 0, githubAuth: 0, githubRead: 0 };
  let audit = '', activeScope = '', failRefresh, failDrive,
    owner,
    guest,
    child,
    browser;
  const mock = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, provider),
        p = u.pathname,
        sp = u.searchParams;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const send = value => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(value));
      };
      if (p === '/v1/handshake') return send({});
      if (p === '/v1/responses') {
        assert.ok(!secrets.some(s => raw.includes(s)));
        const { input, tools } = JSON.parse(raw),
          turn = input.at(-1);
        if (turn.content === 'List my Drive presentations') {
          assert.ok(tools.some(t => t.name === 'drive_presentations'));
          return send({ output: [{ type: 'function_call', name: 'drive_presentations', call_id: 'slides', arguments: '{}' }] });
        }
        if (turn.type === 'function_call_output' && turn.call_id === 'slides') {
          const page = JSON.parse(turn.output);
          assert.deepEqual(page.files[49], slide(49));
          assert.equal(page.nextPageToken, cursor);
          return send({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'slides ok' }] }] });
        }
        if (turn.type === 'function_call_output') {
          assert.equal(JSON.parse(turn.output).login, 'hello-github');
          return send({
            output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'profile ok' }] }],
          });
        }
        const [name, args] = turn.content.startsWith('mcp')
          ? ['mcp_github_search_repositories', { query: turn.content }]
          : turn.content.startsWith('gh')
            ? ['github_profile', {}]
            : ['calendar_create_event', { title: 'First event', from: '2030-02-20T12:00:00Z', to: '2030-02-20T13:00:00Z' }];
        assert.ok(
          tools.find(t => t.name === name),
          'No tool ' + name
        );
        return send({ output: [{ type: 'function_call', name, call_id: 'call', arguments: JSON.stringify(args) }] });
      }
      if (p.endsWith('/auth') || p.endsWith('/authorize')) {
        const g = p.startsWith('/accounts.google.com/');
        metrics[g ? 'googleAuth' : 'githubAuth']++;
        const id = randomUUID(),
          target = sp.get('redirect_uri');
        assert.equal(target, origin + '/auth/' + (g ? 'google' : 'github') + '/callback');
        assert.equal(sp.get('code_challenge_method'), 'S256');
        const scope = sp.get('scope');
        const client = g ? (['openid', 'openid email'].includes(scope) ? googleLogin : googleAgent) : 'mock';
        assert.equal(sp.get('client_id'), client);
        assert.ok(!sp.has('client_secret'));
        if (client === googleAgent) {
          if (scope.includes('drive')) {
            assert.ok(scope.includes('/auth/drive.readonly') && scope.includes('/auth/drive.file'));
            assert.ok(!scope.includes('calendar'));
          } else assert.ok(scope.includes('/auth/calendar.events'));
          assert.equal(sp.get('access_type'), 'offline');
        }
        pending.set(id, { client, scope, target, challenge: sp.get('code_challenge'), actor: sp.get('fixture') });
        return res.writeHead(303, { Location: target + '?state=' + sp.get('state') + '&code=' + id }).end();
      }
      if (p.endsWith('/token') || p.endsWith('/access_token')) {
        const g = p.startsWith('/oauth2.googleapis.com');
        const form = new URLSearchParams(raw);
        if (form.get('grant_type') === 'refresh_token') {
          assert.equal(form.get('client_id'), googleAgent);
          assert.equal(form.get('client_secret'), agentSecret);
          assert.equal(form.get('refresh_token'), secrets[1]);
          metrics.refresh++;
          if (failRefresh) return failRefresh(res);
          return send({ scope: activeScope, access_token: secrets[2], expires_in: 3600 });
        }
        const code = form.get('code'),
          grant = pending.get(code);
        pending.delete(code);
        assert.equal(form.get('client_id'), grant.client);
        assert.equal(form.get('client_secret'), g ? (grant.client === googleLogin ? loginSecret : agentSecret) : 'mock');
        assert.equal(form.get('redirect_uri'), grant.target);
        assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), grant.challenge);
        if (grant.actor === 'broken-drive') return send({ error: 'invalid_grant', error_description: secrets[4] });
        if (grant.actor === 'partial-drive') {
          const scope = grant.scope.split(' ').filter(s => !s.endsWith('/drive.file')).join(' ');
          return send({ scope, access_token: secrets[0], refresh_token: secrets[1], expires_in: 3600 });
        }
        if (grant.actor) {
          const token = randomUUID();
          actors.set('Bearer ' + token, grant.actor);
          return send({ scope: grant.scope, access_token: token });
        }
        if (g) {
          activeScope = grant.scope;
          return send({ scope: grant.scope, access_token: secrets[0], refresh_token: secrets[1], expires_in: 1 });
        }
        return send({ scope: grant.scope, access_token: secrets[3] });
      }
      if (p.endsWith('/userinfo')) {
        const actor = actors.get(req.headers.authorization);
        if (actor) return send({ email: 'fake' + actor + '@example.test', email_verified: actor !== 'unverified', sub: 'subject-' + actor });
        assert.equal(req.headers.authorization, 'Bearer ' + secrets[0]);
        return send({ email: 'guest@example.test', email_verified: true, sub: '123' });
      }
      if (p === '/api.github.com/user') {
        const actor = actors.get(req.headers.authorization);
        if (actor) return send({ id: 10000 + Number(actor), login: 'github-' + actor });
        assert.equal(req.headers.authorization, 'Bearer ' + secrets[3]);
        metrics.githubRead++;
        return send({ id: 2345, login: 'hello-github' });
      }
      if (p === '/www.googleapis.com/drive/v3/files') {
        assert.equal(req.method, 'GET');
        assert.equal(req.headers.authorization, 'Bearer ' + secrets[2]);
        if (failDrive) return failDrive(res);
        assert.equal(sp.get('pageSize'), '50');
        assert.equal(sp.get('orderBy'), 'modifiedTime desc');
        assert.equal(sp.get('corpora'), 'allDrives');
        assert.equal(sp.get('includeItemsFromAllDrives'), 'true');
        assert.equal(sp.get('supportsAllDrives'), 'true');
        assert.ok(sp.get('q').includes('application/vnd.google-apps.presentation'));
        drivePages.push(sp.get('pageToken'));
        if (sp.has('pageToken')) {
          assert.equal(sp.get('pageToken'), cursor);
          return send({ files: [slide(50)] });
        }
        const files = Array.from({ length: 50 }, (_, i) => ({ ...slide(i), permissions: ['private'] }));
        return send({ files, nextPageToken: cursor });
      }
      if (p === '/www.googleapis.com/calendar/v3/calendars/primary/events') {
        assert.equal(req.headers.authorization, 'Bearer ' + secrets[2]);
        assert.equal(sp.get('sendUpdates'), 'none');
        assert.equal(JSON.parse(raw).attendees, undefined);
        metrics.cal++;
        return send({ id: String(metrics.cal), summary: JSON.parse(raw).summary });
      }
      if (p === '/api.githubcopilot.com/mcp/readonly') {
        assert.equal(req.headers.authorization, 'Bearer ' + secrets[4]);
        const { id, method } = JSON.parse(raw);
        if (method === 'notifications/initialized') return res.writeHead(202).end();
        let result = {};
        if (method === 'initialize') result = { capabilities: { tools: {} }, protocolVersion: '2025-11-25' };
        if (method === 'tools/list')
          result = {
            tools: [
              {
                name: 'search_repositories',
                inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } },
              },
            ],
          };
        if (method === 'tools/call') {
          metrics.mcp++;
          result = { structuredContent: { match: 1 } };
        }
        return send({ jsonrpc: '2.0', id, result });
      }
      throw Error(p);
    } catch (e) {
      errors.push(e.message);
      res.writeHead(400).end();
    }
  });
  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  const provider = 'http://127.0.0.1:' + mock.address().port;
  let bin;
  async function stop() {
    if (child?.pid && child.exitCode === null) {
      const end = once(child, 'close');
      child.kill();
      await end;
    }
  }
  async function start(overrides = {}) {
    child = spawn(bin, ['serve', '--port', String(bind), '--db', path.join(dir, 'state.redb')], {
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        PATH: dir,
        HOME: dir,
        ULEMI_TOKEN: pass,
        ULEMI_MAILER: mailer,
        OPENAI_API_KEY: 'test',
        OPENAI_BASE_URL: provider + '/v1',
        ULEMI_GITHUB_CLIENT_ID: 'mock',
        ULEMI_GITHUB_CLIENT_SECRET: 'mock',
        ULEMI_GOOGLE_CLIENT_ID: googleLogin,
        ULEMI_GOOGLE_CLIENT_SECRET: loginSecret,
        ULEMI_GOOGLE_AGENT_CLIENT_ID: googleAgent,
        ULEMI_GOOGLE_AGENT_CLIENT_SECRET: agentSecret,
        ULEMI_PUBLIC_ORIGIN: origin,
        ...overrides,
      },
    });
    await new Promise((resolve, reject) => {
      let output = '';
      child.stderr.on('data', c => {
        audit += c;
        output += c;
        if (output.includes('Ulemi listening on')) resolve();
      });
      child.once('exit', () => reject(Error(output)));
      child.once('error', reject);
    });
  }
  try {
    bin = fixture(dir, provider);
    await start();
    browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
    owner = await browser.newContext({ baseURL: origin });
    guest = await browser.newContext({ baseURL: origin });
    const page = await guest.newPage();
    await page.route('**/*', r => ([origin, provider].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort()));
    const api = async (ctx, path, method = 'GET', data, status = 200) => {
      const response = await ctx.request.fetch('/api/' + path, { method, data, headers: { origin } });
      const t = await response.text();
      assert.equal(response.status(), status, path + ' ' + t.slice(0, 110));
      assert.ok(!secrets.some(x => t.includes(x)));
      assert.deepEqual(errors, []);
      return t && JSON.parse(t);
    };
    const ask = async (id, ctx = guest, prompt = id, focus) => {
      let job = await api(ctx, 'desk', 'POST', { request_id: id, prompt, focus }, 202);
      for (let n = 0; n < 120 && job.status === 'running'; n++) {
        await sleep(35);
        job = await api(ctx, 'desk/' + id);
      }
      assert.equal(job.status, 'done', job.error);
      return job;
    };
    const link = async id => {
      const { url } = await api(guest, 'connections/' + id + '/authorize', 'POST', { expected: '' });
      const other = await owner.request.get(url, { maxRedirects: 0 });
      assert.equal(other.headers().location, '/?connected=error');
      const dest = await page.goto(url);
      assert.equal(dest.url(), origin + '/?connected=' + id, JSON.stringify(errors));
      const replay = await guest.request.get(url, { maxRedirects: 0 });
      assert.equal(replay.headers().location, '/?connected=error');
    };
    const login = await owner.request.post('/auth/owner', { data: { password: pass } });
    assert.equal(login.status(), 204);
    await page.goto('/auth/github');
    assert.equal((await guest.request.get('/auth/options')).ok(), true);
    await link('calendar');
    await link('github');
    const connections = await api(guest, 'connections');
    assert.equal(connections.find(s => s.id === 'github').account, 'hello-github');
    assert.equal(connections.find(s => s.id === 'calendar').source, 'oauth');
    assert.ok((await api(owner, 'connections')).every(s => !s.account));
    assert.equal((await ask('gh1')).answer, 'profile ok');
    assert.equal((await ask('cal1')).intent, 'confirm_tool');
    await api(guest, 'mcp/github', 'PUT', { enabled: true, expected: '', token: secrets[4] }, 204);
    assert.equal((await ask('mcp1')).intent, 'confirm_tool');
    const grant = async id => api(guest, 'desk/' + id + '/confirm', 'POST', { confirmed: true, always: true });
    for (const id of ['cal1', 'mcp1']) {
      let done = await grant(id);
      assert.ok(done.remembered, done.error);
    }
    assert.ok((await api(owner, 'mcp')).every(s => !s.enabled));
    await stop();
    for (const f of fs.readdirSync(path.join(dir, 'state.redb.workspaces')).filter(f => f.endsWith('.redb'))) {
      const bytes = fs.readFileSync(path.join(dir, 'state.redb.workspaces', f));
      assert.ok(!secrets.some(s => bytes.includes(s)), 'unencrypted token in DB');
    }
    await start();
    for (const id of ['cal2', 'mcp2']) assert.ok((await ask(id)).automatic);
    for (const id of ['cal2', 'mcp2']) await api(guest, 'desk/' + id + '/confirm', 'POST', { confirmed: true });
    assert.deepEqual(metrics, { cal: 2, mcp: 2, refresh: 1, googleAuth: 1, githubAuth: 2, githubRead: 3 });
    const cal = (await api(guest, 'connections')).find(s => s.id === 'calendar');
    await api(owner, 'permissions/' + cal.permissions[0].id, 'DELETE', undefined, 404);
    await api(guest, 'permissions/' + cal.permissions[0].id, 'DELETE', undefined, 204);
    assert.equal((await ask('cal3')).intent, 'confirm_tool');
    await api(guest, 'connections/calendar', 'PUT', { account: '', expected: cal.account }, 204);
    assert.equal((await grant('cal3')).status, 'failed');
    assert.equal(metrics.cal, 2);
    // A system browser authenticates the user, but receives no workspace session.
    // Only the originating native app can redeem the deep link.
    const mobile = await browser.newContext({ baseURL: origin });
    const get = async url => mobile.request.get(url, { maxRedirects: 0 });
    const guestSpace = (await api(guest, 'phone')).space;
    for (const name of ['google', 'github']) {
      const verifier = createHash('sha256').update(randomUUID()).digest('hex');
      const challenge = createHash('sha256').update(verifier).digest('hex');
      const route = '/auth/' + name + '?challenge=';
      for (const bad of ['', 'A'.repeat(64), challenge.slice(1)]) {
        assert.equal((await get(route + bad)).status(), 422);
      }
      const cancelled = new URL((await get(route + challenge)).headers().location);
      const denial = '/auth/' + name + '/callback?error=access_denied&state=' + cancelled.searchParams.get('state');
      assert.equal((await get(denial)).headers().location, 'ulemi://signin?error=1');
      const authorize = new URL((await get(route + challenge)).headers().location);
      assert.equal(authorize.origin, provider);
      assert.ok(!authorize.href.includes(challenge));
      const callback = (await get(authorize.href)).headers().location;
      assert.equal(new URL(callback).origin, origin);
      const other = await owner.request.get(callback, { maxRedirects: 0 });
      assert.equal(other.headers().location, '/login?error=1');
      const result = (await get(callback)).headers().location;
      assert.match(result, /^ulemi:\/\/signin\?code=[0-9a-f]{64}$/);
      assert.equal((await get(callback)).headers().location, '/login?error=1');
      assert.equal((await get('/api/apps')).status(), 401);
      const code = new URL(result).searchParams.get('code');
      const redeem = (v, source = origin) => mobile.request.post('/auth/mobile/exchange', {
        headers: { origin: source }, data: { code, verifier: v },
      });
      assert.equal((await redeem(verifier, 'https://wrong.example')).status(), 403);
      assert.equal((await redeem('0'.repeat(64))).status(), 401);
      assert.equal((await redeem(verifier.toUpperCase())).status(), 401);
      const attempts = await Promise.all(Array.from({ length: 6 }, () => redeem(verifier)));
      assert.deepEqual(attempts.map(r => r.status()).sort(), [200, 401, 401, 401, 401, 401]);
      assert.equal((await redeem(verifier)).status(), 401);
      const { token } = await attempts.find(r => r.ok()).json();
      assert.match(token, /^ua_[0-9a-f]{64}$/);
      const session = await mobile.request.get('/api/phone', { headers: { authorization: 'Bearer ' + token } });
      assert.equal(session.status(), 200);
      assert.equal((await session.json()).space === guestSpace, name === 'github');
      assert.equal((await get('/api/apps')).status(), 401);
    }
    // A connected workspace enables Drive reads independently of generated
    // tool declarations. The app must still be active and up to date.
    const buildApp = async (path, input) => {
      const { app_id, job_id } = await api(owner, path, 'POST', { request_id: randomUUID(), ...input }, 202);
      for (let i = 0; i < 120; i++) {
        const job = await api(owner, 'jobs/' + job_id);
        if (job.status === 'done') return { id: app_id, version: job.version };
        assert.ok(!['failed', 'interrupted'].includes(job.status), job.error);
        await sleep(35);
      }
      assert.fail('App setup did not finish');
    };
    const initial = await buildApp('apps', { demo: 'sound-shelf' });
    const app = 'apps/' + initial.id, name = 'drive_presentations';
    const read = (ctx, version, args = {}, status = 200) => api(ctx, app + '/tools', 'POST', { version, name, args }, status);
    let version;
    // Native linking does not depend on browser cookies. A callback on its
    // own, or a different device signed into the same account, cannot use it.
    for (const id of ['drive', 'github']) {
      const path = '/api/connections/' + id;
      const { url } = await api(owner, 'connections/' + id + '/authorize', 'POST', { expected: '', mobile: true });
      const ticket = url.split('/').pop();
      assert.equal((await owner.request.get(url, { maxRedirects: 0 })).headers().location, '/?connected=error');
      const auth = (await get(url + '?mobile=1')).headers().location;
      const callback = (await get(auth)).headers().location;
      const result = (await get(callback)).headers().location;
      assert.match(result, /^ulemi:\/\/connect\?code=[0-9a-f]{64}$/);
      const code = new URL(result).searchParams.get('code');
      const redeem = (ctx, body = { ticket, code }) => ctx.request.post(path + '/complete', { data: body });
      assert.equal((await redeem(mobile)).status(), 401);
      assert.equal((await redeem(guest)).status(), 401);
      await mobile.request.post('/auth/owner', { data: { password: pass } });
      assert.equal((await redeem(mobile)).status(), 401);
      await mobile.request.post('/auth/logout');
      assert.equal((await redeem(owner, { ticket: '0'.repeat(64), code })).status(), 401);
      assert.ok(!(await api(owner, 'connections')).find(s => s.id === id).account);
      const attempts = await Promise.all(Array.from({ length: 6 }, () => redeem(owner)));
      assert.deepEqual(attempts.map(r => r.status()).sort(), [204, 401, 401, 401, 401, 401]);
      const account = (await api(owner, 'connections')).find(s => s.id === id).account;
      assert.ok(account);
      if (id === 'drive') {
        const installed = await api(owner, app);
        assert.ok(!installed.spec.agent?.tools?.includes(name));
        const first = await read(owner, initial.version);
        assert.equal(first.result.files.length, 50);
        assert.deepEqual(first.result.files[49], slide(49));
        assert.equal((await ask('focused-slides', owner, 'List my Drive presentations', initial)).answer, 'slides ok');
        ({ version } = await buildApp(app + '/revise', {
          expected_version: initial.version, patch: [{ op: 'replace', path: '/title', value: 'Presentation browser' }],
        }));
        await read(owner, initial.version, {}, 409);
        await read(mobile, version, {}, 401);
        await read(guest, version, {}, 404);
        await api(owner, app + '/tools', 'POST', { version, name: 'docs_create', args: { title: 'Blocked' } }, 403);
        assert.deepEqual(drivePages, [null, null]);
        const { result } = await read(owner, version);
        assert.equal(result.files.length, 50);
        assert.deepEqual(result.files[49], slide(49));
        assert.equal(result.nextPageToken, cursor);
        assert.deepEqual(await read(owner, version, { page_token: result.nextPageToken }), { result: { files: [slide(50)] } });
        assert.equal((await ask('slides', owner, 'List my Drive presentations')).answer, 'slides ok');
      }
      await api(owner, 'connections/' + id, 'PUT', { account: '', expected: account }, 204);
      if (id === 'drive') {
        assert.deepEqual(await read(owner, version), { connection: 'drive' });
        assert.deepEqual(drivePages, [null, null, null, cursor, null]);
      }
      assert.ok(!(await api(owner, 'connections')).find(s => s.id === id).account);
    }
    // WKWebView may have to challenge and resend the original JSON body.
    // No provider callback, credential failure or stale save should create access.
    const native = await mobile.request.post('/auth/owner', { data: { password: pass, native: true } });
    const session = (await native.json()).token;
    const ua = { 'User-Agent': 'UlemiMobile/1 UlemiLocale/zh' };
    const headers = { ...ua, Authorization: 'Basic ' + Buffer.from('stone:' + session).toString('base64') };
    const drive = '/api/connections/drive';
    const driveAttempt = async actor => {
      const issued = await mobile.request.post(drive + '/authorize', { headers, data: { expected: '', mobile: true } });
      assert.equal(issued.status(), 200);
      const { url } = await issued.json();
      const start = new URL((await get(url + '?mobile=1')).headers().location);
      if (actor === 'deny') {
        const cancelled = await get('/auth/google/callback?error=access_denied&state=' + start.searchParams.get('state'));
        assert.equal(cancelled.headers().location, 'ulemi://connect?error=1');
        return;
      }
      if (actor) start.searchParams.set('fixture', actor);
      const callback = (await get(start.href)).headers().location;
      const result = new URL((await get(callback)).headers().location);
      const data = { ticket: url.split('/').pop(), code: result.searchParams.get('code') };
      assert.match(data.code, /^[0-9a-f]{64}$/);
      const complete = h => mobile.request.post(drive + '/complete', { headers: h, data });
      const challenge = await complete(ua);
      assert.equal(challenge.status(), 401);
      assert.equal(challenge.headers()['www-authenticate'], 'Basic realm="Ulemi"');
      return () => complete(headers);
    };
    await driveAttempt('deny');
    for (const [actor, status, error] of [['partial-drive', 403, 'drive_scope_required'], ['broken-drive', 502, 'drive_exchange_failed']]) {
      const finish = await driveAttempt(actor);
      const failure = await finish();
      assert.equal(failure.status(), status);
      assert.deepEqual(await failure.json(), { error });
      assert.equal((await finish()).status(), 401);
      assert.ok(!(await api(owner, 'connections')).find(s => s.id === 'drive').account);
      const { url } = await api(owner, 'connections/drive/authorize', 'POST', { expected: '' });
      const step = async url => (await owner.request.get(url, { maxRedirects: 0 })).headers().location;
      const auth = new URL(await step(url));
      auth.searchParams.set('fixture', actor);
      assert.equal(await step(await step(auth.href)), '/?connected=error&reason=' + error);
    }
    const first = await driveAttempt(), stale = await driveAttempt();
    assert.equal((await first()).status(), 204);
    assert.equal((await stale()).status(), 409);
    const driveState = async () => (await api(owner, 'connections')).find(s => s.id === 'drive');
    const linked = await driveState();
    assert.equal(linked.account, 'guest@example.test');
    const reject = (status, error) => res => res.writeHead(status, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ error, error_description: secrets[4] }));
    // Only a definitive rejection of this refresh grant should remove it.
    for (const [status, reason] of [[400, 'invalid_client'], [401, 'invalid_client'], [429, 'slow_down'], [503, 'invalid_grant']]) {
      failRefresh = reject(status, reason);
      await read(owner, version, {}, 502);
      assert.equal((await driveState()).revision, linked.revision);
    }
    failRefresh = reject(400, 'invalid_grant');
    assert.deepEqual(await read(owner, version), { connection: 'drive' });
    assert.equal((await driveState()).account, '');
    failRefresh = undefined;
    const reconnect = async () => {
      const finish = await driveAttempt();
      assert.equal((await finish()).status(), 204);
      return (await driveState()).revision;
    };
    const reconnected = await reconnect();
    for (const status of [403, 429, 503]) {
      failDrive = reject(status, 'service_error');
      await read(owner, version, {}, 502);
      assert.equal((await driveState()).revision, reconnected);
    }
    failDrive = reject(401, 'unauthorized');
    const focus = { id: initial.id, version };
    assert.equal((await ask('revoked-slides', owner, 'List my Drive presentations', focus)).connection, 'drive');
    assert.equal((await driveState()).account, '');
    // A late 401 must not delete a newer grant, even for the same email.
    await reconnect();
    const parked = new Promise(resolve => { failDrive = resolve; });
    const late = read(owner, version, {}, 409);
    const response = await Promise.race([parked, late]);
    failDrive = undefined;
    await api(owner, 'connections/drive', 'PUT', { account: '', expected: linked.account }, 204);
    const current = await reconnect();
    reject(401, 'unauthorized')(response);
    await late;
    assert.equal((await driveState()).revision, current);
    assert.equal((await read(owner, version)).result.files.length, 50);
    await api(owner, 'connections/drive', 'PUT', { account: '', expected: linked.account }, 204);
    const stages = ['authorize.mobile','authorize.web','begin.redirect','callback.code','callback.denied',
      'complete.challenge','complete.received','exchange.scope_required','exchange.failed','save.failed','save.ok'];
    const events = audit.split('\n').filter(line => line.includes('[drive-link]'));
    assert.deepEqual(new Set(events), new Set(stages.map(stage => '[drive-link] ' + stage)));
    assert.ok(![...secrets, session, pass, linked.account].some(s => audit.includes(s)));
    await mobile.close();
    await identityChecks({ api, browser, origin, provider, dir, owner, guest, start, stop });
    // Sign-in and account tools can be configured independently. Missing
    // credentials and accidentally reused clients never enable Google tools.
    for (const [env, loginEnabled, toolsEnabled] of [
      [{ ULEMI_GOOGLE_AGENT_CLIENT_ID: undefined, ULEMI_GOOGLE_AGENT_CLIENT_SECRET: undefined }, true, false],
      [{ ULEMI_GOOGLE_AGENT_CLIENT_SECRET: '' }, true, false],
      [{ ULEMI_GOOGLE_AGENT_CLIENT_ID: googleLogin, ULEMI_GOOGLE_AGENT_CLIENT_SECRET: loginSecret }, true, false],
      [{ ULEMI_GOOGLE_AGENT_CLIENT_ID: googleLogin }, true, false],
      [{ ULEMI_GOOGLE_AGENT_CLIENT_SECRET: loginSecret }, true, false],
      [{ ULEMI_GOOGLE_CLIENT_ID: undefined, ULEMI_GOOGLE_CLIENT_SECRET: undefined }, false, true],
    ]) {
      await stop();
      await start(env);
      const options = await (await guest.request.get('/auth/options')).json();
      assert.equal(options.google, loginEnabled);
      assert.ok(options.github);
      const services = await api(guest, 'connections');
      assert.equal(services.some(s => s.oauth === 'google'), toolsEnabled);
      assert.ok(services.some(s => s.oauth === 'github'));
      await api(guest, 'connections/calendar/authorize', 'POST', { expected: '' }, toolsEnabled ? 200 : 404);
      const launch = await guest.request.get('/auth/google', { maxRedirects: 0 });
      assert.equal(launch.status(), loginEnabled ? 303 : 404);
    }
    assert.deepEqual(errors, []);
  } finally {
    await stop();
    if (browser) await browser.close();
    mock.closeAllConnections();
    mock.close();
  }
});

async function identityChecks({ api, browser, origin, provider, dir, owner, guest, start, stop }) {
  const password = randomUUID(), email = 'fake1@example.test';
  const context = headers => browser.newContext({ baseURL: origin, extraHTTPHeaders: headers });
  const basic = token => ({ Authorization: 'Basic ' + Buffer.from('stone:' + token).toString('base64') });
  const get = async (ctx, url) => {
    assert.ok([origin, provider].includes(new URL(url, origin).origin));
    return ctx.request.get(url, { maxRedirects: 0 });
  };
  const post = (ctx, path, data) => ctx.request.post(path, { data, headers: { origin } });
  const methods = ctx => api(ctx, 'login-methods');
  const space = async ctx => (await api(ctx, 'phone')).space;
  const register = async (address, purpose = 'register', value = password) => {
    const ctx = await context();
    assert.equal((await post(ctx, '/auth/email/start', { email: address, purpose })).status(), 204);
    const { code } = JSON.parse(fs.readFileSync(path.join(dir, 'otp'), 'utf8'));
    assert.equal((await post(ctx, '/auth/email/verify', { code, password: value })).status(), 204);
    return ctx;
  };
  const a = await register(email), b = await register('other@example.test');
  const same = await context();
  const native = await post(same, '/auth/email/login', { email, password, native: true });
  assert.equal(native.status(), 200);
  const device = await context(basic((await native.json()).token));
  const workspace = await space(a);
  assert.equal(await space(device), workspace);
  assert.notEqual(await space(b), workspace);
  const authPath = p => '/api/login-methods/' + p + '/authorize';
  const confirm = (ctx, item, confirmed = true) => post(ctx, '/api/login-methods/confirm', { id: item.id, confirmed });
  const revoke = (ctx, item, secret = password) => post(ctx, '/api/login-methods/revoke', { id: item.id, password: secret });
  for (const excluded of [owner, guest]) {
    assert.equal((await methods(excluded)).eligible, false);
    assert.equal((await post(excluded, authPath('google'), { password })).status(), 403);
  }
  assert.deepEqual((await methods(a)).providers, ['google', 'github']);
  assert.equal((await post(a, authPath('google'), { password: 'wrong' })).status(), 403);
  assert.equal((await revoke(a, { id: 'email' })).status(), 404);
  const authorize = async (ctx, initial, name, actor, binding) => {
    const auth = new URL((await get(ctx, initial)).headers().location);
    assert.equal(auth.origin, provider);
    assert.equal(auth.searchParams.get('scope'), name === 'google' ? binding ? 'openid email' : 'openid' : '');
    if (binding) assert.equal(auth.searchParams.get('prompt'), 'select_account');
    auth.searchParams.set('fixture', String(actor));
    return (await get(ctx, auth.href)).headers().location;
  };
  const prepare = async (ctx, name, actor, mobile = false) => {
    const { url } = await api(ctx, 'login-methods/' + name + '/authorize', 'POST', { password, mobile });
    const other = ctx === a ? device : a;
    const tab = mobile ? same : ctx;
    if (!mobile) assert.equal((await get(other, url)).headers().location, '/?login_link=error');
    const callback = await authorize(tab, url + (mobile ? '?mobile=1' : ''), name, actor, true);
    assert.equal((await get(owner, callback)).headers().location, '/login?error=1');
    const result = (await get(tab, callback)).headers().location;
    assert.equal((await get(tab, callback)).headers().location, '/login?error=1');
    if (mobile) {
      assert.match(result, /^ulemi:\/\/connect\?code=[0-9a-f]{64}$/);
      const ticket = url.split('/').pop(), code = new URL(result).searchParams.get('code');
      const complete = caller => post(caller, '/api/login-methods/' + name + '/complete', { ticket, code });
      assert.equal((await complete(other)).status(), 410);
      assert.equal((await complete(b)).status(), 410);
      const replies = await Promise.all([complete(ctx), complete(ctx)]);
      assert.deepEqual(replies.map(r => r.status()).sort(), [200, 410]);
    } else {
      if (actor === 'unverified') return assert.equal(result, '/?login_link=error');
      assert.equal(result, '/?login_link=confirm');
    }
    const { pending } = await methods(ctx);
    assert.equal(pending.provider, name);
    assert.match(pending.id, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(pending).includes(email));
    assert.equal((await confirm(other, pending)).status(), 410);
    return pending;
  };
  await prepare(a, 'google', 'unverified');
  assert.equal((await methods(a)).pending, null);
  const cancelled = await prepare(a, 'google', 1);
  assert.equal((await confirm(a, cancelled, false)).status(), 204);
  assert.equal((await confirm(a, cancelled)).status(), 410);
  assert.deepEqual((await methods(a)).identities, []);
  const linked = [];
  for (const name of ['google', 'github']) {
    for (const actor of [1, 2]) {
      const ctx = actor === 1 ? a : device;
      const item = await prepare(ctx, name, actor, actor === 2);
      const replies = await Promise.all([confirm(ctx, item), confirm(ctx, item)]);
      assert.deepEqual(replies.map(r => r.status()).sort(), [204, 410]);
      linked.push(item);
    }
  }
  assert.equal((await methods(a)).identities.length, 4);
  assert.equal((await confirm(b, await prepare(b, 'google', 1))).status(), 409);
  assert.deepEqual((await methods(b)).identities, []);
  assert.equal((await revoke(b, linked[0])).status(), 404);
  const pair = await Promise.all([prepare(a, 'github', 3), prepare(b, 'github', 3)]);
  const race = await Promise.all([confirm(a, pair[0]), confirm(b, pair[1])]);
  assert.deepEqual(race.map(r => r.status()).sort(), [204, 409]);

  // An older standalone workspace on disk has no binding index.
  const location = path.join(dir, 'state.redb.workspaces');
  const standalone = createHash('sha256').update('google:subject-42').digest('hex');
  await stop();
  fs.copyFileSync(path.join(location, fs.readdirSync(location).find(s => s.endsWith('.redb'))), path.join(location, standalone+'.redb'));
  assert.ok(!fs.readFileSync(path.join(dir, 'state.redb.accounts')).includes(email));
  await start();
  assert.equal((await confirm(a, await prepare(a, 'google', 42))).status(), 409);
  const login = async (name, actor, mobile = false) => {
    const ctx = await context();
    const verifier = createHash('sha256').update(randomUUID()).digest('hex');
    const challenge = createHash('sha256').update(verifier).digest('hex');
    const callback = await authorize(ctx, '/auth/' + name + (mobile ? '?challenge=' + challenge : ''), name, actor, false);
    const result = (await get(ctx, callback)).headers().location;
    if (!mobile) {
      assert.equal(result, '/');
      return ctx;
    }
    const code = new URL(result).searchParams.get('code');
    return () => post(ctx, '/auth/mobile/exchange', { code, verifier });
  };
  for (const name of ['google', 'github']) {
    for (const actor of [1, 2]) {
      const ctx = await login(name, actor);
      assert.equal(await space(ctx), workspace);
      const current = (await methods(ctx)).identities.filter(m => m.current);
      assert.equal(current.length, 1);
      assert.equal(current[0].id, linked[(name === 'github' ? 2 : 0) + actor - 1].id);
      const direct = createHash('sha256').update(name + ':' + (name === 'github' ? 10000 + actor : 'subject-' + actor)).digest('hex');
      assert.ok(!fs.existsSync(path.join(location, direct+'.redb')));
    }
  }
  const viaGoogle = await login('google', 1);
  const handoff = await login('google', 1, true);
  const m = await (await login('google', 1, true))();
  assert.equal(m.status(), 200);
  const viaPhone = await context(basic((await m.json()).token));
  assert.equal(await space(viaPhone), workspace);
  const pairCode = async () => (await post(viaGoogle, '/auth/device', {})).json();
  const pairLogin = data => post(same, '/auth/device/exchange', data);
  const paired = await context(basic((await (await pairLogin(await pairCode())).json()).token));
  assert.equal(await space(paired), workspace);
  const outstanding = await pairCode();
  assert.equal((await revoke(a, linked[0], 'wrong')).status(), 403);
  assert.equal((await revoke(a, linked[0])).status(), 204);
  for (const ctx of [viaGoogle, viaPhone, paired]) assert.equal((await get(ctx, '/api/phone')).status(), 401);
  assert.equal((await pairLogin(outstanding)).status(), 401);
  assert.equal((await handoff()).status(), 401);
  assert.equal(await space(a), workspace);
  assert.equal(await space(await login('github', 1)), workspace);

  const waiting = await prepare(a, 'github', 7);
  const reset = await register(email, 'reset', randomUUID());
  assert.equal((await confirm(a, waiting)).status(), 401);
  assert.equal((await confirm(reset, waiting)).status(), 410);
  assert.equal(await space(reset), workspace);
  assert.ok(!(await methods(reset)).identities.some(m => m.id === waiting.id));
}
