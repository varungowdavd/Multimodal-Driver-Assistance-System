'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const M=require('../dashboard/evidence-fusion'),{AlertPolicy}=require('../dashboard/alert-policy'),A=require('../dashboard/session-analytics');
const NOW=1000;
const ctx={active:true,warning:true,features:true,epoch:2,version:3,orientationGeneration:4,reference:true,optIn:true};
const result=(state='drowsy',extra={})=>({ok:true,state,observation_stale:false,observation_age_seconds:.1,consecutive_drowsy:state==='drowsy'?3:0,...extra});
const pair=(extra={})=>({time:800,epoch:2,version:3,orientation:{state:'sustained',generation:4},blob:Buffer.from('private jpeg'),...extra});
const evidence=(state='aligned_closure',extra={})=>({state,label:'drowsy',confidence:.91,ear:.12,closure:1.2,time:800,...extra});
const capture=(r=result(),e=evidence(),p=pair())=>M.capture(r,e,p,NOW);
const evaluate=(s=capture(),now=NOW,c=ctx)=>M.evaluate(s,now,c);
test('fresh associated closure agreement can shorten only an existing fatigue warning with explicit opt-in',()=>{
  const v=evaluate();assert.equal(v.category,'closure');assert.equal(v.orientation,'sustained');
  assert.equal(v.repeatMs,2000);assert.equal(v.adaptive,true);assert.equal(v.warning,true);assert.equal(v.related,true);
  assert.equal(evaluate(capture(),NOW,{...ctx,optIn:false}).repeatMs,3000);
  const early=evaluate(capture(),NOW,{...ctx,warning:false});assert.equal(early.warning,false);assert.equal(early.repeatMs,3000);assert.equal(early.adaptive,false);
});
test('open-eye agreement is not a safety state and never triggers adaptive audio',()=>{
  const s=capture(result('awake'),evidence('aligned_open',{label:'awake',ear:.28,closure:0}));
  const v=evaluate(s,NOW,{...ctx,warning:false});
  assert.equal(v.category,'open');assert.equal(v.orientation,'sustained');assert.equal(v.adaptive,false);
  assert.match(v.message,/not a safety assessment/);
});
test('mixed evidence does not suppress baseline warning or enable faster cadence',()=>{
  const v=evaluate(capture(result(),evidence('mixed',{ear:.25,closure:0})));
  assert.equal(v.category,'mixed');assert.equal(v.warning,true);assert.equal(v.repeatMs,3000);
  assert.match(v.message,/remains active/);
});
test('stale, invalid, unknown or missing YOLO age never supplies a valid joined result',()=>{
  for(const r of [result('unknown'),result('drowsy',{observation_stale:true}),result('drowsy',{observation_age_seconds:NaN}),result('drowsy',{observation_age_seconds:-1}),result('drowsy',{observation_age_seconds:10.01})]){
    const v=evaluate(capture(r),NOW,{...ctx,warning:false});
    assert.equal(v.category,'unknown');assert.equal(v.adaptive,false);assert.equal(v.related,false);
  }
});
test('missing, mismatched, weak or inconsistent comparison falls back to original model',()=>{
  for(const [e,p] of [
    [null,pair()], [evidence(),null],[evidence('aligned_closure',{time:799}),pair()],
    [evidence('aligned_closure',{confidence:.59}),pair()],[evidence('aligned_closure',{label:'awake'}),pair()],
    [evidence('aligned_closure',{closure:.2}),pair()],[evidence('aligned_closure',{ear:.25}),pair()],
    [evidence('unknown'),pair()],[evidence(),pair({time:1200})]
  ]){
    const v=evaluate(capture(result(),e,p));assert.equal(v.category,'baseline');assert.equal(v.repeatMs,3000);assert.equal(v.warning,true);
  }
});
test('joined evidence expires earlier than baseline; no adaptive cadence from old pair',()=>{
  const s=capture();
  assert.equal(evaluate(s,3300).adaptive,true); // exact age 2500 ms
  const expired=evaluate(s,3301);assert.equal(expired.category,'baseline');assert.equal(expired.orientation,'unknown');assert.equal(expired.repeatMs,3000);
  assert.equal(evaluate(s,11001,{...ctx,warning:false}).category,'unknown');
});
test('source age is also bounded, even with a recently reused exact frame',()=>{
  const v=evaluate(capture(result('drowsy',{observation_age_seconds:2.6})));
  assert.equal(v.category,'baseline');assert.equal(v.repeatMs,3000);
});
test('feature disable, invalidated tracker or changed feature epoch immediately reverts to baseline',()=>{
  const s=capture();
  for(const c of [{...ctx,features:false},{...ctx,epoch:99},{...ctx,version:99}]){
    const v=evaluate(s,NOW,c);assert.equal(v.category,'baseline');assert.equal(v.warning,true);assert.equal(v.adaptive,false);
  }
});
test('paired pose is contextual and disappears after calibration reset or loss',()=>{
  const s=capture();
  for(const c of [{...ctx,reference:false},{...ctx,orientationGeneration:5}]){
    const v=evaluate(s,NOW,c);assert.equal(v.orientation,'unknown');assert.equal(v.category,'closure');assert.equal(v.adaptive,true);
  }
  const v=evaluate(capture(result('awake'),evidence('mixed',{label:'awake'})),NOW,{...ctx,warning:false});
  assert.equal(v.orientation,'sustained');assert.equal(v.warning,false);assert.equal(v.adaptive,false);
});
test('inactive state never displays a stale warning, even if an old snapshot is passed',()=>{
  const v=evaluate(capture(),NOW,{...ctx,active:false});assert.equal(v.tone,'inactive');assert.equal(v.warning,false);assert.equal(v.repeatMs,3000);assert.equal(v.related,false);
});
test('fusion snapshots contain only scalar evidence and no JPEG or raw pose',()=>{
  const s=capture(result('drowsy',{landmarks:['private']}),evidence(),pair({metrics:{pose:[1,2,3]},orientation:{state:'sustained',generation:4,reference:[1,2,3]}}));
  assert.equal(s.exact.category,'closure');
  for(const word of ['private','blob','landmarks','metrics','reference'])assert.ok(!JSON.stringify(s).includes(word));
  assert.deepEqual(s.exact.orientation,{state:'sustained',generation:4});
});
test('adaptive cadence remains bounded to the existing trigger with two allowed intervals',()=>{
  const p=new AlertPolicy();p.observe(result('drowsy',{observation_age_seconds:0,consecutive_drowsy:2}),0);
  assert.deepEqual(p.tick(0,true,2000),{active:false,beep:false});
  p.observe(result('drowsy',{observation_age_seconds:0}),100);
  assert.equal(p.tick(100,true,2000).beep,true);
  assert.equal(p.tick(2099,true,2000).beep,false);
  assert.equal(p.tick(2100,true,2000).beep,true);
  assert.equal(p.tick(4100,true,3000).beep,false);assert.equal(p.tick(5100,true,3000).beep,true);
  assert.equal(p.tick(5101,true,1).beep,false); // malformed cadence uses standard
  assert.equal(p.tick(5200,false,2000).beep,false);assert.equal(p.isActive(5200),true);
  p.observe(result('awake',{observation_age_seconds:0}),5300);
  assert.deepEqual(p.tick(5300,true,2000),{active:false,beep:false});
});
test('fusion report categories are disjoint sample counts and adaptive chimes are a subset',()=>{
  const s=new A.Session(randomUUID(),Date.now(),0);
  for(const [category,pose] of [['closure',true],['mixed',true],['baseline',true],['open',false],['unknown',true]]){
    s.observe(result(),10);s.fusion(category,pose,10);
  }
  s.warning(true,10);s.cycle(10,true);s.cycle(10,false);s.warning(false,10);s.cycle(10,true);
  const v=s.finish(100),t=v.totals;
  assert.deepEqual([t.fusionClosure,t.fusionMixed,t.fusionBaseline,t.fusionOpen,t.fusionUnknown,t.fusionOrientationContext],[1,1,1,1,1,2]);
  assert.equal(t.adaptiveChimes,1);assert.equal(t.warningCycles,2);assert.equal(A.samples(t),5);
  assert.deepEqual(A.normalize(v),v);
  assert.equal(A.normalize({...v,bins:[{...v.bins[0],adaptiveChimes:3}]}),null);
  assert.equal(A.normalize({...v,bins:[{...v.bins[0],fusionClosure:10}]}),null);
  assert.match(A.summaryCSV(v),/"fusion_supported"/);assert.match(A.timelineCSV(v),/"adaptiveChimes"/);
});
test('Phase 12 stored sessions migrate without losing orientation counts; fusion columns remain blank',()=>{
  const s=new A.Session(randomUUID(),Date.now(),0);s.observe(result(),10);s.orientation('deviation',true,10);
  const v=s.finish(100),legacy={...v,version:2};
  const strip=b=>Object.fromEntries(Object.entries(b).filter(([k])=>!k.startsWith('fusion')&&k!=='adaptiveChimes'));
  delete legacy.fusionAvailable;legacy.bins=legacy.bins.map(strip);legacy.totals=strip(legacy.totals);
  const n=A.normalize(legacy);assert.equal(n.version,3);assert.equal(n.orientationAvailable,true);assert.equal(n.fusionAvailable,false);assert.equal(n.totals.orientationEpisodes,1);assert.equal(n.totals.drowsy,1);
  const [h,row]=A.summaryCSV(n).trim().split('\r\n').map(r=>r.split(','));
  assert.equal(row[h.indexOf('"fusionClosure"')],'""');assert.equal(row[h.indexOf('"fusion_supported"')],'"false"');
  assert.deepEqual(A.normalize(n),n);
});
test('gateway serves fusion module and cockpit controls',async t=>{
  const {createDashboardServer}=require('../dashboard-server');const server=createDashboardServer(),port=await server.start(0);t.after(()=>server.close());
  const url='http://127.0.0.1:'+port;const html=await fetch(url).then(r=>r.text());
  assert.match(html,/id="adaptiveWarning" disabled/);assert.match(html,/id="evidenceFusion"/);assert.match(html,/value="fusion">Evidence fusion/);
  assert.equal((await fetch(url+'/evidence-fusion.js')).status,200);
});
