'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const T=require('../dashboard/digital-twin');
const V=require('../dashboard/vehicle-mesh');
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
test('manual controls and reset restore defaults',()=>{
  let s=T.initialState();
  for(const a of ['left','right','lights','ac','playing'])s=T.manual(s,a);
  assert.equal(s.left,true);assert.equal(s.right,true);assert.equal(s.lights,true);
  assert.equal(s.ac,true);assert.equal(s.playing,true);
  assert.equal(T.manual(s,'right').right,false);
  assert.deepEqual(T.manual(s,'reset'),T.initialState());
  assert.equal(T.manual(s,'unrecognized'),s);
});
test('all eight explicit vehicle commands update only the requested simulated state',()=>{
  let s=T.initialState();
  for(const [intent,want] of [
    ['lights_on',{lights:true,left:false,right:false}],
    ['left_door_open',{lights:true,left:true,right:false}],
    ['left_door_close',{lights:true,left:false,right:false}],
    ['right_door_open',{lights:true,left:false,right:true}],
    ['right_door_close',{lights:true,left:false,right:false}],
    ['all_doors_open',{lights:true,left:true,right:true}],
    ['all_doors_close',{lights:true,left:false,right:false}],
    ['lights_off',{lights:false,left:false,right:false}]
  ]){
    const result=T.applyVoice(s,accepted(intent));assert.ok(result.handled);s=result.state;
    for(const [key,value] of Object.entries(want))assert.equal(s[key],value);
    assert.equal(s.volume,50);assert.equal(s.playing,false);assert.equal(s.ac,false);
    assert.equal(T.applyVoice(s,accepted(intent)).changed,false);
  }
  assert.deepEqual(s,T.initialState());
});
test('3D model exposes finite perspective geometry in every tested orbit and both views',()=>{
  const s={...T.initialState(),ac:true,playing:true,lights:true,left:true,right:true};
  const closed=T.geometry(s,{left:0,right:0}),opened=T.geometry(s,{left:1.13,right:1.13});
  assert.notDeepEqual(closed.faces,opened.faces);
  assert.ok(opened.faces.some(f=>f.glow));
  assert.ok(T.geometry(s,{left:0,right:0},true).faces.some(f=>f.color==='#67d5c8'));
  assert.ok(!T.geometry(s,{left:0,right:0},false).faces.some(f=>f.color==='#67d5c8'));
  for(const cabin of [true,false]){const mesh=T.geometry(s,{left:1.13,right:1.13},cabin,2);
  for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5,.72]){
    const scene=T.projectScene(mesh,700,360,yaw,.44);
    assert.ok(scene.faces.length>350);
    for(const f of scene.faces.filter(f=>!f.ground))for(const p of f.points)assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.depth>0);
    assert.ok(scene.faces.every((f,i)=>i===0||scene.faces[i-1].depth>=f.depth));
  }}
});
test('renderer draws geometry and climate visualization without a GPU',()=>{
  let fills=0,strokes=0;
  const ctx={clearRect(){},beginPath(){},moveTo(x,y){assert.ok(Number.isFinite(x+y));},lineTo(x,y){assert.ok(Number.isFinite(x+y));},closePath(){},fill(){fills++},stroke(){strokes++}};
  T.draw(ctx,640,360,{...T.initialState(),lights:true,ac:true},{left:1,right:0},true,.72,.44,1);
  assert.ok(fills>350);assert.ok(strokes>20);
});
test('controls update mounted state and voice results, with reduced-motion orbit disabled',()=>{
  const elements=new Map(),actions=['ac','playing','volume_up','volume_down','lights','left','right','reset'];
  function el(id){if(!elements.has(id))elements.set(id,{textContent:'',attrs:{},handlers:{},dataset:{},clientWidth:640,clientHeight:360,addEventListener(event,cb){this.handlers[event]=cb},setAttribute(k,v){this.attrs[k]=v},getContext(){return null;}});return elements.get(id);}
  const buttons=actions.map(a=>{const e=el('action-'+a);e.dataset.twinAction=a;return e;});
  const doc={getElementById:el,createElement:()=>({getContext:()=>null}),querySelectorAll(){return buttons;}};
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
  twin.applyVoice(accepted('left_door_open'));assert.equal(el('twinDoors').textContent,'Left open');assert.equal(el('twinCabin').attrs['aria-pressed'],'false');
  twin.applyVoice(accepted('left_door_close'));assert.equal(el('twinDoors').textContent,'Closed');
  twin.applyVoice(accepted('lights_off'));assert.equal(el('twinHeadlights').textContent,'Off');
  el('action-reset').handlers.click();assert.deepEqual(twin.getState(),T.initialState());
});
test('gateway serves twin script and UI uses existing voice path',async t=>{
  const demo=createDashboardServer(),port=await demo.start(0);t.after(()=>demo.close());
  const base='http://127.0.0.1:'+port;
  const html=await fetch(base).then(r=>r.text());
  assert.match(html,/id="twinCanvas"/);assert.match(html,/digital-twin\.js/);
  assert.equal((await fetch(base+'/digital-twin.js')).status,200);
  assert.equal((await fetch(base+'/vehicle-mesh.js')).status,200);
  assert.match(html,/data-twin-command="Close left door"/);
  assert.match(html,/data-twin-command="Turn on headlights"/);
  const dashboard=fs.readFileSync(path.join(__dirname,'../dashboard/dashboard.js'),'utf8');
  assert.match(dashboard,/digitalTwin\?\.applyVoice\(result\)/);
  assert.match(dashboard,/submitText\(b\.dataset\.twinCommand\)/);
});

