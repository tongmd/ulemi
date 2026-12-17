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

async function start(t, mock) {
  const dir = await mkdtemp(join(tmpdir(), 'ulemi-travel-'));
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

test('travel chat edits only the requested day, including queued turns', {timeout:40000}, async t => {
  const original='第2天 东山\n09:00 登山 | 步行';
  const first='第2天 东山\n09:00 茶馆 | 休息';
  const second=first+'\n14:00 抹茶店 | 甜品';
  const itinerary='京都三日游\n第1天 车站\n10:00 入住 | 休息\n\n'+original+'\n\n第3天 返程\n15:00 车站 | 返程\n预算\n3000 元\n';
  const edits=[];
  let release, finish;
  const held=new Promise(done=>{ release=done; });
  const editing=new Promise(done=>{ finish=done; });
  const model=createServer(async(req,res)=>{
    let raw='';
    for await (const chunk of req) raw+=chunk;
    res.setHeader('Content-Type','application/json');
    if (req.url==='/v1/responses') return res.end(JSON.stringify({
      output:[{type:'message',content:[{type:'output_text',text:'可以在茶馆休息。'}]}]
    }));
    const data=JSON.parse(JSON.parse(raw).messages.at(-1).content);
    edits.push(data);
    if (edits.length===1) await held;
    if (edits.length===5) await editing;
    const content=[first,second,'第1天 车站\n11:00 错误日期 | 休息',first,second][edits.length-1];
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content}}]}));
  });
  model.listen(0,'127.0.0.1');
  await once(model,'listening');
  t.after(()=>{release();finish();model.close();});
  const origin=await start(t,'http://127.0.0.1:'+model.address().port);
  const browser=await chromium.launch().catch(()=>chromium.launch({channel:'chrome'}));
  t.after(()=>browser.close());
  const page=await browser.newPage({baseURL:origin,locale:'zh-CN',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(6000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const job=await (await page.request.post('/api/library/travel-plan/open',{data:{request_id:'trip',locale:'zh'}})).json();
  for (;;) {
    const row=await (await page.request.get('/api/jobs/'+job.job_id)).json();
    if(row.status==='done') break;
    assert.equal(['running','queued'].includes(row.status),true,JSON.stringify(row));
    await delay(50);
  }
  const path='/api/apps/'+job.app_id;
  const stored=async()=> (await (await page.request.get(path+'/records')).json())['node.itinerary'];
  const response=await page.request.patch(path+'/records/node.itinerary',{data:{expected_version:1,missing:true,value:itinerary}});
  assert.equal(response.status(),204,await response.text());
  const send=async text=>{
    await page.locator('#goal').fill(text);
    await page.locator('#create').tap();
  };
  const requests=[];
  page.on('request',request=>{
    if (request.method()==='POST') requests.push(new URL(request.url()).pathname);
  });
  await page.goto('/#app/'+job.app_id);
  const tabs=page.locator('.planner-day-tab');
  await tabs.first().waitFor();
  const seen=page.waitForRequest(origin+path+'/day');
  await send('第二天别走太远');
  await seen;
  await tabs.nth(1).tap();
  await send('这一天加一个抹茶店');
  await tabs.nth(2).tap();
  release();
  await page.locator('#reply .desk-answer').waitFor();
  await page.waitForFunction(()=>!current.outbox.busy);
  assert.deepEqual(edits.map(edit=>edit.day),[original,first]);
  assert.deepEqual(edits.map(edit=>edit.requested_edit),['第二天别走太远','这一天加一个抹茶店']);
  assert.equal(await stored(),itinerary.replace(original,second));
  assert.equal(await tabs.nth(2).getAttribute('aria-selected'),'true');
  assert.deepEqual(requests.filter(url=>[path+'/runs',path+'/revise','/api/desk',path+'/day'].includes(url)),[path+'/day',path+'/day']);

  await send('第2天下午可以改去哪里？');
  await page.locator('#reply .desk-answer').filter({hasText:'可以在茶馆休息'}).waitFor();
  assert.ok(requests.includes('/api/desk'));
  await send('把第2天下午改成散步');
  await page.locator('#reply .desk-error').waitFor();
  assert.equal(edits.length,3);
  assert.equal(await stored(),itinerary.replace(original,second));

  await page.locator('#reply .close').tap();
  await tabs.nth(1).tap();
  await page.locator('.planner-revise-trigger').tap();
  await page.locator('.planner-revise-box input').fill('去掉抹茶店');
  await page.locator('.planner-revise-box button[type=submit]').tap();
  await page.locator('.planner-revise-box').waitFor({state:'hidden'});
  assert.equal(await stored(),itinerary.replace(original,first));

  const pending=page.waitForRequest(origin+path+'/day');
  await send('这天加一个抹茶店，其他天不要改');
  await pending;
  await page.getByText('查看或手动编辑行程原文').tap();
  const manual=itinerary.replace(original,first).replace('3000 元','4000 元');
  const patched=page.waitForResponse(origin+path+'/records/node.itinerary');
  await page.locator('textarea[data-key="node.itinerary"]').fill(manual);
  assert.equal((await patched).status(),204);
  finish();
  await page.locator('#reply .desk-error').filter({hasText:'未覆盖'}).waitFor();
  assert.equal(await stored(),manual);
  await page.locator('#reply .close').tap();

  // In Edit mode the same words belong to the program revision, never to /day.
  await page.route('**/revise',route=>route.fulfill({status:400,json:{error:'fixture'}}));
  await page.locator('#mode').tap();
  await send('第2天改成更大的文字');
  await page.locator('#reply .desk-error').waitFor();
  assert.ok(requests.includes(path+'/revise'));
  assert.equal(edits.length,5);
  assert.equal(await stored(),manual);
});
