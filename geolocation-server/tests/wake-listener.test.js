'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PhraseGate,UtteranceBuffer}=require('../dashboard/wake-listener');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('only an initial wake phrase or armed follow-up permits a command',()=>{
  const g=new PhraseGate();
  for(const value of ['play music','I said hey DriveSense','hey drivesenseless','hello the driver'])assert.equal(g.consume(value,1).type,'ignore');
  assert.deepEqual(g.consume('Hey DriveSense, turn on headlights',10),{type:'command',text:'turn on headlights'});
  assert.equal(g.consume('turn off headlights',11).type,'ignore');
  assert.equal(g.consume('HEY DRIVE SENSE!',100).type,'awake');assert.ok(g.awake(100));
  assert.deepEqual(g.consume('Open left door',200),{type:'command',text:'Open left door'});
  assert.equal(g.consume('close left door',201).type,'ignore');
});
test('follow-up expires and manual reset removes an armed state',()=>{
  const g=new PhraseGate(10000);g.consume('hey drivesense',100);
  assert.equal(g.consume('open left door',10101).type,'ignore');
  g.consume('hey drivesense',10200);g.reset();assert.equal(g.consume('play music',10201).type,'ignore');
});
test('silent microphone produces no upload; short impulses are rejected',()=>{
  const b=new UtteranceBuffer(8000);
  const zeros=new Float32Array(160),speech=zeros.map(()=>.1);
  for(let i=0;i<1000;i++)assert.equal(b.push(zeros),null);
  b.push(speech);for(let i=0;i<40;i++)assert.equal(b.push(zeros),null);
});
test('utterance segmentation includes pre-roll, terminates on silence and caps duration',()=>{
  const b=new UtteranceBuffer(8000),zeros=new Float32Array(160),speech=zeros.map(()=>.1);let clip=null;
  for(let i=0;i<12;i++)b.push(zeros);
  for(let i=0;i<30;i++)assert.equal(b.push(speech),null);
  for(let i=0;i<36;i++){const r=b.push(zeros);if(r)clip=r;}
  assert.ok(clip instanceof Float32Array);assert.ok(clip.length>30*160);assert.equal(clip[0],0);
  let long=null;for(let i=0;i<450;i++){const r=b.push(speech);if(r)long=r;}
  assert.equal(long.length,7*8000);
});
test('navigation exposes the selected workspace without changing the global monitoring or microphone state',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../dashboard/navigation.js'),'utf8');
 const names=['overview','monitor','proximity','vehicle','voice','analytics','activity'];
 const ids=['vehicle','voice','monitor','features','evidenceFusion','soundControls','proximity','analytics','activity','viewTitle','viewDescription','warningDeck','wakeTopState'];
 const elements=Object.fromEntries(ids.map(n=>[n,{hidden:false,textContent:''}]));
 const links=names.map(view=>({dataset:{view},setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k]}}));
 const location={hash:''},document={body:{dataset:{}},querySelectorAll:()=>links,getElementById:id=>elements[id]};
 let change;vm.runInNewContext(src,{document,location,window:{scrollTo(){},addEventListener(name,fn){change=fn;}}});
 assert.equal(document.body.dataset.view,'overview');assert.equal(elements.vehicle.hidden,false);assert.equal(elements.monitor.hidden,true);
 for(const view of names){location.hash='#'+view;change();assert.equal(document.body.dataset.view,view);assert.equal(links.find(l=>l.dataset.view===view)['aria-current'],'page');assert.equal(elements.warningDeck.hidden,false);assert.equal(elements.wakeTopState.hidden,false);}
});
