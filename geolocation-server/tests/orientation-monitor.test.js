'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {CONFIG:C,rotation,distance,Monitor}=require('../dashboard/orientation-monitor');
const A=require('../dashboard/session-analytics');
const NEUTRAL=[10,-5,4],TURN=[10,35,4];
const obs=(m,t,pose=NEUTRAL,delay=10)=>m.observe(t,t+delay,pose);
const calibrate=(m,start=1000,pose=NEUTRAL)=>{
  m.begin(start);
  for(let i=0;i<=5;i++)obs(m,start+i*400,pose);
  assert.equal(m.snapshot().hasReference,true);
  return start+2000;
};
const near=(actual,expected,tolerance=1e-4)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} not near ${expected}`);
test('rotation metric handles Euler wrap and arbitrary neutral orientation',()=>{
  near(distance(rotation([179,0,0]),rotation([-179,0,0])),2);
  near(distance(rotation([0,0,0]),rotation([0,45,0])),45);
  near(distance(rotation(NEUTRAL),rotation(TURN)),40);
  for(const p of [null,[1,2],[Infinity,0,0],[0,100,0],[181,0,0],['0',0,0]])assert.equal(rotation(p),null);
});
test('does not calibrate automatically, ignores frames captured before explicit consent',()=>{
  const m=new Monitor();assert.equal(obs(m,100).sample,null);
  assert.equal(m.snapshot().state,'idle');m.begin(1000);
  assert.equal(obs(m,900).view.progress,0);assert.equal(m.snapshot().state,'calibrating');
  for(let i=0;i<5;i++)obs(m,1000+i*400);
  assert.equal(m.snapshot().hasReference,false);
  assert.equal(obs(m,3000).sample,null);
  assert.equal(m.snapshot().state,'neutral');assert.equal(m.snapshot().progress,1);
});
test('calibration restarts on unstable pose, interruption or missing face',()=>{
  const m=new Monitor();m.begin(1000);obs(m,1000);obs(m,1400);
  obs(m,1800,TURN);assert.equal(m.snapshot().progress,0);
  obs(m,2200,TURN);obs(m,2600,null);assert.equal(m.snapshot().progress,0);
  obs(m,3000);obs(m,4100);assert.equal(m.snapshot().progress,0);
  for(let t=4500;t<=6100;t+=400)obs(m,t);
  assert.equal(m.snapshot().hasReference,true);
});
test('calibration times out without manufacturing samples',()=>{
  const m=new Monitor();m.begin(1000);obs(m,1000);
  assert.equal(m.tick(3000).progress,0);
  const v=m.tick(1000+C.calibrationTimeoutMs);
  assert.equal(v.state,'idle');assert.equal(v.hasReference,false);assert.match(v.reason,/timed out/);
});
test('short deviation does not produce an episode and returning to reference clears timer',()=>{
  const m=new Monitor();const end=calibrate(m);
  assert.equal(obs(m,end+400,TURN).view.state,'deviation');
  assert.equal(obs(m,end+800,TURN).event,false);
  assert.equal(obs(m,end+1200,NEUTRAL).view.state,'neutral');
  assert.equal(m.snapshot().episodes,0);assert.equal(m.snapshot().durationMs,0);
});
test('sustained deviation produces one event only after 2s of consecutive fresh captures',()=>{
  const m=new Monitor();const end=calibrate(m);let count=0;
  for(let i=1;i<=8;i++){const result=obs(m,end+i*400,TURN);if(i<6)assert.equal(result.event,false);count+=Number(result.event);}
  assert.equal(count,1);assert.equal(m.snapshot().state,'sustained');assert.equal(m.snapshot().durationMs,2800);assert.equal(m.snapshot().episodes,1);
});
test('hysteresis preserves active deviation at intermediate angles and rearms after return',()=>{
  const m=new Monitor();const end=calibrate(m,1000,[0,0,0]);let count=0;
  for(let i=1;i<=6;i++)count+=Number(obs(m,end+i*400,[0,30,0]).event);
  assert.equal(m.snapshot().episodes,1);
  assert.equal(obs(m,end+2800,[0,20,0]).view.state,'sustained');
  assert.equal(obs(m,end+3200,[0,10,0]).view.state,'neutral');
  assert.equal(obs(m,end+3600,[0,20,0]).view.state,'neutral');
  for(let i=10;i<=15;i++)count+=Number(obs(m,end+i*400,[0,30,0]).event);
  assert.equal(count,2);assert.equal(m.snapshot().episodes,2);
});
test('gaps, stale responses and missing or invalid pose interrupt continuous deviation',()=>{
  const m=new Monitor();const end=calibrate(m);
  obs(m,end+400,TURN);obs(m,end+800,TURN);let r=obs(m,end+1200,null);
  assert.equal(r.sample,'unknown');assert.equal(r.view.state,'unknown');assert.equal(r.view.durationMs,0);
  r=obs(m,end+1600,TURN);assert.equal(r.view.durationMs,0);
  r=obs(m,end+2800,TURN);assert.equal(r.view.durationMs,0);
  r=obs(m,end+3200,TURN,1600);assert.equal(r.sample,'unknown');assert.equal(r.event,false);
  assert.equal(m.snapshot().episodes,0);
});
test('tick expires evidence, never creates events, and prolonged absence requires new calibration',()=>{
  const m=new Monitor();const end=calibrate(m);
  obs(m,end+400,TURN);
  const v=m.tick(end+2400);assert.equal(v.state,'unknown');assert.equal(v.angle,null);assert.equal(v.episodes,0);
  assert.equal(m.tick(end+6000).hasReference,false);
  assert.equal(obs(m,end+6400,TURN).sample,null);
});
test('duplicate/out-of-order/future sample and late response cannot double count or rearm',()=>{
  const m=new Monitor();const end=calibrate(m);
  obs(m,end+400,TURN);
  for(const r of [obs(m,end+400,TURN),obs(m,end+200,TURN),m.observe(end+800,end+700,TURN),m.observe(NaN,end,TURN)]){
    assert.equal(r.sample,null);assert.equal(r.event,false);
  }
  assert.equal(m.snapshot().durationMs,0);
});
test('manual reset clears reference and continuity but preserves current-session episode count',()=>{
  const m=new Monitor();const end=calibrate(m);
  for(let i=1;i<=6;i++)obs(m,end+i*400,TURN);
  m.reset();assert.equal(m.snapshot().episodes,1);assert.equal(m.snapshot().angle,null);assert.equal(m.snapshot().state,'idle');
  assert.equal(new Monitor().snapshot().episodes,0);
});
test('orientation telemetry uses only aggregate samples and episodes, never raw pose or warning counts',()=>{
  const s=new A.Session(randomUUID(),Date.now(),0);
  s.orientation(null,false,1);s.orientation('unknown',true,10);s.orientation('neutral',true,20);
  s.orientation('deviation',false,30);s.orientation('deviation',true,40);
  const v=s.finish(100);
  assert.deepEqual([v.totals.orientationNeutral,v.totals.orientationDeviation,v.totals.orientationUnknown,v.totals.orientationEpisodes],[1,2,1,1]);
  assert.equal(v.totals.warningEpisodes,0);assert.equal(A.samples(v.totals),0);
  s.orientation('deviation',true,200);assert.deepEqual(s.snapshot(300),v);
  assert.match(A.summaryCSV(v),/"orientation_supported"/);assert.match(A.timelineCSV(v),/"orientationEpisodes"/);
  assert.equal(A.normalize({...v,bins:[{...v.bins[0],orientationEpisodes:3}]}),null);
  assert.deepEqual(A.normalize({...v,bins:[{...v.bins[0],pose:[0,0,0],reference:NEUTRAL}]}),v);
});
test('legacy Phase 11 sessions migrate with original counts and orientation marked unavailable',()=>{
  const s=new A.Session(randomUUID(),Date.now(),0);
  s.observe({state:'awake',observation_stale:false,inference_time_ms:37},50);
  const v=s.finish(500);
  const strip=b=>Object.fromEntries(Object.entries(b).filter(([key])=>!key.startsWith('orientation')));
  const old={...v,version:1,bins:v.bins.map(strip),totals:strip(v.totals)};
  delete old.orientationAvailable;
  const migrated=A.normalize(old);assert.equal(migrated.version,A.VERSION);assert.equal(migrated.orientationAvailable,false);
  assert.equal(migrated.totals.awake,1);assert.equal(A.mean(migrated.totals),37);
  const csv=A.summaryCSV(migrated).trim().split('\r\n');
  const head=csv[0].split(',');const row=csv[1].split(',');
  assert.equal(row[head.indexOf('"orientation_supported"')],'"false"');
  assert.equal(row[head.indexOf('"orientationNeutral"')],'""');assert.deepEqual(A.normalize(migrated),migrated);
});
test('loopback gateway serves orientation module and calibration controls',async t=>{
  const {createDashboardServer}=require('../dashboard-server');
  const server=createDashboardServer(),port=await server.start(0);t.after(()=>server.close());
  const base='http://127.0.0.1:'+port;
  const html=await fetch(base).then(r=>r.text());assert.match(html,/id="calibrateOrientation"/);assert.match(html,/id="orientationPanel"/);
  const script=await fetch(base+'/orientation-monitor.js');assert.equal(script.status,200);assert.match(await script.text(),/class Monitor/);
  assert.match(html,/value="orientation">Head orientation/);
});
test('entry and return threshold equality is deterministic despite floating point rotations',()=>{
  const m=new Monitor();const end=calibrate(m,1000,[0,0,0]);
  assert.equal(obs(m,end+400,[0,25,0]).view.state,'deviation');
  assert.equal(obs(m,end+800,[0,15,0]).view.state,'neutral');
});
