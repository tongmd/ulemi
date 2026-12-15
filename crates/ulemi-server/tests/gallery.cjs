// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/gallery.cjs
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {randomUUID} = require('node:crypto');
const {mkdtemp,rm} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join,resolve} = require('node:path');
const {test} = require('node:test');
const {setTimeout:delay} = require('node:timers/promises');
const {chromium} = require('playwright');

async function workspace(t) {
  const mock=createServer(async(req,res)=>{
    if (req.url!=='/v1/chat/completions') return res.end('{}');
    let raw='';
    for await (const chunk of req) raw+=chunk;
    const title=JSON.parse(raw).messages.at(-1).content.split('User request: ').at(-1);
    const spec={mode:'a2ui',title,root:{id:'check',type:'Checklist',props:{items:['确认行程','整理资料']}}};
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(spec)}}]}));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  const local='http://127.0.0.1:'+mock.address().port;
  const dir=await mkdtemp(join(tmpdir(),'ulemi-gallery-'));
  const bin=process.env.ULEMI_BIN || resolve(__dirname,'../../../target/debug/ulemi');
  const server=spawn(bin,['serve','--port','0','--db',join(dir,'test.redb')],{
    stdio:['ignore','ignore','pipe'],env:{HOME:dir,PATH:process.env.PATH,
      CANON_URL:local,OPENAI_BASE_URL:local+'/v1',OPENAI_API_KEY:'fixture',ULEMI_MODEL:'fixture-model'}
  });
  t.after(async()=>{
    mock.closeAllConnections();mock.close();
    if (server.pid && server.exitCode===null && server.signalCode===null) {
      const closed=once(server,'close');server.kill();await closed;
    }
    await rm(dir,{recursive:true,force:true});
  });
  return new Promise((ok,fail)=>{
    let log='';
    server.once('error',fail);
    server.once('exit',()=>fail(Error(log)));
    server.stderr.on('data',chunk=>{
      log+=chunk;
      const match=log.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if (match) ok(match[1]);
    });
  });
}

