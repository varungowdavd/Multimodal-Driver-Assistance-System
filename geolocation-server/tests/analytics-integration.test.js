'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const A=require('../dashboard/session-analytics');
const {createDashboardServer}=require('../dashboard-server');
const script=fs.readFileSync(require.resolve('../dashboard/dashboard.js'),'utf8');
const loop=script.slice(script.indexOf('async function monitorLoop('),script.indexOf("$('startCamera').addEventListener"));
const warning=script.slice(script.indexOf('function updateWarning(){'),script.indexOf("$('testSound').addEventListener"));
test('gateway serves the analytics scripts and controls; no new HTTP persistence routes',async t=>{
  const server=createDashboardServer(),port=await server.start(0);t.after(()=>server.close());
  const url='http://127.0.0.1:'+port;
  const html=await fetch(url).then(r=>r.text());
  assert.match(html,/id="analyticsSession"/);assert.match(html,/id="analyticsSave"/);
  for(const script of ['analytics-panel.js','session-analytics.js'])assert.equal((await fetch(url+'/'+script)).status,200);
  assert.equal((await fetch(url+'/analytics-v1.json')).status,404);
});
test('actual monitoring loop records the received result exactly once and ignores a closed run',async()=>{
  const run={closed:false,sequence:0,session:'demo',analytics:new A.Session(randomUUID(),Date.now(),0)};
  const element={videoWidth:640,videoHeight:360,getContext(){return {drawImage(){},clearRect(){}};}};
  const context={cameraRun:run,$:()=>element,set(){},document:{createElement:()=>element},performance:{now:()=>1000},
    reusablePair:()=>null,jpeg:async()=>new Blob(['frame']),upload:async()=>({state:'drowsy',observation_stale:false,inference_time_ms:25,event:null}),
    alertPolicy:{observe(){}},updateWarning(){},cameraState(){},drawDetections(){},lastObservationAt:0,wait:async()=>{run.closed=true;}};
  vm.createContext(context);vm.runInContext(loop,context);
  await vm.runInContext('monitorLoop(cameraRun)',context);
  assert.equal(run.analytics.snapshot(1000).totals.drowsy,1);
  await vm.runInContext('monitorLoop(cameraRun)',context);
  assert.equal(run.analytics.snapshot(1000).totals.drowsy,1);
  run.closed=false;context.upload=async()=>{throw new Error('service unavailable')};
  await assert.rejects(vm.runInContext('monitorLoop(cameraRun)',context));
  assert.equal(run.analytics.snapshot(1000).totals.failed,1);
});
test('actual warning hook counts activation and scheduled chime without counting mute or repeated polls',()=>{
  const analytics=new A.Session(randomUUID(),Date.now(),0);let result={active:true,beep:true},play=true;
  const context={cameraRun:{analytics},performance:{now:()=>1000},alertPolicy:{tick:()=>result},
    canPlay:()=>play,playChime:()=>play,warningActive:false,warningCycles:0,$:()=>({dataset:{}}),set(){},log(){},stopSound(){},updateSoundStatus(){}};
  vm.createContext(context);vm.runInContext(warning,context);vm.runInContext('updateWarning()',context);
  result={active:true,beep:false};vm.runInContext('updateWarning()',context);
  result={active:true,beep:true};play=false;vm.runInContext('updateWarning()',context);
  result={active:false,beep:false};vm.runInContext('updateWarning()',context);
  assert.equal(analytics.snapshot(1000).totals.warningEpisodes,1);assert.equal(analytics.snapshot(1000).totals.warningCycles,1);
});
test('panel supports live display, history save/reload, chart inspection and two CSV exports with a DOM fixture',async()=>{
  let history=[],now=0,downloads=[];
  const source=fs.readFileSync(require.resolve('../dashboard/analytics-panel.js'),'utf8');
  function mount(){
    const elements=new Map();
    const ctx=new Proxy({},{get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>(o[k]=v,true)});
    class Element{
      constructor(){this.children=[];this.handlers={};this.dataset={};this.style={};this.value='';this.textContent='';this.open=false;this.disabled=false;}
      addEventListener(e,fn){this.handlers[e]=fn;}
      append(...nodes){this.children.push(...nodes);}
      replaceChildren(...nodes){this.children=nodes;}
      getContext(){return ctx;}
      getBoundingClientRect(){return {width:520,height:220,left:0};}
      click(){if(this.download)downloads.push(this.download);}
    }
    const el=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
    el('analyticsMetric').value='observations';
    const win={driveSenseHistory:{load:async()=>history,save:async value=>{history=JSON.parse(JSON.stringify(value));}},confirm:()=>true};
    let interval;
    const context={DriveSenseAnalytics:A,window:win,document:{getElementById:el,createElement:()=>new Element(),createTextNode:x=>x},
      performance:{now:()=>now},crypto:{randomUUID},Option:class{constructor(text,value){this.text=text;this.value=value;}},
      Blob,URL:{createObjectURL:()=> 'blob:demo',revokeObjectURL(){}},setTimeout(){},setInterval(fn){interval=fn;},console};
    vm.createContext(context);vm.runInContext(source,context);
    return {el,win,interval};
  }
  const settled=()=>new Promise(resolve=>setImmediate(resolve));
  const f=mount();await settled();
  const run=f.win.DriveSenseAnalyticsPanel.start();now=1000;
  run.observe({state:'drowsy',observation_stale:false,inference_time_ms:45},now);
  run.warning(true,now);run.cycle(now,true);run.fusion('closure',true,now);run.orientation('deviation',true,now);run.orientation('neutral',false,now);f.win.DriveSenseAnalyticsPanel.voice(true);f.interval();
  assert.equal(f.el('analyticsDrowsy').textContent,'100.0%');assert.equal(f.el('analyticsSave').disabled,true);
  now=2000;f.win.DriveSenseAnalyticsPanel.finish(run,'stopped');
  assert.equal(f.el('analyticsState').textContent,'Completed');assert.equal(f.el('analyticsSave').disabled,false);
  f.el('analyticsChart').handlers.click({clientX:200});assert.match(f.el('analyticsInspect').textContent,/1 drowsy/);
  f.el('analyticsMetric').value='orientation';f.el('analyticsMetric').handlers.change();
  f.el('analyticsChart').handlers.click({clientX:200});
  assert.match(f.el('analyticsInspect').textContent,/1 deviation.*1 sustained episodes/);
  assert.match(f.el('analyticsOrientation').textContent,/1 within reference.*1 deviation/);
  f.el('analyticsMetric').value='fusion';f.el('analyticsMetric').handlers.change();
  f.el('analyticsChart').handlers.click({clientX:200});
  assert.match(f.el('analyticsInspect').textContent,/1 closure.*1 adaptive chimes/);
  assert.match(f.el('analyticsFusion').textContent,/1 closure agreement/);
  assert.match(f.el('analyticsAdaptive').textContent,/1 paired sustained pose contexts/);
  f.el('analyticsTable').open=true;f.el('analyticsTable').handlers.toggle();assert.equal(f.el('analyticsRows').children.length,1);
  f.el('analyticsSave').handlers.click();await settled();
  assert.equal(history.length,1);assert.equal(f.el('analyticsSave').disabled,true);
  f.el('analyticsSummary').handlers.click();f.el('analyticsTimeline').handlers.click();
  assert.equal(downloads.length,2);assert.match(downloads[0],/-summary.csv$/);assert.match(downloads[1],/-timeline.csv$/);
  const next=mount();await settled();
  assert.equal(next.el('analyticsState').textContent,'Completed');assert.equal(next.el('analyticsDrowsy').textContent,'100.0%');
  next.el('analyticsDelete').handlers.click();await settled();assert.equal(history.length,0);
  const {orientationAvailable,...legacy}=run.snapshot(now);
  legacy.version=1;legacy.bins=legacy.bins.map(b=>Object.fromEntries(Object.entries(b).filter(([k])=>!k.startsWith('orientation'))));
  history=[legacy];
  const prior=mount();await settled();assert.match(prior.el('analyticsOrientation').textContent,/Not recorded/);
  prior.el('analyticsMetric').value='orientation';prior.el('analyticsMetric').handlers.change();
  prior.el('analyticsChart').handlers.click({clientX:200});
  assert.equal(prior.el('analyticsInspect').textContent,'Orientation not recorded');
  prior.el('analyticsMetric').value='fusion';prior.el('analyticsMetric').handlers.change();
  prior.el('analyticsChart').handlers.click({clientX:200});
  assert.equal(prior.el('analyticsInspect').textContent,'Fusion not recorded');
  assert.match(prior.el('analyticsFusion').textContent,/Not recorded/);
});
test('actual warning hook schedules adaptive chimes only as requested, never while muted or cleared',()=>{
  const {AlertPolicy}=require('../dashboard/alert-policy');
  const p=new AlertPolicy(),analytics=new A.Session(randomUUID(),Date.now(),0);
  let now=100,adaptive=true,enabled=true,plays=0;
  p.observe({state:'drowsy',observation_stale:false,observation_age_seconds:0,consecutive_drowsy:3},now);
  const context={cameraRun:{analytics,fusion:{}},performance:{now:()=>now},alertPolicy:p,
    fusionView:()=>({adaptive,repeatMs:adaptive?2000:3000}),showEvidenceFusion(){},
    canPlay:()=>enabled,playChime:()=>{plays++;return true;},warningActive:false,warningCycles:0,
    $:()=>({dataset:{}}),set(){},log(){},stopSound(){},updateSoundStatus(){}};
  vm.createContext(context);vm.runInContext(warning,context);const tick=()=>vm.runInContext('updateWarning()',context);
  tick();now=2099;tick();now=2100;tick();assert.equal(plays,2);
  adaptive=false;now=4100;tick();assert.equal(plays,2);now=5100;tick();assert.equal(plays,3);
  enabled=false;now=8100;tick();assert.equal(plays,3);
  p.observe({state:'awake',observation_stale:false,observation_age_seconds:0,consecutive_drowsy:0},8200);
  now=8200;enabled=true;adaptive=true;tick();assert.equal(plays,3);
  const t=analytics.snapshot(8300).totals;assert.equal(t.warningEpisodes,1);assert.equal(t.warningCycles,3);assert.equal(t.adaptiveChimes,2);
});
