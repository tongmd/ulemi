'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createServer}=require('node:http');
const {spawn}=require('node:child_process');
const {mkdtemp,rm}=require('node:fs/promises');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {setTimeout:delay}=require('node:timers/promises');

async function isolated(t,respond) {
  const dir=await mkdtemp(join(tmpdir(),'ulemi-experiment-'));
  const errors=[];
  const model=createServer(async(req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/v1/handshake')return res.end('{}');
    try {
      let body='';
      for await(const chunk of req)body+=chunk;
      const message=await respond(JSON.parse(body));
      assert.equal(req.url,message.output?'/v1/responses':'/v1/chat/completions');
      if(message.output)return res.end(JSON.stringify(message));
      res.end(JSON.stringify({choices:[{message:{role:'assistant',...message}}]}));
    } catch(e) {errors.push(e);res.writeHead(500).end();}
  });
  model.listen(0,'127.0.0.1');await once(model,'listening');
  const origin='http://127.0.0.1:'+model.address().port;
  const bin=process.env.ULEMI_BIN||resolve(__dirname,'../../../target/debug/ulemi');
  const child=spawn(bin,['serve','--port','0','--db',join(dir,'store.redb')],{
    env:{HOME:dir,PATH:process.env.PATH,CANON_URL:origin,OPENAI_BASE_URL:origin+'/v1',OPENAI_API_KEY:'fixture'}});
  t.after(async()=>{
    model.closeAllConnections();model.close();
    if(child.pid && child.exitCode===null && child.signalCode===null) {
      const closed=once(child,'close');child.kill();await closed;
    }
    await rm(dir,{recursive:true,force:true});
    assert.ifError(errors[0]);
  });
  const host=await new Promise((ok,fail)=>{
    let log='';
    child.on('error',fail).on('exit',()=>fail(Error(log)));
    child.stderr.on('data',chunk=>{
      log+=chunk;
      const m=log.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if(m)ok(m[1]);
    });
  });
  async function api(path,data,status=200) {
    const res=await fetch(host+'/api/'+path,data && {method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify(data)});
    assert.equal(res.status,status,path);
    return res.json();
  }
  async function done(path,status='done') {
    for(let i=0;i<250;i++) {
      const row=await api(path);
      assert.ifError(errors[0]);
      if(row.status!=='running'){assert.equal(row.status,status,row.error);return row;}
      await delay(20);
    }
    assert.fail('No result for '+path);
  }
  return {host,api,done};
}

