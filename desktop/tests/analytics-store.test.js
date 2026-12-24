'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createAnalyticsStore}=require('../analytics-store');
const {Session}=require('../../geolocation-server/dashboard/session-analytics');
const fixture=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drivesense-history-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
test('desktop summary persists across new store instances and can be deleted',t=>{
  const dir=fixture(t),store=createAnalyticsStore(dir);assert.deepEqual(store.load(),[]);
  const s=new Session(randomUUID(),Date.now(),100);s.voice(true,200);const report=s.finish(500);
  store.save([report]);assert.deepEqual(createAnalyticsStore(dir).load(),[report]);
  store.save([]);assert.deepEqual(createAnalyticsStore(dir).load(),[]);
  assert.deepEqual(fs.readdirSync(dir),['analytics-v1.json']);
});
test('invalid history cannot overwrite the last valid saved data; extras are not persisted',t=>{
  const dir=fixture(t),store=createAnalyticsStore(dir);
  const s=new Session(randomUUID(),Date.now(),0).finish(100);
  store.save([{...s,transcript:'private',bins:[{...s.bins[0],gps:'private'}]}]);
  assert.throws(()=>store.save([{...s,bins:[]}]));
  assert.deepEqual(store.load(),[s]);assert.ok(!fs.readFileSync(path.join(dir,'analytics-v1.json'),'utf8').includes('private'));
});
test('corrupt history is reported rather than silently treating it as empty',t=>{
  const dir=fixture(t);fs.writeFileSync(path.join(dir,'analytics-v1.json'),'invalid json');
  assert.throws(()=>createAnalyticsStore(dir).load());
});
test('desktop store reads Phase 11 history without overwriting the original file until explicit save',t=>{
  const dir=fixture(t),store=createAnalyticsStore(dir);
  const s=new Session(randomUUID(),Date.now(),0);s.observe({state:'awake',observation_stale:false,inference_time_ms:45},100);
  const {orientationAvailable,...legacy}=s.finish(200);
  legacy.version=1;const strip=o=>Object.fromEntries(Object.entries(o).filter(([k])=>!k.startsWith('orientation')));
  legacy.bins=legacy.bins.map(strip);legacy.totals=strip(legacy.totals);
  const filename=path.join(dir,'analytics-v1.json');const original=JSON.stringify([legacy]);fs.writeFileSync(filename,original);
  const loaded=store.load();assert.equal(loaded[0].orientationAvailable,false);assert.equal(loaded[0].totals.awake,1);
  assert.equal(fs.readFileSync(filename,'utf8'),original);
  store.save(loaded);assert.deepEqual(store.load(),loaded);
});
test('Phase 12 desktop history retains orientation on migration and does not write until save',t=>{
  const dir=fixture(t),store=createAnalyticsStore(dir);
  const s=new Session(randomUUID(),Date.now(),0);
  s.observe({state:'drowsy',observation_stale:false,inference_time_ms:45},100);s.orientation('deviation',true,100);
  const {fusionAvailable,...legacy}=s.finish(200);legacy.version=2;
  const strip=o=>Object.fromEntries(Object.entries(o).filter(([k])=>!k.startsWith('fusion')&&k!=='adaptiveChimes'));
  legacy.bins=legacy.bins.map(strip);legacy.totals=strip(legacy.totals);
  const file=path.join(dir,'analytics-v1.json');const original=JSON.stringify([legacy]);fs.writeFileSync(file,original);
  const loaded=store.load();assert.equal(loaded[0].fusionAvailable,false);assert.equal(loaded[0].orientationAvailable,true);
  assert.equal(loaded[0].totals.orientationEpisodes,1);assert.equal(fs.readFileSync(file,'utf8'),original);
  store.save(loaded);assert.deepEqual(store.load(),loaded);
});
