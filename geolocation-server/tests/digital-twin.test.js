'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const T=require('../dashboard/digital-twin');
const {createDashboardServer}=require('../dashboard-server');
const accepted=intent=>({accepted:true,executed:false,intent});
test('all six existing intents map to isolated simulated state',()=>{
  const original=T.initialState();
  let s=original;
  for(const [intent,key,value] of [
    ['air_conditioning_on','ac',true],['play_music','playing',true],
    ['volume_up','volume',60],['volume_down','volume',50],
    ['pause_music','playing',false],['air_conditioning_off','ac',false]]){
    const outcome=T.applyVoice(s,accepted(intent));
    assert.ok(outcome.handled);assert.equal(outcome.state[key],value);s=outcome.state;
  }
  assert.deepEqual(s,original);assert.deepEqual(original,T.initialState());
});
test('rejects unknown, rejected and actual-execution responses without mutation',()=>{
  const s=T.initialState();
  for(const result of [null,{},accepted('unknown'),accepted('constructor'),accepted('lights'),{accepted:false,executed:false,intent:'play_music'},{accepted:true,executed:true,intent:'play_music'},{accepted:true,intent:'play_music'}]){
    const outcome=T.applyVoice(s,result);assert.equal(outcome.handled,false);assert.equal(outcome.state,s);
  }
});
test('volume clamps independently, no warning-volume key is present',()=>{
  let s=T.initialState();
  for(let i=0;i<20;i++)s=T.applyIntent(s,'volume_up').state;
  assert.equal(s.volume,100);assert.equal(T.applyIntent(s,'volume_up').changed,false);
  for(let i=0;i<20;i++)s=T.applyIntent(s,'volume_down').state;
  assert.equal(s.volume,0);assert.equal(s.playing,false);assert.equal(s.warningVolume,undefined);
});
test('doors and lights are manual only, and reset restores defaults',()=>{
  let s=T.initialState();
  for(const a of ['left','right','lights','ac','playing'])s=T.manual(s,a);
  assert.equal(s.left,true);assert.equal(s.right,true);assert.equal(s.lights,true);
  assert.equal(s.ac,true);assert.equal(s.playing,true);
  assert.equal(T.manual(s,'right').right,false);
  assert.deepEqual(T.manual(s,'reset'),T.initialState());
  assert.equal(T.manual(s,'unrecognized'),s);
});
test('3D model exposes finite perspective geometry in every tested orbit and both views',()=>{
  const s={...T.initialState(),ac:true,playing:true,lights:true,left:true,right:true};
  const closed=T.geometry(s,{left:0,right:0}),opened=T.geometry(s,{left:1.13,right:1.13});
  assert.notDeepEqual(closed.faces,opened.faces);
  assert.ok(opened.faces.some(f=>f.glow));
  assert.ok(T.geometry(s,{left:0,right:0},true).lines.length>0);
  assert.equal(T.geometry(s,{left:0,right:0},false).lines.length,0);
  for(const cabin of [true,false])for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5,.72]){
    const scene=T.projectScene(T.geometry(s,{left:1.13,right:1.13},cabin,2),700,360,yaw,.44);
    assert.ok(scene.faces.length>350);
    for(const f of scene.faces)for(const p of f.points)assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.depth>0);
    assert.ok(scene.faces.every((f,i)=>i===0||scene.faces[i-1].depth>=f.depth));
  }
});
test('renderer draws geometry, climate trails and lights without a GPU',()=>{
  let fills=0,strokes=0;
  const ctx={clearRect(){},beginPath(){},moveTo(x,y){assert.ok(Number.isFinite(x+y));},lineTo(x,y){assert.ok(Number.isFinite(x+y));},closePath(){},fill(){fills++},stroke(){strokes++}};
  T.draw(ctx,640,360,{...T.initialState(),lights:true,ac:true},{left:1,right:0},true,.72,.44,1);
  assert.ok(fills>350);assert.ok(strokes>20);
});
test('controls update mounted state and voice results, with reduced-motion orbit disabled',()=>{
  const elements=new Map(),actions=['ac','playing','volume_up','volume_down','lights','left','right','reset'];
  function el(id){if(!elements.has(id))elements.set(id,{textContent:'',attrs:{},handlers:{},dataset:{},clientWidth:640,clientHeight:360,addEventListener(event,cb){this.handlers[event]=cb},setAttribute(k,v){this.attrs[k]=v},getContext(){return null;}});return elements.get(id);}
  const buttons=actions.map(a=>{const e=el('action-'+a);e.dataset.twinAction=a;return e;});
  const doc={getElementById:el,querySelectorAll(){return buttons;}};
  const win={matchMedia:()=>({matches:true}),requestAnimationFrame(){throw new Error('no canvas context')},addEventListener(){}};
  const twin=T.mount(doc,win);
  assert.equal(el('twinOrbit').disabled,true);
  assert.equal(el('twinClimate').textContent,'Off');
  twin.applyVoice(accepted('air_conditioning_on'));
  assert.equal(el('twinClimate').textContent,'On');assert.equal(el('twinCabin').attrs['aria-pressed'],'true');
  twin.applyVoice({accepted:false,executed:false,intent:'air_conditioning_off'});
  assert.equal(el('twinClimate').textContent,'On');
  el('action-lights').handlers.click();
  assert.equal(el('twinHeadlights').textContent,'On');
  el('action-reset').handlers.click();assert.deepEqual(twin.getState(),T.initialState());
});
test('gateway serves twin script and UI uses existing voice path',async t=>{
  const demo=createDashboardServer(),port=await demo.start(0);t.after(()=>demo.close());
  const base='http://127.0.0.1:'+port;
  const html=await fetch(base).then(r=>r.text());
  assert.match(html,/id="twinCanvas"/);assert.match(html,/digital-twin\.js/);
  assert.equal((await fetch(base+'/digital-twin.js')).status,200);
  const dashboard=fs.readFileSync(path.join(__dirname,'../dashboard/dashboard.js'),'utf8');
  assert.match(dashboard,/digitalTwin\?\.applyVoice\(result\)/);
  assert.match(dashboard,/submitText\(b\.dataset\.twinCommand\)/);
});
