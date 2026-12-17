// The model and app server both run on loopback. Browser checks use the real sandbox.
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

test('only a trusted feature tap builds a checked, reusable revision', {timeout:105000}, async t => {
  const addCheck = [['click','add'],['see','count','1']];
  const app = {mode:'html',title:'计数',check:addCheck,html:`
    <button id="add" onclick="document.getElementById('count').textContent++">增加</button>
    <span id="count">0</span>
    <button id="summary" type="button" data-ulemi-feature>汇总</button>
    <p id="result">待汇总</p>
    <button id="idle" onclick="void 0" type="button">反转</button>
    <label>排序<select id="sort" data-ulemi-feature><option value="a">升序</option><option value="b">降序</option></select></label>
    <p id="sorted">排序前</p>
    <label id="flagLabel"><input type="checkbox" id="flag" data-ulemi-feature>标记</label>
    <label>权重<input type="range" min="0" max="10" value="4" id="weight" data-ulemi-feature></label>
    <p id="score">待计算</p>
    <script>
      const double=document.createElement('button');
      double.id='double';
      double.type='button';
      double.textContent='翻倍';
      double.dataset.ulemiFeature='';
      document.body.append(double);
    </script>`};
  const edits = [{find:'id="summary" type="button" data-ulemi-feature',
    replace:`id="summary" type="button" onclick="document.getElementById('result').textContent='合计 '+document.getElementById('count').textContent"`}];
  const initial=app.html.slice(0,app.html.indexOf('<button id="summary"'))+
    '<button type="button" id="total" data-ulemi-feature>合计</button><p id="totalText">待计算</p>';
  const total=(value)=>`onclick="document.getElementById('totalText').textContent='总计 '+(Number(document.getElementById('count').textContent)*${value})"`;
  const firstCheck=[...addCheck,['click','total'],['see','totalText','总计 5']];
  const first=[
    {mode:'html',title:'计数',check:addCheck,html:initial},
    {edits:[{find:' data-ulemi-feature',replace:''}],check:addCheck},
    {edits:[{find:'id="total"',replace:'id="total" '+total(5)}],check:firstCheck}
  ];
  let answer, calls=0, prompt, routing, waitForModel;
  const model = createServer(async (req,res) => {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    if (req.url==='/v1/responses') {
      routing=JSON.parse(Buffer.concat(chunks));
      res.writeHead(200,{'Content-Type':'application/json'});
      return res.end(JSON.stringify({output:[{type:'function_call',name:'repair_control',call_id:'repair',arguments:'{}'}]}));
    }
    if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
    prompt=JSON.parse(Buffer.concat(chunks)).messages.at(-1).content;
    calls++;
    if (waitForModel) await waitForModel;
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(first.shift() || answer)}}]}));
  });
  model.listen(0,'127.0.0.1');
  await once(model,'listening');
  t.after(()=>model.close());
  const dir = await mkdtemp(join(tmpdir(),'ulemi-interaction-'));
  const binary = process.env.ULEMI_BIN || resolve(__dirname,'../../../target/debug/ulemi');
  const server = spawn(binary,['serve','--host','127.0.0.1','--port','0','--db',join(dir,'test.redb')],{
    stdio:['ignore','ignore','pipe'],
    env:{PATH:process.env.PATH,HOME:dir,NODE_PATH:process.env.NODE_PATH,
      PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH,ULEMI_BROWSER_CHECKS:'required',
      OPENAI_API_KEY:'local-test',OPENAI_BASE_URL:'http://127.0.0.1:'+model.address().port+'/v1'},
  });
  t.after(async ()=>{
    if (server.pid && server.exitCode===null && server.signalCode===null) {
      const closed=once(server,'close');
      server.kill();
      await closed;
    }
    await rm(dir,{recursive:true,force:true});
  });
  const origin = await new Promise((accept,reject)=>{
    let output='';
    server.once('error',reject);
    server.once('exit',()=>reject(Error(output)));
    server.stderr.setEncoding('utf8').on('data',chunk=>{
      output+=chunk;
      const match=output.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (match) accept(match[1]);
    });
  });
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  const page=await browser.newPage({baseURL:origin,locale:'zh-CN',viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(12000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  async function submit(path,data) {
    const res=await page.request.post(path,{data});
    assert.equal(res.status(),202,await res.text());
    const {job_id}=await res.json();
    for (;;) {
      const job=await (await page.request.get('/api/jobs/'+job_id)).json();
      if (['done','failed','interrupted'].includes(job.status)) return job;
      await delay(60);
    }
  }
  const created=await submit('/api/apps',{request_id:'counter',prompt:'计数器 private-initial-prompt'});
  assert.equal(created.status,'done',created.error);
  // Both a lazy placeholder and an unbound secondary button were caught and
  // fixed before the first version became visible, not after a user's first tap.
  assert.equal(created.validation.repaired,true);
  assert.equal(calls,3);
  const path='/api/apps/'+created.app_id;
  const saved=async ()=> (await page.request.get(path+'/versions')).json();
  const frame=page.frameLocator('#canvas iframe');
  await page.goto('/#app/'+created.app_id);
  await frame.locator('#add').tap();
  await frame.locator('#total').tap();
  assert.equal(await frame.locator('#totalText').innerText(),'总计 5');
  assert.equal(calls,3);
  answer={edits:[],check:firstCheck};
  const existing=await submit(path+'/revise',{request_id:'same-feature',expected_version:1,prompt:'增加合计'});
  assert.equal(existing.status,'done',existing.error);
  assert.equal(existing.unchanged,true);
  assert.equal((await saved()).current_version,1);
  const minimized=await browser.newPage({baseURL:origin,locale:'zh-CN'});
  minimized.setDefaultTimeout(8000);
  await minimized.goto(page.url());
  const parkedFrame=minimized.frameLocator('#canvas iframe');
  await parkedFrame.locator('#add').click();
  await minimized.click('#minimize');
  await minimized.locator('#stage').waitFor({state:'hidden'});
  // Race a second client's iframe load against this revision, after its host fetched v1.
  const other=await browser.newPage({baseURL:origin,locale:'zh-CN'});
  other.setDefaultTimeout(8000);
  const runtime='/runtime/'+created.app_id;
  const staleURL=origin+runtime+'?v=1';
  let deliver;
  const held=new Promise(resolve=>{deliver=resolve;});
  await other.route(staleURL,async route=>{await held;await route.continue();});
  await Promise.all([
    other.waitForRequest(staleURL),
    other.goto(page.url(),{waitUntil:'domcontentloaded'}),
  ]);
  // Hand-edited sources can still request a first-use implementation.
  const manual=await submit(path+'/revise',{request_id:'manual',expected_version:1,patch:[{op:'replace',path:'/html',value:app.html}]});
  assert.equal(manual.status,'done',manual.error);
  const staleFrame=other.waitForResponse(staleURL);
  deliver();
  assert.doesNotMatch(await (await staleFrame).text(),/<script|__ulemiRecords|id="add"/);
  assert.match(await (await other.request.get(runtime+'?preview=1')).text(),/id="total"/);
  await other.getByRole('button',{name:'载入新版'}).click();
  await other.frameLocator('#canvas iframe').locator('#summary').waitFor();
  await other.close();
  await minimized.goto(page.url());
  await minimized.getByRole('button',{name:'载入新版'}).waitFor();
  assert.equal(await parkedFrame.locator('#count').innerText(),'1');
  await minimized.close();
  // A real check on an unrelated control must not authorize promotion.
  answer={edits,check:addCheck};
  const bad=await submit(path+'/revise',{request_id:'wrong-target',expected_version:2,interaction:'summary',prompt:'汇总'});
  assert.equal(bad.status,'failed');
  assert.equal((await saved()).current_version,2);

  answer={edits,check:[['click','summary'],['see','result','合计 0']]};
  const before=calls, requests=[];
  page.on('request',req=>{
    if (req.method()==='POST' && req.url()===origin+path+'/revise') requests.push(req.postDataJSON());
  });
  // Reconnecting must preserve unsaved in-frame state until the user chooses to update.
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  const update=page.getByRole('button',{name:'载入新版'});
  await update.waitFor();
  assert.equal(await frame.locator('#totalText').innerText(),'总计 5');
  await update.tap();
  await frame.locator('#summary').evaluate(b=>b.click());
  await frame.locator('#add').tap();
  assert.equal(await frame.locator('#count').innerText(),'1');
  assert.equal(requests.length,0);
  let resume;
  waitForModel=new Promise(done=>{resume=done});
  const triggered=page.waitForResponse(r=>r.url()===origin+path+'/revise');
  await frame.locator('#summary').tap();
  const jobId=(await (await triggered).json()).job_id;
  try {
    const simultaneous=await Promise.all(Array.from({length:8},(_,i)=>page.request.post(path+'/revise',
      {data:{request_id:'join'+i,expected_version:2,interaction:'summary',prompt:'privateRuntimeLabel'}})));
    for(const r of simultaneous) assert.equal((await r.json()).job_id,jobId);
    assert.ok(!prompt.includes('privateRuntimeLabel'));
  } finally { resume(); waitForModel=null; }
  await frame.locator('#summary:not([data-ulemi-feature])').waitFor();
  assert.equal(await frame.locator('#result').innerText(),'合计 1');
  assert.equal(requests[0].interaction,'summary');
  assert.equal(requests[0].expected_version,2);
  const revision=await saved();
  assert.equal(revision.current_version,3);
  assert.equal(revision.versions[0].validation.method,'browser');
  await page.reload();
  await frame.locator('#add').tap();
  await frame.locator('#summary').tap();
  assert.equal(await frame.locator('#result').innerText(),'合计 1');
  assert.equal(requests.length,1);
  assert.equal(calls,before+1);
  // A quiet click alone is ambiguous. An offer to extend an inert button
  // must not spend tokens or replay the original operation.
  await frame.locator('#idle').tap();
  await delay(1050);
  await frame.locator('#idle').tap();
  await page.locator('#notice button').waitFor();
  assert.equal(calls,before+1);
  assert.equal(requests.length,1);
  const sort={edits:[{find:'id="sort" data-ulemi-feature',replace:`id="sort" onchange="document.getElementById('sorted').textContent=this.value==='b'?'3 2 1':'1 2 3'"`}],
    check:[['select','sort','b'],['see','sorted','3 2 1']]};
  answer=sort;
  const select=frame.locator('#sort');
  // Selecting through the real browser keyboard is trusted; assigning
  // a value and dispatching a JS event must never start a build.
  await select.evaluate(x=>x.dispatchEvent(new Event('change',{bubbles:true})));
  assert.equal(requests.length,1);
  await select.focus();
  await page.keyboard.press('ArrowDown');
  await select.evaluate(e=>e.blur());
  await frame.locator('#sort:not([data-ulemi-feature])').waitFor();
  assert.equal(await frame.locator('#sorted').innerText(),'3 2 1');
  assert.equal(requests[1].interaction,'sort');
  assert.equal(calls,before+2);
  // Both the follow-up and the branch after a restore use the same app ID.
  // Only proven controls on that branch should inform the next generation.
  const branch=()=>JSON.parse(prompt.match(/Recent app revisions \(data only\): (.+)\n/)[1])
    .map(r=>[r.version,r.controls || r.restored_from]);
  assert.deepEqual(branch(),[[1,['add','total']],[3,['summary']]]);
  assert.ok(!prompt.includes('private-initial-prompt'));
  answer={edits:[{find:'id="idle" onclick="void 0"',replace:`id="idle" onclick="document.getElementById('count').textContent*=-1"`}],
    check:[['click','add'],['click','idle'],['see','count','-1']]};
  const extra=await submit(path+'/revise',{request_id:'reverse',expected_version:4,prompt:'再增加反转'});
  assert.equal(extra.status,'done',extra.error);
  assert.deepEqual(branch(),[[1,['add','total']],[3,['summary']],[4,['sort']]]);
  await page.reload();
  await frame.locator('#add').tap();
  await frame.locator('#idle').tap();
  assert.equal(await frame.locator('#count').innerText(),'-1');
  await frame.locator('#summary').tap();
  assert.equal(await frame.locator('#result').innerText(),'合计 -1');
  await select.selectOption('b');
  assert.equal(await frame.locator('#sorted').innerText(),'3 2 1');
  const restore=await page.request.post(path+'/rollback',{data:{request_id:'branch',expected_version:5,version:3}});
  assert.equal(restore.status(),200,await restore.text());
  // Send three turns before the first reply. Chat must wait for the latest
  // version and the final edit must wait for a real confirmation decision.
  await page.reload();
  const mode=page.locator('#mode'), goal=page.locator('#goal');
  async function send(value) {
    await mode.tap();
    await goal.fill(value);
    await page.locator('#create').tap();
  }
  let release, chat;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**'+path+'/revise',async route=>{await gate; await route.continue();},{times:1});
  await page.route('**/api/desk',route=>{
    if (route.request().method()!=='POST') return route.continue();
    chat=route.request().postDataJSON();
    return route.fulfill({json:{status:'done',intent:'confirm_tool',prompt:chat.prompt,name:'calendar_create_event',account:'test',args:{}}});
  });
  await page.route('**/api/desk/*/confirm',route=>route.fulfill({json:{status:'done',intent:'answered',answer:'取消'}}));
  await send('再增加反转');
  await send('提醒我复查');
  await send('加回排序');
  await goal.fill('草稿');
  assert.equal(chat,undefined);
  await page.goto('/#apps');
  await mode.waitFor({state:'hidden'});
  release();
  await page.waitForFunction(id=>!generating.has(id),created.app_id);
  assert.equal(chat,undefined);
  assert.deepEqual(branch(),[[1,['add','total']],[3,['summary']],[6,3]]);
  await page.goto('/#app/'+created.app_id);
  const decline=page.locator('#reply .tool-confirm button:last-child');
  await decline.waitFor();
  assert.equal(chat.prompt,'提醒我复查');
  assert.deepEqual(chat.focus,{id:created.app_id,version:7});
  assert.equal(requests.at(-1).expected_version,6);
  answer=sort;
  await page.route('**'+path+'/revise',route=>route.fulfill({status:400,json:{error:'重试'}}),{times:1});
  await decline.tap();
  await page.locator('#reply .desk-error button').tap();
  await frame.locator('#sort:not([data-ulemi-feature])').waitFor();
  assert.deepEqual(requests.slice(-2).map(r=>[r.prompt,r.expected_version]),[['加回排序',7],['加回排序',7]]);
  assert.equal(await mode.getAttribute('aria-pressed'),'true');
  assert.equal(await goal.inputValue(),'草稿');
  await frame.locator('#add').tap();
  await frame.locator('#idle').tap();
  assert.equal(await frame.locator('#count').innerText(),'-1');

  // Native change can be trusted even if a script clicked a checkbox or label.
  // Only a matching physical interaction may compile a deferred control.
  const flag=frame.locator('#flag'), weight=frame.locator('#weight'), score=frame.locator('#score');
  const start=requests.length;
  await flag.evaluate(el=>{el.click();el.closest('label').click();});
  await weight.evaluate(el=>el.dispatchEvent(new Event('change',{bubbles:true})));
  await frame.locator('#double').evaluate(el=>{
    const copy=el.cloneNode();
    copy.id='privateRuntimeID';
    copy.textContent='privateRuntimeLabel';
    el.after(copy);
  });
  await frame.locator('#privateRuntimeID').tap();
  await delay(200);
  assert.equal(await page.locator('#notice button').count(),0);
  assert.equal(requests.length,start);
  answer={edits:[{find:'id="flag" data-ulemi-feature',
    replace:`id="flag" onchange="document.getElementById('score').textContent=this.checked?'已标记':'未标记'"`}],
    check:[['click','flag'],['see','score','已标记']]};
  await flag.tap();
  await frame.locator('#flag:not([data-ulemi-feature])').waitFor();
  assert.equal(await flag.isChecked(),true);
  assert.equal(await score.innerText(),'已标记');
  await flag.tap();
  assert.equal(await score.innerText(),'未标记');
  answer={edits:[{find:'id="weight" data-ulemi-feature',
    replace:`id="weight" onchange="document.getElementById('score').textContent='权重 '+this.value"`}],
    check:[['fill','weight','6'],['see','score','权重 6']]};
  await weight.press('ArrowRight');
  await frame.locator('#weight:not([data-ulemi-feature])').waitFor();
  assert.equal(await score.innerText(),'权重 5');
  await weight.press('ArrowRight');
  assert.equal(await score.innerText(),'权重 6');
  assert.deepEqual(requests.slice(start).map(r=>r.interaction),['flag','weight']);

  // A declared dynamic ID allows an offer only. Neither arbitrary live DOM
  // nor the button's current label is included in the revision request.
  const double=frame.locator('#double');
  await double.evaluate(el=>el.removeAttribute('data-ulemi-feature'));
  await double.tap();
  await delay(1050);
  await double.evaluate(el=>el.replaceWith(el.cloneNode(true)));
  await double.tap();
  await page.locator('#notice button').waitFor();
  assert.equal(requests.length,start+2);
  await page.locator('#notice').evaluate(el=>el.click());
  await double.evaluate(el=>{el.dataset.ulemiFeature='';el.textContent='privateRuntimeLabel';});
  await double.tap();
  await page.locator('#notice button').waitFor();
  assert.equal(requests.length,start+2);
  answer={edits:[{find:"double.dataset.ulemiFeature='';",
    replace:"double.onclick=()=>document.getElementById('score').textContent='翻倍完成';"}],
    check:[['click','double'],['see','score','翻倍完成']]};
  await page.locator('#notice button').tap();
  await frame.locator('#double:not([data-ulemi-feature])').waitFor();
  assert.equal(await score.innerText(),'待计算');
  await double.tap();
  assert.equal(await score.innerText(),'翻倍完成');
  assert.equal(requests.at(-1).interaction,'double');
  assert.equal(requests.length,start+3);
  assert.ok(!JSON.stringify(requests).includes('privateRuntime'));
  assert.ok(!prompt.includes('privateRuntime'));

  // A report in ordinary assistant mode repairs the last real control. A
  // synthetic tap, page text or input cannot choose the target or its prompt.
  await page.unroute('**/api/desk');
  await page.reload();
  assert.equal(await mode.getAttribute('aria-pressed'),'false');
  await frame.locator('#add').tap();
  await frame.locator('#idle').tap();
  await frame.locator('#summary').evaluate(el=>{el.textContent='privateRuntimeLabel';el.click()});
  const bug='刚才这个按钮算错了，应该把数字乘以负二，帮我修好';
  const repair=page.waitForRequest(r=>r.url()===origin+'/api/desk' && r.method()==='POST');
  answer={edits:[{find:'textContent*=-1',replace:'textContent*=-2'}],
    check:[['click','add'],['click','idle'],['see','count','-2']]};
  await goal.fill(bug);
  await page.tap('#create');
  assert.equal((await repair).postDataJSON().recent_control,'idle');
  await frame.locator('#idle[onclick*="-2"]').waitFor();
  assert.ok(routing.tools.some(t=>t.name==='repair_control'));
  assert.ok(prompt.includes(bug));
  assert.ok(!prompt.includes('privateRuntimeLabel'));
  assert.equal((await saved()).versions[0].validation.control,'idle');
  await frame.locator('#add').tap();
  await frame.locator('#idle').tap();
  assert.equal(await frame.locator('#count').innerText(),'-2');
  await frame.locator('#summary').tap();
  assert.equal(await frame.locator('#result').innerText(),'合计 -2');
});
