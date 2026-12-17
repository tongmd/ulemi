// ULEMI_BIN=/path/to/ulemi node --test crates/ulemi-server/tests/mcp.cjs
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp,rm} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join,resolve} = require('node:path');
const {test} = require('node:test');
const {setTimeout:delay} = require('node:timers/promises');

test('MCP discovery, approval and revocation across both HTTP protocol generations', {timeout:40000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ulemi-mcp-'));
  const secret='fixture-only-secret';
  const names={local:'mcp_dates_interval',modern:'mcp_next_echo',remote:'mcp_work_echo'};
  const calls=[],errors=[],closedSessions=[];
  let description='Repeat text',duringDiscovery,duringCall,failCall=false;
  const mock=createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url==='/v1/handshake') return res.end('{}');
    try {
      let raw='';
      for await(const part of req) raw+=part;
      assert.ok(!raw.includes(secret));
      if(req.method==='DELETE') {
        assert.equal(req.headers['mcp-session-id'],'fixture-mcp-session');
        closedSessions.push(req.url);
        return res.writeHead(204).end();
      }
      const input=JSON.parse(raw);
      if(req.url==='/v1/responses'){
        assert.equal(input.store,false);
        const prompt=input.input.at(-1).content;
        const name=names[prompt]||names.remote;
        const args=prompt==='local'?{start:'2024-02-28',end:'2024-03-04'}:{text:'ready'};
        if(prompt!=='off')assert.ok(input.tools.some(t=>t.name===name));
        else assert.ok(input.tools.every(t=>!t.name.startsWith('mcp_')));
        const call={type:'function_call',call_id:'call',name,arguments:JSON.stringify(args)};
        return res.end(JSON.stringify({output:[call]}));
      }
      assert.match(req.headers.accept,/text\/event-stream/);
      assert.equal(req.headers.authorization,'Bearer '+secret);
      assert.equal(input.jsonrpc,'2.0');
      const {method,id,params}=input;
      const result=value=>JSON.stringify({jsonrpc:'2.0',id,result:value});
      if(req.url==='/modern'){
        assert.equal(req.headers['mcp-protocol-version'],'2026-07-28');
        assert.equal(req.headers['mcp-method'],method);
        assert.equal(params._meta['io.modelcontextprotocol/protocolVersion'],'2026-07-28');
        if(method==='tools/call')assert.equal(req.headers['mcp-name'],'echo');
      }else{
        if(method==='initialize'){
          res.setHeader('Mcp-Session-Id','fixture-mcp-session');
          return res.end(result({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'test',version:'1'}}));
        }
        assert.equal(req.headers['mcp-session-id'],'fixture-mcp-session');
        assert.equal(req.headers['mcp-protocol-version'],'2025-06-18');
        if(method==='notifications/initialized') return res.writeHead(202).end();
      }
      if(method==='tools/list'){
        if(!params.cursor)return res.end(result({tools:[{name:'hidden',inputSchema:{type:'object'}}],nextCursor:'p2'}));
        assert.equal(params.cursor,'p2');
        if(duringDiscovery)await duringDiscovery();
        return res.end(result({tools:[{name:'echo',description,inputSchema:{type:'object',required:['text'],properties:{text:{type:'string'}}}}]}));
      }
      assert.equal(method,'tools/call');
      assert.equal(params.name,'echo');
      assert.deepEqual(params.arguments,{text:'ready'});
      calls.push(req.url);
      if(duringCall)await duringCall();
      if(failCall)return res.end(result({isError:true,content:[{type:'text',text:'Tool failed'}]}));
      res.setHeader('Content-Type','text/event-stream; charset=utf-8');
      res.write(':alive\r\ndata:\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n');
      const payload=result({content:[{type:'text',text:'received'}]});
      res.write('data: '+payload.slice(0,16));
      await delay(50);
      res.end(payload.slice(16)+'\r\n\r\n');
    }catch(error){errors.push(error.message);res.writeHead(500).end();}
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  const target='http://127.0.0.1:'+mock.address().port;
  const servers=[
    {id:'work',url:target+'/rpc',label:'Office',token_env:'ULEMI_MCP_TEST_TOKEN',tools:['echo'],read_only_tools:['echo']},
    {id:'next',url:target+'/modern',label:'Next',token_env:'ULEMI_MCP_TEST_TOKEN',protocol:'2026-07-28'}
  ];
  const binary=process.env.ULEMI_BIN||resolve(__dirname,'../../../target/debug/ulemi');
  const child=spawn(binary,['serve','--port','0','--db',join(dir,'state.redb')],{
    env:{HOME:dir,PATH:dir,OPENAI_BASE_URL:target+'/v1',OPENAI_API_KEY:'fixture',
      ULEMI_MCP_SERVERS:JSON.stringify(servers),ULEMI_MCP_TEST_TOKEN:secret},stdio:['ignore','ignore','pipe']});
  t.after(async()=>{
    if(child.exitCode===null&&child.signalCode===null){const closed=once(child,'close');child.kill();await closed;}
    mock.closeAllConnections();mock.close();
    await rm(dir,{recursive:true,force:true});
  });
  const base=await new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('exit',()=>reject(new Error('Failed to start Ulemi')));
    let log='';
    child.stderr.on('data',chunk=>{
      log+=chunk;
      const m=log.match(/Ulemi listening on (http:\/\/127\.0\.0\.1:\d+)\r?\n/);
      if(m)resolve(m[1]+'/api/');
    });
  });
  async function api(route,data,status=200){
    const method=route.startsWith('permissions/')?'DELETE':!data?'GET':route.startsWith('mcp/')?'PUT':'POST';
    const r=await fetch(base+route,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const raw=await r.text();
    assert.deepEqual(errors,[]);
    assert.equal(r.status,status,route+' '+raw.slice(0,90));
    assert.ok(!raw.includes(secret)&&!raw.includes('fixture-mcp-session'));
    if(r.ok&&raw)return JSON.parse(raw);
  }
  async function ask(id,intent="confirm_tool",status="done"){
    let r=await api('desk',{request_id:id,prompt:id},202);
    for(let n=0;n<100&&r.status==='running';n++){await delay(30);r=await api('desk/'+id);}
    assert.equal(r.status,id==='off'?'failed':status);
    if(id!=='off')assert.equal(r.intent,intent);
    return r;
  }
  const confirm=(id,confirmed=true)=>api('desk/'+id+'/confirm',{confirmed});
  const choose=(id,expected='',enabled=true)=>api('mcp/'+id,{enabled,expected},204);
  const service=async id=>(await api('mcp')).find(r=>r.id===id);
  assert.equal((await api('mcp')).length,3);
  await ask('off');
  await api('mcp/missing',{enabled:true,expected:''},404);
  await api('mcp/dates',{enabled:true,expected:'',url:target},422);
  await choose('dates');
  await ask('local');
  const calendar=await confirm('local');
  assert.equal(calendar.tool_result.weekdays,3);
  assert.equal(calendar.tool_result.days,5);
  assert.match(calendar.answer,/相隔 5 天/);
  await choose('work');
  assert.deepEqual(closedSessions,['/rpc']);
  const row=await service('work');
  assert.equal(row.tools[0].name,names.remote);
  assert.equal(row.last_used,null);
  await api('mcp/work',{enabled:true,expected:''},409);
  for(description of [secret,'fixture-mcp-session']){
    await api('mcp/work',{enabled:true,expected:row.revision},422);
  }
  description='Repeat text';
  await ask('old');
  await choose('work',row.revision,false);
  const next=(await api('mcp')).find(x=>x.id==='work');
  assert.equal(next.enabled,false);
  await choose('work',next.revision);
  assert.equal((await confirm('old')).status,'failed');
  await ask('interrupt');
  const current=(await api('mcp')).find(x=>x.id==='work');
  duringDiscovery=()=>choose('work',current.revision,false);
  assert.equal((await confirm('interrupt')).status,'failed');
  duringDiscovery=null;
  const revoked=(await api('mcp')).find(x=>x.id==='work');
  assert.equal(revoked.enabled,false);
  await choose('work',revoked.revision);
  await ask('changed');
  description='Another operation';
  assert.equal((await confirm('changed')).status,'failed');
  description='Repeat text';
  await ask('cancel');
  await confirm('cancel',false);
  await ask('remote');
  assert.deepEqual(calls,[]);
  assert.equal((await service('work')).last_used,null);
  await Promise.all(Array.from({length:12},()=>confirm('remote')));
  assert.match((await api('desk/remote')).answer,/received/);
  assert.deepEqual(calls,['/rpc']);
  const firstUse=await service('work');
  assert.ok(Number.isSafeInteger(firstUse.last_used) && firstUse.last_used>0);
  assert.deepEqual(firstUse.permissions,[]);
  await choose('next');
  assert.equal((await service('next')).last_used,null);
  assert.equal((await ask('modern')).can_remember,false);
  await api('desk/modern/confirm',{confirmed:true,always:true},422);
  assert.match((await confirm('modern')).answer,/received/);
  assert.deepEqual(calls,['/rpc','/modern']);
  assert.ok((await service('next')).last_used>0);
  assert.equal((await service('work')).last_used,firstUse.last_used);

  // Losing permission while the remote server is enumerating tools prevents
  // the auto-approved call, even though the connection itself still exists.
  assert.equal((await ask('remember')).can_remember,true);
  const saved=await api('desk/remember/confirm',{confirmed:true,always:true});
  assert.equal(saved.remembered,true);
  const grant=(await api('mcp')).find(r=>r.id==='work').permissions[0];
  assert.equal(grant.name,names.remote);
  assert.equal((await ask('auto','answered')).automatic,true);
  assert.deepEqual(calls,['/rpc','/modern','/rpc','/rpc']);
  duringDiscovery=()=>api('permissions/'+grant.id,undefined,204);
  await ask('race','answered','failed');
  duringDiscovery=null;
  await ask('afterRevoke');
  assert.deepEqual(calls,['/rpc','/modern','/rpc','/rpc']);
  assert.deepEqual((await api('mcp')).find(r=>r.id==='work').permissions,[]);
  await api('desk/afterRevoke/confirm',{confirmed:true,always:true});
  const used=await service('work');
  assert.ok(used.last_used>firstUse.last_used);
  duringCall=()=>api('permissions/'+grant.id,undefined,204);
  const dropped=await ask('late','answered','failed');
  assert.ok(!dropped.tool_result && !JSON.stringify(dropped).includes('received'));
  assert.deepEqual((await service('work')).permissions,[]);
  assert.equal((await service('work')).last_used,used.last_used);
  duringCall=null;
  failCall=true;
  await ask('failed-call');
  assert.equal((await confirm('failed-call')).status,'failed');
  assert.equal((await service('work')).last_used,used.last_used);
  await choose('work',used.revision,false);
  assert.equal((await service('work')).last_used,null);
  await choose('next',(await service('next')).revision);
  assert.equal((await service('next')).last_used,null);
  assert.deepEqual(errors,[]);
});
