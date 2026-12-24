'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../dashboard/radar-3d.js'),'utf8');
function fixture(reduce=false){
  let seq=0,now=0,draws=0,intersection,visibility,motion,resize;
  const pending=new Map();
  const document={hidden:false,addEventListener(name,cb){if(name==='visibilitychange')visibility=cb;}};
  const media={matches:reduce,addEventListener(name,cb){motion=cb;}};
  const canvas={width:0,height:0,getContext:()=>({setTransform(){}}),getBoundingClientRect:()=>({width:400,height:300})};
  const window={};
  vm.runInNewContext(source,{window,document,matchMedia:()=>media,devicePixelRatio:1,
    ResizeObserver:class{constructor(cb){resize=cb;}observe(){}},
    IntersectionObserver:class{constructor(cb){intersection=cb;}observe(){}},
    requestAnimationFrame(cb){pending.set(++seq,cb);return seq;},
    cancelAnimationFrame(id){pending.delete(id);}});
  const radar=new window.DriveSenseRadar(canvas);
  radar.draw=()=>draws++;
  return {radar,pending,count:()=>draws,tick(ms=40){now+=ms;const jobs=[...pending.values()];pending.clear();jobs.forEach(cb=>cb(now));},
    view(v){intersection([{isIntersecting:v}]);},hide(v){document.hidden=v;visibility();},reduce(v){media.matches=v;motion();},resize(){resize();}};
}
test('idle radar draws once; changes are coalesced into one scheduled paint',()=>{
  const f=fixture();f.tick();assert.equal(f.count(),1);assert.equal(f.pending.size,0);
  for(let i=0;i<100;i++)f.radar.setDrivers([{name:'A',meters:i}]);
  assert.equal(f.pending.size,1);f.tick();assert.equal(f.count(),2);assert.equal(f.pending.size,0);
  assert.equal(f.radar.drivers[0].meters,99);
});
test('connected radar suspends when offscreen or hidden and resumes with latest data',()=>{
  const f=fixture();f.radar.setConnected(true);f.tick();assert.equal(f.pending.size,1);
  f.view(false);const before=f.count();for(let i=0;i<500;i++){f.radar.setDrivers([{name:'A',meters:i}]);f.tick();}
  assert.equal(f.count(),before);assert.equal(f.pending.size,0);assert.equal(f.radar.drivers[0].meters,499);
  f.view(true);f.tick();assert.equal(f.count(),before+1);
  f.hide(true);f.tick();assert.equal(f.pending.size,0);
  f.hide(false);f.tick();assert.equal(f.count(),before+2);assert.equal(f.pending.size,1);
});
test('reduced motion keeps a connected radar static while still handling alerts and resize',()=>{
  const f=fixture(true);f.radar.setConnected(true);f.tick();assert.equal(f.pending.size,0);
  f.radar.receive('B');f.tick();assert.equal(f.count(),2);assert.ok(f.radar.received.has('B'));
  f.resize();f.tick();assert.equal(f.count(),3);assert.equal(f.pending.size,0);
  assert.equal(f.radar.toggleOrbit(),false);
});
test('top view settles, and changing motion preference stops animation',()=>{
  const f=fixture();f.tick();f.radar.toggleTop();for(let i=0;i<100;i++)f.tick();
  assert.equal(f.pending.size,0);assert.ok(Math.abs(f.radar.tilt-1)<.002);
  f.radar.setConnected(true);f.tick();assert.equal(f.pending.size,1);f.reduce(true);f.tick();assert.equal(f.pending.size,0);
});
