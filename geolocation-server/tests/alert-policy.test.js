'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {AlertPolicy,REPEAT_MS,MAX_AGE_MS}=require('../dashboard/alert-policy');
const observation=(state='drowsy',streak=3,age=0)=>({state,consecutive_drowsy:streak,observation_stale:false,observation_age_seconds:age});
test('only three fresh consecutive drowsy observations activate sound',()=>{
  const p=new AlertPolicy();
  p.observe(observation('drowsy',1),0);assert.deepEqual(p.tick(0),{active:false,beep:false});
  p.observe(observation('drowsy',2),1000);assert.equal(p.tick(1000).beep,false);
  p.observe(observation('drowsy',3),2000);assert.deepEqual(p.tick(2000),{active:true,beep:true});
});
test('fresh continuous drowsiness repeats on interval without new server event',()=>{
  const p=new AlertPolicy();p.observe(observation(),0);assert.equal(p.tick(0).beep,true);
  p.observe(observation(),1000);assert.equal(p.tick(REPEAT_MS-1).beep,false);
  p.observe(observation(),REPEAT_MS);assert.equal(p.tick(REPEAT_MS).beep,true);
  p.observe(observation(),REPEAT_MS*2);assert.equal(p.tick(REPEAT_MS*2).beep,true);
});
test('awake and unknown stop repeating immediately and a new streak can rearm',()=>{
  const p=new AlertPolicy();p.observe(observation(),0);p.tick(0);
  for(const s of ['awake','unknown']){p.observe(observation(s,0),1000);assert.deepEqual(p.tick(1000),{active:false,beep:false});}
  p.observe(observation(),2000);assert.equal(p.tick(2000).beep,true);
});
test('stale or missing observation stops automatic warning',()=>{
  const p=new AlertPolicy();p.observe(observation(),0);p.tick(0);
  assert.deepEqual(p.tick(MAX_AGE_MS+1),{active:false,beep:false});
  p.observe({...observation(),observation_stale:true},20000);assert.equal(p.tick(20000).active,false);
  p.observe({state:'drowsy',consecutive_drowsy:3},20000);assert.equal(p.tick(20000).active,false);
});
test('source observation age is included in expiry',()=>{
  const p=new AlertPolicy();p.observe(observation('drowsy',3,9),10000);
  assert.equal(p.tick(10000).active,true);assert.equal(p.tick(11001).active,false);
});
test('muting retains visual warning, unmuting can resume; reset stops',()=>{
  const p=new AlertPolicy();p.observe(observation(),0);
  assert.deepEqual(p.tick(0,false),{active:true,beep:false});assert.equal(p.tick(10,true).beep,true);
  p.reset();assert.deepEqual(p.tick(11),{active:false,beep:false});
});