test('hundreds of apps, atomic gallery commands and desktop/phone controls',{timeout:90000},async t=>{
  const origin=await workspace(t);
  const get=async path=>{
    const res=await fetch(origin+'/api/'+path);
    assert.equal(res.status,200,path);
    return res.json();
  };
  const post=(path,body)=>fetch(origin+'/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const list=async(archived=false)=>(await get('apps?archived='+archived)).apps;
  const item=({id,version,pinned,archived})=>({id,version,pinned,archived});
  const edit=async(action,rows,extra={})=>(await post('gallery',{request_id:randomUUID(),action,items:rows.map(item),...extra})).status;
  const names=['年度财务计划','创作手记','阅读清单','旅行计划','会议记录','实验日历','家庭相册','语言练习'];
  let index=0;
  await Promise.all(Array.from({length:12},async()=>{
    while (index<312) {
      const i=++index;
      const res=await post('apps',{request_id:randomUUID(),prompt:names[i%names.length]+' '+i});
      assert.equal(res.status,202);
      const {job_id}=await res.json();
      for (;;) {
        const row=await get('jobs/'+job_id);
        if (row.status==='done') break;
        assert.notEqual(row.status,'failed',row.error);
        await delay(10);
      }
    }
  }));
  const all=await list();
  assert.equal(all.length,312);
  assert.equal(new Set(all.map(a=>a.title)).size,312);
  const [first,second]=all;
  assert.equal(await edit('delete',[first]),422);
  assert.equal(await edit('delete',[first,second],{confirmed:true}),422);
  assert.equal(await edit('archive',[first,first]),422);
  const request_id=randomUUID();
  const replay=await Promise.all(Array.from({length:12},()=>edit('pin',[first],{request_id})));
  assert.ok(replay.every(code=>code===204));
  assert.equal(await edit('archive',[second],{request_id}),409);
  assert.equal(await edit('archive',[second,first]),409);
  assert.equal((await list(true)).length,0);
  const pinned=await list();
  assert.equal(pinned[0].id,first.id);
  assert.equal(pinned[0].pinned,true);
  assert.equal(await edit('archive',pinned),204);
  assert.equal((await list()).length,0);
  assert.ok((await get('apps')).has_apps);
  assert.equal(await edit('restore',await list(true)),204);
  assert.equal(await edit('unpin',[pinned[0]]),204);
  const competing=await Promise.all(['书房','书架'].map(title=>edit('rename',[second],{title})));
  assert.deepEqual(competing.sort(),[204,409]);
  assert.equal((await get('apps/'+second.id)).version,2);
  assert.equal((await get('apps/'+second.id+'/versions')).versions.length,2);
  // A title-only change must not turn an approved, unchanged schedule stale.
  const extra=await (await post('apps',{demo:'packing',request_id:randomUUID()})).json();
  for (;;) {
    const row=await get('jobs/'+extra.job_id);
    if (row.status==='done') break;
    assert.notEqual(row.status,'failed',row.error);
    await delay(20);
  }
  const path='apps/'+extra.app_id+'/schedules';
  const schedule=await post(path,{request_id:randomUUID(),action:'remaining',confirmed:true,
    first_at:Date.now()+3600000,interval_ms:86400000,expected_version:1});
  assert.ok(schedule.ok);
  const packing=(await list()).find(a=>a.id===extra.app_id);
  assert.equal(await edit('rename',[packing],{title:'收纳'}),204);
  const [plan]=await get(path);
  assert.equal(plan.expected_version,2);
  assert.ok(plan.enabled && !plan.stale);
  const turn={action:'remaining',request_id:randomUUID(),expected_version:2};
  const app='apps/'+extra.app_id, job='jobs/'+extra.job_id, run=app+'/runs/'+turn.request_id;
  assert.equal((await post(app+'/runs',turn)).status,202);
  for (let i=0;i<100 && (await get(run)).status==='running';i++) await delay(20);
  assert.notEqual((await get(run)).status,'running');
  assert.equal((await get(job)).status,'done');
  const deletion={request_id:randomUUID(),confirmed:true};
  const changed={...packing,version:2};
  assert.equal(await edit('delete',[packing],deletion),409);
  const deletes=await Promise.all(Array.from({length:12},()=>edit('delete',[changed],deletion)));
  assert.ok(deletes.every(code=>code===204));
  assert.equal(await edit('delete',[changed],deletion),204);
  for (const url of [app,run,job,job+'/events',path,...['records','notes','versions','versions/2','activity'].map(p=>app+'/'+p)]) {
    assert.equal((await fetch(origin+'/api/'+url)).status,404,url);
  }
  assert.equal((await post(run+'/stop',{})).status,404);
  assert.equal((await post(app+'/runs',turn)).status,404);
  assert.ok(!(await get('runs')).snapshot.some(r=>r.app_id===extra.app_id));
  // A failed initial build was never deleted. Both status APIs must still explain the error.
  const failed=await (await post('apps',{demo:'missing-demo',request_id:randomUUID()})).json();
  const failJob='jobs/'+failed.job_id;
  let failure;
  for (let i=0;i<100;i++) {
    failure=await get(failJob);
    if (failure.status==='failed') break;
    await delay(20);
  }
  assert.equal(failure.status,'failed');
  assert.ok(failure.error);
  const stream=await fetch(origin+'/api/'+failJob+'/events');
  assert.equal(stream.status,200);
  assert.match(await stream.text(),/"status":"failed"/);
  // The direct DELETE endpoint shares the writer with confirmed gallery edits.
  const direct=await (await post('apps',{demo:'packing',request_id:randomUUID()})).json();
  const status='jobs/'+direct.job_id;
  for (let i=0;i<100 && (await get(status)).status!=='done';i++) await delay(20);
  assert.equal((await get(status)).status,'done');
  const target=origin+'/api/apps/'+direct.app_id;
  const write=i=>fetch(target+'/records/html.'+i,{method:'PUT',headers:{'content-type':'application/json'},body:'true'});
  assert.equal((await write(0)).status,204);
  const writes=await Promise.all(Array.from({length:65},(_,i)=>i===32?fetch(target,{method:'DELETE'}):write(i)));
  assert.equal(writes[32].status,204);
  assert.ok(writes.every(r=>[204,404].includes(r.status)));
  assert.equal((await write(65)).status,404);
  assert.equal((await fetch(origin+'/api/'+status)).status,404);
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  for (const width of [360,1240]) {
    const context=await browser.newContext({locale:'zh-CN',viewport:{width,height:790},hasTouch:width<600});
    const errors=[];
    context.on('weberror',e=>errors.push(e.error().message));
    const page=await context.newPage();
    page.setDefaultTimeout(6500);
    const tiles=page.locator('#cards .tile[data-id]');
    const count=n=>page.waitForFunction(n=>Number(document.querySelector('#count').textContent)===n,n);
    const compact=async()=>{
      const overflow=await page.evaluate(()=>['html','#workspace','#drawer-body'].some(selector=>{
        const el=document.querySelector(selector);return el.scrollWidth>el.clientWidth+1;
      }));
      assert.equal(overflow,false);
    };
    const openMenu=async()=>page.locator('#cards .app-more').first().click();
    const act=label=>page.locator('.gallery-actions').getByRole('button',{name:label,exact:true}).click();
    await page.goto(origin);
    await page.click(width<1024?'#quick-apps':'#nav-apps');
    await count(312);await compact();
    assert.equal(await tiles.count(),48);
    await page.click('#gallery-next');
    assert.equal(await page.inputValue('#gallery-page'),'1');
    await page.selectOption('#gallery-page','6');
    assert.equal(await tiles.count(),24);
    await page.selectOption('#gallery-sort','name');
    assert.equal(await page.inputValue('#gallery-page'),'0');
    const visible=await tiles.evaluateAll(nodes=>nodes.map(el=>el.title));
    assert.deepEqual(visible,[...visible].sort(new Intl.Collator('zh',{numeric:true}).compare));
    await page.selectOption('#gallery-sort','recent');
    await page.click('#gallery-create');
    const name='私人清单 '+width, renamed='旅行 Alpha '+width;
    await page.fill('.gallery-new textarea',name);
    await page.click('.gallery-new button.primary');
    await page.getByText(name,{exact:true}).and(page.locator('#stage-title')).waitFor();
    const id=page.url().split('#app/').at(-1);
    await page.locator('#canvas input[type=checkbox]').first().check();
    await page.click('#minimize');
    await count(313);
    await page.fill('#search',name);
    assert.equal(await tiles.count(),1);
    await openMenu();await compact();
    const created=(await list()).find(a=>a.id===id);
    assert.equal(await edit('pin',[created]),204);
    await act('归档');
    await page.locator('#notice').filter({hasText:'列表已刷新'}).waitFor();
    assert.equal((await list(true)).length,0);
    await openMenu();await act('取消置顶');
    await page.locator('.app-cell:not(.pinned)').waitFor();
    await openMenu();await act('置顶');
    await page.locator('.app-cell.pinned').waitFor();
    const other=await context.newPage();
    other.setDefaultTimeout(6500);
    await other.goto(origin+'/#app/'+id);
    await other.locator('#stage-title').filter({hasText:name}).waitFor();
    await openMenu();
    await page.fill('.gallery-name input',renamed);
    await page.click('.gallery-name button');
    await other.locator('#stage-title').filter({hasText:renamed}).waitFor();
    await count(0);
    await page.fill('#search',width+' alpha');
    await page.press('#search','Enter');
    await page.locator('#stage-title').filter({hasText:renamed}).waitFor();
    assert.ok(await page.locator('#canvas input[type=checkbox]').first().isChecked());
    await page.click('#minimize');
    await page.fill('#search','');
    await page.click('#gallery-batch');
    await page.click('#gallery-all');
    assert.equal(await page.locator('#cards .tile[aria-pressed=true]').count(),48);
    await page.click('#gallery-next');
    await tiles.first().click();
    assert.equal(await page.locator('#selected-count').innerText(),'已选 49');
    await compact();
    await page.click('#gallery-apply');
    await count(264);
    await other.waitForURL(origin+'/');
    await page.click('#gallery-archive');
    await count(49);
    await page.fill('#search','alpha');
    await openMenu();
    await act('恢复');
    await count(0);
    await page.fill('#search','');
    await count(48);
    await page.click('#gallery-batch');
    await page.click('#gallery-all');
    await page.click('#gallery-apply');
    await count(0);
    await page.click('#gallery-archive');
    await count(313);
    await page.fill('#search',renamed);
    await openMenu();
    page.once('dialog',dialog=>dialog.dismiss());
    await act('删除');
    assert.equal((await list()).length,313);
    page.once('dialog',dialog=>dialog.accept());
    await act('删除');
    await count(0);
    assert.equal((await fetch(origin+'/api/apps/'+id)).status,404);
    assert.equal((await list()).length,312);
    assert.deepEqual(errors,[]);
    await context.close();
  }
});
