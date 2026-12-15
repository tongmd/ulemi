// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/password.cjs
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const {once} = require('node:events');
const {mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
const {createServer} = require('node:net');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {test} = require('node:test');

test('verified password setup, mobile sessions, concurrent reset and revocation', {timeout:90000}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ulemi-password-'));
  const bin = process.env.ULEMI_BIN || resolve(__dirname, '../../../target/debug/ulemi');
  const mailer = join(dir, 'mailer'), db = join(dir, 'workspace.redb');
  await writeFile(mailer, '#!' + process.execPath + '\nrequire("node:fs").writeFileSync(__dirname+"/otp",require("node:fs").readFileSync(0));\n', {mode:0o700});
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port, origin = 'http://127.0.0.1:' + port;
  await new Promise(done => socket.close(done));
  const email = 'case@example.test', old = ' 旅行' + randomUUID() + ' ', updated = '旅行🧸'.repeat(3);
  const ownerPassword = randomUUID();
  let server;
  async function stop() {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const done = once(server, 'close');
      server.kill();
      await done;
    }
  }
  t.after(async () => {
    await stop();
    await rm(dir,{recursive:true,force:true});
  });
  async function start(allowed = email) {
    await stop();
    server = spawn(bin, ['serve','--host','127.0.0.1','--port',String(port),'--db',db], {
      stdio:['ignore','ignore','pipe'],
      env:{HOME:dir,PATH:dir,ULEMI_TOKEN:ownerPassword,ULEMI_MAILER:mailer,ULEMI_PUBLIC_ORIGIN:origin,
        ULEMI_SIGNIN_EMAILS:allowed,CANON_URL:origin,OPENAI_BASE_URL:origin+'/unused',OPENAI_API_KEY:'fixture'},
    });
    await new Promise((accept,reject) => {
      server.once('error',reject);
      server.once('exit',() => reject(Error('Fixture exited before startup')));
      server.stderr.on('data',s => { if(s.includes('Ulemi listening on'))accept(); });
    });
  }
  const post = (path,body,headers={}) => fetch(origin+'/auth/'+path,{
    method:'POST',headers:{'content-type':'application/json',origin,...headers},body:JSON.stringify(body),
  });
  const login = (password,native=true,who=email) => post('email/login',{email:who,password,native});
  function cookie(response,name) {
    const c = response.headers.getSetCookie().find(s=>s.startsWith('ulemi-'+name+'='));
    assert.match(c,/HttpOnly; SameSite=Lax/);
    return {cookie:c.split(';')[0]};
  }
  async function bearer(response) {
    assert.equal(response.status,200);
    assert.equal(response.headers.get('set-cookie'),null);
    assert.match(response.headers.get('cache-control'),/no-store/);
    const {token} = await response.json();
    assert.match(token,/^ua_[a-f0-9]{64}$/);
    return {authorization:'Bearer '+token};
  }
  async function space(headers,status=200) {
    const response = await fetch(origin+'/api/phone',{headers});
    assert.equal(response.status,status);
    if(status===200)return (await response.json()).space;
  }
  async function challenge(purpose,address=email) {
    const start = await post('email/start',{email:' '+address.toUpperCase()+' ',purpose});
    assert.equal(start.status,204);
    const mail = JSON.parse(await readFile(join(dir,'otp'),'utf8'));
    assert.equal(mail.to,address);
    const headers = cookie(start,'email');
    return (body={},extra={})=>post('email/verify',{code:mail.code,...body},{...headers,...extra});
  }

  await start();
  const owner = native => post('owner',{password:ownerPassword,native});
  assert.equal((await post('owner',{password:'wrong',native:true})).status,401);
  const first = await bearer(await owner(true)), second = await bearer(await owner(true));
  assert.notEqual(first.authorization,second.authorization);
  const ownerWeb = await owner(false);
  assert.equal(ownerWeb.status,204);
  const ownerSpace = await space(cookie(ownerWeb,'session'));
  assert.equal(await space(first),ownerSpace);
  assert.equal((await post('logout',{},first)).status,204);
  await space(first,401);
  assert.equal(await space(second),ownerSpace);
  assert.equal((await post('email/start',{email,purpose:'unknown'})).status,422);
  const setup = await challenge('register');
  assert.equal((await setup()).status,422);
  for(const password of ['short',' '.repeat(10),'🧸'.repeat(129)]) {
    assert.equal((await setup({password})).status,422);
  }
  assert.equal((await setup({password:old},{cookie:''})).status,401);
  assert.equal((await setup({password:old},{origin:'https://wrong.example'})).status,403);
  const attempts = await Promise.all(Array.from({length:6},()=>setup({password:old})));
  assert.deepEqual(attempts.map(r=>r.status).sort(),[204,401,401,401,401,401]);
  const web = cookie(attempts.find(r=>r.ok),'session');
  const workspace = await space(web);
  assert.ok(workspace);
  assert.notEqual(workspace,ownerSpace);
  assert.equal((await setup({password:updated})).status,401);
  const wrong = await login(old.trim()), missing = await login(old,true,'missing@example.test');
  assert.equal(wrong.status,401);
  assert.equal(missing.status,401);
  assert.equal(await wrong.text(),await missing.text());
  assert.equal((await post('email/login',{email,password:old},{origin:'https://wrong.example'})).status,403);
  const mobile = await bearer(await login(old,true,' CASE@example.test '));
  assert.equal(await space(mobile),workspace);

  // Restart preserves credentials and grants another email challenge without sleeping.
  await start();
  const passwordLogin = await login(old,false);
  assert.equal(passwordLogin.status,204);
  const cookieLogin = cookie(passwordLogin,'session');
  assert.equal(await space(cookieLogin),workspace);
  const pair = async ()=>(await post('device',{},web)).json();
  const paired = await bearer(await post('device/exchange',await pair()));
  assert.equal(await space(paired),workspace);
  const outstanding = await pair();
  const reset = await challenge('reset');
  assert.equal((await reset()).status,422);
  const [racing,changed] = await Promise.all([login(old),reset({password:updated,native:true})]);
  const current = await bearer(changed);
  assert.equal(await space(current),workspace);
  assert.equal((await post('device/exchange',outstanding)).status,401);
  if(racing.ok)await space(await bearer(racing),401);
  else assert.equal(racing.status,401);
  for(const headers of [web,cookieLogin,mobile,paired])await space(headers,401);
  assert.equal((await login(old)).status,401);
  assert.equal(await space(await bearer(await login(updated))),workspace);

  await start();
  await space(web,401);
  assert.equal(await space(current),workspace);
  const useOtp = await challenge();
  assert.equal((await useOtp({password:old,purpose:'reset'})).status,422);
  const otp = await bearer(await useOtp({native:true}));
  assert.equal(await space(otp),workspace);
  assert.equal(await space(current),workspace);
  assert.equal(await space(await bearer(await login(updated))),workspace);
  const burst = await Promise.all(Array.from({length:10},()=>login('wrong-password')));
  assert.ok(burst.some(r=>r.status===429));
  assert.ok(burst.every(r=>[401,429].includes(r.status)));
  assert.equal((await login(updated)).status,429);
  const absent = 'absent@example.test', otpOnly = 'otp@example.test';
  await start([email,absent,otpOnly].join(','));
  const duplicate = await challenge('register');
  assert.equal((await duplicate({code:'invalid',password:old})).status,401);
  assert.equal((await duplicate({password:old,purpose:'reset'})).status,409);
  assert.equal((await duplicate({password:old})).status,401);
  assert.equal(await space(current),workspace);
  assert.equal(await space(await bearer(await login(updated))),workspace);
  const unknown = await challenge('reset',absent);
  assert.equal((await unknown({code:'invalid',password:old})).status,401);
  assert.equal((await unknown({password:old,native:true})).status,409);
  assert.equal((await login(old,true,absent)).status,401);
  const basic = await challenge(undefined,otpOnly);
  const basicWeb = await basic();
  assert.equal(basicWeb.status,204);
  const otpSession = cookie(basicWeb,'session');
  await start(otpOnly);
  const firstPassword = await challenge('reset',otpOnly);
  await space(await bearer(await firstPassword({password:old,native:true})));
  await space(otpSession,401);
  await start('other@example.test');
  assert.equal((await login(updated)).status,401);
  await stop();
  const registry = await readFile(db+'.accounts');
  assert.ok(registry.includes('argon2id'));
  for(const value of [email,old,updated,current.authorization.slice(7)])assert.ok(!registry.includes(value));
});
