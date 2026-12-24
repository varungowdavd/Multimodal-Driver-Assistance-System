'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const A=require('../dashboard/session-analytics');
const make=()=>new A.Session(randomUUID(),Date.now(),1000);
test('fresh returned model samples, stale and unrecognized states, and failed requests stay distinct',()=>{
  const s=make();
  s.observe({state:'awake',observation_stale:false,inference_time_ms:30},1100);
  s.observe({state:'drowsy',observation_stale:false,event:{id:'event'},inference_time_ms:50},1200);
  s.observe({state:'awake',observation_stale:true,inference_time_ms:40},1300);
  s.observe({state:'awake',inference_time_ms:-1},1400);
  s.observe({state:'other',observation_stale:false},1500);
  s.fail(1600);
  const v=s.finish(2000);
  assert.equal(A.samples(v.totals),5);
  assert.deepEqual([v.totals.awake,v.totals.drowsy,v.totals.unknown,v.totals.failed],[1,1,3,1]);
  assert.equal(v.totals.fatigueEvents,1);assert.equal(A.mean(v.totals),40);assert.equal(v.totals.latencyMax,50);
  assert.equal(v.elapsedMs,1000);
});
test('warning episodes count rising edges; automatic chimes only count while active',()=>{
  const s=make();s.cycle(1001);s.warning(true,1100);s.warning(true,1200);s.cycle(1300);s.cycle(1400);
  s.warning(false,1500);s.cycle(1600);s.warning(true,1700);s.cycle(1800);
  const t=s.finish(1900).totals;assert.equal(t.warningEpisodes,2);assert.equal(t.warningCycles,3);
});
test('a closed session cannot collect later results, receipts or chimes',()=>{
  const s=make();s.voice(true,1100);s.voice(false,1200);s.receipt(1300);const saved=s.finish(1400,'disconnected');
  s.observe({state:'awake',observation_stale:false},1500);s.voice(true,1600);s.receipt(1700);s.warning(true,1800);s.cycle(1900);
  assert.deepEqual(s.snapshot(5000),saved);assert.equal(saved.totals.voiceAccepted,1);assert.equal(saved.totals.voiceRejected,1);assert.equal(saved.totals.syntheticReceipts,1);
});
test('coarsens long sessions while preserving all counts, latency and elapsed time',()=>{
  const s=make();for(let i=0;i<500;i++)s.observe({state:'awake',observation_stale:false,inference_time_ms:20+i%2},1000+i*30000);
  const v=s.finish(1000+500*30000);
  assert.equal(v.totals.awake,500);assert.equal(A.mean(v.totals),20.5);assert.equal(v.totals.latencyMax,21);
  assert.ok(v.bins.length<=120);assert.equal(v.binMs,240000);assert.deepEqual(A.normalize(v),v);
});
test('snapshot does not leak mutable internals and a fresh session has independent counts',()=>{
  const s=make();s.voice(true,1100);const v=s.snapshot(1200);v.bins[0].voiceAccepted=99;
  assert.equal(s.snapshot(1300).totals.voiceAccepted,1);assert.equal(make().snapshot(1300).totals.voiceAccepted,0);
});
test('history only accepts completed snapshots, sanitizes extra data and bounds retained entries',()=>{
  const s=make();assert.throws(()=>A.addSaved([],s.snapshot(1200)));
  let saved=A.addSaved([],s.finish(1300));
  saved=A.addSaved(saved,{...saved[0],transcript:'secret',bins:[{...saved[0].bins[0],latitude:12}]});
  assert.equal(saved.length,1);assert.ok(!JSON.stringify(saved).includes('transcript'));assert.ok(!JSON.stringify(saved).includes('latitude'));
  for(let i=0;i<30;i++)saved=A.addSaved(saved,make().finish(1300));
  assert.equal(saved.length,A.MAX_SESSIONS);
});
test('malformed persisted data, inconsistent counts, and unsupported versions rejected',()=>{
  const good=make().finish(1300);
  assert.equal(A.normalize({...good,version:0}),null);
  assert.equal(A.normalize({...good,bins:[{...good.bins[0],awake:-1}]}),null);
  assert.equal(A.normalize({...good,bins:[{...good.bins[0],latencyCount:3}]}),null);
  assert.equal(A.normalize({...good,bins:[{...good.bins[0],fatigueEvents:1}]}),null);
  assert.deepEqual(A.normalizeHistory([null,good,null]),[good]);
});
test('CSV aggregate and timeline report sample counts and omit unmeasured latency',()=>{
  const s=make();s.observe({state:'drowsy',observation_stale:false,inference_time_ms:60},2000);s.voice(true,33000);
  const v=s.finish(35000);const summary=A.summaryCSV(v),timeline=A.timelineCSV(v);
  assert.match(summary,/"mean_inference_ms","max_inference_ms"/);
  assert.match(summary,/"60.00","60.00"/);
  assert.equal(summary.trim().split('\r\n').length,2);assert.equal(timeline.trim().split('\r\n').length,3);
  assert.match(timeline,/"30.000","34.000".*"",""\r\n$/);
  assert.equal(A.csvCell(' =1+1'),'"\' =1+1"');assert.equal(A.csvCell('a"b'),'"a""b"');
});
