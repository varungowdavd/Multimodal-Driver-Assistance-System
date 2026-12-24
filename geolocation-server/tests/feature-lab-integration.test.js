'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const features=require('../dashboard/feature-lab');
const script=fs.readFileSync(path.join(__dirname,'../dashboard/dashboard.js'),'utf8');
const labCode=script.slice(script.indexOf('const F=DriveSenseFeatures;'),script.indexOf('function drawDetections('));
const loopCode=script.slice(script.indexOf('async function monitorLoop('),script.indexOf("$('startCamera').addEventListener"));
function fixture(){
  let now=1000,uploaded=null,posted=null,detected=0;
  const elements=new Map();
  const draw={setTransform(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fillText(){},drawImage(){},clearRect(){}};
  function element(id){
    if(!elements.has(id))elements.set(id,{id,checked:true,dataset:{},textContent:'',style:{},width:0,height:0,videoWidth:640,videoHeight:360,
      getContext(){return draw;},getBoundingClientRect(){return {width:300,height:160}},addEventListener(){}});
    return elements.get(id);
  }
  const run={closed:false,session:'sample',sequence:0,lab:null};
  const context={DriveSenseFeatures:features,$:element,set:(id,value)=>element(id).textContent=String(value),
    performance:{now:()=>now},devicePixelRatio:1,document:{createElement:()=>element(Symbol())},
    healthState:{features:true},cameraRun:run,request:async(url,opts)=>{
      posted=opts.body;assert.equal(url,'/api/features/observe');
      return {ok:true,face_count:1,image_shape:{width:640,height:360},features:{ear:.12,mar:.4,face_box:[100,40,400,300],pose:[1,2,3]}};
    },jpeg:async()=>new Blob(['exact-frame'],{type:'image/jpeg'}),
    wait:async()=>{run.closed=true;},setInterval(){},alertPolicy:{observe(){detected++}},updateWarning(){},
    cameraState(){},drawDetections(){},log(){},geoRun:null,lastObservationAt:0,
    upload:async(url,blob)=>{uploaded=blob;return {ok:true,state:'awake',observation_stale:false,observation_age_seconds:0,consecutive_drowsy:0,inference_time_ms:20,
      image_shape:{width:640,height:360},detections:[{class_name:'awake',confidence:.9,bbox:{x1:110,y1:60,x2:330,y2:260}}]}},
    console};
  vm.createContext(context);
  vm.runInContext(labCode+loopCode+';cameraRun.lab=newLab();',context);
  return {run,context,element,get posted(){return posted},get uploaded(){return uploaded},get detected(){return detected},advance(n){now+=n}};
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
