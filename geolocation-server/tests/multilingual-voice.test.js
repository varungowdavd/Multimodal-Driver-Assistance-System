'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const T=require('../dashboard/digital-twin');
const script=fs.readFileSync(path.join(__dirname,'../dashboard/dashboard.js'),'utf8');
const code=script.slice(script.indexOf('const digitalTwin ='),script.indexOf('// Four test sockets'));
const examples=[
  {intent:'lights_on',examples:{en:'Turn on headlights',kn:'ಲೈಟ್ ಆನ್ ಮಾಡಿ',hi:'लाइट चालू करो'}},
  {intent:'left_door_close',examples:{en:'Close left door',kn:'ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ',hi:'बायाँ दरवाज़ा बंद करो'}},
  {intent:'volume_up',examples:{en:'Increase the volume',kn:'ವಾಲ್ಯೂಮ್ ಹೆಚ್ಚಿಸಿ',hi:'आवाज़ बढ़ाओ'}}
];
function fixture(){
  const elements=new Map(),requests=[],events=[];
  let state={...T.initialState(),left:true},response=null,micStopped=0;
  class Element {
    constructor(){this.textContent='';this.value='';this.dataset={};this.children=[];this.handlers={};this.lang='';this.hidden=false;this.disabled=false;this.classList={toggle(){}};}
    append(e){this.children.push(e);}
    replaceChildren(){this.children=[];}
    addEventListener(name,cb){this.handlers[name]=cb;}
    focus(){}
  }
  const el=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
  el('voiceLanguage').value='auto';
  const twinShortcut=new Element();twinShortcut.dataset.twinCommand='Turn on headlights';
  const doc={createElement:()=>new Element(),querySelectorAll(selector){
    if(selector==='[data-twin-command]')return [twinShortcut];
    if(selector==='[data-command],[data-twin-command]')return [...el('voiceSuggestions').children,...el('voiceCatalog').children,twinShortcut];
    return [];
  }};
  const result=(text,lang,intent,extras={})=>({
    text,accepted:true,executed:false,intent,recognition_method:'exact_command',score:null,
    command_language:lang,response_language:lang,canonical_command:examples.find(r=>r.intent===intent)?.examples.en,
    response:lang==='kn'?'ಸಿಮ್ಯುಲೇಷನ್ ಆದೇಶ':lang==='hi'?'सिमुलेशन आदेश':'Demo command',processing_ms:4,...extras
  });
  function mockResult(text,language){
    if(response)return response;
    const found=examples.find(r=>Object.values(r.examples).includes(text));
    return result(text,language==='auto'?'en':language,found?.intent||'lights_on');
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
    connect(){queueMicrotask(()=>this.port.onmessage?.({data:new Float32Array(40000)}));}
    disconnect(){}
  }
  const context={
    window:{DriveSenseTwin:{mount:()=>({applyVoice:r=>{const outcome=T.applyVoice(state,r);state=outcome.state;return outcome;}})},AudioContext},
    document:doc,$:el,set:(id,value)=>{el(id).textContent=value;},log:(...args)=>events.push(args),
    request:async()=>({commands:examples}),jsonPost:async(url,payload)=>{requests.push({url,payload});return mockResult(payload.text,payload.language);},
    upload:async(url,blob,name,timeout,fields)=>{requests.push({url,blob,name,timeout,fields});return result('लाइट चालू करो','hi','lights_on',{transcript_language:'hi',language_source:'selected',language_probability:null});},
    errorMessage:e=>e.message,navigator:{mediaDevices:{getUserMedia:async()=>stream}},
    AudioContext,AudioWorkletNode,Float32Array,Blob,ArrayBuffer,DataView,setTimeout,clearTimeout,queueMicrotask,stopTracks:s=>s?.getTracks().forEach(t=>t.stop())
  };
  vm.createContext(context);vm.runInContext(code,context);
  return {el,context,requests,events,twinShortcut,select(lang){el('voiceLanguage').value=lang;el('voiceLanguage').handlers.change();},
    setResponse(r){response=r},get state(){return state},get micStopped(){return micStopped},
    result,run:expression=>vm.runInContext(expression,context)};
}
const settled=()=>new Promise(resolve=>setImmediate(resolve));

test('server catalog renders native command examples, selection changes placeholder',async()=>{
  const f=fixture();await settled();
  assert.equal(f.el('voiceSuggestions').children[0].textContent,'Turn on headlights');
  f.select('kn');
  assert.match(f.el('commandInput').placeholder,/ಲೈಟ್/);
  assert.equal(f.el('voiceCatalog').children[1].textContent,'ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ');
  assert.equal(f.el('voiceCatalog').children[1].lang,'kn');
  f.select('hi');assert.equal(f.el('voiceSuggestions').children[0].textContent,'लाइट चालू करो');
});
test('Kannada text goes through real voice request path and applies the simulated action',async()=>{
  const f=fixture();await settled();f.select('kn');
  await f.run("submitText('ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ')");
  assert.equal(f.requests.at(-1).url,'/api/voice/predict');
  assert.equal(f.requests.at(-1).payload.text,'ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ');
  assert.equal(f.requests.at(-1).payload.language,'kn');
  assert.equal(f.state.left,false);
  assert.equal(f.el('voiceTranscript').textContent,'ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ');
  assert.equal(f.el('voiceScore').textContent,'Exact');
  assert.equal(f.el('voiceCanonical').textContent,'Action: Close left door');
  assert.equal(f.el('voiceResponse').lang,'kn');
  assert.equal(f.el('voiceLanguage').disabled,false);
});
test('English vehicle shortcuts still use selected language and apply result',async()=>{
  const f=fixture();await settled();f.select('hi');f.twinShortcut.handlers.click();await settled();
  assert.equal(f.requests.at(-1).payload.text,'Turn on headlights');
  assert.equal(f.requests.at(-1).payload.language,'hi');
  assert.equal(f.state.lights,true);
});
test('detected language probability is separate from intent confidence; rejection leaves state untouched',async()=>{
  const f=fixture();await settled();
  f.setResponse({text:'ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ',accepted:false,executed:false,intent:'unknown',score:null,
    transcript_language:'kn',language_source:'detected',language_probability:.27,reason:'uncertain_language',response_language:'kn',response:'Retry'});
  await f.run("submitText('ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ')");
  assert.equal(f.el('voiceLanguageResult').textContent,'Kannada · Detected 27%');
  assert.equal(f.el('voiceScore').textContent,'—');
  assert.equal(f.el('voiceCanonical').hidden,true);
  assert.equal(f.el('voiceAccepted').textContent,'Not recognized');
  assert.match(f.el('voiceHint').textContent,/Select your language/);
  assert.equal(f.state.left,true);
});
test('recording captures language once, uploads it with WAV, stops microphone, and applies transcript result',async()=>{
  const f=fixture();await settled();f.select('hi');await f.run('recordVoice()');
  const posted=f.requests.at(-1);
  assert.equal(posted.url,'/api/voice/audio');assert.equal(posted.fields.language,'hi');assert.equal(posted.blob.type,'audio/wav');
  assert.equal(Buffer.from(await posted.blob.arrayBuffer()).subarray(0,4).toString(),'RIFF');
  assert.ok(f.micStopped>=1);
  assert.equal(f.el('voiceLanguage').disabled,false);assert.equal(f.el('voiceLanguageResult').textContent,'Hindi · Selected');
  assert.equal(f.el('voiceScore').textContent,'Exact');assert.equal(f.state.lights,true);
});