test('GPU buffer has distinct door rigs and dynamic cabin geometry',()=>{
  const mesh=V.geometry({ac:true,playing:true,lights:true},{left:1,right:0},true,0,true);
  const parts=new Set(mesh.faces.map(f=>f.part));
  for(const part of [0,1,2,3,4,5,11])assert.ok(parts.has(part));
  const buffer=V.flatten(mesh);assert.equal(buffer.length,mesh.faces.length*3*13);
  assert.ok(buffer.every(Number.isFinite));
  const base=V.geometry(T.initialState(),{left:0,right:0},false,0,true);
  assert.ok(!base.faces.some(f=>f.glow));assert.ok(!base.faces.some(f=>f.part>2));
});
test('WebGL renderer uploads only on geometry changes, not orbit or door motion',()=>{
  let uploads=0,draws=0,doorAngles=[];
  const noop=()=>{};
  const gl={createShader:()=>({}),shaderSource:noop,compileShader:noop,getShaderParameter:()=>true,createProgram:()=>({}),attachShader:noop,linkProgram:noop,getProgramParameter:()=>true,createBuffer:()=>({}),getAttribLocation:(p,n)=>['aPos','aNormal','aColor','aMaterial','aPart'].indexOf(n),getUniformLocation:(p,n)=>n,viewport:noop,clearColor:noop,clear:noop,enable:noop,blendFunc:noop,useProgram:noop,bindBuffer:noop,bufferData:()=>uploads++,enableVertexAttribArray:noop,vertexAttribPointer:noop,uniform3fv:noop,uniform1f:noop,uniform2f:(name,a,b)=>{if(name==='uDoors')doorAngles.push([a,b]);},drawArrays:()=>draws++};
  const r=V.renderer(gl),s={...T.initialState(),left:true};
  r.draw(700,400,s,{left:0,right:0},false,.8,.3,1);
  r.draw(700,400,s,{left:.5,right:0},false,-.8,.3,2);
  assert.equal(uploads,1);assert.equal(draws,2);assert.deepEqual(doorAngles,[[0,0],[.5,0]]);
  r.draw(700,400,{...s,lights:true},{left:1,right:0},false,-.8,.3,3);
  assert.equal(uploads,2);
});
