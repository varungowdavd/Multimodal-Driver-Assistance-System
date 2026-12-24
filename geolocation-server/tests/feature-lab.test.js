'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validate,Tracker,compare}=require('../dashboard/feature-lab');
const raw={ok:true,face_count:1,image_shape:{width:640,height:360},features:{ear:.12,mar:.55,face_box:[100,50,350,280],pose:[1,2,3]}};
test('validates shape, single face, numbers and bounds',()=>{
  assert.equal(validate(raw,640,360).ear,.12);assert.equal(validate({...raw,face_count:2},640,360),null);
  assert.equal(validate(raw,640,480),null);assert.equal(validate({...raw,features:{...raw.features,ear:NaN}},640,360),null);
});
test('tracks duration using capture times and resets on missing or gaps',()=>{
  const t=new Tracker(),f=validate(raw,640,360);
  for(let n=0;n<1000;n+=200)t.observe(n,f);
  assert.equal(t.observe(1000,f).eyeSeconds,1);
  assert.equal(t.observe(1200,null),null);
  assert.equal(t.observe(1400,f).eyeSeconds,0);assert.equal(t.observe(2200,f).eyeSeconds,0);
});
test('counts completed candidates and expires old count',()=>{
  const t=new Tracker(),f=validate(raw,640,360),open={...f,ear:.3,mar:.1};
  t.observe(0,f);assert.equal(t.observe(200,open).blinkCount,1);
  for(const n of [400,600,800,1000,1200,1400])t.observe(n,f);
  assert.equal(t.observe(1600,open).mouthCount,1);
  assert.equal(t.observe(65000,open).blinkCount,0);
});
const pair={time:1000,width:640,height:360,version:2,metrics:{...validate(raw,640,360),eyeSeconds:1}};
const prediction={ok:true,observation_stale:false,image_shape:{width:640,height:360},detections:[{confidence:.9,class_name:'drowsy',bbox:{x1:110,y1:60,x2:330,y2:260}}]};
test('fusion compares fresh exact frame with closure, reports disagreement',()=>{
  assert.equal(compare(pair,prediction,1200,2).state,'aligned_closure');
  assert.equal(compare({...pair,metrics:{...pair.metrics,eyeSeconds:0}},prediction,1200,2).state,'mixed');
});
test('expired, wrong generation, ambiguous, wrong face or dimensions are unknown',()=>{
  assert.equal(compare(pair,prediction,7000,2).state,'unknown');
  assert.equal(compare(pair,prediction,1200,3).state,'unknown');
  assert.equal(compare(pair,{...prediction,image_shape:{width:640,height:480}},1200,2).state,'unknown');
  assert.equal(compare(pair,{...prediction,detections:[...prediction.detections,...prediction.detections]},1200,2).state,'unknown');
  assert.equal(compare(pair,{...prediction,detections:[{...prediction.detections[0],bbox:{x1:410,y1:10,x2:510,y2:100}}]},1200,2).state,'unknown');
});
