'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {io}=require('socket.io-client'),{createLanServer,privateIPv4,chooseAddress}=require('../lan-server');
const {DemoRegistry}=require('../demo-core');
const code='test-room-code-1234';
const consent={simulation:true,consent:true};
const emit=(s,event,payload)=>new Promise((resolve,reject)=>s.timeout(2000).emit(event,payload,(err,result)=>err?reject(err):resolve(result)));
function once(s,event){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Missing '+event)),2500);s.once(event,d=>{clearTimeout(timer);resolve(d);});});}
async function fixture(t){
  let now=0;
  const registry=new DemoRegistry({now:()=>now});
  const room=createLanServer({registry,code});
  const port=await room.start(0),url='http://127.0.0.1:'+port;
  const clients=[];
  t.after(async()=>{for(const s of clients)s.disconnect();await room.close();});
  function open(secret=code,headers={}){
    const s=io(url,{autoConnect:false,reconnection:false,forceNew:true,auth:{code:secret},extraHeaders:headers});
    clients.push(s);return s;
  }
  async function connect(secret=code){
    const s=open(secret);const p=once(s,'connect');s.connect();await p;return s;
  }
  async function driver(slot){
    const s=await connect();
    assert.equal((await emit(s,'join',consent)).ok,true);
    assert.equal((await emit(s,'position',{slot})).ok,true);
    return s;
  }
  return {room,url,open,connect,driver,advance(ms){now+=ms;}};
}
test('bind choice is private, specific and prefers the Wi-Fi interface',()=>{
  for(const ip of ['192.168.1.10','172.16.10.3','10.2.3.4'])assert.ok(privateIPv4(ip));
  for(const ip of ['0.0.0.0','127.0.0.1','8.8.8.8','172.32.1.1','192.168.999.1'])assert.ok(!privateIPv4(ip));
  const list=[{name:'Wi-Fi',address:'192.168.1.20'},{name:'Ethernet',address:'10.1.2.3'}];
  assert.equal(chooseAddress(list),'192.168.1.20');
  assert.throws(()=>chooseAddress(list,'192.168.1.99'));
  assert.throws(()=>createLanServer({host:'0.0.0.0',code}));
});
test('wrong room code is rejected before events can be registered',async t=>{
  const f=await fixture(t),s=f.open('incorrect-code-123');
  const p=once(s,'connect_error');s.connect();
  assert.match((await p).message,/Incorrect room code/);
  assert.equal(f.room.registry.sessions.size,0);
});
test('consent required, only listed synthetic presets accepted',async t=>{
  const f=await fixture(t),s=await f.connect();
  assert.equal((await emit(s,'position',{slot:'A'})).code,'not_registered');
  assert.equal((await emit(s,'join',{simulation:true,consent:false})).code,'consent_required');
  assert.equal((await emit(s,'join',consent)).ok,true);
  assert.equal((await emit(s,'position',{slot:'X'})).code,'invalid_position');
  assert.equal((await emit(s,'position',{slot:'A',latitude:12.9})).code,'invalid_position');
  assert.equal((await emit(s,'position',{slot:'A'})).ok,true);
});
test('nearby second client receives and confirms; far location excluded',async t=>{
  const f=await fixture(t),a=await f.driver('A'),b=await f.driver('B');
  const incoming=once(b,'nearby_alert');
  const sent=await emit(a,'test_alert',{});
  assert.equal(sent.matchedSessions,1);
  const event=await incoming;
  assert.equal(event.distanceMeters,100);assert.equal(event.simulated,true);assert.equal(event.latitude,undefined);
  assert.equal((await emit(a,'receipt',{alertId:sent.alertId})).code,'invalid_receipt');
  const receipt=once(a,'delivery_confirmed');
  assert.equal((await emit(b,'receipt',{alertId:event.alertId})).ok,true);
  assert.equal((await receipt).confirmed,1);
  assert.equal((await emit(b,'receipt',{alertId:event.alertId})).duplicate,true);
  assert.equal((await emit(a,'test_alert',{})).code,'alert_cooldown');
  f.advance(21000);
  assert.equal((await emit(a,'position',{slot:'A'})).ok,true);
  assert.equal((await emit(b,'position',{slot:'D'})).ok,true);
  let farReceived=false;b.on('nearby_alert',()=>{farReceived=true;});
  assert.equal((await emit(a,'test_alert',{})).matchedSessions,0);
  await new Promise(r=>setTimeout(r,250));assert.equal(farReceived,false);
});
test('LAN serves only static scenario and rejects private model and foreign origin routes',async t=>{
  const f=await fixture(t);
  const res=await fetch(f.url);assert.equal(res.status,200);assert.match(await res.text(),/Two-device proximity test/);
  assert.match(res.headers.get('permissions-policy'),/camera=\(\)/);
  assert.equal((await fetch(f.url+'/api/fatigue/health')).status,404);
  assert.equal((await fetch(f.url+'/api/features/observe',{method:'POST'})).status,404);
  assert.equal((await fetch(f.url+'/health',{headers:{Origin:'http://foreign.test'}})).status,403);
  assert.equal((await fetch(f.url+'/lan.js')).status,200);
});
test('foreign WebSocket origin cannot join even with valid code',async t=>{
  const f=await fixture(t),s=f.open(code,{Origin:'http://foreign.test'});
  const p=once(s,'connect_error');s.connect();
  assert.ok(await p);assert.equal(f.room.registry.sessions.size,0);
});
