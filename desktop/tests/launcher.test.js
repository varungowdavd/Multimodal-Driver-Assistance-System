'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const path=require('node:path');
const {SERVICES,config,createLauncher}=require('../launcher');
test('launches only fixed loopback services from their own Python environments',()=>{
  const s=config(path.resolve('project'),SERVICES[0],'win32');
  assert.ok(s.python.endsWith(path.join('.venv','Scripts','python.exe')));
  assert.deepEqual(s.args,['-m','uvicorn','app:app','--host','127.0.0.1','--port','8001']);
});
test('existing healthy service is reused, owned process alone is stopped',async()=>{
  const children=[];
  const launcher=createLauncher('/project',{checkExisting:async s=>s.port===8001,exists:()=>true,spawnProcess:()=>{
    const child=new EventEmitter();child.kill=()=>{child.killed=true;};children.push(child);return child;
  }});
  const result=await launcher.start();
  assert.deepEqual(result.map(r=>r.status),['reused','starting','starting']);
  assert.equal(children.length,2);launcher.stop();assert.ok(children.every(c=>c.killed));
});
test('occupied unknown service or missing venv is reported without launching',async()=>{
  const launcher=createLauncher('/project',{checkExisting:async s=>{if(s.port===8001)throw new Error('occupied');return false;},exists:()=>false,spawnProcess:()=>assert.fail('unexpected process')});
  const resp=await launcher.start();assert.deepEqual(resp.map(r=>r.status),['unavailable','unavailable','unavailable']);
});
test('closing before startup finishes prevents child processes',async()=>{
  let release;const waiting=new Promise(resolve=>release=resolve);
  const launcher=createLauncher('/project',{checkExisting:()=>waiting,exists:()=>true,spawnProcess:()=>assert.fail('unexpected process')});
  const start=launcher.start();launcher.stop();release(false);
  assert.deepEqual((await start).map(r=>r.status),['cancelled','cancelled','cancelled']);
});

test('launches landmark API from isolated environment',()=>{const s=config('/project',SERVICES[2]);assert.deepEqual(s.args,['feature_server.py','--port','8003']);assert.match(s.cwd,/driver-monitoring$/);});

test('concurrent startup requests spawn at most one child per configured service',async()=>{
  let count=0;
  const launcher=createLauncher('/project',{checkExisting:async()=>false,exists:()=>true,spawnProcess:()=>{
    count++;const child=new EventEmitter();child.kill=()=>{};return child;
  }});
  const a=launcher.start(),b=launcher.start();
  assert.equal(a,b);await Promise.all([a,b]);assert.equal(count,3);launcher.stop();
});
test('reuse requires both a recognizable identity and a healthy endpoint',async()=>{
  const http=require('node:http'),{existingService}=require('../launcher');
  let healthy=true,identity='DriveSense fixture';
  const server=http.createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/health'){res.statusCode=healthy?200:503;res.end(JSON.stringify({status:healthy?'healthy':'unavailable'}));}
    else res.end(JSON.stringify({service:identity}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const service={port:server.address().port,expected:'DriveSense fixture',name:'Fixture'};
    assert.equal(await existingService(service),true);
    healthy=false;await assert.rejects(existingService(service),/unverified or unhealthy/);
    healthy=true;identity='Different service';await assert.rejects(existingService(service),/unverified or unhealthy/);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
