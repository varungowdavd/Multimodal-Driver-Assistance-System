'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const features=require('../dashboard/feature-lab'),orientation=require('../dashboard/orientation-monitor');
const script=fs.readFileSync(path.join(__dirname,'../dashboard/dashboard.js'),'utf8');
const labCode=script.slice(script.indexOf('const F=DriveSenseFeatures;'),script.indexOf('function drawDetections('));
const loopCode=script.slice(script.indexOf('async function monitorLoop('),script.indexOf("$('startCamera').addEventListener"));
function fixture(){
  let now=1000,uploaded=null,posted=null,detected=0,pose=[1,2,3],faceCount=1;const events=[];
  const elements=new Map();
  const draw={setTransform(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fillText(){},drawImage(){},clearRect(){}};
  function element(id){
    if(!elements.has(id))elements.set(id,{id,checked:true,dataset:{},textContent:'',style:{},width:0,height:0,videoWidth:640,videoHeight:360,
      getContext(){return draw;},getBoundingClientRect(){return {width:300,height:160}},setAttribute(){},handlers:{},addEventListener(name,fn){this.handlers[name]=fn;}});
    return elements.get(id);
  }
  const run={closed:false,session:'sample',sequence:0,lab:null};
  const context={DriveSenseFeatures:features,DriveSenseOrientation:orientation,DriveSenseFusion:require("../dashboard/evidence-fusion"),$:element,set:(id,value)=>element(id).textContent=String(value),
    performance:{now:()=>now},devicePixelRatio:1,document:{createElement:()=>element(Symbol())},
    healthState:{features:true},cameraRun:run,request:async(url,opts)=>{
      posted=opts.body;assert.equal(url,'/api/features/observe');
      return {ok:true,face_count:faceCount,image_shape:{width:640,height:360},features:{ear:.12,mar:.4,face_box:[100,40,400,300],pose}};
    },jpeg:async()=>new Blob(['exact-frame'],{type:'image/jpeg'}),
    wait:async()=>{run.closed=true;},setInterval(){},alertPolicy:{observe(){detected++}},updateWarning(){},
    cameraState(){},drawDetections(){},log(...args){events.push(args);},geoRun:null,lastObservationAt:0,
    upload:async(url,blob)=>{uploaded=blob;return {ok:true,state:'awake',observation_stale:false,observation_age_seconds:0,consecutive_drowsy:0,inference_time_ms:20,
      image_shape:{width:640,height:360},detections:[{class_name:'awake',confidence:.9,bbox:{x1:110,y1:60,x2:330,y2:260}}]}},
    console};
  vm.createContext(context);
  vm.runInContext(labCode+loopCode+';cameraRun.lab=newLab();',context);
  return {run,context,element,get posted(){return posted},get uploaded(){return uploaded},get detected(){return detected},advance(n){now+=n},setPose(value,count=1){pose=value;faceCount=count;},events};
}
test('feature loop and YOLO monitoring reuse one exact JPEG and preserve baseline observation',async()=>{
  const f=fixture();
  await vm.runInContext('featureLoop(cameraRun)',f.context);
  assert.equal(f.element('earValue').textContent,'0.120');
  f.run.closed=false;f.advance(50);
  await vm.runInContext('monitorLoop(cameraRun)',f.context);
  assert.equal(f.posted,f.uploaded);assert.equal(f.detected,1);
  assert.equal(f.element('fusionState').textContent,'Mixed evidence');
});
test('disabled or missing feature service does not block YOLO and cannot create a paired result',async()=>{
  const f=fixture();f.element('featureEnabled').checked=false;
  await vm.runInContext('featureLoop(cameraRun)',f.context);
  assert.equal(f.posted,null);
  f.run.closed=false;
  await vm.runInContext('monitorLoop(cameraRun)',f.context);
  assert.ok(f.uploaded);assert.equal(f.detected,1);
});
test('calibration and sustained head-orientation event run through the actual feature loop and analytics',async()=>{
  const f=fixture(),A=require('../dashboard/session-analytics'),{randomUUID}=require('node:crypto');
  f.run.analytics=new A.Session(randomUUID(),Date.now(),1000);
  f.element('calibrateOrientation').handlers.click();
  async function sample(){f.run.closed=false;await vm.runInContext('featureLoop(cameraRun)',f.context);f.advance(400);}
  for(let i=0;i<6;i++)await sample();
  assert.equal(f.element('orientationState').textContent,'Within reference');
  f.setPose([1,42,3]);
  for(let i=0;i<7;i++)await sample();
  assert.equal(f.element('orientationState').textContent,'Sustained deviation');
  assert.equal(f.element('orientationEpisodes').textContent,'1');
  assert.equal(f.events.filter(e=>e[0]==='Head-orientation deviation').length,1);
  const t=f.run.analytics.snapshot(10000).totals;assert.equal(t.orientationEpisodes,1);assert.equal(t.orientationDeviation,7);assert.equal(t.warningEpisodes,0);
  f.setPose([1,42,3],2);await sample();
  assert.equal(f.element('orientationState').textContent,'Unknown');
  assert.equal(f.element('orientationAngle').textContent,'—');
  assert.equal(f.run.analytics.snapshot(11000).totals.orientationUnknown,1);
  f.element('featureEnabled').checked=false;f.run.closed=false;f.element('featureEnabled').handlers.change();
  assert.equal(f.element('orientationState').textContent,'Inactive');
  assert.equal(f.run.lab.orientation.snapshot().hasReference,false);
});
test('actual paired JPEG integrates sustained pose and eye closure into opt-in cadence; disabling analysis preserves warning',async()=>{
  const f=fixture(),A=require('../dashboard/session-analytics'),{AlertPolicy}=require('../dashboard/alert-policy'),{randomUUID}=require('node:crypto');
  f.run.fusion={sample:null};f.run.analytics=new A.Session(randomUUID(),Date.now(),1000);
  f.context.alertPolicy=new AlertPolicy();
  f.context.updateWarning=()=>vm.runInContext('showEvidenceFusion(fusionView(cameraRun,performance.now()))',f.context);
  f.element('adaptiveWarning').checked=true;
  f.element('calibrateOrientation').handlers.click();
  async function sample(){f.run.closed=false;await vm.runInContext('featureLoop(cameraRun)',f.context);f.advance(400);}
  for(let i=0;i<6;i++)await sample();
  f.setPose([1,42,3]);for(let i=0;i<6;i++)await sample();
  f.context.upload=async()=>({ok:true,state:'drowsy',observation_stale:false,observation_age_seconds:0,consecutive_drowsy:3,inference_time_ms:30,
    image_shape:{width:640,height:360},detections:[{class_name:'drowsy',confidence:.92,bbox:{x1:110,y1:60,x2:330,y2:260}}]});
  f.run.closed=false;await vm.runInContext('monitorLoop(cameraRun)',f.context);
  assert.equal(f.element('evidenceTitle').textContent,'Corroborated fatigue warning');
  assert.equal(f.element('evidenceCadence').textContent,'Adaptive · 2 s');assert.equal(f.element('evidencePose').textContent,'Sustained deviation');
  let t=f.run.analytics.snapshot(10000).totals;assert.equal(t.fusionClosure,1);assert.equal(t.fusionOrientationContext,1);
  f.run.closed=false;f.element('featureEnabled').checked=false;f.element('featureEnabled').handlers.change();
  f.context.updateWarning();
  assert.equal(f.element('evidenceTitle').textContent,'Baseline fatigue warning');assert.equal(f.element('evidenceCadence').textContent,'Standard · 3 s');
  assert.equal(f.element('evidencePose').textContent,'Unknown');
  t=f.run.analytics.snapshot(10000).totals;assert.equal(t.fusionClosure,1); // timer/review does not count extra samples
});
