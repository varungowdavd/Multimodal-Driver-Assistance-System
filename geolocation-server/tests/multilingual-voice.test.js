'use strict';
// UI intentionally offers English only; the multilingual Python API is preserved
// and continues to have its own independent regression tests.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const T=require('../dashboard/digital-twin'),W=require('../dashboard/wake-listener');
const script=fs.readFileSync(path.join(__dirname,'../dashboard/dashboard.js'),'utf8');
const code=script.slice(script.indexOf('const digitalTwin ='),script.indexOf('// Four test sockets'));
const examples=[
  {intent:'lights_on',examples:{en:'Turn on headlights',kn:'ಲೈಟ್ ಆನ್ ಮಾಡಿ',hi:'लाइट चालू करो'}},
  {intent:'left_door_close',examples:{en:'Close left door',kn:'ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ',hi:'बायाँ दरवाज़ा बंद करो'}},
  {intent:'volume_up',examples:{en:'Increase the volume',kn:'ವಾಲ್ಯೂಮ್ ಹೆಚ್ಚಿಸಿ',hi:'आवाज़ बढ़ाओ'}}
];
function fixture(){
  const elements=new Map(),requests=[],events=[];
  let state={...T.initialState(),left:true},response=null,micStopped=0,micAcquired=0,heard='',transcribeWait=null,manualMode=false;
  class Element {
    constructor(){this.textContent='';this.value='';this.dataset={};this.children=[];this.handlers={};this.lang='';this.hidden=false;this.disabled=false;this.attributes={};this.classList={toggle(){}};}
    append(e){this.children.push(e);}
    replaceChildren(){this.children=[];}
    addEventListener(name,cb){this.handlers[name]=cb;}
    setAttribute(k,v){this.attributes[k]=v;}
  }
  const el=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
  const result=(text,intent,extras={})=>({text,accepted:true,executed:false,intent,recognition_method:'exact_command',score:null,
    command_language:'en',response_language:'en',canonical_command:examples.find(r=>r.intent===intent)?.examples.en,
    response:'Demo command',processing_ms:4,...extras});
  function mockResult(text){
    if(response)return response;
    const found=examples.find(r=>r.examples.en===text);return result(text,found?.intent||'lights_on');
  }
  const stream={getTracks:()=>[{stop(){micStopped++}}]};
  class AudioContext {
    constructor(){this.sampleRate=8000;this.state='running';this.audioWorklet={addModule:async()=>{}};this.destination={};}
    async resume(){}
    async close(){this.state='closed';}
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
  }
  class AudioWorkletNode {
    constructor(){this.port={onmessage:null};}
    connect(){if(manualMode)queueMicrotask(()=>this.port.onmessage?.({data:new Float32Array(40000)}));}
    disconnect(){}
  }
  const context={
    window:{DriveSenseWake:W,DriveSenseTwin:{mount:()=>({applyVoice:r=>{const outcome=T.applyVoice(state,r);state=outcome.state;return outcome;}})},AudioContext},
    document:{createElement:()=>new Element(),querySelectorAll:()=>[]},$ : el,set:(id,value)=>{el(id).textContent=value;},log:(...args)=>events.push(args),
    request:async(url,opts)=>{if(url==='/api/voice/commands')return {commands:examples};const payload=JSON.parse(opts.body);requests.push({url,payload,signal:opts.signal});return mockResult(payload.text);},
    jsonPost:async(url,payload)=>{requests.push({url,payload});return mockResult(payload.text);},
    upload:async(url,blob,name,timeout,fields,signal)=>{requests.push({url,blob,name,timeout,fields,signal});
      if(url.endsWith('/transcribe')){if(transcribeWait)await transcribeWait;return {text:heard,language:'en'};}
      return result('Turn on headlights','lights_on',{transcript_language:'en',language_source:'selected',language_probability:null});
    },
    errorMessage:e=>e.message,navigator:{mediaDevices:{getUserMedia:async()=>{micAcquired++;return stream;}}},
    AudioContext,AudioWorkletNode,Float32Array,Blob,ArrayBuffer,DataView,AbortController,performance,setTimeout,clearTimeout,setInterval,clearInterval,queueMicrotask,stopTracks:s=>s?.getTracks().forEach(t=>t.stop())
  };
  vm.createContext(context);vm.runInContext(code,context);
  return {el,context,requests,events,setResponse(r){response=r},get state(){return state},get micStopped(){return micStopped},get micAcquired(){return micAcquired},setManual(){manualMode=true;},
    say(text){heard=text;return vm.runInContext('processWake(wakeRun,new Float32Array(8000),8000)',context);},hold(p){transcribeWait=p;},
    result,run:expression=>vm.runInContext(expression,context)};
}
const settled=()=>new Promise(resolve=>setImmediate(resolve));

