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
  assert.deepEqual(result.map(r=>r.status),['reused','starting']);
  assert.equal(children.length,1);launcher.stop();assert.equal(children[0].killed,true);
});
test('occupied unknown service or missing venv is reported without launching',async()=>{
  const launcher=createLauncher('/project',{checkExisting:async s=>{if(s.port===8001)throw new Error('occupied');return false;},exists:()=>false,spawnProcess:()=>assert.fail('unexpected process')});
  const resp=await launcher.start();assert.deepEqual(resp.map(r=>r.status),['unavailable','unavailable']);
});
test('closing before startup finishes prevents child processes',async()=>{
  let release;const waiting=new Promise(resolve=>release=resolve);
  const launcher=createLauncher('/project',{checkExisting:()=>waiting,exists:()=>true,spawnProcess:()=>assert.fail('unexpected process')});
  const start=launcher.start();launcher.stop();release(false);
  assert.deepEqual((await start).map(r=>r.status),['cancelled','cancelled']);
});