test('experiment isolates held-out examples, runs fresh pairs and replays one job', {timeout:20000}, async t=>{
  const prompt='Original instruction',candidate='New instruction';
  const train=[['Train One','Train answer 1'],['Train Two','Train answer 2']];
  const test=[['Private test A','Target A'],['Private test B','Target B']];
  const calls=[];
  let resume;
  const gate=new Promise(ok=>resume=ok);
  const {api,done}=await isolated(t,async body=>{
    calls.push(body);
    const {messages,tools}=body;
    assert.ok(!tools?.length);
    assert.deepEqual(messages.map(x=>x.role),['system','user']);
    const [instruction,input]=messages.map(x=>x.content);
    const visible=JSON.stringify(body);
    if(input.startsWith('{')) {
      for(const secret of test.flat())assert.ok(!visible.includes(secret));
      const evidence=JSON.parse(input);
      assert.equal(evidence.prompt,prompt);
      assert.deepEqual(evidence.training,train.map(([input,target],i)=>({input,target,observed:i?'Miss':target})));
      await gate;
      return {content:candidate};
    }
    const system=instruction.split('\n')[0];
    assert.ok([prompt,candidate].includes(system));
    for(const [question,answer] of [...train,...test]) {
      assert.ok(!visible.includes(answer));
      if(question!==input)assert.ok(!visible.includes(question));
    }
    const index=test.findIndex(([q])=>q===input);
    if(index>=0)return {content:system===prompt?'Before only':test[index][1]};
    assert.equal(system,prompt);
    return {content:input===train[0][0]?train[0][1]:'Miss'};
  });
  const job={request_id:'pair',prompt,strategy:'reflect',train,test};
  for(const duplicate of [{test:[[' train ONE ','x']]},{train:[train[0],train[0]]},{test:[test[0],test[0]]}])
    await api('experiments',{...job,...duplicate},422);
  assert.equal(calls.length,0);
  const [start,race]=await Promise.all([api('experiments',job),api('experiments',job)]);
  assert.deepEqual(start,race);
  assert.equal(start.status,'running');
  assert.equal(start.digest,undefined);
  await api('experiments',{...job,prompt:'Different prompt'},409);
  const retries=await Promise.all(Array.from({length:8},()=>api('experiments',job)));
  for(const retry of retries)assert.deepEqual(retry,start);
  resume();
  const result=await done('experiments/pair');
  assert.equal(result.training_score,1);
  assert.equal(result.digest,undefined);
  assert.equal(result.candidate,candidate);
  assert.deepEqual(result.results,test.map(([input,expected])=>({input,expected,
    before:{match:false,answer:'Before only'},after:{match:true,answer:expected}})));
  assert.deepEqual(await api('experiments',job),result);
  await api('experiments',{...job,test:[['Different input','Different label']]},409);
  assert.equal(calls.length,7);
  const suffix=calls[0].messages[0].content.slice(prompt.length);
  for(const [input] of test) {
    const pair=calls.filter(c=>c.messages[1].content===input);
    assert.deepEqual(pair.map(c=>c.messages),[prompt,candidate].map(content=>[
      {role:'system',content:content+suffix},{role:'user',content:input}]));
  }
  for(const strategy of ['ace','ape','awm','retrieve','opro','guard','feedback','budget','trace','explore']) {
    await api('experiments',{...job,request_id:strategy,strategy});
    assert.deepEqual((await done('experiments/'+strategy)).results,result.results,strategy);
  }
});

test('failed experiments replay without another billable call',{timeout:15000},async t=>{
  let calls=0;
  const {api,done}=await isolated(t,()=>{calls++;return {content:''};});
  const job={request_id:'fault',strategy:'reflect',prompt:'Short',train:[['a','A']],test:[['b','B']]};
  await api('experiments',job);
  const failure=await done('experiments/fault','failed');
  assert.ok(failure.error);
  assert.equal(failure.digest,undefined);
  assert.deepEqual(await api('experiments',job),failure);
  assert.equal(calls,1);
});

test('show_widget produces an interactive checklist in desktop history without creating an app',{timeout:25000},async t=>{
  const {chromium}=require('playwright');
  const widget={kind:'checklist',title:'Trip items',labels:['Tickets','Map']};
  let calls=0;
  const {host,api,done}=await isolated(t,({tools})=>{
    calls++;
    assert.ok(tools.some(v=>v.name==='show_widget'));
    return {output:[{call_id:'card',type:'function_call',name:'show_widget',
      arguments:JSON.stringify({...widget,answer:'Pack these.'})}]};
  });
  await api('desk',{request_id:'trip',prompt:'Show a packing checklist'},202);
  const reply=await done('desk/trip');
  assert.equal(reply.intent,'answered');
  assert.equal(reply.answer,'Pack these.');
  assert.deepEqual(reply.widget.labels,widget.labels);
  assert.deepEqual((await api('desk'))[0].widget,reply.widget);
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:350,height:730}});
  page.setDefaultTimeout(5000);
  await page.goto(host);
  if (!await page.isVisible('#menu-panel')) await page.click('#menu');
    if (!await page.isVisible('.menu-row')) await page.click('.menu-more-summary');await page.click('#history');
  const card=page.locator('#drawer .inline-result');
  await card.getByLabel('Tickets').check();
  await card.locator('button').click();
  assert.equal(await page.inputValue('#goal'),'Trip items\nTickets  ✓\nMap  —');
  assert.equal((await api('apps')).apps.length,0);
  assert.equal(calls,1);
});
