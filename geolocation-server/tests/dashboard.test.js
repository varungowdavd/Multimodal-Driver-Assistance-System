'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { io } = require('socket.io-client');
const { randomUUID } = require('node:crypto');
const { createDashboardServer, route } = require('../dashboard-server');
const id = randomUUID();

test('gateway accepts only documented methods and paths',()=>{
  assert.equal(route('GET','/api/fatigue/health').endpoint,'/health');
  assert.equal(route('POST','/api/fatigue/monitor/sessions/'+id+'/frame?sequence=1').limit,9*1024*1024);
  assert.equal(route('DELETE','/api/fatigue/monitor/sessions/'+id).service,'fatigue');
  assert.equal(route('POST','/api/voice/audio').service,'voice');
  assert.equal(route('POST','/api/voice/transcribe').service,'voice');
  assert.equal(route('GET','/api/voice/transcribe'),null);
  assert.equal(route('POST','/api/features/observe').service,'features');
  assert.equal(route('POST','/api/features/observe?x=1'),null);
  for(const [method,url] of [['GET','/api/voice/docs'],['POST','/api/fatigue/health'],['GET','/api/fatigue/health?x=1'],['POST','/api/fatigue/monitor/sessions/'+id+'/frame?sequence=0'],['POST','/api/fatigue/monitor/sessions/'+id+'/frame?sequence=1&other=2'],['GET','/api/voice/../fatigue/health?x=1']]){
    assert.equal(route(method,url),null);
  }
});
function stub(label) {
  const server=http.createServer((req,res)=>{
    const pieces=[];req.on('data',c=>pieces.push(c));req.on('end',()=>{
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({status:'healthy',service:label,path:req.url,method:req.method,body:Buffer.concat(pieces).toString()}));
    });
  });
  return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server)));
}
function close(server){return new Promise(resolve=>server.close(resolve));}
async function setup(t) {
  const fatigue=await stub('fatigue'),voice=await stub('voice'),features=await stub('features');
  const demo=createDashboardServer({fatiguePort:fatigue.address().port,voicePort:voice.address().port,featuresPort:features.address().port});
  const port=await demo.start(0);
  t.after(async()=>{await demo.close();await close(fatigue);await close(voice);await close(features);});
  return {url:'http://127.0.0.1:'+port,port,demo};
}
test('serves cockpit UI, scripts and aggregate health without media permissions on load',async t=>{
  const {url}=await setup(t);
  const res=await fetch(url);assert.equal(res.status,200);
  assert.match(await res.text(),/id="viewTitle">Cockpit/);
  assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal((await fetch(url+'/dashboard.js')).status,200);
  assert.equal((await fetch(url+'/pcm-worklet.js')).status,200);
  assert.equal((await fetch(url+"/alert-policy.js")).status,200);
  assert.equal((await fetch(url+"/radar-3d.js")).status,200);
  assert.equal((await fetch(url+'/wake-listener.js')).status,200);
  assert.equal((await fetch(url+'/navigation.js')).status,200);
  const alert=await fetch(url+'/warning.wav');assert.equal(alert.status,200);assert.equal(alert.headers.get('content-type'),'audio/wav');assert.equal(Buffer.from(await alert.arrayBuffer()).subarray(0,4).toString(),'RIFF');
  assert.equal((await fetch(url+'/health').then(r=>r.json())).mode,'simulation');
  assert.equal((await fetch(url+'/package.json')).status,404);
});
test('proxies real routes to the correct fixed local service',async t=>{
  const {url}=await setup(t);
  const fatigue=await fetch(url+'/api/fatigue/health').then(r=>r.json());assert.equal(fatigue.service,'fatigue');
  const voice=await fetch(url+'/api/voice/predict',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"text":"Turn on AC"}'}).then(r=>r.json());
  assert.equal(voice.service,'voice');assert.equal(voice.path,'/predict');assert.deepEqual(JSON.parse(voice.body),{text:'Turn on AC'});
  const wake=new FormData();wake.append('file',new Blob(['RIFF'],{type:'audio/wav'}),'wake.wav');
  const transcription=await fetch(url+'/api/voice/transcribe',{method:'POST',body:wake}).then(r=>r.json());
  assert.equal(transcription.path,'/transcribe');assert.equal(transcription.service,'voice');
  assert.match(transcription.body,/wake.wav/);
  const form=new FormData();form.append('file',new Blob(['frame'],{type:'image/jpeg'}),'frame.jpg');
  const frame=await fetch(url+'/api/fatigue/monitor/sessions/'+id+'/frame?sequence=7',{method:'POST',body:form}).then(r=>r.json());
  assert.equal(frame.path,'/monitor/sessions/'+id+'/frame?sequence=7');assert.match(frame.body,/frame.jpg/);
  const feature=await fetch(url+'/api/features/observe',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:'jpeg-frame'}).then(r=>r.json());assert.equal(feature.service,'features');assert.equal(feature.body,'jpeg-frame');
});
test('blocks foreign origins, disallowed content types and oversized JSON',async t=>{
  const {url}=await setup(t);
  const result=await fetch(url+'/api/voice/predict',{method:'POST',headers:{Origin:'http://example.test','Content-Type':'application/json'},body:'{}'});
  assert.equal(result.status,403);
  assert.equal((await fetch(url+'/api/voice/predict',{method:'POST',body:'bad'})).status,415);
  assert.equal((await fetch(url+'/api/voice/predict',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'x'.repeat(5000)})})).status,413);
  assert.equal((await fetch(url+'/api/voice/unknown')).status,404);
  assert.equal((await fetch(url+'/api/voice/transcribe',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,415);
  assert.equal((await fetch(url+'/api/features/observe',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,415);
  assert.equal((await fetch(url+'/api/features/observe',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:'x'.repeat(512*1024+1)})).status,413);
});
test('reports unavailable Python service honestly',async t=>{
  const unavailable=await stub('unused'),port=unavailable.address().port;await close(unavailable);
  const demo=createDashboardServer({fatiguePort:port});const p=await demo.start(0);t.after(()=>demo.close());
  const result=await fetch('http://127.0.0.1:'+p+'/api/fatigue/health');assert.equal(result.status,503);
});
test('same local gateway supports four independent proximity clients',async t=>{
  const {url}=await setup(t);const sockets=[];
  const send=(s,e,d)=>new Promise((resolve,reject)=>s.timeout(3000).emit(e,d,(err,result)=>err?reject(err):resolve(result)));
  try{
    for(const metres of [0,100,450,800]){
      const s=io(url,{forceNew:true,reconnection:false,autoConnect:false});sockets.push(s);
      await new Promise((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);s.connect();});
      assert.equal((await send(s,'register',{simulation:true,consent:true})).ok,true);
      assert.equal((await send(s,'update_location',{latitude:metres/6371000*180/Math.PI,longitude:0})).ok,true);
    }
    const messages=[0,0,0,0];sockets.forEach((s,i)=>s.on('nearby_alert',()=>messages[i]++));
    const a=await send(sockets[0],'drowsy_alert',{eventId:randomUUID(),type:'fatigue_demo'});assert.equal(a.matchedSessions,2);
    await new Promise(resolve=>setTimeout(resolve,400));assert.deepEqual(messages,[0,1,1,0]);
  }finally{sockets.forEach(s=>s.disconnect());}
});

