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