test('English catalog is readable text only; loading the UI never opens the microphone',async()=>{
  const f=fixture();await settled();assert.equal(f.micAcquired,0);
  assert.deepEqual(f.el('voiceCatalog').children.map(x=>x.textContent),examples.map(x=>x.examples.en));
  assert.ok(f.el('voiceCatalog').children.every(x=>x.lang==='en'));
});
test('typed English command uses the existing API and changes simulated door state',async()=>{
  const f=fixture();await settled();await f.run("submitText('Close left door')");
  assert.equal(f.requests.at(-1).url,'/api/voice/predict');
  assert.deepEqual(JSON.parse(JSON.stringify(f.requests.at(-1).payload)),{text:'Close left door',language:'en'});
  assert.equal(f.state.left,false);assert.equal(f.el('voiceTranscript').textContent,'Close left door');
  assert.equal(f.el('voiceScore').textContent,'Exact');assert.equal(f.el('voiceCanonical').textContent,'Action: Close left door');
});
test('rejected command cannot move the twin',async()=>{
  const f=fixture();await settled();
  f.setResponse({text:'Close left door',accepted:false,executed:false,intent:'unknown',reason:'ambiguous_or_negated_command',score:null,response:'Retry'});
  await f.run("submitText('Close left door')");
  assert.equal(f.state.left,true);assert.match(f.el('voiceHint').textContent,/No simulated action/);
});
test('manual fallback records English WAV and releases microphone',async()=>{
  const f=fixture();await settled();f.setManual();await f.run('recordVoice()');
  const posted=f.requests.at(-1);assert.equal(posted.url,'/api/voice/audio');assert.equal(posted.fields.language,'en');
  assert.equal(Buffer.from(await posted.blob.arrayBuffer()).subarray(0,4).toString(),'RIFF');
  assert.equal(f.micStopped,1);assert.equal(f.el('voiceLanguageResult').textContent,'English · Selected');assert.equal(f.state.lights,true);
});
test('hands-free mode ignores ordinary speech, recognizes wake-only and one follow-up, then returns to sleep',async()=>{
  const f=fixture();await settled();await f.run('startWake()');
  try{
    assert.equal(f.micAcquired,1);assert.equal(f.el('wakeTopState').dataset.state,'standby');assert.equal(f.el('recordVoice').disabled,true);
    await f.say('Close left door');assert.equal(f.state.left,true);assert.equal(f.requests.filter(r=>r.url.endsWith('/predict')).length,0);
    await f.say('Hey DriveSense.');assert.equal(f.el('wakeTopState').dataset.state,'awake');
    await f.say('Close left door');assert.equal(f.state.left,false);assert.equal(f.el('wakeTopState').dataset.state,'standby');
    await f.say('Turn on headlights');assert.equal(f.state.lights,false);
    await f.say('Hey Drive Sense, Turn on headlights');assert.equal(f.state.lights,true);
    assert.equal(f.micAcquired,1);
  }finally{await f.run('stopWake()');}
  assert.equal(f.micStopped,1);assert.equal(f.el('recordVoice').disabled,false);
});
test('disabling hands-free aborts pending transcription; late response cannot apply an action',async()=>{
  const f=fixture();await settled();await f.run('startWake()');
  let release;f.hold(new Promise(r=>release=r));
  const pending=f.say('Hey DriveSense, close left door');await settled();
  await f.run('stopWake()');assert.equal(f.requests.at(-1).signal.aborted,true);
  release();await pending;assert.equal(f.state.left,true);assert.equal(f.micStopped,1);
  assert.equal(f.el('wakeTopState').dataset.state,'off');
});