test('gateway preserves multilingual JSON and multipart language fields and command catalog route',async t=>{
  const {url}=await setup(t);
  const body={text:'ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ',language:'kn'};
  const typed=await fetch(url+'/api/voice/predict',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json());
  assert.deepEqual(JSON.parse(typed.body),body);
  const form=new FormData();form.append('file',new Blob(['wav'],{type:'audio/wav'}),'command.wav');form.append('language','hi');
  const recorded=await fetch(url+'/api/voice/audio',{method:'POST',body:form}).then(r=>r.json());
  assert.equal(recorded.path,'/audio');assert.match(recorded.body,/name="language"[\s\S]*hi/);
  assert.equal((await fetch(url+'/api/voice/commands').then(r=>r.json())).path,'/commands');
});

test('one gateway supports a full fixture session, text command and synthetic relay with cleanup',async t=>{
  const {url}=await setup(t);
  const json=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  for(const service of ['fatigue','voice','features']){
    const response=await fetch(url+'/api/'+service+'/health');
    assert.equal(response.status,200);assert.equal((await response.json()).status,'healthy');
  }
  const session=randomUUID(),sessionURL=url+'/api/fatigue/monitor/sessions/'+session;
  const create=await fetch(url+'/api/fatigue/monitor/sessions',json('POST',{consent:true}));
  assert.equal(create.status,200);assert.equal((await create.json()).path,'/monitor/sessions');
  const form=new FormData();form.append('file',new Blob(['fixture'],{type:'image/jpeg'}),'fixture.jpg');
  const frame=await fetch(sessionURL+'/frame?sequence=1',{method:'POST',body:form});
  assert.equal(frame.status,200);assert.equal((await frame.json()).path,'/monitor/sessions/'+session+'/frame?sequence=1');
  const features=await fetch(url+'/api/features/observe',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:'fixture'});
  assert.equal(features.status,200);assert.equal((await features.json()).service,'features');
  const voice=await fetch(url+'/api/voice/predict',json('POST',{text:'Turn on AC',language:'en'}));
  assert.equal(voice.status,200);assert.equal((await voice.json()).service,'voice');
  const sockets=[];
  const send=(s,e,d)=>new Promise((resolve,reject)=>s.timeout(3000).emit(e,d,(err,result)=>err?reject(err):resolve(result)));
  try{
    for(const metres of [0,100,800]){
      const s=io(url,{forceNew:true,reconnection:false,autoConnect:false});sockets.push(s);
      await new Promise((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);s.connect();});
      assert.equal((await send(s,'register',{simulation:true,consent:true})).ok,true);
      assert.equal((await send(s,'update_location',{latitude:metres/6371000*180/Math.PI,longitude:0})).ok,true);
    }
    const receipts=[0,0,0];
    sockets.forEach((s,i)=>s.on('nearby_alert',()=>receipts[i]++));
    const alert=await send(sockets[0],'drowsy_alert',{eventId:randomUUID(),type:'fatigue_demo'});
    assert.equal(alert.matchedSessions,1);
    await new Promise(resolve=>setTimeout(resolve,250));assert.deepEqual(receipts,[0,1,0]);
    const stop=await fetch(sessionURL,{method:'DELETE'});assert.equal(stop.status,200);
    assert.equal((await stop.json()).method,'DELETE');
  }finally{sockets.forEach(s=>s.disconnect());}
});
