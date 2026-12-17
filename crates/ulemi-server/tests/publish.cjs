// A real generated app, timer and sandbox. Only the loopback model and gh are fixtures.
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp, readFile, rm, symlink, writeFile} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {test} = require('node:test');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');

test('preview stays local and only an approved daily post is delivered once', {timeout:60000}, async t => {
  const dir = await mkdtemp(join(tmpdir(),'ulemi-publish-'));
  const db = join(dir,'test.redb');
  // Do not let the test resolve any real gh binary or inherit user credentials.
  await symlink(process.execPath,join(dir,'node'));
  // Keep the browser and server away from a midnight boundary during the test.
  const offset = Math.abs(new Date().getUTCHours()-12)>6 ? 8 : 0;
  const publication = {author:'Writer',url:'https://example.org',time_zone:offset?'Asia/Shanghai':'UTC'};
  const repository = 'private-team/private-journal';
  await writeFile(db+'.publisher.json',JSON.stringify({...publication,repository,style:'诗'}));
  const log = join(dir,'gh.log');
  await writeFile(log,'');
  await writeFile(join(dir,'gh'),`#!/usr/bin/env node
const fs=require('node:fs');
const args=process.argv.slice(2), body=fs.readFileSync(0,'utf8');
fs.appendFileSync(__dirname+'/gh.log',JSON.stringify({args,body})+'\\n');
console.log(JSON.stringify({content:{path:args[3].split('/contents/')[1]},commit:{sha:'1234'}}));
`,{mode:0o700});
  const draft = '小窗\n\n我想把风留给下一页。';
  const spec = {mode:'html',title:'手记',check:[['click','preview'],['see','entry','Preview']],
    actions:[{id:'journal',label:'预览日记',steps:[{op:'daily_post',at:'22:17'}]}],
    html:`<button id="preview" onclick="window.ulemi.run('journal').then(s=>document.getElementById('entry').textContent=s)">预览</button>
      <pre id="entry"></pre>
      <button id="enable" onclick="window.ulemi.schedule('journal').then(s=>document.getElementById('result').textContent=s).catch(()=>document.getElementById('result').textContent='取消')">每日发布</button>
      <p id="result"></p>`};
  const drafts = [], generated = [];
  const model = createServer(async (req,res)=>{
    let raw='';
    for await (const chunk of req) raw+=chunk;
    res.setHeader('Content-Type','application/json');
    if (req.url==='/v1/responses') return res.end(JSON.stringify({output:[
      {type:'function_call',call_id:'create',name:'create_app',arguments:'{}'}]}));
    if (req.url!=='/v1/chat/completions') return res.writeHead(404).end();
    const app = !!JSON.parse(raw).response_format;
    (app ? generated : drafts).push(raw);
    if (app && generated.length===1) return res.writeHead(503).end();
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:app?JSON.stringify(spec):draft}}]}));
  });
  model.listen(0,'127.0.0.1');
  await once(model,'listening');
  t.after(()=>model.close());
  const binary = process.env.ULEMI_BIN || resolve(__dirname,'../../../target/debug/ulemi');
  const server = spawn(binary,['serve','--port','0','--db',db],{stdio:['ignore','ignore','pipe'],
    env:{PATH:dir,HOME:dir,NODE_PATH:process.env.NODE_PATH,
      PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH,ULEMI_BROWSER_CHECKS:'required',
      OPENAI_API_KEY:'local-test',OPENAI_BASE_URL:'http://127.0.0.1:'+model.address().port+'/v1'}});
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
      const match=output.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) accept(match[1]);
    });
  });
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  const page=await browser.newPage({baseURL:origin,locale:'zh-CN',viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(15000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin ? r.continue() : r.abort());
  await page.goto('/');
  assert.equal((await page.request.get('/test.redb.publisher.json')).status(),404);
  await page.fill('#goal','创建每天发布的日记应用，支持预览。私有备注不应传递给撰稿人。');
  await page.tap('#create');
  const failure=page.locator('.desk-error');
  await failure.getByText('重新生成').waitFor();
  assert.ok(!(await failure.textContent()).includes('查看进度'));
  await failure.getByText('重新生成').tap();
  const frame=page.frameLocator('#canvas iframe');
  await frame.locator('#preview').waitFor();
  const app='/api/apps/'+new URL(page.url()).hash.split('/')[1], path=app+'/schedules';
  const get=async url=>(await page.request.get(url)).json();
  assert.equal(generated.length,2);
  assert.deepEqual((await get(app)).publisher,publication);
  assert.ok(generated[0].includes('daily_post') && !generated[0].includes(repository));
  const status=()=>frame.locator('#preview').evaluate(el=>el.ownerDocument.defaultView.ulemi.scheduleStatus('journal'));
  assert.equal(await status(),null);
  assert.equal(drafts.length,0);
  assert.deepEqual(await get(path),[]);
  const invalidPreview=async (request_id,preview)=>{
    const response=await page.request.post(path,{data:{
      request_id,action:'journal',expected_version:1,confirmed:true,interval_ms:86400000,
      first_at:Date.now(),time_zone:publication.time_zone,publication,preview
    }});
    assert.equal(response.status(),422,await response.text());
    assert.deepEqual(await get(path),[]);
    assert.equal(await readFile(log,'utf8'),'');
  };
  // Even a verbatim guess cannot stand in for a saved preview.
  await invalidPreview('unsaved',draft);
  for(const [suffix,data] of [
    ['/runs',{request_id:'manual',context:{schedule:'fake',slot:Date.now()}}],
    ['/ai',{request_id:'sched-forged'}],
    ['/schedules',{request_id:'fake',confirmed:true,first_at:Date.now(),interval_ms:86400000,
      time_zone:publication.time_zone,publication:{...publication,author:'Other'}}]
  ]){
    const r=await page.request.post(app+suffix,{data:{action:'journal',expected_version:1,...data}});
    assert.equal(r.status(),422,await r.text());
  }
  await frame.locator('#preview').tap();
  assert.equal(await page.locator('#drawer h3').innerText(),'预览今日日记');
  await page.locator('#drawer').getByRole('button',{name:'仅这次'}).tap();
  await frame.locator('#entry').filter({hasText:'小窗'}).waitFor();
  assert.equal(await frame.locator('#entry').textContent(),draft);
  assert.ok(!drafts[0].includes('私有备注') && !drafts[0].includes(repository));
  await invalidPreview('missing');
  await invalidPreview('different',draft+'。');
  await frame.locator('#enable').evaluate(b=>b.click());
  await frame.locator('#result').filter({hasText:'取消'}).waitFor();
  await frame.locator('#enable').tap();
  const approve=page.locator('#drawer button.primary');
  await approve.waitFor();
  assert.ok((await page.locator('#drawer').textContent()).includes(draft));
  await approve.evaluate(b=>b.click());
  assert.ok(await approve.isVisible());
  assert.deepEqual(await get(path),[]);
  assert.equal(await readFile(log,'utf8'),'');
  const response=page.waitForResponse(r=>r.url()===origin+path && r.request().method()==='POST');
  await approve.tap();
  const confirmed=await response;
  assert.ok(confirmed.ok(),await confirmed.text());
  const data=confirmed.request().postDataJSON();
  assert.equal(data.preview,draft);
  const day=new Date(data.first_at+offset*3600000).toISOString().slice(0,10);
  const expected=Date.parse(day+'T22:17:00Z')-offset*3600000+86400000;
  for(let i=0;i<100;i++){
    const [row]=await get(path);
    if (row.last_status==='done' || row.last_status==='failed') break;
    await delay(100);
  }
  const [row]=await get(path);
  assert.equal(row.last_status,'done',JSON.stringify(row));
  assert.ok(!Object.hasOwn(row,'preview'));
  assert.equal(row.next_at,expected);
  assert.equal(row.last_at,data.first_at);
  await frame.locator('#result').filter({hasText:'已完成'}).waitFor();
  await page.reload();
  await frame.locator('#preview').waitFor();
  assert.match(await status(),/已开启每日发布.*已完成/);
  assert.ok(await page.locator('#reply').isHidden());
  // Neither a reload nor a fresh browser context may regenerate a published entry.
  const other=await browser.newPage({locale:'zh-CN',viewport:{width:360,height:740},hasTouch:true,isMobile:true});
  await other.route('**/*',r=>new URL(r.request().url()).origin===origin ? r.continue() : r.abort());
  await other.goto(page.url());
  for(const device of [page,other]){
    const journal=device.frameLocator('#canvas iframe');
    await journal.locator('#preview').tap();
    await device.locator('#drawer').getByRole('button',{name:'仅这次'}).tap();
    await journal.locator('#entry').filter({hasText:'小窗'}).waitFor();
    assert.equal(await journal.locator('#entry').textContent(),draft);
  }
  await other.close();
  assert.equal(drafts.length,1);
  // Lost replies replay the same request. Other tabs use independent IDs.
  await Promise.all(Array.from({length:8},async(_,i)=>{
    const again=await page.request.post(path,{data:i%2 ? data : {...data,request_id:'tab-'+i, first_at:Date.now()}});
    assert.ok(again.ok(),await again.text());
    assert.equal((await again.json()).id,row.id);
  }));
  await frame.locator('#enable').tap();
  await frame.locator('#result').filter({hasText:'已完成'}).waitFor();
  assert.equal((await get(path)).length,1);

  async function edit(expected_version,patch){
    const result=await page.request.post(app+'/revise',{data:{request_id:'edit-'+expected_version,expected_version,patch}});
    assert.equal(result.status(),202,await result.text());
    const {job_id}=await result.json();
    for(;;){
      const job=await get('/api/jobs/'+job_id);
      if (!['queued','running'].includes(job.status)) return assert.equal(job.status,'done',job.error);
      await delay(100);
    }
  }
  async function restore(expected_version){
    const result=await page.request.post(app+'/rollback',{data:{request_id:'restore-'+expected_version,expected_version,version:1}});
    assert.equal(result.status(),200,await result.text());
  }
  // A display change must retain this same timer and its original delivery.
  await edit(1,[{op:'replace',path:'/html',value:spec.html.replace('每日发布','每日刊登')},
    {op:'replace',path:'/actions/0/label',value:'查看手记'}]);
  const duplicate=await page.request.post(path,{data:{...data,request_id:'another-tab',expected_version:2,first_at:Date.now()}});
  assert.ok(duplicate.ok(),await duplicate.text());
  assert.deepEqual(await get(path),[{...row,expected_version:2,prompt:'查看手记'}]);
  const toggle=enabled=>page.request.put(path+'/'+row.id,{data:{enabled}});
  assert.equal((await toggle(false)).status(),200);
  await restore(2);
  assert.deepEqual(await get(path),[{...row,expected_version:3,enabled:false,next_at:null}]);
  assert.equal((await toggle(true)).status(),200);
  // Changed time invalidates consent. Restoring the old clock cannot revive it.
  await edit(3,[{op:'replace',path:'/actions/0/steps/0/at',value:'19:00'}]);
  assert.equal((await get(path))[0].stale,true);
  await restore(4);
  assert.deepEqual(await get(path),[{...row,expected_version:3,stale:true,enabled:false,next_at:null}]);
  assert.equal((await toggle(true)).status(),409);
  assert.equal(drafts.length,1);
  const {args,body}=JSON.parse(await readFile(log,'utf8'));
  assert.deepEqual(args,['api','--hostname','github.com','repos/'+repository+'/contents/Writer/'+day+'.md','--method','PUT','--input','-']);
  const sent=JSON.parse(body);
  assert.equal(sent.branch,'main');
  assert.ok(!Object.hasOwn(sent,'sha'));
  assert.equal(Buffer.from(sent.content,'base64').toString(),
    '---\nlayout: post\ntitle: "小窗"\nauthor: "Writer"\ndate: '+day+'\n---\n\n我想把风留给下一页。\n');
});
